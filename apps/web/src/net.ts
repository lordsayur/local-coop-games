import Peer, { type PeerOptions } from "peerjs";
import { NO_HOST, onLan, relayBase, relayHost, relayJoin, type Conn } from "./relay";

// Peer server: `?peer=host:port/path` (or wss://host/path) in the URL, else the
// VITE_PEER_SERVER build var, else the public PeerJS cloud. A custom server is
// meant to be on the LAN, so skip STUN: host candidates are enough and it works offline.
export const peerSpec = (): string =>
  new URLSearchParams(location.search).get("peer") ?? import.meta.env.VITE_PEER_SERVER ?? "";

// host (letters, digits, dots, dashes), optional port, optional path: no spaces or odd characters
export const PEER_RE = /^(wss?:\/\/)?([\w.-]+)(?::(\d+))?(\/[\w./-]*)?$/;

function peerOptions(): PeerOptions {
  const m = peerSpec().match(PEER_RE);
  if (!m) return {};
  const secure = m[1] === "wss://";
  return {
    host: m[2],
    port: m[3] ? +m[3] : secure ? 443 : 9000,
    path: m[4] ?? "/",
    secure,
    config: { iceServers: [] },
  };
}

const COLORS = ["#ff5d5d", "#4da3ff", "#5fd068", "#ffd23f", "#c77dff", "#ff9f43", "#2ec4b6", "#f78fb3"];
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n)); // works on plain http, unlike randomUUID
const hex = (n: number) => Array.from(rand(n), (b) => b.toString(16).padStart(2, "0")).join("");
const newKey = () => hex(16);
const makeCode = () => Array.from(rand(5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

/** How a phone's data actually travels: on the LAN, direct over the internet, or via a relay (ours or TURN). */
export type Route = "LAN" | "internet" | "relay";

/** The session flow every game shares: players gather, all press ready, 5 s countdown, round, results. */
export type Phase = "lobby" | "countdown" | "playing" | "ended";
export const COUNTDOWN_SECS = 5;

export interface Player {
  /** The phone's device token: stable across reconnects, so a returning phone gets its seat back. */
  id: string;
  index: number;
  color: string;
  /** Set by the phone, cleaned by the host (untrusted text: never put it in innerHTML unescaped). */
  name: string;
  ready: boolean;
  /** Took part when the current round started; late joiners wait for the next one. */
  inRound: boolean;
  connected: boolean;
  route?: Route;
  /** Spawned on the host with Ctrl+P for testing: no phone behind it. */
  bot?: boolean;
}
/** What the host tells one phone, whenever anything about the session or that player changes. */
export interface PhoneState {
  t: "state";
  phase: Phase;
  secs: number;
  name: string;
  ready: boolean;
  inRound: boolean;
}
export interface Welcome {
  t: "welcome";
  game: string;
  index: number;
  color: string;
}
type Msg =
  | Welcome
  | PhoneState
  | { t: "in"; d: unknown }
  | { t: "out"; d: unknown }
  | { t: "end" }
  | { t: "name"; name: string }
  | { t: "ready"; ready: boolean };

const cleanName = (raw: unknown, fallback: string) =>
  (typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 16) : "") || fallback;

// Read the selected ICE candidate pair. Browsers hide LAN addresses (mDNS), so judge by
// candidate type: relay = TURN, srflx = NAT-mapped public address, host/prflx = same network.
async function routeOf(pc: RTCPeerConnection): Promise<Route | undefined> {
  const stats = await pc.getStats();
  const all = [...stats.values()];
  const id = all.find((s) => s.type === "transport" && s.selectedCandidatePairId)?.selectedCandidatePairId;
  const pair = (id && stats.get(id)) || all.find((s) => s.type === "candidate-pair" && s.nominated && s.state === "succeeded");
  if (!pair) return undefined;
  const types = [pair.localCandidateId, pair.remoteCandidateId].map((c) => stats.get(c)?.candidateType);
  if (!types[0] || !types[1]) return undefined;
  return types.includes("relay") ? "relay" : types.includes("srflx") ? "internet" : "LAN";
}

// --- host session: the room code and seats survive a page reload -------------------------
// Seats are never timed out: a phone that is away keeps its seat until the session ends
// (New session, or the host leaving its game screen). The TTL only drops a stale saved room.
const SESSION_TTL_MS = 12 * 3600_000;
interface Session {
  code: string;
  /** Proves to the relay that this room is ours after a reload. */
  key?: string;
  seats: Record<string, number>;
  /** Whatever the game chose to keep (positions, scores…): survives a host reload. */
  state?: unknown;
  at: number;
}
const sessionKey = (game: string) => `lcg-session-${game}`;
function loadSession(game: string): Session | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(sessionKey(game)) ?? "null") as Session | null;
    if (s && typeof s.code === "string" && Date.now() - s.at < SESSION_TTL_MS) return s;
  } catch {
    /* corrupt entry: start fresh */
  }
}
/** Forget the saved room so the next host screen gets a new code and empty seats. */
export const newSession = (game: string) => localStorage.removeItem(sessionKey(game));

/** Host side: one room per game session; phones join with the room code. */
export class Room {
  code: string;
  players = new Map<string, Player>();
  onJoin: (p: Player) => void = () => {};
  /** `null` = the phone disconnected: treat as hands off the controls. */
  onInput: (p: Player, d: unknown) => void = () => {};
  /** Anything the UI shows changed: a player joined, dropped, renamed, readied, or the phase ticked. */
  onUpdate: () => void = () => {};
  /** The phase changed. Games do not call this; the shell mounts a view per phase. */
  onPhase: (phase: Phase) => void = () => {};
  phase: Phase = "lobby";
  /** False while the peer server (and the relay) is unreachable after startup: phones already in keep playing, new ones cannot join. */
  get online() {
    return this.direct || this.relayed;
  }
  private direct = false;
  private relayed = false;
  private stopRelay: () => void = () => {};
  private key: string;
  /** Countdown seconds left while `phase === "countdown"`. */
  secs = 0;
  private countdown?: ReturnType<typeof setInterval>;
  /** The game's saved state from before a reload; `undefined` in a new session. Untrusted: validate it. */
  state: unknown;
  private seats: Record<string, number>;
  private restored: boolean;
  private conns = new Map<string, Conn>();
  private peer?: Peer;
  private closed = false;

  constructor(private game: string) {
    const s = loadSession(game);
    this.restored = !!s;
    this.code = s?.code ?? makeCode();
    this.key = s?.key ?? newKey();
    this.seats = s?.seats ?? {};
    this.state = s?.state;
    this.save();
  }

  private save() {
    const s: Session = { code: this.code, key: this.key, seats: this.seats, state: this.state, at: Date.now() };
    localStorage.setItem(sessionKey(this.game), JSON.stringify(s));
  }

  /** Persist game state (JSON-able) with the session. Call it throttled, not every frame. */
  saveState(state: unknown) {
    this.state = state;
    this.save();
  }

  /** Resolves once the room is reachable, directly or through the relay; rejects if neither is. */
  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      let tries = 0;
      let failed: Error | undefined; // no peer server: the relay alone will do, if it answers
      const changed = (was: boolean) => {
        if (this.relayed && (failed || onLan)) resolve();
        if (this.online !== was) this.onUpdate();
      };
      // Started only once the code is settled, so the QR code, the peer server and the relay agree on it.
      let relaying = false;
      const relay = () => {
        if (relaying || this.closed || !relayBase()) return;
        relaying = true;
        this.stopRelay = relayHost(this.code, this.key, (c) => this.accept(c), (up) => {
          const was = this.online;
          this.relayed = up;
          changed(was);
          if (!up && failed) reject(failed); // no effect once the room is open
        });
      };
      const attempt = () => {
        if (this.closed) return;
        const peer = (this.peer = new Peer(`lcg-${this.code}`, peerOptions()));
        let opened = false;
        const setDirect = (v: boolean) => {
          const was = this.online;
          this.direct = v;
          changed(was);
        };
        const noServer = (e: Error) => {
          failed = e;
          if (!relayBase()) return reject(e);
          relay();
          changed(this.online);
        };
        const slow = setTimeout(() => relayBase() && noServer(new Error("no answer")), 8000);
        peer.on("open", () => (clearTimeout(slow), (opened = true), setDirect(true), relay(), resolve()));
        peer.on("connection", (c) => this.accept(c));
        // lost the signalling server (wifi blip): new phones could not join until we re-register
        peer.on("disconnected", () => {
          setDirect(false);
          setTimeout(() => !peer.destroyed && peer.reconnect(), 1000);
        });
        peer.on("error", (e) => {
          clearTimeout(slow);
          if (opened && e.type !== "unavailable-id") return setDirect(false); // after startup: show it, keep retrying
          if (e.type !== "unavailable-id") return noServer(e);
          peer.destroy();
          if (relaying) return; // the code is on screen already: phones reach it through the relay
          // after a reload the server may still hold our old id for a few seconds: wait it out
          if (this.restored && tries++ < 6) setTimeout(attempt, 1000);
          else {
            this.restored = false;
            this.code = makeCode();
            this.key = newKey();
            this.seats = {};
            this.state = undefined; // a different room: the old state is not ours
            this.save();
            attempt();
          }
        });
      };
      if (onLan) relay();
      else attempt();
    });
  }

  private seat(token: string): number {
    if (this.seats[token] !== undefined) return this.seats[token];
    const used = new Set(Object.values(this.seats));
    let i = 0;
    while (used.has(i)) i++;
    this.seats[token] = i;
    this.save();
    return i;
  }

  private accept(c: Conn) {
    const token = (c.metadata as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || token.length > 64) return c.close();
    let watch: ReturnType<typeof setInterval> | undefined;

    c.on("open", () => {
      const old = this.conns.get(token);
      this.conns.set(token, c);
      old?.close(); // a returning phone replaces its dead connection: no zombie
      let p = this.players.get(token);
      const isNew = !p;
      if (!p) {
        const index = this.seat(token);
        p = { id: token, index, color: COLORS[index % COLORS.length], name: `Player ${index + 1}`, ready: false, inRound: false, connected: true };
        this.players.set(token, p);
      }
      p.connected = true;
      p.route = undefined;
      c.send({ t: "welcome", game: this.game, index: p.index, color: p.color } satisfies Welcome);
      if (isNew) this.onJoin(p);
      this.recheck();
      this.sync();
      // The path can change after connecting (e.g. relay, then direct): keep checking.
      const player = p;
      watch = setInterval(async () => {
        const route = c.peerConnection ? await routeOf(c.peerConnection).catch(() => undefined) : onLan ? "LAN" : "relay";
        if (route && route !== player.route && this.conns.get(token) === c) {
          player.route = route;
          this.onUpdate();
        }
      }, 1500);
    });

    c.on("data", (raw) => {
      const p = this.players.get(token);
      if (!p || this.conns.get(token) !== c) return;
      if (!raw || typeof raw !== "object") return; // untrusted: a phone can send anything
      const m = raw as Msg;
      if (m.t === "in") this.onInput(p, m.d);
      else if (m.t === "name") {
        const name = cleanName(m.name, `Player ${p.index + 1}`);
        if (name === p.name) return; // no change: do not wake every phone
        p.name = name;
        this.sync();
      } else if (m.t === "ready" && typeof m.ready === "boolean" && (this.phase === "lobby" || this.phase === "countdown")) {
        p.ready = m.ready;
        this.recheck();
        this.sync();
      }
    });

    const drop = () => {
      clearInterval(watch);
      if (this.conns.get(token) !== c) return; // already replaced by a newer connection
      this.conns.delete(token);
      const p = this.players.get(token);
      if (!p) return;
      p.connected = false;
      p.route = undefined;
      this.onInput(p, null);
      this.recheck();
      this.sync();
    };
    c.on("close", drop);
    closeWhenDead(c);
    c.on("error", drop);
  }

  /** Testing: seat a phoneless player (never ready, no input). Not saved with the session. */
  addBot(): Player {
    const used = new Set([...Object.values(this.seats), ...[...this.players.values()].map((p) => p.index)]);
    let index = 0;
    while (used.has(index)) index++;
    const p: Player = { id: `bot-${index}-${Date.now()}`, index, color: COLORS[index % COLORS.length], name: `Bot ${index + 1}`, ready: false, inRound: false, connected: true, bot: true };
    this.players.set(p.id, p);
    this.onJoin(p);
    this.recheck();
    this.sync();
    return p;
  }

  /** Testing: flip a bot's ready flag (a phone does this for real players). */
  toggleBot(p: Player) {
    if (!p.bot || (this.phase !== "lobby" && this.phase !== "countdown")) return;
    p.ready = !p.ready;
    this.recheck();
    this.sync();
  }

  private stateOf(p: Player): PhoneState {
    return { t: "state", phase: this.phase, secs: this.secs, name: p.name, ready: p.ready, inRound: p.inRound };
  }

  /** Push every phone its state and refresh the host UI. */
  private sync() {
    for (const [id, c] of this.conns) {
      const p = this.players.get(id);
      if (p && c.open) c.send(this.stateOf(p));
    }
    this.onUpdate();
  }

  private setPhase(phase: Phase) {
    this.phase = phase;
    this.onPhase(phase);
    this.sync();
  }

  /** Start the countdown when every connected player is ready; stop it when that stops being true. */
  private recheck() {
    if (this.phase !== "lobby" && this.phase !== "countdown") return;
    const here = [...this.players.values()].filter((p) => p.connected);
    const allReady = here.length > 0 && here.every((p) => p.ready);
    if (allReady && this.phase === "lobby") {
      this.secs = COUNTDOWN_SECS;
      this.countdown = setInterval(() => {
        if (--this.secs > 0) return this.sync();
        clearInterval(this.countdown);
        for (const p of this.players.values()) p.inRound = p.connected;
        this.setPhase("playing");
      }, 1000);
      this.setPhase("countdown");
    } else if (!allReady && this.phase === "countdown") {
      clearInterval(this.countdown);
      this.secs = 0;
      this.setPhase("lobby");
    }
  }

  /** The round is over (the shell calls this when the game reports results). */
  finish() {
    if (this.phase === "playing") this.setPhase("ended");
  }

  /** Back to the lobby with the same players: everyone has to ready up again. */
  toLobby() {
    for (const p of this.players.values()) p.ready = p.inRound = false;
    this.secs = 0;
    this.setPhase("lobby");
  }

  /** Send game data to one phone (e.g. to vibrate or change its layout). */
  send(p: Player, d: unknown) {
    this.conns.get(p.id)?.send({ t: "out", d } satisfies Msg);
  }

  /** Tell phones the session is over (they stop retrying), then shut down. */
  end() {
    for (const c of this.conns.values()) c.send({ t: "end" } satisfies Msg);
    setTimeout(() => this.close(), 200); // let the message flush
  }

  close() {
    this.closed = true;
    clearInterval(this.countdown);
    this.stopRelay();
    this.peer?.destroy();
  }
}

/**
 * The other side vanished without a goodbye (flat battery, lost WiFi, crash): PeerJS only closes on the ICE state "failed",
 * which browsers may never report; the connection state does get there, after about 15 s.
 */
function closeWhenDead(c: Conn) {
  const pc = c.peerConnection; // a relayed one has its own heartbeat
  pc?.addEventListener("connectionstatechange", () => pc.connectionState === "failed" && c.close());
}

// --- phone side --------------------------------------------------------------------------
export type Status = "connected" | "reconnecting" | "ended";

export interface Link {
  send(d: unknown): void;
  /** Latest session state from the host (also re-sent after every reconnect). */
  state?: PhoneState;
  onState: (s: PhoneState) => void;
  setName(name: string): void;
  setReady(ready: boolean): void;
  onData: (d: unknown) => void;
  onStatus: (s: Status) => void;
  /** Phone came back to the foreground: replace the connection now, it may be dead. */
  wake(): void;
  /** Drop the connection but keep the seat; `wake()` resumes (page hidden / bfcache). */
  suspend(): void;
  /** Leave for good. */
  close(): void;
}

const deviceToken = () => {
  let t = localStorage.getItem("lcg-device");
  if (!t) localStorage.setItem("lcg-device", (t = hex(12)));
  return t;
};

/** How long the direct way gets before the relay takes over: a working one needs 1-3 s. */
const DIRECT_MS = 7000;
const NOT_FOUND = "Room not found. Is the host screen open? Rescan its QR code.";

/**
 * Phone side: join a room by code. Resolves with the welcome and a link that reconnects
 * by itself (same device token, so the host hands back the same seat).
 */
export function joinRoom(roomCode: string): Promise<{ me: Welcome; link: Link }> {
  const token = deviceToken();
  let peer: Peer | undefined;
  let conn: Conn | undefined;
  let viaRelay = false; // the direct way failed once on this network: do not make every reconnect wait for it
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let busy = false;

  const teardown = () => {
    clearTimeout(timer);
    const [p, c] = [peer, conn];
    peer = conn = undefined;
    p?.destroy();
    if (!c?.peerConnection) c?.close();
  };
  const link: Link = {
    send: (d) => conn?.open && conn.send({ t: "in", d } satisfies Msg),
    onState: () => {},
    setName: (name) => conn?.open && conn.send({ t: "name", name } satisfies Msg),
    setReady: (ready) => conn?.open && conn.send({ t: "ready", ready } satisfies Msg),
    onData: () => {},
    onStatus: () => {},
    wake: () => !stopped && !busy && (clearTimeout(timer), reconnect()),
    suspend: () => teardown(),
    close: () => ((stopped = true), teardown()),
  };

  const lost = () => {
    if (stopped) return;
    teardown();
    link.onStatus("reconnecting");
    timer = setTimeout(reconnect, 300); // most drops are blips; later tries wait longer
  };

  /** Direct first; if that fails or takes too long, the relay (when this build has one). */
  async function attempt(): Promise<Welcome> {
    busy = true;
    try {
      if (onLan) return await tryOnce(true);
      if (viaRelay) return await tryOnce(true).catch(() => ((viaRelay = false), tryOnce(false)));
      if (!relayBase()) return await tryOnce(false);
      return await tryOnce(false).catch(async (direct: Error) => {
        if (stopped) throw direct;
        const me = await tryOnce(true).catch(() => Promise.reject(direct)); // the first error explains more
        viaRelay = true;
        return me;
      });
    } finally {
      busy = false;
    }
  }

  function tryOnce(relay: boolean): Promise<Welcome> {
    teardown();
    return new Promise<Welcome>((resolve, reject) => {
      let settled = false;
      let mine: Conn | undefined;
      const p = relay ? undefined : (peer = new Peer(peerOptions()));
      const current = () => (p ? peer === p : conn === mine);
      const wait = setTimeout(
        () => fail(new Error("No answer from the host. Check the code and network.")),
        relay ? 10000 : relayBase() ? DIRECT_MS : 15000,
      );
      const fail = (e: Error) => {
        clearTimeout(wait);
        if (!settled && !current()) return reject(e); // torn down meanwhile (page hidden, left)
        if (!current()) return;
        if (settled) return lost(); // an established connection went bad
        settled = true;
        teardown();
        reject(e);
      };
      const wire = (c: Conn) => {
        mine = conn = c;
        c.on("data", (m) => {
          const msg = m as Msg;
          if (msg.t === "welcome" && !settled) {
            settled = true;
            clearTimeout(wait);
            resolve(msg);
          } else if (msg.t === "state") {
            link.state = msg;
            link.onState(msg);
          } else if (msg.t === "out") link.onData(msg.d);
          else if (msg.t === "end") {
            link.onStatus("ended");
            link.close();
          }
        });
        const gone = (why?: unknown) => fail(new Error(why === NO_HOST ? NOT_FOUND : "Connection closed."));
        c.on("close", gone);
        closeWhenDead(c);
        c.on("error", gone);
      };
      if (!p) return wire(relayJoin(roomCode, token));
      p.on("error", (e) => fail(e.type === "peer-unavailable" ? new Error(NOT_FOUND) : e));
      p.on("open", () => wire(p.connect(`lcg-${roomCode}`, { reliable: true, metadata: { token } })));
    });
  }

  function reconnect() {
    attempt().then(
      () => (stopped ? teardown() : link.onStatus("connected")),
      () => !stopped && ((timer = setTimeout(reconnect, 2000)), link.onStatus("reconnecting")),
    );
  }

  // A big screen still building its scene answers late: one more try before giving up.
  return attempt()
    .catch((e: Error) => (e.message === NOT_FOUND ? Promise.reject(e) : attempt()))
    .then((me) => ({ me, link }));
}

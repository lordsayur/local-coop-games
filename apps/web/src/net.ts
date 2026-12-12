import Peer, { type DataConnection, type PeerOptions } from "peerjs";

// Peer server: `?peer=host:port/path` (or wss://host/path) in the URL, else the
// VITE_PEER_SERVER build var, else the public PeerJS cloud. A custom server is
// meant to be on the LAN, so skip STUN: host candidates are enough and it works offline.
export const peerSpec = (): string =>
  new URLSearchParams(location.search).get("peer") ?? import.meta.env.VITE_PEER_SERVER ?? "";

function peerOptions(): PeerOptions {
  const m = peerSpec().match(/^(wss?:\/\/)?([^:/]+)(?::(\d+))?(\/.*)?$/);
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
const makeCode = () => Array.from(rand(5), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

/** How a phone's data actually travels: on the LAN, direct over the internet, or via a TURN relay. */
export type Route = "LAN" | "internet" | "relay";

export interface Player {
  /** The phone's device token: stable across reconnects, so a returning phone gets its seat back. */
  id: string;
  index: number;
  color: string;
  connected: boolean;
  route?: Route;
}
export interface Welcome {
  t: "welcome";
  game: string;
  index: number;
  color: string;
}
type Msg = Welcome | { t: "in"; d: unknown } | { t: "out"; d: unknown } | { t: "end" };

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
const GRACE_MS = 30_000; // a phone gone this long loses its seat
const SESSION_TTL_MS = 12 * 3600_000;
interface Session {
  code: string;
  seats: Record<string, number>;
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
  onLeave: (p: Player) => void = () => {};
  /** `null` = the phone disconnected: treat as hands off the controls. */
  onInput: (p: Player, d: unknown) => void = () => {};
  /** A player's connection state or route changed (for the UI). */
  onUpdate: (p: Player) => void = () => {};
  private seats: Record<string, number>;
  private restored: boolean;
  private conns = new Map<string, DataConnection>();
  private graces = new Map<string, ReturnType<typeof setTimeout>>();
  private peer?: Peer;
  private closed = false;

  constructor(private game: string) {
    const s = loadSession(game);
    this.restored = !!s;
    this.code = s?.code ?? makeCode();
    this.seats = s?.seats ?? {};
    this.save();
  }

  private save() {
    const s: Session = { code: this.code, seats: this.seats, at: Date.now() };
    localStorage.setItem(sessionKey(this.game), JSON.stringify(s));
  }

  /** Resolves once the room is reachable; rejects if the peer server is not. */
  open(): Promise<void> {
    return new Promise((resolve, reject) => {
      let tries = 0;
      const attempt = () => {
        if (this.closed) return;
        const peer = (this.peer = new Peer(`lcg-${this.code}`, peerOptions()));
        peer.on("open", () => {
          resolve();
          // seats of phones that never came back after a host reload are released
          setTimeout(() => this.prune(), GRACE_MS);
        });
        peer.on("connection", (c) => this.accept(c));
        // lost the signalling server (wifi blip): new phones could not join until we re-register
        peer.on("disconnected", () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
        peer.on("error", (e) => {
          if (e.type !== "unavailable-id") return reject(e);
          peer.destroy();
          // after a reload the server may still hold our old id for a few seconds: wait it out
          if (this.restored && tries++ < 6) setTimeout(attempt, 1000);
          else {
            this.restored = false;
            this.code = makeCode();
            this.seats = {};
            this.save();
            attempt();
          }
        });
      };
      attempt();
    });
  }

  private prune() {
    for (const t of Object.keys(this.seats)) if (!this.players.has(t)) delete this.seats[t];
    this.save();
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

  private accept(c: DataConnection) {
    const token = (c.metadata as { token?: unknown } | undefined)?.token;
    if (typeof token !== "string" || token.length > 64) return c.close();
    let watch: ReturnType<typeof setInterval> | undefined;

    c.on("open", () => {
      const old = this.conns.get(token);
      this.conns.set(token, c);
      old?.close(); // a returning phone replaces its dead connection: no zombie
      clearTimeout(this.graces.get(token));
      let p = this.players.get(token);
      const isNew = !p;
      if (!p) {
        const index = this.seat(token);
        p = { id: token, index, color: COLORS[index % COLORS.length], connected: true };
        this.players.set(token, p);
      }
      p.connected = true;
      p.route = undefined;
      c.send({ t: "welcome", game: this.game, index: p.index, color: p.color } satisfies Welcome);
      if (isNew) this.onJoin(p);
      else this.onUpdate(p);
      // The path can change after connecting (e.g. relay, then direct): keep checking.
      const player = p;
      watch = setInterval(async () => {
        const route = await routeOf(c.peerConnection).catch(() => undefined);
        if (route && route !== player.route && this.conns.get(token) === c) {
          player.route = route;
          this.onUpdate(player);
        }
      }, 1500);
    });

    c.on("data", (m) => {
      const p = this.players.get(token);
      if (p && this.conns.get(token) === c && (m as Msg).t === "in") this.onInput(p, (m as { d: unknown }).d);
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
      this.onUpdate(p);
      this.graces.set(token, setTimeout(() => this.remove(token), GRACE_MS));
    };
    c.on("close", drop);
    c.on("error", drop);
  }

  private remove(token: string) {
    const p = this.players.get(token);
    this.players.delete(token);
    this.conns.delete(token);
    delete this.seats[token];
    this.save();
    if (p) this.onLeave(p);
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
    for (const t of this.graces.values()) clearTimeout(t);
    this.peer?.destroy();
  }
}

// --- phone side --------------------------------------------------------------------------
export type Status = "connected" | "reconnecting" | "ended";

export interface Link {
  send(d: unknown): void;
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
  if (!t) localStorage.setItem("lcg-device", (t = Array.from(rand(12), (b) => b.toString(16).padStart(2, "0")).join("")));
  return t;
};

/**
 * Phone side: join a room by code. Resolves with the welcome and a link that reconnects
 * by itself (same device token, so the host hands back the same seat).
 */
export function joinRoom(roomCode: string): Promise<{ me: Welcome; link: Link }> {
  const token = deviceToken();
  let peer: Peer | undefined;
  let conn: DataConnection | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let busy = false;

  const teardown = () => {
    clearTimeout(timer);
    const p = peer;
    peer = conn = undefined;
    p?.destroy();
  };
  const link: Link = {
    send: (d) => conn?.open && conn.send({ t: "in", d } satisfies Msg),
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
    timer = setTimeout(reconnect, 2000);
  };

  function attempt(): Promise<Welcome> {
    teardown();
    busy = true;
    return new Promise<Welcome>((resolve, reject) => {
      let settled = false;
      const p = (peer = new Peer(peerOptions()));
      const fail = (e: Error) => {
        if (peer !== p) return;
        if (settled) return lost(); // an established connection went bad
        settled = true;
        teardown();
        reject(e);
      };
      p.on("error", (e) => fail(e.type === "peer-unavailable" ? new Error("Room not found. Is the host screen open? Rescan its QR code.") : e));
      p.on("open", () => {
        const c = (conn = p.connect(`lcg-${roomCode}`, { reliable: true, metadata: { token } }));
        const wait = setTimeout(() => fail(new Error("No answer from the host. Check the code and network.")), 15000);
        c.on("data", (m) => {
          const msg = m as Msg;
          if (msg.t === "welcome" && !settled) {
            settled = true;
            clearTimeout(wait);
            resolve(msg);
          } else if (msg.t === "out") link.onData(msg.d);
          else if (msg.t === "end") {
            link.onStatus("ended");
            link.close();
          }
        });
        const gone = () => (clearTimeout(wait), peer === p && (settled ? lost() : fail(new Error("Connection closed."))));
        c.on("close", gone);
        c.on("error", gone);
      });
    }).finally(() => (busy = false));
  }

  function reconnect() {
    attempt().then(
      () => (stopped ? teardown() : link.onStatus("connected")),
      () => !stopped && ((timer = setTimeout(reconnect, 2000)), link.onStatus("reconnecting")),
    );
  }

  return attempt().then((me) => ({ me, link }));
}

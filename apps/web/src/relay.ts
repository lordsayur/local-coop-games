// The fallback when a phone and the host cannot connect directly: WebSockets through a small
// Cloudflare Worker (apps/relay/worker.js, which documents the protocol). Used only when the build
// has VITE_RELAY and the page is not on a LAN server (a `?peer=` other than the build's own), which may have no internet.

/** The part of a connection net.ts needs: a PeerJS DataConnection, or a phone behind the relay. */
export interface Conn {
  readonly open: boolean;
  metadata: unknown;
  /** Absent on a relayed connection. */
  peerConnection?: RTCPeerConnection;
  send(d: unknown): unknown;
  close(): void;
  on(ev: "open" | "data" | "close" | "error", fn: (d?: unknown) => void): unknown;
}

/** Served by the desktop app's own server (apps/desktop/server.mjs marks the page): its relay is the only path, no PeerJS. */
export const onLan = !!document.querySelector('meta[name="lcg-lan"]');

export const relayBase = (): string => {
  if (onLan) return `ws://${location.host}/relay`;
  const peer = new URLSearchParams(location.search).get("peer");
  if (peer && peer !== import.meta.env.VITE_PEER_SERVER) return "";
  return (import.meta.env.VITE_RELAY ?? "").replace(/\/+$/, "");
};

class RelayConn implements Conn {
  open = false;
  private subs: Record<string, ((d?: unknown) => void)[]> = {};
  constructor(public metadata: unknown, private out: (d: unknown) => void, private bye: () => void) {}
  on(ev: string, fn: (d?: unknown) => void) {
    (this.subs[ev] ??= []).push(fn);
  }
  emit(ev: string, d?: unknown) {
    this.subs[ev]?.forEach((f) => f(d));
  }
  start() {
    this.open = true;
    this.emit("open");
  }
  /** The other side is gone (or we closed it): tell the listeners once. */
  ended = false;
  end(why?: number) {
    if (this.ended) return;
    this.ended = true;
    this.open = false;
    this.emit("close", why);
  }
  send(d: unknown) {
    if (this.open) this.out(d);
  }
  close() {
    if (this.ended) return;
    this.bye();
    this.end();
  }
}

/** One socket to the room, with a heartbeat: a dead network never says so by itself. */
function socket(code: string, hello: unknown, onMsg: (m: any) => void, onDown: (closeCode: number) => void) {
  const ws = new WebSocket(`${relayBase()}/${code}`);
  let down = false;
  let missed = 0;
  const end = (closeCode: number) => {
    if (down) return;
    down = true;
    clearInterval(beat);
    ws.close();
    onDown(closeCode);
  };
  const beat = setInterval(() => {
    if (missed++ >= 3) return end(1006); // counted in beats, not seconds: a hidden tab's timers are slow
    if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }, 5000);
  ws.onopen = () => ws.send(JSON.stringify(hello));
  ws.onmessage = (e) => {
    missed = 0;
    if (!down && e.data !== "pong") onMsg(JSON.parse(e.data));
  };
  ws.onclose = (e) => end(e.code);
  return {
    send: (m: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(m)),
    close: () => end(1000),
  };
}

/** The relay's close code for a room nobody hosts. */
export const NO_HOST = 4004;

/** Phone side. "close" fires, with the close code, if the room has no host or the relay is unreachable. */
export function relayJoin(code: string, token: string): Conn {
  const c: RelayConn = new RelayConn({ token }, (d) => s.send(d), () => s.close());
  const s = socket(code, { token }, (m) => (c.open || c.start(), c.emit("data", m)), (why) => c.end(why));
  return c;
}

/** Host side: stays connected (retrying) until the returned function is called. */
export function relayHost(code: string, key: string, onConn: (c: Conn) => void, onOnline: (up: boolean) => void): () => void {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let s: ReturnType<typeof socket>;
  const phones = new Map<string, RelayConn>();
  const connect = () => {
    s = socket(
      code,
      { host: key },
      (m) => {
        if (m.ready) return onOnline(true);
        let c = phones.get(m.c);
        if (m.x) return phones.delete(m.c), c?.end();
        if (c) return c.emit("data", m.d);
        // a phone's first frame says who it is; the seat is given when it "opens"
        c = new RelayConn(m.d, (d) => s.send({ c: m.c, d }), () => (phones.delete(m.c), s.send({ c: m.c, x: 1 })));
        phones.set(m.c, c);
        onConn(c);
        c.start();
      },
      (closeCode) => {
        for (const c of phones.values()) c.end();
        phones.clear();
        onOnline(false);
        // 4001: another tab took this room over; 4003: the code belongs to someone else
        if (!stopped && closeCode !== 4001 && closeCode !== 4003) retry = setTimeout(connect, 2000);
      },
    );
  };
  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    s.close();
  };
}

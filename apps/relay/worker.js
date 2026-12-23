// Relay for phones whose network blocks a direct WebRTC link (mobile data, guest WiFi, strict
// routers): both sides open a WebSocket to wss://<relay>/<ROOM CODE> and one Durable Object per
// room passes JSON between them. Client: apps/web/src/relay.ts. Protocol, all text frames:
//   host's first frame     {host: key}      the first key owns the code, so nobody can take a room over
//   phone's first frame    {token, ...}     forwarded to the host like everything after it
//   server -> host         {ready: true} | {c, d} (phone c said d) | {c, x: 1} (phone c left)
//   host -> server         {c, d} (tell phone c) | {c, x: 1} (drop phone c)
//   phone <-> server       the bare d
//   "ping" -> "pong"       answered without waking the object
// Close codes: 4001 replaced by a newer host, 4003 refused, 4004 no host in this room.
import { DurableObject } from "cloudflare:workers";

const CODE = /^\/([A-HJ-NP-Z2-9]{5})$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_SOCKETS = 24;
const MAX_FRAME = 8192;
const MAX_PER_SEC = 120; // a phone sends about 30
const PHONE_SILENT_MS = 20_000; // pings come every 5 s
const HOST_SILENT_MS = 150_000; // browsers slow a hidden tab's timers to one a minute
const SWEEP_MS = 10_000;
const KEY_TTL_MS = 12 * 3600_000; // as long as the host keeps its session

export default {
  fetch(req, env) {
    const code = new URL(req.url).pathname.match(CODE)?.[1];
    if (!code) return new Response("Local Co-op Games relay");
    if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket only", { status: 426 });
    const origin = req.headers.get("Origin") ?? "";
    if (!LOCAL.test(origin) && !env.ORIGINS.split(" ").includes(origin)) return new Response("Origin not allowed", { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

export class RelayRoom extends DurableObject {
  rate = new WeakMap();

  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch() {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) return new Response("Room full", { status: 429 });
    const { 0: client, 1: ws } = new WebSocketPair();
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ id: crypto.randomUUID().slice(0, 8), role: "", at: Date.now() });
    await this.ctx.storage.setAlarm(Date.now() + SWEEP_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  find(test) {
    return this.ctx.getWebSockets().find((ws) => ws.readyState === 1 && test(ws.deserializeAttachment()));
  }
  host() {
    return this.find((a) => a.role === "host");
  }

  async webSocketMessage(ws, raw) {
    const now = Date.now();
    const r = this.rate.get(ws) ?? { from: now, n: 0 };
    if (now - r.from > 1000) (r.from = now), (r.n = 0);
    r.n++;
    this.rate.set(ws, r);
    const me = ws.deserializeAttachment();
    // the host talks to every phone: it gets a phone's allowance for each
    if (typeof raw !== "string" || raw.length > MAX_FRAME || r.n > MAX_PER_SEC * (me.role === "host" ? MAX_SOCKETS : 1)) return ws.close(4003, "refused");
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return ws.close(4003, "refused");
    }
    if (!m || typeof m !== "object") return ws.close(4003, "refused");

    if (me.role === "host") {
      const to = this.find((a) => a.role === "phone" && a.id === m.c);
      if (m.x) to?.close(1000, "closed by host");
      else to?.send(JSON.stringify(m.d));
      return;
    }
    if (!me.role && typeof m.host === "string") return this.claim(ws, me, m.host, now);
    const host = this.host();
    if (!host) return ws.close(4004, "no host");
    if (!me.role) ws.serializeAttachment({ ...me, role: "phone" });
    host.send(JSON.stringify({ c: me.id, d: m }));
  }

  /** A host takes the room: its first time, or again (page reload, WiFi blip) with the same key. */
  async claim(ws, me, key, now) {
    const owner = await this.ctx.storage.get("owner");
    if (key.length < 16 || key.length > 64 || (owner && owner.key !== key && now - owner.at < KEY_TTL_MS)) return ws.close(4003, "refused");
    await this.ctx.storage.put("owner", { key, at: now });
    for (const other of this.ctx.getWebSockets()) {
      const role = other.deserializeAttachment().role;
      if (other === ws || !role) continue;
      other.close(role === "host" ? 4001 : 4004, "new host"); // the new host does not know these phones: they come back
    }
    ws.serializeAttachment({ ...me, role: "host" });
    ws.send(JSON.stringify({ ready: true }));
  }

  webSocketClose(ws) {
    this.left(ws);
  }
  webSocketError(ws) {
    this.left(ws);
  }
  left(ws) {
    const me = ws.deserializeAttachment();
    if (me.role === "phone") this.host()?.send(JSON.stringify({ c: me.id, x: 1 }));
    else if (me.role === "host" && !this.find((a) => a.role === "host" && a.id !== me.id))
      for (const p of this.ctx.getWebSockets()) if (p !== ws && p.deserializeAttachment().role === "phone") p.close(4004, "no host");
  }

  /** Drop sockets that went silent (flat battery, lost signal: no close ever arrives); forget an unused room. */
  async alarm() {
    const now = Date.now();
    const all = this.ctx.getWebSockets();
    for (const ws of all) {
      const me = ws.deserializeAttachment();
      const seen = Math.max(me.at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
      if (now - seen < (me.role === "host" ? HOST_SILENT_MS : PHONE_SILENT_MS)) continue;
      this.left(ws);
      ws.serializeAttachment({ ...me, role: "gone" });
      ws.close(4003, "silent");
    }
    if (all.length) return this.ctx.storage.setAlarm(now + SWEEP_MS);
    const owner = await this.ctx.storage.get("owner");
    if (owner && now - owner.at < KEY_TTL_MS) return this.ctx.storage.setAlarm(owner.at + KEY_TTL_MS);
    await this.ctx.storage.deleteAll();
  }
}

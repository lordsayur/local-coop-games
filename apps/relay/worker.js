// Relay for phones whose network blocks a direct WebRTC link (mobile data, guest WiFi, strict
// routers): both sides open a WebSocket to wss://<relay>/<ROOM CODE> and one Durable Object per
// room passes JSON between them. Client: apps/web/src/relay.ts. Protocol, all text frames:
//   host's first frame     {host: key}      the first key owns the code, so nobody can take a room over
//   phone's first frame    {token, ...}     forwarded to the host like everything after it
//   server -> host         {ready: true} | {c, d} (phone c said d) | {c, x: 1} (phone c left)
//   host -> server         {c, d} (tell phone c) | {c, x: 1} (drop phone c)
//   phone <-> server       the bare d
//   "ping" -> "pong"       answered without waking the object
// The same Worker also turns the app's feedback form into GitHub issues: see `feedback` below.
// Close codes: 4001 replaced by a newer host, 4003 refused, 4004 no host in this room.
import { DurableObject } from "cloudflare:workers";

const CODE = /^\/([A-HJ-NP-Z2-9]{5})$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
// pages of the desktop app: feedback only (they never use this relay)
const LAN = /^http:\/\/(10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|169\.254(\.\d+){2})(:\d+)?$/;
const MAX_SOCKETS = 24;
const MAX_FRAME = 8192;
const MAX_PER_SEC = 120; // a phone sends about 30
const PHONE_SILENT_MS = 20_000; // pings come every 5 s
const HOST_SILENT_MS = 150_000; // browsers slow a hidden tab's timers to one a minute
const SWEEP_MS = 10_000;
const KEY_TTL_MS = 12 * 3600_000; // as long as the host keeps its session

const KINDS = { bug: ["Bug", ["bug"]], suggestion: ["Suggestion", ["enhancement"]], feedback: ["Feedback", []] }; // title, labels
const ISSUES_PER_DAY = 50; // from everyone together: more is spam, and the form then offers GitHub's own page
const ISSUES_PER_IP = 10; // a day; everyone at a party has the same address

export default {
  fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === "/feedback") return feedback(req, env);
    const code = pathname.match(CODE)?.[1];
    if (!code) return new Response("Local Co-op Games relay");
    if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket only", { status: 426 });
    const origin = req.headers.get("Origin") ?? "";
    if (!LOCAL.test(origin) && !env.ORIGINS.split(" ").includes(origin)) return new Response("Origin not allowed", { status: 403 });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(req);
  },
};

/** A code block no text can break out of: no @mentions, links, images or HTML from strangers. Wrapped, as GitHub does not. */
function fence(text) {
  const ticks = "`".repeat(Math.max(3, ...(text.match(/`+/g) ?? []).map((t) => t.length + 1)));
  return `${ticks}text\n${text.replace(/(.{1,90})(?:[ \t]+|\n|$)/g, "$1\n").trim()}\n${ticks}`;
}
const clean = (s, max) => (typeof s === "string" ? s.replace(/\r\n?/g, "\n").replace(/[^\P{C}\n\u200d]/gu, "").trim().slice(0, max).toWellFormed() : "");

/** POST {kind, title, text, games, place} (desktop apps up to 0.1.7 send no title or games) -> {url} of the new public issue. Needs the secret FEEDBACK_TOKEN (fine-grained, this repo, Issues: write). */
async function feedback(req, env) {
  const origin = req.headers.get("Origin") ?? "";
  if (!LOCAL.test(origin) && !LAN.test(origin) && !env.ORIGINS.split(" ").includes(origin)) return new Response("Origin not allowed", { status: 403 });
  const say = (status, m) => Response.json(m, { status, headers: { "Access-Control-Allow-Origin": origin, Vary: "Origin" } });
  if (req.method !== "POST") return say(405, { error: "POST only" });
  if (!(Number(req.headers.get("Content-Length") ?? NaN) <= MAX_FRAME)) return say(413, { error: "too long" });
  const m = await req.json().catch(() => null);
  const text = clean(m?.text, 2000);
  if (!text || !Object.hasOwn(KINDS, m.kind)) return say(400, { error: "bad message" });
  if (!env.FEEDBACK_TOKEN) return say(503, { error: "not set up" });
  const limit = env.FEEDBACK.get(env.FEEDBACK.idFromName("all"));
  if (!(await limit.allow(req.headers.get("CF-Connecting-IP") ?? ""))) return say(429, { error: "too many today" });

  const [name, labels] = KINDS[m.kind];
  const line = (clean(m.title, 200) || text).replace(/\s+/g, " ");
  const games = (Array.isArray(m.games) ? m.games : []).slice(0, 20).map((g) => clean(g, 40).replace(/\n/g, " ")).filter(Boolean);
  const topic = games.length ? `${games.length > 2 ? `${games.length} games` : games.join(", ")}: ` : "";
  const about = `${games.length ? `Game: ${games.join(", ")}\n` : ""}From: ${clean(m.place, 60).replace(/\n/g, " ") || "?"}\nBrowser: ${clean(req.headers.get("User-Agent"), 250) || "?"}`;
  const res = await fetch(`${env.GITHUB_API ?? "https://api.github.com"}/repos/${env.REPO}/issues`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.FEEDBACK_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2026-03-10", "User-Agent": "feedback-form" },
    body: JSON.stringify({
      title: `[${name}] ${topic}${line.length > 70 ? `${line.slice(0, 69).toWellFormed()}…` : line}`,
      body: `${fence(text)}\n\nSent by a player with the in-app form.\n\n${fence(about)}`,
      labels,
    }),
  }).catch((e) => ({ status: String(e) }));
  if (res.status !== 201) return console.error("GitHub refused the issue:", res.status), say(502, { error: "GitHub refused it" });
  return say(201, { url: (await res.json()).html_url });
}

/** Counts today's issues, in one place for the whole world. */
export class FeedbackLimit extends DurableObject {
  async allow(ip) {
    const day = new Date().toISOString().slice(0, 10);
    let s = await this.ctx.storage.get("today");
    if (s?.day !== day) s = { day, all: 0, by: {} };
    const mine = s.by[ip] ?? 0;
    if (s.all >= ISSUES_PER_DAY || mine >= ISSUES_PER_IP) return false;
    await this.ctx.storage.put("today", { day, all: s.all + 1, by: { ...s.by, [ip]: mine + 1 } });
    return true;
  }
}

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

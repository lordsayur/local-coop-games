// The whole "backend" of the offline build: serves the built web app and passes the controllers'
// messages on ONE port, so a phone that can open the page can also play. No WebRTC (its UDP is what
// hotspots and OS privacy settings block) and nothing from the internet.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import express from "express";
import { WebSocketServer } from "ws";

// Virtual adapters (docker, VMs, VPNs) have addresses phones cannot reach.
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vmenet|vboxnet|tailscale|tun|tap|wg|utun|zt|feth)|vethernet|virtualbox|vmware|hyper-v|wsl/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** How likely phones are on this address's network: lower is better. */
function rank(name, ip) {
  // this computer IS the hotspot: macOS Internet Sharing (bridge100; VMs use bridges too, from
  // 192.168.64 up), Windows Mobile hotspot, Linux NetworkManager
  if (/^bridge\d/.test(name)) return /^192\.168\.([0-9]|[1-5]\d)\.1$/.test(ip) ? 0 : 5;
  if (ip === "192.168.137.1" || /^10\.42\.\d+\.1$/.test(ip)) return 0;
  if (VIRTUAL.test(name)) return 5;
  if (/^172\.20\.10\./.test(ip)) return 1; // on an iPhone's hotspot
  if (ip.startsWith("169.254.")) return 4; // no address given: hardly ever reachable
  return PRIVATE.test(ip) ? 2 : 3;
}

/** Every address a phone might reach this computer at, best guess first. `LCG_HOST_IP` overrides it. */
export function addresses(nets = networkInterfaces()) {
  if (process.env.LCG_HOST_IP) return [process.env.LCG_HOST_IP];
  return Object.entries(nets)
    .flatMap(([name, list = []]) => list.filter((i) => i.family === "IPv4" && !i.internal).map((i) => ({ ip: i.address, r: rank(name, i.address) })))
    .sort((a, b) => a.r - b.r)
    .map((a) => a.ip);
}

/** True when the macOS firewall is on: it silently drops phones until this app is allowed. */
const firewallOn = () =>
  new Promise((resolve) => {
    if (process.platform !== "darwin") return resolve(false);
    execFile("/usr/libexec/ApplicationFirewall/socketfilterfw", ["--getglobalstate"], { timeout: 2000 }, (e, out) => resolve(!e && /State = [12]/.test(out)));
  });

const CODE = /^\/relay\/([A-HJ-NP-Z2-9]{5})$/;
const MAX_FRAME = 8192;
const MAX_SOCKETS = 24;
const PHONE_SILENT_MS = 20_000; // pings come every 5 s
const HOST_SILENT_MS = 150_000; // browsers slow a hidden tab's timers to one a minute

/** The same rooms and protocol as the online relay (documented in apps/relay/worker.js), kept in memory. */
function relay(server) {
  const rooms = new Map(); // code -> { key, host, phones: Map<id, ws>, sockets: Set<ws> }
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  let nextId = 1;
  const say = (ws, m) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    const code = req.url.match(CODE)?.[1];
    // only pages this server served: another website open on some device must not reach in
    let same = false;
    try {
      same = new URL(req.headers.origin).host === req.headers.host;
    } catch {
      /* no origin: not a browser page */
    }
    const room = rooms.get(code) ?? { key: "", host: undefined, phones: new Map(), sockets: new Set() };
    if (!code || !same || room.sockets.size >= MAX_SOCKETS) return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
    rooms.set(code, room);
    socket.setNoDelay(true); // stick input is tiny frames: do not let TCP batch them
    wss.handleUpgrade(req, socket, head, (ws) => connect(ws, room));
  });

  function connect(ws, room) {
    const id = String(nextId++);
    let role = "";
    ws.seen = Date.now();
    ws.limit = PHONE_SILENT_MS;
    room.sockets.add(ws);
    ws.on("error", () => {}); // "close" follows
    ws.on("message", (data, binary) => {
      ws.seen = Date.now();
      const raw = String(data);
      if (raw === "ping") return ws.send("pong");
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        /* refused below */
      }
      if (binary || !m || typeof m !== "object") return ws.close(4003, "refused");
      if (role === "host") {
        const to = room.phones.get(m.c);
        return m.x ? to?.close(1000, "closed by host") : say(to, m.d);
      }
      if (!role && typeof m.host === "string") {
        if (m.host.length < 16 || (room.key && room.key !== m.host)) return ws.close(4003, "refused");
        room.key = m.host;
        room.host?.close(4001, "new host");
        for (const p of room.phones.values()) p.close(4004, "new host"); // it does not know them: they come back
        room.phones.clear();
        room.host = ws;
        role = "host";
        ws.limit = HOST_SILENT_MS;
        return say(ws, { ready: true });
      }
      if (!room.host) return ws.close(4004, "no host");
      if (!role) {
        role = "phone";
        room.phones.set(id, ws);
      }
      if (room.phones.get(id) === ws) say(room.host, { c: id, d: m });
    });
    ws.on("close", () => {
      room.sockets.delete(ws);
      if (role === "phone" && room.phones.delete(id)) say(room.host, { c: id, x: 1 });
      if (role === "host" && room.host === ws) {
        room.host = undefined;
        for (const p of room.phones.values()) p.close(4004, "no host");
        room.phones.clear();
      }
    });
  }

  // a phone that lost its WiFi or battery never says goodbye
  const sweep = setInterval(() => {
    for (const [code, room] of rooms) {
      for (const ws of room.sockets) if (Date.now() - ws.seen > ws.limit) ws.terminate();
      if (!room.sockets.size && !room.key) rooms.delete(code); // someone guessed a code
    }
  }, 5000);
  return () => (clearInterval(sweep), wss.clients.forEach((ws) => ws.terminate()));
}

/** Start on `port` (falls back to any free port if it is taken). Resolves `{ port, url, close }`; `url` is for this computer. */
export function start(webDir, port = 8787) {
  const app = express();
  const server = createServer(app);
  let phoneSeen = false;
  const local = (req) => {
    const ip = req.socket.remoteAddress ?? "";
    return ip.startsWith("127.") || Object.values(networkInterfaces()).some((l) => l?.some((i) => i.address === ip));
  };
  // Asked by the host screen every few seconds: the network can change while the app is open.
  app.get("/lan.json", async (req, res) => {
    if (!local(req)) return res.sendStatus(403);
    res.set("Cache-Control", "no-store").json({ port: server.address().port, ips: addresses(), phoneSeen, firewall: await firewallOn() });
  });
  // The mark that tells the web app it is on this server, whatever address or link it was opened with.
  const page = readFileSync(join(webDir, "index.html"), "utf8").replace("<head>", '<head><meta name="lcg-lan" content="1">');
  app.get(["/", "/index.html"], (req, res) => {
    if (!local(req)) phoneSeen = true;
    res.set("Cache-Control", "no-store").type("html").send(page);
  });
  app.use(express.static(webDir, { index: false }));
  const stopRelay = relay(server);
  return new Promise((resolve, reject) => {
    const listen = (p) => {
      server.once("error", (e) => (e.code === "EADDRINUSE" && p ? listen(0) : reject(e)));
      server.listen(p, "0.0.0.0", () => {
        const { port } = server.address();
        resolve({ port, url: `http://localhost:${port}/`, close: () => (stopRelay(), server.close()) });
      });
    };
    listen(port);
  });
}

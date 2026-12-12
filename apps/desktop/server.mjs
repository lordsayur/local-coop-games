// The whole "backend" of the offline build: serves the built web app and a PeerJS signalling
// server on ONE port, so phones on the same WiFi need nothing from the internet.
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import express from "express";
import { ExpressPeerServer } from "peer";

// Virtual adapters (docker, VMs, VPNs) have addresses phones cannot reach.
const VIRTUAL = /^(docker|br-|veth|virbr|vmnet|vboxnet|tailscale|tun|tap|wg|utun|zt)/i;
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/**
 * The machine's WiFi/LAN address, which is what phones must be able to reach. `LCG_HOST_IP`
 * overrides it. Otherwise: a private-range address on a real adapter, then any non-virtual one.
 */
export const lanIp = () => {
  if (process.env.LCG_HOST_IP) return process.env.LCG_HOST_IP;
  const all = Object.entries(networkInterfaces()).flatMap(([name, list = []]) =>
    list.filter((i) => i.family === "IPv4" && !i.internal).map((i) => ({ name, ip: i.address })),
  );
  const real = all.filter((a) => !VIRTUAL.test(a.name));
  return (real.find((a) => PRIVATE.test(a.ip)) ?? real[0] ?? all.find((a) => PRIVATE.test(a.ip)) ?? all[0])?.ip ?? "localhost";
};

/** Start on `port` (falls back to any free port if it is taken). Resolves `{ port, ip, url, close }`. */
export function start(webDir, port = 8787) {
  const app = express();
  const server = createServer(app);
  // peerjs client with host:port and no path asks for /peerjs?key=...; mount the signalling there
  app.use(express.static(webDir)); // first: the peer app answers (and 404s) everything it is given
  app.use(ExpressPeerServer(server, { path: "/", allow_discovery: false }));
  return new Promise((resolve, reject) => {
    const listen = (p) => {
      server.once("error", (e) => (e.code === "EADDRINUSE" && p ? listen(0) : reject(e)));
      server.listen(p, "0.0.0.0", () => {
        const { port } = server.address();
        const ip = lanIp();
        resolve({ port, ip, url: `http://${ip}:${port}/?peer=${ip}:${port}`, close: () => server.close() });
      });
    };
    listen(port);
  });
}

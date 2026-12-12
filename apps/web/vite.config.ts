import { defineConfig, type Plugin } from "vite";

// Dev only. The Cloudflare tunnel caches *.css (and other static extensions) for 4 hours no
// matter what Vite sends, so a browser kept running a stale stylesheet against fresh JS.
// `no-store` is the one directive Cloudflare will not override. Set at the last moment
// because Vite writes its own Cache-Control just before the response goes out.
const noStore: Plugin = {
  name: "no-store",
  configureServer: (server) => {
    server.middlewares.use((_req, res, next) => {
      const writeHead = res.writeHead;
      res.writeHead = function (this: typeof res, ...args: Parameters<typeof writeHead>) {
        res.setHeader("Cache-Control", "no-store");
        return writeHead.apply(this, args);
      } as typeof writeHead;
      next();
    });
  },
};

export default defineConfig({
  plugins: [noStore],
  // Relative asset paths: works from a subpath (GitHub Pages), file:// and Electron.
  base: "./",
  server: {
    // Listen on all interfaces so cloudflared inside the devcontainer can reach it.
    // No ports are published to the host.
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    // cloudflared serves the app on <name>.lordsayur.fyi.
    allowedHosts: [".lordsayur.fyi", ".localhost"],
  },
});

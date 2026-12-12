import { defineConfig } from "vite";

export default defineConfig({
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

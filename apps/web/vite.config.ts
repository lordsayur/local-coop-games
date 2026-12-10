import { defineConfig } from "vite";

export default defineConfig({
  server: {
    // Listen on all interfaces so routeup inside the devcontainer can reach it.
    // No ports are published to the host.
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    // routeup serves the app on <name>.try.routeup.dev and <name>.localhost.
    allowedHosts: [".routeup.dev", ".localhost"],
  },
});

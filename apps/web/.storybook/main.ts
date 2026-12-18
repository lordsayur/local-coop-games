import type { StorybookConfig } from "@storybook/html-vite";

// One Storybook for every game: it loads stories/*/ (each game's folder plus the shared kit). Port 6006.

const config: StorybookConfig = {
  framework: "@storybook/html-vite",
  stories: [`../stories/**/*.stories.ts`],
  // Loopback only: cloudflared runs in the same container, so nothing else can reach it. Storybook's
  // server channel can write files in the project and has no auth, so the tunnel hides it (see AGENTS.md).
  core: { disableTelemetry: true, allowedHosts: [".lordsayur.fyi", "localhost", "127.0.0.1"] },
  viteFinal: (c) => ({
    ...c,
    // vite.config.ts already sets no-store, which the Cloudflare cache needs
    server: { ...c.server, host: "127.0.0.1", allowedHosts: [".lordsayur.fyi", "localhost", "127.0.0.1"] },
  }),
};
export default config;

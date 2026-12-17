import type { StorybookConfig } from "@storybook/html-vite";

// One Storybook per game: `GAME=coin-clash storybook dev` loads only stories/coin-clash/*.
// The port per game is in package.json (`storybook:<game>`); the tunnel hostname is `<game>-storybook.lordsayur.fyi`.
const game = process.env.GAME ?? "coin-clash";

const config: StorybookConfig = {
  framework: "@storybook/html-vite",
  stories: [`../stories/shared/*.stories.ts`, `../stories/${game}/*.stories.ts`], // shared = the prototype kit, in every game's Storybook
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

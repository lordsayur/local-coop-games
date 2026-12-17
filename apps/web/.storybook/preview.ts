import type { Preview } from "@storybook/html-vite";
import "../src/style.css";
import { teardown } from "../stories/harness";

document.documentElement.dataset.theme = "dark";

const preview: Preview = {
  parameters: { layout: "fullscreen", controls: { expanded: true } },
  // a game's host view owns a WebGL renderer and a frame loop: stop them when the story goes away
  beforeEach: () => teardown,
};
export default preview;

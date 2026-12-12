// No window: just serve the built web app + PeerJS (headless machines, and the e2e checks).
import { fileURLToPath } from "node:url";
import { start } from "./server.mjs";

const { url } = await start(fileURLToPath(new URL("../web/dist", import.meta.url)), +(process.env.PORT ?? 8787));
console.log(url);

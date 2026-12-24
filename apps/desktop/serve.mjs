// No window: just serve the built web app and its relay (headless machines, and the e2e checks).
import { fileURLToPath } from "node:url";
import { addresses, start } from "./server.mjs";

const { url, port } = await start(fileURLToPath(new URL("../web/dist", import.meta.url)), +(process.env.PORT ?? 8787));
console.log(`this computer: ${url}\nphones: ${addresses().map((ip) => `http://${ip}:${port}/`).join(" or ")}`);

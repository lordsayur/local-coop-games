// Electron shell: start the local server, open the host screen on it. The window loads the LAN
// address (not localhost) so the QR code phones scan points at an address they can reach.
import { app, BrowserWindow, Menu } from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { start } from "./server.mjs";

const webDir = app.isPackaged ? join(process.resourcesPath, "web") : fileURLToPath(new URL("../web/dist", import.meta.url));
let server;

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  server = await start(webDir);
  const win = new BrowserWindow({ width: 1280, height: 800, backgroundColor: "#0b0e18", autoHideMenuBar: true });
  win.maximize();
  win.loadURL(server.url);
});
app.on("window-all-closed", () => app.quit());
app.on("quit", () => server?.close());

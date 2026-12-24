// Electron shell: start the local server, open the host screen on it. The window uses localhost, which
// works whatever the network does; the QR code gets its address from the server (/lan.json).
import { app, BrowserWindow, Menu, powerSaveBlocker, shell } from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { start } from "./server.mjs";

const webDir = app.isPackaged ? join(process.resourcesPath, "web") : fileURLToPath(new URL("../web/dist", import.meta.url));
let server;

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  server = await start(webDir);
  powerSaveBlocker.start("prevent-display-sleep"); // nobody touches this computer while playing on phones
  const win = new BrowserWindow({ width: 1280, height: 800, backgroundColor: "#0b0e18", autoHideMenuBar: true, webPreferences: { backgroundThrottling: false } });
  win.maximize();
  // links to GitHub belong in the real browser, where the person is signed in; nothing else opens windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://github.com/")) shell.openExternal(url);
    return { action: "deny" };
  });
  win.loadURL(server.url);
});
app.on("window-all-closed", () => app.quit());
app.on("quit", () => server?.close());

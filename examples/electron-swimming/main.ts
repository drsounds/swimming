// The main process: owns the app's life cycle and does the work windows ask for.
import { app, BrowserWindow, ipcMain } from "swimming-deno/electron";

ipcMain.handle("system-info", () => `Deno ${Deno.version.deno} on ${Deno.build.os}`);

await app.whenReady();
const window = new BrowserWindow({ title: "Electron-like Swimming", width: 480, height: 420 });
await window.loadFile(new URL("./App.tsx", import.meta.url));

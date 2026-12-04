import { app, BrowserWindow } from "../../../electron.ts";

app.on("will-quit", () => console.log("will-quit"));
await app.whenReady();
const window = new BrowserWindow({ show: false });
await window.loadFile("Closer.tsx");

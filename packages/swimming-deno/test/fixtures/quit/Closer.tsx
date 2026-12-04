import { getCurrentWindow } from "../../../renderer.ts";

console.log("from renderer");
setTimeout(() => getCurrentWindow().close(), 50);

// An Electron-like main process for Swimming: `app`, `BrowserWindow` and `ipcMain`. Every window is a
// renderer process (renderer.ts) with its own Deno runtime and native window.
import { EventEmitter } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isAbsolute, resolve } from "node:path";
import { decode, describe, encode, lines, MARKER, RENDERER_ENV, type ToMain, type ToRenderer } from "./ipc.ts";
import { runRenderer } from "./renderer.ts";

// A compiled app can only start itself again, so its renderer processes arrive here. This never
// returns, which keeps the importing main script from running in them.
if (Deno.build.standalone && Deno.env.get(RENDERER_ENV)) await runRenderer();

export interface BrowserWindowOptions {
  title?: string;
  width?: number;
  height?: number;
  /** `false` lays out and renders without opening a window. */
  show?: boolean;
}

export interface IpcMainEvent {
  sender: WebContents;
  /** Sends a message back to the window the event came from. */
  reply(channel: string, ...args: unknown[]): void;
}

// deno-lint-ignore no-explicit-any
type Handler = (event: IpcMainEvent, ...args: any[]) => unknown;

class IpcMain extends EventEmitter {
  #handlers = new Map<string, Handler>();

  /** Answers `ipcRenderer.invoke(channel)` with what `handler` returns or resolves to. */
  handle(channel: string, handler: Handler): void {
    if (this.#handlers.has(channel)) throw new Error(`there is already a handler for '${channel}'`);
    this.#handlers.set(channel, handler);
  }

  removeHandler(channel: string): void {
    this.#handlers.delete(channel);
  }

  /** @internal */
  async answer(event: IpcMainEvent, channel: string, args: unknown[]): Promise<unknown> {
    const handler = this.#handlers.get(channel);
    if (!handler) throw new Error(`no handler registered for '${channel}'`);
    return await handler(event, ...args);
  }
}

export const ipcMain = new IpcMain();

const windows = new Map<number, BrowserWindow>();
let nextWindow = 1;

class App extends EventEmitter {
  #ready = false;
  #whenReady: Promise<void>;
  #quitting?: Promise<void>;

  constructor() {
    super();
    this.#whenReady = new Promise((done) =>
      queueMicrotask(() => {
        this.#ready = true;
        done();
        this.emit("ready");
      })
    );
  }

  whenReady(): Promise<void> {
    return this.#whenReady;
  }

  isReady(): boolean {
    return this.#ready;
  }

  /** The directory of the main script; relative `loadFile` paths start here. */
  getAppPath(): string {
    return fileURLToPath(new URL(".", Deno.mainModule));
  }

  /** Closes every window and exits. A "before-quit" listener can call `preventDefault()`. */
  quit(): void {
    if (this.#quitting) return;
    let prevented = false;
    this.emit("before-quit", { preventDefault: () => prevented = true });
    if (prevented) return;
    this.#quitting = (async () => {
      await Promise.all([...windows.values()].map((window) => window.closeAndWait()));
      this.emit("will-quit");
      this.exit(0);
    })();
  }

  /** Exits at once; renderer processes notice and exit too. */
  exit(code = 0): never {
    this.emit("quit", {}, code);
    Deno.exit(code);
  }

  /** @internal */
  windowClosed(): void {
    if (windows.size || this.#quitting) return;
    // As in Electron, an app that does not listen quits with its last window.
    if (this.listenerCount("window-all-closed")) this.emit("window-all-closed");
    else this.quit();
  }
}

export const app = new App();

type Request =
  | Omit<Extract<ToRenderer, { type: "capture" }>, "id">
  | Omit<Extract<ToRenderer, { type: "input" }>, "id">;

interface Deferred {
  resolve(): void;
  reject(error: Error): void;
}

/** The main process side of a renderer. Emits "did-finish-load", "did-fail-load" and "render-process-gone". */
class WebContents extends EventEmitter {
  constructor(readonly id: number, private readonly post: (message: ToRenderer) => void) {
    super();
  }

  /** Delivered to `ipcRenderer.on(channel)`. Dropped if nothing listens yet, e.g. before React effects run. */
  send(channel: string, ...args: unknown[]): void {
    this.post({ type: "send", channel, args });
  }

  /** @internal */
  request: (message: Request) => Promise<void> = () => Promise.reject(new Error("not connected"));

  /** Acts like the pointer at (x, y). */
  sendInputEvent(event: { type: "click" | "mouseDown" | "mouseUp"; x: number; y: number }): Promise<void> {
    const kind = event.type.toLowerCase() as "click" | "mousedown" | "mouseup";
    return this.request({ type: "input", event: kind, x: event.x, y: event.y });
  }
}

/** A native window running React in its own process. Emits "ready-to-show", "resize" and "closed". */
export class BrowserWindow extends EventEmitter {
  readonly id: number;
  readonly webContents: WebContents;

  #child: Deno.ChildProcess;
  #input: WritableStreamDefaultWriter<Uint8Array>;
  #size: [number, number];
  #destroyed = false;
  #loading?: Deferred;
  #loaded = false;
  #requests = new Map<number, Deferred>();
  #nextRequest = 1;
  #exited: Promise<void>;

  static getAllWindows(): BrowserWindow[] {
    return [...windows.values()];
  }

  static fromId(id: number): BrowserWindow | null {
    return windows.get(id) ?? null;
  }

  constructor(options: BrowserWindowOptions = {}) {
    super();
    this.id = nextWindow++;
    this.#size = [options.width ?? 800, options.height ?? 600];

    const env = Deno.env.toObject();
    delete env.SWIMMING_OUT; // handled here, once the app has loaded
    env[RENDERER_ENV] = "1";
    this.#child = new Deno.Command(Deno.execPath(), {
      args: Deno.build.standalone ? [] : ["run", "--allow-all", new URL("./renderer_main.ts", import.meta.url).href],
      env,
      clearEnv: true,
      stdin: "piped",
      stdout: "piped",
      stderr: "inherit",
    }).spawn();
    this.#input = this.#child.stdin.getWriter();

    this.webContents = new WebContents(this.id, (message) => this.#post(message));
    this.webContents.request = (message) => this.#request(message);
    windows.set(this.id, this);
    this.#post({
      type: "init",
      title: options.title,
      width: options.width,
      height: options.height,
      headless: options.show === false ? true : undefined,
    });
    this.#exited = this.#serve();
  }

  /**
   * Loads a module (.tsx, .ts, .jsx, .mjs) or a .js bundle into the window. A relative path starts at
   * `app.getAppPath()`. A window loads once; open another window to load something else.
   * With SWIMMING_OUT set, saves one frame there and closes the window.
   */
  loadFile(path: string | URL): Promise<void> {
    if (path instanceof URL) return this.loadURL(path.href);
    const absolute = isAbsolute(path) ? path : resolve(app.getAppPath(), path);
    return this.loadURL(pathToFileURL(absolute).href);
  }

  /** Like `loadFile`, for a file: URL, or a web address that serves a vite-plugin-swimming bundle. */
  async loadURL(url: string): Promise<void> {
    this.#assertAlive();
    if (this.#loading || this.#loaded) throw new Error("this window has already loaded its content");
    const parsed = new URL(url).href;
    await new Promise<void>((resolve, reject) => {
      this.#loading = { resolve, reject };
      this.#post({ type: "load", url: parsed });
    });
    const out = Deno.env.get("SWIMMING_OUT");
    if (out !== undefined) {
      await new Promise((done) => setTimeout(done, 100)); // let the app mount
      await Deno.writeFile(out, await this.capturePage());
      this.close();
    }
  }

  /** The current layout as PNG bytes. The software rasterizer does not draw text glyphs. */
  async capturePage(): Promise<Uint8Array> {
    const path = await Deno.makeTempFile({ suffix: ".png" });
    try {
      await this.#request({ type: "capture", path });
      return await Deno.readFile(path);
    } finally {
      await Deno.remove(path);
    }
  }

  getSize(): [number, number] {
    return [...this.#size];
  }

  isDestroyed(): boolean {
    return this.#destroyed;
  }

  /** Asks the window to close; "closed" follows. */
  close(): void {
    if (this.#destroyed) return;
    this.#post({ type: "close" });
    const timer = setTimeout(() => this.destroy(), 5000); // a renderer stuck in a loop
    this.#exited.finally(() => clearTimeout(timer));
  }

  /** Ends the renderer process without asking. */
  destroy(): void {
    if (this.#destroyed) return;
    try {
      this.#child.kill();
    } catch {
      // it has exited already
    }
  }

  /** @internal */
  closeAndWait(): Promise<void> {
    this.close();
    return this.#exited;
  }

  #assertAlive(): void {
    if (this.#destroyed) throw new Error("the window has been closed");
  }

  #post(message: ToRenderer): void {
    this.#assertAlive();
    const bytes = new TextEncoder().encode(`${encode(message)}\n`);
    this.#input.write(bytes).catch(() => {}); // a dead renderer is reported by #serve
  }

  #request(message: Request): Promise<void> {
    return new Promise((resolve, reject) => {
      const id = this.#nextRequest++;
      this.#post({ ...message, id });
      this.#requests.set(id, { resolve, reject });
    });
  }

  /** Reads the renderer until it exits. */
  async #serve(): Promise<void> {
    try {
      for await (const line of lines(this.#child.stdout)) {
        const marker = line.indexOf(MARKER);
        const output = marker < 0 ? line + "\n" : line.slice(0, marker);
        if (output) await Deno.stdout.write(new TextEncoder().encode(output)).catch(() => {});
        if (marker < 0) continue;
        try {
          this.#receive(decode<ToMain>(line.slice(marker + MARKER.length)));
        } catch (error) {
          console.error("swimming:", error); // a failing listener must not lose the window
        }
      }
    } finally {
      const { code } = await this.#child.status;
      this.#finish(code);
    }
  }

  #receive(message: ToMain): void {
    switch (message.type) {
      case "loaded": {
        const loading = this.#loading;
        this.#loading = undefined;
        this.#loaded = true;
        if (message.error === undefined) {
          loading?.resolve();
          this.webContents.emit("did-finish-load");
          this.emit("ready-to-show");
        } else {
          loading?.reject(new Error(message.error));
          this.webContents.emit("did-fail-load", {}, message.error);
        }
        break;
      }
      case "send":
        if (ipcMain.listenerCount(message.channel)) ipcMain.emit(message.channel, this.#event(), ...message.args);
        break;
      case "invoke": {
        const { id, channel } = message;
        const reply = (result: { value?: unknown; error?: string }) => {
          if (!this.#destroyed) this.#post({ type: "reply", id, ...result });
        };
        ipcMain.answer(this.#event(), channel, message.args)
          .then((value) => reply({ value }))
          .catch((error) => reply({ error: `Error invoking remote method '${channel}': ${error}` }));
        break;
      }
      case "done": {
        const pending = this.#requests.get(message.id);
        this.#requests.delete(message.id);
        if (message.error === undefined) pending?.resolve();
        else pending?.reject(new Error(message.error));
        break;
      }
      case "resize":
        this.#size = [message.width, message.height];
        this.emit("resize");
        break;
      case "failed":
        console.error("swimming: renderer failed:", message.error);
        break;
    }
  }

  #event(): IpcMainEvent {
    const sender = this.webContents;
    return { sender, reply: (channel, ...args) => void (this.#destroyed || sender.send(channel, ...args)) };
  }

  #finish(code: number): void {
    this.#destroyed = true;
    this.#input.close().catch(() => {});
    const gone = new Error(`the window closed${code ? ` (renderer exit code ${code})` : ""}`);
    this.#loading?.reject(gone);
    this.#loading = undefined;
    for (const pending of this.#requests.values()) pending.reject(gone);
    this.#requests.clear();
    windows.delete(this.id);
    try {
      if (code) this.webContents.emit("render-process-gone", {}, { exitCode: code });
      this.emit("closed");
      app.windowClosed();
    } catch (error) {
      console.error("swimming:", describe(error));
    }
  }
}

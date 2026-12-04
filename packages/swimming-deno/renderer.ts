// The renderer process of swimming-deno/electron: owns one native window, imports the app's TSX with
// Deno (or evaluates a bundle) and talks to the main process through `ipcRenderer`.
import { EventEmitter } from "node:events";
import { createElement, isValidElement, type ReactNode } from "react";
import { createRoot } from "swimming-react";
import { Window } from "./mod.ts";
import { decode, describe, encode, lines, MARKER, RENDERER_ENV, type ToMain, type ToRenderer } from "./ipc.ts";

export interface IpcRendererEvent {
  sender: IpcRenderer;
}

let connected = false;
let window: Window | undefined;
let nextInvoke = 1;
const invocations = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();

function post(message: ToMain): void {
  if (!connected) throw new Error("not in a renderer process: load this module with BrowserWindow.loadFile");
  const bytes = new TextEncoder().encode(`${MARKER}${encode(message)}\n`);
  for (let written = 0; written < bytes.length;) written += Deno.stdout.writeSync(bytes.subarray(written));
}

/** Messages to and from `ipcMain`. Listen with `on(channel, (event, ...args) => {})`. */
class IpcRenderer extends EventEmitter {
  send(channel: string, ...args: unknown[]): void {
    post({ type: "send", channel, args });
  }

  /** Resolves with what the `ipcMain.handle` handler of `channel` returns. */
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
    return new Promise((resolve, reject) => {
      const id = nextInvoke++;
      post({ type: "invoke", id, channel, args });
      invocations.set(id, { resolve: resolve as (value: unknown) => void, reject });
    });
  }
}

export const ipcRenderer = new IpcRenderer();

/** The window of this renderer process, e.g. to close it or to listen for "resize". */
export function getCurrentWindow(): Window {
  if (!window) throw new Error("not in a renderer process: load this module with BrowserWindow.loadFile");
  return window;
}

/**
 * Loads what the main process asked for. Modules (.tsx, .ts, .jsx, .mjs) are imported by Deno; a
 * default export that is a component or element is mounted, otherwise the module mounts itself with
 * `createRoot()`. A .js file or a web address is a vite-plugin-swimming bundle, run as a classic script.
 */
async function load(url: string): Promise<void> {
  const target = new URL(url);
  if (target.protocol !== "file:" || /\.c?js$/i.test(target.pathname)) {
    let code: string;
    if (target.protocol === "file:") {
      code = await Deno.readTextFile(target);
    } else {
      const response = await fetch(target);
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      code = await response.text();
    }
    (0, eval)(code);
    return;
  }
  const exported = (await import(url)).default;
  if (isValidElement(exported)) createRoot(getCurrentWindow().native).render(exported);
  else if (typeof exported === "function" || typeof exported?.$$typeof === "symbol") {
    createRoot(getCurrentWindow().native).render(createElement(exported) as ReactNode);
  }
}

function open(options: Extract<ToRenderer, { type: "init" }>): void {
  window = new Window(options);
  window.addEventListener("resize", (event) => {
    post({ type: "resize", ...(event as CustomEvent<{ width: number; height: number }>).detail });
  });
  window.closed.then(() => Deno.exit(0), fail);
}

function fail(error: unknown): never {
  post({ type: "failed", error: describe(error) });
  Deno.exit(1);
}

function handle(message: ToRenderer): void {
  switch (message.type) {
    case "init":
      open(message);
      break;
    case "load":
      // Not awaited: the module may wait for replies that arrive through this loop.
      load(message.url).then(
        () => post({ type: "loaded" }),
        (error) => post({ type: "loaded", error: describe(error) }),
      );
      break;
    case "send":
      try {
        if (ipcRenderer.listenerCount(message.channel)) {
          ipcRenderer.emit(message.channel, { sender: ipcRenderer }, ...message.args);
        }
      } catch (error) {
        console.error("swimming:", error);
      }
      break;
    case "reply": {
      const pending = invocations.get(message.id);
      invocations.delete(message.id);
      if (message.error === undefined) pending?.resolve(message.value);
      else pending?.reject(new Error(message.error));
      break;
    }
    case "capture":
    case "input":
      try {
        if (message.type === "capture") getCurrentWindow().screenshot(message.path);
        else getCurrentWindow().pointer(message.event, message.x, message.y);
        post({ type: "done", id: message.id });
      } catch (error) {
        post({ type: "done", id: message.id, error: describe(error) });
      }
      break;
    case "close":
      getCurrentWindow().close();
      break;
  }
}

/** As in a browser, an error nothing caught is reported and the window stays. */
function keepAlive(event: Event): void {
  event.preventDefault();
  const { reason, error } = event as Partial<PromiseRejectionEvent & ErrorEvent>;
  console.error("swimming: uncaught", describe(reason ?? error));
}

/** Serves the main process until the window closes, then exits. */
export async function runRenderer(): Promise<never> {
  connected = true;
  addEventListener("unhandledrejection", keepAlive);
  addEventListener("error", keepAlive);
  Deno.env.delete(RENDERER_ENV); // not for processes the app starts
  try {
    for await (const line of lines(Deno.stdin.readable)) handle(decode<ToRenderer>(line));
  } catch (error) {
    fail(error);
  }
  Deno.exit(0); // the main process is gone
}

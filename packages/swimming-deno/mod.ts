// Swimming for Deno: native windows for React/TSX apps, with Deno as the JavaScript runtime
// instead of the embedded QuickJS, and no browser engine.
import type { SwimmingNative } from "swimming-react";
import { EVENT, type Library, load } from "./ffi.ts";

export type { SwimmingNative };
export type PointerType = "click" | "mousedown" | "mouseup";

export interface WindowOptions {
  title?: string;
  width?: number;
  height?: number;
  /** Lay out and render without opening a window. Also set by SWIMMING_HEADLESS or SWIMMING_OUT. */
  headless?: boolean;
  /** The swimming_native library; defaults to SWIMMING_LIB or the one built into this package. */
  libraryPath?: string | URL;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const utf8 = (s: string) => encoder.encode(s);

function env(name: string): string | undefined {
  return Deno.permissions.querySync({ name: "env", variable: name }).state === "granted"
    ? Deno.env.get(name)
    : undefined;
}

function size(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 16384 ? n : fallback;
}

function message(read: (buffer: Uint8Array<ArrayBuffer>, capacity: number) => number): string {
  const buffer = new Uint8Array(4096);
  return decoder.decode(buffer.subarray(0, read(buffer, buffer.length)));
}

let current: Window | undefined;

/**
 * A native window and its shadow tree. Mount React into it with `createRoot(window.native)`.
 * Dispatches "click", "mousedown", "mouseup", "resize" and "close" events.
 * One window can be open at a time, and a process can open only one native window in its life
 * (headless windows are not limited).
 */
export class Window extends EventTarget {
  /** The command API swimming-react drives; also installed as `__SWIMMING_NATIVE__`. */
  readonly native: SwimmingNative;
  /** Resolves when the window has closed; rejects if it failed. */
  readonly closed: Promise<void>;
  readonly headless: boolean;

  #lib: Library;
  #handle: number;
  #open = true;
  #event = new Float64Array(3);
  #settle!: (error?: Error) => void;

  constructor(options: WindowOptions = {}) {
    super();
    if (current) throw new Error("a Swimming window is already open");
    const out = env("SWIMMING_OUT");
    this.headless = options.headless ?? (out !== undefined || env("SWIMMING_HEADLESS") !== undefined);
    this.#lib = load(options.libraryPath);
    this.#handle = this.#lib.swm_create(
      options.width ?? size(env("SWIMMING_WIDTH"), 800),
      options.height ?? size(env("SWIMMING_HEIGHT"), 600),
    );
    if (!this.#handle) throw this.#lastError();
    this.closed = new Promise((resolve, reject) => {
      this.#settle = (error) => error ? reject(error) : resolve();
    });
    this.native = this.#commands();

    if (!this.headless) {
      const title = utf8(options.title ?? "Swimming");
      if (this.#lib.swm_open_window(this.#handle, title, title.length) !== 0) {
        const error = this.#lastError();
        this.#lib.swm_destroy(this.#handle);
        throw error;
      }
      this.#pump();
    }
    current = this;
    (globalThis as { __SWIMMING_NATIVE__?: SwimmingNative }).__SWIMMING_NATIVE__ = this.native;

    if (out !== undefined) {
      // Like `swimming --out`: give the app time to mount, save one frame and close.
      setTimeout(() => {
        try {
          this.screenshot(out);
        } finally {
          this.close();
        }
      }, 100);
    }
  }

  /** Saves the current layout as a PNG. The software rasterizer does not draw text glyphs. */
  screenshot(path: string): void {
    this.#assertOpen();
    const bytes = utf8(path);
    this.#check(this.#lib.swm_save_png(this.#handle, bytes, bytes.length));
  }

  /** Acts like the pointer at (x, y), for automation and tests. */
  pointer(type: PointerType, x: number, y: number): void {
    this.#assertOpen();
    this.#check(this.#lib.swm_pointer(this.#handle, EVENT[type], x, y));
    if (!this.headless) return; // the pump delivers it
    for (;;) {
      const kind = this.#lib.swm_poll_event(this.#handle, 0, this.#event);
      if (kind <= EVENT.none) break;
      this.#deliver(kind);
    }
  }

  click(x: number, y: number): void {
    this.pointer("click", x, y);
  }

  close(): void {
    if (!this.#open) return;
    if (!this.headless) this.#lib.swm_close_window(this.#handle);
    this.#finish();
    if (this.headless) this.#lib.swm_destroy(this.#handle); // otherwise the pump does
  }

  #finish(error?: Error): void {
    if (!this.#open) return;
    this.#open = false;
    if (current === this) current = undefined;
    this.dispatchEvent(new Event("close"));
    this.#settle(error);
  }

  /** Waits for window events off the JavaScript thread, so Deno's event loop keeps running. */
  async #pump(): Promise<void> {
    try {
      while (this.#open) {
        const kind = await this.#lib.swm_wait_event(this.#handle, 100, this.#event);
        if (!this.#open || kind < 0) break;
        if (kind === EVENT.close) {
          const failure = message((b, n) => this.#lib.swm_window_error(this.#handle, b, n));
          this.#finish(failure ? new Error(failure) : undefined);
        } else if (kind !== EVENT.none) {
          this.#deliver(kind);
        }
      }
    } finally {
      this.#finish();
      this.#lib.swm_destroy(this.#handle);
    }
  }

  #deliver(kind: number): void {
    const [target, x, y] = this.#event;
    const type = (Object.keys(EVENT) as (keyof typeof EVENT)[]).find((k) => EVENT[k] === kind)!;
    try {
      if (kind === EVENT.resize) {
        this.dispatchEvent(new CustomEvent(type, { detail: { width: x, height: y } }));
      } else {
        // Installed by swimming-react: runs the React handlers of the hit node and its parents.
        (globalThis as { __SWIMMING_DISPATCH__?: (id: number, event: string) => void })
          .__SWIMMING_DISPATCH__?.(target, type);
        this.dispatchEvent(new CustomEvent(type, { detail: { target, x, y } }));
      }
    } catch (error) {
      console.error("swimming:", error); // a failing handler must not close the window
    }
  }

  #commands(): SwimmingNative {
    const lib = this.#lib;
    const handle = this.#handle;
    // React may still be unmounting after the window closed; those commands are dropped.
    const run = (command: () => number): number => this.#open ? this.#check(command()) : 0;
    return {
      createNode: (tag, style, props) => {
        const [t, s, p] = [utf8(tag), utf8(style), utf8(props)];
        return run(() => lib.swm_create_node(handle, t, t.length, s, s.length, p, p.length));
      },
      createText: (text) => {
        const t = utf8(text);
        return run(() => lib.swm_create_text(handle, t, t.length));
      },
      setText: (id, text) => {
        const t = utf8(text);
        run(() => lib.swm_set_text(handle, id, t, t.length));
      },
      updateNode: (id, style, props) => {
        const [s, p] = [utf8(style), utf8(props)];
        run(() => lib.swm_update_node(handle, id, s, s.length, p, p.length));
      },
      appendChild: (parent, child) => void run(() => lib.swm_append_child(handle, parent, child)),
      insertBefore: (parent, child, before) => void run(() => lib.swm_insert_before(handle, parent, child, before)),
      removeChild: (parent, child) => void run(() => lib.swm_remove_child(handle, parent, child)),
      commit: () => void run(() => lib.swm_commit(handle)),
    };
  }

  #assertOpen(): void {
    if (!this.#open) throw new Error("the Swimming window is closed");
  }

  #check(result: number): number {
    if (result < 0) throw this.#lastError();
    return result;
  }

  #lastError(): Error {
    return new Error(message((b, n) => this.#lib.swm_last_error(b, n)) || "Swimming native call failed");
  }
}

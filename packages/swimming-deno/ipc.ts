// The pipe between the main process (electron.ts) and a renderer process (renderer.ts): one message
// per line over the renderer's stdin and stdout, serialized like a structured clone.
import { Buffer } from "node:buffer";
import { deserialize, serialize } from "node:v8";

/** Set in the environment of renderer processes. */
export const RENDERER_ENV = "SWIMMING_RENDERER";

/** Marks a message on stdout; everything else a renderer prints is ordinary output. */
export const MARKER = "\x01swm:";

export type ToRenderer =
  | { type: "init"; title?: string; width?: number; height?: number; headless?: boolean }
  | { type: "load"; url: string }
  | { type: "send"; channel: string; args: unknown[] }
  | { type: "reply"; id: number; value?: unknown; error?: string }
  | { type: "capture"; id: number; path: string }
  | { type: "input"; id: number; event: "click" | "mousedown" | "mouseup"; x: number; y: number }
  | { type: "close" };

export type ToMain =
  | { type: "loaded"; error?: string }
  | { type: "send"; channel: string; args: unknown[] }
  | { type: "invoke"; id: number; channel: string; args: unknown[] }
  | { type: "done"; id: number; error?: string }
  | { type: "resize"; width: number; height: number }
  | { type: "failed"; error: string };

/** Throws, like Electron, for values that cannot be cloned, such as functions. */
export function encode(message: ToRenderer | ToMain): string {
  return serialize(message).toString("base64");
}

export function decode<T extends ToRenderer | ToMain>(text: string): T {
  return deserialize(Buffer.from(text, "base64")) as T;
}

export async function* lines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let parts: string[] = [];
  for await (const chunk of stream) {
    const [first, ...rest] = decoder.decode(chunk, { stream: true }).split("\n");
    parts.push(first);
    for (const next of rest) {
      yield parts.join("");
      parts = [next];
    }
  }
  const last = parts.join("") + decoder.decode();
  if (last) yield last;
}

export function describe(error: unknown): string {
  return error instanceof Error ? error.stack ?? error.message : String(error);
}

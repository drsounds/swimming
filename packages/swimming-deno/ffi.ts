// Deno FFI bindings of apps/swimming-native/swimming_native.cpp.

/** Event kinds; keep in step with the C++ enum. */
export const EVENT = { none: 0, click: 1, mousedown: 2, mouseup: 3, resize: 4, close: 5 } as const;

const waitEvent = { name: "swm_wait_event", parameters: ["u32", "u32", "buffer"], result: "i32" } as const;

const symbols = {
  swm_last_error: { parameters: ["buffer", "u32"], result: "u32" },
  swm_create: { parameters: ["f32", "f32"], result: "u32" },
  swm_destroy: { parameters: ["u32"], result: "void" },
  swm_create_node: { parameters: ["u32", "buffer", "u32", "buffer", "u32", "buffer", "u32"], result: "f64" },
  swm_create_text: { parameters: ["u32", "buffer", "u32"], result: "f64" },
  swm_set_text: { parameters: ["u32", "f64", "buffer", "u32"], result: "i32" },
  swm_update_node: { parameters: ["u32", "f64", "buffer", "u32", "buffer", "u32"], result: "i32" },
  swm_append_child: { parameters: ["u32", "f64", "f64"], result: "i32" },
  swm_insert_before: { parameters: ["u32", "f64", "f64", "f64"], result: "i32" },
  swm_remove_child: { parameters: ["u32", "f64", "f64"], result: "i32" },
  swm_commit: { parameters: ["u32"], result: "i32" },
  swm_pointer: { parameters: ["u32", "i32", "f32", "f32"], result: "i32" },
  swm_save_png: { parameters: ["u32", "buffer", "u32"], result: "i32" },
  swm_open_window: { parameters: ["u32", "buffer", "u32"], result: "i32" },
  swm_close_window: { parameters: ["u32"], result: "void" },
  swm_window_error: { parameters: ["u32", "buffer", "u32"], result: "u32" },
  swm_poll_event: waitEvent,
  swm_wait_event: { ...waitEvent, nonblocking: true },
} as const;

export type Library = Deno.DynamicLibrary<typeof symbols>["symbols"];

export function libraryName(os: typeof Deno.build.os = Deno.build.os): string {
  if (os === "windows") return "swimming_native.dll";
  return os === "darwin" ? "libswimming_native.dylib" : "libswimming_native.so";
}

/** Where the CMake build puts the library; `deno compile --include` embeds it from here. */
export const bundledLibrary = new URL(`./native/${libraryName()}`, import.meta.url);

function libraryOverride(): string | undefined {
  // Reading the environment is optional: apps compiled without --allow-env must not prompt.
  const allowed = Deno.permissions.querySync({ name: "env", variable: "SWIMMING_LIB" }).state === "granted";
  return allowed ? Deno.env.get("SWIMMING_LIB") : undefined;
}

let loaded: Library | undefined;

export function load(path?: string | URL): Library {
  if (loaded) return loaded;
  const target = path ?? libraryOverride() ?? bundledLibrary;
  try {
    loaded = Deno.dlopen(target, symbols).symbols;
  } catch (error) {
    throw new Error(
      `cannot load the Swimming native library from ${target}; build it with ` +
        `"cmake --build --preset windows" (or "default"), or set SWIMMING_LIB. ${error}`,
    );
  }
  return loaded;
}

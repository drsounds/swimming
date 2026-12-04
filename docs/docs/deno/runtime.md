---
sidebar_position: 1
---

# Running on Deno

Deno can run Swimming apps in place of the embedded QuickJS. `packages/swimming-deno` loads the
`swimming_native` shared library (tree, layout, painter and platform, no JavaScript engine) through
FFI, so apps get V8, native TSX and the Deno APIs.

Build the library and install the JavaScript dependencies first, as in
[Getting started](../getting-started). `swimming-deno` is not published to a registry, so apps live
inside a checkout of the repository.

## One window

```tsx
import { createRoot } from "swimming-react";
import { Window } from "swimming-deno";

const window = new Window({ title: "Hello", width: 800, height: 600 });
createRoot(window.native).render(<h1>Hello from Deno</h1>);
await window.closed;
Deno.exit(0);
```

The window runs on its own thread, so timers, promises and `fetch` keep working. A process can open
only one native window in its life; for more, use the [Electron-like API](./electron).

`Window` dispatches `click`, `mousedown`, `mouseup`, `resize` and `close` events, and has
`screenshot(path)`, `pointer(type, x, y)`, `click(x, y)` and `close()`.

## Commands

```sh
deno task example                      # run examples/hello-swimming directly from TSX, no Vite
deno task example:electron             # run the Electron-like example
deno task swimming App.tsx             # open one window for a component
deno task swimming bundle.js --out frame.png   # run a Vite bundle on Deno instead of QuickJS
deno task test:deno
```

`SWIMMING_OUT=frame.png` renders one frame headlessly and closes.

## Standalone executables

The `desktop` command wraps `deno compile`, with the native library embedded:

```sh
deno task example:desktop              # builds build/hello-swimming(.exe)
```

```text
deno run -A packages/swimming-deno/cli.ts desktop [--output=path] [--icon=app.ico] [--terminal]
    [deno compile flags] main.tsx
```

It reads `desktop.app.name`, `desktop.app.icons` and `desktop.output` from `deno.json` in the current
directory. It is not a backend of Deno's own `deno desktop`: there is no HTML engine, HMR, installer
format or auto-update.

## Limitations

- Native windows work on Windows only. Elsewhere only headless rendering is possible, and the library
  build is untested there.
- On Windows the requested size is that of the whole window, so the content area is smaller.
- The only input events are pointer clicks and button presses; there is no keyboard or text input.
- The `swimming-web-compat` polyfills are meant for QuickJS. Apps run directly by Deno do not load
  them, so use `MemoryRouter` rather than `BrowserRouter`.
- No cross-compiling: the embedded library is the one built for your system.
- `deno compile` embeds the whole root `node_modules` directory; the example executables are about
  160 MB.

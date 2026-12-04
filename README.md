# swimming

A native GUI runtime for React/TSX apps in C++17: **no web browser engine, no WebView, no DOM**.
This is the C++ / vcpkg port of the Rust `swimming` library.

```
TSX app (Vite bundle) -> swimming-web-compat (window/location/history/timers polyfills)
  -> swimming-react (React reconciler) -> __SWIMMING_NATIVE__ commands
  -> swimming-bridge (JavaScript via swimming-js) -> swimming-core (shadow tree, CSS, Yoga)
  -> swimming-render (painter) -> swimming-platform -> a platform module
```

## Modules

Each module is a git submodule with its own vcpkg port in `ports/`.

| Submodule | Role | Rust original |
| --- | --- | --- |
| `swimming-core` | Shadow tree command API, inline CSS, UA defaults, Yoga layout, hit testing | `swimming-core` (lightningcss, Taffy) |
| `swimming-render` | `Canvas` interface, painter, software rasterizer and PNG output | `swimming-render` (tiny-skia) |
| `swimming-js` | Engine-neutral `JsEngine` interface (header only) | `swimming-js` |
| `swimming-js-quickjs` | QuickJS backend (quickjs-ng) | `swimming-js-quickjs` (rquickjs) |
| `swimming-bridge` | `__SWIMMING_NATIVE__`, timers and jobs, pointer routing, bundle/HTML/HTTP loader (lexbor, libcurl) | `swimming-bridge` |
| `swimming-platform` | `Platform` / `Host` interfaces (header only, no OS code) | `GuiBackend` |
| `swimming-platform-shore` | Platform on the [Shore](https://github.com/drsounds/shore) framework, OS independent | egui / fastframe |
| `swimming-platform-win32` | Windows: Shore's WTL backend, Win32 timer, GDI text | |

Deno support lives in this repository: `apps/swimming-native` and `packages/swimming-deno` (see [Deno](#deno)).

This repository adds the `swimming` command line runtime (`apps/swimming`, vcpkg port `ports/swimming`) and the
TypeScript frontend (`packages/`, `examples/`).

## Documentation

The Docusaurus site is in `docs/`, including a Deno tutorial. It has its own dependencies:

```sh
npm install --prefix docs
npm run docs:dev                  # or docs:build
```

Pushing to `main` deploys it with GitHub Pages (`.github/workflows/deploy-docs.yml`).

## Build

Requirements: CMake 3.25+, vcpkg (`VCPKG_ROOT` set), a C++17 compiler and, on Windows, MSVC with the ATL component.

The Shore packages are taken from sibling checkouts (see `vcpkg-configuration.json`):

```
parent/
  swimming/            this repository
  shore/               github.com/drsounds/shore
  shore-backend-wtl/   github.com/drsounds/shore-backend-wtl (Windows)
```

```sh
git submodule update --init
cmake --preset windows            # "default" on other systems
cmake --build --preset windows
ctest --preset windows

npm install
npm run build:example
npm test
build/windows/Release/swimming examples/hello-swimming/dist/bundle.js
```

```
swimming <bundle.js|index.html|URL> [--out frame.png] [--width N] [--height N]
```

`--out` renders one frame headlessly. The Vite dev server works too:
`npm run dev -w hello-swimming -- --host 127.0.0.1`, then `swimming "http://127.0.0.1:5173/?swimming-native"`.

## Deno

Deno can run Swimming apps in place of the embedded QuickJS. `packages/swimming-deno` loads the `swimming_native`
shared library (`apps/swimming-native`: tree, layout, painter and platform, no JavaScript engine) through FFI, so
apps get V8 and the Deno APIs. The window runs on its own thread, so timers, promises and `fetch` keep working.
Requires Deno 2.9 (tested with 2.9.6); `cmake --build` and `npm install` as above.

```tsx
import { createRoot } from "swimming-react";
import { Window } from "swimming-deno";

const window = new Window({ title: "Hello", width: 800, height: 600 });
createRoot(window.native).render(<App />);
await window.closed;
Deno.exit(0);
```

```sh
deno task example                      # run examples/hello-swimming directly from TSX, no Vite
deno task example:desktop              # compile it to build/hello-swimming(.exe)
deno task swimming bundle.js --out frame.png   # a Vite bundle on Deno instead of QuickJS
deno task test:deno
```

`SWIMMING_OUT=frame.png` renders one frame headlessly (needs `--allow-env --allow-write`).

### Like Electron

`swimming-deno/electron` gives a main process `app`, `BrowserWindow` and `ipcMain`. Each window is a renderer
process of its own that imports your `.tsx` with Deno (no Vite, no bundling step) and renders it natively.

```ts
// main.ts
import { app, BrowserWindow, ipcMain } from "swimming-deno/electron";

ipcMain.handle("greet", (_event, name: string) => `Hello ${name}`);
await app.whenReady();
const window = new BrowserWindow({ title: "Hello", width: 480, height: 420 });
await window.loadFile("App.tsx"); // relative to main.ts
```

```tsx
// App.tsx: the default export is mounted into the window
import React, { useEffect, useState } from "react";
import { ipcRenderer } from "swimming-deno/renderer";

export default function App() {
  const [text, setText] = useState("");
  useEffect(() => void ipcRenderer.invoke<string>("greet", "Deno").then(setText), []);
  return <p>{text}</p>;
}
```

```sh
deno task example:electron                       # runs examples/electron-swimming, like "electron ."
deno task swimming App.tsx [--out frame.png]     # one window for a component, no main script
deno run -A packages/swimming-deno/cli.ts desktop --allow-all --include=App.tsx main.ts   # executable
```

- `loadFile` and `loadURL` import `.tsx`, `.ts`, `.jsx` and `.mjs` modules. A module without a component as its
  default export mounts itself with `createRoot()`. `.js` files and web addresses run as `vite-plugin-swimming`
  bundles.
- IPC: `ipcMain.on`/`handle`, `ipcRenderer.on`/`send`/`invoke` and `webContents.send`. Values are serialized like
  structured clones. `loadFile` can resolve before React effects have run, so fetch initial data with `invoke`.
- Also: `window-all-closed` (the app quits if nothing listens), `app.quit`, `BrowserWindow.getAllWindows`,
  `close`, `destroy`, `capturePage`, `webContents.sendInputEvent`, and `getCurrentWindow()` in renderers.
  `show: false` renders headlessly.
- This is a subset, not a drop-in replacement: no `preload`/`contextBridge`, `sendSync`, menus, dialogs, tray or
  DOM. A window loads once; there is no reload or navigation.
- Renderers run with all permissions; they are separate processes, not a sandbox.
- When compiling, name every module given to `loadFile` with `--include`, and do not import
  `swimming-deno/electron` from renderer modules.

### Like `deno desktop`

`deno run -A packages/swimming-deno/cli.ts desktop [--output=path] [--icon=app.ico] [deno compile flags] main.tsx`
wraps `deno compile` into a standalone executable with the native library embedded. It reads `desktop.app.name`,
`desktop.app.icons` and `desktop.output` from `deno.json`. It is not a backend of Deno's own `deno desktop`, and
`Window` is not `Deno.BrowserWindow`: there is no HTML engine, HMR, installer formats or auto-update.

Limitations:

- Windows only for windows, like the C++ runtime. Elsewhere only headless rendering is possible, and the library
  build is untested there.
- A process can open one native window in its life: `shore-backend-wtl` cannot restart its message loop.
  `BrowserWindow` is not affected, as each has its own process.
- On Windows the requested size is that of the whole window, so the content area is smaller.
- No cross-compiling: the embedded library is the one built for this system.
- The `swimming-web-compat` polyfills are meant for QuickJS. Apps run directly by Deno do not load them, so use
  `MemoryRouter` rather than `BrowserRouter`.
- `deno compile` embeds the whole `node_modules` directory; the example executable is about 160 MB.

## Using the packages

Add the `ports` directory of this repository and of each submodule (and Shore's) as overlay ports, as
`vcpkg-configuration.json` does, then depend on the modules you need, or on `swimming` for the runtime.

- On Windows use a static-library triplet such as `x64-windows-static-md`: Shore does not export symbols from DLLs.
- The overlay ports build the local checkout. vcpkg's binary cache only hashes the port directory, so after changing
  sources install with `--binarysource=clear` (or bump `port-version`).

## Adding a platform

Create a `swimming-platform-<name>` module that implements `swimming::platform::Platform`:

- on a Shore backend (Cocoa, GTK, Qt, ...): fill in a `ShoreAdapter` (backend factory, timer, text), as
  `swimming-platform-win32/src/win32_platform.cpp` does;
- directly on a native toolkit: drive a `platform::Host` and implement `render::Canvas`.

Then select it in `apps/swimming/main.cpp` and the top-level `CMakeLists.txt`. Only Windows has a platform module
today; elsewhere the runtime renders headlessly.

## Differences from the Rust version

- Layout uses Yoga instead of Taffy. Yoga has no CSS automatic minimum size, so containers sized by their content
  do not shrink unless `flex-shrink` is set.
- CSS values are parsed by a small built-in parser (inline declarations; named, hex, `rgb()` and `hsl()` colors),
  not lightningcss.
- Fixed: shorthands in the user-agent styles (`body`, `blockquote`, `button`, `input`) now apply; `rem` lengths parse;
  moving a node into its own subtree is ignored.
- The JavaScript engine is passed to `Bridge` at run time. There is no V8 backend yet.
- The Windows platform draws text. Headless PNG output still does not. Layout uses approximate text metrics and does
  not wrap long lines.
- Translucent colors are composited against white in Shore windows.
- Frontend fixes: `swimming-web-compat` loads a `URL` polyfill (React Router needs it) and `swimming-react` events
  carry `button` and modifier fields (React Router's `<Link>` needs them).
- Not ported: the Windows release workflow.

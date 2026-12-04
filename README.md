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

This repository adds the `swimming` command line runtime (`apps/swimming`, vcpkg port `ports/swimming`) and the
TypeScript frontend (`packages/`, `examples/`).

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
- Not ported: the Docusaurus site and the GitHub workflows.

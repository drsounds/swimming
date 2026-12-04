---
sidebar_position: 3
---

# Architecture

Swimming separates the TypeScript application layer from its native C++ runtime:

```text
TSX app (Vite bundle) -> swimming-web-compat (window/location/history/timers polyfills)
  -> swimming-react (React reconciler) -> __SWIMMING_NATIVE__ commands
  -> swimming-bridge (JavaScript via swimming-js) -> swimming-core (shadow tree, CSS, Yoga)
  -> swimming-render (painter) -> swimming-platform -> a platform module
```

1. **Vite plugin** bundles the TSX application into a single JavaScript IIFE for the embedded engine.
2. **Web compatibility layer** provides in-memory `window`, `document`, `location` and `history`
   APIs for application and routing compatibility.
3. **React reconciler** turns React elements and events into commands for the native runtime.
4. **Bridge** embeds a JavaScript engine (QuickJS) and routes commands and events between JavaScript
   and C++.
5. **Core** builds the shadow tree, parses inline styles, computes Flexbox layout with Yoga, and
   hit-tests input.
6. **Renderer** paints the resulting scene.
7. **Platform** modules open windows and deliver input.

[Deno](./deno/runtime) replaces steps 1, 2 and 4: it runs the TSX itself and calls the native
library through FFI.

## Repository components

Each `swimming-*` directory at the repository root is a git submodule with its own vcpkg port.

| Path | Responsibility |
| --- | --- |
| `swimming-core` | Shadow tree command API, inline CSS, user-agent defaults, layout, hit testing |
| `swimming-render` | `Canvas` interface, painter, software rasterizer and PNG output |
| `swimming-js` | Engine-neutral `JsEngine` interface |
| `swimming-js-quickjs` | QuickJS backend (quickjs-ng) |
| `swimming-bridge` | `__SWIMMING_NATIVE__`, timers and jobs, pointer routing, bundle/HTML/HTTP loader |
| `swimming-platform` | `Platform` and `Host` interfaces |
| `swimming-platform-shore` | Platform built on the Shore framework |
| `swimming-platform-win32` | Windows: Shore's WTL backend, timer and GDI text |
| `apps/swimming` | The `swimming` command line runtime |
| `apps/swimming-native` | The shared library Deno loads |
| `packages/swimming-react` | Custom React reconciler |
| `packages/swimming-web-compat` | Browser API compatibility shims |
| `packages/vite-plugin-swimming` | Vite integration and native bundle generation |
| `packages/swimming-deno` | Deno windows, the Electron-like API and the packaging command |
| `examples/` | Example applications |

## Adding a platform

Create a `swimming-platform-<name>` module that implements `swimming::platform::Platform`, either on
a Shore backend by filling in a `ShoreAdapter` (as `swimming-platform-win32` does), or directly on a
native toolkit by driving a `platform::Host` and implementing `render::Canvas`. Then select it in
`apps/swimming/main.cpp`, `apps/swimming-native/swimming_native.cpp` and the top-level
`CMakeLists.txt`.

## Differences from the Rust version

- Layout uses Yoga instead of Taffy. Yoga has no CSS automatic minimum size, so containers sized by
  their content do not shrink unless `flex-shrink` is set.
- CSS values are parsed by a small built-in parser (inline declarations; named, hex, `rgb()` and
  `hsl()` colors), not lightningcss.
- The only embedded engine is QuickJS, passed to the bridge at run time. There is no embedded V8
  backend; use [Deno](./deno/runtime) for V8.
- The Windows platform draws text. Headless PNG output does not. Layout uses approximate text
  metrics and does not wrap long lines.
- Translucent colors are composited against white in Shore windows.

Swimming is under active development. See the
[README](https://github.com/drsounds/swimming#readme) for details, and the Rust repository for the
original [technical specification](https://github.com/drsounds/swimming-rust/blob/main/Swimming%20Technical%20Specification.md).

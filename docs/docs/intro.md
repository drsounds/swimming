---
sidebar_position: 1
---

# Swimming

Swimming is a native GUI framework with a TypeScript/TSX frontend. It combines a custom React
reconciler with a C++17 layout and rendering pipeline. Unlike webview-based frameworks, Swimming does
not embed a browser engine or DOM.

This is the C++ / vcpkg port of the original [Rust version](https://github.com/drsounds/swimming-rust).

## How it works

```text
TSX app → React reconciler → native commands → C++ layout engine (Yoga) → native renderer
```

There are two ways to run the JavaScript side:

| Runtime | JavaScript engine | Input | Good for |
| --- | --- | --- | --- |
| [`swimming` executable](./getting-started) | Embedded QuickJS | A Vite bundle, HTML file or URL | Small native runtime |
| [Deno](./deno/runtime) | Deno (V8) | `.tsx` directly, or a bundle | Deno APIs, no build step |

On Deno you can also write apps [the way you would for Electron](./deno/electron), with a main
process, windows and IPC.

## Platform support

Windows is the only system with native windows today. Elsewhere only headless rendering to PNG is
possible.

## Next steps

- [Build and run the example](./getting-started)
- [Follow the Deno tutorial](./deno/tutorial)
- [Read about the architecture](./architecture)

---
sidebar_position: 2
---

# Electron-like apps

`swimming-deno/electron` gives you Electron's shape on Deno and Swimming: a main process with `app`,
`BrowserWindow` and `ipcMain`, and windows that run React with `ipcRenderer`. Deno imports your
`.tsx` itself, so there is no Vite or other build step. There is also no Chromium: windows are drawn
natively.

New here? Start with the [tutorial](./tutorial).

## Process model

```text
main process (your main.ts)                    renderer process, one per BrowserWindow
  app, BrowserWindow, ipcMain   <-- stdio -->    ipcRenderer, your App.tsx, React
                                                 swimming_native: layout, painting, window
```

- Each `BrowserWindow` starts a Deno process with its own native window, so you can have several
  windows and open new ones after closing others.
- Messages travel over the renderer's stdin and stdout, serialized like structured clones (`Map`,
  `Date` and typed arrays survive; functions cannot be sent). What a renderer prints with
  `console.log` still reaches your terminal.
- A renderer exits when its window closes or when the main process is gone.
- An error nothing catches in a renderer is logged, and the window stays.

## What a window can load

| Given to `loadFile` or `loadURL` | What happens |
| --- | --- |
| `.tsx`, `.ts`, `.jsx`, `.mjs` | Imported by Deno. A default export that is a component or element is mounted; otherwise the module mounts itself with `createRoot()` |
| `.js` file or `http(s)` address | Run as a classic script: a `vite-plugin-swimming` bundle |

A relative path given to `loadFile` starts at the main script's directory. A window loads once: to
show something else, change React state or open another window.

JSX settings come from the `deno.json` Deno finds from the working directory; the one at the
repository root uses the automatic React runtime.

## Main process API

```ts
import { app, BrowserWindow, ipcMain } from "swimming-deno/electron";
```

### `app`

| Member | Description |
| --- | --- |
| `whenReady()`, `isReady()` | Resolves once the app has started |
| `quit()` | Closes every window and exits. A `before-quit` listener can call `preventDefault()` |
| `exit(code)` | Exits at once |
| `getAppPath()` | The main script's directory |
| Events | `ready`, `before-quit`, `will-quit`, `quit`, `window-all-closed` |

If nothing listens for `window-all-closed`, the app quits with its last window.

### `BrowserWindow`

| Member | Description |
| --- | --- |
| `new BrowserWindow({ title, width, height, show })` | Opens a window; `show: false` renders headlessly |
| `loadFile(path)`, `loadURL(url)` | Load content; reject if it fails |
| `close()`, `destroy()`, `isDestroyed()` | Close politely, or end the renderer |
| `getSize()` | Current size |
| `capturePage()` | PNG bytes of the layout (without text) |
| `BrowserWindow.getAllWindows()`, `BrowserWindow.fromId(id)` | Open windows |
| Events | `ready-to-show`, `resize`, `closed` |
| `webContents.send(channel, ...args)` | Message to the renderer |
| `webContents.sendInputEvent({ type, x, y })` | Simulate `click`, `mouseDown` or `mouseUp` |
| `webContents` events | `did-finish-load`, `did-fail-load`, `render-process-gone` |

### `ipcMain`

`on(channel, (event, ...args) => {})` receives `ipcRenderer.send`; `event.reply(channel, ...args)`
answers it. `handle(channel, handler)` answers `ipcRenderer.invoke`, and `removeHandler(channel)`
removes it.

## Renderer API

```ts
import { getCurrentWindow, ipcRenderer } from "swimming-deno/renderer";
```

| Member | Description |
| --- | --- |
| `ipcRenderer.send(channel, ...args)` | Message to the main process |
| `ipcRenderer.invoke(channel, ...args)` | Request; resolves with the handler's result |
| `ipcRenderer.on(channel, (event, ...args) => {})` | Messages from the main process |
| `getCurrentWindow()` | This window: `close()`, `screenshot(path)`, `resize` events |

### When messages can arrive

`loadFile` resolves when the module has been imported, which can be before React has run your
effects. A `webContents.send` made right then may reach a listener registered in `useEffect` too
early and be dropped. For initial data, have the renderer ask with `invoke`. Use `send` for updates
that happen later, or register the listener at module level.

## Differences from Electron

This is a subset, not a drop-in replacement.

- There is no DOM or browser: use the elements and inline styles Swimming supports, and expect no
  CSS files, forms or keyboard input.
- Renderers are Deno processes with **all permissions**, and can use Deno APIs directly. They are not
  a sandbox, so do not load code you do not trust.
- No `preload` or `contextBridge`, `sendSync`, menus, dialogs, tray, notifications or auto-update.
- No reload, navigation or hot reload.

## Packaging

```sh
deno run -A packages/swimming-deno/cli.ts desktop --output=dist/my-app --allow-all \
  --include=path/to/App.tsx path/to/main.ts
```

- Pass `--allow-all`: the main process starts its renderers and talks to them.
- Name every module you give to `loadFile` with `--include`; Deno cannot discover them.
- Do not import `swimming-deno/electron` from renderer modules.
- Refer to your modules with `new URL("./App.tsx", import.meta.url)` or a relative `loadFile` path,
  so they are found inside the executable. Files next to your sources are read-only there; write data
  somewhere else, such as the working directory.

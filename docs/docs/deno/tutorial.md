---
sidebar_position: 3
---

# Tutorial: a tally counter

You will build a small desktop app with the [Electron-like API](./electron): a counter whose value
the main process saves to disk, a clock pushed from the main process, and a second window. At the end
you compile it to an executable.

You need Windows for the windows, and a built checkout with `npm install` done, as in
[Getting started](../getting-started). Run every command from the repository root.

## 1. Create the project

Create the folder `examples/tally` with this `package.json`:

```json title="examples/tally/package.json"
{
  "name": "tally",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "main": "main.ts",
  "dependencies": {
    "react": "^18.3.1",
    "swimming-deno": "*",
    "swimming-react": "*"
  }
}
```

`main` names the main process script. Link the new workspace:

```sh
npm install
```

The repository's `npm run typecheck` checks everything under `examples` for Node. This app runs on
Deno, so add `"examples/tally"` to `exclude` in `tsconfig.json`.

## 2. The main process

The main process owns the app's data. It answers requests from windows and saves the count to
`tally.json` in the working directory.

```ts title="examples/tally/main.ts"
import { app, BrowserWindow, ipcMain } from "swimming-deno/electron";

const FILE = "tally.json";

function load(): number {
  try {
    return JSON.parse(Deno.readTextFileSync(FILE)).count;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return 0;
    throw error;
  }
}

let count = load();

ipcMain.handle("tally:get", () => count);
ipcMain.handle("tally:add", (_event, amount: number) => {
  count += amount;
  Deno.writeTextFileSync(FILE, JSON.stringify({ count }));
  return count;
});

ipcMain.on("about:open", async () => {
  const about = new BrowserWindow({ title: "About Tally", width: 320, height: 340 });
  await about.loadFile("About.tsx");
});

await app.whenReady();
const window = new BrowserWindow({ title: "Tally", width: 420, height: 440 });

const clock = setInterval(() => {
  window.webContents.send("clock", new Date().toLocaleTimeString());
}, 1000);
window.on("closed", () => clearInterval(clock));

await window.loadFile("App.tsx");
```

Clearing the interval on `closed` matters: sending to a closed window throws.

## 3. The window

A renderer is an ordinary React component, exported as default. It has no data of its own: it asks
the main process with `invoke`, and listens for the clock.

```tsx title="examples/tally/App.tsx"
import React, { useEffect, useState } from "react";
import { ipcRenderer, type IpcRendererEvent } from "swimming-deno/renderer";

const button = { display: "block", width: 180, height: 36, marginTop: 8, backgroundColor: "#0284c7", color: "#ffffff" };

export default function App() {
  const [count, setCount] = useState(0);
  const [time, setTime] = useState("--:--:--");

  useEffect(() => {
    ipcRenderer.invoke<number>("tally:get").then(setCount);
    const tick = (_event: IpcRendererEvent, now: string) => setTime(now);
    ipcRenderer.on("clock", tick);
    return () => void ipcRenderer.off("clock", tick);
  }, []);

  const add = (amount: number) => ipcRenderer.invoke<number>("tally:add", amount).then(setCount);

  return (
    <div style={{ padding: 24, backgroundColor: "#0f172a", width: 420, height: 440 }}>
      <h1 style={{ color: "#38bdf8" }}>{`Tally: ${count}`}</h1>
      <p style={{ color: "#94a3b8" }}>{time}</p>
      <button style={button} onClick={() => add(1)}>Add one</button>
      <button style={button} onClick={() => add(-1)}>Take one</button>
      <button style={button} onClick={() => ipcRenderer.send("about:open")}>About</button>
    </div>
  );
}
```

Text with a value in it is written as one template string, such as `` {`Tally: ${count}`} ``. Buttons sit
side by side unless you give them `display: "block"`.

## 4. A second window

Each window is its own process, so the About window is just another module:

```tsx title="examples/tally/About.tsx"
import React from "react";
import { getCurrentWindow } from "swimming-deno/renderer";

export default function About() {
  return (
    <div style={{ padding: 24, backgroundColor: "#0f172a", width: 320, height: 340 }}>
      <h2 style={{ color: "#38bdf8" }}>Tally</h2>
      <p style={{ color: "#94a3b8" }}>React on Deno, drawn natively.</p>
      <button style={{ width: 120, height: 36, marginTop: 8 }} onClick={() => getCurrentWindow().close()}>
        Close
      </button>
    </div>
  );
}
```

## 5. Run it

```sh
deno run -A packages/swimming-deno/cli.ts examples/tally
```

This is the equivalent of `electron .`: it runs the `main` script with the app folder as working
directory, so `tally.json` appears there. Click the buttons, close the app and start it again: the
count is still there. Open the About window; the app quits when the last window closes.

To check the layout without opening a window, render one frame to a PNG (text is not drawn
headlessly). In PowerShell:

```powershell
$env:SWIMMING_OUT = "tally.png"
deno run -A packages/swimming-deno/cli.ts examples/tally
Remove-Item Env:SWIMMING_OUT
```

In a POSIX shell:

```sh
SWIMMING_OUT=tally.png deno run -A packages/swimming-deno/cli.ts examples/tally
```

The picture is saved in the app folder.

You can also preview a single component without a main script:

```sh
deno task swimming examples/tally/About.tsx
```

## 6. Make an executable

```sh
deno run -A packages/swimming-deno/cli.ts desktop --output=build/tally --allow-all --include=examples/tally/App.tsx --include=examples/tally/About.tsx examples/tally/main.ts
```

Every module given to `loadFile` is listed with `--include`. The result, `build/tally.exe` on
Windows, runs without Deno installed and keeps `tally.json` in the directory you start it from.

## Where to go next

- The [Electron-like API reference](./electron), including what differs from Electron
- `examples/electron-swimming` in the repository

---
sidebar_position: 2
---

# Getting started

## Prerequisites

- CMake 3.25 or newer
- [vcpkg](https://github.com/microsoft/vcpkg), with `VCPKG_ROOT` set
- A C++17 compiler; on Windows, MSVC with the ATL component
- Node.js and npm
- Optional, for [Deno](./deno/runtime): Deno 2.9 (tested with 2.9.6)

## Get the sources

The modules are git submodules, and the [Shore](https://github.com/drsounds/shore) packages are taken
from sibling checkouts:

```text
parent/
  swimming/            github.com/drsounds/swimming
  shore/               github.com/drsounds/shore
  shore-backend-wtl/   github.com/drsounds/shore-backend-wtl (Windows)
```

```sh
git clone --recurse-submodules git@github.com:drsounds/swimming.git
git clone git@github.com:drsounds/shore.git
git clone git@github.com:drsounds/shore-backend-wtl.git
cd swimming
```

## Build

```sh
cmake --preset windows            # "default" on other systems
cmake --build --preset windows
npm install
npm run build:example
```

## Run the example

Run the generated bundle in a native window:

```sh
build/windows/Release/swimming examples/hello-swimming/dist/bundle.js
```

To render one frame to a PNG instead, use the headless mode:

```sh
build/windows/Release/swimming examples/hello-swimming/dist/bundle.js --width 500 --height 300 --out frame.png
```

Headless PNG output does not draw text yet; native Windows windows do.

## Command line

```text
swimming <bundle.js|index.html|URL> [--out frame.png] [--width N] [--height N]
```

The Vite dev server works too, through the Swimming plugin's bundle endpoint. Run these in two
terminals:

```sh
npm run dev -w hello-swimming -- --host 127.0.0.1
build/windows/Release/swimming "http://127.0.0.1:5173/?swimming-native"
```

## Tests

```sh
ctest --preset windows
npm test
deno task test:deno
```

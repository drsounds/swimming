// swimming-deno: runs Swimming apps, TSX modules and bundles on Deno, and packages Deno apps like
// `deno desktop`.
import { basename, join, resolve } from "node:path";
import { Window } from "./mod.ts";
import { bundledLibrary } from "./ffi.ts";

const USAGE = `usage:
  cli.ts <directory> [args]
      Runs an Electron-like app, as "electron ." does: the main script is "main" in its deno.json or
      package.json, or main.ts.
  cli.ts <App.tsx> [--out frame.png] [--width N] [--height N]
      Opens a window showing the component the module exports by default (or mounts itself).
  cli.ts <bundle.js|URL> [--out frame.png] [--width N] [--height N]
      Runs a vite-plugin-swimming bundle on Deno instead of QuickJS.
  cli.ts desktop [--output path] [--icon app.ico] [--terminal] [deno compile flags] <main.tsx>
      Compiles a Swimming app into a standalone executable. Reads "desktop.app.name",
      "desktop.app.icons" and "desktop.output" from deno.json. Pass flag values as --flag=value.`;

function fail(text: string): never {
  console.error(text);
  Deno.exit(2);
}

/** Removes `--name value` or `--name=value` from `args` and returns the value. */
function option(args: string[], ...names: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    for (const name of names) {
      if (args[i] === name) {
        if (i + 1 >= args.length) fail(`${name} needs a value`);
        return args.splice(i, 2)[1];
      }
      if (args[i].startsWith(name + "=")) return args.splice(i, 1)[0].slice(name.length + 1);
    }
  }
}

interface DesktopConfig {
  name?: string;
  desktop?: {
    app?: { name?: string; icons?: Partial<Record<string, string>> };
    output?: Partial<Record<string, string>>;
  };
}

function readConfig(path = "deno.json"): DesktopConfig & { main?: string } {
  try {
    return JSON.parse(Deno.readTextFileSync(path));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return {};
    throw error;
  }
}

async function desktop(args: string[]): Promise<number> {
  const config = readConfig();
  const platform = Deno.build.os === "darwin" ? "macos" : Deno.build.os;
  const name = config.desktop?.app?.name ?? config.name ?? "swimming-app";
  const output = option(args, "--output", "-o") ?? config.desktop?.output?.[platform] ?? `dist/${name}`;
  const icon = option(args, "--icon") ?? config.desktop?.app?.icons?.[platform];
  const terminal = args.includes("--terminal");
  const rest = args.filter((a) => a !== "--terminal");
  const entry = rest.pop();
  if (!entry || entry.startsWith("-")) fail(USAGE);
  if (rest.some((a) => a.startsWith("--target"))) {
    fail("cross-compiling is not supported: the Swimming native library is built for this system only");
  }
  try {
    Deno.statSync(bundledLibrary);
  } catch {
    fail(`${bundledLibrary} is missing; build it with "cmake --build --preset windows" (or "default")`);
  }

  const all = rest.includes("-A") || rest.includes("--allow-all"); // which excludes --allow-ffi
  const flags = ["compile", ...(all ? [] : ["--allow-ffi"]), "--include", decodePath(bundledLibrary), "--output", output];
  if (Deno.build.os === "windows") {
    if (!terminal) flags.push("--no-terminal");
    if (icon) flags.push("--icon", icon);
  }
  const child = new Deno.Command(Deno.execPath(), { args: [...flags, ...rest, entry] }).spawn();
  return (await child.status).code;
}

function decodePath(url: URL): string {
  const path = decodeURIComponent(url.pathname);
  return Deno.build.os === "windows" ? path.replace(/^\//, "") : path;
}

async function runBundle(args: string[]): Promise<number> {
  const out = option(args, "--out");
  const width = option(args, "--width");
  const height = option(args, "--height");
  if (args.length !== 1 || args[0].startsWith("-")) fail(USAGE);
  const [source] = args;

  let code: string;
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`${source}: HTTP ${response.status}`);
    code = await response.text();
  } else {
    code = await Deno.readTextFile(source);
  }

  const window = new Window({
    width: dimension(width),
    height: dimension(height),
    headless: out ? true : undefined,
  });
  try {
    (0, eval)(code); // a classic script in the global scope, as QuickJS runs it
  } catch (error) {
    window.close();
    throw error;
  }
  if (out) {
    await new Promise((resolve) => setTimeout(resolve, 100)); // let the app mount
    window.screenshot(out);
    window.close();
  }
  await window.closed;
  return 0;
}

function isDirectory(path: string): boolean {
  try {
    return Deno.statSync(path).isDirectory;
  } catch {
    return false;
  }
}

/** Starts the main script of the app in `directory` in a Deno process of its own. */
async function runApp(directory: string, args: string[]): Promise<number> {
  const named = readConfig(join(directory, "deno.json")).main ?? readConfig(join(directory, "package.json")).main;
  const main = [named, "main.ts", "main.tsx", "main.js"].find((file) => {
    if (!file) return false;
    try {
      return Deno.statSync(resolve(directory, file)).isFile;
    } catch {
      return false;
    }
  });
  if (!main || (named && main !== named)) {
    fail(named ? `${join(directory, named)} does not exist` : `${directory} has no main script`);
  }
  const child = new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-all", resolve(directory, main), ...args],
    cwd: directory,
  }).spawn();
  return (await child.status).code;
}

/** Opens one window for a TSX module. */
async function runModule(args: string[]): Promise<number> {
  const out = option(args, "--out");
  const width = option(args, "--width");
  const height = option(args, "--height");
  if (args.length !== 1) fail(USAGE);
  const [source] = args;
  const { app, BrowserWindow } = await import("./electron.ts");
  const window = new BrowserWindow({
    title: basename(source),
    width: dimension(width),
    height: dimension(height),
    show: out ? false : undefined,
  });
  const closed = new Promise<number>((done) => {
    let code = 0;
    window.webContents.on("render-process-gone", (_event, details) => code = details.exitCode);
    window.once("closed", () => done(code));
  });
  app.on("window-all-closed", () => {}); // this function decides the exit code
  await window.loadFile(resolve(source));
  if (out && !window.isDestroyed()) {
    await new Promise((done) => setTimeout(done, 100)); // let the app mount
    await Deno.writeFile(out, await window.capturePage());
    window.close();
  }
  return await closed;
}

function dimension(text: string | undefined): number | undefined {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= 16384 ? n : undefined;
}

function run(args: string[]): Promise<number> {
  if (args[0] === "desktop") return desktop(args.slice(1));
  if (isDirectory(args[0])) return runApp(args[0], args.slice(1));
  const [source] = args;
  const isModule = !/^https?:/i.test(source) && /\.(tsx|ts|jsx|mjs|mts)$/i.test(source);
  return isModule ? runModule(args) : runBundle(args);
}

if (import.meta.main) {
  const args = [...Deno.args];
  if (args.length === 0) fail(USAGE);
  try {
    const code = await run(args);
    Deno.exit(code); // a finished bundle may leave intervals behind
  } catch (error) {
    console.error("swimming:", error instanceof Error ? error.stack ?? error.message : error);
    Deno.exit(1);
  }
}

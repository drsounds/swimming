import { app, BrowserWindow, ipcMain } from "../electron.ts";

function assert(condition: unknown, text: string): asserts condition {
  if (!condition) throw new Error(text);
}

const fixture = new URL("./fixtures/Probe.tsx", import.meta.url);
const next = (channel: string) =>
  new Promise<unknown[]>((done) => ipcMain.once(channel, (_event, ...args) => done(args)));

app.on("window-all-closed", () => {}); // keep the test process

Deno.test("windows run TSX in their own processes and talk over IPC", async () => {
  ipcMain.handle("double", (_event, n: number) => n * 2);
  ipcMain.handle("refuse", () => {
    throw new Error("not today");
  });
  const first = new BrowserWindow({ show: false, width: 200, height: 150 });
  const second = new BrowserWindow({ show: false, width: 200, height: 150 });
  try {
    const reports: unknown[][] = [];
    ipcMain.on("mounted", (event, ...args) => reports.push([event.sender.id, ...args]));
    await Promise.all([first.loadFile(fixture), second.loadFile(fixture)]);
    for (let i = 0; i < 100 && reports.length < 2; i++) await new Promise((done) => setTimeout(done, 50));
    assert(reports.length === 2, `expected both windows to report, got ${reports.length}`);
    const [, doubled, refusal, date] = reports[0];
    assert(doubled === 42, `invoke returned ${doubled}`);
    assert(String(refusal).includes("'refuse': Error: not today"), `unexpected rejection ${refusal}`);
    assert(date instanceof Map && date.get("when") instanceof Date, "values should be structured clones");
    assert(BrowserWindow.getAllWindows().length === 2, "two windows should be open");

    const clicked = next("clicked");
    await first.webContents.sendInputEvent({ type: "click", x: 20, y: 20 });
    assert((await clicked)[0] === 1, "the click should reach React");

    const pong = next("pong");
    second.webContents.send("ping", "x".repeat(300_000));
    assert((await pong)[0] === 300_000, "a large message should arrive whole");

    const png = await first.capturePage();
    assert(png[1] === 0x50 && png[2] === 0x4e && png[3] === 0x47, "not a PNG");

    let again: unknown;
    await first.loadFile(fixture).catch((error) => again = error);
    assert(again instanceof Error, "a second load should be rejected");
  } finally {
    const closed = [first, second].map((window) => new Promise((done) => window.once("closed", done)));
    first.close();
    second.close();
    await Promise.all(closed);
    ipcMain.removeAllListeners();
    ipcMain.removeHandler("double");
    ipcMain.removeHandler("refuse");
  }
  assert(first.isDestroyed() && BrowserWindow.getAllWindows().length === 0, "windows should be gone");
});

Deno.test("a module that fails to load rejects loadFile", async () => {
  const window = new BrowserWindow({ show: false });
  const closed = new Promise((done) => window.once("closed", done));
  let failure: unknown;
  try {
    await window.loadFile(new URL("./fixtures/Missing.tsx", import.meta.url));
  } catch (error) {
    failure = error;
  } finally {
    window.close();
    await closed;
  }
  assert(String(failure).includes("Missing.tsx"), `unexpected failure ${failure}`);
});

async function cli(...args: string[]) {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-all", "packages/swimming-deno/cli.ts", ...args],
  }).output();
  const decoder = new TextDecoder();
  return { code, stdout: decoder.decode(stdout), stderr: decoder.decode(stderr) };
}

Deno.test("the app quits with its last window, as in Electron", async () => {
  const result = await cli("packages/swimming-deno/test/fixtures/quit");
  assert(result.code === 0, `exit code ${result.code}: ${result.stderr}`);
  assert(result.stdout.includes("from renderer\n"), `renderer output is missing: ${result.stdout}`);
  assert(result.stdout.includes("will-quit"), `the app did not quit: ${result.stdout}`);
  assert(!result.stdout.includes("swm:"), "protocol lines leaked into the output");
});

Deno.test("cli renders a TSX module to a PNG", async () => {
  const png = await Deno.makeTempFile({ suffix: ".png" });
  try {
    const result = await cli("examples/electron-swimming/App.tsx", "--out", png);
    assert(result.code === 0, `exit code ${result.code}: ${result.stderr}`);
    assert((await Deno.readFile(png))[1] === 0x50, "not a PNG");
  } finally {
    await Deno.remove(png);
  }
});

Deno.test({
  name: "native windows open side by side, and again after closing",
  ignore: Deno.build.os !== "windows",
  fn: async () => {
    // No invoke handlers here: the fixture's calls reject uncaught, which must not end a renderer.
    for (let round = 0; round < 2; round++) {
      const pair = [new BrowserWindow({ width: 300, height: 200 }), new BrowserWindow({ width: 300, height: 200 })];
      const closed = pair.map((window) => new Promise((done) => window.once("closed", done)));
      let gone = 0;
      for (const window of pair) window.webContents.on("render-process-gone", () => gone++);
      try {
        await Promise.all(pair.map((window) => window.loadFile(fixture)));
        const clicked = next("clicked");
        await pair[1].webContents.sendInputEvent({ type: "click", x: 20, y: 20 });
        await clicked;
      } finally {
        for (const window of pair) window.close();
        await Promise.all(closed);
        ipcMain.removeAllListeners();
      }
      assert(gone === 0, "renderers should exit cleanly");
    }
  },
});

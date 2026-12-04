import React, { useState } from "react";
import { createRoot } from "swimming-react";
import { Window } from "../mod.ts";

const settle = () => new Promise((resolve) => setTimeout(resolve, 100));

function assert(condition: unknown, text: string): asserts condition {
  if (!condition) throw new Error(text);
}

function Counter({ seen }: { seen: number[] }) {
  const [count, setCount] = useState(0);
  seen.push(count);
  return (
    <div style={{ width: 100, height: 100, backgroundColor: "#ff0000" }} onClick={() => setCount(count + 1)}>
      {`count ${count}`}
    </div>
  );
}

Deno.test("React renders into Swimming and receives clicks", async () => {
  const window = new Window({ headless: true, width: 200, height: 150 });
  const root = createRoot(window.native);
  const seen: number[] = [];
  const png = await Deno.makeTempFile({ suffix: ".png" });
  try {
    root.render(<Counter seen={seen} />);
    await settle();
    window.click(20, 20);
    await settle();
    assert(seen.at(-1) === 1, `expected one click, saw ${seen}`);
    window.screenshot(png);
    const bytes = await Deno.readFile(png);
    assert(bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47, "not a PNG");
    root.unmount();
    await settle();
  } finally {
    window.close();
    await window.closed;
    await Deno.remove(png);
  }
});

Deno.test("one window at a time, and closed windows reject calls", () => {
  const window = new Window({ headless: true });
  let second: unknown;
  try {
    new Window({ headless: true });
  } catch (error) {
    second = error;
  }
  window.close();
  assert(second instanceof Error, "a second window should be rejected");
  let used: unknown;
  try {
    window.click(1, 1);
  } catch (error) {
    used = error;
  }
  assert(used instanceof Error, "a closed window should reject calls");
  new Window({ headless: true }).close();
});

Deno.test({
  name: "a native window opens, takes input and closes while Deno keeps running",
  ignore: Deno.build.os !== "windows",
  fn: async () => {
    const window = new Window({ title: "swimming test", width: 300, height: 200 });
    const root = createRoot(window.native);
    const seen: number[] = [];
    try {
      root.render(<Counter seen={seen} />);
      await settle(); // timers run although the window's message loop is active
      window.click(20, 20);
      for (let i = 0; i < 50 && seen.at(-1) !== 1; i++) await settle();
      assert(seen.at(-1) === 1, `expected one click, saw ${seen}`);
      root.unmount();
    } finally {
      window.close();
      await window.closed;
    }
    let again: unknown;
    try {
      new Window({ title: "swimming test 2" });
    } catch (error) {
      again = error;
    }
    assert(again instanceof Error, "a second native window should be refused, not crash");
  },
});

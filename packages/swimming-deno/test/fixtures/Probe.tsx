import React, { useEffect, useState } from "react";
import { ipcRenderer } from "../../renderer.ts";

ipcRenderer.on("ping", (_event, text: string) => ipcRenderer.send("pong", text.length));

export default function Probe() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    (async () => {
      const doubled = await ipcRenderer.invoke("double", 21);
      const refusal = await ipcRenderer.invoke("refuse").catch((error: Error) => error.message);
      ipcRenderer.send("mounted", doubled, refusal, new Map([["when", new Date()]]));
    })();
  }, []);
  useEffect(() => {
    if (count) ipcRenderer.send("clicked", count);
  }, [count]);
  return <div style={{ width: 100, height: 100, backgroundColor: "#ff0000" }} onClick={() => setCount(count + 1)} />;
}

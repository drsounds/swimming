// The renderer: imported by Deno as TSX; its default export is mounted into the window.
import React, { useEffect, useState } from "react";
import { getCurrentWindow, ipcRenderer } from "swimming-deno/renderer";

const button = { width: 200, height: 40, marginTop: 12, backgroundColor: "#0284c7", color: "#ffffff" };

export default function App() {
  const [info, setInfo] = useState("asking the main process...");
  const [count, setCount] = useState(0);

  useEffect(() => {
    ipcRenderer.invoke<string>("system-info").then(setInfo, (error) => setInfo(String(error)));
  }, []);

  return (
    <div style={{ padding: 24, backgroundColor: "#0f172a", width: 480, height: 320 }}>
      <h1 style={{ color: "#38bdf8" }}>Swimming on Deno</h1>
      <p style={{ color: "#94a3b8" }}>{info}</p>
      <button style={button} onClick={() => setCount(count + 1)}>{`Clicked ${count} times`}</button>
      <button style={button} onClick={() => getCurrentWindow().close()}>Close</button>
    </div>
  );
}

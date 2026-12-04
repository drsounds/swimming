// The same app as main.tsx, run directly by Deno: no Vite bundle, no QuickJS.
import React from 'react';
import { createRoot } from 'swimming-react';
import { Window } from 'swimming-deno';
import { App } from './App';

const window = new Window({ title: 'Hello Swimming', width: 800, height: 600 });
createRoot(window.native).render(<App />);
await window.closed;
Deno.exit(0);

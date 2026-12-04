// The script of a renderer process. Apart from renderer.ts because app modules import that one: they
// would wait forever for a module that is still awaiting their own import.
import { runRenderer } from "./renderer.ts";

await runRenderer();

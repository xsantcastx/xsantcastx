// Copies the built app (dist/) into src/carnet, where the Angular build ships it as static files.
// v1 (src/carnet/v1), icons, og.png, shots, the manifest and sw.js there are left alone.
import { cpSync, rmSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const out = here("../../src/carnet/");
rmSync(out + "assets", { recursive: true, force: true });
cpSync(here("../dist/assets"), out + "assets", { recursive: true });
cpSync(here("../dist/index.html"), out + "index.html");
mkdirSync(out + "en", { recursive: true });
cpSync(here("../dist/en/index.html"), out + "en/index.html");
console.log("published dist -> src/carnet");

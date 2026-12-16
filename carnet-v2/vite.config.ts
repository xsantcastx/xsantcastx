/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

// v2 is served next to the live app at /carnet/v2. The build lands in src/carnet/v2,
// which the Angular build already copies to hosting as a static asset folder.
export default defineConfig({
  base: "/carnet/v2/",
  plugins: [react()],
  build: {
    outDir: resolve(here, "../src/carnet/v2"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(here, "index.html"),
        gallery: resolve(here, "gallery/index.html"),
      },
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});

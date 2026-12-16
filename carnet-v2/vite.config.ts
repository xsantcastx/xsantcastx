/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));

// v2 is the app at /carnet (v1 stays at /carnet/v1). Build to dist/, then scripts/publish.mjs copies
// index.html, en/index.html and assets/ into src/carnet, which the Angular build ships as static files.
export default defineConfig({
  base: "/carnet/",
  plugins: [react()],
  build: {
    outDir: resolve(here, "dist"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(here, "index.html"),
        en: resolve(here, "en/index.html"),
      },
    },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});

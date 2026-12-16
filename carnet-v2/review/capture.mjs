// Builds the evidence pack for a review round:
//   screenshots of each gallery section on every device, in light and dark,
//   plus an axe accessibility report per theme.
// Usage: npm run build && node review/capture.mjs [--lang=en] [--only=answer-option,button]
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DEVICES, THEMES } from "./devices.mjs";

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, "").split("=")));
const lang = args.lang || "es";
const PORT = Number(args.port || 4319);
const out = new URL("./shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const SECTIONS = (args.only ? args.only.split(",") : [
  "tokens-color", "tokens-type", "button", "answer-option", "explanation", "question-card",
  "readiness", "topic-tile", "stat-chip", "road-sign", "tab-bar",
]);

const server = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
await new Promise((ok) => server.stdout.on("data", (d) => String(d).includes(String(PORT)) && ok()));
const base = `http://localhost:${PORT}/carnet/v2/gallery/`;

const executablePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const browser = await chromium.launch({ executablePath });
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const summary = { lang, devices: DEVICES.map((d) => d.label), shots: [], axe: {} };

try {
  for (const theme of THEMES) {
    for (const d of DEVICES) {
      const ctx = await browser.newContext({ ...d, colorScheme: theme, reducedMotion: "reduce" });
      const page = await ctx.newPage();
      for (const id of SECTIONS) {
        await page.goto(`${base}?only=${id}&theme=${theme}&lang=${lang}`);
        await page.waitForSelector(`[data-component="${id}"]`);
        const file = `${id}/${d.id}-${theme}.png`;
        mkdirSync(out + id, { recursive: true });
        await page.screenshot({ path: out + file, fullPage: true });
        summary.shots.push(file);
      }
      await ctx.close();
    }
    // Accessibility: whole gallery, desktop and phone sizes.
    for (const d of [DEVICES[1], DEVICES[3]]) {
      const ctx = await browser.newContext({ ...d, colorScheme: theme });
      const page = await ctx.newPage();
      await page.goto(`${base}?theme=${theme}&lang=${lang}`);
      await page.addScriptTag({ content: axeSource });
      const res = await page.evaluate(() => window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21aa", "best-practice"] }));
      summary.axe[`${theme}-${d.id}`] = res.violations.map((v) => ({
        id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
      }));
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
writeFileSync(out + "evidence.json", JSON.stringify(summary, null, 2));
const issues = Object.values(summary.axe).flat().length;
console.log(`${summary.shots.length} screenshots, ${issues} axe findings -> review/shots/evidence.json`);

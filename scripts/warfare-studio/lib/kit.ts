/**
 * kit.ts — the pieces every department toolkit shares, so all eight work the same way:
 *  - a Department is a set of commands (`studio <dept> <command>`) plus gates (`studio check`);
 *  - a Gate returns pass / warn / fail with plain-words lines, printed the same way everywhere;
 *  - `scaffold` copies a template with {{placeholders}} filled in and never overwrites a file.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** The repository root (this file compiles to scripts/warfare-studio/dist/scripts/warfare-studio/lib/). */
export const ROOT = findRoot(__dirname);
export const STUDIO = path.join(ROOT, 'scripts', 'warfare-studio');
export const SIM = path.join(ROOT, 'src', 'app', 'warfare', 'sim');

function findRoot(from: string): string {
  let d = from;
  while (d !== path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'angular.json'))) return d;
    d = path.dirname(d);
  }
  throw new Error('warfare-studio: could not find the repository root (no angular.json above ' + from + ')');
}

export type Level = 'pass' | 'warn' | 'fail';
export interface GateResult { level: Level; lines: string[] }
export interface Gate {
  /** Short id, shown as `<dept>/<id>`. */
  id: string;
  /** What it protects, in plain words. */
  what: string;
  run(): GateResult | Promise<GateResult>;
}

export type Args = { _: string[]; [flag: string]: string | boolean | string[] };
export interface Command {
  /** One line: what it does. */
  help: string;
  /** Usage after the command name, e.g. `<slug> "<title>" [--owner Design]`. */
  usage?: string;
  run(args: Args): void | Promise<void>;
}

export interface Department {
  id: string;
  title: string;
  /** The playbook (README) this department's agents read first. */
  playbook: string;
  commands: Record<string, Command>;
  gates: Gate[];
}

export const pass = (...lines: string[]): GateResult => ({ level: 'pass', lines });
export const warn = (...lines: string[]): GateResult => ({ level: 'warn', lines });
export const fail = (...lines: string[]): GateResult => ({ level: 'fail', lines });

/** Combine checks: the worst level wins, every line is kept. */
export function worst(results: GateResult[]): GateResult {
  const order: Level[] = ['pass', 'warn', 'fail'];
  let level: Level = 'pass';
  const lines: string[] = [];
  for (const r of results) {
    if (order.indexOf(r.level) > order.indexOf(level)) level = r.level;
    lines.push(...r.lines);
  }
  return { level, lines };
}

/** `--seconds 60 --seed=3 --dry new foo` → { _: ['new', 'foo'], seconds: '60', seed: '3', dry: true }. */
export function parseArgs(argv: string[]): Args {
  const out: Args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const eq = a.indexOf('=');
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { out[a.slice(2)] = next; i++; } else out[a.slice(2)] = true;
  }
  return out;
}

export function num(args: Args, flag: string, dflt: number): number {
  const v = args[flag];
  if (v === undefined || v === true) return dflt;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${flag} must be a number (got "${String(v)}")`);
  return n;
}

export function str(args: Args, flag: string, dflt: string): string {
  const v = args[flag];
  return typeof v === 'string' ? v : dflt;
}

/** kebab-case only, so file names, ids and i18n keys stay predictable. */
export function slug(raw: string | undefined, what = 'name'): string {
  if (!raw || !/^[a-z][a-z0-9-]{1,40}$/.test(raw)) {
    throw new Error(`${what} must be kebab-case, 2-41 characters, starting with a letter (got "${raw ?? ''}")`);
  }
  return raw;
}

export const camel = (s: string) => s.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
export const pascal = (s: string) => camel(s).replace(/^./, c => c.toUpperCase());
export const today = () => new Date().toISOString().slice(0, 10);

/** Fill a template from scripts/warfare-studio/templates/ and write it. Refuses to overwrite. */
export function scaffold(template: string, dest: string, vars: Record<string, string>): string {
  const src = fs.readFileSync(path.join(STUDIO, 'templates', template), 'utf8');
  const body = src.replace(/\{\{(\w+)\}\}/g, (m, k: string) => {
    if (!(k in vars)) throw new Error(`template ${template}: no value for {{${k}}}`);
    return vars[k];
  });
  if (fs.existsSync(dest)) throw new Error(`${rel(dest)} already exists; the studio never overwrites work`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, body);
  return dest;
}

export const rel = (p: string) => path.relative(ROOT, p);
export const read = (p: string) => fs.readFileSync(p, 'utf8');

export function listFiles(dir: string, filter: (name: string) => boolean): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, filter));
    else if (filter(e.name)) out.push(p);
  }
  return out.sort();
}

/** A small seeded random (mulberry32) for fuzzing and models, so every run of a gate is repeatable. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function table(rows: (string | number)[][]): string {
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length)));
  return rows.map(r => r.map((c, i) => (typeof c === 'number' ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('  ')).join('\n');
}

export const fmt = (n: number, d = 1) => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString('en-US');

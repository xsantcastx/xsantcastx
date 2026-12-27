/**
 * Security: the server decides everything, the client only asks. These gates hold that line:
 *  - every network message is checked and rate limited before it touches the world;
 *  - the shared input cleaners survive thousands of hostile messages (fuzzing);
 *  - the sim stays deterministic and server-owned (no Math.random, no wall clock, no client writes);
 *  - no secrets in the code.
 */
import * as path from 'node:path';
import { cleanName, sanitizeBagOp, sanitizeInput, sanitizeWatch } from '../../../src/app/warfare/sim/protocol';
import { cleanBuild } from '../../../src/app/warfare/sim/gun-build';
import { cleanLook } from '../../../src/app/warfare/sim/zombie-look';
import { CHAT_MAX, cleanChat } from '../../../src/app/warfare/sim/chat';
import { isBuild } from '../../../src/app/warfare/sim/builds';
import { SKILLS } from '../../../src/app/warfare/sim/skill-tree';
import { ZONE_IDS } from '../../../src/app/warfare/sim/battle-map';
import { SIDES } from '../../../src/app/warfare/sim/battle';
import { BUILD_KINDS } from '../../../src/app/warfare/sim/buildings';
import { petDef } from '../../../src/app/warfare/sim/pets';
import { tradeables } from '../../../src/app/warfare/sim/exchange';
import { fail, listFiles, num, pass, read, rel, ROOT, seeded, SIM, worst, type Department, type GateResult } from '../lib/kit';

const SERVER = path.join(ROOT, 'game-server', 'src');
const CLIENT = path.join(ROOT, 'src', 'app', 'warfare', 'client');

// ── Fuzzing ───────────────────────────────────────────────────────────────

/** Hostile values: wrong types, huge numbers, NaN, prototype tricks, control characters, giant strings. */
function junk(r: () => number, depth = 0): unknown {
  const pick = Math.floor(r() * 16);
  switch (pick) {
    case 0: return undefined;
    case 1: return null;
    case 2: return NaN;
    case 3: return (r() < 0.5 ? -1 : 1) * Infinity;
    case 4: return (r() - 0.5) * 10 ** Math.floor(r() * 30);
    case 5: return Math.floor(r() * 2 ** 53) * (r() < 0.5 ? -1 : 1);
    case 6: return r() < 0.5;
    case 7: return String.fromCharCode(...Array.from({ length: Math.floor(r() * 40) }, () => Math.floor(r() * 0x3000)));
    case 8: return '\u0000\u202e\u200b' + 'x'.repeat(Math.floor(r() * 5000)) + '\n\r\t';
    case 9: return r() < 0.5 ? '   ' : '\u{1F525}'.repeat(1 + Math.floor(r() * 20)) + ' x \ud83d' + (r() < 0.5 ? '\udc00' : '');
    case 10: return ['stand', 'crouch', 'prone', 'fly', '__proto__', 'constructor'][Math.floor(r() * 6)];
    case 11: return depth > 2 ? 0 : Array.from({ length: Math.floor(r() * 4) }, () => junk(r, depth + 1));
    case 12: return depth > 2 ? {} : JSON.parse('{"__proto__": {"polluted": true}, "constructor": 1}');
    case 13: return 'ok name';
    case 14: return 0;
    default: return 1;
  }
}

function junkInput(r: () => number): unknown {
  if (r() < 0.1) return junk(r);
  const o: Record<string, unknown> = {};
  for (const k of ['seq', 'mx', 'my', 'aim', 'fire', 'reload', 'swap', 'stance', 'toss', 'strike', 'morph', 'extra']) if (r() < 0.85) o[k] = junk(r);
  if (r() < 0.5) o['seq'] = Math.floor(r() * 1000);
  return o;
}

const BAD_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/;
/** Half of an emoji: a surrogate without its partner (renders as a box, breaks some databases). */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const chars = (s: string) => Array.from(s).length;

export function fuzz(cases: number, seed = 1): GateResult {
  const r = seeded(seed);
  const errs: string[] = [];
  const bad = (what: string, v: unknown) => { if (errs.length < 8) errs.push(`${what}: ${JSON.stringify(v)?.slice(0, 120)}`); };
  let accepted = 0;
  for (let i = 0; i < cases; i++) {
    const raw = junkInput(r);
    try {
      const m = sanitizeInput(raw);
      if (m) {
        accepted++;
        if (!Number.isSafeInteger(m.seq) || m.seq < 0) bad('sanitizeInput let a bad seq through', raw);
        if (!(Math.hypot(m.mx, m.my) <= 1 + 1e-9)) bad('sanitizeInput let a speed hack through (|move| > 1)', raw);
        if (m.toss !== undefined && !(m.toss >= 0 && m.toss <= 2000)) bad('sanitizeInput let a bad throw through', raw);
        if (!Number.isFinite(m.aim) || Math.abs(m.aim) > Math.PI + 1e-9) bad('sanitizeInput let a bad aim through', raw);
        if (typeof m.fire !== 'boolean' || typeof m.reload !== 'boolean' || typeof m.morph !== 'boolean' || (m.morph && (raw as { morph?: unknown }).morph !== true)) bad('sanitizeInput let a non-boolean through', raw);
        if (!(m.swap === null || m.swap === 0 || m.swap === 1)) bad('sanitizeInput let a bad swap through', raw);
        if ('extra' in m || 'polluted' in ({} as Record<string, unknown>)) bad('sanitizeInput copied unknown keys or polluted Object', raw);
      }
    } catch (e) { bad(`sanitizeInput threw ${(e as Error).message}`, raw); }
    // Bag actions: the same junk with an op name glued on, so every branch gets hostile values.
    const ops = ['move', 'equip', 'attach', 'detach', 'drop', 'use', 'take', 'buy', 'sell', 'buySkin', 'paint', 'banner', 'post', 'turnin', 'pet', 'xsell', 'xbuy', 'xwish', 'xback', 'xcollect', 'basepay', 'basepay', 'arena', 'siege', 'battle', 'battle', 'raid', 'bring', 'skill', 'unskill', 'build', 'again', 'name', 'stash', 'unstash', 'stashMove', 'stashAll', 'stashSort', 'stashPage', 'kitSave', 'kitWear', 'boom'];
    const near = (almost: readonly string[]) => (r() < 0.8 ? almost[Math.floor(r() * almost.length)] : junk(r));
    const bagRaw = raw && typeof raw === 'object' ? { ...(raw as object), op: ops[Math.floor(r() * ops.length)], uid: junk(r), x: junk(r), y: junk(r), slot: junk(r), mount: junk(r), look: r() < 0.5 ? { body: junk(r), eyes: junk(r) } : junk(r), gun: r() < 0.3 ? { weapon: near(['hornet', 'bfg']), atts: { optic: near(['red_dot', 'moon']), side: junk(r) }, skin: junk(r) } : junk(r), pile: junk(r), id: r() < 0.3 ? ['wolf', 'wolf.form', 'wolf.key', 'dragon', 'dragon.form', 'haven', 'wolf.form '][Math.floor(r() * 7)] : junk(r), hand: junk(r), target: junk(r), pay: junk(r), price: junk(r), n: junk(r), level: r() < 0.8 ? [1, 2, 3, 4, 0, 2.5, '3'][Math.floor(r() * 7)] : junk(r), name: junk(r), pet: junk(r), do: r() < 0.5 ? ['watch', 'leave', 'fight', 'bet', 'first', 'again', 'side', 'build', 'better', 'boost', 'order', 'go', 'ready'][Math.floor(r() * 13)] : junk(r), on: junk(r), own: junk(r), side: near(['humans', 'hive', 'robots']), size: junk(r), page: junk(r), at: near(['middle:0', 'humans:7', 'hive:8', 'robots:1', 'west', 'middle:0:1', '__proto__:0', 'south:-1']), kind: near(['turret', 'nest', 'toString', 'brute']), order: near(['attack', 'follow', 'guard', 'kill']), zone: near(['middle', 'gate_hive', 'hive', 'constructor']) } : raw;
    try {
      const b = sanitizeBagOp(bagRaw) as Record<string, unknown> | null;
      if (b) {
        for (const k of ['uid', 'x', 'y', ...(b['op'] === 'bring' ? [] : ['gun']), 'pile', 'pay', 'price', 'n', 'page']) if (k in b && !(Number.isInteger(b[k]) && (b[k] as number) >= 0)) bad(`sanitizeBagOp let a bad ${k} through`, bagRaw);
        if (b['op'] === 'arena' && 'side' in b && b['side'] !== 0 && b['side'] !== 1) bad('sanitizeBagOp let a bad side through', bagRaw);
        if (b['op'] === 'arena' && 'pay' in b && (b['pay'] as number) > 100) bad('sanitizeBagOp let a bet over the cap through', bagRaw);
        if ('hand' in b && b['hand'] !== 0 && b['hand'] !== 1) bad('sanitizeBagOp let a bad hand through', bagRaw);
        if (Object.keys(b).some(k => !['op', 'uid', 'x', 'y', 'rot', 'slot', 'gun', 'mount', 'pile', 'id', 'hand', 'target', 'pay', 'price', 'n', 'pet', 'do', 'on', 'own', 'side', 'size', 'page', 'level', 'at', 'kind', 'order', 'zone', 'name', ...(b['op'] === 'bring' ? ['look'] : [])].includes(k))) bad('sanitizeBagOp copied unknown keys', bagRaw);
        for (const k of ['pet', ...(b['op'] === 'pet' ? ['id'] : [])]) if (k in b && b[k] !== null && !petDef(b[k])) bad('sanitizeBagOp let an unknown pet through', bagRaw);
        if ((b['op'] === 'skill' || b['op'] === 'unskill') && !(SKILLS.has(b['id'] as string) || (b['op'] === 'unskill' && b['id'] === null))) bad('sanitizeBagOp let an unknown skill through', bagRaw);
        if (b['op'] === 'basepay' && ![1, 2, 3].includes(b['level'] as number)) bad('sanitizeBagOp let a bad base level through', bagRaw);
        if (b['op'] === 'build' && !isBuild(b['id'])) bad('sanitizeBagOp let an unknown build through', bagRaw);
        if (b['op'] === 'battle') {
          const [place, spot, more] = String(b['at'] ?? 'middle:0').split(':');
          if (![...ZONE_IDS, ...SIDES].includes(place) || !/^[0-7]$/.test(spot) || more !== undefined) bad('sanitizeBagOp let a bad building spot through', bagRaw);
          if ('kind' in b && !(BUILD_KINDS as readonly unknown[]).includes(b['kind'])) bad('sanitizeBagOp let an unknown building through', bagRaw);
          if ('zone' in b && !ZONE_IDS.includes(b['zone'] as string)) bad('sanitizeBagOp let an unknown zone through', bagRaw);
          if ('side' in b && !(SIDES as readonly unknown[]).includes(b['side'])) bad('sanitizeBagOp let an unknown side through', bagRaw);
          if ('order' in b && !['attack', 'follow', 'guard'].includes(b['order'] as string)) bad('sanitizeBagOp let an unknown order through', bagRaw);
          if ('id' in b && !(Number.isSafeInteger(b['id']) && (b['id'] as number) > 0)) bad('sanitizeBagOp let a bad building id through', bagRaw);
        }
        if (b['op'] === 'bring' && 'gun' in b && JSON.stringify(cleanBuild(b['gun'])) !== JSON.stringify(b['gun'])) bad('sanitizeBagOp let a made-up gun through', bagRaw);
        if (b['op'] === 'bring' && 'look' in b && JSON.stringify(cleanLook(b['look'])) !== JSON.stringify(b['look'])) bad('sanitizeBagOp let a made-up zombie through', bagRaw);
        if (b['op'] === 'name' && (chars(b['name'] as string) > 24 || BAD_CHARS.test(b['name'] as string))) bad('sanitizeBagOp let a bad gun name through', bagRaw);
        if (b['op'] === 'raid' && !(b['do'] === 'ready' || (b['do'] === 'go' && typeof b['own'] === 'boolean'))) bad('sanitizeBagOp let a bad raid through', bagRaw);
        if (b['op'] === 'xwish' && !tradeables().includes(b['id'] as string)) bad('sanitizeBagOp let an order for nothing we trade through', bagRaw);
      }
    } catch (e) { bad(`sanitizeBagOp threw ${(e as Error).message}`, bagRaw); }
    try {
      const w = sanitizeWatch(raw && typeof raw === 'object' ? { ...(raw as object), on: junk(r), next: junk(r) } : raw);
      if (w && (typeof w.on !== 'boolean' || typeof w.next !== 'boolean' || Object.keys(w).length !== 2)) bad('sanitizeWatch let something else through', raw);
    } catch (e) { bad(`sanitizeWatch threw ${(e as Error).message}`, raw); }
    const s = junk(r);
    try {
      const n = cleanName(s);
      if (n !== null && (chars(n) > 16 || BAD_CHARS.test(n) || LONE_SURROGATE.test(n) || n !== n.trim() || !n)) bad('cleanName let a bad name through', s);
      const c = cleanChat(s);
      if (c !== null && (chars(c) > CHAT_MAX || BAD_CHARS.test(c) || LONE_SURROGATE.test(c) || /\n/.test(c))) bad('cleanChat let a bad line through', s);
    } catch (e) { bad(`a cleaner threw ${(e as Error).message}`, s); }
  }
  return errs.length ? fail(...errs) : pass(`${cases} hostile messages: nothing threw, nothing bad got through (${accepted} inputs accepted after clamping)`);
}

// ── Static checks ─────────────────────────────────────────────────────────

/** Each `onMessage('x', … this.onX …)` handler must validate its payload and be rate limited. */
export function handlersChecked(): GateResult {
  const out: GateResult[] = [];
  for (const f of listFiles(SERVER, n => n.endsWith('.ts'))) {
    const src = read(f);
    const lines = src.split('\n');
    for (const m of src.matchAll(/onMessage\('([^'*]+)',.*?this\.(\w+)\(/g)) {
      const [, type, method] = m;
      const start = lines.findIndex(l => new RegExp(`^\\s+(private |public |protected )?(async )?${method}\\(`).test(l));
      if (start < 0) { out.push(fail(`${rel(f)}: handler ${method} for '${type}' not found`)); continue; }
      let end = start + 1;
      while (end < lines.length && !/^ {2}\S/.test(lines[end])) end++;
      const body = lines.slice(start, end).join('\n');
      const validates = /sanitize\w*\(|clean\w*\(|is[A-Z]\w*\(|typeof /.test(body);
      const limited = /this\.allow\(|tokens|takeToken\(/.test(body);
      if (!validates) out.push(fail(`${rel(f)}: '${type}' (${method}) uses the payload without checking it`));
      else if (!limited) out.push(fail(`${rel(f)}: '${type}' (${method}) has no rate limit`));
      else out.push(pass(`'${type}' is checked and rate limited`));
    }
  }
  return out.length ? worst(out) : fail('no onMessage handlers found in game-server/src: did the server move?');
}

export function simServerOwned(): GateResult {
  const out: GateResult[] = [];
  for (const f of listFiles(SIM, n => n.endsWith('.ts') && !n.endsWith('.spec.ts'))) {
    read(f).split('\n').forEach((l, i) => {
      if (/^\s*(\/\/|\*)/.test(l)) return;
      if (/Math\.random\(/.test(l)) out.push(fail(`${rel(f)}:${i + 1} uses Math.random: use w.rand so a front replays from its seed`));
      if (/Date\.now\(|new Date\(/.test(l)) out.push(fail(`${rel(f)}:${i + 1} reads the wall clock: the sim runs on w.time`));
    });
  }
  for (const f of listFiles(CLIENT, n => n.endsWith('.ts'))) {
    read(f).split('\n').forEach((l, i) => {
      if (/\b(setDoc|addDoc|updateDoc|deleteDoc|writeBatch|runTransaction)\b/.test(l)) out.push(fail(`${rel(f)}:${i + 1} writes to the database from the client: only the server writes game state`));
    });
  }
  return out.length ? worst(out) : pass('sim has no Math.random or wall clock; the client writes nothing to the database');
}

const SECRET = [
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /"private_key"\s*:/,
  /\bsk_(live|test)_[0-9a-zA-Z]{16,}/,
  /\bghp_[0-9A-Za-z]{30,}/,
  /\bxox[baprs]-[0-9A-Za-z-]{20,}/,
];

export function noSecrets(): GateResult {
  const roots = [path.join(ROOT, 'src', 'app', 'warfare'), path.join(ROOT, 'game-server'), path.join(ROOT, 'scripts', 'warfare-studio'), path.join(ROOT, 'scripts', 'warfare-forge')];
  const out: string[] = [];
  let n = 0;
  for (const r of roots) {
    for (const f of listFiles(r, name => /\.(ts|js|json|py|md|yml|yaml|env|txt)$/.test(name))) {
      if (/node_modules|[\\/]dist[\\/]|\.venv/.test(f)) continue;
      n++;
      const src = read(f);
      for (const re of SECRET) if (re.test(src)) out.push(`${rel(f)} looks like it holds a secret (${re.source.slice(0, 30)}…)`);
    }
  }
  return out.length ? fail(...out) : pass(`${n} files scanned, no keys or tokens`);
}

export const security: Department = {
  id: 'security',
  title: 'Security',
  playbook: 'scripts/warfare-studio/departments/security.md',
  commands: {
    fuzz: {
      help: 'Throw hostile messages at every shared input cleaner.',
      usage: '[--cases 50000] [--seed 1]',
      run(a) { const r = fuzz(num(a, 'cases', 50000), num(a, 'seed', 1)); r.lines.forEach(l => console.log(`${r.level === 'pass' ? 'ok  ' : 'FAIL'} ${l}`)); },
    },
    audit: {
      help: 'Run the static checks: handlers, server-owned sim, secrets.',
      run() { for (const r of [handlersChecked(), simServerOwned(), noSecrets()]) r.lines.forEach(l => console.log(`${r.level === 'pass' ? 'ok  ' : 'FAIL'} ${l}`)); },
    },
  },
  gates: [
    { id: 'fuzz', what: 'Input, name and chat cleaners survive 20,000 hostile messages', run: () => fuzz(20000) },
    { id: 'handlers', what: 'Every server message handler validates its payload and is rate limited', run: handlersChecked },
    { id: 'server-owned', what: 'The sim is deterministic and only the server writes game state', run: simServerOwned },
    { id: 'secrets', what: 'No private keys or tokens in Warfare code', run: noSecrets },
  ],
};

/**
 * Live ops: everything that runs on a clock. Events are JSON specs in scripts/warfare-studio/liveops/
 * events/, checked for caps and clashes; `studio liveops schedule` shows the next days as a player
 * will live them: Outpost rotations, nights, and events, in UTC and the owner's time zone.
 */
import * as path from 'node:path';
import { activeOutpost, OUTPOSTS, OUTPOST_ROTATE_S } from '../../../src/app/warfare/sim/rules';
import { clockAt, DAY_CYCLE_S } from '../../../src/app/warfare/sim/zombies';
import { camel, fail, listFiles, num, pass, read, rel, scaffold, slug, str, STUDIO, warn, worst, type Department, type GateResult } from '../lib/kit';

const EVENTS = path.join(STUDIO, 'liveops', 'events');

/** What an event may change, and the most it may change it (a bad spec can't break the economy). */
export const EFFECT_CAPS: Record<string, { min: number; max: number; what: string }> = {
  lootMult: { min: 1, max: 3, what: 'map loot and Scrap piles' },
  scrapMult: { min: 1, max: 2, what: 'Scrap from kills' },
  zombieMult: { min: 0.5, max: 2, what: 'how many zombies roam' },
  kpMult: { min: 1, max: 2, what: 'Kill Points toward gun tiers' },
};

export interface EventSpec {
  id: string;
  title: string;
  doc: string;
  'owner-call': 'Pending' | 'Yes' | 'No' | 'Later';
  live: boolean;
  repeat: 'once' | 'daily' | 'weekly';
  at: { date?: string; weekday?: number; hourUtc: number; minute: number };
  durationMin: number;
  effects: Record<string, number>;
  flag: string;
}

export const loadEvents = () => listFiles(EVENTS, n => n.endsWith('.json')).map(f => ({ file: f, spec: JSON.parse(read(f)) as EventSpec }));

/** Start times (ms) of an event inside [from, to). */
export function occurrences(e: EventSpec, from: number, to: number): number[] {
  const out: number[] = [];
  if (e.repeat === 'once') {
    const t = Date.parse(`${e.at.date}T${String(e.at.hourUtc).padStart(2, '0')}:${String(e.at.minute).padStart(2, '0')}:00Z`);
    if (t + e.durationMin * 60e3 > from && t < to) out.push(t);
    return out;
  }
  const d = new Date(from);
  d.setUTCHours(e.at.hourUtc, e.at.minute, 0, 0);
  let t = d.getTime() - 8 * 86400e3;
  for (; t < to; t += 86400e3) {
    if (e.repeat === 'weekly' && new Date(t).getUTCDay() !== e.at.weekday) continue;
    if (t + e.durationMin * 60e3 > from) out.push(t);
  }
  return out;
}

function checkEvent(file: string, e: EventSpec): GateResult {
  const n = rel(file);
  const errs: string[] = [];
  if (e.id !== path.basename(file, '.json')) errs.push(`id "${e.id}" must match the file name`);
  if (!e.title || !e.doc) errs.push('needs a title and a doc (where the owner approved it)');
  if (!['Pending', 'Yes', 'No', 'Later'].includes(e['owner-call'])) errs.push(`owner-call "${e['owner-call']}" is not Pending/Yes/No/Later`);
  if (e.live && e['owner-call'] !== 'Yes') errs.push('live, but the owner has not said Yes');
  if (!['once', 'daily', 'weekly'].includes(e.repeat)) errs.push(`repeat "${e.repeat}" is not once/daily/weekly`);
  if (e.repeat === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(e.at?.date ?? '')) errs.push('a once event needs at.date YYYY-MM-DD');
  if (e.repeat === 'weekly' && !(Number.isInteger(e.at?.weekday) && e.at.weekday! >= 0 && e.at.weekday! <= 6)) errs.push('a weekly event needs at.weekday 0 (Sunday) to 6');
  if (!(e.at?.hourUtc >= 0 && e.at.hourUtc <= 23 && e.at.minute >= 0 && e.at.minute <= 59)) errs.push('at.hourUtc 0-23 and at.minute 0-59');
  const cap = e.repeat === 'daily' ? 1440 : e.repeat === 'weekly' ? 7 * 1440 : 14 * 1440;
  if (!(e.durationMin > 0 && e.durationMin <= cap)) errs.push(`durationMin must be 1-${cap} for a ${e.repeat} event`);
  for (const [k, v] of Object.entries(e.effects ?? {})) {
    const c = EFFECT_CAPS[k];
    if (!c) errs.push(`effect "${k}" is not one of ${Object.keys(EFFECT_CAPS).join(', ')}`);
    else if (!(v >= c.min && v <= c.max)) errs.push(`effect ${k} ${v} outside ${c.min}-${c.max}`);
  }
  if (!/^warfare\.event\.[a-zA-Z0-9]+$/.test(e.flag ?? '')) errs.push('flag must look like warfare.event.<name> (every event ships behind a flag)');
  return errs.length ? fail(...errs.map(x => `${n}: ${x}`)) : pass(`${n} ok (${e.repeat}, ${e['owner-call']}${e.live ? ', live' : ''})`);
}

/** Two events changing the same thing at the same time stack into numbers nobody balanced. */
function clashes(evts: EventSpec[], days: number): GateResult {
  const from = Date.now(), to = from + days * 86400e3;
  const spans = evts.flatMap(e => occurrences(e, from, to).map(t => ({ e, a: t, b: t + e.durationMin * 60e3 })));
  const out: string[] = [];
  for (let i = 0; i < spans.length; i++) for (let j = i + 1; j < spans.length; j++) {
    const x = spans[i], y = spans[j];
    if (x.e.id === y.e.id || x.a >= y.b || y.a >= x.b) continue;
    const both = Object.keys(x.e.effects).filter(k => k in y.e.effects);
    if (both.length) out.push(`${x.e.id} and ${y.e.id} both change ${both.join(', ')} on ${new Date(Math.max(x.a, y.a)).toISOString().slice(0, 16)}Z`);
  }
  return out.length ? fail(...[...new Set(out)].slice(0, 6)) : pass(`no two events change the same thing at once in the next ${days} days`);
}

const hhmm = (ms: number, tz: string) => new Date(ms).toLocaleString('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit' });

export const liveops: Department = {
  id: 'liveops',
  title: 'Live ops',
  playbook: 'scripts/warfare-studio/departments/liveops.md',
  commands: {
    new: {
      help: 'Start an event spec (scripts/warfare-studio/liveops/events/<id>.json), Pending and not live.',
      usage: '<id> "<Title>"',
      run(a) {
        const id = slug(a._[0], 'event id');
        const p = scaffold('liveops-event.json', path.join(EVENTS, `${id}.json`), { id, title: a._[1] ?? id, camel: camel(id) });
        console.log(`Wrote ${rel(p)}. Set when it runs and its effects, then \`studio check\`.`);
      },
    },
    schedule: {
      help: 'The next days as players live them: events, nights and Outpost rotations.',
      usage: '[--days 3] [--tz Europe/Madrid]',
      run(a) {
        const days = num(a, 'days', 3), tz = str(a, 'tz', 'Europe/Madrid');
        const from = Date.now(), to = from + days * 86400e3;
        const rows: { t: number; line: string }[] = [];
        for (const { spec: e } of loadEvents()) for (const t of occurrences(e, from, to)) {
          rows.push({ t, line: `EVENT  ${e.title} for ${e.durationMin} min${e.live ? '' : ' (not live)'}${Object.keys(e.effects).length ? ' ' + JSON.stringify(e.effects) : ''}` });
        }
        // The world clock is wall-clock seconds (client/game.ts passes Date.now() / 1000).
        for (let s = Math.ceil(from / 1000 / OUTPOST_ROTATE_S) * OUTPOST_ROTATE_S; s * 1000 < to; s += OUTPOST_ROTATE_S) {
          rows.push({ t: s * 1000, line: `OUTPOST ${OUTPOSTS[activeOutpost(s).index].id} becomes the safe one` });
        }
        for (let s = Math.floor(from / 1000 / DAY_CYCLE_S) * DAY_CYCLE_S; s * 1000 < to; s += 60) {
          const now = clockAt(s), before = clockAt(s - 60);
          if (now.night && !before.night && s * 1000 >= from) rows.push({ t: s * 1000, line: 'NIGHT  falls (double loot, faster dead)' });
        }
        rows.sort((x, y) => x.t - y.t);
        const show = a['all'] ? rows : rows.filter(r => !r.line.startsWith('NIGHT') && !r.line.startsWith('OUTPOST')).concat(rows.filter(r => !r.line.startsWith('EVENT')).slice(0, 12)).sort((x, y) => x.t - y.t);
        for (const r of show) console.log(`${new Date(r.t).toISOString().slice(5, 16).replace('T', ' ')}Z  ${hhmm(r.t, tz).padEnd(13)}  ${r.line}`);
        if (!a['all']) console.log(`\n(first 12 nights and rotations shown; --all for every one. Times in UTC and ${tz}.)`);
      },
    },
  },
  gates: [
    {
      id: 'events',
      what: 'Every event spec is valid, capped, flagged, owner-approved before it goes live, and none stack the same effect',
      run() {
        const evts = loadEvents();
        if (!evts.length) return warn('no event specs yet');
        const ids = evts.map(x => x.spec.id);
        const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
        return worst([...evts.map(x => checkEvent(x.file, x.spec)), clashes(evts.map(x => x.spec), 28), dup.length ? fail(`duplicate event ids: ${dup.join(', ')}`) : pass('event ids unique')]);
      },
    },
  ],
};

/**
 * sound.ts — what Ashfall sounds like: guns, the dead, doors, footsteps and the wind, placed in the world.
 *
 * Browsers allow no sound before the first click, tap or key, so that is when the audio context is made and the
 * files are fetched; until then (or with no audio at all) every call here does nothing. One-off things arrive as
 * WarEvents (`event`); the rest (steps, groans, reloads, the ambience) is read off the world by `update`, which
 * game.ts calls once per sim step. It only reads the world and never changes it.
 *
 * Each sound: file → loudness and distance → a low-pass (distance and walls) → left/right → the master volume.
 */
import { sideIn } from '../sim/battle';
import { audioHidden, guardAudioContext } from '../../shared/sound/audio-visibility';
import { bodyOf, everybody } from '../sim/arena';
import { handStats } from '../sim/bag';
import { irradiated, MELTDOWN } from '../sim/meltdown';
import { HAVEN_RADIUS, inPit, MAP_PX, PIT, TILE, WEAPONS, type WeaponId } from '../sim/rules';
import { type FormId, formOf } from '../sim/forms';
import { itemDef, type Rarity } from '../sim/items';
import { RAID } from '../sim/raid';
import type { SupplyDrop } from '../sim/supply';
import { holdsIt, TERRITORIES } from '../sim/territory';
import { inHaven, lineOfSight, type Soldier, type WarEvent, type World, type Zombie } from '../sim/world';
import { clockAt, kindOf } from '../sim/zombies';
import { indoors, lastBolt, rainOf, skyNoise, WEATHER, weatherNow } from '../sim/weather';
import { BED_LOOP_S, type Later, place, type Placement, SOUNDS, shotSound, type SoundDef, type SoundName } from './sound-bank';
import { holdOf, raidNow } from './raid3d';
import { FALL_S } from './supply3d';
import { isMachine, MachineSound } from './machine-sound';

const KEY = 'xw.sound';
const BEDS = ['bed_day', 'bed_night', 'bed_haven', 'bed_rain', 'bed_storm'] as const;
/** Feet: rain drowns these more than it does gunfire. */
const FEET: ReadonlySet<SoundName> = new Set<SoundName>(['step', 'splash', 'shuffle']);
/** Most sounds at once; past it, a new one is dropped unless it is yours. */
const MAX_VOICES = 28;
/** The same sound from the same source inside this time is one sound (a shotgun's eight pellets are one shot). */
const SAME_S = 0.04;
/** World px walked between two footfalls, standing; the dead drag their feet in shorter steps. */
const STRIDE = 62;
const DRAG = 40;
/** Moving further than this in one step is a respawn or a teleport, not walking. */
const JUMP = 30;
/** Only the closest dead speak, so a horde is a crowd and not a wall of noise. */
const SPEAKERS = 5;
const LOW_HP = 30;
/**
 * What each creature (sim/forms.ts) sounds like: as it comes, at every blow, and in its big move. [sound, loudness, pitch].
 * The blow's own swipe is quick; its throat is heard only once in `GROWL_S`, or a fight is one long growl.
 */
type Voice = readonly (readonly [SoundName, number, number])[];
const FORM_VOICE: Readonly<Record<FormId, { comes: Voice; blow: Voice; throat: Voice; big: Voice }>> = {
  ghoul: { comes: [['screech', 1.3, 0.8]], blow: [['swipe', 1, 1.1]], throat: [['hunt', 0.6, 1.1]], big: [['screech', 1.5, 1], ['hunt', 1.2, 0.8]] },
  brute: { comes: [['roar', 0.9, 1.05]], blow: [['swipe', 1.4, 0.65], ['stomp', 0.8, 1.2]], throat: [['hunt', 0.9, 0.65]], big: [['stomp', 2, 0.9], ['blast', 0.7, 0.8], ['hunt', 1.2, 0.6]] },
  wolf: { comes: [['howl', 1, 1], ['snarl', 0.8, 0.9]], blow: [['swipe', 1, 1]], throat: [['snarl', 0.7, 1.1]], big: [['snarl', 1.2, 0.9], ['swipe', 1.2, 0.7]] },
  spider: { comes: [['chitter', 1.2, 0.85], ['screech', 0.6, 0.6]], blow: [['spit', 0.8, 1]], throat: [['chitter', 0.35, 1.2]], big: [['spit', 1.3, 0.7], ['chitter', 0.8, 1]] },
  bat: { comes: [['shriek', 1.2, 0.8], ['flag', 2, 0.8]], blow: [['swipe', 0.9, 1.2]], throat: [['shriek', 0.45, 1.25]], big: [['shriek', 1, 1.05], ['flag', 2, 1]] },
  machine: { comes: [['servo', 1.2, 1], ['stomp', 1.2, 1]], blow: [['shot_hornet', 1, 0.8]], throat: [], big: [['rocket', 1, 1], ['bolt', 1, 0.8]] },
};
const GROWL_S = 1.8;
/** When each part of a reload is heard, as a share of the reload. */
const RELOAD_PARTS: readonly (readonly [number, SoundName])[] = [[0.04, 'mag_out'], [0.55, 'mag_in'], [0.85, 'bolt']];
const SHELL_PARTS: readonly (readonly [number, SoundName])[] = [[0.1, 'shell_in'], [0.28, 'shell_in'], [0.46, 'shell_in'], [0.64, 'shell_in'], [0.88, 'bolt']];

/** A sound longer than this moves with whatever makes it, and fades as you walk away from it. */
const LONG_S = 1.5;
/** Asked for before its files are here, a sound still plays if they land this soon after; later it would be a lie. */
const LATE_S = 1.5;
/** A round that passes this close to your head is heard passing. */
const NEAR_MISS = 1.6 * TILE;
/** Seconds from the shot to the hand on the pump or the bolt, and to the brass on the ground. */
const PUMP_S = 0.2, BOLT_S = 0.3, BRASS_S = 0.34;
/** The King and the Foreman walk in longer, heavier steps than the dead who follow them. */
const HEAVY_STRIDE = 58;
/** A pet speaks up once in this many seconds, and more when its owner kills. */
const PET_S = [20, 50] as const;

/** The plane's recording is loudest this far in; it passes over as it lets the crate go (client/supply3d.ts). */
const PLANE_NEAR_S = 4.5;

export interface SoundSettings { volume: number; muted: boolean }

export function readSoundSettings(): SoundSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>;
    return { volume: typeof s.volume === 'number' && s.volume >= 0 && s.volume <= 1 ? s.volume : 0.7, muted: s.muted === true };
  } catch { return { volume: 0.7, muted: false }; }
}

interface Take { buffer: AudioBuffer; /** Where the sound starts (MP3 files open with a little silence). */ at: number }
/** What was last heard of a soldier, to notice what changed. */
interface Ear { x: number; y: number; walked: number; reload: number; part: number; swings: number; /** No second cry before this, and when the pet speaks next. */ cry: number; pet: number; risen: boolean; /** Of a creature: its blows and big moves so far, and its next growl. */ blows: number; bigs: number; growl: number }
/** A long sound still playing, placed anew as you and its maker move. */
interface Held { name: SoundName; at: { x: number; y: number }; vol: number; gain: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode | null }
interface Throat { x: number; y: number; walked: number; next: number; hunting: boolean }

/** The rail over the pit: just off its middle, so shots have a side. */
const PIT_EAR = { x: (PIT.x + PIT.size / 2 + 1) * TILE, y: (PIT.y + PIT.size / 2 + 1) * TILE };

export class WarSound {
  settings = readSoundSettings();
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly takes = new Map<SoundName, Take[]>();
  private readonly turn = new Map<SoundName, number>();
  private readonly beds = new Map<string, GainNode>();
  private readonly recent = new Map<string, number>();
  private readonly ears = new Map<string, Ear>();
  private readonly throats = new Map<number, Throat>();
  private voices = 0;
  private readonly held = new Set<Held>();
  /** Sounds due at a world time: a bolt after its shot, a grenade landing. */
  private due: { t: number; name: SoundName; at?: { x: number; y: number }; from: string; vol: number; rate: number }[] = [];
  /** The drop whose plane has been heard. */
  private flown: SupplyDrop | null = null;
  private closed = false;
  /** The machines' feet, guns and end (client/machine-sound.ts). */
  readonly machines = new MachineSound(this.world, (...a) => this.play(...a), () => { if (this.ctx) void this.need('machines'); });
  private mine: { alive: boolean; active: number; dry: boolean; rev: number; items: number; scrap: number; using: boolean; heartAt: number; night: boolean } | null = null;
  /** Names played, newest last (browser tests read it). */
  private readonly log: string[] = [];
  private failed = 0;
  private readonly wake = () => this.unlock();

  /** `right` is the world direction of screen right (the camera never turns). */
  constructor(private readonly world: World, private readonly me: Soldier, private readonly right: { x: number; y: number }) {
    // Touch only counts as a gesture when the finger lifts, so listen for both ends.
    for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.addEventListener(e, this.wake, true);
    // Arriving by a click on the library's button is already a gesture.
    if (navigator.userActivation?.hasBeenActive) this.unlock();
    if (navigator.webdriver) (window as unknown as Record<string, unknown>)['__warsound'] = () => ({
      state: this.ctx?.state ?? 'none', files: [...this.takes.values()].reduce((n, t) => n + t.length, 0), failed: this.failed,
      played: [...this.log], volume: this.master?.gain.value ?? null, voices: this.voices,
    });
  }

  dispose(): void {
    this.closed = true;
    this.unlisten();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    delete (window as unknown as Record<string, unknown>)['__warsound'];
  }

  set(s: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...s };
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* storage blocked: lasts until reload */ }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(this.level(), this.ctx.currentTime, 0.03);
  }

  /** The slider is squared: halfway sounds like half as loud. */
  private level(): number { return this.settings.muted ? 0 : this.settings.volume ** 2 * 1.6; }

  // ── Start ────────────────────────────────────────────────────────────────

  private unlisten(): void {
    for (const e of ['pointerdown', 'pointerup', 'keydown'] as const) window.removeEventListener(e, this.wake, true);
  }

  private unlock(): void {
    if (this.closed || audioHidden()) return;
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') { this.unlisten(); return; }
      const ctx = this.ctx = guardAudioContext(new AudioContext({ latencyHint: 'interactive' }));
      this.master = ctx.createGain();
      this.master.gain.value = this.level();
      // A squad firing at once is held down here, not clipped.
      const squash = ctx.createDynamicsCompressor();
      squash.threshold.value = -14; squash.ratio.value = 6; squash.attack.value = 0.002; squash.release.value = 0.16;
      squash.connect(this.master).connect(ctx.destination);
      this.bus = squash;
      void this.load(ctx);
    }
    const ctx = this.ctx;
    if (ctx.state === 'running') this.unlisten();
    else void ctx.resume().then(() => { if (ctx.state === 'running') this.unlisten(); }).catch(() => undefined);
  }
  private bus: AudioNode | null = null;

  /** Sounds most visits never need, fetched the first time they are about to be. */
  private readonly asked = new Map<Later, Promise<void>>();
  private need(what: Later): Promise<void> {
    let coming = this.asked.get(what);
    if (!coming) this.asked.set(what, coming = this.load(this.ctx!, what)); // nothing asks before the first click makes the context
    return coming;
  }

  private async load(ctx: AudioContext, later?: Later): Promise<void> {
    await Promise.all((Object.entries(SOUNDS) as [SoundName, SoundDef][]).filter(([, d]) => d.later === later).flatMap(([name, def]) => Array.from({ length: def.takes }, async (_, i) => {
      try {
        const r = await fetch(`/assets/warfare/sounds/${name}-${i}.mp3`);
        if (!r.ok) throw new Error(String(r.status));
        const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
        if (this.closed) return;
        const take: Take = { buffer, at: opening(buffer) };
        const list = this.takes.get(name) ?? [];
        list.push(take);
        this.takes.set(name, list);
        if ((BEDS as readonly string[]).includes(name)) this.startBed(ctx, name, take);
      } catch { this.failed++; } // one missing sound is one silence, never a broken game
    })));
  }

  private startBed(ctx: AudioContext, name: string, take: Take): void {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = take.buffer;
    src.loop = true;
    src.loopStart = take.at + 0.05;
    src.loopEnd = src.loopStart + BED_LOOP_S;
    g.gain.value = 0;
    src.connect(g).connect(this.bus!);
    src.start(0, src.loopStart);
    this.beds.set(name, g);
  }

  // ── Playing ──────────────────────────────────────────────────────────────

  /**
   * Play a sound; `at` places it in the world (left out: it is yours, in both ears), `from` names its source,
   * `vol` scales it, `rate` below 1 makes it deeper. Pitch wanders a little so repeats never sound copied.
   */
  private play(name: SoundName, at?: { x: number; y: number }, from = '', vol = 1, rate = 1): void {
    const ctx = this.ctx, list = this.takes.get(name);
    if (!ctx || ctx.state !== 'running' || this.settings.muted) return;
    const now = ctx.currentTime, key = `${name}|${from}`;
    if (now - (this.recent.get(key) ?? -1) < SAME_S) return;
    const def: SoundDef = SOUNDS[name];
    const mine = !at || from === this.me.id;
    if (this.voices >= MAX_VOICES && !mine) return;
    let p: Placement = { gain: 1, pan: 0, cutoff: 0 };
    if (at && !mine) {
      const heard = this.hear(name, at); // most of the city, most of the time, is out of earshot
      if (!heard || heard.gain * vol < 0.004) return;
      p = heard;
    }
    if (this.recent.size > 200) this.recent.clear();
    this.recent.set(key, now);
    if (!list?.length) {
      if (def.later) void this.need(def.later).then(() => { if (!this.closed && this.takes.has(name) && ctx.currentTime - now < LATE_S) this.play(name, at, from, vol, rate); });
      return;
    }
    const n = (this.turn.get(name) ?? Math.floor(Math.random() * list.length)) % list.length;
    this.turn.set(name, n + 1);

    const src = ctx.createBufferSource(), g = ctx.createGain(), long = !!at && !mine && list[n].buffer.duration > LONG_S;
    src.buffer = list[n].buffer;
    src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    g.gain.value = def.gain * p.gain * vol;
    let tail: AudioNode = src.connect(g), lp: BiquadFilterNode | null = null, pan: StereoPannerNode | null = null;
    if (p.cutoff) {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = p.cutoff; lp.Q.value = 0.5;
      tail = tail.connect(lp);
    }
    // Safari before 14.1 has no panner: play it in the middle.
    if ((p.pan || long) && ctx.createStereoPanner) {
      pan = ctx.createStereoPanner();
      pan.pan.value = p.pan;
      tail = tail.connect(pan);
    }
    tail.connect(this.bus!);
    const held: Held | null = long && lp ? { name, at, vol, gain: g, lp, pan } : null;
    if (held) this.held.add(held);
    this.voices++;
    src.onended = () => { this.voices--; if (held) this.held.delete(held); tail.disconnect(); };
    src.start(0, list[n].at);
    this.log.push(name);
    if (this.log.length > 200) this.log.shift();
  }

  /** How a sound made at `at` reaches you, or null when it does not. */
  private hear(name: SoundName, at: { x: number; y: number }): Placement | null {
    const ear = this.ear, dx = at.x - ear.x, dy = at.y - ear.y, def: SoundDef = SOUNDS[name];
    const range = (def.range ?? 600) * skyNoise(this.world, FEET.has(name) ? WEATHER.rainSteps : WEATHER.rainNoise);
    if (dx * dx + dy * dy >= range * range) return null;
    return place(dx, dy, range, this.right, !lineOfSight(this.world, ear.x, ear.y, at.x, at.y, 0.95, 0.95));
  }

  /** Long sounds follow you and whoever makes them: walk away from a fire and it fades. */
  private follow(): void {
    const now = this.ctx!.currentTime;
    for (const h of this.held) {
      const p = this.hear(h.name, h.at);
      h.gain.gain.setTargetAtTime(p ? SOUNDS[h.name].gain * p.gain * h.vol : 0, now, 0.08);
      if (!p) continue;
      h.lp.frequency.setTargetAtTime(p.cutoff, now, 0.08);
      h.pan?.pan.setTargetAtTime(p.pan, now, 0.08);
    }
  }

  /** Play it `s` seconds of the war from now; `at` may move until then. */
  private soon(s: number, name: SoundName, at?: { x: number; y: number }, from = '', vol = 1, rate = 1): void {
    if (this.due.length < 60) this.due.push({ t: this.world.time + s, name, at, from, vol, rate });
  }
  private comeDue(): void {
    const now = this.world.time;
    if (!this.due.some(d => d.t <= now)) return;
    const ripe = this.due.filter(d => d.t <= now);
    this.due = this.due.filter(d => d.t > now);
    for (const d of ripe) this.play(d.name, d.at, d.from, d.vol, d.rate);
  }

  /** With Lucky you hear the pit from its rail, not from Haven. */
  private get ear(): { x: number; y: number } { return this.world.arena.watching.has(this.me.id) && !inPit(this.me.x, this.me.y) ? PIT_EAR : this.me; }

  // ── What happened ────────────────────────────────────────────────────────

  event(e: WarEvent): void {
    if (!this.ctx) return;
    const me = this.me.id, who = (id: string) => bodyOf(this.world, id);
    switch (e.type) {
      case 'shot': {
        const s = who(e.by);
        this.play(shotSound(e.weapon, s ? handStats(this.world, s).silenced : !!WEAPONS[e.weapon].silenced), { x: e.x1, y: e.y1 }, e.by);
        if (s) this.afterShot(s, e.weapon);
        if (e.by !== me) this.nearMiss(e);
        // Only a shot stopped short met a wall; flesh is heard from its own event.
        if (Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < WEAPONS[e.weapon].range * 0.95) { this.play('hit_wall', { x: e.x2, y: e.y2 }, `w${e.by}`); if (Math.random() < 0.15) this.play('ricochet', { x: e.x2, y: e.y2 }, `w${e.by}`); }
        break;
      }
      case 'heard': this.play(shotSound(e.weapon, e.silenced), e, `h${e.x},${e.y}`); break;
      case 'hit':
        if (e.zombie && this.machines.near(e)) { this.play('hit_armour', e, 'plate', 1.3, 0.8); if (Math.random() < 0.3) this.play('ricochet', e, 'plate'); }
        else this.play('hit_flesh', e.victim === me ? undefined : e, 'flesh');
        if (e.victim) this.cry(who(e.victim));
        if (e.by === me && e.victim !== me) this.play(e.armour === 'broke' ? 'armour_break' : e.armour ? 'hit_armour' : 'hit_mark');
        break;
      case 'zombieKill':
        this.play('zombie_die', e, 'dead');
        if (e.killer === me) this.play('kill');
        this.petCheers(e.killer);
        break;
      case 'kill': if (e.killer === me) this.play('kill'); this.petCheers(e.killer); break;
      case 'death': {
        const s = who(e.victim);
        if (e.victim === me) this.play('death');
        if (s && !this.ears.get(e.victim)?.risen) this.play('dying', { x: s.x, y: s.y }, e.victim); // one of the dead dies as they do
        break;
      }
      case 'bite': {
        const s = who(e.target);
        if (s) { this.play('bite', s, e.target); this.cry(s); }
        break;
      }
      // The infection won: whoever it was calls out as one of them.
      case 'infected': { const s = who(e.victim); if (s) this.play('hunt', s, e.victim, 0.9, 0.9); break; }
      case 'bitten': if (e.victim === me) this.play('infected'); break;
      case 'cured': if (e.victim === me) this.play('cured'); break;
      case 'arena':
        if (e.what === 'down') {
          const s = who(e.who);
          if (s) this.play('dying', { x: s.x, y: s.y }, e.who);
          this.play('cheer', PIT_EAR, 'crowd');
          if (e.by === me) this.play('kill');
        } else if (e.who === me && e.what !== 'back') this.play('find_epic');
        break;
      case 'supply':
        // The flare is struck as the plane is called, and again when its dye catches on whoever opened the crate.
        void this.need('supply');
        if (e.what === 'landed') this.play('crate_land', e, 'crate');
        if (e.what === 'opened') this.play('crate_open', e, 'crate');
        if (e.what === 'inbound' || e.what === 'opened') this.play('flare', e, 'flare');
        break;
      // The King's roar carries like a gunshot; it is on its way as soon as the ground warns of him.
      case 'king':
        void this.need('night');
        if (e.what === 'rose' || e.what === 'roar' || e.what === 'charge') this.play('roar', e, 'king', e.what === 'rose' ? 1.2 : 1);
        if (e.what === 'rose') this.play('blast', e, 'king', 0.8, 0.7);
        if (e.what === 'stun') this.play('door_bang', e, 'king', 1.4, 0.7);
        if (e.what === 'slain') this.play('roar', e, 'king', 1.2, 0.7);
        break;
      case 'foreman':
        void this.need('night');
        if (e.what === 'vent') this.play('gurgle', e, 'foreman', 2.4, 0.6);
        if (e.what === 'rose') this.play('roar', e, 'foreman', 0.8, 1.15);
        if (e.what === 'slain') this.play('roar', e, 'foreman', 0.9, 0.8);
        break;
      case 'machine': this.machines.event(e); if (e.what === 'down' && e.who === me) this.play('kill'); break;
      case 'blast': this.play('blast', e, 'blast'); break;
      case 'pop': this.play('hit_flesh', e, 'pop', 1.6, 0.6); break;
      // A creature's blows and big moves are read off its counters (`creature`); here is what those cannot say.
      case 'beast': {
        const ear = this.ears.get(e.by);
        if (e.what === 'on') {
          void this.need('forms');
          if (ear) ear.blows = ear.bigs = 0;
          this.say(FORM_VOICE[e.form].comes, e, e.by);
          this.play('hit_flesh', e, `t${e.by}`, 1.4, 0.6);
        } else if (e.what === 'off') this.play('swipe', e, e.by, 1, 0.6);
        else if (e.what === 'broke') { this.play(e.form === 'machine' ? 'armour_break' : 'zombie_die', e, e.by, 1.2, 0.8); this.play('hit_flesh', e, `t${e.by}`, 1.6, 0.6); }
        else if (e.what === 'land') this.play('stomp', e, `t${e.by}`, 1.6, 1.1);
        else if (e.what === 'quake') this.play('stomp', e, `t${e.by}`, 0.9);
        else if (e.what === 'web') this.play('spit', { x: e.x2 ?? e.x, y: e.y2 ?? e.y }, `t${e.by}`, 1, 0.5);
        else if (e.what === 'rocket') this.play('frag', { x: e.x2 ?? e.x, y: e.y2 ?? e.y }, `t${e.by}`);
        else if (e.what === 'wreck') this.play('frag', e, `t${e.by}`, 1.1, 0.9);
        break;
      }
      case 'rank': if (e.who === me) { this.play('drum'); this.play('find_epic', undefined, '', 1.2); } break;
      // Zombies vs Humans (sim/siege.ts).
      case 'siege':
        void this.need('night');
        void this.need('secret');
        if (e.what === 'wave') { this.play('drum'); this.play('horde', undefined, 'horde', 0.9); }
        else if (e.what === 'first' || e.what === 'last') { this.play('drum'); this.play('roar', undefined, 'siege', 0.5, 0.8); }
        else if (e.what === 'turned') this.play('infected', undefined, 'siege', 0.7);
        else this.play(e.win === (bodyOf(this.world, me)?.risen ? 'dead' : 'humans') ? 'find_epic' : 'drum');
        break;
      // The Raid (sim/raid.ts): yours alone, and the last minute opens with the siren.
      case 'raid':
        if (e.who !== me) break;
        void this.need('night');
        if (e.what === 'late') this.play('siren');
        else if (e.what === 'home') this.play('find_epic', undefined, '', 1.2);
        else if (e.what === 'lost') this.play('drum', undefined, '', 1.2, 0.6);
        else { void this.need('war'); this.soon(0.5, 'drum'); } // going in may be the first press of all: the speakers need a moment
        break;
      // The zone battle (sim/battle.ts): what buildings do is heard where they stand.
      case 'battle': {
        const side = this.world.battle && sideIn(this.world, me);
        if (e.what === 'start') this.play('drum');
        else if (e.what === 'taken') this.play(e.side === side ? 'find_rare' : 'infected', undefined, 'zone', 1);
        else if (e.what === 'over') this.play(e.side === side ? 'find_epic' : 'drum');
        break;
      }
      case 'fired': {
        const at = { x: e.x1, y: e.y1 };
        if (e.build === 'turret') this.play(shotSound('hornet', false), at, `f${Math.round(e.x1)}`, 0.5);
        else if (e.build === 'lance') this.play('sentinel_shot', at, 'lance', 0.45, 1.5);
        else if (e.build === 'cannon') this.play('blast', at, 'cannon', 0.7, 1.3);
        else this.play('hit_flesh', at, 'spit', 1.2, 0.6);
        break;
      }
      case 'razed': this.play('blast', e, 'razed', 0.9, 0.8); break;
      case 'howl': void this.need('night'); this.play('roar', e, 'howl', 0.8, 1.5); break;
      // The Anvil, the Lamplighter and the small things (sim/secret.ts). What the whole district hears is in both ears.
      case 'secret':
        void this.need('secret'); // for whoever came in between two waves
        // A better gun takes a bigger hammer.
        if (e.what === 'forged') this.play('forged', e.who === me ? undefined : e, e.who === me ? '' : 'anvil', e.who === me ? 1.3 : 1, 1.12 - 0.12 * e.n);
        // Three lanterns make a minor chord.
        else if (e.what === 'lantern') this.play('lantern', undefined, '', 1, [1, 1, 1.19, 1.5][e.n]);
        else if (e.what === 'awake') { this.play('roar', undefined, 'secret', 0.45, 0.55); this.play('drum', undefined, '', 1, 0.7); }
        // Four seconds until he is here (SECRET.comesS): steps under the street, closer each time.
        else if (e.what === 'called') for (const k of [0, 1, 2]) this.soon(0.3 + k * 1.2, 'stomp', undefined, 'secret', 0.8 + k * 0.5, 0.6);
        else if (e.what === 'came') { this.play('drum', undefined, '', 1.2, 0.8); this.play('roar', e, 'secret', 1.2, 0.75); }
        else if (e.what === 'soul') this.play('soul', e, 'secret');
        else if (e.what === 'drummer') this.play('drummer', e, 'secret');
        else if (e.what === 'knock') this.play('knock', e, 'secret', 1, 1 - 0.03 * e.n); // it gives a little each time
        else if (e.what === 'gave') this.play('gave', e, 'secret');
        else if (e.what === 'laid') this.play('laid');
        else if (e.what === 'march') this.play('march');
        else this.play('hint');
        break;
      // Many throats at once, from where they rose.
      case 'horde':
        if (e.what === 'beaten') { if (e.who === me) this.play('find_rare'); break; }
        this.play('horde', e, 'horde', e.who === me ? 1.3 : 1);
        break;
      case 'swing': this.play('swipe', e, e.by); break;
      case 'throw':
        void this.need('arms');
        this.play('swipe', { x: e.x0, y: e.y0 }, e.by, 0.8);
        if (e.by === me) this.play('dry', undefined, 'pin', 1, 1.4); // the pin
        // A bottle breaks where it lands; the rest clatter, and that is your warning.
        if (itemDef(e.item)?.throwable?.does !== 'fire') this.soon(e.land - this.world.time, 'hit_armour', { x: e.x, y: e.y }, 'land', 1.2, 0.7);
        break;
      case 'burst': {
        const does = itemDef(e.item)?.throwable?.does;
        if (does === 'blast') this.play('frag', e, 'frag');
        else if (does === 'fire') { this.play('bottle', e, 'fire'); this.play('fire', e, 'fire'); }
        else if (does === 'smoke') this.play('smoke', e, 'smoke');
        else if (does === 'flash') this.play('flashbang', e, 'flash');
        else this.lure = { x: e.x, y: e.y, next: this.world.time, ends: this.world.time + itemDef(e.item)!.throwable!.lasts };
        break;
      }
      case 'blinded': if (e.victim === me) this.ringing(e.until - this.world.time); break;
      case 'bounty': {
        const by = e.by ? who(e.by) : undefined;
        if (e.what === 'taken' && by) this.play('hit_flesh', by, 'head');
        else if (e.what === 'paid' && (e.by === me || e.posters?.includes(me))) this.play('cash', undefined, '', 1.4);
        else if (e.what === 'down' && e.by === me) this.play('drum');
        else if (e.target === me && (e.what === 'posted' || e.what === 'streak')) this.play('infected');
        break;
      }
      case 'territory': {
        const i = TERRITORIES.findIndex(d => d.id === e.site);
        if (i < 0) break; // pay day: the Scrap is heard as it arrives
        if (e.what === 'attack') { if (holdsIt(this.world, this.world.territory.holds[i], me)) this.play('horn'); break; }
        this.play('flag', TERRITORIES[i], 'flag');
        if (e.what === 'lost' && e.who === me) this.play('horn', undefined, '', 1, 0.8);
        if (e.what === 'taken' && holdsIt(this.world, this.world.territory.holds[i], me)) this.play('drum');
        break;
      }
      case 'market': if (e.who === me) this.play(e.what === 'sold' ? 'cash' : 'pickup'); break;
      case 'challenge': if (e.who === me) this.play('find_rare'); break;
      case 'basePay': if (e.who === me && e.n) this.play('cash'); break;
      case 'skinReady': if (e.victim === me) this.play('find_rare'); break;
      case 'season': case 'dayPrize': case 'pet': if (e.who === me) this.play('find_epic'); break;
      case 'opening': {
        const n = this.world.map.size, o = this.world.map.openings?.get(e.i);
        const at = { x: (e.i % n + 0.5) * TILE, y: (Math.floor(e.i / n) + 0.5) * TILE };
        const name: SoundName = e.why === 'open' ? 'door_open' : e.why === 'close' ? 'door_close' : e.why === 'plank' ? 'hammer'
          : e.why === 'break' ? (o?.kind === 'window' ? 'glass' : 'splinter') : e.why === 'unplank' ? 'splinter' : 'door_bang';
        this.play(name, at, `o${e.i}`);
        break;
      }
    }
  }

  /** The King's fists reach the ground. */
  slam(at: { x: number; y: number }): void { this.play('blast', at, 'slam', 0.9, 0.75); this.play('stomp', at, 'slam', 2); }

  /** What the hands do once the shot is gone. Your own last round is followed by a reload, not by the bolt. */
  private afterShot(s: Soldier, gun: WeaponId): void {
    const mine = s === this.me;
    if (gun === 'mule12' || gun === 'longreach' || gun === 'stag') {
      if (!mine || s.guns[s.active].ammo > 0) this.soon(gun === 'mule12' ? PUMP_S : BOLT_S, gun === 'mule12' ? 'pump' : 'bolt_cycle', s, s.id);
    } else if (mine && Math.random() < 0.5) this.soon(BRASS_S, 'casing', undefined, 'brass');
  }

  /** Somebody else's round went by your head and kept going. */
  private nearMiss(e: Extract<WarEvent, { type: 'shot' }>): void {
    const { x, y, alive, inSafe } = this.me, dx = e.x2 - e.x1, dy = e.y2 - e.y1, len = Math.hypot(dx, dy);
    if (!alive || inSafe || len < 1) return;
    const along = ((x - e.x1) * dx + (y - e.y1) * dy) / len;
    if (along < 2 * TILE || along > len - TILE) return; // the shooter is beside you, or it stopped at you
    const at = { x: e.x1 + (dx / len) * along, y: e.y1 + (dy / len) * along };
    if (Math.hypot(at.x - x, at.y - y) < NEAR_MISS) this.play('whiz', at, 'whiz');
  }

  /** A hurt soldier cries out, but not at every round of a burst. */
  private cry(s: Soldier | undefined): void {
    const e = s?.alive && !s.risen ? this.ears.get(s.id) : undefined;
    if (!e || !s || this.world.time < e.cry) return;
    e.cry = this.world.time + 0.7 + Math.random() * 0.6;
    this.play('hurt', s, s.id);
  }

  private petCheers(owner: string): void {
    const s = bodyOf(this.world, owner);
    if (s && Math.random() < 0.6) this.petSays(s);
  }
  /** The stray is a small Walker, so it speaks like one, higher. */
  private petSays(s: Soldier): void {
    const pet = s.pets?.on;
    if (!pet) return;
    if (pet === 'stray') this.play('groan', { x: s.x, y: s.y }, `pet${s.id}`, 0.4, 1.7); else this.play(pet === 'crow' ? 'crow' : 'drone', { x: s.x, y: s.y }, `pet${s.id}`);
  }

  /** You picked something up that not every crate holds. */
  find(rarity: Rarity): void {
    if (rarity === 'rare') this.play('find_rare'); else if (rarity === 'epic' || rarity === 'legendary') this.play('find_epic');
  }

  // ── What is going on ─────────────────────────────────────────────────────

  update(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.comeDue();
    this.follow();
    this.ambience();
    this.bell();
    this.thunder();
    this.flyover();
    this.calling();
    this.geiger();
    this.raid();
    for (const s of everybody(this.world)) this.soldier(s);
    this.dead();
    this.myself();
  }

  /** The bolt is seen first; the thunder follows, later and duller the further off it struck. */
  private bolt = 0;
  private thunder(): void {
    const b = lastBolt(this.world);
    if (!b || b.at === this.bolt || this.world.time < b.at + 0.3 + b.roll * 2.2) return;
    this.bolt = b.at;
    if (this.world.time - b.at < 4) this.play('thunder', undefined, '', (1 - 0.55 * b.roll) * (indoors(this.world, this.me.x, this.me.y) ? 0.6 : 1));
  }

  /** Wind by day, a howling dark by night, Haven's generator and fire as you come near it, and the weather over it all. */
  private ambience(): void {
    const day = clockAt(this.world.time).daylight;
    const out = Math.hypot(this.me.x - MAP_PX / 2, this.me.y - MAP_PX / 2) - HAVEN_RADIUS * 0.6;
    const haven = Math.max(0, Math.min(1, 1 - out / (HAVEN_RADIUS * 1.2)));
    const now = this.ctx!.currentTime, sky = weatherNow(this.world), rain = rainOf(sky);
    const coming = sky.untilChange < WEATHER.warn ? sky.next : null;
    const windy = (k: string | null) => k === 'storm' || k === 'ash';
    if (rain || coming === 'rain' || coming === 'storm') void this.need('rain');
    if (sky.sky === 'storm' || coming === 'storm') void this.need('storm');
    if (windy(sky.sky) || windy(coming)) void this.need('wind');
    const dry = 1 - 0.6 * rain, roof = indoors(this.world, this.me.x, this.me.y) ? 0.45 : 1;
    for (const [name, k] of [['bed_day', day * (1 - haven * 0.5) * dry], ['bed_night', (1 - day) * (1 - haven * 0.6) * dry], ['bed_haven', haven], ['bed_rain', rain * roof * (sky.sky === 'storm' ? 1.25 : 1)], ['bed_storm', windy(sky.sky) ? sky.k * roof * (1 - haven * 0.5) : 0]] as const) {
      this.beds.get(name)?.gain.setTargetAtTime(SOUNDS[name].gain * k, now, 0.5);
    }
  }

  /** The gong as a round in the pit opens. */
  private rung = 0;
  private bell(): void {
    const { phase, goAt } = this.world.arena;
    if (phase !== 'fight' || goAt === this.rung || this.world.time < goAt) return;
    this.rung = goAt;
    if (this.world.time - goAt < 1) this.play('gong', PIT_EAR, 'pit');
  }

  private flyover(): void {
    const d = this.world.supply.drop, t = this.world.time;
    if (!d || d === this.flown || t < d.lands - FALL_S - PLANE_NEAR_S) return;
    this.flown = d;
    if (t < d.lands - FALL_S) this.play('plane', d, 'plane');
  }

  /** Ears ringing after a flash: one thin tone that dies away with the blindness. */
  private ringing(seconds: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.bus || seconds <= 0) return;
    const tone = ctx.createOscillator(), gain = ctx.createGain(), now = ctx.currentTime;
    tone.frequency.value = 3400;
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + seconds + 0.6);
    tone.connect(gain).connect(this.bus);
    tone.start(now); tone.stop(now + seconds + 0.7);
  }

  /** The Geiger counter: dry clicks at no steady beat, quicker the deeper you are in the glow. */
  private clickAt = 0;
  private geiger(): void {
    const ctx = this.ctx!, me = this.me, now = ctx.currentTime;
    if (!this.bus || !me.alive || me.risen || me.inSafe || now < this.clickAt || !irradiated(this.world.time, me.x, me.y)) return;
    const deep = 1 - Math.hypot(me.x - MELTDOWN.x, me.y - MELTDOWN.y) / MELTDOWN.radius;
    this.clickAt = now - Math.log(1 - Math.random()) * (0.22 - 0.15 * deep);
    const click = ctx.createOscillator(), gain = ctx.createGain();
    click.type = 'square'; click.frequency.value = 1700 + Math.random() * 900;
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.012);
    click.connect(gain).connect(this.bus);
    click.start(now); click.stop(now + 0.016);
  }

  /** On a raid: the mask whistles as its filter runs dry (the dead hear it too), and the hatch winds open while you hold a way out. */
  private whistleAt = 0;
  private crankAt = 0;
  private raid(): void {
    const r = raidNow(this.world, this.me.id), t = this.world.time;
    if (r?.phase !== 'in' || !this.me.alive) { this.whistleAt = this.crankAt = 0; return; }
    // On the beat of the noise the sim makes of it, counted from the same moment.
    const late = RAID.warnS - (r.until - t), beat = late < 0 ? 0 : Math.floor(late / RAID.whistleS) + 1;
    if (beat !== this.whistleAt) { this.whistleAt = beat; if (beat) this.play('steam', undefined, 'mask', 0.3, 2.1); }
    if (!r.outAt) { this.crankAt = 0; return; }
    if (t < this.crankAt) return;
    // Each turn of the wheel a little higher and sooner than the last.
    const k = holdOf(r, t);
    this.play(this.crankAt ? 'bolt' : 'door_open', undefined, 'hatch', 1.1, this.crankAt ? 0.6 + 0.5 * k : 0.7);
    this.crankAt = t + 0.75 - 0.4 * k;
  }

  /** The vent bursts (client/game.ts tells when). */
  vent(at: { x: number; y: number }): void { this.play('steam', at, 'foreman', 1.4, 0.8); this.play('blast', at, 'foreman', 0.7, 0.8); }

  /** A noise lure bangs away once a second until it runs down. */
  private lure: { x: number; y: number; next: number; ends: number } | null = null;
  private calling(): void {
    const l = this.lure, t = this.world.time;
    if (!l || t < l.next) return;
    if (t >= l.ends) { this.lure = null; return; }
    l.next = t + 1;
    this.play('door_bang', l, 'lure', 0.8);
  }

  private soldier(s: Soldier): void {
    let e = this.ears.get(s.id);
    if (!e) this.ears.set(s.id, e = { x: s.x, y: s.y, walked: 0, reload: 0, part: 0, swings: 0, cry: 0, pet: this.world.time + Math.random() * PET_S[1], risen: !!s.risen, blows: 0, bigs: 0, growl: 0 });
    const moved = Math.hypot(s.x - e.x, s.y - e.y);
    e.x = s.x; e.y = s.y; e.risen = !!s.risen;
    if (!s.alive) { e.walked = 0; e.reload = 0; return; }
    if (moved < JUMP) e.walked += moved;
    if (e.walked >= STRIDE) {
      e.walked = 0;
      if (s.risen) this.play('shuffle', s, s.id);
      else if (s.stance === 'prone') this.play('shuffle', s, s.id, 0.45);
      else this.play(rainOf(weatherNow(this.world)) > 0.4 && !indoors(this.world, s.x, s.y) ? 'splash' : 'step', s, s.id, s.stance === 'crouch' ? 0.35 : 1);
    }
    // A reload is heard in its parts, wherever it has got to; swapping guns cuts it short.
    if (s.reloadUntil !== e.reload) { e.reload = s.reloadUntil; e.part = 0; }
    if (s.reloadUntil > this.world.time) {
      const gun = s.guns[s.active].id, total = handStats(this.world, s).reloadS;
      const k = 1 - (s.reloadUntil - this.world.time) / total;
      const parts = WEAPONS[gun].calibre === 'shell' ? SHELL_PARTS : RELOAD_PARTS;
      while (e.part < parts.length && k >= parts[e.part][0]) this.play(parts[e.part++][1], s, s.id);
    }
    if (s.pets?.on && !s.risen && this.world.time >= e.pet) {
      e.pet = this.world.time + PET_S[0] + Math.random() * (PET_S[1] - PET_S[0]);
      this.petSays(s);
    }
    const swings = s.risen?.swings ?? 0;
    if (swings > e.swings) { this.play('swipe', s, s.id); this.play('hunt', s, s.id, 0.4); }
    e.swings = swings;
    const on = s.beast?.on;
    if (on) this.creature(s, on, e);
  }

  private creature(s: Soldier, on: NonNullable<NonNullable<Soldier['beast']>['on']>, e: Ear): void {
    const v = FORM_VOICE[on.id], now = this.world.time;
    // Fewer than last time: it turned back and into a new one while you were not looking.
    if (on.moves > e.bigs) { this.say(v.big, s, s.id); e.growl = now + GROWL_S; }
    if (on.hits > e.blows) {
      this.say(v.blow, s, s.id);
      if (now >= e.growl) { this.say(v.throat, s, `${s.id}!`); e.growl = now + GROWL_S * (0.8 + Math.random() * 0.6); }
    }
    e.bigs = on.moves; e.blows = on.hits;
  }
  private say(v: Voice, at: { x: number; y: number }, from: string): void { for (const [name, vol, rate] of v) this.play(name, at, from, vol, rate); }

  /** The closest dead groan as they wander, and call out when they have found someone. */
  private dead(): void {
    const { x, y } = this.me, now = this.world.time;
    const near: { z: Zombie; d: number }[] = [];
    for (const z of this.world.zombies) {
      const d = Math.hypot(z.x - x, z.y - y);
      if (isMachine(z)) { this.machines.walk(z, d); continue; }
      if (d < SOUNDS.screech.range) near.push({ z, d }); else this.throats.delete(z.id);
    }
    this.machines.tidy();
    near.sort((a, b) => a.d - b.d);
    for (const [i, { z, d }] of near.entries()) {
      let t = this.throats.get(z.id);
      if (!t) this.throats.set(z.id, t = { x: z.x, y: z.y, walked: 0, next: now + Math.random() * 5, hunting: false });
      const moved = Math.hypot(z.x - t.x, z.y - t.y);
      t.x = z.x; t.y = z.y;
      if (moved < JUMP) t.walked += moved;
      const heavy = z.kind === 'king' || z.kind === 'foreman' || z.kind === 'lamplighter';
      if (heavy) { if (t.walked >= HEAVY_STRIDE) { t.walked = 0; this.play('stomp', z, `z${z.id}`, z.kind === 'king' ? 1 : 0.6); } }
      else if (t.walked >= DRAG) { t.walked = 0; if (d < SOUNDS.shuffle.range) this.play('shuffle', z, `z${z.id}`); }
      const hunting = !!z.targetId;
      const found = hunting && !t.hunting;
      t.hunting = hunting;
      if (i >= SPEAKERS || (now < t.next && !(found && t.next - now > 0.8))) continue;
      const kind = kindOf(z);
      if (kind === 'king') { this.play('hunt', z, `z${z.id}`, 1.8, 0.55); t.next = now + 3 + Math.random() * 3; continue; }
      this.play(kind === 'bloater' ? 'gurgle' : !hunting ? 'groan' : kind === 'runner' ? 'screech' : 'hunt', z, `z${z.id}`);
      t.next = now + (hunting ? 2.2 + Math.random() * 2.5 : 5 + Math.random() * 8);
    }
    if (this.throats.size > this.world.zombies.length) {
      const live = new Set(this.world.zombies.map(z => z.id));
      for (const id of this.throats.keys()) if (!live.has(id)) this.throats.delete(id);
    }
  }

  /** Your own hands and heart: swapping, an empty gun, loot, medicine, low health, nightfall. */
  private myself(): void {
    const me = this.me, now = this.world.time;
    const items = [...me.inv.items.values()].reduce((n, i) => n + i.qty, 0);
    const night = clockAt(now).night, scrap = me.scrap ?? 0, rev = me.invRev ?? 0;
    const dry = me.alive && !me.risen && !me.inSafe && me.input.fire && !me.reloadUntil && me.guns[me.active].ammo <= 0;
    const was = this.mine;
    this.mine = { alive: me.alive, active: me.active, dry, rev, items, scrap, using: !!me.using, heartAt: was?.heartAt ?? 0, night };
    if (!was?.alive || !me.alive) return; // a respawn hands you a full bag: that is not looting
    if (me.active !== was.active) this.play('swap');
    if (dry && !was.dry) this.play('dry');
    if (formOf(me)) { void this.need('forms'); void this.need('night'); } // learned: your first roar should not wait for its file
    if (scrap > was.scrap) this.play('scrap');
    else if (scrap < was.scrap) this.play('cash', undefined, '', 0.7); // spent, or put on a fighter
    else if (rev !== was.rev && items > was.items) this.play('pickup');
    if (me.using && !was.using) this.play('bandage');
    if (night && !was.night) this.play('siren');
    // Your heart in your ears: faster the closer you are to dying, slow while an infection runs.
    if (!me.risen && !inHaven(me.x, me.y) && (me.hp < LOW_HP || me.infection) && now >= was.heartAt) {
      this.play('heart', undefined, '', me.hp < LOW_HP ? 1 : 0.5);
      this.mine.heartAt = now + (me.hp < LOW_HP ? 0.65 + me.hp / 80 : 1.6);
    }
  }
}

/** Seconds of silence a decoded file opens with. */
function opening(b: AudioBuffer): number {
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.004) return Math.max(0, i / b.sampleRate - 0.001);
  return 0;
}

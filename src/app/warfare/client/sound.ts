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
import { audioHidden, guardAudioContext } from '../../shared/sound/audio-visibility';
import { bodyOf, everybody } from '../sim/arena';
import { handStats } from '../sim/bag';
import { irradiated, MELTDOWN } from '../sim/meltdown';
import { HAVEN_RADIUS, inPit, MAP_PX, PIT, TILE, WEAPONS } from '../sim/rules';
import { itemDef, type Rarity } from '../sim/items';
import type { SupplyDrop } from '../sim/supply';
import { inHaven, lineOfSight, type Soldier, type WarEvent, type World, type Zombie } from '../sim/world';
import { clockAt, kindOf } from '../sim/zombies';
import { indoors, lastBolt, rainOf, skyNoise, WEATHER, weatherNow } from '../sim/weather';
import { BED_LOOP_S, type Later, place, SOUNDS, shotSound, type SoundDef, type SoundName } from './sound-bank';
import { FALL_S } from './supply3d';

const KEY = 'xw.sound';
const BEDS = ['bed_day', 'bed_night', 'bed_haven', 'bed_rain'] as const;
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
/** When each part of a reload is heard, as a share of the reload. */
const RELOAD_PARTS: readonly (readonly [number, SoundName])[] = [[0.04, 'mag_out'], [0.55, 'mag_in'], [0.85, 'bolt']];
const SHELL_PARTS: readonly (readonly [number, SoundName])[] = [[0.1, 'shell_in'], [0.28, 'shell_in'], [0.46, 'shell_in'], [0.64, 'shell_in'], [0.88, 'bolt']];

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
interface Ear { x: number; y: number; walked: number; reload: number; part: number; swings: number }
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
  /** The drop whose plane has been heard. */
  private flown: SupplyDrop | null = null;
  private closed = false;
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
  private readonly asked = new Set<Later>();
  private need(what: Later): void {
    if (this.asked.has(what) || !this.ctx) return;
    this.asked.add(what);
    void this.load(this.ctx, what);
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
    if (!ctx || ctx.state !== 'running' || !list?.length || this.settings.muted) return;
    const now = ctx.currentTime, key = `${name}|${from}`;
    if (now - (this.recent.get(key) ?? -1) < SAME_S) return;
    const def: SoundDef = SOUNDS[name];
    const mine = !at || from === this.me.id;
    if (this.voices >= MAX_VOICES && !mine) return;
    let p = { gain: 1, pan: 0, cutoff: 0 };
    if (at && !mine) {
      const ear = this.ear, dx = at.x - ear.x, dy = at.y - ear.y, range = (def.range ?? 600) * skyNoise(this.world, FEET.has(name) ? WEATHER.rainSteps : WEATHER.rainNoise);
      if (dx * dx + dy * dy >= range * range) return; // most of the city, most of the time
      const heard = place(dx, dy, range, this.right, !lineOfSight(this.world, ear.x, ear.y, at.x, at.y, 0.95, 0.95));
      if (!heard || heard.gain * vol < 0.004) return;
      p = heard;
    }
    if (this.recent.size > 200) this.recent.clear();
    this.recent.set(key, now);
    const n = (this.turn.get(name) ?? Math.floor(Math.random() * list.length)) % list.length;
    this.turn.set(name, n + 1);

    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = list[n].buffer;
    src.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    g.gain.value = def.gain * p.gain * vol;
    let tail: AudioNode = src.connect(g);
    if (p.cutoff) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = p.cutoff; lp.Q.value = 0.5;
      tail = tail.connect(lp);
    }
    // Safari before 14.1 has no panner: play it in the middle.
    if (p.pan && ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = p.pan;
      tail = tail.connect(pan);
    }
    tail.connect(this.bus!);
    this.voices++;
    src.onended = () => { this.voices--; tail.disconnect(); };
    src.start(0, list[n].at);
    this.log.push(name);
    if (this.log.length > 200) this.log.shift();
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
        // Only a shot stopped short met a wall; flesh is heard from its own event.
        if (Math.hypot(e.x2 - e.x1, e.y2 - e.y1) < WEAPONS[e.weapon].range * 0.95) this.play('hit_wall', { x: e.x2, y: e.y2 }, `w${e.by}`);
        break;
      }
      case 'heard': this.play(shotSound(e.weapon, e.silenced), e, `h${e.x},${e.y}`); break;
      case 'hit':
        if (e.victim === me) this.play('hurt'); else this.play('hit_flesh', e, 'flesh');
        if (e.by === me && e.victim !== me) this.play(e.armour === 'broke' ? 'armour_break' : e.armour ? 'hit_armour' : 'hit_mark');
        break;
      case 'zombieKill':
        this.play('zombie_die', e, 'dead');
        if (e.killer === me) this.play('kill');
        break;
      case 'kill': if (e.killer === me) this.play('kill'); break;
      case 'death': {
        const s = who(e.victim);
        if (e.victim === me) this.play('death'); else if (s) this.play('hurt', s, e.victim, 0.8);
        break;
      }
      case 'bite': {
        const s = who(e.target);
        if (e.target === me) this.play('hurt', undefined, '', 0.7);
        if (s) this.play('bite', s, e.target);
        break;
      }
      case 'bitten': if (e.victim === me) this.play('infected'); break;
      case 'cured': if (e.victim === me) this.play('cured'); break;
      case 'arena': if (e.what === 'down') { const s = who(e.who); if (s) this.play('hurt', s, e.who); if (e.by === me) this.play('kill'); } else if (e.who === me) this.play('find_epic'); break;
      case 'supply':
        // The flare is struck as the plane is called, and again when its dye catches on whoever opened the crate.
        if (e.what === 'landed') this.play('crate_land', e, 'crate');
        if (e.what === 'opened') this.play('crate_open', e, 'crate');
        if (e.what === 'inbound' || e.what === 'opened') this.play('flare', e, 'flare');
        break;
      // The King's voice is the dead's own, an octave down; it carries like a gunshot.
      case 'king':
        if (e.what === 'rose' || e.what === 'roar' || e.what === 'charge') { this.play('hunt', e, 'king', 2.6, 0.5); this.play('gurgle', e, 'king', 2, 0.55); }
        if (e.what === 'rose') this.play('blast', e, 'king', 0.8, 0.7);
        if (e.what === 'stun') this.play('door_bang', e, 'king', 1.4, 0.7);
        if (e.what === 'slain') this.play('zombie_die', e, 'king', 2.6, 0.5);
        break;
      case 'foreman':
        if (e.what === 'vent') this.play('gurgle', e, 'foreman', 2.4, 0.6);
        if (e.what === 'slain') this.play('zombie_die', e, 'foreman', 2.4, 0.6);
        break;
      case 'blast': this.play('blast', e, 'blast'); break;
      case 'pop': this.play('hit_flesh', e, 'pop', 1.6, 0.6); break;
      case 'rank': if (e.who === me) this.play('find_epic', undefined, '', 1.2); break;
      // Many throats at once, from where they rose.
      case 'horde':
        if (e.what === 'beaten') { if (e.who === me) this.play('find_rare'); break; }
        this.play('screech', e, 'horde', 3); this.play('hunt', e, 'horde', 3, 0.8); this.play('groan', e, 'horde', 2.5, 0.7);
        break;
      case 'throw': case 'swing': this.play('swipe', e.type === 'throw' ? { x: e.x0, y: e.y0 } : e, e.by); break;
      case 'burst': {
        const does = itemDef(e.item)?.throwable?.does;
        if (does === 'blast') { this.play('blast', e, 'frag', 1.3); this.play('splinter', e, 'frag', 0.6); }
        else if (does === 'fire') { this.play('glass', e, 'fire', 1.4); this.play('flare', e, 'fire', 1.5); }
        else if (does === 'smoke') this.play('flare', e, 'smoke', 1.2);
        else if (does === 'flash') this.play('blast', e, 'flash', 0.7);
        else this.lure = { x: e.x, y: e.y, next: this.world.time, ends: this.world.time + itemDef(e.item)!.throwable!.lasts };
        break;
      }
      case 'blinded': if (e.victim === me) this.ringing(e.until - this.world.time); break;
      case 'bounty': {
        const by = e.by ? who(e.by) : undefined;
        if (e.what === 'taken' && by) this.play('hit_flesh', by, 'head');
        else if (e.target === me && (e.what === 'posted' || e.what === 'streak')) this.play('infected');
        break;
      }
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
  slam(at: { x: number; y: number }): void { this.play('blast', at, 'slam', 0.9, 0.75); this.play('splinter', at, 'slam', 0.7, 0.7); }

  /** You picked something up that not every crate holds. */
  find(rarity: Rarity): void {
    if (rarity === 'rare') this.play('find_rare'); else if (rarity === 'epic' || rarity === 'legendary') this.play('find_epic');
  }

  // ── What is going on ─────────────────────────────────────────────────────

  update(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.ambience();
    this.thunder();
    this.flyover();
    this.calling();
    this.geiger();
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

  /** Wind by day, a droning dark by night, Haven's generator and fire as you come near it, and the rain over it all. */
  private ambience(): void {
    const day = clockAt(this.world.time).daylight;
    const out = Math.hypot(this.me.x - MAP_PX / 2, this.me.y - MAP_PX / 2) - HAVEN_RADIUS * 0.6;
    const haven = Math.max(0, Math.min(1, 1 - out / (HAVEN_RADIUS * 1.2)));
    const now = this.ctx!.currentTime, sky = weatherNow(this.world), rain = rainOf(sky);
    const coming = sky.untilChange < WEATHER.warn ? sky.next : null;
    if (rain || coming === 'rain' || coming === 'storm') this.need('rain');
    if (sky.sky === 'storm' || coming === 'storm') this.need('storm');
    const dry = 1 - 0.6 * rain, roof = indoors(this.world, this.me.x, this.me.y) ? 0.45 : 1;
    for (const [name, k] of [['bed_day', day * (1 - haven * 0.5) * dry], ['bed_night', (1 - day) * (1 - haven * 0.6) * dry], ['bed_haven', haven], ['bed_rain', rain * roof * (sky.sky === 'storm' ? 1.25 : 1)]] as const) {
      this.beds.get(name)?.gain.setTargetAtTime(SOUNDS[name].gain * k, now, 0.5);
    }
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

  /** The vent bursts (client/game.ts tells when). */
  vent(at: { x: number; y: number }): void { this.play('flare', at, 'foreman', 1.8, 0.8); this.play('blast', at, 'foreman', 0.7, 0.8); }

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
    if (!e) this.ears.set(s.id, e = { x: s.x, y: s.y, walked: 0, reload: 0, part: 0, swings: 0 });
    const moved = Math.hypot(s.x - e.x, s.y - e.y);
    e.x = s.x; e.y = s.y;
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
    const swings = s.risen?.swings ?? 0;
    if (swings > e.swings) this.play('swipe', s, s.id);
    e.swings = swings;
  }

  /** The closest dead groan as they wander, and call out when they have found someone. */
  private dead(): void {
    const { x, y } = this.me, now = this.world.time;
    const near: { z: Zombie; d: number }[] = [];
    for (const z of this.world.zombies) {
      const d = Math.hypot(z.x - x, z.y - y);
      if (d < SOUNDS.screech.range) near.push({ z, d }); else this.throats.delete(z.id);
    }
    near.sort((a, b) => a.d - b.d);
    for (const [i, { z, d }] of near.entries()) {
      let t = this.throats.get(z.id);
      if (!t) this.throats.set(z.id, t = { x: z.x, y: z.y, walked: 0, next: now + Math.random() * 5, hunting: false });
      const moved = Math.hypot(z.x - t.x, z.y - t.y);
      t.x = z.x; t.y = z.y;
      if (moved < JUMP) t.walked += moved;
      if (t.walked >= DRAG) { t.walked = 0; if (d < SOUNDS.shuffle.range) this.play('shuffle', z, `z${z.id}`); }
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
    if (scrap > was.scrap) this.play('scrap');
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

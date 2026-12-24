/**
 * forms3d.ts — the creatures soldiers turn into (sim/forms.ts), as you see them: the body, the ring at its feet, the webs on
 * the ground, and which effect each move gets (client/fx/combat-fx.ts draws them).
 *
 * A creature hangs under its soldier's own figure, which hides what else it holds: place, aim, sight, hit flares and the
 * light round a body then work as they do for soldiers. Its moves are read off two counters (`on.hits`, `on.moves`), the same
 * for you, bots and players far away. A model is fetched when somebody needs it; until it is in, the ghoul's body stands in.
 * Nobody a creature: one look at a missing field for each soldier, and nothing is drawn.
 */
import { CanvasTexture, Group, LoopOnce, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, type Scene, SRGBColorSpace } from 'three';
import { APEX, BEAST, type BeastEvent, type FormId, formOf, FORMS } from '../sim/forms';
import { circleFree } from '../sim/map';
import { sameParty } from '../sim/party';
import { SOLDIER_RADIUS, TILE } from '../sim/rules';
import type { Soldier, World } from '../sim/world';
import type { CombatFx } from './fx/combat-fx';
import type { Cast } from './fx/figure-light';
import { DEAD_GAIT, flinch, type ModelRig, modelRig, playLegs, playUpper, step, type WarModels } from './models';

interface Look {
  file: string;
  /** Next to a soldier. */
  size: number;
  /** Two legs and two arms on the soldiers' bones: it strikes with its arms while its legs run on. */
  split: boolean;
  /** Its big move: the clip, how long it is given (s), and how far into the clip it starts: the blow has landed already. */
  move: readonly [clip: string, seconds: number, from: number];
  /** One blow, shown in at least this time (s); a gun just keeps firing. */
  blow: number;
  /** Where its shots leave it (tiles): forward, up, to its right; and its big shot, if that comes from elsewhere. */
  mouth: readonly [number, number, number?];
  back?: readonly [number, number, number];
  /** Its ring, next to a soldier's: wide enough to show past its legs. */
  ring: number;
  /** Tiles a second its walk and its run cover as they were made, measured on the planted feet; left out: the recorded gaits every body with hips has. */
  pace?: readonly [walk: number, run: number];
}
const LOOK: Readonly<Record<FormId, Look>> = {
  ghoul: { file: 'ghoul', size: 1.05, split: true, move: ['hit', 0.8, 0], blow: 0.36, mouth: [0.3, 1.2], ring: 1 },
  brute: { file: 'brute', size: 1.02, split: true, move: ['attack', 0.8, 0.3], blow: 0.7, mouth: [0.4, 1.4], ring: 1.25 },
  wolf: { file: 'form_wolf', size: 1, split: true, move: ['special', 0.5, 0], blow: 0.3, mouth: [0.4, 1.1], ring: 1.1, pace: [1.55, 8.8] },
  spider: { file: 'form_spider', size: 0.88, split: false, move: ['special', 0.6, 0], blow: 0.34, mouth: [0.7, 0.5], ring: 1.7, pace: [1.4, 5.7] },
  bat: { file: 'form_bat', size: 1, split: false, move: ['special', 0.5, 0], blow: 0.3, mouth: [0.4, 1.2], ring: 1, pace: [2, 7.7] },
  machine: { file: 'form_machine', size: 1, split: true, move: ['special', 0.7, 0], blow: 0.16, mouth: [1.3, 1.24, 0.84], back: [0.4, 2.05, -0.63], ring: 1.35, pace: [1.24, 3.73] },
};
/** Faster than this (tiles a second) it runs. */
const RUNS = 2.8;
/** Out of the picture for longer than this (s), what it did meanwhile is not played again. */
const MISSED_S = 0.5;
/** The bat over a car or a crate: how much higher it flies (tiles). A car stands about one tile tall, and it hovers at one. */
const OVER = 0.7;
/** How the camera takes each move, as a share of a frag at your feet (game.ts SHAKE_PX). */
const SHAKE: Readonly<Partial<Record<BeastEvent['what'], number>>> = { on: 0.3, broke: 0.35, slam: 0.8, quake: 0.3, land: 0.4, rocket: 0.8, wreck: 1, scream: 0.25 };

type Side = 'you' | 'mate' | 'rival';
/** The edge of its body (fx/figure-light.ts): red for a rival. Yours is not lit up like your soldier, or fur and wings turn white; the ring says it. */
const RIM: Readonly<Record<Side, Cast>> = { you: 'soldier', mate: 'soldier', rival: 'runner' };
/** The ring at its feet: brass for you, red for a rival, the party's teal. */
const RING: Readonly<Record<Side, readonly [color: number, opacity: number]>> = { you: [0xffb060, 0.42], mate: [0x3fb8a8, 0.55], rival: [0xff2a18, 0.65] };

interface Body { id: FormId; side: Side; fig: Group; ring: Mesh; hits: number; moves: number; hp: number; seen: number; busy: number; since: number; firing: number; lift: number }

export class FormArt {
  private readonly rings = new Map<Side, MeshBasicMaterial>();
  private ringGeo: RingGeometry | null = null;
  private web: { geo: PlaneGeometry; map: CanvasTexture } | null = null;
  private webs: { mesh: Mesh<PlaneGeometry, MeshBasicMaterial>; until: number }[] = [];
  /** Creatures fetched before the first turn, for whoever has learned one. */
  private readonly called = new Set<FormId>();

  /** `blast`: something went off here; who dies in it is thrown (scene3d.ts). */
  constructor(private readonly scene: Scene, private readonly fx: CombatFx, private readonly world: World, private readonly meId: string, private readonly blast: (x: number, y: number) => void) {}

  private side(id: string): Side { return id === this.meId ? 'you' : sameParty(this.world, this.meId, id) ? 'mate' : 'rival'; }

  /** One frame of a soldier's figure in the picture. True while a creature stands there instead. */
  wear(s: Soldier, fig: Group, models: WarModels, dt: number, pace: () => number): boolean {
    const on = s.beast?.on, was = fig.userData['beast'] as Body | undefined;
    if (!on) {
      if (was) this.off(fig);
      // Yours is fetched as soon as you have learned it, so the first turn already has it.
      const next = s.id === this.meId ? formOf(s) : null;
      if (next && !this.called.has(next)) { this.called.add(next); void models.person(LOOK[next].file); }
      return false;
    }
    const look = LOOK[on.id], side = this.side(s.id), same = was?.id === on.id && was.side === side ? was : undefined;
    const body = models.creature(look.file, RIM[side], look.split, same?.fig ?? null);
    if (!body) return false; // nothing in yet, not even the ghoul: the soldier it is
    const t = this.world.time;
    let b = same;
    if (!b || b.fig !== body) {
      this.off(fig);
      for (const o of fig.children) o.visible = false;
      b = fig.userData['beast'] = { hits: on.hits, moves: on.moves, hp: on.hp, seen: t, busy: 0, since: 9, firing: 0, lift: 0, ...same, id: on.id, side, fig: body, ring: this.ring(side) } satisfies Body;
      body.scale.setScalar(look.size);
      b.ring.scale.setScalar(look.ring);
      fig.add(body, b.ring);
    }
    const rig = modelRig(body)!, v = pace();
    const late = t - b.seen > MISSED_S, hit = !late && on.hits !== b.hits, move = !late && on.moves !== b.moves, hurt = !late && on.hp < b.hp;
    b.hits = on.hits; b.moves = on.moves; b.hp = on.hp; b.seen = t; b.since += dt;
    if (hurt) { flinch(body); if (on.id === 'machine') this.fx.sparks(s.x / TILE, s.y / TILE, 0.9); }
    if (move) { b.since = 0; this.play(b, rig, rig.legs.has(look.move[0]) ? look.move : ['attack', look.move[1], 0], true); }
    else if (hit) {
      const { every, reach, spread } = FORMS[on.id].hit;
      // A gun that fires faster than its clip keeps shaking; a blow is cut short by the next one.
      if (every >= look.blow / 2 || b.firing <= 0) this.play(b, rig, [on.hits % 2 && rig.legs.has('attack2') ? 'attack2' : 'attack', Math.max(look.blow, every), 0], !look.split || v < 0.5);
      b.firing = look.blow;
      if (spread === undefined) this.fx.claws(s.x / TILE, s.y / TILE, look.mouth[1] * 0.8, s.aim, Math.min(1.6, reach / TILE));
    }
    b.firing -= dt;
    this.animate(b, rig, v, dt);
    this.raise(b, s, dt);
    return true;
  }

  /** The soldier is back (or gone). */
  off(fig: Group): void {
    const b = fig.userData['beast'] as Body | undefined;
    if (!b) return;
    fig.remove(b.fig, b.ring);
    for (const o of fig.children) o.visible = true;
    fig.userData['beast'] = undefined;
  }

  /** Play a clip once over `seconds`: with the whole body, or the arms alone while the legs go on. */
  private play(b: Body, rig: ModelRig, [clip, seconds, from]: Look['move'], whole: boolean): void {
    for (const [actions, last] of [[rig.upper, 'upperClip'], [rig.legs, 'legClip']] as const) {
      const a = actions.get(clip), prev = actions.get(rig[last]);
      if (!a || (actions === rig.legs && rig.upper.size && !whole)) continue;
      const dur = a.getClip().duration;
      a.reset().setLoop(LoopOnce, 1);
      a.clampWhenFinished = true; // held until the walk fades in, never a blend to the bind pose
      a.time = dur * from;
      a.timeScale = dur * (1 - from) / seconds;
      a.play();
      if (prev && prev !== a) prev.crossFadeTo(a, 0.06, false);
      rig[last] = clip;
    }
    b.busy = seconds;
    b.fig.userData['whole'] = whole;
  }

  private animate(b: Body, rig: ModelRig, speed: number, dt: number): void {
    const clip = speed < 0.3 ? 'idle' : speed < RUNS ? 'walk' : 'run', pace = LOOK[b.id].pace;
    // While the ghoul stands in, it walks its own walk.
    const rate = clip === 'idle' ? 1 : pace && b.fig.userData['as'] === LOOK[b.id].file ? Math.min(1.8, Math.max(0.6, speed / pace[clip === 'walk' ? 0 : 1])) : step(DEAD_GAIT, clip, rig, b.fig, speed);
    b.busy -= dt; rig.stagger -= dt;
    const free = b.busy <= 0, reel = free && rig.stagger > 0;
    if (free || !b.fig.userData['whole']) playLegs(b.fig, reel && clip === 'idle' ? 'hit' : clip, 0.14, reel && clip === 'idle' ? 2 : rate);
    if (free) playUpper(b.fig, reel ? 'hit' : clip, 0.14, reel ? 2 : rate);
    // Arms and legs of one motion keep one beat.
    if (rig.upper.size && rig.upperClip === rig.legClip && free) rig.upper.get(clip)!.time = rig.legs.get(clip)?.time ?? 0;
    rig.mixer.update(dt);
  }

  /** The wolf's leap is an arc; the bat rises over cars and crates. */
  private raise(b: Body, s: Soldier, dt: number): void {
    if (b.id === 'bat') {
      const want = circleFree(this.world.map, s.x, s.y, SOLDIER_RADIUS) ? 0 : OVER;
      b.lift += (want - b.lift) * (1 - Math.exp(-dt * 9));
    } else if (b.id === 'wolf') {
      const k = b.since * BEAST.dash / FORMS.wolf.move.reach; // 0 … 1 through the leap
      b.lift = k < 1 ? Math.sin(k * Math.PI) * 0.45 : 0;
    }
    b.fig.position.y = b.lift;
  }

  private ring(side: Side): Mesh {
    let mat = this.rings.get(side);
    if (!mat) { const [color, opacity] = RING[side]; this.rings.set(side, mat = new MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: false })); }
    this.ringGeo ??= new RingGeometry(0.52, 0.56, 40).rotateX(-Math.PI / 2);
    const ring = new Mesh(this.ringGeo, mat);
    ring.position.y = 0.05;
    ring.renderOrder = 2;
    return ring;
  }

  /** Something a creature did. Returns how hard the ground shakes there (0 … 1). */
  event(e: BeastEvent): number {
    const fx = this.fx, a = { x: e.x / TILE, z: e.y / TILE }, to = { x: (e.x2 ?? e.x) / TILE, z: (e.y2 ?? e.y) / TILE }, look = LOOK[e.form], move = FORMS[e.form].move;
    const d = Math.hypot(to.x - a.x, to.z - a.z) || 1, ux = (to.x - a.x) / d, uz = (to.z - a.z) / d;
    const [ahead, up, side = 0] = e.what === 'rocket' && look.back || look.mouth, out = Math.min(ahead, d * 0.5), mouth = { x: a.x + ux * out - uz * side, y: up, z: a.z + uz * out + ux * side };
    switch (e.what) {
      case 'on': case 'off': fx.turn(a.x, a.z, e.form !== 'machine' && e.what === 'on'); break;
      case 'broke': fx.turn(a.x, a.z, e.form !== 'machine'); if (e.form === 'machine') fx.sparks(a.x, a.z, 0.9); else fx.burstBody(a.x, a.z, 'red', null, 0.8); break;
      case 'shot': if (e.form === 'spider') fx.spit(mouth, to); else fx.shot(e.by, 'form_machine', mouth, to, d < FORMS[e.form].hit.reach / TILE - 0.1); break;
      case 'scream': fx.scream(a.x, a.z, move.radius / TILE); break;
      case 'slam': fx.slam(a.x, a.z, move.radius / TILE); this.blast(e.x, e.y); break;
      case 'quake': fx.slam(a.x, a.z, FORMS.brute.move.radius / TILE, 0.45); break;
      case 'leap': fx.dash(a, to, 0.8, false); break;
      case 'land': fx.slam(a.x, a.z, move.radius / TILE, 0.7); break;
      case 'dive': fx.dash(a, to, look.mouth[1], true); break;
      case 'web': fx.silk(mouth, to, move.radius / TILE); this.lay(to.x, to.z, this.side(e.by) === 'rival'); break;
      case 'rocket': fx.rocket(mouth, to, move.radius / TILE); this.blast(e.x2 ?? e.x, e.y2 ?? e.y); break;
      case 'wreck': fx.blast(a.x, a.z, APEX.wreck.radius / TILE); fx.sparks(a.x, a.z, 0.9); this.blast(e.x, e.y); break;
    }
    return SHAKE[e.what] ?? 0;
  }

  /** A web where it holds you, as wide as it does; a rival's has a red edge. */
  private lay(x: number, z: number, rival: boolean): void {
    const r = FORMS.spider.move.radius / TILE;
    this.web ??= { geo: new PlaneGeometry(2 * r, 2 * r).rotateX(-Math.PI / 2), map: webTexture() };
    const mesh = new Mesh(this.web.geo, new MeshBasicMaterial({ map: this.web.map, color: rival ? 0xd8705c : 0xb9bdb0, transparent: true, depthWrite: false }));
    mesh.position.set(x, 0.07, z);
    mesh.rotation.y = Math.random() * 6.28;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.webs.push({ mesh, until: this.world.time + BEAST.webFor });
  }

  update(t: number): void {
    if (!this.webs.length) return;
    this.webs = this.webs.filter(q => {
      const left = q.until - t;
      if (left <= 0 || left > BEAST.webFor + 1) { q.mesh.removeFromParent(); q.mesh.material.dispose(); return false; }
      // It holds to its last moment, so it only fades at the very end.
      q.mesh.material.opacity = 0.8 * Math.min(1, left / 0.3);
      return true;
    });
  }

  dispose(): void {
    this.ringGeo?.dispose(); this.web?.geo.dispose(); this.web?.map.dispose();
    for (const m of this.rings.values()) m.dispose();
  }
}

/** A web from above, its outer thread exactly at the edge of the square. */
function webTexture(): CanvasTexture {
  const n = 512, c = n / 2, cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const g = cv.getContext('2d')!, spokes = 13, turn = (i: number) => (i + Math.sin(i % spokes * 7.3) * 0.22) / spokes * Math.PI * 2;
  const film = g.createRadialGradient(c, c, 0, c, c, c);
  film.addColorStop(0, 'rgba(255,255,255,0.4)'); film.addColorStop(0.6, 'rgba(255,255,255,0.12)'); film.addColorStop(1, 'rgba(255,255,255,0.05)');
  g.fillStyle = film; g.beginPath(); g.arc(c, c, c - 4, 0, 7); g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 4; g.beginPath(); g.arc(c, c, c - 5, 0, 7); g.stroke();
  for (let i = 0; i < spokes; i++) {
    const a = turn(i), b = turn(i + 1);
    g.lineWidth = 3; g.beginPath(); g.moveTo(c, c); g.lineTo(c + Math.cos(a) * (c - 5), c + Math.sin(a) * (c - 5)); g.stroke();
    // Threads sag toward the middle between two spokes.
    for (let k = 1; k < 8; k++) {
      const r = (k + Math.sin(i * 3.1 + k) * 0.18) / 8 * c, m = (a + b) / 2;
      g.lineWidth = 1.8; g.beginPath(); g.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
      g.quadraticCurveTo(c + Math.cos(m) * r * 0.8, c + Math.sin(m) * r * 0.8, c + Math.cos(b) * r, c + Math.sin(b) * r); g.stroke();
    }
  }
  const map = new CanvasTexture(cv);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

/**
 * battle3d.ts: a zone battle on the ground (sim/battle.ts): the circle of every zone in the colour of whose it is, with
 * an arc that closes as somebody takes it; the spots where your side may build; and the buildings themselves
 * (client/buildings3d.ts), which swell up when they are put down, turn to what they shoot and smoke when they are nearly gone.
 *
 * Shots, smoke and rubble go through the one particle pool everything else uses, so a fight adds no draw calls. No light
 * is added either: an extra lamp costs every frame of the game.
 */
import { BufferAttribute, Color, type Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, type Scene, ShaderMaterial, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildingAt, mayBuild } from '../sim/battle';
import type { Side } from '../sim/battle-map';
import { type Building, BUILDS, maxHpOf } from '../sim/buildings';
import { TILE } from '../sim/rules';
import type { WarEvent, World } from '../sim/world';
import { inkOf } from './battle-view';
import { beatBuildings, buildingModel, type BuildingParts, charBuilding, disposeBuildings } from './buildings3d';
import type { CombatFx } from './fx/combat-fx';
import { MachineFx } from './fx/machine-fx';

const NOBODY = new Color(0x8a867c);
/** Seconds a new building takes to stand, and the share of its health below which it smokes. */
const RISE_S = 0.35, LOW = 0.35;
/** How fast a gun comes round (per second), and how far a shot kicks it back (tiles). */
const TURN = 11, KICK = { turret: 0.05, spitter: -0.12, cannon: 0.16, lance: 0.1 } as const;
/** What the howitzer's burst looks like (tiles); it hurts wider than it burns. */
const SHELL = 1.35;
/** Seconds between two looks at which spots are free. */
const LOOK_S = 0.25;

interface Stood { fig: Group; at: Vector3; level: number; age: number; kick: number; low: boolean; smokeAt: number; /** The last update it was in the list. */ seen: number }

export class BattleArt {
  private readonly zones: { id: string; ring: Mesh<PlaneGeometry, ShaderMaterial> }[];
  private readonly spots: { zone: string; x: number; y: number }[];
  private readonly marks: InstancedMesh;
  private readonly stood = new Map<number, Stood>();
  /** Shells in the air: where each comes down, and when. */
  private shells: { x: number; z: number; left: number }[] = [];
  private frame = 0;
  private lookIn = 0;

  /** The machines' own shots and sparks. */
  private readonly cold: MachineFx;

  constructor(private readonly scene: Scene, world: World, private readonly fx: CombatFx) {
    this.cold = new MachineFx(scene, fx);
    const plan = world.map.battle!;
    this.zones = plan.zones.map(z => {
      const ring = zoneCircle(z.radius / TILE);
      ring.position.set(z.x / TILE, 0.035, z.y / TILE);
      scene.add(ring);
      return { id: z.id, ring };
    });
    this.spots = [...plan.zones.map(z => [z.id, z] as const), ...plan.bases.map(b => [b.side, b] as const)].flatMap(([zone, p]) => p.sockets.map(s => ({ zone, x: s.x, y: s.y })));
    this.marks = new InstancedMesh(spotShape(), new MeshBasicMaterial({ color: 0x9fe0d2, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), this.spots.length);
    this.marks.count = 0;
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 2;
    scene.add(this.marks);
  }

  /** `t`: world time, `dt`: seconds since the last frame. */
  update(world: World, meSide: Side, t: number, dt: number): void {
    const b = world.battle;
    if (!b) return;
    this.frame++;
    beatBuildings(t % 1000); // a day's worth of seconds is too much for a phone's shader
    const colour = (s: Side | null) => (!s ? NOBODY : ink(s, meSide));
    for (const { id, ring } of this.zones) {
      const h = b.zones.find(z => z.id === id), u = ring.material.uniforms;
      if (!h) continue;
      u['own'].value = colour(h.owner);
      u['by'].value = colour(h.by);
      u['part'].value = h.by ? h.t : 0;
      u['beat'].value = h.by ? 0.75 + 0.25 * Math.sin(t * 5) : 1;
    }
    this.lookIn -= dt;
    if (this.lookIn <= 0) { this.lookIn = LOOK_S; this.markSpots(world, meSide); }
    (this.marks.material as MeshBasicMaterial).opacity = 0.5 + 0.12 * Math.sin(t * 2.2);
    for (const q of b.buildings.list) this.stand(q, t, dt);
    for (const [id, s] of this.stood) if (s.seen !== this.frame) { this.scene.remove(s.fig); this.stood.delete(id); }
    for (const s of this.shells) if ((s.left -= dt) <= 0) this.fx.blast(s.x, s.z, SHELL);
    if (this.shells.length) this.shells = this.shells.filter(s => s.left > 0);
  }

  private markSpots(world: World, side: Side): void {
    const b = world.battle!;
    let n = 0;
    for (const s of this.spots) if (mayBuild(b, side, s.zone) && !buildingAt(b, s)) this.marks.setMatrixAt(n++, at.makeTranslation(s.x / TILE, 0.04, s.y / TILE));
    this.marks.count = n;
    this.marks.instanceMatrix.needsUpdate = true;
  }

  private stand(q: Building, t: number, dt: number): void {
    let s = this.stood.get(q.id);
    if (!s || s.level !== q.level) {
      // A better one takes the place of the old with a smaller jump.
      if (s) this.scene.remove(s.fig);
      const fig = buildingModel(q.kind, q.level), head = (fig.userData as BuildingParts).head;
      fig.position.set(q.x / TILE, 0, q.y / TILE);
      if (head) head.rotation.y = -q.rot;
      this.scene.add(fig);
      this.stood.set(q.id, s = { fig, at: fig.position, level: q.level, age: s ? RISE_S * 0.6 : 0, kick: 0, low: false, smokeAt: 0, seen: 0 });
    }
    s.seen = this.frame;
    s.age += dt;
    const { head, beat } = s.fig.userData as BuildingParts, k = Math.min(1, s.age / RISE_S);
    // Up past its size and back.
    s.fig.scale.setScalar(Math.max(0.01, 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2));
    if (head) {
      const turn = -q.rot - head.rotation.y;
      head.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * TURN));
      s.kick *= Math.exp(-dt * 9);
      const back = s.kick * (q.kind in KICK ? KICK[q.kind as keyof typeof KICK] : 0);
      head.position.set(-Math.cos(head.rotation.y) * back, 0, Math.sin(head.rotation.y) * back);
    }
    if (beat) { const thump = Math.sin(t * 2.6 - (s.at.x + s.at.z)) ** 6; beat.scale.set(1 + 0.05 * thump, 1 + 0.035 * thump, 1 + 0.05 * thump); }
    const low = q.hp < maxHpOf(q) * LOW;
    if (low !== s.low) { s.low = low; charBuilding(s.fig, low); }
    if (low && s.age > s.smokeAt) { s.smokeAt = s.age + 0.22; this.fx.smoulder(s.at.x, s.at.z); }
  }

  fired(e: Extract<WarEvent, { type: 'fired' }>): void {
    const x = e.x1 / TILE, z = e.y1 / TILE, to = { x: e.x2 / TILE, z: e.y2 / TILE }, a = Math.atan2(to.z - z, to.x - x);
    // The event starts at the building's edge: the nearest one that stands there fired it.
    let id = -1, near = 1.2;
    for (const [k, s] of this.stood) { const d = Math.hypot(s.at.x - x, s.at.z - z); if (d < near) { near = d; id = k; } }
    const s = this.stood.get(id), m = (s?.fig.userData as BuildingParts | undefined)?.muzzle;
    const from = s && m ? { x: s.at.x + Math.cos(a) * m.out, y: m.up, z: s.at.z + Math.sin(a) * m.out } : { x, y: 1, z };
    if (s) s.kick = 1;
    if (e.build === 'cannon') this.shells.push({ ...to, left: this.fx.lob(from, to) });
    else if (e.build === 'spitter') this.fx.spit(from, to);
    else if (e.build === 'lance') this.cold.shot(from, { ...to, y: 0.8 }, 0.7, true);
    else this.fx.shot(`build:${id}`, 'hornet', from, to, false);
  }

  razed(e: Extract<WarEvent, { type: 'razed' }>): void {
    const x = e.x / TILE, z = e.y / TILE, { side } = BUILDS[e.build];
    this.fx.collapse(x, z, side === 'hive');
    if (side === 'robots') this.cold.sparks({ x, y: 0.9, z }, 16);
  }

  /** The picture jumped somewhere else: what was in the air is gone. */
  clear(): void { this.shells = []; }

  /** The scene disposes what is in it (scene3d.ts); the shapes and materials all copies share go here. */
  dispose(): void { disposeBuildings(); }
}

const at = new Matrix4(), inks = new Map<string, Color>();
/** The score's colour for that side, a little darker on the ground. */
function ink(side: Side, mine: Side): Color {
  const css = inkOf(side, mine);
  if (!inks.has(css)) inks.set(css, new Color(css).multiplyScalar(0.75));
  return inks.get(css)!;
}

/** A square's four corners and a plus: "something fits here". Flat, a tile and a bit across. */
function spotShape(): PlaneGeometry {
  const bar = (w: number, d: number, x: number, z: number) => new PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, 0, z), R = 0.6, L = 0.36, W = 0.09;
  const out = [bar(0.42, W, 0, 0), bar(W, 0.42, 0, 0)];
  for (const x of [-1, 1]) for (const z of [-1, 1]) out.push(bar(L, W, x * (R - L / 2), z * R), bar(W, L, x * R, z * (R - L / 2)));
  return mergeGeometries(out)! as PlaneGeometry;
}

/** One zone: a thin line, a breath of colour inside it, and the taker's arc just within the line, from the top of the screen round. */
function zoneCircle(r: number): Mesh<PlaneGeometry, ShaderMaterial> {
  const geo = new PlaneGeometry(2 * r + 0.4, 2 * r + 0.4).rotateX(-Math.PI / 2), pos = geo.getAttribute('position');
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(Array.from({ length: pos.count }, (_, i) => [pos.getX(i), pos.getZ(i)]).flat()), 2));
  const mat = new ShaderMaterial({
    uniforms: { own: { value: NOBODY }, by: { value: NOBODY }, part: { value: 0 }, beat: { value: 1 } },
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: 'varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 own, by; uniform float part, beat; varying vec2 p;
      float band(float d, float mid, float half_) { float e = fwidth(d) + 0.01; return smoothstep(half_ + e, half_ - e, abs(d - mid)); }
      void main() {
        float d = length(p), r = ${r.toFixed(2)};
        if (d > r + 0.15) discard;
        // Clockwise on the screen, from its top (the far corner of the map).
        float turn = fract(atan(p.x - p.y, -(p.x + p.y)) / 6.2831853 + 1.0);
        float line = band(d, r, 0.055), ghost = band(d, r - 0.34, 0.15) * step(0.0001, part), swept = ghost * step(turn, part);
        float fill = 0.045 + 0.15 * smoothstep(r - 2.6, r, d) * step(d, r);
        vec4 c = vec4(own, fill);
        c = mix(c, vec4(by * 0.3, 0.3), ghost);
        c = mix(c, vec4(by, 0.8 * beat), swept);
        c = mix(c, vec4(own, 0.8), line);
        gl_FragColor = c;
      }`,
  });
  const ring = new Mesh(geo, mat);
  ring.renderOrder = 1;
  return ring;
}

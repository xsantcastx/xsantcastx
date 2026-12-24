/**
 * king3d.ts — the Zombie King's attacks as you see them coming (sim/king.ts): a red circle that fills for the slam, a
 * red lane that fills for the charge, a ring that runs outward when he roars, and a gold glow at his feet so he is
 * found in the dark. The shape on the ground is exactly what gets hit, and it is full the moment it lands.
 *
 * Everything comes from the `king` events' own times, the same offline and online. No light is added: an extra lamp
 * costs every frame of the game. At most three draw calls, and none while he is not about.
 */
import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Scene, ShaderMaterial, type Texture } from 'three';
import { KING, type KingMove } from '../sim/king';
import { TILE } from '../sim/rules';
import type { WarEvent } from '../sim/world';
import { glowTexture } from './textures';

type KingEvent = Extract<WarEvent, { type: 'king' }>;
/** How long the shape stays lit after it lands. */
const AFTER_S = 0.28;
const FLOOR = 0.06;

/** A shape on the ground that warns of a blow: a circle or (`lane`) a lane, filling up; the machines' too (fx/machine-fx.ts). */
export const WARNING_GLSL = `
  vec4 warning(vec2 p, float lane, float fill, float a, float ratio, float wave) {
    float edge, inside, full;
    if (lane > 0.5) {
      // Distance to the nearest side in lane widths, and how far down the lane this is.
      float side = min(min(p.y, 1.0 - p.y), min(p.x, 1.0 - p.x) * ratio);
      edge = 1.0 - smoothstep(0.03, 0.09, side); inside = 1.0; full = step(p.x, fill);
    } else {
      float r = length(p - 0.5) * 2.0;
      inside = 1.0 - smoothstep(0.98, 1.0, r);
      edge = wave > 0.5 ? smoothstep(0.86, 0.94, r) : smoothstep(0.93, 0.97, r); full = step(r, fill);
    }
    float body = wave > 0.5 ? 0.0 : 0.12 + 0.26 * full;
    vec3 c = mix(vec3(0.75, 0.05, 0.03), vec3(1.0, 0.36, 0.12), max(edge, full * 0.12));
    return vec4(c, a * inside * max(body, edge * 0.9));
  }`;

export class KingArt {
  /** The attack under way, for his figure too (scene3d.ts). */
  act: { move: KingMove; at: number; lands: number } | null = null;
  private stunned = -1;
  private readonly shape: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly aura: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly root = new Group();
  private readonly glow: Texture = glowTexture();

  constructor(scene: Scene) {
    const flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shape = new Mesh(flat, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { lane: { value: 0 }, fill: { value: 0 }, a: { value: 0 }, ratio: { value: 1 }, wave: { value: 0 } },
      vertexShader: 'varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 p; uniform float lane, fill, a, ratio, wave; ${WARNING_GLSL}
        void main() { gl_FragColor = warning(p, lane, fill, a, ratio, wave); }`,
    }));
    this.shape.renderOrder = 2;
    this.aura = new Mesh(flat, new MeshBasicMaterial({ map: this.glow, color: 0xffa02a, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.55 }));
    this.aura.scale.setScalar(4.6);
    this.shape.visible = this.aura.visible = false;
    this.root.add(this.shape, this.aura);
    scene.add(this.root);
  }

  event(e: KingEvent): void {
    if (e.what === 'stun') { this.act = null; this.stunned = 1; return; }
    if (e.what === 'slain' || e.what === 'gone') { this.act = null; return; }
    if ((e.what !== 'slam' && e.what !== 'charge' && e.what !== 'roar') || e.at === undefined || e.lands === undefined) return;
    this.act = { move: e.what, at: e.at, lands: e.lands };
    this.stunned = -1;
    const s = this.shape, u = s.material.uniforms;
    u['lane'].value = e.what === 'charge' ? 1 : 0;
    u['wave'].value = e.what === 'roar' ? 1 : 0;
    s.position.set(e.x / TILE, FLOOR, e.y / TILE);
    s.rotation.y = 0;
    if (e.what === 'charge') {
      const len = KING.charge.length / TILE, wide = (2 * KING.radius + TILE * 0.7) / TILE, a = e.a ?? 0;
      s.position.x += Math.cos(a) * len / 2; s.position.z += Math.sin(a) * len / 2;
      s.rotation.y = -a;
      s.scale.set(len, 1, wide);
      u['ratio'].value = len / wide;
    } else if (e.what === 'slam') s.scale.setScalar(2 * KING.slam.radius / TILE);
  }

  /** He stands stunned: his figure sways (told by an event, worn off by time). */
  get dazed(): boolean { return this.stunned > 0; }

  /** `at` = where he stands when you can see him, or null. */
  update(at: { x: number; y: number } | null, t: number, dt: number): void {
    this.stunned = Math.max(-1, this.stunned - dt / KING.charge.stun);
    this.aura.visible = !!at;
    if (at) {
      this.aura.position.set(at.x / TILE, FLOOR - 0.02, at.y / TILE);
      this.aura.material.opacity = 0.5 + Math.sin(t * 3) * 0.1;
    }
    const act = this.act, u = this.shape.material.uniforms;
    // A charge's lane stays until he has run it.
    const after = act?.move === 'charge' ? KING.charge.length / KING.charge.speed : AFTER_S;
    if (!act || t > act.lands + after || t < act.at - 1) { this.act = null; this.shape.visible = false; return; }
    this.shape.visible = true;
    const k = Math.min(1, (t - act.at) / (act.lands - act.at)), gone = Math.max(0, (t - act.lands) / after);
    u['fill'].value = k;
    if (act.move === 'roar') {
      const out = Math.max(0, t - act.at) / (act.lands + after - act.at);
      this.shape.scale.setScalar(2 + out * 16);
      u['a'].value = 1 - out;
    } else u['a'].value = act.move === 'charge' ? 1 - gone * 0.7 : gone ? 1.6 * (1 - gone) : 0.85;
  }

  dispose(): void {
    this.shape.geometry.dispose(); this.shape.material.dispose(); this.aura.material.dispose(); this.glow.dispose();
    this.root.removeFromParent();
  }
}

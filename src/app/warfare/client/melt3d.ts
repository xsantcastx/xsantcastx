/**
 * melt3d.ts — the melted Power Plant as you see it (sim/meltdown.ts): a sick green glow on its streets with a bright edge
 * exactly where the toll begins, mist drifting through it, and the ring that fills before the Foreman's vent lands.
 *
 * One flat disc and one ring, no lights: two draw calls when they are on screen, none before Season 1.
 */
import { AdditiveBlending, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, type Scene, ShaderMaterial, type Texture } from 'three';
import { FOREMAN, melted, MELTDOWN } from '../sim/meltdown';
import { TILE } from '../sim/rules';
import type { WarEvent } from '../sim/world';
import { glowTexture } from './textures';

const VERT = 'varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
/** How long the ring stays lit after the steam bursts. */
const AFTER_S = 0.45;

export class MeltArt {
  /** The vent under way, for his figure too. */
  vent: { at: number; lands: number } | null = null;
  private readonly root = new Group();
  private readonly glow: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly ring: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly aura: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly tex: Texture = glowTexture();

  constructor(scene: Scene) {
    const flat = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.glow = new Mesh(flat, new ShaderMaterial({
      transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { t: { value: 0 }, dark: { value: 0 } }, vertexShader: VERT,
      fragmentShader: `
        varying vec2 p; uniform float t, dark;
        float h(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        void main() {
          vec2 q = (p - 0.5) * 18.0; float r = length(p - 0.5) * 2.0;
          if (r > 1.0) discard;
          float mist = n(q * 0.7 + vec2(t * 0.22, t * 0.1)) * 0.6 + n(q * 1.7 - vec2(t * 0.16, t * 0.3)) * 0.4;
          float edge = smoothstep(0.965, 0.985, r) * (0.75 + 0.25 * sin(t * 2.0));
          float a = (0.08 + 0.22 * smoothstep(0.35, 0.8, mist)) * (1.0 - 0.35 * r) + edge * 0.6;
          gl_FragColor = vec4(vec3(0.42, 0.85, 0.12) * a * mix(0.75, 1.0, dark), 1.0);
        }`,
    }));
    this.glow.position.set(MELTDOWN.x / TILE, 0.05, MELTDOWN.y / TILE);
    this.glow.scale.setScalar((2 * MELTDOWN.radius) / TILE);
    this.glow.renderOrder = 1;
    this.ring = new Mesh(flat, new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide, uniforms: { fill: { value: 0 }, a: { value: 0 } }, vertexShader: VERT,
      fragmentShader: `
        varying vec2 p; uniform float fill, a;
        void main() {
          float r = length(p - 0.5) * 2.0;
          if (r > 1.0) discard;
          float edge = smoothstep(0.93, 0.97, r);
          gl_FragColor = vec4(mix(vec3(0.75, 0.16, 0.03), vec3(0.85, 1.0, 0.2), max(edge, step(r, fill) * 0.35)), a * max(0.14 + 0.28 * step(r, fill), edge * 0.95));
        }`,
    }));
    this.ring.scale.setScalar((2 * FOREMAN.vent.radius) / TILE);
    this.ring.renderOrder = 2;
    this.aura = new Mesh(flat, new MeshBasicMaterial({ map: this.tex, color: 0x9dff3a, blending: AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6 }));
    this.aura.scale.setScalar(4.4);
    this.root.add(this.glow, this.ring, this.aura);
    this.root.visible = false;
    scene.add(this.root);
  }

  event(e: Extract<WarEvent, { type: 'foreman' }>): void {
    if (e.what !== 'vent' || e.lands === undefined) { this.vent = null; return; }
    this.vent = { at: e.at!, lands: e.lands };
    this.ring.position.set(e.x / TILE, 0.07, e.y / TILE);
  }

  /** `at` = where the Foreman stands when you can see him, or null. */
  update(at: { x: number; y: number } | null, t: number, daylight: number): void {
    this.root.visible = melted(t);
    if (!this.root.visible) return;
    const u = this.glow.material.uniforms;
    u['t'].value = t % 3600; u['dark'].value = 1 - daylight;
    this.aura.visible = !!at;
    if (at) this.aura.position.set(at.x / TILE, 0.06, at.y / TILE);
    const v = this.vent;
    if (!v || t > v.lands + AFTER_S || t < v.at - 1) { this.vent = null; this.ring.visible = false; return; }
    this.ring.visible = true;
    const r = this.ring.material.uniforms;
    r['fill'].value = Math.min(1, (t - v.at) / (v.lands - v.at));
    r['a'].value = t > v.lands ? 1.7 * (1 - (t - v.lands) / AFTER_S) : 0.9;
  }

  dispose(): void { this.glow.geometry.dispose(); this.glow.material.dispose(); this.ring.material.dispose(); this.aura.material.dispose(); this.tex.dispose(); this.root.removeFromParent(); }
}

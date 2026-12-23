/**
 * arms3d.ts — grenades, fire and noise lures you can see (sim/arms.ts): the thing itself tumbling through the air
 * and lying where it fell, a red ring round a live frag, the burst, flames for as long as they burn, and the lure's
 * rings of sound.
 *
 * It is told of each throw and burst by the sim's own events and works everything out from their times, so it looks
 * the same online. No light is added: an extra lamp costs every frame of the game (the scene lends its muzzle flash).
 */
import {
  AdditiveBlending, CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, type Object3D, RingGeometry, type Scene, Sprite, SpriteMaterial, type Texture, type Vector3,
} from 'three';
import { smokeRadius } from '../sim/arms';
import { itemDef } from '../sim/items';
import { TILE } from '../sim/rules';
import type { WarEvent } from '../sim/world';
import { clockAt } from '../sim/zombies';
import { flakeTexture, glowTexture, puffTexture, scorchTexture } from './textures';

type Toss = Extract<WarEvent, { type: 'throw' }>;

/** The arm is still swinging for this long after the sim has let go (models.ts `throw` clip). */
const RELEASE_S = 0.14;
/** How high a throw rises (tiles), and the hand it leaves. */
const ARC_H = 1.5, HAND_H = 1.1;
/** Grenades are drawn larger than life, or nobody would see them from up here. */
const DRAWN = 1.8;
const CLOUD = 26;
const FLAMES = 14, PUFFS = 9, BURST_S = 1.3;

interface Live { e: Toss; body: Group; ring: Mesh | null; fire: Sprite[]; lit: boolean }
interface Burst { at: number; x: number; z: number; r: number; puffs: Sprite[]; core: Sprite; mark: Mesh | null }

export class ArmsArt {
  private live: Live[] = [];
  private bursts: Burst[] = [];
  private readonly textures: Texture[] = [flakeTexture(), glowTexture(), scorchTexture(), puffTexture()];
  private readonly ringGeo = new RingGeometry(0.97, 1, 48).rotateX(-Math.PI / 2);
  private readonly discGeo = new CircleGeometry(1, 24).rotateX(-Math.PI / 2);

  /** `prop` gives a loose copy of an item's model in real size, or null while its file loads. */
  constructor(private readonly scene: Scene, private readonly toCamera: Vector3, private readonly prop: (id: string) => Object3D | null) {}

  thrown(e: Toss): void {
    const body = new Group();
    this.scene.add(body);
    this.live.push({ e, body, ring: null, fire: [], lit: false });
  }

  burst(item: string, x: number, y: number, now: number): void {
    const does = itemDef(item)?.throwable?.does;
    if (does === 'flash') { this.bursts.push({ at: now, x: x / TILE, z: y / TILE, r: 3, puffs: [], core: this.sprite(1, 0xffffff, true), mark: null }); return; }
    if (does !== 'blast') return;
    const r = itemDef(item)!.throwable!.radius / TILE, at = { x: x / TILE, z: y / TILE };
    const puffs = Array.from({ length: PUFFS }, () => this.sprite(0, 0x2a2420, false));
    const core = this.sprite(1, 0xffb060, true);
    const mark = new Mesh(this.discGeo, new MeshBasicMaterial({ map: this.textures[2], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    mark.position.set(at.x, 0.02, at.z);
    mark.rotation.y = x;
    mark.scale.setScalar(r * 0.55);
    this.scene.add(mark);
    this.bursts.push({ at: now, ...at, r, puffs, core, mark });
  }

  /** `seen` hides what lies out of your sight, as with bodies. */
  update(now: number, seen: (x: number, y: number) => boolean): void {
    this.live = this.live.filter(l => {
      if (now < l.e.ends) return true;
      this.drop(l.body, ...(l.ring ? [l.ring] : []), ...l.fire);
      return false;
    });
    for (const l of this.live) this.fly(l, now, seen);
    this.bursts = this.bursts.filter(b => {
      const k = Math.max(0, (now - b.at) / BURST_S); // online the clock may step back a hair
      if (now - b.at > MARK_S) { this.drop(...(b.mark ? [b.mark] : []), b.core, ...b.puffs); return false; }
      const see = seen(b.x * TILE, b.z * TILE), on = see && k < 1;
      if (b.mark) b.mark.visible = see;
      b.core.visible = on && k < 0.22;
      b.core.position.set(b.x, 0.7, b.z);
      b.core.scale.setScalar(b.r * (1 + k * 5));
      (b.core.material as SpriteMaterial).opacity = Math.max(0, 1 - k / 0.22);
      b.puffs.forEach((p, i) => {
        const a = i * 2.4, out = (1 - (1 - Math.min(1, k)) ** 3) * b.r * (0.25 + (i % 3) * 0.16);
        p.visible = on;
        p.position.set(b.x + Math.cos(a) * out, 0.3 + k * (0.8 + (i % 4) * 0.35), b.z + Math.sin(a) * out);
        p.scale.setScalar(0.7 + k * 1.9);
        // It starts as fire and cools to smoke.
        const m = p.material as SpriteMaterial;
        m.color.setRGB(0.16 + Math.max(0, 0.84 - k * 3.6), 0.13 + Math.max(0, 0.42 - k * 2.4), 0.11 + Math.max(0, 0.08 - k));
        m.opacity = 0.85 * (1 - k) ** 0.8;
      });
      return true;
    });
  }

  /** Forget the bursts and their marks (the picture jumps to another time). */
  clear(): void {
    for (const b of this.bursts.splice(0)) this.drop(...(b.mark ? [b.mark] : []), b.core, ...b.puffs);
  }

  private fly(l: Live, now: number, seen: (x: number, y: number) => boolean): void {
    const e = l.e, def = itemDef(e.item)!.throwable!;
    if (!l.body.children.length) { const p = this.prop(e.item); if (p) { p.scale.multiplyScalar(DRAWN); l.body.add(p); } }
    const from = e.at + RELEASE_S, k = Math.min(1, Math.max(0, (now - from) / Math.max(0.1, e.land - from)));
    const x = e.x0 + (e.x - e.x0) * k, y = e.y0 + (e.y - e.y0) * k, landed = k >= 1, see = seen(x, y);
    const far = Math.min(1, Math.hypot(e.x - e.x0, e.y - e.y0) / (6 * TILE));
    l.body.visible = see && now >= from && !(landed && def.does === 'fire');
    l.body.position.set(x / TILE, landed ? 0.02 : HAND_H * (1 - k) + 4 * ARC_H * far * k * (1 - k), y / TILE);
    l.body.rotation.set(landed ? 0 : now * 11, e.x0, landed ? 0 : now * 7);
    if (!landed) return;
    if (def.does === 'fire') { this.burn(l, now, see, def.radius / TILE); return; }
    if (def.does === 'smoke') { this.billow(l, now, smokeRadius(e, def.radius, now) / TILE); return; }
    // The frag's ring is the ground it will clear, and it beats faster as the fuse runs out; the lure's rings run out from it.
    if (!l.ring) {
      l.ring = new Mesh(this.ringGeo, new MeshBasicMaterial({ color: def.does === 'blast' ? 0xff3a20 : def.does === 'flash' ? 0xcfe4ff : 0xd9b060, transparent: true, depthWrite: false, side: DoubleSide }));
      l.ring.position.set(e.x / TILE, 0.04, e.y / TILE);
      this.scene.add(l.ring);
    }
    const m = l.ring.material as MeshBasicMaterial;
    l.ring.visible = see;
    if (def.does !== 'noise') {
      const left = (e.ends - now) / def.lasts;
      l.ring.scale.setScalar(def.radius / TILE);
      m.opacity = (0.45 + 0.45 * Math.sin((1 - left) * (1 - left) * 40)) * (def.does === 'flash' ? 0.6 : 1);
    } else {
      const beat = (now - e.land) % 1;
      l.ring.scale.setScalar(0.3 + beat * 3.2);
      m.opacity = 0.7 * (1 - beat);
    }
  }

  /**
   * A bank of smoke as wide as the sim says it is. It is tall, so it shows whether or not you see into it; the dark
   * outside your sight is painted over it like everything else.
   */
  private billow(l: Live, now: number, r: number): void {
    if (!l.lit) { l.lit = true; l.fire = Array.from({ length: CLOUD }, () => this.sprite(3, 0xffffff, false)); }
    const lum = 0.2 + 0.3 * clockAt(now).daylight;
    l.fire.forEach((f, i) => {
      const a = i * 2.399 + Math.sin(now * 0.3 + i) * 0.12, d = r * 0.82 * Math.sqrt((i + 0.5) / CLOUD), shade = lum * (0.82 + (i % 5) * 0.07);
      f.visible = r > 0;
      const y = 0.35 + (i % 4) * 0.38 + Math.sin(now * 0.7 + i * 1.7) * 0.1, size = Math.max(0.01, r * (0.95 + (i % 3) * 0.18));
      f.position.set(l.e.x / TILE + Math.cos(a) * d, y, l.e.y / TILE + Math.sin(a) * d);
      // Nearer the camera, which looks the same from this flat a lens, or the ground cuts the puff off in a straight line.
      f.position.addScaledVector(this.toCamera, Math.max(0, size * 0.42 - y) / this.toCamera.y);
      f.scale.setScalar(size);
      const m = f.material as SpriteMaterial;
      m.rotation = i * 1.3 + now * 0.05 * (i % 2 ? 1 : -1);
      m.color.setRGB(shade, shade * 0.98, shade * 0.94);
      m.opacity = 0.85 * Math.min(1, (l.e.ends - now) / 1.5);
    });
  }

  /** A pool of fire: tongues that rise and gutter, dying down in the last second. */
  private burn(l: Live, now: number, see: boolean, r: number): void {
    if (!l.lit) { l.lit = true; l.fire = Array.from({ length: FLAMES }, (_, i) => this.sprite(i % 4 ? 0 : 1, i % 4 ? 0xff7a1c : 0xff5a10, true)); }
    const up = Math.min(1, (now - l.e.land) * 4) * Math.min(1, l.e.ends - now);
    l.fire.forEach((f, i) => {
      const base = i % 4 === 0, a = i * 2.399, d = r * 0.85 * Math.sqrt((i + 0.5) / FLAMES), k = (now * 1.6 + i * 0.37) % 1;
      f.visible = see;
      f.position.set(l.e.x / TILE + Math.cos(a) * d, base ? 0.12 : 0.15 + k * 0.75, l.e.y / TILE + Math.sin(a) * d);
      f.scale.setScalar((base ? 1.5 + Math.sin(now * 17 + i) * 0.15 : 0.95 * (1 - k * 0.6)) * up);
      (f.material as SpriteMaterial).opacity = base ? 0.4 : 0.9 * Math.min(1, k * 6) * (1 - k);
    });
  }

  private sprite(texture: 0 | 1 | 3, color: number, bright: boolean): Sprite {
    const s = new Sprite(new SpriteMaterial({ map: this.textures[texture], color, transparent: true, depthWrite: false, ...(bright ? { blending: AdditiveBlending } : {}) }));
    this.scene.add(s);
    return s;
  }

  private drop(...gone: Object3D[]): void {
    for (const o of gone) { this.scene.remove(o); ((o as Mesh).material as { dispose?: () => void } | undefined)?.dispose?.(); }
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    this.ringGeo.dispose(); this.discGeo.dispose();
  }
}

/** Scorch marks stay this long. */
const MARK_S = 25;

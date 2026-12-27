/**
 * kept.ts — what a trip leaves for the next one (one-world.md: every place opens on the same page).
 *
 * Kept: models read from their files, and decoded sounds, so the second trip fetches and unpacks nothing. Each asker
 * gets nodes and materials of its own (the scenes repaint them); shapes, pictures and moves are shared.
 *
 * Let go: three.js hangs a listener on every shape, material and picture it sends to the graphics card, and a kept one
 * would hold the whole last scene, canvas and all, through it. `freeGpu` disposes whatever is still on the card. That
 * throws away the card's copy only: the next scene sends it up again.
 */
import { EventDispatcher, type Material, type Mesh } from 'three';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/** How far a trip is, for the cover's bar: `asked` files so far, `done` of them in. */
export const steps = { asked: 0, done: 0, tell: null as ((done: number, asked: number) => void) | null };
const step = () => { steps.done++; steps.tell?.(steps.done, steps.asked); };

/** The one asked for last is last. */
const models = new Map<string, Promise<GLTF>>();
/** As many as the city, its people and a base are made of: beyond that the ones not asked for longest go (bots wear everything in the end). */
const KEEP = 240;
let loader: GLTFLoader | null = null;

/** A Forge model by address, asked for twice before it counts as lost. A lost one is asked for again next time. */
export async function keptModel(url: string): Promise<GLTF> {
  steps.asked++;
  let file = models.get(url);
  if (!file) {
    const from = loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); // Forge pieces are meshopt-compressed
    // Not the parser: it holds the whole file.
    file = from.loadAsync(url).catch(() => from.loadAsync(url)).then(({ scene, animations }) => ({ scene, animations }) as unknown as GLTF);
    file.catch(() => models.delete(url));
  }
  models.delete(url);
  models.set(url, file);
  try {
    const { scene, animations } = await file, own = new Map<Material, Material>(), copy = cloneSkinned(scene);
    const mine = (m: Material) => own.get(m) ?? (own.set(m, m.clone()), own.get(m)!);
    copy.traverse(o => { const m = o as Mesh; if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(mine) : mine(m.material); });
    return { scene: copy, animations } as unknown as GLTF;
  } finally { step(); }
}

const sounds = new Map<string, Promise<AudioBuffer>>();
/** A sound file, decoded once for the page: a buffer plays in any context. */
export function keptSound(ctx: BaseAudioContext, file: string): Promise<AudioBuffer> {
  let s = sounds.get(file);
  if (!s) {
    s = fetch(`/assets/warfare/sounds/${file}.mp3`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b));
    sounds.set(file, s);
    s.catch(() => sounds.delete(file));
  }
  return s;
}

/** Everything a renderer may still hold, in the order it came. */
const onCard = new Set<WeakRef<EventDispatcher<{ dispose: object }>>>();
const listen = EventDispatcher.prototype.addEventListener;
EventDispatcher.prototype.addEventListener = function (this: EventDispatcher, ...how: Parameters<typeof listen>) {
  if (how[0] === 'dispose') onCard.add(new WeakRef(this as never));
  listen.apply(this, how);
} as typeof listen;

/** The scene is over: call before its renderer is disposed. */
export function freeGpu(): void {
  for (const ref of onCard) (ref.deref() as { dispose?(): void } | undefined)?.dispose?.();
  onCard.clear();
  for (const url of [...models.keys()].slice(0, -KEEP)) models.delete(url);
}

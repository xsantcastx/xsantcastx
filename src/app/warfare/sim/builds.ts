/**
 * builds.ts — ready-made builds: one press picks a way to play, and from then on every level spends its own point.
 *
 * For whoever does not want to study 120 skills (owner, 2026-12-24: "created for like 10-year-olds just to click here, here,
 * here, and that's it"). A build is only a list of skills to make for, in order; the way there is `wayTo` (sim/skills.ts), so
 * nothing here can give what the tree does not. Each starts with a big skill four levels in and has its rule-changer, the
 * thing that makes it play like no other, at about Level 13. Take or give back one skill by hand and the build is your own.
 * Pure TypeScript, no DOM.
 */
import type { FormId, Road } from './skill-tree';

export const BUILD_IDS = ['vampire', 'butcher', 'sniper', 'storm', 'wall', 'shadow', 'wolf', 'spider', 'bat', 'ghoul', 'brute', 'machine'] as const;
export type BuildId = (typeof BUILD_IDS)[number];
export interface Build { /** The creature it turns into (sim/forms.ts). */ form?: FormId; /** Its colour and its sign on the page. */ road: Road; /** Skills to make for, first to last. After these, whatever is nearest. */ goals: readonly string[] }

/** All four skills of a creature, the step that suits it better first. */
const whole = (form: FormId, first: 'x' | 'y', then: 'x' | 'y'): string[] => ['form', first, then, 'key'].map(k => `${form}.${k}`);

export const BUILDS: Readonly<Record<BuildId, Build>> = {
  /** Health from every kill, and next to none from medicine: it lives as long as it hunts. */
  vampire: { road: 'blood', goals: ['blood.a!', 'blood.key', 'reaper.a!', 'ghost.a!', 'reaper.b!', 'iron.a!', 'gun.a!'] },
  /** Blades and grenades: guns are for other people. */
  butcher: { road: 'reaper', goals: ['reaper.a!', 'reaper.key', 'blood.a!', 'iron.a!', 'ghost.a!', 'iron.b!', 'blood.b!'] },
  /** Half a magazine, each round worth it, from further off than they can see. */
  sniper: { road: 'eye', goals: ['eye.a!', 'eye.key', 'eye.b!', 'gun.a!', 'ghost.b!', 'reaper.a!', 'ghost.a!'] },
  /** A hose of lead that needs no aim, through one of them and into the next. */
  storm: { road: 'gun', goals: ['gun.a!', 'gun.key', 'gun.b!', 'reaper.b!', 'reaper.a!', 'eye.a!', 'iron.a!'] },
  /** Slow, and it does not fall down. */
  wall: { road: 'iron', goals: ['iron.a!', 'iron.key', 'iron.b!', 'blood.a!', 'gun.a!', 'blood.b!', 'reaper.a!'] },
  /** In, pockets full, out, before anybody turned round. */
  shadow: { road: 'ghost', goals: ['ghost.a!', 'ghost.key', 'ghost.b!', 'eye.a!', 'blood.a!', 'eye.b!', 'gun.a!'] },
  // The creatures: turned into one from the first point on, then harder to kill and quicker to turn, then the road that suits it.
  wolf: { road: 'ghost', form: 'wolf', goals: [...whole('wolf', 'y', 'x'), 'ghost.a!', 'blood.a!', 'iron.a!', 'reaper.a!'] },
  spider: { road: 'eye', form: 'spider', goals: [...whole('spider', 'y', 'x'), 'reaper.a!', 'eye.a!', 'blood.a!', 'ghost.a!'] },
  bat: { road: 'blood', form: 'bat', goals: [...whole('bat', 'y', 'x'), 'blood.a!', 'ghost.a!', 'reaper.a!', 'iron.a!'] },
  ghoul: { road: 'reaper', form: 'ghoul', goals: [...whole('ghoul', 'y', 'x'), 'reaper.a!', 'blood.a!', 'blood.b!', 'iron.a!'] },
  brute: { road: 'iron', form: 'brute', goals: [...whole('brute', 'x', 'y'), 'iron.a!', 'iron.b!', 'reaper.a!', 'blood.a!'] },
  machine: { road: 'gun', form: 'machine', goals: [...whole('machine', 'x', 'y'), 'gun.a!', 'iron.b!', 'reaper.a!', 'gun.b!'] },
};
export const isBuild = (id: unknown): id is BuildId => (BUILD_IDS as readonly unknown[]).includes(id);

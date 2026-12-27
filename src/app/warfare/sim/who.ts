/**
 * who.ts — who you are, in a few words: name, level, the gun in your hands, what you wear and the pet beside you. Your
 * base (frontier/) runs on a world of its own and only needs to draw the soldier who came through the gate, so it reads
 * this note and never the war. The war writes it (client/who.ts keeps it in the browser). Pure TypeScript, no DOM.
 */
import { cleanBuild, type GunBuild } from './gun-build';
import { GEAR_SLOTS, type GearSlot, itemDef } from './items';
import { petDef, type PetId } from './pets';
import type { SoldierSave } from './save';
import { levelAt, MAX_LEVEL } from './skills';

export interface Who {
  /** '' for somebody who has not been in Haven yet. */
  name: string;
  level: number;
  gun: GunBuild;
  /** Item ids of the clothes and armour worn, one for a slot at most. */
  worn: string[];
  pet: PetId | null;
}

const own = (o: unknown, key: string): unknown => (o && typeof o === 'object' ? Object.getOwnPropertyDescriptor(o, key)?.value : undefined);
const slotOf = (id: string): string | undefined => itemDef(id)?.slot;

/** A note from anywhere (untrusted): always somebody who can be drawn. No note at all is a newcomer in what they were found in. */
export function cleanWho(raw: unknown): Who {
  const name = own(raw, 'name'), level = own(raw, 'level'), worn = own(raw, 'worn'), pet = own(raw, 'pet'), on = new Map<string, string>();
  for (const id of Array.isArray(worn) ? worn : []) {
    const slot = typeof id === 'string' ? slotOf(id) : undefined;
    if (GEAR_SLOTS.includes(slot as GearSlot) && !on.has(slot!)) on.set(slot!, id);
  }
  return {
    name: typeof name === 'string' ? Array.from(name.trim()).slice(0, 16).join('') : '',
    level: typeof level === 'number' && level >= 1 ? Math.min(MAX_LEVEL, Math.floor(level)) : 1,
    gun: cleanBuild(own(raw, 'gun')), worn: [...on.values()], pet: petDef(pet)?.id ?? null,
  };
}

/** The same from a soldier as the browser saved them (sim/save.ts), for whoever last played before there was a note. A fallen one saved has only a level. */
export function whoSaved(raw: unknown, name: string): Who {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<SoldierSave>, gun = s.guns?.[s.active === 1 ? 1 : 0];
  const g = Array.isArray(s.records) ? s.records.find(r => r?.serial === gun?.serial) : undefined;
  const items = new Map((Array.isArray(s.items) ? s.items : []).map(i => [i?.uid, i?.id]));
  return cleanWho({
    name, level: levelAt(Number(s.skills?.xp) || 0), worn: Object.values(s.equip ?? {}).map(uid => items.get(uid)), pet: s.pets?.on,
    gun: { weapon: gun?.id, skin: g?.skin, atts: Object.fromEntries((Array.isArray(g?.attachments) ? g.attachments : []).map(a => [itemDef(a?.id)?.attachment?.mount, a?.id])) },
  });
}

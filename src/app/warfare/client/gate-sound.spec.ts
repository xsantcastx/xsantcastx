import { GATES, TRIPS } from '../sim/places';
import { MAP_PX, TILE } from '../sim/rules';
import { createWorld } from '../sim/world';
import { GATE_HEARD, GATE_VOICE, GateSound } from './gate-sound';
import { place, type SoundName, SOUNDS } from './sound-bank';

const RIGHT = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
/** Haven's gates and someone who walks about and listens; the never-ending two are left out (no speakers here). */
function listening(mode: 'war' | 'raid' = 'war') {
  const w = createWorld(7, 0, 600, mode), at = { x: MAP_PX / 2, y: MAP_PX / 2 }, heard: { name: SoundName; from: string }[] = [], asked = new Set<SoundName>();
  const near = (g: { x: number; y: number }, range: number) => place(g.x - at.x, g.y - at.y, range, RIGHT, false);
  const gates = new GateSound(w, { near, play: (name, _at, from) => void heard.push({ name, from }), take: name => { asked.add(name); return name === 'bed_night' ? undefined : { buffer: {} as AudioBuffer, at: 0 }; } });
  Object.assign(gates, { open: () => null });
  const stand = (x: number, y: number, s: number) => { Object.assign(at, { x, y }); heard.length = 0; for (let i = 0; i < s * 60; i++) { w.time += 1 / 60; gates.update({} as AudioContext, {} as AudioNode, []); } return [...heard]; };
  return { stand, near, asked, at };
}

describe('warfare sound: what comes through the gates', () => {
  it('beside each gate you hear what is behind it, over and over', () => {
    const { stand } = listening();
    for (const g of GATES) {
      const own = stand(g.x, g.y + TILE, 60).filter(h => h.from === `gate-${g.id}`), names = new Set(GATE_VOICE[g.id].phrases.flat().map(p => p[1]));
      expect(own.length).toBeGreaterThan(5);
      expect(own.every(h => names.has(h.name))).toBeTrue();
      expect(own.length).toBeLessThan(120); // a voice, not a racket
    }
  });

  it('out in the city there is nothing of them, and nothing is fetched for them', () => {
    const { stand, asked } = listening();
    expect(stand(MAP_PX / 2 + 30 * TILE, MAP_PX / 2, 30)).toEqual([]);
    expect(asked.size).toBe(0);
  });

  it('on a raid the same spot is silent', () => {
    const { stand } = listening('raid');
    expect(stand(GATES[0].x, GATES[0].y, 30)).toEqual([]);
  });

  it('is loud beside the gate, a murmur in the middle of the camp, and on its own side', () => {
    const { near, at } = listening();
    for (const g of GATES) {
      Object.assign(at, { x: g.x, y: g.y + TILE });
      const beside = near(g, GATE_HEARD)!;
      Object.assign(at, { x: MAP_PX / 2, y: MAP_PX / 2 });
      expect(near(g, GATE_HEARD)!.gain).toBeLessThan(beside.gain / 7);
      for (const o of GATES) if (o !== g) { Object.assign(at, { x: g.x, y: g.y + TILE }); expect(near(o, GATE_HEARD)?.gain ?? 0).toBeLessThan(beside.gain / 3); }
    }
    Object.assign(at, { x: GATES[0].x - 200, y: GATES[0].y });
    expect(near(GATES[0], GATE_HEARD)!.pan).toBeGreaterThan(0.2);
  });

  it('stays under the camp’s own fight: no gate sound is louder than a hammer blow beside you', () => {
    for (const t of TRIPS) for (const [, name, vol] of GATE_VOICE[t].phrases.flat()) expect(SOUNDS[name].gain * vol).withContext(`${t} ${name}`).toBeLessThanOrEqual(0.56);
  });
});

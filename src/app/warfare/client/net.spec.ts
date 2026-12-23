import { addSoldier, createWorld, idleInput } from '../sim/world';
import { FrontNet } from './net';

/** A joined front with nobody at the other end: what goes out lands in `sent`. */
function joined() {
  const w = createWorld(7, 0, 0), sent: [string, object][] = [];
  addSoldier(w, 'me', 'Me', false);
  const net = new FrontNet('ws://127.0.0.1:1', 'Me', 'me');
  const inside = net as unknown as { room: object | null; status: string; heardAt: number; attempt: number; patience: number };
  inside.attempt++; // the real call is dropped
  clearTimeout(inside.patience);
  const room = { send: (type: string, msg: object) => void sent.push([type, msg]), leave: () => Promise.resolve(0) };
  const heard = (ago: number) => { inside.heardAt = performance.now() / 1000 - ago; };
  Object.assign(inside, { room, status: 'online' });
  heard(0);
  return { net, inside, room, sent, heard, step: () => net.step(w, idleInput()) };
}

describe('Warfare: the line to the front', () => {
  it('a chat line goes out at once, and one said while the line is quiet goes out when it is back', () => {
    const f = joined();
    f.net.send('chat', { text: 'a' });
    expect(f.sent.length).toBe(1);

    f.heard(2);
    expect(f.net.behind).toBeTrue();
    f.net.send('chat', { text: 'b' });
    f.step();
    expect(f.sent.length).toBe(1);

    f.inside.room = null; // dropped, and joined again
    f.net.send('chat', { text: 'c' });
    f.inside.room = f.room;
    f.heard(0);
    f.step();
    f.step();
    expect(f.net.behind).toBeFalse();
    expect(f.sent.map(([, m]) => (m as { text: string }).text)).toEqual(['a', 'b', 'c']);
    f.net.close();
  });

  it('keeps three lines at most, and never a Bag move: by then the Bag may be another', () => {
    const f = joined();
    f.heard(2);
    for (let i = 0; i < 5; i++) f.net.send('chat', { text: i });
    f.inside.room = null;
    f.net.send('bag', { op: 'drop' });
    f.inside.room = f.room;
    f.heard(0);
    f.step();
    expect(f.sent.map(([type]) => type)).toEqual(['chat', 'chat', 'chat']);
    f.net.close();
  });
});

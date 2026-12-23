import { HitFeedback } from './feedback';

describe('hit feedback', () => {
  const hit = (over = {}) => ({ type: 'hit' as const, x: 100, y: 100, zombie: false, victim: 'a', by: 'me', dmg: 20, ...over });

  it('adds a burst on one body into one number, and keeps two bodies apart', () => {
    const f = new HitFeedback();
    f.hit(hit()); f.hit(hit()); f.hit(hit({ victim: 'b' }));
    expect(f.showing.numbers).toEqual([{ n: 40, tone: 'flesh' }, { n: 20, tone: 'flesh' }]);
  });

  it('tells the dead apart by where they stand', () => {
    const f = new HitFeedback();
    f.hit(hit({ victim: undefined })); f.hit(hit({ victim: undefined, x: 110 })); f.hit(hit({ victim: undefined, x: 300 }));
    expect(f.showing.numbers.map(n => n.n)).toEqual([40, 20]);
  });

  it('says armour, armour gone and kill in turn', () => {
    const f = new HitFeedback();
    expect(f.hit(hit({ armour: 'soak' }))).toBe('armour');
    expect(f.hit(hit({ armour: 'broke' }))).toBe('broke');
    expect(f.hit(hit())).toBe('flesh');
    f.kill(100, 100, 'a');
    expect(f.showing.numbers[0].tone).toBe('kill');
    f.hit(hit({ victim: 'b' }));
    expect(f.showing.mark).toBe('kill'); // a pellet landing after the kill does not hide it
  });

  it('never lets a small line cover the name of a soldier you killed', () => {
    const f = new HitFeedback();
    f.note('3 kills with this gun');
    expect(f.showing.banner).toBe('');
    f.down('You killed Vex', '', 10); f.note('4 kills with this gun');
    expect(f.showing.banner).toBe('You killed Vex');
  });

  it('counts kills in a row only while they come quickly', () => {
    const f = new HitFeedback();
    f.down('You killed Vex', '', 10); f.down('You killed Rook', '', 14);
    expect(f.showing.run).toBe(2);
    f.down('You killed Ash', '', 40);
    expect(f.showing.run).toBe(1);
  });
});

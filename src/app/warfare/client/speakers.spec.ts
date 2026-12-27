import { Sounds } from '../frontier/client/sfx';
import { createWorld, addSoldier } from '../sim/world';
import { WarSound } from './sound';
import { Speakers, speakers } from './speakers';

/** Real audio nodes, but drawn into memory instead of played, so a test can look at what would be heard. */
function studio(state = 'running') {
  const ctx = new OfflineAudioContext(1, 44100 * 4, 44100);
  const now = { state };
  Object.defineProperty(ctx, 'state', { get: () => now.state });
  const resume = jasmine.createSpy('resume').and.callFake(() => { now.state = 'running'; return Promise.resolve(); }), close = jasmine.createSpy('close').and.resolveTo();
  Object.assign(ctx, { resume, close });
  const made = spyOn(window, 'AudioContext').and.callFake(function () { return ctx as unknown as AudioContext; } as unknown as () => AudioContext);
  return { ctx, made, resume, close, now };
}
const press = () => window.dispatchEvent(new Event('pointerup'));
const loudest = (d: Float32Array, from: number, to: number) => d.subarray(from * 44100, to * 44100).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('warfare speakers: one pair for every place', () => {
  let kept: string | null;
  beforeEach(() => {
    kept = localStorage.getItem('xw.sound');
    localStorage.removeItem('xw.sound');
    speakers.close();
    spyOnProperty(navigator, 'userActivation').and.returnValue({ hasBeenActive: false, isActive: false });
    spyOn(window, 'fetch').and.resolveTo(new Response('', { status: 404 }));
  });
  afterEach(() => { speakers.close(); if (kept === null) localStorage.removeItem('xw.sound'); else localStorage.setItem('xw.sound', kept); });

  it('nothing is made or fetched before the first press', () => {
    const { made } = studio(), begin = jasmine.createSpy('begin'), stay = speakers.join(begin);
    speakers.cross(false);
    expect(made).not.toHaveBeenCalled();
    expect(window.fetch).not.toHaveBeenCalled();
    press();
    expect(made).toHaveBeenCalledTimes(1);
    press();
    expect(begin).toHaveBeenCalledTimes(1);
    stay.leave();
  });

  it('fifty trips between the war and the base use one context, and leaving the page closes it', async () => {
    const { made, close } = studio(), w = createWorld(7, 0, 600), me = addSoldier(w, 'me', 'Me', false);
    for (let i = 0; i < 50; i++) {
      const war = new WarSound(w, me, { x: 1, y: 0 });
      press();
      war.update();
      speakers.cross(false);
      war.dispose();
      const base = new Sounds();
      base.play('hammer');
      base.result('win');
      speakers.cross(true);
      base.close();
    }
    expect(made).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    speakers.close();
    await new Promise(r => setTimeout(r, 400));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a call or a locked phone stops it: nothing piles up, and the next press wakes it', () => {
    const { now, resume, ctx } = studio(), base = new Sounds();
    press();
    now.state = 'suspended';
    const made = spyOn(ctx, 'createBufferSource').and.callThrough();
    base.play('hammer');
    speakers.cross(false);
    expect(made).not.toHaveBeenCalled();
    resume.calls.reset();
    press();
    expect(resume).toHaveBeenCalledTimes(1);
    base.close();
  });

  it('a sound that never came is asked for once a place, not without end', async () => {
    studio();
    const first = speakers.join(() => undefined);
    press();
    for (let i = 0; i < 5; i++) await speakers.fetch('drum');
    expect(window.fetch).toHaveBeenCalledTimes(1);
    first.leave();
    const next = speakers.join(() => undefined);
    await speakers.fetch('drum');
    expect(window.fetch).toHaveBeenCalledTimes(2);
    next.leave();
  });

  it('volume and mute are the same everywhere, and kept', () => {
    studio();
    const war = new WarSound(createWorld(7, 0, 600), { id: 'me' } as never, { x: 1, y: 0 });
    war.set({ volume: 0, muted: true });
    war.dispose();
    const base = new Sounds();
    expect(speakers.settings).toEqual({ volume: 0, muted: true });
    speakers.set({ muted: false }); // your base's button: on is never on and silent
    expect(new Speakers().settings.volume).toBeGreaterThan(0.5);
    base.close();
  });

  for (const home of [false, true]) it(`going ${home ? 'home' : 'through a gate'} is heard at once, covers the change, clips nothing and ends`, async () => {
    const { ctx } = studio(), stay = speakers.join(() => undefined);
    press();
    speakers.cross(home);
    const d = (await ctx.startRendering()).getChannelData(0);
    expect(loudest(d, 0, 0.35)).toBeGreaterThan(0.02);
    expect(loudest(d, 0.5, 1.2)).toBeGreaterThan(0.05);
    expect(loudest(d, 0, 4)).toBeLessThan(0.9);
    expect(loudest(d, 3, 4)).toBeLessThan(0.002);
    stay.leave();
  });

  it('muted, a trip makes no sound', async () => {
    localStorage.setItem('xw.sound', '{"volume":0.7,"muted":true}');
    const { ctx } = studio(), stay = speakers.join(() => undefined);
    press();
    speakers.cross(false);
    expect(loudest((await ctx.startRendering()).getChannelData(0), 0, 4)).toBe(0);
    stay.leave();
  });

  it('a place fades in as you arrive and out as you leave, and its endless sounds are stopped', async () => {
    const { ctx } = studio();
    const tone = ctx.createOscillator(), stopped = spyOn(tone, 'stop').and.callThrough();
    let way: AudioNode | null = null;
    const stay = speakers.join((_, out) => { way = out; tone.connect(out); tone.start(); });
    stay.loops.push(tone);
    press();
    // Leave a second and a half in.
    let at = 0;
    Object.defineProperty(ctx, 'currentTime', { get: () => at });
    at = 1.5;
    const gone = spyOn(way as unknown as AudioNode, 'disconnect'); // the picture is drawn afterwards: keep the wire until then
    stay.leave();
    const d = (await ctx.startRendering()).getChannelData(0);
    expect(loudest(d, 0, 0.02)).toBeLessThan(loudest(d, 1, 1.5) / 5);
    expect(loudest(d, 1.5, 1.6)).toBeGreaterThan(loudest(d, 1, 1.5) / 5); // no cut
    expect(loudest(d, 2.8, 4)).toBeLessThan(0.002);
    await new Promise(r => setTimeout(r, 1000));
    expect(stopped).toHaveBeenCalled();
    expect(gone).toHaveBeenCalled();
  });
});

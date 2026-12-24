/**
 * skill-cards.ts — a skill point to spend, as three iron cards out of the way of the fight: at the foot of the screen with
 * their keys, over the buttons on a phone on its side, under Locker and Bag upright. The war goes on behind them, so each
 * says what it does in a few words, and they wait until you have a moment.
 *
 * A new life asks one thing first: build what you had when you died again? With nothing chosen yet they are three ways to play
 * (sim/builds.ts); after that the nearest big skills, one of them a creature until you have one, and a card takes the next step
 * towards it. Whoever plays a ready-made build never sees them: its points spend themselves. The whole
 * tree is a key away (client/skill-ui.ts).
 */
import { type BuildId, BUILDS } from '../sim/builds';
import { ROADS, SKILLS } from '../sim/skill-tree';
import { offers, type SkillBook, wayTo } from '../sim/skills';
import type { SkillOp } from './skill-ui';

/** The keys that take the first, second and third (1 to 3 are the guns). */
export const CARD_KEYS = ['Digit4', 'Digit5', 'Digit6'] as const;
/** The three ways to play a newcomer is offered in the middle of a fight, a creature first; the screen has all twelve. */
const FIRST: readonly BuildId[] = ['wolf', 'vampire', 'wall'];
/** The same in Zombies vs Humans, which has no creatures. */
const FIRST_SIEGE: readonly BuildId[] = ['vampire', 'storm', 'wall'];
interface Card { mark: string; road: string; name: string; what: string; steps: number; /** Null: no, something new. */ op: SkillOp | null }

export class SkillCards {
  private shown = '';
  private cards: Card[] = [];
  /** This life has said no to the old build. */
  private declined = false;

  constructor(private readonly root: HTMLElement, private readonly t: (key: string, vars?: Record<string, string | number>) => string, private readonly touch: boolean, private readonly act: (op: SkillOp) => void, private readonly openTree: () => void) {
    root.classList.toggle('wf-r-touch', touch);
    root.replaceChildren();
    root.hidden = true;
  }

  get up(): boolean { return !!this.cards.length; }

  /** You are down: the next life is asked again. */
  died(): void { this.declined = false; }

  private take(c: Card): void {
    if (c.op) { this.act(c.op); return; }
    this.declined = true;
    this.openTree();
  }

  /** The key `code` was pressed: true when it took a card. */
  key(code: string): boolean {
    const c = this.cards[(CARD_KEYS as readonly string[]).indexOf(code)];
    if (c) this.take(c);
    return !!c;
  }

  /** Call every frame; it only touches the page when the offer changes. `points` is null when there is no room for cards now. */
  update(points: number | null, book: SkillBook | undefined, siege = false): void {
    const got = book?.got ?? [], last = points !== null && !this.declined && !got.length && !book?.build && !book?.again ? book?.last : undefined;
    const key = last ? 'last' : points ? `${points}:${got.join()}` : '';
    if (key === this.shown) return;
    this.shown = key;
    const { t } = this;
    this.cards = !key ? [] : last ? this.oldOrNew(last) : !got.length
      ? (siege ? FIRST_SIEGE : FIRST).map(id => { const { road, form } = BUILDS[id]; return { mark: form ?? SKILLS.get(`${road}.key`)!.name!, road: form ? 'form' : road, name: t(`warfare.build.${id}`), what: t(`warfare.build.${id}.what`), steps: 1, op: { op: 'build', id } }; })
      : offers(got, 3, siege ? 'clean' : undefined).map(id => { const n = SKILLS.get(id)!, way = wayTo(got, id); return { mark: n.name!, road: n.road ?? 'form', name: t(`warfare.skill.${n.name}`), what: t(`warfare.quick.${n.name}`), steps: way.length, op: { op: 'skill', id: way[0] } }; });
    this.root.hidden = !this.cards.length;
    this.root.replaceChildren();
    if (!this.cards.length) return;
    const title = document.createElement('p');
    title.className = 'wf-r-title';
    title.textContent = last ? t('warfare.quick.again') : got.length ? t('warfare.quick.title', { n: points! }) : t('warfare.quick.first');
    const row = document.createElement('div');
    row.className = 'wf-r-row';
    row.style.gridTemplateColumns = `repeat(${this.cards.length}, 1fr)`;
    this.cards.forEach((c, i) => {
      const b = document.createElement('button'), name = document.createElement('b'), what = document.createElement('span');
      b.type = 'button';
      b.className = 'wf-r-card';
      b.dataset['testid'] = `wf-quick-${i}`;
      b.style.setProperty('--c', `var(--wf-t-${c.road})`);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svg.setAttribute('viewBox', '0 0 512 512');
      svg.setAttribute('aria-hidden', 'true');
      svg.append(path);
      void import('./skill-icons').then(m => path.setAttribute('d', m.SKILL_MARKS[c.mark])).catch(() => undefined);
      name.textContent = c.name;
      what.textContent = c.what;
      b.append(svg, name, what);
      if (c.steps > 1) { const s = document.createElement('i'); s.textContent = t('warfare.quick.steps', { n: c.steps }); b.append(s); }
      if (!this.touch) { const k = document.createElement('kbd'); k.textContent = CARD_KEYS[i].slice(-1); b.append(k); }
      // Never keeps the focus: a focused button would swallow the game's keys.
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
      b.addEventListener('click', () => { b.blur(); this.take(c); });
      row.append(b);
    });
    this.root.append(title, row);
  }

  /** Two cards: the build you died with, under its own name and sign or those of the road it went furthest on, and a fresh start. */
  private oldOrNew(last: NonNullable<SkillBook['last']>): Card[] {
    const { t } = this, on = (r: string): number => last.got.filter(g => g.startsWith(`${r}.`)).length;
    const road = last.build ? BUILDS[last.build].road : ROADS.reduce((a, b) => (on(b) > on(a) ? b : a));
    return [
      { mark: SKILLS.get(`${road}.key`)!.name!, road, name: last.build ? t(`warfare.build.${last.build}`) : t('warfare.builds.old'), what: t('warfare.quick.again.what'), steps: 1, op: { op: 'again' } },
      { mark: 'haven', road: 'side', name: t('warfare.quick.new'), what: t('warfare.quick.new.what'), steps: 1, op: null },
    ];
  }
}

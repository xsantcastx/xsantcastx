/**
 * skill-cards.ts — a skill point to spend, as three iron cards out of the way of the fight: at the foot of the screen with
 * their keys, over the buttons on a phone on its side, under Locker and Bag upright. The war goes on behind them, so each
 * says what it does in a few words, and they wait until you have a moment.
 *
 * With nothing chosen yet they are three ways to play (sim/builds.ts); after that the three nearest big skills, and a card
 * takes the next step towards one. Whoever plays a ready-made build never sees them: its points spend themselves. The whole
 * tree is a key away (client/skill-ui.ts).
 */
import { type BuildId, BUILDS } from '../sim/builds';
import { SKILLS } from '../sim/skill-tree';
import { offers, wayTo } from '../sim/skills';
import type { SkillOp } from './skill-ui';

/** The keys that take the first, second and third (1 to 3 are the guns). */
export const CARD_KEYS = ['Digit4', 'Digit5', 'Digit6'] as const;
/** The three ways to play a newcomer is offered in the middle of a fight; the screen has all six. */
const FIRST: readonly BuildId[] = ['vampire', 'storm', 'wall'];
interface Card { mark: string; road: string; name: string; what: string; steps: number; op: SkillOp }

export class SkillCards {
  private shown = '';
  private cards: Card[] = [];

  constructor(private readonly root: HTMLElement, private readonly t: (key: string, vars?: Record<string, string | number>) => string, private readonly touch: boolean, private readonly take: (op: SkillOp) => void) {
    root.classList.toggle('wf-r-touch', touch);
    root.replaceChildren();
    root.hidden = true;
  }

  get up(): boolean { return !!this.cards.length; }

  /** The key `code` was pressed: true when it took a card. */
  key(code: string): boolean {
    const c = this.cards[(CARD_KEYS as readonly string[]).indexOf(code)];
    if (c) this.take(c.op);
    return !!c;
  }

  /** Call every frame; it only touches the page when the offer changes. No points: nothing to offer. */
  update(points: number, got: readonly string[]): void {
    const key = points > 0 ? `${points}:${got.join()}` : '';
    if (key === this.shown) return;
    this.shown = key;
    const { t } = this;
    this.cards = !key ? [] : !got.length
      ? FIRST.map(id => { const road = BUILDS[id].road; return { mark: SKILLS.get(`${road}.key`)!.name!, road, name: t(`warfare.build.${id}`), what: t(`warfare.build.${id}.what`), steps: 1, op: { op: 'build', id } }; })
      : offers(got).map(id => { const n = SKILLS.get(id)!, way = wayTo(got, id); return { mark: n.name!, road: n.road!, name: t(`warfare.skill.${n.name}`), what: t(`warfare.quick.${n.name}`), steps: way.length, op: { op: 'skill', id: way[0] } }; });
    this.root.hidden = !this.cards.length;
    this.root.replaceChildren();
    if (!this.cards.length) return;
    const title = document.createElement('p');
    title.className = 'wf-r-title';
    title.textContent = got.length ? t('warfare.quick.title', { n: points }) : t('warfare.quick.first');
    const row = document.createElement('div');
    row.className = 'wf-r-row';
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
      b.addEventListener('click', () => { b.blur(); this.take(c.op); });
      row.append(b);
    });
    this.root.append(title, row);
  }
}

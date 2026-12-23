/**
 * rank-ui.ts — the three powers a new rank offers (sim/ranks.ts), as three iron cards out of the way of the fight:
 * at the foot of the screen with their keys, or over the buttons on a phone on its side, under Locker and Bag upright. The war goes on
 * behind them, so each says what it does in a few words, and they wait until you have a moment.
 */
import type { PerkId } from '../sim/ranks';
import { PERK_MARKS } from './icons';

/** The keys that take the first, second and third (1 to 3 are the guns). */
export const PERK_KEYS = ['Digit4', 'Digit5', 'Digit6'] as const;

export class RankCards {
  private shown = '';

  constructor(private readonly root: HTMLElement, private readonly t: (key: string, vars?: Record<string, string | number>) => string, private readonly touch: boolean, private readonly take: (id: PerkId) => void) {
    root.classList.toggle('wf-r-touch', touch);
    root.replaceChildren();
    root.hidden = true;
  }

  /** Call every frame; it only touches the page when the offer changes. */
  update(offer: readonly PerkId[], rank: number): void {
    const key = offer.length ? `${rank}:${offer.join()}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.root.hidden = !key;
    this.root.replaceChildren();
    if (!key) return;
    const title = document.createElement('p');
    title.className = 'wf-r-title';
    title.textContent = this.t('warfare.rank.pick', { n: rank });
    const row = document.createElement('div');
    row.className = 'wf-r-row';
    offer.forEach((id, i) => {
      const b = document.createElement('button'), name = document.createElement('b'), what = document.createElement('span');
      b.type = 'button';
      b.className = 'wf-r-card';
      b.dataset['testid'] = `wf-perk-${i}`;
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', PERK_MARKS[id]);
      svg.append(path);
      name.textContent = this.t(`warfare.perk.${id}`);
      what.textContent = this.t(`warfare.perk.${id}.does`);
      b.append(svg, name, what);
      if (!this.touch) { const k = document.createElement('kbd'); k.textContent = PERK_KEYS[i].slice(-1); b.append(k); }
      // Never keeps the focus: a focused button would swallow the game's keys.
      b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
      b.addEventListener('click', () => { b.blur(); this.take(id); });
      row.append(b);
    });
    this.root.append(title, row);
  }
}

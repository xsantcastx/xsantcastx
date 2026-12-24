/**
 * beast-hud.ts: the one round button that turns you into your creature and back (sim/forms.ts). Shown only to whoever has
 * learned one. The ring round its sign fills while it charges, glows when it is ready, and runs down while you are the
 * creature; a werewolf that never has to turn back has a full ring that stands still. Built outside Angular and only
 * touched when something changed.
 */
import type { FormId } from '../sim/skill-tree';
import { FORM_MARKS } from './icons';

/** `ring` 0 to 1: charge, or the time left. */
export interface BeastButton { id: FormId; name: string; state: 'charging' | 'ready' | 'on'; ring: number }

const NS = 'http://www.w3.org/2000/svg';
/** Ring radius in a 100-unit box: the sign and its face fit inside. */
const R = 44;

export class BeastHud {
  private readonly button = document.createElement('button');
  private readonly arc = document.createElementNS(NS, 'circle');
  private readonly sign = document.createElementNS(NS, 'path');
  private was = '';
  private ringWas = '';

  constructor(private readonly root: HTMLElement, private readonly t: (key: string, vars?: Record<string, string | number>) => string, touch: boolean, press: () => void) {
    root.replaceChildren();
    root.hidden = true;
    const b = this.button, svg = document.createElementNS(NS, 'svg'), bed = document.createElementNS(NS, 'circle'), face = document.createElementNS(NS, 'svg');
    b.type = 'button';
    b.className = 'wf-x-btn';
    b.dataset['testid'] = 'wf-morph';
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('aria-hidden', 'true');
    for (const [c, cls] of [[bed, 'wf-x-bed'], [this.arc, 'wf-x-arc']] as const) { c.setAttribute('cx', '50'); c.setAttribute('cy', '50'); c.setAttribute('r', String(R)); c.setAttribute('class', cls); svg.append(c); }
    this.arc.setAttribute('pathLength', '100');
    this.arc.setAttribute('transform', 'rotate(-90 50 50)');
    face.setAttribute('viewBox', '0 0 512 512');
    for (const [k, v] of [['x', '23'], ['y', '23'], ['width', '54'], ['height', '54']]) face.setAttribute(k, v);
    face.append(this.sign);
    svg.append(face);
    b.append(svg);
    if (!touch) { const k = document.createElement('kbd'); k.textContent = 'X'; b.append(k); }
    // Never keeps the focus: a focused button would swallow the game's keys.
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('click', () => { b.blur(); press(); });
    root.append(b);
  }

  /** Call every frame. Null: no creature, or no place for one. */
  update(v: BeastButton | null): void {
    const now = v ? `${v.id}:${v.state}` : '';
    if (now !== this.was) {
      this.was = now;
      this.root.hidden = !v;
      if (!v) return;
      this.sign.setAttribute('d', FORM_MARKS[v.id]);
      this.button.dataset['state'] = v.state;
      this.button.setAttribute('aria-label', this.t(v.state === 'on' ? 'warfare.form.back' : v.state === 'ready' ? 'warfare.form.turn' : 'warfare.form.wait', { name: v.name }));
    }
    if (!v) return;
    const ring = (Math.max(0, Math.min(1, v.ring)) * 100).toFixed(1);
    if (ring === this.ringWas) return;
    this.ringWas = ring;
    // A dash of nothing still draws its round end.
    this.arc.setAttribute('stroke-dasharray', ring === '0.0' ? '0 200' : `${ring} 200`);
  }
}

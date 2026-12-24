/**
 * skill-chip.ts — "you have a skill point", at the foot of the screen with its key: a click or a tap opens the tree
 * (client/skill-ui.ts). The war goes on, so it is one line and it waits.
 */
export class SkillChip {
  private shown = 0;

  constructor(private readonly root: HTMLElement, private readonly t: (key: string, vars?: Record<string, string | number>) => string, private readonly touch: boolean, private readonly open: () => void) {
    root.classList.toggle('wf-r-touch', touch);
    root.replaceChildren();
    root.hidden = true;
  }

  /** Call every frame; it only touches the page when the number of points changes. */
  update(points: number): void {
    if (points === this.shown) return;
    this.shown = points;
    this.root.hidden = !points;
    this.root.replaceChildren();
    if (!points) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wf-btn wf-r-chip';
    b.dataset['testid'] = 'wf-skill-chip';
    b.textContent = points === 1 ? this.t('warfare.skills.point') : this.t('warfare.skills.points', { n: points });
    if (!this.touch) { const k = document.createElement('kbd'); k.textContent = 'K'; b.append(k); }
    // Never keeps the focus: a focused button would swallow the game's keys.
    b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); });
    b.addEventListener('click', () => { b.blur(); this.open(); });
    this.root.append(b);
  }
}

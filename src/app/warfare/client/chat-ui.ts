/**
 * chat-ui.ts — the chat window and the party invite chip, plain DOM over the world (like hud-dom.ts).
 *
 * Desktop: a plate bottom-left above your name plate. Collapsed it shows the last few lines, faded;
 * Enter opens it with the cursor in the box, Enter sends, Esc closes. While you type, keys go to the box
 * and never to your soldier. Phones: a 44 px Chat button in the left column opens the same window as a
 * sheet along the top; closed, nothing of it covers the world.
 * Channels are tabs that choose where your next line goes; the log shows every channel, colour-coded.
 */
import type { ChatChannel } from '../sim/chat';
import { CHAT_CHANNELS, CHAT_MAX } from '../sim/chat';
import type { Social, Translate } from './social';

/** Lines kept on screen. Collapsed shows the last COLLAPSED_LINES. */
const SHOWN = 40;
const COLLAPSED_LINES = 4;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
}

export class ChatPanel {
  private readonly box: HTMLElement;
  private readonly log: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly tabs = new Map<ChatChannel, HTMLButtonElement>();
  private readonly partyLine: HTMLElement;
  private readonly toggle: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly chipText: HTMLElement;
  private channel: ChatChannel = 'front';
  private opened = false;
  private drawn = -1;
  private unread = 0;
  private lastN = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly social: Social,
    private readonly t: Translate,
    private readonly touch: boolean,
    /** Told when typing starts or stops (the game drops held keys). */
    private readonly onTyping: (typing: boolean) => void,
  ) {
    root.replaceChildren();
    root.classList.toggle('wf-c-touch', touch);

    // Phones: the button that opens the sheet, with an unread count.
    this.toggle = el('button', 'wf-btn wf-c-toggle', root);
    this.toggle.type = 'button';
    this.toggle.dataset['testid'] = 'wf-chat-toggle';
    this.toggle.textContent = t('warfare.chat.button');
    this.badge = el('span', 'wf-c-badge', this.toggle);
    this.toggle.addEventListener('click', () => (this.opened ? this.close() : this.open()));

    // The invite chip: who asks, Accept, Decline.
    this.chip = el('div', 'wf-h-plate wf-c-chip', root);
    this.chip.dataset['testid'] = 'wf-invite';
    this.chip.setAttribute('role', 'alertdialog');
    this.chipText = el('span', 'wf-c-chip-text', this.chip);
    const yes = el('button', 'wf-btn wf-c-yes', this.chip);
    yes.type = 'button';
    yes.textContent = t('warfare.party.accept');
    yes.addEventListener('click', () => social.answer(true));
    const no = el('button', 'wf-btn', this.chip);
    no.type = 'button';
    no.textContent = t('warfare.party.decline');
    no.addEventListener('click', () => social.answer(false));
    this.chip.style.display = 'none';

    // The window.
    this.box = el('div', 'wf-h-plate wf-c-box', root);
    this.box.dataset['testid'] = 'wf-chat';
    const head = el('div', 'wf-c-head', this.box);
    const tabs = el('div', 'wf-c-tabs', head);
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('warfare.chat.title'));
    for (const ch of CHAT_CHANNELS) {
      const b = el('button', `wf-c-tab wf-c-${ch}`, tabs);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.textContent = t(`warfare.chat.ch.${ch}`);
      b.addEventListener('click', () => { this.setChannel(ch); this.open(); });
      this.tabs.set(ch, b);
    }
    const fold = el('button', 'wf-c-fold', head);
    fold.type = 'button';
    fold.setAttribute('aria-label', t('warfare.chat.close'));
    fold.textContent = '×';
    fold.addEventListener('click', () => this.close());
    this.partyLine = el('div', 'wf-c-partyline', this.box);
    this.log = el('div', 'wf-c-log', this.box);
    this.log.setAttribute('role', 'log');
    this.log.setAttribute('aria-live', 'polite');
    const hint = el('button', 'wf-c-hint', this.box);
    hint.type = 'button';
    hint.textContent = t('warfare.chat.hint');
    hint.addEventListener('click', () => this.open());
    const form = el('form', 'wf-c-form', this.box);
    this.input = el('input', 'wf-c-input', form);
    this.input.type = 'text';
    this.input.maxLength = CHAT_MAX;
    this.input.autocomplete = 'off';
    this.input.enterKeyHint = 'send';
    this.input.dataset['testid'] = 'wf-chat-input';
    this.input.setAttribute('aria-label', t('warfare.chat.title'));
    const send = el('button', 'wf-btn wf-c-send', form);
    send.type = 'submit';
    send.textContent = t('warfare.chat.send');
    form.addEventListener('submit', e => { e.preventDefault(); this.send(); });
    // Keys typed here never reach the soldier or the Locker.
    this.input.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'Enter' && !this.input.value.trim()) { e.preventDefault(); this.close(); }
    });
    this.input.addEventListener('keyup', e => e.stopPropagation());
    this.input.addEventListener('focus', () => this.onTyping(true));
    this.input.addEventListener('blur', () => this.onTyping(false));
    // Clicks inside the window are not shots.
    root.addEventListener('pointerdown', e => e.stopPropagation());
    this.setChannel('front');
    this.render();
  }

  get isOpen(): boolean { return this.opened; }

  open(): void {
    if (!this.opened) {
      this.opened = true;
      this.unread = 0;
      this.render();
    }
    this.input.focus();
  }

  close(): void {
    this.opened = false;
    this.input.blur();
    this.render();
  }

  setChannel(ch: ChatChannel): void {
    this.channel = ch;
    for (const [c, b] of this.tabs) {
      b.classList.toggle('on', c === ch);
      b.setAttribute('aria-selected', String(c === ch));
    }
    this.input.placeholder = this.t(`warfare.chat.to.${ch}`);
  }

  private send(): void {
    const text = this.input.value;
    this.input.value = '';
    if (!text.trim()) { this.close(); return; }
    this.social.chat(this.channel, text);
    // Desktop: a sent line closes the box so WASD moves you again at once.
    if (!this.touch) this.close();
  }

  /** Once a frame: redraws only when the chat or party changed. */
  update(): void {
    const s = this.social;
    if (s.version === this.drawn) return;
    this.drawn = s.version;
    const newest = s.lines.length ? s.lines[s.lines.length - 1].n : 0;
    if (!this.opened) this.unread += Math.max(0, newest - this.lastN);
    this.lastN = newest;
    this.render();
  }

  private render(): void {
    const s = this.social;
    const t = this.t;
    this.root.classList.toggle('wf-c-open', this.opened);
    this.badge.textContent = this.unread ? String(Math.min(99, this.unread)) : '';
    this.badge.style.display = this.unread ? '' : 'none';

    const inv = s.pending;
    this.chip.style.display = inv ? '' : 'none';
    if (inv) this.chipText.textContent = t('warfare.party.invited', { name: inv.name });

    const party = s.party();
    this.partyLine.style.display = party ? '' : 'none';
    if (party) this.partyLine.textContent = t('warfare.party.line', { n: party.members.length, k: party.kills, z: party.zombieKills });
    this.tabs.get('party')!.textContent = party ? `${t('warfare.chat.ch.party')} ${party.members.length}` : t('warfare.chat.ch.party');

    const lines = s.lines.slice(this.opened ? -SHOWN : -COLLAPSED_LINES);
    this.log.replaceChildren(...lines.map(l => {
      const row = el('div', `wf-c-line wf-c-${l.ch}${l.party ? ' wf-c-party' : ''}`);
      if (l.ch !== 'sys') {
        el('span', 'wf-c-chan', row).textContent = `[${t(`warfare.chat.short.${l.ch}`)}] `;
        el('b', 'wf-c-name', row).textContent = `${l.name}: `;
      }
      row.append(l.text);
      return row;
    }));
    this.log.scrollTop = this.log.scrollHeight;
  }
}

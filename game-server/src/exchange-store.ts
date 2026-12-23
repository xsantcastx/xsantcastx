/**
 * The Broker's book (sim/exchange.ts), one for every front of this server, kept between visits beside the soldiers.
 *
 * A deal changes two things: a soldier and the book. Written one after the other, a crash in between would leave a gun
 * in both or in neither. So the book's file also carries every soldier whose deal is not yet in their own file: it is
 * written first and in one piece, then the soldier, then the book again without them. A server that starts and finds
 * soldiers in it finishes that work before anybody can play.
 */
import { createExchange, EXCHANGE, type Exchange } from '../../src/app/warfare/sim/exchange';
import type { SoldierStore, SoldierVault } from './soldier-store';

/** Its name in the soldiers' store; theirs all begin with a p. */
const BOOK = 'exchange';
const VERSION = 1;
const RETRY_MS = 5000;

interface Owed { name: string; json: string }
interface BookFile { v: number; book: Pick<Exchange, 'next' | 'offers' | 'box' | 'sales' | 'purse'>; owed: Record<string, Owed> }

export class ExchangeKeeper {
  readonly book = createExchange(Math.floor(Math.random() * 2 ** 31), true);
  /** Soldiers with a deal that is not in their own file yet, newest state. */
  private readonly owed = new Map<string, Owed>();
  private savedRev = 0;
  private running: Promise<void> | null = null;
  private retry: NodeJS.Timeout | null = null;

  constructor(private readonly store: SoldierStore, private readonly vault: SoldierVault) {}

  /** Before the first player: read the book, and finish what a crash interrupted. */
  async open(): Promise<void> {
    const raw = await this.store.load(BOOK) as BookFile | null;
    if (!raw) return;
    if (raw.v !== VERSION || !raw.book || !Array.isArray(raw.book.offers) || !Array.isArray(raw.book.box)) {
      // Never written over: whoever looks into it finds the old one beside the new.
      console.error('[warfare] the Exchange book could not be read');
      await this.store.save(`${BOOK}-unreadable`, 'The Exchange', JSON.stringify(raw));
      return;
    }
    for (const [id, s] of Object.entries(raw.owed ?? {})) await this.vault.save(id, s.name, s.json);
    const { next, offers, box, sales, purse } = raw.book;
    Object.assign(this.book, { next, offers, box, sales: sales ?? [], purse: Math.min(EXCHANGE.bots.most, purse || 0) });
  }

  /** A deal: this soldier and the book as they are now, together. */
  deal(id: string, name: string, json: string): void {
    this.owed.set(id, { name, json });
    void this.run();
  }

  /** An everyday save. True when it was taken here, because a deal of theirs is still on its way to the disk. */
  takes(id: string, name: string, json: string): boolean {
    if (!this.owed.has(id)) return false;
    this.owed.set(id, { name, json });
    return true;
  }

  /** Their newest state, when it is not in their own file yet. */
  waiting(id: string): unknown {
    const s = this.owed.get(id);
    return s ? JSON.parse(s.json) : null;
  }

  /** Write whatever changed. Resolves when the disk has it, or when it could not be written (it tries again by itself). */
  run(): Promise<void> {
    if (this.savedRev === this.book.rev && !this.owed.size) return this.running ?? Promise.resolve();
    return this.running ??= this.write().catch(err => {
      console.error('[warfare] the Exchange could not be saved, will retry', err);
      this.retry ??= setTimeout(() => { this.retry = null; void this.run(); }, RETRY_MS).unref();
    }).finally(() => { this.running = null; });
  }

  private async write(): Promise<void> {
    while (this.owed.size || this.savedRev !== this.book.rev) {
      const batch = new Map(this.owed);
      await this.put();
      if (!batch.size) continue;
      for (const [id, s] of batch) {
        await this.vault.save(id, s.name, s.json);
        if (this.vault.has(id)) throw new Error('a soldier with a deal could not be saved');
        // Theirs again, unless something newer came in meanwhile (that goes round once more).
        if (this.owed.get(id) === s) this.owed.delete(id);
      }
      await this.put();
    }
  }

  /** The book and everyone owed, as they are at this moment. */
  private async put(): Promise<void> {
    const { next, offers, box, sales, purse, rev } = this.book;
    const file: BookFile = { v: VERSION, book: { next, offers, box, sales, purse }, owed: Object.fromEntries(this.owed) };
    await this.store.save(BOOK, 'The Exchange', JSON.stringify(file));
    this.savedRev = rev;
  }
}

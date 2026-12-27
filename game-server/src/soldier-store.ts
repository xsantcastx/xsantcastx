/**
 * Where a player's soldier is kept between visits (sim/save.ts says what is in one). A player is known by a secret their
 * device made up; only its hash is ever stored or shown to others, so nobody can come back as somebody else.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { TOKEN } from '../../src/app/warfare/sim/protocol';

export interface SoldierStore {
  /** The saved soldier (parsed JSON), or null for somebody new. Throws when the store cannot answer: that is not "new". */
  load(id: string): Promise<unknown>;
  save(id: string, name: string, json: string): Promise<void>;
}

/** The public id for a device's secret, or null when it is not one (they play unsaved). */
export function soldierId(token: unknown): string | null {
  return typeof token === 'string' && TOKEN.test(token) ? `p${createHash('sha256').update(token).digest('hex').slice(0, 24)}` : null;
}

/** The code in a player's invite link on a given day (UTC). It says nothing about the secret, and yesterday's still opens. */
export function partyCode(token: string, day: number): string {
  return createHash('sha256').update(`party:${day}:${token}`).digest('hex').slice(0, 20);
}

export class MemorySoldiers implements SoldierStore {
  readonly saves = new Map<string, string>();
  async load(id: string): Promise<unknown> { const s = this.saves.get(id); return s ? JSON.parse(s) : null; }
  async save(id: string, _name: string, json: string): Promise<void> { this.saves.set(id, json); }
}

/** One file per soldier (a machine with a disk, or your own computer). */
export class FileSoldiers implements SoldierStore {
  constructor(private readonly dir: string) {}
  async load(id: string): Promise<unknown> {
    try { return JSON.parse(await readFile(join(this.dir, `${id}.json`), 'utf8')); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }
  async save(id: string, _name: string, json: string): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file = join(this.dir, `${id}.json`);
    await writeFile(`${file}.new`, json, 'utf8');
    await rename(`${file}.new`, file); // never half a soldier
  }
}

/**
 * Writes one soldier at a time per player, newest last, and keeps what could not be written until it can be. A player
 * who comes back before the write lands gets the newer soldier from here, never the older one from the store.
 */
const RETRY_MS = 5000;
export class SoldierVault {
  private readonly waiting = new Map<string, { name: string; json: string }>();
  private readonly writing = new Map<string, Promise<void>>();
  /** How many saves each has had here. */
  private readonly saves = new Map<string, number>();
  private retry: NodeJS.Timeout | null = null;
  constructor(readonly store: SoldierStore) {}

  async load(id: string): Promise<unknown> {
    for (;;) {
      const w = this.waiting.get(id), n = this.saves.get(id);
      if (w) return JSON.parse(w.json);
      const raw = await this.store.load(id);
      if (this.saves.get(id) === n) return raw; // saved while we read: what we have may be the older one
    }
  }

  /** Something of theirs is still not written. */
  has(id: string): boolean { return this.waiting.has(id); }

  save(id: string, name: string, json: string): Promise<void> {
    this.waiting.set(id, { name, json });
    this.saves.set(id, (this.saves.get(id) ?? 0) + 1);
    let run = this.writing.get(id);
    if (!run) this.writing.set(id, run = this.write(id).finally(() => this.writing.delete(id)));
    return run;
  }

  private async write(id: string): Promise<void> {
    for (let next = this.waiting.get(id); next; next = this.waiting.get(id)) {
      try { await this.store.save(id, next.name, next.json); } catch (err) {
        console.error('[warfare] a soldier could not be saved, will retry', err);
        this.retry ??= setTimeout(() => { this.retry = null; void this.flush(); }, RETRY_MS).unref();
        return;
      }
      if (this.waiting.get(id) === next) this.waiting.delete(id);
    }
  }

  /** Try again everything that is still waiting. */
  async flush(): Promise<void> {
    await Promise.all([...this.waiting].map(([id, s]) => this.save(id, s.name, s.json)));
  }
}

/**
 * Where a front's ledger rows go. The room drains `world.ledger` every few seconds and hands the rows
 * to a sink. Rows are never dropped: a failed write keeps them and retries on the next flush.
 *
 * Today: JSON lines on disk (one file per region, front and UTC day). Later: a Firestore sink written
 * only by the server (service account; clients never write ledger rows).
 */
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { LedgerEntry } from '../../src/app/warfare/sim/ledger';

export interface LedgerBatchMeta {
  /** Room id of the front. */
  front: string;
  /** Deployment region, e.g. "eu" or "us". */
  region: string;
}

/** A stored row: the sim's row plus where it came from. */
export type StoredLedgerRow = LedgerEntry & LedgerBatchMeta;

export interface LedgerSink {
  /** Persist a batch. Throw (or reject) to have the batch retried on the next flush. */
  write(rows: readonly LedgerEntry[], meta: LedgerBatchMeta): Promise<void>;
  close?(): Promise<void>;
}

/** Appends one JSON object per line to `<dir>/ledger-<region>-<front>-<YYYY-MM-DD>.jsonl`. */
export class JsonlFileSink implements LedgerSink {
  private ready: Promise<unknown> | null = null;
  constructor(private readonly dir: string) {}

  async write(rows: readonly LedgerEntry[], meta: LedgerBatchMeta): Promise<void> {
    if (!rows.length) return;
    this.ready ??= mkdir(this.dir, { recursive: true });
    await this.ready;
    const day = new Date().toISOString().slice(0, 10);
    const file = join(this.dir, `ledger-${safe(meta.region)}-${safe(meta.front)}-${day}.jsonl`);
    const text = rows.map(r => JSON.stringify({ ...r, front: meta.front, region: meta.region })).join('\n') + '\n';
    await appendFile(file, text, 'utf8');
  }
}

/** Keeps rows in memory (tests, local runs). */
export class MemorySink implements LedgerSink {
  readonly rows: StoredLedgerRow[] = [];
  async write(rows: readonly LedgerEntry[], meta: LedgerBatchMeta): Promise<void> {
    for (const r of rows) this.rows.push({ ...r, ...meta });
  }
}

const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');

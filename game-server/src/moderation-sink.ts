/**
 * Where chat words and player reports go. Kept apart from the ledger on purpose: the ledger holds a
 * chat row's channel and length only (sim/chat.ts), this log holds the words, for moderators only.
 *
 * Today: JSON lines on disk, `chat-<region>-<front>-<day>.jsonl` and `reports-<region>-<day>.jsonl`.
 * Writes never throw into the room: a failed write is logged to the console and dropped.
 */
import { appendFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatChannel } from '../../src/app/warfare/sim/chat';

export interface ChatLogRow {
  /** Wall clock, ms. */
  at: number;
  front: string;
  region: string;
  from: string;
  name: string;
  ch: ChatChannel;
  /** The cleaned line before masking (what was actually typed). */
  text: string;
  /** True when the swear mask changed it. */
  masked: boolean;
}

export interface ReportRow {
  at: number;
  front: string;
  region: string;
  reporter: string;
  reporterName: string;
  target: string;
  targetName: string;
  /** The reported soldier's last few lines on this front, for context. */
  recent: string[];
}

export interface ModerationSink {
  chat(row: ChatLogRow): Promise<void>;
  report(row: ReportRow): Promise<void>;
}

export class JsonlModerationSink implements ModerationSink {
  private ready: Promise<unknown> | null = null;
  constructor(private readonly dir: string) {}

  private async append(file: string, row: object): Promise<void> {
    this.ready ??= mkdir(this.dir, { recursive: true });
    await this.ready;
    await appendFile(join(this.dir, file), JSON.stringify(row) + '\n', 'utf8');
  }

  chat(row: ChatLogRow): Promise<void> {
    return this.append(`chat-${safe(row.region)}-${safe(row.front)}-${day()}.jsonl`, row);
  }

  report(row: ReportRow): Promise<void> {
    return this.append(`reports-${safe(row.region)}-${day()}.jsonl`, row);
  }
}

/** Keeps rows in memory (tests, local runs). */
export class MemoryModerationSink implements ModerationSink {
  readonly lines: ChatLogRow[] = [];
  readonly reports: ReportRow[] = [];
  async chat(row: ChatLogRow): Promise<void> { this.lines.push(row); }
  async report(row: ReportRow): Promise<void> { this.reports.push(row); }
}

const day = () => new Date().toISOString().slice(0, 10);
const safe = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');

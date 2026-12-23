/**
 * The database when the server runs on Google Cloud: Firestore over plain HTTPS, signed in as the machine's own service
 * account (as scripts/social-identity.mjs does for the Eclipse Realms room), so there is no key to keep and no library to
 * ship. Cloud Run wipes the disk each time it sleeps; everything that must last goes through here.
 *
 * Players can neither read nor write these collections: firestore.rules denies whatever it does not name.
 *   warfare-soldiers/{id}   one soldier (sim/save.ts), as JSON text
 *   warfare-ledger/{auto}   a batch of war ledger rows, zipped JSON
 *   warfare-moderation/{auto}  a chat line or a player report, for moderators
 */
import { gzipSync } from 'node:zlib';
import type { LedgerEntry } from '../../src/app/warfare/sim/ledger';
import type { LedgerBatchMeta, LedgerSink } from './ledger-sink';
import type { ChatLogRow, ModerationSink, ReportRow } from './moderation-sink';
import type { SoldierStore } from './soldier-store';

const TOKEN_URL = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';
/** Shutting down leaves about ten seconds: a call that hangs must not eat them all. */
const TIMEOUT_MS = 6000;
/** A document holds 1 MiB; zipped rows are cut well below it. */
const ROWS_PER_DOC = 20_000;

type Value = { stringValue: string } | { integerValue: string } | { bytesValue: string } | { timestampValue: string } | { booleanValue: boolean };
type Fields = Record<string, Value>;
const str = (v: string): Value => ({ stringValue: v });
const int = (v: number): Value => ({ integerValue: String(Math.round(v)) });
const time = (ms: number): Value => ({ timestampValue: new Date(ms).toISOString() });

export class Firestore {
  private readonly api: string;
  private bearer = '';
  private bearerUntil = 0;

  constructor(project: string, private readonly get: typeof fetch = fetch, base = 'https://firestore.googleapis.com') {
    this.api = `${base}/v1/projects/${project}/databases/(default)/documents`;
  }

  private async token(): Promise<string> {
    if (Date.now() < this.bearerUntil) return this.bearer;
    const res = await this.get(TOKEN_URL, { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) throw new Error(`no service-account token (${res.status})`);
    const body = await res.json() as { access_token: string; expires_in?: number };
    this.bearer = body.access_token;
    this.bearerUntil = Date.now() + Math.max(30, (body.expires_in ?? 300) - 60) * 1000;
    return this.bearer;
  }

  private async call(method: string, path: string, fields?: Fields): Promise<{ fields?: Fields } | null> {
    const res = await this.get(`${this.api}/${path}`, {
      method, headers: { Authorization: `Bearer ${await this.token()}`, 'Content-Type': 'application/json' },
      ...(fields ? { body: JSON.stringify({ fields }) } : {}), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404 && method === 'GET') return null;
    if (!res.ok) throw new Error(`firestore ${method} ${res.status}`);
    return await res.json() as { fields?: Fields };
  }

  read(path: string): Promise<{ fields?: Fields } | null> { return this.call('GET', path); }
  /** Create or replace one document. */
  put(path: string, fields: Fields): Promise<unknown> { return this.call('PATCH', path, fields); }
  /** A new document with an id of its own. */
  add(collection: string, fields: Fields): Promise<unknown> { return this.call('POST', collection, fields); }
}

export class FirestoreSoldiers implements SoldierStore {
  constructor(private readonly db: Firestore) {}
  async load(id: string): Promise<unknown> {
    const save = (await this.db.read(`warfare-soldiers/${id}`))?.fields?.['save'];
    return save && 'stringValue' in save ? JSON.parse(save.stringValue) : null;
  }
  async save(id: string, name: string, json: string): Promise<void> {
    await this.db.put(`warfare-soldiers/${id}`, { name: str(name), save: str(json), at: time(Date.now()) });
  }
}

export class FirestoreLedger implements LedgerSink {
  constructor(private readonly db: Firestore) {}
  async write(rows: readonly LedgerEntry[], meta: LedgerBatchMeta): Promise<void> {
    for (let i = 0; i < rows.length; i += ROWS_PER_DOC) {
      const part = rows.slice(i, i + ROWS_PER_DOC);
      // Named by front and row, so a batch sent twice after a lost answer is still kept once.
      await this.db.put(`warfare-ledger/${meta.front}-${part[0].seq}`, {
        front: str(meta.front), region: str(meta.region), at: time(Date.now()), from: int(part[0].seq), to: int(part[part.length - 1].seq),
        rows: { bytesValue: gzipSync(JSON.stringify(part)).toString('base64') },
      });
    }
  }
}

export class FirestoreModeration implements ModerationSink {
  constructor(private readonly db: Firestore) {}
  private async add(kind: string, row: { at: number }): Promise<void> {
    await this.db.add('warfare-moderation', { kind: str(kind), at: time(row.at), row: str(JSON.stringify(row)) });
  }
  chat(row: ChatLogRow): Promise<void> { return this.add('chat', row); }
  report(row: ReportRow): Promise<void> { return this.add('report', row); }
}

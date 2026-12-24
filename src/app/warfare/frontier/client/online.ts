/**
 * online.ts — real players in the Frontier: puts a copy of your base in the site's database (only after you press
 * "Put my base online" and sign in), fetches a few other players' copies, and carries the news of who raided whom.
 *
 * There is no server and nobody waits for anybody: you fight a copy, in your own browser, and what you own is never
 * changed by somebody else. Whatever goes wrong here goes quiet; the game with its bots is the same without it.
 *
 * Free on purpose: one question for twelve rows in half an hour, one write in ten minutes and only when the base changed.
 */
import type { FirestoreHandle, LazyFirestoreService } from '../../../shared/lazy-firestore.service';
import { fakeCloudUid, firebaseApp, isIosStandalone, isPopupUnavailable, isUserCancelled } from '../../../shared/cloud-save/cloud-save.service';
import { whenAppCheckReady } from '../../../app-check.bootstrap';
import { type BaseCopy, readCopy } from '../sim/copy';
import type { Visitor } from '../sim/frontier';

const ON = 'xw.frontier.online', LIST = 'xw.frontier.players', BASES = 'frontier-bases';
const ASK_EVERY = 30 * 60_000, SHARE_EVERY = 10 * 60_000, ROWS = 12;

export type Sign = 'on' | 'closed' | 'failed';
/** Somebody raided your copy. */
export interface Visit { id: string; won: boolean }
/** Players' base ids carry a mark, so no id can ever be a bot's or your own. */
export const playerId = (uid: string): string => `p:${uid}`;
const uidOf = (id: string): string => id.slice(2);

const get = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null): void => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage is off */ } };

export class Online {
  /** Your own id, once we know who is signed in. */
  me: string | null = null;
  /** The database answered: without that nobody is asked to sign in for nothing. */
  open = false;
  private popupFailed = false;
  private sent = '';
  private sentAt = 0;
  private auth?: Promise<typeof import('@angular/fire/auth')>;
  constructor(private readonly store: LazyFirestoreService) {}

  /** You asked for it once; it stays so in this browser until you take the base down. */
  get wanted(): boolean { return !!get(ON); }
  private sdk() {
    const fake = fakeCloudUid();
    return (this.auth ??= fake ? import('../../../shared/cloud-save/fake-cloud').then(m => m.fakeAuthModule(fake) as typeof import('@angular/fire/auth')) : import('@angular/fire/auth'));
  }
  private async db(): Promise<FirestoreHandle> {
    if (fakeCloudUid()) return (await import('../../../shared/cloud-save/fake-cloud')).fakeFirestore() as unknown as FirestoreHandle;
    await whenAppCheckReady();
    const h = await this.store.get();
    if (!h) throw new Error('no database');
    return h;
  }

  /** Coming back to the page: are you still signed in? Loads nothing for whoever never asked to be online. */
  async resume(): Promise<boolean> {
    if (!this.wanted) return false;
    try {
      const m = await this.sdk(), auth = m.getAuth(firebaseApp());
      if (get(ON) === 'going') await m.getRedirectResult(auth);
      const user = await new Promise<{ uid: string } | null>(done => { const stop = m.onAuthStateChanged(auth, u => { setTimeout(() => stop()); done(u); }, () => done(null)); });
      this.me = user?.uid ?? null;
      put(ON, user ? 'on' : null);
    } catch { this.me = null; }
    return !!this.me;
  }

  /** Google sign-in: a small window, or the whole page where small windows do not work. */
  async signIn(): Promise<Sign> {
    try {
      const m = await this.sdk(), auth = m.getAuth(firebaseApp()), google = new m.GoogleAuthProvider();
      let user: { uid: string } | null = auth.currentUser;
      if (!user) {
        google.setCustomParameters({ prompt: 'select_account' });
        let page = this.popupFailed || isIosStandalone();
        if (!page) {
          try { user = (await m.signInWithPopup(auth, google)).user; } catch (err) {
            if (!isPopupUnavailable(err)) throw err;
            page = true;
          }
        }
        if (page) { put(ON, 'going'); await m.signInWithRedirect(auth, google); return 'closed'; }
      }
      this.me = user!.uid;
      put(ON, 'on');
      return 'on';
    } catch (err) {
      if (get(ON) === 'going') put(ON, null);
      if (isUserCancelled(err)) { this.popupFailed = true; return 'closed'; }
      console.warn('[frontier] sign-in failed', err);
      return 'failed';
    }
  }

  /** Put your base where others find it. Says whether it is there. */
  async share(copy: BaseCopy, wins: number, now = false): Promise<boolean> {
    if (!this.me) return false;
    const text = JSON.stringify(copy);
    if (text === this.sent || (!now && Date.now() - this.sentAt < SHARE_EVERY)) return true;
    this.sentAt = Date.now();
    try {
      const { db, api } = await this.db();
      await api.setDoc(api.doc(db, BASES, this.me), { ...copy, wins: Math.min(100_000, wins), updated: api.serverTimestamp() });
      this.sent = text;
      return true;
    } catch { return false; } // most often: another device of yours shared it a moment ago
  }
  /** Off the map: the copy is deleted, your base stays. */
  async takeDown(): Promise<boolean> {
    if (!this.me) return false;
    try { const { db, api } = await this.db(); await api.deleteDoc(api.doc(db, BASES, this.me)); } catch { return false; }
    this.leave();
    return true;
  }
  /** This browser stops sharing; a copy another device of yours put there stays. */
  leave(): void {
    put(ON, null);
    this.me = null;
    this.sent = '';
    this.sentAt = 0;
  }

  /** Other players' bases, the ones closest to your own strength first. */
  async players(): Promise<Visitor[]> {
    const kept = this.kept();
    if (kept) { this.open = true; return kept; }
    try {
      const { db, api } = await this.db();
      const rows = await api.getDocs(api.query(api.collection(db, BASES), api.orderBy('updated', 'desc'), api.limit(ROWS)));
      const list: Visitor[] = rows.docs.flatMap(d => this.read(d.id, d.data()));
      this.open = true;
      put(LIST, JSON.stringify({ at: Date.now(), list }));
      return list.filter(v => v.id !== playerId(this.me ?? ''));
    } catch { return []; }
  }
  private kept(): Visitor[] | null {
    try {
      const k = JSON.parse(get(LIST) ?? 'null') as { at: number; list: Visitor[] } | null;
      if (!k || !Array.isArray(k.list) || !(Date.now() - k.at < ASK_EVERY)) return null;
      return k.list.flatMap(v => this.read(uidOf(v.id), v.copy)).filter(v => v.id !== playerId(this.me ?? ''));
    } catch { return null; }
  }
  private read(uid: string, d: unknown): Visitor[] {
    if (!readCopy(d)) return [];
    const { side, b, m, u } = d as BaseCopy;
    return [{ id: playerId(uid), copy: { side, b, m, u } }];
  }

  /** Tell them how your raid on their copy went. */
  async report(id: string, won: boolean): Promise<void> {
    if (!this.me) return;
    try { const { db, api } = await this.db(); await api.setDoc(api.doc(db, BASES, uidOf(id), 'raids', this.me), { won, at: api.serverTimestamp() }); } catch { /* told them moments ago, or they left */ }
  }
  /** Who raided your copy since last time, and the bases of the first two, so you can go after them. */
  async visits(): Promise<{ visits: Visit[]; bases: Visitor[] }> {
    const none = { visits: [], bases: [] };
    if (!this.me) return none;
    try {
      const { db, api } = await this.db();
      const rows = await api.getDocs(api.query(api.collection(db, BASES, this.me, 'raids'), api.orderBy('at', 'desc'), api.limit(10)));
      const visits = rows.docs.map(d => ({ id: playerId(d.id), won: d.data()['won'] === true }));
      if (!visits.length) return none;
      const gone = api.writeBatch(db);
      for (const v of visits) gone.delete(api.doc(db, BASES, this.me, 'raids', uidOf(v.id)));
      await gone.commit();
      const theirs = await Promise.all(visits.slice(0, 2).map(v => api.getDoc(api.doc(db, BASES, uidOf(v.id)))));
      return { visits, bases: theirs.flatMap(d => (d.exists() ? this.read(d.id, d.data()) : [])) };
    } catch { return none; }
  }
}

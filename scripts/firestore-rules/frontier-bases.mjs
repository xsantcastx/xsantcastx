/**
 * frontier-bases.mjs — tries to break the database rules for the Frontier's shared bases, against the local Firestore
 * emulator (needs Java). Not in CI: the emulator is a large download. Run it whenever `frontier-bases` changes:
 *
 *   mkdir /tmp/fb && cd /tmp/fb && npm init -y && npm i firebase-tools @firebase/rules-unit-testing firebase
 *   cd <repo> && RULES_KIT=/tmp/fb /tmp/fb/node_modules/.bin/firebase emulators:exec --only firestore --project demo-frontier \
 *     "node scripts/firestore-rules/frontier-bases.mjs"
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const kit = createRequire(`${process.env.RULES_KIT ?? process.cwd()}/package.json`);
const { initializeTestEnvironment, assertFails, assertSucceeds } = kit('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, Timestamp } = kit('firebase/firestore');

const env = await initializeTestEnvironment({ projectId: 'demo-frontier', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
const ann = env.authenticatedContext('ann').firestore(), bob = env.authenticatedContext('bob').firestore(), guest = env.unauthenticatedContext().firestore();
const good = () => ({ side: 'hive', b: 'H2G0a1Mff3', m: '012300000000', u: 'c10', wins: 4, updated: serverTimestamp() });
const base = (db, id) => doc(db, 'frontier-bases', id), raid = (db, id, by) => doc(db, 'frontier-bases', id, 'raids', by);
const asAdmin = fn => env.withSecurityRulesDisabled(c => fn(c.firestore()));
const ago = min => Timestamp.fromMillis(Date.now() - min * 60_000);
let n = 0;
const yes = async (what, p) => { await assertSucceeds(p).catch(e => { throw new Error(`should work: ${what}: ${e.message}`); }); n++; };
const no = async (what, p) => { await assertFails(p).catch(e => { throw new Error(`should be refused: ${what}: ${e.message}`); }); n++; };

await env.clearFirestore();
await no('a guest shares a base', setDoc(base(guest, 'ann'), good()));
await no("somebody else's row", setDoc(base(bob, 'ann'), good()));
for (const [what, change] of Object.entries({
  'an extra field': { name: 'Ann' }, 'an unknown side': { side: 'cats' }, 'no heart': { b: 'G0a1' }, 'an unknown job': { b: 'H1X001' }, 'level 9': { b: 'H9' },
  'a base without end': { b: 'H1' + 'G001'.repeat(61) }, 'powers of 9': { m: '900000000000' }, 'too few powers': { m: '000' }, 'words for an army': { u: 'zz!' },
  'a list for a string': { b: ['H1'] }, 'wins below zero': { wins: -1 }, 'wins as text': { wins: '4' }, 'a time of its own': { updated: ago(-9999) },
})) await no(what, setDoc(base(ann, 'ann'), { ...good(), ...change }));
const { wins: _, ...short } = good();
await no('a missing field', setDoc(base(ann, 'ann'), short));
await yes('Ann shares her base', setDoc(base(ann, 'ann'), good()));
await yes('the longest base', setDoc(base(bob, 'bob'), { ...good(), b: 'H1' + 'G001'.repeat(60) }));
await no('again within five minutes', setDoc(base(ann, 'ann'), good()));
await asAdmin(db => setDoc(base(db, 'ann'), { ...good(), updated: ago(6) }));
await yes('again after five minutes', setDoc(base(ann, 'ann'), good()));

await yes('anybody reads one', getDoc(base(guest, 'ann')));
await yes('twelve newest', getDocs(query(collection(guest, 'frontier-bases'), orderBy('updated', 'desc'), limit(12))));
await no('thirteen', getDocs(query(collection(guest, 'frontier-bases'), limit(13))));
await no('all of them', getDocs(collection(ann, 'frontier-bases')));

const won = () => ({ won: true, at: serverTimestamp() });
await no('a guest reports a raid', setDoc(raid(guest, 'ann', 'bob'), won()));
await no('a report in another name', setDoc(raid(bob, 'ann', 'cat'), won()));
await no('a raid on yourself', setDoc(raid(ann, 'ann', 'ann'), won()));
await no('a raid on nobody', setDoc(raid(bob, 'ghost', 'bob'), won()));
await no('a message in a report', setDoc(raid(bob, 'ann', 'bob'), { ...won(), text: 'hello' }));
await yes('Bob reports his raid', setDoc(raid(bob, 'ann', 'bob'), won()));
await no('and again at once', setDoc(raid(bob, 'ann', 'bob'), won()));
await asAdmin(db => setDoc(raid(db, 'ann', 'bob'), { won: false, at: ago(11) }));
await yes('and again after ten minutes', setDoc(raid(bob, 'ann', 'bob'), won()));
await no("Bob reads Ann's news", getDocs(collection(bob, 'frontier-bases', 'ann', 'raids')));
await no("Bob deletes Ann's news", deleteDoc(raid(bob, 'ann', 'bob')));
await yes('Ann reads her news', getDocs(query(collection(ann, 'frontier-bases', 'ann', 'raids'), orderBy('at', 'desc'), limit(10))));
await yes('Ann deletes it', deleteDoc(raid(ann, 'ann', 'bob')));

await asAdmin(db => setDoc(doc(db, 'users/bob/meta/ban'), { banned: true }));
await asAdmin(db => setDoc(base(db, 'bob'), { ...good(), updated: ago(60) }));
await no('a banned player shares', setDoc(base(bob, 'bob'), good()));
await no('a banned player reports', setDoc(raid(bob, 'ann', 'bob'), won()));
await no("Bob takes Ann's base down", deleteDoc(base(bob, 'ann')));
await yes('Ann takes hers down', deleteDoc(base(ann, 'ann')));
await no("the player's saves stay closed", getDoc(doc(bob, 'users/ann/progress/state')));
await env.cleanup();
console.log(`${n} checks passed`);

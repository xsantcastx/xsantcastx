// Ranking online (opcional). Solo se carga cuando alguien abre el ranking o ya
// entró antes con su cuenta: la app sigue funcionando sin internet y sin cuenta.
// Usa el proyecto Firebase de xsantcastx.com (Auth con Google + Firestore).
// fb.js es el SDK de Firebase 12.17.1 empaquetado (esbuild), servido desde el propio sitio.
const CFG = {
  apiKey: "AIzaSyAABzajHVAd6NbLjMGk4IIVA9pB1T-P7To",
  authDomain: "xsantcastx.com",
  projectId: "xsantcastx-1694b",
  storageBucket: "xsantcastx-1694b.firebasestorage.app",
  messagingSenderId: "773269119730",
  appId: "1:773269119730:web:35913c4cc6a67af3cba66b",
};
const RECAPTCHA_SITE_KEY = "6LdhENwrAAAAAO8AhNPQN3XiMAWZ9WGaqYY4fCof";
const COL = "carnet-ranking";

let fb = null; // {auth, db, A (auth module), F (firestore module)}
async function init() {
  if (fb) return fb;
  const M = await import("./fb.js");
  const A = M, F = M;
  const app = M.getApps().find(a => a.name === "carnet") || M.initializeApp(CFG, "carnet");
  const emu = location.hostname === "localhost" && new URLSearchParams(location.search).has("emu");
  if (!emu) {
    try {
      M.initializeAppCheck(app, { provider: new M.ReCaptchaV3Provider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
    } catch (e) { /* ya iniciado */ }
  }
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  if (emu) { // solo para pruebas locales con los emuladores de Firebase
    A.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    F.connectFirestoreEmulator(db, "127.0.0.1", 8089);
  }
  await auth.authStateReady();
  fb = { auth, db, A, F };
  return fb;
}

// Semana ISO, p. ej. "2026-W51". Así todos comparten el mismo ranking semanal.
export function weekId(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

export async function user() { const { auth } = await init(); return auth.currentUser; }

export async function signIn() {
  const { auth, A } = await init();
  if (location.hostname === "localhost" && new URLSearchParams(location.search).has("emu")) {
    await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(JSON.stringify({ sub: "test-" + Math.random().toString(36).slice(2, 8), email: "t@example.com" })));
  } else {
    const p = new A.GoogleAuthProvider();
    p.setCustomParameters({ prompt: "select_account" });
    await A.signInWithPopup(auth, p);
  }
  localStorage.setItem("dgtB_online", "1");
  return auth.currentUser;
}

export async function signOut() {
  const { auth, A } = await init();
  await A.signOut(auth);
  localStorage.removeItem("dgtB_online");
}

export async function myEntry() {
  const { auth, db, F } = await init();
  if (!auth.currentUser) return null;
  const s = await F.getDoc(F.doc(db, COL, auth.currentUser.uid));
  return s.exists() ? s.data() : null;
}

// score = {alias, xp, level, best, weekXp}
export async function publish(score) {
  const { auth, db, F } = await init();
  const u = auth.currentUser;
  if (!u || !score.alias) return false;
  await F.setDoc(F.doc(db, COL, u.uid), {
    alias: score.alias,
    xp: Math.floor(score.xp),
    level: Math.floor(score.level),
    best: Math.floor(score.best),
    weekId: weekId(),
    weekXp: Math.floor(score.weekXp),
    updated: F.serverTimestamp(),
  });
  return true;
}

export async function deleteMe() {
  const { auth, db, F } = await init();
  if (!auth.currentUser) return;
  await F.deleteDoc(F.doc(db, COL, auth.currentUser.uid));
}

export async function top(kind) {
  const { db, F } = await init();
  const c = F.collection(db, COL);
  const q = kind === "week"
    ? F.query(c, F.where("weekId", "==", weekId()), F.orderBy("weekXp", "desc"), F.limit(50))
    : F.query(c, F.orderBy("xp", "desc"), F.limit(50));
  const s = await F.getDocs(q);
  return s.docs.map(d => ({ id: d.id, ...d.data() }));
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "../app/store";
import { useStrings } from "../i18n";
import { Aleta, Shield, TIERS } from "../art/Art";
import { SMALL_TABLE, TIER_XP, nextTier, pendingResult, rankAll, rankWeek, tierFor, weekEnd, weekStart } from "../engine/league";
import { currentUser, deleteMyRanking, fetchTop, lastSignInError, publishNow, readLocal, signIn, signOut, syncNow, validAlias, type Result } from "../app/online";
import type { RankRow } from "../engine/league";
import "./League.css";

const S = {
  es: {
    title: "Liga semanal", week: "Semana del {a} al {b}", left: "Quedan {d} días y {h} horas.", leftH: "Quedan {h} horas.",
    ladder: "Ligas, de la más baja a la más alta", tierNow: "Tu liga", xpTotal: "{n} XP en total", toNext: "{n} XP para {t}", top: "Estás en la liga más alta.",
    from: "desde {n} XP", rank: "Clasificación", weekTab: "Esta semana", allTab: "Histórico", tabs: "Tipo de clasificación",
    pos: "Puesto", you: "(tú)", xp: "XP",
    inTitle: "Entra con Google para competir con jugadores reales",
    inText: "Tu clasificación es pública con el apodo que elijas. No guardamos tu nombre ni tu correo.", inBtn: "Entrar con Google", signing: "Entrando...",
    aliasTitle: "Elige tu apodo", aliasHelp: "Entre 3 y 20 caracteres: letras, números, espacios, punto, guion y guion bajo.",
    aliasBad: "Apodo no válido. Usa entre 3 y 20 letras, números, espacios, punto, guion o guion bajo.", aliasSave: "Guardar y entrar en la clasificación", alias: "Tu apodo",
    loading: "Cargando la clasificación...", empty: "Todavía no hay nadie en esta clasificación.",
    offline: "Sin conexión. La clasificación necesita internet; el resto de la app funciona igual.",
    timeout: "La clasificación tarda demasiado en responder.", error: "No se ha podido cargar la clasificación.", retry: "Reintentar", cancelled: "Has cerrado la ventana de Google sin entrar.", signFail: "No se ha podido entrar con Google. Prueba otra vez. ({c})",
    small: "Esta semana sois {n} jugadores. Invita a alguien que se esté sacando el carnet.", one: "Esta semana solo estás tú. Invita a alguien que se esté sacando el carnet.",
    share: "Invitar", shareText: "Estoy practicando el teórico de la DGT con Teórico DGT. Compite conmigo:", shared: "Enlace copiado.",
    outside: "Fuera del top 50", yourPos: "Tu puesto: {p}", notIn: "Aún no apareces en esta clasificación.",
    more: "Ajustes de la clasificación", change: "Cambiar apodo", save: "Guardar", cancel: "Cancelar", out: "Salir de la cuenta",
    del: "Borrar mis datos del ranking", delSure: "Se borra tu apodo y tu XP de la clasificación pública. Tu progreso en este dispositivo no cambia.", delYes: "Sí, borrar", delDone: "Tus datos del ranking se han borrado.",
    today: "Ir al paso de hoy",
  },
  en: {
    title: "Weekly league", week: "Week of {a} to {b}", left: "{d} days and {h} hours left.", leftH: "{h} hours left.",
    ladder: "Leagues, lowest to highest", tierNow: "Your league", xpTotal: "{n} XP in total", toNext: "{n} XP to {t}", top: "You are in the highest league.",
    from: "from {n} XP", rank: "Ranking", weekTab: "This week", allTab: "All time", tabs: "Ranking type",
    pos: "Place", you: "(you)", xp: "XP",
    inTitle: "Sign in with Google to compete with real players",
    inText: "Your ranking is public under the nickname you choose. We do not store your name or email.", inBtn: "Sign in with Google", signing: "Signing in...",
    aliasTitle: "Choose your nickname", aliasHelp: "3 to 20 characters: letters, numbers, spaces, dot, hyphen and underscore.",
    aliasBad: "Invalid nickname. Use 3 to 20 letters, numbers, spaces, dots, hyphens or underscores.", aliasSave: "Save and join the ranking", alias: "Your nickname",
    loading: "Loading the ranking...", empty: "Nobody is in this ranking yet.",
    offline: "No connection. The ranking needs internet; the rest of the app works as usual.",
    timeout: "The ranking is taking too long to answer.", error: "The ranking could not be loaded.", retry: "Try again", cancelled: "You closed the Google window without signing in.", signFail: "Google sign-in did not work. Please try again. ({c})",
    small: "This week there are {n} of you. Invite someone who is getting their licence.", one: "This week it is just you. Invite someone who is getting their licence.",
    share: "Invite", shareText: "I am practising for the DGT theory test with Teórico DGT. Compete with me:", shared: "Link copied.",
    outside: "Outside the top 50", yourPos: "Your place: {p}", notIn: "You are not in this ranking yet.",
    more: "Ranking settings", change: "Change nickname", save: "Save", cancel: "Cancel", out: "Sign out",
    del: "Delete my ranking data", delSure: "Your nickname and XP are removed from the public ranking. Your progress on this device does not change.", delYes: "Yes, delete", delDone: "Your ranking data was deleted.",
    today: "Go to today's step",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));
const URL_SHARE = "https://xsantcastx.com/carnet";

type Fail = Extract<Result<unknown>, { ok: false }>["reason"];
type Table = { st: "loading" } | { st: "ok"; rows: RankRow[] } | { st: "fail"; why: Fail };
type Me = { st: "loading" } | { st: "out" } | { st: "in"; uid: string } | { st: "fail"; why: Fail };

export default function League() {
  const { state, lang, update, go } = useApp();
  const s = useStrings(S);
  const [now] = useState(() => new Date());
  const [kind, setKind] = useState<"week" | "all">("week");
  const [me, setMe] = useState<Me>({ st: "loading" });
  const [table, setTable] = useState<Table>({ st: "loading" });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const xp = state.g?.xp ?? 0;
  const alias = state.g?.alias;
  const hasAlias = !!alias && validAlias(alias);
  const tier = tierFor(xp);
  const nx = nextTier(xp);

  // A tier promotion waiting to be celebrated.
  useEffect(() => { if (pendingResult(state)) go("league-result"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async (k: "week" | "all") => {
    setTable({ st: "loading" });
    const r = await fetchTop(k);
    setTable(r.ok ? { st: "ok", rows: r.value } : { st: "fail", why: r.reason });
  }, []);

  // Who am I? If signed in with a nickname, publish first so the learner is in the table.
  const start = useCallback(async () => {
    setMe({ st: "loading" });
    const le = await lastSignInError();
    if (le.ok && le.value) setNote(s.signFail.replace("{c}", le.value));
    const u = await currentUser();
    if (!u.ok) { setMe({ st: "fail", why: u.reason }); setTable({ st: "fail", why: u.reason }); return; }
    if (!u.value) { setMe({ st: "out" }); void load(kind); return; }
    setMe({ st: "in", uid: u.value.uid });
    if (hasAlias) await publishNow(state);
    void load(kind);
  }, [kind, load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void start(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (k: "week" | "all") => { setKind(k); void load(k); };
  const uid = me.st === "in" ? me.uid : null;
  const ranked = useMemo(() => (table.st === "ok" ? (kind === "week" ? rankWeek(table.rows, uid) : rankAll(table.rows, uid)) : null), [table, kind, uid]);

  const doSignIn = async () => {
    setBusy(true); setNote("");
    const r = await signIn();
    setBusy(false);
    if (!r.ok) { setNote(r.reason === "cancelled" ? s.cancelled : r.reason === "offline" ? s.offline : s.error); return; }
    if (!r.value) { setMe({ st: "out" }); return; }
    setMe({ st: "in", uid: r.value.uid });
    await syncNow(update);
    const merged = readLocal();
    if (merged.g?.alias) await publishNow(merged);
    void load(kind);
  };
  const saveAlias = async (a: string) => {
    const next = { ...state, g: { ...(state.g ?? { xp: 0, combo: 0, best: 0, day: null, days: 0, b: {} }), alias: a } };
    update(() => next);
    await publishNow(next);
    void load(kind);
  };
  const doShare = async () => {
    const data = { title: "Teórico DGT", text: s.shareText, url: URL_SHARE };
    try {
      if (typeof navigator.share === "function") { await navigator.share(data); return; }
      await navigator.clipboard.writeText(URL_SHARE);
      setNote(s.shared);
    } catch { /* cancelled */ }
  };
  const doSignOut = async () => { await signOut(); setMe({ st: "out" }); void load(kind); };
  const doDelete = async () => {
    const r = await deleteMyRanking();
    setNote(r.ok ? s.delDone : r.reason === "offline" ? s.offline : s.error);
    if (r.ok) void load(kind);
  };

  const tierName = (i: number) => TIERS[i][lang];
  const fmt = (d: Date) => d.toLocaleDateString(lang, { day: "numeric", month: "long" });
  const start0 = weekStart(now);
  const sunday = new Date(start0.getFullYear(), start0.getMonth(), start0.getDate() + 6);
  const ms = Math.max(0, weekEnd(now).getTime() - now.getTime());
  const days = Math.floor(ms / 864e5), hours = Math.floor((ms % 864e5) / 36e5);
  const failText = (w: Fail) => (w === "offline" ? s.offline : w === "timeout" ? s.timeout : s.error);

  return (
    <>
      <header className="lg-head">
        <span className="eyebrow">{fill(s.week, { a: fmt(start0), b: fmt(sunday) })}</span>
        <h1 className="h1">{s.title}</h1>
        <p className="muted">{days > 0 ? fill(s.left, { d: days, h: hours }) : fill(s.leftH, { h: hours })}</p>
      </header>

      <section className="card lg-tier" aria-labelledby="lg-tier-h">
        <Shield tier={tier} size={64} />
        <div className="lg-stack">
          <h2 id="lg-tier-h" className="eyebrow">{s.tierNow}</h2>
          <p className="lg-big">{tierName(tier)}</p>
          <p className="muted">{fill(s.xpTotal, { n: xp })}. {nx ? fill(s.toNext, { n: nx.need, t: tierName(nx.tier) }) : s.top}</p>
        </div>
        <Aleta size={72} mood="idle" />
      </section>
      <ol className="lg-ladder" aria-label={s.ladder}>
        {TIERS.map((t, i) => (
          <li key={t.id} className={`lg-chip ${i < tier ? "past" : i === tier ? "now" : "next"}`}
            style={i === tier ? { background: t.c, borderColor: t.c } : undefined} aria-current={i === tier ? "step" : undefined}>
            <Shield tier={i} size={20} /><span>{t[lang]}<small>{fill(s.from, { n: TIER_XP[i] })}</small></span>
          </li>
        ))}
      </ol>

      <div className="cols">
        <div className="lg-stack">
          <div className="lg-tabs" role="group" aria-label={s.tabs}>
            <button type="button" className="btn btn-g" aria-pressed={kind === "week"} onClick={() => pick("week")}>{s.weekTab}</button>
            <button type="button" className="btn btn-g" aria-pressed={kind === "all"} onClick={() => pick("all")}>{s.allTab}</button>
          </div>
          <div aria-live="polite" className="lg-stack">
            {table.st === "loading" && <p className="muted" role="status">{s.loading}</p>}
            {table.st === "fail" && (
              <div className="card lg-stack"><p role="alert">{failText(table.why)}</p>
                <button type="button" className="btn btn-s" onClick={() => void (me.st === "fail" ? start() : load(kind))}>{s.retry}</button></div>
            )}
            {ranked && ranked.count === 0 && <p className="muted">{s.empty}</p>}
            {ranked && ranked.count > 0 && (
              <ol className="lg-rank" aria-label={s.rank}>
                {ranked.rows.map((r) => (
                  <li key={r.id} className="lg-row" aria-current={r.me ? "true" : undefined}>
                    <span className="lg-pos" aria-label={`${s.pos} ${r.pos}`}>{r.pos}</span>
                    <Shield tier={tierFor(r.xp)} size={26} label={tierName(tierFor(r.xp))} />
                    <span className="lg-name">{r.alias}{r.me ? ` ${s.you}` : ""}</span>
                    <span className="lg-xp">{kind === "week" ? r.weekXp : r.xp} {s.xp}</span>
                  </li>
                ))}
              </ol>
            )}
            {ranked && me.st === "in" && (
              <p className="small muted">{ranked.me ? fill(s.yourPos, { p: ranked.me.pos }) : `${s.outside}. ${s.notIn}`}</p>
            )}
            {ranked && kind === "week" && ranked.count < SMALL_TABLE && (
              <div className="card lg-stack">
                <p>{ranked.count === 1 ? s.one : fill(s.small, { n: ranked.count })}</p>
                <button type="button" className="btn btn-s" onClick={() => void doShare()}>{s.share}</button>
              </div>
            )}
            {note && <p className="small" role="status">{note}</p>}
          </div>
        </div>

        <div className="lg-side">
          {me.st === "out" && (
            <section className="card lg-stack" aria-labelledby="lg-in">
              <h2 id="lg-in" style={{ fontSize: 18 }}>{s.inTitle}</h2>
              <p className="small">{s.inText}</p>
              <button type="button" className="btn btn-p" disabled={busy} onClick={() => void doSignIn()}>{busy ? s.signing : s.inBtn}</button>
            </section>
          )}
          {me.st === "in" && !hasAlias && <AliasForm s={s} initial="" required save={saveAlias} />}
          <button type="button" className="btn btn-g" onClick={() => go("today")}>{s.today}</button>
          {me.st === "in" && (
            <details className="card lg-more">
              <summary>{s.more}</summary>
              <div className="lg-stack">
                {hasAlias && <AliasForm s={s} initial={alias ?? ""} save={saveAlias} />}
                <button type="button" className="btn btn-g" onClick={() => void doSignOut()}>{s.out}</button>
                <Delete s={s} onDelete={doDelete} />
              </div>
            </details>
          )}
        </div>
      </div>
    </>
  );
}

type Str = (typeof S)["es"];

function AliasForm({ s, initial, required, save }: { s: Str; initial: string; required?: boolean; save: (a: string) => Promise<void> }) {
  const [edit, setEdit] = useState(!!required);
  const [val, setVal] = useState(initial);
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  const commit = async () => {
    const v = val.trim();
    if (!validAlias(v)) return setBad(true);
    setBusy(true); await save(v); setBusy(false);
    setEdit(false); setBad(false);
  };
  if (!edit) {
    return (
      <div className="lg-alias"><span className="eyebrow">{s.alias}</span><b style={{ flex: 1 }}>{initial}</b>
        <button type="button" className="btn btn-g" onClick={() => { setVal(initial); setEdit(true); }}>{s.change}</button></div>
    );
  }
  return (
    <form className={required ? "card lg-stack" : "lg-stack"} onSubmit={(e) => { e.preventDefault(); void commit(); }}>
      <label className={required ? "h2" : "eyebrow"} htmlFor="lg-alias">{required ? s.aliasTitle : s.alias}</label>
      <p className="small muted" id="lg-help">{s.aliasHelp}</p>
      <div className="lg-alias">
        <input id="lg-alias" value={val} maxLength={20} onChange={(e) => { setVal(e.target.value); setBad(false); }}
          aria-invalid={bad} aria-describedby={bad ? "lg-err lg-help" : "lg-help"} autoComplete="nickname" />
        <button type="submit" className="btn btn-p" disabled={busy} style={{ minHeight: 44, padding: "0 16px" }}>{required ? s.aliasSave : s.save}</button>
        {!required && <button type="button" className="btn btn-g" onClick={() => { setEdit(false); setBad(false); }}>{s.cancel}</button>}
      </div>
      {bad && <p id="lg-err" className="lg-err small" role="alert">{s.aliasBad}</p>}
    </form>
  );
}

function Delete({ s, onDelete }: { s: Str; onDelete: () => Promise<void> }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" className="btn btn-g" onClick={() => setAsk(true)}>{s.del}</button>;
  return (
    <div className="lg-stack">
      <p className="small">{s.delSure}</p>
      <div className="lg-alias">
        <button type="button" className="btn btn-p" onClick={() => { setAsk(false); void onDelete(); }}>{s.delYes}</button>
        <button type="button" className="btn btn-g" onClick={() => setAsk(false)}>{s.cancel}</button>
      </div>
    </div>
  );
}

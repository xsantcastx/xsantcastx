// Vestuario y tienda: live fitting room for Aleta, owned items (one tap = wear) and the shop (try on, then buy).
import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useApp } from "../app/store";
import { Gem, Mascot, type Mood } from "../art/Art";
import { DEFAULT_WEAR, THEMES, itemById, type Item, type Slot } from "../art/outfits";
import { FREEZE_MAX, FREEZE_PRICE, buy, buyFreeze, equip, freezesOf, gemsOf, owns, shopItems, unequip } from "../engine/gems";
import { play } from "../app/sfx";
import { useStrings } from "../i18n";
import "./shop.css";

type Tab = Slot | "freeze";
const TABS: Tab[] = ["cap", "glasses", "neck", "theme", "freeze"];
const REMOVABLE: Slot[] = ["glasses", "neck"];

const S = {
  es: {
    title: "Vestuario y tienda", sub: "Pruébale cosas a Aleta. Lo tuyo se guarda al tocarlo; lo de la tienda se prueba antes de comprar.",
    balance: "Tus gemas", earn: "Ganar más gemas", reset: "Restablecer", back: "Volver a Yo",
    preview: "Aleta, vista previa", trying: "Probando: {name}",
    tabs: { cap: "Gorra", glasses: "Gafas", neck: "Cuello", theme: "Temas", freeze: "Racha" } as Record<Tab, string>,
    tablist: "Qué quieres cambiar",
    mine: "Tuyo", shop: "En la tienda", none: "Nada", noneCap: "Nada",
    worn: "Puesto", inUse: "En uso", own: "Tuyo", emptyShop: "Ya tienes todo de esta sección.",
    buyFor: "Comprar · {n}", short: "Te faltan {n} gemas", cancel: "Quitar prueba",
    bought: "Comprado: {name}. Ya lo llevas puesto.", boughtTheme: "Comprado: {name}. Ya está activo.",
    worn2: "Puesto: {name}.", off: "Quitado.", resetDone: "Look restablecido.",
    fzTitle: "Protector de racha", fzText: "Si un día no practicas, el protector salva tu racha. Máximo {m}.", fzHave: "Tienes {n}", fzFull: "Ya tienes el máximo",
    buy: "Comprar", fzBought: "Protector comprado.",
    stateOf: "{name}, {state}",
  },
  en: {
    title: "Wardrobe and shop", sub: "Try things on Aleta. Items you own save as you tap them; shop items are tried on before you buy.",
    balance: "Your gems", earn: "Earn more gems", reset: "Reset", back: "Back to Me",
    preview: "Aleta, preview", trying: "Trying: {name}",
    tabs: { cap: "Cap", glasses: "Glasses", neck: "Neck", theme: "Themes", freeze: "Streak" } as Record<Tab, string>,
    tablist: "What do you want to change",
    mine: "Yours", shop: "In the shop", none: "None", noneCap: "None",
    worn: "Worn", inUse: "In use", own: "Yours", emptyShop: "You already own everything here.",
    buyFor: "Buy · {n}", short: "You need {n} more gems", cancel: "Remove trial",
    bought: "Bought: {name}. You are wearing it.", boughtTheme: "Bought: {name}. It is now active.",
    worn2: "Worn: {name}.", off: "Taken off.", resetDone: "Look reset.",
    fzTitle: "Streak freeze", fzText: "If you miss a day, the freeze saves your streak. Maximum {m}.", fzHave: "You have {n}", fzFull: "You already have the maximum",
    buy: "Buy", fzBought: "Freeze bought.",
    stateOf: "{name}, {state}",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

/** Aleta cropped to the area an item sits on (head for caps and glasses, neck for scarves). Motion is frozen in thumbnails. */
function Thumb({ slot, wear }: { slot: Slot; wear: Record<string, string> }) {
  return (
    <span className={`wd-thumb wd-thumb--${slot}`} aria-hidden>
      <span className="wd-crop"><Mascot size={160} wear={wear} /></span>
    </span>
  );
}

function ThemeThumb({ id }: { id: string }) {
  const t = THEMES[id];
  return (
    <span className="wd-thumb wd-thumb--theme" style={{ background: t.soft }} aria-hidden>
      <span className="wd-swatch" style={{ background: t.accent }} />
      <span className="wd-mini" style={{ background: t.accent, boxShadow: `0 3px 0 ${t.strong}` }}><i /></span>
    </span>
  );
}

export default function Shop(_: { q?: string }) {
  const { state, lang, update } = useApp();
  const s = useStrings(S);
  const wear = { ...DEFAULT_WEAR, ...state.gm?.wear };
  const themeId = state.gm?.theme ?? "azul";
  const gems = gemsOf(state);
  const [tab, setTab] = useState<Tab>("cap");
  const [trialId, setTrialId] = useState<string | null>(null);
  const [mood, setMood] = useState<Mood>("idle");
  const [beat, setBeat] = useState(0);
  const [note, setNote] = useState("");
  const panel = useRef<HTMLDivElement>(null);

  const name = (i: Item) => i[lang];
  const trial = trialId ? itemById(trialId) : undefined;
  const trying = trial && !owns(state, trial.id) ? trial : undefined;
  const hop = (m: Mood = "happy") => { setMood(m); setBeat((b) => b + 1); };

  // The preview always shows the current selection: saved look plus the item being tried.
  const shown = trying && trying.slot !== "theme" ? { ...wear, [trying.slot]: trying.id } : wear;
  const prevTheme = THEMES[trying?.slot === "theme" ? trying.id.slice(3) : themeId] ?? THEMES.azul;
  const prevStyle = { "--accent": prevTheme.accent, "--accent-strong": prevTheme.strong, "--accent-soft-l": prevTheme.soft } as CSSProperties;

  const isOn = (i: Item) => (i.slot === "theme" ? themeId === i.id.slice(3) : wear[i.slot] === i.id);
  const choose = (i: Item) => {
    hop();
    if (owns(state, i.id)) {
      setTrialId(null);
      if (!isOn(i)) update((st) => equip(st, i.id));
      setNote(fill(s.worn2, { name: name(i) }));
    } else { setTrialId(i.id); setNote(""); }
  };
  const takeOff = (slot: Slot) => { setTrialId(null); hop(); update((st) => unequip(st, slot)); setNote(s.off); };
  const doBuy = (i: Item) => {
    update((st) => equip(buy(st, i.id), i.id));
    play("gem");
    setTrialId(null); hop("cheer");
    setNote(fill(i.slot === "theme" ? s.boughtTheme : s.bought, { name: name(i) }));
  };
  const reset = () => {
    update((st) => ({ ...st, gm: { gems: 0, own: [], ...st.gm, wear: { ...DEFAULT_WEAR }, theme: "azul" } }));
    setTrialId(null); hop(); setNote(s.resetDone);
  };
  const isDefault = wear.cap === DEFAULT_WEAR.cap && !wear.glasses && !wear.neck && themeId === "azul";
  const pick = (t: Tab) => { setTab(t); setNote(""); };

  const tabKeys = (e: KeyboardEvent) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = TABS[(TABS.indexOf(tab) + d + TABS.length) % TABS.length];
    pick(n);
    requestAnimationFrame(() => document.getElementById(`wd-tab-${n}`)?.focus());
  };
  const radioKeys = (e: KeyboardEvent) => {
    const k = e.key;
    const d = k === "ArrowRight" || k === "ArrowDown" ? 1 : k === "ArrowLeft" || k === "ArrowUp" ? -1 : 0;
    if (!d) return;
    const all = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    all[(at + d + all.length) % all.length]?.focus();
  };

  const tile = (i: Item | null, slot: Slot, group: string) => {
    const on = i ? isOn(i) : !wear[slot];
    const own = !i || owns(state, i.id);
    const tried = !!i && trying?.id === i.id;
    const label = i ? name(i) : s.none;
    const stateTxt = on ? (slot === "theme" ? s.inUse : s.worn) : own ? s.own : "";
    return (
      <li key={i?.id ?? "none"}>
        <button type="button" role="radio" aria-checked={on} id={`wd-${i?.id ?? slot + "-none"}`}
          aria-label={own ? fill(s.stateOf, { name: label, state: stateTxt }) : `${label}, ${fill(s.buyFor, { n: i!.price })}`}
          className={`wd-tile${on ? " wd-on" : ""}${tried ? " wd-try" : ""}`} data-group={group}
          onClick={() => (i ? choose(i) : takeOff(slot))}>
          {slot === "theme" && i ? <ThemeThumb id={i.id.slice(3)} /> : <Thumb slot={slot} wear={i ? { ...DEFAULT_WEAR, [slot]: i.id } : { ...DEFAULT_WEAR, ...(slot === "cap" ? { cap: "" } : {}) }} />}
          <span className="wd-name">{label}</span>
          <span className={`wd-chip${on ? " wd-chip-on" : ""}`}>
            {on ? stateTxt : own ? s.own : <><Gem size={14} />{i!.price}</>}
          </span>
        </button>
      </li>
    );
  };

  const section = (slot: Slot) => {
    const items = shopItems(slot);
    const mine = items.filter((i) => owns(state, i.id));
    const store = items.filter((i) => !owns(state, i.id));
    return (
      <>
        <h2 className="wd-h" id="wd-mine">{s.mine}</h2>
        <ul className="wd-grid" role="radiogroup" aria-labelledby="wd-mine" onKeyDown={radioKeys}>
          {REMOVABLE.includes(slot) && tile(null, slot, "mine")}
          {mine.map((i) => tile(i, slot, "mine"))}
        </ul>
        <h2 className="wd-h" id="wd-store">{s.shop}</h2>
        {store.length ? (
          <ul className="wd-grid" role="radiogroup" aria-labelledby="wd-store" onKeyDown={radioKeys}>{store.map((i) => tile(i, slot, "shop"))}</ul>
        ) : <p className="muted small">{s.emptyShop}</p>}
      </>
    );
  };

  const missing = trying ? trying.price - gems : 0;

  return (
    <div className="wd">
      <header className="wd-top">
        <h1 className="h1">{s.title}</h1>
        <p className="muted wd-sub">{s.sub}</p>
        <div className="wd-sum">
          <span className="wd-bal" role="status" aria-label={`${s.balance}: ${gems}`}><Gem size={26} /><b>{gems}</b></span>
          <a href="#/today" className="wd-earn">{s.earn}</a>
          <button type="button" className="wd-reset" onClick={reset} disabled={isDefault && !trying}>{s.reset}</button>
        </div>
      </header>

      <div className="wd-cols">
        <aside className="wd-prev" style={prevStyle} aria-label={s.preview}>
          <div className="wd-stage"><Mascot size={160} wear={shown} mood={mood} beat={beat} /></div>
          {tab === "theme" && <span className="wd-mini wd-mini-big" aria-hidden style={{ background: prevTheme.accent, boxShadow: `0 3px 0 ${prevTheme.strong}` }}><i /></span>}
          {trying && <span className="wd-trying">{fill(s.trying, { name: name(trying) })}</span>}
        </aside>

        <main className="wd-main">
          <div className="wd-seg" role="tablist" aria-label={s.tablist} onKeyDown={tabKeys}>
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" id={`wd-tab-${t}`} aria-selected={tab === t} aria-controls="wd-panel"
                tabIndex={tab === t ? 0 : -1} className={tab === t ? "wd-seg-on" : ""} onClick={() => pick(t)}>{s.tabs[t]}</button>
            ))}
          </div>

          <div id="wd-panel" role="tabpanel" aria-labelledby={`wd-tab-${tab}`} className="wd-panel" ref={panel}>
            {tab === "freeze" ? (
              <section className="wd-fz">
                <span aria-hidden>
                  <svg width="44" height="44" viewBox="0 0 32 32"><path d="M16 2v28M3 9l26 14M29 9 3 23" stroke="#0A5AB4" strokeWidth="3" strokeLinecap="round" /><circle cx="16" cy="16" r="4" fill="#7FE3E8" /></svg>
                </span>
                <div className="wd-fzbody">
                  <h2 className="wd-h">{s.fzTitle}</h2>
                  <p className="small muted">{fill(s.fzText, { m: FREEZE_MAX })} <b>{fill(s.fzHave, { n: freezesOf(state) })}</b></p>
                </div>
                <button type="button" className="btn btn-p wd-fzbtn" disabled={freezesOf(state) >= FREEZE_MAX || gems < FREEZE_PRICE}
                  onClick={() => { update(buyFreeze); play("gem"); setNote(s.fzBought); }}>
                  {freezesOf(state) >= FREEZE_MAX ? s.fzFull : <>{s.buy}<Gem size={20} />{FREEZE_PRICE}</>}
                </button>
              </section>
            ) : section(tab)}
          </div>
          <p className="wd-note small" role="status" aria-live="polite">{note}</p>
        </main>
      </div>

      {trying && (
        <div className="wd-bar" role="region" aria-label={name(trying)}>
          <button type="button" className="btn btn-p wd-buy" disabled={missing > 0} onClick={() => doBuy(trying)}>
            {missing > 0 ? fill(s.short, { n: missing }) : <>{fill(s.buyFor, { n: trying.price })}<Gem size={20} /></>}
          </button>
          <button type="button" className="btn btn-s wd-cancel" onClick={() => setTrialId(null)}>{s.cancel}</button>
        </div>
      )}
      <a href="#/me" className="btn btn-g wd-back">{s.back}</a>
    </div>
  );
}

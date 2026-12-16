// Tienda: spend gems on Aleta's outfits, accent themes and streak freezes.
import { useState } from "react";
import { useApp } from "../app/store";
import { Gem, Mascot } from "../art/Art";
import { DEFAULT_WEAR, SLOTS, THEMES, itemById, type Item, type Slot } from "../art/outfits";
import { FREEZE_MAX, FREEZE_PRICE, buy, buyFreeze, equip, freezesOf, gemsOf, owns, shopItems, unequip } from "../engine/gems";
import { useStrings } from "../i18n";
import "./shop.css";

const S = {
  es: {
    title: "Tienda", sub: "Gana gemas con lecciones, rachas y simulacros. Aquí las gastas en Aleta y en tu app.",
    balance: "Tus gemas", back: "Volver a Yo", slots: { cap: "Gorras", glasses: "Gafas", neck: "Cuello", theme: "Colores de la app" } as Record<Slot, string>,
    buy: "Comprar", wear: "Ponérselo", worn: "Puesto", use: "Usar", inUse: "En uso", off: "Quitar", owned: "Tuyo", price: "{n} gemas",
    confirm: "¿Comprar {name} por {n} gemas?", yes: "Sí, comprar", no: "Cancelar", short: "Te faltan {n} gemas.",
    preview: "Vista previa", pick: "Toca un objeto para probarlo.", bought: "Comprado.",
    fzTitle: "Protector de racha", fzText: "Si un día no practicas, el protector salva tu racha. Máximo {m}.", fzHave: "Tienes {n}", fzFull: "Ya tienes el máximo",
  },
  en: {
    title: "Shop", sub: "Earn gems from lessons, streaks and mock exams. Spend them on Aleta and on your app.",
    balance: "Your gems", back: "Back to Me", slots: { cap: "Caps", glasses: "Glasses", neck: "Neck", theme: "App colours" } as Record<Slot, string>,
    buy: "Buy", wear: "Wear it", worn: "Worn", use: "Use", inUse: "In use", off: "Take off", owned: "Owned", price: "{n} gems",
    confirm: "Buy {name} for {n} gems?", yes: "Yes, buy", no: "Cancel", short: "You need {n} more gems.",
    preview: "Preview", pick: "Tap an item to try it on.", bought: "Bought.",
    fzTitle: "Streak freeze", fzText: "If you miss a day, the freeze saves your streak. Maximum {m}.", fzHave: "You have {n}", fzFull: "You already have the maximum",
  },
};
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));

export default function Shop(_: { q?: string }) {
  const { state, lang, update } = useApp();
  const s = useStrings(S);
  const wear = { ...DEFAULT_WEAR, ...state.gm?.wear };
  const [sel, setSel] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const gems = gemsOf(state);
  const item = sel ? itemById(sel) : undefined;
  // Live preview: the saved outfit with the tapped item on top. Themes do not change Aleta.
  const shown = item && item.slot !== "theme" ? { ...wear, [item.slot]: item.id } : wear;
  const name = (i: Item) => i[lang];
  const isWorn = (i: Item) => (i.slot === "theme" ? (state.gm?.theme ?? "azul") === i.id.slice(3) : wear[i.slot] === i.id);

  const choose = (i: Item) => { setSel(i.id); setAsking(false); setNote(""); };
  const doBuy = (i: Item) => { update((st) => equip(buy(st, i.id), i.id)); setAsking(false); setNote(s.bought); };

  const action = (i: Item) => {
    if (!owns(state, i.id)) {
      if (asking) {
        return (
          <div className="sh-ask" role="alertdialog" aria-label={fill(s.confirm, { name: name(i), n: i.price })}>
            <p>{fill(s.confirm, { name: name(i), n: i.price })}</p>
            <div className="sh-row">
              <button type="button" className="btn btn-p" onClick={() => doBuy(i)} autoFocus>{s.yes}</button>
              <button type="button" className="btn btn-s" onClick={() => setAsking(false)}>{s.no}</button>
            </div>
          </div>
        );
      }
      const missing = i.price - gems;
      return (
        <div className="sh-row">
          <button type="button" className="btn btn-p" disabled={missing > 0} onClick={() => setAsking(true)}>{s.buy}<Gem size={20} />{i.price}</button>
          {missing > 0 && <span className="small muted">{fill(s.short, { n: missing })}</span>}
        </div>
      );
    }
    if (isWorn(i)) {
      return (
        <div className="sh-row">
          <button type="button" className="btn btn-s" disabled>{i.slot === "theme" ? s.inUse : s.worn}</button>
          {(i.slot === "glasses" || i.slot === "neck") && <button type="button" className="btn btn-g" onClick={() => update((st) => unequip(st, i.slot))}>{s.off}</button>}
        </div>
      );
    }
    return <div className="sh-row"><button type="button" className="btn btn-p" onClick={() => update((st) => equip(st, i.id))}>{i.slot === "theme" ? s.use : s.wear}</button></div>;
  };

  return (
    <>
      <header className="sh-head">
        <div><h1 className="h1">{s.title}</h1><p className="muted">{s.sub}</p></div>
        <span className="sh-bal" aria-label={`${s.balance}: ${gems}`}><Gem size={30} /><b>{gems}</b></span>
      </header>
      <div className="cols">
        <div className="sh-stack">
          <section className="card sh-prev" aria-label={s.preview}>
            <div className="sh-aleta"><Mascot size={170} wear={shown} /></div>
            <div className="sh-detail" aria-live="polite">
              {item ? (
                <>
                  <b className="sh-name">{name(item)}</b>
                  <span className="small muted">{owns(state, item.id) ? s.owned : fill(s.price, { n: item.price })}</span>
                  {action(item)}
                  {note && <p className="small sh-note" role="status">{note}</p>}
                </>
              ) : <p className="muted">{s.pick}</p>}
            </div>
          </section>
          <section className="card sh-fz">
            <span className="sh-fzicon" aria-hidden>
              <svg width="40" height="40" viewBox="0 0 32 32"><path d="M16 2v28M3 9l26 14M29 9 3 23" stroke="#0A5AB4" strokeWidth="3" strokeLinecap="round" /><circle cx="16" cy="16" r="4" fill="#7FE3E8" /></svg>
            </span>
            <div className="sh-fzbody">
              <b>{s.fzTitle}</b>
              <p className="small muted">{fill(s.fzText, { m: FREEZE_MAX })} {fill(s.fzHave, { n: freezesOf(state) })}</p>
            </div>
            <button type="button" className="btn btn-p sh-fzbtn" disabled={freezesOf(state) >= FREEZE_MAX || gems < FREEZE_PRICE}
              onClick={() => update(buyFreeze)}>{freezesOf(state) >= FREEZE_MAX ? s.fzFull : <>{s.buy}<Gem size={20} />{FREEZE_PRICE}</>}</button>
          </section>
        </div>
        <div className="sh-stack">
          {SLOTS.map((slot) => (
            <section key={slot} className="card sh-sec" aria-labelledby={`sh-${slot}`}>
              <h2 id={`sh-${slot}`} style={{ fontSize: 18 }}>{s.slots[slot]}</h2>
              <ul className="sh-grid">
                {shopItems(slot).map((i) => {
                  const own = owns(state, i.id);
                  return (
                    <li key={i.id}>
                      <button type="button" className={`sh-item${sel === i.id ? " sh-sel" : ""}`} aria-pressed={sel === i.id} onClick={() => choose(i)}>
                        {slot === "theme"
                          ? <span className="sh-swatch" style={{ background: THEMES[i.id.slice(3)].accent }} aria-hidden />
                          : <Mascot size={64} wear={{ ...DEFAULT_WEAR, [slot]: i.id }} />}
                        <span className="sh-iname">{name(i)}</span>
                        <span className="small sh-istate">
                          {isWorn(i) ? (slot === "theme" ? s.inUse : s.worn) : own ? s.owned : <><Gem size={16} />{i.price}</>}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <a href="#/me" className="btn btn-g">{s.back}</a>
        </div>
      </div>
    </>
  );
}

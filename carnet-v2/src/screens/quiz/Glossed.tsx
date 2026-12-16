import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../../app/store";
import { glossify, type GlossEntry } from "../../content/glossary";
import { useStrings } from "../../i18n";
import "./glossed.css";

const S = {
  es: { see: "Ver en el diccionario", latam: "En Latinoamérica:", spanish: "En español:", close: "Cerrar", hint: "Palabra con definición" },
  en: { see: "See in the dictionary", latam: "In Latin America:", spanish: "In Spanish:", close: "Close", hint: "Word with a definition" },
};
export const CAT_LABEL: Record<"es" | "en", Record<GlossEntry["cat"], string>> = {
  es: { vía: "Vía", vehículo: "Vehículo", señal: "Señal", norma: "Norma", documento: "Documento", persona: "Persona", otros: "Otros" },
  en: { vía: "Road", vehículo: "Vehicle", señal: "Sign", norma: "Rule", documento: "Document", persona: "People", otros: "Other" },
};

let closeOther: (() => void) | null = null;

/** Text whose driving words are tappable: a popover gives a plain definition. Safe inside buttons. */
export function Glossed({ text }: { text: string }) {
  const pieces = useMemo(() => glossify(text), [text]);
  if (pieces.length === 1 && typeof pieces[0] === "string") return <>{text}</>;
  return <>{pieces.map((p, i) => (typeof p === "string" ? <Fragment key={i}>{p}</Fragment> : <Word key={i} text={p.text} entry={p.entry} />))}</>;
}

function Word({ text, entry }: { text: string; entry: GlossEntry }) {
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null);
  const timer = useRef<number>(0);
  const id = useId();

  const close = useCallback(() => { window.clearTimeout(timer.current); setOpen(false); }, []);
  const show = useCallback((keyboard: boolean) => {
    window.clearTimeout(timer.current);
    if (closeOther) closeOther();
    closeOther = close;
    setByKey(keyboard);
    setOpen(true);
  }, [close]);
  useEffect(() => () => { window.clearTimeout(timer.current); if (closeOther === close) closeOther = null; }, [close]);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); open ? close() : show(true); }
    else if (e.key === "Escape" && open) { e.stopPropagation(); close(); }
  };
  const enter = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || open) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => show(false), 300);
  };
  const leave = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 200);
  };
  return (
    <>
      {/* A span with role=button: the word may sit inside an answer button, where a real button is not allowed. */}
      <span ref={anchor} role="button" tabIndex={0} className="gloss" aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); window.clearTimeout(timer.current); open ? close() : show(false); }}
        onKeyDown={onKey} onPointerEnter={enter} onPointerLeave={leave}>{text}</span>
      {open && <Card id={id} entry={entry} anchor={anchor} focusIn={byKey} close={close}
        keep={() => window.clearTimeout(timer.current)} later={() => { timer.current = window.setTimeout(() => setOpen(false), 200); }} />}
    </>
  );
}

function Card({ id, entry, anchor, focusIn, close, keep, later }: {
  id: string; entry: GlossEntry; anchor: React.RefObject<HTMLSpanElement | null>; focusIn: boolean;
  close: () => void; keep: () => void; later: () => void;
}) {
  const { lang, go } = useApp();
  const s = useStrings(S);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const a = anchor.current, b = box.current;
    if (!a || !b) return;
    const place = () => {
      const r = a.getBoundingClientRect(), w = b.offsetWidth, h = b.offsetHeight;
      const vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 8;
      const left = Math.min(Math.max(r.left + r.width / 2 - w / 2, gap), Math.max(gap, vw - w - gap));
      const below = r.bottom + gap;
      const top = below + h <= vh - gap || r.top - gap - h < gap ? Math.min(below, Math.max(gap, vh - h - gap)) : r.top - gap - h;
      setPos({ left, top });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchor, entry]);

  useEffect(() => {
    if (focusIn) box.current?.focus({ preventScroll: true });
  }, [focusIn]);

  useEffect(() => {
    const away = (e: Event) => {
      const t = e.target as Node;
      if (box.current?.contains(t) || anchor.current?.contains(t)) return;
      close();
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      close();
      anchor.current?.focus({ preventScroll: true });
    };
    const scroll = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", scroll, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [anchor, close]);

  const en = lang === "en";
  return createPortal(
    <div ref={box} id={id} role="dialog" aria-label={entry.term} tabIndex={-1} className="gloss-card"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: "hidden" }}
      onClick={(e) => e.stopPropagation()} onPointerEnter={keep} onPointerLeave={(e) => { if (e.pointerType === "mouse") later(); }}>
      <div className="gloss-head">
        <b className="gloss-term">{entry.term}</b>
        <span className="gloss-cat">{CAT_LABEL[lang][entry.cat]}</span>
      </div>
      {en && <p className="gloss-en">{entry.en}</p>}
      <p className="gloss-def">{en && <span className="gloss-lbl">{s.spanish} </span>}{entry.es}</p>
      {entry.latam && <p className="gloss-latam"><b>{s.latam}</b> {entry.latam}</p>}
      <button type="button" className="gloss-link" onClick={() => { close(); go("dictionary/" + entry.id); }}>{s.see}</button>
    </div>,
    document.body,
  );
}

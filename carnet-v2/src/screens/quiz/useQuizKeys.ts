import { useEffect, useRef } from "react";

/** 1/2/3 or A/B/C pick an option; Enter confirms (unless a button has focus: it acts itself). */
export function useQuizKeys(onPick: (i: number) => void, onEnter: () => void, count: number) {
  const ref = useRef({ onPick, onEnter, count });
  ref.current = { onPick, onEnter, count };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      const { onPick, onEnter, count } = ref.current;
      const k = e.key.toLowerCase();
      const i = "123".includes(k) && k.length === 1 ? Number(k) - 1 : "abc".includes(k) && k.length === 1 ? k.charCodeAt(0) - 97 : -1;
      if (i >= 0 && i < count) { e.preventDefault(); onPick(i); }
      else if (e.key === "Enter") {
        if (t?.closest(".btn")) return;
        e.preventDefault();
        onEnter();
      }
    };
    addEventListener("keydown", on);
    return () => removeEventListener("keydown", on);
  }, []);
}

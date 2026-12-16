// Phase 0 placeholder: the real app shell arrives in phase 2. Until then this page
// points to the live app and to the component gallery the review board works from.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/base.css";

function Placeholder() {
  return (
    <main style={{ maxWidth: "var(--content-max)", margin: "0 auto", padding: "var(--s-6) var(--s-4)", display: "grid", gap: "var(--s-4)" }}>
      <h1 style={{ fontSize: "var(--fs-display)", lineHeight: "var(--lh-display)" }}>Teórico DGT v2</h1>
      <p>Estamos rediseñando la app. Mientras tanto, sigue practicando en la versión actual.</p>
      <p><a href="/carnet" style={{ color: "var(--c-brand-text)", fontWeight: "var(--fw-bold)" }}>Ir a la app actual</a></p>
      <p><a href="/carnet/v2/gallery/" style={{ color: "var(--c-brand-text)" }}>Galería de componentes</a></p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Placeholder /></StrictMode>);

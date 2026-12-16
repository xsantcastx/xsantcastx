import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./app/App";
import { initTheme } from "./app/theme";

initTheme();

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

// Offline support and updates: network-first worker at /carnet/sw.js (scope /carnet, allowed by a hosting header).
if ("serviceWorker" in navigator && import.meta.env.PROD)
  addEventListener("load", () => navigator.serviceWorker.register("/carnet/sw.js", { scope: "/carnet" }).catch(() => {}));

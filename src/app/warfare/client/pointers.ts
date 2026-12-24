/**
 * pointers.ts — the arrow round your soldier that says where something is and how far: the guide's next step,
 * Haven when you need it, your own bag after a death. The same chevron the risen soldier's scent uses, so the
 * world has one kind of arrow. At most two show at once (game.ts picks them); with nothing to say there is none.
 */
export interface Pointer {
  /** World point it leads to. */
  x: number; y: number;
  /** 'r, g, b' */
  color: string;
  /** On a plate by the chevron; empty for a bare one. */
  label: string;
  /** Named at the spot itself too, once it is in view: nothing else there says what it is. */
  named?: boolean;
}

/** How far out the arrow stands; closer in on a short screen (a phone held sideways), clear of the hint line, and on a narrow one, clear of the buttons. */
const radius = (w: number, h: number) => Math.min(78, h * 0.17, w * 0.15);

interface Box { x0: number; y0: number; x1: number; y1: number }

/** Draws it; returns where its label belongs (screen px), or null when it needs none. */
export function drawPointer(
  g: CanvasRenderingContext2D, p: Pointer, me: { x: number; y: number }, toScreen: (x: number, y: number) => { x: number; y: number },
  bounds: { w: number; h: number }, time: number, /** Plates that say what a key does: the arrow stands past them. */ plates: readonly Box[] = [],
): { x: number; y: number } | null {
  const o = toScreen(me.x, me.y), q = toScreen(p.x, p.y);
  const pulse = 0.5 + 0.5 * Math.sin(time * 4);
  const a = Math.atan2(q.y - o.y, q.x - o.x);
  let R = radius(bounds.w, bounds.h), x = 0, y = 0;
  const put = () => { x = o.x + Math.cos(a) * R; y = o.y + Math.sin(a) * R * 0.8; };
  put();
  for (let i = 0; i < 12 && plates.some(b => x > b.x0 - 14 && x < b.x1 + 14 && y > b.y0 - 12 && y < b.y1 + 12); i++) { R += 10; put(); }
  if (q.x > 40 && q.y > 60 && q.x < bounds.w - 40 && q.y < bounds.h - 60) {
    // In view: a ring on the ground at the spot itself, and the arrow only while it is a walk away.
    g.strokeStyle = `rgba(${p.color},${0.55 + 0.4 * pulse})`; g.lineWidth = 2.5;
    g.beginPath(); g.ellipse(q.x, q.y, 20 + 3 * pulse, 10 + 1.5 * pulse, 0, 0, Math.PI * 2); g.stroke();
    if (Math.hypot(q.x - o.x, q.y - o.y) > R + 30) chevron(g, x, y, a, p.color, 0.8);
    return null;
  }
  chevron(g, x, y, a, p.color, p.label ? 0.8 + 0.2 * pulse : 0.5);
  return p.label ? { x: x + Math.cos(a) * 34, y: y + (Math.sin(a) < -0.3 ? -14 : 26) } : null;
}

function chevron(g: CanvasRenderingContext2D, x: number, y: number, a: number, color: string, alpha: number): void {
  g.save();
  g.translate(x, y); g.rotate(a);
  g.globalAlpha = alpha;
  g.fillStyle = `rgb(${color})`;
  g.strokeStyle = '#000'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(13, 0); g.lineTo(-8, -10); g.lineTo(-3, 0); g.lineTo(-8, 10); g.closePath();
  g.stroke(); g.fill();
  g.restore();
}

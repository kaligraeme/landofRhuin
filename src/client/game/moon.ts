/** The crescent moon every sweep in the world is cut from. */

/** How far out the moon's edge runs, as a share of its reach, from its tail (0) to its head (1): always just inside what is struck. */
export const moonEdge = (t: number): number => 0.9 + 0.09 * Math.sqrt(t);

/**
 * Fills the moon between `tail` and `lead` (radians) about the origin, `r` out and `belly` across at
 * its widest, between two depths into its width (0 its edge, 1 its inner curve).
 */
export function fillMoon(g: CanvasRenderingContext2D, tail: number, lead: number, r: number, belly: number, from: number, to: number): void {
  const n = Math.max(8, Math.ceil((lead - tail) * 14));
  const wide = (t: number): number => belly * Math.pow(Math.sin(Math.PI * (0.01 + 0.97 * Math.pow(t, 1.3))), 0.8);
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = tail + (lead - tail) * t;
    const d = r * moonEdge(t) - wide(t) * from;
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  for (let i = n; i >= 0; i--) {
    const t = i / n;
    const a = tail + (lead - tail) * t;
    const d = r * moonEdge(t) - wide(t) * to;
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

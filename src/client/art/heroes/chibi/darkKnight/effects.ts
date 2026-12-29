/**
 * The Dark Knight's own effects, for the `fx.extra` painters of his skills (moves-skills.ts). His
 * power is darkness with burning edges: a heart of near black, a rim of crimson and white-hot
 * light, a breath of violet round it.
 *
 *   blackFire  tongues of that fire, melted into one flame with a single bright outline
 *   comet      that fire streaming off him as he flies
 *   crown      that fire bursting up out of the floor
 *   outburst   slivers of light bursting off him
 *   moon       a colossal crescent of it, swept by the blade
 *   upheaval   the floor breaking open in a circle (or a wedge of one) round him: a front of force
 *              rolling out, cracks, and black shards thrown up as it passes
 *   sheathe    the fire on the blade, and the light filling it from guard to tip
 *   gather     slivers of light drawn in from all around to a point
 *   ringing    the flash and the force thrown off his guard as it snaps up
 *   strain     the floor cracking and stones lifting under all he holds
 *
 * They are drawn flat on the screen, view by view, as a sprite artist would, and what lies behind
 * him goes on the layer under the figure.
 */
import type { Canvas, RGB, Vec } from '../../paint.js';
import { DUST_DARK, glowLine, puff, starburst } from '../fx.js';
import { hash } from '../pieces.js';
import { mixc } from '../raster.js';
import { add3, clamp, type FxContext, lerp, rad, type V3 } from '../rig.js';

export type Extra = (x: FxContext) => void;

/** The heart of his fire, and the dried blood between it and the crimson. */
const VOID: RGB = [20, 7, 26];
const CLOT: RGB = [92, 8, 38];

// ── Black fire ───────────────────────────────────────────────────────────────────────────────

/** One tongue of black fire: its root on the screen, the way it runs (degrees, 0 to the right, 90 down), its length, half its width at its broadest, and how far its tip is carried aside (+ clockwise). */
export interface Tongue {
  at: Vec;
  dir: number;
  len: number;
  w: number;
  bend?: number;
  /** How sharply it draws in to its point (default 1.45, a spike; about 1, a fuller flame). */
  taper?: number;
  /** How far it wavers from side to side along its length, in pixels (default a little). */
  wave?: number;
}

/** `f` from 0 to 1 worked out at `n` steps (and one past the end), to be read off with `read`: for curves asked for at every pixel. */
function curve(n: number, f: (t: number) => number): Float64Array {
  const at = new Float64Array(n + 2);
  for (let i = 0; i < at.length; i++) at[i] = f(Math.min(1, i / n));
  return at;
}

function read(at: Float64Array, t: number): number {
  const s = t * (at.length - 2);
  const i = Math.floor(s);
  return (at[i] as number) + ((at[i + 1] as number) - (at[i] as number)) * (s - i);
}

/** How far a tongue wavers from side to side. */
const waver = (g: Tongue): number => g.wave ?? Math.min(3.5, g.w * 0.4);

/**
 * Tongues of black fire, melted together: each pixel takes its colour from how deep it lies in the
 * nearest of them, so any number make one clean flame with one bright edge. `a` is the strength.
 */
export function blackFire(x: FxContext, tongues: readonly Tongue[], a: number, under = true): void {
  const { c, aura } = x;
  if (a <= 0 || !tongues.length) return;
  // The box each tongue lies in, and all of them.
  const boxes = tongues.map((g) => {
    const aside = g.w + Math.abs(g.bend ?? 0) + waver(g) + 3;
    const ex = g.at[0] + Math.cos(rad(g.dir)) * g.len;
    const ey = g.at[1] + Math.sin(rad(g.dir)) * g.len;
    return {
      x0: Math.max(0, Math.floor(Math.min(g.at[0], ex) - aside)),
      x1: Math.min(c.w - 1, Math.ceil(Math.max(g.at[0], ex) + aside)),
      y0: Math.max(0, Math.floor(Math.min(g.at[1], ey) - aside)),
      y1: Math.min(c.h - 1, Math.ceil(Math.max(g.at[1], ey) + aside)),
    };
  });
  const x0 = Math.min(...boxes.map((b) => b.x0));
  const x1 = Math.max(...boxes.map((b) => b.x1));
  const y0 = Math.min(...boxes.map((b) => b.y0));
  const y1 = Math.max(...boxes.map((b) => b.y1));
  if (x1 < x0 || y1 < y0) return;
  const w = x1 - x0 + 1;
  const depth = new Float32Array(w * (y1 - y0 + 1)).fill(-9);
  tongues.forEach((g, j) => {
    const box = boxes[j] as (typeof boxes)[number];
    const ux = Math.cos(rad(g.dir));
    const uy = Math.sin(rad(g.dir));
    const bend = g.bend ?? 0;
    const wave = waver(g);
    const taper = g.taper ?? 1.45;
    const reach = g.w + wave + 1.6;
    const steps = Math.ceil(g.len * 2);
    // A leaf: rounded at the root, broadest a fifth of the way along, drawn out to a point; and where its middle runs.
    const wide = curve(steps, (t) => g.w * (t < 0.2 ? 0.8 + 0.2 * Math.sin((t / 0.2) * (Math.PI / 2)) : Math.pow((1 - t) / 0.8, taper)));
    const middle = curve(steps, (t) => bend * t * t + Math.sin(t * 5.5 + g.len) * wave * t);
    for (let py = box.y0; py <= box.y1; py++) {
      const ry = py + 0.5 - g.at[1];
      // Only as far along the row as it can reach: no further aside than its bend, no further along than its length.
      let from = box.x0;
      let to = box.x1;
      if (Math.abs(uy) > 0.02) {
        const p = (ry * ux - Math.max(0, bend) - reach) / uy;
        const q = (ry * ux - Math.min(0, bend) + reach) / uy;
        from = Math.max(from, Math.floor(g.at[0] + Math.min(p, q) - 0.5));
        to = Math.min(to, Math.ceil(g.at[0] + Math.max(p, q) - 0.5));
      }
      if (Math.abs(ux) > 0.02) {
        const p = (-g.w - ry * uy) / ux;
        const q = (g.len - ry * uy) / ux;
        from = Math.max(from, Math.floor(g.at[0] + Math.min(p, q) - 0.5));
        to = Math.min(to, Math.ceil(g.at[0] + Math.max(p, q) - 0.5));
      }
      for (let px = from; px <= to; px++) {
        const rx = px + 0.5 - g.at[0];
        const u = rx * ux + ry * uy;
        if (u < -g.w || u > g.len) continue;
        const v = -rx * uy + ry * ux;
        const d = u < 0 ? g.w * 0.8 * Math.sqrt(1 - (u / g.w) ** 2) - Math.abs(v) : read(wide, u / g.len) - Math.abs(v - read(middle, u / g.len));
        const i = (py - y0) * w + px - x0;
        if (d > (depth[i] as number)) depth[i] = d;
      }
    }
  });
  const warm = mixc(aura.hot, aura.core, 0.45);
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const d = depth[(py - y0) * w + px - x0] as number;
      if (d <= -1.6) continue;
      if (d <= 0) c.glow(px, py, aura.edge, 0.4 * a, under);
      else if (d <= 1.1) c.glow(px, py, aura.core, 0.95 * a, under);
      else if (d <= 2.3) c.glow(px, py, warm, a, under);
      else if (d <= 4) c.glow(px, py, aura.core, 0.95 * a, under);
      else if (d <= 6.4) c.glow(px, py, CLOT, 0.93 * a, under);
      else c.glow(px, py, VOID, 0.9 * a, under);
    }
  }
}

/**
 * His fire streaming off him like a comet's tail as he flies: a black flame round the whole of him,
 * pointed `lead` px ahead of `at` (hero space, his middle) and trailing off in long uneven tongues
 * the way `dir` points on the screen (degrees, 0 to the right, 90 down), up to `len` long, `wide`
 * across half its body, with lines of speed beside it. `seed` changes the flames from frame to frame.
 */
export function comet(x: FxContext, at: V3, dir: number, o: { len: number; wide: number; lead: number; seed: number; a?: number; n?: number }): void {
  const { c, aura } = x;
  const p = x.proj(at);
  const n = o.n ?? 5;
  const ux = Math.cos(rad(dir));
  const uy = Math.sin(rad(dir));
  const a = o.a ?? 1;
  const tongues: Tongue[] = [{ at: [p[0] + ux * o.wide * 0.4, p[1] + uy * o.wide * 0.4], dir: dir + 180, len: o.lead + o.wide * 0.4, w: o.wide }];
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * 2 - 1;
    // The middle one is the longest.
    const h = i === (n - 1) / 2 ? 1 : hash(i + o.seed * 17, 441) * 0.8;
    const len = o.len * (1 - 0.36 * Math.abs(s)) * (0.72 + 0.28 * h);
    const off = s * o.wide * 0.72;
    tongues.push({ at: [p[0] - uy * off, p[1] + ux * off], dir: dir - s * 3, len, w: o.wide * (0.52 - 0.14 * Math.abs(s)), bend: (hash(i + o.seed * 17, 442) - 0.5) * 16 });
  }
  blackFire(x, tongues, a);
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1;
    const off = side * o.wide * (1.05 + 0.75 * hash(i + o.seed * 17, 443));
    const from = o.len * (-0.25 + 0.6 * hash(i + o.seed * 17, 444));
    const to = from + o.len * (0.2 + 0.25 * hash(i + o.seed * 17, 445));
    const q = (r: number): Vec => [p[0] + ux * r - uy * off, p[1] + uy * r + ux * off];
    glowLine(c, q(from), q(to), i % 3 ? aura.core : aura.hot, 0.8 * a, true);
  }
}

/** A crown of his fire bursting up out of the floor at `at` (hero space): tongues fanning out from upright, up to `height` tall, `k` how far they have sprung up. */
export function crown(x: FxContext, at: V3, k: number, o: { height: number; fan?: number; n?: number; seed?: number; a?: number; w?: number }): void {
  const p = x.proj(at);
  const n = o.n ?? 9;
  const fan = o.fan ?? 66;
  const seed = o.seed ?? 0;
  const tongues: Tongue[] = [];
  for (let i = 0; i < n; i++) {
    const s = (i / (n - 1)) * 2 - 1;
    const len = o.height * k * (0.55 + 0.45 * hash(i + seed * 11, 451)) * (1 - 0.25 * Math.abs(s)) * (i % 2 ? 0.72 : 1);
    tongues.push({ at: [p[0] + s * 16, p[1] - 1 - Math.abs(s) * 2], dir: -90 + s * fan, len, w: (o.w ?? 14) * (0.75 + 0.4 * hash(i, 452)), bend: -s * len * 0.12 });
  }
  blackFire(x, tongues, o.a ?? 1);
}

/**
 * Force bursting off him in long slivers of light round `at` (screen), flat to the viewer: `k`
 * from 0 (just let go, close in and long) to 1 (spent, `radius` px out and thin). They fan out over
 * the top of him, down to the floor on either side, under the figure.
 */
export function outburst(x: FxContext, at: Vec, k: number, radius: number, n = 19): void {
  const { c, aura } = x;
  for (let i = 0; i < n; i++) {
    const th = rad(-196 + (212 * (i + 0.25 + 0.5 * hash(i, 461))) / n);
    const big = i % 3 === 1;
    const r1 = radius * (0.62 + 0.38 * Math.pow(k, 0.6)) * (big ? 1 : 0.7 + 0.2 * hash(i, 462));
    const long = radius * (big ? 0.5 : 0.32) * (1 - 0.65 * k);
    const steps = Math.ceil(long * 1.4);
    for (let j = 0; j <= steps; j++) {
      const f = j / steps;
      const r = r1 - long * (1 - f);
      const w = (big ? 3 : 2) * (1 - 0.6 * k) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + f * 0.94)), 0.8);
      for (let v = -w; v <= w; v += 0.6) c.glow(at[0] + Math.cos(th) * r - Math.sin(th) * v, at[1] + Math.sin(th) * r + Math.cos(th) * v, Math.abs(v) < w * 0.5 && f < 0.75 ? aura.hot : aura.core, 0.95 * (1 - 0.4 * k), true);
    }
  }
}

// ── The great crescent ───────────────────────────────────────────────────────────────────────

/** How far in from its cutting edge a crescent is whole, as a share of its width: beyond, it is torn into flames. */
const TORN = 0.64;
/** How many of those flames there are along it. */
const LICKS = 8;

/** A crescent on the screen: its middle, how far out its cutting edge runs across and up, from which angle to which (degrees, 0 to the right, 90 down, -90 up), and how wide its belly is. */
export interface Moon {
  at: Vec;
  rx: number;
  ry: number;
  from: number;
  to: number;
  thick: number;
  /** Its strength, and how far it has broken up (0 whole, 1 gone to slivers). */
  a?: number;
  shed?: number;
}

/**
 * A colossal crescent: white-hot along its cutting edge, a band of crimson, then a heart of
 * darkness streaked with light and torn into flames along its inner side. As it dies (`shed`) it
 * thins toward the edge and breaks into slivers. It lies under the figure, which stays whole.
 */
export function moon(x: FxContext, m: Moon, under = true): void {
  const { c, aura } = x;
  const a = m.a ?? 1;
  const shed = clamp(m.shed ?? 0, 0, 1);
  const thick = m.thick * (1 - shed * 0.45);
  const span = m.to - m.from;
  const warm = mixc(aura.hot, aura.core, 0.5);
  const wine = mixc(aura.core, CLOT, 0.55);
  const dusk = mixc(aura.edge, VOID, 0.45);
  const belly = curve(400, (t) => thick * Math.pow(Math.sin(Math.PI * (0.01 + 0.97 * Math.pow(t, 1.45))), 0.75));
  const fading = curve(400, (t) => 0.3 + 0.7 * Math.pow(t, 0.7));
  // How each of its flames is cut and each of its lanes streaked, worked out once.
  const cut = new Map<number, number>();
  const lanes = Array.from({ length: 34 }, (_, i) => ({ from: 0.12 + 0.5 * hash(i, 301), len: 0.18 + 0.3 * hash(i, 302), lit: hash(i, 303) < 0.45 }));
  const kept = Array.from({ length: 26 }, (_, i) => hash(i, 311) * 0.75);
  // Nothing of it lies nearer in, or further out, than this (as shares of the ellipse of its edge).
  const share = Math.max(1, thick) / Math.min(m.rx, m.ry);
  const near = Math.max(0.3, 0.9 - (TORN + 0.42) * share);
  const beyond = 1 + 0.085 * share;
  for (let py = Math.max(0, Math.floor(m.at[1] - m.ry * beyond)); py <= Math.min(c.h - 1, m.at[1] + m.ry * beyond); py++) {
    const dy = py + 0.5 - m.at[1];
    const sy = dy / m.ry;
    for (let px = Math.max(0, Math.floor(m.at[0] - m.rx * beyond)); px <= Math.min(c.w - 1, m.at[0] + m.rx * beyond); px++) {
      const dx = px + 0.5 - m.at[0];
      const sx = dx / m.rx;
      const r2 = sx * sx + sy * sy;
      if (r2 < near * near || r2 > beyond * beyond) continue;
      const rr = Math.sqrt(r2);
      // How far round it is, 0 where the swing began to 1 at the blade.
      let ang = (Math.atan2(sy, sx) * 180) / Math.PI - m.from;
      if (span > 0) while (ang < -20) ang += 360;
      else while (ang > 20) ang -= 360;
      const t = ang / span;
      if (t <= 0 || t >= 1) continue;
      const R = Math.sqrt(dx * dx + dy * dy) / rr;
      const edge = 0.9 + 0.1 * Math.sqrt(t);
      const deep = (edge - rr) * R;
      const f = deep / Math.max(1, read(belly, t));
      if (f < -0.085) continue;
      const fade = read(fading, t);
      if (f < 0) {
        // A loose thread of light flung off outside it.
        if (f < -0.05 && f > -0.085 && shed < 0.6) c.glow(px, py, aura.hot, 0.85 * a * fade * (1 - shed), under);
        continue;
      }
      // Torn into flames along its inner side, each blown back the way the blade came.
      const e0 = Math.max(0, f - TORN);
      const s = (t + e0 * 0.16) * LICKS + 0.4 * Math.sin(t * 17 + 1);
      const lick = Math.floor(s);
      let long = cut.get(lick);
      if (long === undefined) cut.set(lick, (long = 0.12 + 0.3 * hash(lick, 305)));
      const e = e0 / long;
      if (e >= 1) continue;
      const room = Math.pow(1 - e, 0.7);
      const across = s - lick;
      if (across > room) continue;
      // Pixels across the flame here, and from its own edge; it ends where it would be a mere thread.
      const cell = (rad(Math.abs(span)) * (R - deep)) / LICKS;
      if (e0 > 0 && room * cell < 2.5) continue;
      const rim = e0 > 0 ? Math.min(across, room - across) * cell : 99;
      // Broken up: only some lanes left, each shrinking toward the head.
      if (shed > 0 && (kept[Math.floor(f * 22)] as number) + 0.35 * t < shed * 0.95) continue;
      let col: RGB = VOID;
      let k = 0.92;
      if (f < 0.1) (col = aura.hot), (k = 1);
      else if (f < 0.17) (col = warm), (k = 1);
      else if (f < 0.33) (col = aura.core), (k = 0.96);
      else if (f < 0.4) (col = wine), (k = 0.95);
      else if (rim < 1.3) (col = aura.core), (k = 0.9);
      else if (rim < 2.8) col = CLOT;
      else {
        // Streaks of light running along the dark: some lanes have one, somewhere along the sweep.
        const i = Math.floor(f * 30);
        const lane = lanes[i] as (typeof lanes)[number];
        if (lane.lit && t > lane.from && t < lane.from + lane.len) col = i % 2 ? CLOT : dusk;
      }
      c.glow(px, py, col, k * a * fade, under);
    }
  }
}

// ── The floor breaking open ──────────────────────────────────────────────────────────────────

/** A black shard standing on the floor from `a` to its point `b` (screen), `wide` across half its foot: one face lit crimson, a white-hot ridge, the other face dark. */
function shard(c: Canvas, a: Vec, b: Vec, wide: number, aura: FxContext['aura'], k: number, under: boolean): void {
  const y0 = Math.round(a[1]);
  const rows = Math.max(1, Math.round(a[1] - b[1]));
  const lit = b[0] >= a[0] ? -1 : 1;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const mid = lerp(a[0], b[0], t);
    const w = Math.max(0.5, wide * (1 - t));
    for (let px = Math.ceil(mid - w - 0.5); px + 0.5 <= mid + w; px++) {
      const f = ((px + 0.5 - mid) / w) * lit;
      const col = f > 0.62 ? aura.core : f > 0.2 ? aura.hot : f > -0.15 ? aura.core : f > -0.62 ? CLOT : VOID;
      c.glow(px, y0 - r, col, k, under);
    }
  }
}

export interface Upheaval {
  /** 0 just struck to 1 rolled right out. */
  k: number;
  /** How far out the front ends, in pixels. */
  radius: number;
  /** How tall the shards stand at their tallest. */
  height: number;
  /** Which way round it opens: from and to, in degrees (0 ahead of him, 90 to his right); all round if left out. */
  arc?: readonly [number, number];
  /** Where on the floor it breaks open. */
  at?: V3;
  /** How many shards stand in each of its rows. */
  n?: number;
  /** Fades the whole of it out. */
  a?: number;
}

/**
 * The floor breaks open round a point: a front of force rolls out over it, cracks run after it, and
 * row upon row of black shards is thrown up as it passes and sinks again, with rubble flying.
 * Beyond him it passes behind him; near him, on the viewer's side, it stays low.
 */
export function upheaval(x: FxContext, o: Upheaval): void {
  const { c, cam, aura } = x;
  const at = o.at ?? [0, 0, 0];
  const k = clamp(o.k, 0, 1);
  const a = o.a ?? 1;
  const [th0, th1] = o.arc ?? [0, 360];
  const span = th1 - th0;
  const whole = span >= 360;
  const on = (r: number, deg: number, u = 0): V3 => [at[0] + Math.cos(rad(deg)) * r, u, at[2] + Math.sin(rad(deg)) * r];
  const far = (r: number, deg: number): boolean => x.behind(on(r, deg)) || Math.sin(rad(deg) + cam.yaw) <= 0;
  // The ends of a wedge taper off.
  const ends = (deg: number): number => (whole ? 1 : clamp(Math.min(deg - th0, th1 - deg) / (span * 0.16), 0, 1));
  const R = o.radius * (0.24 + 0.76 * Math.pow(k, 0.45));
  const fade = a * (1 - 0.55 * k * k);

  // The floor darkens inside it.
  const o0 = x.proj(at);
  const scorched = mixc(VOID, CLOT, 0.35);
  for (let py = -Math.ceil(R * 0.32); py <= R * 0.32; py++) {
    for (let px = -Math.ceil(R); px <= R; px++) {
      const d = Math.sqrt((px / R) ** 2 + (py / (R * 0.32)) ** 2);
      if (d > 0.93) continue;
      let e = 1;
      if (!whole) {
        const l = cam.local([px, 0, py / 0.32]);
        const deg = (Math.atan2(l[2], l[0]) * 180) / Math.PI;
        e = deg < th0 || deg > th1 ? 0 : ends(deg);
      }
      c.glow(o0[0] + px, o0[1] + py, d < 0.55 ? scorched : VOID, (0.5 - 0.25 * k) * a * e, true);
    }
  }

  // Cracks, jagged, burning brightest at the middle.
  const cracks = Math.max(5, Math.round((span / 360) * 13));
  for (let i = 0; i < cracks; i++) {
    const th = th0 + ((i + 0.2 + hash(i, 321) * 0.6) / cracks) * span;
    const long = R * (0.6 + 0.3 * hash(i, 322));
    let p = x.proj(on(6, th));
    const steps = 7;
    for (let s = 1; s <= steps; s++) {
      const q = x.proj(on(6 + ((long - 6) * s) / steps, th + (hash(i * 7 + s, 323) - 0.5) * 17));
      const under = far(long / 2, th);
      glowLine(c, [p[0], p[1] + 1], [q[0], q[1] + 1], aura.core, 0.75 * fade, under);
      glowLine(c, p, q, s < 4 ? mixc(aura.hot, aura.core, k * 0.8) : aura.core, (1.05 - s / 11) * fade, under);
      if (s < 4) glowLine(c, [p[0] + 1, p[1]], [q[0] + 1, q[1]], aura.core, 0.7 * fade, under);
      p = q;
    }
  }

  // The front: a white-hot lip, crimson behind it, dying away inward.
  const n = Math.ceil((R * 7 * span) / 360);
  const lip = 1 - k * 0.5;
  const bands: [number, RGB, number][] = [[0, aura.hot, 1], [2.2, aura.hot, 0.95], [4.6, mixc(aura.hot, aura.core, 0.6), 0.9], [7, aura.core, 0.85], [9.5, aura.core, 0.7], [12.5, CLOT, 0.6], [16, aura.edge, 0.34], [20, aura.edge, 0.2]];
  for (let i = 0; i <= n; i++) {
    const th = th0 + (i / n) * span;
    const under = far(R, th);
    const e = ends(th) * fade;
    const p = x.proj(on(R, th));
    for (const [r, col, al] of bands) {
      const f = 1 - (r * (0.6 + 0.6 * lip)) / R;
      c.glow(lerp(o0[0], p[0], f), lerp(o0[1], p[1], f), col, al * e, under);
    }
    // It stands up off the floor as a low wall of light.
    const wall = 7 * lip * (0.6 + 0.4 * Math.sin(th * 0.21 + hash(Math.floor(th / 9), 331) * 6));
    for (let u = 1; u <= wall; u++) c.glow(p[0], p[1] - u, u < wall * 0.4 ? aura.hot : aura.core, (0.8 - (u / wall) * 0.5) * e, under);
  }

  // The shards, row by row as the front passes, the far ones first.
  const rows: [number, number, number][] = [[0.3, 0.62, -0.1], [0.58, 0.84, 0.12], [0.88, 1, 0.46]];
  const all: { a: Vec; b: Vec; w: number; z: number; under: boolean; k: number }[] = [];
  rows.forEach(([rr, tall, starts], j) => {
    // Up fast as the front reaches it, a moment at full height, then down.
    const since = (k - starts) / 0.55;
    if (since <= 0 || since >= 1) return;
    const up = since < 0.3 ? Math.sin((since / 0.3) * (Math.PI / 2)) : Math.cos(((since - 0.3) / 0.7) * (Math.PI / 2));
    const count = Math.max(3, Math.round(((o.n ?? 15) * (0.55 + rr * 0.55) * span) / 360));
    for (let i = 0; i < count; i++) {
      const key = i + j * 37;
      const th = th0 + ((i + 0.5 + (hash(key, 341) - 0.5) * 0.7) / count) * span;
      const r = o.radius * rr * (0.93 + 0.1 * hash(key, 342));
      const foot = on(r, th);
      const p = x.proj(foot);
      const near = Math.sin(rad(th) + cam.yaw);
      let h = o.height * tall * (0.5 + 0.5 * hash(key, 343)) * up * (0.6 + 0.4 * ends(th));
      // On the viewer's side, right before him, they stay below his knees.
      if (near > 0 && Math.abs(p[0] - o0[0]) < 46) h = Math.min(h, (p[1] - o0[1]) * 0.8 + 5);
      if (h < 7) continue;
      const lean = Math.min(r, h * 0.55);
      const q = x.proj(on(r + lean, th, h));
      // Never past where the front ends.
      const stop = o.radius + 6;
      const b: Vec = [clamp(q[0], o0[0] - stop, o0[0] + stop), q[1]];
      all.push({ a: p, b, w: 2.4 + h * 0.12, z: x.depth(foot), under: far(r, th), k: a });
    }
  });
  all.sort((p, q) => p.z - q.z);
  for (const s of all) {
    shard(c, s.a, s.b, s.w, aura, s.k, s.under);
    puff(c, s.a[0], s.a[1] - 1, 2.4 + s.w * 0.25, DUST_DARK, 0.5 * s.k, s.under);
  }

  // Slabs of the floor thrown up, their lit tops and dark undersides, each trailing grit.
  const stones = Math.round((22 * span) / 360) + 5;
  for (let i = 0; i < stones; i++) {
    const th = th0 + hash(i, 351) * span;
    const r = o.radius * (0.22 + 0.66 * hash(i, 352)) * (0.6 + 0.4 * k);
    const u = 4 * k * (1 - k) * (22 + 56 * hash(i, 353)) + 1;
    const p = x.proj(on(r, th, u));
    const under = far(r, th);
    const head = x.proj(x.rig.head.o);
    if (!under && (Math.abs(p[0] - o0[0]) < 20 || Math.hypot(p[0] - head[0], p[1] - head[1]) < 22)) continue;
    rock(c, p, 1.4 + 2.6 * hash(i, 354), a, under);
  }
}

/** A lump of broken floor about `r` across half its width: a lit face, a shaded one, a dark underside. */
function rock(c: Canvas, p: Vec, r: number, k: number, under: boolean): void {
  const R = Math.max(1.2, r);
  const x0 = Math.round(p[0]);
  const y0 = Math.round(p[1]);
  for (let y = -Math.ceil(R); y <= R; y++) {
    for (let px = -Math.ceil(R * 1.2); px <= R * 1.2; px++) {
      // A cut stone: a square with its corners knocked off, leaning a little.
      const u = px + y * 0.25;
      if (Math.abs(u) > R * 1.1 || Math.abs(y) > R * 0.9 || Math.abs(u) + Math.abs(y) > R * 1.55) continue;
      const col: RGB = y < -R * 0.35 ? (u < R * 0.3 ? [158, 140, 124] : [118, 102, 96]) : u + y * 0.4 < 0 ? [98, 82, 82] : [54, 42, 50];
      c.glow(x0 + px, y0 + y, col, k, under);
    }
  }
}

// ── The blade ────────────────────────────────────────────────────────────────────────────────

/** A point `along` the blade (0 at the guard, 1 at the tip) on the screen. */
export function onBlade(x: FxContext, along: number): Vec {
  const w = x.rig.weapon;
  return x.proj(add3(w.o, w.u, 9 + 55 * along));
}

/**
 * His fire on the blade (strength `k`): black tongues with burning edges streaming up off it (or
 * back along `dir`, in degrees on the screen), `len` long, under the figure so the steel shows
 * whole; and light filling the blade itself from the guard to `fill` of its length, with a spark
 * where it has got to. `seed` changes the flames from frame to frame.
 */
export function sheathe(x: FxContext, k: number, o: { fill?: number; len?: number; dir?: number; seed?: number; n?: number } = {}): void {
  const { c, aura } = x;
  const n = o.n ?? 5;
  const seed = o.seed ?? 0;
  const len = (o.len ?? 22) * k;
  // What has bitten into the floor is out of sight.
  const w = x.rig.weapon;
  const floor = w.u[1] < -0.05 ? clamp((w.o[1] / -w.u[1] - 9) / 55, 0, 1) : 1;
  if (len > 3 && floor > 0.15) {
    const tongues: Tongue[] = [];
    for (let i = 0; i < n; i++) {
      const s = (i + 0.4) / n;
      const p = onBlade(x, s * Math.min(0.96, floor - 0.08));
      const l = len * (0.55 + 0.75 * hash(i + seed * 13, 401)) * (0.7 + 0.5 * s);
      tongues.push({ at: p, dir: (o.dir ?? -90) + (hash(i + seed * 13, 402) - 0.5) * 30, len: l, w: 4.5 + 5 * k * (0.7 + 0.5 * hash(i, 403)), bend: (hash(i + seed * 13, 404) - 0.5) * l * 0.5, taper: 1.1, wave: Math.min(4, l * 0.1) });
    }
    blackFire(x, tongues, clamp(0.5 + k * 0.5, 0, 1));
  }
  const fill = clamp(Math.min(o.fill ?? 0, floor), 0, 1);
  if (fill <= 0) return;
  const a = onBlade(x, 0);
  const b = onBlade(x, fill);
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const nx = -(b[1] - a[1]) / d;
  const ny = (b[0] - a[0]) / d;
  // Seen from behind, his body hides what of it is before him.
  const hip = x.proj(x.rig.pelvis.o);
  const head = x.proj(x.rig.head.o);
  const hidden = (p: Vec, t: number): boolean => x.behind(add3(w.o, w.u, 9 + 55 * fill * t)) && (Math.hypot(p[0] - head[0], p[1] - head[1]) < 19 || (Math.abs(p[0] - hip[0]) < 13 && p[1] > head[1] && p[1] < hip[1] + 24));
  // Solid light, white-hot down its middle, tapering to its head.
  const half = 3.4;
  const warm = mixc(aura.hot, aura.core, 0.5);
  for (let i = 0; i <= d * 1.5; i++) {
    const t = i / (d * 1.5);
    const w = half * Math.min(1, (1 - t) * d * 0.16 + 0.2);
    for (let v = -w; v <= w; v += 0.5) {
      const f = Math.abs(v) / half;
      const p: Vec = [lerp(a[0], b[0], t) + nx * v, lerp(a[1], b[1], t) + ny * v];
      if (hidden(p, t)) continue;
      c.glow(p[0], p[1], f < 0.34 ? aura.hot : f < 0.62 ? warm : aura.core, f < 0.62 ? 0.95 : 0.7);
    }
  }
  if (fill < Math.min(0.98, floor) && !hidden(b, 1)) starburst(c, b, 0.55 + 0.3 * k, aura.hot, aura.core, 1);
}

/**
 * Force drawn in from all around to a point (`to`, screen) and swallowed there: `n` streams, from
 * `reach` px out at most, each curling in, drawn to a point at both ends and brightest at its
 * head. `run` (0 to 1, advance it every frame) carries them in.
 */
export function gather(x: FxContext, to: Vec, o: { n: number; reach: number; run: number; a?: number; wide?: number; curl?: number }): void {
  const { c, aura } = x;
  const warm = mixc(aura.hot, aura.core, 0.45);
  for (let i = 0; i < o.n; i++) {
    const th0 = ((i + hash(i, 411) * 0.6) / o.n) * Math.PI * 2;
    const t = (hash(i, 412) + o.run) % 1;
    if (t < 0.07) continue;
    // How far out its head is, and its tail beyond it.
    const s0 = 1 - Math.pow(t, 0.8);
    const s1 = Math.min(1.12, s0 + 0.3 + 0.22 * t);
    const steps = Math.ceil(o.reach * (s1 - s0) * 1.7);
    const k = (o.a ?? 1) * clamp(t * 4, 0, 1);
    for (const layer of [0, 1]) {
      for (let j = steps; j >= 0; j--) {
        const f = j / steps;
        const s = lerp(s0, s1, f);
        const r = 5 + (o.reach - 5) * s;
        const th = th0 + s * (o.curl ?? 1.5);
        const p: Vec = [to[0] + Math.cos(th) * r, to[1] + Math.sin(th) * r * 0.82];
        const w = (o.wide ?? 2) * Math.pow(Math.sin(Math.PI * clamp(0.06 + f * 0.94, 0, 1)), 0.7) * (1.15 - 0.6 * f);
        if (layer === 0) puff(c, p[0], p[1], w + 1, f < 0.5 ? CLOT : aura.edge, 0.5 * k * (1 - f * 0.6), true);
        else for (let v = -w; v <= w; v += 0.6) c.glow(p[0], p[1] + v, f < 0.16 || (f < 0.34 && Math.abs(v) < w * 0.5) ? aura.hot : f < 0.4 ? warm : f < 0.8 ? aura.core : mixc(aura.core, aura.edge, 0.5), (1 - f * 0.4) * k, true);
      }
    }
  }
}

/**
 * Steel ringing as the guard snaps up: a hard flash at `p`, a point of the blade, and off the side
 * of it away from him two crescents of force springing outward with long sparks between them, so
 * his face stays clear.
 */
export function ringing(x: FxContext, p: Vec): void {
  const { c, aura } = x;
  const head = x.proj(x.rig.head.o);
  const out = Math.atan2(p[1] - head[1], p[0] - head[0]);
  const warm = mixc(aura.hot, aura.core, 0.45);
  for (const [R, half, w] of [[30, 82, 5], [44, 58, 3.4]] as [number, number, number][]) {
    const n = Math.ceil(R * rad(half) * 3);
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * 2 - 1;
      const th = out + rad(half) * s;
      const thick = w * Math.pow(1 - s * s, 0.7);
      for (let v = 0; v <= thick; v += 0.5) c.glow(p[0] + Math.cos(th) * (R - v), p[1] + Math.sin(th) * (R - v), v < thick * 0.45 ? aura.hot : aura.core, 0.95);
    }
  }
  for (let i = 0; i < 9; i++) {
    const th = out + rad(((i + 0.5 * hash(i, 431)) / 8) * 170 - 88);
    const r0 = 49 + 5 * hash(i, 432);
    const r1 = r0 + (i % 2 ? 11 : 25) * (0.75 + 0.4 * hash(i, 433));
    const n = Math.ceil((r1 - r0) * 1.6);
    for (let j = 0; j <= n; j++) {
      const f = j / n;
      const r = lerp(r0, r1, f);
      const w = 1.7 * Math.pow(1 - f, 0.8);
      for (let v = -w; v <= w; v += 0.6) c.glow(p[0] + Math.cos(th) * r - Math.sin(th) * v, p[1] + Math.sin(th) * r + Math.cos(th) * v, f < 0.25 ? aura.hot : f < 0.5 ? warm : aura.core, 0.95);
    }
  }
  starburst(c, p, 1.7, aura.hot, aura.core, 1);
}

/**
 * The strain on the floor under him (`k` 0 to 1): cracks creeping out from his feet, glowing, and
 * chips of stone lifting off it, higher as it grows. `bob` moves the chips up and down.
 */
export function strain(x: FxContext, k: number, bob = 0): void {
  const { c, cam, aura } = x;
  if (k <= 0) return;
  const R = 16 + 50 * k;
  const o = x.rig.pelvis.o;
  const on = (r: number, th: number, u = 0): V3 => [o[0] + Math.cos(th) * r, u, Math.sin(th) * r];
  for (let i = 0; i < 9; i++) {
    const th = ((i + hash(i, 421) * 0.7) / 9) * Math.PI * 2;
    const long = R * (0.6 + 0.4 * hash(i, 422));
    let p = x.proj(on(8, th));
    for (let s = 1; s <= 5; s++) {
      const q = x.proj(on(8 + ((long - 8) * s) / 5, th + (hash(i * 5 + s, 423) - 0.5) * 0.5));
      glowLine(c, [p[0], p[1] + 1], [q[0], q[1] + 1], CLOT, 0.9, true);
      glowLine(c, p, q, s < 3 ? mixc(aura.hot, aura.core, 0.6) : aura.core, (1 - s * 0.13) * (0.5 + 0.5 * k), true);
      p = q;
    }
  }
  for (let i = 0; i < 12; i++) {
    const th = hash(i, 424) * Math.PI * 2;
    const r = 20 + (R - 12) * hash(i, 425);
    const u = k * (6 + 40 * hash(i, 426)) + Math.sin((bob + hash(i, 427)) * Math.PI * 2) * 2.5;
    if (u < 3) continue;
    const p = x.proj(on(r, th, u));
    const under = Math.sin(th + cam.yaw) <= 0;
    if (!under && Math.abs(p[0] - x.proj(o)[0]) < 15) continue;
    rock(c, p, 1.5 + 2 * hash(i, 428), 0.95, under);
  }
}

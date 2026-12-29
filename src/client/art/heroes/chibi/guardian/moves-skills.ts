/**
 * The Guardian's skills, in the chibi pose format (rig.ts, ChibiPose), with effects of their own
 * painted through `fx.extra`. Wind-up frames come first; with no server wind-up they take 0.06 s
 * each and the rest share the clip's seconds. A weapon skill's clip is named after its hotbar slot
 * (`special` Flash, `q` Dawnbreak, `e` Dawnglide, `r` Shield's Up!, `ult` Luminaire).
 *
 *   cast       8  (2 wind-up) role skills (Challenge, Rallying Bulwark) and the Elixir: the
 *                 sword's flat struck on the shield's rim with a clang and a ring of light, then a
 *                 rallying raise of the sword high out to her right, rays of light off its point
 *   special   10  (2 wind-up) Flash: the sword drawn low, then thrust straight up over her head, her
 *                 eyes shut against her own light; a great four-pointed flare bursts at its point,
 *                 its long rays fly on outward as needles of light and a round halo opens from it
 *   q         10  (2 wind-up) Dawnbreak: up off the floor with the sword turned point down, then
 *                 down on a knee, driving it into the floor: light splits the floor in fissures all
 *                 round, a broad ring rolls out over it as far as the skill hits, and shafts of light
 *                 stand up out of it, the tallest twice her height
 *   e          9  (1 wind-up) Dawnglide: upright and at ease a hand's breadth over the floor, the
 *                 shield leading and one toe trailing, a wave in the kite's own shape before her and
 *                 two ribbons of gold light wound round one another behind; she alights on one toe
 *   r         10  (1 wind-up) Shield's Up!: the shield planted before her; a great shield of light,
 *                 blue with a white tower and a gold sun, rises over it, twice her height, and wings
 *                 of light open wide behind her; a bar of white runs down the shield, and it all fades
 *                 (the game draws the dome that then stays)
 *   ult       14  (3 wind-up) Luminaire: light gathers on the sword as she raises it high beside
 *                 her head through the 0.6 s wind-up, the shield lowered at her side; then she thrusts
 *                 it up and long rays of light burst out all round her as light floods far out over
 *                 the floor, and she sweeps it down before her in a bright arc and into her guard
 *
 * Her light is gold and white with a pale blue edge (the design's aura). As white light fades it
 * cools to gold rather than thinning to grey over the floor. Every clip that gives way to the battle
 * stance eases into it at the end (moves-core's `settle`).
 */
import type { RGB, Vec } from '../../paint.js';
import { rays } from '../fx.js';
import { mixc, scanPoly } from '../raster.js';
import { add3, at3, type ChibiPose, clamp, DEPTH, type FxContext, lerp, pose, rad, type V3 } from '../rig.js';
import { heaterOutline, roundOutline, starOutline } from '../shield.js';
import { GUARDIAN, KITE_SHAPE } from './design.js';
import { fromReady, READY, settle } from './moves-core.js';

const S = READY;

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

export type Extra = (x: FxContext) => void;

/** The pale blue fringe of her light, along the outer edge of the rings she sends over the floor. */
export const SKY: RGB = [168, 212, 255];

/** Runs several extra painters in turn. */
export const both =
  (...fs: Extra[]): Extra =>
  (x) => {
    for (const f of fs) f(x);
  };

/** Is a pixel on the head (within its circle on screen)? Effects over the figure keep off her face. */
export const onHead = (x: FxContext, px: number, py: number): boolean => {
  if (head?.x !== x) head = { x, at: x.proj(x.rig.head.o) };
  const dx = px - head.at[0];
  const dy = py - head.at[1] + 1;
  return dx * dx + dy * dy < 144;
};

/** Where the head is on screen in the frame being painted (asked for at every pixel of light over her, so worked out once a frame). */
let head: { x: FxContext; at: Vec } | null = null;

/**
 * A beam of light on screen from `P` to `Q`, `w0` wide at its start and `w1` at its end: white-hot
 * where it starts, gold and fading to nothing as it goes, soft where it crosses the figure and never on the
 * face (`under`: behind the figure).
 */
export function ray(x: FxContext, P: Vec, Q: Vec, w0: number, w1: number, k: number, under: boolean): void {
  const { c, aura } = x;
  const d: Vec = [Q[0] - P[0], Q[1] - P[1]];
  const L = Math.hypot(d[0], d[1]);
  if (L < 1) return;
  const m: Vec = [-d[1] / L / 2, d[0] / L / 2];
  const pts: Vec[] = [
    [P[0] + m[0] * w0, P[1] + m[1] * w0],
    [Q[0] + m[0] * w1, Q[1] + m[1] * w1],
    [Q[0] - m[0] * w1, Q[1] - m[1] * w1],
    [P[0] - m[0] * w0, P[1] - m[1] * w0],
  ];
  const put = (px: number, py: number, col: RGB, a: number): void => {
    if (!under && onHead(x, px, py)) return;
    c.glow(px, py, col, !under && c.opaque(Math.floor(px), Math.floor(py)) ? a * 0.45 : a, under);
  };
  scanPoly(pts, c.w, c.h, (px, py) => {
    const t = clamp(((px + 0.5 - P[0]) * d[0] + (py + 0.5 - P[1]) * d[1]) / (L * L), 0, 1);
    put(px, py, t < 0.35 ? mixc(aura.hot, aura.core, t / 0.35) : aura.core, k * 0.78 * (1 - t));
  });
  for (let i = 0; i <= L * 0.8; i++) put(P[0] + (d[0] * i) / L, P[1] + (d[1] * i) / L, aura.hot, k * 0.85 * (1 - i / L));
}

/**
 * A flare: a four-pointed star of light on screen round `P`, its points `rx` out to either side and
 * `ry` up and down, drawn in between them as a lens draws a light too bright for it: a white heart
 * running out into its points, gold round it; `k` its strength. Never on her face.
 */
function flare(x: FxContext, P: Vec, rx: number, ry: number, k: number, under = false): void {
  const { c, aura } = x;
  if (rx < 2 || ry < 2 || k <= 0) return;
  // As it fades its white goes to gold, not to grey.
  const hot = mixc(aura.hot, aura.core, clamp(1 - k, 0, 0.8));
  const warm = mixc(hot, aura.core, 0.45);
  for (let py = Math.ceil(P[1] - ry); py <= P[1] + ry; py++) {
    const v = Math.pow(Math.abs(py + 0.5 - P[1]) / ry, 0.42);
    for (let px = Math.ceil(P[0] - rx); px <= P[0] + rx; px++) {
      const q = v + Math.pow(Math.abs(px + 0.5 - P[0]) / rx, 0.42);
      if (q > 1.06 || (!under && onHead(x, px, py))) continue;
      if (q < 0.82) c.glow(px, py, hot, k, under);
      else if (q < 0.92) c.glow(px, py, warm, 0.92 * k, under);
      else c.glow(px, py, aura.core, 0.6 * k, under);
    }
  }
}

/** A needle of light on screen from `P` to `Q`, pointed at both ends and `wide` across a third of the way along, gold with a white core (`cool` turns the white to gold as it fades), under the figure. */
function needle(x: FxContext, P: Vec, Q: Vec, wide: number, k: number, cool = 0): void {
  const { c, aura } = x;
  const d: Vec = [Q[0] - P[0], Q[1] - P[1]];
  const L = Math.hypot(d[0], d[1]);
  if (L < 6 || k <= 0) return;
  const m: Vec = [-d[1] / L / 2, d[0] / L / 2];
  const put = (w: number, end: number, col: RGB, a: number): void => {
    const at = (t: number, s: number): Vec => [P[0] + d[0] * t + m[0] * w * s, P[1] + d[1] * t + m[1] * w * s];
    scanPoly([P, at(0.18, 0.8), at(0.36, 1), at(0.6, 0.8), at(end, 0), at(0.6, -0.8), at(0.36, -1), at(0.18, -0.8)], c.w, c.h, (px, py) => c.glow(px, py, col, a * k, true));
  };
  put(wide, 1, aura.core, 0.62);
  put(wide * 0.42, 0.86, mixc(aura.hot, aura.core, cool), 0.95);
}

/** The kite shield's outline (as design.ts cuts it), for the light it throws off. */
const KITE = heaterOutline(KITE_SHAPE);

/** A kite wave's bands from its outer edge in, as shares of its size: a pale blue fringe, the white-hot front, gold cooling inward. */
const WAVE: readonly [number, number, RGB, number][] = [
  [1.1, 1.05, SKY, 0.45],
  [1.02, 0.93, GUARDIAN.aura.hot, 1],
  [0.93, 0.86, mixc(GUARDIAN.aura.hot, GUARDIAN.aura.core, 0.5), 0.95],
  [0.86, 0.72, GUARDIAN.aura.core, 0.8],
  [0.72, 0.58, GUARDIAN.aura.core, 0.45],
];

/**
 * A wave of light in the kite's own shape standing across the way she faces, `d` ahead of the
 * shield and `size` times as large, its point skimming the floor; `a` its strength. Its middle is
 * thin, every other pixel, so what it passes shows through. One that flies (`flown`, from 0, just
 * thrown, to 1, there) and comes toward the viewer would only grow where it stands: it runs down
 * the screen instead, as far as it has flown over the floor, its point leading, and tips over
 * toward the viewer as it goes, so it leaves her and lies out ahead of her feet.
 */
export function kiteWave(x: FxContext, d: number, size: number, a: number, flown?: number): void {
  const { c, cam, rig } = x;
  const g = rig.offhand.o;
  const o: V3 = [g[0] + d, Math.max(g[1], -KITE_SHAPE.bottom * size + 1), g[2] * clamp(1 - d / 60, 0, 1)];
  const under = x.behind(o);
  let at = (u: number, v: number): Vec => x.proj(add3(o, [0, u * size, v * size]));
  if (flown !== undefined && cam.view === 'front') {
    const tall = size * lerp(0.95, 0.66, flown);
    const mid: Vec = [x.proj(o)[0], cam.ay + o[0] * 0.8 + KITE_SHAPE.bottom * tall];
    at = (u, v) => [mid[0] - v * size, mid[1] - u * tall];
  }
  const outline = (k: number): Vec[] => KITE.map(([u, v]) => at(u * k, v * k));
  const put = (pts: Vec[], col: RGB, al: number, sparse: boolean): void =>
    scanPoly(pts, c.w, c.h, (px, py) => {
      if ((sparse && (px + py) % 2 !== 0) || (!under && onHead(x, px, py))) return;
      c.glow(px, py, col, !under && c.opaque(px, py) ? al * 0.45 : al, under);
    });
  put(outline(0.58), GUARDIAN.aura.core, 0.4 * a, true);
  // As it fades its white goes to gold, not to grey.
  for (const [k0, k1, tint, al] of WAVE) {
    const col = mixc(tint, GUARDIAN.aura.core, clamp((1 - a) * 0.9, 0, 0.7));
    const outer = outline(k0);
    const inner = outline(k1);
    outer.forEach((p, i) => {
      const j = (i + 1) % outer.length;
      put([p, outer[j] as Vec, inner[j] as Vec, inner[i] as Vec], col, al * a, false);
    });
  }
}

/**
 * A ring of light rung off the sword where it strikes the shield's rim (`k` from 0, just struck,
 * to 1, spread out and fading): a white-hot ring with a gold sheath and a pale blue fringe,
 * squashed a little as it spreads, kept off her face.
 */
const ringOfLight =
  (k: number): Extra =>
  (x) => {
    const { c, rig, aura } = x;
    const w = rig.weapon;
    const p = x.proj(add3(w.o, w.u, 6 + 37 * 0.45));
    const R = 6 + 34 * k;
    const fade = 1 - k * 0.7;
    const n = Math.ceil(R * 7);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      for (const [dr, col, a] of [[0, aura.hot, 0.95], [1, aura.core, 0.75], [2.2, SKY, 0.45]] as [number, RGB, number][]) {
        const px = p[0] + Math.cos(th) * (R + dr);
        const py = p[1] + Math.sin(th) * (R + dr) * 0.78;
        if (onHead(x, px, py)) continue;
        c.glow(px, py, col, a * fade);
      }
    }
  };

/**
 * Light gathering on the sword's point (`k` 0, far out, to 1, arrived): motes of gold streaming
 * in toward it from all round along curving paths, each a bright head with a tapering tail; a
 * star at the point growing from a spark (about 3 pixels across) to a four-pointed star (about 9);
 * and a faint pillar of light rising over the point as the light builds.
 */
export const gather =
  (k: number): Extra =>
  (x) => {
    const { c, tip, aura, hash } = x;
    const P = x.proj(tip);
    // The pillar: a soft column over the point, brightest at its foot, fading upward.
    const tall = 10 + 22 * k;
    for (let dy = 2; dy < tall; dy++) {
      const f = 1 - dy / tall;
      const a = 0.3 * k * f;
      c.glow(P[0], P[1] - dy, aura.hot, a * 1.4, true);
      c.glow(P[0] - 1, P[1] - dy, aura.core, a, true);
      c.glow(P[0] + 1, P[1] - dy, aura.core, a, true);
    }
    for (let i = 0; i < 18; i++) {
      const delay = hash(i, 121) * 0.45;
      const at = (kk: number): Vec => {
        const t = clamp((kk - delay) / (1 - delay), 0, 1);
        const th = (i / 18) * Math.PI * 2 + hash(i, 122) + t * 1.2;
        const R = 40 * Math.pow(1 - t, 0.8) + 3;
        return [P[0] + Math.cos(th) * R, P[1] + Math.sin(th) * R * 0.8];
      };
      const t = clamp((k - delay) / (1 - delay), 0, 1);
      if (t >= 0.96) continue;
      // Before it sets off a mote glimmers where it waits, far out.
      const head = at(Math.max(k, delay + 0.04));
      for (let j = 4; j >= 1; j--) {
        const q = at(k - j * 0.06);
        c.glow(q[0], q[1], j > 2 ? aura.edge : aura.core, 0.75 - j * 0.14);
      }
      c.glow(head[0], head[1], aura.hot, 1);
      c.glow(head[0] + 1, head[1], aura.core, 0.85);
      c.glow(head[0], head[1] + 1, aura.core, 0.8);
      c.glow(head[0] + 1, head[1] + 1, aura.core, 0.6);
    }
    // The star at the point: a white heart, four long rays and four short ones, a gold halo.
    const r = 1.5 + 3 * k;
    for (let d = -Math.ceil(r); d <= Math.ceil(r); d++) {
      const a = Math.max(0, 1 - Math.abs(d) / (r + 0.5));
      c.glow(P[0] + d, P[1], aura.hot, a);
      c.glow(P[0], P[1] + d, aura.hot, a);
    }
    const q = Math.round(r * 0.45);
    for (let d = 1; d <= q; d++) for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) c.glow(P[0] + sx * d, P[1] + sy * d, aura.core, 0.8 * (1 - d / (q + 1)));
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) <= 2) c.glow(P[0] + dx, P[1] + dy, Math.abs(dx) + Math.abs(dy) < 2 ? aura.hot : aura.core, 0.6 + 0.4 * k);
  };

/** Rays bursting from the sword's point (on top of the pose's own `fx.rays`), `k` their strength, turned `spin` degrees. */
export const tipRays =
  (k: number, spin: number, len = 26): Extra =>
  (x) =>
    rays(x, x.tip, k, { n: 10, len, spin, skip: (px, py) => onHead(x, px, py) });

/** The flood's rolling front, in pixels in from its edge: a pale blue fringe, a white-hot lip, then broad gold. */
const FRONT: readonly [number, RGB, number][] = [[-3, SKY, 0.4], ...Array.from({ length: 4 }, (_, i): [number, RGB, number] => [i, GUARDIAN.aura.hot, 0.8]), ...Array.from({ length: 12 }, (_, i): [number, RGB, number] => [4 + i, GUARDIAN.aura.core, 0.7 - i * 0.045])];

/**
 * Beams of light bursting out all round her chest, from behind her, or round the sword's point
 * (`at`), `n` of them about `len` long, every other one shorter, each opening out and fading to
 * nothing; `k` their strength, `spin` turns them (degrees: advance it and they wheel).
 */
export const sunburst =
  (at: 'body' | 'main', k: number, spin: number, n: number, len: number): Extra =>
  (x) => {
    const { rig, hash } = x;
    const body = at === 'body';
    const P = x.proj(body ? add3(rig.chest.o, rig.chest.u, 15) : x.tip);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2 + (spin * Math.PI) / 180;
      const r0 = body ? 10 : 3;
      const r1 = r0 + len * (i % 2 ? 0.62 : 1) * (0.9 + 0.2 * hash(i, 171));
      const u: Vec = [Math.cos(th), Math.sin(th)];
      ray(x, [P[0] + u[0] * r0, P[1] + u[1] * r0], [P[0] + u[0] * r1, P[1] + u[1] * r1], body ? 4 : 1.6, (i % 2 ? 0.1 : 0.15) * len, k, body);
    }
  };

/**
 * Light flooding out over the floor from under her (`k` 0 to 1 as it spreads): a broad pool of
 * gold with a bright rolling front and a pale blue fringe, its near half over her feet.
 */
const flood =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
    const R = 20 + 112 * k;
    const fade = 1 - k * 0.6;
    const n = Math.ceil(R * 8);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      const front = Math.sin(th + cam.yaw) > 0;
      for (const [dr, col, a] of FRONT) {
        const p = x.proj([g[0] + Math.cos(th) * (R - dr), 0, g[2] + Math.sin(th) * (R - dr)]);
        c.glow(p[0], p[1], col, a * fade, !front);
      }
    }
    // The pool inside the front: soft, every other pixel, so the floor shows through.
    const C = x.proj(g);
    const rx = Math.ceil(R * 0.95);
    const ry = Math.ceil(R * 0.95 * 0.32);
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        if ((dx + dy) % 2 !== 0) continue;
        const d = (dx / rx) ** 2 + (dy / Math.max(1, ry)) ** 2;
        if (d > 1) continue;
        c.glow(C[0] + dx, C[1] + dy, aura.core, 0.22 * fade * (1 - d * 0.5), true);
      }
    }
  };

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/** Feet planted wide for the role skills. */
const PLANT = { footF: [10, 0, 7] as const, footB: [-10, 0, 6.5] as const };

/** The strike: the sword's flat brought down across the top of the raised shield. */
const STRIKE: ChibiPose = pose(S, { y: 6, lean: 8, twist: 4, head: 3, look: -2, ...PLANT, handF: [9, 6, 6], weapon: 84, roll: -40, yaw: -50, handB: [10, 14, 14], elbowB: [0.5, -0.2, 0.4], yawB: -40, rollB: 10, weaponB: 0, face: 'shout', wind: 0.3 });

/** The rally: the sword raised high out to her right, point up, the shield arm swept down and out, head up. */
const RALLY: ChibiPose = pose(S, { y: 2, lean: -6, twist: -4, head: -8, look: 2, ...PLANT, handF: [-6, -9, 14], weapon: -4, roll: 16, yaw: 0, handB: [4, 16, 10], elbowB: [0.5, -0.2, 0.4], yawB: -40, rollB: -10, weaponB: 0, face: 'shout', wind: 0.4, lift: 0.35 });

const cast: ChibiPose[] = [
  // Gather: the shield brought up before her, the sword drawn back high on her right.
  fromReady(pose(S, { y: 5, lean: 2, twist: -10, head: 0, ...PLANT, handF: [-4, -2, 12], weapon: -30, roll: 30, yaw: -10, handB: [10, 14, 14], elbowB: [0.5, -0.2, 0.4], yawB: -40, rollB: 10, face: 'grit', fx: { runeB: 0.15, rune: 0.3 } }), 0.6),
  pose(S, { y: 5, lean: 0, twist: -16, head: -2, ...PLANT, handF: [-6, -6, 13], weapon: -40, roll: 34, yaw: -12, handB: [10, 14, 14], elbowB: [0.5, -0.2, 0.4], yawB: -40, rollB: 10, face: 'grit', lift: 0.2, fx: { runeB: 0.2, rune: 0.6, aura: 0.3 } }),
  // Struck: a clang, and a ring of light rung off the rim.
  pose(STRIKE, { phase: 0.15, fx: { clang: 1, runeB: 0.35, rune: 1, aura: 0.5, circle: 0.4, extra: ringOfLight(0) } }),
  pose(STRIKE, { y: 6.5, lean: 9, phase: 0.3, face: 'grit', fx: { clang: 0.3, runeB: 0.25, rune: 0.8, aura: 0.6, circle: 0.7, extra: ringOfLight(0.45) } }),
  // The rally: the sword swept up high, rays bursting off its point.
  pose(RALLY, { y: 3, lean: -3, head: -5, handF: [-3, -6, 13], weapon: -14, phase: 0.45, fx: { smear: { from: 84, roll: -40, yaw: -50, width: 0.5 }, rune: 1, aura: 0.8, circle: 1, extra: ringOfLight(0.85) } }),
  pose(RALLY, { phase: 0.6, fx: { rune: 1, aura: 1, circle: 1, extra: tipRays(1, 0) } }),
  pose(RALLY, { y: 2.5, head: -7, phase: 0.75, lift: 0.25, fx: { rune: 0.8, aura: 0.6, circle: 0.55, extra: tipRays(0.6, 14) } }),
  settle(pose(S, { y: 4, lean: 4, handF: [2, 6, 11], weapon: 30, roll: 24 }), 0.8, { phase: 0.9, wind: 0.3, fx: { rune: 0.3, circle: 0.15 } }),
];

// ── Dawnbreak ────────────────────────────────────────────────────────────────────────────────

/** How far out over the floor Dawnbreak's light runs: just short of what it hits (4.5 tiles, 184 px). */
const BREAK = 163;

/**
 * Paints light lying flat on the floor round a point `g`, out to `R` pixels: `at` lights each spot
 * (through `lay`, a colour and its strength) from its distance out and where it lies, `dx` toward
 * the right of the screen and `dz` toward the viewer. Under the figure.
 */
function onFloor(x: FxContext, g: V3, R: number, at: (lay: (col: RGB, a: number) => void, r: number, dx: number, dz: number) => void): void {
  const [cx, cy] = x.proj(g);
  const ry = R * DEPTH;
  let px = 0;
  let py = 0;
  const lay = (col: RGB, a: number): void => x.c.glow(px, py, col, a, true);
  for (py = Math.ceil(cy - ry - 0.5); py <= cy + ry; py++) {
    const dz = (py + 0.5 - cy) / DEPTH;
    const half = Math.sqrt(Math.max(0, R * R - dz * dz));
    for (px = Math.ceil(cx - half - 0.5); px <= cx + half; px++) {
      const dx = px + 0.5 - cx;
      at(lay, Math.sqrt(dx * dx + dz * dz), dx, dz);
    }
  }
}

/** A shaft of light standing up off the floor at `g` (hero space, on the floor), `tall` high, `wide` at its foot, leaning out from the middle by `lean` of its height: white-hot at its foot, gold and thinning to nothing at its top. */
function shaft(x: FxContext, g: V3, tall: number, wide: number, lean: number, k: number): void {
  const { c, aura } = x;
  const r = Math.hypot(g[0], g[2]) || 1;
  const P = x.proj(g);
  const Q = x.proj([g[0] + (g[0] / r) * tall * lean, tall, g[2] + (g[2] / r) * tall * lean]);
  const under = x.behind(g);
  const L = P[1] - Q[1];
  if (L < 4) return;
  const put = (w: number, top: number, col: (t: number) => RGB, a: number): void =>
    scanPoly([[P[0] - w / 2, P[1]], [P[0] - w / 4, P[1] + w * 0.12], [P[0] + w / 4, P[1] + w * 0.12], [P[0] + w / 2, P[1]], [Q[0] + (w / 2) * top, Q[1]], [Q[0] - (w / 2) * top, Q[1]]], c.w, c.h, (px, py) => {
      if (!under && onHead(x, px, py)) return;
      const t = clamp((P[1] - py) / L, 0, 1);
      c.glow(px, py, col(t), a * k * (1 - t) * (!under && c.opaque(px, py) ? 0.35 : 1), under);
    });
  put(wide, 1.25, () => aura.core, 0.62);
  put(wide * 0.42, 0.9, (t) => mixc(aura.hot, aura.core, t), 1);
}

/**
 * The dawn that breaks out of the floor all round her where the sword goes in (`k` from 0, just
 * struck, to 1, spread and gone). Jagged fissures of light split the floor from the blade's foot
 * out in every direction; a broad ring rolls over them, white-hot at its front with a pale blue
 * fringe, out to just short of what the skill hits; shafts of light stand up out of the floor
 * along it, all the way round, and far taller ones behind her where it broke.
 */
const daybreak =
  (k: number): Extra =>
  (x) => {
    const { c, rig, aura, hash } = x;
    const g: V3 = [rig.pelvis.o[0] * 0.4, 0, 0];
    const R = 78 + (BREAK - 78) * Math.pow(k, 0.55);
    const fade = 1 - Math.pow(k, 2) * 0.88;
    const at = (th: number, r: number, h = 0): V3 => [g[0] + Math.cos(th) * r, h, g[2] + Math.sin(th) * r];
    const wide = 38 + 22 * k;
    // As it fades its white goes to gold, not to grey.
    const cool = clamp(k * 1.7 - 0.8, 0, 0.9);
    const hot = mixc(aura.hot, aura.core, cool);
    const sky = mixc(SKY, aura.core, cool);
    const warm = mixc(hot, aura.core, 0.5);
    onFloor(x, g, R + 6, (lay, r, dx, dz) => {
      const d = R - r;
      if (d < 0) {
        if (d < -2.5) lay(sky, 0.55 * fade);
      } else if (d < 7) lay(hot, fade);
      else if (d < 13) lay(warm, 0.95 * fade);
      else {
        // Inside the front the gold cools inward, and broad rays of it lie along the floor.
        const gold = 0.85 * (1 - (d - 13) / wide);
        lay(aura.core, (gold > 0.34 ? gold : Math.max(gold, Math.cos(Math.atan2(dz, dx) * 9 + 0.4) > 0.25 ? 0.34 : 0.12)) * fade);
      }
    });
    // The fissures, from the blade's foot.
    const foot: V3 = [x.tip[0], 0, x.tip[2]];
    for (let i = 0; i < 12; i++) {
      const th = ((i + 0.5 * hash(i, 201)) / 12) * Math.PI * 2;
      const A = x.proj(foot);
      const B = x.proj(at(th, R * (i % 2 ? 0.66 : 0.93)));
      const L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      const nrm: Vec = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L];
      const N = 7;
      const path = Array.from({ length: N + 1 }, (_, j): Vec => {
        const t = j / N;
        const off = j === 0 || j === N ? 0 : (hash(i * 9 + j, 202) - 0.5) * 0.16 * L * (0.4 + Math.abs(nrm[1]) * 0.6) * Math.sin(Math.PI * t);
        return [A[0] + (B[0] - A[0]) * t + nrm[0] * off, A[1] + (B[1] - A[1]) * t + nrm[1] * off];
      });
      const strip = (w: number, col: RGB, a: number): void => {
        for (let j = 0; j < N; j++) {
          const p = path[j] as Vec;
          const q = path[j + 1] as Vec;
          const w0 = w * (1 - j / N) + 0.7;
          const w1 = w * (1 - (j + 1) / N) + 0.7;
          scanPoly([[p[0] + nrm[0] * w0, p[1] + nrm[1] * w0], [q[0] + nrm[0] * w1, q[1] + nrm[1] * w1], [q[0] - nrm[0] * w1, q[1] - nrm[1] * w1], [p[0] - nrm[0] * w0, p[1] - nrm[1] * w0]], c.w, c.h, (px, py) => c.glow(px, py, col, a * fade, true));
        }
      };
      strip(i % 2 ? 2.8 : 4.4, aura.core, 0.95);
      strip(i % 2 ? 1.1 : 2.2, hot, 1);
    }
    // The tall shafts where it broke, behind her and to either side.
    const rise = Math.pow(Math.sin(Math.PI * clamp(k * 0.72 + 0.32, 0, 1)), 0.8);
    for (let i = 0; i < 9; i++) {
      const mid = Math.sin((Math.PI * (i + 0.5)) / 9);
      const th = ((i + 0.5) / 9) * Math.PI - Math.PI - x.cam.yaw;
      shaft(x, at(th, 26 + 44 * k + 12 * hash(i, 205)), (96 + 74 * mid * (0.75 + 0.5 * hash(i, 206))) * rise, i % 2 ? 11 : 19, 0.16, fade);
    }
    // The shafts along the front, those nearer the viewer lower so she shows over them.
    for (let i = 0; i < 20; i++) {
      const th = ((i + 0.5 * hash(i, 203)) / 20) * Math.PI * 2;
      const p = at(th, R - 10);
      shaft(x, p, (52 + 34 * hash(i, 204)) * rise * (x.behind(p) ? 1 : 0.6), i % 2 ? 9 : 15, 0.1, fade);
    }
    // Where the sword went in: a great star of light at the blade's foot.
    if (k < 0.5) flare(x, x.proj(foot), 74 * (1 - 1.5 * k), 40 * (1 - 1.5 * k), 1, x.behind(foot));
  };

/** The sword heaved up beside her head, light gathering on its point. */
const BREAK_RAISE: ChibiPose = pose(S, { x: -3, y: 9, lean: -8, twist: 16, head: 0, look: -8, footF: [11, 0, 6], footB: [-12, 0, 5.4], handF: [-7, -6, 13.5], weapon: -22, roll: 14, yaw: -6, big: 1.12, handB: [6, 14, 9], yawB: -30, face: 'grit', wind: 0.1, lift: -0.2 });

/** Up off the floor at full stretch, the sword turned over in her hand, its point straight down. */
const BREAK_PEAK: ChibiPose = pose(S, { x: 0, y: -10, lean: -10, twist: 10, head: -2, look: -2, footF: [4, -18, 5.4], footB: [-11, -8, 5], handF: [17, -6, 11], elbowF: [-0.2, -0.4, 1], weapon: 172, roll: -4, yaw: 0, big: 1.25, handB: [-3, 8, 16], elbowB: [-0.2, -0.3, 1], yawB: 10, face: 'shout', wind: 0.1, lift: 0.5, flare: 0.3 });

/** Down on a knee, the sword driven into the floor before her with all her weight. */
const BREAK_STRIKE: ChibiPose = pose(S, { x: 1, y: 13, lean: 12, twist: -22, head: -6, look: 14, footF: [15, 0, 6.4], footB: [-13, 0, 5.6], kneel: 'B', handF: [18.5, 2, 5], elbowF: [-0.2, -0.5, 1], weapon: 178, roll: 0, yaw: 0, big: 1.25, handB: [-3, 9, 17], elbowB: [-0.2, -0.2, 1], yawB: 10, face: 'shout', wind: 0.35, lift: 0.4, flare: 0.5 });

const dawnbreak: ChibiPose[] = [
  pose(BREAK_RAISE, { phase: 0.05, fx: { rune: 1, aura: 0.5, dust: 0.5, extra: gather(0.7) } }),
  pose(BREAK_PEAK, { phase: 0.15, fx: { rune: 1.4, aura: 1, extra: tipRays(1, 0, 34) } }),
  pose(BREAK_STRIKE, { y: 14, lean: 16, phase: 0.25, fx: { rune: 1.4, aura: 1, dust: 1, extra: daybreak(0) } }),
  pose(BREAK_STRIKE, { phase: 0.4, fx: { rune: 1.3, aura: 1, dust: 1, extra: daybreak(0.2) } }),
  pose(BREAK_STRIKE, { wind: 0.4, phase: 0.55, fx: { rune: 1.2, aura: 0.9, extra: daybreak(0.42) } }),
  pose(BREAK_STRIKE, { lift: 0.3, flare: 0.4, big: 1.2, phase: 0.7, face: 'grit', fx: { rune: 1, aura: 0.7, extra: daybreak(0.64) } }),
  pose(BREAK_STRIKE, { y: 12.5, lift: 0.2, flare: 0.25, big: 1.14, phase: 0.82, face: 'grit', fx: { rune: 0.8, aura: 0.4, extra: daybreak(0.84) } }),
  pose(BREAK_STRIKE, { y: 12, lift: 0.1, flare: 0.1, big: 1.07, phase: 0.92, face: 'stern', fx: { rune: 0.5, aura: 0.2, extra: daybreak(1) } }),
  settle(BREAK_STRIKE, 0.5, { kneel: undefined, big: 1, phase: 1, lift: 0.1, flare: 0, face: 'stern', fx: { rune: 0.2 } }),
  settle(BREAK_STRIKE, 0.88, { kneel: undefined, big: 1, phase: 1.1, lift: 0.05, flare: 0 }),
];

// ── Flash ────────────────────────────────────────────────────────────────────────────────────

/** How far from the sword's point Flash's halo opens, in pixels (what it blinds reaches far past the frame: 8 tiles, 328 px). */
const HALO_R = 90;

/** How far below the ground point her flash's rays may run, the same in every view whatever room its frame has. */
const RAYS_DOWN = 80;

/**
 * The blinding light at the sword's point (`k` from 0, just burst, to 1, spent): one great flare,
 * its points long to either side; long rays all round it, which leave it and fly on outward as it
 * dies; and a round halo opening from it, white with a gold inside and a pale blue rim. The rays
 * and the halo lie behind her, so she stands dark against them.
 */
const blinding =
  (k: number): Extra =>
  (x) => {
    const { c, tip, aura, hash } = x;
    const P = x.proj(tip);
    const fade = 1 - Math.pow(k, 1.8);
    const cool = clamp(k * 1.5 - 0.35, 0, 0.9);
    const hot = mixc(aura.hot, aura.core, cool);
    // Her own glare: the air inside the halo, every other pixel, brightest at its heart.
    const R = 26 + (HALO_R - 26) * Math.pow(k, 0.6);
    const reach = R + 5;
    const w = 5 + 6 * (1 - k);
    const sky = mixc(SKY, aura.core, cool);
    const warm = mixc(hot, aura.core, 0.5);
    for (let py = Math.ceil(P[1] - reach); py <= P[1] + reach; py++) {
      for (let px = Math.ceil(P[0] - reach); px <= P[0] + reach; px++) {
        const dx = px + 0.5 - P[0];
        const dy = py + 0.5 - P[1];
        const d = R - Math.sqrt(dx * dx + dy * dy);
        if (d < -4.5) continue;
        if (d < 0) {
          if (d < -1.5) c.glow(px, py, sky, 0.6 * fade, true);
        } else if (d < w * 0.55) c.glow(px, py, hot, fade, true);
        else if (d < w) c.glow(px, py, warm, 0.9 * fade, true);
        else if (d < w * 2.6) c.glow(px, py, aura.core, 0.7 * fade * (1 - (d - w) / (w * 1.9)), true);
        else if ((px + py) % 2 === 0) c.glow(px, py, aura.core, 0.3 * fade * (1 - k), true);
      }
    }
    // The rays, thick and thin, as far as the frame has room for: whole at first, then needles of
    // light flying clear of it.
    const n = 20;
    for (let i = 0; i < n; i++) {
      const th = ((i + 0.5 * hash(i, 211)) / n) * Math.PI * 2;
      const u: Vec = [Math.cos(th), Math.sin(th)];
      const wide = (i % 2 ? 6 : 11) * (1 - 0.35 * k);
      const room = Math.min((u[0] > 0 ? c.w - 4 - P[0] : P[0] - 4) / Math.max(1e-3, Math.abs(u[0])), (u[1] > 0 ? x.cam.ay + RAYS_DOWN - P[1] : P[1] - 4) / Math.max(1e-3, Math.abs(u[1])));
      const free = (i % 2 ? 122 : 184) * (0.88 + 0.24 * hash(i, 212)) * (0.74 + 0.26 * Math.min(1, k * 4));
      const far = Math.min(room, free);
      // One the frame stops short dies sooner, so none gather along its edge.
      const left = fade * clamp(1 - k * 2.2 * (1 - far / free), 0, 1);
      const near = (far - 16) * Math.pow(k, 1.2) - 26 * (1 - k);
      needle(x, [P[0] + u[0] * near, P[1] + u[1] * near], [P[0] + u[0] * far, P[1] + u[1] * far], wide, left, cool);
    }
    // The flare itself, over her sword and never on her face; a smaller one turned between its points.
    const big = Math.pow(1 - k, 0.8);
    flare(x, P, 150 * big, Math.min(92, P[1] - 4) * big, Math.min(1, fade * 1.2));
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) ray(x, P, [P[0] + sx * 44 * big, P[1] + sy * 44 * big], 9 * big, 0.8, Math.min(1, fade * 1.3), false);
  };

/** The sword drawn low at her side before she raises it, sunk down over her knees. */
const DIP: ChibiPose = pose(S, { x: -1, y: 10, lean: 12, twist: 14, head: 4, look: -8, footF: [9, 0, 6.5], footB: [-9, 0, 6], handF: [-5, 12, 13], weapon: -76, roll: 6, yaw: -24, big: 1.12, handB: [6, 14, 10], yawB: -30, face: 'grit', wind: 0.1, lift: -0.1 });

/** The sword thrust straight up at arm's length, up on her toes, her head bowed from it and her eyes shut against her own light; the shield swept low and wide on her left. */
const BLAZE: ChibiPose = pose(S, { x: 0, y: -0.5, lean: -6, twist: -8, tilt: -4, head: 6, look: 8, footF: [4, 0, 5.4], footB: [-5, 0, 5], handF: [-2, -13, 11], weapon: 0, roll: 5, yaw: 0, big: 1.35, handB: [2, 13, 15], elbowB: [0.1, -0.4, 1], yawB: -14, rollB: 0, weaponB: 12, face: 'closed', wind: 0.55, lift: 0.3, flare: 0.35 });

const flash: ChibiPose[] = [
  // Wind-up: sunk low, then the sword coming up as light streams in to its point.
  fromReady(DIP, 0.75, { phase: 0.05, fx: { rune: 0.7, aura: 0.3, extra: gather(0.55) } }),
  pose(BLAZE, { y: 5, lean: 4, tilt: 0, head: 0, look: 0, handF: [-3, -5, 13], weapon: -8, roll: 12, big: 1.18, handB: [5, 13, 11], weaponB: 0, face: 'grit', lift: 0.1, flare: 0.1, phase: 0.12, fx: { rune: 1.4, aura: 0.7, extra: gather(1) } }),
  // The burst: one flash, then only light flying outward and dying.
  pose(BLAZE, { phase: 0.25, fx: { rune: 1.4, aura: 1, dust: 0.6, extra: blinding(0) } }),
  pose(BLAZE, { y: -1, phase: 0.38, fx: { rune: 1.4, aura: 1, extra: blinding(0.16) } }),
  pose(BLAZE, { wind: 0.65, phase: 0.5, fx: { rune: 1.3, aura: 0.9, extra: blinding(0.36) } }),
  pose(BLAZE, { y: 0, wind: 0.6, big: 1.28, phase: 0.62, fx: { rune: 1.1, aura: 0.7, extra: blinding(0.56) } }),
  pose(BLAZE, { y: 0.5, wind: 0.5, lift: 0.25, flare: 0.25, big: 1.2, phase: 0.74, fx: { rune: 0.9, aura: 0.45, extra: blinding(0.76) } }),
  pose(BLAZE, { y: 1, head: 2, wind: 0.4, lift: 0.2, flare: 0.15, big: 1.1, phase: 0.86, face: 'stern', fx: { rune: 0.6, aura: 0.2, extra: blinding(0.92) } }),
  settle(BLAZE, 0.5, { big: 1, phase: 1, lift: 0.15, flare: 0, face: 'stern', fx: { rune: 0.3 } }),
  settle(BLAZE, 0.88, { big: 1, phase: 1.1, lift: 0.05, flare: 0 }),
];

// ── Dawnglide ────────────────────────────────────────────────────────────────────────────────

/**
 * A ribbon of light along a path (hero space, `pts` from where it leaves her to its end), `wide`
 * across: it turns over on itself as it goes (`twist` gives how far it is turned from edge on, 0
 * to 1, at each point), pointed at both ends, white down its middle and gold to its edges, fading
 * toward its end. Under the figure, but for what of it lies nearer the viewer than she is.
 */
function ribbon(x: FxContext, pts: readonly V3[], twist: (t: number) => number, wide: number, k: number): void {
  const { c, aura } = x;
  const n = pts.length - 1;
  const mid = pts.map((p) => x.proj(p));
  const band = (share: number, col: (t: number) => RGB, a: number): void => {
    const edge = mid.map((p, i): [Vec, Vec] => {
      const q0 = mid[Math.max(0, i - 1)] as Vec;
      const q1 = mid[Math.min(n, i + 1)] as Vec;
      const l = Math.hypot(q1[0] - q0[0], q1[1] - q0[1]) || 1;
      const t = i / n;
      const w = (wide / 2) * share * (0.34 + 0.66 * twist(t)) * Math.pow(Math.sin(Math.PI * (0.08 + 0.92 * Math.pow(t, 0.55))), 0.8);
      const m: Vec = [(-(q1[1] - q0[1]) / l) * w, ((q1[0] - q0[0]) / l) * w];
      return [[p[0] + m[0], p[1] + m[1]], [p[0] - m[0], p[1] - m[1]]];
    });
    for (let i = 0; i < n; i++) {
      const [a0, a1] = edge[i] as [Vec, Vec];
      const [b0, b1] = edge[i + 1] as [Vec, Vec];
      const t = i / n;
      const fade = k * a * (1 - 0.7 * t);
      const under = i < n * 0.1 || x.behind(pts[i] as V3);
      const tint = col(t);
      scanPoly([a0, b0, b1, a1], c.w, c.h, (px, py) => {
        if (under || !onHead(x, px, py)) c.glow(px, py, tint, !under && c.opaque(px, py) ? fade * 0.35 : fade, under);
      });
    }
  };
  band(1, (t) => mixc(aura.core, aura.edge, t * 0.7), 0.9);
  band(0.42, (t) => mixc(aura.hot, aura.core, t * 0.8), 1);
}

/** The light she glides on (strength `k`): a pool of gold on the floor under her drawn out behind her into a long wake, white where she is. */
const wake =
  (k: number, len: number): Extra =>
  (x) => {
    const { cam, rig, aura } = x;
    const g: V3 = [rig.pelvis.o[0], 0, 0];
    onFloor(x, g, len, (lay, _r, dx, dz) => {
      const h = cam.local([dx, 0, dz]);
      const f = h[0] - 10;
      if (f > 14) return;
      const back = clamp(-f / (len - 12), 0, 1);
      const half = f > 0 ? 17 * Math.sqrt(Math.max(0, 1 - (f / 14) ** 2)) : 17 * Math.pow(1 - back, 0.7);
      const d = Math.abs(h[2]) / Math.max(0.5, half);
      if (d > 1) return;
      if (d < 0.4 * (1 - back * 2.2)) lay(aura.hot, 0.85 * k * (1 - back));
      else lay(aura.core, 0.7 * k * (1 - back) * (1.15 - d * 0.6));
    });
  };

/** How far ahead of the shield the great wave of the glide rides, and how many times the shield's size it stands. */
const BOW_AT = 24;
const BOW = 2.4;

/**
 * All the light of the glide: the wake on the floor; a wave in the shield's own shape driven before
 * her, taller than she is (`bow` its strength); and two long ribbons
 * streaming from her shoulders, wound round one another behind her, with a slimmer one off the sword
 * (`k` their strength, `len` how long, `beat` their wave, in turns). Seen from the front or behind,
 * where they would stream straight away from the viewer or at them, they part and open out to either
 * side of her instead.
 */
const gliding =
  (k: number, len: number, beat: number, bow: number): Extra =>
  (x) => {
    const { cam, rig } = x;
    const side = cam.view === 'side';
    const neck = rig.neck;
    const n = 28;
    const path = (at: (t: number) => V3): V3[] => Array.from({ length: n + 1 }, (_, i) => at(i / n));
    // End on the wake would be a hard wedge of light, so it is dimmer there.
    wake(side ? k : k * 0.5, len * (side ? 0.8 : 0.6))(x);
    // Each pair of ribbons: how long, how far out and up they end seen from the front (or down, from
    // behind), how wide and how far along their wave they are.
    const pairs: readonly [number, number, number, number, number][] = side ? [[1, 0, 10, 25, 0]] : [[1, 98, cam.view === 'front' ? 40 : 12, 26, 0], [0.72, 84, cam.view === 'front' ? -4 : -14, 15, 0.35]];
    for (const [share, out, rise, wide, at] of pairs) {
      const l = len * share;
      const strands = [1, -1].map((s) => {
        const turn = (t: number): number => ((t * l) / 165 - beat + at) * Math.PI * 2 + (s > 0 ? 0 : Math.PI);
        const swell = (t: number): number => (side ? 23 : 6) * Math.min(1, t * 1.8);
        const pts = path((t) => [
          neck[0] - 5 - l * t,
          Math.max(3, neck[1] - 9 + rise * t + Math.sin(turn(t)) * swell(t)),
          s * (5 + out * Math.pow(t, 0.85)) + (side ? Math.cos(turn(t)) * swell(t) * 0.5 : 0),
        ]);
        return { pts, twist: (t: number): number => Math.abs(Math.cos(turn(t) * 0.5 + 0.6)) };
      });
      if (side) {
        // Side on, a faint gold light fills the air the two of them wind round.
        const [p, q] = strands.map((r) => r.pts.map((v) => x.proj(v))) as [Vec[], Vec[]];
        for (let i = 0; i < n; i++) scanPoly([p[i] as Vec, p[i + 1] as Vec, q[i + 1] as Vec, q[i] as Vec], x.c.w, x.c.h, (px, py) => x.c.glow(px, py, x.aura.core, 0.3 * k * (1 - i / n), true));
      }
      for (const r of strands) ribbon(x, r.pts, r.twist, wide, k);
    }
    const tip = add3(rig.weapon.o, rig.weapon.u, 30);
    ribbon(x, path((t) => [tip[0] - len * 0.6 * t, Math.max(3, tip[1] + 5 * t + Math.sin((t - beat) * Math.PI * 2) * 6 * t), tip[2] + (side ? 0 : 26 * t)]), () => 0.7, 8, k * 0.9);
    if (bow > 0) kiteWave(x, BOW_AT, BOW, bow);
  };

/** The glide: upright and at ease a hand's breadth over the floor, the shield leading, the sword held out and back like a wing, one leg trailing with its toe pointed, the cape streaming. */
const GLIDE: ChibiPose = pose(S, {
  x: 6,
  y: -7,
  lean: 15,
  twist: 20,
  head: -12,
  look: -12,
  footF: [7, -9, 4.6],
  footB: [-18, -13, 4],
  handF: [-9, 13, 14],
  weapon: -110,
  roll: 0,
  yaw: -36,
  big: 1.15,
  handB: [11, 14, 12],
  elbowB: [1, 0, 1],
  yawB: -36,
  rollB: 6,
  weaponB: 16,
  bigB: 1.22,
  face: 'stern',
  wind: 1.2,
  lift: 0.12,
});

const dawnglide: ChibiPose[] = [
  // Up onto her toes, drawn back a little behind the shield as it fills with light.
  pose(S, { x: -5, y: -2, lean: -10, twist: 4, head: 2, look: -2, footF: [2, -3, 4.6], footB: [-8, 0, 4.4], handF: [-6, 11, 14], weapon: -84, roll: 0, yaw: -30, big: 1.06, handB: [6, 13, 12], elbowB: [0.5, -0.2, 0.6], yawB: -26, rollB: 6, bigB: 1.14, face: 'stern', wind: 0.1, lift: 0.5, flare: 0.3, fx: { runeB: 0.8, aura: 0.9, dust: 0.5, extra: wake(0.8, 34) } }),
  pose(GLIDE, { x: 4, y: -5, phase: 0.1, fx: { runeB: 0.7, aura: 1, impactB: 1.6, extra: gliding(1, 128, 0.12, 0.85) } }),
  pose(GLIDE, { lift: 0.22, phase: 0.25, fx: { runeB: 0.6, aura: 1, extra: gliding(1, 196, 0.28, 1) } }),
  pose(GLIDE, { y: -8, lean: 14, footB: [-19, -15, 4], lift: 0.08, phase: 0.4, fx: { runeB: 0.6, aura: 1, extra: gliding(1, 202, 0.44, 1) } }),
  pose(GLIDE, { y: -8, lean: 13, footB: [-19, -15, 4], lift: 0.2, phase: 0.55, fx: { runeB: 0.55, aura: 1, extra: gliding(1, 202, 0.6, 1) } }),
  pose(GLIDE, { y: -6.5, lean: 11, footB: [-18, -13, 4], phase: 0.7, wind: 1.15, fx: { runeB: 0.5, aura: 0.9, extra: gliding(0.95, 196, 0.76, 0.85) } }),
  // She alights, first on the leading toe, the light flying on without her.
  pose(GLIDE, { x: 5, y: -1, lean: 2, twist: 8, head: -2, look: -4, footF: [11, 0, 5], footB: [-10, -7, 4.4], handF: [-6, 6, 14], weapon: -70, yaw: -26, big: 1.06, handB: [8, 15, 13], elbowB: [0.7, -0.1, 0.7], weaponB: 8, bigB: 1.08, phase: 0.85, wind: 0.8, lift: 0.3, fx: { runeB: 0.3, aura: 0.5, extra: gliding(0.55, 166, 0.92, 0.45) } }),
  settle(pose(GLIDE, { x: 3, y: 3, lean: 4, twist: 2, footF: [12, 0, 5.2], footB: [-9, 0, 4.8] }), 0.5, { phase: 0.95, wind: 0.45, lift: 0.25, fx: { aura: 0.2, extra: wake(0.25, 70) } }),
  settle(pose(GLIDE, { x: 2, y: 3, footF: [11, 0, 5.4], footB: [-10, 0, 5] }), 0.9, { phase: 1.05, wind: 0.26, lift: 0.08 }),
];

// ── Shield's Up! ─────────────────────────────────────────────────────────────────────────────

/** The great shield of light: how many times her own shield's size it stands at its full height. */
const GREAT = 3.5;

/** Its field: her own shield's blue, as light. */
const GREAT_FIELD: RGB = [92, 148, 236];

/** The sun over the tower on it, as on her own shield (design.ts), in shares of the shield's plane. */
const GREAT_SUN: readonly [number, number] = [5.4, 0];
const GREAT_RAYS = starOutline(8, 9.6, 4.8, GREAT_SUN);
const GREAT_DISC = roundOutline(4.2, 20);
const GREAT_TOWER: readonly (readonly [number, number])[] = [
  [-2.5, -4],
  [-2.5, 4],
  [-20, 2.6],
  [-24.5, 0],
  [-20, -2.6],
];

/**
 * The great shield of light that rises from her planted one (`k` from 0, just risen from the floor,
 * to 1, at its full height; `a` its strength): her own shield's shape several times her size,
 * standing on its point across the way she faces, its rim white and gold with a pale blue fringe,
 * its field a blue light she shows through, a white tower and a gold sun blazing on it; `glint` (0 to 1)
 * is how far down it a bar of white has run.
 */
const greatShield =
  (k: number, a: number, glint = -1): Extra =>
  (x) => {
    const { c, rig, aura } = x;
    const size = GREAT * (0.4 + 0.6 * k);
    const g = rig.offhand.o;
    const o: V3 = [g[0] + 9, -KITE_SHAPE.bottom * size + 1, 0];
    const under = x.behind(o);
    const at = ([u, v]: readonly [number, number], s = 1): Vec => x.proj(add3(o, [0, u * size * s, v * size * s]));
    // Over her it is a veil: she shows through, and her face is left clear.
    const put = (pts: Vec[], col: RGB, al: number): void =>
      scanPoly(pts, c.w, c.h, (px, py) => {
        if (under) c.glow(px, py, col, a * al, true);
        else if (!onHead(x, px, py)) c.glow(px, py, col, a * al * (c.opaque(px, py) ? 0.3 : 1));
      });
    const hot = mixc(aura.hot, aura.core, clamp((1 - a) * 1.1, 0, 0.8));
    // The field, and the emblem on it.
    put(KITE.map((p) => at(p, 0.92)), GREAT_FIELD, 0.5);
    put(GREAT_TOWER.map((p) => at(p)), hot, 0.62);
    put(GREAT_RAYS.map((p) => at(p)), aura.core, 0.95);
    put(GREAT_DISC.map(([u, v]) => at([u + GREAT_SUN[0], v + GREAT_SUN[1]])), hot, 0.95);
    // The rim, from its edge in.
    for (const [k0, k1, col, al] of [[1.045, 1.02, SKY, 0.55], [1, 0.95, hot, 1], [0.95, 0.9, mixc(hot, aura.core, 0.5), 0.95], [0.9, 0.84, aura.core, 0.85], [0.815, 0.785, hot, 0.7]] as [number, number, RGB, number][]) {
      const outer = KITE.map((p) => at(p, k0));
      const inner = KITE.map((p) => at(p, k1));
      outer.forEach((p, i) => {
        const j = (i + 1) % outer.length;
        put([p, outer[j] as Vec, inner[j] as Vec, inner[i] as Vec], col, al);
      });
    }
    // The bar of white running down it, on a slant, cut to the shield's outline.
    if (glint >= 0) {
      const s = KITE_SHAPE.top + 6 - glint * (KITE_SHAPE.top - KITE_SHAPE.bottom + 8);
      for (const [d0, d1, al] of [[0, 3, 0.8], [4.4, 5.4, 0.55]] as const) {
        const cut = clipBand(KITE.map(([u, v]): [number, number] => [u * 0.9, v * 0.9]), s - d1, s - d0);
        if (cut.length > 2) put(cut.map((p) => at(p)), hot, al);
      }
    }
  };

/** The part of an outline (`[u, v]` points) between two slanting lines `u + v * 0.5` = `lo` and `hi`. */
function clipBand(pts: readonly (readonly [number, number])[], lo: number, hi: number): [number, number][] {
  const side = (list: readonly (readonly [number, number])[], keep: (s: number) => number): [number, number][] => {
    const out: [number, number][] = [];
    list.forEach((p, i) => {
      const q = list[(i + 1) % list.length] as readonly [number, number];
      const a = keep(p[0] + p[1] * 0.5);
      const b = keep(q[0] + q[1] * 0.5);
      if (a >= 0) out.push([p[0], p[1]]);
      if (a >= 0 !== b >= 0) out.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)]);
    });
    return out;
  };
  return side(side(pts, (s) => s - lo), (s) => hi - s);
}

/** A wing's feathers from the leading edge down: how long each is and the way it points (degrees up from level, out to its side), in the wing fully open. */
const FEATHERS: readonly (readonly [number, number])[] = [
  [132, 57],
  [146, 46],
  [148, 35],
  [140, 24],
  [126, 13],
  [108, 2],
  [89, -9],
  [70, -21],
  [51, -34],
];

/** A feather's outline from its root to near its tip: how far along it, and its width there as a share of its widest. */
const LEAF: readonly (readonly [number, number])[] = [
  [0, 0.35],
  [0.2, 0.75],
  [0.45, 1],
  [0.7, 0.92],
  [0.88, 0.6],
];

/**
 * Two wings of light opening behind her (`k` from 0, folded, to 1, wide open; `a` their strength):
 * long feathers fanned from her shoulders, each a gold blade with a white heart, and short ones over
 * their roots. Side on the near wing sweeps up behind her and the far one stands beyond it.
 */
const wings =
  (k: number, a: number): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const side = cam.view === 'side';
    const root = x.proj(at3(rig.chest, -5, 15, 0));
    const hot = mixc(aura.hot, aura.core, clamp((1 - a) * 1.1, 0, 0.8));
    const feather = (P: Vec, deg: number, dir: number, len: number, wide: number, al: number): void => {
      const th = rad(deg);
      const d: Vec = [Math.cos(th) * dir, -Math.sin(th)];
      // The feather bows a little downward toward its tip.
      const m: Vec = [-d[1] * dir, d[0] * dir];
      const at = (t: number, w: number): Vec => {
        const bow = -Math.sin(Math.PI * t) * len * 0.07;
        return [P[0] + d[0] * len * t + m[0] * (w + bow), P[1] + d[1] * len * t + m[1] * (w + bow)];
      };
      const leaf = (w: number, end: number, col: RGB, al2: number): void => {
        const up = LEAF.map(([t, s]) => at(Math.min(t, end), (w / 2) * s));
        const dn = LEAF.map(([t, s]) => at(Math.min(t, end), (-w / 2) * s)).reverse();
        scanPoly([...up, at(end, 0), ...dn], c.w, c.h, (px, py) => c.glow(px, py, col, al2 * al * a, true));
      };
      leaf(wide + 2, 1.01, mixc(aura.edge, [120, 60, 0], 0.25), 0.8);
      leaf(wide, 1, aura.core, 0.92);
      leaf(wide * 0.46, 0.93, hot, 0.95);
    };
    /** One wing: `dir` which side of the screen it opens to, `turn` how many degrees it is raised, `share` its size. */
    const wing = (P: Vec, dir: number, turn: number, share: number, al: number): void => {
      const spread = (deg: number): number => 72 - (72 - deg) * (0.45 + 0.55 * k) + turn;
      const grown = share * (0.24 + 0.76 * k);
      // A dim gold behind the feathers, so no speck of the floor shows between them; it goes first as they fade.
      const rim = FEATHERS.map(([len, deg]): Vec => [P[0] + Math.cos(rad(spread(deg))) * dir * len * grown * 0.7, P[1] - Math.sin(rad(spread(deg))) * len * grown * 0.7]);
      scanPoly([P, ...rim], c.w, c.h, (px, py) => c.glow(px, py, aura.edge, 0.75 * al * a * a * a, true));
      // The lowest first, so each lies over the one below it.
      for (let i = FEATHERS.length - 1; i >= 0; i--) {
        const [len, deg] = FEATHERS[i] as readonly [number, number];
        feather(P, spread(deg), dir, len * grown, 15 * share * (0.6 + 0.4 * k), al);
      }
      for (let i = 5; i >= 0; i--) feather(P, spread(54 - i * 15), dir, (66 - i * 5) * grown, 13 * share * (0.6 + 0.4 * k), al);
    };
    if (side) {
      wing([root[0] + 4, root[1] - 1], -1, 34, 0.86, 0.6);
      wing(root, -1, 4, 1, 1);
    } else {
      wing([root[0] - 3, root[1]], -1, 0, 1, 1);
      wing([root[0] + 3, root[1]], 1, 0, 1, 1);
    }
  };

/** A pool of light on the floor round her where the shield is planted, `R` out and fading to its edge (`k` its strength). */
const pool =
  (R: number, k: number): Extra =>
  (x) => {
    const g: V3 = [x.rig.pelvis.o[0], 0, 0];
    const { hot, core } = x.aura;
    onFloor(x, g, R, (lay, r) => lay(r < R * 0.3 ? mixc(hot, core, r / (R * 0.3)) : core, 0.85 * k * (1 - r / R)));
  };

/** The shield heaved up before her, the sword drawn back out of its way. */
const HEFT: ChibiPose = pose(S, { x: -3, y: 2, lean: -8, twist: 12, head: 0, look: -6, footF: [10, -3, 6.2], footB: [-11, 0, 5.6], handF: [-6, 8, 14], weapon: -70, roll: 10, yaw: -26, handB: [9, 4, 9], elbowB: [0.6, -0.1, 0.6], yawB: -34, rollB: 6, weaponB: 0, bigB: 1.12, face: 'grit', wind: 0.2, lift: 0.2 });

/** Planted: the shield's point driven down before her feet and her weight behind it, the sword flung up and back, her head high. */
const BULWARK: ChibiPose = pose(S, { x: 0, y: 7, lean: 4, twist: 6, head: -6, look: -4, footF: [13, 0, 6.8], footB: [-13, 0, 6.2], handF: [-8, 1, 15], weapon: -44, roll: 22, yaw: -14, big: 1.12, handB: [9, 13.5, 12.5], elbowB: [0.6, -0.2, 0.5], yawB: -34, rollB: 8, weaponB: 0, bigB: 1.18, face: 'shout', wind: 0.55, lift: 0.3, flare: 0.35 });

const shieldsUp: ChibiPose[] = [
  fromReady(HEFT, 0.8, { phase: 0.05, fx: { runeB: 0.5, aura: 0.5 } }),
  // Driven down: light leaps up out of it and the wings unfold.
  pose(BULWARK, { y: 9, lean: 10, head: -2, phase: 0.15, fx: { runeB: 1, aura: 1, dust: 1, extra: both(pool(54, 1), wings(0.12, 0.85), greatShield(0.12, 1)) } }),
  pose(BULWARK, { y: 8, lean: 6, phase: 0.28, fx: { runeB: 1, aura: 1, dust: 0.8, extra: both(pool(92, 1), wings(0.58, 1), greatShield(0.62, 1)) } }),
  pose(BULWARK, { phase: 0.4, fx: { runeB: 0.9, aura: 1, extra: both(pool(112, 0.9), wings(0.9, 1), greatShield(0.95, 1)) } }),
  pose(BULWARK, { lift: 0.4, phase: 0.52, fx: { runeB: 0.9, aura: 1, extra: both(pool(120, 0.8), wings(1, 1), greatShield(1.02, 1, 0.12)) } }),
  pose(BULWARK, { y: 6.6, phase: 0.64, fx: { runeB: 0.8, aura: 0.9, extra: both(pool(120, 0.7), wings(0.98, 1), greatShield(1, 1, 0.42)) } }),
  pose(BULWARK, { y: 6.8, lift: 0.25, phase: 0.76, face: 'stern', fx: { runeB: 0.7, aura: 0.8, extra: both(pool(120, 0.6), wings(1, 0.9), greatShield(1, 0.9, 0.74)) } }),
  pose(BULWARK, { y: 6.4, lift: 0.2, flare: 0.2, big: 1.06, bigB: 1.1, phase: 0.86, face: 'stern', fx: { runeB: 0.5, aura: 0.6, extra: both(pool(116, 0.4), wings(1.04, 0.55), greatShield(1.04, 0.55)) } }),
  settle(BULWARK, 0.45, { phase: 0.95, lift: 0.25, flare: 0.1, face: 'stern', fx: { runeB: 0.3, aura: 0.35, extra: both(pool(110, 0.18), wings(1.08, 0.22), greatShield(1.08, 0.22)) } }),
  settle(BULWARK, 0.88, { phase: 1.05, lift: 0.08, flare: 0, face: 'stern', fx: { runeB: 0.1 } }),
];

// ── Luminaire ────────────────────────────────────────────────────────────────────────────────

/**
 * The sword raised high beside her head, point up, the shield lowered at her left side with its
 * face out, so the sun on it shows toward the viewer and side on (thrown open at shoulder height
 * it would turn its oak back to both).
 */
const RAISED: ChibiPose = pose(S, {
  x: 0,
  y: 3,
  lean: -6,
  twist: -4,
  head: -8,
  look: 0,
  footF: [7, 0, 6.5],
  footB: [-7, 0, 6],
  handF: [-5, -9, 13],
  weapon: -2,
  roll: 10,
  yaw: 0,
  handB: [4, 11, 10],
  elbowB: [0.1, -0.5, 1],
  yawB: 0,
  rollB: 0,
  weaponB: 0,
  face: 'shout',
  wind: 0.3,
  lift: 0.25,
});

/** The burst, held while the rays wheel: thrust up as high as she can reach, the sword swollen with it, `k` the light's strength, `spin` the rays' turn, `spread` how far the light has flooded. */
const shining = (k: number, spin: number, spread: number, phase: number, over: Partial<ChibiPose> = {}): ChibiPose =>
  pose(RAISED, {
    y: 0.5,
    lean: -12,
    head: -12,
    handF: [-4, -12, 12],
    weapon: 0,
    big: 1 + 0.3 * k,
    lift: 0.45,
    wind: 0.4,
    phase,
    ...over,
    fx: { rune: 1.3, aura: k, extra: both(sunburst('body', 1.15 * k, spin, 18, 112), flood(spread), sunburst('main', k, -spin, 10, 58)), ...over.fx },
  });

/** The bright cut down that ends it, from high beside her head to low ahead. */
const LOWERED: ChibiPose = pose(RAISED, { x: 5, y: 7, lean: 16, twist: -10, head: -2, look: 4, footF: [16, 0, 6.5], footB: [-9, 0, 6], handF: [15, 9, 4], weapon: 112, roll: 42, yaw: -20, handB: [3, 13, 13], elbowB: [0.3, -0.3, 0.8], yawB: -26, rollB: 0, face: 'stern', lift: 0, wind: 0.6 });

const luminaire: ChibiPose[] = [
  // Wind-up (stretched over the server's 0.6 s): she sinks low and draws the sword up as light gathers on it...
  fromReady(pose(RAISED, { x: -2, y: 11, lean: 10, twist: 12, head: 2, look: -6, footF: [9, 0, 6.5], footB: [-10, 0, 6], handF: [-2, 10, 13], weapon: 28, roll: 16, handB: [6, 10.5, 7], elbowB: [0.2, -0.4, 1], yawB: 6, rollB: 2, face: 'grit', lift: 0.1, fx: { rune: 0.45, aura: 0.25, extra: gather(0.3) } }), 0.7),
  pose(RAISED, { y: 7, lean: 2, twist: 8, head: -4, footF: [8, 0, 6.5], footB: [-9, 0, 6], handF: [-4, -1, 13], weapon: -4, big: 1.06, handB: [5, 10.5, 8.5], elbowB: [0.15, -0.45, 1], yawB: 4, face: 'grit', lift: 0.15, phase: 0.1, fx: { rune: 0.9, aura: 0.5, extra: gather(0.65) } }),
  pose(RAISED, { y: 4, big: 1.14, phase: 0.2, fx: { rune: 1.4, aura: 0.8, extra: both(gather(1), sunburst('main', 0.6, 10, 10, 36)) } }),
  // Thrust up: light bursts out all round her and floods over the floor.
  shining(1.15, 0, 0.1, 0.3, { fx: { impact: 2.4, shock: 0.1, shockAt: [0, 0, 0], dust: 1 } }),
  shining(1.05, 8, 0.32, 0.4, { fx: { impact: 1.4, shock: 0.4, shockAt: [0, 0, 0] } }),
  shining(1, 16, 0.55, 0.5, { fx: { shock: 0.7, shockAt: [0, 0, 0] } }),
  shining(0.95, 24, 0.75, 0.6, { fx: { shock: 0.95, shockAt: [0, 0, 0] } }),
  shining(0.85, 32, 0.9, 0.7),
  shining(0.7, 40, 1, 0.8),
  // She sweeps the sword down before her in one bright arc as the light fades.
  pose(LOWERED, { big: 1.2, phase: 0.9, fx: { smear: { from: -26, roll: 40, yaw: -8, width: 0.85, reach: 1.6 }, rune: 0.9, aura: 0.45, dust: 0.5, extra: sunburst('body', 0.5, 48, 18, 112) } }),
  pose(LOWERED, { y: 8, lean: 18, handF: [14, 11, 2], weapon: 124, big: 1.1, wind: 0.5, lift: 0.1, phase: 1, fx: { smear: { from: -14, roll: 40, yaw: -10, width: 0.7, reach: 1.7, alpha: 0.42 }, rune: 0.6, aura: 0.25, extra: sunburst('body', 0.22, 56, 18, 112) } }),
  settle(LOWERED, 0.35, { phase: 1.1, lift: 0.15, wind: 0.35, fx: { rune: 0.35 } }),
  settle(LOWERED, 0.8, { phase: 1.2, fx: { rune: 0.15 } }),
  settle(READY, 1, { phase: 1.3, wind: 0.22 }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { cast, special: flash, q: dawnbreak, e: dawnglide, r: shieldsUp, ult: luminaire };

/**
 * The Dragoon's core moves: the stances and running. Poses use the chibi pose format (rig.ts,
 * ChibiPose): side-plane points, hands from the base of the neck, the lance's angle (0 up, 90
 * forward), its plane's `roll` and `yaw`, both hands' places along the haft (`grip` the right
 * hand's, `grip2` the left's), and the cloth's `wind`/`lift`/`phase`.
 *
 *   idle    8  at ease, weight on his back foot, the lance shouldered and sloping up and back
 *              past his head, its butt down by his front foot, his left thumb in his belt: a
 *              slow breath, a blink, the cape and ponytail swaying, sparks drifting off the point
 *   battle  8  a low, bladed spear stance, left foot and left hand leading, the right hand on the
 *              haft by his hip, the point forward and up; a quick, springy bounce on his toes, the
 *              point bobbing, head, cape and hair a frame behind
 *   move    8  a sprint: long strides, a hard lean, the lance carried low in his right fist at
 *              the hip, its point trailing back, the left arm pumping, the cape and ponytail
 *              streaming
 *
 * It also holds what the other clips share. Thrusts drive a drill of violet energy out of the point
 * (`drill` below: a white-hot core beam wrapped in two violet ribbons) and leave violet streaks along
 * the thrust line (`streak`), with a white-hot flash at the point as they land (`flash`); each has an
 * anticipation, a strike, a held extension and a recovery into the battle stance (`settle`), with the
 * cape and ponytail streaming hardest a frame after the strike. Every effect is painted in the
 * design's aura: violet, a pale lilac edge and a white-hot core. The combo, skill and state clips
 * (moves-combo.ts, moves-skills.ts, moves-states.ts) start from the stance (`fromReady`) and those
 * that hand back to it end in it (`settle`).
 */
import type { RGB, Vec } from '../../paint.js';
import { glowLine, pierce, puff, starburst } from '../fx.js';
import { mixc, scanPoly } from '../raster.js';
import { add3, type ChibiPose, clamp, cross3, type FxContext, mix, norm3, pose, solveRig, type V3, wave } from '../rig.js';
import { DRAGOON } from './design.js';

const BUILD = DRAGOON.build;
const W = DRAGOON.weapon;
const TIP = W.tip ?? W.reach[1];

/** The violet body of a trail: between the aura's core and its pale lilac edge. */
export const RING_VIOLET: RGB = [180, 140, 255];

// ── Stances ──────────────────────────────────────────────────────────────────────────────────

/**
 * The battle stance: low and bladed, the left foot and the left shoulder leading (a positive
 * `twist` opens his chest toward the viewer side on), the right hand on the haft by his hip, the
 * left hand forward on it, the point forward and up. The haft is yawed across toward his left so
 * side on it lies flat to the viewer at its full length, and toward the viewer it crosses his
 * body on a diagonal with the head out past his left shoulder, clear of his face.
 */
export const READY: ChibiPose = {
  x: 0,
  y: 6,
  lean: 8,
  twist: 18,
  head: 3,
  look: -6,
  footF: [-12, 0, 5],
  footB: [11, 0, 5.4],
  handF: [-4, 17, 7],
  weapon: 55,
  roll: 0,
  yaw: -45,
  grip: -8,
  grip2: 14,
  wind: 0.8,
  phase: 0,
};

/**
 * At ease, weight on his back foot: the lance shouldered and sloping up and back at about 50
 * degrees, its haft resting against his right shoulder, his right hand on it at his chest and its
 * butt resting on the floor by his front foot, the point up behind his head; the left thumb hooked
 * in his belt.
 * Toward the viewer the lance rises on a diagonal past his right shoulder, away from the viewer
 * the same diagonal mirrored, clear of his face in every view.
 */
export const AT_EASE: ChibiPose = {
  x: 0,
  y: 1,
  lean: -2,
  twist: 8,
  tilt: -3,
  head: -4,
  look: 6,
  footF: [5, 0, 5.4],
  footB: [-5, 0, 4.2],
  handF: [5, 13, 9.5],
  handB: [0, 17, 6.5],
  weapon: -38,
  roll: 8,
  yaw: -35,
  grip: 6,
  wind: 0.1,
  face: 'smirk',
};

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

/** Where a pose's point is, in hero space (turned by the pose's `turn` into the turn-0 frame). */
export function tipOf(p: ChibiPose): V3 {
  const rig = solveRig(BUILD, p, W.grip2, W.haft);
  const t = add3(rig.weapon.o, rig.weapon.u, TIP);
  const a = ((p.turn ?? 0) * Math.PI) / 180;
  return [t[0] * Math.cos(a) - t[2] * Math.sin(a), t[1], t[0] * Math.sin(a) + t[2] * Math.cos(a)];
}

/**
 * A drill of violet energy driven out of the point (strength k), from a little behind the point
 * to `len` past it, `radius` round at its widest and tapering to its far end: a white-hot core
 * beam two pixels thick along the thrust line, two broad violet ribbons with pale lilac rims
 * spiralling round it, and a violet glow filling the space between them, everything fading
 * toward the far end. `spin` turns the ribbons (advance it frame by frame). Toward the viewer a
 * thrust's point runs down the screen, so the drill stops short where it would run on under his
 * feet: it ends no lower on screen than a few pixels under the ground he stands on, and never
 * below the floor itself.
 */
export function drill(p: ChibiPose, k: number, spin: number, len = 34, radius = 9): ChibiPose {
  const paint = (x: FxContext): void => {
    const w = x.rig.weapon;
    const from = add3(w.o, w.u, TIP - 6);
    const foot = x.proj([x.rig.pelvis.o[0], 0, x.rig.pelvis.o[2]])[1] + 4;
    let L = len + 6;
    for (let i = 0; i < 40 && L > 8; i++) {
      const end = add3(from, w.u, L);
      if (end[1] > radius * 0.5 + 1 && x.proj(end)[1] <= foot) break;
      L *= 0.92;
    }
    spiral(x, from, w.u, L, k, radius, spin);
  };
  return withExtra(p, paint);
}

/**
 * The drill's spiral (see `drill`): from `from` along the unit direction `dir` for `L`, hero space.
 * Parts of it behind the line it wraps (or behind the figure) go under the figure, dimmer.
 */
export function spiral(x: FxContext, from: V3, dir: V3, L: number, k: number, radius: number, spin: number): void {
  const { c, aura } = x;
  k = clamp(k, 0, 1.6);
  if (k <= 0 || L < 2) return;
  const ref: V3 = Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const e1 = norm3(cross3(dir, ref));
  const e2 = cross3(dir, e1);
  const A = x.proj(from);
  const B = x.proj(add3(from, dir, L));
  const seen = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const steps = Math.max(8, Math.ceil(Math.max(seen, L * 0.5) * 1.6));
  // Across the line on screen (or, seen end on, up the screen).
  const nx = seen > 0.5 ? -(B[1] - A[1]) / seen : 1;
  const ny = seen > 0.5 ? (B[0] - A[0]) / seen : 0;
  const r = (t: number): number => radius * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.7))) * (1 - 0.6 * t);
  const turns = 0.6 + L / 40;
  const fade = (t: number): number => Math.min(1, k) * Math.pow(1 - t, 0.8);
  const behindLine = (p3: V3, ctr: V3): boolean => x.depth(p3) < x.depth(ctr) - 0.3;
  // The glow filling it.
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ctr = add3(from, dir, L * t);
    const C = x.proj(ctr);
    const edge = x.proj(add3(ctr, e1, r(t)));
    const edge2 = x.proj(add3(ctr, e2, r(t)));
    const rs = Math.max(1, Math.max(Math.hypot(edge[0] - C[0], edge[1] - C[1]), Math.hypot(edge2[0] - C[0], edge2[1] - C[1])) * 0.85);
    for (let o = -Math.ceil(rs); o <= Math.ceil(rs); o++) {
      const q = Math.abs(o) / rs;
      if (q > 1) continue;
      c.glow(C[0] + nx * o, C[1] + ny * o, aura.core, fade(t) * 0.3 * (1 - q * 0.6), x.behind(ctr));
    }
  }
  // The two ribbons, each a band `bw` broad along the line wound round it: broad where it faces
  // the viewer, thin where it turns edge on, its leading edge pale lilac. The halves behind the
  // line first, then the core, then the halves in front.
  const bw = Math.max(2, radius * 0.4);
  const ribbon = (front: boolean): void => {
    for (let s = 0; s < 2; s++) {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const th = Math.PI * 2 * (turns * t + spin + s / 2);
        const ctr = add3(from, dir, L * t);
        const p3 = add3(add3(ctr, e1, Math.cos(th) * r(t)), e2, Math.sin(th) * r(t));
        const back = behindLine(p3, ctr);
        if (back === front) continue;
        const lead = add3(p3, dir, bw * (1 - 0.5 * t));
        const P = x.proj(p3);
        const Q = x.proj(lead);
        const a = fade(t) * (back ? 0.4 : 0.9);
        const under = back || x.behind(p3);
        glowLine(c, P, Q, aura.core, a, under);
        c.glow(P[0], P[1] + 1, aura.core, a * 0.7, under);
        c.glow(Q[0], Q[1], aura.edge, a * (back ? 0.5 : 0.95), under);
      }
    }
  };
  ribbon(false);
  // The white-hot core beam, two pixels thick, violet toward its far end.
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (t > 0.85) break;
    const ctr = add3(from, dir, L * t);
    const C = x.proj(ctr);
    const col: RGB = t < 0.45 ? aura.hot : mixc(aura.hot, aura.core, (t - 0.45) / 0.4);
    for (const o of [-0.5, 0.5]) c.glow(C[0] + nx * o, C[1] + ny * o, col, Math.min(1, fade(t) * 1.1), x.behind(ctr));
  }
  ribbon(true);
}

/**
 * A white-hot flash at the point as a thrust lands (strength k): a starburst, white at its heart,
 * violet at its fringe, with a small ring of violet light round it.
 */
export const flash =
  (k: number) =>
  (x: FxContext): void => {
    const p = x.proj(x.tip);
    starburst(x.c, p, 0.75 * k, x.aura.hot, x.aura.core, Math.min(1, k));
    const r = 6 + 3 * k;
    for (let i = 0; i < 24; i++) {
      const th = (i / 24) * Math.PI * 2;
      x.c.glow(p[0] + Math.cos(th) * r, p[1] + Math.sin(th) * r * 0.8, i % 3 ? x.aura.core : x.aura.edge, 0.55 * k);
    }
  };

/** Adds a painter to a pose's own `fx.extra` (after whatever it paints already). */
export const withExtra = (p: ChibiPose, f: (x: FxContext) => void): ChibiPose => {
  const prev = p.fx?.extra;
  return { ...p, fx: { ...p.fx, extra: prev ? both(prev, f) : f } };
};

/** A point of the turn-0 frame (as `tipOf` gives it) back in the pose's own, which painters work in. */
export function ownFrame(x: FxContext, q: V3): V3 {
  const a = -(((x.rig.pose.turn ?? 0) * Math.PI) / 180);
  return [q[0] * Math.cos(a) - q[2] * Math.sin(a), q[1], q[0] * Math.sin(a) + q[2] * Math.cos(a)];
}

/**
 * Violet streaks along the path of the point (`from` to `to`, hero space at turn 0, as `tipOf`
 * gives them), `k` their strength: three thin lines running parallel to the path, one either side
 * of it and one down it, violet with pale lilac heads toward the point, fading toward where the
 * point started (each starts at its own seeded place), with a faint violet wash between them. A thrust's smear: a swoosh is an
 * arc, a thrust is a line. A thrust straight at the viewer or away would shrink to a dot, so its
 * streaks open out on screen to at least half their length, downward for one coming at the viewer
 * (nearer is lower on screen) and upward for one going away.
 */
export const streak =
  (from: V3, to: V3, k = 1, width = 3) =>
  (x: FxContext): void => {
    const a3 = ownFrame(x, from);
    const b3 = ownFrame(x, to);
    const B = x.proj(b3);
    let A = x.proj(a3);
    const full = Math.hypot(b3[0] - a3[0], b3[1] - a3[1], b3[2] - a3[2]);
    const seen = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (seen < full * 0.5 && full > 1) {
      // Opened out behind the point: up the screen behind a point coming at the viewer.
      const toward = x.depth(b3) > x.depth(a3);
      const want: Vec = [0, toward ? 1 : -1];
      const s = seen > 0.5 ? clamp(seen / (full * 0.5), 0, 1) : 0;
      const d: Vec = seen > 0.5 ? [((B[0] - A[0]) / seen) * s + want[0] * (1 - s), ((B[1] - A[1]) / seen) * s + want[1] * (1 - s)] : want;
      const dl = Math.hypot(d[0], d[1]) || 1;
      A = [B[0] - (d[0] / dl) * full * 0.5, B[1] - (d[1] / dl) * full * 0.5];
    }
    const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (len < 2) return;
    const ux = (B[0] - A[0]) / len;
    const uy = (B[1] - A[1]) / len;
    const behind = x.behind(b3) && x.behind(a3);
    const at = (t: number, s: number): Vec => [A[0] + ux * len * t - uy * s, A[1] + uy * len * t + ux * s];
    // The wash between the lines.
    for (let t = 0; t <= 1; t += 1 / Math.ceil(len)) {
      for (let s = -width; s <= width; s += 1) x.c.glow(at(t, s)[0], at(t, s)[1], x.aura.core, k * 0.22 * t * (1 - Math.abs(s) / (width + 1)), behind);
    }
    // The lines: one each side and one down the middle, of seeded lengths, stopping a little
    // short of the point: violet, with a pale lilac head.
    const lines = [-width, 0, width];
    lines.forEach((s, i) => {
      const t0 = 0.05 + x.hash(i, 151) * 0.35;
      const t1 = 0.9 - x.hash(i, 152) * 0.12;
      const n = Math.ceil(len * (t1 - t0));
      for (let j = 0; j <= n; j++) {
        const t = t0 + ((t1 - t0) * j) / Math.max(1, n);
        const f = (t - t0) / (t1 - t0);
        const col: RGB = f > 0.75 ? x.aura.edge : x.aura.core;
        const p = at(t, s);
        x.c.glow(p[0], p[1], col, k * (0.3 + 0.7 * f) * (s === 0 ? 0.7 : 1), behind);
      }
    });
  };

/**
 * A gust of violet energy kicked up round him (k from 0, just kicked up, to 1, blown out and fading):
 * curling streaks low over the floor running out from under him, white at their heads, violet
 * behind, with a few motes of grit. Those behind him go under the figure.
 */
export const gust =
  (k: number, radius = 22, seed = 0) =>
  (x: FxContext): void => {
    const { c, rig, aura, hash } = x;
    const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
    const fade = clamp(1.2 - k, 0, 1);
    for (let i = 0; i < 9; i++) {
      const th0 = (i / 9) * Math.PI * 2 + hash(i, 141 + seed) * 0.5;
      const h = 2 + hash(i, 142 + seed) * 10 + k * 6;
      const r0 = radius * (0.45 + 0.5 * k) + hash(i, 143 + seed) * 6;
      const sweep = 0.7 + hash(i, 144 + seed) * 0.4;
      let prev: Vec | null = null;
      for (let s = 0; s <= 10; s++) {
        const t = s / 10;
        const th = th0 + sweep * t;
        const p3: V3 = [g[0] + Math.cos(th) * (r0 + t * 6), h + Math.sin(t * Math.PI) * 2, g[2] + Math.sin(th) * (r0 + t * 6)];
        const p = x.proj(p3);
        if (prev) {
          const col: RGB = t > 0.75 ? aura.hot : t > 0.35 ? aura.core : mixc(aura.core, aura.edge, 0.5);
          glowLine(c, prev, p, col, fade * (0.2 + 0.8 * t) * 0.9, x.behind(p3));
        }
        prev = p;
      }
    }
    for (let i = 0; i < 6; i++) {
      const th = hash(i, 147 + seed) * Math.PI * 2;
      const r = radius * (0.3 + 0.7 * k) * (0.6 + 0.5 * hash(i, 148 + seed));
      const p3: V3 = [g[0] + Math.cos(th) * r, 2 + hash(i, 149 + seed) * 8 * (1 - k * 0.5), g[2] + Math.sin(th) * r];
      const p = x.proj(p3);
      puff(c, p[0], p[1], 1.2, aura.core, 0.6 * fade, x.behind(p3));
    }
  };

/** A band along a sliver of light: from and to across it (-1 one edge, 0 its line, 1 the other edge), its colour and its strength. */
export type Band = readonly [number, number, RGB, number];

/**
 * A sliver of light along a screen path, `half(t)` wide to either side of it (t 0 its start, 1 its
 * end, by length), painted in `bands` across its width, `fade(t)` its strength along it; `under(i)`
 * says whether its i-th stretch lies behind the figure.
 */
export function sliver(x: FxContext, path: readonly Vec[], half: (t: number) => number, bands: readonly Band[], fade: (t: number) => number, under: (i: number) => boolean): void {
  const n = path.length - 1;
  const run = [0];
  for (let i = 1; i <= n; i++) run.push((run[i - 1] as number) + Math.hypot((path[i] as Vec)[0] - (path[i - 1] as Vec)[0], (path[i] as Vec)[1] - (path[i - 1] as Vec)[1]));
  const ts = run.map((r) => r / (run[n] || 1));
  const at = (i: number, s: number): Vec => {
    const p = path[i] as Vec;
    const a = path[Math.max(0, i - 1)] as Vec;
    const b = path[Math.min(n, i + 1)] as Vec;
    const h = (half(ts[i] as number) * s) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [p[0] - (b[1] - a[1]) * h, p[1] + (b[0] - a[0]) * h];
  };
  for (let i = 0; i < n; i++) {
    const k = fade(((ts[i] as number) + (ts[i + 1] as number)) / 2);
    for (const [s0, s1, col, a] of bands) scanPoly([at(i, s0), at(i + 1, s0), at(i + 1, s1), at(i, s1)], x.c.w, x.c.h, (px, py) => x.c.glow(px, py, col, a * k, under(i)));
  }
}

/** The white-hot of a trail at strength k: it cools to the aura's violet as the trail fades, so it never greys. */
export const heat = (x: FxContext, k: number): RGB => mixc(x.aura.core, x.aura.hot, clamp(k * 1.25 - 0.25, 0, 1));

/** The shaded side of a shard: the violet of the aura's core, darkened. */
const SHARD_SHADE: RGB = [106, 62, 196];

/**
 * A shard of violet crystal breaking out of the floor at `at` (hero space), `h` tall and `w` to
 * either side at its foot, curving over the way of `lean` (sideways at its tip, a share of its
 * height) to a sharp point: a white-hot face, a violet one and one in shade. k is its strength.
 */
export function shard(x: FxContext, at: V3, lean: V3, h: number, w: number, k: number, under: boolean): void {
  const path = Array.from({ length: 11 }, (_, j): Vec => {
    const q = j / 10;
    return x.proj(add3(add3(at, lean, q * q * h), [0, 1, 0], q * h));
  });
  const bands: Band[] = [
    [-1, -0.35, heat(x, k), 0.95],
    [-0.35, 0.35, RING_VIOLET, 1],
    [0.35, 1, SHARD_SHADE, 1],
  ];
  sliver(x, path, (q) => w * Math.pow(1 - q, 0.75), bands, () => k, () => under);
}

/**
 * The line a thrust of the lance held as in pose `p` strikes along, from `start` to `end` pixels
 * out from his middle over the floor, as seen in a view: where it starts on screen, which way it
 * runs and how long it is, and how much of a length along it shows there (`seen`; `at` is its start
 * in hero space, `u` its direction). Coming at the viewer or going away the lance is foreshortened
 * but the floor it strikes along is not, so there the line is drawn nearly as long as side on.
 */
export function thrustLine(p: ChibiPose, start: number, end: number): (x: FxContext) => { s: Vec; d: Vec; L: number; seen: number; at: V3; u: V3 } {
  const w = solveRig(BUILD, p, W.grip2, W.haft).weapon;
  const u = norm3(w.u);
  // How far along the lance's line it is `r` out from his middle.
  const out = (r: number): number => {
    const a = u[0] * u[0] + u[2] * u[2] || 1e-6;
    const b = w.o[0] * u[0] + w.o[2] * u[2];
    const c = w.o[0] * w.o[0] + w.o[2] * w.o[2] - r * r;
    return (-b + Math.sqrt(Math.max(0, b * b - a * c))) / a;
  };
  const at = add3(w.o, u, out(start));
  const full = out(end) - out(start);
  return (x) => {
    const v = x.cam.vec(u);
    const seen = Math.max(0.35, Math.hypot(v[0], v[1]));
    return { s: x.proj(at), d: [v[0] / seen, v[1] / seen], L: full * Math.max(seen, 0.84), seen, at, u };
  };
}

/**
 * The spearhead of light a thrust of the lance held as in pose `p` drives out (the engine's
 * `pierce`) along its line (`thrustLine`) from `start` to `end`, so the shaft and the head lie
 * sheathed in it and it says how far the thrust strikes: `width` wide at its shoulders (a little
 * slimmer seen near end on) with `rings` rings round it, `k` how far spent (0 launched, 1 gone).
 * Give the frames after the thrust the thrust's own pose, so the streak hangs where it went. It
 * never covers his head.
 */
export const spearhead = (p: ChibiPose, k: number, start: number, end: number, width: number, rings = 2): ((x: FxContext) => void) => {
  const line = thrustLine(p, start, end);
  return (x) => {
    const { L, seen, at, u } = line(x);
    // `pierce` runs three quarters as far behind its point as it does ahead of it, at least 0.6 of its length on screen.
    const ahead = L / 1.75;
    const neck = x.proj(x.rig.neck)[1];
    pierce(x, add3(at, u, (0.75 * ahead) / seen), u, k, { len: ahead / Math.max(0.6, seen), width: width * clamp(0.55 + 0.45 * seen, 0.75, 1), rings, skip: (px, py) => py < neck && x.c.opaque(px, py) });
  };
};

/**
 * Rings of force opening round a thrust's line (`thrustLine` of pose `p`, from `start` to `end`),
 * k spent (0 just launched, 1 gone: they open and fade): each ring by how far along the line it lies
 * (0 to 1) and how big it is. Side on they are thin ellipses, seen near end on they open toward
 * full circles; the half of each going round behind the line is fainter.
 */
export const forceRings = (p: ChibiPose, k: number, start: number, end: number, rings: readonly (readonly [number, number])[]): ((x: FxContext) => void) => {
  const line = thrustLine(p, start, end);
  return (x) => {
    const { s, d, L, seen, at, u } = line(x);
    const under = x.behind(add3(at, u, 20));
    const squash = clamp(1.12 - seen, 0.24, 0.7);
    for (const [t, size] of rings) {
      const R = size * (0.8 + 0.55 * k);
      const o: Vec = [s[0] + d[0] * L * t, s[1] + d[1] * L * t];
      const n = Math.ceil(R * 9);
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2;
        for (const [dr, col, a] of [[0, x.aura.hot, 0.95], [-1, x.aura.edge, 0.8], [-2, x.aura.core, 0.6], [1, x.aura.core, 0.5]] as const) {
          const along = Math.cos(th) * (R + dr) * squash;
          const across = Math.sin(th) * (R + dr);
          x.c.glow(o[0] + d[0] * along - d[1] * across, o[1] + d[1] * along + d[0] * across, col, a * (1 - k) * (Math.cos(th) < 0 ? 0.4 : 1), under);
        }
      }
    }
  };
};

/** A band of a sweep's sheet: from and to of the way in from its rim (below 0 outside it), its colour and its strength. */
export type SheetBand = readonly [number, number, RGB, number];

/**
 * The sheet of light a level sweep of the lance leaves round him, from `from` to `to` degrees (as
 * the engine's `fx.ring`: 0 ahead, 90 his right, in the turn-0 frame), strength k. It opens from the
 * lance's own point, `tip` pixels out, to its full `radius` a little way behind it, is deepest there
 * (in to `inner`), and draws together to a point again where the sweep began, brightest at its head;
 * `bands` paint it from its rim inward and `ribs` rule it with lines of light at those shares of its
 * depth. It lies nearly level at `height` above the floor, dipping a little outward as the lance
 * does and its far side raised so it shows its face. The part behind the body goes under the
 * figure, and none of it covers his head.
 */
export function sweepSheet(x: FxContext, o: { from: number; to: number; k: number; radius: number; tip: number; inner: number; height: number; dip?: number; bands: readonly SheetBand[]; ribs?: readonly number[] }): void {
  const { c, rig, cam } = x;
  const turn = rig.pose.turn ?? 0;
  const g = rig.pelvis.o;
  const centre: V3 = [g[0], o.height, g[2]];
  const sweep = Math.abs(o.to - o.from);
  const n = Math.max(6, Math.ceil(sweep / 4));
  const mid = x.depth(g);
  const neck = x.proj(rig.neck)[1];
  const dirs = Array.from({ length: n + 1 }, (_, i): V3 => {
    const a = ((o.from + ((o.to - o.from) * i) / n - turn) * Math.PI) / 180;
    const flat: V3 = [Math.cos(a), 0, Math.sin(a)];
    return [flat[0], -(o.dip ?? 0) - 0.1 * cam.world(flat)[2], flat[2]];
  });
  /** How far out the rim runs `t` of the way round (0 the tail, 1 the head), and how deep the sheet is there. */
  const rim = (t: number): number => {
    const open = clamp(((1 - t) * sweep) / 34, 0, 1);
    return o.tip + (o.radius - o.tip) * (1 - (1 - open) * (1 - open));
  };
  const deep = (t: number): number => (rim(t) - o.inner) * Math.pow(Math.min(1, t * 1.15), 0.8);
  const at = (i: number, f: number): Vec => {
    const r = rim(i / n) - f * deep(i / n);
    return x.proj(add3(centre, dirs[i] as V3, r));
  };
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / n;
    const fade = o.k * (0.25 + 0.75 * Math.pow(t, 0.9));
    const under = x.depth(add3(g, add3(dirs[i] as V3, dirs[i + 1] as V3), 40)) < mid - 1;
    for (const [f0, f1, col, a] of o.bands) {
      scanPoly([at(i, f0), at(i + 1, f0), at(i + 1, f1), at(i, f1)], c.w, c.h, (px, py) => {
        if (under || py >= neck || !c.opaque(px, py)) c.glow(px, py, col, a * fade, under);
      });
    }
    for (const f of o.ribs ?? []) glowLine(c, at(i, f), at(i + 1, f), t > 0.6 ? x.aura.edge : RING_VIOLET, 0.75 * fade, under);
  }
}

/** Runs several extra painters in turn. */
export const both =
  (...fs: ((x: FxContext) => void)[]) =>
  (x: FxContext): void => {
    for (const f of fs) f(x);
  };

/**
 * Sparks shed off the glowing point as it rests or moves (strength k): a short wisp of violet
 * light curling up and back off the tip, and `n` motes that leave the tip and drift up and back
 * off it, clear of the lance's own glowing head, fading as they go: each a white-hot heart in a
 * violet cross, the fresh ones a little larger. `phase` (turns: advance it frame by frame) carries
 * them on, each wrapping back to the tip when it fades, and curls the wisp. Where the figure
 * stands nearer the viewer than they are, it hides them: the trail a glowing lance leaves.
 */
export const sparks =
  (k: number, phase: number, n = 7) =>
  (x: FxContext): void => {
    const { c, aura, hash } = x;
    const up: V3 = [0, 1, 0];
    const hidden = (p3: V3, q: Vec): boolean => x.behind(p3) && c.opaque(Math.floor(q[0]), Math.floor(q[1]));
    // The wisp: a curl of violet light rising off the tip, brightest at the tip.
    let prev: Vec | null = null;
    for (let s = 0; s <= 8; s++) {
      const t = s / 8;
      const curl = Math.sin(t * Math.PI * 1.4 + phase * Math.PI * 2) * 2.4 * t;
      const p3 = add3(add3(x.tip, x.dir, -1 - t * 9), up, 1 + t * 9 + curl);
      const p = x.proj(p3);
      if (prev) glowLine(c, prev, p, t < 0.35 ? mixc(aura.hot, aura.core, 0.35) : aura.core, k * 0.8 * (1 - t * 0.85), hidden(p3, p));
      prev = p;
    }
    for (let i = 0; i < n; i++) {
      const t = (((hash(i, 181) + phase * (0.8 + 0.4 * hash(i, 182))) % 1) + 1) % 1;
      const back = t * 11 + hash(i, 183) * 5;
      const p3 = add3(add3(x.tip, x.dir, -back), up, 2 + t * 15 + (hash(i, 184) - 0.5) * 5);
      const q = x.proj([p3[0], p3[1], p3[2] + (hash(i, 185) - 0.5) * 6]);
      const a = Math.min(1, k * Math.pow(1 - t, 0.6) * (0.85 + 0.3 * hash(i, 186)));
      const under = hidden(p3, q);
      c.glow(q[0], q[1], aura.hot, a, under);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) c.glow(q[0] + dx, q[1] + dy, aura.core, a * 0.65, under);
      if (t < 0.3) for (const [dx, dy] of [[1, 1], [-1, -1], [1, -1], [-1, 1]] as const) c.glow(q[0] + dx, q[1] + dy, aura.edge, a * 0.3, under);
    }
  };

// ── Idle ─────────────────────────────────────────────────────────────────────────────────────

const idle = Array.from({ length: 8 }, (_, i): ChibiPose => {
  // A breath: everything above the knees settles exactly one pixel for the second half of the
  // loop (a whole pixel, so the hair's clumps do not shimmer), the left hand with it, while the
  // lance barely moves (its hand stays almost where it was), the cape and the ponytail sway slowly
  // round and he blinks once. The point sheds sparks all the while.
  const out = i >= 4 ? 1 : 0;
  return pose(AT_EASE, {
    y: 1 + out,
    handF: [5, 13 - out * 0.85, 9.5],
    handB: [0, 17 + out * 0.4, 6.5],
    sway: Math.sin((2 * Math.PI * (i + 1)) / 8) * 0.25,
    phase: i / 8,
    wind: 0.16 + wave(i, 8) * 0.14,
    face: i === 6 ? 'closed' : 'smirk',
    fx: { rune: 0.3 + wave(i, 8) * 0.2, extra: sparks(0.9, i / 8, 7) },
  });
});

// ── Battle ───────────────────────────────────────────────────────────────────────────────────

const BOUNCE = 8;
const bounce = (i: number): number => wave(((i % BOUNCE) + BOUNCE) % BOUNCE, BOUNCE);

const battle = Array.from({ length: BOUNCE }, (_, i): ChibiPose => {
  // Down on the beat and springing back up, quick and light. The point dips a beat behind the
  // body, the head nods a frame behind it, and the cape and hair lift a little as he drops: a
  // steady breeze keeps the cape out behind him in every frame, so it never pops.
  const b = bounce(i);
  const lag = b - bounce(i - 1);
  return pose(READY, {
    y: 4.6 + b * 3,
    lean: 7 + b * 2.5,
    head: 1 + bounce(i - 1) * 3,
    handF: [-4, 16 + b * 1.2, 7],
    weapon: 55 + bounce(i - 1) * 6,
    wind: 0.8 + Math.max(0, lag) * 0.15,
    lift: 0.1 + lag * 0.35,
    sway: Math.sin((2 * Math.PI * (i - 1)) / BOUNCE) * 0.2,
    phase: i / BOUNCE,
    fx: { rune: 0.5 + bounce(i - 2) * 0.3, extra: sparks(1, i / BOUNCE, 8) },
  });
});

/** The first battle frame: the skill and state clips hand over from it and back to it. */
const STANCE0 = battle[0] as ChibiPose;

// ── Move ─────────────────────────────────────────────────────────────────────────────────────

/** The stride: contact, down, passing, flight, then the same with the other leg. Long legs, long strides. */
const STRIDE: { f: [number, number]; b: [number, number]; y: number }[] = [
  { f: [13, 0], b: [-11, -6], y: 2.4 },
  { f: [7, 0], b: [-9, -11], y: 4.4 },
  { f: [0, 0], b: [3, -9.5], y: 1.2 },
  { f: [-8, -1.5], b: [11, -4.5], y: -3 },
];

const move = Array.from({ length: 8 }, (_, i): ChibiPose => {
  const k = STRIDE[i % 4] as (typeof STRIDE)[number];
  const right = i < 4;
  const swing = Math.cos((2 * Math.PI * i) / 8);
  return {
    x: 2,
    y: k.y,
    lean: 22 + (i % 4 === 1 ? 2 : 0),
    twist: swing * 10,
    head: -10,
    look: -2,
    footF: right ? [k.f[0], k.f[1], 4.2] : [k.b[0], k.b[1], 4.2],
    footB: right ? [k.b[0], k.b[1], 4] : [k.f[0], k.f[1], 4],
    // The lance carried low in his right fist at the hip, out at his side in front of the cape,
    // its point trailing back and a little down and out (so toward the viewer it shows past his
    // right hip rather than end on); the left arm pumps against the legs.
    handF: [-3 - swing * 2, 19 - Math.abs(swing), 10],
    handB: [2 + swing * 7, 12 - Math.abs(swing) * 2.5, 8.5],
    weapon: -104 + swing * 4,
    roll: -10,
    yaw: -30,
    grip: -10,
    wind: 1.05,
    phase: i / 8,
    sway: swing * 0.2,
    fx: { speed: 0.8, dust: i % 4 === 0 ? 0.8 : 0, rune: 0.5, extra: sparks(0.8, i / 8) },
  };
});

// ── Into and out of the stance ───────────────────────────────────────────────────────────────

/**
 * Back into the battle stance: k of the way from a pose to the first battle frame, then `over` on
 * top (from k 0.5 the effects come from the battle frame, which has none). The combo's recoveries
 * use it, and so do the skill and state clips that hand back to the stance.
 */
export const settle = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(p, STANCE0, k), over);

/**
 * Out of the battle stance: k of the way from the first battle frame to a pose, then `over` on
 * top. A clip the battle loop hands over to starts with it, so its first frame carries on from the
 * stance. Keep k at 0.5 or more so the hands, face and effects come from the pose.
 */
export const fromReady = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(STANCE0, p, k), over);

/** A point on the lance `back` short of its tip in a pose, in hero space (turned into the turn-0 frame, as `tipOf`). */
export function alongOf(p: ChibiPose, back: number): V3 {
  const rig = solveRig(BUILD, p, W.grip2, W.haft);
  const t = add3(rig.weapon.o, rig.weapon.u, TIP - back);
  const a = ((p.turn ?? 0) * Math.PI) / 180;
  return [t[0] * Math.cos(a) - t[2] * Math.sin(a), t[1], t[0] * Math.sin(a) + t[2] * Math.cos(a)];
}

/** Adds streaks along the thrust line to pose `b`'s effects: from `reach` back along the lance from its point to the point. */
export const thrust = (b: ChibiPose, k = 1, width = 3, reach = 30): ChibiPose => withExtra(b, streak(alongOf(b, reach), tipOf(b), k, width));

/**
 * The head's own tip for a pose leaning `lean`, so that the head pitches `pitch` in all (the rig
 * tips the head by half the torso's lean on its own): in a lunge he keeps his head up and his eyes
 * on the foe, and toward the viewer his face stays as open as in the stance rather than showing
 * the crown.
 */
export const headUp = (lean: number, pitch = 3): number => pitch - lean * 0.5;

/** The core clips' poses, by clip. */
export const CORE_MOVES = { idle, battle, move };

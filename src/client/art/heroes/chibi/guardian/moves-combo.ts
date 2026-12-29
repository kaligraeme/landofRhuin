/**
 * The Guardian's combo: the five blows of the basic attack, each a hit of its own, in the chibi
 * pose format (rig.ts, ChibiPose), with a few effects of their own painted through `fx.extra`.
 * Wind-up frames come first (0.06 s each) and the rest share the clip's seconds. The server lands
 * a blow as its swing starts, so each strikes on the first frame after its wind-up.
 *
 *   atk1  7  (1 wind-up) Oath Slash: a diagonal cut over the shield's rim, from high behind
 *            the right shoulder to low in front
 *   atk2  7  (1 wind-up) Rising Edge: from a crouch, a backhand cut back up the same diagonal,
 *            drawn up tall with the sword high at its end
 *   atk3  7  (1 wind-up) Shield Bash: thrown in behind the shield, its face square ahead and
 *            leading, the sword held back low; light bursts off its face and the kite's own shape
 *            in light flies on ahead
 *   atk4  8  (1 wind-up) Halo Sweep: a full turn to the left on the spot, the sword held out
 *            level at the waist, its trail closing into a halo of light that spreads and fades
 *   atk5  9  (2 wind-up) Dawnfall: the sword raised high as light gathers on its point, then
 *            brought down ahead: a half sun of rays rises where it lands and a wide fan of light
 *            breaks along the ground
 *
 * The cape and hair stream hardest a frame after a blow and float up at the stop, and each clip
 * eases into the battle stance (moves-core's `settle`). A cut leaves a swoosh that starts where
 * the sword was (`trail`): the frame before on the smear frame, the start of the swing on the hit
 * frame, so the whole stroke shows as one arc that then fades. The shield stays in front through
 * the cuts, its face turned toward the viewer (each pose sets its own hand and aim for that, as
 * the body's twist swings the forearm). The chibi head is too big for the hands to get above it, so a
 * raised sword hand goes beside it, out to the right (`handF` about `[-7, -8, 13]`), clear of the
 * face side on and from the front.
 */
import type { RGB, Vec } from '../../paint.js';
import { glowLine, pierce, starburst } from '../fx.js';
import { mixc, scanPoly } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, lerp3, norm3, pose, rad, solveRig, sub3, type V3 } from '../rig.js';
import { heaterOutline } from '../shield.js';
import { GUARDIAN, KITE_SHAPE } from './design.js';
import { READY, settle, SHIELD_CARRY } from './moves-core.js';
import { both, type Extra, gather, onHead, SKY, tipRays } from './moves-skills.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = GUARDIAN.build;
const GRIP2 = GUARDIAN.weapon.grip2;
const REACH = GUARDIAN.weapon.reach[1];

/** Turns a hero-space point about the vertical by `deg` (as a change of `turn` does). */
function turnPoint(p: V3, deg: number): V3 {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

/**
 * Where a smear starts for a blow swung from pose `a` to pose `b`: the sword angle, roll and yaw
 * that point from b's grip (the smear's centre) at a's tip, so the swoosh begins where the sword
 * was in pose a even when the hand has travelled. The angle comes out on the side of a's own
 * angle, so the arc sweeps the way the sword went.
 */
function trail(a: ChibiPose, b: ChibiPose): { from: number; roll: number; yaw: number } {
  const ra = solveRig(BUILD, a, GRIP2);
  const rb = solveRig(BUILD, b, GRIP2);
  const tip = turnPoint(add3(ra.weapon.o, ra.weapon.u, REACH), (a.turn ?? 0) - (b.turn ?? 0));
  const d = norm3(sub3(tip, rb.weapon.o));
  // weaponAxes gives u = (sinθ·cosψ, cosθ·cosρ − sinθ·sinψ·sinρ, cosθ·sinρ + sinθ·sinψ·cosρ):
  // for each yaw ψ that can reach d there are two (θ, ρ); keep the one nearest a's own.
  const wrap = (x: number, near: number): number => x + 360 * Math.round((near - x) / 360);
  const a0 = { from: a.weapon, roll: a.roll ?? 0, yaw: a.yaw ?? 0 };
  let best = { ...a0, cost: Infinity };
  for (let yaw = -80; yaw <= 80; yaw += 2) {
    const cy = Math.cos(rad(yaw));
    if (Math.abs(d[0]) > cy) continue;
    const st = d[0] / cy;
    for (const sign of [1, -1]) {
      const ct = sign * Math.sqrt(1 - st * st);
      const from = wrap((Math.atan2(st, ct) * 180) / Math.PI, a0.from);
      const roll = wrap(((Math.atan2(d[2], d[1]) - Math.atan2(st * Math.sin(rad(yaw)), ct)) * 180) / Math.PI, a0.roll);
      const cost = Math.abs(from - a0.from) + Math.abs(roll - a0.roll) + Math.abs(yaw - a0.yaw);
      if (cost < best.cost) best = { from, roll, yaw, cost };
    }
  }
  return { from: best.from, roll: best.roll, yaw: best.yaw };
}

/** A swing's arc leaves out this share of it at its start, and is at most `LONGEST` degrees long: see `smear`. */
const LATE = 0.22;
const LONGEST = 156;

/**
 * Adds a smear to a pose's effects, so the hit and follow-through frames show the whole stroke from
 * pose `start` as one great crescent, fading as it goes. `width` is how wide its belly is and
 * `reach` how far out it is thrown, both in lengths of the blade. It begins a little way into the
 * swing, once the sword has come round out of the wind-up: a sweep of about half a turn has no one
 * side to show the viewer and could open the wrong way, so none is that long.
 */
const smear = (start: ChibiPose, p: ChibiPose, width: number, reach: number, alpha = 1): ChibiPose => {
  const t = trail(start, p);
  const late = Math.max(LATE, 1 - LONGEST / Math.abs(p.weapon - t.from));
  const from = lerp(t.from, p.weapon, late);
  const roll = lerp(t.roll, p.roll ?? 0, late);
  const yaw = lerp(t.yaw, p.yaw ?? 0, late);
  return { ...p, fx: { ...p.fx, smear: { from, roll, yaw, width, reach, alpha } } };
};

// ── Effects of the combo's own ───────────────────────────────────────────────────────────────

/**
 * A beam of light on screen from `P` to `Q`, `w0` wide at its start and `w1` at its end: white-hot
 * where it starts, gold and fading to nothing as it goes, soft where it crosses the figure and never on the
 * face (`under`: behind the figure).
 */
function ray(x: FxContext, P: Vec, Q: Vec, w0: number, w1: number, k: number, under: boolean): void {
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
    put(px, py, t < 0.35 ? mixc(aura.hot, aura.core, t / 0.35) : aura.core, k * 0.75 * Math.pow(1 - t, 0.85));
  });
  for (let i = 0; i <= L * 0.8; i++) put(P[0] + (d[0] * i) / L, P[1] + (d[1] * i) / L, aura.hot, k * 0.85 * (1 - i / L));
}

/** A beam between two points in hero space: one behind the figure passes behind it. */
const beam = (x: FxContext, a: V3, b: V3, w0: number, w1: number, k: number): void => ray(x, x.proj(a), x.proj(b), w0, w1, k, x.behind(lerp3(a, b, 0.5)));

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
 * thin, every other pixel, so what it passes shows through.
 */
function kiteWave(x: FxContext, d: number, size: number, a: number): void {
  const { c, rig } = x;
  const g = rig.offhand.o;
  const o: V3 = [g[0] + d, Math.max(g[1], -KITE_SHAPE.bottom * size + 1), g[2] * clamp(1 - d / 60, 0, 1)];
  const under = x.behind(o);
  const outline = (k: number): Vec[] => KITE.map(([u, v]) => x.proj(add3(o, [0, u * size * k, v * size * k])));
  const put = (pts: Vec[], col: RGB, al: number, sparse: boolean): void =>
    scanPoly(pts, c.w, c.h, (px, py) => {
      if ((sparse && (px + py) % 2 !== 0) || (!under && onHead(x, px, py))) return;
      c.glow(px, py, col, !under && c.opaque(px, py) ? al * 0.6 : al, under);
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

/** How far ahead of the shield the bash's wave flies: out to just short of what the bash hits. */
const BASH_FLIES = 84;

/**
 * The light a bash throws off the shield's face (`k` from 0, just struck, to 1, spent): a great
 * star and long beams bursting off it ahead and to all sides, a spearhead of light driven out in
 * front, and waves in the kite's own shape flying on ahead, growing as they go until they stand
 * taller than she does. Seen from behind it all blazes out round the figure.
 */
const bashLight =
  (k: number): Extra =>
  (x) => {
    const { c, tipB, aura, hash } = x;
    const fade = 1 - k * 0.7;
    const under = x.behind(tipB);
    for (let i = 0; i < 16 && k < 0.6; i++) {
      const phi = ((i + 0.5) / 16) * Math.PI * 2;
      const al = rad(i % 2 ? 36 : 66);
      const dir: V3 = [Math.cos(al), Math.sin(al) * Math.sin(phi), Math.sin(al) * Math.cos(phi)];
      const from = 12 + 34 * k;
      // Longer up and down than out to the sides, to keep to the width of what the bash hits.
      const len = (i % 2 ? 54 : 36 + 22 * Math.abs(Math.sin(phi))) * (0.85 + 0.25 * hash(i, 153)) * (1 - 0.45 * k);
      beam(x, add3(tipB, dir, from), add3(tipB, dir, from + len), 2, i % 2 ? 6 : 8, fade * (under ? 1.3 : 1));
    }
    if (k < 0.6) pierce(x, add3(tipB, [1, 0, 0], 32), [1, 0, 0], k, { len: 46, width: 50, rings: 1, skip: (px, py) => onHead(x, px, py) });
    for (const [lag, a] of [[0.56, 0.35], [0.28, 0.6], [0, 1]] as const) {
      const t = k - lag;
      if (t < 0) continue;
      const d = 8 + (BASH_FLIES - 8) * Math.pow(t, 0.85);
      kiteWave(x, d, 1.45 + 0.016 * d, a * (1 - k * k * 0.6));
    }
    if (k < 0.7) starburst(c, x.proj(tipB), 2.8 * (1 - k * 0.8), aura.hot, aura.core, 1, under);
  };

/** How far out Halo Sweep's light runs: just short of what the turn hits (3.4 tiles, 139 px). */
const HALO = 121;
/** How far the halo is opened toward the viewer (its far side raised, the near side dropped), as the engine's own spinning arcs are. */
const HALO_OPEN = 0.1;

/**
 * The halo a full turn leaves (`k` from 0, just closed, to 1, spread and gone): a great level ring
 * of light at waist height where the arc went round, white-hot at its rim, broad and gold within, a
 * pale blue fringe without, long and short rays standing in from it as on a painted sun. Its far
 * half passes behind the figure.
 */
const halo =
  (k: number, height = 30): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const g = rig.pelvis.o;
    const R = HALO + 5 * k;
    const fade = 1 - Math.pow(k, 1.5) * 0.8;
    const at = (th: number, r: number): Vec => {
      const flat: V3 = [Math.cos(th), 0, Math.sin(th)];
      return x.proj([g[0] + flat[0] * r, height - HALO_OPEN * cam.world(flat)[2] * r, g[2] + flat[2] * r]);
    };
    const back = (th: number): boolean => Math.sin(th + cam.yaw) < 0;
    const thick = 1 - k * 0.35;
    // From the rim in, in pixels.
    const bands: readonly [number, number, RGB, number][] = [
      [-3, -1.5, SKY, 0.5],
      [0, 5, aura.hot, 1],
      [5, 11, mixc(aura.hot, aura.core, 0.5), 0.95],
      [11, 25, aura.core, 0.85],
      [25, 34, aura.core, 0.45],
    ];
    const n = 120;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      const under = back((a0 + a1) / 2);
      for (const [d0, d1, col, a] of bands) {
        const pts = [at(a0, R - d0 * thick), at(a1, R - d0 * thick), at(a1, R - d1 * thick), at(a0, R - d1 * thick)];
        scanPoly(pts, c.w, c.h, (px, py) => {
          if (under || !onHead(x, px, py)) c.glow(px, py, col, a * fade, under);
        });
      }
    }
    // The rays, once it has closed: tapering points, every other one longer.
    for (let i = 0; i < 16 && k > 0.2; i++) {
      const th = ((i + 0.5) / 16) * Math.PI * 2;
      const wide = i % 2 ? 0.1 : 0.14;
      const from = R - 32.5 * thick;
      const pts = [at(th - wide, from), at(th + wide, from), at(th, from - (i % 2 ? 18 : 34) * thick)];
      const under = back(th);
      scanPoly(pts, c.w, c.h, (px, py) => {
        if (under || !onHead(x, px, py)) c.glow(px, py, aura.core, 0.62 * fade, under);
      });
    }
  };

/** The falling moon's bands from its edge in, as shares of its width: a loose thread outside it, then white-hot through gold to nothing. */
const MOON: readonly [number, number, RGB, number][] = [
  [-0.11, -0.065, GUARDIAN.aura.hot, 0.9],
  [0, 0.14, GUARDIAN.aura.hot, 1],
  [0.14, 0.27, mixc(GUARDIAN.aura.hot, GUARDIAN.aura.core, 0.5), 0.96],
  [0.27, 0.56, GUARDIAN.aura.core, 0.88],
  [0.56, 0.6, mixc(GUARDIAN.aura.core, [255, 255, 255], 0.35), 0.6],
  [0.6, 0.82, GUARDIAN.aura.core, 0.5],
  [0.82, 1, GUARDIAN.aura.core, 0.24],
];

/** How far out Dawnfall's light runs: just short of what the blow hits (3.65 tiles, 150 px). */
const DAWN = 134;

/**
 * Dawnfall's falling moon: a crescent far taller than she is, swept about her chest rather than her
 * hand, from high behind her over the top and down to the floor ahead, where the dawn breaks (`k` its
 * strength). Toward and away from the viewer, where the cut runs straight in or out of the picture,
 * it opens out to her left, as a cut from her right shoulder falls. All of it passes behind her.
 */
const moonfall =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig } = x;
    const view = cam.view;
    const o: V3 = [rig.pelvis.o[0] * 0.3, 44, 0];
    const e: V3 = view === 'side' ? [1, 0, 0] : [0, 0, view === 'front' ? -0.88 : -0.94];
    // It comes down to where the floor ahead is in each view: level with her, nearer, or farther off.
    const [from, to] = view === 'side' ? [-58, 108] : view === 'front' ? [-52, 128] : [-52, 100];
    const thick = DAWN * 0.58;
    const n = 48;
    const at = (t: number, f: number): Vec => {
      const th = rad(lerp(from, to, t));
      const wide = thick * Math.pow(Math.sin(Math.PI * (0.012 + 0.955 * Math.pow(t, 1.35))), 0.85);
      const r = DAWN * (0.92 + 0.08 * Math.sqrt(t)) - f * wide;
      return x.proj(add3(add3(o, e, Math.sin(th) * r), [0, 1, 0], Math.cos(th) * r));
    };
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const fade = 0.3 + 0.7 * Math.pow(t1, 0.8);
      for (const [f0, f1, col, a] of MOON) scanPoly([at(t0, f0), at(t1, f0), at(t1, f1), at(t0, f1)], c.w, c.h, (px, py) => c.glow(px, py, col, a * k * fade, true));
    }
  };

/** Half the fan of Dawnfall, in degrees either side of straight ahead. */
const FAN = 80;

/**
 * The dawn that breaks where Dawnfall lands (`k` from 0, just struck, to 1, spent): a great
 * starburst and a towering half sun of rays rising from the blade's point, behind the figure in
 * every view; and along the ground ahead a fan of beams 160 degrees wide, out to the end of the
 * blow's reach, behind a broad bright front with a pale blue fringe, tall spikes of light breaking
 * up out of the floor all along it.
 */
const dawn =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig, tip, aura, hash } = x;
    const o: V3 = [Math.min(4, rig.pelvis.o[0]), 0, 0];
    const R = 62 + (DAWN - 68) * Math.pow(k, 0.7);
    const fade = 1 - Math.pow(k, 2) * 0.7;
    const at = (deg: number, r: number, h = 0): V3 => [o[0] + Math.cos(rad(deg)) * r, h, o[2] + Math.sin(rad(deg)) * r];
    // The rays: gone before the fan is.
    const rise = clamp(1 - k * 1.15, 0, 1);
    // Toward the viewer they rise from under the feet, not from the point ahead, to stand clear of the figure.
    const P = x.proj(Math.sin(cam.yaw) > 0.8 ? o : [tip[0], 0, tip[2]]);
    if (k < 0.4) starburst(c, x.proj(tip), 2.3 - 2.4 * k, aura.hot, aura.core, 1, x.behind(tip));
    for (let i = 0; i < 13 && rise > 0; i++) {
      const th = rad(lerp(-76, 76, i / 12));
      const tall = (i % 2 ? 62 : 88) * (0.8 + 0.4 * Math.min(1, k * 3)) * (1 + 0.15 * Math.abs(Math.sin(cam.yaw))) * (0.92 + 0.16 * hash(i, 164));
      // None leans out past the blow's reach.
      const L = Math.min(tall, (DAWN * 0.86 - Math.sign(th) * (P[0] - cam.ax)) / Math.max(0.1, Math.abs(Math.sin(th))));
      ray(x, P, [P[0] + Math.sin(th) * L, P[1] - Math.cos(th) * L], 2.4, i % 2 ? 8 : 13, rise, true);
    }
    // The light on the floor inside the front, every other pixel so the floor shows through.
    const front = Array.from({ length: 31 }, (_, i) => x.proj(at(lerp(-FAN, FAN, i / 30), R)));
    scanPoly([x.proj(o), ...front], c.w, c.h, (px, py) => {
      if ((px + py) % 2 === 0) c.glow(px, py, aura.core, 0.4 * fade, true);
    });
    for (let i = 0; i < 13; i++) {
      const deg = lerp(-FAN + 4, FAN - 4, i / 12);
      beam(x, at(deg, 16), at(deg, R * (i % 2 ? 0.8 : 0.95)), 2, i % 2 ? 6 : 10, fade);
    }
    // The front: a broad band pointed at both ends, white-hot at its edge.
    const m = 40;
    for (let i = 0; i < m; i++) {
      const d0 = lerp(-FAN, FAN, i / m);
      const d1 = lerp(-FAN, FAN, (i + 1) / m);
      const w = 0.25 + 0.75 * Math.sin((Math.PI * (i + 0.5)) / m);
      const under = x.behind(at((d0 + d1) / 2, R));
      for (const [r0, r1, col, a] of [[-3.5, -1.5, SKY, 0.5], [0, 4, aura.hot, 1], [4, 9, mixc(aura.hot, aura.core, 0.5), 0.9], [9, 19, aura.core, 0.7]] as [number, number, RGB, number][]) {
        const pts = [at(d0, R - r0 * w), at(d1, R - r0 * w), at(d1, R - r1 * w), at(d0, R - r1 * w)].map((p) => x.proj(p));
        scanPoly(pts, c.w, c.h, (px, py) => {
          if (under || !onHead(x, px, py)) c.glow(px, py, col, a * fade, under);
        });
      }
    }
    for (let i = 0; i < 13; i++) {
      const deg = lerp(-FAN + 4, FAN - 4, i / 12) + (hash(i, 161) - 0.5) * 8;
      const r = R * (0.74 + 0.22 * hash(i, 162));
      const tall = (34 + 22 * hash(i, 163)) * Math.sin(Math.PI * clamp(k * 0.75 + 0.2, 0, 1));
      if (tall > 14) beam(x, at(deg, r), at(deg, r + tall * 0.12, tall), 8, 0.8, fade);
    }
  };

// ── The combo ────────────────────────────────────────────────────────────────────────────────

/** The shield kept in front through a cut. */
const TUCK = SHIELD_CARRY;

// atk1: high behind the right shoulder, down across to low in front, over the shield's rim.
const A1_COCK = pose(READY, { x: -7, y: 7, lean: -15, twist: 34, head: 2, look: -14, footF: [14, -3, 5.6], footB: [-15, 0, 5], handF: [-11, -6, 14], weapon: -66, roll: 45, yaw: -20, big: 1.12, ...TUCK, handB: [8, 14, 6], wind: 0.1, lift: 0.3, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.5 } });
const A1_SWING = pose(READY, { x: 9, y: 8, lean: 20, twist: 4, head: 0, look: -2, footF: [23, 0, 5.4], footB: [-14, 0, 4.8], handF: [17, 5, 3], weapon: 114, roll: 46, yaw: -20, big: 1.35, ...TUCK, handB: [5, 14, 13], yawB: -30, wind: 0.7, lift: 0, phase: 0.25, face: 'shout', fx: { dust: 0.8, rune: 1 } });
const A1_HIT = pose(READY, { x: 13, y: 12, lean: 32, twist: -26, head: -6, look: 14, footF: [24, 0, 5.6], footB: [-15, 0, 4.8], handF: [18, 14, -4], weapon: 126, roll: 44, yaw: -20, big: 1.3, ...TUCK, handB: [4, 12, 16], yawB: -30, rollB: 0, wind: 1.1, lift: -0.1, phase: 0.4, face: 'shout', fx: { impact: 1.3, dust: 1, rune: 1 } });
const A1_FOLLOW = pose(A1_HIT, { y: 13, lean: 35, twist: -34, head: -6, look: 18, handF: [15, 17, -7], weapon: 150, big: 1.15, wind: 1.05, lift: 0.12, phase: 0.55, face: 'grit', fx: { dust: 0.6, rune: 0.6 } });

const atk1: ChibiPose[] = [
  A1_COCK,
  smear(A1_COCK, A1_SWING, 0.9, 1.65),
  smear(A1_COCK, A1_HIT, 1, 1.55),
  smear(A1_COCK, A1_FOLLOW, 0.8, 1.72, 0.45),
  pose(A1_FOLLOW, { y: 12, lean: 29, twist: -26, head: -3, look: 12, handF: [14, 15, -4], weapon: 136, big: 1.05, wind: 0.8, lift: 0.22, phase: 0.7, face: 'stern', fx: { rune: 0.3 } }),
  settle(A1_FOLLOW, 0.5, { big: 1, wind: 0.4, lift: 0.25, phase: 0.85, face: 'stern', fx: undefined }),
  settle(A1_FOLLOW, 0.88, { big: 1, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk2: from low on the left, up across the body to high on the right: a rising backhand.
const A2_COCK = pose(READY, { x: -3, y: 14, lean: 24, twist: -36, head: -4, look: 18, footF: [13, 0, 5.4], footB: [-13, 0, 5], handF: [-3, 13, -3], weapon: 262, roll: 34, yaw: 16, big: 1.12, ...TUCK, handB: [4, 14, 17], yawB: -30, rollB: 0, wind: 0.15, lift: -0.1, sway: -0.4, phase: 0.1, face: 'grit', fx: { rune: 0.5, dust: 0.4 } });
const A2_SWING = pose(READY, { x: 8, y: 7, lean: 14, twist: -4, head: 0, look: 4, footF: [21, 0, 5.4], footB: [-12, 0, 4.8], handF: [18, 1, 8], weapon: 36, roll: 34, yaw: 0, big: 1.35, ...TUCK, handB: [4, 14, 15], yawB: -30, wind: 0.6, lift: -0.4, phase: 0.25, face: 'shout', fx: { dust: 0.8, rune: 1 } });
const A2_HIT = pose(READY, { x: 11, y: -1, lean: -12, twist: 26, head: -8, look: -12, footF: [18, 0, 5.4], footB: [0, 0, 4.6], handF: [-3, -11, 13], weapon: -14, roll: 32, yaw: 0, big: 1.32, ...TUCK, handB: [5, 15, 11], wind: 0.9, lift: -0.3, phase: 0.4, face: 'shout', fx: { impact: 1.2, dust: 0.5, rune: 1 } });
const A2_FOLLOW = pose(A2_HIT, { y: -1.5, lean: -17, twist: 34, head: -10, look: -16, handF: [-8, -9, 14], weapon: -40, big: 1.18, wind: 0.7, lift: 0, phase: 0.55, face: 'grit', fx: { rune: 0.6 } });
/** The way down from the high finish: the hand dropped to the right side, the sword tipped out that way, clear of the face. */
const A2_DOWN = pose(READY, { x: 5, y: 4, lean: 4, twist: 4, head: 0, footF: [13, 0, 5.2], handF: [5, 6, 10.5], weapon: -10, roll: 50, yaw: -8, ...TUCK, handB: [4, 16, 12], yawB: -30, rollB: 10, wind: 0.35, lift: 0.2, phase: 0.85, face: 'stern' });

const atk2: ChibiPose[] = [
  A2_COCK,
  smear(A2_COCK, A2_SWING, 0.9, 1.6),
  smear(A2_COCK, A2_HIT, 0.95, 1.75),
  smear(A2_COCK, A2_FOLLOW, 0.8, 1.95, 0.45),
  pose(A2_FOLLOW, { y: 0, lean: -12, twist: 26, look: -10, handF: [-7, -8, 13.5], weapon: -44, big: 1.06, wind: 0.5, lift: 0.15, phase: 0.7, face: 'stern', fx: { rune: 0.3 } }),
  A2_DOWN,
  settle(A2_DOWN, 0.9, { wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk3: coiled behind the shield, then the whole body thrown in behind it, the shield square
// ahead and leading, the sword held back low out of the way.
const A3_COIL = pose(READY, { x: -8, y: 13, lean: 4, twist: -40, head: 2, look: 22, footF: [10, 0, 5.4], footB: [-17, 0, 4.8], handF: [-9, 12, 13], weapon: -84, roll: 0, yaw: -30, handB: [2, 14, 4], elbowB: [0.5, -0.2, 0.6], yawB: -10, rollB: 0, weaponB: 0, bigB: 1.12, wind: 0.1, sway: -0.3, phase: 0.05, face: 'grit', fx: { runeB: 0.4, aura: 0.4, dust: 0.4 } });
/** The bash: hurled up off the back foot into a long lunge, the shield swollen and leading, the sword flung back. */
const A3_BASH = pose(READY, { x: 17, y: 8, lean: 24, twist: 36, head: -10, look: -16, footF: [31, 0, 5.4], footB: [-8, 0, 4.8], handF: [-10, 11, 13], weapon: -98, roll: 0, yaw: -30, handB: [10, 13, 9], elbowB: [1, 0, 1], yawB: -36, rollB: 6, weaponB: 22, bigB: 1.4, wind: 1.05, phase: 0.25, face: 'shout' });
/** Drawn back up behind the shield, on the way into the battle stance. */
const A3_BACK = pose(A3_BASH, { weapon: -70, handB: [8, 14, 12], elbowB: [0.5, -0.2, 0.4], yawB: -34, rollB: 6, weaponB: 4, bigB: 1 });

const atk3: ChibiPose[] = [
  A3_COIL,
  pose(A3_BASH, { fx: { runeB: 0.8, aura: 0.7, ghosts: { k: 1, n: 3, gap: 13 }, speed: 1, dust: 1, extra: bashLight(0.04) } }),
  pose(A3_BASH, { x: 19, lean: 27, footB: [-6, 0, 4.8], bigB: 1.36, wind: 1.15, phase: 0.4, fx: { runeB: 0.6, aura: 0.3, ghosts: { k: 0.6, n: 3, gap: 13 }, dust: 1, extra: bashLight(0.36) } }),
  pose(A3_BASH, { x: 19, y: 9, lean: 26, footB: [-6, 0, 4.8], bigB: 1.25, wind: 0.9, phase: 0.55, face: 'grit', fx: { runeB: 0.4, dust: 0.6, extra: bashLight(0.68) } }),
  pose(A3_BASH, { x: 15, lean: 21, twist: 24, footF: [27, 0, 5.4], bigB: 1.1, weaponB: 12, wind: 0.6, lift: 0.1, phase: 0.7, face: 'stern', fx: { runeB: 0.2, extra: bashLight(1) } }),
  settle(A3_BACK, 0.5, { wind: 0.4, lift: 0.12, phase: 0.85, face: 'stern', fx: undefined }),
  settle(A3_BACK, 0.88, { wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk4: coiled right round to the left, the sword drawn across her, then a full turn to the right
// on the spot, sword and shield flung out level either side, the blade cutting across the front
// first and all the way round.
const A4_COCK = pose(READY, { x: -1, y: 11, lean: 12, twist: -34, turn: -40, head: 2, look: 34, footF: [10, 0, 6.4], footB: [-10, 0, 6], handF: [1, 12, -10], weapon: 94, roll: 0, yaw: -134, big: 1.12, ...TUCK, handB: [0, 15, 14], yawB: -20, rollB: 0, wind: 0.2, flare: 0.2, sway: -0.5, phase: 0.05, face: 'grit', fx: { rune: 0.7, dust: 0.5 } });
/** The turn: `turn` degrees round, the blade held out level to the right and the shield to the left, the arc `tail` degrees long behind the blade. */
const a4Spin = (turn: number, tail: number, phase: number, over: Partial<ChibiPose> = {}): ChibiPose =>
  pose(READY, { x: 0, y: 7, lean: 6, twist: 12, tilt: -6, turn, head: 0, look: 0, footF: [9, 0, 7.5], footB: [-9, 0, 7], handF: [3, 12, 17], weapon: 90, roll: 0, yaw: 86, big: 1.35, handB: [3, 12, 17], elbowB: [0.3, -0.2, 0.8], yawB: 30, rollB: 0, weaponB: 0, bigB: 1.1, wind: 0.6, flare: 1, lift: 0.25, sway: -0.5, phase, face: 'shout', fx: { ring: { from: turn + 90 - tail, to: turn + 90, height: 30, radius: HALO, band: 0.56 }, rune: 1.2, dust: 0.8 }, ...over });
const A4_END = a4Spin(360, 0, 0.7, { x: 2, y: 9, lean: 10, twist: 24, tilt: 0, footF: [15, 0, 6.4], footB: [-13, 0, 6], handF: [-2, 13, 17], yaw: 104, big: 1.2, bigB: 1, handB: [5, 14, 10], yawB: -30, face: 'grit', fx: { rune: 1 } });

const atk4: ChibiPose[] = [
  A4_COCK,
  a4Spin(48, 210, 0.2),
  a4Spin(160, 290, 0.35),
  a4Spin(265, 330, 0.5),
  pose(A4_END, { fx: { ring: { from: 130, to: 458, height: 30, radius: HALO, band: 0.56, alpha: 0.54 }, rune: 1.2, dust: 1, extra: halo(0.05) } }),
  pose(A4_END, { y: 8, twist: 18, flare: 0.7, big: 1.1, phase: 0.8, fx: { rune: 0.7, dust: 0.4, extra: halo(0.45) } }),
  settle(pose(A4_END, { handF: [2, 9, 14], weapon: -5, roll: 75, yaw: 0 }), 0.5, { turn: 360, big: 1, flare: 0.35, wind: 0.35, lift: 0.15, phase: 0.9, face: 'stern', fx: { rune: 0.3, extra: halo(0.85) } }),
  settle(A4_END, 0.9, { turn: 360, big: 1, flare: 0, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk5: heaved back and up as light gathers on the sword's point, a leap at full stretch with it
// blazing behind her head, then brought down ahead with the whole body's weight, onto a knee; dawn
// breaks over the floor ahead from where it lands.
const A5_RAISE = pose(READY, { x: -5, y: 11, lean: -8, twist: 26, head: 2, look: -12, footF: [12, 0, 5.8], footB: [-14, 0, 5], handF: [-10, -3, 14], weapon: -52, roll: 22, yaw: -10, big: 1.12, ...TUCK, handB: [6, 14, 9], rollB: 5, wind: 0.15, lift: -0.2, phase: 0.05, face: 'grit', fx: { rune: 1, aura: 0.5, dust: 0.6, extra: gather(0.6) } });
const A5_PEAK = pose(READY, { x: 1, y: -11, lean: -16, twist: 24, head: -8, look: -10, footF: [9, -16, 5.8], footB: [-9, -8, 5], handF: [-7, -12, 12.5], weapon: -26, roll: 14, yaw: -6, big: 1.22, ...TUCK, handB: [6, 13, 11], rollB: 0, wind: 0.2, lift: 0.4, phase: 0.15, face: 'shout', fx: { rune: 1.4, aura: 1, extra: both(gather(1), tipRays(1.2, 0, 36)) } });
const A5_FALL = pose(READY, { x: 13, y: 15, lean: 38, twist: -18, head: -16, look: 8, footF: [25, 0, 5.8], footB: [-4, 0, 5], kneel: 'B', handF: [18, 15, 1], weapon: 105, roll: 14, yaw: 0, big: 1.4, ...TUCK, handB: [-1, 10, 18], elbowB: [-0.3, 0, 1], yawB: -20, rollB: 0, wind: 0.75, lift: 0.05, phase: 0.3, face: 'shout' });

const atk5: ChibiPose[] = [
  A5_RAISE,
  A5_PEAK,
  pose(A5_FALL, { fx: { dust: 1, rune: 1.4, aura: 0.6, extra: both(moonfall(1), dawn(0.06)) } }),
  pose(A5_FALL, { y: 16, lean: 41, handF: [18, 16, 1], weapon: 106, big: 1.36, wind: 0.7, lift: 0.12, phase: 0.42, fx: { dust: 1, rune: 1.2, aura: 0.4, extra: both(moonfall(0.62), dawn(0.3)) } }),
  pose(A5_FALL, { y: 16, lean: 41, handF: [18, 16, 1], weapon: 107, big: 1.28, wind: 0.58, lift: 0.16, phase: 0.54, face: 'grit', fx: { dust: 0.6, rune: 0.9, aura: 0.2, extra: both(moonfall(0.26), dawn(0.55)) } }),
  pose(A5_FALL, { y: 15.5, lean: 39, handF: [18, 16, 1], weapon: 108, big: 1.18, wind: 0.45, lift: 0.1, phase: 0.66, face: 'grit', fx: { rune: 0.6, extra: dawn(0.8) } }),
  pose(A5_FALL, { y: 14, lean: 34, twist: -12, handF: [16, 14, 2], weapon: 110, big: 1.08, wind: 0.4, lift: 0, phase: 0.78, face: 'stern', fx: { rune: 0.4, extra: dawn(1) } }),
  settle(A5_FALL, 0.5, { kneel: undefined, big: 1, wind: 0.32, lift: 0.12, phase: 0.9, face: 'stern', fx: { rune: 0.2 } }),
  settle(A5_FALL, 0.88, { kneel: undefined, big: 1, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

/** The combo's poses, by clip. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

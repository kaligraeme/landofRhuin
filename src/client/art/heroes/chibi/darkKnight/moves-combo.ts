/**
 * The Dark Knight's basic attack: a combo of five greatsword hits, each a named skill with a clip
 * of its own, in the chibi pose format (rig.ts, ChibiPose). The blow lands as the clip starts, so
 * each has a frame of wind-up (two for the finisher) before it shows, and its last frames settle
 * into the battle stance (moves-core's `settle`).
 *
 *   atk1  7  (1 wind-up) Heavy Slash: a diagonal cut from high behind the right shoulder to low in
 *            front, off a deep lunge, a great crescent over the top
 *   atk2  8  (1 wind-up) Spinning Slash: coiled to the left, then once round on the left foot with
 *            the blade held out level, a broad ring of light sweeping round as far as it hits
 *   atk3  9  (1 wind-up) Kick-Slash: the right knee up, the boot driven out straight at chest
 *            height for three frames, a pale spearhead of force and an opening ring ahead of it, the
 *            blade drawn back meanwhile; then the kick's turn brings the blade round, a wide rising
 *            crescent from low behind on the right up to high in front
 *   atk4  8  (1 wind-up) Cross Slash: a lunging cut from high on the left to low on the right, a
 *            deeper one from high on the right to low on the left, and the X of light they leave
 *            hanging in front, taller than he is
 *   atk5  8  (2 wind-up) Guillotine: gathered low, the blade hoisted towering overhead in a leap,
 *            then dropped dead straight down onto a bent knee: a slab of light twice his height
 *            where it fell, the floor bursting into shards round it
 *
 * The blade itself swells as it swings (`big`) and settles again after. The coat and hair stream hardest a frame after a blow and float up as the swing stops. A swoosh
 * starts where the blade was (`trail`; the kick's cut from where the kick left it, swung on low
 * behind him): the frame before on a smear frame, the start of the swing on the impact frame, so the whole stroke shows as
 * one arc that then fades. The kick and the guillotine turn the whole body some way to the left, so
 * that toward and away from the viewer the leg and the falling blade show beside the body instead
 * of pointing straight along the view.
 * The chibi head is too big for the hands to get above it, so raised hands go beside it, behind
 * and out to the right (`handF` about `[-6 to -11, -8 to -11, 13 or 14]`): clear of the face side
 * on and seen from the front.
 */
import type { RGB, Vec } from '../../paint.js';
import { glowLine, pierce, starburst } from '../fx.js';
import { DARK_KNIGHT } from './design.js';
import { READY, settle } from './moves-core.js';
import { mixc } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, norm3, pose, rad, solveRig, sub3, type V3 } from '../rig.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = DARK_KNIGHT.build;
const GRIP2 = DARK_KNIGHT.weapon.grip2;
const REACH = DARK_KNIGHT.weapon.reach[1];

/** Turns a hero-space point about the vertical by `deg` (as a change of `turn` does). */
export function turnPoint(p: V3, deg: number): V3 {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

/**
 * Where a smear starts for a blow swung from pose `a` to pose `b`: the blade angle, roll and yaw
 * that point from b's grip (the smear's centre) at a's blade tip, so the swoosh begins where the
 * blade was in pose a, even when the hands have travelled. The angle comes out on the side of a's
 * own angle, so the arc sweeps the way the blade went.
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

/**
 * Adds a smear to a pose's effects, starting where the blade was in pose `start`: the frame before
 * for a smear frame, or the start of the swing so the impact and follow-through frames show the
 * whole stroke as one big arc, fading as it goes. `width` is how far down the blade the arc
 * reaches (kept narrow enough on overhead arcs to pass over the face); `reach` how far out it is
 * thrown, in lengths of the blade (the engine's own when left out).
 */
const smear = (start: ChibiPose, p: ChibiPose, width: number, alpha = 1, reach?: number): ChibiPose => ({ ...p, fx: { ...p.fx, smear: { ...trail(start, p), width, alpha, reach } } });

// ── Effects of the combo's own ───────────────────────────────────────────────────────────────

type Extra = (x: FxContext) => void;

/** Runs several extra painters in turn. */
export const both =
  (...fs: Extra[]): Extra =>
  (x) => {
    for (const f of fs) f(x);
  };

/** The kick's force: pale and bloodless, so it does not read as the blade's. */
const FORCE: { core: RGB; edge: RGB; hot: RGB } = { core: [255, 178, 176], edge: [150, 108, 140], hot: [255, 250, 246] };

/**
 * A kick landing (k from 0, just landed, to 1, spent): a spearhead of force driven on from the
 * boot, a flash at its toe and a great ring opening across the way the kick went, all in `FORCE`.
 */
const thud =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig } = x;
    const leg = rig.legR;
    const dir = norm3(sub3(leg.end, leg.mid));
    const at = add3(leg.end, dir, 11);
    const p = x.proj(at);
    const under = x.behind(at);
    pierce({ ...x, aura: FORCE }, at, dir, k * 0.8, { len: 76, width: 42, rings: 0 });
    // The ring faces along the kick: seen side on it is a thin ellipse, end on a full circle.
    const d = cam.vec(dir);
    const len = Math.hypot(d[0], d[1]) || 1;
    const along: Vec = [d[0] / len, d[1] / len];
    const squash = clamp(1.1 - len, 0.3, 1);
    const R = 19 + 21 * Math.sqrt(k);
    const n = Math.ceil(R * 9);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      for (const [dr, col, a] of [[0, FORCE.hot, 1], [-1, FORCE.hot, 0.8], [-2, FORCE.core, 0.6], [1, FORCE.core, 0.6]] as [number, RGB, number][]) {
        const u = Math.cos(th) * (R + dr) * squash;
        const v = Math.sin(th) * (R + dr);
        c.glow(p[0] + along[0] * u - along[1] * v, p[1] + along[1] * u + along[0] * v, col, a * (1 - k * 0.65), under);
      }
    }
    if (k < 0.6) starburst(c, p, 2 - k, FORCE.hot, FORCE.core, 1, under);
  };

/**
 * The light the crossed cuts leave hanging in front: a stroke for each cut made so far (`first`
 * from high on the left to low on the right, `second` the other way, each a strength), as tall as
 * he is and more, thick in the middle and drawn out to a point at both ends, white-hot along its
 * length. When both are fresh they burst where they cross, and slivers of light fly off (`grow`
 * sets how far the X has spread, from 1). Drawn flat to the viewer, so the X shows in every view;
 * toward the viewer it hangs low and wide, his face in the notch above the crossing.
 */
const cross =
  (first: number, second: number, grow = 1): Extra =>
  (x) => {
    const { c, cam, rig, aura, hash } = x;
    const side = cam.view === 'side';
    const front = cam.view === 'front';
    const at: V3 = [side ? 88 : 40, side ? 50 : front ? 24 : 42, 0];
    const o = x.proj(at);
    const under = x.behind(at);
    const w = (side ? 62 : 82) * grow;
    const h = (side ? 66 : front ? 56 : 68) * grow;
    // The first cut runs down to the right as seen from behind, so to the left as the viewer meets it.
    const across = front ? -1 : 1;
    // His face stays clear of the light.
    const face = x.proj(rig.head.o);
    const onFace = (px: number, py: number): boolean => cam.view !== 'back' && ((px - face[0]) / 14) ** 2 + ((py - face[1]) / 15) ** 2 < 1;
    const len = Math.hypot(w, h);
    const stroke = (dx: number, k: number): void => {
      if (k <= 0) return;
      const ux = (dx * w) / len;
      const uy = h / len;
      const half = 2.5 + 9.5 * k;
      const bands: [number, RGB, number][] = [
        [0.3, aura.hot, 1],
        [0.42, mixc(aura.hot, aura.core, 0.5), 0.95],
        [0.72, aura.core, 0.9],
        [1, mixc(aura.core, aura.edge, 0.6), 0.55],
      ];
      for (let py = -Math.ceil(h) - 12; py <= h + 12; py++) {
        for (let px = -Math.ceil(w) - 12; px <= w + 12; px++) {
          const t = (px * ux + py * uy) / len;
          if (Math.abs(t) >= 1 || onFace(o[0] + px, o[1] + py)) continue;
          // A bow, as a swung blade cuts.
          const off = Math.abs(-px * uy + py * ux + dx * 11 * (1 - t * t) - dx * 7) / (half * Math.pow(1 - t * t, 1.1) + 0.3);
          if (off > 1) continue;
          const [, col, a] = bands.find(([to]) => off <= to) as [number, RGB, number];
          c.glow(o[0] + px, o[1] + py, col, a * clamp(k * 1.1, 0, 1), under);
        }
      }
    };
    stroke(across, first);
    stroke(-across, second);
    const k = Math.min(first, second);
    if (k < 0.8) return;
    for (let i = 0; i < 10; i++) {
      const th = ((i + hash(i, 141) * 0.7) / 10) * Math.PI * 2;
      const r0 = len * (0.3 + 0.35 * hash(i, 142)) * (1 + (grow - 1) * 3);
      const r1 = r0 + 7 + 9 * hash(i, 143);
      const p: Vec = [o[0] + Math.cos(th) * r0, o[1] + Math.sin(th) * r0];
      const q: Vec = [o[0] + Math.cos(th) * r1, o[1] + Math.sin(th) * r1];
      if (onFace(p[0], p[1]) || onFace(q[0], q[1])) continue;
      glowLine(c, p, q, i % 3 ? aura.hot : aura.core, 0.9, under);
      glowLine(c, [p[0] + 1, p[1]], [q[0], q[1]], aura.core, 0.8, under);
    }
    starburst(c, o, 1 + k, aura.hot, aura.core, 1, under);
  };

/**
 * The guillotine's fall: a towering slab of light standing on the floor where the blade came down,
 * twice his height and shaped like a blade's end. Side on its straight edge, white-hot, is the line
 * the tip fell down, and its back bows out toward him, cooling from crimson to violet; toward and
 * away from the viewer it is seen on its edge, the white down its middle. Lines of speed fall
 * beside it. `k` is its strength, `height` how tall it stands; it thins as it dies.
 */
const drop =
  (k: number, height: number): Extra =>
  (x) => {
    const { c, cam, rig, aura, hash } = x;
    const far = x.tip[0] - 2;
    const g0 = x.proj([far - 78, 0, x.tip[2]]);
    const g1 = x.proj([far, 0, x.tip[2]]);
    const under = x.behind([far - 18, 0, x.tip[2]]);
    const side = cam.view === 'side';
    const dir = g1[0] >= g0[0] ? 1 : -1;
    // Away from the viewer its foot is higher up the frame.
    const top = height * (cam.view === 'back' ? 0.84 : 1);
    // How far it spreads at its foot, from the falling edge back toward him and (seen on edge) out beyond.
    const back = (side ? Math.abs(g1[0] - g0[0]) : 22) * (0.45 + 0.55 * k);
    const out = side ? 5 : 22 * (0.45 + 0.55 * k);
    const bands: [number, RGB, number][] = [
      [0.17, aura.hot, 1],
      [0.28, mixc(aura.hot, aura.core, 0.55), 0.95],
      [0.6, aura.core, 0.88],
      [0.66, mixc(aura.core, aura.edge, 0.75), 0.5],
      [0.86, mixc(aura.core, aura.edge, 0.45), 0.6],
      [1, aura.edge, 0.35],
    ];
    for (let y = 0; y < top; y++) {
      const t = y / top;
      // Full nearly to the top, then its back curves in to a point.
      const w = Math.pow(1 - Math.pow(t, 2.4), 0.85) * (0.86 + 0.14 * t);
      for (let i = -Math.ceil(out); i <= back; i++) {
        const f = i < 0 ? -i / (out * w) : i / (back * w);
        if (f > 1) continue;
        const [, col, a] = (side && i < 0 ? [1, aura.core, 0.85] : bands.find(([to]) => f <= to)) as [number, RGB, number];
        // The foot follows the floor back toward him.
        const foot = lerp(g1[1], g0[1], side ? clamp(i / back, 0, 1) : 0);
        c.glow(g1[0] - dir * i, foot - y, col, a * k * (1 - 0.35 * t * t), under);
      }
    }
    // The lines of speed, on the side away from him.
    const clear = Math.sign(g1[0] - x.proj(rig.pelvis.o)[0]) || 1;
    for (let i = 0; i < 6; i++) {
      const y0 = top * (0.12 + 0.5 * hash(i, 152));
      const px = g1[0] + clear * (out + 5 + ((i + hash(i, 151)) / 6) * 22);
      glowLine(c, [px, g1[1] - y0], [px, g1[1] - y0 - top * (0.14 + 0.2 * hash(i, 153))], i % 3 ? aura.core : aura.hot, 0.85 * k, under);
    }
  };

/**
 * A heavy blow into the floor at `at`, `k` from 0 (just struck) to 1 (spent): a broad ring of force
 * rolling out to `radius`, a crown of crimson shards bursting up round it and sinking again, and
 * cracks glowing out from the middle. What lies beyond him passes behind him.
 */
export const quake =
  (k: number, at: V3, radius: number, height = 40): Extra =>
  (x) => {
    const { c, cam, aura, hash } = x;
    const on = (r: number, th: number, u = 0): V3 => [at[0] + Math.cos(th) * r, u, at[2] + Math.sin(th) * r];
    // Behind him, or beyond the middle of the ring (and so behind whatever stands in it).
    const far = (r: number, th: number): boolean => Math.sin(th + cam.yaw) <= 0 || x.behind(on(r, th));
    const fade = 1 - k * 0.7;
    // The cracks: jagged, white-hot at the middle, dying toward their ends.
    for (let i = 0; i < 9; i++) {
      const th = ((i + hash(i, 161) * 0.6) / 9) * Math.PI * 2;
      const long = radius * (0.55 + 0.35 * hash(i, 162)) * Math.min(1, 0.6 + k);
      let p = x.proj(at);
      for (let s = 1; s <= 6; s++) {
        const q = x.proj(on((long * s) / 6, th + (hash(i * 7 + s, 163) - 0.5) * 0.34));
        glowLine(c, [p[0], p[1] + 1], [q[0], q[1] + 1], aura.edge, 0.7 * fade, far(long / 2, th));
        glowLine(c, p, q, s < 3 ? mixc(aura.hot, aura.core, k) : aura.core, (1 - s / 9) * fade, far(long / 2, th));
        p = q;
      }
    }
    const R = radius * (0.42 + 0.58 * Math.sqrt(k));
    const n = Math.ceil(R * 7);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      const under = far(R, th);
      for (const [r, col, a] of [[0, aura.hot, 1], [2.5, aura.hot, 0.8], [5, aura.core, 0.9], [8, aura.core, 0.7], [11, aura.core, 0.45], [14, aura.edge, 0.35], [18, aura.edge, 0.2]] as [number, RGB, number][]) {
        const p = x.proj(on(R - r, th));
        c.glow(p[0], p[1], col, a * fade, under);
      }
    }
    // The crown of shards: slim spikes leaning outward, tallest just after the blow.
    const tall = height * Math.sin(Math.PI * Math.min(1, 0.32 + k * 0.75));
    if (tall < 4) return;
    for (let i = 0; i < 13; i++) {
      const th = ((i + (hash(i, 171) - 0.5) * 0.9) / 13) * Math.PI * 2;
      const h = tall * (0.3 + 0.7 * hash(i, 172));
      const a = x.proj(on(R * 0.84, th));
      const b = x.proj(on(R * 0.84 + h * 0.75, th, h));
      const wide = 2 + h * 0.12;
      const under = far(R * 0.84, th);
      const y0 = Math.round(a[1]);
      const rows = Math.max(1, Math.round(a[1] - b[1]));
      for (let r = 0; r <= rows; r++) {
        const t = r / rows;
        const mid = lerp(a[0], b[0], t);
        const w = Math.max(0.5, wide * (1 - t));
        for (let px = Math.ceil(mid - w - 0.5); px + 0.5 <= mid + w; px++) {
          const f = (px + 0.5 - mid) / w;
          c.glow(px, y0 - r, f < -0.3 ? aura.hot : f < 0.4 ? aura.core : mixc(aura.core, aura.edge, 0.7), 1 - k * 0.4, under);
        }
      }
    }
  };

// ── The hits ─────────────────────────────────────────────────────────────────────────────────

// atk1: high behind the right shoulder, down across to low in front on the left.
const A1_COCK = pose(READY, { x: -6, y: 6, lean: -15, twist: -44, head: 2, look: 14, footF: [13, -3, 5.6], footB: [-14, 0, 5.4], handF: [-11, -7, 14], handB: undefined, grip: 0, weapon: -64, roll: 45, yaw: -8, big: 1.12, wind: 0.1, lift: 0.3, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.6 } });
const A1_SWING = pose(READY, { x: 7, y: 6, lean: 14, twist: -2, head: 2, footF: [21, 0, 5.8], footB: [-13, 0, 5.2], handF: [13, 1, 5], handB: undefined, grip: 0, weapon: 80, roll: 26, yaw: -14, big: 1.32, wind: 0.8, lift: 0, phase: 0.25, face: 'shout', fx: { rune: 1 } });
const A1_HIT = pose(READY, { x: 13, y: 12, lean: 33, twist: 24, head: -6, look: -8, footF: [23, 0, 6], footB: [-15, 0, 5.2], handF: [18, 14, -4], handB: undefined, grip: 0, weapon: 122, roll: 40, yaw: 0, big: 1.28, wind: 1.1, lift: -0.1, phase: 0.4, face: 'shout', fx: { impact: 1.4, dust: 1, rune: 1 } });
const A1_FOLLOW = pose(A1_HIT, { y: 13, lean: 36, twist: 30, head: -6, handF: [16, 17, -6], weapon: 140, big: 1.15, wind: 1.2, lift: 0.35, phase: 0.55, face: 'grit', fx: { dust: 0.6, rune: 0.7 } });

const atk1: ChibiPose[] = [
  A1_COCK,
  smear(A1_COCK, A1_SWING, 0.7),
  smear(A1_COCK, A1_HIT, 0.75),
  smear(A1_COCK, A1_FOLLOW, 0.6, 0.45),
  pose(A1_FOLLOW, { y: 12, lean: 31, twist: 22, head: -3, handF: [15, 15, -3], weapon: 130, big: 1.05, wind: 0.7, lift: 0.5, phase: 0.7, face: 'stern', fx: { rune: 0.4 } }),
  settle(A1_FOLLOW, 0.55, { big: 1, wind: 0.35, lift: 0.25, phase: 0.85, face: 'stern', fx: undefined }),
  settle(A1_FOLLOW, 0.88, { big: 1, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk2: coiled to the left out of the last cut, then once round on the spot, the blade level.
const A2_COIL = pose(READY, { x: 0, y: 8, lean: 10, twist: -22, turn: -45, head: 3, look: 14, footF: [9, 0, 6.2], footB: [-9, 0, 5.8], handF: [9, 12, -2], handB: [6, 12, -6], grip: 0, weapon: 92, roll: 0, yaw: -62, wind: 0.3, sway: -0.4, face: 'grit', fx: { rune: 0.6 } });

/** The turn at `turn` degrees: up on the left foot, the right leg swinging out behind the blade; the ring runs `tail` degrees back from it. */
const whirl = (turn: number, tail: number, phase: number): ChibiPose =>
  pose(READY, {
    x: 0,
    y: 4,
    lean: 4,
    twist: 10,
    tilt: -9,
    turn,
    head: 0,
    look: -8,
    footF: [-5, -6, 10],
    footB: [1, 0, 3],
    handF: [5, 11, 12],
    handB: undefined,
    grip: 0,
    weapon: 90,
    roll: 0,
    yaw: 84,
    wind: 0.5,
    flare: 1,
    lift: 0.15,
    phase,
    face: 'shout',
    big: 1.3,
    fx: { ring: { from: turn + 90 - tail, to: turn + 90, height: 36, radius: 146, tilt: 7 }, rune: 1 },
  });
const A2_LAND = pose(READY, { y: 7, lean: 14, twist: 4, turn: 352, head: 2, footF: [11, 0, 6], footB: [-10, 0, 5.4], handF: [9, 13, 8], handB: undefined, grip: 0, weapon: 84, roll: 0, yaw: 20, wind: 0.3, flare: 0.6, sway: -0.3, phase: 0.8, face: 'grit' });

const atk2: ChibiPose[] = [
  A2_COIL,
  whirl(35, 200, 0.1),
  whirl(125, 250, 0.25),
  whirl(215, 300, 0.4),
  whirl(300, 330, 0.55),
  pose(A2_LAND, { big: 1.15, fx: { ring: { from: 150, to: 372, height: 34, radius: 146, tilt: 7, alpha: 0.7 }, rune: 0.7, dust: 1 } }),
  settle(A2_LAND, 0.55, { turn: 360, wind: 0.3, flare: 0.3, phase: 0.9, fx: { rune: 0.4 } }),
  settle(A2_LAND, 0.9, { turn: 360, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk3: the right knee chambered, the boot driven out straight as the hips come round to the left,
// the blade cocked up and back clear of the leg, then let go on the same turn: from low behind him
// right round under and up in front, a wide rising crescent.
const A3_CHAMBER = pose(READY, { x: -4, y: 2, lean: -12, twist: 24, turn: -10, head: 4, look: 6, footF: [9, -23, 4.4], footB: [-3, 0, 4.6], handF: [-8, 9, 13], handB: [10, 8, 7], grip: 0, weapon: -78, roll: 14, yaw: -20, big: 1.08, wind: 0.2, lift: 0.3, phase: 0.1, face: 'grit', fx: { rune: 0.4 } });
const A3_KICK = pose(A3_CHAMBER, { x: 8, y: 0, lean: -34, twist: 10, turn: -52, head: 8, look: 44, footF: [40, -38, 5], footB: [-1, 0, 4.6], handF: [-9, 5, 14], handB: [2, 10, 12], weapon: -58, yaw: -14, big: 1.12, wind: 1.2, lift: 0, phase: 0.25, face: 'shout', fx: { rune: 0.4, dust: 0.8, extra: thud(0) } });
const A3_KICK2 = pose(A3_KICK, { x: 10, lean: -38, turn: -58, look: 46, footF: [42, -41, 4], handF: [-10, 4, 14], weapon: -64, lift: 0.15, phase: 0.4, fx: { rune: 0.6, dust: 0.4, extra: thud(0.42) } });
/** Round to his left, past the front, in every view: seen from behind the swing is edge on, and its arc belongs out ahead of him. */
const A3_ROUND = { side: -1, front: -1, back: -1 } as const;
// The blade's start: swung on down behind him as the boot comes down.
const A3_LOW = pose(READY, { x: 8, y: 8, lean: 10, twist: 34, turn: -50, footF: [20, 0, 5.8], footB: [-10, 0, 5], handF: [-2, 14, 13], handB: undefined, grip: 0, weapon: 238, roll: -62, yaw: 0 });
const A3_STOMP = pose(A3_LOW, { twist: 16, head: 2, look: 20, handF: [9, 13, 10], weapon: 108, big: 1.3, wind: 0.8, lift: -0.1, phase: 0.6, face: 'shout', fx: { rune: 0.8, dust: 1, way: A3_ROUND } });
const A3_CUT = pose(A3_STOMP, { x: 11, y: 7, lean: 14, twist: -28, turn: -40, head: -4, look: 14, footF: [22, 0, 5.8], footB: [-13, 0, 5], handF: [14, 4, -2], weapon: 42, big: 1.32, wind: 1, phase: 0.7, fx: { impact: 1.2, rune: 1, dust: 0.6, way: A3_ROUND } });
const A3_FOLLOW = pose(A3_CUT, { y: 6, lean: 6, twist: -36, head: -8, handF: [10, -3, -5], weapon: 14, big: 1.18, wind: 1, lift: 0.4, phase: 0.8, face: 'grit', fx: { rune: 0.6, way: A3_ROUND } });

const atk3: ChibiPose[] = [
  A3_CHAMBER,
  A3_KICK,
  A3_KICK2,
  pose(A3_KICK2, { x: 10.5, lean: -35, turn: -63, footF: [41, -39, 4], weapon: -72, phase: 0.5, fx: { rune: 0.7, extra: thud(0.85) } }),
  smear(A3_LOW, A3_STOMP, 0.74, 1, 1.07),
  smear(A3_LOW, A3_CUT, 0.8),
  smear(A3_LOW, A3_FOLLOW, 0.65, 0.45),
  settle(A3_FOLLOW, 0.5, { turn: -20, big: 1.05, wind: 0.5, lift: 0.4, phase: 0.9, face: 'stern', fx: { rune: 0.3 } }),
  settle(A3_CUT, 0.88, { big: 1, wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk4: from over the left shoulder down to low on the right, the blade looped up behind, then
// from over the right shoulder down to low on the left, deeper; the X they leave stands taller than he does.
const A4_COCK = pose(READY, { x: -6, y: 5, lean: -10, twist: -38, head: 2, look: 18, footF: [11, -3, 5.4], footB: [-14, 0, 5.2], handF: [2, 0, -8], handB: undefined, grip: 0, weapon: -34, roll: -46, yaw: 0, big: 1.12, wind: 0.2, lift: 0.3, sway: -0.4, phase: 0.1, face: 'grit', fx: { rune: 0.5 } });
const A4_CUT = pose(READY, { x: 9, y: 9, lean: 27, twist: 26, head: -4, look: -8, footF: [20, 0, 5.8], footB: [-14, 0, 5.2], handF: [15, 14, 11], handB: undefined, grip: 0, weapon: 118, roll: -46, yaw: 4, big: 1.3, wind: 0.9, phase: 0.25, face: 'shout', fx: { impact: 1, rune: 0.9, dust: 0.7 } });
const A4_LOOP = pose(READY, { x: 6, y: 5, lean: -12, twist: 38, head: -1, look: -4, footF: [20, 0, 5.8], footB: [-13, 0, 5.2], handF: [-10, -8, 14], handB: undefined, grip: 0, weapon: -58, roll: 45, yaw: -6, big: 1.15, wind: 0.5, lift: 0.6, sway: 0.4, phase: 0.4, face: 'grit', fx: { rune: 0.9, extra: cross(1, 0) } });
const A4_CUT2 = pose(A1_HIT, { x: 14, y: 12, lean: 34, twist: -24, footF: [24, 0, 6], footB: [-16, 0, 5.2], handF: [18, 15, -6], weapon: 120, roll: 45, big: 1.35, phase: 0.55, wind: 1.1, fx: { rune: 1, dust: 1, extra: cross(0.6, 0) } });

const atk4: ChibiPose[] = [
  A4_COCK,
  smear(A4_COCK, A4_CUT, 0.72),
  A4_LOOP,
  smear(A4_LOOP, A4_CUT2, 0.8, 1, 1.36),
  pose(A4_CUT2, { y: 13, lean: 36, weapon: 126, big: 1.2, wind: 1.1, lift: 0.3, phase: 0.7, fx: { rune: 1, dust: 0.6, extra: cross(1.3, 1.3) } }),
  pose(A4_CUT2, { y: 12, lean: 32, weapon: 124, big: 1.1, wind: 0.8, lift: 0.5, phase: 0.8, face: 'grit', fx: { rune: 0.7, extra: cross(0.85, 0.85, 1.07) } }),
  settle(A4_CUT2, 0.5, { big: 1, wind: 0.4, lift: 0.3, phase: 0.9, face: 'stern', fx: { rune: 0.4, extra: cross(0.5, 0.5, 1.12) } }),
  settle(A4_CUT2, 0.88, { big: 1, wind: 0.24, lift: 0.05, phase: 1, fx: { extra: cross(0.22, 0.22, 1.15) } }),
];

/** The guillotine's shockwave, `k` spent, rolling out from under the fallen blade (it stays put as he turns back, to `turn`, out of the blow). */
const A5_TURN = -23;
const a5Quake = (k: number, turn = A5_TURN): Extra => quake(k, turnPoint([100, 0, 2], A5_TURN - turn), 72);

// atk5: gathered low, hoisted towering overhead in a leap, and dropped dead straight down onto a knee.
const A5_HEAVE = pose(READY, { x: -5, y: 13, lean: 20, twist: 8, turn: -8, head: -4, footF: [11, 0, 6.4], footB: [-13, 0, 5.8], handF: [8, 14, 11], handB: undefined, grip: 0, weapon: 30, roll: 30, yaw: 0, big: 1.1, wind: 0.1, lift: -0.2, phase: 0, face: 'grit', fx: { rune: 0.6, dust: 0.7 } });
const A5_HOIST = pose(READY, { x: 3, y: -19, lean: -16, twist: 6, turn: -12, head: -10, footF: [10, -26, 5], footB: [-9, -19, 5], handF: [-14, -9, 15], handB: undefined, grip: 0, weapon: -12, roll: 8, yaw: 0, big: 1.32, wind: 0.2, lift: 1, phase: 0.15, face: 'shout', fx: { rune: 1, aura: 0.6, dust: 0.6 } });
const A5_FALL = pose(READY, { x: 9, y: 14, lean: 38, twist: 0, turn: A5_TURN, head: -6, look: 12, footF: [18, 0, 6.6], footB: [-8, 0, 5.4], kneel: 'B', handF: [18, 16, 2], handB: undefined, grip: 0, weapon: 108, roll: 0, yaw: 0, big: 1.35, wind: 0.7, lift: 1, phase: 0.3, face: 'shout', fx: { impact: 2, dust: 1, rune: 1, aura: 0.6, extra: both(a5Quake(0), drop(1, 188)) } });

const atk5: ChibiPose[] = [
  A5_HEAVE,
  A5_HOIST,
  A5_FALL,
  pose(A5_FALL, { y: 15, lean: 41, handF: [18, 17, 2], weapon: 110, big: 1.25, lift: 0.8, phase: 0.45, fx: { dust: 1, rune: 1, aura: 0.3, extra: both(a5Quake(0.22), drop(0.85, 180)) } }),
  pose(A5_FALL, { y: 15, lean: 40, handF: [18, 17, 2], weapon: 111, big: 1.15, lift: 0.3, wind: 0.4, phase: 0.6, face: 'grit', fx: { dust: 0.7, rune: 0.8, extra: both(a5Quake(0.45), drop(0.55, 150)) } }),
  pose(A5_FALL, { y: 14, lean: 36, handF: [18, 16, 2], weapon: 110, big: 1.06, lift: 0, wind: 0.25, phase: 0.75, face: 'stern', fx: { dust: 0.4, rune: 0.5, extra: a5Quake(0.7) } }),
  settle(A5_FALL, 0.5, { turn: -10, kneel: undefined, big: 1, lift: 0, wind: 0.24, phase: 0.9, fx: { rune: 0.3, extra: a5Quake(0.92, -10) } }),
  settle(A5_FALL, 0.88, { turn: 0, big: 1, lift: 0.1, wind: 0.24, phase: 1, fx: undefined }),
];

/** The combo's poses, by clip. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

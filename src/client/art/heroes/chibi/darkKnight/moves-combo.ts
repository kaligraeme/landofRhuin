/**
 * The Dark Knight's basic attack: a combo of five greatsword hits, each a named skill with a clip
 * of its own, in the chibi pose format (rig.ts, ChibiPose). The blow lands as the clip starts, so
 * each has a frame of wind-up (two for the finisher) before it shows, and its last frames settle
 * into the battle stance (moves-core's `settle`).
 *
 *   atk1  7  (1 wind-up) Heavy Slash: a diagonal cut from high behind the right shoulder to low in
 *            front
 *   atk2  8  (1 wind-up) Spinning Slash: coiled to the left, then once round on the left foot with
 *            the blade held out level, its trail a ring round the body
 *   atk3  9  (1 wind-up) Kick-Slash: the right knee up, the boot driven out straight at chest
 *            height for three frames with a flash at its toe, the blade drawn back meanwhile; then
 *            the kick's turn brings the blade round, a short rising cut from right to left
 *   atk4  8  (1 wind-up) Cross Slash: a cut from high on the left to low on the right, another from
 *            high on the right to low on the left, and the X of light they leave hanging in front
 *   atk5  8  (2 wind-up) Guillotine: the blade hoisted straight up in a hop, then dropped dead
 *            straight down onto a bent knee: a tall upright slab of light, a shockwave, dust
 *
 * The coat and hair stream hardest a frame after a blow and float up as the swing stops. A swoosh
 * starts where the blade was (`trail`; the kick's cut, kept short, gives its own start): the frame
 * before on a smear frame, the start of the swing on the impact frame, so the whole stroke shows as
 * one arc that then fades. The kick and the guillotine turn the whole body some way to the left, so
 * that toward and away from the viewer the leg and the falling blade show beside the body instead
 * of pointing straight along the view.
 * The chibi head is too big for the hands to get above it, so raised hands go beside it, behind
 * and out to the right (`handF` about `[-6 to -11, -8 to -11, 13 or 14]`): clear of the face side
 * on and seen from the front.
 */
import type { RGB, Vec } from '../../paint.js';
import { starburst } from '../fx.js';
import { DARK_KNIGHT } from './design.js';
import { READY, settle } from './moves-core.js';
import { mixc } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, norm3, pose, rad, solveRig, sub3, type V3 } from '../rig.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = DARK_KNIGHT.build;
const GRIP2 = DARK_KNIGHT.weapon.grip2;
const REACH = DARK_KNIGHT.weapon.reach[1];

/** Turns a hero-space point about the vertical by `deg` (as a change of `turn` does). */
function turnPoint(p: V3, deg: number): V3 {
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
 * reaches (kept narrow enough on overhead arcs to pass over the face).
 */
const smear = (start: ChibiPose, p: ChibiPose, width: number, alpha = 1): ChibiPose => ({ ...p, fx: { ...p.fx, smear: { ...trail(start, p), width, alpha } } });

// ── Effects of the combo's own ───────────────────────────────────────────────────────────────

type Extra = (x: FxContext) => void;

/**
 * A kick landing (k from 0, just landed, to 1, spent): a small flash at the boot's toe and a ring
 * of force opening across the way the kick went, pale rather than crimson so it does not read as
 * the blade's.
 */
const thud =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const leg = rig.legR;
    const dir = norm3(sub3(leg.end, leg.mid));
    const at = add3(leg.end, dir, 11);
    const p = x.proj(at);
    const under = x.behind(at);
    // The ring faces along the kick: seen side on it is a thin ellipse, end on a full circle.
    const d = cam.vec(dir);
    const len = Math.hypot(d[0], d[1]) || 1;
    const along: Vec = [d[0] / len, d[1] / len];
    const squash = clamp(1.1 - len, 0.28, 1);
    const R = 9 + 10 * k;
    const n = Math.ceil(R * 9);
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2;
      for (const [dr, col, a] of [[0, aura.hot, 0.95], [-1, aura.hot, 0.6], [1, aura.core, 0.5]] as [number, RGB, number][]) {
        const u = Math.cos(th) * (R + dr) * squash;
        const v = Math.sin(th) * (R + dr);
        c.glow(p[0] + along[0] * u - along[1] * v, p[1] + along[1] * u + along[0] * v, col, a * (1 - k * 0.7), under);
      }
    }
    if (k < 0.6) starburst(c, p, 1.35 - k * 0.7, aura.hot, aura.core, 1, under);
  };

/**
 * The light the crossed cuts leave hanging in front: a stroke for each cut made so far (`first`
 * from high on the left to low on the right, `second` the other way, each a strength), tapered at
 * both ends, white-hot along the middle. Drawn flat to the viewer, so the X shows in every view.
 */
const cross =
  (first: number, second: number, grow = 1): Extra =>
  (x) => {
    const { c, cam, aura } = x;
    const side = cam.view === 'side';
    const at: V3 = [side ? 68 : 40, cam.view === 'front' ? 30 : 36, 0];
    const o = x.proj(at);
    const under = x.behind(at);
    const w = (side ? 26 : cam.view === 'front' ? 35 : 42) * grow;
    const h = 31 * grow;
    // The first cut runs down to the right as seen from behind, so to the left as the viewer meets it.
    const across = cam.view === 'front' ? -1 : 1;
    const stroke = (dx: number, k: number): void => {
      if (k <= 0) return;
      const len = Math.hypot(w, h);
      const ux = (dx * w) / len;
      const uy = h / len;
      const half = 2.4 + 4.4 * k;
      for (let py = -Math.ceil(h) - 6; py <= h + 6; py++) {
        for (let px = -Math.ceil(w) - 6; px <= w + 6; px++) {
          const t = (px * ux + py * uy) / len;
          if (Math.abs(t) >= 1) continue;
          // A slight bow, as a swung blade cuts.
          const off = Math.abs(-px * uy + py * ux + dx * 5 * (1 - t * t) - dx * 3) / (half * Math.pow(1 - t * t, 0.7) + 0.4);
          if (off > 1) continue;
          const [col, a] = off < 0.34 ? [aura.hot, 1] : off < 0.72 ? [aura.core, 0.9] : [aura.edge, 0.5];
          c.glow(o[0] + px, o[1] + py, col as RGB, (a as number) * clamp(k * 1.1, 0, 1), under);
        }
      }
    };
    stroke(across, first);
    stroke(-across, second);
    if (first >= 1 && second >= 1) starburst(c, o, 1, aura.hot, aura.core, 1, under);
  };

/**
 * The guillotine's fall: a tall upright slab of light standing where the blade came down, from the
 * floor at its tip back along it, its top slanting up toward the tip's side. Its colours run as a swoosh's
 * do, white-hot down the side the tip fell and cooling as it climbs; `k` its strength, `top` its
 * height.
 */
const drop =
  (k: number, top: number): Extra =>
  (x) => {
    const { c, aura } = x;
    const far = x.tip[0];
    const at: V3 = [far - 18, 0, x.tip[2]];
    const g0 = x.proj([far - 36, 0, x.tip[2]]);
    const g1 = x.proj([far, 0, x.tip[2]]);
    const under = x.behind(at);
    const dir = g1[0] >= g0[0] ? 1 : -1;
    const wide = Math.max(14, Math.abs(g1[0] - g0[0]));
    for (let i = -3; i <= wide; i++) {
      if (i === -1 || i === -2) continue;
      const f = i / wide;
      const h = top * (f < 0 ? 0.75 : 1 - 0.5 * f);
      const foot = lerp(g1[1], g0[1], clamp(f, 0, 1));
      for (let y = 0; y < h; y++) {
        const t = y / h;
        // The bands narrow toward the edge as they climb, so the slab cools from white to violet.
        const b = f / (1 - 0.4 * t);
        const [col, a]: [RGB, number] = f < 0 ? [aura.core, 0.8] : b < 0.16 ? [mixc(aura.hot, aura.core, t * t), 1] : b < 0.62 ? [aura.core, 0.88] : b < 0.95 ? [aura.edge, 0.6] : [aura.edge, 0.3];
        c.glow(g1[0] - dir * i, foot - y, col, a * k * (1 - 0.8 * t), under);
      }
    }
  };

// ── The hits ─────────────────────────────────────────────────────────────────────────────────

// atk1: high behind the right shoulder, down across to low in front on the left.
const A1_COCK = pose(READY, { x: -6, y: 6, lean: -15, twist: -44, head: 2, look: 14, footF: [13, -3, 5.6], footB: [-14, 0, 5.4], handF: [-11, -7, 14], handB: undefined, grip: 0, weapon: -64, roll: 45, yaw: -8, big: 1.12, wind: 0.1, lift: 0.3, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.6 } });
const A1_SWING = pose(READY, { x: 7, y: 6, lean: 14, twist: -2, head: 2, footF: [21, 0, 5.8], footB: [-13, 0, 5.2], handF: [13, 1, 6], handB: undefined, grip: 0, weapon: 70, roll: 40, yaw: 0, big: 1.32, wind: 0.8, lift: 0, phase: 0.25, face: 'shout', fx: { rune: 1 } });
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
// the blade cocked up and back clear of the leg, then let go on the same turn, a short rising cut
// from right to left.
const A3_CHAMBER = pose(READY, { x: 0, y: 1, lean: -6, twist: 14, turn: -14, head: 2, look: 4, footF: [10, -20, 4.4], footB: [-2, 0, 4.6], handF: [-7, 9, 13], handB: [9, 9, 7], grip: 0, weapon: -72, roll: 14, yaw: -20, wind: 0.3, lift: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.4 } });
const A3_KICK = pose(A3_CHAMBER, { x: 5, y: -0.5, lean: -24, twist: 10, turn: -54, head: 6, look: 34, footF: [34, -36, 5], footB: [-1, 0, 4.6], handF: [-9, 5, 14], handB: [2, 10, 12], weapon: -52, yaw: -14, wind: 1, lift: 0, phase: 0.25, face: 'shout', fx: { rune: 0.4, extra: thud(0.1) } });
const A3_KICK2 = pose(A3_KICK, { x: 7, lean: -29, turn: -62, footF: [35, -40, 4], handF: [-10, 4, 14], weapon: -58, lift: 0.1, phase: 0.4, fx: { rune: 0.6, extra: thud(0.5) } });
const A3_STOMP = pose(READY, { x: 6, y: 5, lean: 12, twist: 8, turn: -50, head: 2, look: 20, footF: [16, 0, 5.4], footB: [-8, 0, 5], handF: [9, 12, 11], handB: undefined, grip: 0, weapon: 108, roll: -62, yaw: 0, wind: 0.6, lift: -0.1, phase: 0.6, face: 'shout', fx: { smear: { from: 174, width: 0.6 }, rune: 0.8, dust: 0.8 } });
const A3_CUT = pose(A3_STOMP, { x: 7, y: 7, lean: 18, twist: -20, turn: -42, head: 0, look: 14, handF: [15, 9, -1], weapon: 58, wind: 0.75, phase: 0.7, fx: { smear: { from: 172, width: 0.6 }, impact: 0.8, rune: 1, dust: 0.4 } });

const atk3: ChibiPose[] = [
  A3_CHAMBER,
  A3_KICK,
  A3_KICK2,
  pose(A3_KICK2, { x: 7.5, lean: -27, turn: -64, footF: [35, -38, 4], weapon: -66, phase: 0.5, fx: { rune: 0.7, extra: thud(0.95) } }),
  A3_STOMP,
  A3_CUT,
  pose(A3_CUT, { twist: -24, weapon: 48, wind: 0.8, lift: 0.3, phase: 0.8, face: 'grit', fx: { smear: { from: 160, width: 0.5, alpha: 0.4 }, rune: 0.6 } }),
  settle(A3_CUT, 0.5, { turn: -20, wind: 0.4, lift: 0.3, phase: 0.9, face: 'stern', fx: { rune: 0.3 } }),
  settle(A3_CUT, 0.88, { wind: 0.24, lift: 0.05, phase: 1, fx: undefined }),
];

// atk4: from over the left shoulder down to low on the right, the blade looped up behind, then
// from over the right shoulder down to low on the left.
const A4_COCK = pose(READY, { x: -1, y: 4, lean: -2, twist: -26, head: 0, look: 14, footF: [10, 0, 5.4], footB: [-11, 0, 5.2], handF: [5, 4, -7], handB: undefined, grip: 0, weapon: -22, roll: -46, yaw: 0, wind: 0.25, lift: 0.2, sway: -0.3, phase: 0.1, face: 'grit', fx: { rune: 0.5 } });
const A4_CUT = pose(READY, { x: 5, y: 7, lean: 20, twist: 16, head: 1, look: -8, footF: [14, 0, 5.6], footB: [-11, 0, 5.2], handF: [14, 13, 9], handB: undefined, grip: 0, weapon: 112, roll: -46, yaw: 0, wind: 0.6, phase: 0.25, face: 'shout', fx: { impact: 0.7, rune: 0.9 } });
const A4_LOOP = pose(READY, { x: 4, y: 4, lean: -4, twist: 28, head: -1, look: -4, footF: [14, 0, 5.6], footB: [-11, 0, 5.2], handF: [-8, -8, 13], handB: undefined, grip: 0, weapon: -48, roll: 45, yaw: -6, wind: 0.5, lift: 0.4, sway: 0.3, phase: 0.4, face: 'grit', fx: { rune: 0.9, extra: cross(0.8, 0) } });
const A4_CUT2 = pose(A1_HIT, { x: 8, y: 9, lean: 26, twist: -14, footF: [17, 0, 5.8], handF: [16, 14, -4], weapon: 116, roll: 45, phase: 0.55, wind: 0.85, fx: { rune: 1, dust: 0.7, extra: cross(0.5, 0) } });

const atk4: ChibiPose[] = [
  A4_COCK,
  smear(A4_COCK, A4_CUT, 0.6),
  A4_LOOP,
  smear(A4_LOOP, A4_CUT2, 0.55),
  pose(A4_CUT2, { y: 10, lean: 28, weapon: 122, wind: 0.9, lift: 0.2, phase: 0.7, fx: { rune: 1, dust: 0.4, extra: cross(1.3, 1.3, 1.05) } }),
  pose(A4_CUT2, { y: 9, lean: 24, weapon: 120, wind: 0.6, lift: 0.4, phase: 0.8, face: 'grit', fx: { rune: 0.7, extra: cross(0.9, 0.9, 1.1) } }),
  settle(A4_CUT2, 0.5, { wind: 0.35, lift: 0.25, phase: 0.9, face: 'stern', fx: { rune: 0.4, extra: cross(0.55, 0.55, 1.13) } }),
  settle(A4_CUT2, 0.88, { wind: 0.24, lift: 0.05, phase: 1, fx: { extra: cross(0.25, 0.25, 1.15) } }),
];

/** Where the guillotine's shockwave rolls out from: under the fallen blade. */
const A5_AT: V3 = [72, 0, 2];

// atk5: heaved up, hoisted high at full stretch, and dropped dead straight down onto a knee.
const A5_HEAVE = pose(READY, { x: -1, y: 9, lean: 6, twist: 0, turn: -8, head: 2, footF: [11, 0, 6], footB: [-10, 0, 5.6], handF: [12, 9, 11], handB: undefined, grip: 0, weapon: 36, roll: 38, yaw: 0, wind: 0.2, lift: -0.2, phase: 0, face: 'grit', fx: { rune: 0.6, dust: 0.4 } });
const A5_HOIST = pose(READY, { x: 1, y: -7, lean: -10, twist: 4, turn: -8, head: -8, footF: [6, -7, 5], footB: [-6, -4, 5], handF: [-11, -10, 14], handB: undefined, grip: 0, weapon: 8, roll: 4, yaw: 0, wind: 0.2, lift: 0.7, phase: 0.15, face: 'shout', fx: { rune: 1, aura: 0.45 } });
const A5_FALL = pose(READY, { x: 7, y: 13, lean: 34, twist: 0, turn: -27, head: -2, look: 8, footF: [15, 0, 6.4], footB: [-6, 0, 5.4], kneel: 'B', handF: [17, 16, 2], handB: undefined, grip: 0, weapon: 112, roll: 0, yaw: 0, wind: 0.5, lift: 0.9, phase: 0.3, face: 'shout', fx: { impact: 1.4, shock: 0.05, shockAt: A5_AT, dust: 1, rune: 1, aura: 0.5, extra: drop(1, 138) } });

const atk5: ChibiPose[] = [
  A5_HEAVE,
  A5_HOIST,
  A5_FALL,
  pose(A5_FALL, { y: 14, lean: 37, handF: [17, 17, 2], weapon: 114, lift: 0.6, phase: 0.45, fx: { shock: 0.28, shockAt: A5_AT, dust: 0.9, rune: 1, extra: drop(0.85, 126) } }),
  pose(A5_FALL, { y: 14, lean: 36, handF: [17, 17, 2], weapon: 114, lift: 0.2, wind: 0.35, phase: 0.6, face: 'grit', fx: { shock: 0.5, shockAt: A5_AT, dust: 0.6, rune: 0.8, extra: drop(0.5, 95) } }),
  pose(A5_FALL, { y: 13, lean: 33, handF: [17, 16, 2], weapon: 112, lift: 0, wind: 0.25, phase: 0.75, face: 'stern', fx: { shock: 0.7, shockAt: A5_AT, dust: 0.3, rune: 0.5 } }),
  settle(A5_FALL, 0.5, { turn: -10, kneel: undefined, lift: 0, wind: 0.24, phase: 0.9, fx: { shock: 0.88, shockAt: A5_AT, rune: 0.3 } }),
  settle(A5_FALL, 0.88, { turn: 0, lift: 0.1, wind: 0.24, phase: 1, fx: undefined }),
];

/** The combo's poses, by clip. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

/**
 * The Flame Warden's core moves: stances, running and the five named hits of his combo. Poses use
 * the chibi pose format (rig.ts, ChibiPose): side-plane points, hands from the base of the neck, the
 * sword's angle (0 up, 90 forward), its plane's `roll` and `yaw` and the cloth's and hair's
 * `wind`/`lift`/`phase`. His fire is painted by fire.ts through `fx.extra`.
 *
 *   idle    8  at ease, weight on his back foot, the sword hanging point down at his right side,
 *              his left fist on his hip, a smirk: a slow breath, a blink, embers rising off the
 *              blade, the coat swaying
 *   battle  8  a low, forward-leaning crouch, always about to spring: the sword trailing low behind
 *              him on his right, its edge glowing, the left hand open ahead of him; bouncing on the
 *              balls of his feet, hair and coat a frame behind
 *   move    8  a sprint, leaning hard, the blade trailing low behind him, the coat streaming
 *   atk1    7  (1 wind-up) Ember Slash: out of a deep coil, a rising slash from low behind him up
 *              across his front, a great blazing crescent under and ahead of him
 *   atk2    7  (1 wind-up) Searing Cut: the blade thrown right back over his right shoulder, then a
 *              downward diagonal cut into a deep lunge, a broader crescent over and ahead of him
 *   atk3    7  (1 wind-up) Flare Thrust: the blade drawn right back by the hip, then a very long, low
 *              lunge, the point driven straight ahead and a jet of flame as broad as he is roaring
 *              out far past it
 *   atk4    9  (1 wind-up) Ring of Fire: a fast full turn on wide, bent legs, the blade held out low
 *              and leading a broad band of fire as wide as the blow reaches, that leaves a ring of
 *              tall standing flames burning on the floor all round
 *   atk5    9  (2 wind-up) Pyre Drop: a hop with the blade far back behind his head, brought down on
 *              the floor in front in a towering falling crescent, where a blaze as tall as he is
 *              bursts up out of the ground
 *
 * The combo strikes every 0.65 s, less with haste, so each blow is short: an anticipation, the hit at
 * once (a smear frame, a jet or a ring) and a recovery into the battle stance, the coat and hair
 * streaming hardest a frame after the blow. Each is drawn far larger than life, the sword too (`big`:
 * about 1.1 wound up, 1.3 on the blow, settling back to 1), and each reaches near as far as the blow
 * hits and never past it. Neighbours differ in line and height: up, down, straight, round, over the
 * top. A cut's swoosh starts where the blade was (`trail`): the frame before on the
 * smear frame, the start of the swing on the hit frame, so the whole stroke shows as one blazing arc
 * that then fades and sheds embers and smoke. Raised sword hands go out beside his head (`handF`
 * about `[-7, -8, 13]`), clear of his face side on and from the front.
 */
import { add3, type ChibiPose, mix, norm3, pose, rad, solveRig, sub3, type V3, wave } from '../rig.js';
import { FLAME_WARDEN } from './design.js';
import { both, embers, fireArc, fireRing, flames, floorRing, jet, pyre, scrape } from './fire.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = FLAME_WARDEN.build;
const GRIP2 = FLAME_WARDEN.weapon.grip2;
const REACH = FLAME_WARDEN.weapon.reach[1];

/** Turns a hero-space point about the vertical by `deg` (as a change of `turn` does). */
function turnPoint(p: V3, deg: number): V3 {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

/**
 * Where a smear starts for a blow swung from pose `a` to pose `b`: the blade angle, roll and yaw
 * that point from b's grip (the smear's centre) at a's tip, so the swoosh begins where the blade
 * was in pose a even when the hand has travelled. The angle comes out on the side of a's own
 * angle, so the arc sweeps the way the blade went.
 */
export function trail(a: ChibiPose, b: ChibiPose): { from: number; roll: number; yaw: number } {
  const ra = solveRig(BUILD, a, GRIP2);
  const rb = solveRig(BUILD, b, GRIP2);
  const tip = turnPoint(add3(ra.weapon.o, ra.weapon.u, REACH), (a.turn ?? 0) - (b.turn ?? 0));
  const d = norm3(sub3(tip, rb.weapon.o));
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

/** Adds an effect painter to a pose's own. */
export const plus = (p: ChibiPose, f: Parameters<typeof both>[0]): ChibiPose => ({ ...p, fx: { ...p.fx, extra: both(p.fx?.extra, f) } });

/**
 * Adds a blazing swoosh to a pose, starting where the blade was in pose `start` (the frame before
 * on a smear frame, the start of the swing on the hit frame), with embers and smoke shed along it.
 * `arc` says how far out it is thrown, how deep it is and how far it has burnt out (fire.ts
 * `fireArc`).
 */
export const smear = (start: ChibiPose, p: ChibiPose, arc: { reach?: number; width?: number; cool?: number; lift?: number } = {}, seed = 0): ChibiPose => plus(p, fireArc({ ...trail(start, p), ...arc }, seed));

// ── Stances ──────────────────────────────────────────────────────────────────────────────────

/**
 * The battle stance the skill and state clips build their poses from (`S` there): low and leaning
 * in, his right shoulder drawn back, the sword trailing low behind him on his right with its point
 * near the floor (tipped out to his right so it shows beside him from the front and behind), his
 * left hand open ahead of his chest.
 */
export const READY: ChibiPose = {
  x: 0,
  y: 6,
  lean: 18,
  twist: 16,
  head: -2,
  look: -4,
  footF: [12, 0, 5.4],
  footB: [-12, 0, 5],
  handF: [-3, 17, 11],
  weapon: -122,
  roll: 0,
  yaw: -24,
  handB: [9, 9, 3],
  face: 'smirk',
  wind: 0.25,
};

/** Standing at ease: the sword hanging point down at his right side, the left fist on his hip. */
export const AT_EASE: ChibiPose = {
  x: 0,
  y: 1,
  lean: 2,
  twist: 8,
  head: -3,
  look: 4,
  footF: [4, 0, 5.4],
  footB: [-6, 0, 4.6],
  handF: [3, 17, 10],
  weapon: 138,
  roll: -24,
  yaw: -6,
  handB: [1, 14, 11],
  face: 'smirk',
  wind: 0.06,
};

// ── Idle ─────────────────────────────────────────────────────────────────────────────────────

const idle = Array.from({ length: 8 }, (_, i): ChibiPose => {
  // A breath: everything above the knees settles one whole pixel for the second half of the loop
  // (so the hair's clumps do not shimmer), the coat sways slowly round, he blinks once and embers
  // drift up off the blade.
  const out = i >= 4 ? 1 : 0;
  return pose(AT_EASE, {
    y: 0.6 + out,
    sway: Math.sin((2 * Math.PI * (i + 1)) / 8) * 0.2,
    phase: i / 8,
    wind: 0.06 + wave(i, 8) * 0.06,
    face: i === 5 ? 'closed' : 'smirk',
    fx: { rune: 0.15, extra: both(flames(0.32, i), embers(0.6, i, undefined, 26, 5)) },
  });
});

// ── Battle ───────────────────────────────────────────────────────────────────────────────────

const BOUNCE = 8;
const bounce = (i: number): number => wave(((i % BOUNCE) + BOUNCE) % BOUNCE, BOUNCE);

const battle = Array.from({ length: BOUNCE }, (_, i): ChibiPose => {
  // Down on the beat and springing back; the head nods a frame behind the body, the coat and hair
  // lag too (lifting as he drops, settling as he rises), and the blade flickers with flame.
  const b = bounce(i);
  const lag = b - bounce(i - 1);
  return pose(READY, {
    y: 4.6 + b * 3.4,
    lean: 16 + b * 3,
    head: -3 + bounce(i - 1) * 2.5,
    handF: [-3, 16.5 + b * 1.4, 11],
    handB: [9, 8.5 + b * 1.6, 3],
    weapon: -120 - b * 5,
    wind: 0.25 + Math.max(0, lag) * 0.2,
    lift: lag,
    sway: Math.sin((2 * Math.PI * (i - 1)) / BOUNCE) * 0.2,
    phase: i / BOUNCE,
    fx: { rune: 0.4, extra: flames(0.5, i) },
  });
});

// ── Move ─────────────────────────────────────────────────────────────────────────────────────

/** The stride: contact, down, passing, flight, then the same with the other leg. */
const STRIDE: { f: [number, number]; b: [number, number]; y: number }[] = [
  { f: [12, 0], b: [-10, -6], y: 2 },
  { f: [6, 0], b: [-8, -11], y: 3.8 },
  { f: [0, 0], b: [2, -9], y: 1 },
  { f: [-7, -1.5], b: [10, -4], y: -2.6 },
];

const move = Array.from({ length: 8 }, (_, i): ChibiPose => {
  const k = STRIDE[i % 4] as (typeof STRIDE)[number];
  const right = i < 4;
  const swing = Math.cos((2 * Math.PI * i) / 8);
  return {
    x: 2,
    y: k.y,
    lean: 26 + (i % 4 === 1 ? 2 : 0),
    twist: swing * 9,
    head: -10,
    look: -2,
    footF: right ? [k.f[0], k.f[1], 4.4] : [k.b[0], k.b[1], 4.4],
    footB: right ? [k.b[0], k.b[1], 4.2] : [k.f[0], k.f[1], 4.2],
    // The blade trails low behind him in his right hand; the left arm pumps against the legs.
    handF: [-5 - swing * 2, 15 - Math.abs(swing), 10],
    weapon: -108 + swing * 5,
    roll: 0,
    yaw: -36,
    handB: [3 + swing * 7, 12 - Math.abs(swing) * 2.5, 8.5],
    face: 'grit',
    wind: 1,
    phase: i / 8,
    sway: swing * 0.2,
    fx: { speed: 0.8, dust: i % 4 === 0 ? 0.8 : 0, rune: 0.3, extra: flames(0.35, i) },
  };
});

// ── Back into the stance ─────────────────────────────────────────────────────────────────────

/**
 * Back into the battle stance: k of the way from a pose to the first battle frame, then `over` on
 * top (pass `turn` for a pose that has spun round, and any effects: from k 0.5 they come from the
 * battle frame). The combo's recoveries use it, and so do the skill and state clips that hand back
 * to the battle stance, so the blade is already where the loop holds it when that takes over.
 */
export const settle = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(p, battle[0] as ChibiPose, k), over);

/**
 * Out of the battle stance: k of the way from the first battle frame to a pose, then `over` on
 * top. A clip the battle loop hands over to starts with it, so its first frame carries the blade
 * on from where the loop holds it. Keep k at 0.5 or more (the hands, face and effects then come
 * from the pose), and give the pose's blade angle on the side the swing goes round.
 */
export const fromReady = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(battle[0] as ChibiPose, p, k), over);

// ── The combo ────────────────────────────────────────────────────────────────────────────────

// atk1: a rising slash, from the blade drawn right back low behind him, down past the floor and up
// across his front to high over his left shoulder, his body uncoiling with it from a crouch.
const A1_COCK = pose(READY, { x: -6, y: 11, lean: 30, twist: 46, head: -2, look: -14, footF: [12, 0, 5.4], footB: [-17, 0, 5.6], handF: [-13, 13, 12], weapon: -112, roll: -6, yaw: -30, big: 1.12, handB: [13, 8, -1], wind: 0.35, lift: 0.2, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.8, dust: 0.4, extra: flames(0.9, 1) } });
const A1_SWING = pose(READY, { x: 7, y: 10, lean: 16, twist: 2, head: -4, footF: [25, 0, 5.8], footB: [-13, 0, 5.4], handF: [14, 13, 9], weapon: -236, roll: -20, yaw: -10, big: 1.3, handB: [1, 10, 12], wind: 0.7, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 0.8 } });
const A1_HIT = pose(READY, { x: 13, y: 8, lean: -6, twist: -36, head: 0, look: 8, footF: [28, 0, 6], footB: [-8, -1, 5.4], handF: [17, -4, -3], weapon: -326, roll: -34, yaw: 0, big: 1.32, handB: [-8, 10, 14], wind: 1.05, lift: 0.3, phase: 0.4, face: 'shout', fx: { impact: 1.5, rune: 1, dust: 0.5 } });
const A1_FOLLOW = pose(A1_HIT, { x: 12, y: 6, lean: -13, twist: -44, head: 2, handF: [15, -8, -9], weapon: -366, big: 1.18, wind: 1.2, lift: 0.6, phase: 0.55, face: 'grit', fx: { rune: 0.8, extra: flames(0.9, 4) } });

const atk1: ChibiPose[] = [
  A1_COCK,
  // The point grazes the floor as it comes through: a scrape of sparks under the first of the arc.
  plus(smear(A1_COCK, A1_SWING, { reach: 82, width: 0.44 }, 1), both(scrape(1, 30, 1), flames(0.9, 1))),
  smear(A1_COCK, A1_HIT, { reach: 96, width: 0.5 }, 2),
  smear(A1_COCK, A1_FOLLOW, { reach: 98, width: 0.5, cool: 0.62 }, 3),
  pose(A1_FOLLOW, { x: 9, y: 6, lean: -3, twist: -28, head: 0, footF: [24, 0, 5.8], handF: [11, 0, -4], weapon: 16, big: 1.07, wind: 0.7, lift: 0.6, phase: 0.7, face: 'smirk', fx: { rune: 0.5, extra: flames(0.7, 5) } }),
  settle(pose(A1_FOLLOW, { weapon: 6 }), 0.55, { big: 1, wind: 0.4, lift: 0.3, phase: 0.85, face: 'smirk' }),
  settle(pose(A1_FOLLOW, { weapon: 6 }), 0.88, { big: 1, wind: 0.27, lift: 0.05, phase: 1 }),
];

// atk2: from the high finish of the first, the blade swung right back over his right shoulder, his
// chest thrown open, then a hard cut down across his front to low on his left, his weight falling
// into a deep lunge behind it.
const A2_COCK = pose(READY, { x: -6, y: 5, lean: -17, twist: 34, head: 4, look: -16, footF: [12, -3, 5.4], footB: [-15, 0, 5.2], handF: [-11, -8, 14], weapon: -76, roll: 42, yaw: -6, big: 1.12, handB: [12, 5, 6], wind: 0.1, lift: 0.4, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.8, extra: flames(0.9, 6) } });
const A2_SWING = pose(READY, { x: 8, y: 7, lean: 14, twist: -4, head: 2, footF: [24, 0, 5.8], footB: [-11, 0, 5.4], handF: [15, 0, 8], weapon: 58, roll: 40, yaw: 0, big: 1.32, handB: [2, 12, 11], wind: 0.85, lift: 0.1, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 0.6 } });
const A2_HIT = pose(READY, { x: 12, y: 15, lean: 38, twist: -26, head: -9, look: 6, footF: [33, 0, 6], footB: [-11, 0, 5.4], handF: [17, 16, -5], weapon: 120, roll: 40, yaw: 0, big: 1.32, handB: [-9, 8, 14], wind: 1.15, lift: 0, phase: 0.4, face: 'shout', fx: { impact: 1.6, dust: 1, rune: 1 } });
const A2_FOLLOW = pose(A2_HIT, { y: 16, lean: 43, twist: -32, head: -10, handF: [14, 19, -8], weapon: 142, big: 1.18, wind: 1.25, lift: 0.35, phase: 0.55, face: 'grit', fx: { dust: 0.6, rune: 0.8, extra: flames(0.8, 8) } });

const atk2: ChibiPose[] = [
  A2_COCK,
  smear(A2_COCK, A2_SWING, { reach: 90, width: 0.52 }, 4),
  smear(A2_COCK, A2_HIT, { reach: 83, width: 0.59 }, 5),
  smear(A2_COCK, A2_FOLLOW, { reach: 84, width: 0.59, cool: 0.62 }, 6),
  pose(A2_FOLLOW, { x: 10, y: 13, lean: 34, twist: -18, head: -6, footF: [30, 0, 5.8], handF: [12, 17, -2], weapon: 150, roll: 20, big: 1.07, wind: 0.75, lift: 0.5, phase: 0.7, face: 'smirk', fx: { rune: 0.5, extra: flames(0.7, 9) } }),
  settle(pose(A2_FOLLOW, { weapon: -148, roll: 0, yaw: -20 }), 0.55, { big: 1, wind: 0.4, lift: 0.3, phase: 0.85, face: 'smirk' }),
  settle(pose(A2_FOLLOW, { weapon: -140, roll: 0, yaw: -24 }), 0.88, { big: 1, wind: 0.27, lift: 0.05, phase: 1 }),
];

// atk3, Flare Thrust: the blade drawn right back level by the hip, his body wound up behind it, then a
// very long, deep lunge that drives the point straight ahead at the arm's full stretch, a great jet
// of flame roaring out along the blade and far past it. The blade is yawed a little across the body
// and the torso tilted off it, so it runs level side on and the thrust shows from the front and behind.
const A3_DRAW = pose(READY, { x: -9, y: 12, lean: 2, twist: 48, head: 4, look: -22, footF: [8, 0, 5.4], footB: [-20, 0, 5.8], handF: [-14, 9, 10], weapon: -268, roll: 0, yaw: -14, big: 1.1, handB: [15, 3, 1], wind: 0.2, lift: 0.2, sway: 0.3, phase: 0.1, face: 'grit', fx: { rune: 1, extra: flames(1.1, 10) } });
const A3_LUNGE = pose(READY, { x: 13, y: 16, lean: 36, twist: -42, tilt: 11, head: -16, look: 18, footF: [35, 0, 6], footB: [-11, 0, 9], handF: [22, 6, 0], weapon: 85, roll: 0, yaw: -14, big: 1.32, handB: [-15, 5, 13], wind: 1.25, lift: 0.1, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 1.2, speed: 1, extra: both(flames(0.8, 11), jet(0.96, 0, 1, 0)) } });

const atk3: ChibiPose[] = [
  fromReady(A3_DRAW, 0.8, { weapon: -262, big: 1.1 }),
  A3_LUNGE,
  pose(A3_LUNGE, { x: 14, wind: 1.35, lift: 0.25, phase: 0.4, fx: { rune: 1, dust: 0.8, speed: 0.6, extra: both(flames(0.8, 12), jet(1, 0.08, 2, 0.45)) } }),
  pose(A3_LUNGE, { x: 14, y: 15.5, lean: 34, big: 1.22, wind: 1.15, lift: 0.45, phase: 0.55, face: 'grit', fx: { rune: 0.9, dust: 0.4, extra: both(flames(0.7, 13), jet(1, 0.45, 3)) } }),
  pose(A3_LUNGE, { x: 12, y: 14, lean: 28, twist: -28, head: -9, look: 10, footF: [32, 0, 6], handF: [18, 7, 4], weapon: 90, big: 1.1, wind: 0.8, lift: 0.5, phase: 0.7, face: 'smirk', fx: { rune: 0.7, extra: both(flames(0.7, 14), jet(1.02, 0.85, 4)) } }),
  settle(pose(A3_LUNGE, { weapon: -166, yaw: -20 }), 0.5, { big: 1, wind: 0.45, lift: 0.35, phase: 0.85, face: 'smirk' }),
  settle(pose(A3_LUNGE, { weapon: -146, yaw: -24 }), 0.88, { big: 1, wind: 0.27, lift: 0.05, phase: 1 }),
];

// atk4, Ring of Fire: wound right up to the right, then a fast full turn the other way, down on wide,
// bent legs with the blade held out at the arm's full stretch and leading. It drags a huge, broad
// band of fire round him, as wide as the blow reaches; the band drops to the floor as a ring of tall
// standing flames, held two frames, then burns down.
const A4_COIL = pose(READY, { x: -2, y: 13, lean: 26, twist: 46, turn: 40, head: 2, look: -26, footF: [10, 0, 9], footB: [-10, 0, 9], handF: [-10, 14, 14], weapon: -106, roll: 0, yaw: -40, big: 1.12, handB: [11, 8, -2], wind: 0.35, flare: 0.2, lift: 0.1, sway: 0.4, face: 'grit', fx: { rune: 1, dust: 0.5, extra: flames(1.1, 15) } });
/** Where the band of fire starts, in degrees round him. */
const A4_FROM = 118;
/** The turn: `turn` degrees round, the blade out level on the right and leading, the band of fire it has drawn behind it (all but closed at most). */
const spin = (turn: number, phase: number, seed: number): ChibiPose => {
  const head = turn + 80;
  return pose(READY, { x: 0, y: 13, lean: 10, twist: -10, tilt: 8, turn, head: -2, look: 10, footF: [9, 0, 11], footB: [-10, 0, 12], handF: [4, 13, 19], weapon: 96, roll: 0, yaw: 84, big: 1.3, handB: [-3, 6, 18], wind: 0.8, flare: 1.3, lift: 0.4, sway: 0.5, phase, face: 'shout', fx: { rune: 1, dust: 0.7, extra: both(fireRing(Math.min(A4_FROM, head + 345), head, 24, 110, 0.6, 0, seed), flames(0.9, seed)) } });
};
const A4_END = pose(READY, { x: 2, y: 14, lean: 18, twist: -34, turn: -360, head: -4, look: 6, footF: [16, 0, 9.5], footB: [-13, 0, 11], handF: [10, 13, 15], weapon: 96, roll: 0, yaw: 40, big: 1.25, handB: [-8, 7, 17], wind: 0.9, flare: 1.1, lift: 0.5, sway: -0.4, phase: 0.55, face: 'shout', fx: { rune: 1, dust: 1 } });

const atk4: ChibiPose[] = [
  A4_COIL,
  spin(-100, 0.15, 16),
  spin(-205, 0.28, 17),
  spin(-305, 0.4, 18),
  pose(A4_END, { fx: { ...A4_END.fx, extra: both(fireRing(20, -325, 14, 112, 0.5, 0.5, 19), floorRing(0, 360, 0.85, 0.05, 110, 19), flames(0.9, 19)) } }),
  pose(A4_END, { y: 13.5, twist: -38, handF: [8, 13, 14], yaw: 26, big: 1.15, wind: 0.7, lift: 0.8, phase: 0.7, face: 'grit', fx: { rune: 0.9, extra: both(floorRing(0, 360, 1.1, 0.3, 112, 20), flames(0.8, 20)) } }),
  pose(A4_END, { y: 11, lean: 15, twist: -20, handF: [6, 15, 12], weapon: 112, yaw: 30, big: 1.05, wind: 0.5, flare: 0.5, lift: 0.6, phase: 0.85, face: 'smirk', fx: { rune: 0.6, extra: both(floorRing(0, 360, 0.65, 0.72, 112, 21), flames(0.6, 21)) } }),
  settle(pose(A4_END, { weapon: -176, yaw: 0 }), 0.6, { turn: -360, big: 1, wind: 0.35, flare: 0.1, lift: 0.3, phase: 0.95, face: 'smirk' }),
  settle(pose(A4_END, { weapon: -146, yaw: -24 }), 0.9, { turn: -360, big: 1, wind: 0.27, flare: 0, lift: 0.1, phase: 1.05 }),
];

// atk5, Pyre Drop: the finisher. A spring off the back foot into a hop, the sword swung up and far back
// behind his head, his body arched like a bow; then all of him comes down behind it into the
// deepest lunge of all, both hands on the grip, the point biting the floor and a great blaze bursting
// up out of the ground in front.
const A5_RISE = pose(READY, { x: -5, y: 3, lean: 4, twist: 30, head: -4, look: -14, footF: [8, -4, 5], footB: [-14, 0, 5.4], handF: [-11, 4, 14], handB: [11, 1, 8], weapon: -92, roll: 8, yaw: -14, big: 1.12, wind: 0.1, lift: -0.3, phase: 0.1, face: 'grit', fx: { rune: 1, dust: 1, extra: flames(1, 22) } });
const A5_TOP = pose(A5_RISE, { x: 3, y: -19, lean: -20, twist: 14, head: 6, look: -4, footF: [18, -26, 5], footB: [-12, -17, 5], handF: [-8, -10, 14], handB: [8, -8, 13], weapon: -62, roll: 2, yaw: 0, big: 1.2, wind: 0, lift: 0.7, phase: 0.25, face: 'shout', fx: { rune: 1, extra: flames(1.2, 23) } });
const A5_DROP = pose(A5_RISE, { x: 15, y: 17, lean: 42, twist: -4, head: -18, look: 0, footF: [35, 0, 6.5], footB: [-9, 0, 6.5], handF: [16, 15, 2], handB: undefined, weapon: 110, roll: -8, yaw: 0, big: 1.35, wind: 0.8, lift: 0.4, phase: 0.4, face: 'shout', fx: { rune: 1, dust: 1.4 } });

const atk5: ChibiPose[] = [
  A5_RISE,
  A5_TOP,
  smear(A5_TOP, pose(A5_DROP, { fx: { ...A5_DROP.fx, extra: pyre(0.6, 0, 0, 1) } }), { reach: 101, width: 0.54, lift: 24 }, 24),
  smear(A5_TOP, pose(A5_DROP, { y: 17.5, wind: 1, lift: 0.5, phase: 0.52, fx: { rune: 1, dust: 1, extra: pyre(1, 0.04, 0, 2) } }), { reach: 102, width: 0.54, cool: 0.6, lift: 24 }, 25),
  pose(A5_DROP, { y: 17, big: 1.25, wind: 0.95, lift: 0.6, phase: 0.64, face: 'grit', fx: { rune: 1, dust: 0.5, extra: both(pyre(1.08, 0.28, 3, 3), flames(0.8, 26)) } }),
  pose(A5_DROP, { x: 14, y: 16, lean: 38, big: 1.15, wind: 0.7, lift: 0.5, phase: 0.76, face: 'grit', fx: { rune: 0.8, extra: both(pyre(0.8, 0.68, 16, 4), flames(0.7, 27)) } }),
  pose(A5_DROP, { x: 11, y: 13, lean: 30, twist: 6, head: -10, footF: [30, 0, 6.5], handF: [12, 14, 5], handB: [4, 12, 9], weapon: 122, big: 1.05, wind: 0.5, lift: 0.4, phase: 0.86, face: 'smirk', fx: { rune: 0.6, extra: both(embers(1, 28, [88, 28, 0], 56, 22), flames(0.6, 28)) } }),
  settle(pose(A5_DROP, { handB: [4, 12, 9], weapon: -164, yaw: -18 }), 0.6, { big: 1, wind: 0.35, lift: 0.25, phase: 0.94, face: 'smirk' }),
  settle(pose(A5_DROP, { handB: [4, 12, 9], weapon: -146, yaw: -24 }), 0.9, { big: 1, wind: 0.27, lift: 0.05, phase: 1.03 }),
];

/** The core clips' poses, by clip. */
export const CORE_MOVES = { idle, battle, move, atk1, atk2, atk3, atk4, atk5 };

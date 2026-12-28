/**
 * The Dark Knight's core moves: stances and running, and the ways into and out of the battle stance
 * (`fromReady`, `settle`) the other clips share. The combo is in moves-combo.ts. Poses use the
 * chibi pose format (rig.ts, ChibiPose): side-plane points, hands from the base of the neck, the
 * blade's angle (0 up, 90 forward), its plane's `roll` and `yaw` and the cloth's `wind`/`lift`/`phase`.
 *
 *   idle    8  relaxed, the greatsword resting on his right shoulder, fist on his hip: a slow
 *              breath that moves his head and shoulders one pixel, a blink, the coat swaying
 *   battle  8  a low, wide guard, the blade held forward and across in both hands so it shows its
 *              full length side on; a springy bounce on his knees, head, coat and hair a frame behind
 *   move    8  a chibi sprint: hard lean, bouncy strides, the blade trailing low behind him in his
 *              right hand, the coat streaming
 */
import { DARK_KNIGHT } from './design.js';
import { add3, type ChibiPose, mix, pose, solveRig, wave } from '../rig.js';

/**
 * The guard the skill and state clips (moves-skills.ts, moves-states.ts) build their poses from:
 * the blade forward and up on his right. The battle loop holds READY below (the blade across to
 * his left), so clips the loop hands over to start from it with `fromReady` (or, like the parry
 * and Eclipse, start on that side anyway), and clips that hand back to it end with `settle`, which
 * eases a pose into READY.
 */
export const GUARD_STANCE: ChibiPose = {
  x: 0,
  y: 5,
  lean: 13,
  twist: -14,
  head: 4,
  look: -2,
  footF: [10, 0, 5.4],
  footB: [-10, 0, 5],
  handF: [8, 11, 9.5],
  weapon: 52,
  roll: 28,
  yaw: -8,
  wind: 0.22,
};

/** Standing at ease: the blade on his right shoulder, the left fist on his hip. */
export const AT_EASE: ChibiPose = {
  x: 0,
  y: 1,
  lean: 2,
  twist: 8,
  head: -3,
  look: 4,
  footF: [4, 0, 5],
  footB: [-5, 0, 4.4],
  handF: [4, 6, 7.4],
  handB: [1, 14, 11],
  weapon: -58,
  roll: 26,
  yaw: -28,
  wind: 0.05,
};

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = DARK_KNIGHT.build;
const GRIP2 = DARK_KNIGHT.weapon.grip2;

/**
 * Puts the left hand on the grip `at` pixels from the guard (negative: down toward the pommel), as
 * its own hand rather than the rig's second grip, so the two fists can sit apart: with the right
 * hand slid down to the pommel (`grip` about -9) and the left just under the guard (`at` -0.5),
 * a blade held forward and across to his left is gripped left hand uppermost and the arms do not
 * cross over his belly.
 */
function spread(p: ChibiPose, at = -0.5): ChibiPose {
  const rig = solveRig(BUILD, { ...p, handB: undefined }, GRIP2);
  const h = add3(rig.weapon.o, rig.weapon.u, at);
  return { ...p, handB: [h[0] - rig.neck[0], rig.neck[1] - h[1], -h[2]] };
}

// ── Idle ─────────────────────────────────────────────────────────────────────────────────────

/** At rest for the idle loop: the blade back over his right shoulder, tip up behind him. */
const REST: ChibiPose = pose(AT_EASE, { lean: 1, twist: 10, head: -2, look: 3, handF: [1.5, 9, 9.5], weapon: -52, roll: 24, yaw: -26, wind: 0.06 });

const idle = Array.from({ length: 8 }, (_, i): ChibiPose => {
  // A breath: everything above the knees settles exactly one pixel for the second half of the
  // loop (a whole pixel, so the hair's clumps do not shimmer; from nearly straight legs, so the
  // front of the coat, which follows the thighs, does not swing open), while the coat sways
  // slowly round and he blinks once.
  const out = i >= 4 ? 1 : 0;
  return pose(REST, {
    y: -0.4 + out,
    sway: Math.sin((2 * Math.PI * (i + 1)) / 8) * 0.2,
    phase: i / 8,
    wind: 0.06 + wave(i, 8) * 0.06,
    face: i === 6 ? 'closed' : 'stern',
  });
});

// ── Battle ───────────────────────────────────────────────────────────────────────────────────

/**
 * The core clips' battle stance: low and wide, the greatsword in both hands, held forward and
 * across toward his left so side on it shows its whole length, the fists apart on the grip.
 */
export const READY: ChibiPose = spread({
  x: 0,
  y: 5,
  lean: 12,
  twist: 4,
  head: 3,
  look: -2,
  footF: [11, 0, 5.6],
  footB: [-11, 0, 5.2],
  handF: [6, 18, 6],
  grip: -9,
  weapon: 52,
  roll: -8,
  yaw: -44,
  wind: 0.2,
});

const BOUNCE = 8;
const bounce = (i: number): number => wave(((i % BOUNCE) + BOUNCE) % BOUNCE, BOUNCE);

const battle = Array.from({ length: BOUNCE }, (_, i): ChibiPose => {
  // Down on the beat and springing back. The head nods a frame behind the body, and the coat
  // and hair lag too: they lift as he drops and settle as he rises.
  const b = bounce(i);
  const lag = b - bounce(i - 1);
  return spread(
    pose(READY, {
      y: 3.4 + b * 4,
      lean: 11 + b * 2.5,
      head: 1 + bounce(i - 1) * 3,
      handF: [6, 17 + b * 1.6, 6],
      weapon: 50 + b * 5,
      wind: 0.2 + Math.max(0, lag) * 0.2,
      lift: lag,
      sway: Math.sin((2 * Math.PI * (i - 1)) / BOUNCE) * 0.2,
      phase: i / BOUNCE,
    }),
  );
});

// ── Move ─────────────────────────────────────────────────────────────────────────────────────

/** The stride: contact, down, passing, flight, then the same with the other leg. */
const STRIDE: { f: [number, number]; b: [number, number]; y: number }[] = [
  { f: [11, 0], b: [-9, -6], y: 2 },
  { f: [6, 0], b: [-7, -10], y: 3.8 },
  { f: [0, 0], b: [2, -8.5], y: 1 },
  { f: [-6, -1.5], b: [9, -4], y: -2.6 },
];

const move = Array.from({ length: 8 }, (_, i): ChibiPose => {
  const k = STRIDE[i % 4] as (typeof STRIDE)[number];
  const right = i < 4;
  const swing = Math.cos((2 * Math.PI * i) / 8);
  return {
    x: 2,
    y: k.y,
    lean: 24 + (i % 4 === 1 ? 2 : 0),
    twist: swing * 9,
    head: -9,
    look: -2,
    footF: right ? [k.f[0], k.f[1], 4.4] : [k.b[0], k.b[1], 4.4],
    footB: right ? [k.b[0], k.b[1], 4.2] : [k.f[0], k.f[1], 4.2],
    // The blade trails low behind him in his right hand; the left arm pumps against the legs.
    handF: [-4 - swing * 2, 15 - Math.abs(swing), 9.5],
    weapon: -106 + swing * 5,
    roll: 0,
    yaw: -40,
    handB: [2 + swing * 7, 12 - Math.abs(swing) * 2.5, 8.5],
    wind: 1,
    phase: i / 8,
    sway: swing * 0.2,
    fx: { speed: 0.8, dust: i % 4 === 0 ? 0.8 : 0 },
  };
});

// ── Into and out of the battle stance ────────────────────────────────────────────────────────

/**
 * Back into the battle stance: k of the way from a pose to the first battle frame, the grip spread
 * again, then `over` on top (pass `turn` for a pose that has spun round, and any effects: from
 * k 0.5 they come from the battle frame, which has none). The combo's recoveries use it, and so do
 * the skill and state clips that hand back to the battle stance, so the blade is already on the
 * side the battle loop holds it when that takes over.
 */
export const settle = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => spread(pose(mix(p, battle[0] as ChibiPose, k), { ...over, handB: undefined }));

/**
 * Out of the battle stance: k of the way from the first battle frame to a pose, then `over` on
 * top. A skill or state clip that the battle loop hands over to starts with it, so its first frame
 * carries the blade on from where the loop holds it (across to his left) instead of snapping it to
 * the other side. Keep k at 0.5 or more: the hands, face and effects then come from the pose. Give
 * the pose's blade angle on the side the swing goes round (past 180 for a blade swung down through
 * the front and on behind him), since the angles blend straight.
 */
export const fromReady = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(battle[0] as ChibiPose, p, k), over);

/** The core clips' poses, by clip. */
export const CORE_MOVES = { idle, battle, move };

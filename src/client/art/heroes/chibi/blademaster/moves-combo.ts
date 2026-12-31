/**
 * The Blademaster's basic attack: a combo of five named hits, each a clip of its own, in the chibi
 * pose format (moves-core.ts has the stances, the helpers and the pose conventions). The server
 * lands a blow as its swing starts, so each clip has one wind-up frame (the finisher two) before
 * the hit shows. Each hit goes another way from its neighbours, and each is stronger than the last:
 *
 *   atk1    7  (1 wind-up) Sabre Slash: the right sabre wound up far behind the right shoulder,
 *              the weight right back, then ripped down across the body in a deep lunge: a giant
 *              crimson crescent over the top, from high behind to the floor ahead, and a splash of
 *              crimson sparks
 *   atk2    7  (1 wind-up) Backhand Slash: the return cut, the other way: coiled low with the left
 *              sabre drawn down and back past the hip, then ripped up in a rising reverse diagonal
 *              to high overhead, up onto the ball of one foot, the body twisting through and the
 *              coat swinging the opposite way from atk1: a giant crescent sweeping up from below
 *   atk3    7  (1 wind-up) Scissor Slash: both arms flung wide and back, a blade level out to either
 *              side, then snapped shut across each other in a deep lunge like shears, the forearms
 *              crossing: two broad level moons that close on each other and cross ahead with a clash
 *              of light where they meet (far flatter than Executioner's towering crimson X)
 *   atk4    8  (1 wind-up) Cyclone Slash: coiled, then one quick full turn, upright, with both
 *              blades out level and the coat flared: two vast flat crimson arcs, one long and broad
 *              and one slimmer chasing it, that ring the body nearly as far out as the spin hits
 *              (Galeturn turns twice, drawing in violet-blue wind)
 *   atk5   10  (2 wind-up) Twin Moons: both blades raised high side by side in a stretch up off the
 *              floor, then brought down together into the deepest of crouches, each leaving a giant
 *              crescent moon from twice the body's height down to the floor: one either side of the
 *              body toward the viewer and away, one within the other side on; the crouch is held
 *              while the moons fade
 *
 * Each hit has an anticipation, a smear frame, a hit frame and a recovery into the battle stance,
 * the blades and the body stretched farthest at the hit, the coat and hair streaming hardest there
 * and floating up as the body stops. While Twin Tempo lasts the game plays them at twice their speed,
 * so perhaps only every other frame shows: the arc is therefore at full strength on two frames in a
 * row or more (or at full and at better than half), and each hit reads by its even frames and by its
 * odd ones alone.
 */
import { starburst } from '../fx.js';
import { type ChibiPose, type FxContext, pose, rad, type V3 } from '../rig.js';
import { arc, both, fromReady, type Level, level, READY, settle, smear, smearB, splash, type Throw, wheel } from './moves-core.js';

// ── The trails of the two-bladed hits ────────────────────────────────────────────────────────

/**
 * The scissor's two moons, each from wide on its own side to `past` degrees beyond the middle, so
 * they cross ahead. Toward the viewer and away they slope down as they close, an X much wider than
 * it is high; side on, where that slope would turn the near one edge on, both are opened to the
 * viewer instead and their middles set apart, so they cross ahead and run on past each other.
 */
const shears =
  (from: number, past: number, k: number, w = 46, r = 118) =>
  (x: FxContext): void => {
    const side = x.cam.view === 'side';
    for (const s of [1, -1]) level(from * s, -(side ? past * 0.5 : past) * s, k, { height: 34, r, w, tip: side ? 0 : 0.2 * s, open: side ? 0.26 : 0.12, aside: side ? -20 * s : 0 })(x);
  };

/** The clash where the scissor's blades cross: a starburst, hidden behind the body when that is nearer, and sparks. */
const clash =
  (at: V3, size: number) =>
  (x: FxContext): void => {
    const under = x.behind(at);
    starburst(x.c, x.proj(at), size, x.aura.hot, x.aura.core, 1, under);
    if (!under) splash(0, at, 5, 1.8)(x);
  };

/**
 * The twin moons: two giant crescents stood on edge ahead of either shoulder, from twice her height
 * down to the floor, `grown` of the way down. Toward the viewer and away they stand side by side,
 * one either side of the body like a gate; side on one lies within the other, the near blade's inside
 * the far one's.
 */
const moons =
  (k: number, grown = 1, drift = 0, w = 48) =>
  (x: FxContext): void => {
    const g = x.rig.pelvis.o;
    const side = x.cam.view === 'side';
    for (const s of [1, -1]) {
      // How far each one's plane turns out from straight ahead.
      const out = rad(side ? (s > 0 ? -8 : -26) : 62 * s);
      const small = side && s > 0;
      const [from, to] = side ? (small ? [6, 158] : [-14, 160]) : [2, 164];
      const r = small ? 66 : 96;
      arc({ at: [g[0] + (side ? (small ? 14 : 12) : 0) + drift, small ? 66 : 88, g[2] + (side ? 6 : 12) * s], a: [0, 1, 0], b: [Math.cos(out), 0, Math.sin(out)], r, w: small ? w * 0.66 : w, from, to: from + (to - from) * grown, k, sparks: false })(x);
    }
  };

// ── The combo ────────────────────────────────────────────────────────────────────────────────

// atk1: the right sabre from far back over her right shoulder, her weight on her back foot and the
// left one aimed at the foe, ripped down across her body in a deep lunge to low past her left knee;
// the left sabre is flung back for balance.
const A1_COCK = pose(READY, { x: -7, y: 8, lean: -14, twist: 30, head: 4, look: -14, footF: [9, -3, 5.6], footB: [-18, 0, 5.4], handF: [-13, -6, 14], weapon: -78, roll: 30, yaw: -10, big: 1.12, handB: [15, 4, 5], weaponB: 78, rollB: 10, yawB: 0, wind: -0.3, lift: 0.3, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.7, runeB: 0.2, dust: 0.3 } });
const A1_SWING = pose(READY, { x: 6, y: 9, lean: 20, twist: 2, head: -8, look: -2, footF: [24, -3, 5.8], footB: [-14, 0, 5.2], handF: [17, 3, 7], weapon: 98, roll: 46, yaw: -4, big: 1.3, handB: [-3, 11, 13], weaponB: 210, rollB: 16, yawB: 10, wind: 0.8, lift: 0.1, flare: 0.3, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 0.6 } });
const A1_HIT = pose(READY, { x: 12, y: 14, lean: 38, twist: -26, head: -24, look: 6, footF: [31, 0, 6.4], footB: [-13, 0, 5.4], handF: [18, 14, -4], weapon: 132, roll: 42, yaw: 0, big: 1.35, handB: [-11, 9, 14], weaponB: 246, rollB: 14, yawB: 0, wind: 1, lift: 0.1, flare: 0.3, sway: -0.3, phase: 0.4, face: 'shout', fx: { impact: 1.1, dust: 1, rune: 1, extra: splash(0, undefined, 0, 1.6) } });
const A1_FOLLOW = pose(A1_HIT, { y: 15, lean: 42, twist: -34, handF: [12, 17, -9], weapon: 164, roll: 48, big: 1.2, handB: [-13, 7, 14], weaponB: 256, wind: 0.9, lift: 0.3, phase: 0.55, face: 'grit', fx: { dust: 0.6, rune: 0.7, extra: splash(0.5, [40, 6, -8], 0, 1.6) } });

/** Which way her two single cuts turn on screen: atk1 over the top, from her right to her left, atk2 underneath, from her left up to her right. */
const FALL: Throw = { way: { side: 1, front: 1, back: -1 } };
const RISE: Throw = { way: { side: -1, front: 1, back: -1 } };

const atk1: ChibiPose[] = [
  A1_COCK,
  smear(A1_COCK, A1_SWING, 0.46, 1, FALL),
  smear(A1_COCK, A1_HIT, 0.5, 1, FALL),
  smear(A1_COCK, A1_FOLLOW, 0.4, 0.55, FALL),
  pose(A1_FOLLOW, { y: 13, lean: 34, twist: -24, handF: [12, 16, -7], weapon: 150, big: 1.1, weaponB: 254, wind: 0.6, lift: 0.4, phase: 0.7, face: 'stern', fx: { rune: 0.4, dust: 0.3, extra: splash(1, [40, 6, -8], 0, 1.6) } }),
  settle(A1_FOLLOW, 0.5, { wind: 0.35, lift: 0.25, phase: 0.85, face: 'smirk' }),
  settle(A1_FOLLOW, 0.86, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk2: the off-hand's answering cut, the other way: coiled low with the left sabre drawn right down
// and back past her left hip, her left shoulder turned away, then ripped up through the foe in a
// rising reverse diagonal to high over her head as she springs up onto the ball of one foot, her body
// twisting through the other way from atk1's and the coat-tails swinging the opposite way; the right
// sabre is thrown back low.
const A2_COCK = pose(READY, { x: -5, y: 15, lean: 30, twist: -34, head: -6, look: 12, footF: [14, 0, 6], footB: [-17, 0, 5.6], handF: [13, 6, 7], weapon: 66, roll: 20, yaw: 10, handB: [-12, 16, 11], weaponB: 252, rollB: -20, yawB: 6, bigB: 1.12, wind: 0.1, lift: 0.1, sway: 0.5, phase: 0.1, face: 'grit', fx: { runeB: 0.7, rune: 0.2, dust: 0.3 } });
const A2_SWING = pose(READY, { x: 4, y: 11, lean: 22, twist: -4, head: -12, look: 0, footF: [22, 0, 5.8], footB: [-12, 0, 5.2], handF: [2, 11, 12], weapon: 150, roll: 10, yaw: 10, handB: [17, 9, 10], weaponB: 60, rollB: -34, yawB: 0, bigB: 1.3, wind: 0.7, lift: 0.5, flare: 0.3, sway: 0.1, phase: 0.25, face: 'shout', fx: { runeB: 1, dust: 0.7 } });
const A2_HIT = pose(READY, { x: 13, y: 1, lean: 4, twist: 32, head: -8, look: -8, footF: [17, 0, 5.8], footB: [-2, -9, 5], handF: [-11, 10, 13], weapon: 236, roll: 12, yaw: 0, handB: [12, -8, 14], weaponB: 22, rollB: -24, yawB: 0, bigB: 1.35, wind: 0.8, lift: 0.9, flare: 0.4, sway: -0.6, phase: 0.4, face: 'shout', fx: { impactB: 1.1, dust: 0.9, runeB: 1, extra: splash(0, 'off', 3, 1.6) } });
const A2_FOLLOW = pose(A2_HIT, { y: -1, lean: -6, twist: 40, head: -10, footF: [16, -1, 5.8], footB: [-4, -11, 5], handB: [3, -12, 14], weaponB: -14, rollB: -14, bigB: 1.2, weapon: 250, wind: 0.6, lift: 0.9, sway: -0.7, phase: 0.55, face: 'grit', fx: { dust: 0.4, runeB: 0.7, extra: splash(0.5, 'off', 3, 1.6) } });

const atk2: ChibiPose[] = [
  A2_COCK,
  smearB(A2_COCK, A2_SWING, 0.46, 1, RISE),
  smearB(A2_COCK, A2_HIT, 0.5, 1, RISE),
  smearB(A2_COCK, A2_FOLLOW, 0.4, 0.55, RISE),
  pose(A2_FOLLOW, { y: 4, lean: 6, twist: 26, head: -4, footF: [15, 0, 5.8], footB: [-7, -3, 5], handB: [8, -4, 14], weaponB: 12, rollB: -8, bigB: 1.1, wind: 0.4, lift: 0.7, sway: -0.4, phase: 0.7, face: 'stern', fx: { runeB: 0.4, dust: 0.4, extra: splash(1, 'off', 3, 1.6) } }),
  settle(A2_FOLLOW, 0.55, { wind: 0.35, lift: 0.35, phase: 0.85, face: 'smirk' }),
  settle(A2_FOLLOW, 0.88, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk3: both arms flung wide and back, the chest thrown open and a blade out to either side behind
// her; then both snapped shut ahead like a pair of shears in a deep lunge, the blades crossing halfway
// up with the hands still apart, and on past until the forearms cross. Their two moons cross ahead.
const A3_OPEN = pose(READY, { x: -6, y: 8, lean: -14, twist: 0, head: 2, look: 0, footF: [11, -2, 6.6], footB: [-16, 0, 6.2], handF: [-6, 3, 17], weapon: 82, roll: 0, yaw: 128, big: 1.12, handB: [-6, 3, 17], weaponB: 82, rollB: 0, yawB: 128, bigB: 1.12, wind: -0.3, flare: 0.5, lift: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.9, runeB: 0.9, dust: 0.3 } });
const A3_CLOSE = pose(READY, { x: 6, y: 10, lean: 16, twist: 0, head: -6, look: -2, footF: [23, -2, 6.4], footB: [-13, 0, 5.8], handF: [9, 7, 15], weapon: 86, roll: 0, yaw: 44, big: 1.3, handB: [9, 7, 15], weaponB: 86, rollB: 0, yawB: 44, bigB: 1.3, wind: 0.8, flare: 0.5, phase: 0.25, face: 'shout', fx: { rune: 1, runeB: 1, dust: 0.7, extra: shears(130, -34, 1) } });
const A3_SNAP = pose(READY, { x: 13, y: 15, lean: 34, twist: 0, head: -24, look: -2, footF: [32, 0, 6.6], footB: [-13, 0, 6], handF: [16, 10, 7], weapon: 80, roll: 0, yaw: -30, big: 1.35, handB: [16, 10, 7], weaponB: 80, rollB: 0, yawB: -30, bigB: 1.35, wind: 1, lift: 0.1, flare: 0.3, phase: 0.4, face: 'shout', fx: { rune: 1, runeB: 1, dust: 1, extra: both(shears(112, 40, 1), clash([74, 30, 0], 1.9)) } });
const A3_PAST = pose(A3_SNAP, { y: 15.5, lean: 37, handF: [13, 13, -6], weapon: 88, yaw: -66, big: 1.2, handB: [13, 14, -6], weaponB: 88, yawB: -66, bigB: 1.2, wind: 0.85, lift: 0.3, phase: 0.55, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 0.6, extra: both(shears(84, 66, 0.6, 38), splash(0.6, [74, 30, 0], 5, 1.8)) } });

const atk3: ChibiPose[] = [
  A3_OPEN,
  A3_CLOSE,
  A3_SNAP,
  A3_PAST,
  pose(A3_PAST, { y: 14, lean: 32, big: 1.1, bigB: 1.1, wind: 0.55, lift: 0.4, phase: 0.7, face: 'stern', fx: { rune: 0.5, runeB: 0.5, dust: 0.3, extra: both(shears(54, 74, 0.28, 26), splash(1, [74, 30, 0], 5, 1.8)) } }),
  settle(A3_PAST, 0.5, { wind: 0.35, lift: 0.25, phase: 0.85, face: 'smirk' }),
  settle(A3_PAST, 0.86, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk4: coiled right round to the left, then one full turn, upright on the ball of a foot with both
// blades out level, the coat flared: two vast flat crimson arcs that chase each other round her, a
// ring nearly as wide as what the spin hits, no wind in it (that is Galeturn).
const A4_COIL = pose(READY, { x: -2, y: 13, lean: 18, twist: -34, turn: -46, head: 2, look: 22, footF: [12, 0, 6.6], footB: [-14, 0, 6.2], handF: [10, 11, -5], weapon: 94, roll: 0, yaw: -72, big: 1.12, handB: [-6, 10, 14], weaponB: 100, rollB: 0, yawB: 124, bigB: 1.12, wind: 0.3, sway: 0.5, phase: 0.1, face: 'grit', fx: { rune: 0.9, runeB: 0.9, dust: 0.4 } });
/** How the cyclone's arcs lie, just inside what it hits: the right sabre's long and broad, the left's a slimmer one chasing it. */
const CYCLONE: Level = { height: 32, r: 152, w: 80 };
const CYCLONE_B: Level = { ...CYCLONE, r: 144, w: 48 };
/** Turned `turn` round, both arms flung out, the blades level, `len` degrees of arc behind each (right, left). */
const a4Spin = (turn: number, phase: number, len: readonly [number, number]): ChibiPose =>
  pose(READY, { x: 1, y: 3, lean: 5, twist: 0, turn, head: 0, look: -10, footF: [6, -7, 6], footB: [-3, 0, 4], handF: [3, 6, 17], weapon: 90, roll: 0, yaw: 84, big: 1.35, handB: [3, 6, 17], weaponB: 90, rollB: 0, yawB: 84, bigB: 1.35, wind: 0.6, flare: 1, lift: 0.5, sway: -0.4, phase, face: 'shout', fx: { rune: 1, runeB: 1, dust: 0.8, extra: wheel(turn, len, 1, CYCLONE, CYCLONE_B) } });
/** Round again and braced wide and low, the blades still out to either side. */
const A4_STOP = pose(READY, { x: 2, y: 14, lean: 14, twist: 0, turn: 372, head: 1, look: -4, footF: [15, 0, 9], footB: [-14, 0, 8.6], handF: [4, 10, 17], weapon: 96, roll: 0, yaw: 84, big: 1.2, handB: [4, 10, 17], weaponB: 96, rollB: 0, yawB: 84, bigB: 1.2, wind: 0.4, flare: 0.9, lift: 0.4, sway: 0.5, phase: 0.75, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 1, extra: wheel(378, [215, 120], 0.6, { ...CYCLONE, height: 26, w: 60 }, { ...CYCLONE_B, height: 26, w: 34 }) } });

const atk4: ChibiPose[] = [
  A4_COIL,
  a4Spin(64, 0.25, [150, 90]),
  a4Spin(160, 0.4, [225, 125]),
  a4Spin(260, 0.55, [225, 125]),
  a4Spin(345, 0.65, [225, 125]),
  A4_STOP,
  settle(A4_STOP, 0.5, { turn: 364, flare: 0.5, wind: 0.35, lift: 0.2, sway: 0.3, phase: 0.9, face: 'stern', fx: { extra: wheel(390, [190, 100], 0.24, { ...CYCLONE, height: 24, w: 36 }, { ...CYCLONE_B, height: 24, w: 20 }) } }),
  settle(A4_STOP, 0.88, { turn: 360, flare: 0.1, wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk5: both blades raised high side by side as she stretches up off the floor, then brought down
// together as the body drops into the deepest of crouches: each leaves a giant crescent moon, held as
// the crouch is held.
const A5_RAISE = pose(READY, { x: -5, y: -3, lean: -18, twist: 0, head: -4, look: 0, footF: [9, -6, 5.8], footB: [-10, -3, 5.4], handF: [-8, -12, 12], weapon: -38, roll: 16, yaw: 0, big: 1.15, handB: [-8, -12, 12], weaponB: -38, rollB: 16, yawB: 0, bigB: 1.15, wind: -0.1, lift: 1, phase: 0.1, face: 'grit', fx: { rune: 1, runeB: 1, aura: 0.6 } });
const A5_FALL = pose(READY, { x: 6, y: 5, lean: 14, twist: 0, head: -2, look: -2, footF: [22, -5, 6.6], footB: [-12, 0, 5.8], handF: [15, -3, 11], weapon: 62, roll: 10, yaw: 16, big: 1.3, handB: [15, -3, 11], weaponB: 62, rollB: 10, yawB: 16, bigB: 1.3, wind: 0.6, lift: 1, phase: 0.25, face: 'shout', fx: { rune: 1, runeB: 1, extra: moons(1, 0.6) } });
const A5_DOWN = pose(READY, { x: 12, y: 17, lean: 42, twist: 0, head: -28, look: -2, footF: [32, 0, 8], footB: [-13, 0, 7], handF: [14, 15, 12], weapon: 116, roll: 0, yaw: 26, big: 1.35, handB: [14, 15, 12], weaponB: 116, rollB: 0, yawB: 26, bigB: 1.35, wind: 1, lift: 0.5, flare: 0.4, phase: 0.4, face: 'shout', fx: { rune: 1, runeB: 1, dust: 1, impact: 1.5, impactB: 1.5, extra: both(moons(1), splash(0, undefined, 5, 2), splash(0, 'off', 6, 2)) } });

const atk5: ChibiPose[] = [
  fromReady(A5_RAISE, 0.6),
  A5_RAISE,
  A5_FALL,
  A5_DOWN,
  pose(A5_DOWN, { y: 17.5, lean: 44, big: 1.25, bigB: 1.25, wind: 0.8, lift: 0.7, phase: 0.55, fx: { rune: 1, runeB: 1, dust: 0.8, extra: both(moons(0.95, 1, 3), splash(0.5, undefined, 5, 2), splash(0.5, 'off', 6, 2)) } }),
  pose(A5_DOWN, { y: 17.5, lean: 44, big: 1.15, bigB: 1.15, wind: 0.5, lift: 0.4, phase: 0.7, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 0.5, extra: both(moons(0.62, 1, 7, 38), splash(1, undefined, 5, 2), splash(1, 'off', 6, 2)) } }),
  pose(A5_DOWN, { y: 17, lean: 42, big: 1.08, bigB: 1.08, wind: 0.35, lift: 0.2, phase: 0.85, face: 'grit', fx: { rune: 0.6, runeB: 0.6, extra: moons(0.26, 1, 11, 26) } }),
  settle(A5_DOWN, 0.35, { big: 1.05, bigB: 1.05, wind: 0.25, lift: 0.2, phase: 0.95, face: 'stern', fx: { rune: 0.3, runeB: 0.3 } }),
  settle(A5_DOWN, 0.7, { big: 1.02, bigB: 1.02, wind: 0.24, lift: 0.1, phase: 1.05, face: 'smirk' }),
  settle(A5_DOWN, 0.92, { big: 1, bigB: 1, wind: 0.22, lift: 0.05, phase: 1.1, face: 'smirk' }),
];

/** The combo's poses, by clip: one for each hit in turn. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

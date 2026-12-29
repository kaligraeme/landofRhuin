/**
 * The Flame Warden's skills, in the chibi pose format (rig.ts, ChibiPose), his fire painted by
 * fire.ts through `fx.extra`. Wind-up frames come first; none of his skills has a server wind-up,
 * so they take 0.06 s each and the rest share the clip's seconds. A weapon skill's clip is named
 * after its hotbar slot.
 *
 *   special   7  (1 wind-up) Blazing Crescent: coiled low with the blade blazing far behind him,
 *                then a rising slash that throws his whole body up after it, a white-hot star at the
 *                blade's tip and a crescent of flame taller than he is born off its edge on the first
 *                frame after the wind-up; it thins a frame later and is gone, leaving embers and the
 *                blade's afterglow, as the game's own crescent flies on
 *   q         8  (1 wind-up) Flashfire: a deep crouch, then a low dash in place, the blade trailing,
 *                a bow wave of fire driven before him, afterimages in his fire behind him and a
 *                lane of fire on the floor, then a skid to a stop in a spray of embers
 *   e         9  (1 wind-up) Inferno Burst: the blade drawn right back, then thrust ahead in a long
 *                lunge; a great whirling fireball blooms at its point, a pale violet shock ring flies out round it, and it burns out
 *                into smoke
 *   r        10  (1 wind-up) Kindle: hunched with his fists clenched, then thrown upright, a gold
 *                starburst of rays round him and a ring of fire at his feet, his hair and coat
 *                lifting in the heat
 *   ult      10  Firebeast: fire rises from a ring at his feet up his body as he roars, his arms
 *                flung wide, and engulfs him in a pillar of flame; the last frames are nearly all
 *                flame, and the game swaps him for the Firebeast after them
 *   cast      8  (2 wind-up) Bloodrush, Second Wind and the Elixir: the left hand drawn in and
 *                raised high beside his head, a flare of fire in it ringed with green light of
 *                healing, motes rising
 *
 * The poses build on the battle stance (moves-core READY: the blade trailing low behind him);
 * clips that hand back to it end with `settle`, so the blade is already where the loop holds it.
 * His skill clips paint his hair lit by his fire (hero.ts).
 */
import { type ChibiPose, pose } from '../rig.js';
import { both, bowWave, crescent, embers, fireball, flames, flare, ghosts, kindle, pillar, trailFire } from './fire.js';
import { fromReady, plus, READY, settle, smear } from './moves-core.js';

const S = READY;

/** A pose with more effects of the engine's on top of its own (its `extra` painters kept). */
const withFx = (p: ChibiPose, fx: NonNullable<ChibiPose['fx']>): ChibiPose => ({ ...p, fx: { ...p.fx, ...fx } });

// ── Blazing Crescent ─────────────────────────────────────────────────────────────────────────

/** Coiled to throw it: down on his back foot, the right shoulder drawn far back, the blade right back behind him and ablaze. */
const SP_COIL = pose(S, { x: -8, y: 13, lean: 28, twist: 48, head: 2, look: -18, footF: [11, 0, 5.6], footB: [-20, 0, 5.6], handF: [-14, 12, 13], weapon: -108, roll: -4, yaw: -34, big: 1.15, handB: [14, 4, -1], face: 'grit', wind: 0.35, lift: 0.3, sway: 0.4, phase: 0.1, fx: { rune: 1, dust: 0.5, extra: flames(1.3, 21) } });
/** The release: a rising slash, the blade flung up through his front to high ahead of him, his whole body thrown up after it off his front foot. */
const SP_THROW = pose(S, { x: 12, y: 8, lean: -8, twist: -38, head: 2, look: 8, footF: [28, 0, 6], footB: [-8, -2, 5.4], handF: [18, -4, 8], weapon: -330, roll: 28, yaw: 0, big: 1.35, handB: [-10, 9, 15], face: 'shout', wind: 1.2, flare: 0.3, lift: 0.4, phase: 0.3, fx: { rune: 1, dust: 1.2 } });

const special: ChibiPose[] = [
  fromReady(SP_COIL, 0.75, { big: 1.12 }),
  // The release, on the first frame after the wind-up as the game's crescent leaves: the rising
  // slash, a white-hot star at the blade's tip and the crescent born off its edge.
  plus(withFx(smear(SP_COIL, SP_THROW, { reach: 66, width: 0.4 }, 21), { impact: 1.8 }), both(flames(1, 22), crescent(0, 0, 1))),
  // Follow-through: the swoosh burning out, the crescent a moment further on and thinning.
  plus(smear(SP_COIL, pose(SP_THROW, { y: 6, lean: -14, twist: -46, handF: [16, -9, 7.5], weapon: -340, big: 1.2, wind: 1.3, lift: 0.6, phase: 0.45, fx: { rune: 0.9, dust: 0.5 } }), { reach: 68, width: 0.4, cool: 0.7 }, 22), both(flames(0.9, 23), crescent(20, 0.42, 2))),
  // The crescent is gone (the game's flies on): only embers and the afterglow on the blade.
  plus(pose(SP_THROW, { x: 10, y: 6, lean: -4, twist: -30, footF: [25, 0, 5.8], handF: [15, 0, 10], weapon: 34, roll: 24, big: 1.1, wind: 0.8, lift: 0.6, phase: 0.6, face: 'smirk', fx: { rune: 0.7 } }), both(flames(0.8, 24), embers(1, 24, [70, 44, 0], 56, 22))),
  plus(pose(SP_THROW, { x: 7, y: 6, lean: 6, twist: -14, footF: [20, 0, 5.8], handF: [10, 6, 10], weapon: 70, roll: 8, big: 1.04, wind: 0.5, flare: 0, lift: 0.45, phase: 0.75, face: 'smirk', fx: { rune: 0.55 } }), both(flames(0.6, 25), embers(0.7, 25, [80, 50, 0], 50, 12))),
  settle(pose(SP_THROW, { weapon: -160, roll: 0, yaw: -20 }), 0.6, { big: 1, flare: 0, wind: 0.32, lift: 0.2, phase: 0.85, face: 'smirk', fx: { rune: 0.4, extra: flames(0.5, 26) } }),
  settle(pose(SP_THROW, { weapon: -140, roll: 0, yaw: -24 }), 0.9, { big: 1, flare: 0, wind: 0.27, lift: 0.05, phase: 1, fx: { rune: 0.4, extra: flames(0.5, 27) } }),
];

// ── Flashfire ────────────────────────────────────────────────────────────────────────────────

/** The dash: bent right down and flat out, the blade trailing level far behind him, the left arm swept back. */
const DASH: ChibiPose = pose(S, { x: 14, y: 8, lean: 48, twist: 14, head: -26, look: -8, handF: [-13, 11, 11], weapon: -98, roll: 0, yaw: -30, big: 1.2, handB: [-9, 10, 11], face: 'shout', wind: 1.35, lift: 0.1 });

/** The rush round him (strength k): afterimages in his fire, a lane of fire behind, the fire he drives before him, speed lines. */
const rush = (k: number, seed: number): ChibiPose['fx'] => ({ speed: k * 1.2, rune: 1, extra: both(ghosts(k, 17), bowWave(1 - k, seed), trailFire(k, 112, seed), flames(1.1 * k, seed)) });

const flashfire: ChibiPose[] = [
  // Coiled right down, weight on the back foot, the blade far back behind him, flames at his feet.
  fromReady(pose(S, { x: -7, y: 14, lean: 36, twist: 30, head: -8, look: -12, footF: [9, 0, 5.6], footB: [-20, 0, 5.4], handF: [-12, 12, 12], weapon: -110, roll: 0, yaw: -30, big: 1.12, handB: [7, 11, 6], face: 'grit', wind: 0.35, fx: { dust: 0.8, rune: 1, extra: both(flames(1, 31), embers(1, 31, [0, 6, 0], 34, 16)) } }), 0.75, { big: 1.1 }),
  // Launch: the back leg drives off, the front knee comes through.
  pose(DASH, { x: 9, y: 9, footF: [22, -8, 5], footB: [-14, 0, 5], phase: 0.1, fx: { ...rush(0.85, 32), dust: 1.3 } }),
  // The dash: long, low strides barely touching the floor.
  pose(DASH, { y: 4, footF: [32, -5, 5], footB: [-13, -9, 5], phase: 0.3, fx: rush(1, 33) }),
  pose(DASH, { y: 8, footF: [14, 0, 5], footB: [14, -13, 5], phase: 0.5, fx: { ...rush(1, 34), dust: 0.8 } }),
  pose(DASH, { y: 4, footF: [-13, -10, 5], footB: [30, -5, 5], phase: 0.7, fx: rush(0.95, 35) }),
  // The skid: the lead leg thrust far out, heel dug in, body thrown back, embers sprayed ahead.
  pose(S, { x: 13, y: 15, lean: -14, twist: 16, head: 2, look: -8, footF: [33, 0, 6], footB: [0, 0, 5.6], handF: [-8, 11, 13], weapon: -100, roll: 0, yaw: -32, big: 1.12, handB: [11, 5, 6], face: 'grit', wind: -0.1, lift: 0.5, sway: 0.5, phase: 0.85, fx: { dust: 1.5, rune: 0.9, extra: both(trailFire(0.55, 112, 36), embers(1.4, 36, [46, 8, 0], 44, 26), flames(0.8, 36)) } }),
  pose(S, { x: 10, y: 10, lean: 6, twist: 14, head: 2, footF: [24, 0, 6], footB: [-6, 0, 5.6], handF: [-5, 14, 12], weapon: -114, roll: 0, yaw: -26, big: 1.04, handB: [9, 8, 4], face: 'smirk', wind: 0.15, lift: 0.2, phase: 1, fx: { dust: 0.7, rune: 0.6, extra: both(trailFire(0.25, 112, 37), embers(0.8, 37, [44, 8, 0], 38, 14)) } }),
  settle(pose(S, { x: 4, y: 6 }), 0.85, { phase: 1.1, fx: { rune: 0.4, extra: flames(0.5, 38) } }),
];

// ── Inferno Burst ────────────────────────────────────────────────────────────────────────────

/** Where the fireball blooms: ahead of him at chest height, past the thrust's point. */
const BURST: [number, number, number] = [76, 34, -4];

/** The thrust: a long lunge, the blade driven straight ahead at the arm's full stretch, the left hand flung back. */
const THRUST: ChibiPose = pose(S, { x: 12, y: 13, lean: 30, twist: -34, head: -8, look: 12, footF: [31, 0, 6], footB: [-10, 0, 5.6], handF: [21, 6, 2], weapon: 88, roll: 0, yaw: -6, big: 1.28, handB: [-12, 6, 13], face: 'shout', wind: 0.9 });

const inferno: ChibiPose[] = [
  // Drawn back: the blade pulled right back level by his hip, point ahead, the left hand aiming.
  fromReady(pose(S, { x: -8, y: 11, lean: 4, twist: 46, head: 4, look: -20, footF: [10, 0, 5.6], footB: [-19, 0, 5.4], handF: [-13, 10, 11], weapon: -266, roll: 0, yaw: -6, big: 1.12, handB: [15, 4, 1], face: 'grit', wind: 0.3, lift: 0.2, fx: { rune: 1, extra: flames(1.2, 41) } }), 0.78, { weapon: -260, big: 1.1 }),
  // The thrust: a ball of fire bursting from the point, swelling.
  pose(THRUST, { phase: 0.15, fx: { rune: 1, dust: 1.1, speed: 0.8, impact: 1.3, extra: both(flames(1, 42), fireball(BURST, 0.4, 0, 34, 0.1, 1)) } }),
  pose(THRUST, { x: 13, y: 14, lean: 32, phase: 0.3, wind: 1.1, lift: 0.3, fx: { rune: 1, dust: 0.6, extra: both(flames(0.9, 43), fireball(BURST, 0.8, 0, 34, 0.2, 2)) } }),
  // The blast throws him back on his heels.
  pose(THRUST, { x: 11, y: 13, lean: 25, phase: 0.45, wind: 1.2, lift: 0.6, fx: { rune: 1, extra: both(flames(0.8, 44), fireball(BURST, 1, 0, 34, 0.45, 3)) } }),
  pose(THRUST, { x: 10, y: 12, lean: 21, big: 1.2, phase: 0.6, wind: 0.9, lift: 0.6, face: 'grit', fx: { rune: 0.8, extra: both(flames(0.7, 45), fireball(BURST, 1, 0.3, 34, 0.7, 4)) } }),
  pose(THRUST, { x: 9, y: 11, lean: 19, twist: -22, footF: [28, 0, 6], handF: [17, 8, 4], big: 1.12, phase: 0.75, wind: 0.6, lift: 0.5, face: 'smirk', fx: { rune: 0.6, extra: both(flames(0.6, 46), fireball(BURST, 1, 0.6, 34, 0.9, 5)) } }),
  pose(THRUST, { x: 7, y: 9, lean: 17, twist: -10, footF: [23, 0, 5.8], handF: [12, 11, 6], weapon: 110, big: 1.05, phase: 0.85, wind: 0.4, lift: 0.35, face: 'smirk', fx: { rune: 0.5, extra: fireball(BURST, 1, 0.85, 34, 1, 6) } }),
  settle(pose(THRUST, { weapon: -160, yaw: -20 }), 0.6, { big: 1, phase: 0.95, fx: { rune: 0.4, extra: flames(0.5, 47) } }),
  settle(pose(THRUST, { weapon: -140, yaw: -24 }), 0.9, { big: 1, phase: 1.05, fx: { rune: 0.4, extra: flames(0.5, 48) } }),
];

// ── Kindle ───────────────────────────────────────────────────────────────────────────────────

/** Thrown upright, chest out and head back, fists clenched by his hips, the blade trailing low behind him. */
const BLAZE: ChibiPose = pose(S, { x: 0, y: 3, lean: -6, twist: 0, head: -10, look: 0, footF: [9, 0, 7.5], footB: [-9, 0, 7], handF: [2, 16, 12], weapon: -136, roll: -14, yaw: -10, handB: [2, 16, 12], elbowF: [-0.6, -0.6, 1], elbowB: [-0.6, -0.6, 1], face: 'shout', wind: 0.2, lift: 0.9 });

const kindleClip: ChibiPose[] = [
  // Hunched, gathering: fists clenched, head down, a glow at his feet.
  fromReady(pose(S, { x: 0, y: 9, lean: 22, twist: 4, head: 12, footF: [9, 0, 7.5], footB: [-9, 0, 7], handF: [4, 15, 9], weapon: -140, roll: -10, yaw: -10, handB: [5, 15, 7], elbowF: [-0.6, -0.6, 1], elbowB: [-0.6, -0.6, 1], face: 'grit', wind: 0.1, fx: { rune: 0.8, aura: 0.6, extra: both(flames(0.6, 51), kindle(0.2, 0, 51, 0)) } }), 0.6),
  pose(BLAZE, { phase: 0.1, fx: { rune: 1, aura: 1, extra: both(kindle(1.2, 0, 52, 0.1), flames(1, 52)) } }),
  pose(BLAZE, { y: 3.5, head: -11, phase: 0.2, lift: 1, fx: { rune: 1, aura: 1, extra: both(kindle(1.1, 6, 53, 0.3), flames(1, 53)) } }),
  pose(BLAZE, { y: 3.5, head: -10, phase: 0.3, fx: { rune: 1, aura: 0.9, extra: both(kindle(1, 12, 54, 0.45), flames(0.9, 54)) } }),
  pose(BLAZE, { y: 4, head: -8, phase: 0.4, lift: 0.8, fx: { rune: 1, aura: 0.85, extra: both(kindle(0.9, 18, 55, 0.6), flames(0.9, 55)) } }),
  pose(BLAZE, { y: 4, head: -6, lean: -3, phase: 0.5, lift: 0.7, face: 'smirk', fx: { rune: 1, aura: 0.75, extra: both(kindle(0.75, 24, 56, 0.75), flames(0.9, 56)) } }),
  pose(BLAZE, { y: 4.5, head: -4, lean: 0, phase: 0.6, lift: 0.55, face: 'smirk', fx: { rune: 1, aura: 0.6, extra: both(kindle(0.55, 30, 57, 0.9), flames(0.9, 57)) } }),
  fromReady(pose(BLAZE, { lift: 0.4, face: 'smirk' }), 0.45, { phase: 0.75, fx: { rune: 0.9, aura: 0.45, extra: both(kindle(0.3, 36, 58, 1), flames(0.9, 58)) } }),
  settle(BLAZE, 0.7, { phase: 0.9, fx: { rune: 0.8, aura: 0.15, extra: flames(0.8, 59) } }),
  settle(BLAZE, 0.95, { phase: 1, fx: { rune: 0.6, extra: flames(0.6, 60) } }),
];

// ── Firebeast ────────────────────────────────────────────────────────────────────────────────

/** Arms flung wide and head thrown back in a roar as the fire takes him. */
const ROAR: ChibiPose = pose(S, { x: 0, y: 4, lean: -10, twist: 0, head: -14, look: 0, footF: [9, 0, 8], footB: [-9, 0, 7.5], handF: [2, 6, 16], weapon: 120, roll: -40, yaw: -20, handB: [2, 6, 16], face: 'shout', wind: 0.1, lift: 1 });

const firebeast: ChibiPose[] = [
  // Doubled over, fists clenched, fire catching at his feet.
  pose(S, { x: 0, y: 10, lean: 28, twist: 0, head: 14, footF: [9, 0, 8], footB: [-9, 0, 7.5], handF: [4, 15, 9], weapon: 118, roll: -10, yaw: -10, handB: [5, 15, 7], face: 'grit', wind: 0, lift: 0.4, fx: { rune: 1, aura: 0.8, extra: both(pillar(0.15, 61), flames(1, 61)) } }),
  pose(S, { x: 0, y: 8, lean: 14, twist: 0, head: 4, footF: [9, 0, 8], footB: [-9, 0, 7.5], handF: [4, 10, 13], weapon: 124, roll: -30, yaw: -16, handB: [4, 10, 13], face: 'shout', lift: 0.7, phase: 0.1, fx: { rune: 1, aura: 1, extra: both(pillar(0.32, 62), flames(1, 62)) } }),
  pose(ROAR, { phase: 0.2, fx: { rune: 1, aura: 1, extra: pillar(0.48, 63) } }),
  pose(ROAR, { y: 3.5, head: -15, phase: 0.3, fx: { rune: 1, aura: 1, extra: pillar(0.62, 64) } }),
  pose(ROAR, { y: 3, head: -16, phase: 0.4, fx: { rune: 1, aura: 1, extra: pillar(0.76, 65) } }),
  pose(ROAR, { y: 3, head: -16, phase: 0.5, fx: { rune: 1, aura: 1, extra: pillar(0.88, 66) } }),
  pose(ROAR, { y: 2.5, head: -16, phase: 0.6, fx: { rune: 1, aura: 1, extra: pillar(1, 67) } }),
  pose(ROAR, { y: 2.5, head: -16, phase: 0.7, fx: { rune: 1, aura: 1, extra: pillar(1.12, 68) } }),
  pose(ROAR, { y: 2, head: -16, phase: 0.8, fx: { rune: 1, aura: 1, extra: pillar(1.22, 69) } }),
  pose(ROAR, { y: 2, head: -16, phase: 0.9, fx: { rune: 1, aura: 1, extra: pillar(1.3, 70) } }),
];

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/** The left hand raised high beside his head, the flare burning in it; the blade lowered at his right. */
const RAISE: ChibiPose = pose(S, { x: 0, y: 5, lean: 4, twist: 14, head: -6, look: -2, footF: [11, 0, 6.5], footB: [-10, 0, 6], handF: [-1, 15, 11], weapon: -140, roll: -18, yaw: -10, handB: [10, -3, 15], elbowB: [-0.3, -0.6, 1], face: 'shout', wind: 0.25, lift: 0.5 });

const cast: ChibiPose[] = [
  // Drawn in: the left fist brought to his chest, fire kindling in it.
  fromReady(pose(S, { x: 0, y: 8, lean: 14, twist: 10, head: 6, footF: [10, 0, 6.5], footB: [-10, 0, 6], handF: [0, 15, 11], weapon: -138, roll: -10, yaw: -10, handB: [6, 6, -2], face: 'grit', wind: 0.15, fx: { rune: 0.6, extra: flare(0.3, 0, 0) } }), 0.6),
  pose(S, { x: 0, y: 7, lean: 8, twist: 6, head: 0, footF: [10, 0, 6.5], footB: [-10, 0, 6], handF: [1, 15, 11], weapon: -139, roll: -12, yaw: -10, handB: [8, 3, 9], face: 'grit', wind: 0.2, lift: 0.3, phase: 0.1, fx: { rune: 0.8, extra: flare(0.6, 0.05, 0.3) } }),
  // Raised: the flare bursts, ringed with green light; motes of healing rise round him.
  pose(RAISE, { phase: 0.2, fx: { rune: 1, extra: flare(1, 0.12) } }),
  pose(RAISE, { y: 3.5, head: -9, phase: 0.35, lift: 0.6, fx: { rune: 1, extra: flare(0.9, 0.2) } }),
  pose(RAISE, { y: 4, head: -6, phase: 0.5, lift: 0.5, face: 'smirk', fx: { rune: 0.8, extra: flare(0.7, 0.28) } }),
  pose(RAISE, { y: 5.5, head: -2, handB: [10, 1, 14], phase: 0.65, lift: 0.4, face: 'smirk', fx: { rune: 0.6, extra: flare(0.5, 0.36) } }),
  settle(RAISE, 0.6, { phase: 0.8, fx: { rune: 0.5, extra: both(flare(0.2, 0.44, 0.6), flames(0.5, 71)) } }),
  settle(RAISE, 0.92, { phase: 0.95, fx: { rune: 0.4, extra: flames(0.5, 72) } }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { special, q: flashfire, e: inferno, r: kindleClip, ult: firebeast, cast };


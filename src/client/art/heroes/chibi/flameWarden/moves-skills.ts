/**
 * The Flame Warden's skills, in the chibi pose format (rig.ts, ChibiPose), his fire painted by
 * fire.ts through `fx.extra`. Wind-up frames come first; none of his skills has a server wind-up,
 * so they take 0.06 s each and the rest share the clip's seconds. A weapon skill's clip is named
 * after its hotbar slot (`special` the right mouse button).
 *
 *   special  10  (2 wind-up) Inferno Burst, the killing blow: reared back on one leg with the blade
 *                heaved up behind the head and the fire all round sucked in to it, then the point
 *                brought down to bear over a long, low stance with all of it glaring there; then the
 *                whole body driven forward and down behind the blade in the deepest of lunges, and a
 *                great round ball of fire bursting ahead, a pale violet shock ring flying out round
 *                it, that burns out into billows and smoke
 *   q         7  (1 wind-up) Blazing Crescent: coiled right down with the back half turned and the
 *                blade blazing far behind, then slung flat and wide round the right side at the full
 *                stretch of the arm, the whole body flung out after it, and let go: a white-hot star
 *                at the blade's tip and an upright crescent of flame taller than the Warden, on the
 *                first frame after the wind-up; it thins a frame later and is gone, leaving embers
 *                and the blade's afterglow, as the game's own crescent flies on
 *   e         8  (1 wind-up) Flashfire: a sprinter's crouch, then one long, low bound in place, laid
 *                out flat with the blade trailing, the head of a comet of fire that streams out far
 *                behind them along the floor, then a skid to a stop in a spray of embers
 *   r        11  (1 wind-up) Kindle: feet planted, the blade held level across the body and the left
 *                hand drawn out along it from guard to point, the steel bursting into flame behind the
 *                hand; then the whole blade flung up burning, a torch held high out in front with a
 *                flare of gold rays at its point, and brought down into the stance still alight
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
import { both, comet, crescent, embers, fireball, flames, flare, indraw, pillar, sling, torch, torchFlare, trailFire } from './fire.js';
import { fromReady, plus, READY, settle } from './moves-core.js';

const S = READY;

/** A pose with more effects of the engine's on top of its own (its `extra` painters kept). */
const withFx = (p: ChibiPose, fx: NonNullable<ChibiPose['fx']>): ChibiPose => ({ ...p, fx: { ...p.fx, ...fx } });

// ── Inferno Burst ────────────────────────────────────────────────────────────────────────────

/** Where the blast goes off: ahead of them at the height of their hips, round the point they have driven down into it. */
const BURST: [number, number, number] = [92, 34, 0];
/** How big it bursts, in pixels from its middle. */
const BLAST = 52;

/** The gather: reared right back on one leg, the other foot lifted to stamp, the blade heaved up behind their head, the left hand out at the foe, the fire all round rushing in to the steel. */
const GATHER: ChibiPose = pose(S, { x: -9, y: 2, lean: -22, twist: 34, head: 10, look: -26, footF: [15, -11, 7], footB: [-15, 0, 6.5], handF: [-10, -9, 14], weapon: -30, roll: 16, yaw: 0, big: 1.28, handB: [16, 1, 8], face: 'grit', wind: 0.1, lift: 0.45, phase: 0.1 });
/** Drawn right back past their shoulder over a long, low stance, the point brought down to bear, all the fire in it. */
const LEVELLED: ChibiPose = pose(S, { x: -15, y: 14, lean: -17, twist: 54, head: 8, look: -38, footF: [17, 0, 10], footB: [-27, 0, 11], handF: [-15, 3, 15], weapon: 90, roll: 0, yaw: -8, big: 1.3, handB: [17, 2, 6], face: 'grit', wind: -0.3, lift: 0.5, phase: 0.2 });
/** The drive: all their weight stamped forward and down behind the point, in their deepest lunge, feet wide, the left arm flung up and out behind them. */
const DRIVE: ChibiPose = pose(S, { x: 13, y: 17, lean: 38, twist: -40, head: -12, look: 16, footF: [38, 0, 13], footB: [-22, 0, 14], handF: [20, 12, 1], weapon: 108, roll: 0, yaw: -4, big: 1.42, handB: [-13, -4, 19], face: 'shout', wind: 1.1, phase: 0.3 });

const inferno: ChibiPose[] = [
  // The fire sucked in: far out first, then all of it closing on the point as it comes down to bear.
  fromReady(GATHER, 0.9, { weapon: -36, big: 1.24, fx: { rune: 1, dust: 0.3, extra: both(flames(1.2, 41), indraw(0.25, 41, 27)) } }),
  pose(LEVELLED, { fx: { rune: 1, aura: 0.5, dust: 0.8, extra: both(flames(1.4, 42), indraw(0.95, 42, 40)) } }),
  // The killing blow: the drive, and the blast bursting off the point.
  pose(DRIVE, { fx: { rune: 1, dust: 1.2, speed: 1, extra: fireball(BURST, 0.62, 0, BLAST, 0.06, 1) } }),
  pose(DRIVE, { x: 14, y: 17.5, wind: 0.5, lift: 0.5, phase: 0.42, fx: { rune: 1, dust: 0.8, extra: fireball(BURST, 1, 0, BLAST, 0.26, 2) } }),
  // The blast blows back over them: hair and coat thrown up behind, the heels dug in.
  pose(DRIVE, { x: 12, y: 16, lean: 33, head: -10, big: 1.34, wind: 1.35, lift: 0.7, phase: 0.55, fx: { rune: 1, dust: 0.6, extra: fireball(BURST, 1.04, 0.12, BLAST, 0.48, 3) } }),
  pose(DRIVE, { x: 11, y: 15, lean: 29, twist: -34, head: -8, handB: [-12, 1, 18], big: 1.24, wind: 1.1, lift: 0.75, phase: 0.66, face: 'grit', fx: { rune: 0.8, extra: both(flames(0.6, 45), fireball(BURST, 1.06, 0.4, BLAST, 0.7, 4)) } }),
  pose(DRIVE, { x: 10, y: 13, lean: 26, twist: -26, head: -6, footF: [35, 0, 11.5], footB: [-18, 0, 12], handF: [18, 12, 3], handB: [-9, 6, 15], weapon: 112, big: 1.15, wind: 0.75, lift: 0.6, phase: 0.76, face: 'smirk', fx: { rune: 0.6, extra: both(flames(0.6, 46), fireball(BURST, 1.08, 0.7, BLAST, 0.9, 5)) } }),
  pose(DRIVE, { x: 8, y: 10, lean: 22, twist: -12, head: -4, footF: [27, 0, 9], footB: [-15, 0, 9.5], handF: [12, 14, 6], handB: [0, 9, 11], weapon: 134, big: 1.07, wind: 0.45, lift: 0.4, phase: 0.86, face: 'smirk', fx: { rune: 0.5, extra: both(flames(0.5, 47), fireball(BURST, 1, 0.95, BLAST, 2, 6)) } }),
  settle(pose(DRIVE, { handB: [4, 10, 7], weapon: -166, yaw: -20 }), 0.6, { big: 1, wind: 0.33, lift: 0.2, phase: 0.95, face: 'smirk', fx: { rune: 0.4, extra: flames(0.5, 48) } }),
  settle(pose(DRIVE, { handB: [6, 10, 6], weapon: -146, yaw: -24 }), 0.9, { big: 1, wind: 0.27, lift: 0.05, phase: 1.05, fx: { rune: 0.4, extra: flames(0.5, 49) } }),
];

// ── Blazing Crescent ─────────────────────────────────────────────────────────────────────────

/** Coiled to throw it: right down over their back foot, chest turned full away, the blade as far behind them as it goes and ablaze, the left hand out ahead taking aim. */
const Q_COIL = pose(S, { x: -13, y: 15, lean: 24, twist: 58, turn: 16, head: -4, look: -40, footF: [15, 0, 7], footB: [-26, 0, 7], handF: [-17, 9, 15], weapon: -102, roll: 0, yaw: -44, big: 1.3, handB: [17, 3, 3], face: 'grit', wind: 0.4, lift: 0.3, sway: 0.5, phase: 0.1, fx: { rune: 1, dust: 0.8, extra: flames(1.5, 21) } });
/** The throw: slung flat round their right side and let go at the full stretch of their arm, all of them flung out after it over their front foot, the left arm thrown back to balance. */
const Q_THROW = pose(S, { x: 16, y: 13, lean: 22, twist: -46, head: -12, look: 30, footF: [37, 0, 8], footB: [-22, -4, 7], handF: [19, 1, -5], weapon: 68, roll: 0, yaw: -46, big: 1.46, handB: [-15, 1, 18], face: 'shout', wind: 1.3, flare: 0.5, lift: 0.4, phase: 0.3, fx: { rune: 1, dust: 1.2 } });

const crescentClip: ChibiPose[] = [
  fromReady(Q_COIL, 0.85, { big: 1.24 }),
  // The release, on the first frame after the wind-up as the game's crescent leaves: a wide, flat
  // sling of fire from far behind them to far ahead, a white-hot star at the blade's tip and the
  // crescent breaking off the end of it, standing taller than they do.
  plus(withFx(Q_THROW, { impact: 2 }), both(flames(1, 22), sling(172, -46, 104, 0, 21), crescent(16, 0, 1))),
  // Follow-through: carried round past their left shoulder, the sling burning out behind the crescent as
  // it flies on and thins.
  plus(pose(Q_THROW, { x: 18, y: 12, lean: 26, twist: -62, head: -14, look: 42, footB: [-20, -10, 7], handF: [14, -2, -9], weapon: 62, yaw: -76, big: 1.34, wind: 1.4, lift: 0.7, phase: 0.45, fx: { rune: 0.9, dust: 0.6 } }), both(flames(0.9, 23), sling(150, -56, 106, 0.68, 22), crescent(36, 0.25, 2))),
  // The crescent is gone (the game's flies on): only embers and the afterglow on the blade.
  plus(pose(Q_THROW, { x: 17, y: 12, lean: 24, twist: -56, head: -12, look: 38, footB: [-19, -6, 7], handF: [14, 1, -7], weapon: 72, yaw: -66, big: 1.2, wind: 1, lift: 0.7, phase: 0.6, face: 'smirk', fx: { rune: 0.7 } }), both(flames(0.8, 24), embers(1, 24, [74, 40, 0], 70, 28))),
  plus(pose(Q_THROW, { x: 10, y: 10, lean: 18, twist: -20, head: -6, look: 14, footF: [27, 0, 7], footB: [-15, 0, 6.4], handF: [12, 11, 4], weapon: 128, yaw: -20, big: 1.08, handB: [-3, 7, 13], wind: 0.6, flare: 0.1, lift: 0.45, phase: 0.75, face: 'smirk', fx: { rune: 0.55 } }), both(flames(0.6, 25), embers(0.7, 25, [84, 50, 0], 60, 14))),
  settle(pose(Q_THROW, { handB: [2, 9, 9], footB: [-13, 0, 6], weapon: -164, yaw: -20 }), 0.6, { big: 1, flare: 0, wind: 0.32, lift: 0.2, phase: 0.85, face: 'smirk', fx: { rune: 0.4, extra: flames(0.5, 26) } }),
  settle(pose(Q_THROW, { handB: [6, 9, 6], footB: [-13, 0, 6], weapon: -142, yaw: -24 }), 0.9, { big: 1, flare: 0, wind: 0.27, lift: 0.05, phase: 1, fx: { rune: 0.4, extra: flames(0.5, 27) } }),
];

// ── Flashfire ────────────────────────────────────────────────────────────────────────────────

/** The dash: laid out flat along the floor in one long bound, the front leg reaching, the back one trailing at full stretch, the blade streaming out behind them over it. */
const DASH: ChibiPose = pose(S, { x: 12, y: 14, lean: 64, twist: 10, head: -38, look: -6, footF: [38, -6, 5.5], footB: [-29, -8, 7], handF: [-15, 5, 12], weapon: -76, roll: 0, yaw: -28, big: 1.3, handB: [-13, 7, 13], face: 'shout', wind: 1.4, lift: 0.05 });

/** The rush round them (`k` how long the streak behind them has drawn out): the comet they are the head of, the blade ablaze, speed lines. */
const rush = (k: number, seed: number): ChibiPose['fx'] => ({ speed: 1.2, rune: 1, extra: both(comet(k, 0, seed), flames(1, seed)) });

const flashfire: ChibiPose[] = [
  // Coiled right down over the back foot like a sprinter, the blade far back behind them, flames at their feet.
  fromReady(pose(S, { x: -9, y: 16, lean: 48, twist: 26, head: -22, look: -12, footF: [9, 0, 5.8], footB: [-25, 0, 5.6], handF: [-14, 9, 12], weapon: -104, roll: 0, yaw: -30, big: 1.15, handB: [11, 15, 5], face: 'grit', wind: 0.2, fx: { dust: 1, rune: 1, extra: both(flames(1.2, 31), embers(1, 31, [0, 6, 0], 40, 20)) } }), 0.8, { big: 1.12 }),
  // Launch: driven off the back leg.
  pose(DASH, { x: 9, y: 14, footF: [31, -9, 5.5], footB: [-23, 0, 7], phase: 0.1, fx: { ...rush(0.45, 32), dust: 0.6 } }),
  // The dash: one long, low bound, the streak drawn out to its full length behind them.
  pose(DASH, { phase: 0.3, fx: rush(1, 33) }),
  pose(DASH, { x: 13, y: 14.5, lean: 66, head: -40, footF: [40, -5, 5.5], footB: [-30, -7, 7], phase: 0.5, fx: rush(1, 34) }),
  pose(DASH, { y: 14, lean: 60, head: -36, footF: [39, -2, 5.5], footB: [-28, -8, 7], phase: 0.7, fx: rush(0.95, 35) }),
  // The skid: the lead leg thrust far out, heel dug in, body thrown back, embers sprayed ahead.
  pose(S, { x: 13, y: 16, lean: -16, twist: 18, head: 2, look: -8, footF: [36, 0, 6], footB: [-2, 0, 5.6], handF: [-9, 10, 13], weapon: -100, roll: 0, yaw: -32, big: 1.14, handB: [12, 3, 7], face: 'grit', wind: -0.2, lift: 0.5, sway: 0.5, phase: 0.85, fx: { dust: 1.6, rune: 0.9, extra: both(comet(0.95, 0.62, 36), trailFire(0.6, 112, 36), embers(1.4, 36, [48, 8, 0], 46, 30), flames(0.8, 36)) } }),
  pose(S, { x: 10, y: 11, lean: 5, twist: 14, head: 2, footF: [26, 0, 6], footB: [-7, 0, 5.6], handF: [-5, 14, 12], weapon: -114, roll: 0, yaw: -26, big: 1.05, handB: [9, 8, 4], face: 'smirk', wind: 0.15, lift: 0.2, phase: 1, fx: { dust: 0.7, rune: 0.6, extra: both(trailFire(0.3, 112, 37), embers(0.8, 37, [46, 8, 0], 40, 16)) } }),
  settle(pose(S, { x: 4, y: 6 }), 0.85, { phase: 1.1, fx: { rune: 0.4, extra: flames(0.5, 38) } }),
];

// ── Kindle ───────────────────────────────────────────────────────────────────────────────────

/** The blade drawn level across them, hilt back by their right hip, feet planted wide: the left hand (on the blade, `grip2` along it) draws out along the steel and lights it. */
const DRAWN: ChibiPose = pose(S, { x: -4, y: 12, lean: 10, twist: 8, head: 4, look: -6, footF: [18, 0, 9], footB: [-20, 0, 8.5], handF: [5, 13, 11], weapon: 82, roll: 0, yaw: -50, big: 1.28, handB: undefined, elbowF: [-0.7, 0.1, 1], face: 'grit', wind: 0.15, lift: 0.1 });
/** The torch: thrust up and out before them at the full stretch of their arm, clear of their face and hair from every side, burning from guard to point, chest thrown out, feet wide, the left fist flung down and back. */
const ALOFT: ChibiPose = pose(S, { x: 2, y: 3, lean: -13, twist: -42, head: -8, look: 22, footF: [18, 0, 9], footB: [-16, 0, 8.5], handF: [21, -7, 12], weapon: 26, roll: 16, yaw: 0, big: 1.45, handB: [-8, 13, 17], elbowB: [-0.8, -0.3, 1], face: 'shout', wind: 0.5, lift: 0.35 });

/** The lighting: the left hand `at` along the blade, all of it below the hand burning. */
const lighting = (at: number, k: number, seed: number, over: Partial<ChibiPose>): ChibiPose => pose(DRAWN, { grip2: at, ...over, fx: { rune: 0.3 + 0.7 * k, extra: torch(0.9 + 0.35 * k, at, seed) } });

const kindleClip: ChibiPose[] = [
  // The blade swung up out of the stance across them, the left palm laid to it by the guard.
  pose(DRAWN, { y: 14, lean: 17, big: 1.18, grip2: 9, fx: { rune: 0.5, dust: 0.3, extra: embers(0.8, 51, undefined, 26, 8) } }),
  // Drawn along it from hilt to point, the fire following the hand, their body opening up behind it.
  lighting(15, 0.2, 52, { twist: 12, phase: 0.1 }),
  lighting(27, 0.5, 53, { y: 10, lean: 3, twist: 20, look: -14, handF: [4, 13, 14], phase: 0.2, lift: 0.25 }),
  lighting(39, 0.85, 54, { y: 8, lean: -6, twist: 28, head: 0, look: -20, handF: [2, 12, 16], big: 1.32, phase: 0.3, lift: 0.4, face: 'smirk' }),
  // Off the point: the whole blade alight, flung up.
  pose(DRAWN, { y: 7, lean: -5, twist: 4, head: -2, handF: [10, 4, 15], weapon: 52, roll: 16, yaw: -4, big: 1.38, handB: [10, 3, 18], elbowF: undefined, face: 'shout', phase: 0.4, wind: 0.3, lift: 0.3, fx: { rune: 1, aura: 0.4, extra: torch(1.1, 45, 55) } }),
  // The flare: a torch held high.
  pose(ALOFT, { phase: 0.5, fx: { rune: 1, aura: 0.8, dust: 0.6, extra: both(torchFlare(1, 0, 56), torch(1.25, 45, 56)) } }),
  pose(ALOFT, { y: 3.5, head: -9, phase: 0.6, wind: 0.6, lift: 0.4, big: 1.4, fx: { rune: 1, aura: 0.7, extra: both(torchFlare(0.78, 9, 57), torch(1.3, 45, 57)) } }),
  pose(ALOFT, { y: 4, head: -7, phase: 0.7, wind: 0.45, lift: 0.3, big: 1.32, face: 'smirk', fx: { rune: 1, aura: 0.5, extra: both(torchFlare(0.4, 18, 58), torch(1.2, 45, 58)) } }),
  // Brought down into the stance, still burning.
  pose(ALOFT, { y: 5, lean: 3, twist: 2, head: -4, footF: [15, 0, 8], footB: [-14, 0, 7], handF: [13, 5, 13], weapon: 66, roll: 6, yaw: 10, big: 1.15, handB: [2, 12, 12], phase: 0.8, wind: 0.2, lift: 0.2, look: 0, face: 'smirk', fx: { rune: 0.9, aura: 0.2, extra: torch(1, 45, 59) } }),
  settle(pose(ALOFT, { weapon: -172, roll: 0, yaw: -20, handB: [4, 11, 8] }), 0.6, { big: 1.04, phase: 0.9, lift: 0.2, face: 'smirk', fx: { rune: 0.8, extra: torch(0.7, 45, 60) } }),
  settle(pose(ALOFT, { weapon: -150, roll: 0, yaw: -24, handB: [6, 10, 6] }), 0.9, { big: 1, phase: 1, fx: { rune: 0.7, extra: flames(1, 61) } }),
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
export const SKILL_MOVES = { special: inferno, q: crescentClip, e: flashfire, r: kindleClip, ult: firebeast, cast };


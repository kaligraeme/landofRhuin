/**
 * The Flame Warden's skills, in the chibi pose format (rig.ts, ChibiPose), his fire painted by
 * fire.ts through `fx.extra`. Wind-up frames come first; none of his skills has a server wind-up,
 * so they take 0.06 s each and the rest share the clip's seconds. A weapon skill's clip is named
 * after its hotbar slot (`special` the right mouse button).
 *
 *   special  10  (2 wind-up) Inferno Burst, the killing blow: the blade held up and the fire all
 *                round sucked in to it, then drawn right back over his shoulder with all of it
 *                glaring in its point; then his whole weight driven forward and down behind the
 *                blade, and a great round ball of fire bursting ahead of him, a pale violet shock
 *                ring flying out round it, that burns out into smoke
 *   q         7  (1 wind-up) Blazing Crescent: coiled right down with his back half turned and the
 *                blade blazing far behind him, then a great wide rising slash that throws his whole
 *                body up after it, a white-hot star at the blade's tip and a crescent of flame taller
 *                than he is flung off its edge on the first frame after the wind-up; it thins a frame
 *                later and is gone, leaving embers and the blade's afterglow, as the game's own
 *                crescent flies on
 *   e         8  (1 wind-up) Flashfire: a sprinter's crouch, then one long, low bound in place, laid
 *                out flat with the blade trailing, the head of a comet of fire that streams out far
 *                behind him along the floor, then a skid to a stop in a spray of embers
 *   r        11  (1 wind-up) Kindle: the blade held level across him and the left hand drawn out along
 *                it from guard to point, the steel bursting into flame behind the hand; then the whole
 *                blade flung up burning, a torch held high with a flare of gold rays at its point, and
 *                brought down into the stance still alight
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
import { both, comet, crescent, embers, fireball, flames, flare, indraw, pillar, torch, torchFlare, trailFire } from './fire.js';
import { fromReady, plus, READY, settle, smear } from './moves-core.js';

const S = READY;

/** A pose with more effects of the engine's on top of its own (its `extra` painters kept). */
const withFx = (p: ChibiPose, fx: NonNullable<ChibiPose['fx']>): ChibiPose => ({ ...p, fx: { ...p.fx, ...fx } });

// ── Inferno Burst ────────────────────────────────────────────────────────────────────────────

/** Where the blast goes off: ahead of him at the height of his knees, round the point he has driven down into it. */
const BURST: [number, number, number] = [98, 31, 0];

/** The gather: reared back, the blade held up before his shoulder, the fire round him rushing in to it. */
const GATHER: ChibiPose = pose(S, { x: -7, y: 6, lean: -12, twist: 38, head: 4, look: -30, footF: [12, 0, 6], footB: [-17, 0, 5.6], handF: [-8, -9, 13], weapon: -16, roll: 14, yaw: 0, big: 1.14, handB: [14, 6, 3], face: 'grit', wind: 0.1, lift: 0.35, phase: 0.1 });
/** Drawn right back over his shoulder, the point brought down to bear, all the fire in it. */
const LEVELLED: ChibiPose = pose(S, { x: -12, y: 10, lean: -16, twist: 52, head: 6, look: -36, footF: [11, 0, 6], footB: [-23, 0, 5.8], handF: [-13, 3, 14], weapon: 88, roll: 0, yaw: -8, big: 1.2, handB: [15, 4, 0], face: 'grit', wind: -0.3, lift: 0.5, phase: 0.2 });
/** The drive: all his weight thrown forward and down behind the point, in his deepest lunge, the left arm flung up behind him. */
const DRIVE: ChibiPose = pose(S, { x: 12, y: 16, lean: 38, twist: -40, head: -12, look: 16, footF: [35, 0, 6], footB: [-17, 0, 6], handF: [20, 12, 1], weapon: 108, roll: 0, yaw: -4, big: 1.38, handB: [-16, -1, 13], face: 'shout', wind: 1.1, phase: 0.3 });

const inferno: ChibiPose[] = [
  // The fire sucked in: far out first, then all of it closing on the point as it comes down to bear.
  fromReady(GATHER, 0.85, { weapon: -26, big: 1.12, fx: { rune: 1, extra: both(flames(1.2, 41), indraw(0.15, 41)) } }),
  pose(LEVELLED, { fx: { rune: 1, aura: 0.5, dust: 0.5, extra: both(flames(1.4, 42), indraw(0.95, 42, 40)) } }),
  // The killing blow: the drive, and the blast bursting off the point.
  pose(DRIVE, { fx: { rune: 1, dust: 0.9, speed: 1, extra: fireball(BURST, 0.62, 0, 46, 0.06, 1) } }),
  pose(DRIVE, { x: 13, y: 16.5, wind: 0.5, lift: 0.5, phase: 0.42, fx: { rune: 1, dust: 0.7, extra: fireball(BURST, 1, 0, 46, 0.26, 2) } }),
  // The blast blows back over him: hair and coat thrown up behind, the heels dug in.
  pose(DRIVE, { x: 11, y: 15, lean: 33, head: -10, big: 1.3, wind: 1.35, lift: 0.7, phase: 0.55, fx: { rune: 1, dust: 0.6, extra: fireball(BURST, 1.04, 0.1, 46, 0.48, 3) } }),
  pose(DRIVE, { x: 10, y: 14, lean: 29, twist: -34, head: -8, handB: [-13, 3, 13], big: 1.2, wind: 1.1, lift: 0.75, phase: 0.66, face: 'grit', fx: { rune: 0.8, extra: both(flames(0.6, 45), fireball(BURST, 1.02, 0.38, 46, 0.7, 4)) } }),
  pose(DRIVE, { x: 9, y: 12.5, lean: 26, twist: -26, head: -6, footF: [34, 0, 6], handF: [18, 12, 3], handB: [-9, 6, 12], weapon: 112, big: 1.12, wind: 0.75, lift: 0.6, phase: 0.76, face: 'smirk', fx: { rune: 0.6, extra: both(flames(0.6, 46), fireball(BURST, 1, 0.68, 46, 0.9, 5)) } }),
  pose(DRIVE, { x: 8, y: 10, lean: 22, twist: -12, head: -4, footF: [27, 0, 5.8], handF: [12, 14, 6], handB: [0, 9, 9], weapon: 134, big: 1.05, wind: 0.45, lift: 0.4, phase: 0.86, face: 'smirk', fx: { rune: 0.5, extra: both(flames(0.5, 47), fireball(BURST, 0.9, 0.95, 46, 2, 6)) } }),
  settle(pose(DRIVE, { handB: [4, 10, 7], weapon: -166, yaw: -20 }), 0.6, { big: 1, wind: 0.33, lift: 0.2, phase: 0.95, face: 'smirk', fx: { rune: 0.4, extra: flames(0.5, 48) } }),
  settle(pose(DRIVE, { handB: [6, 10, 6], weapon: -146, yaw: -24 }), 0.9, { big: 1, wind: 0.27, lift: 0.05, phase: 1.05, fx: { rune: 0.4, extra: flames(0.5, 49) } }),
];

// ── Blazing Crescent ─────────────────────────────────────────────────────────────────────────

/** Coiled to throw it: right down on his back foot, his back half turned, the blade as far behind him as it goes and ablaze. */
const Q_COIL = pose(S, { x: -11, y: 15, lean: 32, twist: 60, head: 2, look: -28, footF: [13, 0, 5.8], footB: [-24, 0, 5.8], handF: [-16, 10, 13], weapon: -104, roll: -4, yaw: -38, big: 1.22, handB: [15, 3, -2], face: 'grit', wind: 0.4, lift: 0.3, sway: 0.5, phase: 0.1, fx: { rune: 1, dust: 0.6, extra: flames(1.5, 21) } });
/** The throw: the blade flung round through his front and up, his whole body thrown after it off his front foot, the back one leaving the floor. */
const Q_THROW = pose(S, { x: 14, y: 6, lean: -12, twist: -44, head: 3, look: 20, footF: [30, 0, 6], footB: [-13, -6, 5.4], handF: [20, 0, 6], weapon: -326, roll: 24, yaw: 0, big: 1.42, handB: [-14, 7, 15], face: 'shout', wind: 1.3, flare: 0.4, lift: 0.4, phase: 0.3, fx: { rune: 1, dust: 1.4 } });

const crescentClip: ChibiPose[] = [
  fromReady(Q_COIL, 0.8, { big: 1.18 }),
  // The release, on the first frame after the wind-up as the game's crescent leaves: a great rising
  // slash, a white-hot star at the blade's tip and the crescent born off its edge.
  plus(withFx(smear(Q_COIL, Q_THROW, { reach: 83, width: 0.42, cool: 0.1 }, 21), { impact: 2 }), both(flames(1, 22), crescent(14, 0, 1))),
  // Follow-through: the swoosh burning out, the crescent a moment further on and thinning.
  plus(smear(Q_COIL, pose(Q_THROW, { x: 15, y: 4, lean: -18, twist: -54, footB: [-14, -9, 5.4], handF: [19, -3, 7], weapon: -334, roll: 24, big: 1.28, wind: 1.4, lift: 0.7, phase: 0.45, fx: { rune: 0.9, dust: 0.6 } }), { reach: 86, width: 0.42, cool: 0.68 }, 22), both(flames(0.9, 23), crescent(34, 0.3, 2))),
  // The crescent is gone (the game's flies on): only embers and the afterglow on the blade.
  plus(pose(Q_THROW, { x: 12, y: 5, lean: -8, twist: -40, footF: [28, 0, 5.8], footB: [-11, -2, 5.4], handF: [17, 0, 8], weapon: 36, roll: 22, big: 1.15, wind: 0.9, lift: 0.7, phase: 0.6, face: 'smirk', fx: { rune: 0.7 } }), both(flames(0.8, 24), embers(1, 24, [74, 48, 0], 64, 26))),
  plus(pose(Q_THROW, { x: 8, y: 6, lean: 5, twist: -16, footF: [22, 0, 5.8], footB: [-10, 0, 5.4], handF: [11, 5, 10], weapon: 66, roll: 8, big: 1.06, wind: 0.5, flare: 0, lift: 0.45, phase: 0.75, face: 'smirk', fx: { rune: 0.55 } }), both(flames(0.6, 25), embers(0.7, 25, [84, 54, 0], 56, 14))),
  settle(pose(Q_THROW, { footB: [-10, 0, 5.4], weapon: -160, roll: 0, yaw: -20 }), 0.6, { big: 1, flare: 0, wind: 0.32, lift: 0.2, phase: 0.85, face: 'smirk', fx: { rune: 0.4, extra: flames(0.5, 26) } }),
  settle(pose(Q_THROW, { footB: [-10, 0, 5.4], weapon: -140, roll: 0, yaw: -24 }), 0.9, { big: 1, flare: 0, wind: 0.27, lift: 0.05, phase: 1, fx: { rune: 0.4, extra: flames(0.5, 27) } }),
];

// ── Flashfire ────────────────────────────────────────────────────────────────────────────────

/** The dash: laid out flat along the floor in one long bound, the front leg reaching, the back one trailing, the blade drawn out level far behind him. */
const DASH: ChibiPose = pose(S, { x: 12, y: 12, lean: 60, twist: 10, head: -34, look: -6, footF: [36, -7, 5], footB: [-26, -9, 5], handF: [-15, 8, 11], weapon: -94, roll: 0, yaw: -26, big: 1.25, handB: [-13, 7, 11], face: 'shout', wind: 1.4, lift: 0.05 });

/** The rush round him (`k` how long the streak behind him has drawn out): the comet he is the head of, the blade ablaze, speed lines. */
const rush = (k: number, seed: number): ChibiPose['fx'] => ({ speed: 1.2, rune: 1, extra: both(comet(k, 0, seed), flames(1, seed)) });

const flashfire: ChibiPose[] = [
  // Coiled right down over the back foot like a sprinter, the blade far back behind him, flames at his feet.
  fromReady(pose(S, { x: -9, y: 16, lean: 48, twist: 26, head: -22, look: -12, footF: [9, 0, 5.8], footB: [-25, 0, 5.6], handF: [-14, 9, 12], weapon: -104, roll: 0, yaw: -30, big: 1.15, handB: [11, 15, 5], face: 'grit', wind: 0.2, fx: { dust: 1, rune: 1, extra: both(flames(1.2, 31), embers(1, 31, [0, 6, 0], 40, 20)) } }), 0.8, { big: 1.12 }),
  // Launch: driven off the back leg.
  pose(DASH, { x: 9, y: 12, footF: [30, -10, 5], footB: [-20, 0, 5], phase: 0.1, fx: { ...rush(0.45, 32), dust: 0.6 } }),
  // The dash: one long, low bound, the streak drawn out to its full length behind him.
  pose(DASH, { phase: 0.3, fx: rush(1, 33) }),
  pose(DASH, { x: 13, y: 12.5, lean: 62, footF: [38, -6, 5], footB: [-27, -8, 5], phase: 0.5, fx: rush(1, 34) }),
  pose(DASH, { y: 12, lean: 57, footF: [37, -3, 5], footB: [-25, -8, 5], phase: 0.7, fx: rush(0.95, 35) }),
  // The skid: the lead leg thrust far out, heel dug in, body thrown back, embers sprayed ahead.
  pose(S, { x: 13, y: 16, lean: -16, twist: 18, head: 2, look: -8, footF: [36, 0, 6], footB: [-2, 0, 5.6], handF: [-9, 10, 13], weapon: -100, roll: 0, yaw: -32, big: 1.14, handB: [12, 3, 7], face: 'grit', wind: -0.2, lift: 0.5, sway: 0.5, phase: 0.85, fx: { dust: 1.6, rune: 0.9, extra: both(comet(0.95, 0.62, 36), trailFire(0.6, 112, 36), embers(1.4, 36, [48, 8, 0], 46, 30), flames(0.8, 36)) } }),
  pose(S, { x: 10, y: 11, lean: 5, twist: 14, head: 2, footF: [26, 0, 6], footB: [-7, 0, 5.6], handF: [-5, 14, 12], weapon: -114, roll: 0, yaw: -26, big: 1.05, handB: [9, 8, 4], face: 'smirk', wind: 0.15, lift: 0.2, phase: 1, fx: { dust: 0.7, rune: 0.6, extra: both(trailFire(0.3, 112, 37), embers(0.8, 37, [46, 8, 0], 40, 16)) } }),
  settle(pose(S, { x: 4, y: 6 }), 0.85, { phase: 1.1, fx: { rune: 0.4, extra: flames(0.5, 38) } }),
];

// ── Kindle ───────────────────────────────────────────────────────────────────────────────────

/** The blade drawn level across his chest, hilt back by his right shoulder: the left hand (on the blade, `grip2` along it) draws out along the steel and lights it. */
const DRAWN: ChibiPose = pose(S, { x: -2, y: 10, lean: 12, twist: 0, head: 4, look: -2, footF: [15, 0, 7.5], footB: [-15, 0, 7], handF: [9, 14, 10], weapon: 80, roll: 0, yaw: -70, big: 1.15, handB: undefined, elbowF: [-0.7, 0.1, 1], face: 'grit', wind: 0.1, lift: 0.1 });
/** The torch: thrust up high before him, burning from guard to point, chest out, the left fist clenched. */
const ALOFT: ChibiPose = pose(S, { x: 3, y: 2, lean: -9, twist: -14, head: -8, look: 10, footF: [13, 0, 7], footB: [-11, 0, 6.5], handF: [-5, -9, 14], weapon: 6, roll: 16, yaw: 0, big: 1.3, handB: [-6, 15, 13], elbowB: [-0.8, -0.3, 1], face: 'shout', wind: 0.2, lift: 0.9 });

/** The lighting: the left hand `at` along the blade, all of it below the hand burning. */
const lighting = (at: number, k: number, seed: number, over: Partial<ChibiPose>): ChibiPose => pose(DRAWN, { grip2: at, ...over, fx: { rune: 0.3 + 0.7 * k, extra: torch(0.95 + 0.3 * k, at, seed) } });

const kindleClip: ChibiPose[] = [
  // The blade swung up out of the stance across his chest, the left palm laid to it by the guard.
  pose(DRAWN, { y: 11, lean: 16, grip2: 9, fx: { rune: 0.5, extra: embers(0.8, 51, undefined, 26, 8) } }),
  // Drawn along it from hilt to point, the fire following the hand.
  lighting(15, 0.2, 52, { twist: 4, phase: 0.1 }),
  lighting(27, 0.5, 53, { y: 8, lean: 4, twist: 12, look: -8, handF: [8, 14, 14], phase: 0.2, lift: 0.2 }),
  lighting(39, 0.85, 54, { y: 5.5, lean: -5, twist: 20, head: 0, look: -14, handF: [6, 13, 17], phase: 0.3, lift: 0.35, face: 'smirk' }),
  // Off the point: the whole blade alight, flung up.
  pose(DRAWN, { y: 5, lean: -4, twist: 6, head: -2, handF: [9, 9, 16], weapon: 56, roll: 18, yaw: -4, big: 1.25, handB: [9, 4, 17], elbowF: undefined, face: 'shout', phase: 0.4, lift: 0.6, fx: { rune: 1, aura: 0.4, extra: torch(1.1, 45, 55) } }),
  // The flare: a torch held high.
  pose(ALOFT, { phase: 0.5, fx: { rune: 1, aura: 0.8, extra: both(torchFlare(1, 0, 56), torch(1.25, 45, 56)) } }),
  pose(ALOFT, { y: 2.5, head: -9, phase: 0.6, lift: 1, big: 1.25, fx: { rune: 1, aura: 0.7, extra: both(torchFlare(0.75, 9, 57), torch(1.3, 45, 57)) } }),
  pose(ALOFT, { y: 3, head: -7, phase: 0.7, lift: 0.8, big: 1.2, face: 'smirk', fx: { rune: 1, aura: 0.5, extra: both(torchFlare(0.35, 18, 58), torch(1.2, 45, 58)) } }),
  // Brought down into the stance, still burning.
  pose(ALOFT, { y: 4, lean: 3, twist: 2, head: -4, handF: [12, 6, 13], weapon: 58, roll: 6, yaw: 16, big: 1.1, handB: [3, 12, 9], phase: 0.8, lift: 0.5, face: 'smirk', fx: { rune: 0.9, aura: 0.2, extra: torch(1, 45, 59) } }),
  settle(pose(ALOFT, { weapon: -172, roll: 0, yaw: -20 }), 0.6, { big: 1.02, phase: 0.9, lift: 0.2, face: 'smirk', fx: { rune: 0.8, extra: torch(0.6, 45, 60) } }),
  settle(pose(ALOFT, { weapon: -150, roll: 0, yaw: -24 }), 0.9, { big: 1, phase: 1, fx: { rune: 0.7, extra: flames(1, 61) } }),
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


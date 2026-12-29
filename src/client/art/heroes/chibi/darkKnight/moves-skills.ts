/**
 * The Dark Knight's skills, in the chibi pose format (rig.ts, ChibiPose), with effects of their own
 * (effects.ts: black fire, a colossal crescent, the floor breaking open) painted through
 * `fx.extra`. Wind-up frames come first: those the server times (Parry's hold, Gravebreaker's time
 * in the air) are stretched evenly over it and the rest take the clip's seconds; with no server
 * wind-up they take 0.06 s each and the rest share what is left. A weapon skill's clip is named
 * after its hotbar slot (`special` Parry, `q` Gravebreaker, `e` Dread Leap, `r` Deathless, `ult`
 * Ruination).
 *
 *   cast        8  (2 wind-up) role skills (Challenge's roar, Rallying Bulwark): sink and gather,
 *                  then the blade thrown up high out to his right (clear of his face in every
 *                  view), the off fist flung out, a roar rolling off him, an aura burst across a
 *                  rune circle
 *   special    17  (10 wind-up, 3 s) Parry: the guard snaps up, the blade across him like a shield,
 *                  with a flash and force ringing off it; then he holds, breathing, while force is
 *                  drawn in from all around and swallowed by the blade, which fills with light from
 *                  the guard to the tip as the floor cracks under him; the ninth frame lifts it and
 *                  the tenth is coiled with it right back over his shoulder. Then the slash, the
 *                  biggest of all his arcs: a colossal black-hearted crescent over the shoulder and
 *                  down, the floor bursting open in a half circle before him
 *   q          13  (5 wind-up, 0.6 s) Gravebreaker: springs off, rises, hangs with the blade turned
 *                  point down in both hands, tips over and plunges in a comet of black fire (the
 *                  game itself lifts him high; here he only hangs clear of the ground); then lands
 *                  on a knee, the blade driven in to the hilt, and rows of black shards are thrown
 *                  up in rings all round him, as far out as the blow reaches
 *   e           9  (1 wind-up) Dread Leap: coiled right down, then flat out low over the floor, the
 *                  blade dragged behind in a long wake of black fire, swung up over his head and
 *                  chopped down as he lands, a tall crescent and the floor torn up ahead of him
 *   r          10  (2 wind-up) Deathless: he sinks as the dark is dragged in to him, then throws
 *                  the blade up with a roar and it bursts out: slivers of light all round him, the
 *                  floor cracking, and a great mantle of black fire standing up behind him, which
 *                  sinks to a low burning at his feet as he comes back to his guard
 *   ult        16  (2 wind-up) Ruination: a mist of blood, a leap about 40 px high with the blade
 *                  blazing, then four blows as he falls, each a greater crescent than the last and
 *                  each bursting the ground ahead, the last a slam that throws up a crown of
 *                  shards; the blows land on frames 4, 7 and 10 and the ground slam on 13 (they
 *                  show from 0.33, 0.66, 0.98 and 1.30 s; the server lands them at 0.4, 0.7, 1.0
 *                  and 1.3 s)
 *
 * The poses build on GUARD_STANCE (the blade forward on his right); each clip's last frames ease
 * into the battle loop's stance with moves-core's `settle`, so the blade is already where the loop
 * holds it when it takes over. Raised sword hands go out beside his head and the blade is cocked
 * tip up behind him, never hanging down his back with the pommel at his face.
 */
import type { RGB, Vec } from '../../paint.js';
import { starburst } from '../fx.js';
import { blackFire, comet, crown, type Extra, gather, moon, onBlade, outburst, ringing, sheathe, strain, type Tongue, upheaval } from './effects.js';
import { both, quake, turnPoint } from './moves-combo.js';
import { fromReady, GUARD_STANCE, settle } from './moves-core.js';
import { add3, at3, type ChibiPose, clamp, type FxContext, lerp, mix, type P2, pose, rad, rotate, SIDE_LOOK, type V3 } from '../rig.js';

const S = GUARD_STANCE;

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

/**
 * A roar: arcs of crimson force rolling off his face, `k` from 0 (just let out) to 1 (spread out).
 * Side on they open ahead of his face; toward or away from the viewer they crown his head.
 */
const roar =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const head = cam.view === 'side' ? rotate(rig.head, 0, 0, SIDE_LOOK) : rig.head;
    const fwd = cam.vec(head.f);
    // How side on the face is: 0 facing the viewer or away, 1 in profile.
    const prof = clamp(Math.abs(fwd[0]) / 0.75, 0, 1);
    const centre = x.proj(at3(head, 3 * prof, -2, 0));
    const mid = lerp(-90, fwd[0] >= 0 ? -8 : -172, prof);
    const half = lerp(112, 48, prof);
    for (let i = 0; i < 3; i++) {
      const R = 19 + i * 7 + k * 13;
      const fade = (1 - k * 0.5) * (1 - i * 0.24);
      const n = Math.ceil(R * rad(half) * 2.2);
      for (let s = 0; s <= n; s++) {
        const t = s / n;
        const th = rad(mid - half + 2 * half * t);
        const env = Math.pow(Math.sin(Math.PI * t), 0.7);
        const ring: [number, RGB, number][] = [
          [0, aura.hot, 0.95],
          [1, aura.core, 0.85],
          [2, aura.edge, 0.4],
        ];
        for (const [dr, col, al] of ring) c.glow(centre[0] + Math.cos(th) * (R + dr), centre[1] + Math.sin(th) * (R + dr) * 0.88, col, al * fade * env);
      }
    }
  };

/**
 * The blade blazes (strength k): a crimson halo around it (under the figure, so it shows only
 * round its edges) and tongues of flame licking up off it, white at their roots.
 */
const flames =
  (k: number, seed = 0): Extra =>
  (x) => {
    const { c, rig, aura, hash } = x;
    const w = rig.weapon;
    for (let i = 0; i <= 18; i++) {
      const p = x.proj(add3(w.o, w.u, 10 + i * 3));
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx * dx + dy * dy <= 9) c.glow(p[0] + dx, p[1] + dy, dx * dx + dy * dy <= 3 ? aura.core : aura.edge, 0.3 * k, true);
    }
    for (let i = 0; i < 14; i++) {
      const p = x.proj(add3(add3(w.o, w.u, 12 + i * 3.7 + hash(i, 90 + seed) * 2), w.v, (hash(i, 91 + seed) - 0.5) * 4));
      const h = Math.round((2 + hash(i, 92 + seed) * 6) * k);
      const sway = hash(i, 93 + seed) < 0.5 ? -1 : 1;
      for (let t = 0; t <= h; t++) {
        const f = t / Math.max(1, h);
        const col = f < 0.25 ? aura.hot : f < 0.65 ? aura.core : aura.edge;
        c.glow(p[0] + (f > 0.6 ? sway : 0), p[1] - t, col, (0.95 - f * 0.5) * k);
      }
    }
  };

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/** Feet planted wide for the role skills. */
const PLANT = { footF: [11, 0, 8.5] as P2, footB: [-10, 0, 8] as P2 };

/** The roar: the blade high out to his right, the left fist thrust at the foe, head thrown back. */
const ROAR: ChibiPose = pose(S, {
  x: 0,
  y: 3,
  lean: -8,
  twist: -4,
  head: -12,
  look: 0,
  ...PLANT,
  handF: [-10, -9, 15],
  handB: [5, 3, 16],
  weapon: -6,
  roll: 18,
  yaw: 0,
  face: 'shout',
  lift: 0.8,
  wind: 0.35,
});

const cast: ChibiPose[] = [
  // Gather: sink into the planted stance, the blade swung down through the front of him and on
  // round to low behind his right hip.
  fromReady(pose(S, { y: 7, lean: 14, twist: 8, head: 6, ...PLANT, handF: [0, 15, 10], handB: [6, 10, 4], weapon: 252, roll: 8, yaw: -50, face: 'grit', wind: 0.2, fx: { aura: 0.3, circle: 0.3, rune: 0.4 } }), 0.55),
  pose(S, { y: 9, lean: 18, twist: 12, head: 9, ...PLANT, handF: [-2, 16, 10], handB: [5, 11, 4], weapon: -114, roll: 8, yaw: -50, face: 'grit', lift: 0.2, wind: 0.15, fx: { aura: 0.6, circle: 0.55, rune: 0.8 } }),
  // The blade thrown up high, the roar let loose: an aura burst across the circle.
  pose(ROAR, { y: 2, lean: -6, head: -10, phase: 0.1, fx: { smear: { from: -114, roll: 8, yaw: -50, width: 0.4, reach: 1.25 }, impact: 1.1, aura: 1, circle: 1, rune: 1, shock: 0.12, shockAt: [0, 0, 0], extra: roar(0) } }),
  pose(ROAR, { y: 3, lean: -9, head: -13, phase: 0.3, lift: 0.95, fx: { aura: 1, circle: 1, rune: 1, shock: 0.45, shockAt: [0, 0, 0], extra: roar(0.5) } }),
  pose(ROAR, { y: 3, lean: -8, head: -11, phase: 0.5, lift: 0.8, fx: { aura: 0.85, circle: 1, rune: 1, shock: 0.8, shockAt: [0, 0, 0], extra: roar(1) } }),
  // Settle back into the guard, the circle fading.
  pose(S, { y: 5, lean: 2, twist: -4, head: -2, ...PLANT, handF: [4, 6, 12], handB: [7, 10, 7], weapon: 58, roll: 28, face: 'stern', lift: 0.4, wind: 0.3, phase: 0.7, fx: { aura: 0.5, circle: 0.7, rune: 0.6 } }),
  settle(pose(S, { y: 5, lean: 10, twist: -10, footF: [11, 0, 6], footB: [-10, 0, 5.4], handF: [7, 7, 10], weapon: 44, roll: 26 }), 0.5, { weapon: 84, grip: -4, wind: 0.25, phase: 0.85, fx: { aura: 0.2, circle: 0.35 } }),
  settle(S, 0.95, { grip: -9, phase: 1, fx: { circle: 0.12 } }),
];

// ── Parry ────────────────────────────────────────────────────────────────────────────────────

/** The parry: low and wide behind the blade, held up across him like a shield, the left hand braced against its flat. */
const BRACE: ChibiPose = pose(S, { x: -3, y: 11, lean: 9, twist: 0, head: 7, look: 0, footF: [15, 0, 8], footB: [-14, 0, 7.5], handF: [10, 12, 5], handB: [15, -5, 11], weapon: 90, roll: 36, yaw: -72, big: 1.16, face: 'grit', wind: 0.3 });

/** The blow a parry ends in, coiled: the blade right back over his right shoulder, his weight on the back foot. */
const COIL: ChibiPose = pose(S, { x: -9, y: 13, lean: -14, twist: -46, head: 0, look: 16, footF: [15, 0, 7], footB: [-17, 0, 6.5], handF: [-12, -7, 15], weapon: -60, roll: 42, yaw: -14, big: 1.26, face: 'grit', wind: 0.2, lift: 0.5, sway: 0.4 });

/** The middle of the blade on the screen. */
const mid = (x: FxContext): Vec => onBlade(x, 0.5);

/**
 * The hold, `k` from 0 (just braced) to 1 (three seconds of blows taken): he breathes behind the
 * blade while light is drawn into it from all around, filling it from the guard to the tip, and
 * his fire climbs higher off it.
 */
const hold = (i: number): ChibiPose => {
  const k = i / 7;
  const breath = i % 2;
  return pose(BRACE, {
    y: 11 + breath * 1.1 + k * 1.2,
    lean: 9 + breath * 1.5,
    head: 7 - breath * 1.5,
    wind: 0.25 + 0.2 * breath + k * 0.25,
    lift: k * 0.6,
    phase: i * 0.27,
    face: k > 0.8 ? 'shout' : 'grit',
    fx: {
      rune: 0.3 + k * 0.7,
      aura: k < 0.3 ? undefined : k * 0.9,
      extra: (x) => {
        strain(x, k, i * 0.37);
        gather(x, mid(x), { n: 7 + Math.round(k * 4), reach: 76 + k * 24, run: i * 0.29, wide: 1.6 + k });
        sheathe(x, 0.25 + 0.75 * k, { fill: 0.12 + 0.88 * k, len: 38, seed: i });
      },
    },
  });
};

/** A flash where a blow lands at `at` (behind him, where he hides it). */
const struck =
  (at: V3, size: number, a = 1): Extra =>
  (x) => starburst(x.c, x.proj(at), size, x.aura.hot, x.aura.core, a, x.behind(at));

/** Where the great slash runs in each view: from behind his right shoulder, over his head, down before him. */
const SLASH = {
  side: { dx: 9, up: 50, rx: 168, ry: 142, from: -176, to: 40 },
  front: { dx: 0, up: 50, rx: 170, ry: 138, from: -158, to: 66 },
  back: { dx: 0, up: 54, rx: 170, ry: 140, from: -16, to: -204 },
} as const;

/** The great slash: `run` how far round it has got (1: right round), how wide, how strong and how far broken up. */
const slash =
  (run: number, thick: number, a = 1, shed = 0): Extra =>
  (x) => {
    const g = SLASH[x.cam.view];
    const o = x.proj([0, 0, 0]);
    moon(x, { at: [o[0] + g.dx, o[1] - g.up], rx: g.rx, ry: g.ry, from: g.from, to: lerp(g.from, g.to, run), thick, a, shed });
  };

const CLEAVE: ChibiPose = pose(S, { x: 14, y: 14, lean: 42, twist: 24, head: -10, look: -8, footF: [27, 0, 6.6], footB: [-19, 0, 6], handF: [18, 14, -3], weapon: 118, roll: 40, yaw: 0, big: 1.4, face: 'shout', wind: 1.3, lift: -0.1 });

const parry: ChibiPose[] = [
  // The guard snaps up: a hard glint runs off the steel and his heels dig in.
  pose(BRACE, { x: -1, y: 13, lean: 4, head: 9, wind: 0.8, lift: 0.3, phase: 0, face: 'shout', fx: { rune: 1, dust: 1, extra: (x) => ringing(x, mid(x)) } }),
  ...[0, 1, 2, 3, 4, 5, 6].map((i) => hold(i)),
  // All of it taken: the blade comes up over his shoulder...
  pose(mix(BRACE, COIL, 0.55), { y: 14, handB: undefined, handF: [0, 0, 14], weapon: -10, roll: 26, yaw: -30, face: 'shout', wind: 0.4, lift: 0.8, phase: 0.2, fx: { rune: 1, aura: 1, extra: (x) => { strain(x, 1, 0.3); gather(x, mid(x), { n: 12, reach: 104, run: 0.2, wide: 2.6 }); sheathe(x, 1.1, { fill: 1, len: 40, seed: 8 }); } } }),
  // ...and right back, the whole of him wound up behind it.
  pose(COIL, { phase: 0.5, fx: { rune: 1, aura: 1, dust: 0.8, extra: (x) => { strain(x, 1.15, 0.6); sheathe(x, 1.3, { fill: 1, len: 42, seed: 9 }); starburst(x.c, x.proj(x.tip), 1.5, x.aura.hot, x.aura.core, 1); } } }),
  // The slash: over the shoulder...
  pose(CLEAVE, { x: 5, y: 11, lean: 12, twist: -6, head: 0, footF: [22, -2, 6], footB: [-16, 0, 6], handF: [12, -2, 7], weapon: 60, roll: 32, yaw: -10, phase: 0.1, wind: 0.9, fx: { rune: 1, aura: 1, extra: both(slash(0.66, 66), (x) => sheathe(x, 1, { fill: 1, len: 30, dir: 200, seed: 10 })) } }),
  // ...and down through everything before him.
  pose(CLEAVE, { phase: 0.3, fx: { rune: 1, aura: 1, dust: 1, extra: both(slash(1, 92), (x) => sheathe(x, 1, { fill: 1 }), struck([112, 2, 4], 2.4), (x) => upheaval(x, { k: 0.24, radius: 180, height: 58, arc: [-90, 90], n: 24 })) } }),
  pose(CLEAVE, { x: 15, y: 15, lean: 45, twist: 28, weapon: 124, big: 1.34, phase: 0.45, lift: 0.3, fx: { rune: 1, aura: 0.9, dust: 1, extra: both(slash(1, 92, 1, 0.1), (x) => sheathe(x, 0.8, { fill: 0.7 }), (x) => upheaval(x, { k: 0.46, radius: 180, height: 58, arc: [-90, 90], n: 24 })) } }),
  pose(CLEAVE, { x: 15, y: 15, lean: 44, twist: 30, weapon: 130, big: 1.22, phase: 0.6, wind: 1, lift: 0.5, face: 'grit', fx: { rune: 0.8, aura: 0.6, dust: 0.6, extra: both(slash(1, 76, 0.85, 0.5), (x) => upheaval(x, { k: 0.68, radius: 180, height: 58, arc: [-90, 90], n: 24 })) } }),
  pose(CLEAVE, { x: 13, y: 13, lean: 36, twist: 20, weapon: 128, big: 1.1, phase: 0.75, wind: 0.6, lift: 0.5, face: 'grit', fx: { rune: 0.5, aura: 0.3, extra: both(slash(1, 66, 0.6, 0.85), (x) => upheaval(x, { k: 0.92, radius: 180, height: 58, arc: [-90, 90], n: 24, a: 0.7 })) } }),
  settle(CLEAVE, 0.55, { big: 1, wind: 0.35, lift: 0.3, phase: 0.85, face: 'stern', fx: { rune: 0.3 } }),
  settle(CLEAVE, 0.9, { big: 1, wind: 0.24, lift: 0.05, phase: 1, face: 'stern', fx: undefined }),
];

// ── Gravebreaker ─────────────────────────────────────────────────────────────────────────────

/** In the air, his knees drawn up and his coat thrown over them; the game itself lifts him high. */
const ALOFT: ChibiPose = pose(S, { x: 0, y: -12, lean: 6, twist: 0, head: 0, look: 0, footF: [10, -30, 5.5], footB: [-5, -22, 5.5], handF: [8, -7, 7], weapon: 180, roll: 0, yaw: 0, face: 'shout', wind: 0.2, lift: 1 });

/** Landed: down on a knee, the blade driven into the floor before him with both hands, his coat still in the air. */
const DRIVEN: ChibiPose = pose(S, { x: -2, y: 15, lean: 34, twist: 0, head: -8, look: 0, footF: [14, 0, 8.5], footB: [-14, 0, 7], kneel: 'B', handF: [16, 9, 4], weapon: 174, roll: 3, yaw: 0, big: 1.35, face: 'shout', wind: 0.3, lift: 1, flare: 0.6 });

/** The floor bursting open all round him, `k` of the way out to what the blow reaches. */
const burst = (k: number, a = 1): Extra => (x) => upheaval(x, { k, radius: 178, height: 66, n: 30, a });

const gravebreaker: ChibiPose[] = [
  // Springs off, the blade swinging up from behind him.
  pose(ALOFT, { x: 2, y: -7, lean: 16, twist: 20, head: -14, footF: [12, -19, 5.5], footB: [-9, -2, 5.5], handF: [-2, 13, 13], weapon: 222, roll: 0, yaw: -30, big: 1.08, wind: 0.6, lift: -0.6, phase: 0.1, fx: { rune: 0.8, aura: 0.7, dust: 1, extra: (x) => comet(x, [-1, 40, 0], 90, { len: 96, wide: 31, lead: 66, seed: 1 }) } }),
  // Rising, the blade up over his head.
  pose(ALOFT, { y: -14, lean: 2, head: -12, footF: [9, -26, 5.5], footB: [-7, -18, 5.5], handF: [-7, -9, 15], weapon: -14, roll: 16, big: 1.12, lift: -0.2, wind: 0.4, phase: 0.3, fx: { rune: 0.9, aura: 0.9, extra: both((x) => comet(x, [1, 48, 0], 90, { len: 104, wide: 31, lead: 68, seed: 2 }), (x) => sheathe(x, 0.7, { fill: 0.4, len: 26, dir: 90, seed: 2 })) } }),
  // Hanging at the top: the blade turned over in both hands, point down.
  pose(ALOFT, { y: -19, lean: -10, head: 5, footF: [12, -38, 6], footB: [-3, -30, 6], handF: [12, 0, 8], weapon: 177, big: 1, lift: 0.5, phase: 0.5, fx: { rune: 1, aura: 1, extra: both((x) => gather(x, onBlade(x, 0.5), { n: 9, reach: 74, run: 0.4, wide: 2.2 }), (x) => sheathe(x, 0.8, { fill: 1, len: 30, seed: 3 })) } }),
  // Tips over...
  pose(ALOFT, { y: -24, lean: 12, head: 2, footF: [2, -42, 6], footB: [-9, -37, 6], handF: [15, 3, 7], weapon: 176, big: 1.08, lift: 0.9, phase: 0.7, fx: { rune: 1, aura: 1, extra: both((x) => comet(x, [2, 60, 0], -90, { len: 118, wide: 33, lead: 66, seed: 4 }), (x) => sheathe(x, 0.8, { fill: 1, len: 40, seed: 4 })) } }),
  // ...and plunges, a black comet with the blade at its head.
  pose(ALOFT, { y: -31, lean: 28, head: -8, footF: [-10, -51, 6], footB: [-19, -57, 6], handF: [17, 5, 6], weapon: 176, big: 1.18, lift: 1, phase: 0.9, fx: { rune: 1, aura: 1, extra: both((x) => comet(x, [3, 64, 0], -90, { len: 128, wide: 40, lead: 74, seed: 5 }), (x) => sheathe(x, 1, { fill: 1, len: 60, seed: 5 })) } }),
  // The blow: the blade driven into the floor, which breaks open all round him.
  pose(DRIVEN, { phase: 0.1, fx: { rune: 1, aura: 1, dust: 1, extra: both((x) => crown(x, [18, 0, 0], 1, { height: 164, seed: 1, n: 9, w: 18 }), struck([18, 2, 4], 2.4), burst(0.16)) } }),
  pose(DRIVEN, { y: 16, lean: 37, phase: 0.25, fx: { rune: 1, aura: 1, dust: 1, extra: both((x) => crown(x, [18, 0, 0], 0.72, { height: 150, seed: 2, n: 9, w: 13 }), burst(0.36)) } }),
  pose(DRIVEN, { y: 16, lean: 37, big: 1.25, phase: 0.4, lift: 0.7, fx: { rune: 1, aura: 0.8, dust: 0.6, extra: burst(0.56) } }),
  pose(DRIVEN, { y: 15.5, lean: 36, big: 1.18, phase: 0.55, lift: 0.3, face: 'grit', fx: { rune: 0.8, aura: 0.6, extra: burst(0.72) } }),
  pose(DRIVEN, { y: 15, lean: 34, big: 1.1, phase: 0.7, lift: 0, flare: 0.3, face: 'grit', fx: { rune: 0.6, aura: 0.4, extra: burst(0.87) } }),
  pose(DRIVEN, { y: 14, lean: 30, big: 1.04, phase: 0.8, lift: 0, flare: 0.15, face: 'stern', fx: { rune: 0.4, extra: burst(0.98, 0.65) } }),
  // Up off his knee, pulling the blade free.
  settle(pose(DRIVEN, { kneel: undefined, y: 11, lean: 24, handF: [11, 8, 8], weapon: 128, roll: 10 }), 0.5, { kneel: undefined, big: 1, wind: 0.25, lift: 0.1, flare: 0, phase: 0.9, face: 'stern', fx: { rune: 0.25, extra: burst(1, 0.3) } }),
  settle(DRIVEN, 0.9, { kneel: undefined, big: 1, wind: 0.24, lift: 0.05, flare: 0, phase: 1, face: 'stern', fx: undefined }),
];

// ── Dread Leap ───────────────────────────────────────────────────────────────────────────────

/** The way behind him points on the screen (degrees), and how long a trail along it looks there. */
const WAKE = { side: { dir: 190, long: 1 }, front: { dir: -90, long: 0.66 }, back: { dir: 90, long: 0.52 } } as const;

/** His fire streaming out behind him as he flies, `len` long side on, and more of it off the blade he drags. */
const wake =
  (len: number, wide: number, seed: number): Extra =>
  (x) => {
    const w = WAKE[x.cam.view];
    comet(x, at3(x.rig.chest, 0, 6, 0), w.dir, { len: len * w.long, wide, lead: x.cam.view === 'side' ? 52 : 44, seed });
    sheathe(x, 1, { fill: 1, len: len * 0.5 * w.long, dir: w.dir, seed });
  };

/** The leap: stretched out low over the floor, chest first, one knee driven through and the blade dragged behind. */
const POUNCE: ChibiPose = pose(S, { x: 8, y: -5, lean: 58, twist: 26, head: -34, look: -4, footF: [20, -14, 5], footB: [-34, -14, 5], handF: [-10, 11, 12], handB: [13, 8, 9], weapon: -98, roll: 4, yaw: -18, big: 1.2, face: 'shout', wind: 1.3, lift: 0.2 });

/** The chop as he lands: a deep lunge, both hands on the blade. */
const CHOP: ChibiPose = pose(S, { x: 4, y: 14, lean: 40, twist: 6, head: -8, look: -4, footF: [21, 0, 6.6], footB: [-19, 0, 6], handF: [16, 14, 3], weapon: 116, roll: 22, yaw: -4, big: 1.32, face: 'shout', wind: 1.1, lift: 0.5 });

/** Where the chop's crescent runs in each view: tall and narrow, straight over the top. */
const HEWN = {
  side: { dx: 14, up: 44, rx: 102, ry: 128, from: -158, to: 44 },
  front: { dx: 4, up: 52, rx: 96, ry: 118, from: -142, to: 72 },
  back: { dx: -6, up: 50, rx: 92, ry: 124, from: -42, to: -214 },
} as const;

const hewn =
  (thick: number, a = 1, shed = 0): Extra =>
  (x) => {
    const g = HEWN[x.cam.view];
    const o = x.proj([0, 0, 0]);
    moon(x, { at: [o[0] + g.dx, o[1] - g.up], rx: g.rx, ry: g.ry, from: g.from, to: g.to, thick, a, shed });
  };

/** The floor torn up ahead of him where he comes down. */
const torn = (k: number, a = 1): Extra => (x) => upheaval(x, { k, radius: 116, height: 50, arc: [-78, 78], n: 22, a });

const dreadLeap: ChibiPose[] = [
  // Coiled right down over his front foot, the blade dragged back.
  pose(S, { x: -6, y: 15, lean: 46, twist: 34, head: -26, look: -6, footF: [12, 0, 6], footB: [-20, 0, 5.4], handF: [-9, 12, 12], handB: [11, 14, 8], weapon: -104, roll: 0, yaw: -26, big: 1.1, face: 'grit', wind: 0.2, lift: 0.4, fx: { rune: 0.9, aura: 0.8, dust: 1, extra: (x) => sheathe(x, 0.9, { fill: 0.7, len: 40, dir: WAKE[x.cam.view].dir, seed: 1 }) } }),
  // Off, flat out over the floor...
  pose(POUNCE, { x: 4, y: 3, footF: [16, -12, 5], footB: [-32, -2, 5], phase: 0.1, fx: { rune: 1, aura: 1, dust: 1, extra: wake(120, 24, 2) } }),
  pose(POUNCE, { y: -6, phase: 0.3, fx: { rune: 1, aura: 1, extra: wake(188, 28, 3) } }),
  // ...the blade coming up behind him...
  pose(POUNCE, { x: 9, y: -9, lean: 40, twist: 6, head: -24, footF: [24, -16, 5], footB: [-24, -20, 5], handF: [-9, -4, 15], handB: [11, 4, 10], weapon: -74, roll: 20, yaw: -14, big: 1.24, phase: 0.5, fx: { rune: 1, aura: 1, extra: wake(180, 28, 4) } }),
  // ...and high over his head, his heels swinging forward to land.
  pose(POUNCE, { x: 6, y: -7, lean: 4, twist: -10, head: -6, look: 4, footF: [24, -9, 6], footB: [-8, -18, 5.5], handF: [-8, -9, 15], handB: undefined, weapon: -30, roll: 20, yaw: -8, big: 1.28, wind: 1, lift: 0.6, phase: 0.65, fx: { rune: 1, aura: 1, extra: wake(120, 26, 5) } }),
  // The chop: straight down before him, all his weight behind it.
  pose(CHOP, { phase: 0.8, fx: { rune: 1, aura: 1, dust: 1, extra: both(hewn(58), (x) => sheathe(x, 1, { fill: 1 }), struck([88, 2, 2], 2), torn(0.24)) } }),
  pose(CHOP, { y: 15, lean: 43, weapon: 120, big: 1.22, wind: 0.8, lift: 0.7, phase: 0.9, fx: { rune: 0.9, aura: 0.7, dust: 0.7, extra: both(hewn(54, 0.9, 0.45), torn(0.62)) } }),
  settle(pose(CHOP, { y: 13, lean: 34, weapon: 120, big: 1.1 }), 0.42, { big: 1.04, wind: 0.5, lift: 0.3, phase: 0.95, face: 'grit', fx: { rune: 0.5, aura: 0.3, extra: both(hewn(46, 0.55, 0.85), torn(0.9, 0.7)) } }),
  settle(CHOP, 0.88, { big: 1, wind: 0.26, lift: 0.05, phase: 1, face: 'stern', fx: { extra: torn(1, 0.25) } }),
];

// ── Deathless ────────────────────────────────────────────────────────────────────────────────

/**
 * The darkness that bursts up round him (`k` how far it has sprung up, `seed` its flames): a great
 * mantle of black fire standing behind him out of a pool of the same, its middle tongue the
 * tallest, its sides curling out like a crown.
 */
const mantle =
  (k: number, seed: number, a = 1): Extra =>
  (x) => {
    const p = x.proj([-2, 0, 0]);
    const r = (i: number, j: number): number => x.hash(i + seed * 19, j);
    const pool = 62 + 26 * k;
    const tongues: Tongue[] = [
      { at: [p[0], p[1] + 1], dir: 0, len: pool, w: 10 },
      { at: [p[0], p[1] + 1], dir: 180, len: pool, w: 10 },
    ];
    for (let i = 0; i < 9; i++) {
      const s = i / 4 - 1;
      const tall = 182 * k * (1 - 0.6 * Math.abs(s) ** 1.1) * (i === 4 ? 1 : 0.7 + 0.3 * r(i, 1)) * (i % 2 ? 0.8 : 1);
      tongues.push({ at: [p[0] + s * 46, p[1] - 6], dir: -90 + s * 12, len: tall, w: (21 - 8 * Math.abs(s)) * (0.5 + 0.5 * Math.min(1, k * 1.4)), bend: s * 30 + (r(i, 2) - 0.5) * 22, taper: 1, wave: 5 + 5 * k });
    }
    // Scraps of it torn off and carried up.
    if (k > 0.5) {
      for (let i = 0; i < 7; i++) {
        const s = r(i, 5) * 2 - 1;
        tongues.push({ at: [p[0] + s * 74, p[1] - (70 + 95 * r(i, 6) * (1 - 0.6 * Math.abs(s))) * k], dir: -90 + s * 24, len: 13 + 12 * r(i, 7), w: 3.4 + 1.6 * r(i, 8), bend: s * 6 });
      }
    }
    blackFire(x, tongues, a);
  };

/** The burst itself, round the middle of him, `k` spent. */
const loosed = (k: number): Extra => (x) => outburst(x, x.proj(at3(x.rig.chest, 0, 10, 0)), k, 138);

/** The floor cracked round him by it. */
const cowed = (k: number, a = 1): Extra => (x) => upheaval(x, { k, radius: 120, height: 0, a });

/** Undying: planted wide, the blade thrown up high to his right, his other fist flung out, his head back in a roar. */
const UNDYING: ChibiPose = pose(ROAR, { x: -2, y: 4, lean: -10, twist: -6, head: -14, footF: [14, 0, 10], footB: [-13, 0, 9.5], handF: [-8, -9, 16], handB: [4, 4, 18], weapon: -4, roll: 20, big: 1.22, lift: 1, wind: 0.3, flare: 0.5 });

const deathless: ChibiPose[] = [
  // He sinks, and the dark is dragged in to him.
  fromReady(pose(S, { y: 10, lean: 22, twist: 6, head: 10, ...PLANT, handF: [3, 14, 10], handB: [7, 12, 5], weapon: 196, roll: 6, yaw: -40, big: 1.06, face: 'grit', wind: 0.2, fx: { rune: 0.6, aura: 0.6, extra: both((x) => strain(x, 0.6, 0.1), (x) => gather(x, x.proj(at3(x.rig.chest, 0, 12, 0)), { n: 12, reach: 100, run: 0.35, wide: 2.4 })) } }), 0.7),
  pose(S, { y: 14, lean: 28, twist: 12, head: 14, footF: [13, 0, 9.5], footB: [-12, 0, 9], handF: [-3, 15, 11], handB: [5, 13, 5], weapon: 232, roll: 6, yaw: -44, big: 1.1, face: 'closed', wind: 0.1, lift: 0.3, fx: { rune: 1, aura: 1, extra: both((x) => strain(x, 1, 0.4), (x) => gather(x, x.proj(at3(x.rig.chest, 0, 12, 0)), { n: 12, reach: 84, run: 0.72, wide: 2.8 })) } }),
  // It bursts out of him: the blade flung up, a roar.
  pose(UNDYING, { y: 1, lean: -8, phase: 0.1, big: 1.3, fx: { rune: 1, aura: 1, dust: 1, extra: both(mantle(0.74, 1), cowed(0.22), (x) => sheathe(x, 1, { fill: 1, len: 30, seed: 1 }), loosed(0.12)) } }),
  pose(UNDYING, { lean: -12, head: -17, phase: 0.25, fx: { rune: 1, aura: 1, extra: both(mantle(1, 2), cowed(0.5), (x) => sheathe(x, 1, { fill: 1, len: 34, seed: 2 }), loosed(0.5)) } }),
  pose(UNDYING, { y: 5, lean: -12, head: -16, phase: 0.4, fx: { rune: 1, aura: 1, extra: both(mantle(1.03, 3), cowed(0.78), (x) => sheathe(x, 1, { fill: 1, len: 34, seed: 3 }), loosed(0.95)) } }),
  pose(UNDYING, { y: 4, lean: -11, head: -15, phase: 0.55, fx: { rune: 1, aura: 1, extra: both(mantle(0.97, 4), cowed(0.97, 0.7), (x) => sheathe(x, 1, { fill: 1, len: 32, seed: 4 })) } }),
  // It draws in close about him as he brings the blade down.
  pose(UNDYING, { y: 4, lean: -8, head: -10, big: 1.14, phase: 0.7, fx: { rune: 1, aura: 1, extra: both(mantle(0.8, 5), (x) => sheathe(x, 0.9, { fill: 1, len: 28, seed: 5 })) } }),
  pose(S, { y: 5, lean: 2, twist: -4, head: -4, ...PLANT, handF: [4, 5, 13], handB: [7, 10, 7], weapon: 40, roll: 28, big: 1.08, face: 'grit', lift: 0.7, wind: 0.3, phase: 0.8, fx: { rune: 0.9, aura: 1, extra: both(mantle(0.55, 6), (x) => sheathe(x, 0.6, { fill: 0.8, len: 24, seed: 6 })) } }),
  settle(pose(S, { y: 5, lean: 10, twist: -10, ...PLANT, handF: [7, 7, 10], weapon: 44, roll: 26 }), 0.5, { weapon: 78, grip: -4, wind: 0.25, lift: 0.4, phase: 0.9, fx: { rune: 0.7, aura: 0.9, extra: mantle(0.32, 7, 0.9) } }),
  settle(S, 0.92, { grip: -9, lift: 0.15, phase: 1, fx: { rune: 0.5, aura: 0.7, extra: mantle(0.16, 8, 0.8) } }),
];


// ── Ruination ────────────────────────────────────────────────────────────────────────────────

/** In the air: legs tucked up under him (feet about 12 below the hips), coat flung up. */
const AIR = (y: number, phase: number, turn: number): ChibiPose =>
  pose(S, {
    x: 4,
    y,
    lean: 0,
    twist: 0,
    turn,
    head: 0,
    look: 0,
    footF: [7, y - 12, 5],
    footB: [-5, y - 8, 5],
    face: 'shout',
    wind: 0.5,
    lift: 0.8,
    phase,
  });

/** Where each blow strikes the ground ahead of him (hero space, so it turns with him). */
const AIM: V3 = [84, 0, -12];
/** Where the last blow bursts the floor. */
const SLAM: V3 = [104, 0, 0];

/** A blow lands: the blade has cut down from high over his right shoulder to low in front, a great crescent behind it; `size` swells it, blow by blow. */
const strike = (y: number, phase: number, turn: number, size: number): ChibiPose =>
  pose(AIR(y, phase, turn), {
    lean: 40,
    twist: 24,
    head: 2,
    handF: [17, 11, 2],
    weapon: 126,
    roll: 46,
    // Turned to his right the cut is steered a little left, so that every view sees the arc's face.
    yaw: turn > 0 ? -6 : 0,
    footF: [15, y - 5, 5],
    footB: [-14, y - 6, 5],
    wind: 1,
    big: size,
    fx: { smear: { from: -56, roll: turn > 0 ? 24 : 36, yaw: turn > 0 ? -20 : -10, width: 0.7 }, impact: 1.6, rune: 1, aura: 1, blood: 0.4, extra: both(quake(0.04, AIM, 64, 26), flames(1, phase * 10)) },
  });

/**
 * Swinging back up after a blow (k 0) to cocked high over his right shoulder (k 1). Just after a
 * blow (`struck`, the way he was turned as it landed), its shockwave spreads on the ground ahead.
 */
const recock = (y: number, phase: number, turn: number, k: number, struck?: number): ChibiPose =>
  pose(AIR(y, phase, turn), {
    lean: lerp(12, -16, k),
    twist: lerp(4, -30, k),
    head: lerp(2, -4, k),
    // The fist swings out wide round the side of his head on its way up, so it never crosses his face.
    handF: [lerp(6, -9, k), lerp(1, -8, k), lerp(10, 14, k) + 3 * Math.sin(Math.PI * k)],
    // Cocked tip up behind his shoulder (not hanging down his back: the pommel would then point at his face).
    weapon: lerp(-10, -58, k),
    big: lerp(1.2, 1.1, k),
    roll: lerp(28, 36, k),
    yaw: lerp(0, -20, k),
    fx: { rune: 1, aura: 1, blood: 0.35, extra: struck === undefined ? flames(1, phase * 10) : both(quake(0.42, turnPoint(AIM, struck - turn), 64, 26), flames(1, phase * 10)) },
  });

const ruination: ChibiPose[] = [
  // The price: a mist of blood bursts from him; he crouches to spring.
  pose(S, { y: 9, lean: 18, twist: -10, head: 6, ...PLANT, handF: [5, 15, 5], weapon: 120, roll: 6, yaw: -40, face: 'hurt', fx: { blood: 1, aura: 0.5, rune: 0.6 } }),
  pose(S, { y: 13, lean: 24, twist: -14, head: 8, ...PLANT, handF: [3, 16, 5], weapon: 130, roll: 6, yaw: -40, face: 'grit', lift: 0.4, fx: { blood: 1, aura: 1, rune: 1, dust: 0.6 } }),
  // The leap: up through his own blood, the blade raised and blazing.
  pose(AIR(-24, 0.1, 0), { lean: -4, twist: -10, head: -8, footF: [5, -30, 5], footB: [-6, -20, 5], handF: [-7, -9, 14], weapon: -30, roll: 24, lift: 1, wind: 0.3, fx: { blood: 0.9, aura: 1, rune: 1, dust: 0.9, extra: flames(0.8, 1) } }),
  // The top of the leap, the first blow cocked; then four blows as he falls, turning to rain
  // them over the ground ahead.
  recock(-40, 0.2, 0, 1),
  strike(-38, 0.3, 0, 1.2),
  recock(-35, 0.4, -12, 0.35, 0),
  recock(-31, 0.5, -20, 1),
  strike(-27, 0.6, -20, 1.26),
  recock(-23, 0.7, 4, 0.35, -20),
  recock(-18, 0.8, 18, 1),
  strike(-14, 0.9, 18, 1.32),
  // Falling, the blade swung up over his head for the last blow.
  pose(recock(-9, 1, 6, 0.4, 18), { roll: 10, big: 1.25 }),
  pose(recock(-6, 1.1, 0, 1), { handF: [-12, -8, 15], weapon: -72, roll: 20, lean: -20, footF: [12, -13, 5], footB: [-9, -10, 5], big: 1.3 }),
  // The slam: the blade crashes into the ground, the widest arc of all, and the floor bursts.
  pose(S, { x: 11, y: 14, lean: 42, twist: 8, head: 0, footF: [21, 0, 6.4], footB: [-17, 0, 5.8], handF: [18, 14, 5], weapon: 120, roll: 40, yaw: -6, big: 1.4, face: 'shout', wind: 1.2, lift: -0.2, phase: 1.2, fx: { smear: { from: -76, roll: 36, yaw: -10, width: 0.85 }, impact: 2.4, dust: 1, rune: 1, aura: 1, blood: 0.3, extra: quake(0.04, SLAM, 108, 62) } }),
  pose(S, { x: 11, y: 13, lean: 40, twist: 8, head: 1, footF: [21, 0, 6.4], footB: [-17, 0, 5.8], handF: [18, 15, 5], weapon: 124, roll: 36, yaw: -6, big: 1.22, face: 'grit', wind: 0.6, lift: 0.3, phase: 1.3, fx: { dust: 0.8, rune: 0.8, aura: 0.6, extra: quake(0.4, SLAM, 108, 62) } }),
  // Rising out of the slam toward the battle stance as the shockwave spreads.
  settle(pose(S, { x: 8, y: 10, lean: 32, twist: 4, head: 4, footF: [18, 0, 6], footB: [-14, 0, 5.6], handF: [15, 14, 7], weapon: 126, roll: 8, big: 1.1 }), 0.45, { grip: -4, face: 'grit', wind: 0.3, lift: 0.2, phase: 1.4, fx: { dust: 0.4, rune: 0.4, extra: quake(0.8, SLAM, 108, 62) } }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { cast, special: parry, q: gravebreaker, e: dreadLeap, r: deathless, ult: ruination };

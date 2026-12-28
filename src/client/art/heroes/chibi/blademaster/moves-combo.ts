/**
 * The Blademaster's basic attack: a combo of five named hits, each a clip of its own, in the chibi
 * pose format (moves-core.ts has the stances, the helpers and the pose conventions). The server
 * lands a blow as its swing starts, so each clip has one wind-up frame (the finisher two) before
 * the hit shows. Each hit goes another way from its neighbours, and each is stronger than the last:
 *
 *   atk1    7  (1 wind-up) Sabre Slash: the right sabre wound up high behind the right shoulder and
 *              ripped down across the body, a crimson arc, a splash of crimson sparks
 *   atk2    7  (1 wind-up) Backhand Slash: the return cut, the other way: the left sabre drawn down
 *              and back past the hip, then ripped up in a rising reverse diagonal to high in front,
 *              up onto the toes, the body twisting through and the coat swinging the opposite way
 *              from atk1
 *   atk3    7  (1 wind-up) Scissor Slash: both arms flung wide, a blade level out to either side,
 *              then snapped shut across each other ahead like shears, the forearms crossing: two
 *              flat trails crossing ahead with a clash of light where they meet (far flatter than
 *              Executioner's tall crimson X)
 *   atk4    8  (1 wind-up) Cyclone Slash: coiled, then one quick full turn, upright, with both
 *              blades out level and the coat flared: each blade's trail runs half way round, the
 *              two making a flat crimson ring no wider than the blades reach (Whirlwind turns twice,
 *              inside a tall violet-blue wind)
 *   atk5   10  (2 wind-up) Twin Moons: both blades raised high side by side, then brought down
 *              together into a deep crouch, each leaving a tall crescent moon: one either side of
 *              the body toward the viewer and away, one within the other side on; the crouch is
 *              held while the moons fade
 *
 * Each hit has an anticipation, a smear frame, a hit frame and a recovery into the battle stance,
 * the coat and hair streaming hardest at the blow and floating up as the body stops.
 */
import type { RGB } from '../../paint.js';
import { starburst } from '../fx.js';
import { add3, clamp, type ChibiPose, type FxContext, pose, rad, type V3 } from '../rig.js';
import { BLOOD, both, CUT, fromReady, mixRGB, onFace, READY, settle, smear, smearB, splash } from './moves-core.js';

// ── The trails of the two-bladed hits ────────────────────────────────────────────────────────

/** An arc cut in a plane (`arc`): the plane's middle and its two axes, how far out and how wide, and the angles it runs between. */
interface Arc {
  /** The arc's middle, and the directions of its 0 and 90 degrees (hero space). */
  at: V3;
  a: V3;
  b: V3;
  /** Its outer edge and its widest point, in pixels. */
  r: number;
  w: number;
  /** From its tail to its head, in degrees. */
  from: number;
  to: number;
  /** Its strength. */
  k: number;
  /** A crescent moon, pointed at both ends, in place of a cut's arc, whose head is square to the blade. */
  moon?: boolean;
}

/**
 * An arc of a cut in the plane it is given, in the colours of `cut` (moves-core.ts): a pale pink
 * rim, a white-hot line, the hot crimson body and a deeper crimson along its inner edge, drawn in
 * its true perspective, so the arcs of a pair cross where the blades did. The rim and the hot line
 * keep a pixel each however flat the plane lies to the view. The half behind the body passes
 * behind it, and it never covers the face.
 */
const arc =
  (o: Arc) =>
  (x: FxContext): void => {
    const { c, cam, rig } = x;
    const P = x.proj(o.at);
    const va = cam.vec(o.a);
    const vb = cam.vec(o.b);
    const det = va[0] * vb[1] - va[1] * vb[0];
    if (Math.abs(det) < 0.02 || o.k <= 0) return;
    const span = Math.abs(o.to - o.from);
    const dir = Math.sign(o.to - o.from);
    const zc = x.depth(rig.pelvis.o);
    const deep = mixRGB(CUT.core, BLOOD, 0.45);
    const ex = Math.ceil(o.r * Math.hypot(va[0], vb[0])) + 1;
    const ey = Math.ceil(o.r * Math.hypot(va[1], vb[1])) + 1;
    for (let py = Math.floor(P[1]) - ey; py <= P[1] + ey; py++) {
      for (let px = Math.floor(P[0]) - ex; px <= P[0] + ex; px++) {
        const dx = px + 0.5 - P[0];
        const dy = py + 0.5 - P[1];
        const u = (dx * vb[1] - dy * vb[0]) / det;
        const v = (va[0] * dy - va[1] * dx) / det;
        const rr = Math.hypot(u, v);
        if (rr > o.r || rr < o.r * 0.2) continue;
        const turned = ((Math.atan2(v, u) * 180) / Math.PI - o.from) * dir;
        const t = (turned - Math.floor(turned / 360) * 360) / span;
        if (t > 1) continue;
        // Screen pixels to a pixel of the arc's width here.
        const s = Math.hypot(va[0] * u + vb[0] * v, va[1] * u + vb[1] * v) / rr;
        const taper = o.moon ? Math.pow(Math.sin(Math.PI * t), 0.75) : Math.pow(Math.sin((Math.min(1, t * 1.15) * Math.PI) / 2), 0.9);
        const wide = Math.max(o.w * s, 3.5) * taper;
        const inset = (o.r - rr) * s;
        if (inset > wide) continue;
        const under = x.depth(add3(add3(o.at, o.a, u), o.b, v)) < zc;
        if (!under && onFace(x, [px, py])) continue;
        const rim = Math.max(1, wide * 0.08);
        const bright = o.moon ? 0.12 : 0.35;
        const [col, al]: [RGB, number] = inset < rim && t > bright ? [CUT.rim, 1] : inset < rim + Math.max(1, wide * 0.14) && t > bright ? [CUT.hot, 1] : inset < wide * 0.78 ? [CUT.core, 1] : [deep, 0.6];
        const fade = o.moon ? 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, t * 1.2)) : (0.15 + 0.85 * t) * (t > 0.8 ? 1.3 : 1);
        c.glow(px, py, col, clamp(al * fade * o.k, 0, 1), under);
      }
    }
  };

/**
 * A level arc round the body, as a blade swung flat leaves it: from `from` to `to` in degrees round
 * it in the frame `turn` uses (0 ahead, 90 to the right), `height` off the floor. `tilt` raises
 * the plane's right side (degrees) and `aside` moves its middle to the right, so a mirrored pair
 * of arcs cross.
 */
const level =
  (from: number, to: number, k: number, o: { height: number; r: number; w: number; tilt?: number; aside?: number }) =>
  (x: FxContext): void => {
    const turn = x.rig.pose.turn ?? 0;
    const way = (deg: number): V3 => [Math.cos(rad(deg - turn)), 0, Math.sin(rad(deg - turn))];
    const p = x.rig.pelvis.o;
    const t = rad(o.tilt ?? 0);
    const side = way(90);
    arc({ at: add3([p[0], o.height, p[2]], side, o.aside ?? 0), a: way(0), b: [side[0] * Math.cos(t), Math.sin(t), side[2] * Math.cos(t)], r: o.r, w: o.w, from, to, k })(x);
  };

/**
 * The scissor's two trails, each from wide on its own side to `past` degrees beyond the middle, so
 * they cross ahead. Toward the viewer and away they slope down as they close, an X much wider than
 * it is high; side on, where that slope would turn the near one edge on, both are tipped toward the
 * viewer instead and their middles set apart, so they cross ahead and run on past each other.
 */
const shears =
  (from: number, past: number, k: number, w = 16) =>
  (x: FxContext): void => {
    const side = x.cam.view === 'side';
    const o = { height: 32, r: 55, w };
    for (const s of [1, -1]) level(from * s, -(side ? past * 0.5 : past) * s, k, { ...o, tilt: side ? -16 : 17 * s, aside: side ? -20 * s : 0 })(x);
  };

/** The clash where the scissor's blades cross: a starburst, hidden behind the body when that is nearer, and sparks. */
const clash =
  (at: V3, size: number) =>
  (x: FxContext): void => {
    const under = x.behind(at);
    starburst(x.c, x.proj(at), size, x.aura.hot, x.aura.core, 1, under);
    if (!under) splash(0, at, 5)(x);
  };

/** The spin's two trails: each blade's own, `len` degrees long behind it, together a ring `height` off the floor. */
const wheel = (turn: number, len: number, k: number, r = 51, w = 18, height = 34): ((x: FxContext) => void) => {
  const o = { height, r, w };
  return both(level(turn + 90 - len, turn + 90, k, o), level(turn - 90 - len, turn - 90, k, o));
};

/**
 * The twin moons: a crescent stood on edge ahead of either shoulder, from over the head down to the
 * floor, `grown` of the way down. Toward the viewer and away they stand side by side, one either
 * side of the body; side on one lies within the other, the near blade's inside the far one's.
 */
const moons =
  (k: number, grown = 1, drift = 0, w = 17) =>
  (x: FxContext): void => {
    const g = x.rig.pelvis.o;
    const side = x.cam.view === 'side';
    for (const s of [1, -1]) {
      // How far each one's plane turns out from straight ahead.
      const out = rad(side ? (s > 0 ? -8 : -26) : 60 * s);
      const small = side && s > 0;
      const [from, to] = side ? (small ? [14, 158] : [-12, 158]) : [10, 160];
      arc({ at: [g[0] + (side ? (small ? 12 : 9) : 0) + drift, 45, g[2] + (side ? 6 : 13) * s], a: [0, 1, 0], b: [Math.cos(out), 0, Math.sin(out)], r: small ? 37 : side ? 53 : 47, w: small ? w * 0.8 : w, from, to: from + (to - from) * grown, k, moon: true })(x);
    }
  };

// ── The combo ────────────────────────────────────────────────────────────────────────────────

// atk1: the right sabre from high behind her right shoulder, ripped down across her body to low
// in front on her left; the left sabre swings back low for balance.
const A1_COCK = pose(READY, { x: -2, y: 5, lean: -2, twist: -28, head: -1, look: 2, footF: [10, -1, 5.4], footB: [-11, 0, 5], handF: [-7, -8, 13], weapon: -40, roll: 42, yaw: -6, handB: [8, 10, 7], weaponB: 80, rollB: 10, yawB: 20, wind: 0.25, lift: 0.2, sway: 0.3, phase: 0.1, face: 'grit', fx: { rune: 0.6, runeB: 0.2 } });
const A1_SWING = pose(READY, { x: 3, y: 5, lean: 12, twist: -4, head: 2, look: -2, footF: [14, 0, 5.6], handF: [12, 3, 8], weapon: 70, roll: 52, yaw: -6, handB: [3, 12, 9], weaponB: 150, rollB: 10, yawB: 10, wind: 0.45, phase: 0.25, face: 'shout', fx: { rune: 0.9 } });
const A1_HIT = pose(READY, { x: 6, y: 8, lean: 24, twist: 14, head: 1, look: -4, footF: [16, 0, 5.8], footB: [-12, 0, 5], handF: [15, 14, -2], weapon: 118, roll: 40, yaw: 0, handB: [-3, 11, 11], weaponB: 210, rollB: 10, yawB: 0, wind: 0.8, lift: -0.1, phase: 0.4, face: 'shout', fx: { impact: 0.7, dust: 0.5, rune: 1, extra: splash(0) } });
const A1_FOLLOW = pose(A1_HIT, { y: 9, lean: 26, twist: 18, head: 2, handF: [14, 15, -3], weapon: 128, wind: 0.85, lift: 0.1, phase: 0.55, face: 'grit', fx: { dust: 0.3, rune: 0.6, extra: splash(0.6) } });

const atk1: ChibiPose[] = [
  A1_COCK,
  smear(A1_COCK, A1_SWING, 0.7),
  smear(A1_COCK, A1_HIT, 0.6),
  smear(A1_COCK, A1_FOLLOW, 0.5, 0.4),
  pose(A1_FOLLOW, { y: 8, lean: 22, twist: 12, head: 1, handF: [13, 14, -1], weapon: 120, wind: 0.6, lift: 0.3, phase: 0.7, face: 'stern', fx: { rune: 0.4, extra: splash(1) } }),
  settle(A1_FOLLOW, 0.55, { wind: 0.35, lift: 0.25, phase: 0.85, face: 'smirk' }),
  settle(A1_FOLLOW, 0.88, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk2: the off-hand's answering cut, the other way: the left sabre drawn down and back past her
// left hip, her left shoulder turned back, then ripped up through the foe in a rising reverse
// diagonal to high in front as she rises onto her toes, her body twisting through the other way
// from atk1's and the coat-tails swinging the opposite way; the right sabre draws back.
const A2_COCK = pose(READY, { x: -1, y: 10, lean: 20, twist: -22, head: 2, look: -4, footF: [12, 0, 5.6], footB: [-12, 0, 5.2], handF: [9, 6, 9], weapon: 50, roll: 20, yaw: 10, handB: [-7, 19, 10], weaponB: 228, rollB: -18, yawB: 6, wind: 0.25, lift: 0.1, sway: 0.4, phase: 0.1, face: 'grit', fx: { runeB: 0.6, rune: 0.2 } });
const A2_SWING = pose(READY, { x: 2, y: 8, lean: 16, twist: -4, head: 1, look: -2, footF: [14, 0, 5.6], handF: [5, 10, 10], weapon: 120, roll: 10, yaw: 10, handB: [7, 17, 10], weaponB: 150, rollB: -26, yawB: 0, wind: 0.45, lift: 0.3, sway: 0.1, phase: 0.25, face: 'shout', fx: { runeB: 0.9 } });
const A2_HIT = pose(READY, { x: 6, y: 4, lean: 8, twist: 22, head: -3, look: -2, footF: [16, -1, 5.8], footB: [-11, -2, 5], handF: [-4, 12, 11], weapon: 200, roll: 10, yaw: 0, handB: [16, 5, 7], weaponB: 40, rollB: -34, yawB: 0, wind: 0.6, lift: 0.7, sway: -0.4, phase: 0.4, face: 'shout', fx: { impactB: 0.7, dust: 0.5, runeB: 1, extra: splash(0, 'off', 3) } });
const A2_FOLLOW = pose(A2_HIT, { y: 4.5, lean: 6, twist: 26, head: -4, handB: [14, 1, 6], weaponB: 22, wind: 0.55, lift: 0.6, sway: -0.5, phase: 0.55, face: 'grit', fx: { dust: 0.3, runeB: 0.6, extra: splash(0.6, 'off', 3) } });

const atk2: ChibiPose[] = [
  A2_COCK,
  smearB(A2_COCK, A2_SWING, 0.7),
  smearB(A2_COCK, A2_HIT, 0.6),
  smearB(A2_COCK, A2_FOLLOW, 0.5, 0.4),
  pose(A2_FOLLOW, { y: 6, lean: 12, twist: 16, head: -1, handB: [12, 4, 3], weaponB: 36, wind: 0.4, lift: 0.4, sway: -0.3, phase: 0.7, face: 'stern', fx: { runeB: 0.4, extra: splash(1, 'off', 3) } }),
  settle(A2_FOLLOW, 0.55, { wind: 0.35, lift: 0.25, phase: 0.85, face: 'smirk' }),
  settle(A2_FOLLOW, 0.88, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk3: both arms flung wide, the chest thrown open and a blade level out to either side; then
// both snapped shut ahead like a pair of shears, the blades crossing halfway up with the hands
// still apart, and on past until the forearms cross. Their two trails cross ahead.
const A3_OPEN = pose(READY, { x: -1, y: 6, lean: 0, twist: 0, head: -2, look: 0, footF: [10, 0, 6.4], footB: [-11, 0, 6], handF: [1, 5, 16], weapon: 80, roll: 0, yaw: 100, handB: [1, 5, 16], weaponB: 80, rollB: 0, yawB: 100, wind: 0.25, flare: 0.3, lift: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.8, runeB: 0.8 } });
const A3_CLOSE = pose(READY, { x: 4, y: 8, lean: 12, twist: 0, head: 1, look: -2, footF: [15, 0, 6.2], footB: [-12, 0, 5.6], handF: [11, 8, 12], weapon: 86, roll: 0, yaw: 34, handB: [11, 8, 12], weaponB: 86, rollB: 0, yawB: 34, wind: 0.5, flare: 0.3, phase: 0.25, face: 'shout', fx: { rune: 1, runeB: 1, dust: 0.4, extra: shears(105, -40, 1) } });
const A3_SNAP = pose(READY, { x: 7, y: 9, lean: 20, twist: 0, head: 1, look: -2, footF: [18, 0, 6.2], footB: [-13, 0, 5.6], handF: [14, 11, 6], weapon: 80, roll: 0, yaw: -32, handB: [14, 11, 6], weaponB: 80, rollB: 0, yawB: -32, wind: 0.85, lift: -0.1, phase: 0.4, face: 'shout', fx: { rune: 1, runeB: 1, dust: 0.8, extra: both(shears(100, 38, 1), clash([44, 31, 0], 0.9)) } });
const A3_PAST = pose(A3_SNAP, { y: 10, lean: 22, handF: [13, 13, -4], weapon: 88, yaw: -58, handB: [13, 14, -4], weaponB: 88, yawB: -58, wind: 0.75, lift: 0.15, phase: 0.55, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 0.4, extra: both(shears(80, 58, 0.55, 12), splash(0.6, [44, 31, 0], 5)) } });

const atk3: ChibiPose[] = [
  A3_OPEN,
  A3_CLOSE,
  A3_SNAP,
  A3_PAST,
  pose(A3_PAST, { y: 9.5, lean: 21, wind: 0.5, lift: 0.3, phase: 0.7, face: 'stern', fx: { rune: 0.5, runeB: 0.5, extra: both(shears(60, 62, 0.22, 8), splash(1, [44, 31, 0], 5)) } }),
  settle(A3_PAST, 0.55, { wind: 0.35, lift: 0.25, phase: 0.85, face: 'smirk' }),
  settle(A3_PAST, 0.88, { wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk4: coiled to the left, then one full turn, upright on the balls of the feet with both blades
// out level, the coat flared: a flat crimson ring of two trails, no wind in it (that is Whirlwind).
const A4_COIL = pose(READY, { x: -1, y: 9, lean: 14, twist: -30, turn: -30, head: 4, look: 10, footF: [10, 0, 6], footB: [-11, 0, 5.6], handF: [9, 11, -2], weapon: 96, roll: 0, yaw: -56, handB: [-3, 11, 12], weaponB: 104, rollB: 0, yawB: 120, wind: 0.3, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.8, runeB: 0.8 } });
/** Turned `turn` round, both arms flung out, the blades level, `len` degrees of trail behind each. */
const a4Spin = (turn: number, phase: number, len: number): ChibiPose =>
  pose(READY, { x: 1, y: 3, lean: 5, twist: 0, turn, head: 0, look: -10, footF: [8, -2, 5], footB: [-8, 0, 5], handF: [4, 7, 15], weapon: 90, roll: 0, yaw: 82, handB: [4, 7, 15], weaponB: 90, rollB: 0, yawB: 82, wind: 0.5, flare: 1, lift: 0.3, sway: -0.3, phase, face: 'shout', fx: { rune: 1, runeB: 1, dust: 0.5, extra: wheel(turn, len, 1) } });
/** Round again and braced wide, the blades still out to either side. */
const A4_STOP = pose(READY, { x: 2, y: 9, lean: 12, twist: 0, turn: 372, head: 1, look: -4, footF: [13, 0, 7], footB: [-12, 0, 6.4], handF: [4, 11, 15], weapon: 96, roll: 0, yaw: 82, handB: [4, 11, 15], weaponB: 96, rollB: 0, yawB: 82, wind: 0.4, flare: 0.8, lift: 0.3, sway: 0.4, phase: 0.75, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 0.8, extra: wheel(372, 170, 0.55, 52, 13, 27) } });

const atk4: ChibiPose[] = [
  A4_COIL,
  a4Spin(70, 0.25, 110),
  a4Spin(165, 0.4, 170),
  a4Spin(260, 0.55, 170),
  a4Spin(345, 0.65, 170),
  A4_STOP,
  settle(A4_STOP, 0.5, { turn: 362, flare: 0.4, wind: 0.35, lift: 0.2, sway: 0.3, phase: 0.9, face: 'stern', fx: { extra: wheel(372, 150, 0.2, 53, 8, 26) } }),
  settle(A4_STOP, 0.88, { turn: 360, flare: 0.1, wind: 0.24, lift: 0.05, phase: 1, face: 'smirk' }),
];

// atk5: both blades raised high side by side, up on the toes, then brought down together as the
// body drops into a deep crouch: each leaves a tall crescent moon, held as the crouch is held.
const A5_RAISE = pose(READY, { x: -2, y: 0, lean: -10, twist: 0, head: -6, look: 0, footF: [10, -1, 5.8], footB: [-10, -1, 5.4], handF: [-4, -11, 12], weapon: -16, roll: 14, yaw: 0, handB: [-4, -11, 12], weaponB: -16, rollB: 14, yawB: 0, wind: 0.2, lift: 0.7, phase: 0.1, face: 'grit', fx: { rune: 1, runeB: 1, aura: 0.6 } });
const A5_FALL = pose(READY, { x: 4, y: 6, lean: 12, twist: 0, head: 0, look: -2, footF: [16, -1, 6.4], footB: [-12, 0, 5.8], handF: [13, 1, 11], weapon: 74, roll: 10, yaw: 20, handB: [13, 1, 11], weaponB: 74, rollB: 10, yawB: 20, wind: 0.4, lift: 0.9, phase: 0.25, face: 'shout', fx: { rune: 1, runeB: 1, extra: moons(1, 0.62) } });
const A5_DOWN = pose(READY, { x: 9, y: 14, lean: 32, twist: 0, head: 2, look: -2, footF: [20, 0, 7], footB: [-14, 0, 6.4], handF: [12, 15, 11], weapon: 122, roll: 0, yaw: 26, handB: [12, 15, 11], weaponB: 122, rollB: 0, yawB: 26, wind: 0.8, lift: 0.4, phase: 0.4, face: 'shout', fx: { rune: 1, runeB: 1, dust: 1, impact: 1, impactB: 1, extra: both(moons(1), splash(0, undefined, 5), splash(0, 'off', 6)) } });

const atk5: ChibiPose[] = [
  fromReady(A5_RAISE, 0.6),
  A5_RAISE,
  A5_FALL,
  A5_DOWN,
  pose(A5_DOWN, { y: 15, lean: 34, wind: 0.6, lift: 0.5, phase: 0.55, fx: { rune: 1, runeB: 1, dust: 0.7, extra: both(moons(0.95, 1, 2), splash(0.5, undefined, 5), splash(0.5, 'off', 6)) } }),
  pose(A5_DOWN, { y: 15, lean: 34, wind: 0.4, lift: 0.3, phase: 0.7, face: 'grit', fx: { rune: 0.8, runeB: 0.8, dust: 0.4, extra: both(moons(0.6, 1, 4, 13), splash(1, undefined, 5), splash(1, 'off', 6)) } }),
  pose(A5_DOWN, { y: 14.5, lean: 33, wind: 0.3, lift: 0.15, phase: 0.85, face: 'grit', fx: { rune: 0.6, runeB: 0.6, extra: moons(0.25, 1, 6, 9) } }),
  settle(A5_DOWN, 0.35, { wind: 0.25, lift: 0.2, phase: 0.95, face: 'stern', fx: { rune: 0.3, runeB: 0.3 } }),
  settle(A5_DOWN, 0.7, { wind: 0.24, lift: 0.1, phase: 1.05, face: 'smirk' }),
  settle(A5_DOWN, 0.92, { wind: 0.22, lift: 0.05, phase: 1.1, face: 'smirk' }),
];

/** The combo's poses, by clip: one for each hit in turn. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

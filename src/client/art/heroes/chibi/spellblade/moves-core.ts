/**
 * The Spellblade's core moves: stances, running and the three-hit combo of her basic attack.
 * Poses use the chibi pose format (rig.ts, ChibiPose): side-plane points, hands from the base of
 * the neck, the sword's angle (0 up, 90 forward), its plane's `roll` and `yaw`, the wand's own
 * angles (`weaponB`, `rollB`, `yawB`, mirrored) and the cloth's and hair's `wind`/`lift`/`phase`.
 *
 *   idle    8  at ease, weight on her back foot, the sword hanging point down at her right, the
 *              wand idling in her left hand: a slow breath, a blink, a little twirl of the wand,
 *              the hair and coat swaying
 *   battle  8  a light fencer's guard, side on to the foe: the sword up and forward on her right,
 *              the wand forward and low out to her left, its crystal pulsing; she bounces on the
 *              balls of her feet, hair, coat and cape a frame behind
 *   move    8  a quick, light sprint, the sword trailing low behind in her right hand and the wand
 *              held ahead in her left, the hair streaming and swinging from side to side a frame
 *              behind her shoulders
 *   atk1    7  (1 wind-up) up on her toes, the sword flung back behind her right shoulder, then a
 *              long fencer's lunge and a diagonal cut from there to low in front: one great violet
 *              cut over the top, as far out as it reaches, all of it trailing off the blade, which
 *              runs on past its point as a blade of light
 *   atk2    7  (1 wind-up) coiled with her chest turned well away and the blade drawn back high
 *              over her left shoulder, then a flat backhand sweep from behind her on her left right
 *              round to her right, arms flung wide: a broad level arc of light nearly all the way
 *              round her, the blade gleaming at its head
 *   atk3    9  (1 wind-up) the wand charges the blade as she coils, then a lunging forehand sweep
 *              the other way, as wide, that throws a crescent wave of violet force near as tall as
 *              she is off the point; it flies nearly three tiles and thins away as the game's own
 *              wave flies on
 *
 * Each blow has an anticipation, a smear frame, a hit frame and a recovery into the battle stance,
 * the hair and coat streaming hardest a frame after the blow and floating up as she stops. The
 * sword swells as it swings (`big`) and settles again after. The cut of atk1 is one piece with the
 * blade (`greatCut`): it starts where the sword was flung back to and ends on the steel, so the whole
 * stroke shows as one arc that then wastes away. A flat sweep (atk2, atk3) leaves a level arc round
 * her instead (`sweep`), which would otherwise fold up edge on, with the blade gleaming over it. Both
 * deepen to violet within (`deepen`). Raised sword hands go beside her head,
 * out to her right (`handF` about `[-10, -8, 13]`), clear of her face side on and from the front.
 */
import type { RGB, Vec } from '../../paint.js';
import { glowLine, starburst } from '../fx.js';
import { mixc } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, mix, pose, rad, type V3, wave } from '../rig.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

type Extra = (x: FxContext) => void;

/** Runs several effect painters in turn. */
export const both =
  (...fs: Extra[]): Extra =>
  (x) => {
    for (const f of fs) f(x);
  };

/** The violet of twilight an arc of hers deepens to within. */
export const DUSK: RGB = [84, 46, 176];

/**
 * Deepens an arc just painted: within, a swoosh fades to the aura's edge colour, and hers is so pale
 * a cyan that thinned over a stone floor it would read as a wide grey band. This turns whatever has
 * been laid down so far between the aura's core and its edge to a deep violet instead, the more the
 * nearer the edge colour it was, and a little denser.
 */
export const deepen: Extra = ({ c, aura }) => {
  const { core, edge } = aura;
  for (const layer of [c.fx, c.under]) {
    for (let i = 0; i < layer.length; i += 4) {
      const a = layer[i + 3] as number;
      if (a < 0.02) continue;
      const t = ((layer[i + 1] as number) - core[1]) / (edge[1] - core[1]);
      if (t < 0.06 || Math.abs((layer[i] as number) - lerp(core[0], edge[0], t)) > 8 || Math.abs((layer[i + 2] as number) - lerp(core[2], edge[2], t)) > 8) continue;
      const col = mixc(core, DUSK, clamp(t * 1.5, 0, 1));
      for (let k = 0; k < 3; k++) layer[i + k] = col[k] as number;
      layer[i + 3] = Math.min(1, a * 1.25);
    }
  }
};

/** Adds an effect painter to a pose's own, before (`first`) any it has. */
const withExtra = (p: ChibiPose, first: Extra): Extra => (p.fx?.extra ? both(first, p.fx.extra) : first);

// ── Stances ──────────────────────────────────────────────────────────────────────────────────

/**
 * The battle stance, and the guard the skill and state clips build on: side on to the foe, knees
 * soft, the sword up and forward on her right (tipped out so that from the front it stands beside
 * her rather than pointing at the viewer), the wand forward and low out to her left with its
 * crystal glowing. Side on both point ahead; toward and away from the viewer they frame her.
 */
export const READY: ChibiPose = {
  x: 0,
  y: 4,
  lean: 10,
  twist: -10,
  head: 2,
  look: -2,
  footF: [9, 0, 4.6],
  footB: [-9, 0, 4.2],
  handF: [9, 10, 9],
  weapon: 45,
  roll: 35,
  yaw: -15,
  handB: [7, 10, 8],
  weaponB: 100,
  rollB: -10,
  yawB: 45,
  wind: 0.2,
  fx: { runeB: 0.3 },
};

/** Standing at ease: the sword hanging point down at her right side, the wand loose in her left hand. */
export const AT_EASE: ChibiPose = {
  x: 0,
  y: 1,
  lean: 2,
  twist: 6,
  tilt: -3,
  head: -2,
  look: 4,
  footF: [3, 0, 4.2],
  footB: [-4, 0, 3.6],
  handF: [3, 14, 7.5],
  weapon: 165,
  roll: 8,
  yaw: 12,
  handB: [4, 10, 7.5],
  weaponB: 30,
  rollB: 30,
  yawB: 10,
  wind: 0.06,
};

// ── Idle ─────────────────────────────────────────────────────────────────────────────────────

const idle = Array.from({ length: 8 }, (_, i): ChibiPose => {
  // A breath: everything above the knees settles one whole pixel for the second half of the loop
  // (whole pixels, so the hair does not shimmer), while the hair and coat sway slowly round and
  // she blinks once. Idly, she twirls the wand once round in her fingers (frames 2 to 5), its
  // crystal brightening as it turns.
  const out = i >= 4 ? 1 : 0;
  const twirl = i >= 2 && i <= 5;
  return pose(AT_EASE, {
    y: -0.4 + out,
    weaponB: twirl ? 30 + (i - 1) * 90 : 30 + Math.sin((2 * Math.PI * i) / 8) * 10,
    sway: Math.sin((2 * Math.PI * (i + 1)) / 8) * 0.22,
    phase: i / 8,
    wind: 0.06 + wave(i, 8) * 0.06,
    face: i === 6 ? 'closed' : 'stern',
    fx: { runeB: twirl ? 0.35 : 0.12 },
  });
});

// ── Battle ───────────────────────────────────────────────────────────────────────────────────

const BOUNCE = 8;
const bounce = (i: number): number => wave(((i % BOUNCE) + BOUNCE) % BOUNCE, BOUNCE);

const battle = Array.from({ length: BOUNCE }, (_, i): ChibiPose => {
  // Light on the balls of her feet: down on the beat and springing back, the head nodding a frame
  // behind, the hair and cloth lagging (lifting as she drops, settling as she rises), the wand's
  // crystal pulsing.
  const b = bounce(i);
  const lag = b - bounce(i - 1);
  return pose(READY, {
    y: 3 + b * 3,
    lean: 9 + b * 2,
    head: 1 + bounce(i - 1) * 3,
    handF: [9, 10 + b * 1.2, 9],
    weapon: 45 + b * 4,
    handB: [7, 10 + b, 8],
    weaponB: 100 + b * 6,
    wind: 0.2 + Math.max(0, lag) * 0.2,
    lift: lag * 0.45,
    sway: Math.sin((2 * Math.PI * (i - 1)) / BOUNCE) * 0.2,
    phase: i / BOUNCE,
    fx: { runeB: 0.25 + wave(i, BOUNCE) * 0.2 },
  });
});

/**
 * Back into the battle stance: k of the way from a pose to the first battle frame, then `over` on
 * top (pass `turn` for a pose that has spun round, and any effects: from k 0.5 they come from the
 * battle frame). The combo's recoveries and the skill and state clips that hand back to the
 * battle stance end with it, so the sword and wand are already where the loop holds them.
 */
export const settle = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(p, battle[0] as ChibiPose, k), over);

/**
 * Out of the battle stance: k of the way from the first battle frame to a pose, then `over` on
 * top. Clips the battle loop hands over to start with it, so their first frame carries the sword
 * on from where the loop holds it. Keep k at 0.5 or more: the face and effects then come from the
 * pose. Give the pose's angles on the side the swing goes round, since the angles blend straight.
 */
export const fromReady = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(battle[0] as ChibiPose, p, k), over);

// ── Move ─────────────────────────────────────────────────────────────────────────────────────

/** The stride: contact, down, passing, flight, then the same with the other leg. */
const STRIDE: { f: [number, number]; b: [number, number]; y: number }[] = [
  { f: [10, 0], b: [-8, -5.5], y: 2 },
  { f: [5.5, 0], b: [-6.5, -9], y: 3.4 },
  { f: [0, 0], b: [2, -7.5], y: 1 },
  { f: [-5.5, -1.5], b: [8, -3.5], y: -2.4 },
];

const move = Array.from({ length: 8 }, (_, i): ChibiPose => {
  const k = STRIDE[i % 4] as (typeof STRIDE)[number];
  const right = i < 4;
  const swing = Math.cos((2 * Math.PI * i) / 8);
  return {
    x: 2,
    y: k.y,
    lean: 20 + (i % 4 === 1 ? 2 : 0),
    twist: swing * 8,
    head: -8,
    look: -2,
    footF: right ? [k.f[0], k.f[1], 3.6] : [k.b[0], k.b[1], 3.6],
    footB: right ? [k.b[0], k.b[1], 3.4] : [k.f[0], k.f[1], 3.4],
    // The sword trails low behind her in her right hand; the wand leads in her left, pumping with the stride.
    handF: [-4 - swing * 3, 14 - Math.abs(swing) * 1.5, 9],
    weapon: -112 + swing * 6,
    roll: 0,
    yaw: -30,
    handB: [4 + swing * 6, 11 - Math.abs(swing) * 2, 8],
    weaponB: 105 + swing * 12,
    rollB: 10,
    yawB: 25,
    wind: 1,
    phase: i / 8,
    // The hair and coat swing from side to side with her shoulders, a frame behind them, so the
    // hair streams in loose S-curves to one side and then the other rather than standing round her
    // head in a tent.
    sway: Math.cos((2 * Math.PI * (i - 1.5)) / 8) * 0.5,
    fx: { speed: 0.7, dust: i % 4 === 0 ? 0.7 : 0, runeB: 0.2 },
  };
});

// ── The combo ────────────────────────────────────────────────────────────────────────────────

// atk1: up on her toes, the sword flung back high behind her right shoulder; then a long fencer's
// lunge as it comes down across to low in front on her left; the wand swings back for balance.
const A1_COCK = pose(READY, { x: -5, y: 1, lean: -14, twist: -42, head: 0, look: 14, footF: [11, -5, 4.8], footB: [-9, 0, 4.4], handF: [-10, -8, 13], weapon: -62, roll: 44, yaw: -8, big: 1.1, handB: [11, 6, 7], weaponB: 66, rollB: 0, yawB: 30, wind: 0.2, lift: 0.4, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.8, runeB: 0.3 } });
const A1_SWING = pose(READY, { x: 5, y: 3, lean: 12, twist: -2, head: 2, look: -2, footF: [19, -1, 5], footB: [-12, 0, 4.4], handF: [13, 1, 6], weapon: 80, roll: 26, yaw: -14, big: 1.25, handB: [2, 11, 10], weaponB: 150, rollB: 0, yawB: 20, wind: 0.8, phase: 0.25, face: 'shout', fx: { rune: 1 } });
const A1_HIT = pose(READY, { x: 11, y: 9, lean: 28, twist: 24, head: -4, look: -8, footF: [22, 0, 5.2], footB: [-15, 0, 4.4], handF: [17, 12, -3], weapon: 120, roll: 40, yaw: 0, big: 1.25, handB: [-6, 7, 13], weaponB: 220, rollB: 14, yawB: 0, wind: 1.1, lift: -0.1, phase: 0.4, face: 'shout', fx: { dust: 0.8, rune: 1 } });
const A1_FOLLOW = pose(A1_HIT, { y: 10, lean: 31, twist: 30, head: -4, handF: [15, 15, -5], weapon: 136, big: 1.14, wind: 1.15, lift: 0.35, phase: 0.55, face: 'grit', fx: { dust: 0.4, rune: 0.7 } });

/**
 * Where her first cut starts, by view, in degrees on screen (0 right, 90 up): where the sword was
 * flung back to, behind her side on, up beside her head toward the viewer, out to her right away
 * from him. `turn` is the way it then goes round to where the blade is now: over the top and down
 * ahead of her side on (-1, clockwise), the other way round away from the viewer.
 */
const CUTTING = {
  side: { from: 170, turn: -1 },
  front: { from: 142, turn: -1 },
  back: { from: -8, turn: 1 },
} as const;

/**
 * The great cut of her first blow, all one piece with the sword: the blade runs on past its point
 * as a blade of light, out to `reach` pixels from her hand, and the whole of what it has swept
 * trails off it, from the hilt outward where the blade is now, narrowing back round the way it
 * came to a point where it began (`CUTTING`). White-hot along its outer edge and up the blade, the
 * aura's violet within, deepening to twilight; its inner side is brushed out in streaks that lag
 * behind the blade. `spent` (0 to 1) wastes it away from its tail and its inner side, never from
 * the blade. Drawn on screen, so it opens out as broad in every view, and under the figure, so it
 * never crosses her; only the blade of light lies over the steel.
 */
const greatCut =
  (reach: number, spent = 0, star = 0): Extra =>
  (x) => {
    const { c, rig, aura, cam, hash } = x;
    const { from, turn } = CUTTING[cam.view];
    const G = x.proj(rig.weapon.o);
    const B = x.proj(x.tip);
    const now = (Math.atan2(G[1] - B[1], B[0] - G[0]) * 180) / Math.PI;
    // How far round it has come, the way it goes.
    const round = (((now - from) * turn) % 360 + 360) % 360;
    const steel = Math.hypot(B[0] - G[0], B[1] - G[1]);
    // The blade of light grows out of the steel from here, and the sweep trails off it from there on out.
    const root = Math.min(28, steel * 0.6);
    const hilt = Math.max(16, root + 2);
    const tones: readonly (readonly [number, RGB, number])[] = [
      [0.1, aura.hot, 1],
      [0.2, mixc(aura.hot, aura.core, 0.5), 1],
      [0.46, aura.core, 0.95],
      [0.74, mixc(aura.core, DUSK, 0.6), 0.88],
      [1, DUSK, 0.72],
    ];
    const R = Math.ceil(reach + 6);
    for (let py = Math.floor(G[1] - R); py <= G[1] + R; py++) {
      for (let px = Math.floor(G[0] - R); px <= G[0] + R; px++) {
        const dx = px + 0.5 - G[0];
        const dy = G[1] - py - 0.5;
        const r = Math.hypot(dx, dy);
        if (r > R || r < hilt) continue;
        // How far behind the blade this is, in degrees, and along the sweep: 0 its tail, 1 the blade.
        const behind = ((now - (Math.atan2(dy, dx) * 180) / Math.PI) * turn % 360 + 360) % 360;
        const t = 1 - behind / round;
        if (t < 0) continue;
        const out = reach * (0.88 + 0.12 * Math.sqrt(t));
        // Its inner side is brushed out in streaks, each starting a little later than the next one out.
        const lag = (t - spent * 0.45) / (1 - spent * 0.45) - 0.22 * hash(Math.floor(r / 3), 611) * (1 - t);
        if (lag <= 0) continue;
        const deep = (out - hilt) * Math.pow(lag, 1.7 + spent) * (1 - 0.6 * spent) + 1;
        const v = out - r;
        if (v < 0) {
          // A loose thread of light outside it.
          if (v < -0.045 * reach && v > -0.045 * reach - 1.4 && t > 0.12 && t < 0.93 && spent < 0.3) c.glow(px, py, aura.core, 0.85, true);
          continue;
        }
        if (v > deep) continue;
        // As hot up along the blade as along its outer edge.
        const q = Math.min(v / deep, 0.06 + (rad(behind) * r) / (reach * 0.34));
        const [, col, a] = tones.find(([to]) => q <= to) ?? (tones[tones.length - 1] as (typeof tones)[number]);
        c.glow(px, py, col, a * (1 - 0.3 * spent), true);
      }
    }
    // The blade of light, from halfway up the steel out to the end of the sweep.
    const d: Vec = [Math.cos(rad(now)), -Math.sin(rad(now))];
    const on = (r: number, w: number): Vec => [G[0] + d[0] * r - d[1] * w, G[1] + d[1] * r + d[0] * w];
    const under = cam.view === 'back';
    const edge = (s: number): Vec[] => [on(root, 0), on(lerp(root, reach, 0.35), s), on(reach, 0), on(lerp(root, reach, 0.35), -s)];
    const slim = 1 - 0.6 * spent;
    fillQuad(c, edge(7 * slim), aura.core, 1, under);
    fillQuad(c, edge(5 * slim), mixc(aura.core, aura.hot, 0.6), 1, under);
    fillQuad(c, edge(2.6 * slim), aura.hot, 1, under);
    glowLine(c, on(root, 0), on(reach, 0), aura.hot, 1, under);
    if (star) starburst(c, on(reach * 0.84, 0), star, aura.hot, aura.edge, 1, under);
    if (spent) return;
    // Sparks thrown on off the blade the way it was going, no further out than the sweep.
    for (let i = 0; i < 6; i++) {
      const r = reach * (0.7 + 0.28 * hash(i, 613));
      const ahead = (4 + 13 * hash(i, 614)) * turn;
      const at = (deg: number): Vec => [G[0] + Math.cos(rad(now + deg)) * r, G[1] - Math.sin(rad(now + deg)) * r];
      glowLine(c, at(ahead), at(ahead + (4 + 6 * hash(i, 615)) * turn), i % 3 ? aura.hot : aura.core, 0.9, under);
    }
  };

/** Her first cut on a pose (`greatCut`). */
const cut = (p: ChibiPose, reach: number, spent = 0, star = 0): ChibiPose => ({ ...p, fx: { ...p.fx, extra: withExtra(p, greatCut(reach, spent, star)) } });

const atk1: ChibiPose[] = [
  A1_COCK,
  cut(A1_SWING, 100),
  cut(A1_HIT, 92, 0, 1.2),
  cut(A1_FOLLOW, 92, 0.6),
  pose(A1_FOLLOW, { y: 9, lean: 26, twist: 20, head: -1, handF: [14, 14, -2], weapon: 126, big: 1.05, wind: 0.7, lift: 0.5, phase: 0.7, face: 'stern', fx: { rune: 0.4 } }),
  settle(A1_FOLLOW, 0.55, { big: 1, wind: 0.4, lift: 0.3, phase: 0.85, face: 'stern', fx: { runeB: 0.25 } }),
  settle(A1_FOLLOW, 0.88, { big: 1, wind: 0.26, lift: 0.08, phase: 1, fx: { runeB: 0.3 } }),
];

// atk2: a flat backhand sweep from behind her on her left, round in front of her to out behind on
// her right. She coils for it with her chest turned well away from the foe and the blade drawn back
// high across her body, up and back over her left shoulder; it carries her round after it, her
// arms flung wide.
const A2_COCK = pose(READY, { x: -3, y: 7, lean: 2, twist: -44, turn: -26, head: 2, look: 22, footF: [12, 0, 5], footB: [-10, 0, 4.6], handF: [-1, -1, -8], weapon: -72, roll: -36, yaw: -10, big: 1.1, handB: [-4, 10, 12], weaponB: 200, rollB: 20, yawB: 0, wind: 0.25, lift: 0.2, sway: -0.5, phase: 0.1, face: 'grit', fx: { rune: 0.9 } });
const A2_SWING = pose(READY, { x: 6, y: 5, lean: 14, twist: 0, turn: -6, head: 2, look: 0, footF: [19, 0, 5.2], footB: [-12, 0, 4.6], handF: [15, 7, 3], weapon: 90, roll: 4, yaw: -10, big: 1.26, handB: [-4, 9, 13], weaponB: 215, rollB: 20, yawB: 0, wind: 0.8, flare: 0.3, sway: -0.5, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 0.5 } });
const A2_HIT = pose(READY, { x: 8, y: 6, lean: 12, twist: 30, turn: 8, head: 0, look: -18, footF: [20, 0, 5.4], footB: [-13, 0, 4.6], handF: [8, 6, 16], weapon: 90, roll: 0, yaw: 84, big: 1.3, handB: [4, 7, 14], weaponB: 90, rollB: 0, yawB: 70, wind: 0.9, flare: 0.5, lift: 0.2, sway: 0.7, phase: 0.4, face: 'shout', fx: { impact: 0.9, rune: 1, dust: 0.8 } });
const A2_FOLLOW = pose(A2_HIT, { twist: 38, turn: 14, look: -26, handF: [3, 6, 17], weapon: 92, yaw: 112, big: 1.15, wind: 0.8, lift: 0.4, sway: 0.8, phase: 0.55, face: 'grit', fx: { rune: 0.7, dust: 0.3 } });

/**
 * A flat sweep's swoosh: a level arc round her at the sword's height from the hips up (fx `ring`),
 * from where the sword pointed at the start of the swing (`from`, degrees round her: -90 her left,
 * 90 her right) to where it points now, so it stays level in every view instead of folding up edge
 * on. It is flung far past the blade, as far as the cut reaches, and tipped by `tilt` degrees; the
 * blade itself gleams over it (`gleam`), so the cut reads as the sword at the arc's leading end
 * rather than a hoop round her.
 */
const sweep = (p: ChibiPose, from: number, o: { height?: number; tilt?: number; alpha?: number } = {}): ChibiPose => ({ ...p, fx: { ...p.fx, ring: { from, to: (p.turn ?? 0) + (p.yaw ?? 0), height: 33, radius: 110, ...o }, extra: withExtra(p, both(deepen, gleam)) } });

/** The blade's cutting edge gleaming white over a swoosh: a white-hot line down it with the aura's violet beside it. */
const gleam: Extra = (x) => {
  const w = x.rig.weapon;
  const a = x.proj(add3(w.o, w.u, 10));
  const b = x.proj(x.tip);
  glowLine(x.c, [a[0], a[1] + 1], [b[0], b[1] + 1], x.aura.core, 0.9);
  glowLine(x.c, a, b, x.aura.hot, 1);
};

const atk2: ChibiPose[] = [
  A2_COCK,
  sweep(A2_SWING, -170, { tilt: -7 }),
  sweep(A2_HIT, -165, { tilt: -7 }),
  sweep(A2_FOLLOW, -70, { tilt: -7, alpha: 0.6 }),
  pose(A2_FOLLOW, { twist: 26, turn: 8, handF: [6, 8, 14], weapon: 80, yaw: 78, roll: 14, big: 1.05, wind: 0.55, lift: 0.45, sway: 0.5, phase: 0.7, face: 'stern', fx: { rune: 0.4 } }),
  settle(A2_FOLLOW, 0.55, { big: 1, wind: 0.35, lift: 0.3, phase: 0.85, face: 'stern', fx: { runeB: 0.25 } }),
  settle(A2_FOLLOW, 0.88, { big: 1, wind: 0.24, lift: 0.08, phase: 1, fx: { runeB: 0.3 } }),
];

// ── atk3: the crescent wave ──────────────────────────────────────────────────────────────────

/**
 * A crescent wave of force flying ahead of her, `d` pixels out from her hips, `k` its strength
 * (1 as it leaves the blade, thinning and shrinking as it fades: it is never see-through, so it
 * reads on any floor): a great crescent, near as tall as she is, bowed the way it flies, with a
 * white-hot cutting edge, the aura's violet body, twilight within and a pale cyan rim, as the
 * game's own wave is drawn, and a second thinner one chasing it. As a
 * sprite artist would, it is drawn opened out on screen in every view (a flat crescent lying level
 * would show only as a sliver): side on it bows ahead of her at the sword's height; toward the
 * viewer it is a broad smile of light sliding down the screen from her knees; away from the viewer
 * it is an arch climbing beyond her head. It is always painted over her.
 */
const crescentWave =
  (d: number, k: number): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const fv = cam.vec([1, 0, 0]);
    const fl = Math.hypot(fv[0], fv[1]);
    const side = fl > 0.45;
    const away = !side && fv[1] < 0;
    // Where it is: side on at the sword's height; toward the viewer low, clear of her face and
    // hands; away from him lifted beyond her head.
    const h = side ? 32 : away ? 66 + d * 0.16 : 14 - d * 0.06;
    const C = x.proj([rig.pelvis.o[0] + d, h, rig.pelvis.o[2]]);
    const dir: Vec = side ? [fv[0] / fl, fv[1] / fl] : [0, away ? -1 : 1];
    const across: Vec = [-dir[1], dir[0]];
    const R0 = (side ? 34 + d * 0.06 : away ? 27 + d * 0.04 : 30 + d * 0.08) * (0.72 + 0.28 * k);
    const wide = side ? 1.12 : 1.5;
    const thick = 0.35 + 0.65 * k;
    // One crescent, its middle `behind` pixels back from the front one's and `size` of its size.
    const moon = (behind: number, size: number, bands: readonly (readonly [number, number, RGB])[]): ((t: number, f: number) => Vec) => {
      const R = R0 * size;
      const at = (t: number, f: number): Vec => {
        const a = rad(lerp(-78, 78, t));
        // f: 0 the leading (outer) edge, 1 the inner edge; the inner arc is smaller and set back.
        const r = R * (1 - 0.34 * f * thick);
        const back = R * 0.55 + R * 0.12 * f * thick + behind;
        const along = Math.cos(a) * r - back;
        const off = Math.sin(a) * r * wide;
        return [C[0] + dir[0] * along + across[0] * off, C[1] + dir[1] * along + across[1] * off];
      };
      const n = 36;
      // Thickest in the middle, tapering to points at its horns.
      const th = (t: number): number => Math.pow(Math.sin(Math.PI * t), 0.7);
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n;
        for (const [f0, f1, col] of bands) fillQuad(c, [at(t0, f0 * th(t0)), at(t1, f0 * th(t1)), at(t1, f1 * th(t1)), at(t0, f1 * th(t0))], col, 1, false);
      }
      return at;
    };
    const pale = mixc(aura.hot, aura.core, 0.5);
    if (k > 0.5) moon(R0 * 0.52, 0.74, [[0, 0.16, pale], [0.16, 0.5, aura.core]]);
    const at = moon(0, 1, [
      [0, 0.2, aura.hot],
      [0.2, 0.34, pale],
      [0.34, 0.68, aura.core],
      [0.68, 0.9, mixc(aura.core, DUSK, 0.7)],
      [0.9, 1, aura.edge],
    ]);
    // Side on, streaks trail behind it.
    if (!side) return;
    for (let i = 0; i < 7; i++) {
      const p = at(0.14 + i * 0.12, 1);
      const len = (10 + (i % 3) * 8) * k;
      glowLine(c, p, [p[0] - dir[0] * len, p[1] - dir[1] * len], i % 2 ? aura.core : aura.edge, 0.9, false);
    }
  };

const lerp3v = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Fills a screen quad on an effects layer. */
function fillQuad(c: FxContext['c'], q: readonly Vec[], col: RGB, a: number, under: boolean): void {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of q) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const xs: number[] = [];
    for (let i = 0; i < q.length; i++) {
      const p = q[i] as Vec;
      const r = q[(i + 1) % q.length] as Vec;
      const yy = y + 0.5;
      if ((p[1] <= yy && r[1] > yy) || (r[1] <= yy && p[1] > yy)) xs.push(p[0] + ((yy - p[1]) / (r[1] - p[1])) * (r[0] - p[0]));
    }
    xs.sort((m, n) => m - n);
    for (let j = 0; j + 1 < xs.length; j += 2) for (let x = Math.ceil((xs[j] as number) - 0.5); x <= Math.floor((xs[j + 1] as number) - 0.5); x++) c.glow(x, y, col, clamp(a, 0, 1), under);
  }
}

/** Sparks the wand sheds onto the blade as it charges it: motes drawn from the wand's tip along the sword (k 0 to 1). */
const charge =
  (k: number): ((x: FxContext) => void) =>
  (x) => {
    const { c, rig, aura, tipB, hash } = x;
    const w = rig.weapon;
    for (let i = 0; i < 7; i++) {
      const t = (k * 0.8 + i / 7) % 1;
      const on = add3(w.o, w.u, 10 + hash(i, 5) * 30);
      const p = x.proj(lerp3v(tipB, on, t));
      const col = i % 3 === 0 ? aura.hot : i % 3 === 1 ? aura.core : aura.edge;
      c.glow(p[0], p[1], col, 0.9 * Math.sin(Math.PI * t));
      c.glow(p[0] + 1, p[1], aura.core, 0.5 * Math.sin(Math.PI * t));
    }
  };

// One wind-up frame (a basic attack has no wind-up on the server, so the game's own wave flies at
// once): the wand charges the blade as she coils right round to her right. Then the sweep, off a
// long lunge, its blade blazing, round to far behind her on her left throws the wave off its point;
// the wave flies nearly three tiles and thins away as the game's projectile takes over.
const A3_COIL = pose(READY, { x: -5, y: 9, lean: 2, twist: 40, turn: 8, head: 2, look: -24, footF: [11, 0, 5.2], footB: [-13, 0, 4.6], handF: [-7, 11, 13], weapon: 98, roll: -6, yaw: 122, big: 1.14, handB: [8, 6, 3], weaponB: 70, rollB: 0, yawB: -40, wind: 0.2, lift: 0.25, sway: -0.5, phase: 0.1, face: 'grit', fx: { rune: 1.2, runeB: 1.2, aura: 0.5, extra: charge(0.5) } });
const A3_SWEEP = pose(READY, { x: 8, y: 9, lean: 22, twist: 2, turn: 0, head: 0, look: -2, footF: [21, 0, 5.4], footB: [-14, 0, 4.6], handF: [17, 8, 3], weapon: 92, roll: -4, yaw: -6, big: 1.3, handB: [-3, 8, 13], weaponB: 210, rollB: 20, yawB: 0, wind: 1, flare: 0.3, sway: 0.4, phase: 0.3, face: 'shout', fx: { rune: 1.2, aura: 0.6, dust: 1, extra: crescentWave(66, 1) } });
const A3_RELEASE = pose(A3_SWEEP, { x: 11, y: 11, lean: 25, twist: -30, turn: -6, head: 2, look: 14, footF: [23, 0, 5.6], footB: [-15, 0, 4.6], handF: [11, 9, -9], weapon: 92, yaw: -86, big: 1.26, handB: [-7, 8, 14], wind: 1.05, lift: 0.2, sway: -0.6, phase: 0.45, fx: { rune: 1, aura: 0.45, dust: 0.8, extra: crescentWave(98, 0.8) } });
const A3_FLY = pose(A3_RELEASE, { y: 11.5, lean: 26, twist: -36, handF: [8, 10, -11], yaw: -104, big: 1.12, wind: 0.9, lift: 0.4, sway: -0.7, phase: 0.6, face: 'grit', fx: { rune: 0.7, dust: 0.3, extra: crescentWave(126, 0.35) } });

const atk3: ChibiPose[] = [
  A3_COIL,
  sweep(A3_SWEEP, 150, { height: 30, tilt: 6 }),
  sweep(A3_RELEASE, 150, { height: 29, tilt: 6 }),
  sweep(A3_FLY, 40, { height: 29, tilt: 6, alpha: 0.6 }),
  pose(A3_FLY, { y: 9, lean: 19, twist: -24, turn: -3, handF: [10, 11, -7], weapon: 86, yaw: -70, roll: 10, big: 1.05, wind: 0.55, lift: 0.5, sway: -0.4, phase: 0.75, face: 'stern', fx: { rune: 0.4 } }),
  pose(A3_FLY, { y: 7.5, lean: 15, twist: -12, turn: 0, handF: [11, 11, 1], weapon: 70, yaw: -34, roll: 24, big: 1, handB: [3, 10, 10], weaponB: 150, wind: 0.35, lift: 0.35, sway: -0.2, phase: 0.85, face: 'stern', fx: { rune: 0.3 } }),
  settle(A3_FLY, 0.45, { turn: 0, big: 1, wind: 0.3, lift: 0.25, phase: 0.95, face: 'stern', fx: { runeB: 0.2 } }),
  settle(A3_FLY, 0.75, { turn: 0, big: 1, wind: 0.26, lift: 0.12, phase: 1.05, fx: { runeB: 0.25 } }),
  settle(A3_FLY, 0.93, { turn: 0, big: 1, wind: 0.24, lift: 0.05, phase: 1.15, fx: { runeB: 0.3 } }),
];

/** The core clips' poses, by clip. */
export const CORE_MOVES = { idle, battle, move, atk1, atk2, atk3 };

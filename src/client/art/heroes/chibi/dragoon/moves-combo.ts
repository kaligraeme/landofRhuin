/**
 * The Dragoon's basic attack: a combo of five named hits, each a clip of its own in the chibi pose
 * format (rig.ts, ChibiPose). The server lands the blow as the swing starts, so every clip strikes
 * on the first frame after its wind-up. Each hit goes its own way, so it can be told from the
 * figure alone, and the five grow heavier toward the last.
 *
 *   atk1   7  (1 wind-up) Lance Thrust: a quick low jab, the hands slid back and the point dropped
 *             to the hip, then snapped out at hip height with a stamp of the lead foot, a short drill
 *   atk2   8  (1 wind-up) Rising Talon: crouched, the head low by the right foot, then swept up
 *             across the front to high on the left as the body rises and leans back, a claw of violet
 *             light behind it whose tip curls over past the point
 *   atk3   8  (1 wind-up) Haft Sweep: wound round to the left, the haft held long and level at the
 *             waist, then swept through 200 degrees to the right, the body turning with it, a thin
 *             flat fan ruled with lines of light under the whole haft. It runs the other way from
 *             Sweeping Strike, and higher off the floor
 *   atk4  10  (1 wind-up) Fang Flurry: three quick thrusts, high, low and between, each leaving a
 *             fang of light hanging, so that all three show at the last and longest
 *   atk5  10  (2 wind-up) Wyrmfall: a low leap, the lance drawn back overhead, then driven down
 *             into the floor ahead in a deep lunge, a ridge of violet shards breaking out of the
 *             floor along the line beyond it
 *
 * The trails are painted in the design's aura, as the thrusts' streaks and drill in moves-core.ts.
 */
import type { RGB, Vec } from '../../paint.js';
import { DUST, DUST_DARK, glowLine, puff } from '../fx.js';
import { mixc, scanPoly } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, lerp3, mix, pose, type V3 } from '../rig.js';
import { alongOf, both, drill, flash, fromReady, headUp, ownFrame, READY, RING_VIOLET, settle, thrust, withExtra } from './moves-core.js';

// ── Trails of the combo's own ────────────────────────────────────────────────────────────────

/** A band along a sliver of light: from and to across it (-1 one edge, 0 its line, 1 the other edge), its colour and its strength. */
type Band = readonly [number, number, RGB, number];

/**
 * A sliver of light along a screen path, `half(t)` wide to either side of it (t 0 its start, 1 its
 * end, by length), painted in `bands` across its width, `fade(t)` its strength along it; `under(i)`
 * says whether its i-th stretch lies behind the figure.
 */
function sliver(x: FxContext, path: readonly Vec[], half: (t: number) => number, bands: readonly Band[], fade: (t: number) => number, under: (i: number) => boolean): void {
  const n = path.length - 1;
  const run = [0];
  for (let i = 1; i <= n; i++) run.push((run[i - 1] as number) + Math.hypot((path[i] as Vec)[0] - (path[i - 1] as Vec)[0], (path[i] as Vec)[1] - (path[i - 1] as Vec)[1]));
  const ts = run.map((r) => r / (run[n] || 1));
  const at = (i: number, s: number): Vec => {
    const p = path[i] as Vec;
    const a = path[Math.max(0, i - 1)] as Vec;
    const b = path[Math.min(n, i + 1)] as Vec;
    const h = (half(ts[i] as number) * s) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    return [p[0] - (b[1] - a[1]) * h, p[1] + (b[0] - a[0]) * h];
  };
  for (let i = 0; i < n; i++) {
    const k = fade(((ts[i] as number) + (ts[i + 1] as number)) / 2);
    for (const [s0, s1, col, a] of bands) scanPoly([at(i, s0), at(i + 1, s0), at(i + 1, s1), at(i, s1)], x.c.w, x.c.h, (px, py) => x.c.glow(px, py, col, a * k, under(i)));
  }
}

/** The white-hot of a trail at strength k: it cools to the aura's violet as the trail fades, so it never greys. */
const heat = (x: FxContext, k: number): RGB => mixc(x.aura.core, x.aura.hot, clamp(k * 1.25 - 0.25, 0, 1));

/** The path of a point on the lance (`back` short of its tip) through a run of poses, `n` steps of it, in the turn-0 frame. */
const track = (at: (t: number) => ChibiPose, back: number, n: number): V3[] => Array.from({ length: n + 1 }, (_, i) => alongOf(at(i / n), back));

/** The smooth curve through three points in turn, the middle one at `m` of the way, as `n` steps of it. */
const curve = (a: V3, b: V3, c: V3, m = 0.5, n = 32): V3[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const ka = ((t - m) * (t - 1)) / m;
    const kb = (t * (t - 1)) / (m * (m - 1));
    const kc = (t * (t - m)) / (1 - m);
    return [a[0] * ka + b[0] * kb + c[0] * kc, a[1] * ka + b[1] * kb + c[1] * kc, a[2] * ka + b[2] * kb + c[2] * kc];
  });

/**
 * A claw of violet light along a cut's path (in hero space, stopping at the floor), from `from` to
 * `to` of the way along it, strength k: pointed at its foot, `width` pixels broad past its middle
 * and pointed again at its head, which runs on `hook` pixels past the path, curling over ever
 * tighter the way the path turns. Its outer edge is white-hot with a pale lilac line outside it; it
 * fades inward through violet and back toward its foot.
 */
const claw =
  (along: readonly V3[], from: number, to: number, k: number, width: number, hook: number) =>
  (x: FxContext): void => {
    const n = along.length - 1;
    const floor = (p: V3): V3 => [p[0], Math.max(0.5, p[1]), p[2]];
    const [A, B, C] = [0, 0.5, 1].map((t) => x.proj(floor(along[Math.round(t * n)] as V3))) as [Vec, Vec, Vec];
    const way = (B[0] - A[0]) * (C[1] - B[1]) - (B[1] - A[1]) * (C[0] - B[0]) < 0 ? -1 : 1;
    const part = along.slice(Math.round(from * n), Math.round(to * n) + 1).map(floor);
    const path = part.map((p) => x.proj(p));
    const m = path.length - 1;
    let p = path[m] as Vec;
    const q = path[m - 1] as Vec;
    let a = Math.atan2(p[1] - q[1], p[0] - q[0]);
    if (hook > 0) {
      for (let i = 1; i <= 12; i++) {
        a += way * (0.05 + 0.021 * i);
        p = [p[0] + (Math.cos(a) * hook) / 12, p[1] + (Math.sin(a) * hook) / 12];
        path.push(p);
      }
    }
    const bands: Band[] = [
      [-0.16 * way, 0, mixc(RING_VIOLET, x.aura.edge, clamp(k, 0, 1)), 0.55],
      [0, 0.14 * way, heat(x, k), 1],
      [0.14 * way, 0.52 * way, RING_VIOLET, 0.85],
      [0.52 * way, way, x.aura.core, 0.45],
    ];
    const half = (t: number): number => width * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.1)), 0.85);
    sliver(x, path, half, bands, (t) => k * (0.35 + 0.65 * Math.min(1, t * 1.6)), (i) => x.behind(part[Math.min(m, i)] as V3));
  };

// ── 1. Lance Thrust ──────────────────────────────────────────────────────────────────────────

// The hands slide back to the rear hip and the point drops level with the hip; then it snaps out at
// hip height, the lead foot stamping forward, the lead hand sliding up the haft: a white-hot flash
// at the point, streaks behind it and a short drill off it.
const A1_DRAW = pose(READY, { x: -9, y: 9, lean: -4, twist: 36, big: 1.08, head: headUp(4, 4), look: -6, footF: [-13, 0, 5], footB: [8, -1, 5.4], handF: [-12, 21, 8], weapon: 86, yaw: -30, grip: -8, grip2: 12, wind: 0.3, lift: 0.1, sway: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.6 } });
const A1_HIT = pose(READY, { x: 13, y: 12, lean: 26, twist: 6, head: headUp(26), look: -2, footF: [-15, 0, 5], footB: [27, 0, 5.8], handF: [12, 17, 5], weapon: 92, yaw: -26, big: 1.28, grip: -16, grip2: 24, wind: 1.2, phase: 0.3, face: 'shout', fx: { rune: 1, dust: 1, pierce: { k: 0, len: 70, width: 26 } } });
const A1_HOLD = pose(A1_HIT, { x: 14, y: 13, lean: 28, head: headUp(28), big: 1.2, wind: 1.3, lift: 0.15, phase: 0.45, face: 'grit', fx: { rune: 0.7, dust: 0.5, pierce: { k: 0.35, len: 74, width: 26 } } });

const atk1: ChibiPose[] = [
  fromReady(A1_DRAW, 0.85),
  drill(withExtra(thrust(A1_HIT, 1, 3, 24), flash(0.9)), 1.1, 0.15, 20, 6),
  drill(thrust(A1_HOLD, 0.45, 3, 24), 0.75, 0.4, 22, 6.5),
  pose(A1_HOLD, { x: 8, y: 10, lean: 18, head: headUp(18), handF: [6, 18, 6], weapon: 90, big: 1.08, grip: -12, grip2: 20, wind: 0.7, lift: 0.4, phase: 0.6, face: 'stern', fx: { rune: 0.4, pierce: { k: 0.7, len: 74, width: 26 } } }),
  settle(A1_HOLD, 0.5, { wind: 0.68, lift: 0.25, phase: 0.75, face: 'stern', fx: undefined }),
  settle(A1_HOLD, 0.8, { wind: 0.75, lift: 0.1, phase: 0.9, fx: undefined }),
  settle(A1_HOLD, 0.94, { wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 2. Rising Talon ──────────────────────────────────────────────────────────────────────────

// Low: crouched over the front knee, the head just off the floor out by the right foot. Then up
// across the front, past shoulder height on the first frame, to high over the left shoulder, the
// haft tilted out to the left, clear of the face; the talon fades from its foot up.
const A2_LOW = pose(READY, { x: -2, y: 13, lean: 20, twist: 14, head: headUp(20, 4), look: -4, footF: [-13, 0, 5.4], footB: [11, 0, 5.8], handF: [6, 16, 11], weapon: 110, roll: 0, yaw: 32, grip: -4, grip2: 12, wind: 0.3, lift: 0.1, sway: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.7 } });
const A2_RISE = pose(READY, { x: 4, y: 5, lean: 6, twist: 4, head: headUp(6, 0), look: -4, footF: [-12, 0, 5.2], footB: [14, 0, 5.6], handF: [8, 10, 5], weapon: 62, roll: -14, yaw: -22, grip: -8, grip2: 10, wind: 0.7, lift: -0.2, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 0.6 } });
const A2_HIGH = pose(READY, { x: 5, y: 1, lean: -8, twist: -4, head: headUp(-8, -5), look: -4, footF: [-9, 0, 5.2], footB: [12, 0, 5.6], handF: [9, 5, 1], weapon: 20, roll: -32, yaw: 0, grip: -10, grip2: 6, wind: 0.5, lift: -0.4, phase: 0.4, face: 'shout', fx: { rune: 1 } });

/** The path of the rising point, a pixel or two outside it. */
const TALON = curve(alongOf(A2_LOW, -3), alongOf(A2_RISE, -6), alongOf(A2_HIGH, -5), 0.56);
/** The talon: the trail the point leaves from `from` to `to` of its way up, strength k, its tip curled over `hook` pixels past it. */
const talon = (from: number, to: number, k: number, hook = 26): ((x: FxContext) => void) => claw(TALON, from, to, k, 14, hook);

const atk2: ChibiPose[] = [
  fromReady(A2_LOW, 0.92),
  withExtra(A2_RISE, talon(0, 0.6, 1, 14)),
  withExtra(A2_HIGH, talon(0.08, 1, 1)),
  withExtra(pose(A2_HIGH, { y: 0.4, lean: -9, handF: [8, 4.5, 1], weapon: 13, wind: 0.35, lift: 0.2, phase: 0.55, face: 'grit', fx: { rune: 0.8 } }), talon(0.25, 1, 0.8, 30)),
  withExtra(pose(A2_HIGH, { y: 2, lean: -4, head: headUp(-4, -2), handF: [6, 8, 2], weapon: 22, grip: -9, grip2: 9, wind: 0.4, lift: 0.4, phase: 0.7, face: 'stern', fx: { rune: 0.5 } }), talon(0.5, 1, 0.4, 32)),
  settle(A2_HIGH, 0.55, { wind: 0.6, lift: 0.3, phase: 0.8, face: 'stern', fx: undefined }),
  settle(A2_HIGH, 0.8, { wind: 0.72, lift: 0.15, phase: 0.9, fx: undefined }),
  settle(A2_HIGH, 0.94, { wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 3. Haft Sweep ────────────────────────────────────────────────────────────────────────────

/**
 * The sweep: the lance held long, both hands toward its butt, level across the body at the waist;
 * `sweep` is where the lance's head points, in degrees round the body in the turn-0 frame (-90 to
 * the left, 0 ahead, 90 to the right). The body turns with it, the face turned back to the foe.
 */
const level = (sweep: number, over: Partial<ChibiPose> = {}): ChibiPose => {
  const turn = sweep * 0.42;
  return pose(READY, {
    x: 2,
    y: 7,
    lean: 8,
    twist: (sweep - turn) * 0.16,
    turn,
    head: 2,
    look: -turn * 0.8,
    footF: [-10, 0, 7.5],
    footB: [11, 0, 7.5],
    handF: [8, 15, 3],
    weapon: 95,
    roll: 0,
    yaw: sweep - turn,
    grip: -14,
    grip2: -4,
    wind: 0.5,
    flare: 0.6,
    face: 'shout',
    ...over,
  });
};

/** Where the sweep starts and ends, in degrees round the body. */
const A3_FROM = -105;
const A3_TO = 100;
/** The points along the haft that rule the fan (how far short of the lance's point), and their paths through the whole sweep. */
const A3_BACKS = [-3, 12, 26, 40, 52];
const A3_TRACKS = A3_BACKS.map((back) => track((t) => level(lerp(A3_FROM, A3_TO, t)), back, 41));

/**
 * The broad, flat fan the whole haft sweeps, from `from` to `to` degrees round, strength k: a
 * thin sheet of violet between the hands and the point, brightest just behind the haft, ruled with
 * lines of light that follow points along the haft, the outermost the heaviest, each starting at a
 * place of its own. The part behind the body goes under the figure.
 */
const fan =
  (from: number, to: number, k: number) =>
  (x: FxContext): void => {
    const n = (A3_TRACKS[0] as V3[]).length - 1;
    const i0 = Math.round(clamp((from - A3_FROM) / (A3_TO - A3_FROM), 0, 1) * n);
    const i1 = Math.round(clamp((to - A3_FROM) / (A3_TO - A3_FROM), 0, 1) * n);
    if (i1 - i0 < 1) return;
    const lines = A3_TRACKS.map((tr) => tr.slice(i0, i1 + 1).map((p) => ownFrame(x, p)));
    const mid = x.depth(x.rig.pelvis.o);
    const m = i1 - i0;
    const outer = lines[0] as V3[];
    const inner = lines[lines.length - 1] as V3[];
    const under = (i: number): boolean => x.depth(outer[Math.min(m, i)] as V3) < mid - 1;
    for (let i = 0; i < m; i++) {
      const t = (i + 1) / m;
      const near = Math.max(0, 1 - (m - 1 - i) / 7);
      const quad = [outer[i], outer[i + 1], inner[i + 1], inner[i]].map((p) => x.proj(p as V3));
      scanPoly(quad, x.c.w, x.c.h, (px, py) => x.c.glow(px, py, x.aura.core, k * (0.04 + 0.26 * Math.pow(t, 1.5) + 0.25 * near * near), under(i)));
    }
    lines.forEach((l, j) => {
      const path = l.map((p) => x.proj(p));
      if (j === 0) {
        const bands: Band[] = [
          [-1, -0.4, x.aura.edge, 0.8],
          [-0.4, 0.4, heat(x, k), 1],
          [0.4, 1, RING_VIOLET, 0.9],
        ];
        sliver(x, path, (t) => 0.8 + 1.1 * t, bands, (t) => k * (0.2 + 0.8 * t), under);
        return;
      }
      const start = 0.12 + 0.4 * x.hash(j, 211);
      for (let i = Math.floor(start * m); i < m; i++) {
        const f = clamp(((i + 0.5) / m - start) / (1 - start), 0, 1);
        glowLine(x.c, path[i] as Vec, path[i + 1] as Vec, f > 0.7 ? x.aura.edge : RING_VIOLET, k * 0.8 * (0.2 + 0.8 * f), under(i));
      }
    });
  };

// On its way back to the stance the point is brought straight over to the left, so the haft shows on
// a diagonal rather than end on toward the viewer.
const atk3: ChibiPose[] = [
  fromReady(level(A3_FROM, { y: 9, lean: 10, handF: [5, 15, 3], wind: 0.3, flare: 0.1, sway: 0.3, face: 'grit', fx: { rune: 0.7 } }), 0.9),
  level(-30, { phase: 0.15, sway: -0.3, fx: { rune: 1, dust: 0.5, extra: fan(A3_FROM, -30, 1) } }),
  level(38, { phase: 0.3, wind: 0.7, flare: 0.8, sway: -0.5, fx: { rune: 1, dust: 0.7, extra: fan(A3_FROM, 38, 1) } }),
  level(88, { phase: 0.45, wind: 0.7, flare: 0.9, sway: -0.6, fx: { rune: 1, extra: fan(-60, 88, 1) } }),
  level(A3_TO, { y: 7.6, phase: 0.6, wind: 0.5, flare: 0.6, sway: -0.3, face: 'grit', fx: { rune: 0.6, extra: fan(10, A3_TO, 0.6) } }),
  settle(level(A3_TO), 0.45, { phase: 0.72, flare: 0.3, face: 'stern', fx: { extra: fan(55, A3_TO, 0.3) } }),
  settle(level(A3_TO), 0.78, { yaw: -40, phase: 0.86, wind: 0.7, fx: undefined }),
  settle(level(A3_TO), 0.94, { phase: 1, wind: 0.78, fx: undefined }),
];

// ── 4. Fang Flurry ───────────────────────────────────────────────────────────────────────────

// Drawn back at chest height, then out three times: chest high, down at a foe's shin, and between
// them from the butt end in a longer lunge. The thrusts fan out a little to the side as well, so
// their fangs lie apart toward the viewer and away.
const A4_DRAW = pose(READY, { x: -4, y: 5, lean: 2, twist: 30, head: headUp(2, 4), look: -6, footF: [-13, 0, 5], footB: [9, 0, 5.4], handF: [-13, 9, 9], weapon: 84, yaw: -32, grip: -6, grip2: 14, wind: 0.3, lift: 0.1, sway: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.7 } });
const A4_HIGH = pose(READY, { x: 4, y: 5, lean: 12, twist: 16, head: headUp(12), look: -6, footF: [-13, 0, 5], footB: [15, 0, 5.6], handF: [4, 7, 7], weapon: 82, yaw: -44, grip: -20, grip2: 12, wind: 0.7, phase: 0.2, face: 'shout', fx: { rune: 1 } });
const A4_LOW = pose(READY, { x: 6, y: 11, lean: 18, twist: 14, head: headUp(18), look: -6, footF: [-13, 0, 5], footB: [18, 0, 5.8], handF: [3, 19, 8], weapon: 99, yaw: -26, grip: -20, grip2: 12, wind: 0.8, phase: 0.4, face: 'shout', fx: { rune: 1 } });
const A4_MID = pose(READY, { x: 10, y: 9, lean: 20, twist: 12, head: headUp(20), look: -6, footF: [-12, 0, 5], footB: [21, 0, 5.8], handF: [6, 13, 7], weapon: 90, yaw: -34, grip: -26, grip2: 12, wind: 1, phase: 0.6, face: 'shout', fx: { rune: 1, dust: 0.7 } });

/** Drawn back between two thrusts, the hands at the rear hip, the point halfway from the one to the next. */
const recoil = (a: ChibiPose, b: ChibiPose, over: Partial<ChibiPose>): ChibiPose => pose(mix(a, b, 0.5), { handF: [-7, 14, 8], twist: 20, grip: -10, grip2: 16, face: 'grit', fx: { rune: 0.9 }, ...over });

/**
 * A fang: the streak a thrust of the flurry leaves, from `back` behind the point to `ahead` past it,
 * `half` pixels to either side at its broadest near its root and narrowing to a sharp tip, its
 * middle arched `bend` pixels up (or down): violet, with a white-hot line down it toward the tip. The
 * high fang arches up and the low one down, like the teeth of two jaws. It hangs where the thrust
 * went while the next one goes out.
 */
const fang = (of: ChibiPose, back: number, ahead: number, bend: number, half: number): ((k: number) => (x: FxContext) => void) => {
  const a = alongOf(of, back);
  const b = alongOf(of, -ahead);
  return (k) => (x) => {
    const path: Vec[] = [];
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      path.push(x.proj(add3(lerp3(a, b, t), [0, 1, 0], bend * 4 * t * (1 - t))));
    }
    const bands: Band[] = [
      [-1, -0.62, x.aura.core, 0.9],
      [-0.62, 0.62, RING_VIOLET, 0.95],
      [0.62, 1, x.aura.core, 0.9],
    ];
    const wide = (t: number): number => half * Math.pow(Math.min(1, t * 3.5), 0.7) * Math.pow(1 - t, 0.75);
    sliver(x, path, wide, bands, (t) => k * Math.min(1, 0.15 + t * 1.6), () => x.behind(b));
    sliver(x, path, wide, [[-0.22, 0.22, heat(x, k), 1]], (t) => k * clamp(t * 2.4 - 0.5, 0, 1), () => x.behind(b));
  };
};
const FANG_HIGH = fang(A4_HIGH, 46, 26, 7, 5.5);
const FANG_LOW = fang(A4_LOW, 46, 26, -7, 5.5);
const FANG_MID = fang(A4_MID, 52, 34, 0, 6.5);

const atk4: ChibiPose[] = [
  fromReady(A4_DRAW, 0.88),
  withExtra(A4_HIGH, both(FANG_HIGH(1), flash(0.6))),
  withExtra(recoil(A4_HIGH, A4_LOW, { phase: 0.3 }), FANG_HIGH(0.8)),
  withExtra(A4_LOW, both(FANG_HIGH(0.85), FANG_LOW(1), flash(0.6))),
  withExtra(recoil(A4_LOW, A4_MID, { phase: 0.5, handF: [-8, 13, 8] }), both(FANG_HIGH(0.8), FANG_LOW(0.9))),
  withExtra(A4_MID, both(FANG_HIGH(0.85), FANG_LOW(0.85), FANG_MID(1), flash(0.9))),
  withExtra(pose(A4_MID, { y: 9.5, lean: 21, head: headUp(21), handF: [6, 13.5, 7], wind: 0.8, lift: 0.2, phase: 0.7, face: 'grit', fx: { rune: 0.8, dust: 0.3 } }), both(FANG_HIGH(0.6), FANG_LOW(0.65), FANG_MID(0.85))),
  withExtra(pose(A4_MID, { x: 7, y: 8, lean: 15, head: headUp(15), handF: [2, 14, 7], weapon: 80, grip: -16, wind: 0.6, lift: 0.3, phase: 0.8, face: 'stern', fx: { rune: 0.4 } }), both(FANG_HIGH(0.22), FANG_LOW(0.25), FANG_MID(0.4))),
  settle(A4_MID, 0.72, { wind: 0.72, lift: 0.15, phase: 0.9, face: 'stern', fx: undefined }),
  settle(A4_MID, 0.93, { wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 5. Wyrmfall ──────────────────────────────────────────────────────────────────────────────

// The spring: the lance swept back at the right side, the knees bent. The leap: knees tucked, the
// right hand high beside the head with the lance laid back overhead, the left arm out ahead for
// balance. Then down in a deep lunge, the point in the floor, held while the ridge runs out.
const A5_SPRING = pose(READY, { x: -2, y: 9, lean: 8, twist: 16, head: headUp(8, 2), look: -4, footF: [-11, 0, 5.2], footB: [10, 0, 5.6], handF: [-7, 8, 12], weapon: -26, roll: 10, yaw: 0, grip: -4, grip2: -20, wind: 0.2, lift: -0.3, phase: 0.1, face: 'grit', fx: { rune: 0.8, aura: 0.3, dust: 0.8 } });
const A5_LEAP = pose(READY, { x: 3, y: -13, lean: -4, twist: 18, head: headUp(-4, 5), look: -8, footF: [-13, -17, 5.2], footB: [10, -23, 5.6], handF: [-8, -10, 14], handB: [13, 2, 8], weapon: -50, roll: 14, yaw: 0, grip: -10, wind: 0.3, lift: 0.6, phase: 0.2, face: 'shout', fx: { rune: 1, aura: 0.5 } });
const A5_STRIKE = pose(READY, { x: 11, y: 13, lean: 28, twist: 0, head: headUp(28, 2), look: -4, footF: [-12, 0, 5.4], footB: [21, 0, 6], handF: [9, 8, 6], weapon: 117, roll: 0, yaw: -24, grip: -12, grip2: 4, wind: 0.9, lift: 0.5, phase: 0.35, face: 'shout', fx: { rune: 1, aura: 0.4, dust: 1 } });

/** The path of the point as it comes down: from overhead to the floor ahead, bowed out to the left so it opens toward the viewer. */
const FALL = curve([34, 122, 8], [90, 84, -40], alongOf(A5_STRIKE, -3), 0.52);

/** The shaded side of a shard: the violet of the aura's core, darkened. */
const SHARD_SHADE: RGB = [106, 62, 196];

/** Where the line of Wyrmfall's burst starts and ends on the floor: from the point the lance strikes, straight on. */
const LINE_FROM: V3 = [92, 0, -23];
const LINE_TO: V3 = [148, 0, -45];

/**
 * Wyrmfall's burst: a ridge of violet shards breaking out of the floor along the line from where
 * the lance struck, like the spines of a wyrm's back. `run` is how far along the line it has got
 * (0 to 1 and on: each shard shoots up as it passes and sinks again behind it), k its strength.
 * A crack of light runs along the floor under it. Shards farther from the viewer are painted first.
 */
const ridge =
  (run: number, k: number) =>
  (x: FxContext): void => {
    const under = x.behind(LINE_FROM);
    const reach = Math.min(1, run);
    // The glow it throws on the floor.
    for (let i = 0; i <= 6; i++) {
      const p = x.proj(lerp3(LINE_FROM, LINE_TO, (i / 6) * reach));
      puff(x.c, p[0], p[1], 6, x.aura.core, 0.15 * k, true);
    }
    // The crack.
    let prev: Vec | null = null;
    for (let i = 0; i <= 12; i++) {
      const t = (i / 12) * reach;
      const p = x.proj(add3(lerp3(LINE_FROM, LINE_TO, t), [0, 0, 1], (x.hash(i, 221) - 0.5) * 7));
      if (prev) {
        for (const [dy, col, a] of [[-1, x.aura.core, 0.5], [0, heat(x, k), 0.9], [1, RING_VIOLET, 0.7], [2, x.aura.core, 0.35]] as const) glowLine(x.c, [prev[0], prev[1] + dy], [p[0], p[1] + dy], col, a * k, under);
      }
      prev = p;
    }
    const N = 7;
    const shards = Array.from({ length: N }, (_, i) => {
      const t = i / (N - 1);
      const age = run - t;
      const up = age < 0 ? 0 : Math.min(1, 0.6 + age * 3) * clamp(1.5 - age, 0, 1);
      const side = i % 2 ? 1 : -1;
      const at = add3(lerp3(LINE_FROM, LINE_TO, t), [0, 0, 1], side * (3 + 3 * x.hash(i, 222)));
      return { at, side, h: up * (i % 2 ? 23 : 33) * (0.85 + 0.3 * x.hash(i, 223)) * (1 - 0.25 * t), lean: 0.3 + 0.3 * x.hash(i, 224) };
    }).sort((a, b) => x.depth(a.at) - x.depth(b.at));
    for (const s of shards) {
      if (s.h < 2) continue;
      const path: Vec[] = [];
      for (let j = 0; j <= 8; j++) {
        const q = j / 8;
        path.push(x.proj(add3(s.at, [q * q * s.lean * s.h, q * s.h, q * q * s.side * 0.35 * s.h])));
      }
      const bands: Band[] = [
        [-1, -0.35, heat(x, k), 0.95],
        [-0.35, 0.35, RING_VIOLET, 1],
        [0.35, 1, SHARD_SHADE, 1],
      ];
      sliver(x, path, (q) => 5.5 * Math.pow(1 - q, 0.75), bands, () => k, () => under);
    }
    // Grit thrown up along it.
    for (let i = 0; i < 9; i++) {
      const t = x.hash(i, 235);
      if (t > run) continue;
      const p = x.proj(add3(lerp3(LINE_FROM, LINE_TO, t), [0, 8 + 22 * x.hash(i, 236) * Math.min(1, run), (x.hash(i, 237) - 0.5) * 20]));
      x.c.glow(p[0], p[1], i % 3 ? x.aura.edge : DUST, 0.9 * k, under);
      x.c.glow(p[0] + 1, p[1], i % 3 ? x.aura.core : DUST_DARK, 0.7 * k, under);
    }
    const o = x.proj(LINE_FROM);
    for (let i = 0; i < 4; i++) puff(x.c, o[0] + (i - 1.5) * 7, o[1] - 1 - (i % 2) * 2, 2.6, i % 2 ? DUST : DUST_DARK, 0.4 * k, under);
  };

/** Streaks of light thrown up out of the floor where the lance went in, strength k: the farther out the weaker. */
const upburst =
  (k: number) =>
  (x: FxContext): void => {
    const p = x.proj(LINE_FROM);
    for (let i = 0; i < 9; i++) {
      const th = -Math.PI * (0.1 + (0.8 * (i + 0.6 * x.hash(i, 241))) / 9);
      const r0 = 9 + 14 * (1 - k);
      const r1 = r0 + (9 + 13 * x.hash(i, 242)) * (0.4 + 0.6 * k);
      glowLine(x.c, [p[0] + Math.cos(th) * r0, p[1] + Math.sin(th) * r0], [p[0] + Math.cos(th) * r1, p[1] + Math.sin(th) * r1], i % 2 ? x.aura.core : heat(x, k), 0.9 * k, x.behind(LINE_FROM));
    }
  };

const atk5: ChibiPose[] = [
  fromReady(A5_SPRING, 0.9),
  A5_LEAP,
  withExtra(A5_STRIKE, both(claw(FALL, 0, 1, 1, 17, 0), ridge(0.35, 1), flash(1.6), upburst(1))),
  withExtra(pose(A5_STRIKE, { y: 13.6, lean: 29, head: headUp(29, 2), wind: 0.8, lift: 0.3, phase: 0.45, fx: { rune: 1, aura: 0.3, dust: 0.7 } }), both(ridge(0.75, 1), upburst(0.6))),
  withExtra(pose(A5_STRIKE, { y: 13.8, lean: 29.5, head: headUp(29.5, 2), wind: 0.65, lift: 0.4, phase: 0.55, face: 'grit', fx: { rune: 0.9, dust: 0.4 } }), ridge(1.1, 1)),
  withExtra(pose(A5_STRIKE, { y: 13.4, lean: 28.5, head: headUp(28.5, 2), wind: 0.5, lift: 0.35, phase: 0.65, face: 'grit', fx: { rune: 0.7 } }), ridge(1.4, 0.8)),
  withExtra(pose(A5_STRIKE, { x: 9, y: 11.5, lean: 22, head: headUp(22, 2), handF: [6, 11, 6], weapon: 108, grip2: 8, wind: 0.5, lift: 0.3, phase: 0.75, face: 'stern', fx: { rune: 0.4 } }), ridge(1.65, 0.5)),
  settle(A5_STRIKE, 0.5, { wind: 0.62, lift: 0.2, phase: 0.85, face: 'stern', fx: undefined }),
  settle(A5_STRIKE, 0.78, { wind: 0.72, lift: 0.1, phase: 0.95, fx: undefined }),
  settle(A5_STRIKE, 0.94, { wind: 0.78, lift: 0.05, phase: 1.05, fx: undefined }),
];

/** The combo's poses, by clip. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

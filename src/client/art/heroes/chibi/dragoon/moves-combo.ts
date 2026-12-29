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
import { DUST, DUST_DARK, glowLine, puff, starburst } from '../fx.js';
import { mixc, scanPoly } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, lerp, lerp3, mix, norm3, pose, type V3 } from '../rig.js';
import { alongOf, both, fromReady, headUp, READY, RING_VIOLET, settle, type SheetBand, spearhead, sweepSheet, thrustLine, withExtra } from './moves-core.js';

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

/** The smooth curve through three points in turn, the middle one at `m` of the way, as `n` steps of it. */
const curve = (a: V3, b: V3, c: V3, m = 0.5, n = 32): V3[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const ka = ((t - m) * (t - 1)) / m;
    const kb = (t * (t - 1)) / (m * (m - 1));
    const kc = (t * (t - m)) / (1 - m);
    return [a[0] * ka + b[0] * kb + c[0] * kc, a[1] * ka + b[1] * kb + c[1] * kc, a[2] * ka + b[2] * kb + c[2] * kc];
  });

/** Lifts what of a path runs under the floor onto it, bending it smoothly along rather than breaking it. */
const overFloor = (p: V3): V3 => [p[0], (p[1] + Math.hypot(p[1], 12)) / 2, p[2]];

/**
 * A cut's path (hero space) on screen, its belly bowed out to at least `least` of its length to the
 * side it already curves to, so a cut seen near edge on still opens into a moon.
 */
function bowed(x: FxContext, along: readonly V3[], least: number): Vec[] {
  const path = along.map((p) => x.proj(p));
  const n = path.length - 1;
  const [A, B, C] = [path[0], path[n >> 1], path[n]] as [Vec, Vec, Vec];
  const L = Math.hypot(C[0] - A[0], C[1] - A[1]) || 1;
  const nrm: Vec = [-(C[1] - A[1]) / L, (C[0] - A[0]) / L];
  const sag = (B[0] - A[0]) * nrm[0] + (B[1] - A[1]) * nrm[1];
  const more = Math.max(0, least * L - Math.abs(sag)) * (sag < 0 ? -1 : 1);
  return path.map((p, i) => {
    const t = i / n;
    const h = more * 4 * t * (1 - t);
    return [p[0] + nrm[0] * h, p[1] + nrm[1] * h];
  });
}

/**
 * A claw of violet light along a cut's path on screen, from `from` to `to` of the way along it,
 * strength k: pointed at its foot, `width` pixels broad past its middle and pointed again at its
 * head, which runs on `hook` pixels past the path, curling over ever tighter the way the path turns.
 * Its outer edge is white-hot with a pale lilac line outside it; it fades inward through violet and
 * back toward its foot. `under` says whether the path lies behind the figure there (0 to 1 along it).
 */
function claw(x: FxContext, along: readonly Vec[], from: number, to: number, k: number, width: number, hook: number, under: (t: number) => boolean): void {
  const n = along.length - 1;
  const [A, B, C] = [along[0], along[n >> 1], along[n]] as [Vec, Vec, Vec];
  const way = (B[0] - A[0]) * (C[1] - B[1]) - (B[1] - A[1]) * (C[0] - B[0]) < 0 ? -1 : 1;
  const i0 = Math.round(clamp(from, 0, 1) * n);
  const path = along.slice(i0, Math.round(clamp(to, 0, 1) * n) + 1);
  const m = path.length - 1;
  if (m < 2) return;
  let p = path[m] as Vec;
  const q = path[m - 1] as Vec;
  let a = Math.atan2(p[1] - q[1], p[0] - q[0]);
  if (hook > 0) {
    for (let i = 1; i <= 14; i++) {
      a += way * (0.05 + 0.018 * i);
      p = [p[0] + (Math.cos(a) * hook) / 14, p[1] + (Math.sin(a) * hook) / 14];
      path.push(p);
    }
  }
  const bands: Band[] = [
    [-0.16 * way, 0, mixc(RING_VIOLET, x.aura.edge, clamp(k, 0, 1)), 0.55],
    [0, 0.16 * way, heat(x, k), 1],
    [0.16 * way, 0.52 * way, RING_VIOLET, 0.85],
    [0.52 * way, way, x.aura.core, 0.45],
  ];
  const half = (t: number): number => width * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.1)), 0.85);
  sliver(x, path, half, bands, (t) => k * (0.35 + 0.65 * Math.min(1, t * 1.6)), (i) => under((i0 + Math.min(m, i)) / n));
}

// ── 1. Lance Thrust ──────────────────────────────────────────────────────────────────────────

// The hands slide back past the rear hip, the body coiled over the back foot and the point drawn in
// level with the hip; then it snaps out at hip height in a deep lunge, the lead foot stamping far
// forward, the lead hand sliding up the haft: a white-hot flash at the point, a spearhead of light
// sheathing the lance's head and running on past it, a short drill off it.
const A1_DRAW = pose(READY, { x: -11, y: 10, lean: -8, twist: 40, big: 1.1, head: headUp(-8, 4), look: -6, footF: [-16, 0, 5], footB: [8, -2, 5.4], handF: [-14, 20, 8], weapon: 86, yaw: -32, grip: -6, grip2: 14, wind: 0.3, lift: 0.1, sway: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.6 } });
const A1_HIT = pose(READY, { x: 13, y: 12, lean: 28, twist: 4, head: headUp(28), look: -2, footF: [-15, 0, 5], footB: [27, 0, 5.8], handF: [10, 17, 5], weapon: 91, yaw: -26, big: 1.28, grip: -10, grip2: 26, wind: 1.2, phase: 0.3, face: 'shout', fx: { rune: 1, dust: 1 } });
const A1_HOLD = pose(A1_HIT, { x: 14, y: 13, lean: 30, head: headUp(30), big: 1.2, wind: 1.3, lift: 0.15, phase: 0.45, face: 'grit' });
/** The jab's streak: from the hands to just short of all it strikes. */
const jab = (k: number): ((x: FxContext) => void) => spearhead(A1_HIT, k, 46, 150, 34);

const atk1: ChibiPose[] = [
  fromReady(A1_DRAW, 0.88),
  withExtra(A1_HIT, jab(0)),
  pose(A1_HOLD, { fx: { rune: 0.7, dust: 0.5, extra: jab(0.35) } }),
  pose(A1_HOLD, { x: 9, y: 10, lean: 20, head: headUp(20), handF: [6, 18, 6], weapon: 90, big: 1.08, grip: -10, grip2: 22, wind: 0.8, lift: 0.4, phase: 0.6, face: 'stern', fx: { rune: 0.4, extra: jab(0.7) } }),
  settle(A1_HOLD, 0.5, { wind: 0.68, lift: 0.25, phase: 0.75, face: 'stern', fx: undefined }),
  settle(A1_HOLD, 0.8, { wind: 0.75, lift: 0.1, phase: 0.9, fx: undefined }),
  settle(A1_HOLD, 0.94, { wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 2. Rising Talon ──────────────────────────────────────────────────────────────────────────

// Low: sunk right down over the front knee and wound round to the right, the head just off the floor
// far out behind the right foot. Then up across the front, past shoulder height on the first frame
// as the body drives off the back foot, to high over the left shoulder with the chest thrown back,
// the haft tilted out to the left, clear of the face; the talons fade from their feet up.
const A2_LOW = pose(READY, { x: -7, y: 15, lean: 24, twist: 34, head: headUp(24, 4), look: -14, footF: [-17, 0, 5.4], footB: [10, 0, 5.8], handF: [-3, 18, 12], weapon: 106, roll: 0, yaw: 112, big: 1.12, grip: -4, grip2: 10, wind: 0.3, lift: 0.1, sway: 0.4, phase: 0.1, face: 'grit', fx: { rune: 0.7 } });
/** Where the talons start: the head coming round low past the right foot. */
const A2_FOOT = pose(A2_LOW, { x: 0, y: 11, twist: 14, handF: [6, 16, 11], weapon: 112, yaw: 44, big: 1.28 });
const A2_RISE = pose(READY, { x: 7, y: 6, lean: 8, twist: 2, head: headUp(8, 0), look: -4, footF: [-15, 0, 5.2], footB: [18, 0, 5.6], handF: [9, 10, 5], weapon: 62, roll: -14, yaw: -22, big: 1.3, grip: -8, grip2: 10, wind: 0.8, lift: -0.5, phase: 0.25, face: 'shout', fx: { rune: 1, dust: 1 } });
const A2_HIGH = pose(READY, { x: 9, y: 0, lean: -14, twist: -10, head: headUp(-14, -6), look: -4, footF: [-11, 0, 5.2], footB: [15, 0, 5.6], handF: [9, 3, 1], weapon: 18, roll: -30, yaw: 0, big: 1.28, grip: -12, grip2: 6, wind: 0.6, lift: -0.6, phase: 0.4, face: 'shout', fx: { rune: 1, dust: 0.4 } });

/** The path the great talon is raked along: a point well past the lance's own, from low by the right foot to high on the left. */
const TALON = curve(alongOf(A2_FOOT, -26), alongOf(A2_RISE, -26), alongOf(A2_HIGH, -26), 0.56).map(overFloor);
/** Where the rake turns about, near his hands. */
const TALON_HUB: V3 = [6, 34, 2];
/** The three talons: how far inside the great one's belly each runs, how broad it is, how much later it starts and how far it curls over. */
const RAKE = [[0, 28, 0, 1], [36, 14, 0.1, 0.8], [66, 9, 0.2, 0.6]] as const;
/**
 * The talons: three claws of light raked up side by side, from `from` to `to` of the way up,
 * strength k: the great outer one, its tip curled over `hook` pixels past the point's path, and two
 * smaller ones inside it, each starting later and falling a little short of the last. Where the
 * rake is seen too near edge on for one to stand clear of the next, it is left out.
 */
const talons =
  (from: number, to: number, k: number, hook = 40) =>
  (x: FxContext): void => {
    const path = bowed(x, TALON, 0.24);
    const hub = x.proj(TALON_HUB);
    const belly = path[Math.round(path.length * 0.55)] as Vec;
    const wide = Math.hypot(belly[0] - hub[0], belly[1] - hub[1]);
    for (const [inside, width, late, curl] of [...RAKE].reverse()) {
      if (inside && wide < 100) continue;
      const out = 1 - inside / wide;
      const own = path.map((p): Vec => [hub[0] + (p[0] - hub[0]) * out, hub[1] + (p[1] - hub[1]) * out]);
      claw(x, own, Math.min(to - 0.1, from + late), to - late * 0.4, k * (1 - late), width, hook * curl, (t) => x.behind(TALON[Math.round(t * (TALON.length - 1))] as V3));
    }
  };

const atk2: ChibiPose[] = [
  fromReady(A2_LOW, 0.94),
  withExtra(A2_RISE, talons(0, 0.62, 1, 22)),
  withExtra(A2_HIGH, talons(0.05, 1, 1)),
  withExtra(pose(A2_HIGH, { y: -0.4, lean: -16, head: headUp(-16, -6), handF: [7, 2, 1], weapon: 10, big: 1.2, wind: 0.4, lift: 0.2, phase: 0.55, face: 'grit', fx: { rune: 0.8 } }), talons(0.22, 1, 0.85, 46)),
  withExtra(pose(A2_HIGH, { y: 2, lean: -6, head: headUp(-6, -2), handF: [6, 7, 2], weapon: 20, big: 1.1, grip: -9, grip2: 9, wind: 0.4, lift: 0.5, phase: 0.7, face: 'stern', fx: { rune: 0.5 } }), talons(0.48, 1, 0.45, 50)),
  settle(A2_HIGH, 0.55, { big: 1, wind: 0.6, lift: 0.3, phase: 0.8, face: 'stern', fx: undefined }),
  settle(A2_HIGH, 0.8, { big: 1, wind: 0.72, lift: 0.15, phase: 0.9, fx: undefined }),
  settle(A2_HIGH, 0.94, { big: 1, wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 3. Haft Sweep ────────────────────────────────────────────────────────────────────────────

/**
 * The sweep: the lance held long, both hands toward its butt, level across the body at the waist;
 * `sweep` is where the lance's head points, in degrees round the body in the turn-0 frame (-90 to
 * the left, 0 ahead, 90 to the right). The body turns with it over a wide, low base, the face turned
 * back to the foe.
 */
const level = (sweep: number, over: Partial<ChibiPose> = {}): ChibiPose => {
  const turn = sweep * 0.42;
  return pose(READY, {
    x: 3,
    y: 10,
    lean: 12,
    twist: (sweep - turn) * 0.2,
    turn,
    head: 0,
    look: -turn * 0.8,
    footF: [-14, 0, 8.5],
    footB: [15, 0, 8.5],
    handF: [8, 15, 3],
    weapon: 94,
    roll: 0,
    yaw: sweep - turn,
    big: 1.3,
    grip: -14,
    grip2: -4,
    wind: 0.7,
    flare: 0.7,
    face: 'shout',
    ...over,
  });
};

/** Where the sweep's fan starts and ends, in degrees round the body. */
const A3_FROM = -108;
const A3_TO = 104;
/** The ribs that rule the fan, by how deep in from its rim they run. */
const FAN_RIBS = [0.3, 0.48, 0.65, 0.83];

/**
 * The fan the whole haft sweeps, from `from` to `to` degrees round, strength k: a broad sheet of
 * violet between his waist and a white-hot rim just inside the sweep's full reach, like the skin of
 * a wing stretched on its ribs: ruled with lines of light, the panels between them lit by turns.
 */
const fan =
  (from: number, to: number, k: number) =>
  (x: FxContext): void => {
    const { core, edge } = x.aura;
    const panels = [0.13, ...FAN_RIBS].map((f, j): SheetBand => [f, FAN_RIBS[j] ?? 1, j % 2 ? RING_VIOLET : core, (j % 2 ? 0.34 : 0.52) * (1 - j * 0.1)]);
    sweepSheet(x, { from, to, k, radius: 160, tip: 106, inner: 34, height: 24, dip: 0.075, bands: [[-0.045, -0.02, edge, 0.7], [0, 0.055, heat(x, k), 1], [0.055, 0.13, RING_VIOLET, 0.95], ...panels], ribs: FAN_RIBS });
  };

// On its way back to the stance the point is brought straight over to the left, so the haft shows on
// a diagonal rather than end on toward the viewer.
const atk3: ChibiPose[] = [
  fromReady(level(-158, { x: -4, y: 12, lean: 14, turn: -48, yaw: -112, twist: -30, look: 30, big: 1.12, handF: [4, 15, -1], wind: 0.3, flare: 0.1, sway: 0.4, face: 'grit', fx: { rune: 0.7 } }), 0.92),
  level(-28, { phase: 0.15, sway: -0.4, fx: { rune: 1, dust: 0.9, extra: fan(A3_FROM, -28, 1) } }),
  level(42, { x: 5, y: 11, phase: 0.3, wind: 0.9, flare: 0.9, sway: -0.6, fx: { rune: 1, dust: 1, extra: fan(A3_FROM, 42, 1) } }),
  level(A3_TO, { phase: 0.45, wind: 0.9, flare: 1, sway: -0.7, fx: { rune: 1, dust: 0.5, extra: fan(-84, A3_TO, 1) } }),
  level(A3_TO + 14, { y: 10.6, big: 1.18, phase: 0.6, wind: 0.6, flare: 0.7, sway: -0.4, face: 'grit', fx: { rune: 0.6, extra: fan(-26, A3_TO, 0.7) } }),
  settle(level(A3_TO), 0.45, { big: 1.05, phase: 0.72, flare: 0.3, face: 'stern', fx: { extra: fan(24, A3_TO, 0.36) } }),
  settle(level(A3_TO), 0.78, { big: 1, yaw: -40, phase: 0.86, wind: 0.7, fx: undefined }),
  settle(level(A3_TO), 0.94, { big: 1, phase: 1, wind: 0.78, fx: undefined }),
];

// ── 4. Fang Flurry ───────────────────────────────────────────────────────────────────────────

// Coiled right back at chest height, then out three times: chest high, down at a foe's shin, and
// between them from the butt end in the longest lunge of all, each driven farther and with the
// lance swollen larger than the last, the hands snatched back to the hip in between. The thrusts
// fan out a little to the side as well, so their fangs lie apart toward the viewer and away.
const A4_DRAW = pose(READY, { x: -10, y: 8, lean: -6, twist: 40, head: headUp(-6, 4), look: -6, footF: [-17, 0, 5], footB: [8, -2, 5.4], handF: [-15, 9, 9], weapon: 84, yaw: -34, big: 1.1, grip: -4, grip2: 16, wind: 0.3, lift: 0.1, sway: 0.2, phase: 0.1, face: 'grit', fx: { rune: 0.7 } });
const A4_HIGH = pose(READY, { x: 7, y: 6, lean: 16, twist: 14, head: headUp(16), look: -6, footF: [-15, 0, 5], footB: [20, 0, 5.6], handF: [5, 7, 7], weapon: 81, yaw: -46, big: 1.2, grip: -20, grip2: 12, wind: 0.8, phase: 0.2, face: 'shout', fx: { rune: 1, dust: 0.6 } });
const A4_LOW = pose(READY, { x: 11, y: 13, lean: 24, twist: 12, head: headUp(24), look: -6, footF: [-16, 0, 5], footB: [25, 0, 5.8], handF: [4, 18, 8], weapon: 98, yaw: -24, big: 1.25, grip: -20, grip2: 12, wind: 1, phase: 0.4, face: 'shout', fx: { rune: 1, dust: 0.8 } });
const A4_MID = pose(READY, { x: 15, y: 13, lean: 30, twist: 8, head: headUp(30), look: -6, footF: [-14, 0, 5], footB: [29, 0, 5.8], handF: [7, 13, 7], weapon: 90, yaw: -34, big: 1.34, grip: -22, grip2: 14, wind: 1.25, phase: 0.6, face: 'shout', fx: { rune: 1, dust: 1 } });

/** Drawn back between two thrusts, the hands at the rear hip, the point halfway from the one to the next. */
const recoil = (a: ChibiPose, b: ChibiPose, over: Partial<ChibiPose>): ChibiPose => pose(mix(a, b, 0.5), { x: 1, handF: [-10, 14, 8], twist: 26, lean: 8, head: headUp(8), big: 1.1, grip: -8, grip2: 16, face: 'grit', fx: { rune: 0.9 }, ...over });

/**
 * A fang: the streak a thrust of the flurry leaves along its line, from `start` to `end` pixels out
 * from his middle, `half` pixels to either side at its broadest (`root` of the way along) and
 * narrowing to a sharp tip, its middle arched `bend` pixels up (or down): violet between pale
 * edges, with a white-hot core that tapers with it. The high fang arches up and the low one down,
 * like the teeth of two jaws, and the last drives out between them. It hangs where the thrust went
 * while the next one goes out.
 */
const fang = (of: ChibiPose, start: number, end: number, bend: number, half: number, root = 0.3): ((k: number) => (x: FxContext) => void) => {
  const line = thrustLine(of, start, end);
  return (k) => (x) => {
    const { s, d, L, at, u } = line(x);
    const under = x.behind(add3(at, u, 40));
    const n = 30;
    const path = Array.from({ length: n + 1 }, (_, i): Vec => {
      const t = i / n;
      return [s[0] + d[0] * L * t, s[1] + d[1] * L * t - bend * 4 * t * (1 - t)];
    });
    const bands: Band[] = [
      [-1, -0.82, x.aura.edge, 0.7],
      [-0.82, -0.5, x.aura.core, 0.9],
      [-0.5, 0.5, RING_VIOLET, 0.95],
      [0.5, 0.82, x.aura.core, 0.9],
      [0.82, 1, x.aura.edge, 0.7],
    ];
    const wide = (t: number): number => half * Math.pow(Math.min(1, t / root), 0.8) * Math.pow(Math.min(1, (1 - t) / (1 - root)), 0.85);
    sliver(x, path, wide, bands, (t) => k * Math.min(1, 0.12 + t * 1.8), () => under);
    sliver(x, path, wide, [[-0.3, 0.3, heat(x, k), 1]], (t) => k * clamp(t * 2.6 - 0.35, 0, 1), () => under);
  };
};
const FANG_HIGH = fang(A4_HIGH, 38, 146, 17, 12);
const FANG_LOW = fang(A4_LOW, 38, 160, -16, 14.5);
const FANG_MID = fang(A4_MID, 36, 175, 0, 17, 0.55);
/** The rings and the white spearhead the last thrust drives down the middle of its fang. */
const bite = (k: number): ((x: FxContext) => void) => spearhead(A4_MID, k, 56, 174, 20, 2);

const atk4: ChibiPose[] = [
  fromReady(A4_DRAW, 0.9),
  withExtra(A4_HIGH, FANG_HIGH(1)),
  withExtra(recoil(A4_HIGH, A4_LOW, { phase: 0.3 }), FANG_HIGH(0.85)),
  withExtra(A4_LOW, both(FANG_HIGH(0.8), FANG_LOW(1))),
  withExtra(recoil(A4_LOW, A4_MID, { phase: 0.5, y: 10, handF: [-11, 13, 8] }), both(FANG_HIGH(0.72), FANG_LOW(0.88))),
  withExtra(A4_MID, both(FANG_HIGH(0.75), FANG_LOW(0.8), FANG_MID(1), bite(0))),
  withExtra(pose(A4_MID, { y: 13.6, lean: 31, head: headUp(31), handF: [7, 13.5, 7], big: 1.24, wind: 1.1, lift: 0.2, phase: 0.7, face: 'grit', fx: { rune: 0.8, dust: 0.5 } }), both(FANG_HIGH(0.55), FANG_LOW(0.6), FANG_MID(0.88), bite(0.35))),
  withExtra(pose(A4_MID, { x: 9, y: 10, lean: 20, head: headUp(20), handF: [2, 14, 7], weapon: 82, big: 1.1, grip: -16, wind: 0.7, lift: 0.35, phase: 0.8, face: 'stern', fx: { rune: 0.4 } }), both(FANG_HIGH(0.24), FANG_LOW(0.28), FANG_MID(0.45))),
  settle(A4_MID, 0.66, { big: 1.04, wind: 0.72, lift: 0.15, phase: 0.9, face: 'stern', fx: undefined }),
  settle(A4_MID, 0.93, { big: 1, wind: 0.78, lift: 0.05, phase: 1, fx: undefined }),
];

// ── 5. Wyrmfall ──────────────────────────────────────────────────────────────────────────────

// The spring: the lance swept back at the right side, sunk deep on both knees. The leap: high off
// the floor, the knees tucked, the right hand high beside the head with the lance laid back
// overhead, the left arm out ahead for balance. Then down in a deep lunge, the point in the floor
// far ahead, the cape thrown up behind, held while the ridge runs out.
const A5_SPRING = pose(READY, { x: -5, y: 14, lean: 16, twist: 24, head: headUp(16, 2), look: -4, footF: [-14, 0, 5.4], footB: [10, 0, 5.8], handF: [-9, 9, 12], weapon: -34, roll: 10, yaw: 0, big: 1.08, grip: -4, grip2: -20, wind: 0.2, lift: -0.4, phase: 0.1, face: 'grit', fx: { rune: 0.8, aura: 0.4, dust: 1 } });
const A5_LEAP = pose(READY, { x: 4, y: -50, lean: -12, twist: 24, head: headUp(-12, 8), look: -8, footF: [-15, -52, 5.2], footB: [11, -61, 5.6], handF: [-9, -10, 14], handB: [14, 0, 8], weapon: -58, roll: 14, yaw: 0, big: 1.2, grip: -10, wind: 0.5, lift: 0.8, phase: 0.2, face: 'shout', fx: { rune: 1, aura: 0.7 } });
const A5_STRIKE = pose(READY, { x: 15, y: 15, lean: 34, twist: 0, head: headUp(34, 2), look: -4, footF: [-15, 0, 5.4], footB: [27, 0, 6], handF: [7, 8, 6], weapon: 116, roll: 0, yaw: -24, big: 1.26, grip: 2, grip2: 16, wind: 1.1, lift: 0.45, phase: 0.35, face: 'shout', fx: { rune: 1, aura: 0.5, dust: 1 } });

/** The shaded side of a shard: the violet of the aura's core, darkened. */
const SHARD_SHADE: RGB = [106, 62, 196];

/** Where the line of Wyrmfall's burst starts on the floor, the point the lance strikes, and where it ends, straight on, just short of all it hits. */
const LINE_FROM: V3 = ((p: V3): V3 => [p[0], 0, p[2]])(alongOf(A5_STRIKE, 3));
const LINE_TO: V3 = ((r: number): V3 => [LINE_FROM[0] * r, 0, LINE_FROM[2] * r])(172 / Math.hypot(LINE_FROM[0], LINE_FROM[2]));

/** The path of the point as it comes down: from the top of the leap over to the floor ahead, bowed out to the left so it opens toward the viewer. */
const FALL = curve([-10, 172, 4], [82, 122, -42], LINE_FROM, 0.5);
/** The great claw of light the falling point leaves, strength k. */
const fall =
  (from: number, k: number) =>
  (x: FxContext): void =>
    claw(x, bowed(x, FALL, 0.26), from, 1, k, 36, 0, (t) => x.behind(FALL[Math.round(t * (FALL.length - 1))] as V3));

/**
 * Wyrmfall's burst: a ridge of tall violet shards breaking out of the floor along the line from
 * where the lance struck, like the spines of a wyrm's back, tallest in the middle. `run` is how far
 * along the line it has got (0 to 1 and on: each shard shoots up as it passes and sinks again behind
 * it), k its strength. A crack of light runs along the floor under it. Shards farther from the
 * viewer are painted first. Toward and away from the viewer the line runs on farther, since the
 * floor it breaks is not foreshortened as he is.
 */
const ridge =
  (run: number, k: number) =>
  (x: FxContext): void => {
    const under = x.behind(LINE_FROM);
    const reach = Math.min(1, run);
    const seen = Math.hypot(...x.cam.vec(norm3(LINE_FROM)));
    const far = lerp3(LINE_FROM, LINE_TO, Math.max(seen, 0.74) / seen);
    const along = (t: number): V3 => lerp3(LINE_FROM, far, t);
    // The glow it throws on the floor.
    for (let i = 0; i <= 8; i++) {
      const p = x.proj(along((i / 8) * reach));
      puff(x.c, p[0], p[1], 9, x.aura.core, 0.14 * k, true);
    }
    // The crack.
    let prev: Vec | null = null;
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) * reach;
      const p = x.proj(add3(along(t), [0, 0, 1], (x.hash(i, 221) - 0.5) * 9));
      if (prev) {
        for (const [dy, col, a] of [[-2, x.aura.core, 0.5], [-1, RING_VIOLET, 0.8], [0, heat(x, k), 0.95], [1, heat(x, k), 0.8], [2, RING_VIOLET, 0.7], [3, x.aura.core, 0.35]] as const) glowLine(x.c, [prev[0], prev[1] + dy], [p[0], p[1] + dy], col, a * k, under);
      }
      prev = p;
    }
    const N = 7;
    const shards = Array.from({ length: N }, (_, i) => {
      const t = i / (N - 1);
      const age = run - t;
      const up = age < 0 ? 0 : Math.min(1, 0.6 + age * 3) * clamp(1.5 - age, 0, 1);
      const side = i % 2 ? 1 : -1;
      const at = add3(along(t), [0, 0, 1], side * (4 + 4 * x.hash(i, 222)));
      const tall = (i % 2 ? 48 : 76) * (0.62 + 0.48 * Math.sin(Math.PI * (0.12 + 0.76 * t)));
      return { at, side, h: up * tall * (0.88 + 0.24 * x.hash(i, 223)), w: i % 2 ? 6 : 9, lean: 0.26 + 0.26 * x.hash(i, 224) };
    }).sort((a, b) => x.depth(a.at) - x.depth(b.at));
    for (const s of shards) {
      if (s.h < 2) continue;
      const path: Vec[] = [];
      for (let j = 0; j <= 10; j++) {
        const q = j / 10;
        path.push(x.proj(add3(s.at, [q * q * s.lean * s.h, q * s.h, q * q * s.side * 0.35 * s.h])));
      }
      const bands: Band[] = [
        [-1, -0.35, heat(x, k), 0.95],
        [-0.35, 0.35, RING_VIOLET, 1],
        [0.35, 1, SHARD_SHADE, 1],
      ];
      sliver(x, path, (q) => s.w * Math.pow(1 - q, 0.75), bands, () => k, () => under);
    }
    // Grit thrown up along it.
    for (let i = 0; i < 16; i++) {
      const t = x.hash(i, 235);
      if (t > run) continue;
      const p = x.proj(add3(along(t), [0, 12 + 52 * x.hash(i, 236) * Math.min(1, run), (x.hash(i, 237) - 0.5) * 34]));
      x.c.glow(p[0], p[1], i % 3 ? x.aura.edge : DUST, 0.9 * k, under);
      x.c.glow(p[0] + 1, p[1], i % 3 ? x.aura.core : DUST_DARK, 0.7 * k, under);
      if (i % 2) x.c.glow(p[0], p[1] + 1, i % 3 ? x.aura.core : DUST_DARK, 0.7 * k, under);
    }
    const o = x.proj(LINE_FROM);
    for (let i = 0; i < 6; i++) puff(x.c, o[0] + (i - 2.5) * 9, o[1] - 1 - (i % 2) * 3, 4, i % 2 ? DUST : DUST_DARK, 0.4 * k, under);
  };

/** Streaks of light thrown up out of the floor where the lance went in, strength k: the farther out the weaker. */
const upburst =
  (k: number) =>
  (x: FxContext): void => {
    const p = x.proj(LINE_FROM);
    const under = x.behind(LINE_FROM);
    for (let i = 0; i < 13; i++) {
      const th = -Math.PI * (0.06 + (0.88 * (i + 0.6 * x.hash(i, 241))) / 13);
      const r0 = 14 + 22 * (1 - k);
      const r1 = r0 + (16 + 24 * x.hash(i, 242)) * (0.4 + 0.6 * k);
      const at = (r: number, s = 0): Vec => [p[0] + Math.cos(th) * r - Math.sin(th) * s, p[1] + Math.sin(th) * r + Math.cos(th) * s];
      if (i % 2 === 0) glowLine(x.c, at(r0 + 3, 1), at(r1 - 5, 1), RING_VIOLET, 0.8 * k, under);
      glowLine(x.c, at(r0), at(r1), i % 2 ? x.aura.core : heat(x, k), 0.95 * k, under);
    }
  };

/** The star of white light where the point goes into the floor, `size` in the engine's starburst sizes. */
const strikeStar =
  (size: number) =>
  (x: FxContext): void =>
    starburst(x.c, x.proj(LINE_FROM), size, x.aura.hot, x.aura.core, 1, x.behind(LINE_FROM));

const atk5: ChibiPose[] = [
  fromReady(A5_SPRING, 0.93),
  A5_LEAP,
  withExtra(pose(A5_STRIKE, { fx: { ...A5_STRIKE.fx, shock: 0.1, shockAt: LINE_FROM } }), both(fall(0, 1), ridge(0.3, 1), upburst(1), strikeStar(2))),
  withExtra(pose(A5_STRIKE, { y: 15.6, lean: 35, head: headUp(35, 2), wind: 1, lift: 0.35, phase: 0.45, fx: { rune: 1, aura: 0.4, dust: 0.8, shock: 0.4, shockAt: LINE_FROM } }), both(fall(0.42, 0.5), ridge(0.72, 1), upburst(0.6))),
  withExtra(pose(A5_STRIKE, { y: 15.8, lean: 35.5, head: headUp(35.5, 2), big: 1.28, wind: 0.8, lift: 0.4, phase: 0.55, face: 'grit', fx: { rune: 0.9, dust: 0.5, shock: 0.75, shockAt: LINE_FROM } }), ridge(1.05, 1)),
  withExtra(pose(A5_STRIKE, { y: 15.4, lean: 34.5, head: headUp(34.5, 2), big: 1.24, wind: 0.6, lift: 0.45, phase: 0.65, face: 'grit', fx: { rune: 0.7 } }), ridge(1.35, 0.85)),
  withExtra(pose(A5_STRIKE, { x: 11, y: 12.5, lean: 25, head: headUp(25, 2), handF: [6, 11, 6], weapon: 104, big: 1.14, grip2: 8, wind: 0.6, lift: 0.35, phase: 0.75, face: 'stern', fx: { rune: 0.4 } }), ridge(1.62, 0.55)),
  settle(A5_STRIKE, 0.5, { big: 1.06, wind: 0.62, lift: 0.2, phase: 0.85, face: 'stern', fx: undefined }),
  settle(A5_STRIKE, 0.78, { big: 1, wind: 0.72, lift: 0.1, phase: 0.95, fx: undefined }),
  settle(A5_STRIKE, 0.94, { big: 1, wind: 0.78, lift: 0.05, phase: 1.05, fx: undefined }),
];

/** The combo's poses, by clip. */
export const COMBO_MOVES = { atk1, atk2, atk3, atk4, atk5 };

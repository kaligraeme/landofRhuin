/**
 * The Flame Warden's fire: the effects his moves paint through `fx.extra`, on top of the engine's
 * own (fx.ts). Everything burns in one ramp: a white-hot heart, gold, his orange and a deep red at
 * the tips, cooling to smoke-grey as it dies (fire fades by cooling, not by going see-through, so
 * it stays bright on any floor); the shock of an explosion rings pale violet, and his buff is a
 * gold starburst. Each painter takes a strength (and where it is), so a clip runs it on from frame
 * to frame, and most take a `seed` that changes their flicker: advance it every frame.
 *
 *   fireArc    a slash's swoosh: a great crescent of living fire swept by the blade, white at its
 *              cutting edge, its hollow side breaking into tongues of flame that cool through gold
 *              and orange to red, with embers shed off it
 *   fireRing   the same laid level round him, a broad band of fire for his spinning slash
 *   jet        Flare Thrust: a spearhead of fire roaring out along the blade and far past its point
 *   floorRing  Ring of Fire: a ring of tall standing flames burning on the floor all round
 *   pyre       Pyre Drop: a blaze bursting up out of the ground ahead
 *   flames     tongues of fire licking up off the blade, and embers shed from it
 *   embers     sparks drifting up round a point or round him
 *   ghosts     afterimages of him in his fire, trailing a dash
 *   crescent   the Blazing Crescent: a crescent of flame flying off ahead of him
 *   bowWave    Flashfire: the crescent of fire he drives before him as he dashes
 *   fireball   Inferno Burst: a fireball blooming at a point, its pale violet shock ring and smoke
 *   trailFire  Flashfire: a lane of fire on the floor behind him
 *   kindle     Kindle: a gold starburst of rays round him and a ring of fire at his feet
 *   pillar     Firebeast: fire rising from the floor up his body into a pillar that swallows him
 *   flare      the cast: a flare in his hand, warm fire ringed with green light of healing
 */
import type { Canvas, RGB, Vec } from '../../paint.js';
import { motes, puff, starburst } from '../fx.js';
import { add3, at3, clamp, cross3, DEPTH, dot3, type FxContext, len3, lerp, norm3, rad, TO_CAMERA, type V3, weaponAxes } from '../rig.js';

/** The fire ramp, hottest first. */
export const WHITE_HOT: RGB = [255, 251, 232];
export const GOLD: RGB = [255, 224, 138];
export const FLAME: RGB = [255, 180, 60];
export const ORANGE: RGB = [255, 126, 38];
export const RED: RGB = [214, 66, 22];
export const DEEP: RGB = [132, 30, 12];
export const SMOKE: RGB = [104, 96, 100];
export const SMOKE_DARK: RGB = [64, 58, 62];
/** The shock of an explosion: pale violet, as in a flash of heat. */
export const VIOLET_PALE: RGB = [222, 214, 255];
export const VIOLET: RGB = [164, 146, 238];
/** Second Wind's light of healing. */
const GREEN: RGB = [120, 236, 132];
const GREEN_PALE: RGB = [214, 255, 190];

type Extra = (x: FxContext) => void;

/** Runs several effect painters in turn. */
export const both =
  (...fs: (Extra | undefined)[]): Extra =>
  (x) => {
    for (const f of fs) f?.(x);
  };

/** The fire ramp at `t` (0 its white-hot root, 1 its deep-red tip). */
export function fireAt(t: number): RGB {
  if (t < 0.18) return WHITE_HOT;
  if (t < 0.4) return GOLD;
  if (t < 0.66) return FLAME;
  if (t < 0.86) return ORANGE;
  return RED;
}

/** Fills a screen polygon on an effects layer, leaving alone the pixels `skip` names. */
function fill(c: Canvas, q: readonly Vec[], col: RGB, a: number, under = false, skip?: (x: number, y: number) => boolean): void {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of q) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const xs: number[] = [];
    const yy = y + 0.5;
    for (let i = 0; i < q.length; i++) {
      const p = q[i] as Vec;
      const r = q[(i + 1) % q.length] as Vec;
      if ((p[1] <= yy && r[1] > yy) || (r[1] <= yy && p[1] > yy)) xs.push(p[0] + ((yy - p[1]) / (r[1] - p[1])) * (r[0] - p[0]));
    }
    xs.sort((m, n) => m - n);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      for (let px = Math.ceil((xs[j] as number) - 0.5); px <= Math.floor((xs[j + 1] as number) - 0.5); px++) {
        if (skip?.(px, y)) continue;
        c.glow(px, y, col, clamp(a, 0, 1), under);
      }
    }
  }
}

/**
 * A swing seen at a slant would squash into a thin ellipse, and edge on (a cut straight at the
 * viewer) into a sliver: as the engine's own swooshes do (fx.ts), open it up on screen, round the
 * grip at full reach the way the swing turns as seen (or, through the grip, over the top or
 * under it as the blade really goes), its depth running from the start's to the end's.
 */
export function faceCamera(x: FxContext, dirs: V3[]): V3[] {
  const cam = x.cam;
  const end = dirs[dirs.length - 1] as V3;
  const start = dirs[0] as V3;
  let nrm = cross3(start, end);
  if (len3(nrm) < 0.05) nrm = cross3(dirs[Math.floor(dirs.length / 2)] as V3, end);
  if (len3(nrm) < 0.05) return dirs;
  nrm = norm3(nrm);
  const face = Math.abs(dot3(nrm, norm3(cam.local(TO_CAMERA))));
  const seen = dirs.map((d) => cam.vec(d));
  const rs = seen.map((v) => Math.hypot(v[0], v[1]));
  const rMax = Math.max(...rs);
  // Seen flat on already, all the way round (a swing whose plane twists can point at the viewer, or
  // away, halfway through it).
  if (face >= 0.86 && Math.min(...rs) > rMax * 0.5) return dirs;
  const S = seen[0] as Vec;
  const E = seen[seen.length - 1] as Vec;
  const aS = Math.atan2(S[1], S[0]);
  let sweep = Math.atan2(Math.sin(Math.atan2(E[1], E[0]) - aS), Math.cos(Math.atan2(E[1], E[0]) - aS));
  const other = sweep - Math.sign(sweep || 1) * Math.PI * 2;
  if (face >= 0.86) {
    // It swings past him through the depth: the short way round, on the side the blade is.
  } else if (face > 0.25 || Math.min(...rs) > rMax * 0.35) {
    let turned = 0;
    for (let i = 1; i < seen.length; i++) {
      const a = seen[i - 1] as Vec;
      const b = seen[i] as Vec;
      turned += Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    }
    if (Math.sign(turned) !== Math.sign(sweep)) sweep = other;
  } else {
    const midY = (sw: number): number => Math.sin(aS + sw / 2);
    if ((dirs[dirs.length >> 1] as V3)[1] > 0 === midY(other) < midY(sweep)) sweep = other;
  }
  const zS = cam.world(start)[2];
  const zE = cam.world(end)[2];
  const rS = Math.max(rs[0] as number, rMax * 0.8);
  const rE = Math.max(rs[rs.length - 1] as number, rMax * 0.8);
  // A swing that hardly turns as seen still shows as a sweep, not a stub: it starts farther back.
  const most = Math.min(Math.PI * 0.6, len3(add3(end, start, -1)) * 1.6);
  const wide = Math.max(Math.abs(sweep), most) * Math.sign(sweep || 1);
  return dirs.map((_, i) => {
    const t = i / (dirs.length - 1);
    const a = aS + sweep - wide * (1 - t);
    const r0 = lerp(rS, rE, t);
    const r = r0 + (rMax - r0) * Math.sin(Math.PI * t);
    const Z = lerp(zS, zE, t);
    return cam.local([Math.cos(a) * r, Z * DEPTH - Math.sin(a) * r, Z]);
  });
}

/** 0 below `a`, 1 above `b`, easing between. */
export const smooth = (a: number, b: number, v: number): number => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

/**
 * A row of tongues of flame along a line: how tall the one at `u` pixels stands there, 0 between
 * two of them, up to 1 at the tip of a tall one. Each is about `step` pixels wide, some broad and
 * some slim, with a height of its own.
 */
export function teeth(hash: FxContext['hash'], u: number, step: number, salt: number, seed: number): number {
  const v = u / step + 0.42 * Math.sin((u / step) * 1.9 + salt + seed);
  const k = Math.floor(v);
  const f = v - k;
  const peak = 0.3 + 0.4 * hash(k, salt + seed);
  const tri = f < peak ? f / peak : (1 - f) / (1 - peak);
  return Math.pow(tri, 1.25) * (0.35 + 0.65 * hash(k, salt + 1 + seed));
}

/** How a crescent of fire is swept (see `blazeMoon`). */
interface Moon {
  /** How far out its edge runs at its head, in pixels, and how deep its belly is. */
  rOut: number;
  thick: number;
  /** 0 as it is swept, to 1: burnt down to a few red licks. */
  cool?: number;
  seed?: number;
  /** A whole ring: as deep and as hot all the way round, with no head or tail. */
  whole?: boolean;
  /** A crescent flung on its own: horned alike at both ends and as hot at either. */
  twin?: boolean;
  /** How far the flames lick out past its edge toward its tail, in pixels (default 9). */
  lick?: number;
}

/** Steps round a turn in the tables a pixel's angle is looked up in. */
const TURN_STEPS = 2048;
const MOON_T = new Float32Array(TURN_STEPS);
const MOON_R = new Float32Array(TURN_STEPS);

/** Where a pixel lies on a sweep (`sweptOut`): how far along it (0 its tail, 1 its head) and how far out from its centre its edge runs there on screen. */
export const sweptAt = { t: 0, r: 0 };

/** Looks up the pixel `dx`, `dy` from the centre of the last sweep laid out, into `sweptAt`; false where the sweep does not pass. */
export function onSweep(dx: number, dy: number): boolean {
  const bin = Math.floor((Math.atan2(dy, dx) / (Math.PI * 2) + 1) * TURN_STEPS) % TURN_STEPS;
  sweptAt.t = MOON_T[bin] as number;
  sweptAt.r = MOON_R[bin] as number;
  return sweptAt.t >= 0;
}

/**
 * Lays a sweep out as the camera sees it, for `onSweep`: round `centre` through the directions
 * `dirs` (tail first), its edge `out(t)` pixels out. Returns its centre on screen, how far out it
 * gets there, and how far it turns (radians, in the plane it is swept in).
 */
export function sweptOut(x: FxContext, centre: V3, dirs: readonly V3[], out: (t: number) => number): { C: Vec; far: number; round: number } {
  const n = dirs.length - 1;
  const C = x.proj(centre);
  MOON_T.fill(-9);
  let far = 0;
  let round = 0;
  let prev: Vec | null = null;
  for (let i = 0; i <= n; i++) {
    const p = x.proj(add3(centre, dirs[i] as V3, out(i / n)));
    const v: Vec = [p[0] - C[0], p[1] - C[1]];
    if (prev) {
      const a0 = Math.atan2(prev[1], prev[0]);
      const da = Math.atan2(prev[0] * v[1] - prev[1] * v[0], prev[0] * v[0] + prev[1] * v[1]);
      const r0 = Math.hypot(prev[0], prev[1]);
      const r1 = Math.hypot(v[0], v[1]);
      round += len3(add3(dirs[i] as V3, dirs[i - 1] as V3, -1));
      const m = Math.max(1, Math.ceil((Math.abs(da) / (Math.PI * 2)) * TURN_STEPS * 1.5));
      for (let j = 0; j <= m; j++) {
        const k = j / m;
        const bin = (((Math.floor(((a0 + da * k) / (Math.PI * 2)) * TURN_STEPS) % TURN_STEPS) + TURN_STEPS) % TURN_STEPS) | 0;
        MOON_T[bin] = (i - 1 + k) / n;
        MOON_R[bin] = lerp(r0, r1, k);
      }
      far = Math.max(far, r0, r1);
    }
    prev = v;
  }
  return { C, far, round };
}

/** A row of tongues (`teeth`) tabulated every half pixel from `from` to `to`, for painters that ask for it at every pixel. */
export function toothRow(hash: FxContext['hash'], from: number, to: number, step: number, salt: number, seed: number): (u: number) => number {
  const n = Math.max(1, Math.ceil((to - from) * 2));
  const at = Float32Array.from({ length: n }, (_, i) => teeth(hash, i / 2 + from, step, salt, seed));
  return (u) => at[Math.max(0, Math.min(n - 1, ((u - from) * 2 + 0.5) | 0))] as number;
}

/**
 * Paints a great crescent of living fire swept round `centre` through the directions `dirs` (tail
 * first). Its cutting edge is clean and white-hot at its head; inward it burns through gold, flame
 * and orange to red, and its whole inner side is tongues of flame streaming back the way it came,
 * long ones and short. Toward its tail it cools a band at a time (each band is a slimmer crescent
 * within the last, so nothing steps) and flames lick off its outer edge too. It is pointed at its
 * tail, deepest past its middle and comes to a point again just past the blade. As `cool` rises
 * the hot bands go out, it wastes away toward its edge and breaks up into separate licks. Parts
 * behind him (`behind`), and whatever lies over his head, go under the figure.
 */
function blazeMoon(x: FxContext, centre: V3, dirs: readonly V3[], o: Moon, behind: (p: V3) => boolean): void {
  const n = dirs.length - 1;
  if (n < 1) return;
  const { c, hash } = x;
  const cool = o.cool ?? 0;
  const seed = o.seed ?? 0;
  const out = (t: number): number => o.rOut * (o.whole || o.twin ? 1 : 0.88 + 0.12 * Math.sqrt(t));
  const { C, far, round } = sweptOut(x, centre, dirs, out);
  const unders = dirs.map((d, i) => behind(add3(centre, d, out(i / n) * 0.8)));
  const L = round * o.rOut;
  // A short sweep is a slim one: never deeper than about half its length.
  const thick = Math.min(o.thick, L * 0.42) * (1 - cool * 0.35);
  const lick = (o.lick ?? 9) * (1 - cool * 0.4);
  // The tongues: a row of them along the sweep, each `STEP` pixels or so wide (some broad, some
  // slim) with a height of its own, and a finer row over it. 0 between two tongues, up to 1 at the
  // tip of a tall one.
  const STEP = o.whole ? 22 : Math.max(11, Math.min(23, thick * 0.52));
  const row = (step: number, salt: number): ((u: number) => number) => toothRow(hash, -60 - thick, L + thick * 2.8 + 60, step, salt, seed);
  const outer = row(STEP * 1.15, 21);
  const broad = row(STEP, 31);
  const fine = row(STEP * 0.43, 41);
  const gaps = cool > 0.3 && !o.twin ? row(STEP * 2.1, 51) : null;
  const head = x.proj(x.rig.head.o);
  const reach = far * (1 + (lick + 2) / o.rOut);
  const x0 = Math.max(0, Math.floor(C[0] - reach));
  const x1 = Math.min(c.w - 1, Math.ceil(C[0] + reach));
  const y0 = Math.max(0, Math.floor(C[1] - reach));
  const y1 = Math.min(c.h - 1, Math.ceil(C[1] + reach));
  const deepest = o.rOut - thick * 1.65;
  // How deep it is along its sweep.
  const depth = Array.from({ length: 257 }, (_, i) => {
    const t = i / 256;
    return o.whole ? thick : o.twin ? thick * Math.pow(Math.sin(Math.PI * (0.01 + 0.98 * t)), 0.9) : thick * Math.pow(Math.sin(Math.PI * (0.015 + 0.95 * Math.pow(t, 1.45))), 0.8);
  });
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - C[0];
      const dy = py + 0.5 - C[1];
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r > reach || r < 2) continue;
      if (!onSweep(dx, dy)) continue;
      const t = sweptAt.t;
      const edge = out(t);
      const at = (r / sweptAt.r) * edge;
      if (at < deepest * (edge / o.rOut)) continue;
      const d = edge - at;
      const w = depth[Math.round(t * 256)] as number;
      // Deeper in than its longest tongue: nothing burns there.
      if (d >= 0 && (w < 0.6 || d > w * 1.65)) continue;
      const under = (unders[Math.min(n, Math.round(t * n))] as boolean) || ((px + 0.5 - head[0]) / 21) ** 2 + ((py + 2.5 - head[1]) / 24) ** 2 < 1;
      const u = t * L;
      if (d < 0) {
        // Flames licking off its outer edge, none near its head: the cutting edge stays clean.
        const tall = lick * (o.whole || o.twin ? 0.7 : Math.sin(Math.PI * Math.min(1, t * 1.25)) * (1 - 0.35 * t)) * (outer(u - d * 1.5) * 1.25 - 0.3);
        if (-d > tall) continue;
        const e = -d / tall;
        c.glow(px, py, e < 0.35 && cool < 0.4 ? FLAME : e < 0.7 && cool < 0.7 ? ORANGE : RED, 1, under);
        continue;
      }
      // The tongues lean back toward its tail, the more the farther in they reach.
      const lean = o.twin ? u + (0.5 - t) * d * 1.6 : u + d * (1.1 + (0.5 * d) / o.rOut);
      const tongues = broad(lean) * 0.8 + fine(lean + d * (o.twin ? 0 : 0.4)) * 0.24;
      // How hot it still is here: 1 at its head, cooling along to its tail.
      const hot = (o.whole || o.twin ? 1 : smooth(-0.1, 0.8, t)) * (1 - cool);
      const q = d / w;
      const low = cool * 0.75;
      let col: RGB | null = null;
      if (q < 0.17 * smooth(0.25, 0.95, hot) * (0.9 + 0.35 * tongues)) col = WHITE_HOT;
      else if (q < 0.34 * smooth(0.12, 0.75, hot) * (0.85 + 0.5 * tongues)) col = GOLD;
      else if (q < 0.54 * smooth(0.02, 0.55, hot) * (0.75 + 0.75 * tongues)) col = FLAME;
      else if (q < (0.3 + 0.42 * smooth(0, 0.4, hot)) * (0.7 - low + 0.95 * tongues)) col = ORANGE;
      else if (q < (0.55 + 0.38 * smooth(0, 0.3, hot)) * (0.62 - low + 1.1 * tongues)) col = RED;
      if (!col) continue;
      // Burning out, it parts into separate licks, its tail gone first.
      if (gaps && gaps(lean) < (cool - 0.3) * (0.62 - 0.5 * t) * (0.5 + q)) continue;
      c.glow(px, py, col, 1, under);
    }
  }
}

/** Embers and curls of smoke shed off a crescent's outer edge: `rOut` out along `dirs` (tail first), as many as `n`. */
export function shed(x: FxContext, centre: V3, dirs: readonly V3[], rOut: number, k: number, seed: number, n: number): void {
  const { c, hash } = x;
  for (let i = 0; i < n; i++) {
    const t = hash(i, 131 + seed);
    const d = dirs[Math.min(dirs.length - 1, Math.round(t * (dirs.length - 1)))] as V3;
    const q = x.proj(add3(centre, d, rOut * (0.88 + 0.12 * Math.sqrt(t)) + 1 + hash(i, 132 + seed) * 4));
    const drift = hash(i, 133 + seed) * 5;
    if (t < 0.22) {
      puff(c, q[0], q[1] - drift, 1.6 + hash(i, 134) * 1.8, i % 2 ? SMOKE : SMOKE_DARK, 0.5 * k * (1 - t), true);
      continue;
    }
    c.glow(q[0], q[1] - drift, i % 3 ? GOLD : WHITE_HOT, Math.min(1, k * (0.6 + 0.5 * t)));
    c.glow(q[0], q[1] - drift + 1, ORANGE, Math.min(1, k * (0.45 + 0.5 * t)));
  }
}

/** Streaks of fire thrown on off a crescent's head, the way it was going: `rOut` out along `dirs` (tail first), `far` how far on (default 1). */
export function thrown(x: FxContext, centre: V3, dirs: readonly V3[], rOut: number, seed: number, far = 1): void {
  const { c, hash } = x;
  const m = dirs.length - 1;
  const head = dirs[m] as V3;
  const step = add3(head, dirs[Math.max(0, m - 3)] as V3, -1);
  for (let i = 0; i < 7; i++) {
    const r = rOut * (0.76 + 0.24 * hash(i, 136 + seed));
    const go = (0.25 + 1.3 * hash(i, 137 + seed)) * far;
    const p = x.proj(add3(centre, add3(head, step, go), r));
    const q = x.proj(add3(centre, add3(head, step, go + (0.6 + hash(i, 138 + seed)) * far), r));
    const l = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1])));
    for (let j = 0; j <= l; j++) {
      const t = j / l;
      const s: Vec = [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
      c.glow(s[0], s[1], t > 0.6 ? WHITE_HOT : GOLD, 0.35 + 0.65 * t);
      if (i % 2) c.glow(s[0], s[1] + 1, t > 0.5 ? FLAME : ORANGE, 0.3 + 0.6 * t);
    }
  }
}

/**
 * A slash's swoosh: a great crescent of fire swept from the blade angle `from` (its plane's `roll`
 * and `yaw`, by default the pose's) to where the blade is in the pose. It is flung out well past the
 * steel: its edge runs `reach` pixels from the grip (default 84; the blade is 46 long), its belly
 * `width` of that deep (default 0.5) and more where its tongues lick in. `cool` (0 to 1) burns it
 * out, for the frames after the blow. Opened out on screen when the swing comes at the viewer, never
 * over his head, behind the figure where it passes behind him. Embers and smoke are shed off it and,
 * while it is hot, streaks of fire thrown on ahead of its head (`seed` changes its flicker). `lift`
 * raises the middle it turns round above the grip, by so many pixels: for a cut whose hands drop as
 * it falls, so its arc towers over him and ends on the floor.
 */
export const fireArc =
  (s: { from: number; roll?: number; yaw?: number; reach?: number; width?: number; cool?: number; lift?: number }, seed = 0): Extra =>
  (x) => {
    const p = x.rig.pose;
    const roll1 = p.roll ?? 0;
    const yaw1 = p.yaw ?? 0;
    const roll0 = s.roll ?? roll1;
    const yaw0 = s.yaw ?? yaw1;
    const turn = Math.max(Math.abs(p.weapon - s.from), Math.abs(roll1 - roll0), Math.abs(yaw1 - yaw0));
    const n = Math.max(2, Math.ceil(turn / 4));
    const dirs: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      dirs.push(weaponAxes(lerp(s.from, p.weapon, k), lerp(roll0, roll1, k), lerp(yaw0, yaw1, k)).u);
    }
    const seen = faceCamera(x, dirs);
    const cool = s.cool ?? 0;
    const rOut = s.reach ?? 84;
    const o = add3(x.rig.weapon.o, [0, 1, 0], s.lift ?? 0);
    blazeMoon(x, o, seen, { rOut, thick: rOut * (s.width ?? 0.5), cool, seed }, x.behind);
    shed(x, o, seen, rOut, 1 - cool * 0.5, seed, 18);
    if (cool < 0.3 && !s.lift) thrown(x, o, seen, rOut, seed);
  };

/**
 * A blazing ring laid level round him at `height`, for his spinning slash: a very broad crescent of
 * fire whose edge runs `radius` out, `band` of that deep, from the angle `from` round him to `to`
 * (degrees in the frame of the pose's `turn`, as the engine's `fx.ring`: 0 the way he faces at turn
 * 0, 90 his right there), its faint tail at `from` and its hot head at `to`. Its far side is raised
 * and its near side dropped a little, so it reads as a wide disc. `cool` (0 to 1) burns it out.
 */
export const fireRing =
  (from: number, to: number, height = 24, radius = 108, band = 0.5, cool = 0, seed = 0): Extra =>
  (x) => {
    const turn = x.rig.pose.turn ?? 0;
    const n = Math.max(2, Math.ceil(Math.abs(to - from) / 5));
    const dirs: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const a = rad(lerp(from, to, i / n) - turn);
      const flat: V3 = [Math.cos(a), 0, Math.sin(a)];
      dirs.push([flat[0], -RING_OPEN * x.cam.world(flat)[2], flat[2]]);
    }
    const centre: V3 = [x.rig.pelvis.o[0], height, x.rig.pelvis.o[2]];
    const mid = x.depth(centre);
    blazeMoon(x, centre, dirs, { rOut: radius, thick: radius * band, cool, seed, lick: 7 }, (p) => x.depth(p) < mid - 1);
    shed(x, centre, dirs, radius, 1 - cool * 0.5, seed, 16);
    if (cool < 0.3) thrown(x, centre, dirs, radius * 0.98, seed, 0.6);
  };

/** How far a level ring's far side is raised and its near side dropped, as a share of its radius. */
const RING_OPEN = 0.12;

/**
 * A tongue of fire `h` pixels tall rising from a screen point, `w` wide at its root and
 * wavering to its tip (`sway` -1 to 1 bends it), coloured hottest at the root.
 */
export function tongue(c: Canvas, x: number, y: number, h: number, w: number, sway: number, a: number, under = false): void {
  const n = Math.max(1, Math.round(h));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const half = w * (1 - t) * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 2 + 0.3)));
    const cx = x + sway * t * t * h * 0.35;
    const cy = y - i;
    for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
      const edge = Math.abs(dx) / Math.max(0.5, half);
      if (edge > 1) continue;
      c.glow(cx + dx, cy, fireAt(Math.min(1, t * 0.85 + edge * 0.35)), a * (1 - t * 0.3), under);
    }
  }
}

/**
 * A body of flame: its half width `w` along its length `t` (0 its root, 1 its end) and its colour
 * across it, from `cool` along the fire ramp at its heart to red at its edges and end (cool 0 white-hot,
 * 1 all but burnt out). It runs from a screen point `len` pixels along `dir`, its edges ragged and
 * its spine wavering `bend` pixels to one side and back.
 */
function blaze(x: FxContext, p: Vec, dir: Vec, len: number, w: (t: number) => number, o: { cool?: number; bend?: number; seed?: number; under?: boolean } = {}): void {
  const { c, hash } = x;
  const cool = o.cool ?? 0;
  const seed = o.seed ?? 0;
  const n = Math.max(1, Math.round(len * 1.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const half = w(t) * (0.86 + 0.28 * hash(Math.floor(i / 3), 251 + seed));
    if (half <= 0.2) continue;
    const off = (o.bend ?? 0) * Math.sin(t * Math.PI * 1.7) * t;
    for (let s = -half; s <= half; s += 0.6) {
      const e = Math.abs(s) / half;
      const v = cool * 0.8 + t * 0.42 + e * e * 0.5;
      if (v > 1.12) continue;
      c.glow(p[0] + dir[0] * t * len - dir[1] * (s + off), p[1] + dir[1] * t * len + dir[0] * (s + off), fireAt(v), e > 0.8 ? 0.8 : 1, o.under);
    }
  }
}

/**
 * Flare Thrust's jet (`k` how far it has run out, 1 its full length; `cool` 0 to 1 how far it has
 * burnt out): a great spearhead of fire roaring out along the blade to a long point as far out as the
 * thrust strikes, broad at its shoulders: a white-hot heart in gold, flame and orange, its whole
 * edge tongues of fire raked back the way it came. The blade shows through its root, dark in the
 * fire, before the heart closes over it. Side on a backwash of long tongues streams from the guard
 * back past him, and a ring of fire bursts round it (`ring` 0 to 1, how far it has opened); sparks
 * fly on ahead. Burning out (`cool` over 0.4), what is
 * left of it hangs along the line in separate tongues, embers and smoke, its root gone first. Side
 * on it runs straight ahead. Toward the viewer it comes down the screen past the feet, broadest near
 * its end; away from them it runs up past the head, under the figure.
 */
export const jet =
  (k: number, cool = 0, seed = 0, ring = -1): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, hash, rig } = x;
    const { side, away } = facing(x);
    const v = x.cam.vec(x.dir);
    // Seen end on the thrust is a stub: the jet opens out down the screen, or up it going away.
    const d: Vec = side ? v : away ? [v[0] * 0.35, v[1] - 0.3] : [v[0] * 0.35, 0.62];
    const l = Math.hypot(d[0], d[1]) || 1;
    const dir: Vec = [d[0] / l, d[1] / l];
    const m: Vec = [-dir[1], dir[0]];
    const len = (side ? 93 : 92) * k;
    const P = x.proj(add3(rig.weapon.o, x.dir, side ? 2 : 6));
    const fat = side ? 24 : away ? 21 : 23;
    const peak = side ? 0.48 : 0.56;
    // Half its width along it, 0 at its root to 1 at its point.
    const w = (t: number): number => fat * (t < peak ? 0.24 + 0.76 * Math.pow(t / peak, 1.2) : Math.pow((1 - t) / (1 - peak), 0.85));
    // The steel shows through its root: only past here does the fire close over the blade.
    const bare = Math.hypot(v[0], v[1]) * (len3(add3(x.tip, rig.weapon.o, -1)) - 6) * 0.66;
    const on = (t: number, s: number): Vec => [P[0] + dir[0] * t * len + m[0] * s, P[1] + dir[1] * t * len + m[1] * s];
    if (cool <= 0.4) {
      // Side on, its backwash: long tongues streaming from the guard back past him, under the figure.
      if (side) {
        for (const [i, s, far] of [[0, -9, 62], [1, 1, 84], [2, 9, 70]] as const) {
          blaze(x, on(0.04, s), [-dir[0], -dir[1]], far * (1 - cool), (t) => 6.5 * (t < 0.3 ? Math.pow(t / 0.3, 0.7) : Math.pow((1 - t) / 0.7, 0.85)), { cool: 0.3 + cool, bend: s * 0.5, seed: seed + i, under: true });
        }
      }
      const wide = fat * 1.6;
      const E = on(1, 0);
      for (let py = Math.floor(Math.min(P[1], E[1]) - wide); py <= Math.max(P[1], E[1]) + wide; py++) {
        for (let px = Math.floor(Math.min(P[0], E[0]) - wide); px <= Math.max(P[0], E[0]) + wide; px++) {
          const rx = px + 0.5 - P[0];
          const ry = py + 0.5 - P[1];
          const u = rx * dir[0] + ry * dir[1];
          const t = u / len;
          if (t <= 0 || t >= 1) continue;
          // Its spine wavers a little as it burns; the tongues of its two edges are their own.
          const s = rx * m[0] + ry * m[1] + Math.sin(t * 6 + seed * 2.1) * 2.6 * t * (1 - t) * 4;
          const e = Math.abs(s);
          const half = w(Math.min(0.999, t + (e / len) * 0.3));
          if (half <= 0 || e > half * 1.5) continue;
          const row = s < 0 ? 61 : 71;
          const lean = u + e * 1.35;
          const tongues = teeth(hash, lean, 24, row, seed) * 0.75 + teeth(hash, u + e * 1.7, 10, row + 4, seed) * 0.28;
          const q = e / half;
          const hot = smooth(-0.25, 0.4, t) * (1 - cool);
          let col: RGB | null = null;
          if (q < 0.32 * smooth(0.2, 0.9, hot) * (0.85 + 0.4 * tongues)) col = WHITE_HOT;
          else if (q < 0.52 * smooth(0.1, 0.7, hot) * (0.8 + 0.55 * tongues)) col = GOLD;
          else if (q < 0.72 * smooth(0, 0.5, hot) * (0.75 + 0.7 * tongues)) col = FLAME;
          else if (q < (0.35 + 0.53 * smooth(0, 0.4, hot)) * (0.72 + 0.8 * tongues)) col = ORANGE;
          else if (q < (0.6 + 0.42 * smooth(0, 0.3, hot)) * (0.66 + 0.95 * tongues)) col = RED;
          if (col) c.glow(px, py, col, 1, away || u < bare - e * 0.8);
        }
      }
    } else {
      // Burning out: separate tongues strung out along the line, the farther the bigger.
      const left = 1.25 - cool;
      for (let i = 0; i < 9; i++) {
        const t = 0.12 + cool * 0.25 + i * (0.066 - cool * 0.01) + hash(i, 261 + seed) * 0.05;
        const big = (0.55 + 0.55 * hash(i, 262 + seed)) * left * (0.6 + 0.5 * t);
        const sg = i % 2 ? 1 : -1;
        blaze(x, on(t, sg * fat * (0.12 + 0.55 * hash(i, 268 + seed)) * (0.6 + 0.4 * left)), dir, len * Math.min(0.5 * big, 1 - t), (u) => fat * 0.36 * big * (u < 0.35 ? 0.3 + 2 * u : Math.pow((1 - u) / 0.65, 0.9)), { cool: cool * 0.8, bend: sg * 5, seed: seed + i, under: away });
        puff(c, ...on(t + 0.06, sg * fat * 0.5 - 4 * cool), 2 + hash(i, 263) * 2.4, i % 2 ? SMOKE : SMOKE_DARK, 0.55 * cool, true);
      }
    }
    // A ring of fire bursting round it: seen side on a tall, thin ellipse, its far half under it.
    if (side && ring >= 0 && ring < 1) {
      const R = fat * (1.25 + 0.5 * ring);
      const p = on(0.6 - ring * 0.12, 0);
      const n = Math.ceil(R * 9);
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2;
        const back = Math.cos(th) < 0;
        const deep = (3 + 5 * teeth(hash, th * R, 11, 91, seed)) * (1 - ring * 0.6);
        for (let j = 0; j < deep; j++) {
          const a = Math.cos(th) * R * 0.27 - j * 1.1;
          const b = Math.sin(th) * (R - j * 0.35);
          c.glow(p[0] + dir[0] * a + m[0] * b, p[1] + dir[1] * a + m[1] * b, fireAt(ring * 0.4 + (j / deep) * 0.95), 1, back);
        }
      }
    }
    for (let i = 0; i < 18; i++) {
      const q = on(0.4 + hash(i, 266 + seed) * 0.6, (hash(i, 267 + seed) - 0.5) * fat * 3.2);
      c.glow(q[0], q[1], i % 3 ? GOLD : WHITE_HOT, 1 - cool * 0.4, away);
      c.glow(q[0] - dir[0], q[1] - dir[1], ORANGE, 0.85 - cool * 0.4, away);
      c.glow(q[0] - dir[0] * 2, q[1] - dir[1] * 2, RED, 0.7 - cool * 0.4, away);
    }
  };

/**
 * Ring of Fire's ring on the floor (`k` how tall its flames stand, 1 full height; `cool` 0 to 1 how
 * far it has burnt down): a broad band of burning floor round the body, its edge `radius` out, from
 * the angle `from` to `to` (as `fireRing`), licking inward, with tall tongues of flame standing up
 * all along it, tallest at its hot head. What of it is behind goes under the figure.
 */
export const floorRing =
  (from: number, to: number, k: number, cool = 0, radius = 108, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { rig, hash } = x;
    const g: V3 = [rig.pelvis.o[0], 0.5, rig.pelvis.o[2]];
    const turn = rig.pose.turn ?? 0;
    const mid = x.depth(g);
    const span = Math.abs(to - from);
    const whole = span >= 359;
    const at = (t: number, r: number): V3 => {
      const a = rad(lerp(from, to, t) - turn);
      return [g[0] + Math.cos(a) * r, 0.5, g[2] + Math.sin(a) * r];
    };
    const dirs: V3[] = [];
    const n = Math.max(2, Math.ceil(span / 5));
    for (let i = 0; i <= n; i++) {
      const a = rad(lerp(from, to, i / n) - turn);
      dirs.push([Math.cos(a), 0, Math.sin(a)]);
    }
    blazeMoon(x, g, dirs, { rOut: radius, thick: radius * 0.36, cool, seed, whole, lick: 0 }, (p) => x.depth(p) < mid - 1);
    // Flames standing up off it, the farthest first.
    const m = Math.round((span / 360) * 40);
    const stand = Array.from({ length: m }, (_, i) => {
      const t = (i + hash(i, 271 + seed) * 0.8) / m;
      return { i, t, p3: at(t, radius - 3 - hash(i, 272 + seed) * 12) };
    }).sort((a, b) => x.depth(a.p3) - x.depth(b.p3));
    for (const { i, t, p3 } of stand) {
      const head = whole ? 1 : 0.25 + 0.75 * t;
      const p = x.proj(p3);
      const h = (11 + hash(i, 273 + seed) * 25) * k * head;
      const fat = (2.6 + hash(i, 274) * 1.9) * (0.6 + 0.4 * k);
      blaze(x, p, [0, -1], h, (u) => fat * (u < 0.25 ? 0.7 + u * 1.2 : Math.pow((1 - u) / 0.75, 0.8)), { cool: cool + 0.05, bend: (hash(i, 275 + seed) - 0.5) * 9, seed: i + seed, under: x.depth(p3) < mid - 1 });
    }
    for (let i = 0; i < 26 * (span / 360); i++) {
      const p3 = at(hash(i, 276 + seed), radius + (hash(i, 277 + seed) - 0.7) * 22);
      const p = x.proj([p3[0], 8 + hash(i, 278 + seed) * 34, p3[2]]);
      const under = x.depth(p3) < mid - 1;
      x.c.glow(p[0], p[1], i % 3 ? GOLD : WHITE_HOT, 1 - cool * 0.5, under);
      x.c.glow(p[0], p[1] + 1, ORANGE, 0.8 - cool * 0.4, under);
    }
  };

/** Where Pyre Drop's fires burst: degrees round from straight ahead, how far out (pixels) and how tall each burns. */
const PYRES: readonly [number, number, number][] = [
  [-66, 50, 0.46],
  [-42, 68, 0.66],
  [-19, 86, 0.86],
  [2, 100, 1],
  [21, 84, 0.8],
  [44, 66, 0.62],
  [68, 50, 0.44],
];

/**
 * Pyre Drop's fires (`k` how tall they stand, 1 full height; `cool` 0 to 1 how far they have burnt
 * down; `off` pixels they have lifted off the floor): a great blaze bursting up out of the ground in
 * a fan ahead of the body, tall tongues of flame as high as he is, the middle one tallest where the
 * blade struck, each forking into smaller ones, from a glowing crack in the floor between them; the
 * strike flashes as they burst (cool 0). The ones nearer the viewer than he is stand lower, so his
 * face and body show over them.
 */
export const pyre =
  (k: number, cool = 0, off = 0, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const g = rig.pelvis.o;
    const { side, away } = facing(x);
    const spot = (deg: number, r: number): V3 => [g[0] * 0.5 + Math.cos(rad(deg)) * r, 0, g[2] + Math.sin(rad(deg)) * r * (side ? 0.8 : 1)];
    /** How far out the fan runs at an angle: a point ahead of him, drawing in to his sides. */
    const fan = (deg: number): number => 100 - 50 * Math.pow(Math.abs(deg - 1) / 67, 1.05);
    // The crack they burst from.
    for (let deg = -72; deg <= 74; deg += 0.4) {
      const jag = Math.sin(deg * 0.55) * 2 + Math.sin(deg * 1.7) * 1.2;
      const p3 = spot(deg, fan(deg) + jag);
      const p = x.proj(p3);
      const e = Math.abs(deg - 1) / 73;
      const under = x.behind(p3);
      for (let dy = -2; dy <= 2; dy++) c.glow(p[0], p[1] + dy, fireAt(clamp(cool * 0.8 + e * 0.6 + Math.abs(dy) * 0.22, 0, 1)), Math.min(1, k * 1.6) * (1 - cool * 0.5) * (Math.abs(dy) > 1 ? 0.7 : 1), under);
    }
    const fires = PYRES.map(([deg, r, h], i) => ({ p3: spot(deg, r), h: side ? h * (deg > 30 ? 0.75 : 1) : away ? h : h * (Math.abs(deg) < 30 ? 0.62 : 0.85), i })).sort((a, b) => x.depth(a.p3) - x.depth(b.p3));
    // A flame's outline: a full belly low down drawn up to a point; lifted off the floor it tapers below too.
    const flame = (w: number) => (u: number): number => w * (u < 0.24 ? (off > 0 ? 0.15 : 0.75) + (u / 0.24) * (off > 0 ? 0.85 : 0.25) : Math.pow((1 - u) / 0.76, 0.85));
    for (const { p3, h, i } of fires) {
      const p = x.proj(p3);
      const under = x.behind(p3);
      const tall = 82 * h * k;
      const lean = hash(i, 281 + seed) < 0.5 ? -1 : 1;
      for (const s of [-lean, lean]) {
        blaze(x, [p[0] + s * (4 + h * 4), p[1] - off * (0.5 + hash(i + s, 282 + seed))], [s * 0.18, -0.98], tall * (0.42 + 0.24 * hash(i + s, 283 + seed)), flame(2.6 + h * 2.8), { cool: cool + 0.12, bend: s * 7, seed: seed + i * 7 + s, under });
      }
      blaze(x, [p[0], p[1] - off], [0, -1], tall, flame(3.6 + 5.4 * h), { cool, bend: lean * (5 + hash(i, 284 + seed) * 7), seed: seed + i * 7, under });
      for (let j = 0; j < 5; j++) {
        const q: Vec = [p[0] + (hash(j + i * 5, 285 + seed) - 0.5) * 34, p[1] - tall * (0.5 + hash(j + i * 5, 286 + seed) * 0.7) - 2];
        c.glow(q[0], q[1], j % 2 ? GOLD : WHITE_HOT, 1 - cool * 0.5, under);
        c.glow(q[0], q[1] + 1, ORANGE, 0.8 - cool * 0.4, under);
        c.glow(q[0], q[1] + 2, RED, 0.6 - cool * 0.4, under);
      }
      if (cool > 0.3) puff(c, p[0] + (hash(i, 287) - 0.5) * 10, p[1] - off - tall * 0.8, 3 + hash(i, 288) * 2.6, i % 2 ? SMOKE : SMOKE_DARK, 0.55 * cool, under);
    }
    if (cool === 0) starburst(c, x.proj([x.tip[0], 2, x.tip[2]]), 2.2, WHITE_HOT, GOLD, 1, x.behind(x.tip));
  };

/**
 * Flames licking up off the blade (strength k): tongues rising from its edge (fire rises up the
 * screen whichever way the blade points), taller toward the point, and embers drifting up off it.
 * Ablaze (k over about 0.6, in his moves) a soft orange halo burns under the figure round the
 * blade and the tongues run its whole length; at rest only a few flicker near the point, so the
 * dark steel still reads as a sword.
 */
export const flames =
  (k: number, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const w = rig.weapon;
    const halo = clamp((k - 0.55) * 0.7, 0, 0.32);
    if (halo > 0) {
      for (let i = 0; i <= 12; i++) {
        const p = x.proj(add3(add3(w.o, w.u, 10 + i * 3), w.v, 2));
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dy * dy <= 5) c.glow(p[0] + dx, p[1] + dy, dx * dx + dy * dy <= 1 ? FLAME : ORANGE, halo, true);
      }
    }
    // At rest the tongues keep to the outer half of the blade.
    const from = k < 0.6 ? 24 : 11;
    const n = k < 0.6 ? 6 : 11;
    for (let i = 0; i < n; i++) {
      const along = from + i * ((44 - from) / n) + hash(i, 90 + seed) * 2;
      const p = x.proj(add3(add3(w.o, w.u, along), w.v, 2.2 + hash(i, 91 + seed) * 1.2));
      const h = (3.5 + hash(i, 92 + seed) * 8) * k * (0.55 + 0.45 * (along / 44));
      // Off a blade held beyond him (seen from behind, raised in front of him) the figure hides
      // them, but where they lick out past him.
      tongue(c, p[0], p[1], h, 1.3 + hash(i, 94 + seed) * 1, hash(i, 93 + seed) * 2 - 1, Math.min(1, k * 1.5), x.behind(add3(w.o, w.u, along)));
    }
    embers(Math.min(1, k * 0.9), seed, x.tip, 12)(x);
  };

/**
 * The blade's point scraping the floor (strength k): a short curved streak of white-hot and gold
 * sparks along the floor behind where the point now is (`back` pixels of it, curving up at its
 * start), and a few sparks thrown up and forward off it.
 */
export const scrape =
  (k: number, back = 16, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, hash, tip } = x;
    const g: V3 = [tip[0], Math.max(0.5, tip[1]), tip[2]];
    const n = Math.ceil(back * 1.5);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p3: V3 = [g[0] - t * back, 0.5 + t * t * 6, g[2] + Math.sin(t * 2.2) * 2];
      const p = x.proj(p3);
      const a = k * (1 - t * 0.75);
      c.glow(p[0], p[1], t < 0.3 ? WHITE_HOT : t < 0.6 ? GOLD : ORANGE, a);
      c.glow(p[0], p[1] + 1, t < 0.5 ? FLAME : RED, a * 0.6);
    }
    for (let i = 0; i < 8; i++) {
      const p = x.proj([g[0] + hash(i, 241 + seed) * 6, 1 + hash(i, 242 + seed) * 9, g[2] + (hash(i, 243 + seed) - 0.5) * 6]);
      c.glow(p[0], p[1], i % 2 ? GOLD : WHITE_HOT, k);
    }
  };

/**
 * Embers (strength k): sparks drifting up round a point (hero space; by default round him, from
 * his knees to his head), `spread` pixels about it, each a hot pixel with a fainter one below it.
 */
export const embers =
  (k: number, seed = 0, at?: V3, spread = 22, n = 10): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const centre = at ?? add3(rig.pelvis.o, [0, 12, 0]);
    for (let i = 0; i < n; i++) {
      const rise = ((hash(i, 121) + seed * 0.13 * (0.6 + hash(i, 122))) % 1) * spread * 1.4;
      const p3: V3 = [centre[0] + (hash(i, 123) - 0.5) * spread, centre[1] - spread * 0.3 + rise, centre[2] + (hash(i, 124) - 0.5) * spread];
      const p = x.proj(p3);
      const a = Math.min(1, k * (1 - rise / (spread * 1.4)) * 1.2);
      const under = x.behind(p3) && Math.abs(p3[2] - centre[2]) > 4;
      c.glow(p[0], p[1], i % 3 === 0 ? WHITE_HOT : GOLD, a, under);
      c.glow(p[0], p[1] + 1, i % 2 ? ORANGE : RED, a * 0.7, under);
    }
  };

/**
 * Afterimages of him in his fire trailing a dash (strength k): two or three copies of his outline
 * spaced out behind him on screen, each an ember edge (gold on the nearest, then orange, then red)
 * round a dark, see-through inside, each fainter than the one before, under the figure so he stays
 * clean. Toward or away from the viewer the dash runs along the screen's depth, so two small, faint
 * copies are set off to one side and a little back, clear of his head, rather than stacked over it.
 */
export const ghosts =
  (k: number, gap = 15): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c } = x;
    const { side } = facing(x);
    const v = x.cam.vec([-1, 0, 0]);
    const vl = Math.hypot(v[0], v[1]) || 1;
    // On screen: straight back side on; toward or away from the viewer off to his right and up.
    const step: Vec = side ? [(v[0] / vl) * gap, (v[1] / vl) * gap] : [gap * 0.62 * (x.cam.vec([0, 0, 1])[0] > 0 ? 1 : -1), -gap * 0.2];
    const copies: [RGB, RGB, number][] = side
      ? [
          [GOLD, ORANGE, 0.9],
          [ORANGE, RED, 0.62],
          [RED, DEEP, 0.4],
        ]
      : [
          [GOLD, ORANGE, 0.55],
          [ORANGE, RED, 0.34],
        ];
    // How deep inside the silhouette each pixel lies: 1 on its edge, 2 just inside, 3 deeper.
    const W = c.w;
    const H = c.h;
    const inside = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let px = 0; px < W; px++) if (c.opaque(px, y)) inside[y * W + px] = 3;
    for (let pass = 1; pass <= 2; pass++) {
      for (let y = 0; y < H; y++) {
        for (let px = 0; px < W; px++) {
          const i = y * W + px;
          if ((inside[i] as number) < 3) continue;
          const nb = [px > 0 ? inside[i - 1] : 0, px < W - 1 ? inside[i + 1] : 0, y > 0 ? inside[i - W] : 0, y < H - 1 ? inside[i + W] : 0];
          if (nb.some((q) => (q as number) < pass)) inside[i] = pass;
        }
      }
    }
    const inner: RGB = [44, 18, 14];
    for (let j = copies.length - 1; j >= 0; j--) {
      const [edge, mid, a] = copies[j] as [RGB, RGB, number];
      const dx = Math.round(step[0] * (j + 1) * (0.55 + 0.45 * k));
      const dy = Math.round(step[1] * (j + 1) * (0.55 + 0.45 * k));
      for (let y = 0; y < H; y++) {
        for (let px = 0; px < W; px++) {
          const d = inside[y * W + px] as number;
          if (!d) continue;
          const col = d === 1 ? edge : d === 2 ? mid : inner;
          c.glow(px + dx, y + dy, col, a * k * (d === 1 ? 1 : d === 2 ? 0.7 : 0.32), true);
        }
      }
    }
  };

/** How a view sees his forward axis: side on, toward the viewer or away from them, and which way it runs on screen. */
function facing(x: FxContext): { side: boolean; away: boolean; dir: Vec } {
  const fv = x.cam.vec([1, 0, 0]);
  const fl = Math.hypot(fv[0], fv[1]);
  const side = fl > 0.45;
  return { side, away: !side && fv[1] < 0, dir: side ? [fv[0] / fl, fv[1] / fl] : fv[1] < 0 ? [0, -1] : [0, 1] };
}

/**
 * A crescent of living fire flung on its own (`blazeMoon`), bowed the way he faces: its middle at
 * `C` (hero space), its edge `R` out from there, `flat` how much it is foreshortened along its
 * flight on screen, `thick` its depth as a share of `R`, `cool` how far it has burnt out.
 */
function bowed(x: FxContext, C: V3, R: number, flat: number, thick: number, cool: number, seed: number, under: boolean): void {
  const { cam } = x;
  const { dir } = facing(x);
  const across: Vec = [-dir[1], dir[0]];
  // Round its bow, from one horn to the other, as directions the camera sees flat on.
  const dirs = Array.from({ length: 25 }, (_, i): V3 => {
    const a = rad(lerp(-88, 88, i / 24));
    const u: Vec = [dir[0] * Math.cos(a) * flat + across[0] * Math.sin(a), dir[1] * Math.cos(a) * flat + across[1] * Math.sin(a)];
    return cam.local([u[0], -u[1], 0]);
  });
  blazeMoon(x, C, dirs, { rOut: R, thick: R * thick, cool, seed, lick: 5, twin: true }, () => under);
}

/**
 * The Blazing Crescent just as it leaves the blade, `out` pixels on from where it is born and `cool`
 * how far it has thinned (0 as it is born): the game draws the crescent in flight, so the sprite
 * shows only its birth and first moment. A great crescent of living fire bowed the way it flies, a
 * white-hot leading edge, tongues of flame streaming back off its hollow side. Drawn as a sprite
 * artist would in each view: side on it stands taller than he does ahead of him, born off the end of
 * the rising slash; toward the viewer it is a broad, flat sliver leaving low and toward them below
 * his feet; away from them a wide arch flying off beyond his head. It never covers his head.
 */
export const crescent =
  (out: number, cool: number, seed = 0): Extra =>
  (x) => {
    const { side, away } = facing(x);
    const g = x.rig.pelvis.o;
    const C: V3 = side ? [g[0] + 56 + out, 42, g[2]] : away ? [g[0] + out, 96, g[2]] : [g[0] + 8 + out, 2, g[2]];
    bowed(x, C, side ? 66 : away ? 58 : 66, side ? 0.86 : away ? 0.72 : 0.6, (side ? 0.44 : 0.56) - cool * 0.2, cool, seed, false);
  };

/**
 * Flashfire's bow wave (`cool` 0 to 1 how far it has burnt out): the fire he drives before him as
 * he dashes, a crescent as wide as the lane he burns, bowed ahead of him and streaming back round
 * him on both sides, always under the figure. Toward the viewer it runs low before his feet, away
 * from them it arches over his head.
 */
export const bowWave =
  (cool: number, seed = 0): Extra =>
  (x) => {
    const { side, away } = facing(x);
    const g = x.rig.pelvis.o;
    const C: V3 = side ? [g[0] - 2, 38, g[2]] : away ? [g[0] - 4, 54, g[2]] : [g[0] - 4, 30, g[2]];
    bowed(x, C, side ? 54 : 50, side ? 1.12 : away ? 1 : 0.95, 0.42, cool, seed, true);
  };

/**
 * Inferno Burst's fireball, blooming at the sword's point, `k` how far it has bloomed (0 a spark, 1
 * full size), `fade` (0 to 1) how far it has burnt out into smoke, `R0` its full radius in pixels: a
 * white-hot heart, gold, orange and red, its whole rim long, ragged tongues of flame whirling off
 * it, a pale violet shock ring flying out round it (`ring` 0 to 1 how far), embers and billows of
 * smoke. Side on it blooms at `at` (hero space) ahead of the thrust, its ring standing square to his
 * forward axis (a tall ellipse). The game draws the great blast at the target itself, so in the other
 * views this is a smaller bloom at the point, placed where it never covers him: toward the viewer low
 * and just below his feet, its ring a wide ellipse on the floor; away from them over and beyond his
 * head, painted over him.
 */
export const fireball =
  (at: V3, k: number, fade = 0, R0 = 34, ring = -1, seed = 0): Extra =>
  (x) => {
    const { c, hash, rig } = x;
    const { side, away } = facing(x);
    const g = rig.pelvis.o;
    const spot: V3 = side ? at : away ? [g[0] + (at[0] - g[0]) * 0.4, at[1] + 66, at[2]] : [g[0] + (at[0] - g[0]) * 0.95, 4, at[2]];
    const R = side ? R0 : R0 * 0.8;
    const P = x.proj(spot);
    const under = side && x.behind(spot);
    const r = R * (0.35 + 0.65 * clamp(k, 0, 1));
    // Smoke billowing up round it as it burns out.
    if (fade > 0) {
      for (let i = 0; i < 12; i++) {
        const th = (i / 12) * Math.PI * 2 + hash(i, 154);
        const out = r * (0.35 + 0.5 * hash(i, 155));
        puff(c, P[0] + Math.cos(th) * out, P[1] + Math.sin(th) * out * 0.8 - fade * 12, (4 + hash(i, 156) * 5) * (0.7 + 0.5 * fade), i % 2 ? SMOKE : SMOKE_DARK, Math.min(0.85, fade * 1.6) * (1.3 - fade), under);
      }
    }
    // The ball: long tongues round it, all whirling off the same way and blown a little upward.
    const ball = r * (1 - fade * 0.55);
    const reach = Math.ceil(ball * 1.45);
    const n = Math.max(7, Math.round(ball / 3));
    for (let dy = -reach; dy <= reach && fade < 0.8; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = Math.hypot(dx, dy) / ball;
        if (d > 1.45) continue;
        const ang = Math.atan2(dy, dx) / (Math.PI * 2) + 0.5;
        const spun = (ang + 0.07 * d * d + 1) % 1;
        const tongues = teeth(hash, spun * n * 10, 10, 151, seed) * smooth(0, 0.06, Math.min(spun, 1 - spun) + 0.03);
        const q = d / (0.72 + 0.5 * tongues + (dy < 0 ? 0.1 : 0)) + fade * 0.55;
        if (q > 1 + fade * 0.4) continue;
        c.glow(P[0] + dx, P[1] + dy, q < 0.36 ? WHITE_HOT : q < 0.56 ? GOLD : q < 0.75 ? FLAME : q < 0.92 ? ORANGE : RED, 1, under);
      }
    }
    const ringK = ring >= 0 ? ring : clamp(k * 0.6 + fade * 0.7, 0, 1);
    if (ringK > 0.05) {
      const ex = side ? 0.42 : 1;
      const ey = side ? 1 : away ? 0.62 : 0.42;
      const rr = R * (0.95 + 0.85 * ringK) * (side ? 1 : 1.25);
      const ra = 1 - ringK * 0.75;
      const m = Math.ceil(rr * 8);
      for (let i = 0; i < m; i++) {
        const th = (i / m) * Math.PI * 2;
        for (const [dr, col, al] of [[0, VIOLET_PALE, 1], [1, VIOLET_PALE, 0.9], [2, VIOLET, 0.75], [3, VIOLET, 0.4], [-1, WHITE_HOT, 0.6]] as [number, RGB, number][]) {
          c.glow(P[0] + Math.cos(th) * (rr + dr) * ex, P[1] + Math.sin(th) * (rr + dr) * ey, col, al * ra, under);
        }
      }
    }
    for (let i = 0; i < 20; i++) {
      const th = hash(i, 152) * Math.PI * 2;
      const d = r * (1 + hash(i, 153) * 0.7) + fade * 12;
      const px = P[0] + Math.cos(th) * d;
      const py = P[1] + Math.sin(th) * d * 0.9 - fade * 6;
      const a = clamp(1.2 * (1 - fade) * Math.min(1, k * 2), 0, 1);
      c.glow(px, py, i % 3 ? GOLD : WHITE_HOT, a, under);
      c.glow(px, py + 1, ORANGE, a * 0.7, under);
    }
  };

/**
 * Flashfire's wake (strength k): a straight lane of small flames on the floor behind him (`len`
 * pixels back from his feet, burning lower toward its far end), each standing on a glowing scorch,
 * now and then a tall one. What of it is behind him goes under the figure.
 */
export const trailFire =
  (k: number, len = 70, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const g: V3 = [rig.pelvis.o[0] - 4, 0, rig.pelvis.o[2]];
    // Toward or away from the viewer the lane is seen end on: there it is a broader patch of
    // burning floor, so it never reads as a line trailing from his feet.
    const { side } = facing(x);
    const spread = side ? 7 : 22;
    const n = Math.ceil(len / (side ? 3.5 : 2.5));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p3: V3 = [g[0] - t * len * (side ? 1 : 0.7), 0, g[2] + (hash(i, 161 + seed) - 0.5) * spread];
      const p = x.proj(p3);
      const under = x.behind(p3);
      const a = Math.min(1, k * (1.1 - t * 0.7));
      const fade = 1 - t * 0.6;
      // A glowing scorch on the floor, and a small flame standing up off it; now and then a tall one.
      c.glow(p[0], p[1], ORANGE, a * 0.7, under);
      c.glow(p[0] + 1, p[1], RED, a * 0.5, under);
      tongue(c, p[0], p[1], (5 + hash(i, 165 + seed) * 7) * fade * Math.min(1, k * 1.2), 1.9, -0.5 + hash(i, 166 + seed) * 0.4, a, under);
      if (hash(i, 162 + seed) > 0.8) tongue(c, p[0], p[1], (13 + hash(i, 163 + seed) * 15) * fade * Math.min(1, k * 1.2), 2.8, -0.7 + hash(i, 164 + seed) * 0.5, a, under);
    }
  };

/**
 * Kindle (strength k): a gold starburst round him, `push` (0 to 1) how far its rays have pushed
 * out from him: ten long, tapering rays of opaque gold alternating with ten short ones, white-hot
 * near him, turned `spin` degrees and shining out from behind him (so they never cross his face),
 * a white flash at his chest, a ring of fire running round his feet and embers rising.
 */
export const kindle =
  (k: number, spin = 0, seed = 0, push = 0.5): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const heart = at3(rig.chest, 0, 14, 0);
    const P = x.proj(heart);
    const n = 20;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      const ang = rad(spin + (i * 360) / n + (long ? 0 : 4));
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const r0 = 7 + push * 8;
      const len = (long ? 40 : 22) * (0.75 + 0.25 * Math.min(1, k)) * (0.85 + 0.3 * push);
      const w0 = long ? 3.4 : 2.4;
      for (let t = 0; t <= len; t += 0.5) {
        const f = t / len;
        const half = w0 * (1 - f) + 0.3;
        for (let s2 = -half; s2 <= half; s2 += 0.5) {
          const edge = Math.abs(s2) > half - 0.9;
          const col = f < 0.22 && !edge ? WHITE_HOT : edge && f > 0.3 ? FLAME : GOLD;
          c.glow(P[0] + ca * (r0 + t) - sa * s2, P[1] + sa * (r0 + t) + ca * s2, col, Math.min(1, k) * (1 - 0.3 * f), true);
        }
      }
    }
    // The flash at his chest.
    if (x.cam.view !== 'back') starburst(c, P, 0.55 * Math.min(1, k), WHITE_HOT, GOLD, Math.min(1, k));
    const g = rig.pelvis.o;
    for (let i = 0; i < 20; i++) {
      const th = (i / 20) * Math.PI * 2 + rad(spin);
      const p3: V3 = [g[0] + Math.cos(th) * 15, 0, g[2] + Math.sin(th) * 15];
      const p = x.proj(p3);
      tongue(c, p[0], p[1], (3 + hash(i, 171 + seed) * 7) * Math.min(1.2, k), 1.4, hash(i, 172 + seed) - 0.5, 0.9 * Math.min(1, k), x.behind(p3));
    }
    embers(Math.min(1, k), seed, undefined, 30, 14)(x);
  };

/**
 * A tongue of fire as `tongue` paints it, but no hotter at its root than `heat` along the fire
 * ramp (0 white-hot, 0.2 gold, 0.45 his orange core): the tongues that climb over him burn gold
 * and orange, and only the pillar's heart is white.
 */
function lick(c: Canvas, x: number, y: number, h: number, w: number, sway: number, a: number, heat: number, under = false): void {
  const n = Math.max(1, Math.round(h));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const half = w * (1 - t) * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 2 + 0.3)));
    const cx = x + sway * t * t * h * 0.35;
    for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
      const edge = Math.abs(dx) / Math.max(0.5, half);
      if (edge > 1) continue;
      c.glow(cx + dx, y - i, fireAt(Math.min(1, heat + t * 0.7 + edge * 0.3)), a * (1 - t * 0.25), under);
    }
  }
}

/** Smooth seeded noise in [0, 1) over the plane (value noise on a unit grid). */
function noise2(hash: FxContext['hash'], x: number, y: number, salt: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const sx = (x - xi) * (x - xi) * (3 - 2 * (x - xi));
  const sy = (y - yi) * (y - yi) * (3 - 2 * (y - yi));
  const h = (i: number, j: number): number => hash(i * 7919 + j * 104729, salt);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), sx), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), sx), sy);
}

/**
 * Firebeast (k 0 to about 1.3): fire rises from a ring on the floor up his body, `k` how high it
 * has climbed (1 just over the top of his hair), into a pillar of flame that swallows him. The ring
 * is a thin ellipse of fire on the floor with flames standing up off it. As it climbs, separate
 * tongues of gold and orange lick up over him from the floor to the fire line, his dark figure and
 * its outline showing between them in the warm light, and behind him a column of flame rises as
 * wide as he is. From about k 0.85 the pillar closes over him: a body of flame that streams upward
 * (a field of noise drawn out tall and carried up a few pixels every frame, so its tongues and
 * streaks change with `seed`: advance it every frame), gold inside, orange then red toward its
 * ragged edges, with a narrow white-hot heart; tongues lick up off its rounded top and its sides,
 * embers fly.
 */
export const pillar =
  (k: number, seed = 0): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    // His extent on screen, as painted.
    let x0 = c.w;
    let x1 = -1;
    let y0 = c.h;
    let y1 = -1;
    for (let y = 0; y < c.h; y++) {
      for (let px = 0; px < c.w; px++) {
        if (!c.opaque(px, y)) continue;
        if (px < x0) x0 = px;
        if (px > x1) x1 = px;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return;
    const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
    const foot = x.proj(g);
    const cx = lerp((x0 + x1) / 2, foot[0], 0.3);
    const half = Math.max(16, Math.min(26, (x1 - x0) / 2 + 3));
    const bottom = Math.max(y1, foot[1]) + 1;
    const tall = bottom - y0 + 8;
    // The fire line: everything below it burns. Over the last pixels below it the pillar narrows
    // to a rounded, flickering point, as a flame does.
    const line = bottom - tall * k;
    const w = (y: number): number => {
      const top = clamp((y - line) / Math.max(8, Math.min(30, tall * k * 0.6)), 0, 1);
      const flick = 0.9 + 0.08 * Math.sin(y * 0.21 + seed * 2.1) + 0.06 * Math.sin(y * 0.53 - seed * 1.3);
      return half * flick * (0.12 + 0.88 * Math.sqrt(top));
    };
    // How far the column behind him has grown, and how far the pillar has closed over him.
    const grown = clamp((k - 0.45) / 0.5, 0, 1);
    const engulf = clamp((k - 0.8) / 0.32, 0, 1);
    const rise = seed * 6;
    // The body of flame: hot in the middle, cooling to its edges and toward the fire line, broken
    // up by the streaming noise into tongues and streaks.
    for (let y = Math.floor(line); y <= Math.ceil(bottom) - 1; y++) {
      const hw = w(y) * (0.75 + 0.25 * grown);
      const nearTop = 1 - clamp((y - line) / 16, 0, 1);
      for (let dx = -Math.ceil(hw); dx <= Math.ceil(hw); dx++) {
        const px = Math.round(cx + dx);
        const r = Math.abs(dx + 0.5) / hw;
        if (r > 1) continue;
        const broad = noise2(hash, px * 0.24, (y + rise) * 0.085, 61);
        const n = broad * 0.65 + noise2(hash, px * 0.55, (y + rise * 1.4) * 0.2, 62) * 0.35;
        const heat = 1.08 - r * r * 0.75 - n * 0.55 - nearTop * 0.45;
        if (heat < 0.06 && r > 0.6) continue;
        const core = r < 0.12 + 0.05 * Math.sin(y * 0.3 + seed) && heat > 0.55 && engulf > 0.6;
        const colr: RGB = core ? WHITE_HOT : heat > 0.62 ? GOLD : heat > 0.4 ? FLAME : heat > 0.2 ? ORANGE : RED;
        if (c.opaque(px, y)) {
          if (engulf <= 0) continue;
          // Closing over him from his feet up: his head and shoulders still show dark through
          // gaps in the flame at first, then it is solid.
          if (broad > engulf * 1.4 - 0.15 + clamp((y - y0) / Math.max(1, bottom - y0), 0, 1) * 0.7) continue;
          c.glow(px, y, colr, 0.86 + 0.12 * engulf);
        } else if (grown > 0) {
          c.glow(px, y, colr, Math.min(1, grown * 2.2), true);
        }
      }
    }
    // Tongues climbing over him from the floor toward the fire line, gold at their roots and red at
    // their tips, his dark figure between them: taller toward his middle, new every frame.
    const climb = bottom - line;
    const nt = Math.round(7 + 4 * Math.min(1, k));
    for (let i = 0; i < nt && engulf < 0.6; i++) {
      const t = (i + 0.2 + hash(i, 300 + seed) * 0.6) / nt;
      const ox = (t - 0.5) * 2 * half * 0.85;
      const mid = 1 - Math.abs(t - 0.5) * 1.2;
      const h = climb * (0.45 + 0.45 * hash(i, 301 + seed)) * (0.6 + 0.4 * mid);
      const base = bottom - climb * 0.08 * hash(i, 302 + seed);
      lick(c, cx + ox, base, h, 3 + 2 * hash(i, 303 + seed), (hash(i, 304 + seed) - 0.5) * 1.4, 0.92 * (1 - engulf * 1.6), 0.22);
    }
    // Tongues licking up off its rounded top and its sides.
    for (let i = 0; i < 11; i++) {
      const t = (i + 0.5) / 11;
      const dx = (t - 0.5) * 2 * half * 0.85;
      let by = line;
      while (by < bottom && w(by) < Math.abs(dx) + 1) by++;
      const h = (8 + hash(i, 183 + seed) * 14) * (1.1 - Math.abs(t - 0.5)) * Math.min(1, k * 1.5);
      lick(c, cx + dx, by + 3, h, 2 + hash(i, 184) * 1.8, (t - 0.5) * 1.2 + (hash(i, 185 + seed) - 0.5), 0.95, 0.12);
    }
    for (let i = 0; i < 10; i++) {
      const side = i % 2 ? 1 : -1;
      const yy = lerp(line + 26, bottom - 4, hash(i, 188 + seed));
      if (yy > bottom - 4) continue;
      lick(c, cx + side * (w(yy) - 1), yy, 5 + hash(i, 189 + seed) * 8, 1.6, side * 0.8, 0.9, 0.3);
    }
    // The ring of fire on the floor round him where it began: a thin ellipse of flame, and flames
    // standing up off it (those behind him under the figure).
    const R = half + 3;
    for (let i = 0; i < 72; i++) {
      const th = (i / 72) * Math.PI * 2;
      const p3: V3 = [g[0] + Math.cos(th) * R, 0, g[2] + Math.sin(th) * R];
      const p = x.proj(p3);
      const under = x.behind(p3);
      c.glow(p[0], p[1], i % 2 ? ORANGE : GOLD, 0.9, under);
      c.glow(p[0], p[1] - 1, RED, 0.5, under);
    }
    for (let i = 0; i < 12; i++) {
      const th = (i / 12) * Math.PI * 2 + hash(i, 190 + seed) * 0.3;
      const p3: V3 = [g[0] + Math.cos(th) * R, 0, g[2] + Math.sin(th) * R];
      const p = x.proj(p3);
      tongue(c, p[0], p[1], (4 + hash(i, 186 + seed) * 8) * Math.min(1, k * 2.5), 1.5, hash(i, 187 + seed) - 0.5, 0.9, x.behind(p3));
    }
    embers(Math.min(1, k), seed, [g[0], 40, g[2]], 46, 16)(x);
  };

/**
 * The cast's flare (k 0 to 1) in his raised left hand: a burst of warm fire round his fist with a
 * white-hot heart and flames licking up off it (Bloodrush), ringed in a solid ring of green light
 * of healing with a pale inner edge (`green` 0 to 1: Second Wind, the Elixir), with green motes
 * rising round him (`rise` lifts them: advance it every frame).
 */
export const flare =
  (k: number, rise = 0, green = 1): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, hash } = x;
    const P = x.proj(rig.armL.end);
    // Behind him side on, and from behind while the hand is still drawn in at his chest (raised
    // beside his head it shows over his shoulder from every side).
    const low = rig.armL.end[1] < rig.head.o[1] - 20;
    const under = x.behind(rig.armL.end) && (x.cam.view === 'side' || (x.cam.view === 'back' && low));
    const r = 4 + 6 * Math.min(1, k);
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const d = Math.hypot(dx, dy) / r;
        if (d > 1) continue;
        c.glow(P[0] + dx, P[1] + dy, d < 0.35 ? WHITE_HOT : d < 0.62 ? GOLD : d < 0.85 ? FLAME : ORANGE, (d < 0.62 ? 1 : 0.75) * Math.min(1, k * 1.5), under);
      }
    }
    for (let i = 0; i < 7; i++) tongue(c, P[0] + (hash(i, 191) - 0.5) * r * 1.4, P[1] - r * 0.5, (6 + hash(i, 192) * 9) * k, 1.6, hash(i, 193) - 0.5, 0.95, under);
    if (green > 0) {
      const rr = r + 4 + 4 * k;
      const a = green * Math.min(1, k * 1.4);
      const n = Math.ceil(rr * 9);
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2;
        const cs = Math.cos(th);
        const sn = Math.sin(th);
        c.glow(P[0] + cs * (rr - 1), P[1] + sn * (rr - 1), GREEN_PALE, 0.9 * a, under);
        c.glow(P[0] + cs * rr, P[1] + sn * rr, GREEN, 0.95 * a, under);
        c.glow(P[0] + cs * (rr + 1), P[1] + sn * (rr + 1), GREEN, 0.8 * a, under);
      }
      motes({ ...x, aura: { core: GREEN, edge: GREEN, hot: GREEN_PALE } }, green * Math.min(1, k * 1.3), { n: 20, rise });
    }
  };

/**
 * The Firebeast's own pieces, built on the chibi engine: tongues of living flame (the mane round
 * its head and shoulders, the fire on its tail), its brow ridges and the details of its muzzle, its
 * thick tail, its digitigrade feet with their claws, glowing cracks down its limbs, the long claws
 * on both hands (held items, so the engine's impacts leave from them) and the glow its fire, its
 * magma seams and its eyes throw over everything near them, with embers rising off it and heat
 * shimmer over its flames. And its own effects: great raking gashes of fire for its strikes, the
 * column of fire it emerges from and collapses into (the Warden's own), a ring of fire round its
 * feet, bursts of flame with a pale violet shock ring, and smoke as its fire dies.
 *
 * How high the fire burns is the pose's `fire` (`BeastPose`): the flames grow and shrink with it,
 * and below `EMBERS` the mane's locks die back and its flame chars to embers.
 * Every flame flickers with the pose's `phase`: a flame's length and sway are periodic in it (a
 * whole number of flickers a turn), so a loop that runs `phase` from 0 to 1 loops cleanly, and a
 * clip that advances it every frame never shows the same fire twice.
 */
import type { Canvas, RGB, Vec } from '../../paint.js';
import { type DrawItem, GEAR_ID, type Held, type HeadPiece, type HeldItem, type Piece, type PieceContext } from '../design.js';
import { onSweep, shed, smooth, sweptAt, sweptOut, thrown, toothRow } from '../flameWarden/fire.js';
import { mainHeld } from '../held.js';
import { hash } from '../pieces.js';
import { dim, flat as flatMat, type Mat, mixc, type Part, scanPoly, toneLight } from '../raster.js';
import { add3, at3, type ChibiPose, clamp, cross3, DEPTH, dirIn, dot3, type FxContext, type Limb, lerp, lerp3, mul3, norm3, rad, sub3, TO_CAMERA, type V3 } from '../rig.js';

/**
 * A pose of the beast: a chibi pose with how high its fire burns (`fire`, default 1): the mane,
 * the flames off its shoulders and its tail, and the glow they throw, grow with it (about 1.4
 * blazing in a roar) and die down toward 0 (smouldering embers as it falls).
 */
export interface BeastPose extends ChibiPose {
  fire?: number;
}

/** How high a pose's fire burns. */
export const fireOf = (pose: ChibiPose): number => Math.max(0, (pose as BeastPose).fire ?? 1);

/** Below this the fire has sunk to embers: the mane's locks are gone and its flame darkens. */
const EMBERS = 0.4;

// ── Flame ────────────────────────────────────────────────────────────────────────────────────

/**
 * Paints a tongue of flame along a spine of screen points (root to tip), `width(t)` either side
 * of it: white-hot down its heart near the root, gold around that, orange to its edges and red
 * at its very tip, in the flame material's four tones (highlight, light, base, shadow).
 */
export function tongue(part: Part, P: readonly Vec[], width: (t: number) => number, m: Mat, z: (t: number) => number, id: number): void {
  const n = P.length - 1;
  if (n < 1) return;
  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let i = 0; i <= n; i++) {
    const a = P[Math.max(0, i - 1)] as Vec;
    const b = P[Math.min(n, i + 1)] as Vec;
    const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / tl;
    const ny = (b[0] - a[0]) / tl;
    const w = width(i / n);
    const p = P[i] as Vec;
    left.push([p[0] + nx * w, p[1] + ny * w]);
    right.push([p[0] - nx * w, p[1] - ny * w]);
  }
  // The nearest point on the spine to a pixel: how far along it (t) and how far across it (a, 0 on the spine to 1 at the edge).
  let mx = -1;
  let my = -1;
  let mt = 0;
  let ma = 0;
  const near = (x: number, y: number): void => {
    if (x === mx && y === my) return;
    mx = x;
    my = y;
    const qx = x + 0.5;
    const qy = y + 0.5;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const a = P[i] as Vec;
      const b = P[i + 1] as Vec;
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const l2 = ex * ex + ey * ey || 1;
      const tt = clamp(((qx - a[0]) * ex + (qy - a[1]) * ey) / l2, 0, 1);
      const d2 = (qx - a[0] - ex * tt) ** 2 + (qy - a[1] - ey * tt) ** 2;
      if (d2 < best) {
        best = d2;
        mt = (i + tt) / n;
        ma = Math.sqrt(d2) / Math.max(0.8, width(mt));
      }
    }
  };
  const tone = (t: number, a: number): number => (t > 0.84 ? 3 : a < 0.3 && t < 0.55 ? 0 : a < 0.66 && t < 0.76 ? 1 : 2);
  part.poly(
    [...left, ...right.reverse()],
    m,
    (x, y) => {
      near(x, y);
      return toneLight(m, tone(mt, ma));
    },
    (x, y) => {
      near(x, y);
      return z(mt);
    },
    id,
  );
}

/** How wide a tongue of flame is along it: swelling from its root, then licking up to a point. */
const flameWidth =
  (w: number) =>
  (t: number): number =>
    w * (t < 0.28 ? 0.75 + (0.25 * t) / 0.28 : Math.pow((1 - t) / 0.72, 0.85));

/**
 * The flicker of one flame at a phase: how much longer or shorter than its rest it burns (a
 * share) and how far its tip sways (-1 to 1), periodic in the phase so loops close.
 */
export function flicker(phase: number, seed: number): { len: number; sway: number } {
  const a = Math.PI * 2 * phase;
  const s = seed * 2.39;
  return {
    len: 0.82 + 0.13 * Math.sin(a * 3 + s) + 0.07 * Math.sin(a * 5 + s * 1.7),
    sway: Math.sin(a * 2 + s * 1.3) * 0.7 + Math.sin(a * 4 + s) * 0.3,
  };
}

/**
 * The points of a flame rising from `root` (hero space): it leaves along `dir`, bends up as fire
 * does (and back in the wind, up in an updraft), its tip swaying across `across` as it flickers.
 */
function flamePath(ctx: PieceContext, root: V3, dir: V3, len: number, across: V3, seed: number, n = 5): V3[] {
  const { pose } = ctx;
  const fl = flicker(pose.phase ?? 0, seed);
  const wind = Math.max(0, pose.wind ?? 0);
  const rise = norm3([-wind * 1.4, 1 + Math.max(0, pose.lift ?? 0), (pose.sway ?? 0) * 0.5]);
  const d0 = norm3(dir);
  const L = len * fl.len * (1 + Math.max(0, pose.lift ?? 0) * 0.25) * Math.min(1.6, fireOf(pose));
  const pts: V3[] = [root];
  let p = root;
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const d = norm3(add3(mul3(d0, 1 - t * 0.45), rise, t * t * 0.7));
    p = add3(add3(p, d, L / n), across, (fl.sway * L * 0.16 * t * t) / n * 3);
    pts.push(p);
  }
  return pts;
}

/** A tongue of flame in hero space, painted into a part with its true depth (lifted `lift` toward the viewer along it). */
function paintFlame(ctx: PieceContext, part: Part, pts: readonly V3[], w: number, m: Mat, id: number, lift = 0): void {
  // A fire burning low licks thinner, and goes out.
  const k = Math.min(1.25, fireOf(ctx.pose));
  if (k < 0.12) return;
  w *= 0.55 + 0.45 * Math.min(1, k) + Math.max(0, k - 1) * 0.4;
  const P = pts.map((p) => ctx.proj(p));
  const Z = pts.map((p) => ctx.depth(p));
  const n = pts.length - 1;
  tongue(part, P, flameWidth(w), m, (t) => {
    const f = t * n;
    const i = Math.min(n - 1, Math.floor(f));
    return lerp(Z[i] as number, Z[i + 1] as number, f - i) + lift * Math.min(1, t * 1.5);
  }, id);
}

// ── The mane ─────────────────────────────────────────────────────────────────────────────────

/** A tongue of the mane, rooted on the hair's shell as a lock is (yaw 0 the face, 90 its right, 180 the back; pitch up from the ears). */
export interface ManeFlame {
  yaw: number;
  pitch: number;
  len: number;
  w: number;
  /** How far it leaves the head back (+) toward the nape before it rises. */
  back?: number;
}

/**
 * The mane's living flame, painted with the head (in its depth test, so the head hides the
 * tongues behind it): tongues rooted round the hair's shell, leaving it outward and back and
 * rising, each flickering on its own.
 */
export function mane(spec: { shell: { c: V3; r: V3 }; flames: readonly ManeFlame[]; mat: Mat }): HeadPiece {
  const s = spec.shell;
  return {
    // A fire burning low has died back from the mane's locks: only the glowing mass is left.
    covers: (ctx) => (fireOf(ctx.pose) < EMBERS ? () => true : null),
    paint: (ctx, part, head) => {
      spec.flames.forEach((fl, i) => {
        const cp = Math.cos(rad(fl.pitch));
        const out: V3 = [Math.cos(rad(fl.yaw)) * cp, Math.sin(rad(fl.pitch)), Math.sin(rad(fl.yaw)) * cp];
        const rootH: V3 = [s.c[0] + out[0] * s.r[0] * 0.86, s.c[1] + out[1] * s.r[1] * 0.86, s.c[2] + out[2] * s.r[2] * 0.86];
        const dirH = norm3(add3(add3(out, [0, 1, 0], 0.4), [-1, 0, 0], fl.back ?? 0.4));
        const root = at3(head, rootH[0], rootH[1], rootH[2]);
        const dir = dirIn(head, dirH[0], dirH[1], dirH[2]);
        const across = dirIn(head, 0, 0, Math.sign(out[2]) || 1);
        paintFlame(ctx, part, flamePath(ctx, root, dir, fl.len, across, i * 1.37 + 0.5), fl.w, spec.mat, 300 + i, 2.5);
      });
    },
  };
}

/**
 * Flames rising off the shoulders and the upper back, round behind the neck: each sorted with the
 * upper body on its own, so they rise behind the head and the shoulders seen from the front and
 * the side, and over the back seen from behind.
 */
export function shoulderFlames(spec: { top: number; ring: readonly [number, number]; flames: readonly { at: number; len: number; w: number }[]; mat: Mat }): Piece {
  return (ctx) => {
    const { rig } = ctx;
    const cf = rig.chest;
    // Never over the head (the painter sorts it just over the torso).
    const headZ = ctx.depth(at3(cf, 0, 14, 0)) + ctx.upper + 1;
    const paths = spec.flames.map((fl, i) => {
      const phi = rad(fl.at);
      const out = dirIn(cf, Math.cos(phi), 0, Math.sin(phi));
      const root = at3(cf, Math.cos(phi) * spec.ring[0], spec.top, Math.sin(phi) * spec.ring[1]);
      const dir = add3(add3(out, cf.u, 0.8), cf.f, -0.7);
      return flamePath(ctx, root, dir, fl.len, dirIn(cf, 0, 0, Math.sign(Math.sin(phi)) || 1), i * 2.11 + 7);
    });
    // Sorted together, at the middle of the back of the shoulders.
    const back = at3(cf, -spec.ring[0], spec.top, 0);
    return [
      {
        z: Math.min(ctx.upperZ(ctx.depth(back)) - 0.2, headZ - 0.2),
        draw: () => {
          const part = ctx.part();
          paths.forEach((pts, i) => paintFlame(ctx, part, pts, (spec.flames[i] as { w: number }).w, spec.mat, 1 + i));
          part.commit();
        },
      },
    ];
  };
}

// ── The tail ─────────────────────────────────────────────────────────────────────────────────

export interface TailSpec {
  /** Where it grows from, in the pelvis frame, its length and its radius at the root and the tip. */
  root: V3;
  len: number;
  r: readonly [number, number];
  hide: Mat;
  /** The plates along its top, and the seams that glow between its segments. */
  plate: Mat;
  seam: Mat;
  flame: Mat;
}

/**
 * The tail: thick at the root, drooping from the base of the spine and rising again in an S toward
 * its burning tip, plated along its top with glowing seams between its segments and a mane of
 * flame running along its last third. A wave runs down it with the pose's `phase`, up and down (so
 * it whips seen side on) and a little from side to side; how fast it whips is how fast a clip runs
 * its phase. The wind streams it out nearly level behind (a run), an updraft lifts it, `sway`
 * swings it; seen end on (toward or away from the viewer) it curls out to its right, past the hip.
 */
export function tail(spec: TailSpec): Piece {
  return (ctx) => {
    const { rig, pose, cam } = ctx;
    const pf = rig.pelvis;
    const back = norm3([-pf.f[0], 0, -pf.f[2]]);
    const side = norm3([pf.r[0], 0, pf.r[2]]);
    const root = at3(pf, spec.root[0], spec.root[1], spec.root[2]);
    const wind = clamp(pose.wind ?? 0, 0, 1.3);
    const level = Math.min(1, wind * 1.1);
    const lift = pose.lift ?? 0;
    const ph = Math.PI * 2 * (pose.phase ?? 0);
    // Seen end on, it curls out to its side.
    const view = norm3(cam.local(TO_CAMERA));
    const endOn = clamp((Math.abs(dot3(back, norm3([view[0], 0, view[2]]))) - 0.55) / 0.45, 0, 1);
    const n = 10;
    const pts: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const b = spec.len * t * (1 + level * 0.06);
      // An S: down from the root, then up to the tip; streamed nearly level in the wind.
      const s0 = -17 * Math.sin(Math.PI * t * 0.7) + 21 * t * t * t;
      const wave = Math.sin(ph - t * 3.4) * 4.2 * t * (1 - level * 0.4);
      const u = lerp(s0, -3 * t, level) + wave + lift * 10 * t * t + endOn * 12 * t * t;
      const r = (Math.sin(ph * 2 - t * 3.2) * 1.4 + (pose.sway ?? 0) * 7 + (pose.flare ?? 0) * 6) * t + endOn * 30 * t * t;
      const p = add3(add3(add3(root, back, b), [0, 1, 0], u), side, r);
      pts.push(p[1] < 2 ? [p[0], 2, p[2]] : p);
    }
    const z = ctx.depth(lerp3(pts[2] as V3, pts[3] as V3, 0.5));
    return [{ z, draw: () => paintTail(ctx, spec, pts) }];
  };
}

function paintTail(ctx: PieceContext, spec: TailSpec, pts: readonly V3[]): void {
  const { proj, depth } = ctx;
  const n = pts.length - 1;
  const part = ctx.part();
  const rAt = (t: number): number => lerp(spec.r[0], spec.r[1], Math.pow(t, 0.8));
  for (let i = 0; i < n; i++) {
    const a = pts[i] as V3;
    const b = pts[i + 1] as V3;
    part.capsule(proj(a), proj(b), rAt(i / n), rAt((i + 1) / n), spec.hide, 0, depth(a), depth(b), 1);
  }
  // Plates along its top: a ridge of short spines leaning back.
  for (let i = 1; i < n - 1; i++) {
    const t = i / n;
    const a = pts[i] as V3;
    const b = pts[i + 1] as V3;
    const along = norm3(sub3(b, a));
    const up = norm3(sub3([0, 1, 0], mul3(along, along[1])));
    const r = rAt(t);
    const base = add3(a, up, r * 0.7);
    const tip = add3(add3(base, up, 2.2 + r * 0.3), along, 2.2);
    part.poly([proj(add3(base, along, -1.8)), proj(tip), proj(add3(base, along, 1.6))], spec.plate, 0.5, depth(base) + 0.6, 2);
  }
  // Glowing seams between its segments.
  for (const t of [0.22, 0.4, 0.57, 0.72]) {
    const f = t * n;
    const i = Math.floor(f);
    const a = pts[i] as V3;
    const b = pts[i + 1] as V3;
    const c = lerp3(a, b, f - i);
    const along = norm3(sub3(b, a));
    const across = norm3(cross3(along, [0, 1, 0]));
    const up = norm3(cross3(across, along));
    const r = rAt(t) * 0.9;
    const ends = [add3(c, up, r), add3(c, across, r), add3(c, up, -r), add3(c, across, -r)];
    for (let k = 0; k < 4; k++) {
      const p = ends[k] as V3;
      const q = ends[(k + 1) % 4] as V3;
      part.line(proj(p), proj(q), spec.seam, 0, Math.max(depth(p), depth(q)) + 0.5, 3, false);
    }
  }
  // A mane of flame along its last third, rising off its top, and a lick of flame at its tip.
  const across = norm3(cross3(norm3(sub3(pts[n] as V3, pts[n - 2] as V3)), [0, 1, 0]));
  for (const [t, len, w, seed] of [[0.58, 9, 2.6, 3], [0.68, 11, 2.9, 4], [0.78, 13, 3.1, 5], [0.88, 13, 3, 6]] as const) {
    const f = t * n;
    const i = Math.floor(f);
    const c = lerp3(pts[i] as V3, pts[i + 1] as V3, f - i);
    const root = add3(c, [0, 1, 0], rAt(t) * 0.5);
    paintFlame(ctx, part, flamePath(ctx, root, add3(norm3(sub3(pts[i + 1] as V3, pts[i] as V3)), [0, 1, 0], 1.6), len, across, seed), w, spec.flame, 10 + seed, 1);
  }
  const tip = pts[n] as V3;
  const out = norm3(sub3(tip, pts[n - 1] as V3));
  paintFlame(ctx, part, flamePath(ctx, add3(tip, out, -1.5), add3(out, [0, 1, 0], 0.8), 13, across, 11, 5), 3.6, spec.flame, 20, 1.5);
  part.commit();
}

// ── The feet ─────────────────────────────────────────────────────────────────────────────────

/**
 * Digitigrade feet: the rig's ankle is the beast's hock, standing `build.ankle` off the floor; the
 * engine paints the shin down to it and a pad on the floor ahead of it (the design's boot), and
 * this paints the long bone from the hock down to the pad and three clawed toes at its front. Each
 * is sorted just after its own leg, as the painter sorts the leg.
 */
export function paws(spec: { hide: Mat; plate: Mat; claw: Mat; hot: Mat; r: number }): Piece {
  return (ctx) => {
    const { rig, depth } = ctx;
    const torsoTrue = depth(at3(rig.chest, 0, 14, 0));
    const legZ = (leg: Limb): number => depth(leg.mid) * 0.7 + depth(leg.root) * 0.3;
    return [
      [rig.legR, rig.toeR],
      [rig.legL, rig.toeL],
    ].map(([leg, toe]): DrawItem => {
      const l = leg as Limb;
      const far = depth(l.mid) < torsoTrue - 2;
      return { z: legZ(l) + 0.01, draw: () => paintPaw(ctx, spec, l, toe as V3, far) };
    });
  };
}

function paintPaw(ctx: PieceContext, spec: { hide: Mat; plate: Mat; claw: Mat; hot: Mat; r: number }, leg: Limb, toe: V3, far: boolean): void {
  const { proj, depth } = ctx;
  const k = (m: Mat): Mat => (far ? dim(m, -0.12) : m);
  const bias = far ? -0.16 : 0;
  const hock = leg.end;
  const drop = ctx.build.ankle - 3.4;
  // A long foot sloping down from the hock, well behind the ball of the foot.
  const ball = add3(add3(hock, toe, 5.5), [0, -1, 0], drop);
  const part = ctx.part();
  part.capsule(proj(hock), proj(ball), spec.r, spec.r * 0.8, k(spec.hide), bias, depth(hock), depth(ball), 1);
  // A plate on the hock, its point standing back off it.
  const spur = add3(add3(hock, toe, -3.2), [0, 1, 0], 1.6);
  part.capsule(proj(add3(hock, toe, 0.6)), proj(spur), spec.r * 0.85, 1, k(spec.plate), bias - 0.05, depth(hock) + 0.4, depth(spur) + 0.4, 5);
  // Three toes, each ending in a claw curving down to the floor.
  const across = norm3(cross3(toe, [0, 1, 0]));
  for (const s of [-1, 0, 1]) {
    const a = add3(add3(ball, across, s * 1.7), toe, 1.5);
    const b = add3(add3(a, toe, 3.2 - Math.abs(s) * 0.6), across, s * 0.6);
    const c = add3(add3(b, toe, 2.4), [0, -1, 0], 1.6);
    part.capsule(proj(a), proj(b), 1.7, 1.5, k(spec.hide), bias, depth(a) + 0.5, depth(b) + 0.5, 2);
    part.capsule(proj(b), proj(c), 1.1, 0.5, k(spec.claw), bias, depth(b) + 1, depth(c) + 1, 3);
    const pc = proj(c);
    part.plot(pc[0], pc[1], spec.hot, 0, depth(c) + 2, 4, true);
  }
  part.commit();
}

// ── The claws ────────────────────────────────────────────────────────────────────────────────

export interface ClawSpec {
  /** How long the claws are, how thick at the root, how far apart they fan at the knuckles, and how far they hook. */
  len: number;
  w: number;
  spread: number;
  hook: number;
  /** The claw's dark horn, the glowing edge along its inside curve and its white-hot point. */
  mat: Mat;
  edge: Mat;
  hot: Mat;
  /** The glow round them as they blaze. */
  glow: RGB;
  /** The reach of the swipes they make (smears and impacts): wider than the claws, as a blazing arc is. */
  reach: readonly [number, number];
  tip: number;
}

/**
 * Three long claws from a fist, fanning out from the knuckles along the item's axis (the pose's
 * `weapon` angles, or the off hand's), hooking toward its edge (v), dark horn with a glowing inside
 * edge and white-hot points, like the Warden's blade. Painted in screen space from the grip's
 * axes, so they fan apart in every view.
 */
export function claws(spec: ClawSpec): HeldItem & { grip2: number } {
  const paint = (ctx: PieceContext, part: Part, held: Held = mainHeld(ctx)): void => {
    const g = held.grip;
    const o = ctx.proj(g.o);
    let u = ctx.cam.vec(g.u);
    let ul = Math.hypot(u[0], u[1]);
    // Seen end on, claws still show some length (as a blade keeps its breadth).
    if (ul < 0.7) {
      const v = ctx.cam.vec(g.v);
      u = ul > 0.05 ? u : [v[0] * 0.3, Math.abs(v[1]) * 0.3 + 0.2];
      ul = Math.hypot(u[0], u[1]) || 1;
      u = [(u[0] / ul) * 0.7, (u[1] / ul) * 0.7];
      ul = 0.7;
    }
    const perp: Vec = [-u[1] / ul, u[0] / ul];
    const v = ctx.cam.vec(g.v);
    const hookSign = Math.sign(v[0] * perp[0] + v[1] * perp[1]) || 1;
    const z0 = ctx.depth(g.o);
    const zU = ctx.depth(add3(g.o, g.u, 1)) - z0;
    const n = 4;
    for (let c = 0; c < 3; c++) {
      const off = (c - 1) * spec.spread;
      const len = spec.len * (c === 1 ? 1 : 0.86);
      const pts: Vec[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const s = 2.5 + len * t;
        const across = off * (1 + t * 0.25) + hookSign * spec.hook * t * t;
        pts.push([o[0] + u[0] * s + perp[0] * across, o[1] + u[1] * s + perp[1] * across]);
      }
      for (let i = 0; i < n; i++) {
        const t0 = i / n;
        const t1 = (i + 1) / n;
        const za = z0 + zU * (2.5 + len * t0) + 0.3;
        const zb = z0 + zU * (2.5 + len * t1) + 0.3;
        part.capsule(pts[i] as Vec, pts[i + 1] as Vec, spec.w * (1 - t0 * 0.6), spec.w * (1 - t1 * 0.7), spec.mat, 0, za, zb, 1 + c);
      }
      // The inside of the hook glows near the point, and the point is white-hot.
      for (let i = 3; i < n; i++) {
        const p = pts[i] as Vec;
        const t = i / n;
        const q: Vec = [p[0] + perp[0] * hookSign * spec.w * (1 - t * 0.7) * 0.7, p[1] + perp[1] * hookSign * spec.w * (1 - t * 0.7) * 0.7];
        part.plot(q[0], q[1], t > 0.6 ? spec.hot : spec.edge, 0, z0 + zU * (2.5 + len * t) + 2, 1 + c, true);
      }
      const tip = pts[n] as Vec;
      const near = pts[n - 1] as Vec;
      part.plot(tip[0], tip[1], spec.hot, 0, z0 + zU * (2.5 + len) + 2, 1 + c, true);
      part.plot((tip[0] + near[0] * 2) / 3, (tip[1] + near[1] * 2) / 3, spec.edge, 0, z0 + zU * (2.5 + len) + 2, 1 + c, true);
    }
  };
  return {
    grip2: 0,
    reach: spec.reach,
    tip: spec.tip,
    paint,
    glow: (ctx, strength, held = mainHeld(ctx)) => {
      // The points glow, brighter as the pose calls on them.
      if (strength <= 0.1) return;
      const g = held.grip;
      const c = ctx.c;
      const tip = ctx.proj(add3(g.o, g.u, 2.5 + spec.len * 0.8));
      const R = 4 + strength * 3;
      for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) {
        for (let dx = -Math.ceil(R); dx <= Math.ceil(R); dx++) {
          const d = Math.hypot(dx, dy) / R;
          if (d > 1) continue;
          const x = Math.floor(tip[0] + dx);
          const y = Math.floor(tip[1] + dy);
          if (x < 0 || y < 0 || x >= c.w || y >= c.h) continue;
          c.glow(x, y, spec.glow, clamp(strength, 0, 1) * 0.35 * (1 - d));
        }
      }
    },
  };
}

// ── The glow ─────────────────────────────────────────────────────────────────────────────────

/**
 * Heat shimmer over the fire: the rows of the frame above the head (the tips of the mane's
 * flames) waver a pixel to either side, each row by its own amount, running up with the phase.
 */
function shimmer(x: FxContext): void {
  const { c, rig, proj } = x;
  const fire = fireOf(rig.pose);
  if (fire < EMBERS) return;
  const top = proj(add3(rig.head.o, rig.head.u, 8));
  const d = c.data;
  const w = c.w;
  const ph = (rig.pose.phase ?? 0) * Math.PI * 2;
  const x0 = Math.max(1, Math.floor(top[0] - 40));
  const x1 = Math.min(w - 2, Math.ceil(top[0] + 40));
  const row = new Uint8ClampedArray((x1 - x0 + 1) * 4);
  for (let y = Math.max(0, Math.floor(top[1] - 34)); y < Math.min(c.h, Math.floor(top[1])); y++) {
    const s = Math.round(Math.sin(y * 0.9 - ph * 2) * 0.55 * Math.min(1.4, fire));
    if (!s) continue;
    row.set(d.subarray((y * w + x0) * 4, (y * w + x1 + 1) * 4));
    for (let xx = x0; xx <= x1; xx++) {
      const from = xx - s;
      const j = (y * w + xx) * 4;
      if (from < x0 || from > x1) continue;
      for (let k = 0; k < 4; k++) d[j + k] = row[(from - x0) * 4 + k] as number;
    }
  }
}

const EMBER: RGB = [255, 96, 24];
/** The inside of a mouth as head.ts paints it, and the red glow `burn` relights it in. */
const MAW_IN: RGB = [70, 16, 20];
const MAW: RGB = [226, 70, 30];
const ASH: RGB = [58, 32, 34];

/**
 * The glow of the beast's fire: every pixel painted in one of the `hot` colours (its flames, its
 * magma seams, its eyes: bright, warm colours, every one with red at 0xc0 or more) throws a soft
 * halo over the pixels round it (two pixels out, in `core`, strength `k`), so the ink line round
 * its flames burns orange and the seams bloom; the inside of its mouth is relit red, as if fire
 * burned in its throat; and embers rise off it, looping with the pose's `phase`. Painted from a
 * pose's `fx.extra`.
 */
export function burn(hot: readonly RGB[], core: RGB, ember: readonly RGB[], flame: readonly RGB[], strength = 1): (x: FxContext) => void {
  // Pixels as 32-bit words (alpha, blue, green, red from the top byte down, as the canvas holds
  // them on a little-endian machine): painted pixels are opaque, so a colour is one word.
  const word = (c: RGB): number => (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;
  const keys = new Set([...hot.map(word), word(MAW)]);
  const flames = new Set(flame.map(word));
  const mawIn = word(MAW_IN);
  const maw = word(MAW);
  return (x) => {
    let k = strength;
    const { c, rig } = x;
    const fire = fireOf(rig.pose);
    k *= Math.min(1.4, 0.25 + 0.75 * fire);
    // Sinking to embers, its flame darkens to a dull red glow.
    const ash = clamp((EMBERS + 0.15 - fire) * 2.4, 0, 0.9);
    shimmer(x);
    const w = c.w;
    const h = c.h;
    const d = c.data;
    const px = new Uint32Array(d.buffer, d.byteOffset, w * h);
    const near = buffer(w * h);
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let xx = 0; xx < w; xx++) {
        const i = y * w + xx;
        let v = px[i] as number;
        if (v === 0) continue;
        // The inside of its mouth glows red with the fire in its throat.
        if (v === mawIn) {
          px[i] = maw;
          v = maw;
        }
        if (ash > 0 && flames.has(v)) c.glow(xx, y, hash(xx, y * 7 + 3) < 0.16 ? EMBER : ASH, hash(xx, y * 7 + 3) < 0.16 ? ash * 0.6 : ash);
        // Every colour that glows is a bright, warm one: most pixels are ruled out by their red alone.
        if ((v & 0xff) < 0xc0 || !keys.has(v)) continue;
        near[i] = 1;
        if (xx < x0) x0 = xx;
        if (xx > x1) x1 = xx;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    if (x1 >= 0) {
      // Two rings out from the hot pixels: the first brighter.
      for (let pass = 2; pass <= 3; pass++) {
        const ya = Math.max(1, y0 - pass);
        const yb = Math.min(h - 2, y1 + pass);
        const xa = Math.max(1, x0 - pass);
        const xb = Math.min(w - 2, x1 + pass);
        for (let y = ya; y <= yb; y++) {
          for (let xx = xa; xx <= xb; xx++) {
            const i = y * w + xx;
            if (near[i]) continue;
            if (near[i - 1] === pass - 1 || near[i + 1] === pass - 1 || near[i - w] === pass - 1 || near[i + w] === pass - 1) near[i] = 4;
          }
        }
        for (let y = ya; y <= yb; y++) {
          for (let xx = xa; xx <= xb; xx++) {
            const i = y * w + xx;
            if (near[i] !== 4) continue;
            near[i] = pass;
            c.glow(xx, y, core, k * (pass === 2 ? 0.42 : 0.16), (d[i * 4 + 3] as number) === 0);
          }
        }
      }
      // Leave the buffer clear for the next frame.
      for (let y = Math.max(0, y0 - 3); y <= Math.min(h - 1, y1 + 3); y++) near.fill(0, y * w + Math.max(0, x0 - 3), y * w + Math.min(w - 1, x1 + 3) + 1);
    }
    // Embers rising off it: each climbs a whole number of times a turn of the phase, so they loop.
    const phase = rig.pose.phase ?? 0;
    const g = rig.pelvis.o;
    for (let i = 0; i < 12; i++) {
      const th = hash(i, 201) * Math.PI * 2;
      const rr = 10 + hash(i, 202) * 22;
      const t = (((hash(i, 203) + phase * (1 + (i % 2))) % 1) + 1) % 1;
      const p3: V3 = [g[0] + Math.cos(th) * rr + Math.sin(t * 6 + i) * 3, 8 + t * 100, g[2] + Math.sin(th) * rr];
      const p = x.proj(p3);
      const a = k * Math.sin(Math.PI * t) * 0.95;
      const col = mixc(ember[0] as RGB, ember[1] as RGB, t);
      const behind = x.behind(p3);
      c.glow(p[0], p[1], col, a, behind);
      if (i % 3 === 0) c.glow(p[0], p[1] + 1, ember[1] as RGB, a * 0.6, behind);
    }
  };
}

/** A cleared scratch buffer of a size, kept between frames (`burn` clears what it used). */
const BUFFERS = new Map<number, Uint8Array>();
function buffer(n: number): Uint8Array {
  let b = BUFFERS.get(n);
  if (!b) {
    b = new Uint8Array(n);
    BUFFERS.set(n, b);
  }
  return b;
}

// ── Slashes ──────────────────────────────────────────────────────────────────────────────────

/** The Warden's own fire ramp (his fire.ts), hottest first: the column the beast becomes and leaves is painted in it, so the two sprites match where the game swaps them. */
const W_HOT: RGB = [255, 251, 232];
const W_GOLD: RGB = [255, 224, 138];
const W_FLAME: RGB = [255, 180, 60];
const W_ORANGE: RGB = [255, 126, 38];
const W_RED: RGB = [214, 66, 22];

/** The Warden's fire ramp, hottest first, for the beast's own effects. */
export const FIRE_RAMP: readonly [RGB, RGB, RGB, RGB, RGB] = [W_HOT, W_GOLD, W_FLAME, W_ORANGE, W_RED];

/** The Warden's fire ramp at `t` (0 its white-hot root, 1 its deep-red tip). */
const rampAt = (t: number): RGB => (t < 0.18 ? W_HOT : t < 0.4 ? W_GOLD : t < 0.66 ? W_FLAME : t < 0.86 ? W_ORANGE : W_RED);

const WHITE: RGB = [255, 255, 255];
const GOLD: RGB = [255, 228, 120];
const ORANGE: RGB = [255, 140, 34];
const RED: RGB = [216, 64, 26];
/** The shock of a blow on the floor rings pale violet, as the Warden's explosions do. */
const VIOLET_PALE: RGB = [222, 214, 255];
const VIOLET: RGB = [164, 146, 238];

/** A 4x4 ordered dither threshold in [0, 1): a pixel shows where its strength is over it. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const dither = (px: number, py: number): number => BAYER[(py & 3) * 4 + (px & 3)] as number;

/** How the gashes of a rake lie beside each other, outermost first: where each starts and ends along the sweep (the middle claws lead) and how wide it is beside the widest. */
const GASHES: Record<number, readonly (readonly [number, number, number])[]> = {
  3: [[0.1, 0.93, 0.95], [0, 1, 1], [0.14, 0.9, 0.85]],
  4: [[0.14, 0.91, 0.9], [0, 0.985, 1], [0.05, 1, 0.95], [0.22, 0.87, 0.75]],
};

/**
 * A rake of its claws: great gashes of fire side by side, one to a claw (`gashes` of them, 3 or 4),
 * swept round `centre` (hero space) through the directions `dirs` (tail first; as the camera should
 * see them, see the Warden's `faceCamera`), the outermost `reach` pixels out and each up to
 * `pitch` pixels inside the last: they fan out from where they start to their heads, the middle ones
 * leading, as fingers spread. Each is a long, slim crescent of its own, pointed at both ends and
 * broadest behind its head: a clean, white-hot outer edge, then gold, flame and orange, its inner
 * side breaking into tongues of flame that stream back the way it came and cool to red. Bare floor
 * shows between them, so they read as claws, not as one blade. `cool` (0 to 1) burns them out: they
 * thin, redden and break up into separate licks. What passes behind the beast, and whatever lies
 * over its head and mane, goes under it. Streaks and embers fly off the heads while they are hot.
 */
export function rake(x: FxContext, centre: V3, dirs: readonly V3[], o: { reach: number; gashes?: 3 | 4; pitch?: number; cool?: number; seed?: number; under?: boolean }): void {
  const n = dirs.length - 1;
  if (n < 1) return;
  const { c, cam, hash } = x;
  // Perfectly round on screen, whatever the claws' own path: from its tail's angle to its head's.
  const seen = dirs.map((d) => cam.vec(d));
  const from = Math.atan2((seen[0] as Vec)[1], (seen[0] as Vec)[0]);
  let turn = 0;
  for (let i = 1; i <= n; i++) {
    const a = seen[i - 1] as Vec;
    const b = seen[i] as Vec;
    turn += Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
  }
  const ring = dirs.map((d, i): V3 => {
    const a = from + turn * (i / n);
    const z = cam.world(d)[2];
    return cam.local([Math.cos(a), z * DEPTH - Math.sin(a), z]);
  });
  const lanes = GASHES[o.gashes ?? 4] as readonly (readonly [number, number, number])[];
  const pitch = o.pitch ?? 21;
  const cool = o.cool ?? 0;
  const seed = o.seed ?? 0;
  const { C, far } = sweptOut(x, centre, ring, () => o.reach);
  const L = Math.abs(turn) * o.reach;
  const unders = dirs.map((d) => o.under || x.behind(add3(centre, d, o.reach * 0.75)));
  const row = (step: number, salt: number): ((u: number) => number) => toothRow(hash, -20, L + pitch * 3, step, salt, seed);
  const broad = row(15, 331);
  const fine = row(7, 341);
  const gaps = cool > 0.3 ? row(26, 351) : null;
  const head = x.proj(x.rig.head.o);
  const x0 = Math.max(0, Math.floor(C[0] - far - 1));
  const x1 = Math.min(c.w - 1, Math.ceil(C[0] + far + 1));
  const y0 = Math.max(0, Math.floor(C[1] - far - 1));
  const y1 = Math.min(c.h - 1, Math.ceil(C[1] + far + 1));
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - C[0];
      const dy = py + 0.5 - C[1];
      const r = Math.sqrt(dx * dx + dy * dy);
      if (r > far + 1 || r < 2 || !onSweep(dx, dy)) continue;
      const t = sweptAt.t;
      const deep = (1 - r / sweptAt.r) * o.reach;
      if (deep < 0) continue;
      // They fan out from the tail to the heads, as the fingers spread.
      const apart = pitch * (0.42 + 0.58 * smooth(0, 0.75, t));
      const i = Math.floor(deep / apart);
      const lane = lanes[i];
      if (!lane) continue;
      // How far along this gash, how wide it is there, and how far across it.
      const s = (t - lane[0]) / (lane[1] - lane[0]);
      if (s <= 0 || s >= 1) continue;
      const most = Math.min(apart * 0.86, L * 0.15) * lane[2] * (1 - cool * 0.3);
      const w = most * Math.pow(Math.sin(Math.PI * (0.01 + 0.98 * Math.pow(s, 1.7))), 0.85);
      const d = deep - i * apart - (most - w) * 0.45;
      if (d < 0 || w < 0.5) continue;
      const u = t * L + i * 57;
      const lean = u + d * 1.7;
      const tongues = broad(lean) * 0.8 + fine(lean + d * 0.4) * 0.24;
      const hot = smooth(-0.2, 0.7, s) * (1 - cool);
      const q = d / w;
      const low = cool * 0.6;
      let col: RGB | null = null;
      if (q < 0.26 * smooth(0.25, 0.95, hot) * (0.9 + 0.35 * tongues)) col = W_HOT;
      else if (q < 0.46 * smooth(0.12, 0.75, hot) * (0.85 + 0.45 * tongues)) col = W_GOLD;
      else if (q < 0.66 * smooth(0.02, 0.55, hot) * (0.8 + 0.6 * tongues)) col = W_FLAME;
      else if (q < (0.4 + 0.42 * smooth(0, 0.4, hot)) * (0.75 - low + 0.8 * tongues)) col = W_ORANGE;
      else if (q < (0.6 + 0.4 * smooth(0, 0.3, hot)) * (0.7 - low + 0.9 * tongues)) col = W_RED;
      if (!col) continue;
      if (gaps && gaps(lean) < (cool - 0.3) * (0.7 - 0.5 * s) * (0.6 + q)) continue;
      const under = (unders[Math.min(n, Math.round(t * n))] as boolean) || ((px + 0.5 - head[0]) / 23) ** 2 + ((py + 6.5 - head[1]) / 30) ** 2 < 1;
      c.glow(px, py, col, 1, under);
    }
  }
  shed(x, centre, ring, o.reach, 1 - cool * 0.5, seed, 12);
  if (cool < 0.3) thrown(x, centre, ring, o.reach * 0.95, seed, 0.22);
}

// ── Cracks ───────────────────────────────────────────────────────────────────────────────────

/**
 * A crack's course down a limb: where along the bone it runs (`from`, `to`), round the limb from
 * its front-outer face (`at`, a share of its radius across) and how it wanders across it at each of
 * its points (`zig`), with a branch forking off one of its points toward `fork` across.
 */
interface CrackPath {
  from: number;
  to: number;
  at: number;
  zig: readonly number[];
  branch: { from: number; to: number; across: number };
}

/** Each limb's own crack, so no two are alike: upper arm, forearm and thigh, right then left. */
const CRACKS: Record<string, CrackPath> = {
  upperR: { from: 0.15, to: 0.85, at: 0.1, zig: [0, 0.3, -0.1, 0.35, 0.05, 0.25], branch: { from: 2, to: 0.5, across: -0.45 } },
  foreR: { from: 0.12, to: 0.9, at: -0.15, zig: [0.1, -0.25, 0.15, -0.3, 0, -0.2], branch: { from: 3, to: 0.95, across: 0.4 } },
  upperL: { from: 0.2, to: 0.88, at: -0.1, zig: [0.2, -0.1, 0.3, 0, -0.2, 0.1], branch: { from: 3, to: 0.75, across: 0.45 } },
  foreL: { from: 0.1, to: 0.86, at: 0.2, zig: [-0.1, 0.25, -0.05, 0.3, 0.1, 0.35], branch: { from: 1, to: 0.45, across: -0.4 } },
  thighR: { from: 0.12, to: 0.82, at: 0.05, zig: [0.25, -0.05, 0.3, -0.15, 0.15, -0.1], branch: { from: 2, to: 0.62, across: -0.5 } },
  thighL: { from: 0.16, to: 0.8, at: -0.1, zig: [-0.2, 0.1, -0.3, 0.05, -0.15, 0.2], branch: { from: 3, to: 0.7, across: 0.45 } },
};

/**
 * Glowing cracks down the limbs: one long, branching seam of magma down the front-outer face of
 * each upper arm, forearm and thigh, its own course on each (CRACKS), pinned to the limb so it
 * moves with it and shows only while that face is toward the viewer: a 1-px white-hot core with a
 * dim orange edge where it meets the hide. Each is sorted just over its own limb (as the painter
 * sorts the limb), so whatever passes in front of the limb hides it too.
 */
export function cracks(spec: { seam: Mat; hot: Mat; arms: readonly [number, number]; thigh: number }): Piece {
  return (ctx) => {
    const { rig, depth } = ctx;
    const torsoTrue = depth(at3(rig.chest, 0, 14, 0));
    const farSide = (p: V3): boolean => depth(p) < torsoTrue - 2;
    const items: DrawItem[] = [];
    for (const [arm, s, up, fore] of [[rig.armR, 1, 'upperR', 'foreR'], [rig.armL, -1, 'upperL', 'foreL']] as const) {
      const far = farSide(arm.mid) && farSide(arm.end);
      const z = depth(lerp3(arm.mid, arm.end, 0.4)) * 0.6 + depth(arm.root) * 0.4 + (far ? 0 : ctx.upper) + 0.02;
      const outward = dirIn(rig.chest, 0.55, 0, 0.85 * s);
      items.push({ z, draw: () => crackLimb(ctx, spec, outward, [[arm.root, arm.mid, spec.arms[0], CRACKS[up] as CrackPath], [arm.mid, arm.end, spec.arms[1], CRACKS[fore] as CrackPath]]) });
    }
    for (const [leg, s, key] of [[rig.legR, 1, 'thighR'], [rig.legL, -1, 'thighL']] as const) {
      const z = depth(leg.mid) * 0.7 + depth(leg.root) * 0.3 + 0.005;
      const outward = dirIn(rig.pelvis, 0.75, 0, 0.65 * s);
      items.push({ z, draw: () => crackLimb(ctx, spec, outward, [[leg.root, leg.mid, spec.thigh, CRACKS[key] as CrackPath]]) });
    }
    return items;
  };
}

/** A dim orange where a crack's glow meets the hide. */
const CRACK_EDGE = flatMat([168, 64, 22]);

function crackLimb(ctx: PieceContext, spec: { seam: Mat; hot: Mat }, outward: V3, bones: readonly (readonly [V3, V3, number, CrackPath])[]): void {
  const { proj, cam } = ctx;
  const part = ctx.part();
  for (const [a, b, r, path] of bones) {
    const axis = norm3(sub3(b, a));
    // The limb's front-outer face, pinned to the body, and across it.
    let out = sub3(outward, mul3(axis, dot3(outward, axis)));
    if (Math.hypot(...out) < 0.2) continue;
    out = norm3(out);
    const across = norm3(cross3(axis, out));
    const facing = cam.facing(out);
    if (facing < 0.15) continue;
    const at = (t: number, x: number): V3 => {
      // On the limb's surface, x across its face (in radii).
      const th = (path.at + x) * 1.1;
      return add3(add3(lerp3(a, b, t), out, r * 0.95 * Math.cos(th)), across, r * 0.95 * Math.sin(th));
    };
    const m = path.zig.length - 1;
    const pts: Vec[] = path.zig.map((z, i) => proj(at(lerp(path.from, path.to, i / m), z)));
    const fi = path.branch.from;
    const fork: Vec[] = [pts[fi] as Vec, proj(at(lerp(path.from, path.to, Math.min(1, (fi + 1.4) / m)), (path.zig[fi] as number) + path.branch.across * 0.5)), proj(at(lerp(path.from, path.to, Math.min(1, path.branch.to)), path.branch.across))];
    // The dim edge a pixel below the core, then the core over it, hottest where the crack is widest.
    for (const line of [pts, fork]) {
      for (let i = 0; i < line.length - 1; i++) {
        const p = line[i] as Vec;
        const q = line[i + 1] as Vec;
        part.line([p[0], p[1] + 1], [q[0], q[1] + 1], CRACK_EDGE, 0, 99, 1, true);
      }
    }
    for (const [line, hot] of [[pts, true], [fork, false]] as const) {
      for (let i = 0; i < line.length - 1; i++) {
        const p = line[i] as Vec;
        const q = line[i + 1] as Vec;
        part.line(p, q, hot && i > 0 && i < line.length - 2 ? spec.hot : spec.seam, 0, 100, 2, true);
      }
    }
  }
  part.commit();
}

// ── Brow and muzzle ──────────────────────────────────────────────────────────────────────────

/**
 * Heavy brow ridges over the eyes, painted with the head (in its depth test) as gear over the
 * hair (ids from GEAR_ID, so the drawn brows do not show through them), in the hide's own
 * material.
 */
export function brow(spec: { mat: Mat; c: V3; r: V3 }): HeadPiece {
  return {
    blobs: (_ctx, head) => [
      {
        frame: head,
        blobs: [
          { c: spec.c, r: spec.r, id: 510 },
          { c: [spec.c[0], spec.c[1], -spec.c[2]], r: spec.r, id: 511 },
        ],
        shade: (h) => (h.back ? null : { m: spec.mat }),
      },
    ],
  };
}

/**
 * The muzzle's details, painted with the head (in its depth test, so the mane hides them where it
 * passes in front): a short lit ridge down the snout to two dark nostrils at its tip (one, side
 * on), and the lit edge of its chin and lower lip under the mouth. `nose` is the tip of the snout
 * and `chin` the middle of the chin, in head space.
 */
export function muzzle(spec: { nose: V3; chin: V3; nostril: RGB; lit: Mat; chinLit: Mat }): HeadPiece {
  const dark = flatMat(spec.nostril);
  return {
    paint: (ctx, part, head) => {
      const { proj, depth, cam } = ctx;
      const facing = cam.facing(norm3(dirIn(head, 1, 0, 0)));
      if (facing < 0.1) return;
      const n = spec.nose;
      const z = depth(at3(head, n[0], n[1], n[2])) + 1.5;
      // The ridge down the snout, lit.
      const a = proj(at3(head, n[0] - 3.2, n[1] + 3.4, 0));
      const b = proj(at3(head, n[0] - 0.6, n[1] + 1, 0));
      part.line(a, b, spec.lit, 0.6, z, GEAR_ID + 40);
      // The nostrils: two seen face on, the near one side on.
      for (const s of [1, -1]) {
        const p3 = at3(head, n[0], n[1], s * 1.5);
        if (cam.facing(norm3(dirIn(head, 1, 0, s * 0.8))) < 0.25) continue;
        const p = proj(p3);
        part.plot(p[0], p[1], dark, 0, depth(p3) + 1.5, GEAR_ID + 41);
      }
      // The chin and lower lip, lit from the fire in its jaws.
      if (facing > 0.45) {
        const c = spec.chin;
        const l = proj(at3(head, c[0], c[1], -2.6));
        const r = proj(at3(head, c[0], c[1], 2.6));
        part.line(l, r, spec.chinLit, 0.4, depth(at3(head, c[0], c[1], 0)) + 1.5, GEAR_ID + 42);
      }
    },
  };
}

// ── Pillars and bursts of flame ──────────────────────────────────────────────────────────────

/** One tongue of flame on the effects layer: a filled outline from its base along `dir` (screen), `w` wide, in nested bands (red, orange, gold, white at its heart), `a` its strength. */
export function glowTongue(x: FxContext, base: Vec, dir: Vec, len: number, w: number, sway: number, a: number, skip?: (px: number, py: number) => boolean, under = false): void {
  const { c } = x;
  if (len < 2 || a <= 0) return;
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  const d: Vec = [dir[0] / dl, dir[1] / dl];
  const m: Vec = [-d[1], d[0]];
  const n = 8;
  for (const [k, col, alpha] of [[1, RED, 0.85], [0.68, ORANGE, 0.95], [0.36, GOLD, 1], [0.14, WHITE, 1]] as const) {
    const left: Vec[] = [];
    const right: Vec[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const half = w * k * (t < 0.25 ? 0.7 + 1.2 * t : Math.pow((1 - t) / 0.75, 0.9));
      const bend = sway * len * 0.25 * t * t;
      const L = len * (0.35 + 0.65 * k) * t;
      const p: Vec = [base[0] + d[0] * L + m[0] * bend, base[1] + d[1] * L + m[1] * bend];
      left.push([p[0] + m[0] * half, p[1] + m[1] * half]);
      right.push([p[0] - m[0] * half, p[1] - m[1] * half]);
    }
    scanPoly([...left, ...right.reverse()], c.w, c.h, (px, py) => {
      if (!skip?.(px, py)) c.glow(px, py, col, a * alpha, under);
    });
  }
}

/**
 * A thin flickering tongue of flame standing up from (x, y) on the screen, `h` tall and `w` wide at
 * its root, its tip swaying `sway` (as the Warden's own tongues do): white-hot at its root, through
 * gold and orange to red at its tip.
 */
export function lick(c: Canvas, x: number, y: number, h: number, w: number, sway: number, a: number, under = false): void {
  const n = Math.max(1, Math.round(h));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const half = w * (1 - t) * (0.6 + 0.4 * Math.sin(Math.PI * Math.min(1, t * 2 + 0.3)));
    const cx = x + sway * t * t * h * 0.35;
    for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
      const edge = Math.abs(dx) / Math.max(0.5, half);
      if (edge > 1) continue;
      c.glow(cx + dx, y - i, rampAt(Math.min(1, t * 0.85 + edge * 0.35)), a * (1 - t * 0.3), under);
    }
  }
}

/**
 * The column of fire in each view, in the beast's frame pixels: its height above the floor, its
 * half-width and how far its middle stands from the anchor. As tall and as wide in tiles as the
 * column the Warden's `ult` ends on (about 3.6 tiles by 1.5; a little lower seen from behind, as
 * his is), so the game can swap one sprite for the other without a jump.
 */
const COLUMN: Record<'side' | 'front' | 'back', { h: number; half: number; dx: number }> = {
  side: { h: 138, half: 27.5, dx: -3.5 },
  front: { h: 141, half: 26, dx: -0.5 },
  back: { h: 122, half: 26, dx: -0.5 },
};

/**
 * The column of fire it emerges from and collapses back into, standing on the anchor: `k` from 0
 * (flames rising off a ring on the floor round its feet) through the fire climbing its body (its
 * dark shape showing between separate tongues, a column rising behind it) to 1, a tall rounded
 * column with a domed top, a narrow white-hot heart, gold streaked with flame, a red-orange crown
 * and flickering tongues licking off its top and sides, that hides all of it (the Warden's last
 * `ult` frame, in his colours, so the swap does not show). Between 0.75 and 1 the parts of the
 * beast outside the column burn away. `open` (0 to 1) bursts it: it no longer covers the beast,
 * its tongues are flung outward round its silhouette and the column breaks into streaks.
 * `seed` reshapes its flicker: advance it every frame.
 */
export function column(x: FxContext, k: number, o: { open?: number; seed?: number } = {}): void {
  if (k <= 0) return;
  const { c, hash, cam } = x;
  const spec = COLUMN[cam.view];
  const seed = o.seed ?? 0;
  const open = clamp(o.open ?? 0, 0, 1);
  const cx = cam.ax + spec.dx;
  const bottom = cam.ay + 1;
  // How far the beast is lost in it: from 0.75 its outlying parts burn away, at 1 it is gone.
  const engulf = open > 0 ? 0 : clamp((k - 0.75) / 0.25, 0, 1);
  const w = c.w;
  if (engulf >= 1) {
    c.data.fill(0);
    c.fx.fill(0);
    c.under.fill(0);
  }
  const half = spec.half * (1 + open * 0.35);
  const line = bottom - spec.h * Math.min(1, k) + open * 10;
  const dome = Math.max(8, Math.min(30, spec.h * k * 0.6));
  const width = (y: number): number => {
    const top = clamp((y - line) / dome, 0, 1);
    const flick = 0.9 + 0.08 * Math.sin(y * 0.21 + seed * 2.1) + 0.06 * Math.sin(y * 0.53 - seed * 1.3);
    return half * flick * (0.12 + 0.88 * Math.sqrt(top));
  };
  // Each column of two pixels is a tongue of its own streaming up, its tip a flickering way under
  // the top: red at the tip, orange, then flame and gold, white only in the narrow heart.
  const grown = clamp((k - 0.45) / 0.5, 0, 1);
  const tipOf = (lane: number): number => line + hash(lane + 300, Math.floor(seed) * 7 + 3) * (8 + 14 * (1.3 - Math.min(1, k))) + (k < 0.6 ? 6 : 0);
  const figure = (px: number, y: number): boolean => (c.data[(y * w + px) * 4 + 3] as number) > 0;
  const ink = (px: number, y: number): boolean => {
    const i = (y * w + px) * 4;
    return (c.data[i] as number) < 40 && (c.data[i + 1] as number) < 32 && (c.data[i + 2] as number) < 40;
  };
  // The parts of the beast outside the column burn away as it closes: first they turn to flame
  // (in streaks, as the column is), then they are gone.
  if (engulf > 0 && engulf < 1) {
    for (let y = 0; y < c.h; y++) {
      const hw = y >= line ? width(y) : 0;
      for (let px = 0; px < w; px++) {
        if (Math.abs(px + 0.5 - cx) < hw - 1) continue;
        if (engulf > 0.6) {
          // Gone, with the glow it threw.
          const i = (y * w + px) * 4 + 3;
          c.data[i] = 0;
          c.fx[i] = 0;
          c.under[i] = 0;
          continue;
        }
        if (!figure(px, y)) continue;
        const lane = Math.floor((px + 400) / 2);
        c.glow(px, y, hash(lane, 77) < 0.5 ? W_FLAME : W_ORANGE, 0.5 + engulf * 0.8);
      }
    }
  }
  for (let y = Math.max(0, Math.floor(line)); y <= Math.min(c.h - 1, Math.ceil(bottom) - 1); y++) {
    const hw = width(y) * (0.75 + 0.25 * grown);
    for (let dx = -Math.ceil(hw); dx <= Math.ceil(hw); dx++) {
      const px = Math.round(cx + dx);
      if (px < 0 || px >= w) continue;
      const lane = Math.floor((px + 400) / 2);
      const tip = tipOf(lane);
      if (y < tip) continue;
      const r = Math.abs(dx + 0.5) / hw;
      if (r > 1) continue;
      const into = clamp((y - tip) / (10 + 26 * grown), 0, 1);
      const core = r < 0.13 + 0.05 * Math.sin(y * 0.3 + seed) && into > 0.7 && k > 0.85;
      let col: RGB = core ? W_HOT : into < 0.15 ? W_RED : into < 0.4 ? W_ORANGE : into < 0.72 || r > 0.7 ? W_FLAME : W_GOLD;
      // Some tongues burn lower than others, so it is streaked as it streams.
      const streak = hash(lane, Math.floor(seed) * 3 + 11);
      if (!core && streak < 0.4 && col === W_GOLD) col = W_FLAME;
      if (open > 0) {
        // Bursting: the beast stands clear, the column round it breaks into streaks.
        if (figure(px, y) || streak < open * 0.55) continue;
        c.glow(px, y, col, 0.95 - open * 0.2, true);
      } else if (engulf >= 1) {
        c.glow(px, y, col, 1);
      } else if (figure(px, y)) {
        // Over it: separate tongues at first (its dark shape between them), thickening to solid
        // flame as the fire takes it.
        const burnt = Math.max(engulf, clamp((k - 0.5) * 1.6, 0, 1) * clamp((y - line) / 30, 0, 1));
        if (streak < 0.55 - burnt * 0.75) continue;
        if (ink(px, y) && burnt < 0.7) continue;
        if (burnt < 0.8 && (col === W_GOLD || col === W_HOT)) col = W_FLAME;
        c.glow(px, y, col, clamp(0.6 + burnt * 0.4, 0, 1));
      } else {
        // Behind it, the column rises once the fire has climbed past its waist.
        if (grown <= 0 || streak < 0.35 - grown * 0.35) continue;
        c.glow(px, y, col, clamp(0.75 + into * 0.25, 0, 1) * Math.min(1, grown * 2), true);
      }
    }
  }
  const under = open > 0;
  // Tongues licking up off its rounded top and its sides (flung outward as it bursts).
  for (let i = 0; i < 11; i++) {
    const t = (i + 0.5) / 11;
    const dx = (t - 0.5) * 2 * half * 0.85;
    let by = line;
    while (by < bottom && width(by) < Math.abs(dx) + 1) by++;
    const h = (8 + hash(i, 183 + seed) * 14) * (1.1 - Math.abs(t - 0.5)) * Math.min(1, k * 1.5) * (1 + open * 0.3);
    lick(c, cx + dx, by + 3, h, 2 + hash(i, 184) * 1.8, (t - 0.5) * (1.2 + open * 3) + (hash(i, 185 + seed) - 0.5), 0.95, under);
  }
  for (let i = 0; i < 10 + Math.round(open * 8); i++) {
    const side = i % 2 ? 1 : -1;
    const yy = lerp(line + 26, bottom - 4, hash(i, 188 + seed));
    if (yy > bottom - 4) continue;
    lick(c, cx + side * (width(yy) - 1), yy, (5 + hash(i, 189 + seed) * 8) * (1 + open * 1.4), 1.6 + open, side * (0.8 + open * 2.5), 0.9, under);
  }
  // The ring of fire on the floor round it, and flames standing up off it (those behind it under the figure).
  const R = spec.half + 3;
  const g: V3 = [0, 0, 0];
  for (let i = 0; i < 72; i++) {
    const th = (i / 72) * Math.PI * 2;
    const p3: V3 = [g[0] + Math.cos(th) * R, 0, g[2] + Math.sin(th) * R];
    const p = x.proj(p3);
    const behind = engulf < 1 && x.behind(p3);
    c.glow(p[0] + spec.dx, p[1], i % 2 ? W_ORANGE : W_GOLD, 0.9, behind);
    c.glow(p[0] + spec.dx, p[1] - 1, W_RED, 0.5, behind);
  }
  for (let i = 0; i < 16; i++) {
    const th = (i / 16) * Math.PI * 2 + hash(i, 190 + seed) * 0.3;
    const p3: V3 = [Math.cos(th) * R, 0, Math.sin(th) * R];
    const p = x.proj(p3);
    lick(c, p[0] + spec.dx, p[1], (4 + hash(i, 186 + seed) * 8) * Math.min(1, k * 2.5), 1.5, hash(i, 187 + seed) - 0.5, 0.9, engulf < 1 && x.behind(p3));
  }
  // Embers flying up round it.
  for (let i = 0; i < 14; i++) {
    const t = hash(i, 191 + Math.floor(seed));
    const px = cx + (hash(i, 192 + Math.floor(seed)) - 0.5) * (half * 2 + 4);
    const py = bottom - 10 - t * spec.h * Math.min(1, k) * 1.05;
    c.glow(px, py, i % 3 ? W_GOLD : W_HOT, 0.9);
    c.glow(px, py + 1, W_ORANGE, 0.6);
  }
}

/**
 * A ring of fire round its feet on the floor, seen in perspective: tongues standing up round an
 * ellipse, taller at its back than its front and shorter toward its ends, their roots on the floor;
 * the far half behind the figure. `k` 0 to 1 its strength: low, a few small tongues and embers.
 */
export function ringOfFire(x: FxContext, k: number, o: { radius?: number; height?: number; seed?: number } = {}): void {
  if (k <= 0) return;
  const { c, hash, rig, cam } = x;
  const R = o.radius ?? 20;
  const H = (o.height ?? 26) * Math.min(1.2, k);
  const seed = o.seed ?? 0;
  const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
  const n = Math.round(10 + 14 * Math.min(1, k));
  // The far ones first, so the near ones stand over them.
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.sin((a / n) * Math.PI * 2 + cam.yaw) - Math.sin((b / n) * Math.PI * 2 + cam.yaw));
  for (const i of order) {
    const th = (i / n) * Math.PI * 2 + hash(i, 441 + seed) * 0.25;
    const p3: V3 = [g[0] + Math.cos(th) * R, 0, g[2] + Math.sin(th) * R];
    const p = x.proj(p3);
    // How near the viewer it stands: -1 at the back of the ring, 1 at the front.
    const near = Math.sin(th + cam.yaw);
    // Shorter toward the ends of the ellipse (seen from the side), taller at the back.
    const ends = Math.abs(Math.cos(th + cam.yaw));
    const h = H * (0.55 + 0.45 * hash(i, 442 + seed)) * (1 - near * 0.3) * (1 - ends * 0.35);
    if (h < 2.5) continue;
    lick(c, p[0], p[1], h, 1.6 + 1.6 * Math.min(1, k), (hash(i, 443 + seed) - 0.5) * 1.4, 0.95, x.behind(p3));
  }
  // Embers flying up off it.
  for (let i = 0; i < 8; i++) {
    const th = hash(i, 444 + seed) * Math.PI * 2;
    const p = x.proj([g[0] + Math.cos(th) * R, 4 + hash(i, 445 + seed) * H * 1.4, g[2] + Math.sin(th) * R]);
    c.glow(p[0], p[1], i % 2 ? W_GOLD : W_FLAME, 0.9 * Math.min(1, k * 1.5));
  }
}

/**
 * A burst of flame from a point (hero space): `n` tongues flung out round it on screen, `k`
 * from 0 (just bursting) to 1 (flung out to `len` and fading), the hot heart of it fading first.
 * A burst behind the figure (seen from behind, ahead of it) goes under it, so only the tongues
 * flung out past its silhouette show. `ring` adds the Warden's pale violet shock ring round it on
 * the floor, rolling out with `k`.
 */
export function flare(x: FxContext, at: V3, k: number, o: { n?: number; len?: number; spin?: number; ring?: number; skip?: (px: number, py: number) => boolean } = {}): void {
  if (k <= 0 || k >= 1) return;
  const { c, proj, hash } = x;
  const P = proj(at);
  const under = x.behind(at);
  const n = o.n ?? 12;
  const L = (o.len ?? 40) * (0.35 + 0.65 * Math.sqrt(k));
  const a = 1 - Math.pow(k, 2.2);
  if (o.ring) {
    // The shock ring: pale violet, its front over the figure and its back under it.
    const R = (10 + 40 * Math.sqrt(k)) * o.ring;
    const m = Math.ceil(R * 7);
    for (let i = 0; i < m; i++) {
      const th = (i / m) * Math.PI * 2;
      const p3: V3 = [at[0] + Math.cos(th) * R, 0, at[2] + Math.sin(th) * R];
      const p = proj(p3);
      const back = x.behind(p3);
      c.glow(p[0], p[1], VIOLET_PALE, 0.95 * a, back);
      c.glow(p[0], p[1] + 1, VIOLET, 0.7 * a, back);
      c.glow(p[0], p[1] - 1, VIOLET, 0.4 * a, back);
    }
  }
  for (let i = 0; i < n; i++) {
    const th = rad(o.spin ?? 0) + (i / n) * Math.PI * 2 + (hash(i, 411) - 0.5) * 0.4;
    const d: Vec = [Math.cos(th), Math.sin(th) * 0.8 - 0.25];
    const r0 = 6 + 10 * k;
    glowTongue(x, [P[0] + d[0] * r0, P[1] + d[1] * r0], d, L * (0.6 + 0.4 * hash(i, 412)) * (i % 2 ? 0.7 : 1), 4 + 3 * (1 - k), Math.sin(i * 2.3) * 0.5, a, o.skip, under);
  }
  // The white-hot heart.
  const R = 10 * (1 - k);
  for (let dy = -Math.ceil(R); dy <= Math.ceil(R); dy++) {
    for (let dx = -Math.ceil(R); dx <= Math.ceil(R); dx++) {
      const r = Math.hypot(dx, dy);
      if (r > R || o.skip?.(Math.floor(P[0] + dx), Math.floor(P[1] + dy))) continue;
      c.glow(P[0] + dx, P[1] + dy, r < R * 0.5 ? WHITE : GOLD, a * (r < R * 0.5 ? 0.9 : 0.6), under);
    }
  }
}

/** Smoke rising off the beast as its fire dies (a KO): grey puffs drifting up from it, `k` their strength, looping with the phase. */
export function smoke(x: FxContext, k: number): void {
  if (k <= 0) return;
  const { c, rig, proj, hash } = x;
  const g = rig.pelvis.o;
  const ph = rig.pose.phase ?? 0;
  for (let i = 0; i < 10; i++) {
    const t = (((hash(i, 421) + ph) % 1) + 1) % 1;
    const p = proj([g[0] + (hash(i, 422) - 0.5) * 40, g[1] + 4 + t * 46, (hash(i, 423) - 0.5) * 16]);
    const r = 2.5 + t * 5;
    const a = k * 0.4 * Math.sin(Math.PI * t);
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        if (dx * dx + dy * dy > r * r) continue;
        c.glow(p[0] + dx + Math.sin(t * 6 + i) * 2, p[1] + dy, i % 2 ? [92, 84, 90] : [128, 118, 120], a);
      }
    }
  }
}

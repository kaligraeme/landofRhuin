/**
 * The Blademaster's core moves: stances and running, and the helpers and effects the other moves
 * files share (moves-combo.ts has the basic attack's combo). Poses use the chibi pose format (rig.ts,
 * ChibiPose): side-plane points, hands from the base of the neck, the right sabre's angle (0 up,
 * 90 forward), its plane's `roll` and `yaw`, the left sabre's own angles (`weaponB`, `rollB`,
 * `yawB`, mirrored, so the same numbers in both hands make a symmetrical pose) and the cloth's and
 * hair's `wind`/`lift`/`phase`.
 *
 *   idle    8  at ease, her weight on her back foot and a hip cocked, the right sabre resting back
 *              on her shoulder and the left held reversed along her forearm by her hip, its point
 *              up behind her: a slow breath, a blink, the upright lock on her crown bobbing, the
 *              coat-tails swaying
 *   battle  8  low and coiled like a cat about to spring: hips dropped, knees deep, her body
 *              pitched forward and her head low, the right sabre held forward at eye height, the
 *              left reversed and low along her forearm, its point back; she rocks on the balls of
 *              her feet, hair and coat a frame behind
 *   move    8  a fast, low sprint, both sabres trailing back from her hips like wings, the coat-tails
 *              streaming flat and the upright lock springing
 *
 * Her cuts leave arcs of her own (`cut`, through `smear` and `smearB`, in place of the engine's
 * smear): giant crescent moons that run more than twice as far out as the steel, pointed at both
 * ends, a pale pink rim and a white-hot line round hot crimson, darkening to a deep crimson inside.
 * An arc starts where the sabre was at the start of the swing (`trail`, `trailB`), so the whole
 * stroke shows as one arc, which then thins and fades. Her blades swell with the blow (`big`,
 * `bigB`): a little as they are wound up, most at the hit, easing back after it. Raised sword hands
 * go beside her head and out to that side (`handF` about `[-7, -8, 13]`), clear of her face side on
 * and from the front.
 *
 * Her other effects: the same crescents laid in any plane (`arc`), level round her (`level`) and in
 * pairs for her spins (`wheel`), in crimson (`CUT`), violet-blue wind (`GALE`) or the rose-violet
 * between them (`DUSK`); crimson splashes of sparks where her cuts land (`splash`), a giant crimson
 * X where both blades cross (`crossMark`), a shock rolling along the floor (`quake`), for the spins
 * of the skills the blade tips' trails (`tipTrails`), and for Cataclysm Blades a violet-blue
 * whirlwind (`vortex`; Galeturn's wind runs in along the floor instead: moves-skills.ts).
 */
import type { RGB, Vec } from '../../paint.js';
import { glowLine, starburst } from '../fx.js';
import { add3, type ChibiPose, type ChibiView, clamp, DEPTH, type FxContext, lerp, mix, norm3, pose, rad, solveRig, sub3, type V3, wave, weaponAxes } from '../rig.js';
import { BLADEMASTER } from './design.js';

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────

const BUILD = BLADEMASTER.build;
const GRIP2 = BLADEMASTER.weapon.grip2;
/** How long the sabres are, from the grip to the tip. */
export const REACH = BLADEMASTER.weapon.reach[1];

/** Turns a hero-space point about the vertical by `deg` (as a change of `turn` does). */
function turnPoint(p: V3, deg: number): V3 {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [p[0] * c - p[2] * s, p[1], p[0] * s + p[2] * c];
}

/**
 * The blade angle, roll and yaw (weaponAxes' convention) that point along `d`, nearest `a0` (so
 * the angle comes out on the side the swing went round).
 */
function aimAt(d: V3, a0: { from: number; roll: number; yaw: number }): { from: number; roll: number; yaw: number } {
  // weaponAxes gives u = (sinθ·cosψ, cosθ·cosρ − sinθ·sinψ·sinρ, cosθ·sinρ + sinθ·sinψ·cosρ):
  // for each yaw ψ that can reach d there are two (θ, ρ); keep the one nearest a0.
  const wrap = (x: number, near: number): number => x + 360 * Math.round((near - x) / 360);
  let best = { ...a0, cost: Infinity };
  for (let yaw = -88; yaw <= 88; yaw += 2) {
    const cy = Math.cos(rad(yaw));
    if (Math.abs(d[0]) > cy) continue;
    const st = d[0] / cy;
    for (const sign of [1, -1]) {
      const ct = sign * Math.sqrt(1 - st * st);
      const from = wrap((Math.atan2(st, ct) * 180) / Math.PI, a0.from);
      const roll = wrap(((Math.atan2(d[2], d[1]) - Math.atan2(st * Math.sin(rad(yaw)), ct)) * 180) / Math.PI, a0.roll);
      const cost = Math.abs(from - a0.from) + Math.abs(roll - a0.roll) + Math.abs(yaw - a0.yaw);
      if (cost < best.cost) best = { from, roll, yaw, cost };
    }
  }
  return { from: best.from, roll: best.roll, yaw: best.yaw };
}

/**
 * Where the right sabre's smear starts for a blow swung from pose `a` to pose `b`: the angle,
 * roll and yaw that point from b's grip (the smear's centre) at a's tip, so the swoosh begins
 * where the blade was in pose a even when the hand has travelled.
 */
export function trail(a: ChibiPose, b: ChibiPose): { from: number; roll: number; yaw: number } {
  const ra = solveRig(BUILD, a, GRIP2);
  const rb = solveRig(BUILD, b, GRIP2);
  const tip = turnPoint(add3(ra.weapon.o, ra.weapon.u, REACH), (a.turn ?? 0) - (b.turn ?? 0));
  return aimAt(norm3(sub3(tip, rb.weapon.o)), { from: a.weapon, roll: a.roll ?? 0, yaw: a.yaw ?? 0 });
}

/** The same for the left sabre, whose angles are mirrored (rig.ts: its roll and yaw carry it out to her left). */
export function trailB(a: ChibiPose, b: ChibiPose): { from: number; roll: number; yaw: number } {
  const ra = solveRig(BUILD, a, GRIP2);
  const rb = solveRig(BUILD, b, GRIP2);
  const tip = turnPoint(add3(ra.offhand.o, ra.offhand.u, REACH), (a.turn ?? 0) - (b.turn ?? 0));
  const s = aimAt(norm3(sub3(tip, rb.offhand.o)), { from: a.weaponB ?? 160, roll: -(a.rollB ?? 0), yaw: -(a.yawB ?? 0) });
  return { from: s.from, roll: -s.roll, yaw: -s.yaw };
}

type Extra = (x: FxContext) => void;

/** Runs several extra painters in turn. */
export const both =
  (...fs: (Extra | undefined)[]): Extra =>
  (x) => {
    for (const f of fs) f?.(x);
  };

/** Adds an extra painter to a pose's effects, after any it has. */
export const withExtra = (p: ChibiPose, f: Extra): ChibiPose => ({ ...p, fx: { ...p.fx, extra: p.fx?.extra ? both(p.fx.extra, f) : f } });

/** Adds an extra painter to a pose's effects, before any it has (so a splash lands over an arc). */
const underExtra = (p: ChibiPose, f: Extra): ChibiPose => ({ ...p, fx: { ...p.fx, extra: p.fx?.extra ? both(f, p.fx.extra) : f } });

/** Notes which way an arc turns on screen where that is told (`Throw.way`), for the game's own sweep to turn with it. */
const told = (p: ChibiPose, { way }: Throw): ChibiPose => (way ? { ...p, fx: { ...p.fx, way } } : p);

/**
 * Adds the right sabre's cut to a pose (her own crescent, `cut`), starting where the blade was in
 * pose `start`: the frame before for a smear frame, or the start of the swing so the hit and
 * follow-through frames show the whole stroke as one arc, fading as it goes. `width` is how wide its
 * belly is, as a share of how far out it runs, and `o` how it is thrown (`Throw`).
 */
export const smear = (start: ChibiPose, p: ChibiPose, width: number, alpha = 1, o: Throw = {}): ChibiPose => told(underExtra(p, cut('main', trail(start, p), width, alpha, o)), o);

/** The same for the left sabre. */
export const smearB = (start: ChibiPose, p: ChibiPose, width: number, alpha = 1, o: Throw = {}): ChibiPose => told(underExtra(p, cut('off', trailB(start, p), width, alpha, o)), o);

// ── Her effects ──────────────────────────────────────────────────────────────────────────────

/** The violet-blue of the wind: a deep body, the core, a pale lilac-white edge and a white-hot head. */
export const WIND = { deep: [70, 62, 178] as RGB, core: [154, 150, 255] as RGB, edge: [236, 232, 255] as RGB, hot: [255, 255, 255] as RGB };

/** A deep blood crimson for the far side of her crimson effects. */
export const BLOOD: RGB = [120, 12, 30];

/** Is a screen point on the face (a circle round the head's middle), where effects over her must not go? */
export const onFace = (x: FxContext, p: Vec): boolean => {
  const h = x.proj(add3(x.rig.head.o, x.rig.head.u, -1.5));
  return Math.hypot(p[0] - h[0], (p[1] - h[1]) * 1.1) < 11;
};

/** A blend of two colours. */
export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];

/**
 * Is a screen point on her head (face and hair)? The arcs, however big, pass behind it, cut to its
 * outline, so her face shows through every swing. (`c.opaque` is the figure alone: the effects are
 * laid on layers of their own.)
 */
export const onHead = (x: FxContext, px: number, py: number): boolean => {
  if (!x.c.opaque(px, py)) return false;
  const h = x.proj(x.rig.head.o);
  return Math.hypot(px - h[0], py - h[1]) < 20;
};

/** The colours of an arc, from its cutting edge in: the pale rim, the white-hot line, the body, a lighter thread running down the middle of it, and the deep tone it fades through at its inner edge. */
export interface ArcTones {
  rim: RGB;
  hot: RGB;
  core: RGB;
  thread: RGB;
  deep: RGB;
}

/** Her cuts' colours: the pale pink rim, the white-hot line along the cutting edge, the hot crimson body. */
export const CUT: ArcTones = { rim: [255, 184, 200], hot: [255, 244, 246], core: [255, 74, 98], thread: [255, 128, 146], deep: [150, 26, 52] };

/** The wind's bands: the same edge in lilac-white over a violet-blue body, a deep violet inside. */
export const GALE: ArcTones = { rim: [214, 206, 255], hot: WIND.hot, core: [138, 130, 246], thread: [190, 184, 255], deep: WIND.deep };

/** Where her cuts and the wind run together: a deep rose-violet between the two. */
export const DUSK: ArcTones = { rim: [255, 192, 230], hot: [255, 246, 252], core: [204, 76, 172], thread: [238, 138, 212], deep: [94, 30, 104] };

/** How an arc lies on screen (`crescent`). */
interface Lie {
  /** Its middle. */
  P: Vec;
  /** The screen directions of its plane's 0 and 90 degrees, a pixel of the plane each. */
  va: Vec;
  vb: Vec;
  /** Its tail, in degrees round the plane, and how far it turns from there to its head (signed). */
  from: number;
  sweep: number;
  /** How far out its edge runs, `t` of the way from its tail (0) to its head (1), and the farthest it does. */
  r: (t: number) => number;
  rMax: number;
  /** How wide its belly is. */
  w: number;
  /** Is a point of it (`t` along, `u` and `v` in the plane) behind her? */
  under: (t: number, u: number, v: number) => boolean;
}

/**
 * Her crescent moon, the arc of every cut, moon and spin of hers: pointed where the swing began,
 * swelling to a broad belly past its middle and coming to a point again at the blade. From its outer
 * edge in it is a pale rim, a white-hot line, the body with a lighter thread down it (so the way it
 * sweeps shows, and so wide a band never reads as a slab) and a deep tone fading out; `k` is its
 * strength, and it thins out toward its tail. It is laid down pixel by pixel, once each, so its
 * curves are clean; the half of it behind her goes under her, and all of it behind her head.
 */
function crescent(x: FxContext, o: Lie, k: number, tones: ArcTones, sparks = true): void {
  const { c, hash } = x;
  const { P, va, vb } = o;
  const det = va[0] * vb[1] - va[1] * vb[0];
  const span = Math.min(Math.abs(o.sweep), 356);
  if (k <= 0 || span < 8 || Math.abs(det) < 0.02) return;
  const dir = Math.sign(o.sweep);
  // A short sweep is a slim one: never wider than about a quarter of its length.
  const belly = Math.min(o.w, o.rMax * rad(span) * 0.27);
  // A long one is broad nearly up to its head; a short one is an even leaf, or its ends would look cut off.
  const long = clamp((span - 70) / 120, 0, 1);
  const [late, full] = [lerp(1.05, 1.35, long), lerp(1.4, 0.8, long)];
  const wide = (t: number): number => belly * Math.pow(Math.sin(Math.PI * (0.012 + 0.968 * Math.pow(t, late))), full);
  const spot = (deg: number, r: number): Vec => {
    const a = rad(o.from + dir * deg);
    return [P[0] + (va[0] * Math.cos(a) + vb[0] * Math.sin(a)) * r, P[1] + (va[1] * Math.cos(a) + vb[1] * Math.sin(a)) * r];
  };
  // The box it lies in, from points along its two edges.
  let [x0, y0, x1, y1] = [c.w, c.h, 0, 0];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    for (const r of [o.r(t), o.r(t) - wide(t)]) {
      const [X, Y] = spot(span * t, r);
      x0 = Math.min(x0, X);
      y0 = Math.min(y0, Y);
      x1 = Math.max(x1, X);
      y1 = Math.max(y1, Y);
    }
  }
  x0 = Math.max(0, Math.floor(x0) - 2);
  y0 = Math.max(0, Math.floor(y0) - 2);
  x1 = Math.min(c.w - 1, Math.ceil(x1) + 2);
  y1 = Math.min(c.h - 1, Math.ceil(y1) + 2);
  const inner = Math.max(0, o.rMax * 0.8 - belly);
  // Everything that turns only on how far along it a pixel lies, looked up in 512 steps.
  const N = 512;
  const along = Array.from({ length: N + 1 }, (_, i) => {
    const t = i / N;
    return { w: wide(t), r: o.r(t), fade: Math.min(1, (0.22 + 0.78 * Math.pow(t, 0.75)) * k) };
  });
  const dusky = mixRGB(tones.core, tones.deep, 0.4);
  for (let py = y0; py <= y1; py++) {
    for (let px = x0; px <= x1; px++) {
      const dx = px + 0.5 - P[0];
      const dy = py + 0.5 - P[1];
      const u = (dx * vb[1] - dy * vb[0]) / det;
      const v = (va[0] * dy - va[1] * dx) / det;
      const r2 = u * u + v * v;
      if (r2 > o.rMax * o.rMax || r2 < inner * inner) continue;
      const rr = Math.sqrt(r2);
      const turned = ((Math.atan2(v, u) * 180) / Math.PI - o.from) * dir;
      const t = (turned - Math.floor(turned / 360) * 360) / span;
      if (t > 1) continue;
      const { w, r, fade } = along[Math.round(t * N)] as { w: number; r: number; fade: number };
      const inset = r - rr;
      if (inset < 0 || inset > w) continue;
      // Screen pixels to a pixel of the plane here: the rim and the hot line keep a pixel each however flat it lies.
      const s = Math.hypot(va[0] * u + vb[0] * v, va[1] * u + vb[1] * v) / rr;
      const under = o.under(t, u, v);
      if (!under && onHead(x, px, py)) continue;
      const f = inset / w;
      const in1 = inset * s;
      const ws = w * s;
      const rim = Math.max(1, ws * 0.06);
      const hot = rim + Math.max(1, ws * 0.13);
      const [col, a]: [RGB, number] = in1 < rim ? [tones.rim, 0.95] : in1 < hot ? [tones.hot, 1] : f < 0.44 ? [tones.core, 0.92] : f < 0.5 ? [tones.thread, 0.9] : f < 0.72 ? [dusky, 0.7] : [tones.deep, 0.5];
      c.glow(px, py, col, a * fade, under);
    }
  }
  if (!sparks || k < 0.55) return;
  // Slivers of light thrown off its head, on the way it was going, each on a line of its own.
  for (let i = 0; i < 4; i++) {
    const r = o.r(1) * (0.99 - 0.055 * i - 0.02 * hash(i, 131));
    const at = 3 + 8 * hash(i, 132);
    const len = 7 + 9 * hash(i, 133);
    const p = spot(span + at, r);
    const m = spot(span + at + len / 2, r * 1.004);
    const q = spot(span + at + len, r);
    if ([p, m, q].some((e) => onHead(x, Math.floor(e[0]), Math.floor(e[1])))) continue;
    const a = rad(o.from + dir * (span + at));
    const under = o.under(1, Math.cos(a) * r, Math.sin(a) * r);
    glowLine(c, p, m, i % 2 ? tones.core : tones.hot, 0.95 * k, under);
    glowLine(c, m, q, i % 2 ? tones.core : tones.rim, 0.75 * k, under);
  }
}

/** How a cut's arc is thrown. */
export interface Throw {
  /** How far out it runs, in lengths of the blade (default CUT_REACH). */
  reach?: number;
  /**
   * Which way it turns on screen in each view, 1 clockwise and -1 against it. Give it where a swing
   * comes near enough straight at the viewer that its way round cannot be told from where the blade
   * starts and ends.
   */
  way?: Record<ChibiView, 1 | -1>;
  tones?: ArcTones;
}

/** How far her cuts throw their arcs, in lengths of the blade: far past the steel, so a sabre's cut is as big as a greatsword's. */
const CUT_REACH = 2.15;

/** The farthest round a cut's arc runs (radians): a longer stroke's tail has already gone. */
const CUT_SWEEP = 4.1;

/**
 * Her own arc for a cut (in place of the engine's smear): a `crescent` round the grip swept from
 * where the blade pointed at the start of the swing (`start`, as `trail` and `trailB` give it, the
 * left sabre's mirrored) to where it points now, far out past the steel (`Throw.reach`; it swells
 * with the pose's `big`) and `width` of that wide at its belly. It is worked out on screen: it runs
 * round the grip the way the swing turns there, opened out where that is foreshortened; where the
 * swing comes straight at the viewer (edge on) it goes the way it is told (`Throw.way`), or else over
 * the top for a falling cut and under for a rising one, as sprite artists draw it.
 */
export const cut =
  (hand: 'main' | 'off', start: { from: number; roll: number; yaw: number }, width: number, alpha = 1, o: Throw = {}): Extra =>
  (x) => {
    const { rig, cam } = x;
    const p = rig.pose;
    const off = hand === 'off';
    const sg = off ? -1 : 1;
    const end = off ? { from: p.weaponB ?? 160, roll: p.rollB ?? 0, yaw: p.yawB ?? 0 } : { from: p.weapon, roll: p.roll ?? 0, yaw: p.yaw ?? 0 };
    const g = (off ? rig.offhand : rig.weapon).o;
    const R = REACH * ((off ? p.bigB : p.big) ?? 1) * (o.reach ?? CUT_REACH);
    // The blade's direction through the swing, on screen, a step every 4 degrees.
    const steps = Math.max(2, Math.ceil(Math.max(Math.abs(end.from - start.from), Math.abs(end.roll - start.roll), Math.abs(end.yaw - start.yaw)) / 4));
    const vs: Vec[] = [];
    const zs: number[] = [];
    // How far the blade turns in fact (radians), so the arc on screen never turns much farther.
    let round = 0;
    let prev: V3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const k = i / steps;
      const d = weaponAxes(lerp(start.from, end.from, k), sg * lerp(start.roll, end.roll, k), sg * lerp(start.yaw, end.yaw, k)).u;
      if (prev) round += Math.acos(clamp(prev[0] * d[0] + prev[1] * d[1] + prev[2] * d[2], -1, 1));
      prev = d;
      vs.push(cam.vec(d));
      zs.push(x.depth(add3(g, d, REACH)));
    }
    const rs = vs.map((v) => Math.hypot(v[0], v[1]));
    const rMax = Math.max(...rs);
    if (rMax < 0.05) return;
    const S = vs[0] as Vec;
    const E = vs[steps] as Vec;
    let aS = Math.atan2(S[1], S[0]);
    // How far it turns round the grip on screen (y grows downward).
    let turned = 0;
    for (let i = 1; i <= steps; i++) {
      const a = vs[i - 1] as Vec;
      const b = vs[i] as Vec;
      turned += Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]);
    }
    let sweep = Math.atan2(Math.sin(Math.atan2(E[1], E[0]) - aS), Math.cos(Math.atan2(E[1], E[0]) - aS));
    const other = sweep - Math.sign(sweep || 1) * Math.PI * 2;
    const most = round * 1.5 + 0.35;
    if (o.way) {
      if (Math.sign(sweep) !== o.way[cam.view]) sweep = other;
    } else if (Math.min(...rs) > rMax * 0.35 && Math.abs(turned) > 0.4 && Math.abs(turned) < most) {
      // It turns round the grip on screen: follow it.
      sweep = turned;
    } else {
      // It comes at the viewer edge on: open it out, over the top for a falling cut, under for a rising one.
      const falling = E[1] > S[1];
      const midY = (sw: number): number => Math.sin(aS + sw / 2);
      if (falling === midY(other) < midY(sweep) && Math.abs(other) < most + 1) sweep = other;
    }
    if (Math.abs(sweep) < 0.15) return;
    // The tail of a very long stroke has gone by the time its head arrives.
    const over = Math.abs(sweep) - CUT_SWEEP;
    if (over > 0) {
      aS += Math.sign(sweep) * over;
      sweep = Math.sign(sweep) * CUT_SWEEP;
    }
    // Its ends as far out as the blade shows there, opened to full reach between them, and flung outward as it goes.
    const rS = Math.max(rs[0] as number, rMax * 0.8);
    const rE = Math.max(rs[steps] as number, rMax * 0.8);
    const r = (t: number): number => {
      const e = lerp(rS, rE, t);
      return R * (e + (rMax - e) * Math.sin(Math.PI * t)) * (0.9 + 0.1 * Math.sqrt(t));
    };
    const bodyZ = x.depth(rig.pelvis.o);
    crescent(x, { P: x.proj(g), va: [1, 0], vb: [0, 1], from: (aS * 180) / Math.PI, sweep: (sweep * 180) / Math.PI, r, rMax: R * rMax, w: width * R, under: (t) => lerp(zs[0] as number, zs[steps] as number, t) < bodyZ }, alpha, o.tones ?? CUT);
  };

/** An arc cut in a plane (`arc`): the plane's middle and its two axes, how far out and how wide, and the angles it runs between. */
export interface Arc {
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
  tones?: ArcTones;
  sparks?: boolean;
}

/**
 * An arc of a cut (a `crescent`) in the plane it is given, drawn in its true perspective, so the
 * arcs of a pair cross where the blades did and a level one lies round her like a ring. The half
 * behind the body passes behind it.
 */
export const arc =
  (o: Arc): Extra =>
  (x) => {
    const zc = x.depth(x.rig.pelvis.o);
    const za = x.depth(o.a);
    const zb = x.depth(o.b);
    const z0 = x.depth(o.at);
    crescent(x, { P: x.proj(o.at), va: x.cam.vec(o.a), vb: x.cam.vec(o.b), from: o.from, sweep: o.to - o.from, r: (t) => o.r * (0.9 + 0.1 * Math.sqrt(t)), rMax: o.r, w: o.w, under: (_t, u, v) => z0 + za * u + zb * v < zc }, o.k, o.tones ?? CUT, o.sparks);
  };

/** How a level arc lies (`level`): its height off the floor, how far out its edge runs and how wide it is. */
export interface Level {
  height: number;
  r: number;
  w: number;
  /** Tips it on screen: its right side raised by so much of its reach (negative: its left). */
  tip?: number;
  /** Opens it to the viewer: its far side raised, its near side lowered, by so much of its reach (default 0.1). */
  open?: number;
  /** Moves its middle toward her right (at `turn` 0). */
  aside?: number;
  tones?: ArcTones;
  sparks?: boolean;
}

/**
 * A level arc round her, as a blade swung flat leaves it: from `from` to `to` in degrees round her
 * in the frame `turn` uses (0 ahead, 90 to her right). `tip` and `open` lean it as it is seen,
 * the same in every view however she has turned.
 */
export const level =
  (from: number, to: number, k: number, o: Level): Extra =>
  (x) => {
    const turn = x.rig.pose.turn ?? 0;
    const way = (deg: number): V3 => {
      const flat: V3 = [Math.cos(rad(deg - turn)), 0, Math.sin(rad(deg - turn))];
      const [X, , Z] = x.cam.world(flat);
      return [flat[0], (o.tip ?? 0) * X - (o.open ?? 0.1) * Z, flat[2]];
    };
    const p = x.rig.pelvis.o;
    const side: V3 = [Math.cos(rad(90 - turn)), 0, Math.sin(rad(90 - turn))];
    arc({ at: add3([p[0], o.height, p[2]], side, o.aside ?? 0), a: way(0), b: way(90), r: o.r, w: o.w, from, to, k, tones: o.tones, sparks: o.sparks })(x);
  };

/**
 * A spin's two arcs: each blade's own, `right` and `left` degrees long behind it, together a ring
 * all the way round her. Give them unlike lengths (and the left its own lie, `oB`: slimmer, or in
 * other tones): a ring of two like halves turned a quarter round or so from one frame to the next
 * would seem to flicker, or to turn backward.
 */
export const wheel = (turn: number, [right, left]: readonly [number, number], k: number, o: Level, oB: Level = o): Extra =>
  both(left ? level(turn - 90 - left, turn - 90, k, oB) : undefined, right ? level(turn + 90 - right, turn + 90, k, o) : undefined);

/**
 * A splash of crimson sparks where a cut lands (`at`, hero space; by default the right sabre's tip):
 * drops thrown out in a fan, each a hot two-pixel head and a short tail, falling as they fly. `k`
 * runs 0 (the instant of the blow, a tight bright burst) to 1 (flung out and falling); `size`
 * throws them farther and adds more (Executioner's spray is about 3).
 */
export const splash =
  (k: number, at?: V3 | 'off', seed = 0, size = 1): Extra =>
  (x) => {
    const { c, aura, hash } = x;
    const p = x.proj(at === 'off' ? x.tipB : (at ?? x.tip));
    const n = Math.round(12 * Math.sqrt(size));
    for (let i = 0; i < n; i++) {
      const th = (i / n) * Math.PI * 2 + hash(i, 141 + seed) * 0.5;
      const d = (4 + (6 + hash(i, 142 + seed) * 12) * (0.35 + k * 0.65)) * size;
      const fall = (d * d * k) / (70 * size);
      const sx = Math.round(p[0] + Math.cos(th) * d);
      const sy = Math.round(p[1] + Math.sin(th) * d * 0.75 + fall);
      const fade = 1 - k * 0.45;
      c.glow(sx, sy, i % 3 === 0 ? aura.hot : aura.core, fade);
      c.glow(sx + 1, sy, aura.core, 0.9 * fade);
      c.glow(sx, sy + 1, BLOOD, 0.8 * fade);
      for (let t = 1; t <= 2 + (i % 2) + (size > 1.5 ? 1 : 0); t++) c.glow(sx - Math.cos(th) * t * 1.3, sy - (Math.sin(th) * 0.75 + k * 0.4) * t * 1.3, t === 1 ? aura.core : aura.edge, (0.85 - t * 0.18) * fade);
    }
  };

/**
 * A giant crimson X cut into the air where both blades crossed: two long strokes, each bowed a
 * little like the swing that cut it, broad in the middle and drawn out to a point at either end,
 * white-hot down their middles, hot crimson with a pale pink lip above and a deep crimson shadow
 * below. `k` 1 is the instant of the cut; toward 0 it thins and fades. It stands on the floor
 * `ahead` px away, taller than it is wide: over the foe side on; away from the viewer it is beyond
 * the figure, so it lies under it and stands up round it; toward the viewer the foe is in front of
 * the figure, so it stands lower on the screen, its upper arms rising either side of the face. `size` is a
 * stroke's length, `thick` its half-width in the middle, `flash` (0 to 1) a white-hot burst where
 * the strokes cross, `up` how far short of the floor it still is and `land` two bursts where its feet
 * strike it.
 */
export const crossMark =
  (k: number, size: number, ahead: number, o: { thick: number; flash?: number; up?: number; land?: number }): Extra =>
  (x) => {
    const { c, cam, rig, aura } = x;
    const fv = cam.vec([1, 0, 0]);
    const side = Math.hypot(fv[0], fv[1]) > 0.45;
    const away = !side && fv[1] < 0;
    const half = (size / 2) * (0.9 + 0.1 * k);
    const thick = o.thick * (0.25 + 0.75 * k);
    const bow = half * 0.1;
    const shade = mixRGB(CUT.core, CUT.deep, 0.55);
    // Each stroke runs corner to corner, steeper than 45 degrees: its direction, and the way it bows (up).
    const [across1, down1] = X_SLANT;
    const strokes = [1, -1].map((s) => ({ d: [across1 * s, down1] as Vec, n: [down1 * s, -across1] as Vec }));
    // Its feet on the floor (toward the viewer they would run far down the screen: there it sinks past them a little less).
    const C = x.proj([rig.pelvis.o[0] + ahead, half * down1 * (side || away ? 1 : 0) + (o.up ?? 0) - 6, rig.pelvis.o[2]]);
    const ex = Math.ceil(half * across1 + thick) + 4;
    const ey = Math.ceil(half * down1) + 4;
    for (let py = Math.floor(C[1]) - ey; py <= C[1] + ey; py++) {
      for (let px = Math.floor(C[0]) - ex; px <= C[0] + ex; px++) {
        const dx = px + 0.5 - C[0];
        const dy = py + 0.5 - C[1];
        // The stroke whose middle is nearest wins, so the two run through each other cleanly.
        let best = 9;
        for (const { d, n } of strokes) {
          const t = (dx * d[0] + dy * d[1]) / half;
          if (Math.abs(t) >= 1) continue;
          const across = dx * n[0] + dy * n[1] - bow * (0.35 - t * t);
          if (Math.abs(across) > thick) continue;
          const q = across / Math.max(0.6, thick * Math.pow(1 - t * t, 1.35));
          if (Math.abs(q) < Math.abs(best)) best = q;
        }
        if (Math.abs(best) > 1) continue;
        if (!away && onHead(x, px, py)) continue;
        const [col, a]: [RGB, number] = Math.abs(best) < 0.24 ? [CUT.hot, 1] : best > 0.82 ? [CUT.rim, 0.95] : best > -0.5 ? [CUT.core, 1] : [shade, 0.9];
        c.glow(px, py, col, a * clamp(k * 1.35, 0, 1), away);
      }
    }
    // The white-hot flash where they cross.
    const f = (o.flash ?? 0) * k;
    if (f > 0) starburst(c, C, (size / 60) * f, aura.hot, CUT.rim, f, away);
    // And where its feet bite into the floor.
    const l = (o.land ?? 0) * k;
    if (l > 0) for (const { d, n } of strokes) starburst(c, [C[0] + d[0] * half * 0.95 - n[0] * bow * 0.55, C[1] + d[1] * half * 0.95 - n[1] * bow * 0.55], 1.8 * l, aura.hot, CUT.core, l, away);
  };

/** Which way the X's strokes run: across and down (unit length), a good deal taller than wide. */
const X_SLANT: Vec = [0.545, 0.838];

/**
 * A shockwave rolling out along the floor from `at` (hero space): a level ring `k` of the way out to
 * `r` (0 just struck, 1 spread out and faded), a broad band at first, thinning as it goes: white-hot
 * along its leading edge, crimson, a deep crimson fading out inside it, with flecks thrown up off
 * it. The half behind her passes behind her.
 */
export const quake =
  (k: number, at: V3, r = 56): Extra =>
  (x) => {
    const { c, cam, aura, rig, hash } = x;
    const R = lerp(8, r, Math.pow(k, 0.7));
    const a = 1 - k * 0.6;
    const band = clamp(R * 0.24 * (1 - k * 0.45), 5, 26);
    const zc = x.depth([rig.pelvis.o[0], 0, rig.pelvis.o[2]]);
    const z0 = x.depth([at[0], 0, at[2]]);
    const C = x.proj([at[0], 0, at[2]]);
    const flat = DEPTH;
    for (let py = Math.floor(C[1] - R * flat) - 2; py <= C[1] + R * flat + 2; py++) {
      for (let px = Math.floor(C[0] - R) - 1; px <= C[0] + R + 1; px++) {
        const dx = px + 0.5 - C[0];
        const dz = (py + 0.5 - C[1]) / flat;
        const r2 = dx * dx + dz * dz;
        if (r2 > R * R || r2 < (R - band) ** 2) continue;
        const rr = Math.sqrt(r2);
        const inset = R - rr;
        // On screen the ring's band is as thin as the floor is flat to the view: its hot edge keeps a pixel.
        const s = Math.hypot(dx, dz * flat) / Math.max(1, rr);
        const on = inset * s;
        const [col, al]: [RGB, number] = on < 1.1 ? [aura.hot, 1] : on < 2.2 || inset < band * 0.4 ? [aura.core, 0.85] : [CUT.deep, 0.5];
        c.glow(px, py, col, a * al, z0 + dz < zc);
      }
    }
    for (let i = 0; i < 36; i++) {
      const th = (i / 36) * Math.PI * 2 + hash(i, 190);
      const p3 = add3([at[0], 0, at[2]], cam.local([Math.cos(th) * R, 0, Math.sin(th) * R]));
      const p = x.proj(p3);
      const up = 3 + Math.round(hash(i, 191) * 9 * (1 - k));
      for (let j = 0; j < 2 + (i % 2); j++) c.glow(p[0], p[1] - up - j, i % 2 ? aura.core : aura.edge, a * 0.9, x.depth(p3) < zc);
    }
  };

/**
 * A violet-blue whirlwind round her: a funnel of wind from the floor to well over her head, `k`
 * its strength, wider at the top (`r0` at the floor, `r1` at `top`), made of `n` broad bands of
 * wind spiralling up round it, `thick` pixels deep. Each band's leading edge is a fully opaque pale
 * lilac-white over the wind's violet-blue body, with a white-hot streak at its head; it fades only
 * along its tail. The half of a band behind her passes behind her in the deep violet; the half
 * before her is laid over her, broken where it crosses her face. `spin` (turns) runs the bands
 * round (advance it every frame). With `ground` a ring of wind whirls on the floor at the funnel's
 * foot (its strength). Crimson streaks whip round inside it when `streaks` is given (their
 * strength). Each band is laid down pixel by pixel, once, so it reads as one smooth sweep of wind.
 */
export const vortex =
  (k: number, spin: number, o: { r0?: number; r1?: number; top?: number; n?: number; streaks?: number; thick?: number; ground?: number } = {}): Extra =>
  (x) => {
    if (k <= 0) return;
    const { c, rig, aura, hash } = x;
    const r0 = o.r0 ?? 20;
    const r1 = o.r1 ?? 38;
    const top = o.top ?? 70;
    const base = 2;
    const n = o.n ?? 3;
    const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
    const zc = x.depth(add3(g, [0, 30, 0]));
    const radius = (h: number): number => lerp(r0, r1, clamp((h - base) / Math.max(1, top - base), 0, 1)) * (0.82 + 0.18 * k);
    // Tones: the white-hot head, the pale leading edge, the body, and the deep violet of the far side.
    const front: RGB[] = [WIND.hot, WIND.edge, mixRGB(WIND.core, WIND.edge, 0.4), WIND.core, mixRGB(WIND.core, WIND.deep, 0.35)];
    const back: RGB[] = [WIND.edge, WIND.core, mixRGB(WIND.core, WIND.deep, 0.4), WIND.deep, WIND.deep];
    // Pixel -> [tone, alpha, behind]: each pixel of the wind once, at its strongest.
    const px = new Map<number, [number, number, boolean]>();
    const put = (X: number, y: number, tone: number, a: number, behind: boolean): void => {
      if (a <= 0.02) return;
      const key = y * 4096 + X;
      const was = px.get(key);
      if (!was || was[1] < a || (was[2] && !behind && a > 0.5)) px.set(key, [tone, a, behind]);
    };
    for (let s = 0; s < n; s++) {
      // The bands share the funnel's height between them, each climbing a band's share of it as it
      // winds over half way round.
      const h0 = base + (top - base) * (s / n) * 0.82 + hash(s, 150) * 3;
      const h1 = Math.min(top, h0 + (top - base) * (0.3 + hash(s, 154) * 0.1));
      const th0 = Math.PI * 2 * (spin + s / n + hash(s, 151) * 0.12);
      const sweep = Math.PI * (1.15 + hash(s, 152) * 0.3);
      const thick = (o.thick ?? 5) * (0.8 + 0.2 * k);
      const steps = Math.ceil(sweep * r1 * 1.5);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const h = lerp(h0, h1, t);
        const R = radius(h);
        const th = th0 + sweep * t;
        const p3: V3 = [g[0] + Math.cos(th) * R, h, g[2] + Math.sin(th) * R];
        const behind = x.depth(p3) < zc;
        const p = x.proj(p3);
        // Opaque over its leading half, fading back along its tail; drawn out to a point at either end.
        const a = k * (t > 0.5 ? 1 : Math.pow(t / 0.5, 1.3));
        const w = thick * Math.min(1, 0.12 + t * 1.6) * Math.pow(Math.min(1, (1 - t) / 0.22), 0.7);
        const X = Math.round(p[0]);
        const y0 = Math.round(p[1] - w / 2);
        const y1 = Math.max(y0 + 1, Math.round(p[1] + w / 2));
        for (let y = y0; y <= y1; y++) {
          if (!behind && onFace(x, [X, y])) continue;
          const tone = y === y0 ? (t > 0.9 ? 0 : 1) : y === y0 + 1 ? 2 : y === y1 ? 4 : 3;
          put(X, y, tone, a, behind);
        }
      }
    }
    // The ring of wind whirling on the floor at the funnel's foot: broken dashes running round.
    const gk = (o.ground ?? 0) * k;
    if (gk > 0) {
      const R = r0 * 1.15;
      const m = Math.ceil(R * 7);
      for (let i = 0; i < m; i++) {
        const f = i / m;
        const seg = (f * 5 + spin * 2) % 1;
        if (seg > 0.72) continue;
        const th = f * Math.PI * 2;
        const p3: V3 = [g[0] + Math.cos(th) * R, 1, g[2] + Math.sin(th) * R];
        const behind = x.depth(p3) < x.depth(g);
        const p = x.proj(p3);
        const a = gk * (0.35 + 0.65 * (seg / 0.72));
        put(Math.round(p[0]), Math.round(p[1]) - 1, seg > 0.6 ? 0 : 1, a, behind);
        put(Math.round(p[0]), Math.round(p[1]), 3, a, behind);
      }
    }
    for (const [key, [tone, a, behind]] of px) c.glow(key % 4096, Math.floor(key / 4096), (behind ? back : front)[tone] as RGB, a, behind);
    // Crimson streaks caught up in it: short arcs at blade height and above, white-hot at their heads.
    const st = o.streaks ?? 0;
    if (st <= 0) return;
    for (let i = 0; i < 6; i++) {
      const h = 14 + hash(i, 161) * (top - 26);
      const R = radius(h) * (0.6 + hash(i, 162) * 0.25);
      const th0 = Math.PI * 2 * (spin * 1.3 + hash(i, 163));
      let prev: Vec | null = null;
      for (let j = 0; j <= 10; j++) {
        const th = th0 + j * 0.09;
        const p3: V3 = [g[0] + Math.cos(th) * R, h + j * 0.4, g[2] + Math.sin(th) * R];
        const behind = x.depth(p3) < zc;
        const p = x.proj(p3);
        if (prev && (behind || !onFace(x, p))) glowLine(c, prev, p, j > 7 ? aura.hot : j > 3 ? aura.core : BLOOD, st * (0.4 + j * 0.06), behind);
        prev = p;
      }
    }
  };

/**
 * The trails the two blades' tips leave as she spins: level arcs round her at `height`, `radius`
 * out, each running from its faint tail to its head at the tip (`to`, degrees round her in the
 * frame `turn` uses, as fx `ring` takes them; the left blade's is opposite), `len` degrees long:
 * a white-hot line at the head fading through crimson to a deep blood red at the tail, two pixels
 * thick. The half behind her passes behind her.
 */
export const tipTrails =
  (to: number, len: number, k = 1, height = 34, radius = 44): Extra =>
  (x) => {
    const { c, rig, aura } = x;
    const turn = x.rig.pose.turn ?? 0;
    const g: V3 = [rig.pelvis.o[0], height, rig.pelvis.o[2]];
    const zc = x.depth(g);
    for (const off of [0, 180]) {
      let prev: Vec | null = null;
      const n = Math.ceil(len / 3);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const a = rad(to + off - len * (1 - t) - turn);
        const p3: V3 = [g[0] + Math.cos(a) * radius, height, g[2] + Math.sin(a) * radius];
        const p = x.proj(p3);
        const behind = x.depth(p3) < zc;
        if (prev && (behind || !onFace(x, p))) {
          const col = t > 0.85 ? aura.hot : t > 0.4 ? aura.core : BLOOD;
          glowLine(c, prev, p, col, k * (0.3 + 0.7 * t), behind);
          glowLine(c, [prev[0], prev[1] + 1], [p[0], p[1] + 1], t > 0.6 ? aura.core : BLOOD, k * 0.8 * t, behind);
          if (t > 0.55) glowLine(c, [prev[0], prev[1] - 1], [p[0], p[1] - 1], aura.edge, k * 0.6 * t, behind);
        }
        prev = p;
      }
    }
  };

// ── Stances ──────────────────────────────────────────────────────────────────────────────────

/**
 * The battle stance, and the guard the skill and state clips build on: low and coiled, knees deep
 * and feet wide, leaning in; the right sabre low and forward, angled out to her right, the left
 * raised ahead of her chest pointing up and out to her left, so side on the two cross ahead of her
 * in a scissor and toward and away from the viewer they frame her.
 */
export const READY: ChibiPose = {
  x: 0,
  y: 9,
  lean: 26,
  twist: -10,
  head: 0,
  look: -2,
  footF: [13, 0, 5.8],
  footB: [-12, 0, 5.2],
  handF: [12, 4, 7],
  weapon: 62,
  roll: 22,
  yaw: 12,
  handB: [6, 14, 9],
  weaponB: 292,
  rollB: 30,
  yawB: -10,
  wind: 0.2,
};

/**
 * Standing at ease, a hip cocked: the right sabre resting back on her shoulder, the left held
 * reversed along her forearm by her hip, its point up behind her (so side on its tip shows behind
 * her hip, and from the front it stands clear of the sash's end).
 */
export const AT_EASE: ChibiPose = {
  x: 0,
  y: 1,
  lean: 2,
  twist: 8,
  tilt: -3,
  head: -2,
  look: 4,
  footF: [4, 0, 4.6],
  footB: [-4, 0, 4.2],
  handF: [2, 9, 9],
  weapon: -30,
  roll: 20,
  yaw: -24,
  handB: [0, 16, 10],
  weaponB: -52,
  rollB: 18,
  yawB: -14,
  wind: 0.06,
};

// ── Idle ─────────────────────────────────────────────────────────────────────────────────────

const idle = Array.from({ length: 8 }, (_, i): ChibiPose => {
  // A breath: everything above the knees settles one whole pixel for the second half of the loop
  // (whole pixels, so the hair does not shimmer), the coat sways slowly round, the upright lock
  // bobs, and she blinks once; the hanging sabre swings a little in her loose fingers.
  const out = i >= 4 ? 1 : 0;
  return pose(AT_EASE, {
    y: -0.4 + out,
    weaponB: -52 + Math.sin((2 * Math.PI * i) / 8) * 4,
    sway: Math.sin((2 * Math.PI * (i + 1)) / 8) * 0.2,
    phase: i / 8,
    wind: 0.06 + wave(i, 8) * 0.06,
    face: i === 6 ? 'closed' : 'smirk',
  });
});

// ── Battle ───────────────────────────────────────────────────────────────────────────────────

const BOUNCE = 8;
const bounce = (i: number): number => wave(((i % BOUNCE) + BOUNCE) % BOUNCE, BOUNCE);

const battle = Array.from({ length: BOUNCE }, (_, i): ChibiPose => {
  // Rocking on the balls of her feet, down on the beat and springing back; the blades rise and
  // dip a frame apart, the head nods a frame behind, the hair and cloth lag (lifting as she drops,
  // settling as she rises).
  const b = bounce(i);
  const lag = b - bounce(i - 1);
  return pose(READY, {
    y: 8 + b * 2.5,
    lean: 25 + b * 2.5,
    head: bounce(i - 1) * 2.5,
    handF: [12, 4 + b * 1.2, 7],
    weapon: 62 + b * 4,
    handB: [6, 14 + bounce(i - 1) * 1.2, 9],
    weaponB: 292 - bounce(i - 1) * 5,
    wind: 0.2 + Math.max(0, lag) * 0.2,
    lift: lag * 0.5,
    sway: Math.sin((2 * Math.PI * (i - 1)) / BOUNCE) * 0.2,
    phase: i / BOUNCE,
    fx: { rune: 0.15 + b * 0.15, runeB: 0.15 + bounce(i - 1) * 0.15 },
  });
});

/** The battle loop's first frame: where every clip that hands back to the loop ends up. */
export const STANCE0 = battle[0] as ChibiPose;

/**
 * Back into the battle stance: k of the way from a pose to the first battle frame, then `over` on
 * top (pass `turn` for a pose that has spun round, and any effects: from k 0.5 they come from the
 * battle frame). The combo's recoveries and the skill and state clips that hand back to the
 * battle stance end with it, so both sabres are already where the loop holds them.
 */
export const settle = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(p, STANCE0, k), over);

/**
 * Out of the battle stance: k of the way from the first battle frame to a pose, then `over` on
 * top. Clips the battle loop hands over to start with it, so their first frame carries the blades
 * on from where the loop holds them. Keep k at 0.5 or more: the face and effects then come from
 * the pose. Give the pose's angles on the side the swing goes round, since the angles blend straight.
 */
export const fromReady = (p: ChibiPose, k: number, over: Partial<ChibiPose> = {}): ChibiPose => pose(mix(STANCE0, p, k), over);

// ── Move ─────────────────────────────────────────────────────────────────────────────────────

/** The stride: contact, down, passing, flight, then the same with the other leg. */
const STRIDE: { f: [number, number]; b: [number, number]; y: number }[] = [
  { f: [11, 0], b: [-9, -6], y: 2.6 },
  { f: [6, 0], b: [-7, -10], y: 4.2 },
  { f: [0, 0], b: [2, -8.5], y: 1.6 },
  { f: [-6, -1.5], b: [9, -4], y: -2 },
];

const move = Array.from({ length: 8 }, (_, i): ChibiPose => {
  const k = STRIDE[i % 4] as (typeof STRIDE)[number];
  const right = i < 4;
  const swing = Math.cos((2 * Math.PI * i) / 8);
  return {
    x: 3,
    y: k.y,
    lean: 28 + (i % 4 === 1 ? 2 : 0),
    twist: swing * 7,
    head: -12,
    look: -2,
    footF: right ? [k.f[0], k.f[1], 4] : [k.b[0], k.b[1], 4],
    footB: right ? [k.b[0], k.b[1], 3.8] : [k.f[0], k.f[1], 3.8],
    // Both sabres trail back from her hips, splayed out like wings; the arms barely pump.
    handF: [-6 - swing * 1.5, 15, 9],
    weapon: -112 + swing * 4,
    roll: 0,
    yaw: -34,
    handB: [-6 + swing * 1.5, 15, 9],
    weaponB: -112 - swing * 4,
    rollB: 0,
    yawB: -34,
    wind: 1,
    phase: i / 8,
    sway: Math.cos((2 * Math.PI * (i - 1.5)) / 8) * 0.3,
    fx: { speed: 0.8, dust: i % 4 === 0 ? 0.8 : 0, rune: 0.2, runeB: 0.2 },
  };
});

/** The stances' and the run's poses, by clip. */
export const CORE_MOVES = { idle, battle, move };

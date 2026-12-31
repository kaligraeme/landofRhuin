/**
 * The chibi painter: solves a pose, then paints a design's legs, torso, head, arms, hands, weapon,
 * off-hand item and outfit pieces far to near through the view's camera, outlines the figure in
 * ink and lays the pose's effects over it. Everything a hero looks like comes from its design;
 * everything it does comes from its poses.
 *
 * Depth order: each part sorts by its depth toward the viewer. The legs and the cloth that hangs
 * among them sort by their true depths; the torso always goes on after the legs (its hips cover
 * the tops of the thighs), and everything above it (arms, head, pauldrons, the weapon) is moved by
 * the same amount, so the upper body keeps its own order. An arm wholly on the far side keeps its
 * true depth, so it stays behind the cloth hanging on the near side; so do a cape, scarf tails,
 * long hair and an off-hand item on the far side (`PieceContext.upperZ`), so a far arm nearer the
 * viewer than they are stays in front of them.
 */
import { Canvas, INK, type Raster, type Vec } from '../paint.js';
import { CHIBI_CLIPS, type ChibiClip, type PerClip } from './clips.js';
import type { ChibiHero, ClipTiming, FrameBox } from './index.js';
import { type ChibiDesign, type DrawItem, type Held, OFFHAND_TAG, type PieceContext, WEAPON_TAG } from './design.js';
import { paintFx } from './fx.js';
import { hairItems, paintHead } from './head.js';
import { blaze, mainHeld } from './held.js';
import { dim, Part } from './raster.js';
import { add3, at3, camera, type ChibiPose, type ChibiView, len3, type Limb, lerp3, norm3, rotate, SIDE_LOOK, solveRig, sub3, type V3 } from './rig.js';

const FAR = -0.16;

/** Where something a hero holds runs in a painted frame, from its butt (or pommel) to its tip, in frame pixels. */
export interface HeldLine {
  butt: Vec;
  tip: Vec;
}

/** Anything shorter than this (pixels) is a fist, not a weapon. */
const WEAPON_LEAST = 8;
/** The lines of what is held in each frame painted, for as long as the frame itself is kept. */
const lines = new WeakMap<Raster, readonly HeldLine[]>();
/**
 * Where what a hero holds runs in a frame `paint` gave: their weapon, then what is in the off hand.
 * None of it for a weapon they have let go of, a shield on the forearm or bare fists. The game lays
 * light and fire along these (renderer.ts), so they come from the very rig the frame was painted from.
 */
export const heldLines = (frame: Raster): readonly HeldLine[] => lines.get(frame) ?? [];

/** Paints one frame of a chibi hero in a pose, seen from a view. */
export function paintChibi(d: ChibiDesign, pose: ChibiPose, view: ChibiView, box: FrameBox): Raster {
  const c = new Canvas(box.w, box.h);
  const rig = solveRig(d.build, pose, d.weapon.grip2, d.weapon.haft, d.offhand?.strap);
  const cam = camera(view, pose.turn ?? 0, box.ax, box.ay);
  const owner = new Int16Array(box.w * box.h);
  const ctx: PieceContext = {
    c,
    rig,
    cam,
    pose,
    build: d.build,
    owner,
    part: (tag = 0) => new Part(c, cam, { buf: owner, id: tag }),
    proj: cam.proj,
    depth: cam.depth,
    upper: 0,
    upperZ: (z) => z,
  };
  const { proj, depth } = ctx;
  const B = d.body;

  // ── Depth order ──
  const legZ = (leg: Limb): number => depth(leg.mid) * 0.7 + depth(leg.root) * 0.3;
  const zR = legZ(rig.legR);
  const zL = legZ(rig.legL);
  const chestC = at3(rig.chest, 0, 14, 0);
  const torsoTrue = depth(chestC);
  const torsoZ = Math.max(torsoTrue, Math.max(zR, zL) + 0.1);
  ctx.upper = torsoZ - torsoTrue;
  const up = ctx.upper;
  const farSide = (p: V3): boolean => depth(p) < torsoTrue - 2;
  ctx.upperZ = (z) => (z < torsoTrue - 2 ? z : z + up);

  const items: DrawItem[] = [];

  // Legs.
  for (const [leg, toe, z] of [[rig.legR, rig.toeR, zR], [rig.legL, rig.toeL, zL]] as const) {
    items.push({ z, draw: () => paintLeg(ctx, d, leg, toe, farSide(leg.mid)) });
  }

  // Torso.
  items.push({
    z: torsoZ,
    draw: () => {
      const part = ctx.part();
      part.blobs(rig.pelvis, B.hips, (h) => {
        const m = B.torso(h, 'hips');
        return m ? { m } : null;
      });
      part.blobs(rig.chest, B.chest, (h) => {
        const m = B.torso(h, 'chest');
        return m ? { m } : null;
      });
      part.commit();
    },
  });

  // Head (with the collar and the neck, in one depth-tested part).
  // Side on, the head turns a little further toward the viewer, but not while he spins (it would
  // turn ahead of the body): the cheat fades out as the body turns away from its side-on yaw.
  let headFr = rig.head;
  const turn = Math.abs(((((pose.turn ?? 0) + 180) % 360) + 360) % 360 - 180);
  if (view === 'side') headFr = rotate(headFr, 0, 0, SIDE_LOOK * Math.max(0, 1 - turn / 45));
  // Reproject the head at native pixel resolution. Keep depth in rig units so locks, gear
  // and facial features still occlude each other, and keep the neck anchored to the body.
  const zoom = d.head.scale ?? 1;
  const [hx, hy] = cam.vec(add3(headFr.o, headFr.u, -3));
  const close = camera(view, pose.turn ?? 0, box.ax + hx * (1 - zoom), box.ay + hy * (1 - zoom), zoom);
  const headCtx: PieceContext = {
    ...ctx, cam: close, proj: close.proj,
    part: (tag = 0) => new Part(c, close, { buf: owner, id: tag }),
  };
  const headZ = torsoZ + 1;
  items.push({
    z: headZ,
    draw: () =>
      paintHead(headCtx, d.head, headFr, d.headPieces, (part) => {
        const a = rig.neck;
        const b = add3(rig.neck, rig.chest.u, d.build.neck + 2);
        part.capsule(proj(a), proj(b), B.neck.r, B.neck.r, B.neck.mat, -0.25, depth(a), depth(b), 5);
      }),
  });
  // Long hair (and a beard's tresses) hang from the head but sort with the body: behind the back,
  // or over it. Hair under gear worn over the head (the head pieces' `covers`) is left out.
  for (const it of hairItems(ctx, d.head, B, headFr, d.headPieces)) items.push(it);

  // Arms and hands. A hand on the weapon (or on the off-hand item) goes over its grip.
  const w = rig.weapon;
  const wZ = depth(add3(w.o, w.u, d.weapon.reach[1] * 0.3)) + up;
  const off = d.offhand;
  const wB = rig.offhand;
  let bZ = off ? ctx.upperZ(depth(add3(wB.o, wB.u, off.reach[1] * 0.3))) : 0;
  // An off-hand item slung on the back is not in the hand; one strapped to the forearm sorts with the arm (below).
  const strapped = !!off?.strap && !pose.dropB && !pose.slingB;
  const inHand = !!off && !pose.dropB && !pose.slingB && !off.strap;
  for (const [arm, side] of [[rig.armR, 1], [rig.armL, -1]] as const) {
    const far = farSide(arm.mid) && farSide(arm.end);
    // An arm on the far side sorts by its true depth, so a coat flap hanging nearer the viewer stays in front of it.
    const zArm = depth(lerp3(arm.mid, arm.end, 0.4)) * 0.6 + depth(arm.root) * 0.4 + (far ? 0 : up);
    items.push({ z: zArm, draw: () => paintArm(ctx, d, arm, far) });
    const holds = side === 1 ? !pose.drop : rig.twoHanded;
    let zHand = holds && farSide(arm.end) === farSide(add3(w.o, w.u, 12)) ? Math.max(zArm, wZ) + 0.05 : zArm + 0.05;
    if (side === -1 && inHand && farSide(arm.end) === farSide(add3(wB.o, wB.u, 6))) zHand = Math.max(zHand, bZ + 0.05);
    // A shield on the forearm hides the arm and hand behind it while its face is toward the viewer; seen from behind, they lie over it.
    if (side === -1 && strapped) bZ = cam.facing(wB.n) > 0 ? Math.max(zArm, zHand) + 0.1 : Math.min(zArm, zHand) - 0.1;
    items.push({ z: zHand, draw: () => paintHand(ctx, d, arm, far) });
  }
  const heldB: Held = { grip: wB, blaze: blaze(ctx, true), tag: OFFHAND_TAG };
  if (off) {
    items.push({
      z: bZ,
      draw: () => {
        const part = ctx.part(OFFHAND_TAG);
        off.paint(ctx, part, heldB);
        part.commit();
      },
    });
    // Parts of it sorted on their own (a bow's string and arrow).
    if (off.items) for (const it of off.items(ctx, heldB)) items.push(it);
  }
  items.push({
    z: wZ,
    draw: () => {
      const part = ctx.part(WEAPON_TAG);
      d.weapon.paint(ctx, part);
      part.commit();
    },
  });
  if (d.weapon.items) for (const it of d.weapon.items(ctx, mainHeld(ctx))) items.push(it);

  for (const piece of d.outfit) for (const it of piece(ctx)) items.push(it);

  // A beard's tresses sort against what the hands hold where they cross it on screen (a staff held
  // across the chest passes behind a beard lying on it; one held out in front passes over it).
  const held: Crossing[] = [];
  if (!pose.drop) held.push({ z: wZ, a: add3(w.o, w.u, Math.min(0, d.weapon.reach[0], d.weapon.haft?.[0] ?? 0)), b: add3(w.o, w.u, d.weapon.reach[1]) });
  if (off && inHand) held.push({ z: bZ, a: add3(wB.o, wB.u, Math.min(0, off.reach[0])), b: add3(wB.o, wB.u, off.reach[1]) });
  if (held.length) for (const it of items) if (it.cross) it.z = crossZ(ctx, it.cross, it.z, held);

  items.sort((a, b) => a.z - b.z);
  for (const it of items) it.draw();
  c.outline(INK);
  closePinholes(c);
  paintFx(ctx, d, pose.fx ?? {}, torsoTrue + up - 3);
  const frame = c.flatten();
  lines.set(frame, held.filter((h) => len3(sub3(h.b, h.a)) >= WEAPON_LEAST).map((h) => ({ butt: proj(h.a), tip: proj(h.b) })));
  return frame;
}

/** A held item as a line from `a` to `b` (hero space), and the depth it is sorted at. */
interface Crossing {
  z: number;
  a: V3;
  b: V3;
}

/** The closest points of two screen segments: how far along each (0 to 1) and how far apart. */
function closest2(a: Vec, b: Vec, p: Vec, q: Vec): { s: number; t: number; d: number } {
  const ab: Vec = [b[0] - a[0], b[1] - a[1]];
  const pq: Vec = [q[0] - p[0], q[1] - p[1]];
  const den = ab[0] * pq[1] - ab[1] * pq[0];
  if (Math.abs(den) > 1e-9) {
    // Where the lines cross, if that is on both segments.
    const s = ((p[0] - a[0]) * pq[1] - (p[1] - a[1]) * pq[0]) / den;
    const t = ((p[0] - a[0]) * ab[1] - (p[1] - a[1]) * ab[0]) / den;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) return { s, t, d: 0 };
  }
  // Otherwise the nearest of an end of one to the other.
  const onSeg = (o: Vec, d: Vec, x: Vec): number => Math.max(0, Math.min(1, ((x[0] - o[0]) * d[0] + (x[1] - o[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1] || 1)));
  const dist = (o: Vec, d: Vec, k: number, x: Vec): number => Math.hypot(o[0] + d[0] * k - x[0], o[1] + d[1] * k - x[1]);
  const options = [
    { s: 0, t: onSeg(p, pq, a) },
    { s: 1, t: onSeg(p, pq, b) },
    { s: onSeg(a, ab, p), t: 0 },
    { s: onSeg(a, ab, q), t: 1 },
  ].map((o) => ({ ...o, d: dist(a, ab, o.s, [p[0] + pq[0] * o.t, p[1] + pq[1] * o.t]) }));
  return options.reduce((m, o) => (o.d < m.d ? o : m));
}

/**
 * The depth to sort a hanging strand at against held items (see DrawItem.cross): where it
 * crosses one on screen (within its half-width and a pixel), just in front of the item if the
 * strand is nearer the viewer there, just behind it if not; its own depth where it crosses none.
 */
function crossZ(ctx: PieceContext, strand: { pts: readonly V3[]; w: number }, z: number, held: readonly Crossing[]): number {
  const { proj, depth } = ctx;
  let out = z;
  for (const h of held) {
    const A = proj(h.a);
    const B = proj(h.b);
    let best: { d: number; nearer: boolean } | null = null;
    for (let i = 0; i + 1 < strand.pts.length; i++) {
      const p = strand.pts[i] as V3;
      const q = strand.pts[i + 1] as V3;
      const c = closest2(A, B, proj(p), proj(q));
      if (c.d > strand.w + 1 || (best && c.d >= best.d)) continue;
      best = { d: c.d, nearer: depth(lerp3(p, q, c.t)) > depth(lerp3(h.a, h.b, c.s)) };
    }
    if (best) out = best.nearer ? Math.max(out, h.z + 0.02) : Math.min(out, h.z - 0.02);
  }
  return out;
}

/** Fills one-pixel pinholes and notches left between outlined parts with ink, so the silhouette stays clean. */
function closePinholes(c: Canvas): void {
  // Only within the figure's bounds.
  let x0 = c.w;
  let y0 = c.h;
  let x1 = -1;
  let y1 = -1;
  const all = c.painted();
  for (let y = all.y0; y <= all.y1; y++) {
    for (let x = all.x0; x <= all.x1; x++) {
      if ((c.data[(y * c.w + x) * 4 + 3] as number) === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  x0 = Math.max(1, x0);
  y0 = Math.max(1, y0);
  x1 = Math.min(c.w - 2, x1);
  y1 = Math.min(c.h - 2, y1);
  // Two notch passes can leave a single hole between converging edges. On the last
  // pass only fill fully enclosed pixels so the ink stops at open gaps between limbs.
  for (const minNeighbours of [3, 3, 4]) {
    const fill: number[] = [];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (c.opaque(x, y)) continue;
        const n = (c.opaque(x - 1, y) ? 1 : 0) + (c.opaque(x + 1, y) ? 1 : 0) + (c.opaque(x, y - 1) ? 1 : 0) + (c.opaque(x, y + 1) ? 1 : 0);
        if (n >= minNeighbours) fill.push(x, y);
      }
    }
    if (!fill.length) return;
    for (let i = 0; i < fill.length; i += 2) c.setPx(fill[i] as number, fill[i + 1] as number, INK);
  }
}

function paintLeg(ctx: PieceContext, d: ChibiDesign, leg: Limb, toe: V3, far: boolean): void {
  const { proj, depth } = ctx;
  const B = d.body;
  const bias = far ? FAR : 0;
  const part = ctx.part();
  const k = (m: typeof B.thigh.mat) => (far ? dim(m, -0.12) : m);
  const hip = leg.root;
  const knee = leg.mid;
  const ankle = leg.end;
  part.capsule(proj(hip), proj(knee), B.thigh.r0, B.thigh.r1, k(B.thigh.mat), bias, depth(hip), depth(knee), 1);
  part.capsule(proj(knee), proj(ankle), B.shin.r0, B.shin.r1, k(B.shin.mat), bias, depth(knee), depth(ankle), 2);
  // The boot: the lower shin and a big foot.
  const bt = B.boot;
  const top = lerp3(ankle, knee, bt.top);
  part.capsule(proj(top), proj(ankle), bt.r * 1.04, bt.r * 1.17, k(bt.mat), bias, depth(top), depth(ankle), 3);
  const down: V3 = [0, -1, 0];
  const sole = (p: V3): V3 => add3(p, down, ctx.build.ankle - 3.3);
  const heel = sole(add3(ankle, toe, -bt.heel));
  const tip = sole(add3(ankle, toe, bt.toe + 1.2));
  // The sole, a dark band under the foot.
  const [fh, ft] = bt.foot ?? [3, 2.9];
  part.capsule(proj(add3(heel, down, 1)), proj(add3(tip, down, 0.9)), fh - 0.3, ft - 0.3, k(bt.sole), bias - 0.3, depth(heel) - 0.2, depth(tip) - 0.2, 4);
  part.capsule(proj(heel), proj(tip), fh, ft, k(bt.mat), bias, depth(heel) + 0.3, depth(tip) + 0.3, 3);
  if (bt.cap) {
    const capA = add3(lerp3(heel, tip, 0.62), [0, 0.6, 0]);
    part.capsule(proj(capA), proj(add3(tip, [0, 0.3, 0])), 2.6, 2.5, k(bt.cap), bias + 0.1, depth(capA) + 0.6, depth(tip) + 0.8, 6);
  }
  // A knee cop, a little forward of the joint.
  if (B.knee) {
    const fwd = norm3(sub3(lerp3(knee, ankle, 0.5), lerp3(hip, knee, 0.5)));
    const kc = add3(add3(knee, [toe[0], 0, toe[2]], 1.4), fwd, -0.4);
    const p = proj(kc);
    part.ellipse(p[0], p[1], B.knee.r, B.knee.r * 0.95, k(B.knee.mat), bias + 0.05, depth(kc) + 1.5, 7);
  }
  part.commit();
}

function paintArm(ctx: PieceContext, d: ChibiDesign, arm: Limb, far: boolean): void {
  const { proj, depth } = ctx;
  const B = d.body;
  const bias = far ? FAR : 0;
  const k = (m: typeof B.thigh.mat) => (far ? dim(m, -0.12) : m);
  const part = ctx.part();
  part.capsule(proj(arm.root), proj(arm.mid), B.upperArm.r0, B.upperArm.r1, k(B.upperArm.mat), bias, depth(arm.root), depth(arm.mid), 1);
  part.capsule(proj(arm.mid), proj(arm.end), B.foreArm.r0, B.foreArm.r1, k(B.foreArm.mat), bias, depth(arm.mid), depth(arm.end), 2);
  if (B.cuff) {
    const a = lerp3(arm.mid, arm.end, B.cuff.at);
    const b = lerp3(arm.mid, arm.end, Math.min(0.98, B.cuff.at + 0.42));
    if (B.cuff.rim) {
      // A pale rim round the cuff's wide end, then the cuff a little slimmer beyond it: side on a
      // rimmed flare, end on a pale ring round the steel.
      const e = lerp3(a, b, 0.2);
      part.capsule(proj(a), proj(e), B.cuff.r, B.cuff.r * 0.97, k(B.cuff.rim), bias + 0.05, depth(a) + 0.8, depth(e) + 0.8, 4);
      part.capsule(proj(e), proj(b), B.cuff.r * 0.8, B.cuff.r * 0.74, k(B.cuff.mat), bias + 0.05, depth(e) + 0.8, depth(b) + 0.8, 3);
    } else {
      part.capsule(proj(a), proj(b), B.cuff.r, B.cuff.r * 0.85, k(B.cuff.mat), bias + 0.05, depth(a) + 0.8, depth(b) + 0.8, 3);
    }
  }
  part.commit();
}

function paintHand(ctx: PieceContext, d: ChibiDesign, arm: Limb, far: boolean): void {
  const B = d.body;
  const p = ctx.proj(arm.end);
  const part = ctx.part();
  const m = far ? dim(B.hand.mat, -0.12) : B.hand.mat;
  part.ellipse(p[0], p[1], B.hand.r * 1.18, B.hand.r * 1.1, m, far ? FAR : 0.05, ctx.depth(arm.end), 1);
  // Knuckle plates catch the light.
  const kn: Vec = [p[0] - 1, p[1] - B.hand.r * 0.45];
  const km = B.hand.knuckle ? (far ? dim(B.hand.knuckle, -0.12) : B.hand.knuckle) : m;
  for (const dx of [-1, 0, 1]) part.plot(kn[0] + dx, kn[1], km, dx ? 0.45 : 0.9, ctx.depth(arm.end) + 3, 1, true);
  part.commit();
}

/**
 * A chibi hero from a design, its poses clip by clip, its timing, its frames, its scale (tiles per
 * pixel) and how tall it stands (frame pixels, hair to soles). Every clip must have as many poses
 * as its timing has frames.
 */
export function chibiHero(d: ChibiDesign, clips: PerClip<readonly ChibiPose[]>, timing: PerClip<ClipTiming>, frame: Record<ChibiView, FrameBox>, scale: number, height: number): ChibiHero {
  for (const [clip, t] of Object.entries(timing) as [ChibiClip, ClipTiming][]) {
    const n = clips[clip]?.length ?? 0;
    if (n !== t.frames) throw new Error(`${d.id}: ${clip} has ${n} poses for ${t.frames} frames`);
  }
  return {
    id: d.id,
    frame,
    scale,
    height,
    clips: CHIBI_CLIPS.filter((clip) => timing[clip]),
    timing,
    design: d,
    poses: clips,
    paint: (clip, i, view) => {
      const poses = clips[clip];
      if (!poses?.length) throw new Error(`${d.id} has no clip ${clip}`);
      return paintChibi(d, poses[Math.max(0, Math.min(i, poses.length - 1))] as ChibiPose, view, frame[view]);
    },
  };
}

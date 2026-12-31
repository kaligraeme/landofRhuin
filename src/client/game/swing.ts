/**
 * Which way a hero's painted blow goes round on screen, and how long after the word of it it falls,
 * so that the sweep the game draws in the world turns with the blade instead of against it, and
 * starts with it. Both are worked out from the clip itself (its poses, the turn of the body, the arcs
 * its painter is told of), so they stay right when it is redrawn.
 */
import { faceCamera } from '../art/heroes/chibi/fx.js';
import type { ChibiClip, ChibiHero, ChibiView } from '../art/heroes/chibi/index.js';
import { camera, clamp, lerp, rad, weaponAxes, type ChibiPose, type V3 } from '../art/heroes/chibi/rig.js';
import { hurry, WINDUP_FRAME } from './chibiState.js';

/** Turning this far (degrees) in the frames that strike makes it a spin. */
const SPIN = 180;
/** A blade that comes this far round (degrees) from one frame to the next is swung. */
const SWUNG = 60;
/** A cut whose blade never points further up or down than this (its sine) is a level one. */
const LEVEL = 0.5;
/** Degrees of a cut between two looks at where the blade points. */
const STEP = 4;
/** Seconds the world's sweep sets off ahead of the painted blow: it is out by the time that shows. */
const AHEAD = 0.01;

/** Which way a blade points: its angles in the pose, and the turn of the body that holds it. */
interface Aim {
  weapon: number;
  roll: number;
  yaw: number;
  turn: number;
}
/** A blade swung from one aim to another. */
interface Cut {
  from: Aim;
  to: Aim;
}

const held = (p: ChibiPose): Aim => ({ weapon: p.weapon, roll: p.roll ?? 0, yaw: p.yaw ?? 0, turn: p.turn ?? 0 });
/** The same for the off hand, whose angles are mirrored in a pose. */
const heldB = (p: ChibiPose): Aim => ({ weapon: p.weaponB ?? 160, roll: -(p.rollB ?? 0), yaw: -(p.yawB ?? 0), turn: p.turn ?? 0 });

/** How the blades go from pose `a` to pose `b`: the weapon, and a second blade in the off hand (a shield strikes no sweeps). */
function cuts(hero: ChibiHero, a: ChibiPose, b: ChibiPose): Cut[] {
  const { offhand } = hero.design;
  return [{ from: held(a), to: held(b) }, ...(offhand && !offhand.strap ? [{ from: heldB(a), to: heldB(b) }] : [])];
}

/** Where the blade points all along a cut, as seen by someone who turns with the body as it ends. */
function along({ from, to }: Cut): V3[] {
  const n = Math.max(2, Math.ceil(Math.max(...(['weapon', 'roll', 'yaw', 'turn'] as const).map((k) => Math.abs(to[k] - from[k]))) / STEP));
  return Array.from({ length: n + 1 }, (_, i) => {
    const at = (k: keyof Aim): number => lerp(from[k], to[k], i / n);
    const [f, u, r] = weaponAxes(at('weapon'), at('roll'), at('yaw')).u;
    const a = rad(at('turn') - to.turn);
    return [f * Math.cos(a) - r * Math.sin(a), u, f * Math.sin(a) + r * Math.cos(a)];
  });
}

/** How far round (degrees) a blade comes in a cut. */
function swung(cut: Cut): number {
  const dirs = along(cut);
  let round = 0;
  for (let i = 1; i < dirs.length; i++) {
    const a = dirs[i - 1] as V3;
    const b = dirs[i] as V3;
    round += Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  }
  return (round * 180) / Math.PI;
}

/** The frame of a clip on which the blade is swung: its first after the wind-up, or a later one where something else (a kick) strikes first. */
export function swingFrame(hero: ChibiHero, clip: ChibiClip): number {
  const poses = hero.poses[clip] ?? [];
  const first = hero.timing[clip]?.windup ?? 1;
  for (let i = Math.max(1, first); i < poses.length; i++) if (cuts(hero, poses[i - 1] as ChibiPose, poses[i] as ChibiPose).some((c) => swung(c) >= SWUNG)) return i;
  return first;
}

/** The frame of a clip on which a thrust is driven home: its first after the wind-up, or where a blade brought down from overhead comes to lie along its lane. */
function thrustFrame(hero: ChibiHero, clip: ChibiClip): number {
  const first = hero.timing[clip]?.windup ?? 1;
  const down = (hero.poses[clip] ?? []).findIndex((p, i) => i >= first && weaponAxes(p.weapon, p.roll ?? 0, p.yaw ?? 0).u[1] < LEVEL);
  return down < 0 ? first : down;
}

/**
 * Seconds from the word that a blow goes off to the moment it is painted: at once out of a wind-up
 * the server has timed (`windup`, seconds), else once the clip's own has shown. A sweep ('arc')
 * waits for the blade to come round, where a clip strikes with something else before it, and a
 * 'thrust' for one that is brought down to come down. A swing hurried along (`every` seconds to the
 * next, see actFrame) falls so much sooner.
 */
export function blowDelay(hero: ChibiHero, clip: ChibiClip, windup: number, blow?: 'arc' | 'thrust', every?: number): number {
  const t = hero.timing[clip];
  if (!t) return 0;
  const cocked = windup > 0 ? 0 : t.windup * WINDUP_FRAME;
  const falls = blow === 'arc' ? swingFrame(hero, clip) : blow === 'thrust' ? thrustFrame(hero, clip) : t.windup;
  const later = ((falls - t.windup) * t.seconds) / Math.max(1, t.frames - t.windup);
  return Math.max(0, (cocked + later) / hurry((windup > 0 ? windup : t.windup * WINDUP_FRAME) + t.seconds, every) - AHEAD);
}

const known = new WeakMap<ChibiHero, Map<string, 1 | -1>>();

/**
 * 1 if the blow of `clip` goes round clockwise on screen as seen in `view`, -1 if anticlockwise: the
 * way its painted arc goes. A figure mirrored to face left (`flip`) goes the other way.
 */
export function swingTurn(hero: ChibiHero, clip: ChibiClip, view: ChibiView, flip = false): 1 | -1 {
  let turns = known.get(hero);
  if (!turns) known.set(hero, (turns = new Map()));
  const key = `${clip} ${view}`;
  let turn = turns.get(key);
  if (turn === undefined) turns.set(key, (turn = workOut(hero, clip, view)));
  return flip ? (turn === 1 ? -1 : 1) : turn;
}

function workOut(hero: ChibiHero, clip: ChibiClip, view: ChibiView): 1 | -1 {
  const poses = hero.poses[clip];
  if (!poses) return 1;
  const strike = Math.min(swingFrame(hero, clip), poses.length - 1);
  const cocked = Math.max(0, strike - 1);
  // A spin goes the way the body turns, seen from any side.
  let round = 0;
  for (let i = cocked + 1; i < poses.length; i++) {
    const step = ((poses[i] as ChibiPose).turn ?? 0) - ((poses[i - 1] as ChibiPose).turn ?? 0);
    round += step - Math.round(step / 360) * 360;
  }
  if (Math.abs(round) >= SPIN) return round > 0 ? 1 : -1;
  // An arc goes the way its painter is told, where it is.
  const pose = poses[strike] as ChibiPose;
  const { way, ring, smear, smearB } = pose.fx ?? {};
  const told = way?.[view];
  if (told) return told;
  if (ring) return ring.to >= ring.from ? 1 : -1;
  // Else as the blade comes round: from where its arc begins, or from where it was drawn back to.
  const painted: Cut[] = [];
  if (smear) painted.push(swept(smear, held(pose), 1));
  if (smearB) painted.push(swept(smearB, heldB(pose), -1));
  const ways = painted.length ? painted.map((c) => wayRound(c, view, false)) : cuts(hero, poses[cocked] as ChibiPose, pose).map((c) => wayRound(c, view, true));
  // With a blade in each hand, the one that goes further round shows the way.
  return ways.reduce((far, w) => (Math.abs(w) > Math.abs(far) ? w : far)) >= 0 ? 1 : -1;
}

/** The cut an engine's arc (`fx.smear`) shows: from the angles it is given (`side` -1: an off hand's, mirrored) to where the blade is. */
const swept = (s: { from: number; roll?: number; yaw?: number }, to: Aim, side: 1 | -1): Cut => ({ from: { weapon: s.from, roll: s.roll === undefined ? to.roll : s.roll * side, yaw: s.yaw === undefined ? to.yaw : s.yaw * side, turn: to.turn }, to });

/**
 * How far round on screen (radians, + clockwise) the arc of a cut goes as seen in `view`, the path of
 * the blade's point added up. A level one lies round the hero as a ring does, and goes round alike
 * seen from any side (`ringed` tells whether this may be one); any other is opened up toward the
 * viewer as the painter opens it (faceCamera).
 */
function wayRound(cut: Cut, view: ChibiView, ringed: boolean): number {
  const cam = camera(view, cut.to.turn, 0, 0);
  const dirs = along(cut);
  const level = ringed && dirs.every((d) => Math.abs(d[1]) < LEVEL);
  const seen = level ? dirs.map((d) => [d[0], d[2]] as const) : faceCamera({ cam }, dirs).map((d) => cam.vec(d));
  let round = 0;
  for (let i = 1; i < seen.length; i++) {
    const [ax, ay] = seen[i - 1] as readonly [number, number];
    const [bx, by] = seen[i] as readonly [number, number];
    round += Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  }
  return round;
}

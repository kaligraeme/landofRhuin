/**
 * Which way a hero's painted blow goes round on screen, so that the sweep the game draws in the
 * world turns with the blade instead of against it. Worked out from the poses themselves, so it
 * stays right when a clip is redrawn.
 */
import type { ChibiClip, ChibiHero, ChibiView } from '../art/heroes/chibi/index.js';
import { camera, solveRig, type ChibiPose } from '../art/heroes/chibi/rig.js';

/** The way each view looks on screen: right for the side view, down toward the viewer, up away from them. */
const AHEAD: Record<ChibiView, readonly [number, number]> = { side: [1, 0], front: [0, 1], back: [0, -1] };
/** Turning this far (degrees) in the frames that strike makes it a spin. */
const SPIN = 180;

const known = new WeakMap<ChibiHero, Map<string, 1 | -1>>();

/**
 * 1 if the blow of `clip` goes round clockwise on screen as seen in `view`, -1 if anticlockwise. A
 * spin goes the way the body turns; a cut from the side its weapon was drawn back to, past the
 * front, to the side it ends on. A figure mirrored to face left (`flip`) goes the other way.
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
  const t = hero.timing[clip];
  if (!poses || !t) return 1;
  const cocked = Math.max(0, t.windup - 1);
  let round = 0;
  for (let i = cocked + 1; i < poses.length; i++) {
    const step = ((poses[i] as ChibiPose).turn ?? 0) - ((poses[i - 1] as ChibiPose).turn ?? 0);
    round += step - Math.round(step / 360) * 360;
  }
  if (Math.abs(round) >= SPIN) return round > 0 ? 1 : -1;
  const { design } = hero;
  const [ax, ay] = AHEAD[view];
  /** How far to the hero's side each blade's tip is on screen, clockwise of straight ahead (a shield strikes no sweeps). */
  const sides = (i: number): number[] => {
    const pose = poses[Math.min(i, poses.length - 1)] as ChibiPose;
    const rig = solveRig(design.build, pose, design.weapon.grip2, design.weapon.haft, design.offhand?.strap);
    const cam = camera(view, pose.turn ?? 0, 0, 0);
    const tip = ({ o, u }: typeof rig.weapon, reach: number): number => {
      const [x, y] = cam.proj([o[0] + u[0] * reach, o[1] + u[1] * reach, o[2] + u[2] * reach]);
      return ax * y - ay * x;
    };
    const blades = [tip(rig.weapon, design.weapon.reach[1])];
    if (design.offhand && !design.offhand.strap) blades.push(tip(rig.offhand, design.offhand.reach[1]));
    return blades;
  };
  // With a blade in each hand, the one that crosses further shows the way.
  const from = sides(cocked);
  const across = sides(t.windup + 1).map((to, i) => to - (from[i] as number));
  return across.reduce((far, d) => (Math.abs(d) > Math.abs(far) ? d : far)) >= 0 ? 1 : -1;
}

/**
 * The Firebeast as a chibi hero: its design (design.ts) and moves (moves-core.ts, moves-skills.ts,
 * moves-states.ts) put together with its clip timing, frame boxes and scale. It is the form the
 * Flame Warden takes for his ultimate, not a hero of its own: the game draws it under the sprite
 * id `hero-firebeast` while the form lasts. Registered in ../index.ts.
 */
import type { ChibiClip, ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import type { ChibiPose, FxContext } from '../rig.js';
import { FIRE_HOT, FIREBEAST, FLAME_TONES } from './design.js';
import { burn } from './fire.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * Its clip timing (frame counts match its moves files). The strikes suit the claw chain's 0.45 s
 * between hits: each is over (or into its last frames of recovery) by then. `ult` plays once as
 * the form begins (it emerges from the fire) and `cast` once as it ends (it collapses into it);
 * the game plays them in its own time (game/chibiState.ts `formShow`: half of the form's emerge,
 * 0.4 s, and FORM_COLLAPSE, 0.45 s), which their `seconds` match.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.4, windup: 0 },
  battle: { frames: 8, seconds: 0.8, windup: 0 },
  move: { frames: 8, seconds: 0.6, windup: 0 },
  atk1: { frames: 7, seconds: 0.36, windup: 1 },
  atk2: { frames: 7, seconds: 0.36, windup: 1 },
  atk3: { frames: 9, seconds: 0.4, windup: 2 },
  special: { frames: 6, seconds: 0.7, windup: 1 },
  q: { frames: 8, seconds: 0.5, windup: 1 },
  e: { frames: 8, seconds: 0.6, windup: 2 },
  r: { frames: 8, seconds: 0.8, windup: 1 },
  ult: { frames: 7, seconds: 0.4, windup: 0 },
  cast: { frames: 8, seconds: 0.45, windup: 0 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.4, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.4, windup: 0 },
};

/** Its fire's glow and the embers rising off it (fire.ts `burn`), over every frame, under whatever else the pose paints. */
const GLOW = burn(FIRE_HOT, FIREBEAST.aura.core, [FIREBEAST.aura.hot, FIREBEAST.aura.edge], FLAME_TONES);

function lit(poses: readonly ChibiPose[]): ChibiPose[] {
  return poses.map((p) => {
    const own = p.fx?.extra;
    const extra = own
      ? (x: FxContext): void => {
          GLOW(x);
          own(x);
        }
      : GLOW;
    return { ...p, fx: { ...p.fx, extra } };
  });
}

const MOVES: PerClip<readonly ChibiPose[]> = { ...CORE_MOVES, ...SKILL_MOVES, ...STATE_MOVES };
const POSES = {} as PerClip<readonly ChibiPose[]>;
for (const [clip, poses] of Object.entries(MOVES) as [ChibiClip, readonly ChibiPose[]][]) POSES[clip] = lit(poses);

/**
 * Frames, each fitted round everything any of its clips paints with at least five pixels to spare
 * (spare room costs little: see Canvas, which goes over what is painted alone): side on there is
 * room ahead of it for the gashes its claws tear (about 135 px) and the gout of fire from its jaws
 * and behind for its tail; toward and away from the viewer, room either side for those gashes swept
 * round its body and below for where they rake down past its feet; all are tall enough for the column
 * of fire it emerges from and collapses into (as tall in tiles as the one the Warden's `ult` ends on,
 * about 3.6 tiles side on and toward the viewer, 3.2 away). It stands about 113 px tall to the tips
 * of its mane: 2.56 tiles in game, a head taller than the heroes.
 */
export const FIREBEAST_HERO: ChibiHero = chibiHero(
  FIREBEAST,
  POSES,
  TIMING,
  {
    side: { w: 226, h: 244, ax: 82, ay: 162 },
    front: { w: 250, h: 276, ax: 124, ay: 165 },
    back: { w: 250, h: 252, ax: 124, ay: 160 },
  },
  2.56 / 113,
  113,
);

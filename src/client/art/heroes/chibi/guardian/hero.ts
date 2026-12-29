/**
 * The Guardian as a chibi hero: her design (design.ts) and moves (moves-core.ts, moves-combo.ts,
 * moves-skills.ts, moves-states.ts) put together with her clip timing, frame boxes and scale.
 * Registered in ../index.ts.
 */
import type { ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import { GUARDIAN } from './design.js';
import { COMBO_MOVES } from './moves-combo.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * Her clip timing (frame counts match her moves files). The combo's five hits: `atk1` Oath Slash,
 * `atk2` Rising Edge, `atk3` Shield Bash, `atk4` Halo Sweep, `atk5` Dawnfall; with its wind-up none
 * takes more than 0.56 s, so each is over well before the next swing (1.05 s). Her weapon skills:
 * `special` Aegis, `q` Flash, `e` Mend, `r` Shield's Up!, `ult` Luminaire; `cast` her role skills
 * and the Elixir.
 * Aegis holds the shield up for the two seconds it lasts. Shield's Up! braces for the server's
 * three seconds: its nine frames after the wind-up take 3.8 s, so the burst (the ninth frame)
 * shows from 3.0 s, when the server's lands. Luminaire's three wind-up frames stretch over the
 * server's 0.6 s wind-up, so the light bursts out as the blow lands.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.7, windup: 0 },
  battle: { frames: 8, seconds: 0.9, windup: 0 },
  move: { frames: 8, seconds: 0.6, windup: 0 },
  atk1: { frames: 7, seconds: 0.38, windup: 1 },
  atk2: { frames: 7, seconds: 0.38, windup: 1 },
  atk3: { frames: 7, seconds: 0.4, windup: 1 },
  atk4: { frames: 8, seconds: 0.46, windup: 1 },
  atk5: { frames: 9, seconds: 0.44, windup: 2 },
  special: { frames: 6, seconds: 1.9, windup: 1 },
  q: { frames: 8, seconds: 0.45, windup: 1 },
  e: { frames: 10, seconds: 1, windup: 1 },
  r: { frames: 10, seconds: 3.8, windup: 1 },
  ult: { frames: 14, seconds: 1.3, windup: 3 },
  cast: { frames: 8, seconds: 0.7, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: she stands near the middle in every view, with room for the biggest of her light: Halo
 * Sweep's halo right round her (128 px to either side), Dawnfall's moon falling from 180 px above
 * the floor, the waves of the shield's bash ahead of her, the streaks and afterimages of her dash
 * behind, and Luminaire's rays and its flood over the floor, the widest (135 px to either side) and
 * the lowest (80 px below the ground point). The game crops every frame to what is painted, so the
 * spare room costs nothing there. She stands about 84 px tall, just over two tiles.
 */
export const GUARDIAN_HERO: ChibiHero = chibiHero(
  GUARDIAN,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 284, h: 272, ax: 142, ay: 186 },
    front: { w: 280, h: 276, ax: 140, ay: 190 },
    back: { w: 280, h: 276, ax: 140, ay: 190 },
  },
  2.05 / 84,
  84,
);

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
 * `special` Flash, `q` Dawnbreak, `e` Dawnglide, `r` Shield's Up!, `ult` Luminaire; `cast` her role
 * skills and the Elixir.
 * All but Luminaire go off at once, so theirs are wind-ups of a frame or two (0.06 s each) before
 * the light bursts out. Dawnglide lasts about as long as the glide it draws. Shield's Up! only
 * raises the guard: the game draws the dome that stays for the rest of its five seconds. Luminaire's
 * three wind-up frames stretch over the server's 0.6 s wind-up, so the light bursts out as the blow
 * lands.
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
  special: { frames: 10, seconds: 0.6, windup: 2 },
  q: { frames: 10, seconds: 0.62, windup: 2 },
  e: { frames: 9, seconds: 0.45, windup: 1 },
  r: { frames: 10, seconds: 0.7, windup: 1 },
  ult: { frames: 14, seconds: 1.3, windup: 3 },
  cast: { frames: 8, seconds: 0.7, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: she stands near the middle in every view, with room for the biggest of her light:
 * Dawnbreak's ring over the floor all round her and the ribbons of Dawnglide behind (170 px to
 * either side), Flash's rays and its halo, the tallest (200 px above the floor), and the lowest,
 * Luminaire's rays (80 px below the ground point) and, toward the viewer, the wave a Shield Bash
 * throws down the screen (98 px). The game crops every frame to what is painted, so the spare room
 * costs nothing there. She stands about 84 px tall, just over two tiles.
 */
export const GUARDIAN_HERO: ChibiHero = chibiHero(
  GUARDIAN,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 344, h: 290, ax: 172, ay: 206 },
    front: { w: 344, h: 308, ax: 172, ay: 206 },
    back: { w: 344, h: 290, ax: 172, ay: 206 },
  },
  2.05 / 84,
  84,
);

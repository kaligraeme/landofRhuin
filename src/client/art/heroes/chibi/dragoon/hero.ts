/**
 * The Dragoon as a chibi hero: his design (design.ts) and moves (moves-core.ts, moves-combo.ts,
 * moves-skills.ts, moves-states.ts) put together with his clip timing, frame boxes and scale.
 * Registered in ../index.ts.
 */
import type { ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import { DRAGOON } from './design.js';
import { COMBO_MOVES } from './moves-combo.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * His clip timing (frame counts match his moves files). His basic attack is a combo of five hits,
 * one every 0.8 s: `atk1` Lance Thrust, `atk2` Rising Talon, `atk3` Haft Sweep,
 * `atk4` Fang Flurry, `atk5` Wyrmfall. Each plays out in at most 0.5 s, wind-up included, and is back
 * in the battle stance before the next. His weapon skills: `special` Sweeping Strike, `q` Piercing
 * Thrust, `e` Vault Strike, `r` Whirling Lance, `ult` Skewer; `cast` his role skills and the Elixir.
 * None has a server wind-up, so wind-up frames take 0.06 s each.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.8, windup: 0 },
  battle: { frames: 8, seconds: 0.8, windup: 0 },
  move: { frames: 8, seconds: 0.56, windup: 0 },
  atk1: { frames: 7, seconds: 0.34, windup: 1 },
  atk2: { frames: 8, seconds: 0.38, windup: 1 },
  atk3: { frames: 8, seconds: 0.4, windup: 1 },
  atk4: { frames: 10, seconds: 0.44, windup: 1 },
  atk5: { frames: 10, seconds: 0.38, windup: 2 },
  special: { frames: 7, seconds: 0.42, windup: 1 },
  q: { frames: 8, seconds: 0.45, windup: 2 },
  e: { frames: 11, seconds: 0.75, windup: 1 },
  r: { frames: 10, seconds: 0.6, windup: 1 },
  ult: { frames: 12, seconds: 0.75, windup: 2 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: side on there is room ahead of him for the spearheads of light his thrusts and his charge
 * drive out, the longest close on 240 px, and behind for the lance trailing as he runs, the cape,
 * the ponytail, the afterimages of his charge and the far side of his spin; toward and away from
 * the viewer he stands centred, with room either side for his sweeps and his spin, some 185 px out.
 * All are tall enough for the dive of his jump to come back in at the top (his launch takes him out
 * of the top of every frame for two frames, leaving only the beam he rose on), and his thrusts away
 * from the viewer rise nearly as high; and deep enough below the ground point for his thrusts at
 * the viewer, his sweeps and the ridge of shards of his combo's last blow, which run out over the
 * floor toward the viewer. The game crops every frame to what is painted, so the spare room costs
 * nothing there.
 * He stands about 91 px tall. His stride and shadow are still the Dark Knight's size.
 */
export const DRAGOON_HERO: ChibiHero = chibiHero(
  DRAGOON,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 440, h: 280, ax: 190, ay: 206 },
    front: { w: 400, h: 300, ax: 200, ay: 202 },
    back: { w: 400, h: 300, ax: 200, ay: 215 },
  },
  2.1 / 91,
  91,
);

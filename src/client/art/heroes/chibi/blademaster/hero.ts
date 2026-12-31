/**
 * The Blademaster as a chibi hero: her design (design.ts) and moves (moves-core.ts, moves-combo.ts,
 * moves-skills.ts, moves-states.ts) put together with her clip timing, frame boxes and scale.
 * Registered in ../index.ts.
 */
import type { ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import { BLADEMASTER } from './design.js';
import { COMBO_MOVES } from './moves-combo.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * Her clip timing (frame counts match her moves files). The basic attack's five hits: `atk1` Sabre
 * Slash, `atk2` Backhand Slash, `atk3` Scissor Slash, `atk4` Cyclone Slash and `atk5` Twin Moons,
 * the finisher. A swing comes every 0.9 s, so none takes longer than 0.56 s, its
 * wind-up frames (0.06 s each) included. The weapon skills: `special` Executioner (its three
 * wind-up frames stretch over the server's 0.4 s wind-up, half that during Twin Tempo), `q`
 * Galeturn, `e` Blademaster's Lunge (0.35 s in all: a second lunge may follow the first after 0.25 s
 * and starts the clip over), `r` Twin Tempo (0.5 s), `ult` Cataclysm Blades (four wind-up frames over
 * its 0.6 s); `cast` the role skills (Bloodrush, Second Wind) and the Elixir.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.8, windup: 0 },
  battle: { frames: 8, seconds: 0.8, windup: 0 },
  move: { frames: 8, seconds: 0.5, windup: 0 },
  atk1: { frames: 7, seconds: 0.38, windup: 1 },
  atk2: { frames: 7, seconds: 0.38, windup: 1 },
  atk3: { frames: 7, seconds: 0.4, windup: 1 },
  atk4: { frames: 8, seconds: 0.42, windup: 1 },
  atk5: { frames: 10, seconds: 0.44, windup: 2 },
  special: { frames: 10, seconds: 0.55, windup: 3 },
  q: { frames: 10, seconds: 0.7, windup: 1 },
  e: { frames: 7, seconds: 0.29, windup: 1 },
  r: { frames: 10, seconds: 0.44, windup: 1 },
  ult: { frames: 14, seconds: 1, windup: 4 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: the figure stands in the middle of each, with room all round for the arcs of the spins and
 * the wind of Galeturn, which run nearly as far out as they hit (204 px). Overhead there is room for
 * Executioner: the blades of light in its leap, and its X, nearly three times the figure's height,
 * which away from the viewer stands on the floor beyond it and so reaches highest; underneath for
 * the near side of the rings and, toward the viewer, for the feet of the X. The game crops every
 * frame to what is painted, so the spare room costs nothing there. The figure is about 92 px tall, 2 tiles in game.
 */
export const BLADEMASTER_HERO: ChibiHero = chibiHero(
  BLADEMASTER,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 420, h: 336, ax: 210, ay: 260 },
    front: { w: 420, h: 348, ax: 210, ay: 264 },
    back: { w: 420, h: 382, ax: 210, ay: 308 },
  },
  2 / 92,
  92,
);

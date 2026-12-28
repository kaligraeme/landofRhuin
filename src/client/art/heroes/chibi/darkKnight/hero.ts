/**
 * The Dark Knight as a chibi hero: his design (design.ts) and moves (moves-core.ts, moves-combo.ts,
 * moves-skills.ts, moves-states.ts) put together with his clip timing, frame boxes and scale.
 * Registered in ../index.ts.
 */
import type { ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import { DARK_KNIGHT } from './design.js';
import { COMBO_MOVES } from './moves-combo.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * His clip timing (frame counts match his moves files). `atk1` to `atk5` are the combo's hits,
 * Heavy Slash, Spinning Slash, Kick-Slash, Cross Slash and Guillotine: each takes at most 0.6 s with
 * its wind-up (0.06 s a frame), well inside the second between swings. His weapon skills: `special` Parry, `q`
 * Stalwart Charge, `e` Eclipse, `r` Drain, `ult` Ruination; `cast` his role skills.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.6, windup: 0 },
  battle: { frames: 8, seconds: 0.9, windup: 0 },
  move: { frames: 8, seconds: 0.6, windup: 0 },
  atk1: { frames: 7, seconds: 0.36, windup: 1 },
  atk2: { frames: 8, seconds: 0.42, windup: 1 },
  atk3: { frames: 9, seconds: 0.52, windup: 1 },
  atk4: { frames: 8, seconds: 0.46, windup: 1 },
  atk5: { frames: 8, seconds: 0.48, windup: 2 },
  special: { frames: 5, seconds: 1, windup: 1 },
  q: { frames: 8, seconds: 0.45, windup: 1 },
  e: { frames: 10, seconds: 0.55, windup: 1 },
  r: { frames: 10, seconds: 0.8, windup: 2 },
  ult: { frames: 16, seconds: 1.5, windup: 2 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: side on there is room ahead of him for the blade and behind for his coat tails and
 * Drain's wisps; toward and away from the viewer he stands centred. All are tall enough for
 * Ruination's leap (up to about 150 px above the ground at the blade's tip) and deep enough below
 * the ground point for the shockwaves of atk5 (Guillotine) and Ruination's slam, which roll out
 * toward the viewer (up to 47 px below it side on, 61 front on). The game crops every frame to what is
 * painted, so the spare room costs nothing there. He stands about 94 px tall, 2.1 tiles in game.
 */
export const DARK_KNIGHT_HERO: ChibiHero = chibiHero(
  DARK_KNIGHT,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 256, h: 232, ax: 112, ay: 180 },
    front: { w: 224, h: 240, ax: 112, ay: 172 },
    back: { w: 224, h: 240, ax: 112, ay: 172 },
  },
  2.1 / 94,
  94,
);

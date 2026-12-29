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
 * Gravebreaker, `e` Dread Leap, `r` Deathless, `ult` Ruination; `cast` his role skills. The server
 * times the wind-ups of Parry (its three-second hold, 0.3 s a frame) and Gravebreaker (0.6 s in the
 * air, 0.12 s a frame): their seconds are the slash and the landing.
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
  special: { frames: 17, seconds: 0.5, windup: 10 },
  q: { frames: 13, seconds: 0.6, windup: 5 },
  // (The chop, its sixth frame, falls as the game sets him down: DREAD_LEAP_SECS.)
  e: { frames: 9, seconds: 0.42, windup: 1 },
  r: { frames: 10, seconds: 0.7, windup: 2 },
  ult: { frames: 16, seconds: 1.5, windup: 2 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: as wide as the ground Gravebreaker breaks open all round him (some 180 px out either
 * side) and Parry's great slash, side on also Ruination's slam (194 px ahead). All are tall enough
 * for that slash, Deathless's mantle of fire and the arcs of Ruination's leap (up to about 200 px
 * above the ground), and deep enough below the ground point for the crescents that sweep past his
 * feet (up to 91 px below it). The game crops every frame to what is painted, so the spare room
 * costs nothing there. He stands about 94 px tall, 2.1 tiles in game.
 */
export const DARK_KNIGHT_HERO: ChibiHero = chibiHero(
  DARK_KNIGHT,
  { ...CORE_MOVES, ...COMBO_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 392, h: 288, ax: 191, ay: 201 },
    front: { w: 368, h: 298, ax: 184, ay: 200 },
    back: { w: 368, h: 288, ax: 184, ay: 205 },
  },
  2.1 / 94,
  94,
);

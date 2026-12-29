/**
 * The Spellblade as a chibi hero: her design (design.ts) and moves (moves-core.ts, moves-skills.ts,
 * moves-states.ts) put together with her clip timing, frame boxes and scale. Registered in
 * ../index.ts.
 */
import type { ChibiHero, ClipTiming, PerClip } from '../index.js';
import { chibiHero } from '../painter.js';
import { SPELLBLADE } from './design.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * Her clip timing (frame counts match her moves files). Her weapon skills: `special` Runic Ward,
 * `q` Spellblade Rush, `e` Arc Lightning, `r` Lifebinding Sigil, `ult` Astral Cleave (its four
 * wind-up frames stretch over the server's half-second wind-up); `cast` her role skills (Arcane
 * Blink, Mana Font) and the Elixir.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.8, windup: 0 },
  battle: { frames: 8, seconds: 0.9, windup: 0 },
  move: { frames: 8, seconds: 0.55, windup: 0 },
  atk1: { frames: 7, seconds: 0.34, windup: 1 },
  atk2: { frames: 7, seconds: 0.34, windup: 1 },
  atk3: { frames: 9, seconds: 0.52, windup: 1 },
  special: { frames: 7, seconds: 0.75, windup: 1 },
  q: { frames: 8, seconds: 0.45, windup: 1 },
  e: { frames: 8, seconds: 0.5, windup: 1 },
  r: { frames: 10, seconds: 0.8, windup: 2 },
  ult: { frames: 14, seconds: 0.9, windup: 4 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: side on there is room ahead of her for the rift of her ultimate (its shards run some
 * 255 px out) and Spellblade Rush's spear of light, and behind for the astral blade raised back over
 * her shoulder and the tail of its great arc (156 px); toward and away from the viewer she stands
 * centred, as wide as the arcs of her combo and the ultimate's cleave sweep to either side. All are tall enough for the astral blade
 * going over the top (220 px above the ground side on), and deep enough below the ground point for
 * the sparks off her cuts and, toward the viewer, the cleave and its rift running down the screen
 * (101 px). The game crops every frame to what is painted, so the spare room costs nothing there.
 * She stands about 86 px tall, 2 tiles in game.
 */
export const SPELLBLADE_HERO: ChibiHero = chibiHero(
  SPELLBLADE,
  { ...CORE_MOVES, ...SKILL_MOVES, ...STATE_MOVES },
  TIMING,
  {
    side: { w: 424, h: 296, ax: 160, ay: 224 },
    front: { w: 248, h: 274, ax: 124, ay: 168 },
    back: { w: 298, h: 256, ax: 149, ay: 212 },
  },
  2 / 86,
  86,
);

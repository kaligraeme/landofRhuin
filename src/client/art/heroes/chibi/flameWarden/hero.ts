/**
 * The Flame Warden as a chibi hero: his design (design.ts), his fire (fire.ts) and moves
 * (moves-core.ts, moves-skills.ts, moves-states.ts) put together with his clip timing, frame boxes
 * and scale. Registered in ../index.ts.
 */
import type { ChibiClip, ChibiHero, ClipTiming, FrameBox, PerClip } from '../index.js';
import { chibiHero, paintChibi } from '../painter.js';
import type { ChibiPose, ChibiView } from '../rig.js';
import { FLAME_WARDEN, FLAME_WARDEN_LIT } from './design.js';
import { CORE_MOVES } from './moves-core.js';
import { SKILL_MOVES } from './moves-skills.js';
import { STATE_MOVES } from './moves-states.js';

/**
 * His clip timing (frame counts match his moves files). His combo strikes every 0.65 s, less with
 * haste, so every hit plays out within 0.44 s, wind-up included: one wind-up frame, two for the
 * finisher's hop, then the blow. The five hits: `atk1` Ember Slash, `atk2` Searing Cut, `atk3` Flare
 * Thrust, `atk4` Ring of Fire, `atk5` Pyre Drop. His weapon skills: `special` Inferno Burst, `q`
 * Blazing Crescent, `e` Flashfire, `r` Kindle, `ult` Firebeast (the game plays it in the first half of
 * the form's 0.8 s emergence, whatever its seconds); `cast` his role skills and the Elixir. None has
 * a server wind-up, so wind-up frames take 0.06 s each: Inferno Burst has two, one for the fire
 * rushing in to the blade and one for the blade drawn back, and goes off on the third.
 */
const TIMING: PerClip<ClipTiming> = {
  idle: { frames: 8, seconds: 1.6, windup: 0 },
  battle: { frames: 8, seconds: 0.75, windup: 0 },
  move: { frames: 8, seconds: 0.52, windup: 0 },
  atk1: { frames: 7, seconds: 0.3, windup: 1 },
  atk2: { frames: 7, seconds: 0.3, windup: 1 },
  atk3: { frames: 7, seconds: 0.32, windup: 1 },
  atk4: { frames: 9, seconds: 0.36, windup: 1 },
  atk5: { frames: 9, seconds: 0.32, windup: 2 },
  special: { frames: 10, seconds: 0.6, windup: 2 },
  q: { frames: 7, seconds: 0.42, windup: 1 },
  e: { frames: 8, seconds: 0.42, windup: 1 },
  r: { frames: 11, seconds: 0.8, windup: 1 },
  ult: { frames: 10, seconds: 0.5, windup: 0 },
  cast: { frames: 8, seconds: 0.6, windup: 2 },
  hurt: { frames: 3, seconds: 0.3, windup: 0 },
  kneel: { frames: 4, seconds: 1.6, windup: 0 },
  ko: { frames: 6, seconds: 0.9, windup: 0 },
  victory: { frames: 8, seconds: 1.6, windup: 0 },
};

/**
 * Frames: side on there is room ahead of him for Pyre Drop's falling crescent, Flare Thrust's jet of
 * flame and Inferno Burst's blast (about 150 px, sparks and all), and behind for the long tail of
 * Flashfire's streak (about 155 px); toward and away from the viewer he stands centred, with room for
 * the ring of fire round his spin either side (about 115 px). All are tall enough for the pillar of
 * fire that takes him (about 160 px up) and deep enough below the ground point for what comes out
 * toward the viewer: the blast before his feet from the front (about 95 px), the tail of Flashfire
 * from behind (about 35 px). The game crops every frame to what is painted, so the spare room costs
 * nothing there.
 * He stands about 98 px tall, 2.1 tiles in game.
 */
const FRAMES: Record<ChibiView, FrameBox> = {
  side: { w: 328, h: 256, ax: 170, ay: 166 },
  front: { w: 240, h: 270, ax: 120, ay: 166 },
  back: { w: 240, h: 232, ax: 120, ay: 166 },
};

const CLIPS: PerClip<readonly ChibiPose[]> = { ...CORE_MOVES, ...SKILL_MOVES, ...STATE_MOVES };

/**
 * How hot his fire lights his hair, frame by frame, in his weapon skills and the fires of his combo's
 * finisher (see FLAME_WARDEN_LIT: 0 cool, 1 and 2 the highlights warming, 3 the light tone too): it
 * warms into the first active frames (the finisher's as its fires burst) and cools over the last
 * two, so the frames that hand back to the battle stance already show his own black hair. Every
 * other clip is cool throughout.
 */
const HEAT: Partial<Record<ChibiClip, readonly number[]>> = {
  atk5: [0, 0, 1, 2, 2, 1, 0, 0, 0],
  special: [1, 2, 2, 2, 2, 2, 1, 1, 0, 0],
  q: [1, 2, 2, 2, 1, 0, 0],
  e: [1, 2, 2, 2, 2, 1, 0, 0],
  r: [0, 1, 1, 2, 2, 3, 3, 2, 1, 0, 0],
  ult: [2, 2, 3, 3, 3, 3, 3, 3, 3, 3],
};

/**
 * Toward the viewer a head tipped down hides his eyes under the fringe, so front on the head (with
 * the half of the torso's lean it takes on) tips down at most this many degrees, whatever the
 * clip asks; side on and from behind it tips as posed. A KO and his transformation keep their
 * bowed heads.
 */
const FRONT_NOD = 2;
const NOD_FREE: ReadonlySet<ChibiClip> = new Set(['ko', 'ult']);

/** A pose as the view shows it: front on, the head lifted to FRONT_NOD. */
function forView(p: ChibiPose, clip: ChibiClip, view: ChibiView): ChibiPose {
  if (view !== 'front' || NOD_FREE.has(clip)) return p;
  const nod = (p.lean ?? 0) * 0.5 + (p.head ?? 0);
  return nod > FRONT_NOD ? { ...p, head: (p.head ?? 0) - (nod - FRONT_NOD) } : p;
}

const HERO = chibiHero(FLAME_WARDEN, CLIPS, TIMING, FRAMES, 2.1 / 98, 98);

export const FLAME_WARDEN_HERO: ChibiHero = {
  ...HERO,
  paint: (clip, i, view) => {
    const poses = CLIPS[clip];
    if (!poses?.length) throw new Error(`${FLAME_WARDEN.id} has no clip ${clip}`);
    const f = Math.max(0, Math.min(i, poses.length - 1));
    const design = FLAME_WARDEN_LIT[HEAT[clip]?.[f] ?? 0] ?? FLAME_WARDEN;
    return paintChibi(design, forView(poses[f] as ChibiPose, clip, view), view, FRAMES[view]);
  },
};

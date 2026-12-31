/**
 * Loads the cast and builds their animation frames. Monsters and bosses animate their artwork in
 * creatures/: each is rigged and bent through five clips (see animation.ts and rigs.ts), packed
 * into one atlas a row per clip. Heroes, and the forms they take (the Firebeast), are chibis (see
 * heroes/chibi/), painted frame by frame in three views: side on first, then toward and away from
 * the viewer once every other queued sprite has its frames. Each chibi frame is cropped to the
 * figure and its effects and the crops are shelf-packed, an atlas per view. Frames are built in
 * the background a little at a time (a few milliseconds per tick), so the game never stalls. A
 * hero starts in the title screen battle pose, then gets a sparse side view and finally every frame.
 * A form is painted only in the clips the game shows of it (FORM_CLIPS), after every
 * hero of the party.
 */
import { defaultHero, type HeroId } from '../../shared/content/classes.js';
import type { BossKind, MobKind, ThemeId } from '../../shared/content/monsters.js';
import type { EntitySpawn } from '../../shared/protocol.js';
import { cropRaster, opaqueBounds, shelfPack } from './atlas.js';
import { creatureArt, type CreatureArt, type CreatureId } from './creature-art.js';
import { heroArtId } from './heroArt.js';
import { FORM_ART, formHero, heroForms } from './heroForms.js';
import { ACTION_WINDUP, buildFrames, CLIP_LENGTH, CLIPS, posePoint, rigSprite, SKILL_CHARGE, type Clip, type FrameSet, type Raster } from './animation.js';
import { auraFor, RIG_HINTS } from './rigs.js';
import { CHIBI_CLIPS, CHIBI_HEROES, CHIBI_VIEWS, type ChibiClip, type ChibiHero, type ChibiView } from './heroes/chibi/index.js';
import { heldLines } from './heroes/chibi/painter.js';
import { FORM_CLIPS } from '../game/chibiState.js';

/** A monster's frames in one atlas: a row per clip. */
export interface Sheet {
  atlas: HTMLCanvasElement;
  fw: number;
  fh: number;
  /** The feet, in frame pixels. */
  ax: number;
  ay: number;
  rows: Record<Clip, number>;
}

/** Which way a chibi is drawn: side on (mirrored to face left), toward the viewer or away. */
export type Facing = 'side' | 'front' | 'back';

/** A monster's animation: every clip's frames in one atlas, a row per clip. */
export interface SpriteAnim extends Sheet {
  /** Tiles per frame pixel. */
  scale: number;
  lengths: Record<Clip, number>;
  /** Frames of the attack that wind up, and of the skill that gather power. */
  windup: number;
  charge: number;
  /** Seconds the blow and the skill's release take to play out. */
  strike: number;
  release: number;
  /** Where its eyes are in each frame, in the artwork's pixels, if they are marked (creature-art.ts). */
  eyes?: Record<Clip, { x: number; y: number }[]>;
}

/** A weapon as a line across a chibi's frame, from its butt to its tip (frame pixels from the ground point under the feet, facing right). */
export interface WeaponLine {
  butt: { x: number; y: number };
  tip: { x: number; y: number };
}

/**
 * One chibi frame, cropped to its opaque pixels plus a pixel of margin: where it sits in its view's
 * atlas, and where its top-left corner sits relative to the ground point under the feet (frame
 * pixels, facing right).
 */
export interface ChibiFrame {
  sx: number;
  sy: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
  /** What the hero holds in it, if anything: the weapon, then a second one in the off hand (or a bow, which is held there). */
  held?: readonly WeaponLine[];
}

/** Every frame of every clip of a chibi hero in one view, shelf-packed into one atlas. */
export interface ChibiSheet {
  atlas: HTMLCanvasElement;
  frames: Record<ChibiClip, ChibiFrame[]>;
}

/**
 * A chibi hero's animation: a sheet per view, each arriving once painted. Side on comes first; the
 * views toward and away from the viewer follow once every other queued sprite has its frames (the
 * renderer draws him side on meanwhile).
 */
export interface ChibiAnim {
  hero: ChibiHero;
  views: Partial<Record<ChibiView, ChibiSheet>>;
}

export interface Sprite {
  id: string;
  /** A monster's artwork metrics; a chibi's are made up from its frames. */
  def: CreatureArt;
  /** A monster's artwork, drawn still until its frames are built (a chibi has none). */
  img: HTMLImageElement;
  /** The artwork as a white silhouette, for a monster's hit flash before its frames are built. */
  white: HTMLCanvasElement | null;
  /** Whether there is anything to draw: a monster's artwork has loaded, a chibi's side view is painted. */
  ready: boolean;
  /** A monster's frames, null until built (the renderer draws the still artwork meanwhile). */
  anim: SpriteAnim | null;
  /** A chibi's frames. */
  chibi: ChibiAnim | null;
}

const sprites = new Map<string, Sprite>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D];
}

function rasterOf(img: HTMLImageElement): Raster {
  const [, g] = canvas(img.naturalWidth, img.naturalHeight);
  g.drawImage(img, 0, 0);
  return { w: img.naturalWidth, h: img.naturalHeight, data: g.getImageData(0, 0, img.naturalWidth, img.naturalHeight).data };
}

/** A monster or boss: its artwork, then its frames once that has loaded. */
function loadCreature(key: string, id: CreatureId): Sprite {
  const hit = sprites.get(key);
  if (hit) return hit;
  const def = creatureArt(id);
  const img = new Image();
  const sprite: Sprite = { id, def, img, white: null, ready: false, anim: null, chibi: null };
  img.onload = () => {
    sprite.ready = true;
    queue(monsterSteps(sprite));
    try {
      const [white, wg] = canvas(img.naturalWidth, img.naturalHeight);
      wg.drawImage(img, 0, 0);
      wg.globalCompositeOperation = 'source-in';
      wg.fillStyle = '#fff';
      wg.fillRect(0, 0, img.naturalWidth, img.naturalHeight);
      sprite.white = white;
    } catch {
      // The silhouette is a nicety; the sprite still draws without it.
    }
  };
  img.src = def.url;
  sprites.set(key, sprite);
  return sprite;
}

/**
 * A chibi (a hero or a form) by its sprite id: its metrics come from its frames, and it is ready
 * to draw once its side view is painted. Only the clips in
 * `only` are painted (every clip it has, for a hero).
 */
function loadChibi(id: string, only?: readonly ChibiClip[], finishParty?: Iterator<void>[]): Sprite {
  const hit = sprites.get(id);
  if (hit) return hit;
  const hero = CHIBI_HEROES[id];
  if (!hero) throw new Error(`No chibi hero ${id}`);
  const clips = only ?? hero.clips;
  const box = hero.frame.side;
  const def: CreatureArt = { url: '', w: Math.round(hero.height * 0.7), h: hero.height, ax: box.ax, ay: box.ay, height: hero.height * hero.scale };
  const sprite: Sprite = { id, def, img: new Image(), white: null, ready: false, anim: null, chibi: null };
  // The title and lobby have already painted the first battle frame at full resolution.
  // Reuse that canvas immediately, even on devices that need several seconds per atlas.
  const stance = stances.get(id);
  if (stance) {
    sprite.chibi = { hero, views: { side: stance } };
    sprite.ready = true;
  }
  sprites.set(id, sprite);
  if (finishParty) {
    // Give every party member a moving silhouette before finishing any one of them.
    // Keep the sampled crops for the full side atlas so each pose is only painted once.
    const samples = new Map<ChibiClip, Crop[]>();
    queue(chibiSteps(sprite, hero, clips, ['side'], samples, 3));
    finishParty.push(chibiSteps(sprite, hero, clips, CHIBI_VIEWS, samples));
  } else {
    queue(chibiSteps(sprite, hero, clips, CHIBI_VIEWS));
  }
  return sprite;
}

// ── Building frames in the background ────────────────────────────────────────────────────────

const jobs: Iterator<void>[] = [];
let pumping = false;

/** Queues a job, to be done a little at a time between frames: behind the others, or ahead of them when `first` (a lobby portrait, wanted now). */
export function queue(steps: Iterator<void>, first = false): void {
  if (first) jobs.unshift(steps);
  else jobs.push(steps);
  if (!pumping) {
    pumping = true;
    setTimeout(pump, 0);
  }
}

/** Milliseconds of building per tick: short enough that a frame of the game is never held up long. */
const SLICE_MS = 12;

/** Runs steps of the oldest job, then the next, for up to SLICE_MS per tick. */
function pump(): void {
  const end = performance.now() + SLICE_MS;
  do {
    const job = jobs[0];
    if (!job) break;
    try {
      if (job.next().done) jobs.shift();
    } catch (err) {
      // Animation is a nicety: a monster whose frames fail to build is drawn still.
      console.warn('Could not build animation frames:', err);
      jobs.shift();
    }
  } while (jobs.length && performance.now() < end);
  if (jobs.length) setTimeout(pump, 0);
  else pumping = false;
}

function pack(frames: Record<Clip, Raster[]>, fw: number, fh: number): { atlas: HTMLCanvasElement; rows: Record<Clip, number> } {
  const cols = Math.max(...CLIPS.map((clip) => frames[clip].length));
  const [atlas, g] = canvas(fw * cols, fh * CLIPS.length);
  const rows = {} as Record<Clip, number>;
  CLIPS.forEach((clip, row) => {
    rows[clip] = row;
    frames[clip].forEach((f, i) => g.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.w, f.h), i * fw, row * fh));
  });
  return { atlas, rows };
}

/** Where a point of the head goes in every frame of every clip. */
export function eyesIn(set: FrameSet, eyes: { x: number; y: number }): Record<Clip, { x: number; y: number }[]> {
  return Object.fromEntries(CLIPS.map((clip) => [clip, set.poses[clip].map((pose) => posePoint(set.rig, pose, 0, eyes))])) as Record<Clip, { x: number; y: number }[]>;
}

/** Monsters: rig the artwork and bend it through every clip. */
function* monsterSteps(sprite: Sprite): Generator<void> {
  const { def } = sprite;
  const src = rasterOf(sprite.img);
  const rig = rigSprite(src, def.ax, { floats: def.floats, hint: RIG_HINTS[sprite.id] });
  yield;
  const set = buildFrames(src, rig, auraFor(sprite.id));
  yield;
  const { atlas, rows } = pack(set.frames, set.fw, set.fh);
  sprite.anim = {
    atlas,
    fw: set.fw,
    fh: set.fh,
    ax: def.ax + set.pad,
    ay: def.ay + set.pad,
    scale: def.height / def.h,
    rows,
    lengths: CLIP_LENGTH,
    windup: ACTION_WINDUP,
    charge: SKILL_CHARGE,
    strike: 0.32,
    release: 0.5,
    ...(def.eyes ? { eyes: eyesIn(set, { x: def.eyes[0], y: def.eyes[1] }) } : {}),
  };
}

/** Paints one chibi frame and crops it to the figure and its effects, a pixel of margin around. */
function chibiCrop(hero: ChibiHero, clip: ChibiClip, frame: number, view: ChibiView): { raster: Raster; ox: number; oy: number; held: WeaponLine[] } {
  const box = hero.frame[view];
  const painted = hero.paint(clip, frame, view);
  const crop = opaqueBounds(painted, 1, { x: box.ax, y: box.ay });
  return { raster: cropRaster(painted, crop), ox: crop.x - box.ax, oy: crop.y - box.ay, held: linesFrom(painted, box) };
}

/** The weapons in a painted frame, measured from the ground point under the feet. */
function linesFrom(painted: Raster, box: { ax: number; ay: number }): WeaponLine[] {
  const from = ([x, y]: readonly [number, number]): { x: number; y: number } => ({ x: x - box.ax, y: y - box.ay });
  return heldLines(painted).map((l) => ({ butt: from(l.butt), tip: from(l.tip) }));
}

type Crop = ReturnType<typeof chibiCrop>;

/**
 * Paint one frame per step. A first pass with stride > 1 holds a sampled pose for each
 * group of frames without changing the length of the clip or its playback timing. Side
 * on comes first (the hero animates as soon as that is done); the views toward and away from the
 * viewer are queued again behind every other sprite, so the rest of the party and the monsters
 * animate sooner. Each view's crops are shelf-packed into one atlas. A clip left out (one a form
 * never shows, or the long combo's of a hero with three hits) gets the idle frames, so every clip still has frames to draw.
 */
function* chibiSteps(sprite: Sprite, hero: ChibiHero, clips: readonly ChibiClip[], views: readonly ChibiView[], samples?: Map<ChibiClip, Crop[]>, stride = 1): Generator<void> {
  const anim: ChibiAnim = sprite.chibi ?? { hero, views: {} };
  for (const view of views) {
    const crops: (Crop & { clip: ChibiClip; hold: number })[] = [];
    for (const clip of CHIBI_CLIPS) {
      const timing = hero.timing[clip];
      if (!timing || !clips.includes(clip)) continue;
      const { frames, windup } = timing;
      const saved = samples?.get(clip) ?? [];
      for (let i = 0; i < frames; i += stride) {
        const hold = Math.min(stride, frames - i);
        // Favour the strike over the wind-up when both fall in the first group.
        const index = Math.min(i + hold - 1, i === 0 && windup ? windup + 1 : i + Math.floor(hold / 2));
        let crop = saved[index];
        if (!crop) {
          yield;
          crop = chibiCrop(hero, clip, index, view);
          if (stride > 1) saved[index] = crop;
        }
        crops.push({ clip, hold, ...crop });
      }
      if (stride > 1) samples?.set(clip, saved);
    }
    yield;
    const packed = shelfPack(crops.map((c) => c.raster));
    const [atlas, g] = canvas(packed.w, packed.h);
    const frames = Object.fromEntries(CHIBI_CLIPS.map((clip) => [clip, [] as ChibiFrame[]])) as Record<ChibiClip, ChibiFrame[]>;
    crops.forEach((c, i) => {
      const at = packed.at[i] as { x: number; y: number };
      g.putImageData(new ImageData(new Uint8ClampedArray(c.raster.data), c.raster.w, c.raster.h), at.x, at.y);
      const frame = { sx: at.x, sy: at.y, w: c.raster.w, h: c.raster.h, ox: c.ox, oy: c.oy, held: c.held };
      for (let j = 0; j < c.hold; j++) frames[c.clip].push(frame);
    });
    for (const clip of CHIBI_CLIPS) if (!clips.includes(clip)) frames[clip] = frames.idle;
    anim.views[view] = { atlas, frames };
    sprite.chibi = anim;
    sprite.ready = true;
    if (view === 'side' && views.length > 1) {
      queue(chibiSteps(sprite, hero, clips, views.slice(1)));
      return;
    }
  }
}

// ── The cast ─────────────────────────────────────────────────────────────────────────────────

/** A hero's sprite: their chibi. */
export function heroSprite(hero: HeroId): Sprite {
  return loadChibi(heroArtId(hero));
}

/** A form's sprite (the Firebeast), or null if it has no chibi: the hero then keeps their own look. */
export function formSprite(form: string): Sprite | null {
  const id = FORM_ART[form];
  return id && formHero(form) ? loadChibi(id, FORM_CLIPS) : null;
}

export function spriteFor(spawn: EntitySpawn, clan: ThemeId): Sprite {
  if (spawn.kind === 'player') return heroSprite(spawn.hero ?? defaultHero(spawn.role ?? 'tank'));
  if (spawn.kind === 'boss') {
    const kind = spawn.boss ?? 'juggernaut';
    return loadCreature(`boss:${clan}:${kind}`, `${clan}-boss-${kind}`);
  }
  const kind = spawn.mob ?? 'brute';
  return loadCreature(`mob:${clan}:${kind}`, `${clan}-${kind}`);
}

/**
 * Starts loading every sprite a dungeon can show: the party's heroes first, in the order given,
 * then the forms they take (so every hero of the party shows before any form is painted), then the
 * clan.
 */
export function preloadClan(clan: ThemeId, heroes: HeroId[] = []): void {
  const finishParty: Iterator<void>[] = [];
  for (const hero of heroes) loadChibi(heroArtId(hero), undefined, finishParty);
  for (const steps of finishParty) queue(steps);
  for (const hero of heroes) for (const form of heroForms(hero)) formSprite(form);
  for (const mob of ['brute', 'skirmisher', 'archer', 'caster', 'elite', 'sentry'] as MobKind[]) spriteFor({ id: 0, kind: 'mob', team: 'enemy', name: '', radius: 1, mob }, clan);
  for (const boss of ['juggernaut', 'hexer', 'beast', 'warden', 'sovereign'] as BossKind[]) spriteFor({ id: 0, kind: 'boss', team: 'enemy', name: '', radius: 1, boss }, clan);
}

// ── Portraits ────────────────────────────────────────────────────────────────────────────────

const portraits = new Map<string, Promise<string>>();
const stances = new Map<string, ChibiSheet>();

/**
 * A painted frame cropped to the figure, as an image URL: the bottom edge sits just under the feet
 * (`groundY`), or under the lowest painted pixel if that is lower (a chibi hero's near boot is
 * painted a few pixels below the ground point, as the camera looks down).
 */
function portraitOf(hero: ChibiHero): string {
  const f = hero.paint('battle', 0, 'side');
  const { ax, ay: groundY } = hero.frame.side;
  let x0 = f.w;
  let x1 = 0;
  let y0 = f.h;
  let y1 = 0;
  for (let y = 0; y < f.h; y++) {
    for (let x = 0; x < f.w; x++) {
      if ((f.data[(y * f.w + x) * 4 + 3] as number) === 0) continue;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const w = x1 - x0 + 3;
  const h = Math.max(groundY + 2, y1 + 1) - y0 + 2;
  const [c, g] = canvas(w, h);
  g.putImageData(new ImageData(new Uint8ClampedArray(f.data), f.w, f.h), 1 - x0, 1 - y0);
  const pose: ChibiFrame = { sx: 0, sy: 0, w, h, ox: x0 - 1 - ax, oy: y0 - 1 - groundY, held: linesFrom(f, { ax, ay: groundY }) };
  const frames = Object.fromEntries(CHIBI_CLIPS.map((clip) => [clip, [pose]])) as Record<ChibiClip, ChibiFrame[]>;
  stances.set(hero.id, { atlas: c, frames });
  return c.toDataURL('image/png');
}

/** Paints a portrait as one step of the build queue, so a screen of portraits never stalls the page. */
function* portraitSteps(hero: ChibiHero, resolve: (url: string) => void, reject: (err: unknown) => void): Generator<void> {
  yield;
  try {
    resolve(portraitOf(hero));
  } catch (err) {
    reject(err);
  }
}

/**
 * A hero in their battle stance, weapon in hand, as an image URL for the lobby and title screen.
 * Each is painted once, ahead of any frames being built.
 */
export function heroPortrait(hero: HeroId): Promise<string> {
  const id = heroArtId(hero);
  let hit = portraits.get(id);
  if (!hit) {
    const chibi = CHIBI_HEROES[id];
    hit = chibi ? new Promise<string>((resolve, reject) => queue(portraitSteps(chibi, resolve, reject), true)) : Promise.reject(new Error(`No chibi hero ${id}`));
    portraits.set(id, hit);
  }
  return hit;
}

/** Sets an image to a hero's portrait once it is painted. */
export function showHero(img: HTMLImageElement, hero: HeroId): void {
  img.dataset.hero = hero;
  heroPortrait(hero).then(
    (url) => {
      if (img.dataset.hero === hero) img.src = url;
    },
    () => undefined,
  );
}

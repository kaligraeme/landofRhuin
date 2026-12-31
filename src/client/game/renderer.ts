/**
 * Draws the dungeon on a canvas: textured floors, walls with height, braziers and darkness,
 * ground telegraphs, characters and monsters, effects and floating combat text.
 */
import { FORMS, ROLES, SKILLS, type Delivery, type RoleId } from '../../shared/content/classes.js';
import type { MobKind } from '../../shared/content/monsters.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { clamp, type Shape } from '../../shared/geometry.js';
import { T_FLOOR, T_GATE, tileAt } from '../../shared/map.js';
import type { TelegraphSnap } from '../../shared/protocol.js';
import { formSprite, spriteFor, type ChibiAnim, type ChibiFrame, type Facing, type Sprite, type SpriteAnim } from '../art/sprites.js';
import type { Clip } from '../art/animation.js';
import { actClip, formShow, shownClip, type ChibiPick, type FormShow } from './chibiState.js';
import { drawBurning, drawDuelFx, drawFireCrescent, drawKindled, drawLanceOfLight, drawOpen, drawShared, drawTempoEdge, drawTempoSign, inSight, KINDLE_SECS, LANCE_LONG, REACH_SECS, TEMPO_SECS, type Held } from './duelFx.js';
import { dropping, flightPose, LANDING_DUST, middle, shadowScale, sinceTouchdown, type FlightPose } from './flight.js';
import { findPlace, type Box, type Effects, type Fx } from './fx.js';
import { fillMoon } from './moon.js';
import { isFoeOpen, openingOf } from './openings.js';
import { swingTurn } from './swing.js';
import { auraStrength, DEATHLESS_SECS, drawBlinded, drawComet, drawDeathless, drawDome, drawDust, drawGuard, drawPlunge, drawSheltered, drawStunned, drawTankFx, drawWard, parryHeat, SHIELDS_UP_SECS, statusLeft, stunLeft } from './tankFx.js';
import type { ClientEntity, World } from './world.js';

export interface View {
  world: World;
  fx: Effects;
  me: { x: number; y: number; f: number };
  /** Where the mouse is pointing, in world coordinates. */
  aim: { x: number; y: number };
  rolling: boolean;
  targetId: number | null;
  hoverId: number | null;
  zoom: number;
}

const ROLE_EMBLEMS: Record<RoleId, Path2D> = {
  tank: new Path2D('M12 3.5 18.5 6V11c0 4.4-2.8 7.7-6.5 9.2C8.3 18.7 5.5 15.4 5.5 11V6Z'),
  mage: new Path2D('M12 3 13.9 10.1 21 12l-7.1 1.9L12 21l-1.9-7.1L3 12l7.1-1.9Z'),
  ranger: new Path2D('M3.5 10.6h10.2V7l7 5-7 5v-3.6H3.5Z'),
  melee: new Path2D('M5 3.5h2.4l9.4 10.6-1.9 1.7ZM19 3.5h-2.4L7.2 14.1l1.9 1.7ZM5.6 16.2l3.6-.1.1 1.7-3.6.1ZM14.7 16.1l3.6.1-.1 1.7-3.6-.1Z'),
};

/** How strongly someone else's version of a skill is drawn, where at full strength it would crowd yours. */
const OTHERS = 0.62;
/** Where the copies of a figure go that make its outline. */
const OUTLINE = [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [0.7, -0.7]] as const;
/** Seconds of dust as a hero springs into the air. */
const TAKEOFF_DUST = 0.4;
/** How far Shield's Up! shelters. */
const DOME = STATUSES.shieldsUp?.aura?.radius ?? 8;
/** A hero whose facing has a sine below this shows us their back. */
const AWAY = -0.35;
/** How far off (tiles) someone else's blow or landing still shakes the ground under you. */
export const FELT = 12;
/** A monster whose facing has a cosine below this is drawn mirrored. */
const FLIPS = -0.05;

/** Whether an effect lies on the ground under everyone's feet: a lance of light behind a hero (a dash's) or beyond them (a thrust up the screen), which over them would hide the hero whose it is. */
const grounded = (f: Fx): boolean => f.kind === 'dash' || ((f.kind === 'thrust' || f.kind === 'spear') && Math.sin(f.d ?? 0) < AWAY);

/** Effects that lie along the floor even where they are drawn over the bodies. */
const LOW: ReadonlySet<Fx['kind']> = new Set(['dust', 'gale']);

/**
 * What a blow of light is painted with: its lightness (%), how thick, and how near its edge (0 to
 * 1). One that `burns` is thicker, and yellower toward the edge, than the rest: thin orange over a
 * brown floor is brown.
 */
const lightOf = ({ hue, burns }: Pick<Fx, 'hue' | 'burns'>): ((l: number, a: number, edge: number) => string) =>
  burns ? (l, a, edge) => `hsla(${hue - 4 + 28 * edge}, 100%, ${l - 5}%, ${a ** 0.65})` : (l, a) => `hsla(${hue}, 90%, ${l}%, ${a})`;

/** The chibi an entity is drawn as, if it is one: its form's while it has one. */
export function chibiOf(world: World, e: ClientEntity): ChibiAnim | null {
  const form = world.forms.get(e.id);
  return (form && form.endedAt === null ? formSprite(form.id)?.chibi : null) ?? spriteFor(e.spawn, world.theme.id)?.chibi ?? null;
}

const MOB_COLORS: Record<MobKind, string> = {
  brute: '#b9533d',
  skirmisher: '#de8a3a',
  archer: '#5fae7a',
  caster: '#8f5ee0',
  elite: '#c8393a',
  sentry: '#7088b8',
};

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? [parseInt(m[1] as string, 16), parseInt(m[2] as string, 16), parseInt(m[3] as string, 16)] : [128, 128, 128];
}

function shade(hex: string, k: number, alpha = 1): string {
  const [r, g, b] = rgb(hex);
  const f = (v: number): number => Math.round(clamp(k >= 0 ? v + (255 - v) * k : v * (1 + k), 0, 255));
  return `rgba(${f(r)}, ${f(g)}, ${f(b)}, ${alpha})`;
}

function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seconds the lance of light takes to grow to its full length. */
const LANCE_GROWS = 0.3;

/** How long a chibi's weapon is (frame pixels): the longest it is ever seen, for turned toward us it looks shorter. Known by the sheet it was measured on, for the first a hero has shows only a few poses. */
const weaponLong = new WeakMap<object, number>();
function longest(chibi: ChibiAnim): number {
  const { side } = chibi.views;
  let long = side && weaponLong.get(side);
  if (!long) {
    long = 1;
    for (const frames of Object.values(side?.frames ?? {})) for (const { held } of frames) if (held?.[0]) long = Math.max(long, Math.hypot(held[0].tip.x - held[0].butt.x, held[0].tip.y - held[0].butt.y));
    if (side) weaponLong.set(side, long);
  }
  return long;
}

/** Whether a mark that is `on` someone shows: a new one waits while a blow on them is `pending`, one already in `shown` stays. */
function marked(shown: Set<number>, id: number, on: boolean, pending: boolean): boolean {
  if (!on) shown.delete(id);
  else if (!pending) shown.add(id);
  return shown.has(id);
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private light = document.createElement('canvas');
  private lg: CanvasRenderingContext2D;
  private floorPattern: CanvasPattern | null = null;
  private floorPath = new Path2D();
  private edgePath = new Path2D();
  private wallTiles: { x: number; y: number; face: boolean; n: boolean; s: boolean; e: boolean; w: boolean }[] = [];
  private pebbles: { x: number; y: number; r: number; a: number }[] = [];
  /** Clan-specific floor decorations. */
  private decor: { x: number; y: number; kind: 'bones' | 'skull' | 'blood' | 'stakes' | 'crack' | 'scorch' | 'grave' | 'web'; rot: number; s: number; seed: number }[] = [];
  /** Ambient particles: dust (orcs), embers (dragons), mist (undead). */
  private particles: { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number }[] = [];
  private builtVersion = -1;
  cam = { x: 0, y: 0 };
  private shakeAmt = 0;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private zoom = 34;
  private frameDt = 1 / 60;
  /** Per-entity movement tracking for walk animation. */
  private motion = new Map<number, { x: number; y: number; speed: number; phase: number; facing: Facing }>();
  /** Enemies currently fighting someone, this frame: heroes near them take a battle stance. */
  private engaged: { x: number; y: number }[] = [];
  /** How each entity off the ground was last drawn, so one that loses its hold falls instead of being down at once. */
  private aloft = new Map<number, { z: number; at: number }>();
  /** Scratch: how the entity being drawn is off the ground. */
  private pose: FlightPose = { z: 0, tilt: 0, stretch: 1 };
  /** Scratch canvas for flashing one animation frame white. */
  private flashCanvas: HTMLCanvasElement | null = null;
  /** Top of each sprite (world y), for nameplates and markers. */
  private tops = new Map<number, number>();
  /** How tall each hero was last drawn, from the feet to the top of the head (tiles). Unlike `tops` it holds when they are carried off between two frames. */
  private heights = new Map<number, number>();
  /** Clickable sprite bounds (world units), for picking. */
  readonly hitBoxes = new Map<number, { x0: number; y0: number; x1: number; y1: number }>();
  /**
   * The clip and frame each chibi hero showed last frame, from which view, and whose frames they
   * were (the hero's sprite id, or a form's such as `hero-firebeast`): a sweep turns by them, and
   * they are for debugging from the console and for the browser tests.
   */
  readonly chibiShown = new Map<number, ChibiPick & { view: Facing; flip: boolean; sprite: string }>();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    this.lg = this.light.getContext('2d') as CanvasRenderingContext2D;
  }

  shake(amount: number): void {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  screenToWorld(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.w / 2) / this.zoom + this.cam.x, y: (sy - this.h / 2) / this.zoom + this.cam.y };
  }

  worldToScreen(x: number, y: number): { x: number; y: number } {
    return { x: (x - this.cam.x) * this.zoom + this.w / 2, y: (y - this.cam.y) * this.zoom + this.h / 2 };
  }

  // ── Static map geometry ──────────────────────────────────────────────────────────────────

  private build(world: World): void {
    const { map, theme } = world;
    const pal = theme.palette;
    if (!this.floorPattern) {
      const T = 32;
      const N = 4;
      const c = document.createElement('canvas');
      c.width = c.height = T * N;
      const g = c.getContext('2d') as CanvasRenderingContext2D;
      g.fillStyle = shade(pal.floor, -0.35);
      g.fillRect(0, 0, c.width, c.height);
      const rnd = mulberry(world.duty.name.length * 977 + 13);
      for (let y = 0; y < N; y++) {
        for (let x = 0; x < N; ) {
          const wide = x < N - 1 && rnd() < 0.35 ? 2 : 1;
          const base = rnd() < 0.5 ? pal.floor : pal.floorAlt;
          const k = (rnd() - 0.5) * 0.18;
          const grad = g.createLinearGradient(x * T, y * T, x * T, (y + 1) * T);
          grad.addColorStop(0, shade(base, k + 0.06));
          grad.addColorStop(1, shade(base, k - 0.06));
          g.fillStyle = grad;
          g.beginPath();
          g.roundRect(x * T + 1.5, y * T + 1.5, wide * T - 3, T - 3, 3);
          g.fill();
          // Worn speckles and a hairline crack now and then.
          for (let i = 0; i < 14; i++) {
            g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
            g.fillRect(x * T + 3 + rnd() * (wide * T - 6), y * T + 3 + rnd() * (T - 6), 1 + rnd() * 2, 1 + rnd() * 2);
          }
          if (rnd() < 0.25) {
            g.strokeStyle = 'rgba(0,0,0,0.22)';
            g.lineWidth = 1;
            g.beginPath();
            let cx = x * T + 4 + rnd() * (wide * T - 8);
            let cy = y * T + 4;
            g.moveTo(cx, cy);
            for (let s = 0; s < 4; s++) {
              cx += (rnd() - 0.5) * 8;
              cy += 5 + rnd() * 3;
              g.lineTo(cx, Math.min(cy, (y + 1) * T - 4));
            }
            g.stroke();
          }
          x += wide;
        }
      }
      this.floorPattern = this.g.createPattern(c, 'repeat');
      this.floorPattern?.setTransform(new DOMMatrix().scale(1 / T));
      const prnd = mulberry(map.w * 31 + map.h);
      this.pebbles = [];
      for (let y = 0; y < map.h; y++) for (let x = 0; x < map.w; x++) if (map.tiles[y * map.w + x] === T_FLOOR && prnd() < 0.05) this.pebbles.push({ x: x + prnd(), y: y + prnd(), r: 0.04 + prnd() * 0.08, a: 0.15 + prnd() * 0.25 });
      // Each clan leaves its own mess on the floor.
      const clan = world.theme.id;
      const open = (x: number, y: number): boolean => map.tiles[y * map.w + x] === T_FLOOR;
      this.decor = [];
      for (let y = 1; y < map.h - 1; y++) {
        for (let x = 1; x < map.w - 1; x++) {
          if (!open(x, y)) continue;
          const wallN = !open(x, y - 1);
          const wallW = !open(x - 1, y);
          const near = wallN || wallW || !open(x + 1, y) || !open(x, y + 1);
          const r = prnd();
          const d = (kind: (typeof this.decor)[number]['kind'], s = 1): void => {
            this.decor.push({ x: x + 0.2 + prnd() * 0.6, y: y + 0.2 + prnd() * 0.6, kind, rot: prnd() * Math.PI * 2, s: s * (0.8 + prnd() * 0.4), seed: prnd() * 100 });
          };
          if (clan === 'orc') {
            if (near && wallN && r < 0.07) d('stakes');
            else if (r < 0.022) d('bones');
            else if (r < 0.04) d('blood', 1.4);
            else if (r < 0.047) d('skull');
          } else if (clan === 'dragon') {
            if (r < 0.03) d('crack', 1.6);
            else if (r < 0.048) d('scorch', 1.5);
            else if (r < 0.054) d('skull', 1.3);
          } else {
            if (wallN && wallW && r < 0.6) this.decor.push({ x, y, kind: 'web', rot: 0, s: 1, seed: 0 });
            else if (near && wallN && r < 0.06) d('grave');
            else if (r < 0.025) d('bones');
            else if (r < 0.04) d('skull');
          }
        }
      }
    }
    // Floor runs and wall edges change when gates open or close.
    this.floorPath = new Path2D();
    this.edgePath = new Path2D();
    this.wallTiles = [];
    const isFloor = (x: number, y: number): boolean => tileAt(map, x, y) === T_FLOOR;
    for (let y = 0; y < map.h; y++) {
      let run = -1;
      for (let x = 0; x <= map.w; x++) {
        const f = x < map.w && isFloor(x, y);
        if (f && run < 0) run = x;
        if (!f && run >= 0) {
          this.floorPath.rect(run, y, x - run, 1);
          run = -1;
        }
        if (x >= map.w) continue;
        if (f) {
          if (!isFloor(x, y - 1)) {
            this.edgePath.moveTo(x, y);
            this.edgePath.lineTo(x + 1, y);
          }
          if (!isFloor(x, y + 1)) {
            this.edgePath.moveTo(x, y + 1);
            this.edgePath.lineTo(x + 1, y + 1);
          }
          if (!isFloor(x - 1, y)) {
            this.edgePath.moveTo(x, y);
            this.edgePath.lineTo(x, y + 1);
          }
          if (!isFloor(x + 1, y)) {
            this.edgePath.moveTo(x + 1, y);
            this.edgePath.lineTo(x + 1, y + 1);
          }
        } else if (tileAt(map, x, y) !== T_GATE) {
          let near = false;
          for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (tileAt(map, x + dx, y + dy) !== 0) near = true;
          if (near) this.wallTiles.push({ x, y, face: isFloor(x, y + 1) || tileAt(map, x, y + 1) === T_GATE, n: isFloor(x, y - 1), s: isFloor(x, y + 1), e: isFloor(x + 1, y), w: isFloor(x - 1, y) });
        }
      }
    }
    this.builtVersion = world.mapVersion;
  }

  // ── Frame ────────────────────────────────────────────────────────────────────────────────

  render(view: View, dt: number): void {
    const { world } = view;
    if (this.builtVersion !== world.mapVersion) this.build(world);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(cw * dpr) || this.canvas.height !== Math.round(ch * dpr)) {
      this.canvas.width = Math.round(cw * dpr);
      this.canvas.height = Math.round(ch * dpr);
      this.light.width = this.canvas.width;
      this.light.height = this.canvas.height;
    }
    this.w = cw;
    this.h = ch;
    this.frameDt = Math.max(1 / 240, dt);
    this.dpr = dpr;
    this.zoom = view.zoom;
    const follow = 1 - Math.exp(-dt * 9);
    this.cam.x += (view.me.x - this.cam.x) * follow;
    this.cam.y += (view.me.y - this.cam.y) * follow;
    if (Math.hypot(view.me.x - this.cam.x, view.me.y - this.cam.y) > 25) {
      this.cam.x = view.me.x;
      this.cam.y = view.me.y;
    }
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 1.8);
    const sx = (Math.random() - 0.5) * this.shakeAmt * 0.4;
    const sy = (Math.random() - 0.5) * this.shakeAmt * 0.4;

    const g = this.g;
    const pal = world.theme.palette;
    const now = performance.now() / 1000;
    const serverNow = world.serverNow();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = pal.fog;
    g.fillRect(0, 0, cw, ch);

    // World transform.
    const z = this.zoom;
    g.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cw / 2 - (this.cam.x + sx) * z), dpr * (ch / 2 - (this.cam.y + sy) * z));
    const x0 = Math.floor(this.cam.x - cw / 2 / z) - 2;
    const x1 = Math.ceil(this.cam.x + cw / 2 / z) + 2;
    const y0 = Math.floor(this.cam.y - ch / 2 / z) - 2;
    const y1 = Math.ceil(this.cam.y + ch / 2 / z) + 2;

    this.drawFloor(x0, y0, x1, y1);
    this.drawDecor(world, now, x0, y0, x1, y1);
    this.drawArenas(world, now);
    this.drawWalls(world, x0, y0, x1, y1);
    this.drawGates(world, now);
    this.drawBraziers(world, now, x0, y0, x1, y1);
    this.drawLighting(view, now);
    g.setTransform(dpr * z, 0, 0, dpr * z, dpr * (cw / 2 - (this.cam.x + sx) * z), dpr * (ch / 2 - (this.cam.y + sy) * z));
    // Ground markers stay on the floor, as if painted on it.
    g.save();
    g.clip(this.floorPath);
    for (const t of world.telegraphs) if (t.style === 'aoe') this.drawTelegraph(view, t, serverNow, now);
    g.restore();
    for (const t of world.telegraphs) if (t.style === 'ally') this.drawTelegraph(view, t, serverNow, now);
    this.drawParticles(world, dt, x0, y0, x1, y1);
    this.drawGround(view, now, serverNow);
    // Whatever a hero's blow leaves on the floor, where the foes are about to strike shows on top of it.
    g.save();
    g.clip(this.floorPath);
    for (const t of world.telegraphs) if (t.style === 'aoe') this.drawTelegraphEdge(view, t, now);
    g.restore();
    for (const t of world.telegraphs) if (t.style !== 'aoe' && t.style !== 'ally') this.drawTelegraph(view, t, serverNow, now);
    this.drawEntities(view, now, serverNow);
    this.drawProjectiles(view, serverNow, now);
    this.drawFx(view, now);
    this.drawReticle(view, now);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.drawOverlayText(view, now, serverNow);
  }

  private drawFloor(x0: number, y0: number, x1: number, y1: number): void {
    const g = this.g;
    if (this.floorPattern) {
      g.save();
      g.clip(this.floorPath);
      g.fillStyle = this.floorPattern;
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
      // Pebbles and grit.
      for (const p of this.pebbles) {
        if (p.x < x0 || p.x > x1 || p.y < y0 || p.y > y1) continue;
        g.fillStyle = `rgba(0,0,0,${p.a})`;
        g.beginPath();
        g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        g.fill();
      }
      // Soft shadow where floor meets wall.
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 0.7;
      g.stroke(this.edgePath);
      g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.lineWidth = 1.4;
      g.stroke(this.edgePath);
      g.restore();
    }
  }

  private drawDecor(world: World, now: number, x0: number, y0: number, x1: number, y1: number): void {
    const g = this.g;
    const pal = world.theme.palette;
    for (const d of this.decor) {
      if (d.x < x0 || d.x > x1 || d.y < y0 || d.y > y1) continue;
      g.save();
      g.translate(d.x, d.y);
      switch (d.kind) {
        case 'bones':
          g.rotate(d.rot);
          g.strokeStyle = '#d9cfb6';
          g.lineCap = 'round';
          g.lineWidth = 0.07 * d.s;
          for (const a of [0, 1.1]) {
            g.save();
            g.rotate(a);
            g.beginPath();
            g.moveTo(-0.22 * d.s, 0);
            g.lineTo(0.22 * d.s, 0);
            g.stroke();
            g.fillStyle = '#d9cfb6';
            for (const e of [-0.22, 0.22]) {
              g.beginPath();
              g.arc(e * d.s, -0.035, 0.045 * d.s, 0, Math.PI * 2);
              g.arc(e * d.s, 0.035, 0.045 * d.s, 0, Math.PI * 2);
              g.fill();
            }
            g.restore();
          }
          break;
        case 'skull': {
          const k = 0.16 * d.s;
          g.fillStyle = '#ddd3ba';
          g.beginPath();
          g.arc(0, 0, k, Math.PI, 0);
          g.lineTo(k * 0.7, k * 0.8);
          g.lineTo(-k * 0.7, k * 0.8);
          g.closePath();
          g.fill();
          g.fillStyle = '#1a120d';
          g.beginPath();
          g.arc(-k * 0.4, 0, k * 0.26, 0, Math.PI * 2);
          g.arc(k * 0.4, 0, k * 0.26, 0, Math.PI * 2);
          g.fill();
          break;
        }
        case 'blood':
          g.rotate(d.rot);
          g.fillStyle = 'rgba(90, 10, 8, 0.45)';
          g.beginPath();
          g.ellipse(0, 0, 0.35 * d.s, 0.22 * d.s, 0, 0, Math.PI * 2);
          g.ellipse(0.25 * d.s, 0.1, 0.1 * d.s, 0.08 * d.s, 0, 0, Math.PI * 2);
          g.fill();
          break;
        case 'stakes':
          for (let i = 0; i < 3; i++) {
            const x = (i - 1) * 0.28;
            g.fillStyle = '#6b4527';
            g.strokeStyle = '#1a120d';
            g.lineWidth = 0.035;
            g.beginPath();
            g.moveTo(x - 0.07, 0.25);
            g.lineTo(x + 0.07, 0.25);
            g.lineTo(x, -0.35 - (i % 2) * 0.12);
            g.closePath();
            g.fill();
            g.stroke();
          }
          break;
        case 'crack': {
          g.rotate(d.rot);
          const flick = 0.6 + Math.sin(now * 3 + d.seed) * 0.25;
          g.lineCap = 'round';
          g.lineJoin = 'round';
          const path = (): void => {
            g.beginPath();
            g.moveTo(-0.5 * d.s, 0);
            g.lineTo(-0.2 * d.s, 0.12);
            g.lineTo(0.05 * d.s, -0.08);
            g.lineTo(0.3 * d.s, 0.1);
            g.lineTo(0.5 * d.s, -0.02);
            g.moveTo(0.05 * d.s, -0.08);
            g.lineTo(0.12 * d.s, -0.3);
          };
          g.strokeStyle = `rgba(255, 90, 20, ${0.35 * flick})`;
          g.lineWidth = 0.22;
          path();
          g.stroke();
          g.strokeStyle = `rgba(255, 190, 90, ${0.9 * flick})`;
          g.lineWidth = 0.06;
          path();
          g.stroke();
          break;
        }
        case 'scorch': {
          const grad = g.createRadialGradient(0, 0, 0, 0, 0, 0.5 * d.s);
          grad.addColorStop(0, 'rgba(0,0,0,0.5)');
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = grad;
          g.fillRect(-0.5 * d.s, -0.5 * d.s, d.s, d.s);
          break;
        }
        case 'grave':
          g.fillStyle = '#4b585b';
          g.strokeStyle = '#141a1b';
          g.lineWidth = 0.04;
          g.beginPath();
          g.moveTo(-0.2, 0.25);
          g.lineTo(-0.2, -0.15);
          g.arc(0, -0.15, 0.2, Math.PI, 0);
          g.lineTo(0.2, 0.25);
          g.closePath();
          g.fill();
          g.stroke();
          g.strokeStyle = 'rgba(20, 26, 27, 0.8)';
          g.beginPath();
          g.moveTo(0, -0.25);
          g.lineTo(0, 0.05);
          g.moveTo(-0.08, -0.15);
          g.lineTo(0.08, -0.15);
          g.stroke();
          break;
        case 'web': {
          g.strokeStyle = 'rgba(220, 230, 230, 0.22)';
          g.lineWidth = 0.025;
          g.beginPath();
          for (let i = 0; i <= 4; i++) {
            const a = (i / 4) * (Math.PI / 2);
            g.moveTo(0, 0);
            g.lineTo(Math.cos(a) * 1.1, Math.sin(a) * 1.1);
          }
          for (const rr of [0.35, 0.65, 0.95]) {
            g.moveTo(rr, 0);
            for (let i = 1; i <= 4; i++) {
              const a = (i / 4) * (Math.PI / 2);
              g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
            }
          }
          g.stroke();
          break;
        }
      }
      g.restore();
    }
    void pal;
  }

  private drawParticles(world: World, dt: number, x0: number, y0: number, x1: number, y1: number): void {
    const g = this.g;
    const clan = world.theme.id;
    const area = (x1 - x0) * (y1 - y0);
    const rate = clan === 'undead' ? 0.004 : clan === 'dragon' ? 0.02 : 0.008;
    let spawn = area * rate * dt * 10;
    while (spawn > 0) {
      if (Math.random() < spawn && this.particles.length < 260) {
        const x = x0 + Math.random() * (x1 - x0);
        const y = y0 + Math.random() * (y1 - y0);
        if (tileAt(world.map, Math.floor(x), Math.floor(y)) === T_FLOOR) {
          if (clan === 'dragon') this.particles.push({ x, y, vx: (Math.random() - 0.5) * 0.3, vy: -0.4 - Math.random() * 0.6, age: 0, life: 2 + Math.random() * 2, size: 0.04 + Math.random() * 0.05 });
          else if (clan === 'undead') this.particles.push({ x, y, vx: 0.15 + Math.random() * 0.2, vy: (Math.random() - 0.5) * 0.05, age: 0, life: 6 + Math.random() * 4, size: 0.8 + Math.random() * 1.2 });
          else this.particles.push({ x, y, vx: (Math.random() - 0.5) * 0.15, vy: -0.05 - Math.random() * 0.1, age: 0, life: 4 + Math.random() * 3, size: 0.025 + Math.random() * 0.03 });
        }
      }
      spawn -= 1;
    }
    this.particles = this.particles.filter((p) => (p.age += dt) < p.life);
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.age / p.life;
      const fade = Math.sin(k * Math.PI);
      if (clan === 'dragon') {
        p.vx += Math.sin(p.age * 3 + p.size * 100) * 0.3 * dt;
        g.fillStyle = `rgba(255, ${140 + Math.round(80 * (1 - k))}, 60, ${0.85 * fade})`;
        g.beginPath();
        g.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        g.fill();
      } else if (clan === 'undead') {
        const grad = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        grad.addColorStop(0, `rgba(150, 255, 200, ${0.07 * fade})`);
        grad.addColorStop(1, 'rgba(150, 255, 200, 0)');
        g.fillStyle = grad;
        g.fillRect(p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
      } else {
        g.fillStyle = `rgba(255, 210, 150, ${0.35 * fade})`;
        g.fillRect(p.x, p.y, p.size, p.size);
      }
    }
  }

  private drawArenas(world: World, now: number): void {
    const g = this.g;
    const pal = world.theme.palette;
    for (const room of world.duty.rooms) {
      if (room.kind !== 'boss') continue;
      const { x, y } = room.center;
      const r = room.radius;
      const active = room.status === 'active';
      g.save();
      g.translate(x, y);
      g.strokeStyle = shade(pal.accent, 0, active ? 0.22 : 0.12);
      g.lineWidth = 0.08;
      for (const k of [0.92, 0.62, 0.3]) {
        g.beginPath();
        g.arc(0, 0, r * k, 0, Math.PI * 2);
        g.stroke();
      }
      g.rotate(now * (active ? 0.08 : 0.02));
      for (let i = 0; i < 24; i++) {
        g.rotate((Math.PI * 2) / 24);
        g.beginPath();
        g.moveTo(r * 0.62, 0);
        g.lineTo(r * (i % 2 ? 0.7 : 0.78), 0);
        g.stroke();
      }
      // A six-pointed sigil in the middle.
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const b = ((i + 2) / 6) * Math.PI * 2;
        g.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
        g.lineTo(Math.cos(b) * r * 0.3, Math.sin(b) * r * 0.3);
      }
      g.stroke();
      if (world.duty.sealed && active) {
        g.rotate(-now * 0.16);
        g.strokeStyle = shade(pal.accent, 0.2, 0.35 + Math.sin(now * 3) * 0.1);
        g.lineWidth = 0.18;
        g.setLineDash([0.6, 0.4]);
        g.beginPath();
        g.arc(0, 0, r - 0.35, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      g.restore();
    }
  }

  private drawWalls(world: World, x0: number, y0: number, x1: number, y1: number): void {
    const g = this.g;
    const pal = world.theme.palette;
    const top = shade(pal.wallTop, -0.5);
    const topHi = shade(pal.wallTop, -0.05);
    const face = shade(pal.wallTop, -0.6);
    const rim = shade(pal.accent, 0.3, 0.22);
    for (const t of this.wallTiles) {
      if (t.x < x0 || t.x > x1 || t.y < y0 || t.y > y1) continue;
      g.fillStyle = top;
      g.fillRect(t.x - 0.01, t.y - 0.01, 1.02, 1.02);
      if (t.face) {
        const grad = g.createLinearGradient(0, t.y + 0.45, 0, t.y + 1);
        grad.addColorStop(0, face);
        grad.addColorStop(1, shade(pal.wall, 0.05));
        g.fillStyle = grad;
        g.fillRect(t.x - 0.01, t.y + 0.45, 1.02, 0.56);
        g.fillStyle = topHi;
        g.fillRect(t.x - 0.01, t.y + 0.4, 1.02, 0.06);
      }
      g.fillStyle = rim;
      if (t.n) g.fillRect(t.x, t.y, 1, 0.05);
      if (t.e) g.fillRect(t.x + 0.95, t.y, 0.05, t.face ? 0.45 : 1);
      if (t.w) g.fillRect(t.x, t.y, 0.05, t.face ? 0.45 : 1);
    }
  }

  private drawGates(world: World, now: number): void {
    const g = this.g;
    const pal = world.theme.palette;
    for (const gate of world.gates) {
      if (gate.open) continue;
      const xs = gate.tiles.map((i) => i % world.map.w);
      const ys = gate.tiles.map((i) => Math.floor(i / world.map.w));
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      const w = Math.max(...xs) - x + 1;
      const h = Math.max(...ys) - y + 1;
      const grad = gate.vertical ? g.createLinearGradient(x, 0, x + w, 0) : g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, shade(pal.accent, 0, 0));
      grad.addColorStop(0.5, shade(pal.accent, 0.2, 0.55 + Math.sin(now * 4) * 0.12));
      grad.addColorStop(1, shade(pal.accent, 0, 0));
      g.fillStyle = grad;
      g.fillRect(x, y, w, h);
      g.strokeStyle = shade(pal.accent, 0.5, 0.8);
      g.lineWidth = 0.05;
      for (let i = 0; i < 5; i++) {
        const k = (i / 5 + now * 0.35) % 1;
        g.beginPath();
        if (gate.vertical) {
          g.moveTo(x + w / 2 + Math.sin(now * 3 + i) * 0.15, y + k * h);
          g.lineTo(x + w / 2 - Math.sin(now * 3 + i) * 0.15, y + k * h + 0.5);
        } else {
          g.moveTo(x + k * w, y + h / 2 + Math.sin(now * 3 + i) * 0.15);
          g.lineTo(x + k * w + 0.5, y + h / 2 - Math.sin(now * 3 + i) * 0.15);
        }
        g.stroke();
      }
    }
  }

  private drawBraziers(world: World, now: number, x0: number, y0: number, x1: number, y1: number): void {
    const g = this.g;
    const pal = world.theme.palette;
    for (const [i, l] of world.lights.entries()) {
      if (l.x < x0 || l.x > x1 || l.y < y0 || l.y > y1) continue;
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.beginPath();
      g.ellipse(l.x, l.y + 0.18, 0.42, 0.2, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = shade(pal.wallTop, -0.3);
      g.beginPath();
      g.arc(l.x, l.y, 0.32, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = shade(pal.wallTop, 0.2);
      g.lineWidth = 0.05;
      g.stroke();
      const flick = 0.85 + Math.sin(now * 11 + i * 1.7) * 0.08 + Math.sin(now * 23 + i) * 0.05;
      const flame = g.createRadialGradient(l.x, l.y - 0.1, 0, l.x, l.y - 0.1, 0.38 * flick);
      flame.addColorStop(0, '#fff6d6');
      flame.addColorStop(0.35, shade(pal.light, 0));
      flame.addColorStop(1, shade(pal.light, 0, 0));
      g.fillStyle = flame;
      g.beginPath();
      g.arc(l.x, l.y - 0.1, 0.38 * flick, 0, Math.PI * 2);
      g.fill();
    }
  }

  private drawLighting(view: View, now: number): void {
    const { world } = view;
    const lg = this.lg;
    const W = this.light.width;
    const H = this.light.height;
    const pal = world.theme.palette;
    const [fr, fg, fb] = rgb(pal.fog);
    lg.globalCompositeOperation = 'source-over';
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, W, H);
    lg.fillStyle = `rgba(${fr}, ${fg}, ${fb}, 0.8)`;
    lg.fillRect(0, 0, W, H);
    lg.globalCompositeOperation = 'destination-out';
    const k = this.zoom * this.dpr;
    const hole = (x: number, y: number, radius: number, strength = 1): void => {
      const s = this.worldToScreen(x, y);
      const px = s.x * this.dpr;
      const py = s.y * this.dpr;
      const r = radius * k;
      if (px < -r || py < -r || px > W + r || py > H + r) return;
      const grad = lg.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(0,0,0,${strength})`);
      grad.addColorStop(0.55, `rgba(0,0,0,${strength * 0.75})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      lg.fillStyle = grad;
      lg.fillRect(px - r, py - r, r * 2, r * 2);
    };
    for (const [i, l] of world.lights.entries()) hole(l.x, l.y, 7.5 * (0.95 + Math.sin(now * 9 + i) * 0.04), 0.95);
    for (const e of world.partyMembers()) if (e.id !== world.meId) hole(e.x, e.y, 8, 0.9);
    hole(view.me.x, view.me.y, 12, 1);
    for (const gate of world.gates) if (!gate.open) hole(gate.center.x, gate.center.y, 4, 0.7);
    for (const room of world.duty.rooms) if (room.kind === 'boss' && room.status === 'active') hole(room.center.x, room.center.y, room.radius + 2, 0.75);
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.light, 0, 0);
    // Warm glow from braziers.
    g.globalCompositeOperation = 'lighter';
    const [lr, lgc, lb] = rgb(pal.light);
    for (const [i, l] of world.lights.entries()) {
      const s = this.worldToScreen(l.x, l.y);
      const r = 4.5 * k * (0.95 + Math.sin(now * 13 + i * 2) * 0.05);
      const px = s.x * this.dpr;
      const py = s.y * this.dpr;
      if (px < -r || py < -r || px > W + r || py > H + r) continue;
      const grad = g.createRadialGradient(px, py, 0, px, py, r);
      grad.addColorStop(0, `rgba(${lr}, ${lgc}, ${lb}, 0.16)`);
      grad.addColorStop(1, `rgba(${lr}, ${lgc}, ${lb}, 0)`);
      g.fillStyle = grad;
      g.fillRect(px - r, py - r, r * 2, r * 2);
    }
    g.globalCompositeOperation = 'source-over';
  }

  // ── Telegraphs ───────────────────────────────────────────────────────────────────────────

  private entityPos(view: View, id: number): { x: number; y: number } | null {
    if (id === view.world.meId) return view.me;
    const e = view.world.ents.get(id);
    return e ? { x: e.x, y: e.y } : null;
  }

  private shapePath(s: Shape, scale = 1): Path2D {
    const p = new Path2D();
    switch (s.kind) {
      case 'circle':
        p.arc(s.x, s.y, Math.max(0.01, s.radius * scale), 0, Math.PI * 2);
        break;
      case 'donut': {
        // Fills outward from the edge of the safe middle, where it matters.
        const reach = Math.min(s.radius, s.inner + 16);
        const outer = s.inner + (reach - s.inner) * scale;
        p.arc(s.x, s.y, Math.max(0.01, outer), 0, Math.PI * 2);
        p.moveTo(s.x + s.inner, s.y);
        p.arc(s.x, s.y, Math.max(0.01, s.inner), 0, Math.PI * 2, true);
        break;
      }
      case 'cone':
        p.moveTo(s.x, s.y);
        p.arc(s.x, s.y, Math.max(0.01, s.radius * scale), s.dir - s.angle / 2, s.dir + s.angle / 2);
        p.closePath();
        break;
      case 'line': {
        const len = s.length * scale;
        const c = Math.cos(s.dir);
        const sn = Math.sin(s.dir);
        const hw = s.width / 2;
        p.moveTo(s.x - sn * hw, s.y + c * hw);
        p.lineTo(s.x - sn * hw + c * len, s.y + c * hw + sn * len);
        p.lineTo(s.x + sn * hw + c * len, s.y - c * hw + sn * len);
        p.lineTo(s.x + sn * hw, s.y - c * hw);
        p.closePath();
        break;
      }
    }
    return p;
  }

  /** The ground a telegraph marks now: some go with whoever they are on. */
  private markedGround(view: View, t: TelegraphSnap): Shape {
    const { shape } = t;
    const pos = t.follow != null ? this.entityPos(view, t.follow) : null;
    return pos && (shape.kind === 'circle' || shape.kind === 'donut') ? { ...shape, x: pos.x, y: pos.y } : shape;
  }

  /** The edge of ground a foe is about to strike, which stays in sight whatever else is on that ground. */
  private drawTelegraphEdge(view: View, t: TelegraphSnap, now: number): void {
    const g = this.g;
    const full = this.shapePath(this.markedGround(view, t));
    const lw = 2.2 / this.zoom;
    // Dark under it: hardly to be seen on stone, but on burning ground the line would else be lost.
    g.strokeStyle = 'rgba(38, 10, 4, 0.5)';
    g.lineWidth = lw * (t.m ? 2 : 4);
    g.stroke(full);
    if (t.m) {
      g.strokeStyle = 'rgba(255, 130, 80, 0.55)';
      g.lineWidth = lw * 0.8;
      g.stroke(full);
      return;
    }
    g.strokeStyle = 'rgba(255, 140, 60, 0.35)';
    g.lineWidth = lw * 3;
    g.stroke(full);
    g.strokeStyle = `rgba(255, 200, 140, ${0.75 + Math.sin(now * 10) * 0.15})`;
    g.lineWidth = lw;
    g.stroke(full);
  }

  private drawTelegraph(view: View, t: TelegraphSnap, serverNow: number, now: number): void {
    const g = this.g;
    const p = clamp((serverNow - t.start) / Math.max(0.01, t.end - t.start), 0, 1);
    const shape = this.markedGround(view, t);
    const lw = 2.2 / this.zoom;
    switch (t.style) {
      case 'ally':
        // Your party's delayed blasts (meteors, volleys) land here.
        this.drawFriendly(shape, p, 1);
        break;
      case 'aoe': {
        // Its edge comes over what heroes leave on the ground (drawTelegraphEdge).
        if (t.m) {
          // A routine monster swing: a quick, faint warning.
          g.fillStyle = `rgba(255, 80, 40, ${0.1 + p * 0.18})`;
          g.fill(this.shapePath(shape, p), 'evenodd');
          break;
        }
        g.fillStyle = 'rgba(255, 110, 30, 0.2)';
        g.fill(this.shapePath(shape), 'evenodd');
        g.fillStyle = `rgba(255, 150, 60, ${0.18 + p * 0.12})`;
        g.fill(this.shapePath(shape, p), 'evenodd');
        break;
      }
      case 'stack': {
        if (shape.kind !== 'circle') break;
        const r = shape.radius;
        g.fillStyle = 'rgba(255, 214, 80, 0.14)';
        g.beginPath();
        g.arc(shape.x, shape.y, r, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(255, 226, 120, 0.9)';
        g.lineWidth = lw * 1.4;
        g.stroke();
        // Chevrons pointing in.
        g.fillStyle = 'rgba(255, 236, 150, 0.95)';
        const pulse = (now * 1.4) % 1;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const d = r * (1 - pulse * 0.5);
          g.save();
          g.translate(shape.x + Math.cos(a) * d, shape.y + Math.sin(a) * d);
          g.rotate(a + Math.PI);
          g.globalAlpha = 1 - pulse * 0.6;
          g.beginPath();
          g.moveTo(0.45, 0);
          g.lineTo(-0.3, -0.42);
          g.lineTo(-0.1, 0);
          g.lineTo(-0.3, 0.42);
          g.closePath();
          g.fill();
          g.restore();
        }
        g.globalAlpha = 1;
        break;
      }
      case 'spread': {
        if (shape.kind !== 'circle') break;
        const pulse = 0.5 + Math.sin(now * 8) * 0.5;
        g.fillStyle = `rgba(190, 110, 255, ${0.12 + p * 0.1})`;
        g.beginPath();
        g.arc(shape.x, shape.y, shape.radius, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = `rgba(220, 170, 255, ${0.7 + pulse * 0.3})`;
        g.lineWidth = lw * 1.4;
        g.stroke();
        g.setLineDash([0.4, 0.3]);
        g.beginPath();
        g.arc(shape.x, shape.y, shape.radius * (0.4 + p * 0.6), 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
        break;
      }
      case 'buster': {
        if (shape.kind !== 'circle') break;
        g.fillStyle = 'rgba(255, 40, 40, 0.16)';
        g.beginPath();
        g.arc(shape.x, shape.y, shape.radius, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = `rgba(255, 90, 80, ${0.7 + Math.sin(now * 12) * 0.25})`;
        g.lineWidth = lw * 1.6;
        g.stroke();
        // Crosshair marker.
        g.beginPath();
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + now;
          g.moveTo(shape.x + Math.cos(a) * shape.radius * 0.55, shape.y + Math.sin(a) * shape.radius * 0.55);
          g.lineTo(shape.x + Math.cos(a) * shape.radius * 0.95, shape.y + Math.sin(a) * shape.radius * 0.95);
        }
        g.stroke();
        break;
      }
      case 'raidwide': {
        if (shape.kind !== 'circle' || shape.radius <= 0) break;
        // Knockback: arrows streaming outward from the caster.
        g.strokeStyle = 'rgba(140, 210, 255, 0.75)';
        g.lineWidth = lw * 1.5;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          const k = (now * 0.8 + i * 0.13) % 1;
          const d0 = 2.5 + k * 5;
          g.globalAlpha = 1 - k;
          g.beginPath();
          g.moveTo(shape.x + Math.cos(a) * d0, shape.y + Math.sin(a) * d0);
          g.lineTo(shape.x + Math.cos(a) * (d0 + 1.2), shape.y + Math.sin(a) * (d0 + 1.2));
          g.lineTo(shape.x + Math.cos(a + 0.08) * (d0 + 0.8), shape.y + Math.sin(a + 0.08) * (d0 + 0.8));
          g.stroke();
        }
        g.globalAlpha = 1;
        break;
      }
    }
  }

  // ── On the ground, under everyone ────────────────────────────────────────────────────────

  /** What lies on the ground under everyone's feet: the lances of dashes, broken earth, where a blow being wound up will land, the edge of a shelter. */
  private drawGround(view: View, now: number, serverNow: number): void {
    const g = this.g;
    const { world } = view;
    g.save();
    g.clip(this.floorPath);
    for (const f of view.fx.fx) {
      if (now < f.born) continue;
      if (f.quake && now >= f.born + (f.lead ?? 0)) this.felt(view, f);
      if (f.kind === 'dust' || f.kind === 'gale') f.turn ??= this.sweepTurn(view, f);
      drawDuelFx(g, f, this.stands(view, f), now - f.born, now, 'under', f.faint ? OTHERS : 1);
      if (grounded(f)) {
        this.drawOneFx(view, g, f, clamp((now - f.born) / f.life, 0, 1), now);
        continue;
      }
      if (f.kind === 'reprisal') f.turn ??= this.sweepTurn(view, f);
      drawTankFx(g, f, now - f.born, 'under', f.faint ? OTHERS : 1);
    }
    for (const e of world.ents.values()) {
      if (e.spawn.kind !== 'player' || e.snap.d) continue;
      const mine = e.id === world.meId;
      const at = mine ? view.me : e;
      const act = world.acts.get(e.id);
      const skill = act && act.d > 0 && now - act.at < act.d ? SKILLS[act.s ?? ''] : undefined;
      if (skill?.commit) this.drawLanding(skill.gleam?.delivery && act?.g ? skill.gleam.delivery : skill.delivery, at.x, at.y, at.f, e.spawn.radius, (now - (act?.at ?? now)) / (act?.d || 1), mine);
      const left = statusLeft(e.snap, 'shieldsUp', this.snapAge(e, serverNow));
      if (left > 0) drawDome(g, at.x, at.y, DOME, 'under', SHIELDS_UP_SECS - left, now, auraStrength(SHIELDS_UP_SECS - left, left));
    }
    g.restore();
    // In the air, over walls and all, but behind him.
    for (const f of view.fx.fx) if (f.kind === 'comet' && now >= f.born) drawComet(g, f, now - f.born, f.faint ? OTHERS : 1);
  }

  /** Where an effect is now: where it went off, or with whoever it goes with. */
  private stands(view: View, f: Fx): { x: number; y: number } {
    return (f.follow != null && this.entityPos(view, f.follow)) || f;
  }

  /** The ground shakes as a blow falls on it, once. */
  private felt(view: View, f: Fx): void {
    const x = f.kind === 'vault' ? f.x2 : f.x;
    const y = f.kind === 'vault' ? f.y2 : f.y;
    if (Math.hypot(view.me.x - x, view.me.y - y) < FELT) this.shake((f.quake ?? 0) * (f.faint ? 0.5 : 1));
    f.quake = 0;
  }

  /** How long ago (seconds) the latest snapshot of an entity was taken. */
  private snapAge(e: ClientEntity, serverNow: number): number {
    const last = e.samples[e.samples.length - 1];
    return last ? serverNow - last.t : 0;
  }

  /** Where a skill a hero is committed to will strike, filling up to its edge as it comes. Someone else's sweep is left out: only they steer it. */
  private drawLanding(d: Delivery, x: number, y: number, f: number, radius: number, p: number, mine: boolean): void {
    if (d.kind === 'self') this.drawFriendly({ kind: 'circle', x, y, radius: d.radius }, p, mine ? 1 : OTHERS);
    else if (d.kind === 'arc' && mine) this.drawFriendly({ kind: 'cone', x, y, dir: f, angle: d.angle, radius: d.radius + radius }, p, 0.75);
  }

  /** The mark of a party's own blow about to land: `p` (0 to 1) of the way there. */
  private drawFriendly(shape: Shape, p: number, strength: number): void {
    const g = this.g;
    const full = this.shapePath(shape);
    const was = g.globalAlpha;
    g.globalAlpha = was * strength;
    g.fillStyle = 'rgba(120, 200, 255, 0.12)';
    g.fill(full);
    g.fillStyle = `rgba(160, 220, 255, ${0.1 + p * 0.15})`;
    g.fill(this.shapePath(shape, p));
    g.strokeStyle = 'rgba(190, 230, 255, 0.75)';
    g.lineWidth = 2.2 / this.zoom;
    g.setLineDash([0.4, 0.25]);
    g.stroke(full);
    g.setLineDash([]);
    g.globalAlpha = was;
  }

  // ── Entities ─────────────────────────────────────────────────────────────────────────────

  /** How an entity is off the ground now, in `this.pose`: thrown, leaping, or falling from where it was last seen. */
  private raise(world: World, e: ClientEntity, now: number): FlightPose {
    const p = this.pose;
    const f = world.flights.get(e.id);
    if (f) flightPose(f, now, p);
    else {
      p.z = 0;
      p.tilt = 0;
      p.stretch = 1;
    }
    const was = this.aloft.get(e.id);
    if (was) p.z = Math.max(p.z, dropping(was.z, now - was.at));
    if (p.z > 0) {
      if (was) {
        was.z = p.z;
        was.at = now;
      } else this.aloft.set(e.id, { z: p.z, at: now });
    } else if (was) this.aloft.delete(e.id);
    return p;
  }

  private drawEntities(view: View, now: number, serverNow: number): void {
    const { world } = view;
    const list: ClientEntity[] = [];
    for (const e of world.ents.values()) {
      if (e.id === world.meId) {
        e.x = view.me.x;
        e.y = view.me.y;
        e.f = view.me.f;
      }
      if (e.removed && (!e.diedAt || now - e.diedAt > 0.7)) continue;
      if (e.samples.length === 0 && e.id !== world.meId) continue;
      list.push(e);
    }
    list.sort((a, b) => a.y - b.y);
    this.engaged = list.filter((e) => e.spawn.team === 'enemy' && !e.diedAt && e.snap.t !== undefined).map((e) => ({ x: e.x, y: e.y }));
    const g = this.g;
    const opening = openingOf(world.hotbar);
    // Shadows and rings first so bodies sit on top.
    for (const e of list) {
      const r = e.spawn.radius;
      const sp = spriteFor(e.spawn, world.theme.id);
      const sw = sp.ready ? (sp.def.height * sp.def.w) / sp.def.h : r * 3;
      const footW = Math.min(sw * 0.3, Math.max(r * 1.1, 0.45));
      // Off the ground, its shadow stays there, smaller and paler the higher it goes.
      const { z, tilt } = this.raise(world, e, now);
      const small = shadowScale(z);
      // Lying down, it is as long as they are tall.
      const lies = z > 0 ? 0 : Math.abs(Math.sin(tilt));
      const long = footW + (Math.max(footW, (sp.ready ? sp.def.height : r * 2) * 0.46) - footW) * lies;
      g.fillStyle = sp.def.floats ? `rgba(0,0,0,${0.25 * small})` : `rgba(0,0,0,${0.42 * small})`;
      g.beginPath();
      g.ellipse(e.x, e.y + 0.15, long * small, footW * 0.38 * small, 0, 0, Math.PI * 2);
      g.fill();
      this.drawFlightDust(world, e, footW, now);
      if (e.spawn.kind === 'player' && world.formOf(e.id) && !e.snap.d) this.drawFormGlow(e, now);
      if (e.spawn.team === 'enemy' && !e.diedAt) this.drawTargetCircle(e, view.targetId === e.id, now);
      if (opening && e.spawn.team === 'enemy') this.drawOpening(e, !e.diedAt && inSight(view.me, e) && isFoeOpen(opening, e.snap), world.heldBack(e.id, now), now);
      if (e.id === world.meId) {
        g.strokeStyle = `rgba(255, 224, 140, ${0.6 + Math.sin(now * 3) * 0.15})`;
        g.lineWidth = 0.07;
        g.beginPath();
        g.arc(e.x, e.y, r + 0.28, 0, Math.PI * 2);
        g.stroke();
      }
      if (view.targetId === e.id && e.spawn.team === 'party') {
        g.strokeStyle = 'rgba(255, 214, 110, 0.95)';
        g.lineWidth = 0.08;
        g.setLineDash([0.35, 0.2]);
        g.lineDashOffset = -now;
        g.beginPath();
        g.arc(e.x, e.y, r + 0.38, 0, Math.PI * 2);
        g.stroke();
        g.setLineDash([]);
      }
      if (view.hoverId === e.id && view.targetId !== e.id) {
        g.strokeStyle = 'rgba(255,255,255,0.55)';
        g.lineWidth = 0.05;
        g.beginPath();
        g.arc(e.x, e.y, r + 0.3, 0, Math.PI * 2);
        g.stroke();
      }
    }
    for (const e of list) {
      const fade = e.diedAt && e.spawn.team === 'enemy' ? clamp(1 - (now - e.diedAt) / 0.7, 0, 1) : 1;
      g.globalAlpha = fade;
      const sprite = spriteFor(e.spawn, world.theme.id);
      const player = e.spawn.kind === 'player';
      const age = this.snapAge(e, serverNow);
      const { z, tilt, stretch } = this.raise(world, e, now);
      if (player && !e.snap.d) this.drawAuras(view, e, 'back', age, now);
      const lifted = z > 0 || stretch !== 1 || tilt !== 0;
      const tall = sprite.ready ? sprite.def.height : e.spawn.radius * 2;
      const mid = tall * 0.45;
      // One laid on the ground falls on its back, away from what it faces, and its middle is down there with it.
      const flat = z > 0 ? 0 : Math.abs(Math.sin(tilt));
      const lean = flat ? (Math.cos(e.f) < FLIPS ? tilt : -tilt) : e.id % 2 ? tilt : -tilt;
      const up = flat ? middle(tilt, mid, this.girth(sprite, e)) : mid;
      if (lifted) {
        // The whole body goes up, leaning about its middle; where it stands is still the ground below.
        g.save();
        g.translate(e.x, e.y + 0.15 - z - up);
        g.rotate(lean);
        g.translate(0, mid);
        g.scale(1, stretch);
        g.translate(-e.x, -e.y - 0.15);
      }
      if (sprite.ready) this.drawSprite(view, e, sprite, now);
      else if (player) {
        if (e.id === world.meId && view.rolling) this.drawRolling(e, now);
        else this.drawPlayer(e, now);
      } else if (e.spawn.kind === 'boss') this.drawBoss(view, e, now);
      else this.drawMob(e, now);
      // Flash white when struck (sprites flash their own silhouette).
      const hitAt = world.lastHit.get(e.id);
      if (!sprite.ready && hitAt !== undefined && now - hitAt < 0.12 && !e.diedAt) {
        g.fillStyle = `rgba(255, 255, 255, ${0.55 * (1 - (now - hitAt) / 0.12)})`;
        g.beginPath();
        g.arc(e.x, e.y, e.spawn.radius * (e.spawn.kind === 'boss' ? 0.95 : 1.05), 0, Math.PI * 2);
        g.fill();
      }
      // What a blow leaves on them shows once the blow is seen to land.
      const pending = world.heldBack(e.id, now);
      if (marked(this.dazed, e.id, !player && !e.diedAt && statusLeft(e.snap, 'blinded', age) > 0, pending)) this.drawDazed(e, sprite, now);
      const starry = marked(this.starred, e.id, !e.diedAt && !e.snap.d && stunLeft(e.snap, age) > 0, pending);
      if (starry && !flat) this.drawHeld(e, sprite, age, now);
      if (lifted) {
        g.restore();
        // Its name and health go up with it, or down. It can be picked where it is seen, and where it stands.
        const top = this.tops.get(e.id);
        if (top !== undefined) this.tops.set(e.id, top - z + (e.y + 0.15 - top) * 0.55 * flat);
        const box = this.hitBoxes.get(e.id);
        if (box) {
          box.y0 += flat ? (e.y + 0.15 - box.y0) * 0.5 * flat : -z;
          box.x0 -= mid * 0.6 * flat;
          box.x1 += mid * 0.6 * flat;
        }
      }
      if (!player && fade === 1) {
        /** Where a spot on its body is: `across` from its middle and `high` above its feet, as it stands or lies. */
        const spot = (across: number, high: number): { x: number; y: number } => {
          const h = high - mid;
          return { x: e.x + across * Math.cos(lean) + h * Math.sin(lean), y: e.y + 0.15 - z - up + across * Math.sin(lean) - h * Math.cos(lean) };
        };
        if (marked(this.burning, e.id, statusLeft(e.snap, 'burning', age) > 0, pending)) this.drawFireOn(e, sprite, spot, tall, age, now);
        // Over the head of one that lies there, wherever that is.
        if (starry && flat) {
          const head = spot(0, tall * 0.86);
          drawStunned(g, head.x, head.y - 0.42 - 0.2 * e.spawn.radius, Math.max(0.42, e.spawn.radius * 0.6), now, e.id, stunLeft(e.snap, age));
        }
      } else if (!player) this.burning.delete(e.id);
      g.globalAlpha = 1;
      if (player && !e.snap.d) this.drawAuras(view, e, 'front', age, now);
      if (player && world.formOf(e.id) && !e.snap.d) this.drawEmbers(e, now);
      // Tank-buster markers float above whoever they target.
      for (const t of world.telegraphs) {
        if (t.style !== 'buster' || t.follow !== e.id) continue;
        const p = clamp((serverNow - t.start) / Math.max(0.01, t.end - t.start), 0, 1);
        const y = (this.tops.get(e.id) ?? e.y - e.spawn.radius) - 0.8 - Math.sin(now * 6) * 0.08;
        g.fillStyle = `rgba(255, ${80 + p * 60}, 70, 0.95)`;
        g.beginPath();
        g.moveTo(e.x, y - 0.55);
        g.lineTo(e.x + 0.42, y);
        g.lineTo(e.x, y + 0.55);
        g.lineTo(e.x - 0.42, y);
        g.closePath();
        g.fill();
        g.fillStyle = '#fff';
        g.fillRect(e.x - 0.05, y - 0.3, 0.1, 0.36);
        g.fillRect(e.x - 0.05, y + 0.14, 0.1, 0.1);
      }
    }
  }

  /** Dust as a thrown foe comes down, and as a hero springs into the air. */
  private drawFlightDust(world: World, e: ClientEntity, footW: number, now: number): void {
    const f = world.flights.get(e.id);
    if (!f) return;
    if (f.kind === 'aloft') drawDust(this.g, e.x, e.y + 0.1, 1.1, now - f.at, TAKEOFF_DUST, e.id);
    const landed = sinceTouchdown(f, now);
    if (landed >= 0) drawDust(this.g, e.x, e.y + 0.1, Math.max(0.6, footW * 1.35), landed, LANDING_DUST, e.id);
  }

  /** Those seen with a band of light over their eyes, those with stars over their heads, and those on fire. */
  private dazed = new Set<number>();
  private starred = new Set<number>();
  private burning = new Set<number>();
  /** The foes seen to be open to you, and since when. */
  private open = new Map<number, number>();

  /** The ring at the feet of a foe that is open to your heavy blow, as soon as it is (or as the blow that opens it is seen to land), and no longer. */
  private drawOpening(e: ClientEntity, open: boolean, pending: boolean, now: number): void {
    if (!open) {
      this.open.delete(e.id);
      return;
    }
    const since = this.open.get(e.id);
    if (since === undefined && pending) return;
    if (since === undefined) this.open.set(e.id, now);
    drawOpen(this.g, e.x, e.y + 0.05, e.spawn.radius, now - (since ?? now), now);
  }

  /** Half as thick as a body is, for one that lies on its back. */
  private girth(sprite: Sprite, e: ClientEntity): number {
    const { height, w, h } = sprite.def;
    return sprite.ready ? Math.min(height * 0.3, ((height * w) / h) * 0.24) : e.spawn.radius * 0.7;
  }

  /** Flames on whoever burns, whatever lit them: more of them, and higher, for as long as the fire is fresh. */
  private drawFireOn(e: ClientEntity, sprite: Sprite, spot: (across: number, high: number) => { x: number; y: number }, tall: number, age: number, now: number): void {
    const wide = sprite.ready ? Math.max(e.spawn.radius * 0.7, Math.min(e.spawn.radius * 1.3, ((sprite.def.height * sprite.def.w) / sprite.def.h) * 0.3)) : e.spawn.radius * 0.9;
    const left = statusLeft(e.snap, 'burning', age);
    drawBurning(this.g, spot, wide, tall, now, e.id, statusLeft(e.snap, 'ablaze', age) > 0, clamp(left / 0.3, 0, 1));
  }

  /** Light and sparks over the eyes of a blinded foe. */
  private drawDazed(e: ClientEntity, sprite: Sprite, now: number): void {
    const { eyes, h, height } = sprite.def;
    const at = this.eyes;
    if (!sprite.ready || !eyes || !at) return drawBlinded(this.g, e.x + Math.cos(e.f) * e.spawn.radius * 0.3, e.y - e.spawn.radius * 0.6, clamp(e.spawn.radius * 0.8, 0.42, 0.9), now, e.id);
    drawBlinded(this.g, at.x, at.y, clamp((eyes[2] * height * 1.25) / h, 0.42, 0.9), now, e.id);
  }
  /** Where the eyes of the monster just drawn are, if they are marked. */
  private eyes: { x: number; y: number } | null = null;

  /** Stars going round over someone stunned (or a boss staggered). One thrown into the air shows it well enough. */
  private drawHeld(e: ClientEntity, sprite: Sprite, age: number, now: number): void {
    const left = stunLeft(e.snap, age);
    const top = this.tops.get(e.id) ?? e.y - (sprite.ready ? sprite.def.height : e.spawn.radius);
    drawStunned(this.g, e.x, top + 0.1, Math.max(0.5, e.spawn.radius * 0.85), now, e.id, left);
  }

  /** What stands round a hero for as long as a skill of the Tanks' lasts: a parry's guard, the flames of Deathless, the Guardian's ward and those it shelters. */
  private drawAuras(view: View, e: ClientEntity, layer: 'back' | 'front', age: number, now: number): void {
    const g = this.g;
    const { world } = view;
    const mine = e.id === world.meId;
    // His guard is before him: hidden by his back when he faces away (else it is drawn over the foes pressing on it, drawFx).
    if (layer === 'back' && Math.sin(e.f) < AWAY) this.drawGuardOf(world, e, e, now);
    const deathless = statusLeft(e.snap, 'deathless', age);
    const flight = world.flights.get(e.id);
    if (flight?.kind === 'aloft' && layer === 'back') drawPlunge(g, e.x, e.y, this.aloft.get(e.id)?.z ?? 0, flight.high, (now - flight.at) / flight.secs, mine ? 1 : OTHERS);
    if (deathless > 0) drawDeathless(g, e.x, e.y, layer, DEATHLESS_SECS - deathless, now, e.id, statusLeft(e.snap, 'unbound', age) > 0, auraStrength(DEATHLESS_SECS - deathless, deathless) * (mine ? 1 : 0.8));
    const shield = statusLeft(e.snap, 'shieldsUp', age);
    if (shield > 0) drawWard(g, e.x, e.y + 0.15, this.heights.get(e.id) ?? 2.15, layer, SHIELDS_UP_SECS - shield, now, auraStrength(SHIELDS_UP_SECS - shield, shield) * (mine ? 1 : 0.8));
    if (layer === 'front' && statusLeft(e.snap, 'sheltered', age) >= 0) drawSheltered(g, e.x, e.y, now, e.id, mine ? 1 : 0.7);
    const tempo = statusLeft(e.snap, 'twinTempo', age);
    if (layer === 'back' && tempo > 0) drawTempoSign(g, e.x, e.y + 0.12, now, auraStrength(TEMPO_SECS - tempo, tempo) * (mine ? 1 : 0.8));
  }

  /**
   * What a skill of the Duelists' does to the weapon itself, for as long as it lasts: the giant lance
   * of light of Wyrm's Reach, an edge of crimson for Twin Tempo, the fire of Kindle, and the sparks of it
   * on friends. It lies along the weapon as the frame `f` shows it, scaled and placed as that is.
   */
  private drawOnWeapon(world: World, e: ClientEntity, chibi: ChibiAnim, f: ChibiFrame, feetY: number, flip: boolean, now: number): void {
    const lines = f.held;
    const all = e.snap.s;
    if (!lines?.length || !all?.length) return;
    const age = this.snapAge(e, world.serverNow());
    const reach = statusLeft(e.snap, 'wyrmsReach', age);
    const tempo = statusLeft(e.snap, 'twinTempo', age);
    const kindle = statusLeft(e.snap, 'kindle', age);
    const embers = statusLeft(e.snap, 'embers', age);
    if (Math.max(reach, tempo, kindle, embers) <= 0) return;
    const g = this.g;
    const k = chibi.hero.scale;
    const side = flip ? -k : k;
    const strength = e.id === world.meId ? 1 : 0.75;
    for (const [i, l] of lines.entries()) {
      const line: Held = { butt: { x: e.x + l.butt.x * side, y: feetY + l.butt.y * k }, tip: { x: e.x + l.tip.x * side, y: feetY + l.tip.y * k } };
      if (tempo > 0) drawTempoEdge(g, line, auraStrength(TEMPO_SECS - tempo, tempo) * strength);
      if (i > 0) break;
      if (reach > 0) {
        const since = REACH_SECS - reach;
        const full = LANCE_LONG / (longest(chibi) * k);
        drawLanceOfLight(g, line, 1 + Math.max(0, full - 1) * clamp(since / LANCE_GROWS, 0, 1) ** 0.6, now, auraStrength(since, reach) * strength);
      }
      if (kindle > 0) drawKindled(g, line, now, e.id, auraStrength(KINDLE_SECS - kindle, kindle) * strength);
      else if (embers > 0) drawShared(g, line, now, e.id, auraStrength(KINDLE_SECS - embers, embers) * strength);
    }
  }

  /** The guard of a hero holding a parry, if they are. */
  private drawGuardOf(world: World, e: ClientEntity, at: { x: number; y: number; f: number }, now: number): void {
    const guard = world.guards.get(e.id);
    const act = world.acts.get(e.id);
    if (!guard || !act || now - act.at >= act.d) return;
    drawGuard(this.g, at.x, at.y, { f: at.f, age: now - guard.at, left: act.at + act.d - now, heat: parryHeat(guard.kept, e.snap.mh), since: now - guard.hitAt, now }, e.id === world.meId ? 1 : 0.75);
  }

  /** The colour a hero nothing can hurt is outlined in, if they are one: crimson for Deathless, gold for Shield's Up!. */
  private wardColor(e: ClientEntity, serverNow: number): { color: string; strength: number } | null {
    const age = this.snapAge(e, serverNow);
    const deathless = statusLeft(e.snap, 'deathless', age);
    if (deathless > 0) return { color: '#ff2f52', strength: auraStrength(1, deathless) };
    const shield = statusLeft(e.snap, 'shieldsUp', age);
    return shield > 0 ? { color: '#ffd46a', strength: auraStrength(1, shield) } : null;
  }

  /** A pool of firelight under a hero who has taken a form (the Firebeast). */
  private drawFormGlow(e: ClientEntity, now: number): void {
    const g = this.g;
    const flicker = 0.85 + Math.sin(now * 17 + e.id) * 0.08 + Math.sin(now * 29) * 0.06;
    const r = 1.5 * flicker;
    g.save();
    g.translate(e.x, e.y + 0.15);
    g.scale(1, 0.42);
    const glow = g.createRadialGradient(0, 0, 0, 0, 0, r);
    glow.addColorStop(0, 'rgba(255, 214, 120, 0.55)');
    glow.addColorStop(0.45, 'rgba(255, 110, 30, 0.35)');
    glow.addColorStop(1, 'rgba(200, 40, 10, 0)');
    g.fillStyle = glow;
    g.beginPath();
    g.arc(0, 0, r, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  /** Embers rising off a hero who has taken a form. */
  private drawEmbers(e: ClientEntity, now: number): void {
    const g = this.g;
    const top = this.tops.get(e.id) ?? e.y - 2;
    const height = Math.max(1.2, e.y - top + 0.4);
    for (let i = 0; i < 10; i++) {
      const seed = i * 2.399 + e.id;
      const k = (now * (0.55 + (i % 3) * 0.18) + i * 0.137) % 1;
      const x = e.x + Math.sin(seed * 3.1) * 0.55 + Math.sin(now * 3 + seed) * 0.12 * k;
      const y = e.y + 0.1 - k * height;
      const a = (1 - k) * 0.9;
      g.fillStyle = i % 3 === 0 ? `rgba(255, 236, 160, ${a})` : `rgba(255, ${120 + (i % 4) * 25}, 40, ${a})`;
      const size = 0.05 + (1 - k) * 0.05;
      g.fillRect(x - size / 2, y - size / 2, size, size);
    }
  }

  private drawTargetCircle(e: ClientEntity, targeted: boolean, now: number): void {
    const g = this.g;
    const r = e.spawn.radius + 0.15;
    const big = e.spawn.kind === 'boss' || e.spawn.mob === 'elite';
    g.save();
    g.translate(e.x, e.y);
    g.rotate(e.f);
    g.strokeStyle = targeted ? 'rgba(255, 110, 90, 0.95)' : big ? 'rgba(255, 150, 120, 0.45)' : 'rgba(255, 150, 120, 0.25)';
    g.lineWidth = targeted ? 0.08 : 0.05;
    g.beginPath();
    g.arc(0, 0, r, 0.25, Math.PI * 2 - 0.25);
    g.stroke();
    // Front arrow.
    g.fillStyle = g.strokeStyle;
    g.beginPath();
    g.moveTo(r + 0.35, 0);
    g.lineTo(r - 0.02, -0.24);
    g.lineTo(r - 0.02, 0.24);
    g.closePath();
    g.fill();
    if (big) {
      // Flank and rear boundaries, for positional attacks.
      g.lineWidth = 0.05;
      for (const a of [Math.PI / 4, -Math.PI / 4, (Math.PI * 3) / 4, (-Math.PI * 3) / 4]) {
        g.beginPath();
        g.moveTo(Math.cos(a) * (r - 0.25), Math.sin(a) * (r - 0.25));
        g.lineTo(Math.cos(a) * (r + 0.25), Math.sin(a) * (r + 0.25));
        g.stroke();
      }
    }
    if (targeted) {
      g.rotate(now * 0.8);
      g.setLineDash([0.3, 0.25]);
      g.beginPath();
      g.arc(0, 0, r + 0.25, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    g.restore();
  }

  /**
   * Draws an entity standing at its position, facing its heading. Heroes are chibis (drawChibi). A
   * monster or boss shows an animation frame once its frames are built, otherwise its still
   * artwork with a little bob; it flashes white when struck and sinks when it dies.
   */
  private drawSprite(view: View, e: ClientEntity, sp: Sprite, now: number): void {
    const g = this.g;
    const def = sp.def;
    const H = def.height;
    const W = (H * def.w) / def.h;
    let m = this.motion.get(e.id);
    if (!m) {
      m = { x: e.x, y: e.y, speed: 0, phase: 0, facing: 'side' };
      this.motion.set(e.id, m);
    }
    const step = Math.hypot(e.x - m.x, e.y - m.y) / this.frameDt;
    m.speed += (Math.min(step, 20) - m.speed) * 0.25;
    m.x = e.x;
    m.y = e.y;
    if (sp.chibi?.views.side) return this.drawChibi(view, e, sp, sp.chibi, m, now);
    const moving = m.speed > 0.6;
    const anim = sp.anim;
    const flip = Math.cos(e.f) < FLIPS;
    const sink = e.diedAt ? clamp((now - e.diedAt) / 0.7, 0, 1) : 0;
    const hitAt = view.world.lastHit.get(e.id);
    const flash = hitAt !== undefined && now - hitAt < 0.1 && !e.diedAt ? (e.spawn.kind === 'boss' ? 0.35 : 0.6) * (1 - (now - hitAt) / 0.1) : 0;
    const dy = (-H * def.ay) / def.h;
    let feetY: number;
    let eyes = def.eyes && { x: def.eyes[0], y: def.eyes[1] };

    g.save();
    if (anim) {
      // Strides advance with distance travelled: a full stride every ~1.2 body heights.
      if (moving) m.phase += (this.frameDt * m.speed * Math.PI * 2) / Math.max(1.6, H * 1.2);
      const { clip, frame } = this.animState(view, e, anim, m.phase, now, moving);
      feetY = e.y + 0.15 - (def.floats ? 0.25 : 0);
      const k = anim.scale;
      eyes = anim.eyes?.[clip][frame] ?? eyes;
      g.translate(e.x, feetY);
      if (flip) g.scale(-1, 1);
      g.scale(1, 1 - sink * 0.45);
      g.imageSmoothingEnabled = false;
      const ox = -anim.ax * k;
      const oy = -anim.ay * k;
      const fx = frame * anim.fw;
      const fy = anim.rows[clip] * anim.fh;
      g.drawImage(anim.atlas, fx, fy, anim.fw, anim.fh, ox, oy, anim.fw * k, anim.fh * k);
      if (flash > 0) {
        g.globalAlpha *= flash;
        g.drawImage(this.whiteFrame(anim.atlas, fx, fy, anim.fw, anim.fh), 0, 0, anim.fw, anim.fh, ox, oy, anim.fw * k, anim.fh * k);
      }
    } else {
      if (moving) m.phase += this.frameDt * (6 + m.speed * 1.2);
      const bob = moving ? Math.abs(Math.sin(m.phase)) * Math.min(H, 2.5) * 0.05 : 0;
      const breathe = moving ? 0 : Math.sin(now * 2.2 + e.id) * 0.012;
      feetY = e.y + 0.15 - bob - (def.floats ? 0.25 + Math.sin(now * 2 + e.id) * 0.15 : 0);
      g.translate(e.x, feetY);
      g.rotate(moving ? Math.sin(m.phase) * 0.05 : 0);
      if (flip) g.scale(-1, 1);
      g.scale(1, (1 + breathe) * (1 - sink * 0.45));
      g.imageSmoothingEnabled = false;
      const dx = (-W * def.ax) / def.w;
      g.drawImage(sp.img, dx, dy, W, H);
      if (sp.white && flash > 0) {
        g.globalAlpha *= flash;
        g.drawImage(sp.white, dx, dy, W, H);
      }
    }
    g.restore();

    this.tops.set(e.id, feetY + dy * (1 - sink * 0.45));
    this.eyes = eyes ? { x: e.x + ((flip ? -1 : 1) * (eyes.x - def.ax) * H) / def.h, y: feetY + ((eyes.y - def.ay) * H) / def.h } : null;
    this.hitBoxes.set(e.id, { x0: e.x - W * 0.28, x1: e.x + W * 0.28, y0: feetY + dy * 0.9, y1: e.y + 0.3 });
  }

  /** Toward the viewer, away or side on by heading (with hysteresis), if that view is painted yet. */
  private turnTo(e: ClientEntity, m: { facing: Facing }, painted: (f: 'front' | 'back') => boolean): Facing {
    const down = Math.sin(e.f);
    const need = (f: Facing): number => (m.facing === f ? 0.62 : 0.78);
    const want: Facing = down > need('front') ? 'front' : -down > need('back') ? 'back' : 'side';
    m.facing = want;
    return want === 'side' || painted(want) ? want : 'side';
  }

  /**
   * Draws a chibi hero: the frame its state calls for (see chibiState.ts) from the atlas of the
   * view it faces, each frame cropped and placed by its offset from the feet, mirrored to face
   * left. Flashes white when struck, trails after-images while dodging, and shows the fall of the
   * knocked-out clip, darkened, instead of lying a still down.
   */
  private drawChibi(view: View, e: ClientEntity, sp: Sprite, own: ChibiAnim, m: { phase: number; speed: number; facing: Facing }, now: number): void {
    const g = this.g;
    const { world } = view;
    const dead = !!e.snap.d;
    const act = world.acts.get(e.id) ?? null;
    // A hero who has taken a form (the Firebeast) is drawn as the form once its chibi is painted.
    const seen = e.spawn.kind === 'player' ? world.forms.get(e.id) : undefined;
    let chibi = own;
    let show: FormShow | null = null;
    if (seen) {
      const form = formSprite(seen.id)?.chibi;
      const painted = form?.views.side ? form : null;
      show = formShow({ now, seen, act, down: dead, hero: own.hero.timing, form: painted?.hero.timing ?? null, emerge: FORMS[seen.id]?.emerge ?? 0.8 });
      if (show.form && painted) chibi = painted;
    }
    const { hero, views } = chibi;
    const moving = m.speed > 0.6 && !dead;
    const rolling = e.id === world.meId && view.rolling;
    // Strides advance with distance travelled, as for every hero.
    if (rolling) m.phase += this.frameDt * 26;
    else if (moving) m.phase += (this.frameDt * m.speed * Math.PI * 2) / Math.max(1.6, sp.def.height * 1.2);
    const facing = this.turnTo(e, m, (f) => !!views[f]);
    const sheet = views[facing] ?? (views.side as NonNullable<typeof views.side>);
    const flip = facing === 'side' && Math.cos(e.f) < -0.05;
    // A form's transformation, its own blows only, and never a flinch or a kneel (shownClip).
    const pick = shownClip(
      {
        timing: hero.timing,
        now,
        id: e.id,
        down: dead,
        downAt: world.downAt.get(e.id) ?? null,
        complete: world.completedAt !== null || world.duty.phase === 'complete',
        completeAt: world.completedAt,
        act,
        rolling,
        moving,
        phase: m.phase,
        hurtAt: world.hurtAt.get(e.id) ?? null,
        hp: e.snap.hp,
        maxHp: e.snap.mh,
        fighting: this.engaged.some((o) => Math.abs(o.x - e.x) < 16 && Math.abs(o.y - e.y) < 16),
      },
      show,
    );
    this.chibiShown.set(e.id, { ...pick, view: facing, flip, sprite: hero.id });
    const clipFrames = sheet.frames[pick.clip];
    const f = (clipFrames[pick.frame] ?? clipFrames[0] ?? sheet.frames.idle[0]) as ChibiFrame;
    const hitAt = world.lastHit.get(e.id);
    const flash = hitAt !== undefined && now - hitAt < 0.1 && !e.diedAt && !dead ? 0.6 * (1 - (now - hitAt) / 0.1) : 0;
    const k = hero.scale;
    const feetY = e.y + 0.15;
    const ox = f.ox * k;
    const oy = f.oy * k;
    // Turned away, they hold it before them, out of our sight.
    const behind = facing === 'back';
    if (!dead && behind) this.drawOnWeapon(world, e, chibi, f, feetY, flip, now);

    g.save();
    g.translate(e.x, feetY);
    if (flip) g.scale(-1, 1);
    g.imageSmoothingEnabled = false;
    if (dead) {
      g.drawImage(this.tintFrame(sheet.atlas, f.sx, f.sy, f.w, f.h, 'source-atop', 'rgba(8, 6, 14, 0.35)'), 0, 0, f.w, f.h, ox, oy, f.w * k, f.h * k);
    } else {
      if (rolling) {
        // A dash: two fading after-images trail behind (above when running toward the viewer).
        const trail = facing === 'side' ? [-1, 0] : facing === 'front' ? [0, -1] : [0, 1];
        for (const [back, a] of [[1.1, 0.18], [0.55, 0.32]] as const) {
          g.globalAlpha = a;
          g.drawImage(sheet.atlas, f.sx, f.sy, f.w, f.h, ox + trail[0]! * back, oy + trail[1]! * back * 0.7, f.w * k, f.h * k);
        }
        g.globalAlpha = 1;
      }
      const ward = this.wardColor(e, world.serverNow());
      if (ward) {
        const lit = this.tintFrame(sheet.atlas, f.sx, f.sy, f.w, f.h, 'source-in', ward.color);
        g.globalAlpha = 0.85 * ward.strength;
        const w = 1.6 / this.zoom;
        for (const [dx, dy] of OUTLINE) g.drawImage(lit, 0, 0, f.w, f.h, ox + dx * w, oy + dy * w, f.w * k, f.h * k);
        g.globalAlpha = 1;
      }
      g.drawImage(sheet.atlas, f.sx, f.sy, f.w, f.h, ox, oy, f.w * k, f.h * k);
      if (flash > 0) {
        g.globalAlpha *= flash;
        g.drawImage(this.whiteFrame(sheet.atlas, f.sx, f.sy, f.w, f.h), 0, 0, f.w, f.h, ox, oy, f.w * k, f.h * k);
      }
    }
    g.restore();
    if (!dead && !behind) this.drawOnWeapon(world, e, chibi, f, feetY, flip, now);

    // Name tags and picking follow the standing figure (its idle pose in this view), or the fallen one.
    const body = (dead ? f : sheet.frames.idle[0]) ?? f;
    const left = flip ? -(body.ox + body.w) : body.ox;
    this.tops.set(e.id, feetY + body.oy * k);
    this.heights.set(e.id, -body.oy * k);
    this.hitBoxes.set(e.id, { x0: e.x + left * k, x1: e.x + (left + body.w) * k, y0: feetY + body.oy * k, y1: e.y + 0.3 });
  }

  /**
   * Which clip and frame an entity shows: its attack or skill while one plays out (winding up for
   * as long as the server said, then the blow or the release), otherwise running, a battle stance
   * near a fight, or idling.
   */
  private animState(view: View, e: ClientEntity, anim: SpriteAnim, phase: number, now: number, moving: boolean): { clip: Clip; frame: number } {
    const len = anim.lengths;
    if (e.diedAt) return { clip: 'idle', frame: 0 };
    // In the air it runs on nothing.
    const flight = view.world.flights.get(e.id);
    if (flight?.kind === 'thrown' && now - flight.at < flight.secs) return { clip: 'move', frame: Math.floor(now * 2.2 * len.move) % len.move };
    const act = view.world.acts.get(e.id);
    if (act) {
      const t = now - act.at;
      if (act.k === 'atk') {
        const wind = Math.max(act.d, 0.08);
        if (t >= 0 && t < wind) return { clip: 'action', frame: Math.min(anim.windup - 1, Math.floor((t / wind) * anim.windup)) };
        const blow = len.action - anim.windup;
        const r = (t - wind) / anim.strike;
        if (r >= 0 && r < 1) return { clip: 'action', frame: anim.windup + Math.min(blow - 1, Math.floor(r * blow)) };
      } else {
        const charge = Math.max(act.d, 0.15);
        // Gathering power loops its later frames for as long as the wind-up lasts.
        if (t >= 0 && t < charge) return { clip: 'skill', frame: t < 0.1 || anim.charge < 2 ? 0 : 1 + (Math.floor((t - 0.1) / 0.12) % (anim.charge - 1)) };
        const rel = len.skill - anim.charge;
        const r = (t - charge) / anim.release;
        if (r >= 0 && r < 1) return { clip: 'skill', frame: anim.charge + Math.min(rel - 1, Math.floor(r * rel)) };
      }
    }
    // (One that a gale drags along does not run there.)
    if (moving && !view.world.sliding(e.id)) return { clip: 'move', frame: Math.floor((phase / (Math.PI * 2)) * len.move) % len.move };
    // Stunned, it does not so much as shift its feet.
    if (stunLeft(e.snap, this.snapAge(e, view.world.serverNow())) > 0) return { clip: 'idle', frame: 0 };
    const offset = e.id * 0.37;
    const fighting = e.spawn.team === 'enemy' ? e.snap.t !== undefined : this.engaged.some((o) => Math.abs(o.x - e.x) < 16 && Math.abs(o.y - e.y) < 16);
    if (fighting) return { clip: 'battle', frame: Math.floor((now / 0.8 + offset) * len.battle) % len.battle };
    return { clip: 'idle', frame: Math.floor((now / 1.4 + offset) * len.idle) % len.idle };
  }

  /** One atlas frame as a white silhouette, for the hit flash. */
  private whiteFrame(atlas: HTMLCanvasElement, fx: number, fy: number, fw: number, fh: number): HTMLCanvasElement {
    return this.tintFrame(atlas, fx, fy, fw, fh, 'source-in', '#fff');
  }

  /** One atlas frame, at the scratch canvas's top-left, filled with `color` composited by `op`. */
  private tintFrame(atlas: HTMLCanvasElement, fx: number, fy: number, fw: number, fh: number, op: GlobalCompositeOperation, color: string): HTMLCanvasElement {
    let c = this.flashCanvas;
    if (!c) {
      c = document.createElement('canvas');
      this.flashCanvas = c;
    }
    if (c.width < fw || c.height < fh) {
      c.width = Math.max(c.width, fw);
      c.height = Math.max(c.height, fh);
    }
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.globalCompositeOperation = 'copy';
    g.drawImage(atlas, fx, fy, fw, fh, 0, 0, fw, fh);
    g.globalCompositeOperation = op;
    g.fillStyle = color;
    g.fillRect(0, 0, fw, fh);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  /** You, mid-roll: a tucked, spinning silhouette. */
  private drawRolling(e: ClientEntity, now: number): void {
    const g = this.g;
    const color = ROLES[(e.spawn.role ?? 'tank') as RoleId].color;
    g.save();
    g.translate(e.x, e.y);
    g.rotate(now * 20);
    g.globalAlpha *= 0.85;
    g.fillStyle = shade(color, 0.2);
    g.beginPath();
    g.ellipse(0, 0, e.spawn.radius * 0.9, e.spawn.radius * 0.7, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 0.06;
    g.beginPath();
    g.arc(0, 0, e.spawn.radius * 0.55, 0, Math.PI * 1.2);
    g.stroke();
    g.restore();
  }

  private drawProjectiles(view: View, serverNow: number, now: number): void {
    const g = this.g;
    const dt = clamp(serverNow - view.world.projectileTime, 0, 0.25);
    for (const pr of view.world.projectiles) {
      const x = pr.x + Math.cos(pr.d) * pr.s * dt;
      const y = pr.y + Math.sin(pr.d) * pr.s * dt;
      g.save();
      g.translate(x, y);
      g.rotate(pr.d);
      switch (pr.k) {
        case 'arrow':
          g.strokeStyle = `hsla(${pr.h}, 40%, 85%, 0.5)`;
          g.lineWidth = 0.05;
          g.beginPath();
          g.moveTo(-1.6, 0);
          g.lineTo(-0.5, 0);
          g.stroke();
          g.strokeStyle = '#e9dcc0';
          g.lineWidth = 0.07;
          g.beginPath();
          g.moveTo(-0.6, 0);
          g.lineTo(0.25, 0);
          g.stroke();
          g.fillStyle = '#f4f4f4';
          g.beginPath();
          g.moveTo(0.4, 0);
          g.lineTo(0.18, -0.1);
          g.lineTo(0.18, 0.1);
          g.fill();
          break;
        case 'bolt':
          g.strokeStyle = `hsla(${pr.h}, 90%, 70%, 0.55)`;
          g.lineWidth = 0.18;
          g.beginPath();
          g.moveTo(-1.1, 0);
          g.lineTo(0.2, 0);
          g.stroke();
          g.strokeStyle = '#fff3dc';
          g.lineWidth = 0.08;
          g.beginPath();
          g.moveTo(-0.3, 0);
          g.lineTo(0.3, 0);
          g.stroke();
          break;
        case 'axe':
        case 'shield': {
          g.rotate(now * 18);
          g.fillStyle = pr.k === 'axe' ? '#dfe6ef' : '#7fa8e6';
          g.strokeStyle = 'rgba(0,0,0,0.6)';
          g.lineWidth = 0.05;
          g.beginPath();
          if (pr.k === 'axe') {
            g.moveTo(0.5, 0);
            g.lineTo(-0.2, -0.35);
            g.lineTo(-0.35, 0);
            g.lineTo(-0.2, 0.35);
            g.closePath();
            g.fill();
            g.stroke();
          } else {
            // A heater shield with the Guardian's crimson cross.
            const k = pr.r * 0.75;
            g.moveTo(-k, -k * 1.1);
            g.lineTo(k, -k * 1.1);
            g.quadraticCurveTo(k * 1.05, k * 0.4, 0, k * 1.35);
            g.quadraticCurveTo(-k * 1.05, k * 0.4, -k, -k * 1.1);
            g.closePath();
            g.fillStyle = '#6f7a8c';
            g.fill();
            g.stroke();
            g.fillStyle = '#8e1f22';
            g.fillRect(-0.05, -k * 0.9, 0.1, k * 1.9);
            g.fillRect(-k * 0.7, -k * 0.35, k * 1.4, 0.1);
          }
          break;
        }
        case 'wave':
          g.strokeStyle = `hsla(${pr.h}, 90%, 75%, 0.9)`;
          g.lineWidth = 0.22;
          g.beginPath();
          g.arc(-0.4, 0, pr.r + 0.4, -1, 1);
          g.stroke();
          break;
        case 'flame':
          // The Flame Warden's crescent: as wide as it strikes, twice as wide with its Gleam.
          drawFireCrescent(g, pr.r, now, pr.i);
          break;
        default: {
          // Orbs, sparks and enemy shots: glowing balls.
          const radius = pr.k === 'orb' ? pr.r + 0.25 : pr.r + 0.15;
          const glow = g.createRadialGradient(0, 0, 0, 0, 0, radius * 1.8);
          const hue = pr.e ? pr.h : pr.h;
          glow.addColorStop(0, pr.e ? '#ffe0e0' : '#ffffff');
          glow.addColorStop(0.35, `hsla(${hue}, 95%, ${pr.e ? 55 : 65}%, 0.95)`);
          glow.addColorStop(1, `hsla(${hue}, 95%, 50%, 0)`);
          g.fillStyle = glow;
          g.beginPath();
          g.arc(0, 0, radius * 1.8, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = `hsla(${hue}, 90%, 70%, 0.35)`;
          g.lineWidth = radius;
          g.beginPath();
          g.moveTo(-radius * 3, 0);
          g.lineTo(-radius, 0);
          g.stroke();
        }
      }
      g.restore();
    }
  }

  private drawReticle(view: View, now: number): void {
    const g = this.g;
    const { aim, me } = view;
    const lw = 1.5 / this.zoom;
    g.strokeStyle = 'rgba(255, 240, 200, 0.18)';
    g.lineWidth = lw;
    g.setLineDash([0.25, 0.25]);
    g.beginPath();
    const a = Math.atan2(aim.y - me.y, aim.x - me.x);
    const len = Math.min(Math.hypot(aim.x - me.x, aim.y - me.y), 7);
    g.moveTo(me.x + Math.cos(a) * 0.8, me.y + Math.sin(a) * 0.8);
    g.lineTo(me.x + Math.cos(a) * len, me.y + Math.sin(a) * len);
    g.stroke();
    g.setLineDash([]);
    g.strokeStyle = 'rgba(255, 236, 180, 0.85)';
    g.lineWidth = lw * 1.4;
    const r = 0.32 + Math.sin(now * 5) * 0.03;
    g.beginPath();
    g.arc(aim.x, aim.y, r, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const b = (i * Math.PI) / 2;
      g.moveTo(aim.x + Math.cos(b) * (r + 0.08), aim.y + Math.sin(b) * (r + 0.08));
      g.lineTo(aim.x + Math.cos(b) * (r + 0.26), aim.y + Math.sin(b) * (r + 0.26));
    }
    g.stroke();
  }

  private drawPlayer(e: ClientEntity, now: number): void {
    const g = this.g;
    const role = (e.spawn.role ?? 'tank') as RoleId;
    const color = ROLES[role].color;
    const r = e.spawn.radius;
    const dead = !!e.snap.d;
    g.save();
    g.translate(e.x, e.y);
    if (dead) {
      g.globalAlpha *= 0.6;
      g.scale(1, 0.55);
    }
    const bob = dead ? 0 : Math.sin(now * 4 + e.id) * 0.02;
    const body = g.createRadialGradient(-r * 0.3, -r * 0.4 + bob, r * 0.1, 0, bob, r);
    body.addColorStop(0, dead ? '#9a9a9a' : shade(color, 0.45));
    body.addColorStop(0.7, dead ? '#5a5a5a' : color);
    body.addColorStop(1, dead ? '#333' : shade(color, -0.45));
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, bob, r, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(10, 12, 20, 0.9)';
    g.lineWidth = 0.07;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 0.035;
    g.beginPath();
    g.arc(0, bob, r * 0.82, Math.PI * 1.1, Math.PI * 1.7);
    g.stroke();
    // Emblem.
    g.save();
    const s = (r * 1.25) / 12;
    g.translate(0, bob);
    g.scale(s, s);
    g.translate(-12, -12);
    g.fillStyle = 'rgba(255, 252, 240, 0.92)';
    g.fill(ROLE_EMBLEMS[role]);
    g.restore();
    if (!dead) {
      // Facing notch.
      g.rotate(e.f);
      g.fillStyle = '#fff6dc';
      g.beginPath();
      g.moveTo(r + 0.24, bob);
      g.lineTo(r - 0.02, -0.15 + bob);
      g.lineTo(r - 0.02, 0.15 + bob);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  private drawMob(e: ClientEntity, now: number): void {
    const g = this.g;
    const kind = (e.spawn.mob ?? 'brute') as MobKind;
    const base = MOB_COLORS[kind];
    const r = e.spawn.radius;
    g.save();
    g.translate(e.x, e.y);
    const body = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.1);
    body.addColorStop(0, shade(base, 0.35));
    body.addColorStop(0.75, base);
    body.addColorStop(1, shade(base, -0.55));
    g.fillStyle = body;
    g.strokeStyle = 'rgba(15, 5, 5, 0.9)';
    g.lineWidth = 0.07;
    g.rotate(e.f);
    g.beginPath();
    switch (kind) {
      case 'brute':
        g.roundRect(-r * 0.9, -r * 0.9, r * 1.8, r * 1.8, r * 0.45);
        break;
      case 'skirmisher':
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2 + now * 2;
          const d = i % 2 ? r * 0.6 : r * 1.05;
          i ? g.lineTo(Math.cos(a) * d, Math.sin(a) * d) : g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        g.closePath();
        break;
      case 'archer':
        g.moveTo(r * 1.05, 0);
        g.lineTo(0, -r * 0.85);
        g.lineTo(-r * 0.95, 0);
        g.lineTo(0, r * 0.85);
        g.closePath();
        break;
      case 'caster':
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        break;
      case 'elite':
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2;
          const d = i % 2 ? r * 0.88 : r * 1.12;
          i ? g.lineTo(Math.cos(a) * d, Math.sin(a) * d) : g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        g.closePath();
        break;
      case 'sentry':
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
          i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        g.closePath();
        break;
    }
    g.fill();
    g.stroke();
    // Details: horns, bow, orb, eye.
    if (kind === 'brute' || kind === 'elite') {
      g.fillStyle = '#e9dcc0';
      for (const sgn of [-1, 1]) {
        g.beginPath();
        g.moveTo(r * 0.55, sgn * r * 0.55);
        g.lineTo(r * 1.25, sgn * r * 0.85);
        g.lineTo(r * 0.75, sgn * r * 0.25);
        g.closePath();
        g.fill();
      }
    }
    if (kind === 'archer') {
      g.strokeStyle = '#e8d9a8';
      g.lineWidth = 0.08;
      g.beginPath();
      g.arc(r * 0.5, 0, r * 0.75, -1.2, 1.2);
      g.stroke();
    }
    if (kind === 'caster' || kind === 'sentry') {
      const orb = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.55);
      orb.addColorStop(0, '#fff');
      orb.addColorStop(0.4, kind === 'caster' ? '#d6a8ff' : '#a8d8ff');
      orb.addColorStop(1, 'rgba(160, 100, 255, 0)');
      g.fillStyle = orb;
      g.beginPath();
      g.arc(0, 0, r * (0.5 + Math.sin(now * 5) * 0.06), 0, Math.PI * 2);
      g.fill();
    }
    // Eyes facing forward.
    g.fillStyle = '#ffe9a0';
    g.beginPath();
    g.arc(r * 0.55, -r * 0.22, r * 0.11, 0, Math.PI * 2);
    g.arc(r * 0.55, r * 0.22, r * 0.11, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  private drawBoss(view: View, e: ClientEntity, now: number): void {
    const g = this.g;
    const pal = view.world.theme.palette;
    const r = e.spawn.radius;
    const casting = !!e.snap.c;
    g.save();
    g.translate(e.x, e.y);
    // Aura.
    const aura = g.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.7);
    aura.addColorStop(0, shade(pal.accent, 0, casting ? 0.35 : 0.18));
    aura.addColorStop(1, shade(pal.accent, 0, 0));
    g.fillStyle = aura;
    g.beginPath();
    g.arc(0, 0, r * 1.7, 0, Math.PI * 2);
    g.fill();
    g.rotate(e.f);
    // Crown of spikes.
    g.fillStyle = shade('#8a2a2a', -0.2);
    g.strokeStyle = 'rgba(10, 4, 4, 0.9)';
    g.lineWidth = 0.08;
    g.beginPath();
    const spikes = 16;
    for (let i = 0; i < spikes * 2; i++) {
      const a = (i / (spikes * 2)) * Math.PI * 2 + Math.sin(now * 0.7) * 0.05;
      const d = i % 2 ? r * 0.92 : r * 1.2;
      i ? g.lineTo(Math.cos(a) * d, Math.sin(a) * d) : g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    }
    g.closePath();
    g.fill();
    g.stroke();
    const body = g.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
    body.addColorStop(0, '#d46a52');
    body.addColorStop(0.6, '#7e2420');
    body.addColorStop(1, '#2a0907');
    g.fillStyle = body;
    g.beginPath();
    g.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = shade(pal.accent, 0.2, 0.75);
    g.lineWidth = 0.1;
    g.beginPath();
    g.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    g.stroke();
    // Inner sigil turning slowly.
    g.save();
    g.rotate(now * 0.6);
    g.strokeStyle = shade(pal.accent, 0.4, 0.6);
    g.lineWidth = 0.06;
    g.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const b = ((i + 1) / 3) * Math.PI * 2;
      g.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
      g.lineTo(Math.cos(b) * r * 0.55, Math.sin(b) * r * 0.55);
    }
    g.stroke();
    g.restore();
    // Eyes.
    const glow = casting ? 1 : 0.75 + Math.sin(now * 3) * 0.15;
    g.fillStyle = `rgba(255, 236, 170, ${glow})`;
    g.shadowColor = '#ffcf6a';
    g.shadowBlur = 12;
    g.beginPath();
    g.ellipse(r * 0.62, -r * 0.24, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
    g.ellipse(r * 0.62, r * 0.24, r * 0.12, r * 0.07, 0, 0, Math.PI * 2);
    g.fill();
    g.shadowBlur = 0;
    g.restore();
  }

  // ── Effects ──────────────────────────────────────────────────────────────────────────────

  private drawFx(view: View, now: number): void {
    const g = this.g;
    const { world } = view;
    for (const e of world.ents.values()) {
      if (e.spawn.kind !== 'player' || e.snap.d) continue;
      const at = e.id === world.meId ? view.me : e;
      if (Math.sin(at.f) >= AWAY) this.drawGuardOf(world, e, at, now);
      const left = statusLeft(e.snap, 'shieldsUp', this.snapAge(e, world.serverNow()));
      if (left <= 0) continue;
      g.save();
      g.clip(this.floorPath);
      drawDome(g, at.x, at.y, DOME, 'over', SHIELDS_UP_SECS - left, now, auraStrength(SHIELDS_UP_SECS - left, left));
      g.restore();
    }
    for (const f of view.fx.fx) {
      if (now < f.born || grounded(f)) continue; // A swing's sweep waits for the weapon to come round.
      const k = clamp((now - f.born) / f.life, 0, 1);
      // What rolls along the floor stops at the walls, before the bodies as behind them.
      const low = f.walled || LOW.has(f.kind);
      if (low) {
        g.save();
        g.clip(this.floorPath);
      }
      this.drawOneFx(view, g, f, k, now);
      if (low) g.restore();
    }
    g.globalAlpha = 1;
  }

  private drawOneFx(view: View, g: CanvasRenderingContext2D, f: Fx, k: number, now: number): void {
    const col = (l: number, a: number): string => `hsla(${f.hue}, 90%, ${l}%, ${a})`;
    const at = f.follow != null ? this.entityPos(view, f.follow) : null;
    const x = at?.x ?? f.x;
    const y = at?.y ?? f.y;
    if (f.kind === 'tempo') f.turn ??= this.sweepTurn(view, f);
    if (drawTankFx(g, f, now - f.born, 'over', f.faint ? OTHERS : 1) || drawDuelFx(g, f, { x, y }, now - f.born, now, 'over', f.faint ? OTHERS : 1)) return;
    switch (f.kind) {
      case 'proj': {
        const px = f.x + (f.x2 - f.x) * k;
        const py = f.y + (f.y2 - f.y) * k;
        const tx = f.x + (f.x2 - f.x) * Math.max(0, k - 0.25);
        const ty = f.y + (f.y2 - f.y) * Math.max(0, k - 0.25);
        g.strokeStyle = col(70, 0.6);
        g.lineWidth = 0.12;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(px, py);
        g.stroke();
        const head = g.createRadialGradient(px, py, 0, px, py, 0.35);
        head.addColorStop(0, 'rgba(255,255,255,0.95)');
        head.addColorStop(0.4, col(65, 0.8));
        head.addColorStop(1, col(60, 0));
        g.fillStyle = head;
        g.beginPath();
        g.arc(px, py, 0.35, 0, Math.PI * 2);
        g.fill();
        break;
      }
      case 'slash': {
        g.strokeStyle = col(80, 1 - k);
        g.lineWidth = 0.14 * (1 - k) + 0.03;
        const a0 = f.seed + k * 2.2;
        g.beginPath();
        g.arc(x, y, f.r * (0.6 + k * 0.4), a0, a0 + 1.6);
        g.stroke();
        break;
      }
      case 'burst': {
        g.globalAlpha = 1 - k;
        g.fillStyle = col(60, 0.15);
        g.strokeStyle = col(75, 0.85);
        g.lineWidth = 0.12;
        g.beginPath();
        g.arc(x, y, f.r * (0.3 + 0.7 * Math.sqrt(k)), 0, Math.PI * 2);
        g.fill();
        g.stroke();
        g.globalAlpha = 1;
        break;
      }
      case 'impact': {
        g.globalAlpha = 1 - k;
        g.strokeStyle = col(70, 0.9);
        g.lineWidth = 0.25 * (1 - k) + 0.04;
        g.beginPath();
        g.arc(x, y, f.r * (0.2 + k), 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
        break;
      }
      case 'shout': {
        g.globalAlpha = 1 - k;
        g.strokeStyle = col(65, 0.8);
        g.lineWidth = 0.1;
        g.beginPath();
        g.arc(x, y, 0.8 + k * f.r, 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
        break;
      }
      case 'heal':
      case 'buff':
      case 'spark': {
        const n = f.kind === 'heal' ? 6 : 8;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + f.seed;
          const d = 0.35 + (f.kind === 'buff' ? 0.25 : 0.15 * Math.sin(f.seed + i));
          const px = x + Math.cos(a) * d;
          const py = y + Math.sin(a) * d * 0.6 - k * 1.3;
          g.fillStyle = f.kind === 'heal' ? `rgba(150, 255, 170, ${1 - k})` : col(75, 1 - k);
          if (f.kind === 'heal') {
            g.fillRect(px - 0.04, py - 0.13, 0.08, 0.26);
            g.fillRect(px - 0.13, py - 0.04, 0.26, 0.08);
          } else {
            g.beginPath();
            g.arc(px, py, 0.06, 0, Math.PI * 2);
            g.fill();
          }
        }
        break;
      }
      case 'arc':
        f.turn ??= this.sweepTurn(view, f);
        this.drawSweep(g, f, x, y, k, col, f.follow === view.world.meId ? 1 : OTHERS);
        break;
      case 'fan':
        this.drawFan(g, f, x, y, k, col);
        break;
      case 'thrust':
        g.save();
        g.translate(x, y);
        g.rotate(f.d ?? 0);
        this.drawLance(g, f, 0.2, f.r, Math.max(0.4, f.a ?? 1), k, f.follow === view.world.meId ? 1 : OTHERS);
        g.restore();
        break;
      case 'gleam': {
        // A white four-pointed star that flares by the hero's weapon hand and folds away.
        const size = f.r * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.08)) * 0.62;
        if (size <= 0) break;
        g.save();
        g.translate(x + 0.5, y - 0.95);
        g.rotate(k * 0.7);
        g.globalAlpha = 1 - k * k;
        const halo = g.createRadialGradient(0, 0, 0, 0, 0, size);
        halo.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
        halo.addColorStop(0.35, 'rgba(235, 243, 255, 0.35)');
        halo.addColorStop(1, 'rgba(220, 235, 255, 0)');
        g.fillStyle = halo;
        g.beginPath();
        g.arc(0, 0, size, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#ffffff';
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const d = i % 2 ? size * 0.14 : size * 1.25;
          g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        g.closePath();
        g.fill();
        g.restore();
        break;
      }
      case 'roll': {
        g.fillStyle = `rgba(200, 190, 170, ${0.35 * (1 - k)})`;
        for (let i = 0; i < 4; i++) {
          const a = f.seed + i * 1.7;
          g.beginPath();
          g.arc(f.x + Math.cos(a) * 0.4 * k, f.y + Math.sin(a) * 0.4 * k + 0.2, 0.15 + k * 0.25, 0, Math.PI * 2);
          g.fill();
        }
        break;
      }
      case 'dash': {
        // A blow that cuts down all in its path leaves a lance of light along it; a leap, a blink or a dash that a wall turned aside a slim streak.
        g.save();
        g.translate(f.x, f.y);
        g.rotate(Math.atan2(f.y2 - f.y, f.x2 - f.x));
        this.drawLance(g, f, -0.5, Math.hypot(f.x2 - f.x, f.y2 - f.y) + 0.3, f.a || 0.55, k, f.follow === view.world.meId || !f.a ? 1 : 0.7);
        g.restore();
        break;
      }
      case 'flame': {
        // A column of fire bursting from the ground, a ring of flame rolling out and embers flung up.
        const ease = 1 - (1 - k) * (1 - k);
        g.save();
        g.translate(x, y);
        g.globalAlpha = 1 - k;
        const ring = g.createRadialGradient(0, 0, f.r * 0.2, 0, 0, f.r * (0.4 + ease * 0.8));
        ring.addColorStop(0, 'rgba(255, 240, 190, 0.85)');
        ring.addColorStop(0.45, 'rgba(255, 140, 40, 0.6)');
        ring.addColorStop(1, 'rgba(190, 30, 10, 0)');
        g.fillStyle = ring;
        g.beginPath();
        g.ellipse(0, 0.1, f.r * (0.4 + ease * 0.8), f.r * (0.4 + ease * 0.8) * 0.45, 0, 0, Math.PI * 2);
        g.fill();
        // Tongues of flame licking up.
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2 + f.seed;
          const px = Math.cos(a) * f.r * 0.35 * (0.4 + ease);
          const tall = (1.4 + Math.sin(f.seed + i * 1.7) * 0.5) * (k < 0.3 ? k / 0.3 : 1 - (k - 0.3) * 0.8);
          const grad = g.createLinearGradient(px, 0, px, -tall);
          grad.addColorStop(0, 'rgba(255, 230, 150, 0.9)');
          grad.addColorStop(0.5, 'rgba(255, 110, 25, 0.7)');
          grad.addColorStop(1, 'rgba(160, 20, 5, 0)');
          g.fillStyle = grad;
          g.beginPath();
          g.moveTo(px - 0.22, 0.05);
          g.quadraticCurveTo(px - 0.18, -tall * 0.5, px + Math.sin(now * 9 + i) * 0.12, -tall);
          g.quadraticCurveTo(px + 0.18, -tall * 0.5, px + 0.22, 0.05);
          g.closePath();
          g.fill();
        }
        // Embers flung out and up.
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2 + f.seed * 1.3;
          const sp = 0.6 + ((f.seed * 7 + i * 13) % 10) / 10;
          const ex = Math.cos(a) * f.r * sp * ease;
          const ey = Math.sin(a) * f.r * sp * ease * 0.5 - ease * (1.2 + (i % 4) * 0.35);
          g.fillStyle = i % 3 ? 'rgba(255, 160, 50, 1)' : 'rgba(255, 240, 180, 1)';
          g.fillRect(ex - 0.05, ey - 0.05, 0.1, 0.1);
        }
        g.restore();
        g.globalAlpha = 1;
        break;
      }
      case 'rift': {
        g.save();
        g.translate(x, y);
        g.rotate(now * 4);
        g.globalAlpha = k < 0.7 ? 1 : (1 - k) / 0.3;
        for (let i = 0; i < 3; i++) {
          g.strokeStyle = col(70 - i * 10, 0.8);
          g.lineWidth = 0.08;
          g.beginPath();
          g.arc(0, 0, f.r * (0.5 + i * 0.25) * (0.4 + k * 0.6), i, i + 4);
          g.stroke();
        }
        g.restore();
        g.globalAlpha = 1;
        break;
      }
    }
  }

  /** Which way the swing a sweep goes with turns on screen, as its hero is seen when it starts. */
  private sweepTurn(view: View, f: Fx): 1 | -1 {
    const { world } = view;
    const e = world.ents.get(f.follow ?? f.by ?? -1);
    const act = e && world.acts.get(e.id);
    if (!e || !act) return 1;
    const chibi = chibiOf(world, e);
    if (!chibi) return 1;
    // (As drawn: a view that has yet to load is stood in for by the side one.)
    const shown = this.chibiShown.get(e.id);
    return swingTurn(chibi.hero, actClip(act), shown?.view ?? 'side', shown?.flip);
  }

  /**
   * A swing's sweep over all it strikes: a crescent moon, `f.r` out and `f.a` round (a full turn for a
   * spin), whipped round to its full reach before its tail catches up. Its bright edge runs just
   * inside the server's sector, so however big it looks it never promises more than it hits. It
   * goes round the way the painted blade does (`f.turn`).
   */
  private drawSweep(g: CanvasRenderingContext2D, f: Fx, x: number, y: number, k: number, col: (l: number, a: number) => string, strength: number): void {
    const sweep = f.a ?? 1.5;
    const spin = sweep > 6;
    const half = sweep / 2;
    // A spin turns steadily; a cut snaps across.
    const lead = -half + sweep * (1 - Math.pow(1 - Math.min(1, k * (spin ? 1.25 : 1.6)), spin ? 1.5 : 2.4));
    const tail = Math.max(-half + sweep * k ** (spin ? 2.8 : 3), lead - Math.PI * 1.75);
    if (lead - tail < 0.02) return;
    const r = f.r;
    const belly = Math.min(r * (spin ? 0.5 : 0.56), r * (lead - tail) * 0.45);
    /** The moon between two depths into its width (0 its edge, 1 its inner curve). */
    const moon = (from: number, to: number): void => fillMoon(g, tail, lead, r, belly, from, to);
    g.save();
    g.translate(x, y);
    g.rotate(f.d ?? 0);
    if (f.turn === -1) g.scale(1, -1);
    g.globalAlpha = (1 - k ** 2) * strength;
    const body = g.createRadialGradient(0, 0, r * 0.4, 0, 0, r);
    const light = lightOf(f);
    body.addColorStop(0, light(48, 0.05, 0));
    body.addColorStop(0.45, light(52, 0.3, 0.2));
    body.addColorStop(0.8, light(62, 0.62, 0.5));
    body.addColorStop(1, light(74, 0.85, 0.9));
    g.fillStyle = body;
    moon(0, 1);
    g.fillStyle = light(82, 0.75, 1);
    moon(0.02, 0.24);
    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
    moon(0.03, 0.12);
    // Sparks thrown off the head, on round the way it was going.
    if (k < 0.75) {
      g.strokeStyle = col(90, 0.9 * (1 - k / 0.75));
      for (let i = 0; i < 6; i++) {
        const roll = (n: number): number => Math.abs(Math.sin(f.seed + i * 12.9 + n * 78.2) * 43758.5) % 1;
        const d = r * (0.72 + 0.26 * roll(1));
        const a = lead + 0.03 + 0.2 * roll(2);
        // A cut's stop where its sector does.
        const end = Math.min(a + 0.06 + 0.2 * roll(4), spin ? Infinity : half);
        if (end <= a) continue;
        g.lineWidth = 0.03 + 0.05 * roll(3);
        g.beginPath();
        g.arc(0, 0, d, a, end);
        g.stroke();
      }
    }
    g.restore();
  }

  /** A spray of shot: a soft fan of light, brightest at the edge of what it strikes, there at once and burning away from one side to the other. */
  private drawFan(g: CanvasRenderingContext2D, f: Fx, x: number, y: number, k: number, col: (l: number, a: number) => string): void {
    const half = (f.a ?? 1.5) / 2;
    const lead = -half + 2 * half * (1 - Math.pow(1 - Math.min(1, k * 1.45), 2));
    const tail = -half + 2 * half * k ** 3;
    const r = f.r;
    g.save();
    g.translate(x, y);
    g.rotate(f.d ?? 0);
    g.globalAlpha = 1 - k * k;
    const grad = g.createRadialGradient(0, 0, r * 0.32, 0, 0, r);
    grad.addColorStop(0, col(55, 0));
    grad.addColorStop(0.6, col(55, 0.25));
    grad.addColorStop(0.85, col(68, 0.64));
    grad.addColorStop(0.95, col(88, 0.96));
    grad.addColorStop(1, col(70, 0));
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, r, tail, lead);
    // The inner edge curls back to a fine point at the tail.
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const a = lead + (tail - lead) * t;
      const inner = r * (0.32 + 0.68 * t * t);
      g.lineTo(Math.cos(a) * inner, Math.sin(a) * inner);
    }
    g.fill();
    g.strokeStyle = col(96, 0.96);
    g.lineWidth = 0.064;
    g.beginPath();
    g.arc(0, 0, r * 0.96, lead - (lead - tail) * 0.58, lead);
    g.stroke();
    g.strokeStyle = col(80, 0.76);
    g.lineWidth = 0.035;
    g.beginPath();
    g.arc(0, 0, r * 0.79, tail, tail + (lead - tail) * 0.72);
    g.stroke();
    g.restore();
  }

  /**
   * A thrust or a cutting dash, along x from `from` to `to` and `width` across: a spearhead of light
   * driven to its full length at once, its tail then running up to its point, with rings of force
   * bursting round it. It keeps within the lane that is struck.
   */
  private drawLance(g: CanvasRenderingContext2D, f: Fx, from: number, to: number, width: number, k: number, strength: number): void {
    const col = (l: number, a: number): string => `hsla(${f.hue}, 90%, ${l}%, ${a})`;
    const tip = from + (to - from) * (1 - 0.5 * (1 - Math.min(1, k * 3)) ** 2);
    const tail = from + (tip - from) * 0.8 * k ** 1.6;
    const L = tip - tail;
    const half = (width / 2) * (1 - k ** 2.5);
    /** A leaf `share` as wide as the whole, broadest near its point. */
    const leaf = (share: number, start: number): void => {
      const w = half * share;
      const a = tail + L * start;
      g.beginPath();
      g.moveTo(a, 0);
      g.quadraticCurveTo(a + (tip - a) * 0.45, -w * 0.45, a + (tip - a) * 0.76, -w);
      g.lineTo(tip, 0);
      g.lineTo(a + (tip - a) * 0.76, w);
      g.quadraticCurveTo(a + (tip - a) * 0.45, w * 0.45, a, 0);
      g.fill();
    };
    g.globalAlpha = (1 - k ** 3) * strength;
    const body = g.createLinearGradient(tail, 0, tip, 0);
    const light = lightOf(f);
    body.addColorStop(0, light(50, 0, 0));
    body.addColorStop(0.5, light(56, 0.45, 0.2));
    body.addColorStop(1, light(70, 0.85, 0.7));
    g.fillStyle = body;
    leaf(1, 0);
    g.fillStyle = light(80, 0.7, 1);
    leaf(0.6, 0.12);
    g.fillStyle = 'rgba(255, 255, 255, 0.95)';
    leaf(0.3, 0.2);
    // Rings of force, seen edge on, opening as it passes.
    g.strokeStyle = col(85, 0.8 * (1 - k));
    for (const [at, size] of [[0.42, 0.8], [0.66, 1]] as const) {
      const px = from + (to - from) * at;
      if (px > tip) continue;
      g.lineWidth = 0.09 * (1 - k) + 0.02;
      g.beginPath();
      g.ellipse(px, 0, 0.12 + 0.12 * k, (width / 2) * size * (0.6 + 0.4 * Math.min(1, k * 2.5)), 0, 0, Math.PI * 2);
      g.stroke();
    }
    // Lines of speed either side.
    g.strokeStyle = col(88, 0.75 * (1 - k));
    g.lineWidth = 0.05;
    g.beginPath();
    for (const [side, a, b] of [[-0.42, 0.15, 0.5], [0.46, 0.3, 0.62], [-0.3, 0.02, 0.24], [0.28, 0.08, 0.3]] as const) {
      g.moveTo(tail + L * a, side * width);
      g.lineTo(tail + L * b, side * width);
    }
    g.stroke();
  }

  // ── Screen-space text ────────────────────────────────────────────────────────────────────

  private drawOverlayText(view: View, now: number, serverNow: number): void {
    const g = this.g;
    const { world } = view;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    for (const e of world.ents.values()) {
      if (e.removed || (e.diedAt && e.spawn.team === 'enemy')) continue;
      if (e.samples.length === 0 && e.id !== world.meId) continue;
      const s = this.worldToScreen(e.x, e.y);
      if (s.x < -100 || s.y < -100 || s.x > this.w + 100 || s.y > this.h + 100) continue;
      const spriteTop = this.tops.get(e.id);
      const top = spriteTop !== undefined ? this.worldToScreen(e.x, spriteTop).y - 6 : s.y - (e.spawn.radius + 0.55) * this.zoom;
      const isEnemy = e.spawn.team === 'enemy';
      const targeted = view.targetId === e.id;
      const boss = e.spawn.kind === 'boss';
      g.font = `${boss ? 700 : 600} ${boss ? 14 : 11.5}px Inter, system-ui, sans-serif`;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.fillStyle = isEnemy ? (targeted ? '#ffd0c4' : '#ff9e8a') : e.id === world.meId ? '#fff0c8' : '#cfe6ff';
      let label = e.spawn.name;
      if (e.snap.d && !isEnemy) label += ' (KO)';
      const engaged = isEnemy && (e.snap.a !== undefined || e.snap.hp < e.snap.mh);
      const showBar = isEnemy && !boss && (engaged || targeted);
      const nameY = showBar ? top - 6 : top;
      g.strokeText(label, s.x, nameY);
      g.fillText(label, s.x, nameY);
      // A monster coming for you wears a red marker; for a tank, the ones loose on the party do.
      if (isEnemy && !e.diedAt && e.snap.a !== undefined) {
        const mine = e.snap.a === world.meId;
        const meRole = world.meEntity()?.spawn.role;
        const loose = meRole === 'tank' && !mine && world.ents.get(e.snap.a)?.spawn.role !== 'tank';
        if (mine || loose) {
          const y = nameY - (boss ? 20 : 16);
          g.font = `900 ${boss ? 18 : 15}px Inter, system-ui, sans-serif`;
          g.lineWidth = 3;
          g.strokeStyle = 'rgba(0,0,0,0.9)';
          g.fillStyle = mine ? (meRole === 'tank' ? '#ffd56b' : `rgba(255, 90, 70, ${0.75 + Math.sin(now * 10) * 0.25})`) : '#ff9f4a';
          const mark = mine ? (meRole === 'tank' ? '◆' : '!') : '◇';
          g.strokeText(mark, s.x, y);
          g.fillText(mark, s.x, y);
        }
      }
      if (showBar) {
        const w = Math.max(36, e.spawn.radius * this.zoom * 1.8);
        g.fillStyle = 'rgba(0,0,0,0.7)';
        g.fillRect(s.x - w / 2 - 1, top - 2, w + 2, 6);
        g.fillStyle = '#e5573e';
        g.fillRect(s.x - w / 2, top - 1, (w * world.hpShown(e, now)) / e.snap.mh, 4);
      }
      if (boss && e.snap.g) {
        // Stagger meter under the boss's name.
        const w = 120;
        const [cur, max] = e.snap.g;
        const staggered = (e.snap.s ?? []).some(([id]) => id === 'staggered');
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.fillRect(s.x - w / 2 - 1, top + 4, w + 2, 6);
        g.fillStyle = staggered ? `rgba(255, 230, 120, ${0.7 + Math.sin(now * 12) * 0.3})` : '#e8c14a';
        g.fillRect(s.x - w / 2, top + 5, staggered ? w : (w * cur) / max, 4);
      }
      const c = e.snap.c;
      if (c && isEnemy) {
        const p = clamp((serverNow - c[1]) / Math.max(0.01, c[2] - c[1]), 0, 1);
        const w = boss ? 140 : 80;
        const y = s.y + (e.spawn.radius + 0.5) * this.zoom + 10;
        g.fillStyle = 'rgba(0,0,0,0.75)';
        g.fillRect(s.x - w / 2 - 1, y - 1, w + 2, 6);
        g.fillStyle = c[3] ? `rgba(255, 255, 255, ${0.7 + Math.sin(now * 14) * 0.3})` : '#f4cd72';
        g.fillRect(s.x - w / 2, y, w * p, 4);
        g.font = '600 11px Inter, system-ui, sans-serif';
        g.fillStyle = '#ffe3a0';
        g.strokeText(c[0], s.x, y + 17);
        g.fillText(c[0], s.x, y + 17);
      }
    }
    // Floating numbers.
    const numbers: Box[] = [];
    for (const t of view.fx.texts) {
      const k = (now - t.born) / t.life;
      const at = t.follow != null ? this.entityPos(view, t.follow) : { x: 0, y: 0 };
      if (!at) continue;
      const s = this.worldToScreen(at.x + t.x, at.y + t.y);
      if (t.above) {
        const top = this.tops.get(t.follow as number);
        s.y = (top === undefined ? s.y - 2 * this.zoom : this.worldToScreen(at.x, top).y) - 4;
      }
      const rise = 18 + k * (t.quiet ? 26 : 34);
      const pop = k < 0.12 && !t.quiet ? 1 + (0.12 - k) * 4 : 1;
      g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      g.font = `${t.quiet ? 600 : 800} ${Math.round(t.size * pop)}px Inter, system-ui, sans-serif`;
      if (t.follow === undefined) {
        // They all rise alike, so one that has found a place clear of the others keeps clear of them.
        const h = t.size * 0.9;
        const y = s.y - rise - t.size * 0.36;
        if (!t.place) {
          const wide = g.measureText(t.text).width / pop;
          t.place = { ...findPlace({ x: s.x, y, w: wide, h }, numbers), wide };
        }
        numbers.push({ x: s.x + t.place.x, y: y + t.place.y, w: t.place.wide, h });
        s.x += t.place.x;
        s.y += t.place.y;
      }
      g.lineWidth = t.quiet ? 2.5 : 3.5;
      g.strokeStyle = 'rgba(0,0,0,0.85)';
      g.strokeText(t.text, s.x, s.y - rise);
      g.fillStyle = t.color;
      g.fillText(t.text, s.x, s.y - rise);
    }
    g.globalAlpha = 1;
  }
}

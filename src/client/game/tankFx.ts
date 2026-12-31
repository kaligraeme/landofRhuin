/**
 * How the Tanks' skills look in the world: the Dark Knight's landings, his parry and the slash it
 * gives back, and Deathless; the Guardian's blaze of light, glide and shield over the party. Drawn
 * in world units (tiles) about a point, over (`over`) or under (`under`) the bodies standing there.
 * What a skill strikes is always drawn out to exactly where it strikes.
 */
import { SKILLS } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { clamp } from '../../shared/geometry.js';
import type { EntitySnap } from '../../shared/protocol.js';
import { flightPose, type Flight, type FlightPose } from './flight.js';
import type { Fx } from './fx.js';
import { fillMoon } from './moon.js';

type G = CanvasRenderingContext2D;
/** Under the bodies on the ground, or over them. */
export type Layer = 'under' | 'over';

// ── What a skill's effect looks like ─────────────────────────────────────────────────────────

/** The looks of the Tanks' skills (see Fx.kind), by the effect event the server sends as each goes off. */
export type TankLook = 'crater' | 'dawn' | 'blaze' | 'reprisal' | 'comet' | 'glide';
const LOOKS: Record<string, { k: string; look: TankLook }> = {
  gravebreaker: { k: 'burst', look: 'crater' },
  dawnbreak: { k: 'burst', look: 'dawn' },
  flash: { k: 'burst', look: 'blaze' },
  parry: { k: 'arc', look: 'reprisal' },
  dreadLeap: { k: 'dash', look: 'comet' },
  dawnglide: { k: 'dash', look: 'glide' },
};
/** Seconds each look lasts. */
export const LOOK_LIFE: Record<TankLook, number> = { crater: 1.5, dawn: 1.3, blaze: 0.95, reprisal: 0.62, comet: 1.2, glide: 0.75 };
/** Seconds after a skill should have gone off within which an effect can still be its. */
const LATE = 0.5;

/**
 * The look of its own an effect event has, if it is one of the Tanks' skills going off. The event
 * does not name its skill, so it is told by the hero's latest act: the right kind of effect, as big
 * as that skill's, when it was due. (Ruination's strikes may still be raining down as its caster
 * leaps, and must not pass for the landing.)
 */
export function tankLook(k: string, r: number | undefined, act: { at: number; d: number; s?: string } | undefined, now: number): TankLook | null {
  const own = act?.s !== undefined && Object.hasOwn(LOOKS, act.s) ? LOOKS[act.s] : undefined;
  if (!act || !own || own.k !== k || Math.abs(now - act.at - act.d) > LATE) return null;
  const skill = SKILLS[act.s as string];
  if (k === 'burst') {
    const sizes = [skill?.delivery, skill?.gleam?.delivery].map((d) => (d?.kind === 'self' ? d.radius : -1));
    if (!sizes.some((size) => Math.abs(size - (r ?? 0)) < 0.01)) return null;
  }
  return own.look;
}

/**
 * Seconds from the word that a blow of one of these skills hit until it is seen to: the server
 * strikes at once, but a Dread Leap strikes as its user comes down (`sinceAct` seconds after it
 * began), a Dawnglide as they sweep by, `far` tiles from where they set out, and the others as the
 * blade does (`painted` seconds from now).
 */
export function blowSeen(skill: string, sinceAct: number, painted: number, far: number): number {
  const look = Object.hasOwn(LOOKS, skill) ? LOOKS[skill]?.look : undefined;
  if (look === 'comet') return Math.max(0, DREAD_LEAP_SECS - sinceAct);
  if (look === 'glide') return Math.min(0.2, -Math.log(1 - Math.min(0.94, far / GLIDE_REACH)) / EASE);
  return look ? Math.max(0, painted) : 0;
}

/** How long a skill puts a status on its user (seconds). */
function lasts(skill: string, status: string): number {
  for (const e of SKILLS[skill]?.effects ?? []) if (e.kind === 'status' && e.status === status) return e.duration;
  return 5;
}
export const DEATHLESS_SECS = lasts('deathless', 'deathless');
export const SHIELDS_UP_SECS = lasts('shieldsUp', 'shieldsUp');

// ── Fades (pure) ─────────────────────────────────────────────────────────────────────────────

/** Seconds a status has left on an entity, -1 if it has none: as its latest snapshot, `age` seconds old, had it. */
export function statusLeft(snap: EntitySnap, id: string, age: number): number {
  const list = snap.s;
  if (!list) return -1;
  for (const s of list) if (s[0] === id) return Math.max(0, s[1] - Math.max(0, age));
  return -1;
}

/** Seconds for which a stun still holds an entity on the ground, -1 if none does: as its latest snapshot, `age` seconds old, had it. */
export function stunLeft(snap: EntitySnap, age: number): number {
  let left = -1;
  for (const [id, secs] of snap.s ?? []) if (STATUSES[id]?.stun) {
    if (STATUSES[id]?.airborne) return -1;
    left = Math.max(left, secs - Math.max(0, age));
  }
  return left;
}

/** Seconds before an aura ends at which it begins to flicker. */
export const FLICKER = 1;
/**
 * How strongly an aura shows with `left` seconds to go, `age` seconds after it went up: in at once,
 * steady, then three slow blinks over its last second (never quicker: a faster strobe is not safe
 * for everyone's eyes).
 */
export function auraStrength(age: number, left: number): number {
  if (left <= 0) return 0;
  const up = clamp(age / 0.18, 0, 1);
  if (left >= FLICKER) return up;
  return up * (0.4 + 0.6 * (0.5 + 0.5 * Math.cos(((FLICKER - left) / FLICKER) * Math.PI * 6))) * clamp(left / 0.12, 0, 1);
}

/** How hot a parry burns (0 to 1) for all it has kept off a hero with this much health. */
export const parryHeat = (kept: number, maxHp: number): number => (kept <= 0 ? 0 : 1 - Math.exp(-kept / (0.25 * Math.max(1, maxHp))));

/** A count on its way to `target` (never past it, and never lingering behind), `dt` seconds on. */
export function countUp(shown: number, target: number, dt: number): number {
  if (shown >= target) return target;
  const next = shown + Math.max((target - shown) * (1 - Math.exp(-12 * Math.max(0, dt))), 400 * Math.max(0, dt));
  return target - next < 1 ? target : next;
}

/** The most the light of a Flash ever whitens the ground it covers: a blaze, not a white screen. */
export const BLAZE_WASH = 0.34;
/** How much it does `age` seconds in: up within a few frames, and gone in under half a second. */
export const blazeWash = (age: number): number => (age < 0 ? 0 : BLAZE_WASH * clamp(age / 0.05, 0, 1) * clamp(1 - (age - 0.05) / 0.4, 0, 1) ** 1.6);

// ── Tools ────────────────────────────────────────────────────────────────────────────────────

export const TAU = Math.PI * 2;
/** The same scatter every frame: a number from 0 to 1 for the nth thing about the ith bit of an effect. */
export const roll = (seed: number, i: number, n: number): number => Math.abs(Math.sin(seed + i * 12.9898 + n * 78.233) * 43758.5453) % 1;
/** From 0 to 1 as `k` goes, fast at first and slower as it gets there (the more so the higher `p`). */
export const out = (k: number, p: number): number => 1 - (1 - clamp(k, 0, 1)) ** p;

/** A soft round glow of one colour ("r, g, b"), painted once and stamped wherever it is wanted. */
const glows = new Map<string, HTMLCanvasElement>();
function glow(rgb: string): HTMLCanvasElement {
  let c = glows.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = c.height = 64;
    const cg = c.getContext('2d') as G;
    const grad = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, `rgba(${rgb}, 1)`);
    grad.addColorStop(0.35, `rgba(${rgb}, 0.55)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    cg.fillStyle = grad;
    cg.fillRect(0, 0, 64, 64);
    glows.set(rgb, c);
  }
  return c;
}
export function stamp(g: G, rgb: string, x: number, y: number, rx: number, ry: number, alpha: number): void {
  if (alpha <= 0.003) return;
  const was = g.globalAlpha;
  g.globalAlpha = was * alpha;
  g.drawImage(glow(rgb), x - rx, y - ry, rx * 2, ry * 2);
  g.globalAlpha = was;
}

/** A shaft of light standing on the ground, brightest at its foot, painted once per colour. */
const shafts = new Map<string, HTMLCanvasElement>();
function shaft(g: G, rgb: string, x: number, y: number, w: number, tall: number, alpha: number): void {
  if (alpha <= 0.003) return;
  let c = shafts.get(rgb);
  if (!c) {
    c = document.createElement('canvas');
    c.width = 32;
    c.height = 64;
    const cg = c.getContext('2d') as G;
    const up = cg.createLinearGradient(0, 64, 0, 0);
    up.addColorStop(0, `rgba(${rgb}, 1)`);
    up.addColorStop(0.4, `rgba(${rgb}, 0.5)`);
    up.addColorStop(1, `rgba(${rgb}, 0)`);
    cg.fillStyle = up;
    cg.fillRect(0, 0, 32, 64);
    const across = cg.createLinearGradient(0, 0, 32, 0);
    across.addColorStop(0, 'rgba(0,0,0,0)');
    across.addColorStop(0.5, 'rgba(0,0,0,1)');
    across.addColorStop(1, 'rgba(0,0,0,0)');
    cg.globalCompositeOperation = 'destination-in';
    cg.fillStyle = across;
    cg.fillRect(0, 0, 32, 64);
    shafts.set(rgb, c);
  }
  const was = g.globalAlpha;
  g.globalAlpha = was * alpha;
  g.drawImage(c, x - w / 2, y - tall, w, tall);
  g.globalAlpha = was;
}

/** A four-pointed star. */
export function star(g: G, x: number, y: number, size: number, turn = 0, waist = 0.16): void {
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = turn + (i / 8) * TAU;
    const d = i % 2 ? size * waist : size;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

/** A wave of force rolling out to `R`: a thin bright edge, ragged, with tongues of light streaming back from it `depth` deep, the gaps between them `notch` of that. */
export function shockFront(g: G, R: number, depth: number, width: number, seed: number, edge: string, body: string, alpha = 0.8, notch = 0.22): void {
  if (R <= 0.05) return;
  const n = 84;
  const far = Math.max(0, R - depth * 1.3);
  const grad = g.createRadialGradient(0, 0, far, 0, 0, R);
  grad.addColorStop(0, `rgba(${body}, 0)`);
  grad.addColorStop(0.65, `rgba(${body}, ${alpha * 0.42})`);
  grad.addColorStop(1, `rgba(${body}, ${alpha})`);
  const rim = (j: number): number => R * (1 - 0.028 * roll(seed, j % n, 41));
  g.fillStyle = grad;
  g.beginPath();
  for (let j = 0; j <= n; j++) g.lineTo(Math.cos((j / n) * TAU) * rim(j), Math.sin((j / n) * TAU) * rim(j));
  for (let j = n; j >= 0; j--) {
    const back = Math.max(0, R - depth * (j % 2 ? notch + 0.2 * roll(seed, j % n, 42) : Math.max(notch, 0.6) + 0.7 * roll(seed, j % n, 43)));
    g.lineTo(Math.cos((j / n) * TAU) * back, Math.sin((j / n) * TAU) * back);
  }
  g.fill();
  g.strokeStyle = `rgba(${edge}, 0.95)`;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.beginPath();
  for (let j = 0; j < n; j++) g.lineTo(Math.cos((j / n) * TAU) * (rim(j) - width / 2), Math.sin((j / n) * TAU) * (rim(j) - width / 2));
  g.closePath();
  g.stroke();
}

/** A colour ("#rrggbb") lighter (k above 0) or darker. */
export function tone(hex: string, k: number): string {
  const v = parseInt(hex.slice(1), 16);
  const f = (c: number): number => Math.round(clamp(k >= 0 ? c + (255 - c) * k : c * (1 + k), 0, 255));
  return `rgb(${f((v >> 16) & 255)}, ${f((v >> 8) & 255)}, ${f(v & 255)})`;
}

// ── The landings: Gravebreaker, Dawnbreak and the end of a Dread Leap ──────────────────────
//
// The heroes' own frames bring the ring of spikes or of light that springs up round them. The world
// adds what lies beyond a frame: the floor breaking, the stones it throws, light on the ground, and
// the wave rolling out to exactly where the blow ends. All but the stones and the dust lies under
// the bodies, so that nothing hides the hero.

interface Palette {
  hot: string;
  body: string;
  /** What the broken ground shows: the dark below, or light. */
  crack: string;
  glow: string;
  light: boolean;
}
/** The Dark Knight's: crimson light in black ground, as his own frames burn. */
const GRAVE: Palette = { hot: '255, 242, 242', body: '255, 32, 75', crack: '20, 7, 20', glow: '184, 15, 60', light: false };
const DAWN: Palette = { hot: '255, 253, 236', body: '255, 204, 84', crack: '255, 246, 206', glow: '255, 190, 60', light: true };

/** The ground broken open from `heart` (a share of `r`) to `r`: tapering cracks that fork, and the breaks that join them. */
function crackPath(r: number, seed: number, heart: number): Path2D {
  const p = new Path2D();
  const spokes = Math.round(7 + r * 0.7);
  const wide = 0.1 + r * 0.016;
  const joints: [number, number][] = [];
  /** A crack from distance d0 to d1, `w` wide where it begins, wandering off its line. */
  const crack = (a0: number, d0: number, d1: number, w: number, i: number, drift: number): [number, number][] => {
    const steps = 6;
    const pts: [number, number][] = [];
    for (let s = 0; s <= steps; s++) pts.push([a0 + drift * (s / steps) + (s ? (roll(seed, i, s) - 0.5) * 0.34 * (0.5 + 0.5 / s) : 0), d0 + ((d1 - d0) * s) / steps]);
    for (const side of [1, -1]) {
      for (let j = 0; j <= steps; j++) {
        const s = side > 0 ? j : steps - j;
        const [a, d] = pts[s] as [number, number];
        const half = (side * w * (1 - s / steps) ** 0.8 * (0.7 + 0.6 * roll(seed, i, s + 9))) / 2;
        const x = Math.cos(a) * d - Math.sin(a) * half;
        const y = Math.sin(a) * d + Math.cos(a) * half;
        if (side > 0 && j === 0) p.moveTo(x, y);
        else p.lineTo(x, y);
      }
    }
    p.closePath();
    return pts;
  };
  for (let i = 0; i < spokes; i++) {
    const a = ((i + 0.55 * roll(seed, i, 0)) / spokes) * TAU;
    const pts = crack(a, r * heart, r * (0.7 + 0.25 * roll(seed, i, 20)), wide * 1.5, i, 0);
    joints.push(pts[2] as [number, number]);
    const [fa, fd] = pts[3] as [number, number];
    crack(fa, fd, fd + r * (0.18 + 0.16 * roll(seed, i, 21)), wide * 0.7, i + 40, roll(seed, i, 22) < 0.5 ? 0.42 : -0.42);
  }
  // Where two cracks give way together, the slab between them breaks off.
  for (let i = 0; i < spokes; i++) {
    if (roll(seed, i, 30) < 0.25) continue;
    const [a, d] = joints[i] as [number, number];
    const [b0, e] = joints[(i + 1) % spokes] as [number, number];
    const b = i === spokes - 1 ? b0 + TAU : b0;
    const mid = (a + b) / 2;
    const md = ((d + e) / 2) * (1.02 + 0.16 * roll(seed, i, 31));
    const w = wide * 0.55;
    p.moveTo(Math.cos(a) * d, Math.sin(a) * d);
    p.lineTo(Math.cos(mid) * md, Math.sin(mid) * md);
    p.lineTo(Math.cos(b) * e, Math.sin(b) * e);
    p.lineTo(Math.cos(mid) * (md - w), Math.sin(mid) * (md - w));
    p.closePath();
  }
  return p;
}

/** Seconds a landing's wave takes to reach its edge. */
const WAVE = 0.34;

/** The stones a landing throws out: those in the air on this side over everyone, those behind, or come down again, under them. */
function stones(g: G, f: Fx, r: number, age: number, life: number, layer: Layer): void {
  const fade = clamp((life - age) / (life * 0.3), 0, 1);
  const rock = f.stone ?? '#6d6475';
  const dark = tone(rock, -0.68);
  const lit = [tone(rock, 0.16), tone(rock, 0.38)] as const;
  const n = Math.round(9 + r * 2.8);
  for (let i = 0; i < n; i++) {
    const air = 0.5 + 0.35 * roll(f.seed, i, 91);
    const t = age / air;
    const a = ((i + roll(f.seed, i, 90)) / n) * TAU;
    if ((t < 1 && Math.sin(a) > 0) !== (layer === 'over')) continue;
    // From round his feet; those flung toward us low, so that they clear his face.
    const near = Math.min(1.1, r * 0.3);
    const d = near + r * (0.92 - near / r) * (0.12 + 0.88 * roll(f.seed, i, 92)) * Math.min(1, t);
    const low = Math.sin(a) > 0 ? 0.3 + 0.7 * Math.abs(Math.cos(a)) : 1;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const z = t < 1 ? (1 + 2.1 * roll(f.seed, i, 93)) * low * 4 * t * (1 - t) : 0;
    const size = (0.08 + 0.15 * roll(f.seed, i, 94) ** 2) * Math.min(1.1, r / 4);
    if (t < 1) {
      g.fillStyle = 'rgba(0, 0, 0, 0.35)';
      g.beginPath();
      g.ellipse(x, y + 0.05, size * 1.1, size * 0.5, 0, 0, TAU);
      g.fill();
    }
    const turn = i * 2.1 + Math.min(age, air) * (6 + 8 * roll(f.seed, i, 95)) * (i % 2 ? 1 : -1);
    const was = g.globalAlpha;
    g.globalAlpha = was * fade;
    for (let pass = 0; pass < 2; pass++) {
      g.fillStyle = pass ? (lit[i % 2] as string) : dark;
      g.beginPath();
      for (let j = 0; j < 5; j++) {
        const b = turn + (j / 5) * TAU;
        const q = size * (pass ? 0.88 : 1.28) * (0.75 + 0.5 * roll(f.seed, i, 100 + j));
        g.lineTo(x + Math.cos(b) * q, y - z - pass * 0.03 + Math.sin(b) * q * 0.85);
      }
      g.closePath();
      g.fill();
    }
    g.globalAlpha = was;
  }
}

/** A landing's ground: broken open, slabs of the floor heaved up on end round the hole, and the wave going out over it. `drag` (GATHER) pulls the foes back in after it. */
function landingUnder(g: G, f: Fx, r: number, age: number, life: number, pal: Palette, drag: boolean): void {
  const fade = 1 - clamp((age - life * 0.55) / (life * 0.45), 0, 1);
  const open = out(age / 0.13, 2.4);
  const heat = clamp(1 - age / (life * 0.75), 0, 1);
  const was = g.globalAlpha;
  // The Guardian's frames break the ground round them open themselves: the world goes on from there.
  f.path ??= crackPath(r, f.seed, pal.light ? 0.24 : 0.05);
  if (!pal.light) stamp(g, '6, 3, 12', 0, 0, r * 0.66, r * 0.66, 0.78 * fade);
  stamp(g, pal.glow, 0, 0, r * (0.5 + 0.4 * open), r * (0.5 + 0.4 * open), (pal.light ? 0.6 : 0.45) * heat);
  g.save();
  g.scale(open, open);
  g.lineJoin = 'round';
  g.strokeStyle = `rgba(${pal.glow}, ${0.45 * heat * fade})`;
  g.lineWidth = 0.2;
  g.stroke(f.path);
  g.strokeStyle = `rgba(${pal.body}, ${0.9 * heat * fade})`;
  g.lineWidth = 0.075;
  g.stroke(f.path);
  g.fillStyle = `rgba(${pal.crack}, ${(pal.light ? heat : 0.94) * fade})`;
  g.fill(f.path);
  g.restore();
  if (!pal.light) {
    const up = out(age / 0.12, 3) * (1 - 0.6 * clamp((age - life * 0.5) / (life * 0.5), 0, 1));
    const rock = f.stone ?? '#6d6475';
    const side = tone(rock, -0.62);
    const slabs = Math.round(6 + r);
    g.globalAlpha = was * fade;
    for (let i = 0; i < slabs; i++) {
      const a = ((i + 0.5 * roll(f.seed, i, 50)) / slabs) * TAU;
      const d = r * (0.27 + 0.15 * roll(f.seed, i, 51));
      const half = (0.24 + 0.2 * roll(f.seed, i, 52)) * Math.min(1, r / 4);
      const tall = (0.34 + 0.46 * roll(f.seed, i, 53)) * up * Math.min(1, r / 4);
      const x = Math.cos(a) * d;
      const y = Math.sin(a) * d;
      const tx = -Math.sin(a) * half;
      const ty = Math.cos(a) * half * 0.8;
      const lx = Math.cos(a) * tall * 0.75;
      const ly = Math.sin(a) * tall * 0.4 - tall;
      for (let pass = 0; pass < 2; pass++) {
        // Its broken side, then the face of the floor it was.
        const q = pass ? 0.8 : 1;
        g.fillStyle = pass ? tone(rock, i % 2 ? 0.14 : -0.04) : side;
        g.beginPath();
        g.moveTo(x - tx * q, y - ty * q);
        g.lineTo(x + tx * q, y + ty * q);
        g.lineTo(x + tx * 0.8 * q + lx, y + ty * 0.8 * q + ly * (pass ? 0.93 : 1));
        g.lineTo(x - tx * 0.55 * q + lx, y - ty * 0.55 * q + ly * (pass ? 0.8 : 0.88));
        g.closePath();
        g.fill();
      }
    }
    g.globalAlpha = was;
    stones(g, f, r, age, life, 'under');
  }
  // The blow itself: a flash on the ground at the point of the blade.
  if (age < 0.2) stamp(g, pal.hot, 0, 0, 1.6 + 5 * age, 1.6 + 5 * age, 0.8 * (1 - age / 0.2));
  const wave = clamp(age / WAVE, 0, 1);
  if (wave < 1) {
    g.globalAlpha = was * (1 - wave ** 3);
    shockFront(g, r * out(wave, 2.4), r * 0.42 * (1 - wave * 0.45), 0.05 + 0.11 * (1 - wave), f.seed, pal.hot, pal.body, 0.8, pal.light ? 0.7 : 0.22);
    g.globalAlpha = was;
  } else if (age < WAVE + 0.3) {
    // Where it stopped, for a moment: how far the blow reached.
    g.strokeStyle = `rgba(${pal.body}, ${0.7 * (1 - (age - WAVE) / 0.3)})`;
    g.lineWidth = 0.07;
    g.beginPath();
    g.arc(0, 0, r - 0.04, 0, TAU);
    g.stroke();
  }
  const back = drag ? clamp((age - 0.12) / 0.45, 0, 1) : 0;
  if (back > 0 && back < 1) {
    // Streaks racing back in along the ground, as the foes do.
    g.strokeStyle = `rgba(${pal.hot}, ${0.85 * Math.sin(Math.PI * back)})`;
    g.lineCap = 'round';
    g.lineWidth = 0.075;
    g.beginPath();
    for (let i = 0; i < 26; i++) {
      const a = ((i + roll(f.seed, i, 80)) / 26) * TAU;
      const head = r * (1 - 0.76 * back * (0.75 + 0.25 * roll(f.seed, i, 81)));
      const tail = Math.min(r, head + r * 0.22 * (1 - back * 0.4));
      g.moveTo(Math.cos(a + 0.12) * tail, Math.sin(a + 0.12) * tail);
      g.quadraticCurveTo(Math.cos(a + 0.03) * (head + tail) * 0.5, Math.sin(a + 0.03) * (head + tail) * 0.5, Math.cos(a) * head, Math.sin(a) * head);
    }
    g.stroke();
    g.lineCap = 'butt';
  }
}

/** What a landing throws up over everyone: stones and dust, or splinters of light. */
function landingOver(g: G, f: Fx, r: number, age: number, life: number, pal: Palette): void {
  if (!pal.light) {
    // Dust rolling outward, low.
    for (let i = 0; i < 14; i++) {
      const a = ((i + roll(f.seed, i, 70)) / 14) * TAU;
      const d = r * (0.25 + 0.66 * out(age / 0.7, 2) * (0.65 + 0.35 * roll(f.seed, i, 71)));
      const size = 0.4 + 0.75 * out(age / 0.8, 2);
      stamp(g, '158, 142, 150', Math.cos(a) * d, Math.sin(a) * d - 0.12 - 0.35 * clamp(age, 0, 1), size, size * 0.72, 0.42 * clamp(1 - age / (life * 0.72), 0, 1));
    }
    stones(g, f, r, age, life, 'over');
    return;
  }
  // Splinters of light thrown up and out, turning to face the way they fly.
  const n = Math.round(10 + r * 3);
  for (let i = 0; i < n; i++) {
    const t = age / (0.45 + 0.4 * roll(f.seed, i, 91));
    if (t >= 1) continue;
    const a = ((i + roll(f.seed, i, 90)) / n) * TAU;
    const far = r * (0.35 + 0.6 * roll(f.seed, i, 92));
    const high = 1 + 2 * roll(f.seed, i, 93);
    const d = 0.3 + (far - 0.3) * out(t, 1.7);
    const vx = Math.cos(a) * far * 1.7 * (1 - t) ** 0.7;
    const vy = Math.sin(a) * far * 1.7 * (1 - t) ** 0.7 - high * 4 * (1 - 2 * t);
    const v = Math.hypot(vx, vy) || 1;
    const len = 0.16 + 0.3 * roll(f.seed, i, 94);
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d - high * 4 * t * (1 - t);
    const w = 0.05 + 0.03 * roll(f.seed, i, 95);
    g.fillStyle = `rgba(${i % 2 ? pal.hot : pal.body}, ${1 - t ** 2})`;
    g.beginPath();
    g.moveTo(x + (vx / v) * len, y + (vy / v) * len);
    g.lineTo(x - (vy / v) * w, y + (vx / v) * w);
    g.lineTo(x - (vx / v) * len, y - (vy / v) * len);
    g.lineTo(x + (vy / v) * w, y - (vx / v) * w);
    g.closePath();
    g.fill();
  }
}

/** A hero in a wind-up aloft: a streak drawn up after him as he springs, and a dark lance of light over him as he comes down. */
export function drawPlunge(g: G, x: number, y: number, z: number, high: number, k: number, strength: number): void {
  const rising = clamp(1 - Math.abs(k - 0.16) / 0.2, 0, 1);
  const falling = clamp((k - 0.72) / 0.12, 0, 1) * clamp(1 - (k - 1) / 0.2, 0, 1);
  const lit = Math.max(rising * 0.6, falling);
  if (lit <= 0) return;
  // From the ground up to him on the way up; from the top down to him on the way down.
  const foot = falling > 0 ? y - z - 0.5 : y;
  const top = falling > 0 ? y - high - 2.6 : y - z - 0.4;
  if (foot - top < 0.2) return;
  g.save();
  g.globalAlpha *= strength * lit;
  for (const [w, color, a] of [[0.9, '255, 32, 75', 0.45], [0.5, '20, 7, 20', 0.85], [0.16, '255, 242, 242', 0.9]] as const) {
    const grad = g.createLinearGradient(0, falling > 0 ? foot : top, 0, falling > 0 ? top : foot);
    grad.addColorStop(0, `rgba(${color}, ${a})`);
    grad.addColorStop(1, `rgba(${color}, 0)`);
    g.fillStyle = grad;
    g.beginPath();
    if (falling > 0) {
      g.moveTo(x - w, foot - 0.5);
      g.quadraticCurveTo(x - w * 0.5, (foot + top) / 2, x, top);
      g.quadraticCurveTo(x + w * 0.5, (foot + top) / 2, x + w, foot - 0.5);
      g.quadraticCurveTo(x, foot + 0.5, x - w, foot - 0.5);
    } else {
      g.moveTo(x - w * 0.6, top);
      g.lineTo(x + w * 0.6, top);
      g.lineTo(x + w * 0.2, foot);
      g.lineTo(x - w * 0.2, foot);
    }
    g.fill();
  }
  g.restore();
}

// ── The parry ──────────────────────────────────────────────────────────────────────────────

/** Steel, then blood red, then red-hot, then the orange of a forge. */
const FORGE = [
  [0, 148, 164, 190],
  [0.22, 178, 58, 70],
  [0.5, 218, 26, 40],
  [0.8, 252, 58, 26],
  [1, 255, 112, 38],
] as const;
/** The colour of steel this hot (0 to 1), lighter (`l` above 0) or darker. */
function steelRed(heat: number, l: number, a: number): string {
  const h = clamp(heat, 0, 1);
  let i = 1;
  while (i < FORGE.length - 1 && h > FORGE[i]![0]) i++;
  const lo = FORGE[i - 1]!;
  const hi = FORGE[i]!;
  const k = (h - lo[0]) / (hi[0] - lo[0]);
  const c = (n: 1 | 2 | 3): number => {
    const v = lo[n] + (hi[n] - lo[n]) * k;
    return Math.round(clamp(l >= 0 ? v + (255 - v) * l : v * (1 + l), 0, 255));
  };
  return `rgba(${c(1)}, ${c(2)}, ${c(3)}, ${a})`;
}

/** The same for his slash, which goes from steel to crimson and no further: brighter from there on. */
function bloodRed(heat: number, l: number, a: number): string {
  const k = clamp(heat * 2, 0, 1);
  const glow = clamp(heat * 2 - 1, 0, 1);
  const c = (steel: number, blood: number, bright: number): number => {
    const v = steel + (blood - steel) * k + (bright - blood) * glow;
    return Math.round(clamp(l >= 0 ? v + (255 - v) * l : v * (1 + l), 0, 255));
  };
  return `rgba(${c(170, 205, 250)}, ${c(176, 18, 34)}, ${c(192, 52, 66)}, ${a})`;
}

export interface GuardLook {
  /** Where he faces. */
  f: number;
  /** Seconds since he raised it, and until the slash. */
  age: number;
  left: number;
  heat: number;
  /** Seconds since it last caught a blow. */
  since: number;
  now: number;
}

/** The guard: curved plates of steel-red light before him, hotter with each blow it catches, drawing back as the slash comes. */
export function drawGuard(g: G, x: number, y: number, look: GuardLook, strength: number): void {
  const { heat, now } = look;
  const raise = out(look.age / 0.16, 3);
  const coil = clamp(1 - look.left / 0.4, 0, 1);
  const caught = clamp(1 - look.since / 0.22, 0, 1);
  const half = 1.22 * raise * (1 - 0.35 * coil);
  const R = 1.62 + 0.04 * Math.sin(now * 4) + 0.16 * caught - 0.3 * coil ** 2;
  g.save();
  g.translate(x, y - 0.62);
  g.rotate(look.f);
  g.globalAlpha = strength * raise;
  // The light it throws.
  g.globalCompositeOperation = 'lighter';
  const wide = 0.95 + 0.5 * heat;
  for (let i = 0; i < 7; i++) {
    const a = (i / 6 - 0.5) * 2 * half * 0.92;
    stamp(g, heat > 0.6 ? '255, 84, 40' : '232, 48, 54', Math.cos(a) * (R - 0.1), Math.sin(a) * (R - 0.1), wide, wide, 0.22 + 0.4 * heat + 0.25 * caught);
  }
  g.globalCompositeOperation = 'source-over';
  // Five plates of steel, broadest in the middle, red light in the seams between them and along their backs.
  const plates = 5;
  for (let i = 0; i < plates; i++) {
    const a0 = -half + (2 * half * i) / plates + 0.035;
    const a1 = -half + (2 * half * (i + 1)) / plates - 0.035;
    if (a1 <= a0) continue;
    const thick = 0.5 * (1 - Math.abs(i - (plates - 1) / 2) * 0.24);
    const shine = 0.5 + 0.5 * Math.sin(now * 3.2 - i * 0.9);
    const plate = (from: number, to: number, slant: number): void => {
      g.beginPath();
      g.arc(0, 0, R - from, a0, a1);
      g.arc(0, 0, R - to, a1 - slant, a0 + slant, true);
      g.closePath();
      g.fill();
    };
    g.fillStyle = steelRed(Math.max(0.5, heat), -0.1 + 0.35 * caught, 0.95);
    plate(0, thick, 0.05);
    g.fillStyle = steelRed(heat, -0.52 + 0.3 * heat + 0.12 * shine, 0.96);
    plate(0, thick * 0.84, 0.045);
    g.fillStyle = steelRed(heat, 0.12 + 0.18 * shine + 0.3 * caught, 0.95);
    plate(0.03, thick * 0.42, 0.03);
    // The edge of the steel.
    g.strokeStyle = heat > 0.55 ? 'rgba(255, 244, 226, 0.98)' : 'rgba(236, 243, 254, 0.95)';
    g.lineWidth = 0.055 + 0.05 * heat + 0.05 * caught;
    g.beginPath();
    g.arc(0, 0, R, a0, a1);
    g.stroke();
  }
  // A ripple out from it as it catches a blow.
  if (caught > 0) {
    g.strokeStyle = `rgba(255, 226, 206, ${0.7 * caught})`;
    g.lineWidth = 0.05;
    g.beginPath();
    g.arc(0, 0, R + 0.5 * (1 - caught), -half * 0.8, half * 0.8);
    g.stroke();
  }
  // What it has kept off runs back along the guard into the blade.
  const motes = Math.round(4 + 10 * heat);
  for (let i = 0; i < motes; i++) {
    const k = (now * (0.9 + 0.5 * heat) + i / motes) % 1;
    const a = (roll(7, i, 1) * 2 - 1) * half;
    const d = (R - 0.2) * (1 - k * 0.8);
    g.fillStyle = steelRed(Math.max(0.5, heat), 0.35, 0.95 * Math.sin(Math.PI * k));
    const s = 0.05 + 0.05 * heat;
    g.fillRect(Math.cos(a) * d - s / 2, Math.sin(a) * d - s / 2, s, s);
  }
  g.restore();
}

/** A spark struck off the guard: `f.d` the way the blow came from. */
function drawClash(g: G, f: Fx, k: number): void {
  const fade = 1 - k;
  g.save();
  g.rotate(f.d ?? 0);
  stamp(g, '255, 120, 80', 0, 0, 0.7 * (1 - k * 0.4), 0.7 * (1 - k * 0.4), 0.8 * fade);
  g.fillStyle = `rgba(255, 248, 232, ${fade})`;
  star(g, 0, 0, f.r * (0.5 + 0.35 * k), f.seed, 0.14);
  g.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const a = (roll(f.seed, i, 1) - 0.5) * 3.4;
    const d = f.r * (0.25 + 1.5 * out(k, 2) * (0.4 + 0.6 * roll(f.seed, i, 2)));
    const len = f.r * 0.5 * fade * (0.5 + roll(f.seed, i, 3));
    g.strokeStyle = i % 3 ? `rgba(255, 190, 110, ${fade})` : `rgba(255, 250, 236, ${fade})`;
    g.lineWidth = 0.055 * fade + 0.015;
    g.beginPath();
    g.moveTo(Math.cos(a) * d, Math.sin(a) * d + k * k * 0.5);
    g.lineTo(Math.cos(a) * (d + len), Math.sin(a) * (d + len) + k * k * 0.5);
    g.stroke();
  }
  g.restore();
}

/** The mark a great slash leaves on the ground where its edge passed. */
function reprisalUnder(g: G, f: Fx, age: number, life: number): void {
  const heat = f.power ?? 0;
  if (heat < 0.05) return;
  const half = (f.a ?? Math.PI) / 2;
  const lead = -half + half * 2 * out((age / life) * 1.7, 2.4);
  const fade = clamp(1 - age / life, 0, 1) ** 0.8;
  g.rotate(f.d ?? 0);
  if (f.turn === -1) g.scale(1, -1);
  g.lineCap = 'round';
  g.strokeStyle = `rgba(255, 34, 62, ${0.4 * heat * fade})`;
  g.lineWidth = 0.75;
  g.beginPath();
  g.arc(0, 0, f.r * 0.9, -half, lead);
  g.stroke();
  g.strokeStyle = `rgba(255, 196, 190, ${0.85 * heat * fade})`;
  g.lineWidth = 0.1 + 0.08 * heat;
  g.beginPath();
  g.arc(0, 0, f.r * 0.93, -half + 0.04, Math.max(-half + 0.05, lead - 0.04));
  g.stroke();
  g.lineCap = 'butt';
}

/**
 * The slash a parry ends in: the biggest moon in the game, over a wake of others behind it, from a
 * thin cut of steel when it kept nothing off to a white-hot one when it kept off a great deal. It is
 * crimson, as the arc painted with him is, and only its core burns white.
 */
function reprisalOver(g: G, f: Fx, age: number, life: number): void {
  const heat = f.power ?? 0;
  const k = age / life;
  const sweep = f.a ?? Math.PI;
  const half = sweep / 2;
  const at = (late: number): { tail: number; lead: number } => {
    const t = clamp(k * 1.05 - late, 0, 1);
    return { tail: -half + sweep * t ** 3.2, lead: -half + sweep * out(t * 1.75, 2.6) };
  };
  const show = 0.42 + 0.58 * Math.min(1, heat * 2.2);
  g.rotate(f.d ?? 0);
  if (f.turn === -1) g.scale(1, -1);
  const was = g.globalAlpha;
  // The wake: moons a beat behind, each deeper in and darker.
  for (const [late, reach, a] of [[0.16, 0.6, 0.45], [0.08, 0.8, 0.6]] as const) {
    const { tail, lead } = at(late);
    if (lead - tail < 0.04) continue;
    g.globalAlpha = was * a * show * (1 - k ** 2);
    g.fillStyle = bloodRed(Math.max(0.4, heat * 0.8), -0.45, 0.9);
    fillMoon(g, tail, lead, f.r * reach, f.r * reach * 0.4, 0, 1);
    g.fillStyle = bloodRed(Math.max(0.45, heat), 0.25, 0.85);
    fillMoon(g, tail, lead, f.r * reach, f.r * reach * 0.4, 0, 0.1);
  }
  const { tail, lead } = at(0);
  if (lead - tail > 0.02) {
    const belly = Math.min(f.r * (0.42 + 0.22 * heat), f.r * (lead - tail) * 0.5);
    const hot = Math.max(0.5, heat);
    g.globalAlpha = was * show * (1 - k ** 2.6);
    if (heat > 0.05) {
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = bloodRed(hot, 0, 0.32 * heat);
      fillMoon(g, tail, lead, f.r, belly * 1.3, -0.03, 1);
      g.globalCompositeOperation = 'source-over';
    }
    // Dark blood at its inner curve, red-hot toward its edge.
    const body = g.createRadialGradient(0, 0, f.r - belly, 0, 0, f.r);
    body.addColorStop(0, bloodRed(hot * 0.85, -0.5, 0.15));
    body.addColorStop(0.3, bloodRed(hot * 0.9, -0.3, 0.72));
    body.addColorStop(0.65, bloodRed(hot, 0, 0.92));
    body.addColorStop(1, bloodRed(Math.max(heat, 0.1), 0.35, 1));
    g.fillStyle = body;
    fillMoon(g, tail, lead, f.r, belly, 0, 1);
    // Streaks along it, as a brush leaves.
    for (let i = 0; i < 7; i++) {
      const d = 0.3 + 0.09 * i + 0.05 * roll(f.seed, i, 11);
      g.fillStyle = i % 2 ? bloodRed(hot, 0.45, 0.5) : bloodRed(hot * 0.8, -0.55, 0.5);
      fillMoon(g, tail + (lead - tail) * 0.3 * roll(f.seed, i, 12), lead - (lead - tail) * 0.12 * roll(f.seed, i, 13), f.r, belly, d, d + 0.018 + 0.03 * roll(f.seed, i, 14));
    }
    g.fillStyle = bloodRed(Math.max(heat, 0.08), 0.62, 0.9);
    fillMoon(g, tail, lead, f.r, belly, 0.02, 0.16 + 0.12 * heat);
    g.fillStyle = 'rgba(255, 253, 246, 0.98)';
    fillMoon(g, tail, lead, f.r, belly, 0.025, 0.07 + 0.12 * heat);
    // Slivers of the blow, thrown on round the way it was going.
    if (k < 0.8) {
      g.lineCap = 'round';
      const n = Math.round(7 + 17 * heat);
      for (let i = 0; i < n; i++) {
        const d = f.r * (0.5 + 0.48 * roll(f.seed, i, 1));
        const a = lead + 0.02 + 0.32 * roll(f.seed, i, 2);
        g.strokeStyle = i % 3 ? steelRed(hot, 0.4, 0.95 * (1 - k / 0.8)) : `rgba(255, 252, 240, ${1 - k / 0.8})`;
        g.lineWidth = 0.03 + 0.07 * roll(f.seed, i, 3);
        g.beginPath();
        g.arc(0, 0, d, a, a + 0.06 + 0.24 * roll(f.seed, i, 4));
        g.stroke();
      }
      g.lineCap = 'butt';
    }
  }
  g.globalAlpha = was;
}

// ── Flash ──────────────────────────────────────────────────────────────────────────────────

/** The light of a Flash on the ground: long rays from under the raised blade, and a wave of it rolling out to exactly as far as it blinds. */
function blazeUnder(g: G, f: Fx, age: number, life: number): void {
  const k = clamp(age / 0.34, 0, 1);
  const wash = blazeWash(age);
  if (wash > 0.004) {
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, f.r);
    grad.addColorStop(0, `rgba(255, 246, 214, ${wash})`);
    grad.addColorStop(0.45, `rgba(255, 236, 176, ${wash * 0.62})`);
    grad.addColorStop(1, `rgba(255, 226, 150, ${wash * 0.25})`);
    g.fillStyle = grad;
    g.beginPath();
    g.arc(0, 0, f.r, 0, TAU);
    g.fill();
  }
  const lit = clamp(1 - age / 0.42, 0, 1) ** 1.2;
  if (lit > 0) {
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 22; i++) {
      const long = i % 2 === 0;
      const a = ((i + 0.5 * (roll(f.seed, i, 3) - 0.5)) / 22) * TAU + age * 0.35;
      // None past the edge.
      const len = f.r * (long ? 0.8 + 0.18 * roll(f.seed, i, 1) : 0.4 + 0.25 * roll(f.seed, i, 1)) * (0.4 + 0.6 * out(age / 0.42, 2.4));
      const wide = len * (long ? 0.055 : 0.035);
      const ex = Math.cos(a) * len;
      const ey = Math.sin(a) * len;
      const ray = g.createLinearGradient(0, 0, ex, ey);
      ray.addColorStop(0, `rgba(255, 252, 236, ${0.85 * lit})`);
      ray.addColorStop(0.35, `rgba(255, 232, 156, ${0.55 * lit})`);
      ray.addColorStop(1, 'rgba(255, 206, 96, 0)');
      g.fillStyle = ray;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(ex - Math.sin(a) * wide, ey + Math.cos(a) * wide);
      g.lineTo(ex + Math.sin(a) * wide, ey - Math.cos(a) * wide);
      g.closePath();
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }
  if (k < 1) {
    g.globalAlpha *= 1 - k ** 3;
    shockFront(g, f.r * out(k, 2.2), 3 * (1 - k * 0.55), 0.06 + 0.12 * (1 - k), f.seed, '255, 253, 238', '255, 222, 132', 0.55, 0.95);
  } else {
    // Its edge glows a moment longer.
    g.strokeStyle = `rgba(255, 238, 178, ${0.7 * clamp(1 - (age - 0.34) / (life - 0.34), 0, 1)})`;
    g.lineWidth = 0.08;
    g.setLineDash([0.5, 0.3]);
    g.beginPath();
    g.arc(0, 0, f.r - 0.05, 0, TAU);
    g.stroke();
    g.setLineDash([]);
  }
}

/** Sparks of a Flash drifting down over everyone. (The star at the point of the blade is painted with the hero.) */
function blazeOver(g: G, f: Fx, age: number, life: number): void {
  for (let i = 0; i < 26; i++) {
    const a = roll(f.seed, i, 5) * TAU;
    const d = f.r * Math.sqrt(0.04 + 0.96 * roll(f.seed, i, 6)) * out(age / 0.34, 2);
    const t = clamp((age - 0.08) / (life - 0.08 - 0.3 * roll(f.seed, i, 7)), 0, 1);
    if (t <= 0 || t >= 1) continue;
    g.fillStyle = i % 2 ? `rgba(255, 250, 224, ${Math.sin(Math.PI * t)})` : `rgba(255, 222, 130, ${Math.sin(Math.PI * t)})`;
    star(g, Math.cos(a) * d, Math.sin(a) * d - 0.9 + 0.7 * t, 0.1 + 0.12 * roll(f.seed, i, 8), 0, 0.22);
  }
}

/** A blinded foe: a band of white light across its eyes, and sparks dancing before them. `size` is about half its head across. */
export function drawBlinded(g: G, x: number, y: number, size: number, now: number, seed: number): void {
  stamp(g, '255, 250, 226', x, y, size * 1.35, size * 0.6, 0.6 + 0.12 * Math.sin(now * 5 + seed));
  g.fillStyle = `rgba(255, 255, 250, ${0.72 + 0.14 * Math.sin(now * 7 + seed)})`;
  g.beginPath();
  g.moveTo(x - size * 1.3, y);
  g.quadraticCurveTo(x, y - size * 0.34, x + size * 1.3, y);
  g.quadraticCurveTo(x, y + size * 0.34, x - size * 1.3, y);
  g.fill();
  for (let i = 0; i < 6; i++) {
    const a = now * 2.6 + seed + (i / 6) * TAU;
    // Those behind the head are fainter.
    const near = 0.5 + 0.5 * Math.sin(a);
    g.fillStyle = i % 2 ? `rgba(255, 255, 250, ${0.45 + 0.55 * near})` : `rgba(255, 240, 180, ${0.45 + 0.55 * near})`;
    star(g, x + Math.cos(a) * size * 1.1, y + Math.sin(a) * size * 0.36, (0.13 + 0.09 * near) * Math.max(1, size / 0.5) * (0.8 + 0.3 * Math.sin(now * 9 + i * 2)), a, 0.24);
  }
}

/** Seconds over which the stars of a stun die away as it ends. */
const STUN_FADE = 0.25;

/** A stunned foe: gold stars going round over its head, for as long as it is held (`left` seconds more). `size` is about half its head across. */
export function drawStunned(g: G, x: number, y: number, size: number, now: number, seed: number, left: number): void {
  const strength = clamp(left / STUN_FADE, 0, 1);
  const was = g.globalAlpha;
  g.globalAlpha = was * strength;
  // The ring they run on, in ink and gold, so it shows on any floor.
  for (const [wide, color] of [[0.1, 'rgba(30, 18, 8, 0.55)'], [0.045, 'rgba(255, 214, 92, 0.8)']] as const) {
    g.strokeStyle = color;
    g.lineWidth = wide;
    g.beginPath();
    g.ellipse(x, y, size, size * 0.32, 0, 0, TAU);
    g.stroke();
  }
  for (let i = 0; i < 4; i++) {
    const a = now * 4.6 + seed + (i / 4) * TAU;
    // The ones behind are smaller.
    const near = 0.5 + 0.5 * Math.sin(a);
    const s = 0.15 + 0.08 * near;
    const px = x + Math.cos(a) * size;
    const py = y + Math.sin(a) * size * 0.32;
    for (const [r, color] of [[s * 1.35, 'rgba(48, 26, 8, 0.9)'], [s, '#ffd64a'], [s * 0.5, '#fff6cf']] as const) {
      g.fillStyle = color;
      fiveStar(g, px, py, r, a * 0.7);
    }
  }
  g.globalAlpha = was;
}

/** A five-pointed star, filled. */
function fiveStar(g: G, x: number, y: number, r: number, turn: number): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = turn - Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.46 : r;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

// ── The gap closers ──────────────────────────────────────────────────────────────────────────

/** Seconds a Dread Leap is in the air on screen, and how high it goes. */
export const DREAD_LEAP_SECS = 0.27;
export const DREAD_LEAP_HIGH = 1.7;

/** How far along a dash or a leap the hero is drawn `age` seconds in: the game eases the jump on screen (Game.offset). */
const EASE = 14;
export const eased = (age: number): number => 1 - Math.exp(-EASE * age);
/** Tiles a Dawnglide goes at its longest. */
const GLIDE_REACH = 8;

const flying: Flight = { kind: 'leap', at: 0, secs: DREAD_LEAP_SECS, high: DREAD_LEAP_HIGH };
const arc: FlightPose = { z: 0, tilt: 0, stretch: 1 };

/** Its layers, outermost first: how wide (tiles) and what colour. */
const COMET = [
  [2, 'rgba(184, 15, 60, 0.3)'],
  [1.5, 'rgba(255, 32, 75, 0.95)'],
  [1.22, 'rgba(92, 8, 38, 0.98)'],
  [0.78, 'rgba(20, 7, 20, 1)'],
  [0.2, 'rgba(255, 204, 204, 0.85)'],
] as const;

/** A Dread Leap's trail: a comet of darkness, its edges burning crimson, along the way he leapt and slammed down. It is in the air, but behind him: it belongs under the bodies. */
export function drawComet(g: G, f: Fx, age: number, strength: number): void {
  const L = Math.hypot(f.x2 - f.x, f.y2 - f.y);
  const T = DREAD_LEAP_SECS;
  // It streams out behind him: his own back, not the comet, leads.
  const head = clamp(age - 0.02, 0, T);
  const tail = T * clamp((age - T * 0.5) / 0.32, 0, 1) ** 0.8;
  if (tail >= head || L < 0.3) return;
  const steps = 18;
  const px = (t: number): number => ((f.x2 - f.x) * eased(t)) / eased(T);
  const py = (t: number): number => ((f.y2 - f.y) * eased(t)) / eased(T) - 0.8 * (1 - t / T) - 0.3 - flightPose(flying, t, arc).z;
  const fade = 1 - (tail / T) ** 2;
  g.save();
  g.translate(f.x, f.y);
  g.globalAlpha = strength;
  /** Which way is straight out from the path at `t`, into `side`. */
  const side = { x: 0, y: 0 };
  const across = (t: number): void => {
    const nx = -(py(Math.min(T, t + 0.004)) - py(Math.max(0, t - 0.004)));
    const ny = px(Math.min(T, t + 0.004)) - px(Math.max(0, t - 0.004));
    const n = Math.hypot(nx, ny) || 1;
    side.x = nx / n;
    side.y = ny / n;
  };
  // Tatters of it left hanging along the way, to either side.
  g.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const t = tail + (head - tail) * roll(f.seed, i, 1);
    const b = Math.max(0, t - 0.03 - 0.03 * roll(f.seed, i, 4));
    const off = (i % 2 ? 1 : -1) * (0.45 + 0.55 * roll(f.seed, i, 2));
    g.strokeStyle = i % 3 ? `rgba(255, 60, 98, ${0.85 * fade})` : `rgba(40, 7, 24, ${0.95 * fade})`;
    g.lineWidth = 0.04 + 0.05 * roll(f.seed, i, 3);
    g.beginPath();
    across(b);
    g.moveTo(px(b) + side.x * off * 1.1, py(b) + side.y * off * 1.1);
    across(t);
    g.lineTo(px(t) + side.x * off * 0.8, py(t) + side.y * off * 0.8);
    g.stroke();
  }
  g.lineCap = 'butt';
  for (const [wide, color] of COMET) {
    g.globalAlpha = strength * fade;
    g.fillStyle = color;
    g.beginPath();
    for (let edge = 1; edge >= -1; edge -= 2) {
      for (let j = 0; j <= steps; j++) {
        const s = edge > 0 ? j / steps : 1 - j / steps;
        const t = tail + (head - tail) * s;
        across(t);
        // A long point behind, a round head, and edges that lick like flame.
        const round = Math.sqrt(1 - clamp((s - 0.84) / 0.16, 0, 1) ** 2);
        const w = (wide / 2) * s ** 0.7 * round * edge * (0.84 + 0.16 * Math.sin(s * 21 + f.seed * edge - age * 40));
        g.lineTo(px(t) + side.x * w, py(t) + side.y * w);
      }
    }
    g.closePath();
    g.fill();
  }
  g.restore();
}

/** A Dawnglide's wake: ribbons of light winding along the lane it struck, between the lane's edges. They end where the Guardian's own begin, streaming behind them. */
function drawGlide(g: G, f: Fx, age: number, life: number, layer: Layer): void {
  const L = Math.hypot(f.x2 - f.x, f.y2 - f.y);
  if (L < 0.2) return;
  const k = age / life;
  const head = L * eased(age);
  const tail = L * clamp((k - 0.3) / 0.7, 0, 1) ** 1.4;
  if (tail >= head) return;
  const fade = 1 - k ** 2.5;
  const lane = (f.a || 2.4) / 2;
  g.rotate(Math.atan2(f.y2 - f.y, f.x2 - f.x));
  if (layer === 'over') {
    // Glitter hanging over the lane.
    for (let i = 0; i < 16; i++) {
      const s = roll(f.seed, i, 1);
      const at = L * s;
      if (at > head || at < tail) continue;
      const t = clamp((age - s * 0.12) / (life - s * 0.12), 0, 1);
      g.fillStyle = i % 2 ? `rgba(255, 252, 230, ${Math.sin(Math.PI * t)})` : `rgba(255, 220, 120, ${Math.sin(Math.PI * t)})`;
      star(g, at, (roll(f.seed, i, 2) - 0.5) * 2 * lane, 0.1 + 0.12 * roll(f.seed, i, 3), 0, 0.22);
    }
    return;
  }
  const wash = g.createLinearGradient(tail, 0, head, 0);
  wash.addColorStop(0, 'rgba(255, 196, 70, 0)');
  wash.addColorStop(1, `rgba(255, 222, 130, ${0.42 * fade})`);
  g.fillStyle = wash;
  g.beginPath();
  g.moveTo(tail, 0);
  g.quadraticCurveTo(tail + (head - tail) * 0.35, -lane, head, -lane);
  g.lineTo(head + 0.4, 0);
  g.lineTo(head, lane);
  g.quadraticCurveTo(tail + (head - tail) * 0.35, lane, tail, 0);
  g.fill();
  g.strokeStyle = `rgba(255, 244, 200, ${0.75 * fade})`;
  g.lineWidth = 0.06;
  g.beginPath();
  g.moveTo(tail + (head - tail) * 0.3, -lane * 0.94);
  g.lineTo(head, -lane);
  g.moveTo(tail + (head - tail) * 0.3, lane * 0.94);
  g.lineTo(head, lane);
  g.stroke();
  const steps = 26;
  /** How far along the ribbons theirs take over. */
  const over = clamp((head - tail - 1.6) / (head - tail), 0.05, 1);
  for (const r of [0, 1, 2]) {
    const reach = lane * [0.72, 0.62, 0.34][r]!;
    const phase = [0, Math.PI, 1.4][r]! + f.seed;
    const wide = [0.3, 0.26, 0.2][r]!;
    const at = (s: number): number => tail + (head - tail) * s;
    const side = (s: number): number => reach * Math.sin(at(s) * 1.15 + phase + age * 2.4) * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, s * 0.92 + 0.06)));
    for (const [w, alpha, hot] of [[wide * 2, 0.35, false], [wide, 0.9, false], [wide * 0.4, 1, true]] as const) {
      const grad = g.createLinearGradient(tail, 0, head, 0);
      const c = hot ? '255, 254, 240' : r === 1 ? '255, 226, 140' : '255, 196, 66';
      grad.addColorStop(0, `rgba(${c}, 0)`);
      grad.addColorStop(over * 0.65, `rgba(${c}, ${alpha * fade})`);
      grad.addColorStop(over, `rgba(${c}, 0)`);
      g.fillStyle = grad;
      g.beginPath();
      // A ribbon turns as it winds, so it narrows where it is edge on.
      const breadth = (s: number): number => (w / 2) * Math.min(1, s * 5) * (0.35 + 0.65 * Math.abs(Math.cos(at(s) * 1.15 + phase + age * 2.4)));
      for (let j = 0; j <= steps; j++) g.lineTo(at(j / steps), side(j / steps) - breadth(j / steps));
      for (let j = steps; j >= 0; j--) g.lineTo(at(j / steps), side(j / steps) + breadth(j / steps));
      g.closePath();
      g.fill();
    }
  }
}

// ── Effects, by kind ─────────────────────────────────────────────────────────────────────────

/** Draws one of the Tanks' effects, if it is one with something in this layer. Returns whether it is one of theirs. */
export function drawTankFx(g: G, f: Fx, age: number, layer: Layer, strength: number): boolean {
  let x = f.x;
  let y = f.y;
  let paint: () => void;
  switch (f.kind) {
    case 'crater':
      paint = layer === 'under' ? () => landingUnder(g, f, f.r, age, f.life, GRAVE, !!f.power) : () => landingOver(g, f, f.r, age, f.life, GRAVE);
      break;
    case 'dawn':
      paint = layer === 'under' ? () => landingUnder(g, f, f.r, age, f.life, DAWN, false) : () => landingOver(g, f, f.r, age, f.life, DAWN);
      break;
    case 'comet': {
      const since = age - DREAD_LEAP_SECS;
      const life = f.life - DREAD_LEAP_SECS;
      if (since < 0) return true;
      x = f.x2;
      y = f.y2;
      paint = layer === 'under' ? () => landingUnder(g, f, f.r, since, life, GRAVE, false) : () => landingOver(g, f, f.r, since, life, GRAVE);
      break;
    }
    case 'glide':
      paint = () => drawGlide(g, f, age, f.life, layer);
      break;
    case 'blaze':
      paint = layer === 'under' ? () => blazeUnder(g, f, age, f.life) : () => blazeOver(g, f, age, f.life);
      break;
    case 'reprisal':
      paint = layer === 'under' ? () => reprisalUnder(g, f, age, f.life) : () => reprisalOver(g, f, age, f.life);
      break;
    case 'clash':
      if (layer === 'under') return true;
      paint = () => drawClash(g, f, age / f.life);
      break;
    default:
      return false;
  }
  g.save();
  g.translate(x, y);
  g.globalAlpha = strength;
  paint();
  g.restore();
  return true;
}

/** Dust where something came down hard or sprang up: `size` across, `age` seconds ago. */
export function drawDust(g: G, x: number, y: number, size: number, age: number, life: number, seed: number): void {
  const k = age / life;
  if (k < 0 || k >= 1) return;
  for (let i = 0; i < 9; i++) {
    const a = ((i + roll(seed, i, 1)) / 9) * TAU;
    const d = size * (0.35 + 0.95 * out(k, 2.4) * (0.7 + 0.3 * roll(seed, i, 2)));
    const s = size * (0.24 + 0.34 * k);
    stamp(g, '176, 164, 158', x + Math.cos(a) * d, y + Math.sin(a) * d * 0.5 - 0.25 * k, s, s * 0.8, 0.6 * (1 - k));
  }
}

// ── Auras ────────────────────────────────────────────────────────────────────────────────────

/** One tongue of flame standing at (x, y), bent by the draught. */
export function tongue(g: G, x: number, y: number, wide: number, tall: number, sway: number): void {
  g.beginPath();
  g.moveTo(x - wide, y);
  g.bezierCurveTo(x - wide * 1.25, y - tall * 0.35, x - wide * 0.2 + sway * 0.4, y - tall * 0.55, x + sway, y - tall);
  g.bezierCurveTo(x + wide * 0.45 + sway * 0.5, y - tall * 0.5, x + wide * 1.25, y - tall * 0.3, x + wide, y);
  g.quadraticCurveTo(x, y + wide * 0.7, x - wide, y);
  g.fill();
}

/**
 * Deathless: dark flames edged crimson, tall behind him and low before, over a pool of dark with a
 * burning rim. `boosted` (POWER) burns higher and hotter.
 */
export function drawDeathless(g: G, x: number, y: number, layer: 'back' | 'front', age: number, now: number, seed: number, boosted: boolean, strength: number): void {
  g.save();
  g.translate(x, y + 0.12);
  g.globalAlpha *= strength;
  // They leap up as it takes him.
  const surge = 1 + 0.7 * Math.max(0, 1 - age / 0.35);
  const big = (boosted ? 1.22 : 1) * surge;
  if (layer === 'back') {
    stamp(g, '10, 2, 8', 0, 0, 1.9 * big, 0.85 * big, 0.9);
    g.strokeStyle = `rgba(255, 46, 74, ${0.75 + 0.15 * Math.sin(now * 6)})`;
    g.lineWidth = 0.07;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * TAU;
      const d = 1.25 * big * (1 + 0.07 * Math.sin(a * 7 + now * 5) + 0.04 * Math.sin(a * 11 - now * 7));
      g.lineTo(Math.cos(a) * d, Math.sin(a) * d * 0.44);
    }
    g.stroke();
  }
  const n = layer === 'back' ? 11 : 7;
  for (const pass of [0, 1, 2]) {
    g.fillStyle = pass === 0 ? (boosted ? 'rgba(255, 92, 84, 0.95)' : 'rgba(226, 30, 62, 0.92)') : pass === 1 ? 'rgba(92, 6, 26, 0.95)' : 'rgba(16, 4, 14, 0.96)';
    const thin = pass === 0 ? 1 : pass === 1 ? 0.8 : 0.6;
    const low = pass === 0 ? 1 : pass === 1 ? 0.84 : 0.68;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) / n;
      const a = layer === 'back' ? Math.PI * (1 + s) : Math.PI * s;
      const px = Math.cos(a) * (layer === 'back' ? 1.02 : 1.12) * Math.min(big, 1.3);
      const py = Math.sin(a) * 0.42;
      const lick = 0.72 + 0.28 * Math.sin(now * 7.5 + i * 2.3 + seed) + 0.16 * Math.sin(now * 13 + i * 4.1);
      const mid = Math.sin(Math.PI * s);
      const tall = (layer === 'back' ? 1.25 + 1.5 * mid : 0.42 + 0.3 * (1 - mid)) * lick * big;
      const wide = (layer === 'back' ? 0.25 : 0.17) * (0.8 + 0.4 * roll(seed, i, 3));
      tongue(g, px, py, wide * thin, tall * low, (0.16 * Math.sin(now * 5 + i * 1.7) - px * 0.12) * low);
    }
  }
  if (layer === 'front') {
    for (let i = 0; i < 9; i++) {
      const k = (now * (0.7 + 0.25 * roll(seed, i, 4)) + roll(seed, i, 5)) % 1;
      const s = (0.05 + 0.06 * (1 - k)) * (boosted ? 1.3 : 1);
      g.fillStyle = i % 3 ? `rgba(255, 60, 80, ${1 - k})` : `rgba(255, 190, 170, ${1 - k})`;
      g.fillRect((roll(seed, i, 6) - 0.5) * 2.2 + 0.15 * Math.sin(now * 4 + i) - s / 2, 0.1 - k * 2.9 - s / 2, s, s);
    }
  }
  g.restore();
}

/** Seconds the dome of Shield's Up! takes to open to its full width. */
const OPENING = 0.28;

/** The dome of Shield's Up! seen from above: its edge on the ground exactly as far as it shelters, a wall of light standing on it. */
export function drawDome(g: G, x: number, y: number, radius: number, layer: Layer, age: number, now: number, strength: number): void {
  const R = radius * out(age / OPENING, 2.4);
  if (R < 0.1) return;
  g.save();
  g.translate(x, y);
  g.globalAlpha = strength;
  if (layer === 'under') {
    const inside = g.createRadialGradient(0, 0, R * 0.55, 0, 0, R);
    inside.addColorStop(0, 'rgba(255, 206, 90, 0.05)');
    inside.addColorStop(0.75, 'rgba(255, 210, 100, 0.12)');
    inside.addColorStop(1, 'rgba(255, 222, 130, 0.34)');
    g.fillStyle = inside;
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    g.fill();
    // Ribs of the dome, faint, bowing down to its edge.
    g.strokeStyle = 'rgba(255, 232, 160, 0.2)';
    g.lineWidth = 0.06;
    g.beginPath();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + now * 0.05;
      g.moveTo(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3);
      g.lineTo(Math.cos(a) * R, Math.sin(a) * R);
    }
    g.moveTo(R * 0.66, 0);
    g.arc(0, 0, R * 0.66, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(255, 196, 70, 0.5)';
    g.lineWidth = 0.3;
    g.beginPath();
    g.arc(0, 0, R - 0.15, 0, TAU);
    g.stroke();
    g.strokeStyle = 'rgba(255, 250, 224, 0.95)';
    g.lineWidth = 0.09;
    g.beginPath();
    g.arc(0, 0, R - 0.045, 0, TAU);
    g.stroke();
    // Little shields set round the edge, walking slowly.
    g.fillStyle = 'rgba(255, 240, 190, 0.9)';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU + now * 0.12;
      const px = Math.cos(a) * (R - 0.5);
      const py = Math.sin(a) * (R - 0.5);
      g.beginPath();
      g.moveTo(px - 0.13, py - 0.15);
      g.lineTo(px + 0.13, py - 0.15);
      g.lineTo(px + 0.13, py + 0.02);
      g.quadraticCurveTo(px + 0.1, py + 0.14, px, py + 0.22);
      g.quadraticCurveTo(px - 0.1, py + 0.14, px - 0.13, py + 0.02);
      g.closePath();
      g.fill();
    }
  }
  // The wall of light: behind those who stand in it at the back, before them at the front.
  g.globalCompositeOperation = 'lighter';
  const from = layer === 'under' ? Math.PI : 0;
  const high = 1.7;
  const rows = 14;
  // Each row twice as wide as the step between them, so that they lie two deep everywhere and no seam shows.
  g.lineWidth = (2 * high) / rows;
  for (let i = 0; i < rows; i++) {
    const up = (i + 0.5) / rows;
    g.strokeStyle = `rgba(255, 204, 92, ${0.15 * (1 - up) ** 1.5})`;
    g.beginPath();
    // It leans in as it rises, as the foot of a dome does.
    g.arc(0, -high * up, R * (1 - 0.035 * up ** 2), from, from + Math.PI);
    g.stroke();
  }
  // Light climbing it here and there.
  for (let i = 0; i < 15; i++) {
    const a = from + ((i + 0.5 + 0.3 * Math.sin(now * 0.7 + i * 2.3)) / 15) * Math.PI;
    const breathe = 0.5 + 0.5 * Math.sin(now * 2.4 + i * 1.9);
    shaft(g, '255, 226, 150', Math.cos(a) * R, Math.sin(a) * R, 0.5, 1.5 + 0.9 * breathe, 0.2 + 0.3 * breathe);
  }
  g.restore();
}

/** Seconds the shield and the wings of light painted with the Guardian stand before the ward takes their place. */
const WINGS = 0.55;

/** The Guardian under Shield's Up!: a bubble of gold about them that says nothing gets through. All but the glints on its skin is behind them. */
export function drawWard(g: G, x: number, y: number, tall: number, layer: 'back' | 'front', age: number, now: number, strength: number): void {
  tall = Math.max(1.2, tall);
  const ry = tall * 0.6;
  const rx = Math.max(1.15, ry * 0.86) * out((age - WINGS) / 0.2, 3);
  if (rx < 0.05) return;
  g.save();
  g.translate(x, y - tall * 0.44);
  g.globalAlpha *= strength;
  if (layer === 'back') {
    const skin = g.createRadialGradient(0, 0, rx * 0.55, 0, 0, rx);
    skin.addColorStop(0, 'rgba(255, 220, 120, 0)');
    skin.addColorStop(0.8, 'rgba(255, 214, 110, 0.16)');
    skin.addColorStop(1, 'rgba(255, 236, 170, 0.55)');
    g.save();
    g.scale(1, ry / rx);
    g.fillStyle = skin;
    g.beginPath();
    g.arc(0, 0, rx, 0, TAU);
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(255, 248, 214, 0.9)';
    g.lineWidth = 0.055;
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, TAU);
    g.stroke();
    // A band of light climbing it.
    const band = (now * 0.45) % 1;
    g.strokeStyle = `rgba(255, 244, 196, ${0.5 * Math.sin(Math.PI * band)})`;
    g.lineWidth = 0.07;
    g.beginPath();
    const by = ry * (1 - 2 * band);
    const bx = rx * Math.sqrt(Math.max(0, 1 - (by / ry) ** 2));
    g.ellipse(0, by, bx, bx * 0.3, 0, 0, Math.PI);
    g.stroke();
  } else {
    // Light sliding over it, close to its edge.
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255, 255, 246, 0.85)';
    g.lineWidth = 0.09;
    g.beginPath();
    g.ellipse(0, 0, rx * 0.84, ry * 0.84, 0, Math.PI * 1.08 + 0.05 * Math.sin(now * 2), Math.PI * 1.36);
    g.stroke();
    g.lineWidth = 0.05;
    g.beginPath();
    g.ellipse(0, 0, rx * 0.84, ry * 0.84, 0, Math.PI * 0.12, Math.PI * 0.3);
    g.stroke();
  }
  g.restore();
}

/** An ally in the shelter of Shield's Up!: a glint of gold at their feet and motes going up. */
export function drawSheltered(g: G, x: number, y: number, now: number, seed: number, strength: number): void {
  g.save();
  g.translate(x, y + 0.12);
  g.globalAlpha *= strength;
  stamp(g, '255, 210, 100', 0, 0, 0.95, 0.42, 0.55);
  g.strokeStyle = 'rgba(255, 236, 168, 0.75)';
  g.lineWidth = 0.045;
  const a = now * 1.6 + seed;
  g.beginPath();
  g.ellipse(0, 0, 0.72, 0.3, 0, a, a + 1.9);
  g.stroke();
  g.beginPath();
  g.ellipse(0, 0, 0.72, 0.3, 0, a + Math.PI, a + Math.PI + 1.9);
  g.stroke();
  for (let i = 0; i < 5; i++) {
    const k = (now * 0.55 + i / 5 + roll(seed, i, 1)) % 1;
    g.fillStyle = `rgba(255, 238, 170, ${0.95 * Math.sin(Math.PI * k)})`;
    star(g, Math.cos(i * 2.2 + seed) * 0.62, -0.1 - k * 1.7, 0.12 + 0.05 * Math.sin(now * 7 + i), 0, 0.22);
  }
  g.restore();
}

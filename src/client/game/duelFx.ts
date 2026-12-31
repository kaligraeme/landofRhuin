/**
 * How the Duelists' skills look in the world: the Dragoon's low sweep, spearhead, vault and lance of
 * light; the Blademaster's gale, lunges, cross and quick cuts; the Flame Warden's streak, crescent and
 * ball of fire and burning blade; the ring at the feet of a foe that is open, and what a blow that
 * finds one looks like; and fire on whoever burns. Drawn in world units (tiles) about a point, over
 * (`over`) or under (`under`) the bodies standing there, as the Tanks' are (tankFx.ts). What a skill
 * strikes is always drawn out to exactly where it strikes.
 */
import { SKILLS, WEAPONS } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { angleTo, clamp, dist } from '../../shared/geometry.js';
import { isWalkable } from '../../shared/map.js';
import type { EntitySnap, GameEvent } from '../../shared/protocol.js';
import { flightPose, VAULT_HIGH, VAULT_SECS, vaulted, type Flight, type FlightPose } from './flight.js';
import type { Effects, Fx } from './fx.js';
import { fillMoon } from './moon.js';
import { isFoeOpen, OPEN_COLOR } from './openings.js';
import { drawDust, eased, out, roll, shockFront, stamp, star, statusLeft, TAU, type Layer } from './tankFx.js';
import type { ClientEntity, World } from './world.js';

type G = CanvasRenderingContext2D;
interface Point {
  x: number;
  y: number;
}

// ── What a skill's effect looks like ─────────────────────────────────────────────────────────

/** The looks of the Duelists' skills (see Fx.kind), by the effect event the server sends as each goes off. */
export type DuelLook = 'dust' | 'spear' | 'vault' | 'gale' | 'lunge' | 'cross' | 'streak' | 'inferno';
const LOOKS: Record<string, { k: string; look: DuelLook }> = {
  sweepingStrike: { k: 'arc', look: 'dust' },
  piercingThrust: { k: 'thrust', look: 'spear' },
  vaultStrike: { k: 'dash', look: 'vault' },
  galeturn: { k: 'arc', look: 'gale' },
  bladeLunge: { k: 'dash', look: 'lunge' },
  executioner: { k: 'thrust', look: 'cross' },
  flashfire: { k: 'dash', look: 'streak' },
  infernoBurst: { k: 'burst', look: 'inferno' },
};
/** Seconds each look lasts, from its blow on. */
export const DUEL_LIFE: Record<DuelLook, number> = { dust: 1, spear: 0.5, vault: 0.8, gale: 0.8, lunge: 0.5, cross: 0.85, streak: 0.72, inferno: 0.8 };
/** Seconds after a skill should have gone off within which an effect can still be its. */
const LATE = 0.5;
/** A dash strikes this much further (tiles) than it takes its user. */
const PAST = 0.5;
/** How wide (tiles) the trail of a dash is that a wall turned aside: as the one who made it, for it went down none of the lane it struck. */
const TURNED = 0.9;

/**
 * The look of its own an effect event has, if it is one of the Duelists' skills going off. The event
 * does not name its skill, so it is told by the hero's latest act: the right kind of effect, when it
 * was due.
 */
export function duelLook(ev: { k: string }, act: { at: number; d: number; s?: string } | undefined, now: number): DuelLook | null {
  const own = act?.s !== undefined && Object.hasOwn(LOOKS, act.s) ? LOOKS[act.s] : undefined;
  if (!act || !own || own.k !== ev.k || Math.abs(now - act.at - act.d) > LATE) return null;
  return own.look;
}

/** The hue of the lance of light, for the sweeps and thrusts of the combo it lengthens. */
const REACH_HUE = 257;
/** The hue an effect event's look is painted in: that of its skill, but a swing of the lance grown under Wyrm's Reach burns as the lance itself does. */
export function duelHue(ev: { k: string; hue?: number }, act: { k: string } | undefined, snap: EntitySnap | undefined): number | undefined {
  return (ev.k === 'arc' || ev.k === 'thrust') && act?.k === 'atk' && snap && statusLeft(snap, 'wyrmsReach', 0) >= 0 ? REACH_HUE : ev.hue;
}

/** How long it is until a hero's painted blow falls, seconds from now: the slash of it or the thrust, or else just the end of its wind-up (Game.strikeDelay). */
type Strike = (blow?: 'arc' | 'thrust') => number;
/** Which of those a look goes with. */
const BLOWS: Partial<Record<DuelLook, 'arc' | 'thrust'>> = { dust: 'arc', gale: 'arc', spear: 'thrust', cross: 'thrust' };

/**
 * Seconds from the word that a blow of one of these skills hit until it is seen to, as blowSeen has it
 * for the Tanks': a Vault Strike hits as its user lands (`sinceAct` seconds after it began), a dash as
 * they go by, `far` tiles from where they set out, and the rest as their effect goes off, with the
 * painted blow (`strike`, as for duelFx): a Sweeping Strike as its wave is half way round.
 */
export function duelSeen(skill: string, sinceAct: number, strike: Strike, far: number): number {
  const look = Object.hasOwn(LOOKS, skill) ? LOOKS[skill]?.look : undefined;
  if (look === 'vault') return Math.max(0, VAULT_SECS - sinceAct);
  const d = SKILLS[skill]?.delivery;
  if (d?.kind === 'dash') return look ? passing(far / d.distance) : 0;
  if (look === 'inferno') return Math.max(INDRAWN, strike());
  return look ? strike(BLOWS[look]) + (look === 'dust' ? sweptAt(0.5) : 0) : 0;
}
/** Seconds until a dash is seen to come this share of its way: the inverse of `eased`. */
function passing(share: number): number {
  let secs = 0;
  while (secs < 0.2 && eased(secs) < Math.min(0.94, share)) secs += 0.005;
  return Math.min(0.2, secs);
}

/** How long a skill puts a status on its user (seconds), with its Gleam or without: the longer. */
function lasts(skill: string, status: string): number {
  const all = [...(SKILLS[skill]?.effects ?? []), ...(SKILLS[skill]?.gleam?.effects ?? [])];
  return Math.max(0, ...all.map((e) => (e.kind === 'status' && e.status === status ? e.duration : 0)));
}
export const REACH_SECS = lasts('wyrmsReach', 'wyrmsReach');
export const TEMPO_SECS = lasts('twinTempo', 'twinTempo');
export const KINDLE_SECS = lasts('kindle', 'kindle');

/** Seconds the fire on the foes is drawn in before an Inferno Burst blows: at least that long, and longer where the painted blow lets it. */
const INDRAWN = 0.14;
/** Seconds a cut of the combo under Twin Tempo takes to fade: it is still there as the next lands, and gone before the one after. */
export const TEMPO_FADE = 0.7;

/** The least (tiles) that is seen of a thrust straight into a wall. */
const STUB = 1;
/**
 * A swing or a thrust as far as it is to be seen, where it strikes only by sight: a thrust ends at the
 * wall it meets, once that is across all of its lane. So does every Piercing Thrust; one of the combo
 * only in what it gains by Wyrm's Reach, for within the lance's own length it strikes whatever is
 * there. (A lengthened sweep is cut off at the walls as it is drawn: Fx.walled.)
 */
export function reached(ev: Extract<GameEvent, { e: 'fx' }>, world: World): { ev: Extract<GameEvent, { e: 'fx' }>; walled: boolean } {
  const e = ev.k === 'arc' || ev.k === 'thrust' ? world.ents.get(ev.s ?? -1) : undefined;
  if (!e) return { ev, walled: false };
  const long = statusLeft(e.snap, 'wyrmsReach', 0) >= 0;
  if (ev.k === 'arc') return { ev, walled: long };
  const act = world.acts.get(e.id);
  const skill = duelLook(ev, act, performance.now() / 1000) ? SKILLS[act?.s ?? '']?.delivery : undefined;
  const bySight = skill?.kind === 'thrust' && !!skill.sight;
  if (!long && !bySight) return { ev, walled: false };
  const from = { x: ev.x ?? e.x, y: ev.y ?? e.y };
  const far = ev.r ?? 0;
  let r = 0;
  // Down the middle of its lane, and to either corner of its end: past the edge of a pillar it goes on.
  for (const side of [0, -1, 1]) {
    const d = (ev.d ?? 0) + Math.atan2((side * (ev.a ?? 0)) / 2, far);
    let at = 0;
    while (at < far && isWalkable(world.map, Math.floor(from.x + Math.cos(d) * at), Math.floor(from.y + Math.sin(d) * at))) at += 0.1;
    r = Math.max(r, at);
  }
  return { ev: { ...ev, r: clamp(r, bySight ? Math.min(STUB, far) : far - (STATUSES.wyrmsReach?.reach ?? 0), far) }, walled: false };
}

/**
 * An effect event of one of the Duelists goes off: their own look in place of the plain sweep, thrust,
 * burst or streak. Returns whether the event has been dealt with.
 */
export function duelFx(ev: Extract<GameEvent, { e: 'fx' }>, world: World, fx: Effects, strike: Strike): boolean {
  const now = performance.now() / 1000;
  // A vault brings its own landing.
  if (ev.k === 'impact' && fx.fx.some((f) => f.kind === 'vault' && now - f.born < 0.2 && Math.hypot(f.x2 - (ev.x ?? 0), f.y2 - (ev.y ?? 0)) < 0.3)) return true;
  const id = ev.s;
  const e = id === undefined ? undefined : world.ents.get(id);
  if (id === undefined || !e) return false;
  const act = world.acts.get(id);
  const mine = id === world.meId;
  const x = ev.x ?? e.x;
  const y = ev.y ?? e.y;
  const d = ev.d ?? 0;
  const base = { x, y, x2: 0, y2: 0, follow: null as number | null, hue: ev.hue ?? 0, r: ev.r ?? 1, a: ev.a ?? 0, d, stone: world.theme.palette.floor, ...(mine ? {} : { faint: true }) };
  const look = duelLook(ev, act, now);
  if (!look) {
    // Where Blazing Crescent goes through a foe, the foe itself flares up (duelHit).
    if (ev.k === 'impact' && WEAPONS[e.spawn.weapon ?? '']?.id === 'flame_sword') return true;
    // The combo under Twin Tempo, whatever else it does.
    if ((ev.k !== 'arc' && ev.k !== 'thrust') || act?.k !== 'atk' || statusLeft(e.snap, 'twinTempo', 0) < 0) return false;
    fx.add({ ...base, kind: 'tempo', follow: id, power: ev.k === 'thrust' ? 1 : 0, born: now + strike(ev.k), life: TEMPO_FADE });
    return true;
  }
  const life = DUEL_LIFE[look];
  switch (look) {
    case 'vault':
    case 'lunge':
    case 'streak': {
      // They face the way they go, and are where it ends already as far as the server is concerned.
      if (ev.l) world.travels.set(id, { d, at: now });
      // One that a wall turned aside leaves its fire or its cuts the way its user went, and says no more than that.
      const l = (ev.l ?? 0) + (look === 'vault' || !ev.a ? 0 : PAST);
      const lane = { ...base, a: ev.a || TURNED, kind: look, x2: x + Math.cos(d) * l, y2: y + Math.sin(d) * l, born: now, life };
      if (look !== 'vault') fx.add(lane);
      else {
        const def = SKILLS.vaultStrike?.delivery;
        world.vaults(id, { x, y }, now);
        fx.add({ ...lane, r: def?.kind === 'leap' ? def.radius : base.r, lead: VAULT_SECS, life: life + VAULT_SECS, quake: 0.35 });
      }
      break;
    }
    case 'inferno': {
      const skill = SKILLS.infernoBurst;
      const marks = [];
      for (const foe of world.enemies()) if (skill && dist(foe, { x, y }) < base.r + foe.spawn.radius) marks.push({ x: foe.x - x, y: foe.y - y, open: isFoeOpen(skill, foe.snap) });
      const lead = Math.max(INDRAWN, strike(BLOWS[look]));
      fx.add({ ...base, kind: look, marks, born: now, lead, life: life + lead, quake: marks.some((m) => m.open) ? 0.55 : 0.35 });
      break;
    }
    case 'spear':
    case 'cross':
      fx.add({ ...base, kind: look, born: now + strike(BLOWS[look]), life, quake: look === 'cross' ? 0.3 : 0.2 });
      break;
    default:
      fx.add({ ...base, kind: look, follow: look === 'gale' ? id : null, by: id, born: now + strike(BLOWS[look]), life });
      break;
  }
  return true;
}

/**
 * A blow is seen to land: one that found its foe open bursts turquoise, cut the way it went, and any
 * struck by the bearer of Kindle flares up, or that a Blazing Crescent goes through. (Fire that goes on
 * burning is no blow.)
 */
export function duelHit(ev: Extract<GameEvent, { e: 'dmg' }>, world: World, fx: Effects): void {
  const foe = world.ents.get(ev.t);
  const from = world.ents.get(ev.s);
  if (!foe || foe.spawn.team !== 'enemy' || !from) return;
  const at = { x: foe.x, y: foe.y, x2: 0, y2: 0, follow: null, hue: 0, ...(ev.s === world.meId ? {} : { faint: true }) };
  if (ev.o) {
    // Out of the middle of an Inferno Burst; from the hero who struck, otherwise.
    const blast = ev.n === SKILLS.infernoBurst?.name ? fx.fx.findLast((f) => f.kind === 'inferno' && dist(f, foe) < f.r + foe.spawn.radius) : undefined;
    const d = blast && dist(blast, foe) > 0.3 ? angleTo(blast, foe) : angleTo(from, foe);
    fx.add({ ...at, kind: 'opened', r: clamp(foe.spawn.radius * 1.5, 0.9, 3), d, life: 0.5 });
  }
  if (ev.n === SKILLS.blazingCrescent?.name || (statusLeft(from.snap, 'kindle', 0) >= 0 && !DOTS.has(ev.n ?? ''))) fx.add({ ...at, kind: 'pop', r: clamp(foe.spawn.radius * 1.15, 0.65, 1.8), life: 0.4 });
}
/** What damage over time is called. */
const DOTS = new Set(Object.values(STATUSES).filter((s) => s.dot).map((s) => s.name));

// ── Openings ─────────────────────────────────────────────────────────────────────────────────

/** How far off (tiles) you still see which foes are open. */
export const OPEN_SEEN = 14;
/** The ring at the feet of an open foe: how far out it lies from a foe this big. */
export const openRing = (radius: number): number => radius + 0.42;

/** The turquoise of an opening as "r, g, b", and a paler one for its brightest parts. */
const OPEN = [1, 3, 5].map((i) => parseInt(OPEN_COLOR.slice(i, i + 2), 16)).join(', ');
const OPEN_PALE = '176, 255, 244';

/** A foe that is open to you: a broken ring on the ground round its feet, turning slowly, for as long as it is (`age` seconds so far). */
export function drawOpen(g: G, x: number, y: number, radius: number, age: number, now: number): void {
  // It snaps shut round the foe as it opens.
  const k = out(age / 0.14, 3);
  const R = openRing(radius) * (1.5 - 0.5 * k);
  const wide = 0.11 + 0.025 * Math.min(2, radius);
  const n = radius > 1.4 ? 5 : 3;
  const gap = 0.3 / Math.max(1, radius);
  g.save();
  g.translate(x, y);
  g.rotate(now * 0.7);
  g.globalAlpha *= k;
  // Dark under it, so that it shows on any floor and in any light a foe's own blow throws on the ground.
  for (const [w, color] of [[wide + 0.11, 'rgba(2, 26, 30, 0.8)'], [wide, `rgba(${OPEN}, 1)`], [wide * 0.34, `rgba(${OPEN_PALE}, 0.95)`]] as const) {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      g.moveTo(Math.cos(a + gap) * R, Math.sin(a + gap) * R);
      g.arc(0, 0, R, a + gap, a + TAU / n - gap);
    }
    g.stroke();
  }
  // In each gap a wedge points in: here.
  const s = 0.2 + 0.05 * Math.min(2, radius);
  for (const [grow, color] of [[0.075, 'rgba(2, 26, 30, 0.8)'], [0, `rgba(${OPEN}, 1)`]] as const) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const c = Math.cos(a);
      const q = Math.sin(a);
      const tip = R - s * 0.95 - grow * 1.6;
      const back = R + s * 0.45 + grow;
      const half = s * 0.62 + grow;
      g.moveTo(c * tip, q * tip);
      g.lineTo(c * back - q * half, q * back + c * half);
      g.lineTo(c * back + q * half, q * back - c * half);
      g.closePath();
    }
    g.fill();
  }
  g.restore();
}

/** A blow goes into an opening: a turquoise cut right through the foe the way the blow went, and shards of it driven out beyond. */
function drawOpened(g: G, f: Fx, age: number): void {
  const k = age / f.life;
  const fade = 1 - k ** 2;
  stamp(g, OPEN, 0, 0, f.r * 1.5, f.r * 1.5, 0.75 * (1 - k) ** 1.5);
  g.save();
  g.rotate(f.d ?? 0);
  // Its ring breaks, and is driven on with the blow.
  g.strokeStyle = `rgba(${OPEN}, ${0.9 * fade})`;
  g.lineWidth = 0.13 * (1 - k) + 0.03;
  const R = f.r * (0.7 + 0.75 * out(k, 2.4));
  g.beginPath();
  for (const [from, to] of [[0.25, 1.05], [-1.05, -0.25], [1.5, 2.3], [-2.3, -1.5]] as const) {
    g.moveTo(Math.cos(from) * R, Math.sin(from) * R);
    g.arc(0, 0, R, from, to);
  }
  g.stroke();
  // The cut: a long thin leaf, through and through.
  const head = f.r * (0.2 + 1.9 * out(k * 2.2, 2.5));
  const tail = -f.r * 1.3 + f.r * 2.4 * clamp((k - 0.25) / 0.75, 0, 1) ** 1.3;
  for (const [w, color] of [[0.3, `rgba(${OPEN}, ${0.95 * fade})`], [0.13, `rgba(${OPEN_PALE}, ${fade})`]] as const) {
    const half = f.r * w * (1 - k * 0.7);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(tail, 0);
    g.quadraticCurveTo((head + tail) / 2, -half, head, 0);
    g.quadraticCurveTo((head + tail) / 2, half, tail, 0);
    g.fill();
  }
  for (let i = 0; i < 11; i++) {
    const a = (roll(f.seed, i, 1) - 0.5) * 1.5;
    const d = f.r * (0.4 + (1.1 + 0.9 * roll(f.seed, i, 2)) * out(k, 2));
    const len = f.r * (0.2 + 0.26 * roll(f.seed, i, 3)) * (1 - k * 0.6);
    const half = len * 0.24;
    const c = Math.cos(a);
    const q = Math.sin(a);
    g.fillStyle = i % 3 ? `rgba(${OPEN}, ${fade})` : `rgba(${OPEN_PALE}, ${fade})`;
    g.beginPath();
    g.moveTo(c * (d + len), q * (d + len));
    g.lineTo(c * d - q * half, q * d + c * half);
    g.lineTo(c * (d - len * 0.5), q * (d - len * 0.5));
    g.lineTo(c * d + q * half, q * d - c * half);
    g.closePath();
    g.fill();
  }
  g.restore();
}

// ── Fire ─────────────────────────────────────────────────────────────────────────────────────

/** Chance, thrown once: a table to look noise up in, for a sheet of fire asks for it a million times. */
const CHANCE = Float32Array.from({ length: 1024 }, (_, i) => roll(3, i, 100));
/** Smooth noise (0 to 1) over the plane, that comes round again every `tall` up it. */
function noise(x: number, y: number, tall: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = (x - xi) ** 2 * (3 - 2 * (x - xi));
  const v = (y - yi) ** 2 * (3 - 2 * (y - yi));
  const low = (((yi % tall) + tall) % tall) * 131 + Math.floor(seed * 37);
  const high = ((((yi + 1) % tall) + tall) % tall) * 131 + Math.floor(seed * 37);
  const at = (i: number): number => CHANCE[i & 1023] as number;
  return (at(xi * 57 + low) * (1 - u) + at(xi * 57 + 57 + low) * u) * (1 - v) + (at(xi * 57 + high) * (1 - u) + at(xi * 57 + 57 + high) * u) * v;
}
/** The colours fire goes through as it gets hotter: how hot, red, green, blue, and how thick. */
const HEATS = [
  [0, 60, 12, 8, 0],
  [0.05, 122, 18, 8, 0.7],
  [0.2, 206, 44, 10, 0.92],
  [0.42, 255, 112, 24, 1],
  [0.66, 255, 184, 58, 1],
  [0.9, 255, 240, 176, 1],
] as const;
/** Puts the colour of so much heat at pixel `i`: in bands with soft edges, as flames are drawn. */
function heatTo(data: Uint8ClampedArray, i: number, heat: number): void {
  if (heat <= 0) return;
  let n = 0;
  while (n < HEATS.length - 1 && heat >= (HEATS[n + 1] as (typeof HEATS)[number])[0]) n++;
  const low = HEATS[n] as (typeof HEATS)[number];
  const high = HEATS[Math.min(HEATS.length - 1, n + 1)] as (typeof HEATS)[number];
  // Each band goes over into the next in the last third of its width.
  const t = high === low ? 0 : clamp(((heat - low[0]) / (high[0] - low[0]) - 0.66) / 0.34, 0, 1);
  data[i] = low[1] + (high[1] - low[1]) * t;
  data[i + 1] = low[2] + (high[2] - low[2]) * t;
  data[i + 2] = low[3] + (high[3] - low[3]) * t;
  data[i + 3] = 255 * (low[4] + (high[4] - low[4]) * t);
}

/** A small flame's frames, painted once: how many, how many a second, and how big each is (pixels). */
const FLAMES = 12;
const FLAME_FPS = 16;
const FW = 30;
const FH = 44;
/** Where a flame stands in its frame: this far up from the bottom edge. */
const FOOT = 5;
let flames: HTMLCanvasElement | null = null;
function flameSheet(): HTMLCanvasElement {
  if (flames) return flames;
  flames = document.createElement('canvas');
  flames.width = FW * FLAMES;
  flames.height = FH;
  const g = flames.getContext('2d') as G;
  const img = g.createImageData(flames.width, FH);
  for (let n = 0; n < FLAMES; n++) {
    const t = n / FLAMES;
    for (let y = 0; y < FH; y++) {
      // 0 at its foot, 1 at the top of the frame.
      const v = (FH - FOOT - y - 0.5) / (FH - FOOT);
      for (let x = 0; x < FW; x++) {
        const u = ((x + 0.5) / FW - 0.5) * 2;
        const sway = 0.26 * v * Math.sin(TAU * (t - v * 0.9));
        // Licks climb it: the noise runs up it once round for every time through the frames.
        const lick = noise(u * 2.1 + 7, v * 3.4 - t * 4, 4, 3) * 0.62 + noise(u * 4.4 + 3, v * 6.8 - t * 8, 8, 4) * 0.38;
        const half = v < 0 ? 0.62 * Math.sqrt(Math.max(0, 1 - (v * -7.5) ** 2)) : 0.62 + 0.14 * Math.sin(Math.min(1, v * 4) * Math.PI) - 0.5 * v;
        const body = half <= 0 ? -1 : 1 - Math.abs(u - sway) / half;
        heatTo(img.data, (y * flames.width + n * FW + x) * 4, body * 0.95 + (lick - 0.62) * (0.35 + 1.5 * Math.max(0, v)) - 0.52 * Math.max(0, v) + 0.12);
      }
    }
  }
  g.putImageData(img, 0, 0);
  return flames;
}

/** A ball of fire going up, painted once: so many frames of its life, each this many pixels across. */
const BALLS = 12;
const BALL = 176;
const balls: HTMLCanvasElement[] = [];
/** It bursts white-hot, rolls outward in billows, and burns out from the middle. */
function fireball(n: number): HTMLCanvasElement {
  const done = balls[n];
  if (done) return done;
  const c = document.createElement('canvas');
  c.width = c.height = BALL;
  const g = c.getContext('2d') as G;
  const img = g.createImageData(BALL, BALL);
  const k = n / (BALLS - 1);
  const grown = 0.62 + 0.38 * out(k * 1.6, 2);
  for (let y = 0; y < BALL; y++) {
    for (let x = 0; x < BALL; x++) {
      const u = ((x + 0.5) / BALL - 0.5) * 2;
      const v = ((y + 0.5) / BALL - 0.5) * 2;
      const r = Math.hypot(u, v);
      if (r >= 1) continue;
      // Billows, each pushed about by broader ones, and carried out as it grows.
      const px = (u / grown) * 3.2 + 20;
      const py = (v / grown) * 3.2 + 20;
      const bend = noise(px * 0.6, py * 0.6 + k * 1.2, 97, 5) - 0.5;
      const fold = 1 - Math.abs(noise(px + bend * 2.6, py - bend * 2.6 - k, 97, 6) * 2 - 1);
      const fine = noise(px * 2.3 - bend * 3, py * 2.3 - k * 2, 97, 7);
      const texture = fold * 0.6 + fine * 0.4;
      // White-hot at first; the middle cools before the rim, which is thinner.
      const heat = 1.1 - 0.93 * k + (texture - 0.55) * (0.75 + 0.75 * k) - 0.42 * (1 - k) * r ** 2 - 0.32 * k * (1 - r) - 0.5 * clamp((r - 0.93) / 0.07, 0, 1) - 0.42 * Math.max(0, k - 0.72);
      heatTo(img.data, (y * BALL + x) * 4, heat);
    }
  }
  g.putImageData(img, 0, 0);
  balls[n] = c;
  return c;
}

/** Paints all of it ahead of its first use, a picture at a time. */
export function* paintFire(): Generator<void> {
  flameSheet();
  for (let n = 0; n < BALLS; n++) {
    yield;
    fireball(n);
  }
}

/** A small flame standing at (x, y), `tall` tiles high. `n` tells one from another. */
export function drawFlame(g: G, x: number, y: number, tall: number, now: number, n: number, alpha = 1, turn = 0): void {
  if (tall < 0.05 || alpha <= 0.01) return;
  const frame = Math.floor(now * FLAME_FPS + n * 3.7) % FLAMES;
  // The flame itself fills about three quarters of its frame.
  const h = tall * 1.32;
  const w = (h * FW) / FH;
  const was = g.globalAlpha;
  g.globalAlpha = was * alpha;
  if (turn) {
    g.save();
    g.translate(x, y);
    g.rotate(turn);
    g.drawImage(flameSheet(), frame * FW, 0, FW, FH, -w / 2, -h * (1 - FOOT / FH), w, h);
    g.restore();
  } else g.drawImage(flameSheet(), frame * FW, 0, FW, FH, x - w / 2, y - h * (1 - FOOT / FH), w, h);
  g.globalAlpha = was;
}

/** The colours of fire as "r, g, b": its light, its heart, and the smoke it leaves. */
const EMBER = '255, 122, 36';
const HOT = '255, 238, 176';
const CHAR = '20, 8, 6';

/** How many flames a burning body this tall has: more freshly lit (`ablaze`), and more on a big one, not bigger ones. */
export const burnCount = (tall: number, ablaze: boolean): number => Math.round((ablaze ? 7 : 4) * clamp(tall / 2.4, 1, 1.7));
/** Where `n` flames stand on a burning body: across it (-1 to 1) and up it (0 at the feet, 1 at the top of the head), the ones behind first. */
export function burnSpots(seed: number, n: number): { across: number; up: number; size: number }[] {
  return Array.from({ length: n }, (_, i) => {
    // Spread evenly up the body and, out of step with that, to either side of its middle.
    const up = 0.08 + (0.66 * (i + 0.6 * roll(seed, i, 2))) / n;
    const out = (i * 0.618 + roll(seed, 0, 1)) % 1;
    return { across: (i % 2 ? 1 : -1) * (0.22 + 0.74 * out) * (1 - 0.4 * up), up, size: 0.75 + 0.4 * roll(seed, i, 3) };
  }).sort((a, b) => b.up - a.up);
}

/** A burning foe: small flames on its body, `tall` and `wide` (half of it) in tiles. `at` tells where a spot on it is now, for one that lies on the ground. */
export function drawBurning(g: G, at: (across: number, up: number) => Point, wide: number, tall: number, now: number, seed: number, ablaze: boolean, strength: number): void {
  const mid = at(0, tall * 0.42);
  stamp(g, EMBER, mid.x, mid.y, wide * 1.7, tall * 0.62, (ablaze ? 0.46 : 0.26) * strength);
  const size = clamp(tall * 0.3, 0.42, 1) * (ablaze ? 1.06 : 0.8);
  let i = 0;
  for (const s of burnSpots(seed, burnCount(tall, ablaze))) {
    const p = at(s.across * wide, s.up * tall);
    drawFlame(g, p.x, p.y, size * s.size * (0.9 + 0.1 * Math.sin(now * 7 + i)), now, seed + i, strength);
    i++;
  }
  // Sparks going up from it.
  for (let j = 0; j < (ablaze ? 5 : 2); j++) {
    const k = (now * (0.8 + 0.3 * roll(seed, j, 5)) + roll(seed, j, 6)) % 1;
    g.fillStyle = j % 2 ? `rgba(${HOT}, ${strength * (1 - k)})` : `rgba(${EMBER}, ${strength * (1 - k)})`;
    const p = at((roll(seed, j, 7) - 0.5) * 1.6 * wide, tall * 0.5);
    g.fillRect(p.x + 0.12 * Math.sin(now * 5 + j), p.y - k * (tall * 0.5 + 0.5), 0.07, 0.07);
  }
}

/** A foe struck by a burning blade: a burst of fire, there and gone. */
function drawPop(g: G, f: Fx, age: number, now: number): void {
  const k = age / f.life;
  stamp(g, EMBER, 0, 0, f.r * 1.7, f.r * 1.7, 0.85 * (1 - k) ** 1.4);
  if (k < 0.45) {
    // Its core burns down white-hot: paled, it would be a dull patch.
    g.fillStyle = `rgba(${HOT}, 1)`;
    star(g, 0, 0, f.r * (1 - 1.8 * k), f.seed, 0.24);
  }
  for (let i = 0; i < 7; i++) {
    const a = ((i + 0.6 * roll(f.seed, i, 1)) / 7) * TAU;
    const d = f.r * (0.25 + 0.95 * out(k, 2.2) * (0.7 + 0.4 * roll(f.seed, i, 2)));
    // They point the way they are flung.
    drawFlame(g, Math.cos(a) * d, Math.sin(a) * d - 0.2 * k, f.r * (0.75 - 0.4 * k), now, f.seed + i, clamp((1 - k) * 2, 0, 1), a + Math.PI / 2);
  }
}

/** A crescent of flame in flight along x, exactly `r` to each side of the way it goes, fire streaming back from it. */
export function drawFireCrescent(g: G, r: number, now: number, seed: number): void {
  // Two circles through its horns, which stand `r` out: the front one bows further ahead.
  const horn = -0.42 * r;
  const nose = 0.45 * r;
  const curve = (bow: number, half: number): { x: number; R: number; a: number } => {
    const R = (bow * bow + half * half) / (2 * bow);
    return { x: horn + bow - R, R, a: Math.asin(Math.min(1, half / R)) };
  };
  const moon = (front: number, back: number, half: number): void => {
    const o = curve(front - horn, half);
    const i = curve(Math.max(0.05, back - horn), half);
    const wide = front - horn > half ? Math.PI - o.a : o.a;
    g.beginPath();
    g.arc(o.x, 0, o.R, -wide, wide);
    g.arc(i.x, 0, i.R, i.a, -i.a, true);
    g.closePath();
    g.fill();
  };
  stamp(g, EMBER, -0.1 * r, 0, r * 1.25, r * 1.25, 0.7);
  // Tongues licking back from it.
  const n = Math.round(5 + r * 3);
  for (const [color, long, thin] of [['rgba(200, 40, 8, 0.75)', 1.25, 1], ['rgba(255, 120, 28, 0.9)', 0.9, 0.72], ['rgba(255, 206, 96, 0.95)', 0.5, 0.45]] as const) {
    g.fillStyle = color;
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const y = ((i + 0.5) / n - 0.5) * 2 * r * 0.94;
      const x = horn + (nose - horn) * Math.sqrt(Math.max(0, 1 - (y / r) ** 2)) - 0.12 * r;
      const half = (r / n) * 1.15 * thin;
      const len = long * (0.65 + 0.35 * Math.sin(now * 26 + i * 2.4 + seed)) * (0.7 + 0.45 * (1 - Math.abs(y) / r)) * Math.min(1.5, 0.6 + r * 0.5);
      // None leans out past its horns.
      const drift = clamp(y + 0.16 * Math.sin(now * 17 + i * 3.1), -r, r);
      g.moveTo(x, clamp(y - half, -r, r));
      g.quadraticCurveTo(x - len * 0.5, y - half * 0.7, x - len, drift);
      g.quadraticCurveTo(x - len * 0.5, y + half * 0.7, x, clamp(y + half, -r, r));
      g.closePath();
    }
    g.fill();
  }
  g.fillStyle = '#ff7a1e';
  moon(nose, nose - 0.5 * r, r);
  g.fillStyle = '#ffc04a';
  moon(nose, nose - 0.32 * r, r * 0.97);
  g.fillStyle = '#fff4c8';
  moon(nose, nose - 0.15 * r, r * 0.92);
}

/** A Flashfire: a lane of flame on the floor from where it began to where it ended, `f.a` across, that burns out from its beginning. */
function drawStreak(g: G, f: Fx, age: number, now: number, layer: Layer): void {
  const L = Math.hypot(f.x2 - f.x, f.y2 - f.y);
  if (L < 0.2) return;
  const lane = (f.a || 2.2) / 2;
  const dir = Math.atan2(f.y2 - f.y, f.x2 - f.x);
  const c = Math.cos(dir);
  const s = Math.sin(dir);
  const head = L * eased(age);
  /** Seconds the flame takes to die, and how strongly it still burns `at` tiles along. */
  const burn = 0.5;
  const alight = (at: number): number => {
    const lit = age - passing(at / L) - 0.02;
    return lit <= 0 ? 0 : clamp(1.25 - (lit / burn) * (1.25 - 0.35 * (at / L)), 0, 1);
  };
  if (layer === 'under') {
    g.save();
    g.rotate(dir);
    const bed = g.createLinearGradient(0, 0, L, 0);
    const coal = g.createLinearGradient(0, 0, L, 0);
    for (let i = 0; i <= 6; i++) {
      const v = alight((i / 6) * L);
      bed.addColorStop(i / 6, `rgba(${CHAR}, ${0.6 * Math.min(1, v * 1.6)})`);
      coal.addColorStop(i / 6, `rgba(228, 82, 18, ${0.62 * v})`);
    }
    // Charred to exactly its edges, ragged, and glowing inside them.
    const rag = (inset: number): void => {
      g.beginPath();
      const n = Math.max(8, Math.round(head * 6));
      for (const side of [-1, 1]) {
        for (let q = 0; q <= n; q++) {
          const i = side < 0 ? q : n - q;
          const x = (head * i) / n;
          g.lineTo(x, side * (lane - inset * noise(x * 2.6 + side * 9, 0.5, 97, f.seed)) * Math.min(1, 0.45 + (i / n) * 3));
        }
      }
      g.closePath();
      g.fill();
    };
    g.fillStyle = bed;
    rag(0.16);
    g.fillStyle = coal;
    rag(0.8);
    // Its heart: one line of light, down the middle, as the hero went.
    const hot = clamp(1 - age / 0.28, 0, 1);
    if (hot > 0) {
      g.fillStyle = `rgba(${HOT}, ${0.95 * hot})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.quadraticCurveTo(head * 0.7, -lane * 0.42, head + 0.2, 0);
      g.quadraticCurveTo(head * 0.7, lane * 0.42, 0, 0);
      g.fill();
    }
    g.restore();
  }
  // The flames stand along it, those further off first; the nearest row stands before whoever is in it.
  const rows = 5;
  const n = Math.max(3, Math.round(L * 1.15));
  for (let q = 0; q < rows; q++) {
    const row = s >= 0 ? q : rows - 1 - q;
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.2 + 0.6 * roll(f.seed, i, 10 + row)) / n) * L;
      const side = ((row + 0.5) / rows - 0.5) * 2 * lane * 0.92 + 0.16 * (roll(f.seed, i, 20 + row) - 0.5);
      if ((side * c > lane * 0.6) !== (layer === 'over')) continue;
      const v = alight(at);
      if (v <= 0) continue;
      drawFlame(g, c * at - s * side, s * at + c * side, (0.55 + 0.6 * roll(f.seed, i, 30 + row)) * (0.35 + 0.65 * v), now, f.seed + i * 5 + row, Math.min(1, v * 2.2));
    }
  }
}

/** An Inferno Burst: the fire on the foes it strikes is sucked in to its middle, then it goes up in a ball of fire exactly as wide as it strikes, a pale violet ring round it. */
function infernoUnder(g: G, f: Fx, age: number, now: number): void {
  const lead = f.lead ?? 0;
  const since = age - lead;
  const r = f.r;
  const marks = f.marks ?? [];
  if (since < 0) {
    const k = clamp(age / lead, 0, 1);
    stamp(g, CHAR, 0, 0, r * 0.95, r * 0.95, 0.5 * k);
    stamp(g, EMBER, 0, 0, r * 0.35 * (1 + k), r * 0.35 * (1 + k), 0.9 * k);
    indrawn(g, f, k, marks, false, now);
    return;
  }
  const life = f.life - lead;
  const k = since / life;
  const open = marks.some((m) => m.open);
  const R = r * out(since / 0.11, 2.6);
  stamp(g, CHAR, 0, 0, r * 1.05, r * 1.05, 0.75 * clamp((1 - k) * 2.2, 0, 1));
  // The ball: drawn on the ground, so that it hides nobody for longer than its flash.
  ball(g, f, since, life, R, 1);
  ring(g, r, since, open);
}

/** The ball of fire itself, `since` seconds after it went up, `R` tiles round: exactly as far as it strikes once it has grown. */
function ball(g: G, f: Fx, since: number, life: number, R: number, alpha: number): void {
  const at = clamp(since / (life * 0.86), 0, 1) * (BALLS - 1);
  const n = Math.floor(at);
  const was = g.globalAlpha;
  g.save();
  g.rotate((f.seed % 7) * 0.9);
  // From each frame it goes over softly into the next.
  for (const [i, a] of [[n, 1], [Math.min(BALLS - 1, n + 1), at - n]] as const) {
    if (a <= 0) continue;
    g.globalAlpha = was * alpha * a * clamp((1 - since / life) * 4, 0, 1);
    g.drawImage(fireball(i), -R, -R, R * 2, R * 2);
  }
  g.restore();
}

/** The violet ring round an Inferno Burst: it runs out to exactly its edge, and stays there a moment to be seen. */
function ring(g: G, r: number, since: number, open: boolean): void {
  const run = clamp(since / 0.16, 0, 1);
  const stay = clamp(1 - (since - 0.16) / 0.36, 0, 1);
  if (stay <= 0) return;
  const R = r * (0.35 + 0.65 * out(run, 2));
  for (const [w, color, a] of [[0.34, '150, 110, 255', 0.5], [0.13, '222, 204, 255', 0.95]] as const) {
    const wide = w * (open ? 1.5 : 1) * (0.45 + 0.55 * stay);
    g.strokeStyle = `rgba(${color}, ${a * stay})`;
    g.lineWidth = wide;
    g.beginPath();
    g.arc(0, 0, Math.max(0.05, R - wide / 2), 0, TAU);
    g.stroke();
  }
}

/** Fire torn off the foes and drawn in, `k` (0 to 1) of the way: a great deal of it from those that were open, with their turquoise in it. */
function indrawn(g: G, f: Fx, k: number, marks: readonly { x: number; y: number; open: boolean }[], over: boolean, now: number): void {
  if (!over) {
    // Out of the air all round it too, from the edge of what it will strike.
    g.lineWidth = 0.05;
    g.strokeStyle = `rgba(255, 150, 60, ${0.7 * Math.sin(Math.PI * Math.min(1, k * 1.1))})`;
    g.beginPath();
    for (let i = 0; i < 22; i++) {
      const a = ((i + 0.6 * roll(f.seed, i, 7)) / 22) * TAU;
      const d = f.r * (1 - 0.85 * clamp(k * 1.3 - 0.3 * roll(f.seed, i, 8), 0, 1) ** 1.6);
      g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
      g.lineTo(Math.cos(a) * (d - 0.45), Math.sin(a) * (d - 0.45));
    }
    g.stroke();
    return;
  }
  for (const [j, m] of marks.entries()) {
    const n = m.open ? 7 : 3;
    for (let i = 0; i < n; i++) {
      // Each goes a little after the one before, in a bend, its tail behind it.
      const t = clamp(k * 1.5 - (0.5 * i) / n, 0, 1) ** 1.6;
      const x = m.x + (roll(f.seed, j, i) - 0.5) * 0.9;
      const y = m.y - 0.25 - 1.1 * roll(f.seed, j, i + 9);
      const bend = 0.35 * (i % 2 ? 1 : -1) * Math.sin(Math.PI * t);
      const px = x * (1 - t) - y * bend;
      const py = y * (1 - t) + x * bend;
      const turn = t < 0.04 ? 0 : Math.atan2(y, x) + Math.PI / 2 + bend;
      if (m.open && i % 3 === 1) stamp(g, OPEN, px, py, 0.4, 0.4, 0.8 * (1 - t));
      drawFlame(g, px, py, (m.open ? 1.05 : 0.8) * (1 - 0.45 * t), now, f.seed + j * 5 + i, 0.95, turn);
    }
  }
}

/** Seconds the ball of an Inferno Burst veils those in it, whoever set it off among them. */
const FLASH = 0.1;
function infernoOver(g: G, f: Fx, age: number, now: number): void {
  const lead = f.lead ?? 0;
  const since = age - lead;
  if (since < 0) return indrawn(g, f, clamp(age / lead, 0, 1), f.marks ?? [], true, now);
  const life = f.life - lead;
  const k = since / life;
  const { r } = f;
  // It goes up over everyone, but only for a blink: then they stand in it.
  if (since < FLASH) ball(g, f, since, life, r * out(since / 0.11, 2.6), 0.55 * (1 - since / FLASH));
  // Flames leap up round its near edge, and wherever a foe that was open stands.
  const alive = clamp((1 - k) * 1.7, 0, 1);
  const n = Math.round(6 + r * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.PI * ((i + 0.3 + 0.4 * roll(f.seed, i, 5)) / n);
    const d = r * out(since / 0.11, 2.6) * 0.93;
    drawFlame(g, Math.cos(a) * d, Math.sin(a) * d, (0.8 + 0.6 * roll(f.seed, i, 6)) * alive * Math.min(1.3, r / 3), now, f.seed + i, alive);
  }
  for (const [j, m] of (f.marks ?? []).entries()) {
    if (!m.open) continue;
    for (let i = 0; i < 5; i++) drawFlame(g, m.x + (i - 2) * 0.3, m.y + 0.2 - 0.12 * Math.abs(i - 2), (2.1 - 0.35 * Math.abs(i - 2)) * alive * Math.min(1, since / 0.06), now, f.seed + j * 7 + i, alive * 0.92);
  }
  for (let i = 0; i < 24; i++) {
    const t = since / (0.35 + 0.4 * roll(f.seed, i, 11));
    if (t >= 1) continue;
    const a = roll(f.seed, i, 12) * TAU;
    const d = r * (0.2 + 0.75 * roll(f.seed, i, 13)) * out(t, 2);
    const s = 0.07 + 0.07 * roll(f.seed, i, 14);
    g.fillStyle = i % 3 ? `rgba(255, 150, 44, ${1 - t})` : `rgba(${HOT}, ${1 - t})`;
    g.fillRect(Math.cos(a) * d, Math.sin(a) * d - (1.2 + 1.8 * roll(f.seed, i, 15)) * 2.4 * t * (1 - t * 0.6), s, s);
  }
}

// ── The Dragoon ──────────────────────────────────────────────────────────────────────────────

/** The violet the Dragoon's lance burns with, as "r, g, b", and its paler and darker shades. */
const VIOLET = '150, 104, 255';
const LILAC = '214, 196, 255';
const DUSK = '44, 22, 92';

/** Dust off a floor of this colour, so well lit (0 to 1): the floor's own hue, but paler. */
export function dustOf(stone: string, light: number): string {
  const v = parseInt(stone.slice(1), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  const most = Math.max(1, ...c);
  const level = 104 + 142 * light;
  return `rgb(${c.map((q) => Math.round(level * (0.42 + 0.58 * (q / most)))).join(', ')})`;
}

/** One billow of rolling dust, lit from above: a heap of soft lumps. Three of them, painted once per floor. */
const puffs = new Map<string, HTMLCanvasElement>();
const PUFF = 48;
function puff(g: G, stone: string, x: number, y: number, size: number, alpha: number, n: number): void {
  if (alpha <= 0.01 || size <= 0.02) return;
  let c = puffs.get(stone);
  if (!c) {
    c = document.createElement('canvas');
    c.width = PUFF * 3;
    c.height = PUFF;
    const cg = c.getContext('2d') as G;
    for (let k = 0; k < 3; k++) {
      cg.save();
      cg.translate(PUFF * (k + 0.5), PUFF * 0.52);
      // From the shade under it to the light on its top: each heap smaller and higher than the last.
      for (const [light, up, share, soft] of [[0.12, -2, 1, 5], [0.36, 1, 0.84, 3], [0.58, 4, 0.66, 2], [0.82, 7, 0.42, 1.5]] as const) {
        cg.fillStyle = dustOf(stone, light);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * TAU + k * 1.7;
          const d = 9 * share * (0.75 + 0.35 * roll(k + 3, i, 1));
          const lump = (6 + 2.6 * roll(k + 5, i, 2)) * share;
          const px = Math.cos(a) * d * 1.15;
          const py = Math.sin(a) * d * 0.72 - up;
          cg.globalAlpha = 0.35;
          cg.beginPath();
          cg.arc(px, py, lump + soft * 0.6, 0, TAU);
          cg.fill();
          cg.globalAlpha = 0.9;
          cg.beginPath();
          cg.arc(px, py, lump, 0, TAU);
          cg.fill();
        }
        cg.beginPath();
        cg.ellipse(0, -up, 9 * share, 7 * share, 0, 0, TAU);
        cg.fill();
      }
      cg.restore();
    }
    puffs.set(stone, c);
  }
  const was = g.globalAlpha;
  g.globalAlpha = was * alpha;
  g.drawImage(c, (n % 3) * PUFF, 0, PUFF, PUFF, x - size, y - size, size * 2, size * 2);
  g.globalAlpha = was;
}

/** Seconds the wave of a Sweeping Strike takes to go round. */
const SWEEP = 0.22;
/** How far round (0 to 1) it has come after `secs`, and when it comes that far. */
const swept = (secs: number): number => out(secs / SWEEP, 1.6);
const sweptAt = (share: number): number => SWEEP * (1 - (1 - share) ** (1 / 1.6));
/** The rows its dust rolls in, from near the hero's feet to the edge: how far out (a share of its reach), and how big and how close together the billows are (tiles). */
const BANKS = [
  { at: 0.34, size: 0.44, step: 0.62 },
  { at: 0.6, size: 0.58, step: 0.6 },
  { at: 0.8, size: 0.6, step: 0.9 },
  { at: 0.88, size: 0.74, step: 0.64 },
] as const;
/** A Sweeping Strike: a wave of dust driven along the floor through all it sweeps, `f.r` out and `f.a` round, high enough to take a foe's legs and no higher. */
function drawDustWave(g: G, f: Fx, age: number, layer: Layer): void {
  const half = (f.a ?? Math.PI) / 2;
  const k = age / f.life;
  const lead = -half + 2 * half * swept(age);
  const { r } = f;
  const dir = f.d ?? 0;
  const way = f.turn ?? 1;
  const stone = f.stone ?? '#6d6475';
  if (layer === 'under') {
    g.save();
    g.rotate(dir);
    if (way === -1) g.scale(1, -1);
    // The floor scoured, right out to the edge of it.
    const fade = clamp(1 - k * 1.25, 0, 1);
    const scour = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
    scour.addColorStop(0, `rgba(${VIOLET}, 0)`);
    scour.addColorStop(0.75, `rgba(${VIOLET}, ${0.14 * fade})`);
    scour.addColorStop(1, `rgba(${LILAC}, ${0.36 * fade})`);
    g.fillStyle = scour;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, r, -half, lead);
    g.closePath();
    g.fill();
    // The point of the lance goes round low, light on the stone behind it.
    for (let i = 0; i < 7; i++) {
      const d = i === 0 ? r - 0.05 : r * (0.4 + 0.52 * roll(f.seed, i, 1));
      const from = i === 0 ? -half : Math.max(-half, lead - (0.5 + 0.9 * roll(f.seed, i, 2)));
      if (lead <= from) continue;
      const lit = i === 0 ? fade : clamp(1 - age / 0.34, 0, 1);
      g.strokeStyle = `rgba(${LILAC}, ${(i === 0 ? 0.9 : 0.75) * lit})`;
      g.lineWidth = i === 0 ? 0.09 : 0.04 + 0.05 * roll(f.seed, i, 4);
      g.beginPath();
      g.arc(0, 0, d, from, lead);
      g.stroke();
    }
    g.restore();
  }
  for (const [q, bank] of BANKS.entries()) {
    const n = Math.round((half * 2 * r * bank.at) / bank.step);
    // Each stays within its ends and its edge, whole.
    const margin = Math.min(half * 0.3, (bank.size * 0.8) / (r * bank.at));
    for (let i = 0; i < n; i++) {
      const share = (i + 0.5 + 0.5 * (roll(f.seed, i, 30 + q) - 0.5)) / n;
      const a = -half + margin + (2 * half - 2 * margin) * share;
      const since = age - sweptAt((a + half) / (2 * half));
      if (since < 0) continue;
      const life = f.life * (0.5 + 0.22 * roll(f.seed, i, 10 + q));
      const t = since / life;
      if (t >= 1) continue;
      // It rears as the wave comes by, rolls on after it, and settles.
      const rears = out(since / 0.1, 2);
      const size = bank.size * (0.8 + 0.4 * roll(f.seed, i, 20 + q)) * rears * (0.85 + 0.35 * t);
      const on = clamp(a + 0.2 * out(t, 2), -half + margin, half - margin);
      const at = dir + on * way;
      const front = Math.sin(at) > 0.3 && q === 3;
      if (front !== (layer === 'over')) continue;
      const d = Math.min(r - size * 0.72, r * bank.at + 0.3 * out(t, 2) + 0.5 * (roll(f.seed, i, 40 + q) - 0.6));
      puff(g, stone, Math.cos(at) * d, Math.sin(at) * d - size * (0.35 + 0.18 * Math.sin(Math.PI * Math.min(1, t * 2))), size, (front ? 0.8 : 0.95) * (1 - t ** 1.6), i + q);
    }
  }
}

/** A Piercing Thrust: one long spearhead, solid and white-hot, from the hero to exactly `f.r` ahead. It stands there for a breath, then breaks up from its foot to its point. */
function drawSpear(g: G, f: Fx, age: number, layer: Layer): void {
  const L = f.r;
  const W = (f.a || 1.8) / 2;
  const k = age / f.life;
  const tip = L * (0.35 + 0.65 * out(age / 0.06, 2));
  const gone = clamp((age - 0.14) / (f.life - 0.14), 0, 1);
  const foot = 0.35 + (tip - 0.9) * gone ** 1.2;
  const fade = 1 - gone ** 2.2;
  g.save();
  g.rotate(f.d ?? 0);
  if (layer === 'under') {
    // Its light on the floor, to the very edges of what it strikes.
    const wash = g.createLinearGradient(0, 0, L, 0);
    wash.addColorStop(0, `rgba(${VIOLET}, 0)`);
    wash.addColorStop(0.3, `rgba(${VIOLET}, ${0.3 * (1 - k)})`);
    wash.addColorStop(1, `rgba(${VIOLET}, ${0.5 * (1 - k)})`);
    g.fillStyle = wash;
    g.fillRect(0, -W, tip, W * 2);
    g.strokeStyle = `rgba(${LILAC}, ${0.7 * (1 - k)})`;
    g.lineWidth = 0.05;
    g.beginPath();
    g.moveTo(L * 0.12, -W);
    g.lineTo(tip, -W);
    g.moveTo(L * 0.12, W);
    g.lineTo(tip, W);
    g.stroke();
    g.restore();
    return;
  }
  /** One half of it (`side` -1 or 1), `grow` further out: a neck that swells into a long blade, with a fin swept back where the two meet. */
  const at = (share: number): number => foot + (tip - foot) * share;
  const flank = (side: number, grow: number): void => {
    const half = (w: number): number => side * (w * Math.min(1, (tip - foot) / (L * 0.3)) + grow);
    g.beginPath();
    g.moveTo(foot - grow * 2, 0);
    g.quadraticCurveTo(at(0.2), half(0.1), at(0.42), half(W * 0.17));
    g.lineTo(at(0.35) - grow, half(W * 0.62));
    g.quadraticCurveTo(at(0.47), half(W * 0.5), at(0.56), half(W * 0.46));
    g.quadraticCurveTo(at(0.78), half(W * 0.42), tip - 0.24 + grow * 1.2, 0);
    g.closePath();
    g.fill();
  };
  const was = g.globalAlpha;
  g.globalAlpha = was * fade;
  for (const [grow, color] of [[0.2, `rgba(${VIOLET}, 0.35)`], [0.1, `rgba(${DUSK}, 0.9)`], [0.055, `rgb(${VIOLET})`]] as const) {
    g.fillStyle = color;
    flank(-1, grow);
    flank(1, grow);
  }
  // A ridge down the middle: the side to the light white-hot, the other only just less so.
  g.fillStyle = '#ffffff';
  flank(-1, 0);
  g.fillStyle = `rgb(${LILAC})`;
  flank(1, 0);
  g.fillStyle = '#ffffff';
  flank(1, -0.075);
  g.strokeStyle = `rgba(${VIOLET}, 0.55)`;
  g.lineWidth = 0.035;
  g.beginPath();
  g.moveTo(at(0.3), 0);
  g.lineTo(at(0.93), 0);
  g.stroke();
  // Splinters where it has already broken away.
  if (gone > 0) {
    for (let i = 0; i < 16; i++) {
      const at = L * (0.06 + 0.9 * roll(f.seed, i, 1));
      if (at > foot + 0.3) continue;
      const side = (roll(f.seed, i, 2) - 0.5) * 1.1 * W + (roll(f.seed, i, 2) - 0.5) * gone;
      // None flies out past where it struck.
      const len = Math.min(L - at - gone, 0.2 + 0.5 * roll(f.seed, i, 3));
      if (len < 0.1) continue;
      g.fillStyle = i % 2 ? `rgba(${LILAC}, ${1 - gone})` : `rgba(255, 255, 255, ${1 - gone})`;
      g.beginPath();
      g.moveTo(at + len + gone, side);
      g.lineTo(at + gone, side - 0.06);
      g.lineTo(at - len * 0.6 + gone, side);
      g.lineTo(at + gone, side + 0.06);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
}

const vaulting: Flight = { kind: 'vault', at: 0, secs: VAULT_SECS, high: VAULT_HIGH };
const arc: FlightPose = { z: 0, tilt: 0, stretch: 1 };

/** A Vault Strike: the wind of the flight behind the Dragoon, and where they land a ring of dust exactly `f.r` out. (The effect stands where they took off.) */
function drawVault(g: G, f: Fx, age: number, layer: Layer): void {
  const T = f.lead ?? VAULT_SECS;
  const dx = f.x2 - f.x;
  const dy = f.y2 - f.y;
  const stone = f.stone ?? '#6d6475';
  if (layer === 'under') drawDust(g, 0, 0.1, 1.1, age, 0.4, f.seed);
  if (layer === 'over' && age < T + 0.16) {
    // Three lines drawn through the air after them.
    const head = Math.min(age, T);
    g.lineCap = 'round';
    for (const [i, side] of [-0.28, 0.02, 0.3].entries()) {
      const from = Math.max(0, head - 0.15 - 0.03 * i) + Math.max(0, age - T);
      if (from >= head) continue;
      for (const [wide, color] of [[0.13, `rgba(${VIOLET}, 0.55)`], [0.05, `rgba(${LILAC}, 0.9)`]] as const) {
        g.strokeStyle = color;
        g.lineWidth = wide;
        g.beginPath();
        for (let j = 0; j <= 10; j++) {
          const t = from + ((head - from) * j) / 10;
          const k = vaulted(t / T);
          g.lineTo(dx * k + side, dy * k - 0.75 + side * 0.8 - flightPose(vaulting, Math.min(t, T * 0.999), arc).z);
        }
        g.stroke();
      }
    }
    g.lineCap = 'butt';
  }
  const since = age - T;
  if (since < 0) return;
  const life = f.life - T;
  const k = since / life;
  const { r } = f;
  g.save();
  g.translate(dx, dy);
  if (layer === 'under') {
    stamp(g, DUSK, 0, 0, r * 0.7, r * 0.7, 0.7 * (1 - k));
    stamp(g, LILAC, 0, 0, 1 + 3 * since, 1 + 3 * since, 0.8 * clamp(1 - since / 0.2, 0, 1));
    // The floor starred by the point of the lance.
    g.fillStyle = `rgba(${DUSK}, ${0.85 * clamp((1 - k) * 2, 0, 1)})`;
    for (let i = 0; i < 9; i++) {
      const a = ((i + 0.5 * roll(f.seed, i, 1)) / 9) * TAU;
      const d = r * (0.42 + 0.34 * roll(f.seed, i, 2)) * out(since / 0.08, 2);
      g.beginPath();
      g.moveTo(Math.cos(a) * d, Math.sin(a) * d);
      g.lineTo(Math.cos(a + 1.5) * 0.12, Math.sin(a + 1.5) * 0.12);
      g.lineTo(Math.cos(a - 1.5) * 0.12, Math.sin(a - 1.5) * 0.12);
      g.fill();
    }
    const run = clamp(since / 0.2, 0, 1);
    const was = g.globalAlpha;
    g.globalAlpha = was * (1 - run ** 3);
    shockFront(g, r * out(run, 2.2), r * 0.4 * (1 - run * 0.4), 0.05 + 0.08 * (1 - run), f.seed, LILAC, VIOLET, 0.7, 0.3);
    g.globalAlpha = was;
    // Its edge, for a moment longer.
    g.strokeStyle = `rgba(${LILAC}, ${0.85 * clamp(1 - (since - 0.14) / 0.35, 0, 1) * Math.min(1, run * 1.2)})`;
    g.lineWidth = 0.08;
    g.beginPath();
    g.arc(0, 0, r - 0.04, 0, TAU);
    g.stroke();
  }
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5 * roll(f.seed, i, 3)) / n) * TAU;
    if ((Math.sin(a) > 0.3) !== (layer === 'over')) continue;
    const t = since / (life * (0.6 + 0.4 * roll(f.seed, i, 4)));
    if (t >= 1) continue;
    const size = (0.5 + 0.24 * roll(f.seed, i, 5)) * (0.6 + 0.6 * out(t, 2));
    const d = (r - size * 0.75) * (0.35 + 0.65 * out(since / 0.2, 2.2));
    puff(g, stone, Math.cos(a) * d, Math.sin(a) * d - size * 0.4 - 0.2 * t, size, (layer === 'over' ? 0.75 : 0.95) * (1 - t ** 2), i);
  }
  g.restore();
}

/** Where a hero's weapon is on the ground plan now, from its butt to its tip (tiles). */
export interface Held {
  butt: Point;
  tip: Point;
}

/** How far the longest thrust or sweep of the Dragoon's combo reaches from the hero under Wyrm's Reach (tiles): the lance of light is that long. */
export const LANCE_LONG = (() => {
  const by = STATUSES.wyrmsReach?.reach ?? 0;
  const hits = WEAPONS.spear?.basic.hits ?? [];
  return by + Math.max(0, ...hits.map((id) => SKILLS[id]?.delivery).map((d) => (d?.kind === 'arc' || d?.kind === 'self' ? d.radius : d?.kind === 'thrust' ? d.length : 0)));
})();

/**
 * Wyrm's Reach: the lance itself, grown to a giant of light: a violet shaft as thick as an arm with a
 * great barbed blade, white-hot down its middle. It lies along the weapon's own line, `grown` (1 or
 * more) times as long as that is. Seen end on it is as short as the real one is.
 */
export function drawLanceOfLight(g: G, line: Held, grown: number, now: number, strength: number): void {
  const vx = line.tip.x - line.butt.x;
  const vy = line.tip.y - line.butt.y;
  const own = Math.hypot(vx, vy);
  if (own < 0.05 || strength <= 0) return;
  // It grows ahead of the hand; behind, it keeps the shaft's own length.
  const L = own * grown;
  g.save();
  g.translate(line.butt.x, line.butt.y);
  g.rotate(Math.atan2(vy, vx));
  g.globalAlpha *= strength;
  const neck = Math.min(L * 0.66, Math.max(own, L - 2.9));
  /** All of it, `w` times as thick, its point `short` of the end: the shaft, two barbs swept back, and the blade drawn out from between them. */
  const body = (w: number, short: number): void => {
    g.beginPath();
    g.moveTo(own * 0.1, 0);
    for (const side of [-1, 1]) {
      const half: [number, number][] = [[own * 0.5, 0.12], [neck - 0.1 * w, 0.17], [neck - 0.62 * w, 0.62], [neck + 0.34 * w, 0.44]];
      for (const [x, y] of side < 0 ? half : half.reverse()) g.lineTo(x, side * y * w);
      if (side < 0) g.lineTo(L - short, 0);
    }
    g.closePath();
    g.fill();
  };
  for (const [w, short, color] of [[1.55, 0, `rgba(${VIOLET}, 0.26)`], [1, 0.12, `rgba(${VIOLET}, 0.8)`], [0.66, 0.36, `rgba(${LILAC}, 0.9)`], [0.3, 0.8, 'rgba(255, 255, 255, 0.95)']] as const) {
    g.fillStyle = color;
    body(w, short);
  }
  // Light running up it to the point.
  for (let i = 0; i < 4; i++) {
    const k = (now * 1.5 + i / 4) % 1;
    const at = own * 0.5 + (L - own * 0.5 - 0.5) * k;
    g.fillStyle = `rgba(255, 255, 255, ${0.95 * Math.sin(Math.PI * k)})`;
    g.beginPath();
    g.moveTo(at + 0.4, 0);
    g.lineTo(at, -0.13);
    g.lineTo(at - 0.6, 0);
    g.lineTo(at, 0.13);
    g.closePath();
    g.fill();
  }
  g.restore();
}

// ── The Blademaster ──────────────────────────────────────────────────────────────────────────

/** The crimson of the twin blades as "r, g, b", and its paler and darker shades. */
const CRIMSON = '255, 40, 76';
const ROSE = '255, 176, 186';
const BLOOD = '96, 6, 26';
/** The wind of the double spin, as the painted ribbons round the Blademaster have it: pale at its edge, blue in its body, and its shaded side. */
const WIND = '226, 226, 240';
const GUST = '132, 132, 226';
const GUST_DARK = '58, 54, 132';

/** A leaf of light bent along a curve from `a` to `b` through `mid`, `wide` across at its middle. */
function leaf(g: G, a: Point, mid: Point, b: Point, wide: number): void {
  const n = 14;
  const pts: [number, number][] = [];
  const at = (t: number, q: 'x' | 'y'): number => (1 - t) ** 2 * a[q] + 2 * t * (1 - t) * mid[q] + t * t * b[q];
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const vx = 2 * (1 - t) * (mid.x - a.x) + 2 * t * (b.x - mid.x);
    const vy = 2 * (1 - t) * (mid.y - a.y) + 2 * t * (b.y - mid.y);
    const v = Math.hypot(vx, vy) || 1;
    const w = (wide / 2) * Math.sin(Math.PI * t ** 0.8) ** 0.8;
    g.lineTo(at(t, 'x') - (vy / v) * w, at(t, 'y') + (vx / v) * w);
    pts.push([at(t, 'x') + (vy / v) * w, at(t, 'y') - (vx / v) * w]);
  }
  for (const p of pts.reverse()) g.lineTo(p[0], p[1]);
  g.closePath();
  g.fill();
}

/** A Galeturn: ribbons of wind along the floor, from exactly as far out as it strikes, winding in round the Blademaster as the foes slide in. */
function drawGale(g: G, f: Fx, age: number, layer: Layer): void {
  const k = age / f.life;
  const { r } = f;
  g.save();
  if (f.turn === -1) g.scale(1, -1);
  if (layer === 'under') {
    const wash = g.createRadialGradient(0, 0, r * 0.2, 0, 0, r);
    wash.addColorStop(0, `rgba(${WIND}, 0)`);
    wash.addColorStop(0.8, `rgba(${WIND}, ${0.1 * (1 - k)})`);
    wash.addColorStop(1, `rgba(${WIND}, ${0.26 * (1 - k)})`);
    g.fillStyle = wash;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    // Its edge, broken, turning with it and gone as the ribbons leave it.
    g.strokeStyle = `rgba(${WIND}, ${0.9 * clamp(1 - k * 1.5, 0, 1)})`;
    g.lineWidth = 0.09;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + age * 3;
      g.moveTo(Math.cos(a) * (r - 0.045), Math.sin(a) * (r - 0.045));
      g.arc(0, 0, r - 0.045, a, a + 0.72);
    }
    g.stroke();
  }
  const n = 15;
  for (let i = 0; i < n; i++) {
    // Each sets off a little after the last, runs in along a spiral and thins out near the middle.
    const late = 0.06 * roll(f.seed, i, 1);
    const t = clamp((age - late) / (f.life - 0.06), 0, 1);
    if (t <= 0 || t >= 1) continue;
    const over = i % 5 === 4;
    if (over !== (layer === 'over')) continue;
    const a0 = ((i + 0.6 * roll(f.seed, i, 2)) / n) * TAU;
    const turn = 2.5 + 0.7 * roll(f.seed, i, 3);
    const head = out(t, 1.7);
    const tail = Math.max(0, head - 0.62 * (1 - t * 0.5));
    const at = (s: number): Point => {
      const d = r * (0.985 - 0.78 * s);
      return { x: Math.cos(a0 + turn * s ** 1.15) * d, y: Math.sin(a0 + turn * s ** 1.15) * d };
    };
    const fade = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.6 * (over ? 0.55 : 1);
    for (const [wide, color, set] of [[0.46, `rgba(${GUST_DARK}, ${0.55 * fade})`, 0.05], [0.28, `rgba(${GUST}, ${0.85 * fade})`, 0], [0.09, `rgba(${WIND}, ${0.95 * fade})`, -0.09]] as const) {
      const steps = 18;
      const back: Point[] = [];
      g.fillStyle = color;
      g.beginPath();
      for (let j = 0; j <= steps; j++) {
        const u = j / steps;
        const s = tail + (head - tail) * u;
        const p = at(s);
        const q = at(s + 0.01);
        const v = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const w = (wide / 2) * Math.sin(Math.PI * u ** 0.7) * (1 - 0.35 * s);
        const nx = -(q.y - p.y) / v;
        const ny = (q.x - p.x) / v;
        const cx = p.x + nx * set;
        const cy = p.y + ny * set;
        g.lineTo(cx + nx * w, cy + ny * w);
        back.push({ x: cx - nx * w, y: cy - ny * w });
      }
      for (const p of back.reverse()) g.lineTo(p.x, p.y);
      g.closePath();
      g.fill();
    }
  }
  g.restore();
  if (layer === 'over') return;
  // Grit dragged in along the floor.
  g.fillStyle = `rgba(${WIND}, ${0.75 * (1 - k)})`;
  for (let i = 0; i < 26; i++) {
    const a = roll(f.seed, i, 7) * TAU + (f.turn ?? 1) * 1.6 * k;
    const d = r * (0.3 + 0.68 * roll(f.seed, i, 8)) * (1 - 0.7 * out(k, 1.6));
    g.fillRect(Math.cos(a) * d, Math.sin(a) * d, 0.07, 0.07);
  }
}

/** A Blademaster's Lunge: two cuts along the lane, one to each side, that cross where it ends: on the ground, and fainter through the bodies they go through. */
function drawLunge(g: G, f: Fx, age: number, layer: Layer): void {
  const L = Math.hypot(f.x2 - f.x, f.y2 - f.y);
  if (L < 0.2) return;
  const k = age / f.life;
  const lane = (f.a || 2.2) / 2;
  const head = L * eased(age * 1.15) + 0.15;
  const tail = L * 0.85 * clamp((k - 0.3) / 0.7, 0, 1) ** 1.3;
  const fade = 1 - k ** 2;
  g.save();
  g.rotate(Math.atan2(f.y2 - f.y, f.x2 - f.x));
  const wash = g.createLinearGradient(tail, 0, head, 0);
  wash.addColorStop(0, `rgba(${CRIMSON}, 0)`);
  wash.addColorStop(1, `rgba(${CRIMSON}, ${0.32 * fade})`);
  g.fillStyle = wash;
  if (layer === 'under') g.fillRect(tail, -lane, Math.max(0, Math.min(head, L) - tail), lane * 2);
  else g.globalAlpha *= 0.6;
  for (const side of [-1, 1]) {
    const a = { x: tail, y: side * lane * 0.5 };
    // The bow of a curve is half as far out as the point it bends to: that takes the edge of it to the lane's.
    const mid = { x: (tail + head) / 2, y: side * lane * 1.38 };
    const b = { x: head, y: -side * lane * 0.42 };
    for (const [wide, color] of [[0.5, `rgba(${BLOOD}, ${0.85 * fade})`], [0.32, `rgba(${CRIMSON}, ${fade})`], [0.11, `rgba(255, 226, 228, ${fade})`]] as const) {
      g.fillStyle = color;
      leaf(g, a, mid, b, wide * (1 - 0.5 * k));
    }
  }
  g.restore();
}

/** Seconds between the two blades of an Executioner. */
const SECOND = 0.055;
/** An Executioner: a crimson cross burnt into the ground from corner to corner of the very lane it strikes. */
function drawCross(g: G, f: Fx, age: number, layer: Layer): void {
  const L = f.r;
  const W = (f.a || 3) / 2;
  const k = age / f.life;
  const fade = clamp((1 - k) * 1.6, 0, 1);
  g.save();
  g.rotate(f.d ?? 0);
  const mid = L / 2;
  if (layer === 'under') {
    const wash = g.createLinearGradient(0, 0, L, 0);
    wash.addColorStop(0, `rgba(${CRIMSON}, 0)`);
    wash.addColorStop(0.25, `rgba(${CRIMSON}, ${0.26 * fade})`);
    wash.addColorStop(1, `rgba(${CRIMSON}, ${0.36 * fade})`);
    g.fillStyle = wash;
    g.fillRect(0, -W, L, W * 2);
    g.strokeStyle = `rgba(${CRIMSON}, ${0.7 * fade})`;
    g.lineWidth = 0.05;
    g.strokeRect(0.4, -W + 0.025, L - 0.425, W * 2 - 0.05);
    for (const [i, side] of [-1, 1].entries()) {
      const t = out((age - i * SECOND) / 0.09, 2);
      if (t <= 0) continue;
      const from = { x: 0.35, y: side * (W - 0.1) };
      const to = { x: 0.35 + (L - 0.4) * t, y: side * (W - 0.1) * (1 - 2 * t) };
      const bend = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      for (const [wide, color] of [[1.05, `rgba(${BLOOD}, ${0.95 * fade})`], [0.68, `rgba(${CRIMSON}, ${fade})`], [0.24, `rgba(255, 220, 222, ${clamp(1.3 - k * 1.9, 0, 1)})`]] as const) {
        g.fillStyle = color;
        leaf(g, from, bend, to, wide * (1 - 0.3 * k));
      }
    }
    g.restore();
    return;
  }
  // The blades meeting: a flash, and slivers driven on.
  if (age < 0.18) {
    stamp(g, CRIMSON, mid, 0, 2, 2, 0.75 * (1 - age / 0.18));
    g.fillStyle = `rgba(255, 232, 232, ${1 - age / 0.18})`;
    star(g, mid, 0, 1 + 3 * age, Math.PI / 4, 0.13);
  }
  for (let i = 0; i < 14; i++) {
    const t = age / (0.22 + 0.22 * roll(f.seed, i, 1));
    if (t >= 1) continue;
    const a = (i % 2 ? 1 : -1) * (0.54 + 0.3 * (roll(f.seed, i, 2) - 0.5)) + (i % 4 < 2 ? 0 : Math.PI);
    const d = 0.4 + 1.9 * out(t, 2) * (0.5 + 0.5 * roll(f.seed, i, 3));
    const len = 0.3 * (1 - t);
    g.strokeStyle = i % 3 ? `rgba(${CRIMSON}, ${1 - t})` : `rgba(${ROSE}, ${1 - t})`;
    g.lineWidth = 0.07;
    g.beginPath();
    g.moveTo(mid + Math.cos(a) * d, Math.sin(a) * d);
    g.lineTo(mid + Math.cos(a) * (d + len), Math.sin(a) * (d + len));
    g.stroke();
  }
  g.restore();
}

/** Seconds a cut of the combo takes to be drawn under Twin Tempo; the rest of its time it only fades. */
const QUICK = 0.13;
/** A cut of the combo under Twin Tempo: drawn in a blink, then its trail hangs in the air, crimson all through, until the next has landed. `power` 1 for a thrust. */
function drawTempo(g: G, f: Fx, age: number): void {
  const k = age / f.life;
  const fade = (1 - k) ** 1.25;
  const shown = out(age / QUICK, 2.2);
  g.save();
  g.rotate(f.d ?? 0);
  if (f.power) {
    // A thrust: one narrow leaf down the middle of its lane, and a line to each side.
    const W = (f.a || 1.6) / 2;
    const tip = f.r * shown;
    for (const [wide, color] of [[1, `rgba(${BLOOD}, ${0.8 * fade})`], [0.62, `rgba(${CRIMSON}, ${fade})`], [0.2, `rgba(${ROSE}, ${fade})`]] as const) {
      g.fillStyle = color;
      leaf(g, { x: 0.3, y: 0 }, { x: tip / 2, y: 0 }, { x: tip, y: 0 }, W * 1.1 * wide * (1 - 0.6 * k));
    }
    g.strokeStyle = `rgba(${CRIMSON}, ${0.8 * fade})`;
    g.lineWidth = 0.05;
    g.beginPath();
    for (const side of [-0.85, 0.85]) {
      g.moveTo(tip * 0.25, side * W);
      g.lineTo(tip * 0.92, side * W);
    }
    g.stroke();
    g.restore();
    return;
  }
  const sweep = f.a ?? 1.5;
  const half = sweep / 2;
  if (f.turn === -1) g.scale(1, -1);
  const lead = -half + sweep * shown;
  const tail = -half + sweep * 0.55 * k ** 1.5;
  if (lead - tail > 0.02) {
    // It thins toward its edge as it fades, as a cut closes.
    const belly = Math.min(f.r * 0.42, f.r * (lead - tail) * 0.42) * (1 - 0.72 * k);
    g.fillStyle = `rgba(${BLOOD}, ${0.75 * fade})`;
    fillMoon(g, tail, lead, f.r, belly, 0, 1);
    g.fillStyle = `rgba(${CRIMSON}, ${0.95 * fade})`;
    fillMoon(g, tail, lead, f.r, belly, 0, 0.55);
    g.fillStyle = `rgba(${ROSE}, ${fade})`;
    fillMoon(g, tail, lead, f.r, belly, 0.02, 0.15);
  }
  g.restore();
}

/** Twin Tempo is on: two slim crimson blades of light on the ground round the hero's feet, one after the other, steady. */
export function drawTempoSign(g: G, x: number, y: number, now: number, strength: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(now * 1.4);
  g.globalAlpha *= strength;
  for (const [belly, from, color] of [[0.2, -0.2, `rgba(${BLOOD}, 0.85)`], [0.15, 0, `rgba(${CRIMSON}, 1)`], [0.15, 0, `rgba(${ROSE}, 0.95)`]] as const) {
    g.fillStyle = color;
    for (const a of [0, Math.PI]) fillMoon(g, a, a + 2.1, 0.92, belly, from, color.includes(ROSE) ? 0.3 : 1.15);
  }
  g.restore();
}

/** An edge of crimson light down each of the Blademaster's blades while Twin Tempo is on. */
export function drawTempoEdge(g: G, line: Held, strength: number): void {
  g.lineCap = 'round';
  for (const [wide, color] of [[0.17, `rgba(${CRIMSON}, ${0.45 * strength})`], [0.055, `rgba(${ROSE}, ${0.9 * strength})`]] as const) {
    g.strokeStyle = color;
    g.lineWidth = wide;
    g.beginPath();
    g.moveTo(line.butt.x + (line.tip.x - line.butt.x) * 0.3, line.butt.y + (line.tip.y - line.butt.y) * 0.3);
    g.lineTo(line.tip.x, line.tip.y);
    g.stroke();
  }
  g.lineCap = 'butt';
}

// ── The Flame Warden's blade ─────────────────────────────────────────────────────────────────

/** Kindle: the blade is a torch, flames standing all along it, and embers falling away behind. */
export function drawKindled(g: G, line: Held, now: number, seed: number, strength: number): void {
  const vx = line.tip.x - line.butt.x;
  const vy = line.tip.y - line.butt.y;
  const at = (k: number): Point => ({ x: line.butt.x + vx * k, y: line.butt.y + vy * k });
  const mid = at(0.68);
  const long = Math.hypot(vx, vy);
  stamp(g, EMBER, mid.x, mid.y, 0.5 + long * 0.5, 0.5 + long * 0.5, 0.55 * strength);
  // Seen end on there is less of it to burn.
  const n = Math.max(5, Math.min(12, Math.round(4 + long * 6)));
  for (let i = 0; i < n; i++) {
    const k = 0.3 + (0.74 * i) / (n - 1);
    const p = at(k);
    drawFlame(g, p.x + 0.03 * Math.sin(now * 11 + i), p.y + 0.06, (0.42 + 0.34 * k) * (0.85 + 0.15 * Math.sin(now * 9 + i * 2.1)), now, seed + i, strength);
  }
  g.lineCap = 'round';
  g.strokeStyle = `rgba(${HOT}, ${0.85 * strength})`;
  g.lineWidth = 0.06;
  g.beginPath();
  const foot = at(0.3);
  g.moveTo(foot.x, foot.y);
  g.lineTo(line.tip.x, line.tip.y);
  g.stroke();
  g.lineCap = 'butt';
  sparks(g, line, now, seed, 6, strength);
}

/** Shared Embers: a few sparks at the weapon of a friend whose blows now set foes on fire too. */
export function drawShared(g: G, line: Held, now: number, seed: number, strength: number): void {
  stamp(g, EMBER, line.tip.x, line.tip.y, 0.42, 0.42, 0.7 * strength);
  sparks(g, line, now, seed, 9, strength);
}

/** Sparks coming off a weapon toward its tip, going up. */
function sparks(g: G, line: Held, now: number, seed: number, n: number, strength: number): void {
  for (let i = 0; i < n; i++) {
    const k = (now * (0.9 + 0.4 * roll(seed, i, 1)) + roll(seed, i, 2)) % 1;
    const at = 0.45 + 0.6 * roll(seed, i, 3);
    const s = 0.055 + 0.055 * (1 - k);
    g.fillStyle = i % 3 ? `rgba(${EMBER}, ${strength * (1 - k)})` : `rgba(${HOT}, ${strength * (1 - k)})`;
    g.fillRect(line.butt.x + (line.tip.x - line.butt.x) * at + 0.14 * Math.sin(now * 4 + i * 2) * k - s / 2, line.butt.y + (line.tip.y - line.butt.y) * at - k * 0.75 - s / 2, s, s);
  }
}

// ── Effects, by kind ─────────────────────────────────────────────────────────────────────────

/** Draws one of the Duelists' effects, if it is one with something in this layer. Returns whether it is one of theirs. */
export function drawDuelFx(g: G, f: Fx, at: Point, age: number, now: number, layer: Layer, strength: number): boolean {
  let paint: () => void;
  let under = true;
  switch (f.kind) {
    case 'dust':
      paint = () => drawDustWave(g, f, age, layer);
      break;
    case 'spear':
      paint = () => drawSpear(g, f, age, layer);
      break;
    case 'vault':
      paint = () => drawVault(g, f, age, layer);
      break;
    case 'gale':
      paint = () => drawGale(g, f, age, layer);
      break;
    case 'lunge':
      paint = () => drawLunge(g, f, age, layer);
      break;
    case 'cross':
      paint = () => drawCross(g, f, age, layer);
      break;
    case 'streak':
      paint = () => drawStreak(g, f, age, now, layer);
      break;
    case 'inferno':
      paint = layer === 'under' ? () => infernoUnder(g, f, age, now) : () => infernoOver(g, f, age, now);
      break;
    case 'tempo':
      under = false;
      paint = () => drawTempo(g, f, age);
      break;
    case 'opened':
      under = false;
      paint = () => drawOpened(g, f, age);
      break;
    case 'pop':
      under = false;
      paint = () => drawPop(g, f, age, now);
      break;
    default:
      return false;
  }
  if (layer === 'under' && !under) return true;
  g.save();
  g.translate(at.x, at.y);
  g.globalAlpha = strength;
  paint();
  g.restore();
  return true;
}

/** Whether a foe is within sight for its opening to be shown to you. */
export const inSight = (me: Point, foe: ClientEntity): boolean => dist(me, foe) - foe.spawn.radius <= OPEN_SEEN;

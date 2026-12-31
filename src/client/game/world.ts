/** The client's copy of the dungeon: map, entities (interpolated between snapshots), telegraphs. */
import { SNAPSHOT_EVERY, TICK_DT } from '../../shared/constants.js';
import { SKILLS, WEAPONS } from '../../shared/content/classes.js';
import { THEMES, type ThemeDef } from '../../shared/content/monsters.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { lerp, lerpAngle } from '../../shared/geometry.js';
import { decodeTiles, T_FLOOR, T_GATE, type TileMap } from '../../shared/map.js';
import type { DutyState, EntitySnap, EntitySpawn, GateInfo, InstanceStart, MeSnap, ProjectileSnap, TelegraphSnap } from '../../shared/protocol.js';
import type { FormSeen } from './chibiState.js';
import { felled, flightOver, stayDown, throwHeight, upAgain, VAULT_HIGH, VAULT_SECS, vaulted, type Flight } from './flight.js';

/** How far behind the newest snapshot other entities are drawn, for smooth motion. */
export const INTERP_DELAY = 0.12;

export interface ClientEntity {
  id: number;
  spawn: EntitySpawn;
  samples: { t: number; x: number; y: number; f: number }[];
  snap: EntitySnap;
  x: number;
  y: number;
  f: number;
  /** When the entity died (client seconds), for fading out. */
  diedAt: number | null;
  removed: boolean;
  /** Lagging HP for the damage "ghost" bar. */
  ghostHp: number;
}

/** An attack or skill as the client keeps it, for animation. */
export interface Act {
  /** When it began (client seconds). */
  at: number;
  k: 'atk' | 'sk';
  /** Wind-up seconds. */
  d: number;
  /** The skill used. */
  s?: string;
  /** Which hit of the basic attack's combo, from 0. */
  c?: number;
  /** It goes off with its Gleam. */
  g?: 1;
  /** A swing hurried by a status (Twin Tempo): seconds until the next. */
  every?: number;
  /** What it flings was on its way at once: it is seen from the throw on, not from its wind-up. */
  loosed?: boolean;
}

/** A parry being held, as the client has seen it. */
export interface Guard {
  /** When it went up, and when it last caught a blow (client seconds; -Infinity for never). */
  at: number;
  hitAt: number;
  /** All it has kept off so far. */
  kept: number;
}

/** Seconds a helpless foe that is dragged along the ground takes to slide to where it was dragged, and how far (tiles) it must go between two snapshots for that: further than any is pushed about by a crowd. */
export const SLIDE_SECS = 0.34;
const SLIDES = 0.5;

/** Seconds another hero faces the way a dash or a leap takes them: until they are there, and see where they point again. */
const CARRIED = 0.45;

/** Seconds between two messages from the server. */
const MESSAGE_GAP = SNAPSHOT_EVERY * TICK_DT;

/**
 * Seconds from a message sent at `time` until the one that tells of a wind-up ending at `end` (server
 * seconds) going off. The word that it began may have waited a tick to be sent, and so may the word
 * that it is over: counting from the one to the other, the painted blow falls as the real one does.
 */
export function windupLeft(end: number, time: number): number {
  return Math.max(MESSAGE_GAP, Math.ceil((end - time) / MESSAGE_GAP - 0.12) * MESSAGE_GAP);
}

export class World {
  readonly instanceId: string;
  readonly map: TileMap;
  readonly theme: ThemeDef;
  readonly lights: { x: number; y: number }[];
  gates: GateInfo[];
  duty: DutyState;
  ents = new Map<number, ClientEntity>();
  telegraphs: TelegraphSnap[] = [];
  /** Projectiles from the latest snapshot, with the server time they were sampled at. */
  projectiles: ProjectileSnap[] = [];
  projectileTime = 0;
  /** Those the server has said were struck before the blow is seen to land: until when (client seconds), and the health they had. */
  private held = new Map<number, { until: number; hp: number }>();
  /** When each entity was last hit (client seconds), for hit flashes. */
  lastHit = new Map<number, number>();
  /**
   * Each actor's latest attack or skill (seconds on the client clock), for animation: how long it
   * winds up, and for heroes the skill used or which hit of the combo it is.
   */
  acts = new Map<number, Act>();
  /** When each party member last took a blow that got through a shield or barrier, for the flinch. */
  hurtAt = new Map<number, number>();
  /**
   * When each knocked-out hero went down (client seconds), to play their fall. A hero already down
   * when we first saw them has no entry; standing heroes have none either.
   */
  downAt = new Map<number, number>();
  /** When the dungeon was completed (client seconds), for the victory pose. */
  completedAt: number | null = null;
  /**
   * Each hero's latest form (the Firebeast), from the status events, with snapshots catching any
   * missed: when it began and when it ended (client seconds).
   */
  forms = new Map<number, FormSeen>();
  /** Foes a gale (or anything else) drags along: how far from where they now are they were seen, and since when they slide there (client seconds). */
  private slides = new Map<number, { dx: number; dy: number; at: number }>();
  /** Who is off the ground, or off their feet, drawn: foes thrown into the air or laid on their backs, heroes leaping (see flight.ts). */
  flights = new Map<number, Flight>();
  /** Heroes holding a parry. */
  guards = new Map<number, Guard>();
  /**
   * Heroes whom a dash or a leap carries along: which way, and since when (client seconds). They face
   * that way meanwhile, for their own view has yet to catch up with them and what they point at may
   * lie behind them. (Yours is over when your camera has caught up, see Game.)
   */
  travels = new Map<number, { d: number; at: number }>();
  /** Until when the second use of a skill (SkillDef.again) must be sent to reach the server in time, counted from when the first was (client seconds). */
  secondUse = new Map<string, number>();
  readonly meId: number;
  readonly hotbar: string[];
  me: MeSnap | null = null;
  mapVersion = 0;
  private offset: number | null = null;

  constructor(start: InstanceStart) {
    this.instanceId = start.instanceId;
    this.map = decodeTiles(start.map.w, start.map.h, start.map.tiles);
    this.theme = THEMES[start.theme];
    this.lights = start.lights;
    this.gates = start.gates;
    this.duty = start.duty;
    this.meId = start.you;
    this.hotbar = start.hotbar;
    for (const s of start.entities) this.addEntity(s);
    this.syncClock(start.time);
  }

  /** A blow on someone is seen to land only at `until`: what it does to them is not to show before (client seconds). */
  holdBack(id: number, until: number, now: number): void {
    for (const [other, h] of this.held) if (h.until <= now) this.held.delete(other);
    const was = this.held.get(id);
    const e = this.ents.get(id);
    // One struck in the very message that brought it has yet to show any health: it had all of it.
    const hp = was?.hp ?? (e?.samples.length ? e.snap.hp : Infinity);
    if (e) this.held.set(id, { until: Math.max(until, was?.until ?? 0), hp });
  }

  /** Whether a blow on someone has yet to be seen to land. */
  heldBack(id: number, now: number): boolean {
    return now < (this.held.get(id)?.until ?? 0);
  }

  /** The health someone is seen to have. */
  hpShown(e: ClientEntity, now: number): number {
    return this.heldBack(e.id, now) ? Math.min(this.held.get(e.id)?.hp ?? e.snap.hp, e.snap.mh) : e.snap.hp;
  }

  /** Estimated current server time (seconds since the instance began). */
  serverNow(): number {
    return performance.now() / 1000 + (this.offset ?? 0);
  }

  syncClock(serverTime: number): void {
    const sample = serverTime - performance.now() / 1000;
    if (this.offset === null || Math.abs(sample - this.offset) > 1) this.offset = sample;
    // Lean toward the freshest sample (late packets only push the estimate back slowly).
    else this.offset += (sample - this.offset) * (sample > this.offset ? 0.2 : 0.03);
  }

  addEntity(spawn: EntitySpawn): ClientEntity {
    const existing = this.ents.get(spawn.id);
    if (existing) {
      existing.spawn = spawn;
      existing.removed = false;
      existing.diedAt = null;
      return existing;
    }
    const e: ClientEntity = { id: spawn.id, spawn, samples: [], snap: { i: spawn.id, x: 0, y: 0, f: 0, hp: 1, mh: 1 }, x: 0, y: 0, f: 0, diedAt: null, removed: false, ghostHp: 1 };
    this.ents.set(spawn.id, e);
    return e;
  }

  applySnapshot(time: number, ents: EntitySnap[], tgs: TelegraphSnap[], pj: ProjectileSnap[] = []): void {
    this.syncClock(time);
    this.projectiles = pj;
    this.projectileTime = time;
    for (const s of ents) {
      const e = this.ents.get(s.i);
      if (!e) continue;
      const first = e.samples.length === 0;
      if (first) {
        e.x = s.x;
        e.y = s.y;
        e.f = s.f;
        e.ghostHp = s.hp;
      }
      if (e.spawn.kind === 'player') {
        // Going down while we watch starts the fall; a hero already down when first seen just lies there.
        if (!s.d) this.downAt.delete(e.id);
        else if (!first && !e.snap.d && !this.downAt.has(e.id)) this.downAt.set(e.id, performance.now() / 1000);
        // A form seen in a snapshot without its event (we joined mid-form) shows as long taken.
        const form = (s.s ?? []).find(([id]) => STATUSES[id]?.form)?.[0] ?? null;
        const seen = this.forms.get(e.id);
        const now = performance.now() / 1000;
        if (form && (!seen || seen.endedAt !== null || seen.id !== form)) this.forms.set(e.id, { id: form, at: now - 60, endedAt: null });
        else if (!form && seen && seen.endedAt === null) seen.endedAt = now;
      }
      // Someone already holding a parry, or in the air, when we first see them (we joined or reloaded).
      if (first && s.c) {
        const [, start, end, , id] = s.c;
        if (SKILLS[id]?.commit) this.actBegan(e.id, { at: start - (this.offset ?? 0), k: 'sk', d: end - start, s: id });
      }
      // Thrown into the air (Gravebreaker): it comes down as the status runs out.
      // Swept off its feet (Sweeping Strike): it lies there until then.
      for (const [id, left] of s.s ?? []) {
        if (STATUSES[id]?.airborne) this.thrown(e, left);
        else if (STATUSES[id]?.prone) this.laid(e, left);
      }
      const fall = this.flights.get(e.id);
      if (fall && !e.diedAt && !(s.s ?? []).some(([id]) => STATUSES[id]?.prone)) upAgain(fall, performance.now() / 1000);
      this.dragged(e, s);
      e.snap = s;
      e.samples.push({ t: time, x: s.x, y: s.y, f: s.f });
      if (e.samples.length > 12) e.samples.shift();
      if (s.d && e.spawn.kind === 'player') e.diedAt ??= performance.now() / 1000;
      if (!s.d && e.spawn.kind === 'player') e.diedAt = null;
    }
    this.telegraphs = tgs;
  }

  /** A foe is in the air for this much longer: up it goes with the blow that throws it, unless it is on its way already. */
  private thrown(e: ClientEntity, left: number, now = performance.now() / 1000): void {
    const f = this.flights.get(e.id);
    if (left < 0.15 || (f?.kind === 'thrown' && now + left < f.at + f.secs + 0.25)) return;
    const at = Math.max(now, Math.min(this.held.get(e.id)?.until ?? 0, now + 0.15));
    this.flights.set(e.id, { kind: 'thrown', at, secs: now + left - at, high: throwHeight(e.spawn.radius) });
  }

  /** A foe is on its back for this much longer: it goes down with the blow that fells it, and lies on if it is felled again. */
  private laid(e: ClientEntity, left: number, now = performance.now() / 1000): void {
    const f = this.flights.get(e.id);
    // One in the air comes down first.
    if (left < 0.15 || (f?.kind === 'thrown' && now < f.at + f.secs)) return;
    if (f?.kind === 'felled' && now < f.at + f.secs) {
      const longer = felled(f.at, now + left).secs;
      if (longer > f.secs + 0.15) f.secs = longer;
      return;
    }
    this.flights.set(e.id, felled(Math.max(now, Math.min(this.held.get(e.id)?.until ?? 0, now + 0.3)), now + left));
  }

  /** A helpless foe that is suddenly elsewhere was dragged there: it is seen to slide, once the blow that drags it is. (One thrown into the air does not: it is carried there.) */
  private dragged(e: ClientEntity, s: EntitySnap): void {
    const was = e.samples[e.samples.length - 1];
    if (!was || e.spawn.team !== 'enemy' || Math.hypot(s.x - was.x, s.y - was.y) < SLIDES || !(s.s ?? []).some(([id]) => STATUSES[id]?.stun && !STATUSES[id]?.airborne)) return;
    const now = performance.now() / 1000;
    this.slides.set(e.id, { dx: e.x - s.x, dy: e.y - s.y, at: Math.max(now, Math.min(this.held.get(e.id)?.until ?? 0, now + 0.3)) });
  }

  /** A hero vaults from here to wherever the server has put them. */
  vaults(id: number, from: { x: number; y: number }, now = performance.now() / 1000): void {
    this.flights.set(id, { kind: 'vault', at: now, secs: VAULT_SECS, high: VAULT_HIGH, from: { x: from.x, y: from.y } });
  }

  /** Whether a foe is being dragged along the ground. */
  sliding(id: number): boolean {
    return this.slides.has(id);
  }

  /** Where a hero vaulting to `to` is seen, or null if they are not. */
  vaulting(id: number, to: { x: number; y: number }, now = performance.now() / 1000): { x: number; y: number } | null {
    const f = this.flights.get(id);
    if (f?.kind !== 'vault' || !f.from || now >= f.at + f.secs) return null;
    const k = vaulted((now - f.at) / f.secs);
    return { x: lerp(f.from.x, to.x, k), y: lerp(f.from.y, to.y, k) };
  }

  /** Seconds between a hero's swings while a status hurries them, if one does. (A form's blows keep their own time.) */
  private hurried(id: number): number | undefined {
    const e = this.ents.get(id);
    const interval = WEAPONS[e?.spawn.weapon ?? '']?.basic.interval;
    const haste = (e?.snap.s ?? []).reduce((sum, [s]) => sum + (STATUSES[s]?.haste ?? 0), 0);
    return interval && haste > 0 && !this.formOf(id) ? interval * Math.max(0.5, 1 - haste) : undefined;
  }

  /** An attack or skill begins: one wound up in the air takes its user there, and a parry raises their guard. */
  actBegan(id: number, act: Act): void {
    const every = act.k === 'atk' ? this.hurried(id) : undefined;
    const skill = SKILLS[act.s ?? ''];
    // What a blade flings (Blazing Crescent) flies on the instant, and at the nearest foe before a wind-up could show: it is seen to leave the blade.
    const loosed = act.d <= 0 && skill?.delivery.kind === 'projectile' && !WEAPONS[this.ents.get(id)?.spawn.weapon ?? '']?.ranged;
    this.acts.set(id, every || loosed ? { ...act, ...(every ? { every } : {}), ...(loosed ? { loosed } : {}) } : act);
    this.guards.delete(id);
    this.travels.delete(id);
    if (act.d <= 0 || !skill) return;
    if (skill.aloft) this.flights.set(id, { kind: 'aloft', at: act.at, secs: act.d, high: skill.aloft });
    if (skill.during?.some((s) => STATUSES[s.status]?.absorb)) this.guards.set(id, { at: act.at, hitAt: -Infinity, kept: 0 });
  }

  /** A wind-up came to nothing (a roll, a stun, a fall): whatever it held up comes down. Returns whether there was one. */
  windupBroken(id: number, now = performance.now() / 1000): boolean {
    const act = this.acts.get(id);
    if (!act || now - act.at >= act.d) return false;
    this.acts.delete(id);
    this.guards.delete(id);
    if (this.flights.get(id)?.kind === 'aloft') this.flights.delete(id);
    return true;
  }

  /** A form begins or ends on an actor (a status event). Returns whether anything changed. */
  formEvent(id: number, form: string, gain: boolean, now = performance.now() / 1000): boolean {
    const seen = this.forms.get(id);
    if (gain) {
      if (seen && seen.id === form && seen.endedAt === null) return false;
      this.forms.set(id, { id: form, at: now, endedAt: null });
      return true;
    }
    if (!seen || seen.endedAt !== null) return false;
    seen.endedAt = now;
    return true;
  }

  /** Whether an entity is in a form right now, and which. */
  formOf(id: number): string | null {
    const seen = this.forms.get(id);
    return seen && seen.endedAt === null ? seen.id : null;
  }

  /** Moves every entity to its interpolated position for this frame. */
  interpolate(dt: number): void {
    const rt = this.serverNow() - INTERP_DELAY;
    const wall = performance.now() / 1000;
    for (const [id, f] of this.flights) {
      const died = this.ents.get(id)?.diedAt;
      if (died) stayDown(f, died);
      if (flightOver(f, wall)) this.flights.delete(id);
    }
    for (const [id, s] of this.slides) if (wall - s.at >= SLIDE_SECS) this.slides.delete(id);
    for (const [id, t] of this.travels) if (id !== this.meId && wall - t.at > CARRIED) this.travels.delete(id);
    for (const e of this.ents.values()) {
      if (e.removed && e.diedAt !== null && wall - e.diedAt > 1.5) {
        this.ents.delete(e.id);
        this.flights.delete(e.id);
        continue;
      }
      const s = e.samples;
      if (s.length === 0) continue;
      let a = s[0] as (typeof s)[number];
      let b = a;
      for (let i = 0; i < s.length; i++) {
        const cur = s[i] as (typeof s)[number];
        if (cur.t <= rt) a = cur;
        if (cur.t >= rt) {
          b = cur;
          break;
        }
        b = cur;
      }
      const span = b.t - a.t;
      const k = span > 1e-6 ? Math.min(1, Math.max(0, (rt - a.t) / span)) : 1;
      // Big jumps (knockbacks, teleports) are eased instead of popping.
      const tx = lerp(a.x, b.x, k);
      const ty = lerp(a.y, b.y, k);
      const jump = Math.hypot(tx - e.x, ty - e.y);
      const ease = jump > 3 ? Math.min(1, dt * 14) : 1;
      e.x = lerp(e.x, tx, ease);
      e.y = lerp(e.y, ty, ease);
      e.f = this.travels.get(e.id)?.d ?? lerpAngle(a.f, b.f, k);
      const last = s[s.length - 1] as (typeof s)[number];
      const slide = this.slides.get(e.id);
      if (slide) {
        // It starts with a jerk and comes to rest.
        const left = (1 - Math.max(0, (wall - slide.at) / SLIDE_SECS)) ** 2.2;
        e.x = last.x + slide.dx * left;
        e.y = last.y + slide.dy * left;
      }
      const vault = this.vaulting(e.id, last, wall);
      if (vault) {
        e.x = vault.x;
        e.y = vault.y;
      }
      const hp = this.hpShown(e, performance.now() / 1000);
      e.ghostHp = hp >= e.ghostHp ? hp : Math.max(hp, e.ghostHp - e.snap.mh * dt * 0.5);
    }
  }

  setGate(id: number, open: boolean): void {
    const g = this.gates.find((x) => x.id === id);
    if (!g) return;
    g.open = open;
    for (const t of g.tiles) this.map.tiles[t] = open ? T_FLOOR : T_GATE;
    this.mapVersion++;
  }

  meEntity(): ClientEntity | undefined {
    return this.ents.get(this.meId);
  }

  partyMembers(): ClientEntity[] {
    return [...this.ents.values()].filter((e) => e.spawn.kind === 'player');
  }

  enemies(): ClientEntity[] {
    return [...this.ents.values()].filter((e) => e.spawn.team === 'enemy' && !e.removed && !e.diedAt);
  }
}

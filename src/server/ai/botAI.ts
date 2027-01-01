/**
 * AI companions. They fill empty roles and take over for players who disconnect. Each tick a
 * bot picks a target, aims at it, works out where its role should stand, steps or rolls out of
 * telegraphed attacks (stacking and spreading as markers demand), holds its basic attack when in
 * reach, and fires whichever skill would do the most good right now.
 *
 * They play the aggro game: a tank grabs whatever is loose and leans on its aggro skills; the
 * others watch their threat, ease off before they pull a monster off the tank, and run to the
 * tank when something comes for them anyway.
 *
 * A hero who has taken a form (the Flame Warden's Firebeast) only attacks: no skills, no rolls,
 * no easing off and no running to the tank, since no monster can hurt it. It ignores only the
 * markers that land while the form holds: one that lands after it ends is as deadly as ever. It
 * still keeps clear of other heroes under a spread marker and joins a stack. A tank leaves the
 * monsters on it be until the form is about to end, then takes them back.
 *
 * A hero committed to a wind-up (the Dark Knight in a parry, or high in the air) stands where they
 * are and only aims: neither walking nor rolling would do them more good than what they are doing.
 *
 * A tank plays its kit with the next seconds in mind. It aims its gap-closer where it takes hold of
 * the most foes, breaks off a spell it can still get to, and keeps both for the next wave when this
 * one is about to fall. A parry is for the blow that is worth it: begun so that a tank-buster lands
 * inside it, held back when one is due soon after, and otherwise used on a crowd that is firmly the
 * tank's own; never when a marker wants it to move. Flash goes out while there is the most to send
 * wide. The five seconds beyond the monsters' reach are kept for real danger, its own or (the
 * Guardian's) its friends'.
 *
 * A Duelist plays for the opening. Their right click strikes twice as hard at a foe that is open, so
 * they aim it where the most foes are, sweep a crowd off its feet or set it on fire first, and keep
 * the blow a moment for an opening that is about to come; but never for long. They dash through foes,
 * or out from under what is about to land, never into it. The six seconds all out are for a fight that
 * will last them, once the tank has a firm hold of it and nothing is about to fall on them.
 *
 * A tank-buster follows whoever it is on wherever they go. A hero with one on them never dashes or
 * leaps to where it would cover anyone else: a tank gliding through a boss would land it among the
 * Duelists behind, with no time for them to step out, so it goes another way. A hero
 * who is not the tank (a Duelist who pulled the boss, or the Flame Warden whose claws kept it on
 * him past the Firebeast) cannot outrun one either: they roll through it as it lands, the way that
 * keeps it off the others.
 */
import { PARTY_EFFECT_RADIUS, ROLL_DISTANCE, ROLL_STAMINA, SKILL_LOCK } from '../../shared/constants.js';
import { gleamed, lengthened, skillDef, WEAPONS, type FormDef, type SkillDef } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { angleDiff, angleTo, dist, shapeHits, type Shape, type Vec } from '../../shared/geometry.js';
import { circleFree, findPath, lineOfSight, moveCircle, segmentClear } from '../../shared/map.js';
import { AGGRO, heatOf, surgeOf } from '../sim/aggro.js';
import { basicChain, chainStep, committedTo, cooldownReady, dealtBy, dodge, enemiesIn, extraReach, flareOf, formOf, getStatus, hasteMult, isGleaming, isMonsterImmune, isStunned, missChance, secondUse, skillBlocker, skillShape, speedOf, struckBy, takenBy, useSkill } from '../sim/combat.js';
import type { Instance } from '../sim/instance.js';
import type { Monster, Player, Telegraph } from '../sim/types.js';

interface BotMemory {
  notice: Map<number, number>;
  reaction: number;
  path?: Vec[];
  pathGoal?: Vec;
  pathAt?: number;
  dest?: Vec;
  thinkAt?: number;
  repositioning?: boolean;
  side?: number;
  /** Since when a Duelist has kept their killing blow for an opening. */
  heldSince?: number;
}

/** Each bot's quirks (reaction time, favourite flank) come from the dungeon's seed, so runs replay. */
function memory(inst: Instance, p: Player): BotMemory {
  const ai = p.ai as { mem?: BotMemory };
  if (!ai.mem) ai.mem = { notice: new Map(), reaction: 0.3 + inst.rng.next() * 0.3, side: inst.rng.chance(0.5) ? 1 : -1 };
  return ai.mem;
}

interface Ctx {
  inst: Instance;
  p: Player;
  mem: BotMemory;
  enemies: Monster[];
  allies: Player[];
  dead: Player[];
  tank: Player | null;
  target: Monster | null;
  inCombat: boolean;
  moving: boolean;
  busterOnMe: boolean;
  /** Tank-busters on other heroes. */
  busters: Telegraph[];
  raidwideSoon: boolean;
  healer: boolean;
  ranged: boolean;
  reach: number;
  /** The form the bot has taken (the Firebeast), if any. */
  form: FormDef | null;
  /** Until when no monster can hurt the bot (instance time): the Firebeast's end, Deathless's, Shield's Up!'s. 0 when they can. */
  immuneUntil: number;
  /** The bot's parry, if it could go into one now and nothing better is in store for it. */
  parry: SkillDef | null;
  /** The foe whose spell a tank can still get to and break off, if any. */
  spell: Monster | null;
}

export function updateBot(inst: Instance, p: Player, dt: number): void {
  if (p.dead) return;
  const mem = memory(inst, p);
  const enemies = [...inst.monsters.values()].filter((m) => !m.dead && m.engaged);
  const allies = inst.players.filter((o) => !o.dead);
  const weapon = WEAPONS[p.weapon];
  const tgs = [...inst.telegraphs.values()];
  const form = formOf(p);
  const ctx: Ctx = {
    inst,
    p,
    mem,
    enemies,
    allies,
    dead: inst.players.filter((o) => o.dead),
    tank: allies.find((o) => o.role === 'tank') ?? null,
    target: null,
    inCombat: enemies.length > 0,
    moving: false,
    busterOnMe: tgs.some((t) => t.style === 'buster' && t.followId === p.id),
    busters: tgs.filter((t) => t.style === 'buster' && t.followId !== p.id),
    raidwideSoon: tgs.some((t) => t.style === 'raidwide' && t.shape.kind === 'circle' && t.shape.radius === 0 && t.end - inst.now < 3),
    healer: !!weapon?.healer,
    ranged: !!weapon?.ranged,
    reach: weapon?.reach ?? 1,
    form,
    immuneUntil: immuneUntil(p),
    parry: null,
    spell: null,
  };
  ctx.spell = spellToBreak(ctx);
  ctx.target = pickTarget(ctx);
  p.targetId = ctx.target?.id ?? null;
  if (ctx.target) p.aim = { x: ctx.target.x, y: ctx.target.y };

  // Committed to a wind-up: hold still, and point the blow where it will strike the most foes.
  const committed = committedTo(p);
  if (committed) {
    if (committed.liveAim) p.aim = fullestAim(ctx, committed);
    p.facing = angleTo(p, p.aim);
    return;
  }

  ctx.parry = readyParry(ctx);
  // A wind-up they walk through goes on meanwhile.
  const winding = p.cast && skillDef(p.cast.skillId).walk ? skillDef(p.cast.skillId) : null;

  // Where to stand.
  if (mem.thinkAt === undefined || inst.now >= mem.thinkAt || !mem.dest) {
    mem.thinkAt = inst.now + 0.15;
    mem.dest = chooseDestination(ctx);
  }
  const dest = mem.dest;
  const gap = dist(p, dest);
  const here = danger(ctx, p);
  const inDanger = here > 0;
  // At the end of a giant lance's reach there is less room to stray in.
  const threshold = mem.repositioning ? 0.35 : ctx.inCombat ? (ctx.ranged ? 2.5 : extraReach(p) > 0 ? 0.5 : 1) : 3;
  if (gap > threshold || inDanger) {
    mem.repositioning = true;
    ctx.moving = !(p.cast && !winding && !inDanger && (gap < 3 || p.role === 'melee'));
  } else mem.repositioning = false;
  if (gap <= 0.35) mem.repositioning = false;

  // Get out from under anything about to land: a Duelist through a foe on the way if they can, anyone
  // else with a roll (a form can do neither).
  if (!ctx.form && inDanger && here >= 50 && gap > 1 && soonestDanger(ctx) < 0.5) {
    if (dashClear(ctx, dest)) return;
    if (p.stamina >= ROLL_STAMINA) {
      const a = angleTo(p, dest);
      dodge(inst, p, Math.cos(a), Math.sin(a));
      return;
    }
  }
  // A buster on a hero who is not the tank follows them wherever they run: roll through it as it
  // lands, or dash through it on a skill that cannot be hurt (Flashfire). A form that still holds
  // when it lands is safe anyway.
  if (evadeBuster(ctx, dest)) return;

  if (ctx.moving) moveToward(ctx, dest, speedOf(p) * dt);
  if (ctx.target) p.facing = angleTo(p, ctx.target);
  if (winding) {
    p.aim = duelistAim(ctx, winding) ?? p.aim;
    p.facing = angleTo(p, p.aim);
  }

  // A damage dealer about to rip a monster off the tank holds its swing until the tank pulls ahead;
  // a form no monster can hurt does not. A tank rooted in a wind-up can build nothing meanwhile, so
  // the others leave it more room.
  const room = ctx.tank && committedTo(ctx.tank) ? 0.7 : 0.95;
  const tooHot = p.role !== 'tank' && !ctx.form && !!ctx.target && !!ctx.tank && threatOn(inst, p, ctx.target) > room;
  p.attacking = !!ctx.target && ctx.inCombat && inBasicReach(ctx, ctx.target) && !tooHot;
  // A form only attacks.
  if (!p.cast && !ctx.form) chooseAndUseSkill(ctx);
}

// ── Aggro ──────────────────────────────────────────────────────────────────────────────────

/**
 * How close this hero is to pulling a monster off whoever it is attacking: 1 means one more blow
 * could do it. 0 for a monster already on the hero, or one on nobody.
 */
export function threatOn(inst: Instance, p: Player, m: Monster): number {
  if (m.targetId == null || m.targetId === p.id) return 0;
  const holder = inst.players.find((o) => o.id === m.targetId);
  if (!holder || holder.dead) return 0;
  const held = (m.enmity.get(holder.id) ?? 0) * (holder.role === 'tank' ? AGGRO.tankStick : AGGRO.stick);
  return held > 0 ? (m.enmity.get(p.id) ?? 0) / held : 0;
}

/**
 * Seconds before a form ends at which a tank takes back the monsters on it: late enough that the
 * last claws do not pull them away again, early enough that they are back on the tank when it ends.
 */
export const TAKE_BACK = 0.8;

/**
 * Whether a monster is after a hero it cannot hurt (the Firebeast) for a while yet, so a tank can
 * leave it there and keep its taunt for when the form ends.
 */
function heldByForm(inst: Instance, m: Monster): boolean {
  const holder = m.targetId != null ? inst.players.find((o) => o.id === m.targetId) : undefined;
  if (!holder || holder.dead || !isMonsterImmune(holder)) return false;
  return immuneUntil(holder) - inst.now > TAKE_BACK;
}

/** Monsters that have turned on a hero who is not the tank. */
function onMe(ctx: Ctx): Monster[] {
  return ctx.enemies.filter((m) => m.targetId === ctx.p.id);
}

// ── Targeting ──────────────────────────────────────────────────────────────────────────────

function pickTarget(ctx: Ctx): Monster | null {
  const { inst, p, enemies, tank } = ctx;
  if (!ctx.inCombat) return null;
  const current = p.targetId != null ? inst.monsters.get(p.targetId) : undefined;
  if (p.role === 'tank') {
    // A spell that can still be broken off comes first: it strikes harder than any blow.
    if (ctx.spell) return ctx.spell;
    // Peel enemies that are hitting someone else, nearest first.
    const loose = enemies.filter((m) => m.targetId != null && m.targetId !== p.id && dist(m, p) < 30).sort((a, b) => dist(a, p) - dist(b, p));
    if (loose[0]) return loose[0];
    // Then those it hardly has a hold of yet: an archer at the back that nobody has struck.
    const slack = nearest(p, enemies.filter((m) => m.kind !== 'boss' && dist(m, p) < 30 && !firmlyHeld(m, p) && !heldByForm(inst, m)));
    if (slack) return slack;
    if (current && !current.dead && current.engaged) return current;
    return enemies.find((m) => m.kind === 'boss') ?? nearest(p, enemies);
  }
  const tankTarget = tank && tank.targetId != null ? inst.monsters.get(tank.targetId) : undefined;
  if (current && !current.dead && current.engaged && (current.kind === 'boss' || current.hp < current.maxHp * 0.95)) {
    if (!tankTarget || tankTarget === current || current.hp < current.maxHp * 0.6) return current;
  }
  if (tankTarget && !tankTarget.dead && tankTarget.engaged) return tankTarget;
  return nearest(p, enemies);
}

function nearest<T extends Vec>(from: Vec, list: T[]): T | null {
  let best: T | null = null;
  for (const v of list) if (!best || dist(from, v) < dist(from, best)) best = v;
  return best;
}

function inBasicReach(ctx: Ctx, t: Monster): boolean {
  const { p, inst } = ctx;
  const basic = basicChain(p);
  if (!basic) return false;
  const plain = skillDef(basic.hits[chainStep(inst, p)] as string);
  const d = (ctx.form ? plain : lengthened(plain, extraReach(p))).delivery;
  const edge = dist(p, t) - t.radius;
  if ('sight' in d && d.sight && !lineOfSight(inst.map, p, t)) return false;
  switch (d.kind) {
    case 'arc':
      return edge <= d.radius + p.radius;
    case 'thrust':
      return edge <= d.length;
    case 'self':
      return edge <= d.radius;
    case 'projectile':
      return edge <= d.range * 0.9 && lineOfSight(inst.map, p, t);
    default:
      return edge <= 2;
  }
}

// ── Positioning ────────────────────────────────────────────────────────────────────────────

function noticed(ctx: Ctx, t: Telegraph): boolean {
  let at = ctx.mem.notice.get(t.id);
  if (at === undefined) {
    at = t.start + ctx.mem.reaction;
    ctx.mem.notice.set(t.id, at);
    if (ctx.mem.notice.size > 300) for (const id of [...ctx.mem.notice.keys()].slice(0, 150)) ctx.mem.notice.delete(id);
  }
  return ctx.inst.now >= at;
}

/** Routine monster swings matter only to a hurt, non-tank companion. */
function cares(ctx: Ctx, t: Telegraph): boolean {
  if (t.style === 'ally') return false;
  if (!t.minor) return true;
  return ctx.p.role !== 'tank' && ctx.p.hp < ctx.p.maxHp * 0.5;
}

/** How bad it is to stand at q right now. 0 is safe. */
function danger(ctx: Ctx, q: Vec): number {
  const { inst, p } = ctx;
  const r = p.radius + 0.4;
  let d = 0;
  for (const t of inst.telegraphs.values()) {
    if (!cares(ctx, t) || !noticed(ctx, t)) continue;
    // While no monster can hurt the bot (a form, Deathless), a marker matters only if it hurts the
    // others (spread, stack). One that lands after that is as deadly as ever.
    if ((t.style === 'aoe' || t.style === 'buster') && landsWhileImmune(ctx, t)) continue;
    // Nor is what a parry begun now would catch a reason to leave: it is what the parry is for.
    if (t.style === 'aoe' && ctx.parry && caughtBy(ctx, ctx.parry, t)) continue;
    const s = t.shape;
    switch (t.style) {
      case 'aoe':
        if (shapeHits(s, q, r)) d += t.minor ? 40 : 100;
        break;
      case 'buster':
        if (t.followId !== p.id && shapeHits(s, q, r + 0.6)) d += 80;
        break;
      case 'spread':
        if (t.followId === p.id) {
          for (const o of ctx.allies) if (o !== p && s.kind === 'circle' && dist(q, o) < s.radius + o.radius + 0.6) d += 40;
        } else if (shapeHits(s, q, r + 0.6)) d += 60;
        break;
      case 'stack':
        if (t.followId !== p.id && s.kind === 'circle' && dist(q, s) > s.radius - 0.9) d += 50;
        break;
      default:
        break;
    }
  }
  return d;
}

/**
 * Seconds before an immunity ends by which a marker must land for the bot to ignore it: it ends on a
 * tick, and a marker that lands on that same tick must not be counted as harmless.
 */
const IMMUNE_MARGIN = 0.15;

/** Whether a marker lands while no monster can hurt the bot (the Firebeast, Deathless, Shield's Up!). */
function landsWhileImmune(ctx: Ctx, t: Telegraph): boolean {
  return t.end < ctx.immuneUntil - IMMUNE_MARGIN;
}

/** Until when no monster can hurt a hero (instance time), or 0 if they can now. */
function immuneUntil(o: Player): number {
  return o.statuses.reduce((until, s) => (STATUSES[s.id]?.monsterImmune ? Math.max(until, s.expires) : until), 0);
}

/**
 * Rolls (or uses a skill that cannot be hurt, Flashfire) through a tank-buster on a bot that is not
 * the tank, as it lands: there is no stepping out of one, since it follows the bot wherever it
 * goes, and it kills anyone but a braced tank. The bot goes the way that keeps the others out of
 * it. A tank braces instead, and a form that still holds when it lands needs do nothing. Returns
 * whether it did.
 */
function evadeBuster(ctx: Ctx, dest: Vec): boolean {
  const { inst, p } = ctx;
  if (p.role === 'tank') return false;
  const buster = [...inst.telegraphs.values()].find((t) => t.style === 'buster' && t.followId === p.id && noticed(ctx, t) && !landsWhileImmune(ctx, t));
  if (!buster || buster.shape.kind !== 'circle') return false;
  const left = buster.end - inst.now;
  const radius = buster.shape.radius;
  // A roll leaves the hero unhurt for 0.38s, Flashfire for 0.25s: start either just before it lands.
  if (left < 0.3 && p.stamina >= ROLL_STAMINA) {
    const a = clearHeading(ctx, ROLL_DISTANCE, radius, buster.end, dest);
    return dodge(inst, p, Math.cos(a), Math.sin(a)) === null;
  }
  if (left < 0.2 && !p.cast) {
    for (const id of p.hotbar) {
      const skill = skillDef(id);
      if (!skill.iframes || skill.slot === 'dodge' || skill.iframes <= left || skillBlocker(inst, p, skill)) continue;
      const reach = skill.delivery.kind === 'dash' ? skill.delivery.distance : skill.delivery.kind === 'leap' ? skill.delivery.range : 0;
      const a = clearHeading(ctx, reach, radius, buster.end, ctx.target ?? dest);
      const far = Math.max(3, reach);
      if (useSkill(inst, p, id, { x: p.x + Math.cos(a) * far, y: p.y + Math.sin(a) * far }) === null) return true;
    }
  }
  return false;
}

/**
 * How many other heroes a marker of this radius that follows the bot would cover with the bot at q,
 * landing at `at`: not those no monster can hurt even then (the Firebeast), since it cannot either.
 */
function crowdAt(ctx: Ctx, q: Vec, radius: number, at: number): number {
  return ctx.allies.filter((o) => o !== ctx.p && dist(o, q) < radius + o.radius + 0.6 && immuneUntil(o) <= at).length;
}

/**
 * The way to roll or dash `reach` tiles so a marker of `radius` that follows the bot covers no
 * other hero where it ends up, as near the way to `toward` as that allows.
 */
function clearHeading(ctx: Ctx, reach: number, radius: number, at: number, toward: Vec): number {
  const { inst, p } = ctx;
  const want = angleTo(p, toward);
  let best = want;
  let bestScore = -Infinity;
  for (let i = 0; i < 16; i++) {
    const a = want + (i / 16) * Math.PI * 2;
    const to = moveCircle(inst.map, p, Math.cos(a) * reach, Math.sin(a) * reach, p.radius);
    const score = -crowdAt(ctx, to, radius, at) * 10 - Math.abs(angleDiff(a, want));
    if (score > bestScore) {
      best = a;
      bestScore = score;
    }
  }
  return best;
}

/** Where a dash or a leap would leave the bot, or null for any other skill. */
function landing(ctx: Ctx, skill: SkillDef, aim: Vec): Vec | null {
  const { inst, p } = ctx;
  const d = skill.delivery;
  if (d.kind === 'dash') {
    const a = angleTo(p, aim);
    return moveCircle(inst.map, p, Math.cos(a) * d.distance, Math.sin(a) * d.distance, p.radius);
  }
  if (d.kind === 'leap') {
    const shape = skillShape(inst, p, skill, aim);
    return shape && shape.kind === 'circle' ? { x: shape.x, y: shape.y } : null;
  }
  return null;
}

/** The tank-buster that follows the bot wherever it goes, if one is on it: its radius and when it lands. */
function busterOn(ctx: Ctx): { radius: number; end: number } | null {
  for (const t of ctx.inst.telegraphs.values()) if (t.style === 'buster' && t.followId === ctx.p.id && t.shape.kind === 'circle') return { radius: t.shape.radius, end: t.end };
  return null;
}

/** Tank-busters on other heroes that would strike the bot at q (with the margin danger() keeps). */
function bustersAt(ctx: Ctx, q: Vec): Telegraph[] {
  return ctx.busters.filter((t) => noticed(ctx, t) && !landsWhileImmune(ctx, t) && shapeHits(t.shape, q, ctx.p.radius + 1));
}

/** Seconds to spare a bot wants when it runs through a buster before it lands. */
const BUSTER_SPARE = 0.4;

/**
 * Whether the straight way to q leads through a buster on another hero that the bot is clear of
 * where it stands, and that would land before the bot was out on the other side.
 */
function throughBuster(ctx: Ctx, q: Vec): boolean {
  const { inst, p } = ctx;
  if (!ctx.busters.length || bustersAt(ctx, p).length) return false;
  const far = dist(p, q);
  const steps = Math.ceil(far / 0.8);
  for (let i = 1; i < steps; i++) {
    const there = { x: p.x + ((q.x - p.x) * i) / steps, y: p.y + ((q.y - p.y) * i) / steps };
    const outBy = inst.now + (far * (i + 1)) / steps / speedOf(p) + BUSTER_SPARE;
    if (bustersAt(ctx, there).some((t) => t.end < outBy)) return true;
  }
  return false;
}

/** Seconds until the next damaging telegraph covering the bot lands. */
function soonestDanger(ctx: Ctx): number {
  let best = Infinity;
  for (const t of ctx.inst.telegraphs.values()) {
    if (t.style !== 'aoe' || !cares(ctx, t) || !noticed(ctx, t)) continue;
    if (shapeHits(t.shape, ctx.p, ctx.p.radius + 0.3)) best = Math.min(best, t.end - ctx.inst.now);
  }
  return best;
}

/** Behind the tank, so a monster chasing us runs into it and the tank can take it back. */
function besideTank(ctx: Ctx, tank: Player): Vec {
  const away = tank.facing + Math.PI;
  const spot = { x: tank.x + Math.cos(away) * 1.6, y: tank.y + Math.sin(away) * 1.6 };
  return circleFree(ctx.inst.map, spot.x, spot.y, ctx.p.radius) ? spot : { x: tank.x, y: tank.y };
}

/**
 * How far from a boss's edge the bearer of a giant lance stands: a boss's stomp reaches 7 tiles from
 * it, the shortest hit of the lengthened combo 8.8.
 */
const LONG_LANCE = 8.1;
/** Seconds before the lance fades from which its bearer walks back in. */
const STEP_IN = 1;

function combatSpot(ctx: Ctx, t: Monster): Vec {
  const { p, inst } = ctx;
  if (p.role === 'tank') {
    const a = angleTo(t, p);
    const d = t.radius + p.radius + 0.6;
    return { x: t.x + Math.cos(a) * d, y: t.y + Math.sin(a) * d };
  }
  if (!ctx.ranged) {
    // Melee: behind or beside the enemy, out of its frontal attacks, within weapon reach.
    const behind = t.facing + Math.PI + (ctx.mem.side ?? 1) * (t.kind === 'boss' ? 0.5 : 0.35);
    const spot = (d: number): Vec => ({ x: t.x + Math.cos(behind) * d, y: t.y + Math.sin(behind) * d });
    // A giant lance reaches from well out of a boss's stomp; its bearer steps back in as it fades.
    if (p.statuses.some((s) => STATUSES[s.id]?.reach && s.expires - inst.now > STEP_IN)) {
      for (const edge of t.kind === 'boss' ? [LONG_LANCE, 5.5, 3.5] : [3.8]) {
        const q = spot(t.radius + edge);
        if (circleFree(inst.map, q.x, q.y, p.radius) && lineOfSight(inst.map, q, t)) return q;
      }
    }
    return spot(t.radius + p.radius + Math.min(ctx.reach, 2.2) * 0.6);
  }
  // Ranged: behind and to one side of the enemy, at the weapon's preferred distance. With a wall there,
  // the other side of its back, then its flanks, then nearer; in line with its front only when all of
  // that is wall.
  const side = p.role === 'mage' ? -1 : 1;
  const at = (a: number, d: number): Vec | null => {
    const q = { x: t.x + Math.cos(a) * (t.radius + d), y: t.y + Math.sin(a) * (t.radius + d) };
    return circleFree(inst.map, q.x, q.y, p.radius) && lineOfSight(inst.map, q, t) ? q : null;
  };
  for (const d of [ctx.reach, 6]) {
    for (const off of [0.6, -0.6, 1.4, -1.4]) {
      const spot = at(t.facing + Math.PI + off * side, d);
      if (spot) return spot;
    }
  }
  return at(angleTo(t, p), 6) ?? { x: t.x, y: t.y };
}

/**
 * Who leads between fights: a human tank, otherwise the AI tank (who guides the party through
 * the dungeon and waits for the players), otherwise the first human.
 */
export function pilotOf(inst: Instance): Player | undefined {
  const alive = inst.players.filter((o) => !o.dead);
  return alive.find((o) => o.role === 'tank' && !o.botControlled) ?? alive.find((o) => o.role === 'tank') ?? alive.find((o) => !o.botControlled) ?? alive[0];
}

function followSpot(ctx: Ctx): Vec {
  const { inst, p } = ctx;
  const pilot = pilotOf(inst);
  if (!pilot) return p;
  if (pilot === p) return objectiveSpot(ctx);
  const slot = inst.players.indexOf(p);
  const behind = pilot.facing + Math.PI + (slot - 1.5) * 0.55;
  const spot = { x: pilot.x + Math.cos(behind) * 2.6, y: pilot.y + Math.sin(behind) * 2.6 };
  return circleFree(inst.map, spot.x, spot.y, p.radius) ? spot : { x: pilot.x, y: pilot.y };
}

/** Where an AI party leader heads next: into the next uncleared room, once everyone is ready. */
function objectiveSpot(ctx: Ctx): Vec {
  const { inst, p } = ctx;
  if (inst.phase === 'countdown') return p;
  const duty = inst.rooms.find((r) => r.status !== 'cleared');
  if (!duty) return p;
  const humans = inst.players.filter((o) => !o.botControlled && !o.dead);
  if (humans.some((o) => dist(o, p) > 14)) return p;
  const resting = inst.players.some((o) => !o.dead && (o.hp < o.maxHp * 0.7 || (o.maxMp > 0 && o.mp < o.maxMp * 0.5)));
  if (resting && duty.status === 'idle') return p;
  if (duty.plan.kind === 'boss' && duty.bossId != null) {
    const boss = inst.monsters.get(duty.bossId);
    if (boss) return { x: boss.x + Math.cos(boss.facing) * (boss.radius + 1), y: boss.y + Math.sin(boss.facing) * (boss.radius + 1) };
  }
  return duty.plan.center;
}

/** During a spread, each party member takes a fixed quarter around the caster. */
function spreadSpot(ctx: Ctx, mark: Telegraph): Vec {
  const { inst, p } = ctx;
  const caster = inst.monsters.get(mark.ownerId) ?? ctx.target;
  if (!caster) return p;
  const slot = inst.players.indexOf(p);
  const angle = caster.facing + Math.PI / 4 + slot * (Math.PI / 2);
  const radius = mark.shape.kind === 'circle' ? mark.shape.radius : 4;
  const groundDanger = (q: Vec): boolean => {
    for (const t of inst.telegraphs.values()) if (t.style === 'aoe' && !t.minor && shapeHits(t.shape, q, p.radius + 0.4)) return true;
    return false;
  };
  for (const d of [radius + 1.5, radius + 3, radius + 0.5, radius + 5, radius + 7]) {
    const q = { x: caster.x + Math.cos(angle) * d, y: caster.y + Math.sin(angle) * d };
    if (circleFree(inst.map, q.x, q.y, p.radius) && !groundDanger(q)) return q;
  }
  return { x: caster.x + Math.cos(angle) * (radius + 1.5), y: caster.y + Math.sin(angle) * (radius + 1.5) };
}

function chooseDestination(ctx: Ctx): Vec {
  const { p, target } = ctx;
  let desired: Vec;
  const marks = [...ctx.inst.telegraphs.values()];
  const stackOnMe = marks.some((t) => t.style === 'stack' && t.followId === p.id);
  const spreadOnMe = marks.find((t) => t.style === 'spread' && t.followId === p.id && noticed(ctx, t));
  // Chased by a monster: run to the tank, if the tank is close enough to reach; otherwise fight it out.
  const chased = p.role !== 'tank' && !ctx.form && ctx.tank && ctx.tank !== p && dist(p, ctx.tank) < 30 && onMe(ctx).some((m) => m.kind !== 'boss');
  if (ctx.inCombat && target) desired = stackOnMe ? { x: p.x, y: p.y } : spreadOnMe ? spreadSpot(ctx, spreadOnMe) : chased && ctx.tank ? besideTank(ctx, ctx.tank) : combatSpot(ctx, target);
  else desired = followSpot(ctx);

  const hereDanger = danger(ctx, p);
  const desiredDanger = danger(ctx, desired);
  const blocked = throughBuster(ctx, desired);
  if (hereDanger === 0 && desiredDanger === 0 && !blocked) return desired;

  let best = desired;
  // A spot inside a wall (behind a foe with its back to one) is no way out of anything.
  const walled = !circleFree(ctx.inst.map, desired.x, desired.y, p.radius);
  let bestScore = desiredDanger * 1000 + (blocked || walled ? 500 : 0) + dist(p, desired);
  const consider = (q: Vec): void => {
    // The costly checks last, and only for a spot that would be better.
    const far = dist(p, q) + dist(q, desired) * 0.4;
    if (far >= bestScore) return;
    const score = danger(ctx, q) * 1000 + (throughBuster(ctx, q) ? 500 : 0) + far;
    if (score >= bestScore || !circleFree(ctx.inst.map, q.x, q.y, p.radius) || !segmentClear(ctx.inst.map, p, q, p.radius)) return;
    best = q;
    bestScore = score;
  };
  consider({ x: p.x, y: p.y });
  for (let ring = 1; ring <= 9; ring++) {
    const radius = ring * 1.4;
    const n = 12 + ring * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      consider({ x: p.x + Math.cos(a) * radius, y: p.y + Math.sin(a) * radius });
    }
  }
  for (let ring = 1; ring <= 4; ring++) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      consider({ x: desired.x + Math.cos(a) * ring * 1.5, y: desired.y + Math.sin(a) * ring * 1.5 });
    }
  }
  return best;
}

function moveToward(ctx: Ctx, dest: Vec, step: number): void {
  const { inst, p, mem } = ctx;
  let wp = dest;
  if (!segmentClear(inst.map, p, dest, p.radius)) {
    const stale = !mem.path || !mem.pathGoal || dist(mem.pathGoal, dest) > 1.5 || (mem.pathAt ?? 0) < inst.now - 1;
    if (stale) {
      mem.path = findPath(inst.map, p, dest, p.radius, 40000) ?? undefined;
      mem.pathGoal = { ...dest };
      mem.pathAt = inst.now;
    }
    while (mem.path && mem.path.length > 1 && dist(p, mem.path[0] as Vec) < 0.35) mem.path.shift();
    if (mem.path?.[0]) wp = mem.path[0];
  } else mem.path = undefined;
  const d = dist(p, wp);
  if (d < 1e-3) return;
  const a = angleTo(p, wp);
  const len = Math.min(step, d);
  const to = moveCircle(inst.map, p, Math.cos(a) * len, Math.sin(a) * len, p.radius);
  p.x = to.x;
  p.y = to.y;
  if (!ctx.target) p.facing = a;
}

// ── A tank's craft ─────────────────────────────────────────────────────────────────────────

/** The bot's skill that does this, if it has one. */
function skillWith(p: Player, does: (s: SkillDef) => boolean): SkillDef | null {
  for (const id of p.hotbar) if (does(skillDef(id))) return skillDef(id);
  return null;
}

const isParry = (s: SkillDef): boolean => s.effects.some((e) => e.kind === 'reprisal');
/** Holds a crowd around the bot still. */
const isCrowdStun = (s: SkillDef): boolean => s.delivery.kind === 'self' && s.effects.some((e) => e.kind === 'stun' || e.kind === 'knockup');
const isGapCloser = (s: SkillDef): boolean => s.delivery.kind === 'dash' || s.delivery.kind === 'leap';
/** No monster can hurt the bot while it lasts. */
const isImmunity = (s: SkillDef): boolean => s.effects.some((e) => e.kind === 'status' && e.to === 'self' && STATUSES[e.status]?.monsterImmune && !STATUSES[e.status]?.form);

/** Seconds to spare a bot leaves between a blow and the edges of the guard that is to meet it. */
const GUARD_SPARE = 0.1;

/** Whether a marker would land inside a parry begun now. The last moments before it lands are too late to count on that. */
function caughtBy(ctx: Ctx, parry: SkillDef, t: Telegraph): boolean {
  const left = t.end - ctx.inst.now;
  return left > 0.3 && left < parry.windup - GUARD_SPARE;
}

/** How many seconds ahead a tank reads a boss: far enough for the move it makes next, not for its whole pattern. */
const LOOK_AHEAD = 10;

/**
 * When the next tank-buster meant for the bot will land (instance time; Infinity for none in sight): one
 * on its way, or one a boss that is on it makes within LOOK_AHEAD seconds. A companion knows what
 * follows what in a boss's pattern, as anyone does who has fought it a few times.
 */
function nextBuster(ctx: Ctx): number {
  const { inst, p } = ctx;
  let first = Infinity;
  for (const t of inst.telegraphs.values()) if (t.style === 'buster' && t.followId === p.id) first = Math.min(first, t.end);
  if (first < Infinity) return first;
  for (const m of ctx.enemies) {
    const phase = m.boss?.phases[m.phase];
    if (!m.boss || !phase || m.targetId !== p.id) continue;
    // What is left of its opening, then its pattern from the top; or on round its pattern.
    const list = m.inIntro && phase.intro ? [...phase.intro.slice(m.step), ...phase.steps] : phase.steps.map((_, i) => phase.steps[(m.step + i) % phase.steps.length]!);
    let at = Math.max(inst.now, m.nextStepAt);
    for (const step of list) {
      const uses = step.use.map((id) => m.boss!.abilities[id]!);
      at += Math.max(...uses.map((a) => a.cast));
      if (at - inst.now > LOOK_AHEAD) break;
      if (uses.some((a) => a.pattern.kind === 'tankbuster')) first = Math.min(first, at);
      at += step.gap;
    }
  }
  return first;
}

/**
 * The bot's parry, if it is ready and this is no bad moment for it: nobody needs the bot to move, and
 * no tank-buster is due soon that would land after this parry, before the next could be up.
 */
function readyParry(ctx: Ctx): SkillDef | null {
  const { inst, p } = ctx;
  if (!ctx.inCombat || p.role !== 'tank') return null;
  const parry = skillWith(p, isParry);
  if (!parry || skillBlocker(inst, p, parry) || pinnedDown(ctx, parry)) return null;
  // While nothing can hurt it anyway, its seconds are better spent swinging.
  if (ctx.immuneUntil - inst.now > 1) return null;
  const buster = nextBuster(ctx) - inst.now;
  if (buster > parry.windup - GUARD_SPARE && buster < LOOK_AHEAD) return null;
  return parry;
}

/** Whether what is left of a wave is all on the tank and about to fall. */
function waveSpent(ctx: Ctx): boolean {
  const { p } = ctx;
  let health = 0;
  for (const m of ctx.enemies) {
    if (m.kind === 'boss' || m.targetId !== p.id) return false;
    health += m.hp;
  }
  return health < SPENT;
}
/** About five seconds of the party's damage. */
const SPENT = 15000;

/**
 * A foe winding up a spell that a tank can still get to and break off: walking there, or with its
 * gap-closer first, and then its stun.
 */
function spellToBreak(ctx: Ctx): Monster | null {
  const { inst, p } = ctx;
  if (p.role !== 'tank' || !ctx.enemies.some((m) => m.cast?.ability.interruptible)) return null;
  const stun = skillWith(p, isCrowdStun);
  if (!stun || stun.delivery.kind !== 'self' || (p.cooldowns.get(stun.id) ?? 0) > inst.now + SKILL_LOCK) return null;
  const closer = skillWith(p, isGapCloser);
  const leap = closer && !skillBlocker(inst, p, closer) ? (closer.delivery.kind === 'dash' ? closer.delivery.distance : closer.delivery.kind === 'leap' ? closer.delivery.range : 0) : 0;
  let best: Monster | null = null;
  for (const m of ctx.enemies) {
    if (!m.cast?.ability.interruptible || m.stunImmune || inst.now < m.cast.start + ctx.mem.reaction) continue;
    const gap = dist(p, m) - m.radius - stun.delivery.radius;
    const travel = gap <= 0 ? 0 : gap <= leap ? SKILL_LOCK + 0.05 : gap / speedOf(p);
    if (inst.now + travel + stun.windup + GUARD_SPARE > m.cast.end || !lineOfSight(inst.map, p, m)) continue;
    if (!best || dist(p, m) < dist(p, best)) best = m;
  }
  return best;
}

/** How many of the bot's friends within `radius` what is coming for the whole party would fell, or nearly, in the next `seconds`. */
function friendsInPeril(ctx: Ctx, radius: number, seconds: number): number {
  const { inst, p } = ctx;
  const due = [...inst.telegraphs.values()].filter((t) => (t.style === 'raidwide' || t.style === 'stack' || t.style === 'spread') && !t.minor && t.end - inst.now < seconds && noticed(ctx, t));
  if (!due.length) return 0;
  return ctx.allies.filter((o) => {
    if (o === p || dist(o, p) > radius) return false;
    let hurt = 0;
    for (const t of due) {
      const m = inst.monsters.get(t.ownerId);
      if (!m || (t.style === 'spread' && t.followId !== o.id)) continue;
      const share = t.style === 'stack' ? Math.max(1, ctx.allies.filter((a) => shapeHits(t.shape, a, a.radius)).length) : 1;
      hurt += ((t.ability.potency / share) * m.power * o.defense) * takenBy(o);
    }
    return hurt > o.hp * 0.85;
  }).length;
}

// ── A Duelist's craft ──────────────────────────────────────────────────────────────────────

/** Their six seconds all out: a buff of their own that is all attack (Wyrm's Reach, Twin Tempo, Kindle). */
const goesAllOut = (s: SkillDef): boolean => s.slot === 'r' && s.effects.some((e) => e.kind === 'status' && e.to === 'self' && !!(STATUSES[e.status]?.reach || STATUSES[e.status]?.haste || STATUSES[e.status]?.flare));

/** Whether a skill leaves the foes it strikes open to this killing blow: it takes them off their feet, or gives them the hero's own mark. */
const makesOpening = (blow: SkillDef, s: SkillDef): boolean => s.effects.some((e) => e.kind === 'stun' || e.kind === 'knockup' || (e.kind === 'status' && e.to === 'hit' && blow.opening?.own.kind === 'status' && e.status === blow.opening.own.status));

/** Until when a foe is open to a killing blow, as far as anyone can tell (instance time); 0 for one that is not. */
function openUntil(ctx: Ctx, blow: SkillDef, m: Monster): number {
  const own = blow.opening!.own;
  if (own.kind === 'below' && m.hp < m.maxHp * own.hp) return Infinity;
  let until = own.kind === 'winding' && m.cast && !m.cast.ability.minor ? m.cast.end : 0;
  for (const s of m.statuses) if (STATUSES[s.id]?.stun || (own.kind === 'status' && s.id === own.status)) until = Math.max(until, s.expires);
  return until > ctx.inst.now ? until : 0;
}

/**
 * Seconds until a foe a killing blow would strike comes open to it, if the bot can see it coming: a
 * skill of its own that opens it is ready, or about to be; the tank is in the air above it; it is
 * about to wind up its next heavy blow (a boss: a companion knows what follows what); or it is about to
 * fall below the health the blow waits for. Infinity otherwise.
 */
function opensIn(ctx: Ctx, blow: SkillDef, m: Monster): number {
  const { inst, p, tank } = ctx;
  let soonest = Infinity;
  for (const id of p.hotbar) {
    const s = skillDef(id);
    if (s === blow || !s.effects.length || s.slot === 'ult' || !makesOpening(blow, s)) continue;
    // No stun holds a boss or an elite; the hero's own mark takes on anyone.
    if (m.stunImmune && !s.effects.some((e) => e.kind === 'status' && e.to === 'hit')) continue;
    if (!strikes(ctx, s, m).includes(m)) continue;
    soonest = Math.min(soonest, Math.max(SKILL_LOCK, (p.cooldowns.get(id) ?? 0) - inst.now));
  }
  const over = tank?.cast ? skillDef(tank.cast.skillId) : null;
  if (tank && over && !m.stunImmune && isCrowdStun(over) && over.delivery.kind === 'self' && dist(tank, m) - m.radius < over.delivery.radius) soonest = Math.min(soonest, tank.cast!.end - inst.now);
  const own = blow.opening!.own;
  if (own.kind === 'winding' && m.boss) soonest = Math.min(soonest, Math.max(0, m.nextStepAt - inst.now));
  if (own.kind === 'below') {
    // What the party has been taking off it, by its heat: that halves every heatHalfLife seconds.
    const rate = (inst.players.reduce((n, o) => n + heatOf(inst, m, o), 0) * Math.LN2) / AGGRO.heatHalfLife;
    if (rate > 0) soonest = Math.min(soonest, Math.max(0, m.hp - m.maxHp * own.hp) / rate);
  }
  return soonest;
}

/** How far ahead a Duelist looks for an opening, and how long they ever keep a killing blow that is ready. */
const OPENS_SOON = 2.5;
const LONGEST_HOLD = 3;

/** Whether one blow of this potency would turn a foe that is on the tank on the bot: the harder it strikes at once, the more of its aggro it draws. */
function wouldTurn(ctx: Ctx, m: Monster, potency: number): boolean {
  const { inst, p, tank } = ctx;
  if (!tank || m.targetId !== tank.id) return false;
  const damage = (potency / 100) * p.power * dealtBy(p) * takenBy(m);
  const drawn = (m.enmity.get(p.id) ?? 0) + (m.touched.has(p.id) ? 0 : AGGRO.firstContact) + damage * p.enmityMult * surgeOf(heatOf(inst, m, p) + damage);
  return drawn > (m.enmity.get(tank.id) ?? 0) * AGGRO.tankStick;
}

/** Whether this skill, landing then, would turn a foe that is on the tank on the bot. */
function landsTooHard(ctx: Ctx, skill: SkillDef, m: Monster, lands: number): boolean {
  const potency = skill.effects.reduce((n, e) => n + (e.kind === 'damage' ? e.potency : 0), 0);
  return wouldTurn(ctx, m, potency * (skill.opening && openUntil(ctx, skill, m) > lands ? skill.opening.times : 1) + flareOf(ctx.p));
}

/** Whether to keep a killing blow a moment: more of the foes it would strike are about to come open than are open now. */
function awaitsOpening(ctx: Ctx, blow: SkillDef, hits: Monster[], lands: number): boolean {
  const { inst, mem } = ctx;
  if (mem.heldSince !== undefined && inst.now - mem.heldSince > LONGEST_HOLD) return false;
  let now = 0;
  let soon = 0;
  let wait = 0;
  for (const m of hits) {
    const until = openUntil(ctx, blow, m);
    if (until > lands) now++;
    const opens = opensIn(ctx, blow, m);
    if (opens <= OPENS_SOON) {
      soon++;
      wait = Math.max(wait, opens);
    } else if (until > lands + OPENS_SOON) soon++;
  }
  // Each second it waits is a share of its cooldown lost.
  if (soon <= now || hits.length + soon < (hits.length + now) * (1 + wait / blow.cooldown)) return false;
  mem.heldSince ??= inst.now;
  return true;
}

/** Where a Duelist aims a skill: at the most foes, an open one counting for as many blows as it is worth, and through a spell to break off if there is one. */
function duelistAim(ctx: Ctx, skill: SkillDef): Vec | null {
  const { inst, p } = ctx;
  const lands = p.cast?.skillId === skill.id ? p.cast.end : inst.now + skill.windup * hasteMult(p);
  const stuns = skill.effects.some((e) => e.kind === 'stun' || e.kind === 'knockup');
  const worth = (m: Monster): number => {
    // On its way down it is not swung onto a foe it would take off the tank.
    if (p.cast && landsTooHard(ctx, skill, m, lands)) return -10;
    return (skill.opening && openUntil(ctx, skill, m) > lands ? skill.opening.times : 1) + (stuns && m.cast?.ability.interruptible && !m.stunImmune ? 10 : 0);
  };
  if (!isGapCloser(skill)) return fullestAim(ctx, skill, worth);
  // A dash or a leap leaves them where it ends: never under something about to land.
  let best: Vec | null = null;
  let bestScore = 0;
  for (const m of ctx.enemies) {
    const struck = strikes(ctx, skill, m);
    if (!struck.length) continue;
    const to = landing(ctx, skill, m);
    if (!to || danger(ctx, to) > 0) continue;
    const score = struck.reduce((n, o) => n + worth(o), 0) + (struck.includes(ctx.target!) ? 0.5 : 0);
    if (score > bestScore) {
      best = { x: m.x, y: m.y };
      bestScore = score;
    }
  }
  return best;
}

/**
 * A Duelist gets out from under what is about to land with their dash or their vault, toward `dest`:
 * if it takes them clear, and either strikes a foe on the way or there is no breath left for a roll.
 */
function dashClear(ctx: Ctx, dest: Vec): boolean {
  const { inst, p } = ctx;
  if (p.role !== 'melee' || p.cast) return false;
  for (const id of p.hotbar) {
    const skill = skillDef(id);
    if (skill.slot !== 'e' || !isGapCloser(skill) || skillBlocker(inst, p, skill)) continue;
    const to = landing(ctx, skill, dest);
    if (!to || danger(ctx, to) > 0 || bustersAt(ctx, to).length) continue;
    const buster = busterOn(ctx);
    if (buster && crowdAt(ctx, to, buster.radius, buster.end) > 0) continue;
    if (!strikes(ctx, skill, dest).length && p.stamina >= ROLL_STAMINA) continue;
    if (useSkill(inst, p, id, dest) === null) return true;
  }
  return false;
}

/**
 * What it is worth to a Duelist to go all out now: only in a fight that will last the six seconds, in
 * reach, on foes the tank has a firm hold of, and with nothing about to land on them, for none of it
 * protects them.
 */
function allOutValue(ctx: Ctx): number {
  const { inst, p, target, tank } = ctx;
  if (!target || !inBasicReach(ctx, target) || hpFrac(p) < 0.5) return 0;
  const near = ctx.enemies.filter((m) => dist(p, m) - m.radius <= 6);
  if (near.reduce((n, m) => n + m.hp, 0) < WORTH_ALL) return 0;
  // (At the start of a fight everyone is as close to pulling as anyone: the tank needs a few blows in first.)
  if (tank && (target.targetId !== tank.id || (target.enmity.get(tank.id) ?? 0) < FIRM_HOLD || onMe(ctx).length || threatOn(inst, p, target) > 0.6)) return 0;
  for (const t of inst.telegraphs.values()) {
    if (t.minor || t.style === 'ally' || !noticed(ctx, t) || t.end - inst.now > 3) continue;
    if (t.style === 'spread' || t.style === 'stack' || shapeHits(t.shape, p, p.radius + 0.4)) return 0;
  }
  return 700;
}
/** Six seconds of the party's damage. */
const WORTH_ALL = 22000;

// ── Skills ─────────────────────────────────────────────────────────────────────────────────

interface Choice {
  skill: SkillDef;
  aim: Vec;
  value: number;
  /** It would break off a foe's spell: never held back. */
  interrupts?: boolean;
}

/** What a Gleam must add to a skill's value for a bot to spend it there while a better skill may yet come ready. */
const GLEAM_WORTH = 30;
/** Seconds before a Gleam runs out from which a bot spends it on anything. */
const GLEAM_LAST = 1.2;

/** A tank's guards, heals and grabs: they answer the fight, and never wait on a combo or a Gleam. */
function answersFight(p: Player, skill: SkillDef): boolean {
  return p.role === 'tank' && skill.effects.some((e) => e.kind === 'aggro' || e.kind === 'reprisal' || e.kind === 'healPct' || (e.kind === 'status' && e.to === 'self'));
}

/**
 * Whether a bot holds a skill back for the Gleam: when its next swing is the last of the combo, or
 * for its six seconds all out the last but one. Not a killing blow whose opening would close before
 * that swing has landed, nor what makes the opening while the killing blow is there to follow it.
 */
function waitsForGleam(ctx: Ctx, skill: SkillDef): boolean {
  const { inst, p } = ctx;
  if (!skill.gleam || !p.attacking || answersFight(p, skill)) return false;
  const swings = (basicChain(p)?.hits.length ?? 0) - chainStep(inst, p);
  if (swings > (goesAllOut(skill) ? 2 : 1)) return false;
  if (skill.opening) {
    const lit = Math.max(p.basicReadyAt, inst.now) + (skill.gleam.instant ? 0 : skill.windup) + SPARE_TICK;
    const open = strikes(ctx, skill, duelistAim(ctx, skill) ?? p.aim).map((m) => openUntil(ctx, skill, m)).filter((until) => until > inst.now);
    return !open.length || open.some((until) => until > lit);
  }
  const blow = skillWith(p, (o) => !!o.opening);
  return !(blow && makesOpening(blow, skill) && cooldownReady(inst, p, blow));
}
/** A tick to spare. */
const SPARE_TICK = 0.05;

/** Whether another of the bot's Gleam skills will come off cooldown while its weapon still gleams. */
function betterGleamDue(ctx: Ctx, skill: SkillDef): boolean {
  const { inst, p } = ctx;
  return p.hotbar.some((id) => id !== skill.id && skillDef(id).gleam && (p.cooldowns.get(id) ?? 0) > inst.now && (p.cooldowns.get(id) ?? 0) < p.gleamUntil);
}

/**
 * What a skill is worth now. While the bot's weapon gleams that is with its Gleam bonus, and what
 * the bonus adds counts twice, so the Gleam goes where it does the most; a skill it would add
 * next to nothing to waits for a better one while there is time.
 */
function appraise(ctx: Ctx, skill: SkillDef): Choice | null {
  const { inst, p } = ctx;
  const plain = evaluate(ctx, skill);
  if (!skill.gleam || !isGleaming(inst, p)) return !plain?.interrupts && waitsForGleam(ctx, skill) ? null : plain;
  const lit = evaluate(ctx, gleamed(skill));
  if (!lit) return null;
  const gain = lit.value - (plain?.value ?? 0);
  if (gain < GLEAM_WORTH && !lit.interrupts && p.gleamUntil - inst.now > GLEAM_LAST && !answersFight(p, skill) && betterGleamDue(ctx, skill)) return null;
  return { skill, aim: lit.aim, value: lit.value + gain };
}

function chooseAndUseSkill(ctx: Ctx): void {
  const { inst, p } = ctx;
  let best: Choice | null = null;
  for (const id of p.hotbar) {
    const skill = skillDef(id);
    if (skill.slot === 'basic' || skill.slot === 'dodge') continue;
    if (skill.opening && !cooldownReady(inst, p, skill)) ctx.mem.heldSince = undefined;
    if (skillBlocker(inst, p, skill)) continue;
    const choice = appraise(ctx, skill);
    if (choice && choice.value >= (p.role === 'melee' ? 80 : 150) && (!best || choice.value > best.value)) best = choice;
  }
  if (best) useSkill(inst, p, best.skill.id, best.aim);
}

const hpFrac = (a: { hp: number; maxHp: number }): number => a.hp / a.maxHp;

function hurtNear(ctx: Ctx, at: Vec, radius: number, below: number): Player[] {
  return ctx.allies.filter((a) => dist(a, at) <= radius + a.radius && hpFrac(a) < below);
}

/**
 * Roughly what the monsters will take off the bot over the next `seconds` if it stands and bears it:
 * the routine blows of those on it and within reach, and any marker or cast due to land on it. What a
 * parry would catch, or an immunity spare it.
 */
function incoming(ctx: Ctx, seconds: number): number {
  const { inst, p } = ctx;
  let total = 0;
  for (const m of ctx.enemies) {
    if (m.targetId !== p.id || isStunned(m) || dist(m, p) - m.radius - p.radius > m.attackRange + 1.5) continue;
    // A monster does not swing while it casts, and a spell flung at someone gives no other warning.
    const casting = m.cast && !m.cast.ability.minor ? Math.max(0, m.cast.end - inst.now) : 0;
    const blows = Math.max(0, seconds - casting) / m.autoInterval;
    const bolt = casting > 0 && casting < seconds && m.cast?.ability.pattern.kind === 'bolt' && m.cast.targetId === p.id ? m.cast.ability.potency : 0;
    total += (m.autoPotency * blows + bolt) * m.power * inst.focusDamage * (1 - missChance(m));
  }
  for (const t of inst.telegraphs.values()) {
    const m = inst.monsters.get(t.ownerId);
    if (!m || t.minor || t.end - inst.now > seconds) continue;
    const aimed = t.ability.pattern.kind === 'cleave' && !t.ability.pattern.rear;
    if (t.style === 'buster' && t.followId === p.id) total += t.ability.potency * 0.55 * m.power * inst.focusDamage;
    else if (t.style === 'raidwide' || (t.style === 'aoe' && shapeHits(t.shape, p, p.radius))) total += t.ability.potency * m.power * (aimed ? inst.focusDamage : 1);
  }
  return total * p.defense * takenBy(p);
}

/**
 * Where to aim a blow so that it strikes the most foes (or the most `worth`), the bot's target among
 * them if it can.
 */
function fullestAim(ctx: Ctx, skill: SkillDef, worth: (m: Monster) => number = () => 1): Vec {
  const { p, target } = ctx;
  let best: Vec = p.aim;
  let bestScore = -1;
  for (const m of ctx.enemies) {
    const struck = strikes(ctx, skill, m);
    const score = struck.reduce((n, o) => n + worth(o), 0) + (target && struck.includes(target) ? 0.5 : 0);
    if (score > bestScore) {
      best = { x: m.x, y: m.y };
      bestScore = score;
    }
  }
  return best;
}

/** The foes a skill would strike if the bot used it toward `aim` now. Those in a piercing shot's line count, if they can be seen. */
function strikes(ctx: Ctx, skill: SkillDef, aim: Vec): Monster[] {
  const { inst, p } = ctx;
  const d = skill.delivery;
  if (d.kind === 'arc' || d.kind === 'thrust' || d.kind === 'self') return struckBy(inst, p, skill, aim);
  if (d.kind === 'projectile' && d.pierce) {
    const line: Shape = { kind: 'line', x: p.x, y: p.y, dir: angleTo(p, aim), length: d.range, width: d.radius * 2 + 0.6 };
    return enemiesIn(inst, line).filter((m) => lineOfSight(inst.map, p, m));
  }
  const shape = skillShape(inst, p, skill, aim);
  return shape ? enemiesIn(inst, shape) : [];
}

/** Whether a foe will still be within a blow's reach once the bot has walked on toward where it is going for as long as the blow takes to wind up. */
function keepsNear(ctx: Ctx, skill: SkillDef, m: Monster): boolean {
  const { p, mem } = ctx;
  const dest = mem.dest ?? p;
  const d = skill.delivery;
  const a = angleTo(p, dest);
  const far = Math.min(dist(p, dest), speedOf(p) * skill.windup * hasteMult(p));
  const there = { x: p.x + Math.cos(a) * far, y: p.y + Math.sin(a) * far };
  return dist(there, m) - m.radius < (d.kind === 'thrust' ? d.length * 0.9 : Infinity);
}

/**
 * Whether being rooted for a skill's wind-up would do harm: someone needs the bot to move (a stack to
 * join, a spread to take away), something lands on it just as it can walk again, or the foe is about to
 * charge off, or throw it aside, before the blow falls.
 */
function pinnedDown(ctx: Ctx, skill: SkillDef): boolean {
  const { inst, p } = ctx;
  const free = inst.now + skill.windup;
  for (const t of inst.telegraphs.values()) {
    if ((t.style === 'spread' || t.style === 'stack') && t.end < free + 1.2) return true;
    if (t.style === 'aoe' && cares(ctx, t) && t.end > free - GUARD_SPARE && t.end < free + 0.9 && shapeHits(t.shape, p, p.radius)) return true;
    const kind = t.ability.pattern.kind;
    if ((kind === 'charge' || kind === 'knockback') && t.end < free) return true;
  }
  return false;
}

/** What a tank stands to lose, as a share of the health it has left, at which it is in real danger. */
const DEATHS_DOOR = 0.4;

/**
 * What it is worth to a tank to be beyond the monsters' reach for a while. It is kept for real danger:
 * a tank-buster nothing else can meet, a crowd that is getting the better of it, a blow that would fell
 * its friends if its shield covers them; not for the first moments of a fight.
 */
function immunityValue(ctx: Ctx, seconds: number, aura?: { radius: number }): number {
  const { inst, p } = ctx;
  let value = 0;
  const due = incoming(ctx, seconds) / p.hp;
  const hp = hpFrac(p);
  const buster = busterOn(ctx);
  // Late in the wind-up, so that most of the immunity is still to come when it has landed.
  if (buster && noticedBuster(ctx) && buster.end - inst.now < 1.5 && !ctx.parry) value += due > DEATHS_DOOR * 0.6 ? 1500 : 0;
  else if (!buster && due > DEATHS_DOOR && hp < 0.6) value += 1200;
  if (hp < 0.35 && due > 0.2) value += 1500;
  if (aura) value += 900 * friendsInPeril(ctx, aura.radius, 1.5);
  return value;
}

/** Whether the bot has a parry or an immunity it could use now. */
function betterGuard(ctx: Ctx): boolean {
  const { inst, p } = ctx;
  return !!ctx.parry || p.hotbar.some((id) => isImmunity(skillDef(id)) && !skillBlocker(inst, p, skillDef(id)));
}

/** Whether the bot has seen the tank-buster that is on it. */
function noticedBuster(ctx: Ctx): boolean {
  return [...ctx.inst.telegraphs.values()].some((t) => t.style === 'buster' && t.followId === ctx.p.id && noticed(ctx, t));
}

/** How much of what these foes aim at the party in the next `seconds` blinding them would send wide, over the bot's health. */
function sentWide(ctx: Ctx, hits: Monster[], seconds: number, chance: (m: Monster) => number): number {
  const { inst, p } = ctx;
  let total = 0;
  for (const m of hits) {
    if (isStunned(m) || m.targetId == null) continue;
    total += m.autoPotency * (seconds / m.autoInterval) * m.power * inst.focusDamage * chance(m);
    for (const t of inst.telegraphs.values()) if (t.ownerId === m.id && !t.minor && t.style === 'buster' && t.end - inst.now < seconds) total += t.ability.potency * 0.55 * m.power * inst.focusDamage * chance(m);
  }
  return (total * p.defense) / p.maxHp;
}

function evaluate(ctx: Ctx, skill: SkillDef): Choice | null {
  const { inst, p, target } = ctx;
  if (skill.commit ? pinnedDown(ctx, skill) : skill.windup > 0 && ctx.moving && !skill.walk) return null;
  const d = skill.delivery;
  const kinds = new Set(skill.effects.map((e) => e.kind));

  // Raising the fallen comes first.
  if (kinds.has('raise')) {
    const fallen = ctx.dead.filter((o) => dist(o, p) <= (d.kind === 'ground' ? d.range : 0) + 2);
    if (!fallen[0]) return null;
    return { skill, aim: { x: fallen[0].x, y: fallen[0].y }, value: 3000 };
  }

  let aim: Vec = target ? { x: target.x, y: target.y } : { x: p.x + Math.cos(p.facing), y: p.y + Math.sin(p.facing) };
  let value = 0;
  let interrupts = false;
  /** It would turn a foe the tank holds on the bot. */
  let turns = false;
  // A tank goes in where it takes hold of the most foes, unless there is a spell to break off. With one
  // loose and still out of reach, it keeps the skill for the next few steps rather than leap off elsewhere.
  if (p.role === 'tank' && target && !ctx.spell && isGapCloser(skill)) {
    aim = fullestAim(ctx, skill, (m) => (isLoose(ctx, m) ? 3 : firmlyHeld(m, p) ? 1 : 2));
    const shape = skillShape(inst, p, skill, aim);
    if (isLoose(ctx, target) && shape && !enemiesIn(inst, shape).some((m) => isLoose(ctx, m))) return null;
  }

  if (p.role === 'melee' && target && d.kind !== 'none') {
    const at = duelistAim(ctx, skill);
    if (!at) return null;
    aim = at;
  }

  // A dash or leap with a tank-buster on us takes the buster along: never onto the others. A tank
  // gliding through a boss would land it among the Duelists behind, so it goes the nearest way that
  // keeps them clear, or not at all.
  if (d.kind === 'dash' || d.kind === 'leap') {
    const buster = busterOn(ctx);
    if (buster) {
      const to = landing(ctx, skill, aim);
      if (to && crowdAt(ctx, to, buster.radius, buster.end) > 0) {
        const reach = d.kind === 'dash' ? d.distance : d.range;
        const a = clearHeading(ctx, reach, buster.radius, buster.end, aim);
        aim = { x: p.x + Math.cos(a) * reach, y: p.y + Math.sin(a) * reach };
        const there = landing(ctx, skill, aim);
        if (!there || crowdAt(ctx, there, buster.radius, buster.end) > 0) return null;
      }
    }
    // Nor does anyone dash or leap into a buster that is on someone else.
    const to = landing(ctx, skill, aim);
    if (to && bustersAt(ctx, to).length) return null;
  }

  // Area heals aim at whoever needs it most.
  const areaHeal = skill.effects.some((e) => (e.kind === 'heal' || (e.kind === 'status' && STATUSES[e.status]?.hot)) && 'to' in e && e.to === 'area');
  if (areaHeal && d.kind === 'ground') {
    const hurt = [...ctx.allies].filter((a) => dist(a, p) <= d.range + 1).sort((a, b) => hpFrac(a) - hpFrac(b));
    const worst = hurt[0];
    if (!worst || hpFrac(worst) > 0.8) return null;
    aim = { x: worst.x, y: worst.y };
    const covered = hurtNear(ctx, aim, d.radius, 0.85).length;
    const isHot = skill.effects.some((e) => e.kind === 'status');
    if (isHot && covered < 2 && hpFrac(worst) > 0.5) return null;
    value += 700 + covered * 300 + (0.8 - hpFrac(worst)) * 1500;
  } else if (areaHeal && d.kind === 'self') {
    const covered = hurtNear(ctx, p, d.radius, 0.75).length;
    if (covered) value += 300 + covered * 250;
  }

  if (!ctx.inCombat && value === 0) return null;
  // The last of a wave falls without them: a tank keeps its grabs for the next.
  if (p.role === 'tank' && (isGapCloser(skill) || isCrowdStun(skill)) && !ctx.spell && waveSpent(ctx)) return null;

  // Damage and crowd control on enemies.
  const dmgPotency = skill.effects.reduce((s, e) => s + (e.kind === 'damage' ? e.potency : 0), 0);
  let hits: Monster[] = [];
  /** All that stand where a Duelist would strike, whether or not the bot is about to walk out of reach of them. */
  let lane: Monster[] = [];
  if (p.role === 'melee' && d.kind !== 'none') {
    hits = lane = target ? strikes(ctx, skill, aim) : [];
    if (skill.walk && skill.windup > 0 && ctx.moving) hits = hits.filter((m) => keepsNear(ctx, skill, m));
  }
  else if (target && d.kind !== 'none' && !(areaHeal && d.kind === 'ground')) {
    if (d.kind === 'projectile') {
      const gap = dist(p, target) - target.radius;
      if (gap <= d.range * 0.9 && lineOfSight(inst.map, p, target)) {
        hits = [target];
        if (d.explode) hits = ctx.enemies.filter((m) => dist(m, target) <= d.explode! + m.radius);
        else if (d.pierce) {
          const line: Shape = { kind: 'line', x: p.x, y: p.y, dir: angleTo(p, target), length: d.range, width: d.radius * 2 + 0.6 };
          hits = enemiesIn(inst, line);
        }
        if ((d.count ?? 1) > 1) value += dmgPotency * Math.min(d.count ?? 1, 3) * 0.6;
      }
    } else {
      const shape = skillShape(inst, p, skill, aim);
      if (shape) hits = enemiesIn(inst, shape);
      if (d.kind === 'self' && d.sight) hits = hits.filter((m) => lineOfSight(inst.map, p, m));
    }
  }
  if (dmgPotency > 0) {
    if (hits.length === 0 && value === 0) return null;
    value += dmgPotency * hits.length * (d.kind === 'ground' ? d.repeat ?? 1 : 1);
    if (skill.opening) {
      const lands = inst.now + skill.windup * hasteMult(p);
      if (awaitsOpening(ctx, skill, hits, lands)) return null;
      value += dmgPotency * (skill.opening.times - 1) * hits.filter((m) => openUntil(ctx, skill, m) > lands).length;
    }
    value += flareOf(p) * hits.length;
    // What lays foes open is worth the blow that follows it, if that is there to follow.
    const blow = p.role === 'melee' ? skillWith(p, (o) => !!o.opening) : undefined;
    if (blow && blow !== skill && cooldownReady(inst, p, blow) && makesOpening(blow, skill)) {
      const marks = skill.effects.some((e) => e.kind === 'status' && e.to === 'hit' && blow.opening!.own.kind === 'status' && e.status === blow.opening!.own.status);
      const more = blow.effects.reduce((n, e) => n + (e.kind === 'damage' ? e.potency : 0), 0) * (blow.opening!.times - 1);
      value += more * hits.filter((m) => (marks || !m.stunImmune) && !openUntil(ctx, blow, m)).length;
    }
    // The first of two is worth both, and the second costs nothing.
    if (skill.again) value += secondUse(inst, p, skill) ? 100 : dmgPotency * hits.length;
    // Damage dealers ease off a monster they are about to pull off the tank.
    if (p.role !== 'tank' && ctx.tank && hits.some((m) => threatOn(inst, p, m) > (committedTo(ctx.tank!) ? 0.55 : 0.8))) value *= 0.15;
    // A Duelist's killing blow can do it all at once, from far below that.
    if (p.role === 'melee') {
      const lands = inst.now + skill.windup * hasteMult(p);
      turns = lane.some((m) => landsTooHard(ctx, skill, m, lands));
    }
    // A tank's great blows take hold of what is loose.
    if (p.role === 'tank' && (skill.aggro ?? 1) >= 2) value += hits.filter((m) => isLoose(ctx, m)).length * 200;
    // But rooted for a wind-up it cannot fetch the others: what turns them at once comes first.
    if (p.role === 'tank' && skill.commit) {
      const loose = ctx.enemies.filter((m) => isLoose(ctx, m));
      if (loose.length) value -= 500 + loose.filter((m) => !hits.includes(m)).length * 400;
    }
  }
  // Blood for power: only when healthy, in a real fight, with a healer standing close enough to help.
  if (skill.hpCost) {
    const healerUp = ctx.allies.some((o) => o !== p && !o.dead && WEAPONS[o.weapon]?.healer && dist(o, p) <= 22 && lineOfSight(inst.map, o, p));
    if (hpFrac(p) < 0.85 || !healerUp || !(ctx.enemies.some((m) => m.kind === 'boss') || hits.length >= 3)) return null;
  }
  for (const e of skill.effects) {
    switch (e.kind) {
      case 'stun':
      case 'knockup':
      case 'stagger': {
        for (const m of hits) {
          if (m.kind === 'boss' && !getStatus(m, 'staggered')) value += (e.kind === 'stagger' ? e.amount : e.duration * 15) * 3;
          else if (m.kind !== 'boss' && !m.stunImmune && e.kind !== 'stagger') value += 40;
        }
        if (e.kind === 'stagger') break;
        // A tank's stuns take in a crowd, and a Duelist's, so they look for a spell anywhere in it; a
        // tank for the heavy blows its stun would stop as well.
        for (const m of p.role === 'tank' || p.role === 'melee' ? hits : hits.slice(0, 1)) {
          const cast = m.cast;
          if (!cast || cast.end - inst.now <= skill.windup) continue;
          if (cast.ability.interruptible) {
            value += 1500;
            interrupts = true;
            break;
          }
          if (p.role === 'tank' && m.kind !== 'boss' && !m.stunImmune && !cast.ability.minor) value += 250;
        }
        break;
      }
      case 'taunt':
      case 'aggro':
        if (p.role === 'tank') {
          // A monster on a hero no monster can hurt (the Firebeast) is no threat yet: the taunt
          // is saved for the moment before the form ends, not spent turning it early.
          const loose = hits.filter((m) => m.engaged && m.targetId !== p.id && !heldByForm(inst, m));
          if (loose.length) value += 600 + loose.length * 300;
          else if (e.kind === 'taunt' && hits.some((m) => heldByForm(inst, m))) return null;
          // Keep a margin over the party on what is already ours.
          else if (e.kind === 'aggro' && hits.some((m) => m.engaged && threatMargin(m, p) < 1.6)) value += 250;
        }
        break;
      case 'reprisal': {
        // What the parry would catch, thrown back at everything in the sweep; and catching it, when
        // it is a heavy blow or the tank is hurt.
        if (!ctx.parry) return null;
        const caught = incoming(ctx, skill.windup);
        const heavy = [...inst.telegraphs.values()].some((t) => !t.minor && caughtBy(ctx, skill, t) && (t.style === 'buster' ? t.followId === p.id : t.style === 'aoe' && noticed(ctx, t) && shapeHits(t.shape, p, p.radius)));
        // Rooted, it cannot fetch what gets loose: so not before every foe is firmly its own, unless
        // something heavy is coming.
        if (caught <= 0 || (!heavy && ctx.enemies.some((m) => !firmlyHeld(m, p) && !heldByForm(inst, m)))) return null;
        const kept = caught * 0.9;
        value += ((kept * e.pct) / (p.power / 100)) * hits.length;
        // Three seconds without a swing, and the place in the combo lost.
        value -= 500 + chainStep(inst, p) * 60;
        // What it spares the tank matters the more the less health is left.
        value += (kept / p.hp) * 2500 + (heavy ? 800 : 0);
        break;
      }
      case 'shed':
        // Worth most to a hero a monster has turned on, or is about to.
        if (hits.some((m) => m.targetId === p.id || threatOn(inst, p, m) > 0.7)) value = Math.max(value, 200) + 700;
        break;
      case 'combo':
        // A swing saved on the way to the next Gleam for every hit it skips.
        value += Math.max(0, e.at - chainStep(inst, p)) * 100;
        break;
      case 'pull':
        for (const m of hits) if (m.kind !== 'boss' && !m.stunImmune && dist(m, p) - m.radius > 2.5) value += 60;
        break;
      case 'drain':
        value += hpFrac(p) < 0.8 ? 500 * (e.pct / 0.6) : 0;
        break;
      case 'healPct':
        if (e.to === 'self') value += hpFrac(p) < (p.role === 'tank' ? 0.6 : 0.4) ? 1200 : 0;
        else if (hurtNear(ctx, p, PARTY_EFFECT_RADIUS, 0.6).length >= 2) value += 800;
        break;
      case 'status': {
        const def = STATUSES[e.status];
        // Foes that strike wide: worth what they would have landed, so early on a pack or a boss that hits hard.
        if (def?.miss && e.to === 'hit') value += Math.min(2500, sentWide(ctx, hits, e.duration, (m) => (m.kind === 'boss' ? (def.missBoss ?? def.miss!) : def.miss!)) * 6500);
        // Foes that hit more softly: best just before a heavy blow.
        if (def && e.to === 'hit' && (def.dmgDealt ?? 0) < 0 && hits.length) value += ctx.raidwideSoon || ctx.busterOnMe ? 600 : hits.length * 60 + (hits.some((m) => m.kind === 'boss') ? 150 : 0);
        // A Duelist's own fire, on foes it is not on yet: what it burns off them (its potency is every 3s).
        if (def?.dot && e.to === 'hit' && p.role === 'melee') value += ((e.potency ?? 0) * e.duration * hits.filter((m) => !getStatus(m, e.status)).length) / 3;
        if (!def || e.to === 'hit' || e.to === 'area') break;
        // The Warden's fire on the others' blows comes on top of going all out: no reason to by itself.
        if (e.to === 'allies') {
          value += def.ignite && value > 0 ? ctx.allies.filter((o) => o !== p && dist(o, p) <= PARTY_EFFECT_RADIUS).length * 50 : 0;
          break;
        }
        if (getStatus(p, e.status)) break;
        if (e.to === 'self' && goesAllOut(skill)) {
          // The longer it lasts the better.
          value += (allOutValue(ctx) * e.duration) / 6;
          break;
        }
        if (e.to === 'party') {
          if ((def.haste ?? 0) > 0) value += 300;
          else if (ctx.raidwideSoon || hurtNear(ctx, p, PARTY_EFFECT_RADIUS, 0.6).length >= 2) value += 1500;
          // A tank rallies for itself too: a buster is coming with nothing better to meet it with, or a
          // crowd is getting the better of it.
          else if (p.role === 'tank' && inst.now >= ctx.immuneUntil && !betterGuard(ctx) && (noticedBuster(ctx) || (hpFrac(p) < 0.6 && incoming(ctx, 5) > p.hp * DEATHS_DOOR))) value += 1000;
        } else if (def.monsterImmune && !def.form) value += immunityValue(ctx, e.duration, def.aura);
        // What its Gleam adds is no reason to use it.
        else if (isImmunity(skill)) value += value > 0 ? 300 : 0;
        else if ((def.dmgDealt ?? 0) > 0 && ctx.inCombat && (ctx.enemies.some((m) => m.kind === 'boss') || ctx.enemies.length >= 3)) value += 600;
        else if (((def.haste ?? 0) > 0 || def.ignite) && ctx.inCombat && target && inBasicReach(ctx, target)) value += 500;
        else if (def.form) value += formValue(ctx);
        break;
      }
      case 'ready': {
        const other = skillDef(e.skill);
        const left = (p.cooldowns.get(e.skill) ?? 0) - inst.now;
        if (left > 0 && value > 0) value += (other.effects.reduce((n, o) => n + (o.kind === 'damage' ? o.potency : 0), 0) * left) / other.cooldown;
        break;
      }
      case 'barrier':
        if (e.to === 'self' && (ctx.busterOnMe || ctx.raidwideSoon || hpFrac(p) < 0.5)) value += 500;
        if (e.to !== 'self' && (ctx.raidwideSoon || hurtNear(ctx, p, d.kind === 'self' ? d.radius : PARTY_EFFECT_RADIUS, 0.75).length >= 2)) value += 700;
        break;
      case 'mp':
        if (p.maxMp > 0 && p.mp / p.maxMp < 0.4) value += 900;
        break;
      case 'move':
        // Blinks and vaults are for players to aim; a tumble keeps its damage value.
        if (dmgPotency === 0) return null;
        break;
      default:
        break;
    }
  }
  if (turns && !interrupts) return null;
  // Gap closers: worth more when the target is far away.
  if ((d.kind === 'dash' || d.kind === 'leap') && target) {
    const gap = dist(p, target) - target.radius;
    if (p.role !== 'tank' && ctx.ranged) return null;
    if (gap > 5) value += 250;
    // On the way to break off a spell.
    const stun = ctx.spell === target ? skillWith(p, isCrowdStun) : null;
    if (stun?.delivery.kind === 'self' && gap > stun.delivery.radius) value += 1200;
    // Do not charge past a boss into its frontal attacks.
    if (target.kind === 'boss' && Math.abs(angleDiff(angleTo(target, p), target.facing)) < 0.8 && p.role !== 'tank') value *= 0.5;
  }
  if (skill.mp > 0 && p.maxMp > 0 && !ctx.healer && p.mp - skill.mp < 1500) value *= 0.5;
  if (ctx.healer && dmgPotency > 0 && !areaHeal && p.mp - skill.mp < 2500) value *= 0.3;
  return { skill, aim, value, interrupts };
}

/**
 * Whether to take a form (the Firebeast) now: when a fight worth it is on within reach of its
 * claws, a boss or a pack with plenty of health left. A stray monster or the last of a pack is not
 * worth a long cooldown.
 */
function formValue(ctx: Ctx): number {
  const { p, target } = ctx;
  if (!ctx.inCombat || !target || dist(p, target) - target.radius > 4) return 0;
  const near = ctx.enemies.filter((m) => dist(p, m) - m.radius <= 6);
  const health = near.reduce((sum, m) => sum + m.hp, 0);
  const boss = near.some((m) => m.kind === 'boss');
  return boss || (near.length >= 2 && health >= 12000) ? 2500 : 0;
}

/** How far ahead of the next hero the tank is on a monster's aggro table (Infinity if alone). */
function threatMargin(m: Monster, tank: Player): number {
  const mine = m.enmity.get(tank.id) ?? 0;
  let next = 0;
  for (const [id, v] of m.enmity) if (id !== tank.id) next = Math.max(next, v);
  return next > 0 ? mine / next : Infinity;
}

/** Whether a monster is on someone the tank should take it from (the Firebeast keeps its own). */
function isLoose(ctx: Ctx, m: Monster): boolean {
  return m.targetId != null && m.targetId !== ctx.p.id && !heldByForm(ctx.inst, m);
}

/** Whether a monster will stay on the tank through a few seconds of the party's blows without another from it. */
function firmlyHeld(m: Monster, tank: Player): boolean {
  return m.targetId === tank.id && (m.enmity.get(tank.id) ?? 0) > FIRM_HOLD && threatMargin(m, tank) > 2;
}
const FIRM_HOLD = 8000;


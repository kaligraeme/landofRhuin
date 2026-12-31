/**
 * Action combat: statuses, damage and healing, and aimed skills. Every skill fires toward the
 * user's aim point as an arc, thrust, area around the user, ground circle, projectile, dash or
 * leap, and applies its effects to whatever it strikes.
 */
import { CHAIN_RESET, COMBO_HOLD, CRIT_CHANCE, CRIT_MULT, GLEAM_GRACE, GLEAM_WINDOW, PARTY_EFFECT_RADIUS, ROLL_STAMINA, ROLL_TIME, SKILL_LOCK, ROLL_DISTANCE } from '../../shared/constants.js';
import { FORMS, gleamed, isOpen, lengthened, skillDef, WEAPONS, type BasicAttack, type Delivery, type Effect, type FormDef, type SkillDef } from '../../shared/content/classes.js';
import { STATUSES, statusDef } from '../../shared/content/statuses.js';
import { angleDiff, angleTo, dist, shapeHits, type Shape, type Vec } from '../../shared/geometry.js';
import { circleFree, lineOfSight, moveCircle, nearestFree } from '../../shared/map.js';
import { addAggro, damageAggro, healAggro, shedAggro, taunt } from './aggro.js';
import type { Instance } from './instance.js';
import type { Actor, Monster, Player, StatusInst } from './types.js';

// ── Statuses ───────────────────────────────────────────────────────────────────────────────

export function getStatus(a: Actor, id: string): StatusInst | undefined {
  return a.statuses.find((s) => s.id === id);
}

/** Sum of a numeric status property across all statuses (times stacks). */
export function statSum(a: Actor, key: 'dmgDealt' | 'dmgTaken' | 'speed' | 'haste' | 'lifesteal'): number {
  let total = 0;
  for (const s of a.statuses) {
    const v = STATUSES[s.id]?.[key];
    if (typeof v === 'number') total += v * s.stacks;
  }
  return total;
}

export function isStunned(a: Actor): boolean {
  return a.statuses.some((s) => STATUSES[s.id]?.stun);
}

export function isInvulnerable(a: Actor): boolean {
  return a.statuses.some((s) => STATUSES[s.id]?.invulnerable);
}

/** The form the actor has taken (the Firebeast), if any. */
export function formOf(a: Actor): FormDef | null {
  for (const s of a.statuses) if (STATUSES[s.id]?.form) return FORMS[s.id] ?? null;
  return null;
}

/** Takes no damage from monsters right now (the Firebeast, Deathless, Shield's Up!). */
export function isMonsterImmune(a: Actor): boolean {
  return a.statuses.some((s) => STATUSES[s.id]?.monsterImmune);
}

/** How many tiles further the actor's swings and thrusts reach right now (Wyrm's Reach). */
export function extraReach(a: Actor): number {
  return a.statuses.reduce((n, s) => Math.max(n, STATUSES[s.id]?.reach ?? 0), 0);
}

/** Whether a foe is open to a killing blow right now (see isOpen in classes.ts). */
export function openTo(skill: SkillDef, m: Monster): boolean {
  return !!skill.opening && isOpen(skill.opening, { statuses: m.statuses.map((s) => s.id), hp: m.hp / m.maxHp, winding: !!m.cast && !m.cast.ability.minor });
}

/** What the actor's parry has kept off them so far, or null while they are not parrying. */
export function absorbedBy(a: Actor): number | null {
  const parry = a.statuses.find((s) => STATUSES[s.id]?.absorb);
  return parry ? parry.value : null;
}

/** The chance that a blow or shot this monster aims at a hero misses: 0 unless it is blinded. */
export function missChance(m: Monster): number {
  let chance = 0;
  for (const s of m.statuses) {
    const def = STATUSES[s.id];
    if (def?.miss) chance = Math.max(chance, m.kind === 'boss' ? (def.missBoss ?? def.miss) : def.miss);
  }
  return chance;
}

/**
 * Whether a blow or shot aimed with this chance to miss goes wide of a hero it would have struck,
 * and if so tells everyone. Each hero a sweep covers has their own luck. A hero nothing can touch
 * anyway (rolling, immune) is left to say so.
 */
export function goesWide(inst: Instance, chance: number, target: Actor): boolean {
  if (chance <= 0 || isInvulnerable(target) || isMonsterImmune(target) || !inst.rng.chance(chance)) return false;
  inst.emit({ e: 'fx', k: 'miss', t: target.id });
  return true;
}

/**
 * A form's blows, and those of a weapon that hurries (Twin Tempo), land on the very tick they are due.
 * The clock adds up in twentieths of a second, which floating point cannot hold exactly, so a blow due
 * "now" could otherwise slip a tick; the Firebeast's ten claws in five seconds are counted on it.
 */
const ON_TIME = 1e-6;

/**
 * A form begins: clients hear of it, and a hero's combo starts over on the form's first blow,
 * which waits while the form takes shape.
 */
function formStarted(inst: Instance, a: Actor, id: string): void {
  inst.emit({ e: 'status', i: a.id, id, gain: true });
  if (a.team !== 'party') return;
  const p = a as Player;
  p.chain = 0;
  p.chainResetAt = 0;
  p.gleamUntil = -1;
  p.basicReadyAt = Math.max(p.basicReadyAt, inst.now + (FORMS[id]?.emerge ?? 0) - ON_TIME);
}

/** A form ends (it ran out, or its bearer fell): clients hear of it, and the combo starts over. */
export function formEnded(inst: Instance, a: Actor, id: string): void {
  inst.emit({ e: 'status', i: a.id, id, gain: false });
  if (a.team !== 'party') return;
  const p = a as Player;
  p.chain = 0;
  p.chainResetAt = 0;
  p.gleamUntil = -1;
}

/** Drops every status at once (a fall, a raise, a wipe), ending any form, any Gleam, any second use still to come and any wind-up's guard. */
export function clearStatuses(inst: Instance, a: Actor): void {
  const forms = a.statuses.filter((s) => STATUSES[s.id]?.form);
  a.statuses = [];
  if (a.team === 'party') {
    (a as Player).gleamUntil = -1;
    (a as Player).again.clear();
  }
  for (const s of forms) formEnded(inst, a, s.id);
}

export function applyStatus(inst: Instance, target: Actor, id: string, duration: number, sourceId: number, potency = 0, value = 0): void {
  if (target.dead) return;
  const def = statusDef(id);
  const existing = target.statuses.find((s) => s.id === id && (def.dot ? s.sourceId === sourceId : true));
  if (existing) {
    existing.expires = Math.max(existing.expires, inst.now + duration);
    existing.stacks = Math.min(def.maxStacks ?? 1, existing.stacks + (def.maxStacks ? 1 : 0));
    existing.potency = Math.max(existing.potency, potency);
    if (def.barrier) existing.value = Math.max(existing.value, value);
    existing.sourceId = sourceId;
    return;
  }
  target.statuses.push({ id, sourceId, expires: inst.now + duration, stacks: 1, potency, value });
  if (def.form) formStarted(inst, target, id);
}

export function removeStatus(target: Actor, id: string): void {
  target.statuses = target.statuses.filter((s) => s.id !== id);
}

/**
 * Every hero around the bearer of an aura (Shield's Up!) has its status for as long as they stay
 * close: it is renewed every tick, and gone AURA_LINGER seconds after they step out or it ends. Two
 * bearers' auras are one and the same status, so they do not add up.
 */
export function spreadAuras(inst: Instance): void {
  for (const p of inst.players) {
    for (const s of p.statuses) {
      const aura = STATUSES[s.id]?.aura;
      if (!aura || p.dead) continue;
      for (const o of inst.players) if (o !== p && !o.dead && dist(o, p) <= aura.radius) applyStatus(inst, o, aura.status, AURA_LINGER, p.id);
    }
  }
}
const AURA_LINGER = 0.2;

/** How much of their usual damage an actor deals (1 is all of it): what adds up, then what multiplies. */
export function dealtBy(a: Actor): number {
  return a.statuses.reduce((n, s) => n * (STATUSES[s.id]?.timesDealt ?? 1), Math.max(0.1, 1 + statSum(a, 'dmgDealt')));
}

/** How much of the usual damage an actor takes (1 is all of it), before their armour. */
export function takenBy(a: Actor): number {
  return a.statuses.reduce((n, s) => n * (STATUSES[s.id]?.timesTaken ?? 1), Math.max(0.1, 1 + statSum(a, 'dmgTaken')));
}

export function speedOf(a: Actor): number {
  return a.speed * Math.max(0.3, 1 + statSum(a, 'speed'));
}

export function hasteMult(a: Actor): number {
  return Math.max(0.5, 1 - statSum(a, 'haste'));
}

// ── Damage and healing ─────────────────────────────────────────────────────────────────────

const variance = (inst: Instance): number => 0.95 + inst.rng.next() * 0.1;

/**
 * Outgoing damage before the target's mitigation. `focused` marks a monster's blow aimed at
 * whoever holds its aggro, which hits much harder than its area mechanics.
 */
export function outgoingDamage(inst: Instance, src: Actor, potency: number, canCrit: boolean, focused = false): { amount: number; crit: boolean } {
  const scale = src.team === 'party' ? src.power / 100 : src.power * (focused ? inst.focusDamage : 1);
  let amount = potency * scale * dealtBy(src) * variance(inst);
  const crit = canCrit && inst.rng.chance(CRIT_CHANCE);
  if (crit) amount *= CRIT_MULT;
  return { amount, crit };
}

export interface DamageOpts {
  crit?: boolean;
  name?: string;
  /** Hit by an avoidable mechanic: adds a Vulnerability Up stack. */
  avoidable?: boolean;
  /** Damage over time ticks skip some effects. */
  tick?: boolean;
  /** Multiplier on the aggro this damage builds (the skill's). */
  aggro?: number;
  /** A killing blow that found its foe open. */
  open?: boolean;
}

/**
 * Deals damage to an actor and returns what it came to. What stands in its way, in order: a hero no
 * monster can hurt (the Firebeast, Deathless, Shield's Up!) or whom nothing can touch (a roll, a
 * leap) takes nothing; then what the target takes more or less of; then a parry keeps its share off
 * and remembers it; then barriers absorb from what is left.
 *
 * A parry still catches the blows on a hero no monster can hurt, so Deathless does not leave its
 * slash with nothing to give back; but not those that never touch them.
 */
export function applyDamage(inst: Instance, src: Actor | null, target: Actor, raw: number, opts: DamageOpts = {}): number {
  if (target.dead) return 0;
  // Blows, shots, ground mechanics and damage over time (a tick whose monster has since died has no
  // source, and only monsters hurt heroes).
  const immune = target.team === 'party' && (!src || src.team === 'enemy') && isMonsterImmune(target);
  const untouchable = isInvulnerable(target) && !opts.tick;
  const parry = untouchable ? undefined : target.statuses.find((s) => STATUSES[s.id]?.absorb);
  if (immune && !parry) {
    inst.emit({ e: 'fx', k: 'immune', t: target.id });
    return 0;
  }
  if (untouchable) {
    inst.emit({ e: 'fx', k: 'evade', t: target.id });
    return 0;
  }
  let amount = raw * takenBy(target);
  if (target.team === 'party') amount *= (target as Player).defense;
  amount = Math.max(1, Math.round(amount));
  let absorbed = 0;
  if (parry) {
    const kept = Math.round(amount * (STATUSES[parry.id]?.absorb ?? 0));
    parry.value += kept;
    absorbed = immune ? amount : kept;
  }
  // Barriers absorb next.
  for (const s of target.statuses) {
    if (absorbed >= amount) break;
    if (!STATUSES[s.id]?.barrier || s.value <= 0) continue;
    const take = Math.min(s.value, amount - absorbed);
    s.value -= take;
    absorbed += take;
  }
  target.statuses = target.statuses.filter((s) => !(STATUSES[s.id]?.barrier && s.value <= 0));
  const dealt = amount - absorbed;
  target.hp -= dealt;
  inst.emit({ e: 'dmg', s: src?.id ?? 0, t: target.id, v: amount, ...(opts.crit ? { c: 1 as const } : {}), ...(opts.name ? { n: opts.name } : {}), ...(absorbed ? { ab: absorbed } : {}), ...(opts.open ? { o: 1 as const } : {}) });

  if (target.team === 'party') {
    (target as Player).lastHitAt = inst.now;
    // A parried blow finds no opening.
    if (opts.avoidable && !parry) applyStatus(inst, target, 'vuln', 10, src?.id ?? 0);
  }
  if (src && src.team === 'party' && target.team === 'enemy') {
    const p = src as Player;
    p.stats.damage += amount;
    const m = target as Monster;
    damageAggro(inst, m, p, amount, opts.aggro ?? 1);
    inst.engage(m);
    const steal = statSum(p, 'lifesteal');
    if (steal > 0 && !opts.tick) applyHeal(inst, p, p, amount * steal, false, undefined, true);
  }
  if (target.hp <= 0) inst.kill(target, src);
  return amount;
}

export function applyHeal(inst: Instance, src: Player, target: Actor, raw: number, crit: boolean, name?: string, quiet = false): number {
  if (target.dead) return 0;
  const amount = Math.round(raw);
  const effective = Math.min(amount, target.maxHp - target.hp);
  target.hp += effective;
  src.stats.healing += effective;
  if (!quiet || effective > 0) inst.emit({ e: 'heal', s: src.id, t: target.id, v: amount, ...(crit ? { c: 1 as const } : {}), ...(name ? { n: name } : {}) });
  // Healing draws the attention of every enemy fighting nearby.
  healAggro(inst, src, effective);
  return effective;
}

export function healAmount(inst: Instance, src: Player, potency: number): { amount: number; crit: boolean } {
  const crit = inst.rng.chance(CRIT_CHANCE);
  return { amount: ((potency * src.healPower) / 100) * variance(inst) * (crit ? CRIT_MULT : 1), crit };
}

/** Fills a boss's stagger meter. A full meter staggers it: stunned and vulnerable for 4s. */
export function addStagger(inst: Instance, m: Monster, amount: number): void {
  if (m.staggerMax <= 0 || m.dead || getStatus(m, 'staggered')) return;
  m.stagger += amount;
  if (m.stagger < m.staggerMax) return;
  m.stagger = 0;
  applyStatus(inst, m, 'staggered', 4, 0);
  inst.cancelCasts(m);
  m.nextStepAt = Math.max(m.nextStepAt, inst.now + 4.5);
  inst.emit({ e: 'fx', k: 'stagger', t: m.id });
  inst.emit({ e: 'banner', text: `${m.name} is staggered!`, sub: 'Strike now', style: 'wave' });
  inst.log(`${m.name} is staggered and takes 25% more damage!`, 'good');
}

// ── Aiming ─────────────────────────────────────────────────────────────────────────────────

/** Pulls an aimed point in to `range` and back to where the user can see and stand. */
export function clampAim(inst: Instance, p: Vec, aim: Vec, range: number, radius = 0.45): Vec {
  const a = angleTo(p, aim);
  let d = Math.min(range, dist(p, aim));
  let q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
  while (d > 0.5 && (!lineOfSight(inst.map, p, q) || !circleFree(inst.map, q.x, q.y, radius))) {
    d -= 0.5;
    q = { x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d };
  }
  return q;
}

/**
 * The area an instant skill covers when aimed at `aim`. Projectiles have no area until they
 * land; dashes and leaps report the area they would strike if unobstructed.
 */
export function skillShape(inst: Instance, p: Player, skill: SkillDef, aim: Vec): Shape | null {
  const d = skill.delivery;
  const dir = angleTo(p, aim);
  switch (d.kind) {
    case 'arc':
      return { kind: 'cone', x: p.x, y: p.y, radius: d.radius + p.radius, dir, angle: d.angle };
    case 'thrust':
      return { kind: 'line', x: p.x, y: p.y, dir, length: d.length, width: d.width };
    case 'self':
      return { kind: 'circle', x: p.x, y: p.y, radius: d.radius };
    case 'ground': {
      const at = clampAim(inst, p, aim, d.range, 0.1);
      return { kind: 'circle', x: at.x, y: at.y, radius: d.radius };
    }
    case 'dash':
      return { kind: 'line', x: p.x, y: p.y, dir, length: d.distance, width: d.width };
    case 'leap': {
      const at = clampAim(inst, p, aim, d.range);
      return { kind: 'circle', x: at.x, y: at.y, radius: d.radius };
    }
    default:
      return null;
  }
}

export function enemiesIn(inst: Instance, shape: Shape): Monster[] {
  const out: Monster[] = [];
  for (const m of inst.monsters.values()) if (!m.dead && shapeHits(shape, m, m.radius)) out.push(m);
  return out;
}

/**
 * The foes a swing, a thrust or a blast around the user strikes when sent toward `aim`. One that goes
 * by sight stops at walls. What a lengthened weapon gains it reaches only by sight as well, but
 * within its usual reach it strikes all it ever did: a longer lance never misses what a short one hits.
 */
export function struckBy(inst: Instance, p: Player, skill: SkillDef, aim: Vec): Monster[] {
  const long = formOf(p) ? skill : lengthened(skill, extraReach(p));
  const reached = (s: SkillDef): Monster[] => {
    const d = s.delivery;
    const shape = skillShape(inst, p, s, aim);
    return shape ? enemiesIn(inst, shape).filter((m) => !('sight' in d && d.sight) || lineOfSight(inst.map, p, m)) : [];
  };
  return long === skill ? reached(skill) : [...new Set([...reached(skill), ...reached(long)])];
}

function alliesIn(inst: Instance, shape: Shape): Player[] {
  return inst.players.filter((o) => !o.dead && shapeHits(shape, o, o.radius));
}

function partyAround(inst: Instance, p: Player): Player[] {
  return inst.players.filter((o) => !o.dead && dist(o, p) <= PARTY_EFFECT_RADIUS);
}

/** Where a dash toward `dir` ends, stopped by walls, and the lane it strikes on the way. */
function dashLane(inst: Instance, p: Player, d: Extract<Delivery, { kind: 'dash' }>, dir: number): { to: Vec; shape: Shape } {
  const to = moveCircle(inst.map, p, Math.cos(dir) * d.distance, Math.sin(dir) * d.distance, p.radius);
  return { to, shape: { kind: 'line', x: p.x, y: p.y, dir, length: dist(p, to) + 0.5, width: d.width } };
}

/** Where a leap at `aim` comes down, and the circle it strikes there. */
function leapLanding(inst: Instance, p: Player, d: Extract<Delivery, { kind: 'leap' }>, aim: Vec): { to: Vec; shape: Shape } {
  const at = clampAim(inst, p, aim, d.range);
  const to = nearestFree(inst.map, at.x, at.y, p.radius);
  return { to, shape: { kind: 'circle', x: to.x, y: to.y, radius: d.radius } };
}

// ── The Gleam ──────────────────────────────────────────────────────────────────────────────

/** Whether the player's weapon gleams: they landed the last hit of their combo moments ago. */
export function isGleaming(inst: Instance, p: Player): boolean {
  return inst.now <= p.gleamUntil + GLEAM_GRACE;
}

/** Whether an attack sent toward `aim` now would find no foe (a projectile's flight is not foreseen). */
function strikesNobody(inst: Instance, p: Player, skill: SkillDef, aim: Vec): boolean {
  if (!skill.effects.some((e) => e.kind === 'damage' || (e.kind === 'status' && e.to === 'hit'))) return false;
  const d = skill.delivery;
  if (d.kind === 'arc' || d.kind === 'thrust' || d.kind === 'self') return !struckBy(inst, p, skill, aim).length;
  const shape = d.kind === 'dash' ? dashLane(inst, p, d, angleTo(p, aim)).shape : d.kind === 'leap' ? leapLanding(inst, p, d, aim).shape : skillShape(inst, p, skill, aim);
  return !!shape && !enemiesIn(inst, shape).length;
}

/**
 * The skill as it goes off now: with its Gleam bonus if the weapon gleams. An attack (or a light
 * meant to blind) that would strike nobody goes off plain and keeps the Gleam, as a miss keeps the
 * place in the combo, so dashing or vaulting out of trouble never wastes it.
 */
function gleamNow(inst: Instance, p: Player, plain: SkillDef, aim: Vec): SkillDef {
  if (!plain.gleam || !isGleaming(inst, p)) return plain;
  const lit = gleamed(plain);
  return strikesNobody(inst, p, lit, aim) ? plain : lit;
}

// ── Using skills ───────────────────────────────────────────────────────────────────────────

export function cooldownReady(inst: Instance, p: Player, skill: SkillDef): boolean {
  return (p.cooldowns.get(skill.id) ?? 0) <= inst.now + 1e-6 || secondUse(inst, p, skill);
}

/** Whether the skill's second use (SkillDef.again) is there to be had: it was used a moment ago. */
export function secondUse(inst: Instance, p: Player, skill: SkillDef): boolean {
  return (p.again.get(skill.id) ?? -1) >= inst.now - 1e-6;
}

/** Why the skill cannot be used now, or null if it can. */
export function skillBlocker(inst: Instance, p: Player, skill: SkillDef): string | null {
  if (p.dead) return 'You are knocked out';
  if (isStunned(p)) return 'You are stunned';
  const form = formOf(p);
  if (form && skill.slot !== 'basic') return form.refusal;
  if (!p.hotbar.includes(skill.id)) return 'Skill not on your hotbar';
  if (p.cast) return 'Already winding up';
  if (inst.now < p.lockUntil - 1e-6) return 'lock';
  if (!cooldownReady(inst, p, skill)) return 'Not ready yet';
  if (skill.mp > p.mp) return 'Not enough MP';
  if (skill.stamina > p.stamina) return 'Not enough stamina';
  return null;
}

/** A player (or bot) uses a skill toward `aim`. Returns null on success or a reason it failed. */
export function useSkill(inst: Instance, p: Player, skillId: string, aim: Vec): string | null {
  const plain = skillDef(skillId);
  if (plain.slot === 'basic' || plain.slot === 'dodge') return 'Not a skill';
  const blocked = skillBlocker(inst, p, plain);
  if (blocked) return blocked === 'lock' ? 'Not ready yet' : blocked;
  const skill = gleamNow(inst, p, plain, aim);
  p.facing = angleTo(p, aim);
  // One Gleam, one skill.
  const lit = skill !== plain;
  if (lit) p.gleamUntil = -1;
  const g = lit ? { g: 1 as const } : {};
  if (skill.windup > 0) {
    const length = skill.windup * (skill.commit ? 1 : hasteMult(p)) - ON_TIME;
    p.cast = { skillId, aim: { ...aim }, start: inst.now, end: inst.now + length, x: p.x, y: p.y, lit };
    if (skill.commit) paySkill(inst, p, skill);
    for (const s of skill.during ?? []) applyStatus(inst, p, s.status, length, p.id);
    inst.emit({ e: 'act', i: p.id, k: 'sk', d: Math.round(length * 100) / 100, s: skillId, ...g });
    return null;
  }
  inst.emit({ e: 'act', i: p.id, k: 'sk', s: skillId, ...g });
  executeSkill(inst, p, skill, aim);
  return null;
}

/** The skill the player is winding up, if they are committed to it: they cannot walk or do anything else but roll. */
export function committedTo(p: Player): SkillDef | null {
  const skill = p.cast ? skillDef(p.cast.skillId) : null;
  return skill?.commit ? skill : null;
}

/** The statuses that last exactly as long as the player's wind-up does: they never run out before it. */
export function heldByCast(p: Player): string[] {
  return p.cast ? (skillDef(p.cast.skillId).during ?? []).map((s) => s.status) : [];
}

/** Ends a wind-up, however it ends, and the statuses that lasted as long as it did. */
export function endCast(p: Player): void {
  const held = heldByCast(p);
  p.cast = null;
  for (const id of held) removeStatus(p, id);
}

/** Finishes a wind-up: the skill goes off. */
export function finishCast(inst: Instance, p: Player): void {
  const cast = p.cast;
  if (!cast) return;
  const plain = skillDef(cast.skillId);
  const skill = cast.lit ? gleamed(plain) : plain;
  const aim = skill.liveAim ? p.aim : cast.aim;
  if (skill.commit) {
    // Paid for at the press. What the wind-up held (a parry, and what it kept off) is still there as
    // the skill goes off, and ends with it.
    releaseSkill(inst, p, skill, aim);
    endCast(p);
    return;
  }
  endCast(p);
  if (skill.mp > p.mp) {
    inst.privateMsg(p, { t: 'skillFail', id: skill.id, reason: 'Not enough MP' });
    return;
  }
  executeSkill(inst, p, skill, aim);
}

/** The basic attack chain the player swings: their form's while transformed, else their weapon's. */
export function basicChain(p: Player): BasicAttack | null {
  return formOf(p)?.basic ?? WEAPONS[p.weapon]?.basic ?? null;
}

/** Which hit of their basic attack chain the player swings next: the first once their place has run out. */
export function chainStep(inst: Instance, p: Player): number {
  const n = basicChain(p)?.hits.length ?? 1;
  return inst.now > p.chainResetAt ? 0 : p.chain % n;
}

/**
 * Swings the next hit of the basic attack chain toward the player's aim. A form's chain keeps its
 * own rhythm whatever haste says (the Firebeast's claws are balanced on it); a weapon's hurries.
 * A chain moves on with every swing; a combo only when the swing lands on a foe, and it is held for
 * COMBO_HOLD seconds after the last that did, whatever else the player does meanwhile (those spent
 * rooted in a wind-up do not count: Instance.updatePlayer). Landing a combo's last hit makes the
 * weapon gleam.
 */
export function basicAttack(inst: Instance, p: Player): void {
  const basic = basicChain(p);
  if (!basic) return;
  const form = formOf(p);
  const hit = chainStep(inst, p);
  const id = basic.hits[hit] as string;
  const pace = form ? 1 : hasteMult(p);
  const interval = basic.interval * pace - (form || pace < 1 ? ON_TIME : 0);
  p.chain = hit;
  p.basicReadyAt = inst.now + interval;
  p.facing = angleTo(p, p.aim);
  inst.emit({ e: 'act', i: p.id, k: 'atk', c: hit, ...(form ? { s: id } : {}) });
  const landed = executeSkill(inst, p, skillDef(id), p.aim);
  if (basic.combo && !landed) return;
  p.chain = (hit + 1) % basic.hits.length;
  p.chainResetAt = inst.now + (basic.combo ? COMBO_HOLD : interval + CHAIN_RESET);
  if (basic.combo && p.chain === 0) {
    p.gleamUntil = inst.now + GLEAM_WINDOW;
    inst.emit({ e: 'fx', k: 'gleam', t: p.id });
  }
}

/** Starts a dodge roll in direction (dx, dy). */
export function dodge(inst: Instance, p: Player, dx: number, dy: number): string | null {
  if (p.dead) return 'You are knocked out';
  if (isStunned(p)) return 'You are stunned';
  const form = formOf(p);
  if (form) return form.refusal;
  if (p.stamina < ROLL_STAMINA) return 'Not enough stamina';
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) {
    dx = Math.cos(p.facing);
    dy = Math.sin(p.facing);
  } else {
    dx /= len;
    dy /= len;
  }
  // A roll breaks out of any wind-up, even one the hero is committed to.
  endCast(p);
  p.stamina -= ROLL_STAMINA;
  applyStatus(inst, p, 'evasion', ROLL_TIME + 0.08, p.id);
  if (p.botControlled) p.roll = { dx, dy, until: inst.now + ROLL_TIME };
  else p.moveBudget += ROLL_DISTANCE + 0.6;
  inst.emit({ e: 'fx', k: 'roll', s: p.id, x: p.x, y: p.y, d: Math.atan2(dy, dx) });
  return null;
}

/** How far (radians) a wall may turn a dash from its aim before the lane it strikes no longer lies along the way it went. */
const TURNED = 0.17;

/** Tells everyone a player has just dashed here from `from`: how far, which way, and `width` tiles wide if it cuts down all in its path. */
function emitDash(inst: Instance, p: Player, from: Vec, hue: number, width = 0): void {
  inst.emit({ e: 'fx', k: 'dash', s: p.id, x: from.x, y: from.y, d: Math.atan2(p.y - from.y, p.x - from.x), l: Math.hypot(p.x - from.x, p.y - from.y), a: width, hue });
}

/** Pays for a skill: its MP, the health it costs and its cooldown. A skill's second use is paid for already. */
function paySkill(inst: Instance, p: Player, skill: SkillDef): void {
  if (skill.again) {
    const second = secondUse(inst, p, skill);
    p.again.delete(skill.id);
    if (second) return;
    p.again.set(skill.id, inst.now + skill.again);
  }
  p.mp -= skill.mp;
  if (skill.hpCost) {
    // Blood for power: the cost never kills.
    const cost = Math.min(p.hp - 1, Math.round(p.maxHp * skill.hpCost));
    if (cost > 0) {
      p.hp -= cost;
      inst.emit({ e: 'dmg', s: p.id, t: p.id, v: cost, n: skill.name });
    }
  }
  if (skill.cooldown > 0) p.cooldowns.set(skill.id, inst.now + skill.cooldown);
}

/**
 * Pays for a skill and lets it go toward `aim`. Returns whether it dealt damage there and then
 * (projectiles and delayed blasts have yet to land).
 */
export function executeSkill(inst: Instance, p: Player, skill: SkillDef, aim: Vec): boolean {
  paySkill(inst, p, skill);
  return releaseSkill(inst, p, skill, aim);
}

/** Lets a skill go toward `aim`, already paid for. */
function releaseSkill(inst: Instance, p: Player, asked: SkillDef, aim: Vec): boolean {
  const skill = formOf(p) ? asked : lengthened(asked, extraReach(p));
  if (skill.slot !== 'basic') p.lockUntil = inst.now + SKILL_LOCK;
  if (skill.iframes) applyStatus(inst, p, 'evasion', skill.iframes, p.id);
  const dir = angleTo(p, aim);
  p.facing = dir;
  const d = skill.delivery;
  const start = { x: p.x, y: p.y };
  let dealt = 0;

  switch (d.kind) {
    case 'arc':
    case 'thrust':
    case 'self': {
      const shape = skillShape(inst, p, skill, aim) as Shape;
      const hits = struckBy(inst, p, asked, aim);
      // A spin (a combo's, or a skill's) shows as a sweep all the way round; any other skill around the user as a blast.
      const spin = d.kind === 'self' && (skill.slot === 'basic' || !!skill.spin);
      const fxKind = d.kind === 'arc' || spin ? 'arc' : d.kind === 'thrust' ? 'thrust' : 'burst';
      inst.emit({ e: 'fx', k: fxKind, s: p.id, x: p.x, y: p.y, d: dir, r: d.kind === 'arc' ? d.radius + p.radius : d.kind === 'self' ? d.radius : d.length, a: d.kind === 'arc' ? d.angle : d.kind === 'thrust' ? d.width : spin ? Math.PI * 2 : 0, hue: skill.hue });
      dealt = applyEffects(inst, p, skill, hits, p, d.kind === 'self' ? alliesIn(inst, shape) : [p], aim);
      break;
    }
    case 'ground': {
      const at = clampAim(inst, p, aim, d.range, 0.1);
      const shape: Shape = { kind: 'circle', x: at.x, y: at.y, radius: d.radius };
      const land = (): void => {
        inst.emit({ e: 'fx', k: 'burst', x: at.x, y: at.y, r: d.radius, hue: skill.hue, s: p.id });
        const raised = skill.effects.some((e) => e.kind === 'raise') ? inst.players.filter((o) => o.dead && shapeHits(shape, o, o.radius)) : [];
        for (const o of raised) {
          inst.revive(o, 0.4);
          applyStatus(inst, o, 'weakness', 15, p.id);
          p.stats.raises++;
        }
        applyEffects(inst, p, skill, enemiesIn(inst, shape), at, alliesIn(inst, shape), aim);
      };
      if (d.delay) {
        inst.addTelegraph({ ownerId: p.id, ability: { id: skill.id, name: skill.name, cast: d.delay, potency: 0, pattern: { kind: 'raidwide' } }, shape, style: 'ally', start: inst.now, end: inst.now + d.delay, followId: null, minor: true });
        inst.schedule(inst.now + d.delay, p.id, land);
      } else land();
      // Strikes that rain down again and again, until the user falls.
      for (let i = 1; i < (d.repeat ?? 1); i++) {
        inst.schedule(inst.now + (d.delay ?? 0) + i * (d.every ?? 0.3), p.id, () => {
          if (!p.dead) land();
        });
      }
      break;
    }
    case 'projectile': {
      const count = d.count ?? 1;
      const spread = d.spread ?? 0;
      for (let i = 0; i < count; i++) {
        const a = count > 1 ? dir - spread / 2 + (spread * i) / (count - 1) : dir;
        inst.spawnProjectile({ ownerId: p.id, team: 'party', x: p.x + Math.cos(a) * (p.radius + 0.2), y: p.y + Math.sin(a) * (p.radius + 0.2), dir: a, speed: d.speed, radius: d.radius, range: d.range, pierce: !!d.pierce, explode: d.explode ?? 0, look: d.look, hue: skill.hue, skill, potency: 0, name: skill.name });
      }
      // Non-damage effects on the user (Tumble Shot's roll) happen right away.
      applyEffects(inst, p, { ...skill, effects: skill.effects.filter((e) => e.kind === 'move') }, [], p, [p], aim);
      break;
    }
    case 'dash': {
      const { to, shape } = dashLane(inst, p, d, dir);
      inst.movePlayer(p, to.x, to.y);
      // Turned along a wall, it did not go down the lane it strikes: no width then, for the client would show one that nothing was struck in.
      emitDash(inst, p, start, skill.hue, Math.abs(angleDiff(angleTo(start, p), dir)) < TURNED ? d.width : 0);
      dealt = applyEffects(inst, p, skill, enemiesIn(inst, shape), start, [p], aim);
      break;
    }
    case 'leap': {
      const { to: at, shape } = leapLanding(inst, p, d, aim);
      inst.movePlayer(p, at.x, at.y);
      emitDash(inst, p, start, skill.hue);
      inst.emit({ e: 'fx', k: 'impact', x: at.x, y: at.y, r: d.radius, hue: skill.hue });
      dealt = applyEffects(inst, p, skill, enemiesIn(inst, shape), at, [p], aim);
      break;
    }
    case 'none':
      applyEffects(inst, p, skill, [], p, [p], aim);
      break;
  }
  return dealt > 0;
}

/**
 * Applies a skill's effects. `hits` are the enemies it struck, `origin` is where knockbacks push
 * from, and `area` is the allies inside its area (for "area" heals and statuses). Returns the
 * damage dealt.
 */
export function applyEffects(inst: Instance, p: Player, skill: SkillDef, hits: Monster[], origin: Vec, area: Player[], aim: Vec): number {
  const buffs = skill.effects.some((e) => (e.kind === 'status' || e.kind === 'barrier') && (e.to === 'self' || e.to === 'party'));
  const dealt = { total: 0 };
  for (const effect of skill.effects) applyEffect(inst, p, skill, effect, hits, origin, area, aim, dealt);
  if (buffs && skill.slot !== 'basic') inst.emit({ e: 'fx', k: 'buff', t: p.id, hue: skill.hue });
  return dealt.total;
}

/** A burning blade (Kindle) sets every foe it strikes alight. */
function ignite(inst: Instance, p: Player, m: Monster): void {
  for (const s of p.statuses) {
    const fire = STATUSES[s.id]?.ignite;
    if (!fire) continue;
    applyStatus(inst, m, 'burning', fire.duration, p.id, outgoingDamage(inst, p, fire.potency, false).amount);
    if (fire.fresh) applyStatus(inst, m, fire.fresh.status, fire.fresh.duration, p.id);
  }
}

/** What a blow of the player's flares for besides its own potency (Kindle). A form's blows do not. */
export function flareOf(p: Player): number {
  return formOf(p) ? 0 : p.statuses.reduce((n, s) => Math.max(n, STATUSES[s.id]?.flare ?? 0), 0);
}

function recipients(inst: Instance, p: Player, to: 'self' | 'area' | 'party' | 'allies', area: Player[]): Player[] {
  if (to === 'self') return [p];
  if (to === 'area') return area;
  return partyAround(inst, p).filter((o) => to === 'party' || o !== p);
}

function applyEffect(inst: Instance, p: Player, skill: SkillDef, effect: Effect, hits: Monster[], origin: Vec, area: Player[], aim: Vec, dealt: { total: number }): void {
  switch (effect.kind) {
    case 'damage':
      for (const m of hits) {
        if (m.dead) continue;
        const open = openTo(skill, m);
        const pot = effect.potency * (open ? (skill.opening?.times ?? 1) : 1) + flareOf(p);
        const { amount, crit } = outgoingDamage(inst, p, pot, true);
        dealt.total += applyDamage(inst, p, m, amount, { crit, name: skill.name, aggro: skill.aggro, open });
        if (!m.dead) ignite(inst, p, m);
      }
      break;
    case 'reprisal': {
      const back = (absorbedBy(p) ?? 0) * effect.pct;
      if (back <= 0) break;
      for (const m of hits) {
        if (m.dead) continue;
        dealt.total += applyDamage(inst, p, m, back, { name: skill.name, aggro: skill.aggro });
        if (!m.dead) ignite(inst, p, m);
      }
      break;
    }
    case 'drain':
      if (dealt.total > 0) {
        applyHeal(inst, p, p, dealt.total * effect.pct, false, skill.name);
        inst.emit({ e: 'fx', k: 'heal', t: p.id, hue: skill.hue });
      }
      break;
    case 'aggro':
      // Draws the attention of foes already in the fight; it does not wake sleeping packs.
      for (const m of hits) {
        if (m.dead || !m.engaged) continue;
        addAggro(m, p, effect.amount);
        inst.engage(m);
      }
      break;
    case 'shed':
      for (const m of hits) shedAggro(m, p, effect.pct);
      break;
    case 'combo':
      if (dealt.total <= 0) break;
      p.chain = Math.max(chainStep(inst, p), effect.at);
      p.chainResetAt = inst.now + COMBO_HOLD;
      break;
    case 'ready':
      p.cooldowns.delete(effect.skill);
      break;
    case 'heal':
      for (const r of recipients(inst, p, effect.to, area)) {
        const { amount, crit } = healAmount(inst, p, effect.potency);
        applyHeal(inst, p, r, amount, crit, skill.name);
        inst.emit({ e: 'fx', k: 'heal', t: r.id, hue: skill.hue });
      }
      break;
    case 'healPct':
      for (const r of recipients(inst, p, effect.to, area)) {
        applyHeal(inst, p, r, r.maxHp * effect.pct, false, skill.name);
        inst.emit({ e: 'fx', k: 'heal', t: r.id, hue: skill.hue });
      }
      break;
    case 'status': {
      const def = statusDef(effect.status);
      let potency = 0;
      if (effect.potency) potency = def.hot ? (effect.potency * p.healPower) / 100 : outgoingDamage(inst, p, effect.potency, false).amount;
      const list: Actor[] = effect.to === 'hit' ? hits.filter((m) => !m.dead) : recipients(inst, p, effect.to, area);
      for (const r of list) applyStatus(inst, r, effect.status, effect.duration, p.id, potency);
      break;
    }
    case 'barrier':
      for (const r of recipients(inst, p, effect.to, area)) applyStatus(inst, r, 'barrier', 15, p.id, 0, r.maxHp * effect.pct);
      break;
    case 'knockback':
      for (const m of hits) {
        if (m.dead) continue;
        if (m.kind === 'boss') addStagger(inst, m, effect.distance * 5);
        if (m.stunImmune || m.kind === 'boss') continue;
        const a = angleTo(origin, m);
        const to = moveCircle(inst.map, m, Math.cos(a) * effect.distance, Math.sin(a) * effect.distance, m.radius);
        m.x = to.x;
        m.y = to.y;
      }
      break;
    case 'pull':
      for (const m of hits) {
        if (m.dead) continue;
        if (m.kind === 'boss') addStagger(inst, m, effect.distance * 4);
        if (m.stunImmune || m.kind === 'boss') continue;
        const gap = Math.max(0, dist(origin, m) - m.radius - p.radius - 0.4);
        const k = Math.min(effect.distance, gap);
        const a = angleTo(m, origin);
        const to = moveCircle(inst.map, m, Math.cos(a) * k, Math.sin(a) * k, m.radius);
        m.x = to.x;
        m.y = to.y;
      }
      break;
    case 'stun':
    case 'knockup':
      for (const m of hits) {
        if (m.dead) continue;
        if (m.kind === 'boss') {
          addStagger(inst, m, effect.duration * 15);
          continue;
        }
        if (m.stunImmune) continue;
        applyStatus(inst, m, effect.kind === 'knockup' ? 'airborne' : effect.prone ? 'felled' : 'stun', effect.duration, p.id);
        inst.interrupt(m, p, false);
      }
      break;
    case 'taunt':
      for (const m of hits) {
        if (m.dead) continue;
        taunt(m, p);
        inst.engage(m);
      }
      if (hits.length) inst.emit({ e: 'fx', k: 'shout', s: p.id, hue: 0 });
      break;
    case 'stagger':
      for (const m of hits) if (m.kind === 'boss') addStagger(inst, m, effect.amount);
      break;
    case 'mp':
      p.mp = Math.min(p.maxMp, p.mp + effect.amount);
      break;
    case 'raise':
      break; // Handled by ground skills, which know their circle.
    case 'move': {
      const a = angleTo(p, aim) + (effect.mode === 'away' ? Math.PI : 0);
      const from = { x: p.x, y: p.y };
      const to = moveCircle(inst.map, p, Math.cos(a) * effect.distance, Math.sin(a) * effect.distance, p.radius);
      inst.movePlayer(p, to.x, to.y);
      emitDash(inst, p, from, skill.hue);
      break;
    }
  }
}

/** A player projectile strikes `target` (or explodes at `at`). */
export function projectileImpact(inst: Instance, p: Player, skill: SkillDef, at: Vec, target: Monster | null, explode: number): void {
  if (explode > 0) {
    const shape: Shape = { kind: 'circle', x: at.x, y: at.y, radius: explode };
    inst.emit({ e: 'fx', k: 'burst', x: at.x, y: at.y, r: explode, hue: skill.hue });
    applyEffects(inst, p, { ...skill, effects: skill.effects.filter((e) => e.kind !== 'move') }, enemiesIn(inst, shape), at, [], at);
  } else if (target) {
    // Fire shows its own mark on what it strikes: the foe is alight.
    const fire = skill.delivery?.kind === 'projectile' && skill.delivery.look === 'flame';
    if (!fire) inst.emit({ e: 'fx', k: 'impact', x: at.x, y: at.y, r: 0.8, hue: skill.hue });
    applyEffects(inst, p, { ...skill, effects: skill.effects.filter((e) => e.kind !== 'move') }, [target], at, [], at);
  }
}

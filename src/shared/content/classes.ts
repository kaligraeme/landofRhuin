/**
 * Roles, weapons and skills. Combat is aimed: every attack and skill fires toward the mouse
 * cursor as an arc, thrust, projectile, ground blast, dash or leap.
 *
 * Each weapon has a basic attack chain (hold left mouse) and five skills: a special (right
 * mouse), three skills (Q, E, R) and an ultimate (F). Each role adds two role skills (1, 2),
 * and everyone has an Elixir (3) and a dodge roll (Space).
 *
 * The Tanks' and the Duelists' basic attack is a combo: five hits, each a skill of its own with its
 * own reach, the first of COMBO_START potency and each after it COMBO_STEP stronger. Only a hit
 * that lands moves the combo on, and the fifth leads back to the first.
 */
import { ABLAZE, COMBO_HOLD, COMBO_START, COMBO_STEP, PARTY_EFFECT_RADIUS, PLAYER_RADIUS } from '../constants.js';
import { STATUSES } from './statuses.js';

export type RoleId = 'tank' | 'mage' | 'ranger' | 'melee';
export const ROLE_ORDER: RoleId[] = ['tank', 'mage', 'ranger', 'melee'];

export type ProjectileLook = 'arrow' | 'bolt' | 'orb' | 'axe' | 'shield' | 'wave' | 'spark' | 'flame' | 'enemy';

/** How a skill reaches its targets. Directions and points come from the player's aim. */
export type Delivery =
  /** A sweep in front of the user. */
  | { kind: 'arc'; radius: number; angle: number; sight?: boolean }
  /** A straight strike from the user toward the aim. */
  | { kind: 'thrust'; length: number; width: number; sight?: boolean }
  /**
   * Everything within a radius of the user. `sight`, here and above: it reaches only foes the user
   * can see (a blast or a swing too wide to stop at walls otherwise).
   */
  | { kind: 'self'; radius: number; sight?: boolean }
  /**
   * A circle at the aimed point (pulled in to `range`), optionally landing after a delay, and
   * optionally striking `repeat` times, `every` seconds apart.
   */
  | { kind: 'ground'; radius: number; range: number; delay?: number; repeat?: number; every?: number }
  /** One or more projectiles that fly toward the aim. */
  | { kind: 'projectile'; speed: number; radius: number; range: number; pierce?: boolean; explode?: number; count?: number; spread?: number; look: ProjectileLook }
  /** The user rushes toward the aim, striking everything along the way. */
  | { kind: 'dash'; distance: number; width: number }
  /** The user leaps to the aimed point and strikes around where they land. */
  | { kind: 'leap'; range: number; radius: number }
  /** No area: buffs, heals and movement on the user. */
  | { kind: 'none' };

/**
 * What a skill does. "hit" means the enemies it strikes; "area" means allies inside its area
 * (ground circles and self radius); "party" means every hero within PARTY_EFFECT_RADIUS tiles, and
 * "allies" the same without the user.
 */
export type Effect =
  | { kind: 'damage'; potency: number }
  | { kind: 'heal'; potency: number; to: 'self' | 'area' | 'party' }
  | { kind: 'healPct'; pct: number; to: 'self' | 'area' | 'party' | 'allies' }
  | { kind: 'status'; status: string; duration: number; to: 'self' | 'hit' | 'area' | 'party' | 'allies'; potency?: number }
  | { kind: 'barrier'; pct: number; to: 'self' | 'area' | 'party' | 'allies' }
  | { kind: 'knockback'; distance: number }
  | { kind: 'pull'; distance: number }
  /** `prone`: it takes their legs from under them, so they lie on the ground while it lasts (the same stun otherwise). */
  | { kind: 'stun'; duration: number; prone?: true }
  /** Throws the foes it strikes into the air, where they are helpless. Bosses and foes no stun holds stay on the ground: a boss's stagger builds instead. */
  | { kind: 'knockup'; duration: number }
  /**
   * Gives back what the user's parry kept off them (StatusDef.absorb): this share of all of it to
   * every foe struck. No crit and no bonus to the user's damage raises it; what a foe takes more or
   * less of still counts. A parry that kept nothing off deals nothing.
   */
  | { kind: 'reprisal'; pct: number }
  | { kind: 'taunt' }
  /** Extra aggro on every enemy struck, on top of what the damage builds. */
  | { kind: 'aggro'; amount: number }
  /** The user loses this share of their aggro on every enemy struck. */
  | { kind: 'shed'; pct: number }
  /** Heals the user for this share of the damage the skill dealt. */
  | { kind: 'drain'; pct: number }
  | { kind: 'stagger'; amount: number }
  /** If it dealt damage, the user's combo goes on from this hit (from 0), unless it is past it already. */
  | { kind: 'combo'; at: number }
  /** Another of the user's skills is ready again at once. */
  | { kind: 'ready'; skill: string }
  | { kind: 'mp'; amount: number }
  | { kind: 'raise' }
  /** Moves the user toward or away from the aim (blinks and vaults). */
  | { kind: 'move'; mode: 'toward' | 'away'; distance: number };

export type Slot = 'basic' | 'special' | 'q' | 'e' | 'r' | 'ult' | 'role' | 'item' | 'dodge';

export interface SkillDef {
  id: string;
  name: string;
  description: string;
  glyph: string;
  hue: number;
  slot: Slot;
  cooldown: number;
  mp: number;
  stamina: number;
  /** Seconds the user stands still winding up before it fires. Moving cancels it, unless it is a `commit` or one they `walk` through. */
  windup: number;
  /**
   * The wind-up is part of the move. The user cannot walk or use anything else until it is over, and
   * haste does not shorten it; walking does not cancel it. A dodge roll breaks out of it, and so do a
   * stun and a fall: the skill is lost. It is paid for at the press, its cooldown and its Gleam too.
   */
  commit?: boolean;
  /** The user can walk while they wind it up. It strikes from where they are when it falls; a dodge roll, a stun and a fall still break it off. */
  walk?: boolean;
  /** Statuses the user has for exactly as long as the wind-up lasts, however it ends. */
  during?: { status: string }[];
  /** It goes off toward where the user aims as the wind-up ends, not where they aimed at the press. */
  liveAim?: boolean;
  /** How many tiles into the air the user goes during the wind-up (only drawn). */
  aloft?: number;
  delivery: Delivery;
  effects: Effect[];
  /** The user spins, weapon out: its blow shows as a sweep all the way round rather than a blast. */
  spin?: boolean;
  /** Seconds of invulnerability when used. */
  iframes?: number;
  /** It strikes harder at a foe that is open: caught out by anyone, or in this hero's own way (see isOpen). */
  opening?: OpeningDef;
  /**
   * It can be used a second time within this many seconds of the first. Its cooldown runs from the
   * first, and nothing is paid for the second.
   */
  again?: number;
  /** Multiplier on the aggro this skill's damage builds (tank skills built to hold a crowd). */
  aggro?: number;
  /** Health the user sacrifices to use it, as a share of their maximum. */
  hpCost?: number;
  /** What it gains when used while the user's weapon gleams (a Tank's or a Duelist's special, Q, E and R). */
  gleam?: GleamDef;
}

/**
 * What a killing blow makes of a foe caught out. Any foe that is stunned, in the air or staggered is
 * open to every hero who has one; each hero also has an opening of their own, which needs nobody else.
 */
export interface OpeningDef {
  /** What its damage is multiplied by against an open foe. Once, however many reasons there are for it. */
  times: number;
  /** The hero's own opening. */
  own:
    /** The foe is winding up a heavy blow (one with a cast bar: a routine swing does not count). */
    | { kind: 'winding' }
    /** The foe is below this share of its health. */
    | { kind: 'below'; hp: number }
    /** The foe has this status. */
    | { kind: 'status'; status: string };
}

/** What an opening is judged by. The server fills it from a monster, the client from its snapshot. */
export interface OpenFoe {
  statuses: Iterable<string>;
  /** Share of its health left. */
  hp: number;
  /** It is winding up a heavy blow. */
  winding: boolean;
}

/** Whether a foe is open to a skill with this opening. The server's damage and the client's marks both go by it. */
export function isOpen(opening: OpeningDef, foe: OpenFoe): boolean {
  const own = opening.own;
  if (own.kind === 'winding' && foe.winding) return true;
  if (own.kind === 'below' && foe.hp < own.hp) return true;
  for (const id of foe.statuses) if (STATUSES[id]?.stun || (own.kind === 'status' && id === own.status)) return true;
  return false;
}

/**
 * A skill as it goes off while its user has a status that lengthens their weapon (StatusDef.reach):
 * the swings of their basic attack and their thrusts reach that many tiles further, as far as they
 * can see. Anything else stays as it is.
 */
export function lengthened(skill: SkillDef, by: number): SkillDef {
  const d = skill.delivery;
  if (by <= 0) return skill;
  if (d.kind === 'thrust') return { ...skill, delivery: { ...d, length: d.length + by, sight: true } };
  if (skill.slot !== 'basic') return skill;
  if (d.kind === 'arc') return { ...skill, delivery: { ...d, radius: d.radius + by, sight: true } };
  if (d.kind === 'self') return { ...skill, delivery: { ...d, radius: d.radius + by, sight: true } };
  return skill;
}

/**
 * A skill's Gleam bonus. It only ever adds to the skill: whatever is not named here stays as it is,
 * so a gleaming skill does all the plain one does. A guard protects its user no better for it, so
 * nobody has to wait for a Gleam before blocking.
 */
export interface GleamDef {
  /** What it adds in a word, shown over the skill's slot. */
  plate: string;
  /** What it adds, for the tooltip. */
  text: string;
  /** Effects it adds; one like an effect the skill already has (same kind, status and recipients) replaces it. */
  effects?: Effect[];
  /** Its delivery in place of the skill's (a wider reach). */
  delivery?: Delivery;
  /** It goes off at once, without the skill's wind-up. */
  instant?: boolean;
}

export interface BasicAttack {
  interval: number;
  hits: string[];
  /**
   * A combo: the next hit comes only once this one lands on a foe (a miss leaves the combo where it
   * is), and the place in it is lost COMBO_HOLD seconds after the last hit that landed. Without it
   * the chain moves on with every swing. Landing the last hit makes the weapon gleam (GLEAM_WINDOW).
   */
  combo?: boolean;
}

export interface WeaponDef {
  id: string;
  role: RoleId;
  name: string;
  description: string;
  /** The basic attack chain: one hit every `interval` seconds while the button is held. */
  basic: BasicAttack;
  /** Special, Q, E, R and ultimate. */
  skills: [string, string, string, string, string];
  ranged: boolean;
  /** Where AI companions like to stand from their target's edge. */
  reach: number;
  /** The party's main source of healing. */
  healer?: boolean;
}

export interface RoleDef {
  id: RoleId;
  name: string;
  tagline: string;
  description: string;
  color: string;
  hp: number;
  /** 0 means the role does not use MP. */
  mp: number;
  stamina: number;
  staminaRegen: number;
  /** Damage per 100 potency. */
  power: number;
  /** Healing per 100 potency. */
  healPower: number;
  /** Multiplier on damage taken. */
  defense: number;
  /** Multiplier on the aggro the role's damage and healing build. */
  enmity: number;
  speed: number;
  /** The role's heroes, in the order the lobby offers them: the first is the role's default. */
  heroes: HeroId[];
  roleSkills: [string, string];
}

const skills: SkillDef[] = [];
type SkillInput = Omit<SkillDef, 'cooldown' | 'mp' | 'stamina' | 'windup' | 'delivery'> & Partial<Pick<SkillDef, 'cooldown' | 'mp' | 'stamina' | 'windup' | 'delivery'>>;
function def(s: SkillInput): string {
  skills.push({ cooldown: 0, mp: 0, stamina: 0, windup: 0, delivery: { kind: 'none' }, ...s });
  return s.id;
}
const dmg = (potency: number): Effect => ({ kind: 'damage', potency });
const arc = (radius: number, degrees: number): Delivery => ({ kind: 'arc', radius, angle: (degrees * Math.PI) / 180 });
const thrust = (length: number, width: number): Delivery => ({ kind: 'thrust', length, width });
/** A combo's arc, its reach measured from the hero's centre as a thrust's and a ring's are (an arc's radius starts at the hero's edge). */
const sweep = (reach: number, degrees: number): Delivery => arc(reach - PLAYER_RADIUS, degrees);

/** Builds a three-hit basic chain from deliveries and potencies, with an optional note for every hit's description. */
function chain(weapon: string, name: string, glyph: string, hue: number, hits: { delivery: Delivery; potency: number; effects?: Effect[] }[], note = ''): string[] {
  return hits.map((hit, i) =>
    def({ id: `${weapon}.basic${i + 1}`, name: `${name} ${['I', 'II', 'III'][i]}`, glyph, hue, slot: 'basic', delivery: hit.delivery, description: `Basic attack, hit ${i + 1} of ${hits.length}: potency ${hit.potency}.${note ? ` ${note}` : ''}`, effects: [dmg(hit.potency), ...(hit.effects ?? [])] }),
  );
}

/** What each kind of swing reaches, for a combo hit's description. */
function swingReach(d: Delivery): string {
  if (d.kind === 'self') return `every foe within ${d.radius} tiles, all the way around you`;
  if (d.kind === 'thrust') return `every foe in a line ${d.length} tiles ahead`;
  if (d.kind === 'arc') return `every foe in ${d.angle >= Math.PI ? 'a wide sweep' : 'a sweep'} ${Math.round((d.radius + PLAYER_RADIUS) * 100) / 100} tiles ahead`;
  throw new Error(`a combo hit cannot be a ${d.kind}: whether it lands must be known at once`);
}

/**
 * Builds a combo (see WeaponDef.basic.combo) from its hits in order: the first has COMBO_START
 * potency and each after it COMBO_STEP more.
 */
function combo(weapon: string, hue: number, hits: { name: string; glyph: string; delivery: Delivery; effects?: Effect[] }[]): string[] {
  return hits.map((hit, i) => {
    const potency = COMBO_START + i * COMBO_STEP;
    const next = hits[(i + 1) % hits.length] as (typeof hits)[number];
    const on = i + 1 < hits.length ? `Land it and your next swing is ${next.name}` : `Land it and the combo starts over from ${next.name}`;
    const keep = i > 0 ? ` A miss keeps your place, but ${COMBO_HOLD} seconds without landing a combo hit drops you back to ${(hits[0] as (typeof hits)[number]).name}.` : '';
    return def({ id: `${weapon}.basic${i + 1}`, name: hit.name, glyph: hit.glyph, hue, slot: 'basic', delivery: hit.delivery, description: `Combo hit ${i + 1} of ${hits.length}: potency ${potency} to ${swingReach(hit.delivery)}. ${on}.${keep}`, effects: [dmg(potency), ...(hit.effects ?? [])] });
  });
}

// ── Everyone ───────────────────────────────────────────────────────────────────────────────
def({ id: 'dodge', name: 'Dodge Roll', glyph: '↷', hue: 200, slot: 'dodge', stamina: 30, iframes: 0.35, description: 'Roll a short distance. You cannot be hurt while rolling. Costs 30 stamina.', effects: [] });
def({ id: 'elixir', name: 'Elixir', glyph: '⚗︎', hue: 330, slot: 'item', cooldown: 60, description: 'Drink an elixir: restore 35% of your maximum HP.', effects: [{ kind: 'healPct', pct: 0.35, to: 'self' }] });

// ── Role skills ────────────────────────────────────────────────────────────────────────────
def({ id: 'challenge', name: 'Challenge', glyph: '!', hue: 0, slot: 'role', cooldown: 15, delivery: { kind: 'self', radius: 9 }, description: 'Roar a challenge: every enemy within 9 tiles turns on you. Potency 70.', effects: [dmg(70), { kind: 'taunt' }, { kind: 'stagger', amount: 10 }] });
def({ id: 'rallyingBulwark', name: 'Rallying Bulwark', glyph: '⛨', hue: 215, slot: 'role', cooldown: 50, description: `Rally the party: everyone within ${PARTY_EFFECT_RADIUS} tiles takes 20% less damage for 12s and gains a barrier of 8% of their max HP.`, effects: [{ kind: 'status', status: 'bulwark', duration: 12, to: 'party' }, { kind: 'barrier', pct: 0.08, to: 'party' }] });
def({ id: 'arcaneBlink', name: 'Arcane Blink', glyph: '⤳', hue: 270, slot: 'role', cooldown: 12, iframes: 0.3, description: 'Teleport 7 tiles toward your aim.', effects: [{ kind: 'move', mode: 'toward', distance: 7 }] });
def({ id: 'manaFont', name: 'Mana Font', glyph: '◌', hue: 205, slot: 'role', cooldown: 45, description: 'Restore 3000 MP.', effects: [{ kind: 'mp', amount: 3000 }] });
def({ id: 'vault', name: 'Vault', glyph: '↶', hue: 165, slot: 'role', cooldown: 12, iframes: 0.4, description: 'Leap 7 tiles away from your aim, untouchable mid-air.', effects: [{ kind: 'move', mode: 'away', distance: 7 }] });
def({ id: 'fieldDressing', name: 'Field Dressing', glyph: '✚', hue: 130, slot: 'role', cooldown: 40, description: 'Patch yourself up: restore 25% of your max HP.', effects: [{ kind: 'healPct', pct: 0.25, to: 'self' }] });
def({ id: 'bloodrush', name: 'Bloodrush', glyph: '✪', hue: 10, slot: 'role', cooldown: 40, description: 'Deal 25% more damage for 12s, but take 15% more.', effects: [{ kind: 'status', status: 'bloodrush', duration: 12, to: 'self' }] });
def({ id: 'secondWind', name: 'Second Wind', glyph: '✚', hue: 120, slot: 'role', cooldown: 40, description: 'Catch your breath: restore 25% of your max HP.', effects: [{ kind: 'healPct', pct: 0.25, to: 'self' }] });

// ── Tank: Greatsword (the Dark Knight) ─────────────────────────────────────────────────────
const tgBasic = combo('tank_greatsword', 350, [
  { name: 'Heavy Slash', glyph: '⟍', delivery: sweep(3.6, 160) },
  { name: 'Spinning Slash', glyph: '↻', delivery: { kind: 'self', radius: 3.6 } },
  { name: 'Kick-Slash', glyph: '➘', delivery: sweep(3.6, 120) },
  { name: 'Cross Slash', glyph: '✕', delivery: sweep(3.8, 180) },
  { name: 'Guillotine', glyph: '⤓', delivery: thrust(4.4, 2.6), effects: [{ kind: 'stagger', amount: 6 }] },
]);
const tgSkills: WeaponDef['skills'] = [
  def({
    id: 'parry', name: 'Parry', glyph: '⟋', hue: 215, slot: 'special', cooldown: 16, windup: 3, commit: true, liveAim: true, during: [{ status: 'parry' }], aggro: 3, delivery: sweep(4.5, 180), description: 'Plant your feet and parry for 3s: you take only 10% of all damage. Then a great slash over your shoulder, toward your aim as it is by then: every foe in a wide sweep 4.5 tiles ahead takes damage equal to everything the parry kept off you, each of them all of it. A dodge roll breaks the parry off, and the slash is lost.', effects: [{ kind: 'reprisal', pct: 1 }],
    gleam: { plate: 'BREAK', text: 'The slash also stuns every foe it strikes for 1.5s, and builds a boss’s stagger.', effects: [{ kind: 'stun', duration: 1.5 }, { kind: 'stagger', amount: 15 }] },
  }),
  def({
    id: 'gravebreaker', name: 'Gravebreaker', glyph: '⇓', hue: 348, slot: 'q', cooldown: 8, windup: 0.6, commit: true, during: [{ status: 'aloft' }], aloft: 3, aggro: 4, delivery: { kind: 'self', radius: 4.5 }, description: 'Leap high into the air, where nothing can touch you, and come down blade first 0.6s later: potency 240 to every foe within 4.5 tiles, and they are thrown into the air, helpless, for 1s. Builds a great deal of aggro.', effects: [dmg(240), { kind: 'knockup', duration: 1 }, { kind: 'stagger', amount: 20 }],
    gleam: { plate: 'GATHER', text: 'Reaches 7 tiles instead of 4.5 and drags the foes it lifts up to 5 tiles toward you.', delivery: { kind: 'self', radius: 7 }, effects: [{ kind: 'pull', distance: 5 }] },
  }),
  def({
    id: 'dreadLeap', name: 'Dread Leap', glyph: '⤵', hue: 356, slot: 'e', cooldown: 7, iframes: 0.3, aggro: 3, delivery: { kind: 'leap', range: 8, radius: 3 }, description: 'Leap up to 8 tiles to your aim and crash down among your foes: potency 180 to everything within 3 tiles of where you land, and a great deal of aggro.', effects: [dmg(180), { kind: 'aggro', amount: 4000 }, { kind: 'stagger', amount: 10 }],
    gleam: { plate: 'STUN', text: 'Stuns the foes where you land for 1.5s, and builds more of a boss’s stagger.', effects: [{ kind: 'stun', duration: 1.5 }] },
  }),
  def({
    id: 'deathless', name: 'Deathless', glyph: '♆', hue: 345, slot: 'r', cooldown: 45, description: 'Refuse to die: for 5s no monster can hurt you, and your attacks deal 50% more damage. The slash of a Parry gives back what it kept off you and no more.', effects: [{ kind: 'status', status: 'deathless', duration: 5, to: 'self' }],
    gleam: { plate: 'POWER', text: 'Your attacks deal 75% more damage instead of 50% for those 5s.', effects: [{ kind: 'status', status: 'unbound', duration: 5, to: 'self' }] },
  }),
  def({ id: 'ruination', name: 'Ruination', glyph: '☄', hue: 285, slot: 'ult', cooldown: 45, hpCost: 0.5, aggro: 1.5, delivery: { kind: 'ground', radius: 6, range: 10, delay: 0.4, repeat: 4, every: 0.3 }, description: 'Ultimate. Sacrifice 50% of your maximum health to rain four massive strikes on your aim: potency 825 each to every foe within 6 tiles.', effects: [dmg(825), { kind: 'stagger', amount: 25 }] }),
];

// ── Tank: Sword & Shield (the Guardian) ────────────────────────────────────────────────────
const ssBasic = combo('sword_shield', 48, [
  { name: 'Oath Slash', glyph: '⟍', delivery: sweep(3.3, 120) },
  { name: 'Rising Edge', glyph: '⟋', delivery: sweep(3.3, 120) },
  { name: 'Shield Bash', glyph: '❖', delivery: thrust(3.4, 2.2) },
  { name: 'Halo Sweep', glyph: '◯', delivery: { kind: 'self', radius: 3.4 } },
  { name: 'Dawnfall', glyph: '☼', delivery: sweep(3.6, 160), effects: [{ kind: 'stagger', amount: 8 }] },
]);
const ssSkills: WeaponDef['skills'] = [
  def({
    id: 'flash', name: 'Flash', glyph: '✧', hue: 52, slot: 'special', cooldown: 10, delivery: { kind: 'self', radius: 8, sight: true }, description: 'Raise your blade in a blaze of blinding light. For 6s every foe in sight within 8 tiles is slowed, and 40% of the blows and shots it aims miss (20% for a boss). It draws those in the fight to you.', effects: [{ kind: 'status', status: 'slow', duration: 6, to: 'hit' }, { kind: 'status', status: 'blinded', duration: 6, to: 'hit' }, { kind: 'aggro', amount: 2500 }],
    gleam: { plate: 'DAZZLE', text: 'Dazzles them too, bosses as well: they deal 10% less damage for 6s.', effects: [{ kind: 'status', status: 'dazzled', duration: 6, to: 'hit' }] },
  }),
  def({
    id: 'dawnbreak', name: 'Dawnbreak', glyph: '✹', hue: 45, slot: 'q', cooldown: 8, aggro: 4, delivery: { kind: 'self', radius: 4.5 }, description: 'Drive your sword into the ground and light bursts out around you: potency 230 to every foe within 4.5 tiles and a 1s stun. Builds a great deal of aggro.', effects: [dmg(230), { kind: 'stun', duration: 1 }, { kind: 'stagger', amount: 20 }],
    gleam: { plate: 'STUN', text: 'The stun lasts 2s instead of 1s, and builds more of a boss’s stagger.', effects: [{ kind: 'stun', duration: 2 }] },
  }),
  def({
    id: 'dawnglide', name: 'Dawnglide', glyph: '⇝', hue: 48, slot: 'e', cooldown: 7, iframes: 0.25, aggro: 3, delivery: { kind: 'dash', distance: 8, width: 2.4 }, description: 'Glide 8 tiles on a wake of light, through every foe in your path: potency 180 to each, and a great deal of aggro.', effects: [dmg(180), { kind: 'aggro', amount: 4000 }, { kind: 'stagger', amount: 10 }],
    gleam: { plate: 'SHIELD', text: `Everyone else in the party within ${PARTY_EFFECT_RADIUS} tiles gains a barrier of 6% of their max HP.`, effects: [{ kind: 'barrier', pct: 0.06, to: 'allies' }] },
  }),
  def({
    id: 'shieldsUp', name: 'Shield’s Up!', glyph: '⛉', hue: 45, slot: 'r', cooldown: 45, description: 'Raise your shield over the whole line: for 5s no monster can hurt you, and every ally within 8 tiles of you takes 50% less damage for as long as they stay there.', effects: [{ kind: 'status', status: 'shieldsUp', duration: 5, to: 'self' }],
    gleam: { plate: 'HEAL', text: `Everyone else in the party within ${PARTY_EFFECT_RADIUS} tiles is healed for 10% of their max HP as it goes up.`, effects: [{ kind: 'healPct', pct: 0.1, to: 'allies' }] },
  }),
  def({ id: 'luminaire', name: 'Luminaire', glyph: '☀', hue: 50, slot: 'ult', cooldown: 50, windup: 0.6, aggro: 1.5, delivery: { kind: 'self', radius: 30, sight: true }, description: 'Ultimate. Flood the whole battlefield with light: potency 1295 to every enemy in sight.', effects: [dmg(1295), { kind: 'stagger', amount: 50 }] }),
];

// ── Mage: Staff (the Sage, a healer) ───────────────────────────────────────────────────────
const stBasic = chain('staff', 'Arcane Bolt', '✦', 265, [
  { delivery: { kind: 'projectile', speed: 24, radius: 0.4, range: 22, look: 'spark' }, potency: 105 },
  { delivery: { kind: 'projectile', speed: 24, radius: 0.4, range: 22, look: 'spark' }, potency: 105 },
  { delivery: { kind: 'projectile', speed: 20, radius: 0.55, range: 22, explode: 2, look: 'orb' }, potency: 160 },
]);
const stSkills: WeaponDef['skills'] = [
  def({ id: 'mendingLight', name: 'Mending Light', glyph: '✚', hue: 120, slot: 'special', cooldown: 1.5, mp: 450, windup: 0.4, delivery: { kind: 'ground', radius: 3.5, range: 20 }, description: 'Heal allies in a circle at your aim (potency 450).', effects: [{ kind: 'heal', potency: 450, to: 'area' }] }),
  def({ id: 'arcaneOrb', name: 'Arcane Orb', glyph: '◉', hue: 280, slot: 'q', cooldown: 6, mp: 400, delivery: { kind: 'projectile', speed: 10, radius: 0.9, range: 18, pierce: true, look: 'orb' }, description: 'A slow orb that passes through foes: potency 230 to each.', effects: [dmg(230)] }),
  def({ id: 'sanctuary', name: 'Sanctuary', glyph: '❀', hue: 140, slot: 'e', cooldown: 14, mp: 700, delivery: { kind: 'ground', radius: 4.5, range: 18 }, description: 'Hallow the ground at your aim: allies there heal 130 every 3s for 12s; enemies take potency 150.', effects: [dmg(150), { kind: 'status', status: 'sanctuary', duration: 12, to: 'area', potency: 130 }] }),
  def({ id: 'meteor', name: 'Meteor', glyph: '☄', hue: 18, slot: 'r', cooldown: 12, mp: 800, delivery: { kind: 'ground', radius: 4, range: 20, delay: 1.1 }, description: 'Call down a meteor at your aim: after a moment, potency 420, a 1s stun and burning.', effects: [dmg(420), { kind: 'stun', duration: 1 }, { kind: 'status', status: 'burning', duration: 9, to: 'hit', potency: 60 }, { kind: 'stagger', amount: 25 }] }),
  def({ id: 'resurrection', name: 'Resurrection', glyph: '✧', hue: 55, slot: 'ult', cooldown: 60, mp: 2000, windup: 1.5, delivery: { kind: 'ground', radius: 5, range: 20 }, description: 'Ultimate. Revive every fallen ally in a circle at your aim, and heal everyone there (potency 600).', effects: [{ kind: 'raise' }, { kind: 'heal', potency: 600, to: 'area' }] }),
];

// ── Mage: Mystic Sword & Wand (the Spellblade) ─────────────────────────────────────────────
const msBasic = chain('mystic_sword', 'Mystic Slash', '⟋', 290, [
  { delivery: arc(2.6, 130), potency: 110 },
  { delivery: arc(2.6, 130), potency: 110 },
  { delivery: { kind: 'projectile', speed: 20, radius: 0.8, range: 9, pierce: true, look: 'wave' }, potency: 170 },
]);
const msSkills: WeaponDef['skills'] = [
  def({ id: 'runicWard', name: 'Runic Ward', glyph: '◇', hue: 48, slot: 'special', cooldown: 12, mp: 400, delivery: { kind: 'self', radius: 7 }, description: 'Wards: a barrier of 12% of max HP on you and 8% on allies within 7 tiles.', effects: [{ kind: 'barrier', pct: 0.08, to: 'area' }, { kind: 'barrier', pct: 0.12, to: 'self' }] }),
  def({ id: 'spellbladeRush', name: 'Spellblade Rush', glyph: '⇢', hue: 285, slot: 'q', cooldown: 7, mp: 300, iframes: 0.25, delivery: { kind: 'dash', distance: 6, width: 2 }, description: 'Dash 6 tiles through your foes: potency 180 to each.', effects: [dmg(180)] }),
  def({ id: 'arcLightning', name: 'Arc Lightning', glyph: '↯', hue: 200, slot: 'e', cooldown: 6, mp: 400, delivery: { kind: 'projectile', speed: 30, radius: 0.5, range: 16, explode: 2.5, look: 'bolt' }, description: 'Hurl lightning that bursts on impact: potency 210 around the target.', effects: [dmg(210)] }),
  def({ id: 'lifebindingSigil', name: 'Lifebinding Sigil', glyph: '✿', hue: 150, slot: 'r', cooldown: 12, mp: 600, delivery: { kind: 'self', radius: 6 }, description: 'A sigil around you: potency 170 to enemies and heals allies in it (potency 320).', effects: [dmg(170), { kind: 'heal', potency: 320, to: 'area' }] }),
  def({ id: 'astralCleave', name: 'Astral Cleave', glyph: '✹', hue: 300, slot: 'ult', cooldown: 35, mp: 800, windup: 0.5, delivery: thrust(14, 4), description: 'Ultimate. A great astral blade 14 tiles long: potency 560.', effects: [dmg(560), { kind: 'stagger', amount: 40 }] }),
];

// ── Ranger: Longbow (the Bowmaster) ────────────────────────────────────────────────────────
const arrow = (potency: number) => ({ delivery: { kind: 'projectile', speed: 30, radius: 0.35, range: 24, look: 'arrow' } as Delivery, potency });
const bwBasic = chain('bow', 'Quick Arrow', '➶', 95, [arrow(120), arrow(120), arrow(150)]);
const bwSkills: WeaponDef['skills'] = [
  def({ id: 'chargedShot', name: 'Charged Shot', glyph: '➹', hue: 55, slot: 'special', cooldown: 5, windup: 0.6, delivery: { kind: 'projectile', speed: 42, radius: 0.5, range: 28, pierce: true, look: 'arrow' }, description: 'Draw fully, then loose an arrow that pierces everything: potency 420.', effects: [dmg(420)] }),
  def({ id: 'volley', name: 'Volley', glyph: '⇊', hue: 85, slot: 'q', cooldown: 8, delivery: { kind: 'ground', radius: 4, range: 20, delay: 0.6 }, description: 'Arrows rain on your aim a moment later: potency 260.', effects: [dmg(260)] }),
  def({ id: 'snareTrap', name: 'Snare Trap', glyph: '⁂', hue: 40, slot: 'e', cooldown: 14, delivery: { kind: 'ground', radius: 2.8, range: 12 }, description: 'Snap a snare at your aim: potency 80, a 2.5s stun and a slow.', effects: [dmg(80), { kind: 'stun', duration: 2.5 }, { kind: 'status', status: 'slow', duration: 6, to: 'hit' }, { kind: 'stagger', amount: 25 }] }),
  def({ id: 'fanOfArrows', name: 'Fan of Arrows', glyph: '⋔', hue: 75, slot: 'r', cooldown: 9, delivery: { kind: 'projectile', speed: 28, radius: 0.35, range: 14, count: 5, spread: (50 * Math.PI) / 180, look: 'arrow' }, description: 'Five arrows in a fan: potency 140 each.', effects: [dmg(140)] }),
  def({ id: 'rainOfRuin', name: 'Rain of Ruin', glyph: '☔︎', hue: 45, slot: 'ult', cooldown: 40, delivery: { kind: 'ground', radius: 6, range: 20, delay: 1 }, description: 'Ultimate. Blacken the sky over your aim: potency 680 and bleeding.', effects: [dmg(680), { kind: 'status', status: 'bleed', duration: 9, to: 'hit', potency: 80 }] }),
];

// ── Ranger: Crossbow (the Arbalest) ────────────────────────────────────────────────────────
const bolt = (potency: number) => ({ delivery: { kind: 'projectile', speed: 34, radius: 0.35, range: 20, look: 'bolt' } as Delivery, potency });
const cbBasic = chain('crossbow', 'Bolt', '→', 30, [bolt(92), bolt(92), bolt(120)]);
const cbSkills: WeaponDef['skills'] = [
  def({ id: 'piercingBolt', name: 'Piercing Bolt', glyph: '⇛', hue: 35, slot: 'special', cooldown: 6, delivery: { kind: 'projectile', speed: 40, radius: 0.45, range: 24, pierce: true, look: 'bolt' }, description: 'A bolt that pierces every foe in line: potency 290 and slows.', effects: [dmg(290), { kind: 'status', status: 'slow', duration: 4, to: 'hit' }] }),
  def({ id: 'explosiveBolt', name: 'Explosive Bolt', glyph: '✸', hue: 20, slot: 'q', cooldown: 8, delivery: { kind: 'projectile', speed: 30, radius: 0.45, range: 20, explode: 3, look: 'bolt' }, description: 'A bolt that explodes: potency 300 around the impact, knocking foes back.', effects: [dmg(300), { kind: 'knockback', distance: 2 }, { kind: 'stagger', amount: 15 }] }),
  def({ id: 'tumbleShot', name: 'Tumble Shot', glyph: '↺', hue: 170, slot: 'e', cooldown: 9, iframes: 0.35, delivery: { kind: 'projectile', speed: 34, radius: 0.4, range: 20, look: 'bolt' }, description: 'Tumble 5 tiles back while firing: potency 220.', effects: [{ kind: 'move', mode: 'away', distance: 5 }, dmg(220)] }),
  def({ id: 'scattershot', name: 'Scattershot', glyph: '⋙', hue: 40, slot: 'r', cooldown: 10, delivery: arc(7, 70), description: 'Blast a cone of shrapnel: potency 280, knocking foes back.', effects: [dmg(280), { kind: 'knockback', distance: 3 }, { kind: 'stagger', amount: 15 }] }),
  def({ id: 'siegeBarrage', name: 'Siege Barrage', glyph: '⇶', hue: 25, slot: 'ult', cooldown: 35, delivery: { kind: 'projectile', speed: 32, radius: 0.4, range: 20, count: 9, spread: (30 * Math.PI) / 180, look: 'bolt' }, description: 'Ultimate. Nine bolts in a tight spread: potency 150 each.', effects: [dmg(150)] }),
];

// ── Duelist: Lance (the Dragoon) ───────────────────────────────────────────────────────────
const spBasic = combo('spear', 220, [
  { name: 'Lance Thrust', glyph: '↑', delivery: thrust(3.8, 1.4) },
  { name: 'Rising Talon', glyph: '⤴', delivery: sweep(4, 100) },
  { name: 'Haft Sweep', glyph: '⟲', delivery: sweep(4, 200) },
  { name: 'Fang Flurry', glyph: '⇶', delivery: thrust(4.4, 1.8) },
  { name: 'Wyrmfall', glyph: '⤓', delivery: thrust(4.8, 2.4) },
]);
const spSkills: WeaponDef['skills'] = [
  def({
    id: 'piercingThrust', name: 'Piercing Thrust', glyph: '⇑', hue: 225, slot: 'special', cooldown: 8, delivery: { kind: 'thrust', length: 8, width: 1.8, sight: true }, opening: { times: 2, own: { kind: 'winding' } }, description: 'Run your lance through every foe in sight in a line 8 tiles long: potency 400, and double on an open foe: one that is stunned, in the air, staggered or winding up a heavy attack or a spell (its cast bar shows).', effects: [dmg(400)],
    gleam: { plate: 'POWER', text: 'Potency 500 instead of 400, and still double on an open foe.', effects: [dmg(500)] },
  }),
  def({
    id: 'sweepingStrike', name: 'Sweeping Strike', glyph: '◠', hue: 215, slot: 'q', cooldown: 8, delivery: sweep(5, 200), description: 'Sweep your lance low through every foe within 5 tiles in front of you and take their legs from under them: potency 160 and a 1s stun, which leaves them open to Piercing Thrust. Builds a boss’s stagger.', effects: [dmg(160), { kind: 'stun', duration: 1, prone: true }, { kind: 'stagger', amount: 5 }],
    gleam: { plate: 'SHIELD', text: 'The haft comes round to guard you: a barrier of 12% of your max HP.', effects: [{ kind: 'barrier', pct: 0.12, to: 'self' }] },
  }),
  def({
    id: 'vaultStrike', name: 'Vault Strike', glyph: '⤒', hue: 205, slot: 'e', cooldown: 9, iframes: 0.4, delivery: { kind: 'leap', range: 7, radius: 2.5 }, description: 'Vault over the crowd, up to 7 tiles to your aim, untouchable on the way, and strike as you land: potency 180 to every foe within 2.5 tiles. A way in, and a way out.', effects: [dmg(180)],
    gleam: { plate: 'STUN', text: 'Stuns the foes where you land for 1.5s, and builds a boss’s stagger.', effects: [{ kind: 'stun', duration: 1.5 }] },
  }),
  def({
    id: 'wyrmsReach', name: 'Wyrm’s Reach', glyph: '⥉', hue: 250, slot: 'r', cooldown: 30, description: 'Your lance becomes a giant lance of light. For 6s your combo and Piercing Thrust reach 5 tiles further, and everything you do deals 15% more damage. It does not protect you.', effects: [{ kind: 'status', status: 'wyrmsReach', duration: 6, to: 'self' }],
    gleam: { plate: 'READY', text: 'Piercing Thrust is ready again at once.', effects: [{ kind: 'ready', skill: 'piercingThrust' }] },
  }),
  def({ id: 'skewer', name: 'Skewer', glyph: '⟿', hue: 240, slot: 'ult', cooldown: 35, iframes: 0.3, delivery: { kind: 'dash', distance: 9, width: 2 }, description: 'Ultimate. Charge 9 tiles, skewering everything: potency 680.', effects: [dmg(680), { kind: 'stagger', amount: 40 }] }),
];

// ── Duelist: Twin Blades (the Blademaster) ─────────────────────────────────────────────────
const mgBasic = combo('twin_blades', 0, [
  { name: 'Sabre Slash', glyph: '⟍', delivery: sweep(3.8, 150) },
  { name: 'Backhand Slash', glyph: '⟋', delivery: sweep(3.8, 150) },
  { name: 'Scissor Slash', glyph: '✕', delivery: sweep(3.8, 120) },
  { name: 'Cyclone Slash', glyph: '↻', delivery: { kind: 'self', radius: 3.8 } },
  { name: 'Twin Moons', glyph: '☾', delivery: sweep(4.1, 170) },
]);
const mgSkills: WeaponDef['skills'] = [
  def({
    id: 'executioner', name: 'Executioner', glyph: '✠', hue: 350, slot: 'special', cooldown: 8, windup: 0.4, walk: true, liveAim: true, delivery: thrust(5, 3), opening: { times: 2, own: { kind: 'below', hp: 0.5 } }, description: 'Raise both blades and bring them down in a cross on every foe in a broad line 5 tiles long: potency 450, and double on an open foe: one that is stunned, in the air, staggered or below half its health. Builds a boss’s stagger. You can walk while you wind up, and it falls toward your aim as it is by then.', effects: [dmg(450), { kind: 'stagger', amount: 25 }],
    gleam: { plate: 'SWIFT', text: 'It strikes at once, with no wind-up, and with potency 550 instead of 450. Still double on an open foe.', instant: true, effects: [dmg(550)] },
  }),
  def({
    id: 'galeturn', name: 'Galeturn', glyph: '◎', hue: 5, slot: 'q', cooldown: 8, spin: true, delivery: { kind: 'self', radius: 4.5 }, description: 'Spin so fast that the wind drags your foes in: potency 160 to every foe within 4.5 tiles, each drawn up to 3 tiles toward you and stunned for 1s, which leaves them open to Executioner. Builds a boss’s stagger.', effects: [dmg(160), { kind: 'pull', distance: 3 }, { kind: 'stun', duration: 1 }],
    gleam: { plate: 'LIFE', text: 'Heals you for 20% of the damage dealt.', effects: [{ kind: 'drain', pct: 0.2 }] },
  }),
  def({
    id: 'bladeLunge', name: 'Blademaster’s Lunge', glyph: '⇢', hue: 355, slot: 'e', cooldown: 9, again: 2, iframes: 0.25, delivery: { kind: 'dash', distance: 4, width: 2.2 }, description: 'Lunge 4 tiles through every foe in your path, untouchable on the way: potency 80 to each. Within 2s you can lunge once more, any way you like: on through them, or out.', effects: [dmg(80)],
    gleam: { plate: 'COMBO', text: 'Strike a foe and your combo goes on from its third hit, Scissor Slash: three swings to the next Gleam instead of five.', effects: [{ kind: 'combo', at: 2 }] },
  }),
  def({
    id: 'twinTempo', name: 'Twin Tempo', glyph: '⫽', hue: 345, slot: 'r', cooldown: 30, description: 'For 6s you attack twice as fast: a swing every 0.45s, and half the wind-up on Executioner and Cataclysm Blades. It does not protect you.', effects: [{ kind: 'status', status: 'twinTempo', duration: 6, to: 'self' }],
    gleam: { plate: 'LASTS', text: 'It lasts 8s instead of 6s.', effects: [{ kind: 'status', status: 'twinTempo', duration: 8, to: 'self' }] },
  }),
  def({ id: 'cataclysmBlade', name: 'Cataclysm Blades', glyph: '✹', hue: 10, slot: 'ult', cooldown: 40, windup: 0.6, spin: true, delivery: { kind: 'self', radius: 5.5 }, description: 'Ultimate. A ruinous spinning strike: potency 900 around you.', effects: [dmg(900), { kind: 'stagger', amount: 50 }] }),
];

// ── Duelist: Ember Blade (the Flame Warden) ────────────────────────────────────────────────
const fwBasic = combo('flame_sword', 22, [
  { name: 'Ember Slash', glyph: '⟋', delivery: sweep(2.8, 130) },
  { name: 'Searing Cut', glyph: '⟍', delivery: sweep(2.8, 130) },
  { name: 'Flare Thrust', glyph: '➟', delivery: thrust(2.9, 1.6) },
  { name: 'Ring of Fire', glyph: '◯', delivery: { kind: 'self', radius: 2.8 } },
  { name: 'Pyre Drop', glyph: '⤓', delivery: sweep(3.2, 180) },
]);
/** Burning, as the Meteor lights it: potency 60 every 3s. */
const burning = (duration: number): Effect => ({ kind: 'status', status: 'burning', duration, to: 'hit', potency: 60 });
/** Freshly lit by the Flame Warden's own fire, and open to Inferno Burst for as long as that lasts. */
const ablaze: Effect = { kind: 'status', status: 'ablaze', duration: ABLAZE, to: 'hit' };
const fwSkills: WeaponDef['skills'] = [
  def({
    id: 'infernoBurst', name: 'Inferno Burst', glyph: '✺', hue: 30, slot: 'special', cooldown: 8, delivery: { kind: 'ground', radius: 3, range: 2.5 }, opening: { times: 2, own: { kind: 'status', status: 'ablaze' } }, description: `Blow up the ground ahead of you: potency 450 to every foe within 3 tiles of the blast, and double on an open foe: one that is stunned, in the air, staggered or that you set on fire in the last ${ABLAZE}s.`, effects: [dmg(450)],
    gleam: { plate: 'SPREAD', text: 'Reaches 4.5 tiles instead of 3, with potency 500 instead of 450. Still double on an open foe.', delivery: { kind: 'ground', radius: 4.5, range: 2.5 }, effects: [dmg(500)] },
  }),
  def({
    id: 'blazingCrescent', name: 'Blazing Crescent', glyph: '☾', hue: 24, slot: 'q', cooldown: 8, delivery: { kind: 'projectile', speed: 22, radius: 0.9, range: 11, pierce: true, look: 'flame' }, description: 'Fling a crescent of flame through every foe in line, up to 11 tiles away: potency 100 to each. They burn for 6s and are slowed for 3s, and the fresh fire leaves them open to Inferno Burst. Builds a boss’s stagger.', effects: [dmg(100), burning(6), ablaze, { kind: 'status', status: 'slow', duration: 3, to: 'hit' }, { kind: 'stagger', amount: 20 }],
    gleam: { plate: 'WIDE', text: 'Twice as wide, and its fire burns for 12s instead of 6s.', delivery: { kind: 'projectile', speed: 22, radius: 1.8, range: 11, pierce: true, look: 'flame' }, effects: [burning(12)] },
  }),
  def({
    id: 'flashfire', name: 'Flashfire', glyph: '⇝', hue: 16, slot: 'e', cooldown: 9, iframes: 0.25, delivery: { kind: 'dash', distance: 7, width: 2.2 }, description: 'Dash 7 tiles in a streak of fire, untouchable on the way: potency 100 to every foe in your path. They burn for 6s, and the fresh fire leaves them open to Inferno Burst. A way in, and a way out.', effects: [dmg(100), burning(6), ablaze],
    gleam: { plate: 'SLIP', text: 'You leave your aggro behind in the smoke: 40% of it on every foe you dash through.', effects: [{ kind: 'shed', pct: 0.4 }] },
  }),
  def({
    id: 'kindle', name: 'Kindle', glyph: '♨', hue: 35, slot: 'r', cooldown: 30, description: 'Set your blade alight. For 6s every blow of yours flares for potency 50 more and sets the foe on fire, open to Inferno Burst. It does not protect you.', effects: [{ kind: 'status', status: 'kindle', duration: 6, to: 'self' }],
    gleam: { plate: 'SHARE', text: `For those 6s the blows of everyone else in the party within ${PARTY_EFFECT_RADIUS} tiles set foes on fire too. Only your own fire opens a foe to Inferno Burst.`, effects: [{ kind: 'status', status: 'embers', duration: 6, to: 'allies' }] },
  }),
  def({ id: 'firebeast', name: 'Firebeast', glyph: '♞', hue: 12, slot: 'ult', cooldown: 90, description: 'Ultimate. Flames engulf you and you become the Firebeast for 5s: no monster can hurt it, and its claws are all it has, potency 1000 a swipe to every foe within 3 tiles in front of it. Your other skills, the Elixir and rolls wait until it ends. Bloodrush and the Echo of Rhuin still raise the claws’ damage (use Bloodrush first); under Kindle they set foes on fire, but do not flare.', effects: [{ kind: 'status', status: 'firebeast', duration: 5, to: 'self' }] }),
];

/** The Firebeast's claw chain: the only attack it has (see FORMS). */
const fbClaws = chain(
  'firebeast',
  'Firebeast Claw',
  '⫻',
  12,
  [
    { delivery: arc(3, 220), potency: 1000 },
    { delivery: arc(3, 220), potency: 1000 },
    { delivery: arc(3, 240), potency: 1000 },
  ],
  'Only as the Firebeast: a raking claw through every foe within 3 tiles in front of it, one every 0.45s (under Kindle they set foes on fire, but do not flare). Bloodrush and the Echo of Rhuin still raise its damage.',
);

export const SKILLS: Record<string, SkillDef> = Object.fromEntries(skills.map((s) => [s.id, s]));

/** Two effects a Gleam treats as the same: it replaces the skill's with its own. */
const sameEffect = (a: Effect, b: Effect): boolean =>
  a.kind === b.kind && ('to' in a ? a.to : '') === ('to' in b ? b.to : '') && (a.kind === 'status' ? a.status : '') === (b.kind === 'status' ? b.status : '');

/** Every skill with a Gleam bonus, as it goes off when it gleams. */
const GLEAMED: Record<string, SkillDef> = Object.fromEntries(
  skills.flatMap((s) => {
    const g = s.gleam;
    if (!g) return [];
    // A Gleam is spent as the skill goes off: one that wound up first could lose it to a step aside.
    // A committed wind-up takes it at the press and holds it (PlayerCast.lit).
    if (s.windup > 0 && !g.instant && !s.commit) throw new Error(`${s.id} winds up, so its Gleam must make it instant`);
    const more = g.effects ?? [];
    const effects = [...s.effects.map((e) => more.find((m) => sameEffect(m, e)) ?? e), ...more.filter((m) => !s.effects.some((e) => sameEffect(m, e)))];
    return [[s.id, { ...s, effects, delivery: g.delivery ?? s.delivery, windup: g.instant ? 0 : s.windup }] as const];
  }),
);

/** The skill as it goes off while its user's weapon gleams: with its Gleam bonus, if it has one. */
export const gleamed = (skill: SkillDef): SkillDef => GLEAMED[skill.id] ?? skill;

/**
 * A transformation a status puts its bearer in (StatusDef.form): while it lasts the bearer's basic
 * attack is the form's own chain, swung every `interval` seconds whatever haste says, and nothing
 * else can be used.
 */
export interface FormDef {
  /** The status that holds the form, which is also the form's id. */
  status: string;
  name: string;
  basic: BasicAttack;
  /**
   * Seconds the form takes to take shape, from the moment it begins: flames engulf the hero for
   * the first half and the form emerges in the second. Its first blow waits for it.
   */
  emerge: number;
  /** Why a skill, the Elixir or a dodge roll is refused meanwhile. */
  refusal: string;
}

export const FORMS: Record<string, FormDef> = {
  firebeast: { status: 'firebeast', name: 'Firebeast', basic: { interval: 0.45, hits: fbClaws }, emerge: 0.8, refusal: 'The Firebeast only has its claws' },
};

export const WEAPONS: Record<string, WeaponDef> = Object.fromEntries(
  (
    [
      { id: 'tank_greatsword', role: 'tank', name: 'Greatsword', ranged: false, reach: 1, description: 'A dark knight’s greatsword: leap into the crowd, throw it into the air, parry its blows and give them all back at once, defy death, and spend your own blood on Ruination.', basic: { interval: 1.05, hits: tgBasic, combo: true }, skills: tgSkills },
      { id: 'sword_shield', role: 'tank', name: 'Sword & Shield', ranged: false, reach: 1, description: 'A paladin’s sword and shield: glide into the fight, blind your foes, burst the ground with light, shelter the party behind your shield, and flood the field with radiance.', basic: { interval: 1.05, hits: ssBasic, combo: true }, skills: ssSkills },
      { id: 'staff', role: 'mage', name: 'Staff', ranged: true, healer: true, reach: 9, description: 'The party’s lifeline: healing circles, a sanctuary, meteors and the power to raise the fallen.', basic: { interval: 0.55, hits: stBasic }, skills: stSkills },
      { id: 'mystic_sword', role: 'mage', name: 'Mystic Sword & Wand', ranged: false, reach: 1.2, description: 'A sword in one hand and a wand in the other: arcane slashes, lightning, wards and a healing sigil.', basic: { interval: 0.55, hits: msBasic }, skills: msSkills },
      { id: 'bow', role: 'ranger', name: 'Longbow', ranged: true, reach: 11, description: 'Long range and huge damage: charged shots, volleys, traps and a fan of arrows.', basic: { interval: 0.5, hits: bwBasic }, skills: bwSkills },
      { id: 'crossbow', role: 'ranger', name: 'Crossbow', ranged: true, reach: 9, description: 'Rapid bolts, explosive shots, a shrapnel blast and a tumble to escape danger.', basic: { interval: 0.36, hits: cbBasic }, skills: cbSkills },
      { id: 'spear', role: 'melee', name: 'Lance', ranged: false, reach: 2.4, description: 'A long lance: fast thrusts with long reach, a low sweep that takes foes off their feet, a vault, a giant lance of light and a skewering charge.', basic: { interval: 0.8, hits: spBasic, combo: true }, skills: spSkills },
      { id: 'twin_blades', role: 'melee', name: 'Twin Blades', ranged: false, reach: 1.4, description: 'A blade in each hand and a rhythm nobody can follow: sweeping slashes, a gale that drags foes in, an executioner’s cross-cut and swings at twice the pace.', basic: { interval: 0.9, hits: mgBasic, combo: true }, skills: mgSkills },
      { id: 'flame_sword', role: 'melee', name: 'Ember Blade', ranged: false, reach: 1.4, description: 'A blade that burns: quick cuts but the shortest reach of any Duelist, crescents of flame, a burning dash, blasts that tear through foes on fire, and the Firebeast within.', basic: { interval: 0.65, hits: fwBasic, combo: true }, skills: fwSkills },
    ] satisfies WeaponDef[]
  ).map((w) => [w.id, w]),
);

export const ROLES: Record<RoleId, RoleDef> = {
  tank: {
    id: 'tank',
    name: 'Tank',
    tagline: 'Hold the line',
    description: 'The only one who can take the monsters’ blows. Your attacks build three times the aggro, your skills hold it, and monsters cling to you, but in a long fight you need a healer. Two heroes: the Dark Knight with a greatsword, and the Guardian with sword, shield and light.',
    color: '#4f8dff',
    hp: 16000,
    mp: 0,
    stamina: 150,
    staminaRegen: 30,
    power: 170,
    healPower: 200,
    defense: 0.55,
    enmity: 3,
    speed: 5.7,
    heroes: ['darkKnight', 'guardian'],
    roleSkills: ['challenge', 'rallyingBulwark'],
  },
  mage: {
    id: 'mage',
    name: 'Mage',
    tagline: 'Spells to harm and heal',
    description: 'Offensive and healing spells. The Sage’s Staff keeps the party alive; the Spellblade fights up close with a mystic sword and a wand.',
    color: '#c77dff',
    hp: 6200,
    mp: 10000,
    stamina: 100,
    staminaRegen: 22,
    power: 260,
    healPower: 300,
    defense: 1,
    enmity: 1,
    speed: 6,
    heroes: ['sage', 'spellblade'],
    roleSkills: ['arcaneBlink', 'manaFont'],
  },
  ranger: {
    id: 'ranger',
    name: 'Ranger',
    tagline: 'Ranged glass cannon',
    description: 'High damage from afar, but fragile: low health and 15% more damage taken. Keep moving and keep your distance.',
    color: '#7dd96f',
    hp: 5200,
    mp: 0,
    stamina: 110,
    staminaRegen: 24,
    power: 290,
    healPower: 250,
    defense: 1.15,
    enmity: 1,
    speed: 6.4,
    heroes: ['arbalest', 'bowmaster'],
    roleSkills: ['vault', 'fieldDressing'],
  },
  melee: {
    id: 'melee',
    name: 'Duelist',
    tagline: 'Melee glass cannon',
    description: 'The highest damage in the party and the easiest to fall: low health and 20% more damage taken. Strike hard, dodge often. Three heroes: the Dragoon with a lance, the Blademaster with twin blades, and the Flame Warden with a burning blade and a beast inside.',
    color: '#ff7d5a',
    hp: 5600,
    mp: 0,
    stamina: 110,
    staminaRegen: 24,
    power: 320,
    healPower: 250,
    defense: 1.2,
    enmity: 1,
    speed: 6.4,
    heroes: ['dragoon', 'blademaster', 'flameWarden'],
    roleSkills: ['bloodrush', 'secondWind'],
  },
};

export function skillDef(id: string): SkillDef {
  const s = SKILLS[id];
  if (!s) throw new Error(`unknown skill ${id}`);
  return s;
}

/** The hotbar: basic attack, special, Q, E, R, ultimate, two role skills, Elixir, dodge. */
export function hotbarFor(role: RoleId, weaponId: string): string[] {
  const weapon = WEAPONS[weaponId];
  if (!weapon || weapon.role !== role) throw new Error(`weapon ${weaponId} is not a ${role} weapon`);
  return [weapon.basic.hits[0] as string, ...weapon.skills, ...ROLES[role].roleSkills, 'elixir', 'dodge'];
}

export const HOTBAR_KEYS = ['LMB', 'RMB', 'Q', 'E', 'R', 'F', '1', '2', '3', 'Space'];

export function isRole(role: unknown): role is RoleId {
  return typeof role === 'string' && role in ROLES;
}

export type HeroId = 'darkKnight' | 'guardian' | 'sage' | 'spellblade' | 'arbalest' | 'bowmaster' | 'dragoon' | 'blademaster' | 'flameWarden';

/**
 * A hero a player can pick once they have a role. Each carries one weapon of their own. A role may
 * have any number of heroes (RoleDef.heroes lists them).
 */
export interface HeroDef {
  id: HeroId;
  role: RoleId;
  /** The hero's name, as players see it. */
  name: string;
  /** The weapon the hero carries. */
  weapon: string;
}

export const HEROES: Record<HeroId, HeroDef> = {
  darkKnight: { id: 'darkKnight', role: 'tank', name: 'Dark Knight', weapon: 'tank_greatsword' },
  guardian: { id: 'guardian', role: 'tank', name: 'Guardian', weapon: 'sword_shield' },
  sage: { id: 'sage', role: 'mage', name: 'Sage', weapon: 'staff' },
  spellblade: { id: 'spellblade', role: 'mage', name: 'Spellblade', weapon: 'mystic_sword' },
  arbalest: { id: 'arbalest', role: 'ranger', name: 'Arbalest', weapon: 'crossbow' },
  bowmaster: { id: 'bowmaster', role: 'ranger', name: 'Bowmaster', weapon: 'bow' },
  dragoon: { id: 'dragoon', role: 'melee', name: 'Dragoon', weapon: 'spear' },
  blademaster: { id: 'blademaster', role: 'melee', name: 'Blademaster', weapon: 'twin_blades' },
  flameWarden: { id: 'flameWarden', role: 'melee', name: 'Flame Warden', weapon: 'flame_sword' },
};

/** Every hero, role by role, each role's in its own order. */
export const HERO_ORDER: HeroId[] = ROLE_ORDER.flatMap((role) => ROLES[role].heroes);

export function isHero(hero: unknown): hero is HeroId {
  return typeof hero === 'string' && Object.prototype.hasOwnProperty.call(HEROES, hero);
}

/** The hero a player has until they pick one: the role's first (the Mage's is the healer). */
export function defaultHero(role: RoleId): HeroId {
  return ROLES[role].heroes[0] as HeroId;
}

/** The hero asked for if it is one of the role's heroes; otherwise (unknown, missing or another role's) the role's default. */
export function heroFor(role: RoleId, hero: unknown): HeroId {
  return isHero(hero) && HEROES[hero].role === role ? hero : defaultHero(role);
}

/** The weapon a hero carries. */
export function weaponFor(hero: HeroId): string {
  return HEROES[hero].weapon;
}

/** The weapon a basic-attack skill belongs to. */
export function weaponOfBasic(skillId: string): string | null {
  const dot = skillId.indexOf('.basic');
  return dot > 0 ? skillId.slice(0, dot) : null;
}

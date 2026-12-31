/** Buffs and debuffs. Percentages add up per stack and across statuses, except where a status says `times`. */
import { ABLAZE } from '../constants.js';

export interface StatusDef {
  id: string;
  name: string;
  description: string;
  glyph: string;
  color: string;
  debuff: boolean;
  maxStacks?: number;
  /** +0.1 means the bearer deals 10% more damage. */
  dmgDealt?: number;
  /** -0.2 means the bearer takes 20% less damage; +0.25 is a vulnerability. */
  dmgTaken?: number;
  /**
   * What the bearer deals and takes is multiplied by these, after everything that adds up. So half
   * the damage is half of what would have landed, and half as much again is half of what would have
   * been dealt, whatever else the bearer has on them.
   */
  timesDealt?: number;
  timesTaken?: number;
  /** +0.3 means 30% faster movement. */
  speed?: number;
  /** 0.1 means attacks and skills recover 10% faster. */
  haste?: number;
  stun?: boolean;
  /** Ignores all damage (dodge rolls, vaults). */
  invulnerable?: boolean;
  /** Damage over time; the potency is stored on the applied status. */
  dot?: boolean;
  /** Heal over time; the potency is stored on the applied status. */
  hot?: boolean;
  /** Absorbs damage; the remaining amount is stored on the applied status. */
  barrier?: boolean;
  /** Fraction of damage dealt returned to the bearer as healing. */
  lifesteal?: number;
  /** Hidden from status bars (short technical states). */
  hidden?: boolean;
  /**
   * Keeps this share of every blow off the bearer (0.9 leaves a tenth), after all other mitigation
   * and before any barrier. What it has kept off so far is stored on the applied status, for the
   * bearer's reprisal (see Effect in classes.ts).
   */
  absorb?: number;
  /** Lifted off their feet: helpless as if stunned, and drawn in the air. */
  airborne?: boolean;
  /**
   * The chance (0.4 is 40%) that a blow or shot the bearer, a monster, aims at a hero misses: its
   * routine swings and shots, bolts, cleaves, a boss's attacks and tank-busters. What it lays on the
   * ground or on the whole party never misses. `missBoss` is the chance when the bearer is a boss.
   */
  miss?: number;
  missBoss?: number;
  /** Every other living hero within `radius` tiles of the bearer has this status for as long as they stay there. */
  aura?: { status: string; radius: number };
  /** On its back on the ground: helpless as if stunned, and drawn lying there. */
  prone?: boolean;
  /**
   * Every foe the bearer strikes catches fire: burning of this potency for this many seconds. `fresh`
   * is a status it has besides, for as long as the fire is new (the Flame Warden's own fire only).
   */
  ignite?: { potency: number; duration: number; fresh?: { status: string; duration: number } };
  /** Every blow the bearer lands, swing or skill, has this much more potency, no more of it on an open foe. A form's blows do not. */
  flare?: number;
  /** The bearer's swings and thrusts reach this many tiles further (see lengthened in classes.ts). */
  reach?: number;
  /**
   * A transformation (see FORMS in classes.ts): the bearer can only use the form's own basic attack.
   * Every other skill, role skill, the Elixir and the dodge roll are refused. Clients hear when it
   * starts and ends (status events).
   */
  form?: boolean;
  /** Takes no damage from monsters: their blows, shots, ground mechanics and damage over time. */
  monsterImmune?: boolean;
}

const list: StatusDef[] = [
  // General
  { id: 'evasion', name: 'Evasion', description: 'Rolling: untouchable for a moment.', glyph: '↷', color: '#bfe6ff', debuff: false, invulnerable: true, hidden: true },
  { id: 'barrier', name: 'Barrier', description: 'A ward absorbs incoming damage.', glyph: '◇', color: '#ffe08a', debuff: false, barrier: true },
  { id: 'vuln', name: 'Vulnerability Up', description: 'Struck by an avoidable attack: 25% more damage taken per stack.', glyph: '▼', color: '#ff5d5d', debuff: true, dmgTaken: 0.25, maxStacks: 4 },
  { id: 'weakness', name: 'Weakness', description: 'Recently revived: 25% less damage dealt.', glyph: '☓', color: '#b07cff', debuff: true, dmgDealt: -0.25 },
  { id: 'stun', name: 'Stunned', description: 'Unable to act or move.', glyph: '✶', color: '#ffd84a', debuff: true, stun: true },
  { id: 'airborne', name: 'Knocked Up', description: 'Thrown into the air: unable to act or move until it comes down.', glyph: '⇡', color: '#ffc27a', debuff: true, stun: true, airborne: true },
  { id: 'felled', name: 'Knocked Down', description: 'Swept off its feet: unable to act or move until it is up again.', glyph: '⤓', color: '#d9b8ff', debuff: true, stun: true, prone: true },
  { id: 'slow', name: 'Slowed', description: 'Movement is 35% slower.', glyph: '◒', color: '#9aa4ff', debuff: true, speed: -0.35 },
  { id: 'staggered', name: 'Staggered', description: 'Overwhelmed by crowd control: helpless for 4s and taking 25% more damage.', glyph: '✸', color: '#ffcf4a', debuff: true, stun: true, dmgTaken: 0.25 },
  { id: 'enrage', name: 'Enraged', description: 'Deals 15% more damage and acts faster.', glyph: '☄', color: '#ff3b3b', debuff: false, dmgDealt: 0.15, haste: 0.1 },
  { id: 'echo', name: 'Echo of Rhuin', description: 'Strengthened by past defeats: 10% more damage dealt and 10% less damage taken per stack.', glyph: '✧', color: '#ffe9a8', debuff: false, dmgDealt: 0.1, dmgTaken: -0.1, maxStacks: 3 },
  { id: 'rhuinWard', name: 'Ward of Rhuin', description: 'The party has no Staff healer: 15% less damage taken, and health slowly returns in combat.', glyph: '❂', color: '#ffd98a', debuff: false, dmgTaken: -0.15, hot: true },

  // Tank
  { id: 'parry', name: 'Parry', description: 'Blade raised: only 10% of every blow gets through, and the slash that follows gives back the rest.', glyph: '⟋', color: '#8fb8ff', debuff: false, absorb: 0.9 },
  { id: 'aloft', name: 'Aloft', description: 'High in the air, out of reach of everything.', glyph: '⇧', color: '#c9b3ff', debuff: false, invulnerable: true, hidden: true },
  { id: 'deathless', name: 'Deathless', description: 'No monster can hurt the bearer, whose attacks deal 50% more damage.', glyph: '♆', color: '#e0566f', debuff: false, monsterImmune: true, timesDealt: 1.5 },
  { id: 'unbound', name: 'Unbound', description: 'Deathless with a gleaming blade: 75% more damage dealt instead of 50%.', glyph: '✦', color: '#ff8a9c', debuff: false, timesDealt: 1.75 / 1.5 },
  { id: 'shieldsUp', name: 'Shield’s Up!', description: 'No monster can hurt the bearer, and every ally within 8 tiles takes 50% less damage.', glyph: '⛉', color: '#ffd76a', debuff: false, monsterImmune: true, aura: { status: 'sheltered', radius: 8 } },
  { id: 'sheltered', name: 'Sheltered', description: 'Close behind the Guardian’s shield: 50% less damage taken. Stay near.', glyph: '◈', color: '#ffe38a', debuff: false, timesTaken: 0.5 },
  { id: 'bulwark', name: 'Rallying Bulwark', description: 'Protected by the Tank’s rally: 20% less damage taken.', glyph: '⛨', color: '#9cc4ff', debuff: false, dmgTaken: -0.2 },
  { id: 'dazzled', name: 'Dazzled', description: 'Reeling from the Guardian’s light: 10% less damage dealt.', glyph: '✷', color: '#fff3b0', debuff: true, dmgDealt: -0.1 },
  { id: 'blinded', name: 'Blinded', description: 'Blinded by the Guardian’s light: 40% of the blows and shots it aims at heroes miss (20% for a boss).', glyph: '⊘', color: '#fffbe0', debuff: true, miss: 0.4, missBoss: 0.2 },

  // Mage
  { id: 'sanctuary', name: 'Sanctuary', description: 'Restoring health over time.', glyph: '❀', color: '#8dffb0', debuff: false, hot: true },
  { id: 'burning', name: 'Burning', description: 'Taking fire damage over time.', glyph: '♨', color: '#ff6a2a', debuff: true, dot: true },

  // Ranger
  { id: 'focus', name: 'Hunter’s Focus', description: '20% more damage dealt.', glyph: '◉', color: '#ffe066', debuff: false, dmgDealt: 0.2 },
  { id: 'bleed', name: 'Bleeding', description: 'Taking damage over time.', glyph: '♦', color: '#ff4f6d', debuff: true, dot: true },

  // Melee
  { id: 'bloodrush', name: 'Bloodrush', description: '25% more damage dealt, but 15% more damage taken.', glyph: '✪', color: '#ff5a3c', debuff: false, dmgDealt: 0.25, dmgTaken: 0.15 },
  { id: 'wyrmsReach', name: 'Wyrm’s Reach', description: 'A giant lance of light: the combo and Piercing Thrust reach 5 tiles further, and 15% more damage dealt.', glyph: '⥉', color: '#b79cff', debuff: false, reach: 5, dmgDealt: 0.15 },
  { id: 'twinTempo', name: 'Twin Tempo', description: 'Attacks twice as fast.', glyph: '⫽', color: '#ff5470', debuff: false, haste: 0.5 },
  { id: 'kindle', name: 'Kindle', description: 'Blade alight: every blow flares for potency 50 more and sets the foe on fire.', glyph: '♨', color: '#ff9a3c', debuff: false, flare: 50, ignite: { potency: 60, duration: 6, fresh: { status: 'ablaze', duration: ABLAZE } } },
  { id: 'embers', name: 'Shared Embers', description: 'The Flame Warden’s fire is on every blow: each foe struck burns.', glyph: '♨', color: '#ffb46b', debuff: false, ignite: { potency: 60, duration: 6 } },
  { id: 'ablaze', name: 'Ablaze', description: 'Freshly set on fire by the Flame Warden, and open to Inferno Burst.', glyph: '♨', color: '#ffb000', debuff: true, hidden: true },
  { id: 'firebeast', name: 'Firebeast', description: 'Transformed into the Firebeast: only its claws answer (potency 1000 a blow), and no monster can hurt it.', glyph: '♞', color: '#ff5a1f', debuff: false, form: true, monsterImmune: true },
];

export const STATUSES: Record<string, StatusDef> = Object.fromEntries(list.map((s) => [s.id, s]));

export function statusDef(id: string): StatusDef {
  const def = STATUSES[id];
  if (!def) throw new Error(`unknown status ${id}`);
  return def;
}

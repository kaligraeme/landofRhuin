/**
 * Which foes are open to your hero (OpeningDef in classes.ts), as far as the client can see. The
 * right-click slot and the marks on the ground both go by this, and it goes by the same rule the
 * server's damage does (isOpen), so a mark never promises a blow that then lands plain.
 */
import { PLAYER_RADIUS } from '../../shared/constants.js';
import { isOpen, lengthened, SKILLS, type SkillDef } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { dist } from '../../shared/geometry.js';
import type { EntitySnap } from '../../shared/protocol.js';

/**
 * The colour of an opening, wherever one shows: the ring at a foe's feet, the ring on the right-click
 * slot, the number of a blow that went in. A turquoise, which no other mark or number is: healing is a
 * leaf green, barriers and mana are blue, and gold and white already mean something of their own.
 */
export const OPEN_COLOR = '#22ecd2';

/** The hero's skill with an opening (a Duelist's right click), or null if none of theirs has one. */
export function openingOf(hotbar: readonly string[]): SkillDef | null {
  for (const id of hotbar) {
    const skill = SKILLS[id];
    if (skill?.opening) return skill;
  }
  return null;
}

/** Whether a foe, as its latest snapshot (EntitySnap) has it, is open to this skill now. The dead are not. */
export function isFoeOpen(skill: SkillDef, foe: { s?: [string, number, number][]; hp: number; mh: number; c?: unknown; d?: 1 }): boolean {
  if (!skill.opening || foe.d || foe.hp <= 0) return false;
  // Only a heavy blow comes with a cast in the snapshot; a routine swing does not.
  return isOpen(skill.opening, { statuses: (foe.s ?? []).map(([id]) => id), hp: foe.hp / foe.mh, winding: !!foe.c });
}

/** How far a skill can strike from where its user stands (tiles), if it is aimed right. */
export function reachOf(skill: SkillDef): number {
  const d = skill.delivery;
  switch (d.kind) {
    case 'arc':
      return d.radius + PLAYER_RADIUS;
    case 'thrust':
      return d.length;
    case 'self':
      return d.radius;
    case 'ground':
    case 'leap':
      return d.range + d.radius;
    case 'projectile':
      return d.range;
    case 'dash':
      return d.distance;
    default:
      return 0;
  }
}

/** A foe as the client knows it (ClientEntity in world.ts). */
interface SeenFoe {
  x: number;
  y: number;
  spawn: { radius: number };
  snap: Parameters<typeof isFoeOpen>[1];
}

/**
 * The foes open to this skill that it would reach from where you stand, whichever way you happen to
 * point. `me.s` are your statuses, for Wyrm's Reach carries a thrust further. What it gains it reaches
 * only by sight (`sees` says whether you have a foe in sight); within its usual reach it goes by
 * distance alone, as it ever does (struckBy in sim/combat.ts).
 */
export function openFoes<F extends SeenFoe>(skill: SkillDef, me: { x: number; y: number; s?: EntitySnap['s'] }, foes: Iterable<F>, sees: (foe: F) => boolean = () => true): F[] {
  const by = (me.s ?? []).reduce((n, [id]) => Math.max(n, STATUSES[id]?.reach ?? 0), 0);
  const reached = (s: SkillDef, foe: F): boolean => dist(me, foe) <= reachOf(s) + foe.spawn.radius && (!('sight' in s.delivery && s.delivery.sight) || sees(foe));
  const long = lengthened(skill, by);
  const found: F[] = [];
  for (const foe of foes) if (isFoeOpen(skill, foe.snap) && (reached(skill, foe) || (long !== skill && reached(long, foe)))) found.push(foe);
  return found;
}

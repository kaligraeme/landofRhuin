/**
 * Whether your own hero stands rooted in a wind-up they are committed to (SkillDef.commit: the Dark
 * Knight's parry, the great leap of Gravebreaker). The server refuses to walk a hero through one, so
 * the client must not predict a step either: from the moment the skill is sent, a round trip before
 * any snapshot tells of the wind-up, until it is over, the server refuses it, something interrupts
 * it, or a dodge roll breaks out of it.
 */
import { SKILLS } from '../../shared/content/classes.js';
import type { EntitySnap } from '../../shared/protocol.js';

/** Seconds to stand still for a wind-up the server has not confirmed. */
export const ROOT_CONFIRM_WAIT = 1;
/** Seconds after a roll for which snapshots may still show the wind-up it broke. Less than any such skill's cooldown. */
export const BROKEN_ECHO = 2;
/**
 * A skill this close to coming off cooldown is worth standing still for: by the time the server hears
 * of it, it may well be ready.
 */
export const ALMOST_READY = 0.3;

/** Whether a skill's wind-up roots its user. */
export const roots = (skill: string): boolean => !!SKILLS[skill]?.commit;

type Cast = EntitySnap['c'];

export class Rooted {
  /** Sent, and not yet in any snapshot. */
  private wait: { skill: string; until: number } | null = null;
  /** Rolled out of: what snapshots still say of it is old. */
  private broken: { skill: string; until: number } | null = null;

  /** The player sent a skill (client seconds), with this long left on its cooldown. Returns whether they stand still for it. */
  sent(skill: string, cooldown: number, now: number): boolean {
    if (!roots(skill) || cooldown > ALMOST_READY) return false;
    this.wait = { skill, until: now + ROOT_CONFIRM_WAIT };
    if (this.broken?.skill === skill) this.broken = null;
    return true;
  }

  /** The server refused a skill, or a roll ('dodge'): then the roll broke nothing. */
  refused(skill: string): void {
    if (skill === 'dodge') this.broken = null;
    else if (this.wait?.skill === skill) this.wait = null;
  }

  /** The server says something broke the player's wind-up off. */
  interrupted(): void {
    this.wait = null;
  }

  /** The player rolled, out of the wind-up in their latest snapshot or the one they had just asked for. */
  rolled(cast: Cast, now: number): void {
    const skill = this.wait?.skill ?? cast?.[4];
    if (skill && roots(skill)) this.broken = { skill, until: now + BROKEN_ECHO };
    this.wait = null;
  }

  /** The wind-up in a snapshot, unless it is one they have since rolled out of. */
  current(cast: Cast, now: number): Cast {
    return cast && this.broken?.skill === cast[4] && now < this.broken.until ? undefined : cast;
  }

  /** Whether they are rooted now, given the wind-up in their latest snapshot (server seconds), if any. */
  holds(cast: Cast, serverNow: number, now: number): boolean {
    const winding = this.current(cast, now);
    if (winding && roots(winding[4])) {
      if (this.wait?.skill === winding[4]) this.wait = null;
      return serverNow < winding[2];
    }
    return this.wait !== null && now < this.wait.until;
  }
}

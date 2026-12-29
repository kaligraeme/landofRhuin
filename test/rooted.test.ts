/**
 * The client stands still for a wind-up the server will not walk a hero through (the parry, the leap
 * of Gravebreaker), from the press until it is over, and not a moment longer: a step predicted
 * during one would only be snapped back.
 */
import { describe, expect, it } from 'vitest';
import { ALMOST_READY, BROKEN_ECHO, ROOT_CONFIRM_WAIT, Rooted, roots } from '../src/client/game/rooted.js';
import { SKILLS } from '../src/shared/content/classes.js';

/** A wind-up as a snapshot shows it, begun at `start` on the server's clock. */
const cast = (skill: string, start: number): [string, number, number, number, string] => [SKILLS[skill]!.name, start, start + SKILLS[skill]!.windup, 0, skill];

describe('a wind-up that roots you', () => {
  it('is one the user is committed to, and no other', () => {
    expect(Object.keys(SKILLS).filter(roots).sort()).toEqual(['gravebreaker', 'parry']);
    expect(roots('nonsense')).toBe(false);
    const r = new Rooted();
    expect(r.sent('luminaire', 0, 10)).toBe(false);
    expect(r.holds(cast('luminaire', 100), 100.1, 10.1)).toBe(false);
  });

  it('holds from the press, through the round trip, to its very end', () => {
    const r = new Rooted();
    expect(r.holds(undefined, 100, 10)).toBe(false);
    expect(r.sent('parry', 0, 10)).toBe(true);
    expect(r.holds(undefined, 100, 10.05)).toBe(true);
    const c = cast('parry', 100.1);
    expect(r.holds(c, 100.2, 10.2)).toBe(true);
    // Well past the time it would have waited for an answer.
    expect(r.holds(c, 103.05, 13.05)).toBe(true);
    // Over by the server's clock, though the last snapshot still shows it.
    expect(r.holds(c, 103.1, 13.1)).toBe(false);
    expect(r.holds(undefined, 103.2, 13.2)).toBe(false);
  });

  it('is not waited for when the skill is still cooling down, but is when it nearly is not', () => {
    const r = new Rooted();
    expect(r.sent('parry', ALMOST_READY + 0.01, 10)).toBe(false);
    expect(r.holds(undefined, 100, 10)).toBe(false);
    expect(r.sent('parry', ALMOST_READY - 0.01, 10)).toBe(true);
    expect(r.holds(undefined, 100, 10)).toBe(true);
  });

  it('is forgotten when the server refuses that skill, when something interrupts it, and if no answer comes', () => {
    const r = new Rooted();
    r.sent('parry', 0, 10);
    r.refused('gravebreaker');
    expect(r.holds(undefined, 100, 10.1)).toBe(true);
    r.refused('parry');
    expect(r.holds(undefined, 100, 10.1)).toBe(false);
    r.sent('parry', 0, 20);
    r.interrupted();
    expect(r.holds(undefined, 110, 20.1)).toBe(false);
    r.sent('parry', 0, 30);
    expect(r.holds(undefined, 120, 30 + ROOT_CONFIRM_WAIT - 0.01)).toBe(true);
    expect(r.holds(undefined, 120, 30 + ROOT_CONFIRM_WAIT)).toBe(false);
  });

  it('lets go at once for a roll, whatever the snapshots still say of it', () => {
    // Rolled out of one the snapshots show.
    const r = new Rooted();
    const c = cast('parry', 100);
    expect(r.holds(c, 101, 11)).toBe(true);
    r.rolled(c, 11);
    expect(r.holds(c, 101.05, 11.05)).toBe(false);
    expect(r.current(c, 11.05)).toBeUndefined();
    // Straight into the other: rooted again, in that one.
    expect(r.sent('gravebreaker', 0, 11.5)).toBe(true);
    expect(r.holds(c, 101.5, 11.5)).toBe(true);
    expect(r.holds(cast('gravebreaker', 101.6), 101.7, 11.7)).toBe(true);

    // Rolled out of one before any snapshot told of it.
    const early = new Rooted();
    early.sent('parry', 0, 10);
    early.rolled(undefined, 10.05);
    expect(early.holds(undefined, 100, 10.05)).toBe(false);
    expect(early.holds(cast('parry', 100.05), 100.1, 10.1)).toBe(false);
    // Long after, the next one counts, even one the client did not expect to be ready.
    expect(early.holds(cast('parry', 112), 112.1, 10.05 + BROKEN_ECHO)).toBe(true);
  });

  it('holds on when the server refuses the roll', () => {
    const r = new Rooted();
    const c = cast('parry', 100);
    r.rolled(c, 11);
    r.refused('dodge');
    expect(r.holds(c, 101.1, 11.1)).toBe(true);
  });

  it('forgets a wind-up it broke well before that skill can be used again', () => {
    for (const s of Object.values(SKILLS)) if (s.commit) expect(s.cooldown, s.id).toBeGreaterThan(BROKEN_ECHO);
  });
});

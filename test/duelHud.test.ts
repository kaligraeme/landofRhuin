/**
 * What the Duelists' skills show on the screen and how they answer the keys: openings on the
 * right-click slot and on the numbers, the Lunge's second use, presses that wait for the lock to end.
 */
import { describe, expect, it } from 'vitest';
import { isFoeOpen, openFoes, openingOf, reachOf } from '../src/client/game/openings.js';
import { gleamed, hotbarFor, SKILLS } from '../src/shared/content/classes.js';

const bar = (weapon: string): string[] => hotbarFor('melee', weapon);
type Snap = Parameters<typeof isFoeOpen>[1];
const foe = (o: Partial<Snap> = {}): Snap => ({ hp: 900, mh: 1000, ...o });

describe('openings', () => {
  it('every Duelist has one, on the right-click slot, and nobody else does', () => {
    for (const weapon of ['spear', 'twin_blades', 'flame_sword']) {
      expect(openingOf(bar(weapon))?.id, weapon).toBe(bar(weapon)[1]);
    }
    expect(openingOf(hotbarFor('tank', 'tank_greatsword'))).toBeNull();
    expect(openingOf(hotbarFor('ranger', 'bow'))).toBeNull();
    expect(openingOf([])).toBeNull();
  });

  it('a foe that is stunned, in the air, off its feet or staggered is open to all three', () => {
    for (const weapon of ['spear', 'twin_blades', 'flame_sword']) {
      const skill = openingOf(bar(weapon))!;
      for (const id of ['stun', 'airborne', 'felled', 'staggered']) expect(isFoeOpen(skill, foe({ s: [['slow', 2, 1], [id, 0.4, 1]] })), `${weapon} ${id}`).toBe(true);
      expect(isFoeOpen(skill, foe()), weapon).toBe(false);
      expect(isFoeOpen(skill, foe({ s: [['slow', 2, 1], ['burning', 5, 1]] })), weapon).toBe(false);
      expect(isFoeOpen(skill, foe({ s: [['stun', 1, 1]], hp: 0, d: 1 })), `${weapon}, dead`).toBe(false);
    }
  });

  it('each has their own besides: a cast bar, half its health, fresh fire', () => {
    const [thrust, cross, blast] = [SKILLS.piercingThrust!, SKILLS.executioner!, SKILLS.infernoBurst!];
    const winding = foe({ c: ['Cleave', 1, 3, 0, 'cleave'] });
    const low = foe({ hp: 499 });
    const lit = foe({ s: [['ablaze', 1.5, 1]] });
    expect([thrust, cross, blast].map((x) => isFoeOpen(x, winding))).toEqual([true, false, false]);
    expect([thrust, cross, blast].map((x) => isFoeOpen(x, low))).toEqual([false, true, false]);
    expect([thrust, cross, blast].map((x) => isFoeOpen(x, lit))).toEqual([false, false, true]);
    expect(isFoeOpen(cross, foe({ hp: 500 }))).toBe(false);
    // Any other skill has none.
    expect(isFoeOpen(SKILLS.galeturn!, foe({ s: [['stun', 1, 1]] }))).toBe(false);
  });

  it('count while they are in reach, to their edge, and further under Wyrm’s Reach as far as you can see', () => {
    const at = (x: number, y = 0) => ({ x, y, spawn: { radius: 0.5 }, snap: foe({ s: [['stun', 1, 1]] }) });
    const near = at(8.4);
    const far = at(0, 13.4);
    const beyond = at(-13.6);
    const plain = { x: 0, y: 0 };
    const long = { x: 0, y: 0, s: [['wyrmsReach', 3, 1]] as [string, number, number][] };
    const skill = SKILLS.piercingThrust!;
    expect(openFoes(skill, plain, [near, far, beyond])).toEqual([near]);
    expect(openFoes(skill, long, [near, far, beyond])).toEqual([near, far]);
    // Only the lengthened thrust minds walls.
    expect(openFoes(skill, plain, [near], () => false)).toEqual([near]);
    expect(openFoes(skill, long, [near, far], (f) => f === far)).toEqual([far]);
    // It is the weapon that grows, not a blast on the ground.
    expect(openFoes(SKILLS.infernoBurst!, long, [at(5.9), at(6.1)])).toHaveLength(1);
  });

  it('reach goes by how the skill is delivered, its Gleam’s wider one too', () => {
    expect(reachOf(SKILLS.piercingThrust!)).toBe(8);
    expect(reachOf(SKILLS.executioner!)).toBe(5);
    expect(reachOf(SKILLS.infernoBurst!)).toBe(5.5);
    expect(reachOf(gleamed(SKILLS.infernoBurst!))).toBe(7);
    expect(reachOf(SKILLS.sweepingStrike!)).toBeCloseTo(5);
    expect(reachOf(SKILLS.wyrmsReach!)).toBe(0);
  });
});

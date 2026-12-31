/**
 * The party's roles depend on each other: monsters hit too hard for anyone but a tank to stand in
 * front of them, and even a tank needs a healer to keep standing. The one exception lasts five
 * seconds: the Flame Warden's Firebeast, which no monster can hurt.
 */
import { describe, expect, it } from 'vitest';
import { taunt } from '../src/server/sim/aggro.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import { PLAYER_RADIUS } from '../src/shared/constants.js';
import { startAbility } from '../src/server/sim/mechanics.js';
import type { MobKind } from '../src/shared/content/monsters.js';
import type { Monster, Player } from '../src/server/sim/types.js';

const WEAPON: Record<string, [Seat['role'], string]> = {
  'Dark Knight': ['tank', 'tank_greatsword'],
  Guardian: ['tank', 'sword_shield'],
  Sage: ['mage', 'staff'],
  Spellblade: ['mage', 'mystic_sword'],
  Bowmaster: ['ranger', 'bow'],
  Arbalest: ['ranger', 'crossbow'],
  Dragoon: ['melee', 'spear'],
  Blademaster: ['melee', 'twin_blades'],
  'Flame Warden': ['melee', 'flame_sword'],
};

/**
 * Puts a pack on one hero, with everyone else out of the fight, and returns seconds until they fall
 * (or the limit). When the hero is not the tank, the tank is gone, so there is no one to run to. With
 * `waves`, the pack comes that many times, each three seconds after the last of the one before, as in
 * a room.
 */
function standAgainst(hero: string, pack: MobKind[], opts: { fight: boolean; healer?: boolean; seed?: number; limit?: number; noUltimate?: boolean; waves?: number }): { fell: number | null; won: boolean } {
  const [role, weapon] = WEAPON[hero] as [Seat['role'], string];
  const others = (['tank', 'mage', 'ranger', 'melee'] as Seat['role'][]).filter((r) => r !== role);
  const seats: Seat[] = [{ ownerId: null, name: hero, role, weapon }, ...others.map((r): Seat => ({ ownerId: null, name: r, role: r, weapon: r === 'tank' ? 'tank_greatsword' : r === 'mage' ? 'staff' : r === 'ranger' ? 'bow' : 'spear' }))];
  const inst = new Instance('t', seats, { seed: opts.seed ?? 1, countdown: 0 });
  inst.tick();
  const me = inst.players[0] as Player;
  me.botControlled = opts.fight;
  if (opts.noUltimate) me.cooldowns.set(me.hotbar[5] as string, 1e9);
  for (const o of inst.players.slice(1)) {
    // A Staff healer stays to help when asked; everyone else steps out of the fight.
    if (opts.healer && o.role === 'mage') continue;
    o.botControlled = false;
    o.x += 400;
    if (o.role === 'tank') inst.kill(o, null);
  }
  const set = (): Monster[] => {
    const wave = pack.map((k, i) => inst.spawnMob(k, me.x + 3 + (i % 3), me.y + (i - 2), 0, 1));
    for (const m of wave) {
      inst.engage(m);
      taunt(m, me);
    }
    return wave;
  };
  let mobs = set();
  let left = (opts.waves ?? 1) - 1;
  let next = Infinity;
  const limit = opts.limit ?? 120;
  let t = 0;
  while (!me.dead && t < limit && (left > 0 || mobs.some((m) => !m.dead))) {
    inst.tick();
    t += 0.05;
    if (left > 0 && next === Infinity && mobs.every((m) => m.dead)) next = t + 3;
    if (t < next) continue;
    mobs = set();
    left--;
    next = Infinity;
  }
  return { fell: me.dead ? t : null, won: left === 0 && mobs.every((m) => m.dead) };
}

describe('teamwork', () => {
  const pack: MobKind[] = ['brute', 'skirmisher', 'archer'];

  it('with a pack on them, damage dealers and mages fall in seconds; tanks last far longer', () => {
    const fell: Record<string, number> = {};
    for (const hero of Object.keys(WEAPON)) fell[hero] = standAgainst(hero, pack, { fight: false }).fell ?? Infinity;
    const others = Object.entries(fell).filter(([h]) => WEAPON[h]![0] !== 'tank');
    for (const [hero, t] of others) expect(t, hero).toBeLessThan(8);
    const longest = Math.max(...others.map(([, t]) => t));
    expect(fell['Dark Knight']).toBeGreaterThan(longest * 1.6);
    expect(fell.Guardian).toBeGreaterThan(longest * 1.6);
  });

  /** Sixty fights: a handful of seeds would not tell a lucky win from a hero who no longer needs a tank. */
  const sixty = Array.from({ length: 60 }, (_, i) => i + 1);
  /** The value this share of the way up a list: unlike its extremes, no one lucky fight decides it. */
  const at = (list: number[], share: number): number => [...list].sort((x, y) => x - y)[Math.floor((list.length - 1) * share)]!;

  it('fighting back does not save a damage dealer from a wave with no tank to hold it', () => {
    const wave: MobKind[] = ['brute', 'brute', 'skirmisher', 'archer', 'caster'];
    for (const hero of Object.keys(WEAPON).filter((h) => WEAPON[h]![0] !== 'tank')) {
      // The Flame Warden's Firebeast is the exception, below.
      const fights = sixty.map((seed) => standAgainst(hero, wave, { fight: true, seed, limit: 60, noUltimate: hero === 'Flame Warden' }));
      // The Blademaster, whose blows are the heaviest and who can stun and mend, wins about one in twelve; the Dragoon one in fifty; the Flame Warden none.
      expect(fights.filter((r) => r.won).length, `${hero}: won, of 60`).toBeLessThanOrEqual(hero === 'Blademaster' ? 9 : 2);
      const falls = fights.flatMap((r) => (r.fell === null ? [] : [r.fell]));
      expect(at(falls, 0.5), `${hero}: seconds to fall`).toBeLessThan(10);
      expect(at(falls, 0.9), `${hero}: seconds to fall, nine fights in ten`).toBeLessThan(18);
    }
  });

  it('the Firebeast carries the Flame Warden through a pack; on cooldown, he usually falls like any Duelist', () => {
    for (const seed of sixty) {
      const beast = standAgainst('Flame Warden', pack, { fight: true, seed, limit: 60 });
      expect(beast.won, `seed ${seed}`).toBe(true);
      expect(beast.fell, `seed ${seed}`).toBeNull();
    }
    const cooling = sixty.map((seed) => standAgainst('Flame Warden', pack, { fight: true, seed, limit: 60, noUltimate: true }));
    expect(cooling.filter((r) => r.won).length, 'won on cooldown, of 60').toBeLessThanOrEqual(22);
  });

  it('a tank can take a big pack for a while, but only a healer keeps it standing', () => {
    const big: MobKind[] = ['brute', 'brute', 'skirmisher', 'archer', 'caster'];
    // Few seeds would not tell a tenth from a third, so this counts a hundred.
    const seeds = Array.from({ length: 100 }, (_, i) => i + 1);
    // The Dark Knight gives back to every monster all that a wave deals him, and beats a single one
    // alone more often than not. But a room brings two or three, and the next finds him spent.
    for (const [hero, waves] of [['Dark Knight', 2], ['Guardian', 1]] as const) {
      const alone = seeds.map((seed) => standAgainst(hero, big, { fight: true, seed, waves }));
      expect(alone.filter((r) => r.won).length, `${hero}: fights won alone, of 100`).toBeLessThanOrEqual(12);
      expect(at(alone.flatMap((r) => (r.fell === null ? [] : [r.fell])), 0.1), `${hero}: seconds standing, nine fights in ten`).toBeGreaterThan(25);
      for (const seed of seeds.slice(0, 20)) {
        const helped = standAgainst(hero, big, { fight: true, healer: true, seed });
        expect(helped, `${hero}, with a healer, seed ${seed}`).toEqual({ fell: null, won: true });
      }
    }
    // With a healer he stands through the second wave too, nine times in ten.
    const helped = seeds.slice(0, 40).map((seed) => standAgainst('Dark Knight', big, { fight: true, healer: true, seed, waves: 2 }));
    expect(helped.filter((r) => r.won).length, 'two waves won with a healer, of 40').toBeGreaterThanOrEqual(34);
  });
});

describe('AI companions and tank-busters', () => {
  /**
   * An AI tank in front of a monster casting a tank-buster on it, and a Duelist standing still
   * behind the monster (`away`: nowhere near), in line with the tank's way through it. With `only`,
   * every other skill is on cooldown. Returns which skills the tank used, and how far from the
   * Duelist each one left it.
   */
  function busterOnTank(tankWeapon: string, seed: number, only?: string, away = false): { used: string[]; gaps: Map<string, number> } {
    const seats: Seat[] = [
      { ownerId: null, name: 'Tank', role: 'tank', weapon: tankWeapon },
      { ownerId: 'h2', name: 'Mage', role: 'mage', weapon: 'staff' },
      { ownerId: 'h3', name: 'Ranger', role: 'ranger', weapon: 'bow' },
      { ownerId: 'h4', name: 'Duelist', role: 'melee', weapon: 'spear' },
    ];
    const inst = new Instance('tb', seats, { seed, countdown: 0 });
    inst.tick();
    const [tank, mage, ranger, duelist] = inst.players as [Player, Player, Player, Player];
    mage.x += 400;
    ranger.x += 400;
    const hall = inst.plan.rooms[0]!.center;
    const brute = inst.spawnMob('brute', hall.x, hall.y, 0, 0);
    brute.hp = brute.maxHp = 1e9;
    brute.speed = 0;
    brute.autoInterval = 1e9;
    brute.mob = { ...brute.mob!, abilities: [] };
    inst.engage(brute);
    brute.autoNext = 1e9;
    taunt(brute, tank);
    tank.x = hall.x - 2.2;
    tank.y = hall.y;
    tank.maxHp = tank.hp = 1e9;
    duelist.x = hall.x + (away ? 400 : 3);
    duelist.y = hall.y;
    duelist.maxHp = duelist.hp = 1e9;
    if (only) for (const id of tank.hotbar) if (id !== only) tank.cooldowns.set(id, 1e9);
    startAbility(inst, brute, { id: 'crush', name: 'Crush', cast: 3, potency: 4800, pattern: { kind: 'tankbuster', radius: 3 } });
    const used: string[] = [];
    const gaps = new Map<string, number>();
    for (let i = 0; i < 2.9 * 20; i++) {
      brute.enmity.set(tank.id, 1e12);
      inst.tick();
      for (const ev of inst.drainEvents()) {
        if (ev.e !== 'act' || ev.i !== tank.id || ev.k !== 'sk' || !ev.s) continue;
        used.push(ev.s);
        gaps.set(ev.s, Math.hypot(tank.x - duelist.x, tank.y - duelist.y));
      }
    }
    return { used, gaps };
  }

  /**
   * An AI Duelist (not the tank) with a monster casting a tank-buster on him, and a player Mage
   * standing beside him. Returns whether he rolled, and who the buster struck.
   */
  function busterOnDuelist(weapon: string, seed: number): { rolled: boolean; struck: number[]; dead: boolean } {
    const seats: Seat[] = [
      { ownerId: 'h1', name: 'Tank', role: 'tank', weapon: 'tank_greatsword' },
      { ownerId: 'h2', name: 'Mage', role: 'mage', weapon: 'staff' },
      { ownerId: 'h3', name: 'Ranger', role: 'ranger', weapon: 'bow' },
      { ownerId: null, name: 'Duelist', role: 'melee', weapon },
    ];
    const inst = new Instance('tb', seats, { seed, countdown: 0 });
    inst.tick();
    const [tank, mage, ranger, duelist] = inst.players as [Player, Player, Player, Player];
    tank.x += 400;
    ranger.x += 400;
    // Not his ultimate: the Firebeast would make it harmless anyway.
    duelist.cooldowns.set(duelist.hotbar[5] as string, 1e9);
    const hall = inst.plan.rooms[0]!.center;
    const brute = inst.spawnMob('brute', hall.x, hall.y, 0, 0);
    brute.hp = brute.maxHp = 1e9;
    brute.speed = 0;
    brute.mob = { ...brute.mob!, abilities: [] };
    inst.engage(brute);
    brute.autoNext = 1e9;
    taunt(brute, duelist);
    duelist.x = hall.x - 2.2;
    duelist.y = hall.y;
    mage.x = duelist.x - 1.5;
    mage.y = duelist.y;
    mage.maxHp = mage.hp = 1e9;
    startAbility(inst, brute, { id: 'crush', name: 'Crush', cast: 3, potency: 4800, pattern: { kind: 'tankbuster', radius: 3 } });
    const struck = new Set<number>();
    let rolled = false;
    for (let i = 0; i < 3.5 * 20; i++) {
      brute.enmity.set(duelist.id, 1e12);
      inst.tick();
      for (const ev of inst.drainEvents()) {
        if (ev.e === 'dmg' && ev.n === 'Crush') struck.add(ev.t);
        if (ev.e === 'fx' && ev.k === 'roll' && ev.s === duelist.id) rolled = true;
      }
    }
    return { rolled, struck: [...struck], dead: duelist.dead };
  }

  /**
   * An AI Duelist on the far side of a tank who has a boss's buster on them, his place being behind
   * the boss, straight through it; he is kept where he is until `left` seconds before it lands.
   * Returns when he first swings, and whether the buster struck him.
   */
  function busterOnTheWay(weapon: string, seed: number, left: number): { swung: number; struck: boolean } {
    const seats: Seat[] = [
      { ownerId: 'h1', name: 'Tank', role: 'tank', weapon: 'tank_greatsword' },
      { ownerId: 'h2', name: 'Mage', role: 'mage', weapon: 'staff' },
      { ownerId: 'h3', name: 'Ranger', role: 'ranger', weapon: 'bow' },
      { ownerId: null, name: 'Duelist', role: 'melee', weapon },
    ];
    const inst = new Instance('tb', seats, { seed, countdown: 0 });
    inst.tick();
    const [tank, mage, ranger, duelist] = inst.players as [Player, Player, Player, Player];
    // The first boss, in the middle of its own arena, with nothing else about.
    const { bossId, plan } = inst.rooms.find((r) => r.bossId !== null)!;
    const boss = inst.monsters.get(bossId!)!;
    inst.monsters.clear();
    inst.monsters.set(boss.id, boss);
    inst.rooms.length = 0;
    // On foot: no skill to carry him over.
    for (const id of duelist.hotbar) duelist.cooldowns.set(id, 1e9);
    inst.engage(boss);
    boss.inIntro = false;
    const { x, y } = plan.center;
    const hold = (): void => {
      Object.assign(boss, { x, y, facing: 0, nextStepAt: 1e9, targetId: tank.id, power: 0, autoNext: 1e9 });
      boss.enmity.set(tank.id, 1e12);
      Object.assign(tank, { x: x + boss.radius + 1, y, hp: tank.maxHp });
      Object.assign(mage, { x: x + 3, y: y + 8 });
      Object.assign(ranger, { x: x - 3, y: y + 8 });
    };
    const start = inst.now;
    hold();
    startAbility(inst, boss, { id: 'crush', name: 'Crush', cast: 4, potency: 4800, pattern: { kind: 'tankbuster', radius: 2.5 } });
    let swung = Infinity;
    let struck = false;
    for (let i = 0; i < 4.5 * 20; i++) {
      hold();
      if (i === 0 || start + 4 - inst.now > left) Object.assign(duelist, { x: tank.x + 4.6, y });
      inst.tick();
      for (const ev of inst.drainEvents()) {
        if (ev.e === 'dmg' && ev.n === 'Crush' && ev.t === duelist.id) struck = true;
        if (ev.e === 'act' && ev.i === duelist.id && ev.k === 'atk') swung = Math.min(swung, inst.now - start);
      }
    }
    return { swung, struck };
  }

  it('a Duelist runs through a buster on the tank while there is time, and waits it out when there is not', () => {
    for (const weapon of ['spear', 'twin_blades', 'flame_sword']) {
      for (let seed = 1; seed <= 10; seed++) {
        const label = `${weapon}, seed ${seed}`;
        const early = busterOnTheWay(weapon, seed, 4);
        expect(early.struck, label).toBe(false);
        expect(early.swung, `${label}: seconds to the first swing`).toBeLessThan(3);
        for (const left of [0.5, 0.8, 1.1, 1.4]) expect(busterOnTheWay(weapon, seed, left).struck, `${label}, ${left}s left`).toBe(false);
      }
    }
  });

  it('a Duelist with a buster on him cannot outrun it: he rolls through it as it lands, the way that keeps it off the others', () => {
    for (const weapon of ['spear', 'twin_blades', 'flame_sword']) {
      for (const seed of [1, 2, 3]) {
        const label = `${weapon}, seed ${seed}`;
        const { rolled, struck, dead } = busterOnDuelist(weapon, seed);
        expect(rolled, label).toBe(true);
        expect(struck, label).toEqual([]);
        expect(dead, label).toBe(false);
      }
    }
  });

  it('a tank with a buster on it never dashes or leaps to where it would land on the heroes behind the boss', () => {
    // Straight through the monster would land the buster on the Duelist, with no time for him to step
    // out of it: they go another way and end up clear of him, or stay where they are.
    for (const [weapon, closer] of [
      ['tank_greatsword', 'dreadLeap'],
      ['sword_shield', 'dawnglide'],
    ] as const) {
      for (const seed of [1, 2, 3]) {
        const label = `${weapon}, seed ${seed}`;
        // With nobody behind it, straight at the monster is where they go.
        expect(busterOnTank(weapon, seed, closer, true).used, label).toContain(closer);
        const { used, gaps } = busterOnTank(weapon, seed, closer);
        // A glide still has a way to go that strikes the monster in passing; a leap has none.
        if (closer === 'dawnglide') expect(used, label).toContain(closer);
        if (used.includes(closer)) expect(gaps.get(closer), label).toBeGreaterThan(3 + PLAYER_RADIUS + 0.5);
      }
    }
  });

  it('a Dark Knight with a buster on him parries it', () => {
    for (const seed of [1, 2, 3]) expect(busterOnTank('tank_greatsword', seed).used, `seed ${seed}`).toContain('parry');
  });
});

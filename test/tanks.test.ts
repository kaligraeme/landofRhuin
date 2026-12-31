/**
 * The Tanks' four skills, one structure for both: Q strikes the crowd around them and holds it still,
 * the special weathers its blows (the Dark Knight parries them and gives them back; the Guardian
 * blinds whoever strikes them), E closes the gap, and R makes them untouchable for five seconds. And
 * the rules they brought: wind-ups the user is committed to, a parry that remembers, blows that
 * miss, foes in the air, and an aura.
 */
import { describe, expect, it } from 'vitest';
import { applyDamage, applyStatus, dealtBy, dodge, getStatus, isMonsterImmune, isStunned, missChance, spreadAuras, useSkill } from '../src/server/sim/combat.js';
import { surgeOf } from '../src/server/sim/aggro.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import { startAbility } from '../src/server/sim/mechanics.js';
import type { Monster, Player } from '../src/server/sim/types.js';
import { COMBO_HOLD, GLEAM_WINDOW } from '../src/shared/constants.js';
import { gleamed, SKILLS, WEAPONS, type Effect } from '../src/shared/content/classes.js';
import type { AbilityDef, MobKind, Pattern } from '../src/shared/content/monsters.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import { T_FLOOR, T_GATE, T_WALL } from '../src/shared/map.js';
import type { GameEvent, ServerMsg } from '../src/shared/protocol.js';

const DK = 'tank_greatsword';
const GUARDIAN = 'sword_shield';

interface Fight {
  inst: Instance;
  p: Player;
  /** The other three, well clear of the foes unless a test moves them. */
  others: Player[];
  foe: Monster;
  foes: Monster[];
}

/** A tank with foes that never die, move or strike of their own accord, in the middle of an open floor, and nobody playing for anyone. */
function fight(weapon: string, foes: { x: number; y?: number; kind?: MobKind | 'boss' }[] = [{ x: 2 }], tanks = 1): Fight {
  const seats: Seat[] = (['tank', 'mage', 'ranger', 'melee'] as const).map((role, i) => ({ ownerId: `h-${i}`, name: role, role, weapon: { tank: weapon, mage: 'staff', ranger: 'bow', melee: 'spear' }[role] }));
  if (tanks > 1) seats[3] = { ownerId: 'h-3', name: 'second', role: 'tank', weapon };
  const inst = new Instance('tanks', seats, { seed: 7, countdown: 0 });
  inst.tick();
  const { map } = inst;
  const c = { x: Math.floor(map.w / 2) + 0.5, y: Math.floor(map.h / 2) + 0.5 };
  for (let y = Math.floor(c.y) - 14; y <= c.y + 14; y++) for (let x = Math.floor(c.x) - 26; x <= c.x + 26; x++) if (x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1) map.tiles[y * map.w + x] = T_FLOOR;
  const boss = [...inst.monsters.values()].find((m) => m.kind === 'boss')!;
  inst.monsters.clear();
  inst.rooms.length = 0;
  const p = inst.players[0]!;
  p.x = c.x;
  p.y = c.y;
  const others = inst.players.slice(1);
  others.forEach((o, i) => {
    o.x = c.x - 11;
    o.y = c.y - 2 + i * 2;
  });
  const placed = foes.map((f) => {
    const m = f.kind === 'boss' ? boss : inst.spawnMob(f.kind ?? 'brute', 0, 0, 0, 0);
    inst.monsters.set(m.id, m);
    Object.assign(m, { x: c.x + f.x, y: c.y + (f.y ?? 0), hp: 1e9, maxHp: 1e9, speed: 0 });
    inst.engage(m);
    // They strike only when a test has them strike.
    Object.assign(m, { autoNext: 1e9, nextStepAt: 1e9, mob: m.mob && { ...m.mob, abilities: [] } });
    return m;
  });
  const foe = placed[0]!;
  p.aim = { x: foe.x, y: foe.y };
  inst.drainEvents();
  return { inst, p, others, foe, foes: placed };
}

const ticks = (f: Fight, n: number): void => {
  for (let i = 0; i < n; i++) f.inst.tick();
};
const run = (f: Fight, seconds: number): void => ticks(f, Math.round(seconds * 20));
/** Uses a skill at once, whatever its cooldown, toward the aim. */
function use(f: Fight, id: string, aim = f.p.aim): void {
  f.p.lockUntil = 0;
  f.p.cooldowns.delete(id);
  expect(useSkill(f.inst, f.p, id, aim), id).toBeNull();
}
/** A blow that comes to exactly `amount` on the tank after the armour, and nothing else. */
const blow = (f: Fight, amount: number, from: Monster = f.foe): number => applyDamage(f.inst, from, f.p, amount / f.p.defense, { name: 'Blow' });
const gleam = (f: Fight): void => void (f.p.gleamUntil = f.inst.now + GLEAM_WINDOW);
const damageTo = (evs: GameEvent[], id: number): number[] => evs.flatMap((ev) => (ev.e === 'dmg' && ev.t === id ? [ev.v] : []));
const ability = (pattern: Pattern, over: Partial<AbilityDef> = {}): AbilityDef => ({ id: 'x', name: 'Test', cast: 0.05, potency: 100, pattern, ...over });

describe('the Tanks’ skills', () => {
  it('share one structure, slot by slot', () => {
    const [dk, guardian] = [DK, GUARDIAN].map((w) => WEAPONS[w]!.skills.slice(0, 4).map((id) => SKILLS[id]!));
    expect(dk!.map((s) => s.name)).toEqual(['Parry', 'Gravebreaker', 'Dread Leap', 'Deathless']);
    expect(guardian!.map((s) => s.name)).toEqual(['Flash', 'Dawnbreak', 'Dawnglide', 'Shield’s Up!']);
    const [q, , e, r] = [1, 0, 2, 3];
    for (const kit of [dk!, guardian!]) {
      // Q strikes all around and holds the foes still for a second; E closes the gap; R lasts five seconds.
      expect(kit[q]!.delivery).toEqual({ kind: 'self', radius: 4.5 });
      expect(kit[q]!.effects).toContainEqual({ kind: kit === dk ? 'knockup' : 'stun', duration: 1 });
      expect(['leap', 'dash']).toContain(kit[e]!.delivery.kind);
      const [guard] = kit[r]!.effects as Extract<Effect, { kind: 'status' }>[];
      expect(guard).toMatchObject({ kind: 'status', duration: 5, to: 'self' });
      expect(STATUSES[guard!.status]!.monsterImmune).toBe(true);
      // And the two that strike build a great deal of aggro.
      for (const s of [kit[q]!, kit[e]!]) expect((s.aggro ?? 1) > 2 || s.effects.some((x) => x.kind === 'aggro'), s.name).toBe(true);
    }
    expect(dk![r]!.cooldown).toBe(guardian![r]!.cooldown);
    expect(STATUSES.deathless!.timesDealt).toBe(1.5);
    expect(STATUSES[STATUSES.shieldsUp!.aura!.status]!.timesTaken).toBe(0.5);
    expect(SKILLS.parry).toMatchObject({ windup: 3, commit: true });
    expect(STATUSES.parry!.absorb).toBe(0.9);
  });

  it('say their numbers in their tooltips', () => {
    const says: Record<string, string[]> = {
      parry: ['3s', 'only 10%', 'equal to everything the parry kept off you', `4.5 tiles`],
      gravebreaker: ['0.6s', 'potency 240', '4.5 tiles', '1s'],
      dreadLeap: ['8 tiles', 'potency 180', '3 tiles'],
      deathless: ['5s', '50% more damage'],
      flash: ['6s', '8 tiles', '40%', '20% for a boss'],
      dawnbreak: ['potency 230', '4.5 tiles', '1s stun'],
      dawnglide: ['8 tiles', 'potency 180'],
      shieldsUp: ['5s', '8 tiles', '50% less damage'],
    };
    for (const [id, words] of Object.entries(says)) for (const w of words) expect(SKILLS[id]!.description, id).toContain(w);
    expect(STATUSES.blinded!.description).toContain(`${STATUSES.blinded!.miss! * 100}%`);
    expect(STATUSES.blinded!.description).toContain(`${STATUSES.blinded!.missBoss! * 100}% for a boss`);
    expect(STATUSES.shieldsUp!.description).toContain(`${STATUSES.shieldsUp!.aura!.radius} tiles`);
  });

  it('leave nothing behind of the ones they replaced', () => {
    for (const id of ['stalwartCharge', 'eclipse', 'drain', 'aegis', 'mend']) expect(SKILLS[id], id).toBeUndefined();
    for (const id of ['stalwart', 'aegis', 'radiantGuard']) expect(STATUSES[id], id).toBeUndefined();
  });
});

describe('a wind-up the user is committed to', () => {
  const COMMITTED = Object.values(SKILLS).filter((s) => s.commit);

  it('is the parry’s and the great leap’s', () => {
    expect(COMMITTED.map((s) => s.id).sort()).toEqual(['gravebreaker', 'parry']);
    for (const s of COMMITTED) {
      expect(s.windup).toBeGreaterThan(0);
      for (const d of s.during!) expect(STATUSES[d.status], `${s.id} -> ${d.status}`).toBeDefined();
    }
  });

  for (const skill of COMMITTED) {
    const held = skill.during!.map((d) => d.status);
    const n = Math.round(skill.windup * 20);
    const holds = (f: Fight): boolean => held.every((id) => !!getStatus(f.p, id));
    const freed = (f: Fight): boolean => f.p.cast === null && held.every((id) => !getStatus(f.p, id));

    describe(skill.name, () => {
      it(`lasts ${skill.windup}s to the tick, its status with it, whatever haste says, and is paid for at the press`, () => {
        for (const hasted of [false, true]) {
          const f = fight(DK);
          if (hasted) applyStatus(f.inst, f.p, 'twinTempo', 60, f.p.id);
          use(f, skill.id);
          const pressed = f.inst.now;
          const act = f.inst.drainEvents().find((ev) => ev.e === 'act');
          expect(act).toMatchObject({ s: skill.id, d: skill.windup });
          expect(f.p.cooldowns.get(skill.id)).toBe(pressed + skill.cooldown);
          for (let i = 1; i < n; i++) {
            f.inst.tick();
            expect(holds(f) && !!f.p.cast, `tick ${i} of ${n}`).toBe(true);
          }
          f.inst.tick();
          expect(freed(f)).toBe(true);
          // Its cooldown has been running since the press.
          expect(f.p.cooldowns.get(skill.id)).toBe(pressed + skill.cooldown);
        }
      });

      it('roots the user: they turn and aim but do not walk, and only a client that walks on is put back', () => {
        const f = fight(DK);
        use(f, skill.id);
        const { x, y, epoch } = f.p;
        const move = (dx: number, face = 1): void => f.inst.handleMove(f.p, x + dx, y, face, f.p.epoch, { x: x - 3, y: y + 1 }, false);
        // A client that knows stands still and only turns.
        move(0, 2);
        expect(f.p.facing).toBe(2);
        expect(f.p.aim).toEqual({ x: x - 3, y: y + 1 });
        // A last step was on its way when it learned: refused, but it is not thrown about for it.
        move(0.3, 2.5);
        expect(f.p).toMatchObject({ x, y, epoch, facing: 2.5 });
        // One that keeps walking is told where it stands.
        move(0.8);
        expect(f.p).toMatchObject({ x, y, epoch: epoch + 1 });
        f.inst.tick();
        expect(f.p.cast).not.toBeNull();
        // Done, they walk again, from where they stood.
        ticks(f, n - 1);
        expect(f.p.cast).toBeNull();
        move(0.3);
        expect(f.p.x).toBeCloseTo(x + 0.3, 5);
        expect(f.p.epoch).toBe(epoch + 1);
      });

      it('leaves nothing else to do meanwhile: no other skill, no swing', () => {
        const f = fight(DK);
        use(f, skill.id);
        f.p.attacking = true;
        f.p.lockUntil = 0;
        for (const id of f.p.hotbar.slice(1, 9)) expect(useSkill(f.inst, f.p, id, f.foe), id).toBe('Already winding up');
        f.inst.drainEvents();
        ticks(f, n - 1);
        expect(f.inst.drainEvents().filter((ev) => ev.e === 'act' && ev.i === f.p.id)).toEqual([]);
      });

      it('keeps their place in the combo waiting: its seconds stop for as long as they are rooted, and no longer', () => {
        const f = fight(DK);
        const step = (): number => f.inst.meSnap(f.p).chain;
        const swing = (): void => {
          f.p.attacking = true;
          for (let i = 0; i < 40 && step() === was; i++) f.inst.tick();
          f.p.attacking = false;
        };
        const was = step();
        swing();
        expect(step()).toBe(1);
        run(f, 1);
        const left = f.p.chainResetAt - f.inst.now;
        use(f, skill.id);
        ticks(f, n);
        expect(f.p.cast).toBeNull();
        expect(step()).toBe(1);
        expect(f.p.chainResetAt - f.inst.now).toBeGreaterThan(left - 0.11);
        expect(f.p.chainResetAt - f.inst.now).toBeLessThanOrEqual(left + 1e-6);
        // Broken off, it has waited only for the time they were at it.
        use(f, skill.id);
        ticks(f, 4);
        dodge(f.inst, f.p, 0, 1);
        expect(f.p.chainResetAt - f.inst.now).toBeLessThanOrEqual(left + 1e-6);
        run(f, COMBO_HOLD);
        expect(step()).toBe(0);
        // A place already lost does not come back.
        use(f, skill.id);
        ticks(f, n);
        expect(step()).toBe(0);
      });

      // (In the air a shockwave passes beneath him: see Gravebreaker.)
      if (skill.id === 'parry') it('is not broken by what throws the user about', () => {
        const f = fight(DK);
        use(f, skill.id);
        f.inst.tick();
        startAbility(f.inst, f.foe, ability({ kind: 'knockback', distance: 6 }));
        const { x } = f.p;
        ticks(f, 2);
        expect(Math.abs(f.p.x - x)).toBeGreaterThan(3);
        expect(holds(f) && !!f.p.cast).toBe(true);
      });

      for (const [how, broken] of [
        ['a dodge roll', (f: Fight) => expect(dodge(f.inst, f.p, 0, 1)).toBeNull()],
        ['a stun', (f: Fight) => applyStatus(f.inst, f.p, 'stun', 1, f.foe.id)],
        ['a fall', (f: Fight) => f.inst.kill(f.p, f.foe)],
      ] as const) {
        it(`is broken by ${how}: the skill is lost with what it held, the cooldown is not given back`, () => {
          const f = fight(DK);
          gleam(f);
          use(f, skill.id);
          expect(f.p.cast?.lit).toBe(true);
          const ready = f.p.cooldowns.get(skill.id);
          f.inst.tick();
          blow(f, 1000);
          broken(f);
          f.inst.tick();
          expect(freed(f)).toBe(true);
          expect(f.p.cooldowns.get(skill.id)).toBe(ready);
          expect(f.p.gleamUntil).toBe(-1);
          f.inst.drainEvents();
          ticks(f, n + 5);
          // Nothing lands on anyone, and nothing of it is left on him.
          expect(damageTo(f.inst.drainEvents(), f.foe.id)).toEqual([]);
          expect(freed(f)).toBe(true);
          expect(f.inst.meSnap(f.p).absorbed).toBeUndefined();
        });
      }

      it('ends with a wipe', () => {
        const f = fight(DK);
        use(f, skill.id);
        f.inst.tick();
        for (const o of [...f.others, f.p]) f.inst.kill(o, null);
        run(f, 6);
        expect(f.p.dead).toBe(false);
        expect(f.inst.wipes).toBe(1);
        expect(freed(f)).toBe(true);
        expect(f.p.cooldowns.size).toBe(0);
      });

      it('takes the Gleam at the press, once, and the bonus is there when it goes off', () => {
        const f = fight(DK);
        const lit = (evs: GameEvent[]): unknown[] => evs.flatMap((ev) => (ev.e === 'act' && ev.i === f.p.id ? [ev.g] : []));
        gleam(f);
        use(f, skill.id);
        expect(f.inst.meSnap(f.p).gleam).toBeUndefined();
        // The Gleam's time runs out while he is still at it (the parry's three seconds and more).
        f.p.gleamUntil = -1;
        ticks(f, n);
        expect(lit(f.inst.drainEvents())).toEqual([1]);
        const bonus = skill.id === 'parry' ? isStunned(f.foe) : f.foe.x - f.p.x < 2;
        expect(bonus).toBe(true);
        f.foe.statuses = [];
        f.foe.x = f.p.x + 4;
        run(f, 0.5);
        use(f, skill.id);
        ticks(f, n);
        expect(lit(f.inst.drainEvents())).toEqual([undefined]);
        expect(getStatus(f.foe, 'stun')).toBeUndefined();
        expect(f.foe.x - f.p.x).toBe(4);
      });
    });
  }

  it('changes nothing for the others: a step aside still breaks them, and haste still hurries them', () => {
    const f = fight(GUARDIAN);
    use(f, 'luminaire');
    f.p.x += 1;
    f.inst.tick();
    expect(f.p.cast).toBeNull();
    // Refused before it went off, it was never paid for.
    expect(f.p.cooldowns.has('luminaire')).toBe(false);
    applyStatus(f.inst, f.p, 'twinTempo', 60, f.p.id);
    use(f, 'luminaire');
    expect(f.p.cast!.end - f.p.cast!.start).toBeCloseTo(0.6 * 0.5, 5);
  });
});

describe('Gravebreaker', () => {
  it('cannot be touched in the air, by blow or by ground, and comes down in one piece', () => {
    const f = fight(DK);
    use(f, 'gravebreaker');
    f.inst.drainEvents();
    expect(blow(f, 5000)).toBe(0);
    startAbility(f.inst, f.foe, ability({ kind: 'puddles', radius: 3 }, { potency: 5000 }));
    ticks(f, 3);
    expect(f.p.hp).toBe(f.p.maxHp);
    expect(getStatus(f.p, 'vuln')).toBeUndefined();
    const evs = f.inst.drainEvents();
    expect(evs.filter((ev) => ev.e === 'fx' && ev.k === 'evade' && ev.t === f.p.id)).toHaveLength(2);
    ticks(f, 9);
    expect(blow(f, 5000)).toBe(5000);
  });

  it('lets a shockwave pass beneath him: he comes down where he leapt from', () => {
    const f = fight(DK);
    const { x, y } = f.p;
    use(f, 'gravebreaker');
    f.inst.tick();
    startAbility(f.inst, f.foe, ability({ kind: 'knockback', distance: 6 }));
    ticks(f, 11);
    expect(f.p.cast).toBeNull();
    expect({ x: f.p.x, y: f.p.y }).toEqual({ x, y });
    expect(damageTo(f.inst.drainEvents(), f.foe.id)).toHaveLength(1);
  });

  it('strikes what is around him as he lands, not what was when he leapt', () => {
    const f = fight(DK, [{ x: 3 }, { x: -9 }]);
    const [leaves, comes] = f.foes as [Monster, Monster];
    use(f, 'gravebreaker');
    leaves.x += 6;
    comes.x += 6;
    ticks(f, 12);
    const evs = f.inst.drainEvents();
    expect(damageTo(evs, leaves.id)).toHaveLength(0);
    expect(damageTo(evs, comes.id)).toHaveLength(1);
    expect(evs).toContainEqual(expect.objectContaining({ e: 'fx', k: 'burst', s: f.p.id, r: 4.5 }));
  });

  it('throws foes into the air for a second: they neither move nor act, and their spells break off', () => {
    const f = fight(DK, [{ x: 3, kind: 'brute' }]);
    f.foe.speed = 4;
    f.foe.autoInterval = 0.5;
    f.foe.enmity.set(f.others[0]!.id, 1e9);
    startAbility(f.inst, f.foe, ability({ kind: 'raidwide' }, { cast: 5 }));
    f.foe.cast = { ability: ability({ kind: 'raidwide' }), name: 'Spell', start: f.inst.now, end: f.inst.now + 5, telegraphs: [], targetId: null };
    use(f, 'gravebreaker');
    ticks(f, 12);
    expect(getStatus(f.foe, 'airborne')!.expires - f.inst.now).toBeCloseTo(1, 5);
    expect(STATUSES.airborne).toMatchObject({ airborne: true, stun: true, debuff: true });
    expect(f.foe.cast).toBeNull();
    expect(f.inst.telegraphs.size).toBe(0);
    const told = f.inst.drainEvents();
    expect(told).toContainEqual({ e: 'interrupt', i: f.foe.id });
    // A crowd's plain swings are not worth a line each.
    expect(told.filter((ev) => ev.e === 'log')).toEqual([]);
    const { x, y } = f.foe;
    f.foe.autoNext = 0;
    ticks(f, 19);
    expect({ x: f.foe.x, y: f.foe.y, cast: f.foe.cast }).toEqual({ x, y, cast: null });
    expect(getStatus(f.foe, 'airborne')).toBeDefined();
    ticks(f, 4);
    expect(getStatus(f.foe, 'airborne')).toBeUndefined();
    expect(f.foe.x).not.toBe(x);
  });

  it('leaves them to be struck as hard as ever while they are up', () => {
    const f = fight(DK);
    const struck = (): number => applyDamage(f.inst, f.p, f.foe, 1000);
    const before = struck();
    applyStatus(f.inst, f.foe, 'airborne', 1, f.p.id);
    expect(struck()).toBe(before);
  });

  it('never lifts a boss, whose stagger builds instead, nor a foe no stun holds', () => {
    const f = fight(DK, [{ x: 3.5, kind: 'boss' }]);
    const at = { x: f.foe.x, y: f.foe.y };
    f.foe.staggerMax = 1e6;
    use(f, 'gravebreaker');
    ticks(f, 12);
    expect(f.foe.statuses).toEqual([]);
    // 15 for the second in the air it is spared and 20 of its own, less a tick's fading.
    expect(f.foe.stagger).toBeCloseTo(35 - 0.2, 5);
    f.foe.staggerMax = 40;
    f.p.gleamUntil = f.inst.now + 4;
    use(f, 'gravebreaker');
    ticks(f, 12);
    expect(getStatus(f.foe, 'staggered')).toBeDefined();
    expect({ x: f.foe.x, y: f.foe.y }).toEqual(at);

    for (const kind of ['elite', 'sentry'] as const) {
      const g = fight(DK, [{ x: 3, kind }]);
      const cast = { ability: ability({ kind: 'raidwide' }), name: 'Spell', start: g.inst.now, end: g.inst.now + 5, telegraphs: [], targetId: null };
      g.foe.cast = cast;
      gleam(g);
      use(g, 'gravebreaker');
      ticks(g, 12);
      expect(g.foe.hp, kind).toBeLessThan(g.foe.maxHp);
      expect(g.foe.statuses, kind).toEqual([]);
      expect(g.foe.cast, kind).toBe(cast);
      expect(g.foe.x - g.p.x, kind).toBe(3);
    }
  });
});

describe('the parry', () => {
  it('lets a tenth of every blow through and gives all the rest back, the whole of it to each foe', () => {
    const f = fight(DK, [{ x: 2 }, { x: 2.5, y: 1.5 }, { x: 1, y: -3 }, { x: -2 }, { x: 6.5 }]);
    const [a, b, c, behind, beyond] = f.foes as [Monster, Monster, Monster, Monster, Monster];
    use(f, 'parry');
    expect(f.inst.meSnap(f.p).absorbed).toBe(0);
    f.inst.drainEvents();
    let kept = 0;
    for (const [amount, from] of [[1000, a], [2500, b], [333, a], [47, behind], [6200, c]] as const) {
      expect(blow(f, amount, from)).toBe(amount);
      kept += Math.round(amount * 0.9);
      expect(f.inst.drainEvents()).toContainEqual({ e: 'dmg', s: from.id, t: f.p.id, v: amount, ab: Math.round(amount * 0.9), n: 'Blow' });
      expect(f.inst.meSnap(f.p).absorbed).toBe(kept);
      run(f, 0.4);
    }
    expect(f.p.maxHp - f.p.hp).toBe(1000 + 2500 + 333 + 47 + 6200 - kept);
    run(f, 0.95);
    f.inst.drainEvents();
    f.inst.tick();
    const evs = f.inst.drainEvents();
    // Not split, no crit, no luck: exactly what was kept off, to each.
    for (const m of [a, b, c]) expect(evs.filter((ev) => ev.e === 'dmg' && ev.t === m.id)).toEqual([{ e: 'dmg', s: f.p.id, t: m.id, v: kept, n: 'Parry' }]);
    for (const m of [behind, beyond]) expect(damageTo(evs, m.id)).toEqual([]);
    expect(evs).toContainEqual(expect.objectContaining({ e: 'fx', k: 'arc', s: f.p.id, r: 4.5, a: Math.PI }));
    expect(f.p.stats.damage).toBe(kept * 3);
    expect(f.inst.meSnap(f.p).absorbed).toBeUndefined();
    // And only once.
    run(f, 1);
    expect(damageTo(f.inst.drainEvents(), a.id)).toEqual([]);
  });

  it('remembers a blow to the very end of its three seconds, and takes none after', () => {
    for (const [at, counts] of [[1, true], [58, true], [59, true], [60, false], [61, false]] as const) {
      const f = fight(DK);
      use(f, 'parry');
      const start = f.inst.now;
      f.inst.schedule(start + at * 0.05 - 0.001, f.foe.id, () => void blow(f, 1000));
      f.inst.drainEvents();
      ticks(f, 65);
      const evs = f.inst.drainEvents();
      expect(damageTo(evs, f.foe.id), `a blow on tick ${at}`).toEqual(counts ? [900] : []);
      expect(f.p.maxHp - f.p.hp, `a blow on tick ${at}`).toBe(counts ? 100 : 1000);
    }
  });

  it('counts damage over time too, on its last tick as well', () => {
    const f = fight(DK);
    // Long statuses tick every three seconds of the clock: begin so that one falls on the parry's last tick.
    while (Math.abs((f.inst.now % 3) - 0.05) > 0.01) f.inst.tick();
    applyStatus(f.inst, f.p, 'bleed', 60, f.foe.id, 2000 / f.p.defense);
    f.inst.tick();
    use(f, 'parry');
    f.inst.drainEvents();
    ticks(f, 60);
    expect(damageTo(f.inst.drainEvents(), f.foe.id)).toEqual([1800]);
  });

  it('deals nothing when it kept nothing off', () => {
    const f = fight(DK);
    f.foe.enmity.clear();
    use(f, 'parry');
    f.inst.drainEvents();
    ticks(f, 60);
    const evs = f.inst.drainEvents();
    expect(evs).toContainEqual(expect.objectContaining({ e: 'fx', k: 'arc', s: f.p.id }));
    expect(damageTo(evs, f.foe.id)).toEqual([]);
    expect(f.foe.enmity.get(f.p.id) ?? 0).toBe(0);
  });

  it('strikes where he aims as it ends, not where he aimed at the press', () => {
    const f = fight(DK, [{ x: 2.5 }, { x: -2.5 }]);
    const [first, then] = f.foes as [Monster, Monster];
    use(f, 'parry', { x: first.x, y: first.y });
    blow(f, 1000);
    run(f, 2);
    f.inst.handleMove(f.p, f.p.x, f.p.y, Math.PI, f.p.epoch, { x: then.x, y: then.y }, false);
    f.inst.drainEvents();
    run(f, 1);
    const evs = f.inst.drainEvents();
    expect(damageTo(evs, first.id)).toEqual([]);
    expect(damageTo(evs, then.id)).toEqual([900]);
    expect(Math.abs(f.p.facing)).toBeCloseTo(Math.PI, 5);
  });

  it('counts what is left of a blow after everything else that softens it, and what makes it worse', () => {
    for (const [status, share] of [['bulwark', 0.8], ['sheltered', 0.5], ['vuln', 1.25]] as const) {
      const f = fight(DK);
      applyStatus(f.inst, f.p, status, 60, f.others[0]!.id);
      use(f, 'parry');
      blow(f, 2000);
      expect(f.inst.meSnap(f.p).absorbed, status).toBe(2000 * share * 0.9);
      expect(f.p.maxHp - f.p.hp, status).toBe(2000 * share * 0.1);
    }
  });

  it('goes on when the player drops out and comes back, or the arena seals behind them, and forgets nothing', () => {
    const f = fight(DK);
    use(f, 'parry');
    f.inst.tick();
    blow(f, 1000);
    f.inst.setBotControl('h-0', true);
    f.inst.tick();
    f.inst.setBotControl('h-0', false);
    // The arena seals: whoever is outside is brought in, wind-up and all.
    const entry = { x: f.p.x - 3, y: f.p.y };
    (f.inst as unknown as { sealArena(rs: object): void }).sealArena({ plan: { shape: 'circle', center: { x: f.p.x + 8, y: f.p.y }, radius: 4, entry } });
    expect(f.p.cast?.skillId).toBe('parry');
    f.foe.x = f.p.x + 2;
    f.foe.y = f.p.y;
    f.p.aim = { x: f.foe.x, y: f.foe.y };
    f.inst.drainEvents();
    ticks(f, 60);
    expect(damageTo(f.inst.drainEvents(), f.foe.id)).toEqual([900]);
  });

  it('is there for others to see from the snapshot: the wind-up, whose it is and what it is', () => {
    const f = fight(DK);
    use(f, 'parry');
    ticks(f, 10);
    const seen = f.inst.takeSnapshot().ents.find((e) => e.i === f.p.id)!;
    expect(seen.c?.[4]).toBe('parry');
    expect(seen.c![2] - seen.c![1]).toBeCloseTo(3, 1);
    expect(seen.s?.some(([id]) => id === 'parry')).toBe(true);
  });

  it('leaves a barrier only the tenth that gets through to absorb', () => {
    const f = fight(DK);
    applyStatus(f.inst, f.p, 'barrier', 60, f.p.id, 0, 250);
    use(f, 'parry');
    f.inst.drainEvents();
    blow(f, 2000);
    expect(f.p.hp).toBe(f.p.maxHp);
    expect(getStatus(f.p, 'barrier')!.value).toBe(50);
    expect(f.inst.drainEvents()).toContainEqual(expect.objectContaining({ e: 'dmg', v: 2000, ab: 2000 }));
    blow(f, 2000);
    expect(f.p.maxHp - f.p.hp).toBe(150);
    expect(f.inst.meSnap(f.p).absorbed).toBe(3600);
  });

  it('still catches the blows while he is Deathless, though none of them hurts him; one that never touched him it cannot', () => {
    const f = fight(DK);
    use(f, 'deathless');
    use(f, 'parry');
    f.inst.drainEvents();
    blow(f, 2000);
    expect(f.p.hp).toBe(f.p.maxHp);
    expect(f.inst.drainEvents()).toEqual([expect.objectContaining({ e: 'dmg', v: 2000, ab: 2000 })]);
    run(f, 3);
    // Deathless's half again is for his own blows: this one is theirs.
    expect(damageTo(f.inst.drainEvents(), f.foe.id)).toEqual([1800]);

    // Straight out of a roll, he is still untouchable for a moment.
    const g = fight(DK);
    expect(dodge(g.inst, g.p, 0, 1)).toBeNull();
    use(g, 'parry');
    expect(blow(g, 2000)).toBe(0);
    expect(g.inst.meSnap(g.p).absorbed).toBe(0);
    run(g, 0.5);
    expect(blow(g, 2000)).toBe(2000);
    expect(g.inst.meSnap(g.p).absorbed).toBe(1800);
  });

  it('is raised by nothing of his, but a staggered boss takes a quarter more of it', () => {
    const f = fight(DK, [{ x: 3.5, kind: 'boss' }]);
    applyStatus(f.inst, f.p, 'echo', 60, f.p.id);
    applyStatus(f.inst, f.p, 'focus', 60, f.p.id);
    f.p.statuses.find((s) => s.id === 'echo')!.expires = f.inst.now + 60;
    use(f, 'parry');
    blow(f, 10000);
    const kept = f.inst.meSnap(f.p).absorbed!;
    expect(kept).toBe(8100);
    applyStatus(f.inst, f.foe, 'staggered', 10, 0);
    f.inst.drainEvents();
    run(f, 3);
    expect(damageTo(f.inst.drainEvents(), f.foe.id)).toEqual([Math.round(8100 * 1.25)]);
  });

  it('builds three times the aggro of a blow of that size, for the three seconds he struck none', () => {
    const f = fight(DK);
    use(f, 'parry');
    blow(f, 2000);
    ticks(f, 59);
    f.foe.heat.clear();
    f.foe.touched.add(f.p.id);
    f.foe.enmity.set(f.p.id, 0);
    f.inst.tick();
    expect(f.foe.enmity.get(f.p.id)!).toBeCloseTo(1800 * 3 * 3 * surgeOf(1800), -2);
  });

  it('leaves no opening: an avoidable blow it catches adds no Vulnerability', () => {
    const f = fight(DK);
    use(f, 'parry');
    startAbility(f.inst, f.foe, ability({ kind: 'pbaoe', radius: 6 }));
    ticks(f, 2);
    expect(f.p.hp).toBeLessThan(f.p.maxHp);
    expect(getStatus(f.p, 'vuln')).toBeUndefined();
    run(f, 3);
    startAbility(f.inst, f.foe, ability({ kind: 'pbaoe', radius: 6 }));
    ticks(f, 2);
    expect(getStatus(f.p, 'vuln')).toBeDefined();
  });

  it('BREAK stuns what the slash strikes even when there is nothing to give back', () => {
    const f = fight(DK, [{ x: 2.5 }, { x: -2.5 }]);
    gleam(f);
    use(f, 'parry');
    ticks(f, 60);
    expect(getStatus(f.foes[0]!, 'stun')!.expires - f.inst.now).toBeCloseTo(1.5, 5);
    expect(getStatus(f.foes[1]!, 'stun')).toBeUndefined();
    expect(f.foe.hp).toBe(f.foe.maxHp);
  });
});

describe('the gap-closers', () => {
  it('Dread Leap comes down at the aim, eight tiles off at most, and strikes three tiles around', () => {
    for (const [far, lands] of [[5, 5], [12, 8]] as const) {
      const f = fight(DK, [{ x: lands + 2.5 }, { x: lands - 4.5 }]);
      const { x } = f.p;
      use(f, 'dreadLeap', { x: x + far, y: f.p.y });
      expect(f.p.x - x).toBeCloseTo(lands, 5);
      expect(f.foes.map((m) => m.hp < m.maxHp)).toEqual([true, false]);
      expect(f.foes[0]!.enmity.get(f.p.id)!).toBeGreaterThan(3000);
    }
  });

  it('Dawnglide goes eight tiles whatever the aim, through every foe on the way', () => {
    const f = fight(GUARDIAN, [{ x: 2 }, { x: 7, y: 1.5 }, { x: 4, y: 3 }]);
    const { x } = f.p;
    use(f, 'dawnglide', { x: x + 1, y: f.p.y });
    expect(f.p.x - x).toBeCloseTo(8, 5);
    expect(f.foes.map((m) => m.hp < m.maxHp)).toEqual([true, true, false]);
  });

  it('stop at walls and closed gates, however thin', () => {
    for (const [weapon, id] of [[DK, 'dreadLeap'], [GUARDIAN, 'dawnglide']] as const) {
      for (const tile of [T_WALL, T_GATE]) {
        const f = fight(weapon, [{ x: 6 }]);
        const { map } = f.inst;
        const wall = Math.floor(f.p.x) + 3;
        for (let y = 1; y < map.h - 1; y++) map.tiles[y * map.w + wall] = tile;
        use(f, id, { x: f.p.x + 7, y: f.p.y });
        ticks(f, 10);
        expect(f.p.x, `${id} against ${tile}`).toBeLessThan(wall);
      }
    }
  });

  it('cannot be hurt on the way, for a moment', () => {
    for (const [weapon, id] of [[DK, 'dreadLeap'], [GUARDIAN, 'dawnglide']] as const) {
      const f = fight(weapon);
      use(f, id);
      expect(blow(f, 1000), id).toBe(0);
      run(f, 0.35);
      expect(blow(f, 1000), id).toBe(1000);
    }
  });
});

describe('Deathless and Shield’s Up!', () => {
  for (const [weapon, id] of [[DK, 'deathless'], [GUARDIAN, 'shieldsUp']] as const) {
    it(`${SKILLS[id]!.name}: for five seconds no monster can hurt the tank, by any means, though it can still throw them about`, () => {
      const f = fight(weapon);
      use(f, id);
      expect(isMonsterImmune(f.p)).toBe(true);
      applyStatus(f.inst, f.p, 'bleed', 60, f.foe.id, 500);
      f.foe.targetId = f.p.id;
      const { x } = f.p;
      for (const pattern of [{ kind: 'puddles', radius: 3 }, { kind: 'raidwide' }, { kind: 'bolt' }, { kind: 'tankbuster', radius: 2 }, { kind: 'shot', speed: 20, radius: 0.4 }, { kind: 'cleave', radius: 5, angle: 2 }, { kind: 'knockback', distance: 1 }] satisfies Pattern[]) startAbility(f.inst, f.foe, ability(pattern, { potency: 3000 }));
      f.inst.drainEvents();
      ticks(f, 99);
      expect(isMonsterImmune(f.p)).toBe(true);
      expect(f.p.hp).toBe(f.p.maxHp);
      expect(getStatus(f.p, 'vuln')).toBeUndefined();
      expect(f.inst.drainEvents().filter((ev) => ev.e === 'fx' && ev.k === 'immune' && ev.t === f.p.id).length).toBeGreaterThanOrEqual(8);
      expect(f.p.x).not.toBe(x);
      ticks(f, 2);
      expect(isMonsterImmune(f.p)).toBe(false);
      expect(blow(f, 1000)).toBe(1000);
    });
  }

  it('with a Gleam add to what the tank does or gives, never to how long they last', () => {
    for (const [weapon, id] of [[DK, 'deathless'], [GUARDIAN, 'shieldsUp']] as const) {
      const f = fight(weapon);
      gleam(f);
      use(f, id);
      expect(getStatus(f.p, id)!.expires - f.inst.now).toBeCloseTo(5, 5);
      expect(gleamed(SKILLS[id]!).effects.length).toBe(SKILLS[id]!.effects.length + 1);
    }
  });
});

describe('half the damage, and half as much again', () => {
  it('are just that, whatever else is on the hero', () => {
    for (const others of [[], ['vuln', 'vuln'], ['bulwark'], ['bulwark', 'echo', 'echo', 'echo'], ['bloodrush', 'rhuinWard']]) {
      const f = fight(GUARDIAN);
      const ally = f.others[0]!;
      for (const id of others) applyStatus(f.inst, ally, id, 60, 0);
      const plain = applyDamage(f.inst, f.foe, ally, 2000);
      applyStatus(f.inst, ally, 'sheltered', 60, f.p.id);
      expect(applyDamage(f.inst, f.foe, ally, 2000) / plain, others.join()).toBeCloseTo(0.5, 2);
    }
    for (const others of [[], ['echo', 'echo', 'echo'], ['weakness'], ['bloodrush']]) {
      const f = fight(DK);
      for (const id of others) applyStatus(f.inst, f.p, id, 60, 0);
      const plain = dealtBy(f.p);
      applyStatus(f.inst, f.p, 'deathless', 60, f.p.id);
      expect(dealtBy(f.p) / plain, others.join()).toBeCloseTo(1.5, 6);
      applyStatus(f.inst, f.p, 'unbound', 60, f.p.id);
      expect(dealtBy(f.p) / plain, others.join()).toBeCloseTo(1.75, 6);
    }
  });

  it('last five seconds to the tick, whenever they begin', () => {
    for (const [weapon, id] of [[DK, 'deathless'], [GUARDIAN, 'shieldsUp']] as const) {
      const spans = new Set<number>();
      const f = fight(weapon);
      for (let i = 0; i < 12; i++) {
        ticks(f, 7 + i * 3);
        use(f, id);
        let n = 0;
        for (; isMonsterImmune(f.p); n++) f.inst.tick();
        spans.add(n);
      }
      expect([...spans]).toEqual([100]);
    }
  });
});

describe('the shelter of Shield’s Up!', () => {
  it('covers whoever is within eight tiles, as they come and go, and never the Guardian', () => {
    const f = fight(GUARDIAN);
    const [near, far, fallen] = f.others as [Player, Player, Player];
    near.x = f.p.x - 7.9;
    near.y = f.p.y;
    far.x = f.p.x - 8.2;
    far.y = f.p.y;
    fallen.x = f.p.x - 1;
    f.inst.kill(fallen, null);
    const covered = (o: Player): boolean => !!getStatus(o, 'sheltered');
    use(f, 'shieldsUp');
    f.inst.tick();
    expect(f.inst.players.map(covered)).toEqual([false, true, false, false]);
    // Half of a blow, for those it covers.
    applyDamage(f.inst, f.foe, near, 1000);
    applyDamage(f.inst, f.foe, far, 1000);
    expect([near, far].map((o) => Math.round((o.maxHp - o.hp) / o.defense))).toEqual([500, 1000]);
    // One steps in, the other out: covered at once, uncovered within a quarter of a second.
    far.x += 0.5;
    near.x -= 1;
    f.inst.tick();
    expect(covered(far)).toBe(true);
    ticks(f, 4);
    expect(covered(near)).toBe(false);
    expect(covered(far)).toBe(true);
    // It goes where the Guardian goes.
    f.p.x += 5;
    ticks(f, 5);
    expect(f.inst.players.map(covered)).toEqual([false, false, false, false]);
    f.p.x -= 5;
    f.inst.tick();
    expect(covered(far)).toBe(true);
    // And ends with it.
    run(f, 5);
    expect(getStatus(f.p, 'shieldsUp')).toBeUndefined();
    expect(covered(far)).toBe(false);
  });

  it('ends when the Guardian falls', () => {
    const f = fight(GUARDIAN);
    f.others[0]!.x = f.p.x - 2;
    use(f, 'shieldsUp');
    f.inst.tick();
    f.inst.kill(f.p, null);
    ticks(f, 5);
    expect(getStatus(f.others[0]!, 'sheltered')).toBeUndefined();
  });

  it('does not add up: two Guardians shelter an ally no more than one, and each other', () => {
    const f = fight(GUARDIAN, [{ x: 2 }], 2);
    const [ally, , second] = f.others as [Player, Player, Player];
    second.x = f.p.x - 1;
    ally.x = f.p.x - 2;
    use(f, 'shieldsUp');
    expect(useSkill(f.inst, second, 'shieldsUp', f.foe)).toBeNull();
    for (let i = 0; i < 3; i++) spreadAuras(f.inst);
    ticks(f, 5);
    expect(ally.statuses.filter((s) => s.id === 'sheltered')).toEqual([expect.objectContaining({ stacks: 1 })]);
    applyDamage(f.inst, f.foe, ally, 1000);
    expect(ally.maxHp - ally.hp).toBe(Math.round(500 * ally.defense));
    for (const g of [f.p, second]) expect(g.statuses.filter((s) => s.id === 'sheltered')).toHaveLength(1);
  });
});

describe('Flash', () => {
  it('slows and blinds what is within eight tiles and in sight, draws only what is in the fight, and hurts nobody', () => {
    const f = fight(GUARDIAN, [{ x: 7 }, { x: -9.5 }, { x: 0, y: 6 }, { x: 0, y: -4 }]);
    const [near, far, hidden, asleep] = f.foes as [Monster, Monster, Monster, Monster];
    const { map } = f.inst;
    for (let x = -4; x <= 4; x++) map.tiles[(Math.floor(f.p.y) + 3) * map.w + Math.floor(f.p.x) + x] = T_WALL;
    asleep.engaged = false;
    for (const m of f.foes) m.enmity.clear();
    use(f, 'flash');
    for (const id of ['slow', 'blinded']) {
      expect(f.foes.map((m) => !!getStatus(m, id)), id).toEqual([true, false, false, true]);
      expect(getStatus(near, id)!.expires - f.inst.now, id).toBeCloseTo(6, 5);
    }
    // First contact counts for a tank, on top of the 2,500.
    expect([near, far, hidden, asleep].map((m) => m.enmity.get(f.p.id) ?? 0)).toEqual([5500, 0, 0, 0]);
    expect(asleep.engaged).toBe(false);
    for (const m of f.foes) expect(m.hp).toBe(m.maxHp);
    run(f, 6.05);
    expect(missChance(near)).toBe(0);
  });

  /** How many of `n` blows struck the tank, how many went wide, and whether a wide one ever left a mark. */
  function strikes(kind: MobKind | 'boss', pattern: Pattern | 'auto', blind: boolean, n = 1500, over: Partial<AbilityDef> = {}): { hit: number; wide: number } {
    const f = fight(GUARDIAN, [{ x: kind === 'boss' ? 3.2 : 2, kind }]);
    if (blind) applyStatus(f.inst, f.foe, 'blinded', 1e9, f.p.id);
    f.inst.players.slice(1).forEach((o) => f.inst.kill(o, null));
    let hit = 0;
    let wide = 0;
    const at = { x: f.p.x, y: f.p.y, fx: f.foe.x, fy: f.foe.y };
    f.foe.enmity.set(f.p.id, 1e12);
    for (let i = 0; i < n; i++) {
      f.p.hp = f.p.maxHp;
      f.p.statuses = [];
      Object.assign(f.p, { x: at.x, y: at.y });
      Object.assign(f.foe, { x: at.fx, y: at.fy, targetId: f.p.id });
      if (pattern === 'auto') f.foe.autoNext = 0;
      else startAbility(f.inst, f.foe, ability(pattern, over));
      f.inst.drainEvents();
      f.inst.tick();
      if (pattern === 'auto') f.foe.autoNext = 1e9;
      f.inst.tick();
      f.inst.tick();
      const evs = f.inst.drainEvents();
      const [struck, missed] = [damageTo(evs, f.p.id).length, evs.filter((ev) => ev.e === 'fx' && ev.k === 'miss' && ev.t === f.p.id).length];
      expect(struck + missed, 'each blow lands or goes wide').toBe(1);
      hit += struck;
      wide += missed;
      if (missed) {
        expect(f.p.hp).toBe(f.p.maxHp);
        expect(f.p.statuses).toEqual([]);
      }
    }
    return { hit, wide };
  }

  // What a monster aims at someone: its swings and cleaves, its shots and bolts, its tank-busters.
  const AIMED: [string, Pattern][] = [
    ['a cleave', { kind: 'cleave', radius: 5, angle: 2 }],
    ['a bolt', { kind: 'bolt' }],
    ['a shot', { kind: 'shot', speed: 40, radius: 0.4 }],
    ['a tank-buster', { kind: 'tankbuster', radius: 2.5 }],
  ];

  it('keeps its Gleam when there is nobody it can reach, and spends it when there is', () => {
    const f = fight(GUARDIAN, [{ x: 12 }]);
    gleam(f);
    use(f, 'flash');
    expect(f.p.gleamUntil).toBeGreaterThan(f.inst.now);
    // Near enough, but behind a wall.
    f.foe.x = f.p.x + 5;
    const { map } = f.inst;
    const wall = Math.floor(f.p.x) + 2;
    for (let y = 1; y < map.h - 1; y++) map.tiles[y * map.w + wall] = T_WALL;
    use(f, 'flash');
    expect(f.p.gleamUntil).toBeGreaterThan(f.inst.now);
    f.foe.x = f.p.x - 5;
    use(f, 'flash');
    expect(f.p.gleamUntil).toBe(-1);
    expect(getStatus(f.foe, 'dazzled')).toBeDefined();
  });

  it('makes two in five of a monster’s aimed blows miss, and one in five of a boss’s', () => {
    for (const [kind, chance] of [['brute', 0.4], ['boss', 0.2]] as const) {
      for (const [name, pattern] of AIMED) {
        const { wide } = strikes(kind, pattern, true);
        // Within three standard deviations over 1,500 blows.
        expect(Math.abs(wide / 1500 - chance), `${name} from a ${kind}: ${wide} of 1500 missed`).toBeLessThan(3 * Math.sqrt((chance * (1 - chance)) / 1500));
        expect(strikes(kind, pattern, false, 100).wide, `${name} from a ${kind} that sees`).toBe(0);
      }
    }
    // A routine swing (a mob's cleave, wound up) and a boss's plain attack.
    const auto = strikes('boss', 'auto', true);
    expect(Math.abs(auto.wide / 1500 - 0.2), `${auto.wide} of a boss’s 1500 attacks missed`).toBeLessThan(0.031);
    expect(strikes('boss', 'auto', false, 100).wide).toBe(0);
    const swing = strikes('brute', { kind: 'cleave', radius: 1.9, angle: 1.9 }, true, 1500, { minor: true });
    expect(Math.abs(swing.wide / 1500 - 0.4), `${swing.wide} of 1500 swings missed`).toBeLessThan(0.038);
  });

  it('never makes what is laid on the ground, or on the whole party, miss', () => {
    const never: [string, Pattern][] = [
      ['a slam', { kind: 'pbaoe', radius: 6 }],
      ['a ring', { kind: 'donut', inner: 0.5, radius: 8 }],
      ['a volley', { kind: 'targetCircle', radius: 3 }],
      ['puddles', { kind: 'puddles', radius: 3 }],
      ['lines', { kind: 'lines', count: 1, width: 3, length: 9 }],
      ['a charge', { kind: 'charge', width: 4 }],
      ['a raidwide', { kind: 'raidwide' }],
      ['a stack', { kind: 'stack', radius: 4 }],
      ['a spread', { kind: 'spread', radius: 3 }],
      ['a knockback', { kind: 'knockback', distance: 2 }],
      ['a tail lash', { kind: 'cleave', radius: 5, angle: Math.PI * 2, rear: true }],
    ];
    for (const kind of ['brute', 'boss'] as const) for (const [name, pattern] of never) expect(strikes(kind, pattern, true, 40), `${name} from a blinded ${kind}`).toEqual({ hit: 40, wide: 0 });
  });

  it('goes by whether an archer saw as it loosed, and an arrow that goes wide flies on', () => {
    for (const blindFirst of [true, false]) {
      let missed = 0;
      const f = fight(GUARDIAN, [{ x: 12, kind: 'archer' }]);
      const behind = f.others[0]!;
      behind.y = f.p.y;
      behind.x = f.p.x - 2;
      behind.hp = behind.maxHp = 1e9;
      let passed = 0;
      for (let i = 0; i < 60; i++) {
        f.p.hp = f.p.maxHp;
        f.foe.statuses = [];
        f.foe.targetId = f.p.id;
        f.foe.enmity.set(f.p.id, 1e12);
        if (blindFirst) applyStatus(f.inst, f.foe, 'blinded', 60, f.p.id);
        startAbility(f.inst, f.foe, ability({ kind: 'shot', speed: 30, radius: 0.3 }));
        ticks(f, 2);
        expect(f.inst.projectiles.size).toBe(1);
        // In flight: it is too late to blind it, or to see again.
        if (blindFirst) f.foe.statuses = [];
        else applyStatus(f.inst, f.foe, 'blinded', 60, f.p.id);
        f.inst.drainEvents();
        run(f, 0.8);
        const evs = f.inst.drainEvents();
        f.inst.projectiles.clear();
        if (evs.some((ev) => ev.e === 'fx' && ev.k === 'miss' && ev.t === f.p.id)) {
          missed++;
          passed += damageTo(evs, behind.id).length;
        }
      }
      if (blindFirst) {
        expect(missed).toBeGreaterThan(12);
        expect(passed).toBeGreaterThan(3);
      } else expect(missed).toBe(0);
    }
  });

  it('leaves a hero nothing can hurt to say so: a roll evades, a shield is immune', () => {
    const f = fight(GUARDIAN);
    applyStatus(f.inst, f.foe, 'blinded', 1e9, f.p.id);
    f.foe.targetId = f.p.id;
    use(f, 'shieldsUp');
    f.inst.drainEvents();
    for (let i = 0; i < 40; i++) {
      startAbility(f.inst, f.foe, ability({ kind: 'bolt' }));
      ticks(f, 2);
    }
    const said = f.inst.drainEvents().flatMap((ev) => (ev.e === 'fx' && ev.t === f.p.id && ['miss', 'immune', 'evade'].includes(ev.k) ? [ev.k] : []));
    expect(said).toEqual(Array.from({ length: 40 }, () => 'immune'));
  });
});

describe('AI tanks', () => {
  /** An AI tank against foes that fight back, kept alive, for a while: what it used, and how it stood through its wind-ups. */
  function play(weapon: string, foes: { x: number; y?: number; kind?: MobKind | 'boss' }[], seconds: number): { used: Record<string, number>; f: Fight; walked: number; rolledOut: number } {
    const f = fight(weapon, foes);
    f.p.botControlled = true;
    const used: Record<string, number> = {};
    for (const m of f.foes) Object.assign(m, { autoNext: 0, speed: 4 });
    let walked = 0;
    let rolledOut = 0;
    for (let i = 0; i < seconds * 20; i++) {
      const before = f.p.cast ? { x: f.p.x, y: f.p.y, end: f.p.cast.end } : null;
      f.inst.tick();
      if (before && f.p.cast && (before.x !== f.p.x || before.y !== f.p.y)) walked++;
      if (before && !f.p.cast && f.inst.now < before.end - 0.01) rolledOut++;
      if (f.p.hp < f.p.maxHp * 0.1) f.p.hp = f.p.maxHp;
      for (const ev of f.inst.drainEvents()) if (ev.e === 'act' && ev.i === f.p.id && ev.k === 'sk' && ev.s) used[ev.s] = (used[ev.s] ?? 0) + 1;
    }
    return { used, f, walked, rolledOut };
  }

  it('use all four of their skills, against a pack and against a boss, and see their wind-ups through', () => {
    for (const weapon of [DK, GUARDIAN]) {
      for (const foes of [[{ x: 3 }, { x: 4, y: 2 }, { x: 4, y: -2 }], [{ x: 6, kind: 'boss' as const }]]) {
        const { used, walked, rolledOut } = play(weapon, foes, 90);
        const label = `${weapon} on ${foes.length}: ${JSON.stringify(used)}`;
        for (const id of WEAPONS[weapon]!.skills.slice(0, 4)) expect(used[id] ?? 0, `${id}, ${label}`).toBeGreaterThan(0);
        expect({ walked, rolledOut }, label).toEqual({ walked: 0, rolledOut: 0 });
      }
    }
  });

  it('a parrying one stands its ground in a marker, and points its slash at the thick of them', () => {
    const f = fight(DK, [{ x: 2.5 }, { x: -2.5 }, { x: -2, y: 1.8 }]);
    f.p.botControlled = true;
    f.p.targetId = f.foe.id;
    f.inst.tick();
    use(f, 'parry', { x: f.foe.x, y: f.foe.y });
    blow(f, 1000);
    const { x, y } = f.p;
    f.foe.targetId = f.p.id;
    startAbility(f.inst, f.foe, ability({ kind: 'puddles', radius: 3 }, { cast: 1.5, potency: 1000 }));
    f.inst.drainEvents();
    run(f, 2.9);
    expect({ x: f.p.x, y: f.p.y }).toEqual({ x, y });
    run(f, 0.1);
    const evs = f.inst.drainEvents();
    expect(f.foes.map((m) => evs.filter((ev) => ev.e === 'dmg' && ev.t === m.id && ev.n === 'Parry').length)).toEqual([0, 1, 1]);
  });

  /**
   * An AI tank against foes that fight back, moment by moment: `each` sees it before every tick, and
   * what it has just begun to use comes back with the time of it. Its health is as the test leaves it.
   */
  function watch(f: Fight, seconds: number, each: (t: number) => void = () => {}): { id: string; at: number }[] {
    const start = f.inst.now;
    const used: { id: string; at: number }[] = [];
    f.p.botControlled = true;
    for (let i = 0; i < seconds * 20; i++) {
      each(f.inst.now - start);
      f.inst.tick();
      for (const ev of f.inst.drainEvents()) if (ev.e === 'act' && ev.i === f.p.id && ev.k === 'sk' && ev.s) used.push({ id: ev.s, at: f.inst.now - start });
    }
    return used;
  }
  /** Has the foes fight: they swing and walk, and are on the tank, who has a firm hold of them. */
  function rouse(f: Fight, held = 1e6): void {
    for (const m of f.foes) {
      Object.assign(m, { autoNext: 0, speed: 4, targetId: f.p.id });
      m.touched.add(f.p.id);
      m.enmity.set(f.p.id, held);
    }
  }
  const PACK = [{ x: 2 }, { x: 2.5, y: 2 }, { x: 2.5, y: -2 }, { x: 3.5, y: 1 }];
  const buster = ability({ kind: 'tankbuster', radius: 3 }, { cast: 5, potency: 4800 });

  it('a Dark Knight keeps his parry for the tank-buster on him, begins it late, and catches it', () => {
    const f = fight(DK, [{ x: 3.5, kind: 'boss' }]);
    rouse(f);
    startAbility(f.inst, f.foe, buster);
    const land = [...f.inst.telegraphs.values()].find((t) => t.style === 'buster')!.end - f.inst.now;
    let before = 0;
    let after = 0;
    const used = watch(f, land + 0.2, (t) => {
      if (t < land - 0.1) before = f.p.hp;
      after = f.p.hp;
    });
    const parry = used.filter((u) => u.id === 'parry');
    expect(parry).toHaveLength(1);
    expect(parry[0]!.at).toBeGreaterThan(land - 3);
    expect(parry[0]!.at).toBeLessThan(land - 0.3);
    // A tenth of a blow that takes a third of a tank's health.
    expect(before - after).toBeLessThan(f.p.maxHp * 0.06);
    expect(used.map((u) => u.id)).not.toContain('deathless');
  });

  it('he knows the boss’s pattern, and does not parry its blows just before its tank-buster', () => {
    for (const next of ['buster', 'cleave'] as const) {
      const f = fight(DK, [{ x: 3.5, kind: 'boss' }]);
      rouse(f);
      const cleave = ability({ kind: 'cleave', radius: 6, angle: Math.PI / 2 }, { id: 'cleave', cast: 5 });
      f.foe.boss = { ...f.foe.boss!, abilities: { buster: { ...buster, id: 'buster' }, cleave }, phases: [{ ...f.foe.boss!.phases[0]!, intro: undefined, steps: [{ use: [next], gap: 60 }] }] };
      Object.assign(f.foe, { phase: 0, step: 0, inIntro: false, nextStepAt: f.inst.now + 3 });
      const used = watch(f, 5);
      // Its first blows land at once: with nothing heavy to come they are worth a parry, but the
      // buster would land seconds after it, with the next parry far off.
      expect(used.some((u) => u.id === 'parry'), next).toBe(next === 'cleave');
    }
  });

  it('he never roots himself while a spread or a stack wants him to move', () => {
    for (const kind of ['spread', 'stack'] as const) {
      const f = fight(DK, PACK);
      rouse(f);
      // One whose cast his stun does not break off.
      f.foes[3]!.stunImmune = true;
      startAbility(f.inst, f.foes[3]!, ability({ kind, radius: 4 }, { cast: 4 }));
      const marker = [...f.inst.telegraphs.values()].filter((t) => t.style === kind);
      expect(marker.length, kind).toBeGreaterThan(0);
      const land = Math.max(...marker.map((t) => t.end)) - f.inst.now;
      f.p.hp = f.p.maxHp = 1e6;
      const used = watch(f, 12);
      const parry = used.find((u) => u.id === 'parry');
      expect(parry, kind).toBeDefined();
      // Not until it has landed; a leap has to be over in good time to get there.
      expect(used.filter((u) => u.at < land - 0.05 && (u.id === 'parry' || (u.id === 'gravebreaker' && u.at + 0.6 > land - 1))), kind).toEqual([]);
    }
  });

  it('keep Deathless and Shield’s Up! for real danger: not to open a fight, nor because they gleam', () => {
    for (const [weapon, guard] of [[DK, 'deathless'], [GUARDIAN, 'shieldsUp']] as const) {
      const fresh = fight(weapon, PACK);
      rouse(fresh);
      const opening = watch(fresh, 8, () => {
        gleam(fresh);
        fresh.p.hp = Math.max(fresh.p.hp, fresh.p.maxHp * 0.7);
      });
      expect(opening.map((u) => u.id), weapon).not.toContain(guard);
      // Nearly down with all of them on it, and nothing else left: at once.
      const falling = fight(weapon, PACK);
      rouse(falling);
      falling.p.hp = falling.p.maxHp * 0.3;
      for (const id of falling.p.hotbar) if (id !== guard) falling.p.cooldowns.set(id, 1e9);
      expect(watch(falling, 0.5).map((u) => u.id), weapon).toEqual([guard]);
    }
  });

  it('reckon with the shelter another Guardian gives them: what is halved is no such danger', () => {
    for (const sheltered of [false, true]) {
      const f = fight(DK, PACK);
      rouse(f);
      for (const id of f.p.hotbar) if (id !== 'deathless') f.p.cooldowns.set(id, 1e9);
      if (sheltered) applyStatus(f.inst, f.p, 'sheltered', 60, f.others[0]!.id);
      const used = watch(f, 0.5, () => void (f.p.hp = f.p.maxHp * 0.5));
      expect(used.map((u) => u.id), sheltered ? 'sheltered' : 'alone').toEqual(sheltered ? [] : ['deathless']);
    }
  });

  it('a Guardian meets a tank-buster with Shield’s Up!, late enough that most of it is still to come', () => {
    const f = fight(GUARDIAN, [{ x: 3.5, kind: 'boss' }]);
    rouse(f);
    startAbility(f.inst, f.foe, buster);
    const land = [...f.inst.telegraphs.values()].find((t) => t.style === 'buster')!.end - f.inst.now;
    const struck: number[] = [];
    f.p.botControlled = true;
    const used: number[] = [];
    for (let i = 0; i < (land + 0.2) * 20; i++) {
      f.inst.tick();
      for (const ev of f.inst.drainEvents()) {
        if (ev.e === 'dmg' && ev.t === f.p.id && ev.n === 'Test') struck.push(ev.v);
        if (ev.e === 'act' && ev.i === f.p.id && ev.s === 'shieldsUp') used.push(i * 0.05);
      }
    }
    expect(struck).toEqual([]);
    expect(used).toHaveLength(1);
    expect(used[0]!).toBeGreaterThan(land - 1.6);
  });

  it('and raises it over friends whom a blow at the whole party would fell', () => {
    for (const health of [1, 0.25]) {
      const f = fight(GUARDIAN, [{ x: 3.5, kind: 'boss' }]);
      rouse(f);
      startAbility(f.inst, f.foe, ability({ kind: 'raidwide' }, { cast: 4, potency: 1500 }));
      // They keep close to it.
      const used = watch(f, 3.9, () => f.others.forEach((o, i) => Object.assign(o, { x: f.p.x - 2, y: f.p.y - 2 + i * 2, hp: o.maxHp * health })));
      expect(used.some((u) => u.id === 'shieldsUp'), `the others at ${health * 100}%`).toBe(health < 1);
    }
  });

  it('get to a foe winding up a spell and break it off, with the gap-closer when it is too far to walk', () => {
    for (const [weapon, closer, stun] of [[DK, 'dreadLeap', 'gravebreaker'], [GUARDIAN, 'dawnglide', 'dawnbreak']] as const) {
      for (const x of [4, 11]) {
        const f = fight(weapon, [{ x: 2 }, { x, y: 1, kind: 'caster' }]);
        rouse(f);
        const caster = f.foes[1]!;
        caster.speed = 0;
        const spell = ability({ kind: 'bolt' }, { name: 'Spell', cast: 3.5, interruptible: true });
        caster.cast = { ability: spell, name: spell.name, start: f.inst.now, end: startAbility(f.inst, caster, spell), telegraphs: [], targetId: f.p.id };
        // The Luminaire would break it off as well.
        f.p.cooldowns.set('luminaire', 1e9);
        // It takes a moment to see it.
        run(f, 0.7);
        let left = 9;
        const used = watch(f, 2.7, () => void (left = caster.cast?.name === 'Spell' ? caster.cast.end - f.inst.now : left)).map((u) => u.id);
        const label = `${weapon}, ${x} tiles: ${used.join(', ')}; broken off with ${left.toFixed(2)}s to go`;
        expect(left, label).toBeGreaterThan(0.2);
        expect(used, label).toContain(stun);
        if (x > 9) expect(used.indexOf(closer), label).toBe(used.indexOf(stun) - 1);
      }
    }
  });

  it('go after a loose monster with their gap-closer, and it is theirs when they get there', () => {
    for (const [weapon, closer] of [[DK, 'dreadLeap'], [GUARDIAN, 'dawnglide']] as const) {
      const f = fight(weapon, [{ x: 2 }, { x: -9 }]);
      rouse(f);
      const [, loose] = f.foes as [Monster, Monster];
      Object.assign(loose, { targetId: f.others[1]!.id, speed: 0 });
      loose.enmity.clear();
      loose.touched.clear();
      loose.enmity.set(f.others[1]!.id, 3000);
      // Its shout is spent.
      f.p.cooldowns.set('challenge', 1e9);
      const used = watch(f, 1.2).map((u) => u.id);
      expect(used, weapon).toContain(closer);
      expect(loose.targetId, weapon).toBe(f.p.id);
    }
  });

  it('a Guardian blinds a pack, or a boss, early in the fight', () => {
    for (const foes of [PACK, [{ x: 3.5, kind: 'boss' as const }]]) {
      const f = fight(GUARDIAN, foes);
      rouse(f);
      const flash = watch(f, 5).find((u) => u.id === 'flash');
      expect(flash, `${foes.length} foes`).toBeDefined();
      expect(flash!.at, `${foes.length} foes`).toBeLessThan(3);
    }
  });

  it('do not spend the skills that take hold of a wave on the last of the one before', () => {
    for (const weapon of [DK, GUARDIAN]) {
      const [, q, e] = WEAPONS[weapon]!.skills;
      for (const hp of [6000, 1e9]) {
        const f = fight(weapon);
        rouse(f);
        const used = watch(f, 3, () => void (f.foe.hp = hp)).map((u) => u.id);
        const grabs = used.filter((id) => id === q || id === e);
        expect(grabs.length > 0, `${weapon}, ${hp} health left: ${used.join(', ')}`).toBe(hp > 1e6);
      }
    }
  });
});

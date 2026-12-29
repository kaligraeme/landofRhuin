import { describe, expect, it } from 'vitest';
import { applyDamage, applyStatus, basicAttack, dodge, executeSkill, getStatus, isStunned, statSum, useSkill } from '../src/server/sim/combat.js';
import { circleFree, lineOfSight, T_FLOOR, T_WALL, tileAt } from '../src/shared/map.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import { startAbility } from '../src/server/sim/mechanics.js';
import type { Monster } from '../src/server/sim/types.js';
import { defaultHero, HEROES, hotbarFor, ROLE_ORDER, ROLES, SKILLS, WEAPONS, weaponFor, type RoleId } from '../src/shared/content/classes.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import type { GameEvent } from '../src/shared/protocol.js';

const seats: Seat[] = [
  { ownerId: 'h1', name: 'Tank', role: 'tank', weapon: 'tank_greatsword' },
  { ownerId: 'h2', name: 'Mage', role: 'mage', weapon: 'staff' },
  { ownerId: 'h3', name: 'Ranger', role: 'ranger', weapon: 'bow' },
  { ownerId: 'h4', name: 'Duelist', role: 'melee', weapon: 'twin_blades' },
];

function setup() {
  const inst = new Instance('t', seats, { seed: 7, countdown: 0 });
  inst.tick();
  const [tank, mage, ranger, melee] = inst.players;
  const dummy = inst.spawnMob('brute', tank!.x + 2, tank!.y, 0, 0);
  dummy.hp = dummy.maxHp = 1e9;
  dummy.speed = 0;
  dummy.autoInterval = 1e9;
  dummy.mob = { ...dummy.mob!, abilities: [] };
  inst.engage(dummy);
  dummy.autoNext = 1e9;
  return { inst, tank: tank!, mage: mage!, ranger: ranger!, melee: melee!, dummy };
}
const lineOfSightClear = (inst: Instance, a: { x: number; y: number }, b: { x: number; y: number }) => lineOfSight(inst.map, a, b);
const run = (inst: Instance, seconds: number) => {
  for (let i = 0; i < seconds * 20; i++) inst.tick();
};

describe('content', () => {
  it('matches the role, hero and weapon design', () => {
    // Each role lists its heroes, the default first, and each hero carries one weapon of their own.
    const roster = (role: RoleId) => ROLES[role].heroes.map((h) => `${HEROES[h].name} · ${WEAPONS[weaponFor(h)]!.name}`);
    expect(ROLE_ORDER.map((r) => ROLES[r].name)).toEqual(['Tank', 'Mage', 'Ranger', 'Duelist']);
    expect(roster('tank')).toEqual(['Dark Knight · Greatsword', 'Guardian · Sword & Shield']);
    expect(roster('mage')).toEqual(['Sage · Staff', 'Spellblade · Mystic Sword & Wand']);
    expect(roster('ranger')).toEqual(['Arbalest · Crossbow', 'Bowmaster · Longbow']);
    expect(roster('melee')).toEqual(['Dragoon · Lance', 'Blademaster · Twin Blades', 'Flame Warden · Ember Blade']);
    expect(weaponFor('guardian')).toBe('sword_shield');
    expect(weaponFor(defaultHero('mage'))).toBe('staff');
    // Tanks are the sturdiest; rangers and melee are glass cannons, melee hitting hardest.
    expect(ROLES.tank.hp).toBeGreaterThan(ROLES.melee.hp);
    expect(ROLES.tank.stamina).toBeGreaterThan(ROLES.melee.stamina);
    expect(ROLES.melee.power).toBeGreaterThan(ROLES.ranger.power);
    expect(ROLES.ranger.power).toBeGreaterThan(ROLES.mage.power);
    expect(ROLES.melee.defense).toBeGreaterThan(1);
    expect(ROLES.ranger.defense).toBeGreaterThan(1);
    // The tank has a party defence buff.
    expect(ROLES.tank.roleSkills).toContain('rallyingBulwark');
  });

  it('every weapon has a basic attack chain and five skills, and every reference resolves', () => {
    for (const role of Object.values(ROLES)) {
      // The Tanks and the Duelists fight with five-hit combos; the Mages and the Rangers keep three-hit chains.
      const close = role.id === 'tank' || role.id === 'melee';
      for (const w of role.heroes.map(weaponFor)) {
        const weapon = WEAPONS[w]!;
        expect(weapon.basic.hits).toHaveLength(close ? 5 : 3);
        expect(!!weapon.basic.combo).toBe(close);
        expect(weapon.skills).toHaveLength(5);
        expect(weapon.skills.map((id) => SKILLS[id]!.slot)).toEqual(['special', 'q', 'e', 'r', 'ult']);
        expect(hotbarFor(role.id, w)).toHaveLength(10);
      }
    }
    for (const s of Object.values(SKILLS)) for (const e of s.effects) if (e.kind === 'status') expect(STATUSES[e.status], `${s.id} -> ${e.status}`).toBeDefined();
  });

  it('builds each combo from five skills of their own, from 150 potency up by 50 a hit', () => {
    const names = (w: string) => WEAPONS[w]!.basic.hits.map((id) => SKILLS[id]!.name);
    expect(names('tank_greatsword')).toEqual(['Heavy Slash', 'Spinning Slash', 'Kick-Slash', 'Cross Slash', 'Guillotine']);
    expect(names('sword_shield')).toEqual(['Oath Slash', 'Rising Edge', 'Shield Bash', 'Halo Sweep', 'Dawnfall']);
    expect(names('spear')).toEqual(['Lance Thrust', 'Rising Talon', 'Haft Sweep', 'Fang Flurry', 'Wyrmfall']);
    expect(names('twin_blades')).toEqual(['Sabre Slash', 'Backhand Slash', 'Scissor Slash', 'Cyclone Slash', 'Twin Moons']);
    expect(names('flame_sword')).toEqual(['Ember Slash', 'Searing Cut', 'Flare Thrust', 'Ring of Fire', 'Pyre Drop']);
    const all = Object.values(SKILLS).map((s) => s.name);
    for (const w of Object.values(WEAPONS).filter((x) => x.basic.combo)) {
      const hits = w.basic.hits.map((id) => SKILLS[id]!);
      expect(hits.map((s) => s.effects.find((e) => e.kind === 'damage')?.potency), w.name).toEqual([150, 200, 250, 300, 350]);
      // The tooltip says what each hit is, and what landing it leads to.
      hits.forEach((s, i) => {
        expect(s.description).toContain(`Combo hit ${i + 1} of 5: potency ${150 + i * 50} `);
        expect(s.description).toContain(hits[(i + 1) % 5]!.name);
        // No name is used twice, and no icon looks like another on the same hotbar.
        expect(all.filter((n) => n === s.name)).toHaveLength(1);
      });
      const glyphs = [...hits, ...w.skills.map((id) => SKILLS[id]!), ...ROLES[w.role].roleSkills.map((id) => SKILLS[id]!)].map((s) => s.glyph);
      expect(new Set(glyphs).size, w.name).toBe(glyphs.length);
    }
  });
});

describe('action combat', () => {
  it('basic attacks swing toward the aim and only hit what is in front', () => {
    const { inst, melee, dummy } = setup();
    melee.x = dummy.x - 2;
    melee.y = dummy.y;
    melee.aim = { x: dummy.x, y: dummy.y };
    basicAttack(inst, melee);
    const hit = melee.stats.damage;
    expect(hit).toBeGreaterThan(0);
    melee.aim = { x: melee.x - 5, y: melee.y }; // facing away
    melee.basicReadyAt = 0;
    basicAttack(inst, melee);
    expect(melee.stats.damage).toBe(hit);
  });

  it('holding attack climbs the five-hit combo at the weapon’s pace, each hit stronger, then starts over', () => {
    const { inst, melee, dummy } = setup();
    melee.x = dummy.x - 2;
    melee.y = dummy.y;
    melee.aim = { x: dummy.x, y: dummy.y };
    melee.attacking = true;
    const hits: { n: string; at: number; potency: number }[] = [];
    for (let i = 0; i < 6 * 20; i++) {
      inst.tick();
      for (const ev of inst.drainEvents()) {
        if (ev.e === 'dmg' && ev.s === melee.id && ev.n) hits.push({ n: ev.n, at: inst.now, potency: ev.v / (ev.c ? 1.5 : 1) / (ROLES.melee.power / 100) });
      }
    }
    expect(hits.map((x) => x.n).slice(0, 6)).toEqual(['Sabre Slash', 'Backhand Slash', 'Scissor Slash', 'Cyclone Slash', 'Twin Moons', 'Sabre Slash']);
    [150, 200, 250, 300, 350, 150].forEach((p, i) => {
      expect(hits[i]!.potency, hits[i]!.n).toBeGreaterThan(p * 0.94);
      expect(hits[i]!.potency, hits[i]!.n).toBeLessThan(p * 1.06);
      if (i) expect(hits[i]!.at - hits[i - 1]!.at).toBeCloseTo(WEAPONS.twin_blades!.basic.interval, 1);
    });
  });

  it('moves a combo on only when a hit lands: a miss keeps its place, and three seconds without a hit lose it', () => {
    const { inst, melee, dummy } = setup();
    // Alone with the dummy: nothing else for a swing to land on.
    for (const id of [...inst.monsters.keys()]) if (id !== dummy.id) inst.monsters.delete(id);
    melee.x = dummy.x - 2;
    melee.y = dummy.y;
    const toward = { x: dummy.x, y: dummy.y };
    const away = { x: melee.x - 5, y: melee.y };
    /** Swings once at `aim` and says which hit it was. */
    const swing = (aim: { x: number; y: number }): number | undefined => {
      melee.aim = aim;
      melee.basicReadyAt = 0;
      inst.drainEvents();
      basicAttack(inst, melee);
      return inst.drainEvents().flatMap((ev) => (ev.e === 'act' && ev.i === melee.id ? [ev.c] : []))[0];
    };
    const mine = () => inst.meSnap(melee)!;
    expect(mine().hold).toBeUndefined();
    // The first swing misses, twice: still the first hit.
    expect([swing(away), swing(away), swing(toward)]).toEqual([0, 0, 0]);
    // It landed: the second comes next, and stays next through any number of misses.
    expect(mine()).toMatchObject({ chain: 1, hold: expect.closeTo(inst.now + 3, 1) });
    expect([swing(away), swing(away), swing(toward)]).toEqual([1, 1, 1]);
    // A miss does not extend the time the place is held.
    const landed = inst.now;
    inst.now += 2;
    expect(swing(away)).toBe(2);
    expect(mine().hold).toBeCloseTo(landed + 3, 1);
    inst.now += 0.9;
    expect(mine().chain).toBe(2);
    inst.now += 0.2;
    expect(mine()).toMatchObject({ chain: 0 });
    expect(mine().hold).toBeUndefined();
    expect(swing(toward)).toBe(0);
    // Foes no blow can hurt do not move it on either.
    applyStatus(inst, dummy, 'evasion', 5, dummy.id);
    expect([swing(toward), swing(toward)]).toEqual([1, 1]);
  });

  it('keeps a combo’s place through other skills and a dodge roll', () => {
    const { inst, melee, dummy } = setup();
    melee.x = dummy.x - 2;
    melee.y = dummy.y;
    melee.aim = { x: dummy.x, y: dummy.y };
    basicAttack(inst, melee);
    basicAttack(inst, melee);
    expect(melee.chain).toBe(2);
    expect(useSkill(inst, melee, 'risingSlash', melee.aim)).toBeNull();
    run(inst, 0.5);
    expect(dodge(inst, melee, 0, 1)).toBeNull();
    run(inst, 0.5);
    expect(inst.meSnap(melee)!.chain).toBe(2);
  });

  it('every combo hit reaches as far as its description says, and a spinning one shows as a sweep all the way round', () => {
    for (const w of Object.values(WEAPONS).filter((x) => x.basic.combo)) {
      const inst = new Instance('t', seats.map((s) => (s.role === w.role ? { ...s, weapon: w.id } : s)), { seed: 7, countdown: 0 });
      inst.tick();
      const p = inst.players.find((x) => x.role === w.role)!;
      inst.monsters.clear();
      const foe = inst.spawnMob('brute', p.x, p.y, 0, 0);
      foe.hp = foe.maxHp = 1e9;
      w.basic.hits.forEach((id, i) => {
        const skill = SKILLS[id]!;
        const reach = Number(/([\d.]+) tiles/.exec(skill.description)![1]);
        /** Swings this hit at a foe whose near edge is `gap` tiles from the hero's centre: did it land? */
        const lands = (gap: number): boolean => {
          foe.x = p.x + gap + foe.radius;
          foe.y = p.y;
          p.aim = { x: foe.x, y: foe.y };
          p.chain = i;
          p.chainResetAt = inst.now + 1;
          p.basicReadyAt = 0;
          const before = foe.hp;
          inst.drainEvents();
          basicAttack(inst, p);
          return foe.hp < before;
        };
        expect(lands(reach - 0.02), `${skill.name} at ${reach} tiles`).toBe(true);
        const fx = inst.drainEvents().flatMap((ev) => (ev.e === 'fx' && ev.s === p.id && (ev.k === 'arc' || ev.k === 'thrust' || ev.k === 'burst') ? [ev] : []));
        expect(fx.map((ev) => ev.k), skill.name).toEqual([skill.delivery!.kind === 'thrust' ? 'thrust' : 'arc']);
        expect(fx[0]!.r, skill.name).toBeCloseTo(reach, 5);
        if (skill.delivery!.kind === 'self') expect(fx[0]!.a, skill.name).toBeCloseTo(Math.PI * 2, 5);
        expect(lands(reach + 0.02), `${skill.name} beyond ${reach} tiles`).toBe(false);
      });
    }
  });

  it('three-hit chains move on with every swing, landed or not', () => {
    const { inst, ranger, dummy } = setup();
    ranger.aim = { x: dummy.x, y: dummy.y };
    inst.drainEvents();
    for (let i = 0; i < 4; i++) basicAttack(inst, ranger);
    expect(inst.drainEvents().flatMap((ev) => (ev.e === 'act' && ev.i === ranger.id ? [ev.c] : []))).toEqual([0, 1, 2, 0]);
  });

  it('projectiles fly to the target, and walls stop them', () => {
    const { inst, ranger, dummy } = setup();
    ranger.x = dummy.x - 4;
    ranger.y = dummy.y;
    ranger.aim = { x: dummy.x, y: dummy.y };
    basicAttack(inst, ranger);
    expect(inst.projectiles.size).toBe(1);
    expect(ranger.stats.damage).toBe(0);
    run(inst, 0.5);
    expect(ranger.stats.damage).toBeGreaterThan(0);
    expect(inst.projectiles.size).toBe(0);
  });

  it('a dodge roll costs stamina and makes you untouchable for a moment', () => {
    const { inst, ranger, dummy } = setup();
    const st = ranger.stamina;
    expect(dodge(inst, ranger, 1, 0)).toBeNull();
    expect(ranger.stamina).toBe(st - 30);
    const hp = ranger.hp;
    startAbility(inst, dummy, { id: 'x', name: 'Test Slam', cast: 0.1, potency: 2000, pattern: { kind: 'puddles', radius: 3 } });
    run(inst, 0.15);
    expect(ranger.hp).toBe(hp);
    // Out of stamina, no more rolls.
    ranger.stamina = 10;
    expect(dodge(inst, ranger, 1, 0)).toBe('Not enough stamina');
  });

  it('skills respect cooldowns, and wind-ups break when you move', () => {
    const { inst, melee, dummy } = setup();
    melee.x = dummy.x - 2;
    melee.y = dummy.y;
    const aim = { x: dummy.x, y: dummy.y };
    expect(useSkill(inst, melee, 'whirlwind', aim)).toBeNull();
    run(inst, 0.3);
    expect(useSkill(inst, melee, 'whirlwind', aim)).toBe('Not ready yet');
    expect(useSkill(inst, melee, 'executioner', aim)).toBeNull();
    expect(melee.cast).not.toBeNull();
    melee.x -= 1;
    inst.tick();
    expect(melee.cast).toBeNull();
  });

  it('the Staff heals allies inside the circle it is aimed at, and raises the fallen', () => {
    const { inst, mage, tank, melee } = setup();
    tank.hp = 3000;
    melee.x = tank.x + 1;
    melee.y = tank.y;
    inst.kill(melee, null);
    expect(useSkill(inst, mage, 'mendingLight', { x: tank.x, y: tank.y })).toBeNull();
    run(inst, 0.5);
    expect(tank.hp).toBeGreaterThan(4000);
    mage.lockUntil = 0;
    expect(useSkill(inst, mage, 'resurrection', { x: melee.x, y: melee.y })).toBeNull();
    run(inst, 1.6);
    expect(melee.dead).toBe(false);
  });

  it('Challenge taunts every enemy nearby, and Rallying Bulwark shields the party', () => {
    const { inst, tank, ranger, mage, dummy } = setup();
    dummy.enmity.set(ranger.id, 50000);
    useSkill(inst, tank, 'challenge', { x: dummy.x, y: dummy.y });
    inst.tick();
    expect(dummy.targetId).toBe(tank.id);
    tank.lockUntil = 0;
    mage.x = tank.x + 3;
    useSkill(inst, tank, 'rallyingBulwark', tank);
    expect(mage.statuses.some((s) => s.id === 'bulwark')).toBe(true);
    expect(mage.statuses.some((s) => s.id === 'barrier')).toBe(true);
  });

  it('crowd control stuns monsters and staggers bosses', () => {
    const { inst, tank, dummy } = setup();
    tank.x = dummy.x - 2;
    useSkill(inst, tank, 'gravebreaker', { x: dummy.x + 4, y: dummy.y });
    run(inst, 0.6);
    expect(isStunned(dummy)).toBe(true);
    const boss = [...inst.monsters.values()].find((m) => m.kind === 'boss') as Monster;
    boss.stagger = boss.staggerMax - 10;
    tank.x = boss.x - boss.radius - 3;
    tank.y = boss.y;
    tank.cooldowns.clear();
    tank.lockUntil = 0;
    useSkill(inst, tank, 'gravebreaker', { x: boss.x, y: boss.y });
    run(inst, 0.6);
    expect(boss.statuses.some((s) => s.id === 'staggered')).toBe(true);
    expect(boss.stagger).toBe(0);
  });

  it('the Dark Knight leaps in, throws foes up, parries, defies death and bleeds for Ruination', () => {
    const { inst, tank, dummy } = setup();
    expect(hotbarFor('tank', 'tank_greatsword').slice(1, 6)).toEqual(['parry', 'gravebreaker', 'dreadLeap', 'deathless', 'ruination']);
    expect(HEROES.darkKnight.weapon).toBe('tank_greatsword');
    // Dread Leap: he lands on the foe, with a big lump of aggro.
    tank.x = dummy.x - 4;
    tank.y = dummy.y;
    expect(useSkill(inst, tank, 'dreadLeap', { x: dummy.x, y: dummy.y })).toBeNull();
    expect(Math.hypot(tank.x - dummy.x, tank.y - dummy.y)).toBeLessThan(1);
    expect(dummy.enmity.get(tank.id) ?? 0).toBeGreaterThan(3000);
    // Gravebreaker: up, then down on everything around him, which goes up in its turn.
    tank.lockUntil = 0;
    const whole = dummy.hp;
    expect(useSkill(inst, tank, 'gravebreaker', dummy)).toBeNull();
    expect(dummy.hp).toBe(whole);
    run(inst, 0.6);
    expect(dummy.hp).toBeLessThan(whole);
    expect(dummy.statuses.some((s) => s.id === 'airborne')).toBe(true);
    // Parry: a tenth of the blow gets through, and the rest comes back with the slash.
    tank.lockUntil = 0;
    tank.statuses = [];
    tank.hp = tank.maxHp;
    tank.aim = { x: dummy.x, y: dummy.y };
    expect(useSkill(inst, tank, 'parry', dummy)).toBeNull();
    applyDamage(inst, dummy, tank, 5000);
    const blow = Math.round(5000 * tank.defense);
    expect(tank.maxHp - tank.hp).toBe(blow - Math.round(blow * 0.9));
    const before = dummy.hp;
    run(inst, 3);
    expect(before - dummy.hp).toBe(Math.round(blow * 0.9));
    // Deathless: nothing they do hurts him.
    tank.lockUntil = 0;
    tank.hp = 6000;
    expect(useSkill(inst, tank, 'deathless', dummy)).toBeNull();
    applyDamage(inst, dummy, tank, 5000);
    expect(tank.hp).toBe(6000);
    tank.statuses = [];
    // Ruination costs half his health (it never kills) and strikes four times.
    tank.lockUntil = 0;
    tank.hp = tank.maxHp;
    const hpBefore = dummy.hp;
    expect(useSkill(inst, tank, 'ruination', dummy)).toBeNull();
    expect(tank.hp).toBe(tank.maxHp - tank.maxHp * 0.5);
    let strikes = 0;
    let last = dummy.hp;
    for (let i = 0; i < 40; i++) {
      inst.tick();
      if (dummy.hp < last) strikes++;
      last = dummy.hp;
    }
    expect(strikes).toBe(4);
    expect(hpBefore - dummy.hp).toBeGreaterThan(4 * 700 * 2 * 0.9);
    tank.cooldowns.clear();
    tank.lockUntil = 0;
    tank.hp = 100;
    useSkill(inst, tank, 'ruination', dummy);
    expect(tank.hp).toBe(1);
  });

  it('Ruination stops raining when the Dark Knight falls', () => {
    const { inst, tank, dummy } = setup();
    tank.x = dummy.x - 4;
    tank.y = dummy.y;
    expect(useSkill(inst, tank, 'ruination', dummy)).toBeNull();
    let last = dummy.hp;
    let strikes = 0;
    for (let i = 0; i < 40; i++) {
      inst.tick();
      if (dummy.hp < last) {
        strikes++;
        if (strikes === 1) inst.kill(tank, null);
      }
      last = dummy.hp;
    }
    expect(strikes).toBe(1);
    expect(dummy.enmity.has(tank.id)).toBe(false);
  });

  it('Challenge turns every foe within 9 tiles, even round a pillar; Luminaire needs sight', () => {
    const inst = new Instance('c', seats.map((seat) => (seat.role === 'tank' ? { ...seat, weapon: 'sword_shield' } : seat)), { seed: 7, countdown: 0 });
    inst.tick();
    const tank = inst.players[0]!;
    const melee = inst.players[3]!;
    // Find a wall with floor three tiles either side of it.
    const { map } = inst;
    let spot: { x: number; y: number } | null = null;
    for (let y = 2; y < map.h - 2 && !spot; y++) {
      for (let x = 4; x < map.w - 4 && !spot; x++) {
        if (tileAt(map, x, y) !== T_WALL) continue;
        if (tileAt(map, x - 3, y) === T_FLOOR && tileAt(map, x + 3, y) === T_FLOOR) spot = { x, y };
      }
    }
    expect(spot).not.toBeNull();
    tank.x = spot!.x - 2.5;
    tank.y = spot!.y + 0.5;
    const foe = inst.spawnMob('brute', spot!.x + 3.5, spot!.y + 0.5, 0, 0);
    foe.hp = foe.maxHp = 1e9;
    foe.speed = 0;
    inst.engage(foe);
    expect(lineOfSightClear(inst, tank, foe)).toBe(false);
    foe.enmity.set(melee.id, 50000);
    foe.targetId = melee.id;
    expect(useSkill(inst, tank, 'challenge', tank)).toBeNull();
    expect(foe.targetId).toBe(tank.id);
    tank.lockUntil = 0;
    tank.cast = null;
    const hpBefore = foe.hp;
    expect(useSkill(inst, tank, 'luminaire', tank)).toBeNull();
    run(inst, 0.8);
    expect(foe.hp).toBe(hpBefore);
  });

  it('the Guardian glides in, bursts the ground with light, blinds, shelters, and floods the field with light', () => {
    const inst = new Instance('g', seats.map((seat) => (seat.role === 'tank' ? { ...seat, weapon: 'sword_shield' } : seat)), { seed: 7, countdown: 0 });
    inst.tick();
    const [tank, , ranger] = inst.players as [typeof inst.players[0], typeof inst.players[0], typeof inst.players[0]];
    expect(hotbarFor('tank', 'sword_shield').slice(1, 6)).toEqual(['flash', 'dawnbreak', 'dawnglide', 'shieldsUp', 'luminaire']);
    const foe = inst.spawnMob('brute', tank.x + 4, tank.y, 0, 0);
    foe.hp = foe.maxHp = 1e9;
    foe.speed = 0;
    foe.autoInterval = 1e9;
    foe.mob = { ...foe.mob!, abilities: [] };
    inst.engage(foe);
    foe.autoNext = 1e9;
    // Dawnglide: through the foe, with a big lump of aggro.
    const start = tank.x;
    expect(useSkill(inst, tank, 'dawnglide', { x: foe.x + 3, y: foe.y })).toBeNull();
    expect(tank.x - start).toBeGreaterThan(4);
    expect(foe.enmity.get(tank.id) ?? 0).toBeGreaterThan(3000);
    // Dawnbreak: light bursts out around her and stuns.
    tank.x = foe.x - foe.radius - 1;
    tank.lockUntil = 0;
    expect(useSkill(inst, tank, 'dawnbreak', tank)).toBeNull();
    expect(foe.statuses.some((s) => s.id === 'stun')).toBe(true);
    // Flash: blinds and slows, and draws a foe that has turned on the ranger back to her, even while
    // it is still stunned from Dawnbreak.
    foe.enmity.set(tank.id, 5000);
    foe.enmity.set(ranger.id, 6000);
    foe.targetId = ranger.id;
    tank.lockUntil = 0;
    expect(useSkill(inst, tank, 'flash', tank)).toBeNull();
    for (const id of ['blinded', 'slow']) expect(getStatus(foe, id)!.expires - inst.now, id).toBeCloseTo(6, 5);
    expect(foe.enmity.get(tank.id)).toBe(5000 + 2500);
    inst.tick();
    expect(foe.statuses.some((s) => s.id === 'stun')).toBe(true);
    expect(foe.targetId).toBe(tank.id);
    // Shield's Up!: nothing gets through to her for 5s, and only half to whoever stands by her.
    tank.lockUntil = 0;
    tank.statuses = []; // The glide's dodge frames would answer for the shield below.
    tank.hp = tank.maxHp;
    ranger.x = tank.x - 2;
    ranger.y = tank.y;
    expect(useSkill(inst, tank, 'shieldsUp', tank)).toBeNull();
    inst.tick();
    applyDamage(inst, foe, tank, 5000);
    applyDamage(inst, foe, ranger, 1000);
    expect(tank.hp).toBe(tank.maxHp);
    expect(ranger.maxHp - ranger.hp).toBe(Math.round(1000 * 0.5 * ranger.defense));
    run(inst, 5);
    expect(getStatus(tank, 'shieldsUp')).toBeUndefined();
    applyDamage(inst, foe, tank, 5000);
    expect(tank.maxHp - tank.hp).toBe(Math.round(5000 * tank.defense));
    // Luminaire: every enemy she can see, however far.
    const far = inst.spawnMob('skirmisher', tank.x - 20, tank.y, 0, 0);
    far.hp = far.maxHp = 1e9;
    tank.lockUntil = 0;
    tank.cast = null;
    expect(useSkill(inst, tank, 'luminaire', tank)).toBeNull();
    run(inst, 0.8);
    const seen = [foe, far].map((m) => m.hp < m.maxHp);
    expect(seen).toEqual([true, lineOfSightClear(inst, tank, far)]);
  });

  it('statuses stack and add up', () => {
    const { inst, tank } = setup();
    applyStatus(inst, tank, 'vuln', 10, 0);
    applyStatus(inst, tank, 'vuln', 10, 0);
    applyStatus(inst, tank, 'bulwark', 10, 0);
    expect(statSum(tank, 'dmgTaken')).toBeCloseTo(0.25 * 2 - 0.2);
  });
});

describe('boss mechanics', () => {
  it('a cleave aimed at the target hits with the monster’s full weight; a tail lash behind it does not', () => {
    const inst = new Instance('r', seats, { seed: 3, countdown: 0 });
    inst.tick();
    const [tank, , , melee] = inst.players as [typeof inst.players[0], typeof inst.players[0], typeof inst.players[0], typeof inst.players[0]];
    const m = inst.spawnMob('brute', tank.x, tank.y, 0, 0);
    m.speed = 0;
    m.autoInterval = 1e9;
    m.mob = { ...m.mob!, abilities: [] };
    inst.engage(m);
    m.autoNext = 1e9;
    const hitFor = (rear: boolean, behind: boolean): number => {
      tank.x = m.x + 3;
      tank.y = m.y;
      melee.x = m.x + (behind ? -3 : 3);
      melee.y = m.y + (behind ? 0 : 0.8);
      melee.hp = melee.maxHp;
      melee.statuses = [];
      m.targetId = tank.id;
      m.enmity.set(tank.id, 1e6);
      startAbility(inst, m, { id: 'lash', name: 'Lash', cast: 0.5, potency: 1000, pattern: { kind: 'cleave', radius: 5, angle: Math.PI / 2, rear } });
      run(inst, 0.7);
      return melee.maxHp - melee.hp;
    };
    const front = hitFor(false, false);
    const rear = hitFor(true, true);
    expect(front).toBeGreaterThan(0);
    expect(rear).toBeGreaterThan(0);
    expect(front / rear).toBeGreaterThan(2.5);
  });

  it('a stack shares damage among everyone inside it', () => {
    const inst = new Instance('s', seats, { seed: 3, countdown: 0 });
    inst.tick();
    const boss = [...inst.monsters.values()].find((m) => m.kind === 'boss') as Monster;
    for (const p of inst.players) {
      p.x = boss.x + 6;
      p.y = boss.y;
    }
    boss.targetId = inst.players[0]!.id;
    const before = inst.players.map((p) => p.hp);
    startAbility(inst, boss, { id: 'x', name: 'Test Stack', cast: 1, potency: 8000, pattern: { kind: 'stack', radius: 4 } });
    for (let i = 0; i < 25; i++) inst.tick();
    const taken = inst.players.map((p, i) => before[i]! - p.hp);
    for (const t of taken) expect(t).toBeGreaterThan(0);
    for (const t of taken) expect(t).toBeLessThan((8000 / 4) * 1.6);
  });
});

describe('animation events', () => {
  it('tells clients when heroes attack or use skills, and how long they wind up', () => {
    const { inst, melee, mage } = setup();
    inst.drainEvents();
    basicAttack(inst, melee);
    expect(inst.drainEvents()).toContainEqual({ e: 'act', i: melee.id, k: 'atk', c: 0 });
    expect(useSkill(inst, mage, 'mendingLight', { x: mage.x + 2, y: mage.y })).toBeNull();
    const act = inst.drainEvents().find((ev) => ev.e === 'act' && ev.i === mage.id);
    expect(act).toMatchObject({ k: 'sk', s: 'mendingLight' });
    expect((act as { d?: number }).d).toBeGreaterThan(0.2);
  });

  it('names the skill used and which hit of the combo each swing is', () => {
    const { inst, tank, dummy } = setup();
    const acts = () => inst.drainEvents().filter((ev): ev is Extract<GameEvent, { e: 'act' }> => ev.e === 'act' && ev.i === tank.id);
    tank.aim = { x: dummy.x, y: dummy.y };
    inst.drainEvents();
    // The greatsword's five-hit combo, then round again.
    const hits: (number | undefined)[] = [];
    for (let i = 0; i < 6; i++) {
      basicAttack(inst, tank);
      hits.push(...acts().map((a) => a.c));
      inst.now += 0.5;
    }
    expect(hits).toEqual([0, 1, 2, 3, 4, 0]);
    // A pause long enough to drop the combo starts it over.
    basicAttack(inst, tank);
    inst.now += 5;
    basicAttack(inst, tank);
    expect(acts().map((a) => a.c)).toEqual([1, 0]);
    // Instant skills, and skills with a wind-up, name themselves.
    for (const id of ['parry', 'gravebreaker', 'dreadLeap', 'deathless', 'ruination', 'challenge']) {
      tank.lockUntil = 0;
      tank.cast = null;
      tank.mp = tank.maxMp;
      tank.hp = tank.maxHp;
      expect(useSkill(inst, tank, id, { x: dummy.x, y: dummy.y })).toBeNull();
      const [act] = acts();
      expect(act).toMatchObject({ k: 'sk', s: id });
      expect(act?.c).toBeUndefined();
    }
  });

  it('shows each spinning skill as a sweep all the way round, as far as it strikes', () => {
    const spins = Object.values(SKILLS).filter((s) => s.spin);
    expect(spins.map((s) => s.id).sort()).toEqual(['cataclysmBlade', 'whirlingSpear', 'whirlwind']);
    for (const skill of spins) {
      const { inst, melee, dummy } = setup();
      inst.drainEvents();
      executeSkill(inst, melee, skill, { x: dummy.x, y: dummy.y });
      const shown = inst.drainEvents().filter((ev) => ev.e === 'fx' && ev.s === melee.id);
      const radius = skill.delivery.kind === 'self' ? skill.delivery.radius : NaN;
      expect(shown.filter((ev) => ev.e === 'fx' && ev.k === 'burst'), skill.name).toEqual([]);
      expect(shown, skill.name).toContainEqual(expect.objectContaining({ k: 'arc', r: radius, a: Math.PI * 2 }));
    }
  });

  it('tells clients where a dash ended, and how wide it cut', () => {
    const { inst, melee } = setup();
    const from = { x: melee.x, y: melee.y };
    for (const [id, width] of [['skewer', 2], ['vaultStrike', 0]] as const) {
      melee.x = from.x;
      melee.y = from.y;
      inst.drainEvents();
      executeSkill(inst, melee, SKILLS[id]!, { x: from.x + 3, y: from.y + 1 });
      const dash = inst.drainEvents().find((ev): ev is Extract<GameEvent, { e: 'fx' }> => ev.e === 'fx' && ev.k === 'dash');
      expect(dash, id).toMatchObject({ s: melee.id, x: from.x, y: from.y, a: width });
      expect(dash!.l, id).toBeGreaterThan(1);
      expect(from.x + Math.cos(dash!.d!) * dash!.l!, id).toBeCloseTo(melee.x, 5);
      expect(from.y + Math.sin(dash!.d!) * dash!.l!, id).toBeCloseTo(melee.y, 5);
    }
  });

  it('tells of no lane when a wall turned a dash aside, and strikes along the aim all the same', () => {
    const { inst, melee, dummy } = setup();
    // Up against a wall below, and then aimed into it at a slant.
    while (circleFree(inst.map, melee.x, melee.y + 0.05, melee.radius)) melee.y += 0.05;
    const from = { x: melee.x, y: melee.y };
    const dashTo = (slant: number) => {
      melee.x = from.x;
      melee.y = from.y;
      dummy.x = from.x + Math.cos(slant) * 1.5;
      dummy.y = from.y + Math.sin(slant) * 1.5;
      inst.drainEvents();
      executeSkill(inst, melee, SKILLS.skewer!, { x: from.x + Math.cos(slant) * 5, y: from.y + Math.sin(slant) * 5 });
      const evs = inst.drainEvents();
      expect(evs.some((ev) => ev.e === 'dmg' && ev.t === dummy.id), `${slant}`).toBe(true);
      return evs.find((ev): ev is Extract<GameEvent, { e: 'fx' }> => ev.e === 'fx' && ev.k === 'dash')!;
    };
    expect(dashTo(0).a).toBe(2);
    const slid = dashTo(Math.PI / 4);
    expect(Math.abs(slid.d!)).toBeLessThan(0.2);
    expect(slid.a).toBe(0);
  });

  it('tells clients when monsters wind up their attacks', () => {
    const { inst, tank } = setup();
    const brute = inst.spawnMob('brute', tank.x + 1.5, tank.y, 0, 0);
    inst.engage(brute);
    inst.drainEvents();
    run(inst, 4);
    const acts = inst.drainEvents().filter((ev) => ev.e === 'act' && ev.i === brute.id);
    expect(acts.length).toBeGreaterThan(0);
    expect(acts[0]).toMatchObject({ k: 'atk' });
    // Monsters have no combo or skill ids to tell.
    for (const a of acts) expect(a).not.toHaveProperty('c');
    for (const a of acts) expect(a).not.toHaveProperty('s');
  });
});

/**
 * The Duelists' skills. A foe that is stunned, knocked up or staggered is open, and each Duelist has
 * an opening of their own besides; their right click strikes twice as hard at an open foe. The Q
 * makes the opening, the E goes in and out, and the R is six seconds all out, with no protection.
 * What the Gleam adds to each is in gleam.test.ts, the Firebeast in flameWarden.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { applyDamage, applyStatus, basicAttack, chainStep, dodge, getStatus, isGleaming, isStunned, openTo, useSkill } from '../src/server/sim/combat.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import type { Monster, Player } from '../src/server/sim/types.js';
import { PARTY_EFFECT_RADIUS, PLAYER_RADIUS } from '../src/shared/constants.js';
import { gleamed, isOpen, lengthened, SKILLS, WEAPONS, type Effect } from '../src/shared/content/classes.js';
import type { AbilityDef } from '../src/shared/content/monsters.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import type { Vec } from '../src/shared/geometry.js';
import { T_FLOOR, T_GATE, T_WALL } from '../src/shared/map.js';
import type { GameEvent } from '../src/shared/protocol.js';

const DRAGOON = 'spear';
const BLADEMASTER = 'twin_blades';
const WARDEN = 'flame_sword';
const DUELISTS = [DRAGOON, BLADEMASTER, WARDEN];
/** Each Duelist's right click, Q, E, R and F. */
const kit = (weapon: string): [string, string, string, string, string] => WEAPONS[weapon]!.skills as [string, string, string, string, string];
const killing = (weapon: string): string => kit(weapon)[0];

interface Fight {
  inst: Instance;
  p: Player;
  tank: Player;
  others: Player[];
  foe: Monster;
  foes: Monster[];
}
interface Placed {
  x: number;
  y?: number;
  kind?: 'brute' | 'boss';
}

/** A Duelist on open floor with foes that never die, move or strike, `x` and `y` tiles from them, and nobody playing for anyone. */
function fight(weapon: string, foes: Placed[] = [{ x: 2 }]): Fight {
  const seats: Seat[] = [
    { ownerId: 'tank', name: 'Tank', role: 'tank', weapon: 'sword_shield' },
    { ownerId: 'mage', name: 'Mage', role: 'mage', weapon: 'staff' },
    { ownerId: 'ranger', name: 'Ranger', role: 'ranger', weapon: 'bow' },
    { ownerId: 'duelist', name: 'Duelist', role: 'melee', weapon },
  ];
  const inst = new Instance('duel', seats, { seed: 7, countdown: 0 });
  inst.tick();
  const { map } = inst;
  const c = { x: Math.floor(map.w / 2) + 0.5, y: Math.floor(map.h / 2) + 0.5 };
  for (let y = Math.floor(c.y) - 14; y <= c.y + 14; y++) for (let x = Math.floor(c.x) - 26; x <= c.x + 26; x++) if (x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1) map.tiles[y * map.w + x] = T_FLOOR;
  const boss = [...inst.monsters.values()].find((m) => m.kind === 'boss')!;
  inst.monsters.clear();
  inst.rooms.length = 0;
  const p = inst.players[3]!;
  p.x = c.x;
  p.y = c.y;
  const others = inst.players.slice(0, 3);
  others.forEach((o, i) => {
    o.x = c.x - 9;
    o.y = c.y - 2 + i * 2;
  });
  const placed = foes.map((f) => {
    const m = f.kind === 'boss' ? boss : inst.spawnMob('brute', 0, 0, 0, 0);
    inst.monsters.set(m.id, m);
    m.x = c.x + f.x;
    m.y = c.y + (f.y ?? 0);
    m.hp = m.maxHp = 1e9;
    m.speed = 0;
    m.autoInterval = 1e9;
    m.autoNext = 1e9;
    m.nextStepAt = 1e9;
    m.inIntro = false;
    m.staggerMax = 1e6;
    if (m.mob) m.mob = { ...m.mob, abilities: [] };
    return m;
  });
  const foe = placed[0]!;
  p.aim = { x: foe.x, y: foe.y };
  inst.drainEvents();
  return { inst, p, tank: others[0]!, others, foe, foes: placed };
}

type Blow = Extract<GameEvent, { e: 'dmg' }>;
const ticks = (f: Fight, seconds: number): GameEvent[] => {
  const evs: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 20); i++) {
    f.inst.tick();
    evs.push(...f.inst.drainEvents());
  }
  return evs;
};

/** Uses a skill now, whatever its cooldown, lets a wind-up or a flight end, and returns the blows it struck. */
function use(f: Fight, id: string, aim: Vec = { x: f.foe.x, y: f.foe.y }): Blow[] {
  f.p.lockUntil = 0;
  f.p.cooldowns.delete(id);
  f.inst.drainEvents();
  expect(useSkill(f.inst, f.p, id, aim), id).toBeNull();
  const evs = f.inst.drainEvents();
  while (f.p.cast) evs.push(...ticks(f, 0.05));
  if (SKILLS[id]!.delivery.kind === 'projectile') evs.push(...ticks(f, 0.6));
  return evs.filter((ev): ev is Blow => ev.e === 'dmg' && ev.s === f.p.id && ev.n === SKILLS[id]!.name);
}
/** The next hit of the combo, or the hit named, at the foe. */
function swing(f: Fight, hit = chainStep(f.inst, f.p), aim: Vec = { x: f.foe.x, y: f.foe.y }): Blow[] {
  Object.assign(f.p, { chain: hit, chainResetAt: f.inst.now + 5, basicReadyAt: 0, aim });
  f.inst.drainEvents();
  basicAttack(f.inst, f.p);
  return f.inst.drainEvents().filter((ev): ev is Blow => ev.e === 'dmg' && ev.s === f.p.id);
}
/** A blow's potency, its crit undone. Every blow varies by a twentieth either way. */
const potency = (f: Fight, ev: Blow | undefined): number => (ev ? ev.v / (ev.c ? 1.5 : 1) / (f.p.power / 100) : 0);
const about = (got: number, want: number, what = ''): void => {
  expect(got, `${what}: at least potency ${want}, give or take`).toBeGreaterThanOrEqual(want * 0.949);
  expect(got, `${what}: at most potency ${want}, give or take`).toBeLessThanOrEqual(want * 1.051);
};
const base = (id: string, lit = false): number => (lit ? gleamed(SKILLS[id]!) : SKILLS[id]!).effects.reduce((n, e) => n + (e.kind === 'damage' ? e.potency : 0), 0);
const gleam = (f: Fight): void => {
  f.p.gleamUntil = f.inst.now + 4;
};
const left = (f: Fight, m: Monster | Player, id: string): number => (getStatus(m, id)?.expires ?? f.inst.now) - f.inst.now;
const gap = (f: Fight, m: Monster): number => Math.hypot(m.x - f.p.x, m.y - f.p.y) - m.radius;
const ability = (extra: Partial<AbilityDef> = {}): AbilityDef => ({ id: 'test', name: 'Test', cast: 3, potency: 100, pattern: { kind: 'raidwide' }, ...extra });
const winds = (f: Fight, m: Monster, extra: Partial<AbilityDef> = {}, seconds = 3): void => {
  const a = ability(extra);
  m.cast = { ability: a, name: a.name, start: f.inst.now, end: f.inst.now + seconds, telegraphs: [], targetId: f.p.id };
};

/** What lays a foe open to each hero alone. */
const OWN: Record<string, (f: Fight, m: Monster) => void> = {
  [DRAGOON]: (f, m) => winds(f, m),
  [BLADEMASTER]: (_f, m) => void (m.hp = m.maxHp * 0.49),
  [WARDEN]: (f, m) => applyStatus(f.inst, m, 'ablaze', 2, f.p.id),
};

describe('an open foe', () => {
  it('is one that is stunned, knocked down, in the air or staggered: every Duelist’s right click strikes it twice as hard, gleaming or not', () => {
    for (const w of DUELISTS) {
      const id = killing(w);
      expect(SKILLS[id]!.opening!.times, id).toBe(2);
      for (const lit of [false, true]) {
        for (const status of [null, 'stun', 'felled', 'airborne', 'staggered']) {
          const f = fight(w);
          if (lit) gleam(f);
          if (status) applyStatus(f.inst, f.foe, status, 5, f.p.id);
          expect(openTo(SKILLS[id]!, f.foe)).toBe(!!status);
          const [blow] = use(f, id);
          expect(blow!.o, `${id} on ${status}`).toBe(status ? 1 : undefined);
          about(potency(f, blow), base(id, lit) * (status ? 2 : 1) * (1 + (STATUSES[status ?? '']?.dmgTaken ?? 0)), `${id} on ${status}`);
        }
      }
    }
  });

  it('is open to each Duelist in a way of their own as well, and to them alone', () => {
    for (const w of DUELISTS) {
      for (const [whose, opens] of Object.entries(OWN)) {
        const f = fight(w);
        opens(f, f.foe);
        const [blow] = use(f, killing(w));
        expect(blow!.o, `${killing(w)}, the opening of ${whose}`).toBe(w === whose ? 1 : undefined);
        about(potency(f, blow), base(killing(w)) * (w === whose ? 2 : 1), killing(w));
      }
    }
  });

  it('is struck twice as hard, not more, however many reasons there are, and a critical hit comes on top', () => {
    for (const w of DUELISTS) {
      let crits = 0;
      for (let i = 0; i < 40; i++) {
        const f = fight(w);
        for (let k = 0; k < i; k++) f.inst.rng.next();
        OWN[w]!(f, f.foe);
        applyStatus(f.inst, f.foe, 'stun', 5, f.p.id);
        applyStatus(f.inst, f.foe, 'felled', 5, f.p.id);
        const [blow] = use(f, killing(w));
        if (blow!.c) crits++;
        about(potency(f, blow), base(killing(w)) * 2, killing(w));
      }
      expect(crits, w).toBeGreaterThan(0);
      expect(crits, w).toBeLessThan(40);
    }
  });

  it('is nothing to any other skill, or to a swing', () => {
    for (const w of DUELISTS) {
      for (const id of kit(w).slice(1)) {
        expect(SKILLS[id]!.opening, id).toBeUndefined();
        if (!base(id)) continue;
        const f = fight(w);
        OWN[w]!(f, f.foe);
        applyStatus(f.inst, f.foe, 'stun', 5, f.p.id);
        const [blow] = use(f, id);
        expect(blow!.o, id).toBeUndefined();
        about(potency(f, blow), base(id), id);
      }
      const f = fight(w);
      applyStatus(f.inst, f.foe, 'stun', 5, f.p.id);
      const [blow] = swing(f, 0);
      expect(blow!.o).toBeUndefined();
      about(potency(f, blow), base(WEAPONS[w]!.basic.hits[0]!), w);
    }
    // Nor does any hero but a Duelist have a skill for it.
    expect(Object.values(SKILLS).filter((s) => s.opening).map((s) => s.id).sort()).toEqual(DUELISTS.map(killing).sort());
  });

  it('is judged foe by foe, and as the blow lands', () => {
    for (const w of DUELISTS) {
      const f = fight(w, [{ x: 1.8 }, { x: 3 }]);
      applyStatus(f.inst, f.foes[1]!, 'stun', 5, f.p.id);
      const blows = use(f, killing(w));
      expect(Object.fromEntries(blows.map((b) => [b.t, !!b.o])), w).toEqual({ [f.foes[0]!.id]: false, [f.foes[1]!.id]: true });
    }
    // Executioner takes 0.4s to fall: a stun that is over by then is no use, one that comes meanwhile is.
    const late = fight(BLADEMASTER);
    applyStatus(late.inst, late.foe, 'stun', 0.2, late.p.id);
    expect(use(late, 'executioner')[0]!.o).toBeUndefined();
    const timely = fight(BLADEMASTER);
    expect(useSkill(timely.inst, timely.p, 'executioner', timely.foe)).toBeNull();
    applyStatus(timely.inst, timely.foe, 'stun', 1, timely.tank.id);
    expect(ticks(timely, 0.5).find((ev): ev is Blow => ev.e === 'dmg')!.o).toBe(1);
  });

  it('is told apart on the client from its snapshot as on the server', () => {
    for (const w of DUELISTS) {
      const skill = SKILLS[killing(w)]!;
      const f = fight(w);
      const seen = (): boolean => isOpen(skill.opening!, { statuses: f.foe.statuses.map((s) => s.id), hp: f.foe.hp / f.foe.maxHp, winding: !!f.foe.cast && !f.foe.cast.ability.minor });
      expect(seen()).toBe(false);
      expect(openTo(skill, f.foe)).toBe(false);
      OWN[w]!(f, f.foe);
      expect(seen()).toBe(true);
      expect(openTo(skill, f.foe)).toBe(true);
    }
  });

  it('takes a tank’s stun as well as the Duelist’s own', () => {
    const f = fight(DRAGOON);
    f.tank.x = f.foe.x - 2;
    f.tank.y = f.foe.y;
    expect(useSkill(f.inst, f.tank, 'dawnbreak', f.foe)).toBeNull();
    for (let i = 0; i < 40 && !isStunned(f.foe); i++) f.inst.tick();
    expect(isStunned(f.foe)).toBe(true);
    expect(use(f, 'piercingThrust')[0]!.o).toBe(1);
  });
});

describe('the Duelists’ tooltips', () => {
  it('give every number of the skill', () => {
    const shown = (e: Effect): string[] => {
      switch (e.kind) {
        case 'damage':
          return [`otency ${e.potency}`];
        case 'stun':
          return [`${e.duration}s`];
        case 'pull':
          return [`up to ${e.distance} tiles`];
        case 'status':
          return [`${e.duration}s`];
        default:
          return [];
      }
    };
    for (const w of DUELISTS) {
      for (const id of kit(w)) {
        const s = SKILLS[id]!;
        const d = s.delivery;
        // How long fresh fire counts stands where it is used: on Inferno Burst.
        for (const e of s.effects) if (e.kind !== 'status' || e.status !== 'ablaze') for (const words of shown(e)) expect(s.description, id).toContain(words);
        const tiles = d.kind === 'thrust' ? d.length : d.kind === 'arc' ? d.radius + PLAYER_RADIUS : d.kind === 'self' || d.kind === 'ground' ? d.radius : d.kind === 'projectile' || d.kind === 'leap' ? d.range : d.kind === 'dash' ? d.distance : null;
        // Cataclysm Blades has always said only "around you".
        if (tiles !== null && id !== 'cataclysmBlade') expect(s.description, id).toMatch(new RegExp(`\\b${tiles} tiles`));
        if (d.kind === 'leap') expect(s.description, id).toContain(`${d.radius} tiles`);
        if (s.again) expect(s.description, id).toContain(`Within ${s.again}s`);
        if (s.opening) expect(s.description, id).toContain('double on an open foe: one that is stunned, in the air, staggered or ');
        // Nobody is promised protection they do not get.
        if (s.slot === 'r') expect(s.description, id).toMatch(/It does not protect you\.$/);
      }
    }
    expect(SKILLS.infernoBurst!.description).toContain(`set on fire in the last ${(SKILLS.flashfire!.effects.find((e) => e.kind === 'status' && e.status === 'ablaze') as { duration: number }).duration}s`);
    expect(SKILLS.executioner!.description).toContain('below half its health');
    expect((SKILLS.executioner!.opening!.own as { hp: number }).hp).toBe(0.5);
    const { reach, dmgDealt } = STATUSES.wyrmsReach!;
    for (const text of [SKILLS.wyrmsReach!.description, STATUSES.wyrmsReach!.description]) {
      expect(text).toContain(`reach ${reach} tiles further`);
      expect(text).toContain(`${dmgDealt! * 100}% more damage`);
    }
    for (const text of [SKILLS.kindle!.description, STATUSES.kindle!.description]) expect(text).toContain(`flares for potency ${STATUSES.kindle!.flare} more`);
    expect(SKILLS.twinTempo!.description).toContain(`a swing every ${WEAPONS.twin_blades!.basic.interval * (1 - STATUSES.twinTempo!.haste!)}s`);
    expect(STATUSES.twinTempo!.haste).toBe(0.5);
  });

  it('mention a boss’s stagger where the skill builds it, and only there', () => {
    for (const w of DUELISTS) {
      for (const id of kit(w).slice(0, 4)) {
        const f = fight(w, [{ x: 2.6, kind: 'boss' }]);
        f.foe.stagger = 0;
        use(f, id);
        expect(f.foe.stagger > 0, id).toBe(/Builds a boss’s stagger/.test(SKILLS[id]!.description));
        // A boss is never held or moved, only worn down.
        expect(isStunned(f.foe), id).toBe(false);
      }
    }
  });

  it('are right that no R protects: every blow lands as hard as ever', () => {
    for (const w of DUELISTS) {
      const f = fight(w);
      applyDamage(f.inst, f.foe, f.p, 1000);
      const plain = f.p.maxHp - f.p.hp;
      f.p.hp = f.p.maxHp;
      use(f, kit(w)[3]);
      applyDamage(f.inst, f.foe, f.p, 1000);
      expect(f.p.maxHp - f.p.hp, w).toBe(plain);
      expect(plain).toBeGreaterThan(0);
    }
  });

  it('are right that nothing of theirs throws foes out of the others’ reach any more', () => {
    for (const w of DUELISTS) for (const id of kit(w)) for (const s of [SKILLS[id]!, gleamed(SKILLS[id]!)]) expect(s.effects.some((e) => e.kind === 'knockback' || e.kind === 'knockup'), id).toBe(false);
    for (const [w, id] of [[DRAGOON, 'sweepingStrike'], [DRAGOON, 'piercingThrust'], [WARDEN, 'infernoBurst'], [WARDEN, 'flashfire']] as const) {
      const f = fight(w);
      const at = { x: f.foe.x, y: f.foe.y };
      use(f, id);
      expect({ x: f.foe.x, y: f.foe.y }, id).toEqual(at);
    }
  });
});

describe('the Dragoon', () => {
  it('Piercing Thrust: through every foe in a line 8 tiles long, open while a heavy blow or a spell is wound up', () => {
    const f = fight(DRAGOON, [{ x: 2 }, { x: 7.8 }, { x: 5, y: 3 }, { x: 9.5 }]);
    const struck = use(f, 'piercingThrust');
    expect(struck.map((b) => b.t)).toEqual([f.foes[0]!.id, f.foes[1]!.id]);
    for (const b of struck) about(potency(f, b), 400);
    for (const [extra, opens] of [
      [{}, true],
      [{ interruptible: true, pattern: { kind: 'bolt' } }, true],
      // A routine swing shows no cast bar.
      [{ minor: true }, false],
    ] as [Partial<AbilityDef>, boolean][]) {
      const g = fight(DRAGOON);
      winds(g, g.foe, extra);
      expect(!!use(g, 'piercingThrust')[0]!.o).toBe(opens);
      g.foe.cast = null;
      expect(use(g, 'piercingThrust')[0]!.o, 'the cast is over').toBeUndefined();
    }
  });

  it('Piercing Thrust stops at a wall and at a closed gate, however long: it neither strikes nor wakes what stands behind', () => {
    for (const [tile, struck] of [[T_FLOOR, 1], [T_WALL, 0], [T_GATE, 0]] as const) {
      for (const [lit, long] of [[false, false], [true, false], [false, true], [true, true]] as const) {
        const f = fight(DRAGOON, [{ x: 5 }]);
        f.foe.engaged = false;
        const { map } = f.inst;
        for (let y = -3; y <= 3; y++) map.tiles[(Math.floor(f.p.y) + y) * map.w + Math.floor(f.p.x) + 2] = tile;
        if (lit) gleam(f);
        if (long) applyStatus(f.inst, f.p, 'wyrmsReach', 6, f.p.id);
        expect(use(f, 'piercingThrust'), `tile ${tile}`).toHaveLength(struck);
        expect(f.foe.engaged).toBe(struck === 1);
        // One that would strike nobody keeps the Gleam.
        expect(isGleaming(f.inst, f.p)).toBe(lit && !struck);
      }
    }
  });

  it('Sweeping Strike: knocks down every foe within 5 tiles in front for a second, and breaks off what they were at', () => {
    const f = fight(DRAGOON, [{ x: 2 }, { x: 0.5, y: 4 }, { x: 0.5, y: -4 }, { x: -3 }, { x: 7 }]);
    winds(f, f.foe, { interruptible: false });
    const struck = use(f, 'sweepingStrike');
    expect(new Set(struck.map((b) => b.t))).toEqual(new Set(f.foes.slice(0, 3).map((m) => m.id)));
    for (const b of struck) about(potency(f, b), 160);
    expect(f.foe.cast).toBeNull();
    for (const m of f.foes.slice(0, 3)) {
      expect(left(f, m, 'felled')).toBeCloseTo(1, 5);
      // Off its feet it is held as by any stun.
      expect(isStunned(m)).toBe(true);
      expect(openTo(SKILLS.piercingThrust!, m)).toBe(true);
    }
    ticks(f, 1.05);
    expect(isStunned(f.foe)).toBe(false);
    expect(openTo(SKILLS.piercingThrust!, f.foe)).toBe(false);
  });

  it('a foe that has been knocked down does nothing: it neither walks nor strikes nor casts until it is up', () => {
    const f = fight(DRAGOON, [{ x: 6 }]);
    Object.assign(f.foe, { speed: 3, autoInterval: 0.5, autoNext: 0 });
    f.inst.engage(f.foe);
    f.foe.enmity.set(f.p.id, 1e6);
    applyStatus(f.inst, f.foe, 'felled', 1, f.p.id);
    const at = f.foe.x;
    ticks(f, 0.9);
    expect(f.foe.x).toBe(at);
    expect(f.p.hp).toBe(f.p.maxHp);
    ticks(f, 1);
    expect(f.foe.x).toBeLessThan(at);
  });

  it('Vault Strike: over the crowd to where you aim, up to 7 tiles, untouchable on the way, onto every foe within 2.5', () => {
    const f = fight(DRAGOON, [{ x: 2 }, { x: 7 }, { x: 7, y: 2.6 }, { x: 11.5 }]);
    const from = { x: f.p.x, y: f.p.y };
    const struck = use(f, 'vaultStrike', { x: from.x + 20, y: from.y });
    expect(f.p.x - from.x).toBeCloseTo(7, 1);
    expect(struck.map((b) => b.t).sort()).toEqual([f.foes[1]!.id, f.foes[2]!.id].sort());
    for (const b of struck) about(potency(f, b), 180);
    applyDamage(f.inst, f.foe, f.p, 5000);
    expect(f.p.hp).toBe(f.p.maxHp);
    ticks(f, 0.45);
    applyDamage(f.inst, f.foe, f.p, 5000);
    expect(f.p.hp).toBeLessThan(f.p.maxHp);
    // Nearer, if that is where they aim.
    const near = fight(DRAGOON);
    use(near, 'vaultStrike', { x: near.p.x - 3, y: near.p.y });
    expect(near.p.x - near.foe.x).toBeCloseTo(-5, 1);
  });

  describe('Wyrm’s Reach', () => {
    const lance = (f: Fight): Fight => {
      use(f, 'wyrmsReach');
      expect(left(f, f.p, 'wyrmsReach')).toBeCloseTo(6, 5);
      return f;
    };

    it('makes every hit of the combo and Piercing Thrust reach 5 tiles further, and shows them as long as they are', () => {
      const plain = (d: (typeof SKILLS)[string]['delivery']): number => (d.kind === 'thrust' ? d.length : d.kind === 'arc' ? d.radius + PLAYER_RADIUS : NaN);
      WEAPONS.spear!.basic.hits.forEach((id, hit) => {
        for (const long of [false, true]) {
          const f = fight(DRAGOON);
          const reach = plain(SKILLS[id]!.delivery) + (long ? 5 : 0);
          if (long) lance(f);
          // Its near edge a shade inside the reach, then a shade outside.
          f.foe.x = f.p.x + reach + f.foe.radius - 0.1;
          expect(swing(f, hit), `${id} at ${reach} tiles`).toHaveLength(1);
          f.foe.x += 0.35;
          Object.assign(f.p, { chain: hit, chainResetAt: f.inst.now + 5, basicReadyAt: 0 });
          f.inst.drainEvents();
          basicAttack(f.inst, f.p);
          const evs = f.inst.drainEvents();
          expect(evs.filter((ev) => ev.e === 'dmg'), `${id} beyond ${reach} tiles`).toEqual([]);
          const fx = evs.find((ev) => ev.e === 'fx' && (ev.k === 'arc' || ev.k === 'thrust')) as Extract<GameEvent, { e: 'fx' }>;
          expect(fx.r, id).toBeCloseTo(reach, 1);
        }
      });
      const f = lance(fight(DRAGOON, [{ x: 13.2 }]));
      expect(use(f, 'piercingThrust')).toHaveLength(1);
      f.foe.x += 1;
      expect(use(f, 'piercingThrust')).toHaveLength(0);
    });

    it('lengthens nothing else: not Sweeping Strike, not Vault Strike, not Skewer', () => {
      for (const id of ['sweepingStrike', 'vaultStrike', 'skewer', 'infernoBurst', 'firebeast.basic1']) if (SKILLS[id]!.slot !== 'basic') expect(lengthened(SKILLS[id]!, 5), id).toBe(SKILLS[id]);
      const f = lance(fight(DRAGOON, [{ x: 7 }]));
      expect(use(f, 'sweepingStrike')).toHaveLength(0);
    });

    it('makes everything they do 15% stronger', () => {
      const f = lance(fight(DRAGOON));
      for (const id of ['sweepingStrike', 'vaultStrike']) {
        f.foe.statuses = [];
        about(potency(f, use(f, id)[0]), base(id) * 1.15, id);
      }
      f.p.x = f.foe.x - 2;
      about(potency(f, swing(f, 0)[0]), base('spear.basic1') * 1.15);
    });

    it('reaches as far as the wielder can see and no further, but never misses what the plain lance strikes', () => {
      const f = lance(fight(DRAGOON, [{ x: 7 }]));
      const { map } = f.inst;
      const wall = (x: number): void => {
        for (let y = -6; y <= 6; y++) map.tiles[(Math.floor(f.p.y) + y) * map.w + Math.floor(f.p.x) + x] = T_WALL;
      };
      expect(swing(f, 3)).toHaveLength(1);
      wall(4);
      expect(swing(f, 3)).toHaveLength(0);
      // Round a corner, with the way to its middle blocked, a foe right in front of them is struck either way.
      for (const long of [false, true]) {
        const g = fight(DRAGOON, [{ x: 2.6, y: 0 }]);
        if (long) lance(g);
        g.inst.map.tiles[Math.floor(g.p.y) * g.inst.map.w + Math.floor(g.p.x) + 1] = T_WALL;
        expect(swing(g, 1), long ? 'lengthened' : 'plain').toHaveLength(1);
      }
    });

    it('lets a Gleam go into a thrust at a foe only the longer lance reaches, and keeps it from one beyond', () => {
      const f = lance(fight(DRAGOON, [{ x: 11 }]));
      gleam(f);
      about(potency(f, use(f, 'piercingThrust')[0]), 500 * 1.15);
      expect(isGleaming(f.inst, f.p)).toBe(false);
      gleam(f);
      f.foe.x += 6;
      expect(use(f, 'piercingThrust')).toHaveLength(0);
      expect(isGleaming(f.inst, f.p)).toBe(true);
    });

    it('is over after 6 seconds, and gleaming it has Piercing Thrust ready again at once', () => {
      const f = lance(fight(DRAGOON, [{ x: 7 }]));
      ticks(f, 6.05);
      expect(swing(f, 0)).toHaveLength(0);
      for (const lit of [false, true]) {
        const g = fight(DRAGOON);
        use(g, 'piercingThrust');
        expect(g.p.cooldowns.get('piercingThrust')! - g.inst.now).toBeCloseTo(8, 5);
        if (lit) gleam(g);
        use(g, 'wyrmsReach');
        g.p.lockUntil = 0;
        expect(useSkill(g.inst, g.p, 'piercingThrust', g.foe)).toBe(lit ? null : 'Not ready yet');
      }
    });
  });
});

describe('the Blademaster', () => {
  it('Executioner: falls 5 tiles ahead after its wind-up, on foes below half their health twice as hard', () => {
    const f = fight(BLADEMASTER, [{ x: 2 }, { x: 5 }, { x: 7 }]);
    const start = f.inst.now;
    const struck = use(f, 'executioner');
    expect(f.inst.now - start).toBeCloseTo(0.4, 5);
    expect(struck.map((b) => b.t)).toEqual([f.foes[0]!.id, f.foes[1]!.id]);
    about(potency(f, struck[0]), 450);
    f.foe.hp = f.foe.maxHp * 0.5;
    expect(use(f, 'executioner')[0]!.o, 'at half').toBeUndefined();
    f.foe.hp = f.foe.maxHp * 0.4999;
    expect(use(f, 'executioner')[0]!.o, 'below half').toBe(1);
  });

  it('Executioner: they walk while they wind it up, and it falls from where they are by then, toward where they aim by then', () => {
    // One foe ahead, and one off to the side that only comes within reach on the way.
    const f = fight(BLADEMASTER, [{ x: 3 }, { x: 0, y: 7 }]);
    const wind = (walk: (k: number) => void): Blow[] => {
      f.p.lockUntil = 0;
      f.p.cooldowns.clear();
      f.inst.drainEvents();
      expect(useSkill(f.inst, f.p, 'executioner', f.foe)).toBeNull();
      const evs: GameEvent[] = [];
      for (let i = 0; f.p.cast; i++) {
        walk(i);
        f.inst.tick();
        evs.push(...f.inst.drainEvents());
      }
      return evs.filter((ev): ev is Blow => ev.e === 'dmg' && ev.s === f.p.id);
    };
    const home = { x: f.p.x, y: f.p.y };
    const struck = wind(() => {
      f.inst.handleMove(f.p, f.p.x, f.p.y + 0.3, 0, f.p.epoch, f.foes[1]!);
    });
    expect(f.p.y - home.y).toBeGreaterThan(2);
    expect(struck.map((b) => b.t)).toEqual([f.foes[1]!.id]);
    expect(f.p.cooldowns.has('executioner')).toBe(true);

    // A roll and a stun break it off all the same, and nothing is spent.
    for (const [what, breaks] of [['roll', () => void dodge(f.inst, f.p, 0, -1)], ['stun', () => void applyStatus(f.inst, f.p, 'stun', 0.5, f.foe.id)]] as const) {
      f.p.stamina = f.p.maxStamina;
      expect(wind((i) => void (i === 2 && breaks())), what).toEqual([]);
      expect(f.p.cooldowns.has('executioner'), what).toBe(false);
      ticks(f, 1);
    }
  });

  it('Galeturn: every foe within 4.5 tiles is dragged up to 3 tiles in, struck and stunned for a second', () => {
    const f = fight(BLADEMASTER, [{ x: 2 }, { x: -4.6 }, { x: 0, y: 4.6 }, { x: 0, y: -6 }]);
    const were = f.foes.map((m) => gap(f, m));
    const struck = use(f, 'galeturn');
    expect(new Set(struck.map((b) => b.t))).toEqual(new Set(f.foes.slice(0, 3).map((m) => m.id)));
    for (const b of struck) about(potency(f, b), 160);
    for (const [i, m] of f.foes.entries()) {
      const moved = were[i]! - gap(f, m);
      if (i === 3) {
        expect(moved).toBe(0);
        continue;
      }
      expect(moved).toBeGreaterThan(0.3);
      expect(moved).toBeLessThanOrEqual(3 + 1e-6);
      // To within reach of the blades, never through the hero.
      expect(gap(f, m)).toBeGreaterThan(f.p.radius);
      expect(gap(f, m)).toBeLessThan(2.5);
      expect(left(f, m, 'stun')).toBeCloseTo(1, 5);
      expect(openTo(SKILLS.executioner!, m)).toBe(true);
    }
    expect(use(f, 'executioner')[0]!.o).toBe(1);
  });

  describe('Blademaster’s Lunge', () => {
    const press = (f: Fight, aim: Vec): string | null => {
      f.p.lockUntil = 0;
      return useSkill(f.inst, f.p, 'bladeLunge', aim);
    };

    it('goes 4 tiles through every foe in its path, untouchable on the way', () => {
      const f = fight(BLADEMASTER, [{ x: 2 }, { x: 3.4, y: 0.5 }, { x: 2, y: 3 }]);
      const from = f.p.x;
      const struck = use(f, 'bladeLunge');
      expect(f.p.x - from).toBeCloseTo(4, 1);
      expect(struck.map((b) => b.t)).toEqual([f.foes[0]!.id, f.foes[1]!.id]);
      for (const b of struck) about(potency(f, b), 80);
      applyDamage(f.inst, f.foe, f.p, 5000);
      expect(f.p.hp).toBe(f.p.maxHp);
      ticks(f, 0.3);
      applyDamage(f.inst, f.foe, f.p, 5000);
      expect(f.p.hp).toBeLessThan(f.p.maxHp);
    });

    it('can be used once more within 2 seconds, any way they like, on the cooldown of the first', () => {
      const f = fight(BLADEMASTER);
      const { x, y } = f.p;
      const start = f.inst.now;
      expect(press(f, f.foe)).toBeNull();
      expect(f.p.cooldowns.get('bladeLunge')).toBeCloseTo(start + 9, 5);
      expect(f.inst.meSnap(f.p).again).toEqual({ bladeLunge: expect.closeTo(start + 2, 1) });
      // Not in the same breath.
      expect(useSkill(f.inst, f.p, 'bladeLunge', f.foe)).toBe('Not ready yet');
      ticks(f, 1.9);
      expect(press(f, { x: f.p.x, y: f.p.y - 9 })).toBeNull();
      expect(f.p.x).toBeCloseTo(x + 4, 1);
      expect(f.p.y).toBeCloseTo(y - 4, 1);
      expect(f.p.cooldowns.get('bladeLunge')).toBeCloseTo(start + 9, 5);
      expect(f.inst.meSnap(f.p).again).toBeUndefined();
      expect(press(f, f.foe)).toBe('Not ready yet');
      f.inst.now = start + 9;
      expect(press(f, f.foe)).toBeNull();
      expect(press(f, f.foe), 'and once more again').toBeNull();
    });

    it('is not kept past its 2 seconds, nor past a fall, a wipe or a stun', () => {
      const late = fight(BLADEMASTER);
      expect(press(late, late.foe)).toBeNull();
      ticks(late, 2.05);
      expect(press(late, late.foe)).toBe('Not ready yet');

      const fallen = fight(BLADEMASTER);
      expect(press(fallen, fallen.foe)).toBeNull();
      fallen.inst.kill(fallen.p, null);
      expect(press(fallen, fallen.foe)).toBe('You are knocked out');
      fallen.inst.revive(fallen.p, 0.5);
      expect(press(fallen, fallen.foe)).toBe('Not ready yet');

      const stunned = fight(BLADEMASTER);
      expect(press(stunned, stunned.foe)).toBeNull();
      applyStatus(stunned.inst, stunned.p, 'stun', 0.5, stunned.foe.id);
      expect(press(stunned, stunned.foe)).toBe('You are stunned');

      const wiped = fight(BLADEMASTER);
      expect(press(wiped, wiped.foe)).toBeNull();
      for (const o of wiped.inst.players) wiped.inst.kill(o, null);
      for (let i = 0; i < 400 && wiped.p.dead; i++) wiped.inst.tick();
      expect(wiped.p.dead).toBe(false);
      expect(wiped.p.again.size).toBe(0);
    });

    it('stays there for the companion who takes over when a player drops out', () => {
      const f = fight(BLADEMASTER);
      expect(press(f, f.foe)).toBeNull();
      f.inst.setBotControl('duelist', true);
      expect(press(f, f.foe)).toBeNull();
      expect(press(f, f.foe)).toBe('Not ready yet');
    });

    it('takes a Gleam on the first or on the second, once', () => {
      for (const which of [0, 1]) {
        const f = fight(BLADEMASTER);
        const lit: boolean[] = [];
        for (const i of [0, 1]) {
          f.p.x = f.foe.x - 2;
          if (i === which) gleam(f);
          f.inst.drainEvents();
          expect(press(f, f.foe)).toBeNull();
          lit.push(f.inst.drainEvents().some((ev) => ev.e === 'act' && ev.i === f.p.id && ev.g === 1));
        }
        expect(lit).toEqual([which === 0, which === 1]);
        expect(f.p.chain).toBe(2);
        expect(press(f, f.foe)).toBe('Not ready yet');
      }
      // Out through nobody, it is not wasted.
      const f = fight(BLADEMASTER);
      expect(press(f, f.foe)).toBeNull();
      gleam(f);
      expect(press(f, { x: f.p.x + 9, y: f.p.y })).toBeNull();
      expect(isGleaming(f.inst, f.p)).toBe(true);
    });
  });

  it('Twin Tempo: a swing every 0.45 seconds for 6 seconds, to the tick, and half the wind-up on both great blows', () => {
    const f = fight(BLADEMASTER);
    const swings = (seconds: number): number[] => {
      const at: number[] = [];
      f.p.attacking = true;
      for (let i = 0; i < Math.round(seconds * 20); i++) {
        f.inst.tick();
        if (f.inst.drainEvents().some((ev) => ev.e === 'act' && ev.i === f.p.id && ev.k === 'atk')) at.push(f.inst.now);
      }
      f.p.attacking = false;
      return at;
    };
    const every = (at: number[]): number[] => [...new Set(at.slice(1).map((t, i) => Math.round((t - at[i]!) * 100) / 100))];
    // Without it, every 0.9 seconds, as near as the server's ticks come to it.
    const plain = every(swings(6));
    expect(Math.min(...plain)).toBe(0.9);
    expect(Math.max(...plain)).toBeLessThanOrEqual(0.95);
    ticks(f, 1);
    f.p.gleamUntil = -1;
    use(f, 'twinTempo');
    expect(left(f, f.p, 'twinTempo')).toBeCloseTo(6, 5);
    expect(every(swings(6))).toEqual([0.45]);
    ticks(f, 1);
    expect(Math.min(...every(swings(3))), 'over').toBe(0.9);

    for (const [id, plain] of [['executioner', 0.4], ['cataclysmBlade', 0.6]] as const) {
      for (const fast of [false, true]) {
        const g = fight(BLADEMASTER);
        if (fast) use(g, 'twinTempo');
        const start = g.inst.now;
        expect(use(g, id)).toHaveLength(1);
        expect(g.inst.now - start, id).toBeCloseTo(fast ? plain / 2 : plain, 5);
      }
    }
    // Gleaming, it lasts 8 seconds.
    gleam(f);
    use(f, 'twinTempo');
    expect(left(f, f.p, 'twinTempo')).toBeCloseTo(8, 5);
  });
});

describe('the Flame Warden', () => {
  it('Inferno Burst: every foe within 3 tiles of the blast, twice as hard on those set on fire in the last 2 seconds', () => {
    // The blast lands 2.5 tiles ahead.
    const f = fight(WARDEN, [{ x: 2 }, { x: 2.5, y: 3.2 }, { x: 2.5, y: -4.2 }]);
    const struck = use(f, 'infernoBurst', { x: f.p.x + 9, y: f.p.y });
    expect(struck.map((b) => b.t)).toEqual([f.foes[0]!.id, f.foes[1]!.id]);
    for (const b of struck) about(potency(f, b), 450);
    for (const id of ['blazingCrescent', 'flashfire']) {
      const g = fight(WARDEN);
      use(g, id);
      g.p.x = g.foe.x - 2;
      const lit = getStatus(g.foe, 'ablaze')!;
      g.inst.now = lit.expires - 0.05;
      expect(use(g, 'infernoBurst')[0]!.o, id).toBe(1);
      ticks(g, 0.1);
      expect(getStatus(g.foe, 'burning'), 'it still burns').toBeDefined();
      expect(use(g, 'infernoBurst')[0]!.o, `${id}, but the fire is no longer fresh`).toBeUndefined();
    }
  });

  it('Blazing Crescent: through every foe in line up to 11 tiles away; they burn for 6 seconds and are slowed for 3', () => {
    const f = fight(WARDEN, [{ x: 2 }, { x: 6 }, { x: 10.5 }, { x: 14 }, { x: 5, y: 3 }]);
    f.inst.drainEvents();
    expect(useSkill(f.inst, f.p, 'blazingCrescent', f.foe)).toBeNull();
    const struck: Blow[] = [];
    for (let i = 0; i < 16; i++) {
      f.inst.tick();
      for (const ev of f.inst.drainEvents()) {
        if (ev.e !== 'dmg' || ev.n !== 'Blazing Crescent') continue;
        struck.push(ev);
        const m = f.foes.find((o) => o.id === ev.t)!;
        expect(left(f, m, 'burning')).toBeCloseTo(6, 1);
        expect(left(f, m, 'slow')).toBeCloseTo(3, 1);
        expect(left(f, m, 'ablaze')).toBeCloseTo(2, 1);
      }
    }
    expect(struck.map((b) => b.t)).toEqual(f.foes.slice(0, 3).map((m) => m.id));
    for (const b of struck) about(potency(f, b), 100);
  });

  it('Flashfire: 7 tiles through every foe in the path, untouchable on the way, and they burn for 6 seconds', () => {
    const f = fight(WARDEN, [{ x: 2 }, { x: 6 }, { x: 4, y: 3 }]);
    const from = f.p.x;
    const struck = use(f, 'flashfire');
    expect(f.p.x - from).toBeCloseTo(7, 1);
    expect(struck.map((b) => b.t)).toEqual([f.foes[0]!.id, f.foes[1]!.id]);
    for (const b of struck) about(potency(f, b), 100);
    for (const m of f.foes.slice(0, 2)) {
      expect(left(f, m, 'burning')).toBeCloseTo(6, 5);
      expect(openTo(SKILLS.infernoBurst!, m)).toBe(true);
    }
    applyDamage(f.inst, f.foe, f.p, 5000);
    expect(f.p.hp).toBe(f.p.maxHp);
    ticks(f, 0.3);
    applyDamage(f.inst, f.foe, f.p, 5000);
    expect(f.p.hp).toBeLessThan(f.p.maxHp);
  });

  it('Kindle: for 6 seconds every blow, swing or skill, flares for potency 50 more, no more of it on an open foe, and sets the foe on fire', () => {
    const f = fight(WARDEN);
    use(f, 'kindle');
    expect(left(f, f.p, 'kindle')).toBeCloseTo(6, 5);
    WEAPONS.flame_sword!.basic.hits.forEach((id, hit) => {
      f.foe.statuses = [];
      about(potency(f, swing(f, hit)[0]), base(id) + 50, id);
      expect(left(f, f.foe, 'burning'), id).toBeCloseTo(6, 5);
      expect(left(f, f.foe, 'ablaze'), id).toBeCloseTo(2, 5);
    });
    f.p.gleamUntil = -1; // the combo is through
    f.foe.statuses = [];
    about(potency(f, use(f, 'infernoBurst')[0]), 450 + 50, 'closed');
    about(potency(f, use(f, 'infernoBurst')[0]), 450 * 2 + 50, 'open: its own blow before set it on fire');
    f.foe.statuses = [];
    about(potency(f, use(f, 'blazingCrescent')[0]), 100 + 50, 'in flight');
    ticks(f, 6);
    f.p.x = f.foe.x - 2;
    about(potency(f, swing(f, 0)[0]), base('flame_sword.basic1'), 'over');
  });

  it('Kindle leaves the pace of the blade and the Firebeast’s claws as they are, but those still set foes on fire', () => {
    expect(STATUSES.kindle!.haste).toBeUndefined();
    const f = fight(WARDEN);
    use(f, 'kindle');
    use(f, 'firebeast');
    const [claw] = swing(f, 0);
    about(potency(f, claw), 1000);
    expect(getStatus(f.foe, 'burning')).toBeDefined();
    expect(getStatus(f.foe, 'ablaze')).toBeDefined();
  });

  it('gleaming, Kindle sets the blows of everyone else nearby alight, which opens nothing to Inferno Burst', () => {
    const f = fight(WARDEN);
    const [tank, mage, ranger] = f.others as [Player, Player, Player];
    mage.x = f.p.x - PARTY_EFFECT_RADIUS - 1;
    use(f, 'kindle');
    for (const o of f.others) expect(getStatus(o, 'embers')).toBeUndefined();
    gleam(f);
    use(f, 'kindle');
    expect([tank, mage, ranger, f.p].map((o) => left(f, o, 'embers'))).toEqual([expect.closeTo(6, 5), 0, expect.closeTo(6, 5), 0]);
    f.foe.statuses = [];
    tank.x = f.foe.x - 2;
    tank.y = f.foe.y;
    tank.aim = { x: f.foe.x, y: f.foe.y };
    f.inst.drainEvents();
    basicAttack(f.inst, tank);
    const blow = f.inst.drainEvents().find((ev): ev is Blow => ev.e === 'dmg');
    // It burns, but does not flare.
    const swung = SKILLS[WEAPONS.sword_shield!.basic.hits[0]!]!.effects.reduce((n, e) => n + (e.kind === 'damage' ? e.potency : 0), 0);
    about(blow!.v / (blow!.c ? 1.5 : 1) / (tank.power / 100), swung);
    expect(getStatus(f.foe, 'burning')).toMatchObject({ sourceId: tank.id });
    expect(openTo(SKILLS.infernoBurst!, f.foe)).toBe(false);
  });
});

describe('AI Duelists', () => {
  interface Watched {
    /** What they used, and when, in seconds from the start. */
    used: { id: string; at: number; x: number; y: number }[];
    blows: Blow[];
  }
  /**
   * Watches an AI Duelist fight foes that do not die, their first `ready` skills there to be used (all
   * but the ultimate by default). The Tank holds the foes, unless told otherwise.
   */
  function play(f: Fight, seconds: number, only: string[] = kit(f.p.weapon).slice(0, 4), each?: (f: Fight, t: number) => void, held = true): Watched {
    const out: Watched = { used: [], blows: [] };
    f.p.botControlled = true;
    for (const id of f.p.hotbar) if (!only.includes(id)) f.p.cooldowns.set(id, 1e9);
    f.p.lockUntil = 0;
    const start = f.inst.now;
    for (const m of f.foes) f.inst.engage(m);
    for (let i = 0; i < seconds * 20; i++) {
      if (held) for (const m of f.foes) m.enmity.set(f.tank.id, 1e12);
      each?.(f, f.inst.now - start);
      f.inst.tick();
      f.p.hp = f.p.maxHp;
      for (const ev of f.inst.drainEvents()) {
        if (ev.e === 'act' && ev.i === f.p.id && ev.k === 'sk') out.used.push({ id: ev.s!, at: f.inst.now - start, x: f.p.x, y: f.p.y });
        if (ev.e === 'dmg' && ev.s === f.p.id) out.blows.push(ev);
      }
    }
    return out;
  }
  const first = (w: Watched, id: string): number => w.used.find((u) => u.id === id)?.at ?? Infinity;

  it('keep the killing blow a moment for an opening of their own making, and strike right after it', () => {
    for (const w of DUELISTS) {
      const [blow, opener] = kit(w);
      for (const due of [0, 1, 2]) {
        const f = fight(w, [{ x: 2 }, { x: 2.5, y: 1 }]);
        f.p.cooldowns.set(opener, f.inst.now + due);
        const seen = play(f, 4, [blow, opener]);
        expect(first(seen, opener), `${opener}, ready in ${due}s`).toBeLessThan(due + 1.3);
        expect(first(seen, blow), blow).toBeGreaterThan(first(seen, opener));
        expect(first(seen, blow) - first(seen, opener), blow).toBeLessThan(1);
        expect(seen.blows.filter((b) => b.n === SKILLS[blow]!.name).every((b) => b.o), blow).toBe(true);
      }
    }
  });

  it('never sit on it for long: not for an opening far off, nor for one that keeps not coming', () => {
    for (const w of DUELISTS) {
      const [blow, opener] = kit(w);
      const far = fight(w);
      far.p.cooldowns.set(opener, far.inst.now + 6);
      expect(first(play(far, 4, [blow, opener]), blow), blow).toBeLessThan(1.3);
      const never = fight(w);
      const seen = play(never, 6, [blow, opener], (f) => f.p.cooldowns.set(opener, f.inst.now + 1));
      expect(first(seen, blow), blow).toBeGreaterThan(2);
      expect(first(seen, blow), blow).toBeLessThan(4.5);
    }
  });

  it('take an opening someone else makes at once', () => {
    for (const w of DUELISTS) {
      const [blow] = kit(w);
      const f = fight(w);
      // The blow comes ready again just as the stun begins.
      const seen = play(f, 3, [blow], (g, t) => {
        if (t === 0) g.p.cooldowns.set(blow, g.inst.now + 1.6);
        if (Math.abs(t - 1.5) < 0.01) applyStatus(g.inst, g.foe, 'stun', 1.2, g.tank.id);
      });
      expect(first(seen, blow), blow).toBeLessThan(2.2);
      expect(seen.blows.find((b) => b.n === SKILLS[blow]!.name)!.o, blow).toBe(1);
    }
  });

  it('aim the killing blow where it strikes the most foes twice as hard', () => {
    // Two foes in one line, one in another that is open.
    const f = fight(DRAGOON, [{ x: 2.2 }, { x: 0, y: 2.2 }, { x: 4.4 }]);
    applyStatus(f.inst, f.foes[1]!, 'stun', 60, f.p.id);
    applyStatus(f.inst, f.foes[2]!, 'stun', 60, f.p.id);
    const struck = play(f, 2, ['piercingThrust']).blows.filter((b) => b.n === 'Piercing Thrust');
    expect(new Set(struck.map((b) => b.t))).toEqual(new Set([f.foes[0]!.id, f.foes[2]!.id]));
  });

  it('a Blademaster walks on while winding up Executioner', () => {
    const f = fight(BLADEMASTER, [{ x: 2 }]);
    const c = { x: f.p.x, y: f.p.y };
    const way: { x: number; y: number }[] = [];
    // The foe keeps running in a wide ring, so they have to keep after it.
    const seen = play(f, 20, ['executioner'], (g, t) => {
      Object.assign(g.foe, { x: c.x + 5 * Math.cos(t * 0.8), y: c.y + 5 * Math.sin(t * 0.8) });
      if (g.p.cast) way.push({ x: g.p.x, y: g.p.y });
    });
    const uses = seen.used.filter((u) => u.id === 'executioner').length;
    expect(uses).toBeGreaterThanOrEqual(2);
    expect(seen.blows.filter((b) => b.n === 'Executioner')).toHaveLength(uses);
    expect(way.some((at, i) => i > 0 && Math.hypot(at.x - way[i - 1]!.x, at.y - way[i - 1]!.y) > 0.1 && Math.hypot(at.x - way[i - 1]!.x, at.y - way[i - 1]!.y) < 1)).toBe(true);
  });

  it('a Blademaster turns Executioner on the foe as it falls, wherever it has gone meanwhile', () => {
    const f = fight(BLADEMASTER, [{ x: 2 }]);
    let gone = false;
    const seen = play(f, 2, ['executioner'], ({ p, foe }) => {
      if (!p.cast || gone) return;
      gone = true;
      // Right behind them, as the blades go up.
      const a = Math.atan2(p.y - foe.y, p.x - foe.x);
      Object.assign(foe, { x: p.x + 4 * Math.cos(a), y: p.y + 4 * Math.sin(a) });
    });
    expect(gone).toBe(true);
    expect(seen.blows.filter((b) => b.n === 'Executioner')).toHaveLength(1);
  });

  it('a Blademaster on the way out of a marker winds up Executioner only for what will still be within reach', () => {
    let uses = 0;
    for (let i = 0; i < 14; i++) {
      const f = fight(BLADEMASTER, [{ x: 2 }]);
      f.p.cooldowns.set('executioner', f.inst.now + 1 + i * 0.1);
      const seen = play(f, 3, ['executioner'], ({ inst, p, foe }, t) => {
        p.stamina = 0;
        if (Math.abs(t - 1) < 0.01) inst.addTelegraph({ ownerId: foe.id, ability: ability({ pattern: { kind: 'puddles', radius: 8 } as never }), shape: { kind: 'circle', x: foe.x, y: foe.y, radius: 8 }, style: 'aoe', start: inst.now, end: inst.now + 2.5, followId: null, minor: false });
      });
      uses += seen.used.length;
      expect(seen.blows.filter((b) => b.n === 'Executioner'), `ready after ${1 + i * 0.1}s`).toHaveLength(seen.used.length);
    }
    expect(uses).toBeGreaterThan(3);
  });

  it('a Blademaster never swings Executioner, on its way down, onto a foe it would take off the tank', () => {
    let uses = 0;
    for (const degrees of [75, 90, 105, 120, 135, 225, 255, 270, 285]) {
      // One foe the Tank has a firm hold on, and one that a single such blow would turn.
      const a = (degrees * Math.PI) / 180;
      const f = fight(BLADEMASTER, [{ x: 2.2 }, { x: 3.5 * Math.cos(a), y: 3.5 * Math.sin(a) }]);
      const [firm, loose] = f.foes as [Monster, Monster];
      const seen = play(f, 2.5, ['executioner'], ({ inst, tank, p }) => {
        for (const m of f.foes) m.targetId ??= tank.id;
        firm.enmity.set(tank.id, 1e9);
        if (loose.targetId !== tank.id) return;
        loose.enmity.set(tank.id, 11000).set(p.id, 10000);
        loose.heat.set(p.id, { v: 5000, at: inst.now });
      }, false);
      uses += seen.used.length;
      expect(loose.targetId, `${degrees}°`).toBe(f.tank.id);
    }
    expect(uses).toBeGreaterThan(3);
  });

  it('use both lunges, one after the other, and end neither in what is about to land', () => {
    const f = fight(BLADEMASTER, [{ x: 2 }, { x: 3, y: 1 }]);
    const seen = play(f, 25, ['bladeLunge']);
    const at = seen.used.map((u) => u.at);
    expect(at.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i + 1 < at.length; i += 2) expect(at[i + 1]! - at[i]!).toBeLessThan(2);
    expect(seen.blows.filter((b) => b.n === SKILLS.bladeLunge!.name).length).toBeGreaterThanOrEqual(at.length);
  });

  it('dash or vault out from under what is about to land, with no breath left for a roll', () => {
    for (const w of DUELISTS) {
      const e = kit(w)[2];
      const f = fight(w);
      const shape = { kind: 'circle' as const, x: f.p.x + 1, y: f.p.y, radius: 5 };
      const seen = play(f, 3, [e], (g, t) => {
        g.p.stamina = 0;
        // Kept from walking, they have nothing else.
        if (t === 0) {
          g.inst.addTelegraph({ ownerId: g.foe.id, ability: ability({ pattern: { kind: 'puddles', radius: 5 } }), shape, style: 'aoe', start: g.inst.now, end: g.inst.now + 2.4, followId: null, minor: false });
          g.p.cooldowns.set(e, g.inst.now + 1.9);
        }
        if (t < 1.9) Object.assign(g.p, { x: shape.x - 1, y: shape.y });
      });
      expect(first(seen, e), e).toBeLessThan(2.5);
      expect(Math.hypot(seen.used[0]!.x - shape.x, seen.used[0]!.y - shape.y), e).toBeGreaterThan(w === BLADEMASTER ? 3 : 5);
    }
  });

  it('do not take a foe off the tank with one killing blow, however open it is, unless it breaks off a spell', () => {
    for (const w of DUELISTS) {
      const [blow, opener] = kit(w);
      // Not near pulling it, but they have been striking hard, and a blow twice as heavy would do it.
      const hot = (tank: number) => (f: Fight): void => {
        f.foe.targetId ??= f.tank.id;
        f.foe.enmity.clear();
        f.foe.enmity.set(f.tank.id, tank).set(f.p.id, 10_000);
        f.foe.heat.set(f.p.id, { v: 5000, at: f.inst.now });
        applyStatus(f.inst, f.foe, 'stun', 1, f.tank.id);
      };
      const f = fight(w);
      expect(first(play(f, 3, [blow], hot(14_000), false), blow), blow).toBe(Infinity);
      expect(f.foe.targetId).toBe(f.tank.id);
      expect(first(play(fight(w), 3, [blow], hot(1e6), false), blow), `${blow}, well held`).toBeLessThan(1);
      if (w === WARDEN) continue;
      const g = fight(w);
      const spell = play(g, 3, [opener], (o) => {
        o.foe.targetId ??= o.tank.id;
        o.foe.enmity.clear();
        o.foe.enmity.set(o.tank.id, 8000).set(o.p.id, 10_000);
        if (!o.foe.cast) winds(o, o.foe, { interruptible: true });
      }, false);
      expect(first(spell, opener), opener).toBeLessThan(1);
    }
  });

  it('go all out in a fight worth it, once the tank has a firm hold and nothing is about to land on them', () => {
    for (const w of DUELISTS) {
      const r = kit(w)[3];
      expect(first(play(fight(w), 8, [r]), r), r).toBeLessThan(6);
      // A foe about to fall is not worth it.
      const dying = fight(w);
      expect(first(play(dying, 4, [r], (f) => void (f.foe.hp = 2000)), r), `${r}, a dying foe`).toBe(Infinity);
      // Nor one that has only just begun: a tank's first blow is no firm hold.
      const begun = fight(w);
      expect(first(play(begun, 4, [r], (f) => void (f.foe.enmity.clear(), f.foe.enmity.set(f.tank.id, 5000)), false), r), `${r}, just begun`).toBe(Infinity);
      // Nor is a fight in which the foes are after them.
      const loose = fight(w);
      expect(first(play(loose, 4, [r], (f) => void f.foe.enmity.set(f.p.id, 1e12), false), r), `${r}, no tank`).toBe(Infinity);
    }
  });

  it('a Dragoon in Wyrm’s Reach stands out of a boss’s stomp and lands the combo all the same', () => {
    const f = fight(DRAGOON, [{ x: 4, kind: 'boss' }]);
    applyStatus(f.inst, f.p, 'wyrmsReach', 12, f.p.id);
    const away: number[] = [];
    const seen = play(f, 9, [], (g, t) => void (t > 3 && away.push(gap(g, g.foe))));
    expect(Math.min(...away)).toBeGreaterThan(7);
    expect(seen.blows.length).toBeGreaterThanOrEqual(8);
    // And comes back in as it fades.
    play(f, 5, []);
    expect(gap(f, f.foe)).toBeLessThan(3.5);
  });
});

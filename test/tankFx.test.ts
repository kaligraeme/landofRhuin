/** The Tanks' skills on screen: which effect is whose, how auras fade, how hot a parry burns, and what the client keeps of it all. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSkill } from '../src/server/sim/combat.js';
import { Instance } from '../src/server/sim/instance.js';
import { SNAPSHOT_EVERY, TICK_DT } from '../src/shared/constants.js';
import type { EntitySnap, EntitySpawn, InstanceStart } from '../src/shared/protocol.js';
import { SKILLS, WEAPONS } from '../src/shared/content/classes.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import { createMap, encodeTiles } from '../src/shared/map.js';
import { CHIBI_HEROES } from '../src/client/art/heroes/chibi/index.js';
import { actFrame } from '../src/client/game/chibiState.js';
import { Effects } from '../src/client/game/fx.js';
import { blowDelay } from '../src/client/game/swing.js';
import { auraStrength, BLAZE_WASH, blazeWash, blowSeen, countUp, DEATHLESS_SECS, DREAD_LEAP_SECS, FLICKER, LOOK_LIFE, parryHeat, SHIELDS_UP_SECS, statusLeft, stunLeft, tankLook } from '../src/client/game/tankFx.js';
import { type Act, windupLeft, World } from '../src/client/game/world.js';

const act = (s: string, at: number): Act => ({ at, k: 'sk', d: SKILLS[s]?.windup ?? 0, s });

describe('the look of a skill going off', () => {
  it('knows each of the skills by the hero who has just used it', () => {
    expect(tankLook('burst', 4.5, act('gravebreaker', 10), 10.6)).toBe('crater');
    expect(tankLook('burst', 4.5, act('dawnbreak', 10), 10)).toBe('dawn');
    expect(tankLook('burst', 8, act('flash', 10), 10)).toBe('blaze');
    expect(tankLook('arc', 4.95, act('parry', 10), 13)).toBe('reprisal');
    expect(tankLook('dash', undefined, act('dreadLeap', 10), 10)).toBe('comet');
    expect(tankLook('dash', undefined, act('dawnglide', 10), 10)).toBe('glide');
  });

  it('knows the wider landing of a gleaming Gravebreaker too', () => {
    const wide = SKILLS.gravebreaker?.gleam?.delivery;
    expect(wide?.kind).toBe('self');
    expect(tankLook('burst', wide?.kind === 'self' ? wide.radius : 0, act('gravebreaker', 10), 10.6)).toBe('crater');
  });

  it("does not take another skill's burst for it: Ruination raining down while its caster is in the air", () => {
    expect(tankLook('burst', 6, act('gravebreaker', 10), 10.6)).toBeNull();
    expect(tankLook('burst', 4.5, act('gravebreaker', 10), 9.2)).toBeNull();
    expect(tankLook('burst', 4.5, act('gravebreaker', 10), 12)).toBeNull();
    expect(tankLook('arc', 4.95, act('parry', 10), 11)).toBeNull();
  });

  it('leaves everyone else with the effects they had', () => {
    expect(tankLook('burst', 4.5, undefined, 10)).toBeNull();
    expect(tankLook('dash', undefined, { at: 10, d: 0, s: 'dodge' }, 10)).toBeNull();
    expect(tankLook('burst', 4.5, { at: 10, d: 0, s: 'toString' }, 10)).toBeNull();
    expect(tankLook('burst', 4.5, { at: 10, d: 0 }, 10)).toBeNull();
  });

  it('is over within two seconds, every one of them', () => {
    for (const secs of Object.values(LOOK_LIFE)) expect(secs).toBeLessThan(2);
  });
});

describe('a blow and the picture of it', () => {
  it('come together after every wind-up, whichever ticks the words of its start and its end go out on', () => {
    const windups = Object.values(WEAPONS).flatMap((w) => [...w.skills].filter((id) => (SKILLS[id]?.windup ?? 0) > 0).map((id) => ({ weapon: w, id })));
    expect(windups.map((w) => w.id)).toEqual(expect.arrayContaining(['parry', 'gravebreaker', 'luminaire']));
    for (const { weapon, id } of windups) {
      const inst = new Instance('windups', [{ ownerId: 'h', name: 'H', role: weapon.role, weapon: weapon.id }], { seed: 7, countdown: 0 });
      inst.tick();
      const p = inst.players[0]!;
      let tick = 0;
      /** Plays on to the next message, and says when it was sent (in seconds of ticks, exact) with what it tells. */
      const message = (): { at: number; time: number; cast: number | undefined } => {
        do inst.tick(); while (++tick % SNAPSHOT_EVERY);
        const c = inst.takeSnapshot().ents.find((e) => e.i === p.id)?.c;
        return { at: tick * TICK_DT, time: Math.round(inst.now * 1000) / 1000, cast: c?.[4] === id ? c[2] : undefined };
      };
      for (let press = 0; press < 60; press++) {
        // On odd ticks and even ones, as the clock's fractions fall now this way and now that.
        for (let i = 0; i < 1 + (press * 7) % 5; i++) {
          inst.tick();
          tick++;
        }
        Object.assign(p, { lockUntil: 0, hp: p.maxHp, mp: p.maxMp });
        p.cooldowns.clear();
        expect(useSkill(inst, p, id, { x: p.x + 3, y: p.y }), id).toBeNull();
        const began = message();
        if (began.cast === undefined) throw new Error(`${id} was over before it was told of`);
        let over = began;
        while (over.cast !== undefined) over = message();
        expect(windupLeft(began.cast, began.time), `${id}, pressed the ${press}th time`).toBeCloseTo(over.at - began.at, 5);
      }
    }
  });

  it('wait for a Dread Leap to come down, and his blade falls just then', () => {
    expect(blowSeen('dreadLeap', 0, 0, 5)).toBe(DREAD_LEAP_SECS);
    expect(blowSeen('dreadLeap', 0.1, 0, 5)).toBeCloseTo(DREAD_LEAP_SECS - 0.1, 5);
    expect(blowSeen('dreadLeap', 1, 0, 5)).toBe(0);
    const { timing } = CHIBI_HEROES['hero-dark-knight']!;
    expect(actFrame(timing.e, DREAD_LEAP_SECS - 0.02, 0)).toBe(4);
    expect(actFrame(timing.e, DREAD_LEAP_SECS + 0.005, 0)).toBe(5);
  });

  it('wait for the blade of Dawnbreak, Gravebreaker and Parry, and for a Dawnglide to sweep by, the nearest first', () => {
    const guardian = CHIBI_HEROES['hero-guardian']!;
    const falls = blowDelay(guardian, 'q', 0);
    expect(falls).toBeGreaterThan(0.05);
    for (const id of ['dawnbreak', 'gravebreaker', 'parry']) expect(blowSeen(id, 0, falls, 2), id).toBe(falls);
    let last = 0;
    for (let far = 0.5; far <= 9; far += 0.5) {
      const at = blowSeen('dawnglide', 0, 0, far);
      expect(at).toBeGreaterThanOrEqual(last);
      expect(at).toBeLessThanOrEqual(0.2);
      last = at;
    }
    expect(blowSeen('dawnglide', 0, 0, 1)).toBeLessThan(0.02);
  });

  it('are left as they were for every other skill', () => {
    for (const id of Object.keys(SKILLS)) if (!['dreadLeap', 'dawnbreak', 'dawnglide', 'gravebreaker', 'parry', 'flash'].includes(id)) expect(blowSeen(id, 0, 0.1, 5), id).toBe(0);
    expect(blowSeen('toString', 0, 0.1, 5)).toBe(0);
  });
});

describe('words over a head', () => {
  afterEach(() => vi.restoreAllMocks());

  it('are said once for a whole crowd, of each hero for themselves, and stop when they fall', () => {
    let ms = 5000;
    vi.spyOn(performance, 'now').mockImplementation(() => ms);
    const fx = new Effects();
    for (let i = 0; i < 40; i++, ms += 50) {
      for (let foe = 0; foe < 5; foe++) fx.said('Immune', 7, '#fff', 12);
      fx.said('Immune', 8, '#fff', 12);
      fx.said('Evade', 7, '#fff', 12);
    }
    // Two seconds of blows: said at 0, 0.9 and 1.8.
    expect(fx.texts.filter((t) => t.follow === 7 && t.text === 'Immune')).toHaveLength(3);
    expect(fx.texts.filter((t) => t.follow === 8)).toHaveLength(3);
    fx.textOver('POWER', 7, -2, '#fff', 15);
    fx.hush(7);
    expect(fx.texts.filter((t) => t.follow === 7).map((t) => t.text)).toEqual(['POWER']);
    expect(fx.texts.filter((t) => t.follow === 8)).toHaveLength(3);
  });
});

describe('auras', () => {
  it('last as long as the skills say', () => {
    expect(DEATHLESS_SECS).toBe(5);
    expect(SHIELDS_UP_SECS).toBe(5);
    for (const id of ['airborne', 'aloft', 'parry', 'deathless', 'shieldsUp', 'sheltered', 'blinded']) expect(STATUSES[id], id).toBeDefined();
  });

  it('come up at once, hold steady, and end at nothing', () => {
    expect(auraStrength(0, 5)).toBe(0);
    expect(auraStrength(0.2, 4.8)).toBe(1);
    for (let left = 4.7; left >= FLICKER; left -= 0.1) expect(auraStrength(5 - left, left)).toBe(1);
    expect(auraStrength(5, 0)).toBe(0);
  });

  it('flicker through the last second, no faster than three times a second, and never go out before the end', () => {
    let dips = 0;
    const at = (i: number) => auraStrength(4 + i / 200, 1 - i / 200);
    for (let i = 1; i < 176; i++) {
      if (at(i) < at(i - 1) && at(i) <= at(i + 1)) dips++;
      expect(at(i)).toBeGreaterThan(0.35);
    }
    expect(dips).toBeGreaterThanOrEqual(2);
    expect(dips).toBeLessThanOrEqual(3);
  });

  it('count from the snapshot that told of them, however old it is', () => {
    const snap = { s: [['blinded', 6, 1], ['deathless', 3, 1]] } as unknown as EntitySnap;
    expect(statusLeft(snap, 'deathless', 0.5)).toBe(2.5);
    expect(statusLeft(snap, 'deathless', -0.2)).toBe(3);
    expect(statusLeft(snap, 'deathless', 9)).toBe(0);
    expect(statusLeft(snap, 'shieldsUp', 0)).toBe(-1);
    expect(statusLeft({} as EntitySnap, 'shieldsUp', 0)).toBe(-1);
  });
});

describe('the stars of a stun', () => {
  it('turn for as long as something holds a foe on the ground, and not for one in the air', () => {
    const held = (s: [string, number, number][], age = 0): number => stunLeft({ s } as unknown as EntitySnap, age);
    expect(held([['blinded', 6, 1], ['stun', 1.5, 1]], 0.5)).toBe(1);
    expect(held([['staggered', 4, 1]])).toBe(4);
    expect(held([['stun', 1, 1], ['staggered', 4, 1]])).toBe(4);
    expect(held([['airborne', 1, 1], ['stun', 2, 1]])).toBe(-1);
    expect(held([['slow', 3, 1]])).toBe(-1);
    expect(held([['stun', 0.2, 1]], 0.4)).toBeLessThanOrEqual(0);
    expect(stunLeft({} as EntitySnap, 0)).toBe(-1);
  });
});

describe('light', () => {
  it('a parry burns hotter with all it keeps off, and never past white', () => {
    expect(parryHeat(0, 16000)).toBe(0);
    let last = 0;
    for (let kept = 500; kept <= 40000; kept += 500) {
      const heat = parryHeat(kept, 16000);
      expect(heat).toBeGreaterThan(last);
      expect(heat).toBeLessThan(1);
      last = heat;
    }
    // A few ordinary blows show; a quarter of a health bar is well alight.
    expect(parryHeat(1000, 16000)).toBeGreaterThan(0.15);
    expect(parryHeat(4000, 16000)).toBeGreaterThan(0.6);
  });

  it('a Flash never comes near whiting out the screen, brightens once and is gone in half a second', () => {
    expect(BLAZE_WASH).toBeLessThanOrEqual(0.35);
    let falling = false;
    for (let i = 1; i <= 200; i++) {
      const [was, is] = [blazeWash((i - 1) / 200), blazeWash(i / 200)];
      expect(is).toBeLessThanOrEqual(BLAZE_WASH);
      if (is < was) falling = true;
      else if (falling) expect(is).toBeLessThanOrEqual(was);
    }
    expect(blazeWash(0.5)).toBe(0);
    expect(blazeWash(-1)).toBe(0);
  });

  it('the count of what a parry keeps off climbs to the true total and stops there', () => {
    let shown = 0;
    let frames = 0;
    while (shown < 2340 && frames++ < 200) {
      const next = countUp(shown, 2340, 1 / 60);
      expect(next).toBeGreaterThan(shown);
      expect(next).toBeLessThanOrEqual(2340);
      shown = next;
    }
    expect(shown).toBe(2340);
    expect(frames / 60).toBeLessThan(1);
    expect(countUp(500, 300, 0.1)).toBe(300);
  });
});

describe('what the client keeps of them', () => {
  let ms = 0;
  const clock = (secs: number) => (ms = secs * 1000);
  const stage = () => {
    vi.spyOn(performance, 'now').mockImplementation(() => ms);
    clock(100);
    const hero: EntitySpawn = { id: 1, kind: 'player', team: 'party', name: 'Rowan', radius: 0.45, hero: 'darkKnight' };
    const foe: EntitySpawn = { id: 2, kind: 'mob', team: 'enemy', name: 'Raider', radius: 0.5, mob: 'skirmisher' };
    const map = { w: 2, h: 2, tiles: encodeTiles(createMap(2, 2)) };
    const world = new World({ instanceId: 'i', map, theme: 'orc', lights: [], gates: [], duty: {}, you: 1, hotbar: [], entities: [hero, foe], time: 0 } as unknown as InstanceStart);
    const snap = (id: number, s: [string, number, number][] = []): EntitySnap => ({ i: id, x: 0, y: 0, f: 0, hp: 10, mh: 10, s });
    return { world, snap };
  };
  afterEach(() => vi.restoreAllMocks());

  it('a Gravebreaker takes its user into the air for exactly its wind-up, and a roll out of it brings them down', () => {
    const { world } = stage();
    world.actBegan(1, act('gravebreaker', 100));
    expect(world.flights.get(1)).toMatchObject({ kind: 'aloft', at: 100, secs: SKILLS.gravebreaker?.windup });
    expect(world.windupBroken(1, 100.3)).toBe(true);
    expect(world.flights.has(1)).toBe(false);
    expect(world.acts.has(1)).toBe(false);
  });

  it('someone first seen in the middle of a wind-up is drawn in the middle of it', () => {
    const { world, snap } = stage();
    // Server time 0 is client time 100: he raised his guard a second ago, or leapt 0.2s ago.
    world.applySnapshot(50, [{ ...snap(1, [['parry', 2, 1]]), c: ['Parry', 49, 52, 0, 'parry'] }], []);
    expect(world.guards.get(1)).toMatchObject({ kept: 0 });
    expect(world.guards.get(1)!.at).toBeCloseTo(99, 5);
    expect(world.acts.get(1)).toMatchObject({ s: 'parry', d: 3 });
    // Once seen, only what happens to them counts: a guard you broke off does not go up again
    // because the server has yet to hear of it.
    world.windupBroken(1, 100);
    world.applySnapshot(50.05, [{ ...snap(1, [['parry', 1.95, 1]]), c: ['Parry', 49, 52, 0, 'parry'] }], []);
    expect(world.guards.has(1)).toBe(false);
    const other = stage().world;
    other.applySnapshot(50, [{ ...snap(1), c: ['Gravebreaker', 49.8, 50.4, 0, 'gravebreaker'] }], []);
    expect(other.flights.get(1)).toMatchObject({ kind: 'aloft' });
    expect(other.flights.get(1)!.at).toBeCloseTo(99.8, 5);
  });

  it('a wind-up that has gone off cannot be broken any more', () => {
    const { world } = stage();
    world.actBegan(1, act('gravebreaker', 100));
    expect(world.windupBroken(1, 100.7)).toBe(false);
    expect(world.acts.has(1)).toBe(true);
  });

  it('a Parry raises a guard, and the next thing its holder does lowers it', () => {
    const { world } = stage();
    world.actBegan(1, act('parry', 100));
    expect(world.guards.get(1)).toMatchObject({ at: 100, kept: 0 });
    world.actBegan(1, act('dreadLeap', 103.4));
    expect(world.guards.has(1)).toBe(false);
  });

  it('a foe thrown into the air goes up once, however many snapshots tell of it, and is forgotten when it is down', () => {
    const { world, snap } = stage();
    world.applySnapshot(1, [snap(1), snap(2, [['airborne', 1, 1]])], []);
    const flight = world.flights.get(2);
    expect(flight).toMatchObject({ kind: 'thrown', at: 100, secs: 1 });
    for (let i = 1; i < 10; i++) {
      clock(100 + i / 10);
      world.applySnapshot(1 + i / 10, [snap(1), snap(2, [['airborne', 1 - i / 10, 1]])], []);
      world.interpolate(0.1);
    }
    expect(world.flights.get(2)).toBe(flight);
    clock(102);
    world.applySnapshot(3, [snap(1), snap(2)], []);
    world.interpolate(0.1);
    expect(world.flights.size).toBe(0);
  });

  it('a hero whom a dash carries faces the way they go, until they are there or do something else', () => {
    const { world, snap } = stage();
    const facing = (at: number): number => {
      clock(at);
      world.applySnapshot(at - 99, [snap(1), { ...snap(2), f: 3 }], []);
      world.interpolate(0.05);
      return world.ents.get(2)!.f;
    };
    expect(facing(100)).toBeCloseTo(3, 5);
    world.travels.set(2, { d: 0.2, at: 100 });
    expect(facing(100.3)).toBe(0.2);
    expect(facing(100.6)).toBeCloseTo(3, 5);
    world.travels.set(2, { d: 0.2, at: 100.6 });
    world.actBegan(2, act('dreadLeap', 100.7));
    expect(facing(100.8)).toBeCloseTo(3, 5);
  });

  it('thrown again while still in the air, it goes up again', () => {
    const { world, snap } = stage();
    world.applySnapshot(1, [snap(2, [['airborne', 1, 1]])], []);
    clock(100.8);
    world.applySnapshot(1.8, [snap(2, [['airborne', 1, 1]])], []);
    expect(world.flights.get(2)?.at).toBeCloseTo(100.8, 5);
  });
});

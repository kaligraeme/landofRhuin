/** The Duelists' skills on screen: which effect is whose, when its blows are seen to land, that each is drawn out to exactly where it strikes, and what the client keeps of it all. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PLAYER_RADIUS } from '../src/shared/constants.js';
import { HEROES, SKILLS, WEAPONS, weaponFor, type HeroId } from '../src/shared/content/classes.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import { createMap, encodeTiles, T_FLOOR, T_WALL } from '../src/shared/map.js';
import type { EntitySnap, EntitySpawn, GameEvent, InstanceStart } from '../src/shared/protocol.js';
import { heroArtId } from '../src/client/art/heroArt.js';
import { CHIBI_HEROES, CHIBI_VIEWS } from '../src/client/art/heroes/chibi/index.js';
import { heldLines } from '../src/client/art/heroes/chibi/painter.js';
import { burnCount, burnSpots, DUEL_LIFE, drawDuelFx, duelFx, duelHit, duelHue, duelLook, duelSeen, dustOf, inSight, KINDLE_SECS, LANCE_LONG, OPEN_SEEN, openRing, REACH_SECS, reached, TEMPO_FADE, TEMPO_SECS, type DuelLook } from '../src/client/game/duelFx.js';
import { FLAT, flightPose, VAULT_SECS } from '../src/client/game/flight.js';
import { Effects, type Fx } from '../src/client/game/fx.js';
import { type Act, SLIDE_SECS, World } from '../src/client/game/world.js';

const act = (s: string, at: number): Act => ({ at, k: 'sk', d: SKILLS[s]?.windup ?? 0, s });
const reach = (id: string, lit = false): number => {
  const d = (lit && SKILLS[id]?.gleam?.delivery) || SKILLS[id]!.delivery;
  return 'radius' in d ? d.radius : 'length' in d ? d.length : 'distance' in d ? d.distance : 0;
};

describe('the look of a skill going off', () => {
  it('knows each of the skills by the hero who has just used it', () => {
    const looks: [string, string, DuelLook][] = [['sweepingStrike', 'arc', 'dust'], ['piercingThrust', 'thrust', 'spear'], ['vaultStrike', 'dash', 'vault'], ['galeturn', 'arc', 'gale'], ['bladeLunge', 'dash', 'lunge'], ['executioner', 'thrust', 'cross'], ['flashfire', 'dash', 'streak'], ['infernoBurst', 'burst', 'inferno']];
    for (const [id, k, look] of looks) {
      expect(SKILLS[id], id).toBeDefined();
      const due = 10 + (SKILLS[id]?.windup ?? 0);
      expect(duelLook({ k }, act(id, 10), due), id).toBe(look);
      expect(duelLook({ k: 'heal' }, act(id, 10), due), id).toBeNull();
      expect(duelLook({ k }, act(id, 10), due + 2), id).toBeNull();
    }
  });

  it('leaves everyone else with the effects they had', () => {
    expect(duelLook({ k: 'arc' }, undefined, 10)).toBeNull();
    for (const s of ['dodge', 'toString', 'dreadLeap']) expect(duelLook({ k: 'dash' }, { at: 10, d: 0, k: 'sk', s } as Act, 10), s).toBeNull();
    expect(duelLook({ k: 'arc' }, { at: 10, d: 0, k: 'atk' } as Act, 10)).toBeNull();
  });

  it('is over within a second, every one of them', () => {
    for (const secs of Object.values(DUEL_LIFE)) expect(secs).toBeLessThanOrEqual(1);
  });

  it('lasts as long as the skills say, for the three that stay on their user', () => {
    // Twin Tempo is longer out of a Gleam.
    expect([REACH_SECS, TEMPO_SECS, KINDLE_SECS]).toEqual([6, 8, 6]);
    for (const id of ['wyrmsReach', 'twinTempo', 'kindle', 'embers', 'burning', 'ablaze', 'felled']) expect(STATUSES[id], id).toBeDefined();
  });
});

describe('a blow and the picture of it', () => {
  it('waits for a vault to land, and for a dash to come by, the nearest first', () => {
    const never = (): number => 9;
    expect(duelSeen('vaultStrike', 0, never, 5)).toBe(VAULT_SECS);
    expect(duelSeen('vaultStrike', 0.1, never, 5)).toBeCloseTo(VAULT_SECS - 0.1, 5);
    expect(duelSeen('vaultStrike', 1, never, 5)).toBe(0);
    for (const id of ['bladeLunge', 'flashfire']) {
      let last = 0;
      for (let far = 0.3; far <= reach(id) + 1; far += 0.3) {
        const at = duelSeen(id, 0, never, far);
        expect(at).toBeGreaterThanOrEqual(last);
        expect(at).toBeLessThanOrEqual(0.2);
        last = at;
      }
    }
  });

  it('waits for the slash of a sweep, the thrust of a lance, and the fire to be drawn in', () => {
    const strike = (blow?: 'arc' | 'thrust'): number => (blow === 'arc' ? 0.11 : blow === 'thrust' ? 0.22 : 0.05);
    // Halfway round its sweep: nobody is hurt before there is a wave to see.
    expect(duelSeen('sweepingStrike', 0, strike, 2)).toBeGreaterThan(0.11 + 0.05);
    expect(duelSeen('sweepingStrike', 0, strike, 2)).toBeLessThan(0.11 + 0.1);
    expect(duelSeen('galeturn', 0, strike, 2)).toBe(0.11);
    expect(duelSeen('piercingThrust', 0, strike, 2)).toBe(0.22);
    expect(duelSeen('executioner', 0, strike, 2)).toBe(0.22);
    expect(duelSeen('infernoBurst', 0, strike, 2)).toBeGreaterThan(0.1);
  });

  it('leaves every other skill as it was', () => {
    for (const id of [...Object.keys(SKILLS), 'toString']) {
      if (!['sweepingStrike', 'piercingThrust', 'vaultStrike', 'galeturn', 'bladeLunge', 'executioner', 'flashfire', 'infernoBurst'].includes(id)) expect(duelSeen(id, 0, () => 0.1, 5), id).toBe(0);
    }
  });
});

describe('marks on a foe', () => {
  it('the ring of an opening clears the feet of any foe, a boss too, and shows fourteen tiles off', () => {
    let last = 0;
    for (const radius of [0.35, 0.5, 0.8, 1.2, 2.3, 3]) {
      const R = openRing(radius);
      expect(R).toBeGreaterThan(radius + 0.2);
      expect(R).toBeLessThan(radius + 0.8);
      expect(R).toBeGreaterThan(last);
      last = R;
    }
    const foe = (x: number, radius: number) => ({ x, y: 0, spawn: { radius } }) as Parameters<typeof inSight>[1];
    expect(OPEN_SEEN).toBe(14);
    expect(inSight({ x: 0, y: 0 }, foe(14, 0.5))).toBe(true);
    expect(inSight({ x: 0, y: 0 }, foe(15, 0.5))).toBe(false);
    expect(inSight({ x: 0, y: 0 }, foe(16, 2.3))).toBe(true);
  });

  it('fire stands on the body, to both sides of it and never over its head; more of it freshly lit, and on a big one', () => {
    for (const tall of [1, 1.6, 2.4, 5]) {
      expect(burnCount(tall, true)).toBeGreaterThan(burnCount(tall, false));
      // Twelve burning at once must cost next to nothing.
      expect(burnCount(tall, true)).toBeLessThanOrEqual(12);
      for (let seed = 1; seed < 60; seed++) {
        const spots = burnSpots(seed, burnCount(tall, false));
        for (const s of spots) {
          expect(Math.abs(s.across)).toBeLessThanOrEqual(1);
          expect(s.up).toBeGreaterThan(0);
          expect(s.up).toBeLessThan(0.8);
        }
        expect(spots.some((s) => s.across < 0) && spots.some((s) => s.across > 0)).toBe(true);
        // Those behind are drawn first.
        for (let i = 1; i < spots.length; i++) expect(spots[i]!.up).toBeLessThanOrEqual(spots[i - 1]!.up);
      }
    }
    expect(burnCount(5, false)).toBeGreaterThan(burnCount(1.6, false));
  });

  it('dust is the colour of the floor it comes off, but paler', () => {
    const rgb = (s: string): number[] => s.match(/\d+/g)!.map(Number);
    for (const stone of ['#4a3a2c', '#2e2a30', '#26302e']) {
      const floor = [1, 3, 5].map((i) => parseInt(stone.slice(i, i + 2), 16));
      const lit = rgb(dustOf(stone, 1));
      const dark = rgb(dustOf(stone, 0));
      lit.forEach((c, i) => {
        expect(c).toBeLessThanOrEqual(255);
        expect(c).toBeGreaterThan(floor[i]!);
        expect(c).toBeGreaterThan(dark[i]!);
      });
      expect(lit.indexOf(Math.max(...lit))).toBe(floor.indexOf(Math.max(...floor)));
    }
  });
});

describe('the weapon in a hero’s hand', () => {
  it('the giant lance of light reaches about as far as the combo then does', () => {
    const combo = WEAPONS.spear!.basic.hits.map((id) => reach(id));
    expect(LANCE_LONG).toBeGreaterThan(Math.max(...combo) + 4);
    expect(LANCE_LONG).toBeLessThan(reach('piercingThrust') + 5);
  });

  it('is told of in every frame of every clip of the Duelists, from the rig that painted it', () => {
    for (const id of ['dragoon', 'blademaster', 'flameWarden'] as HeroId[]) {
      const hero = CHIBI_HEROES[heroArtId(id)]!;
      const blades = id === 'blademaster' ? 2 : 1;
      let least = Infinity;
      for (const clip of ['battle', 'move', 'atk1', 'atk3', 'q', 'r'] as const) {
        for (const view of CHIBI_VIEWS) {
          for (let i = 0; i < hero.timing[clip]!.frames; i += 3) {
            const lines = heldLines(hero.paint(clip, i, view));
            expect(lines.length, `${id} ${clip} ${view} ${i}`).toBeGreaterThanOrEqual(blades);
            for (const { butt, tip } of lines) {
              for (const v of [...butt, ...tip]) expect(Number.isFinite(v)).toBe(true);
            }
            const [{ butt, tip }] = lines as [(typeof lines)[number]];
            least = Math.min(least, Math.hypot(tip[0] - butt[0], tip[1] - butt[1]));
          }
        }
      }
      // Foreshortened, it may come down to a point, but it is never longer than the frame.
      expect(least, id).toBeLessThan(400);
    }
  }, 60000);

  it('is not told of for bare fists', () => {
    expect(heldLines({ w: 1, h: 1, data: new Uint8ClampedArray(4) } as unknown as Parameters<typeof heldLines>[0])).toEqual([]);
  });
});

/** A canvas that only keeps count: how far out (tiles from the effect's own point) each shape drawn on it goes, and whether anything drawn was not a number. */
function ruler() {
  type M = [number, number, number, number, number, number];
  let m: M = [1, 0, 0, 1, 0, 0];
  let alpha = 1;
  const saved: [M, number][] = [];
  let path: { x: number; y: number }[] = [];
  const seen: { x: number; y: number }[] = [];
  let bad = 0;
  const mul = (n: M): void => {
    const [a, b, c, d, e, f] = m;
    m = [a * n[0] + c * n[1], b * n[0] + d * n[1], a * n[2] + c * n[3], b * n[2] + d * n[3], a * n[4] + c * n[5] + e, b * n[4] + d * n[5] + f];
  };
  const put = (x: number, y: number): void => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) bad++;
    path.push({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
  };
  const at = { x: 0, y: 0 };
  const go = (x: number, y: number): void => {
    at.x = x;
    at.y = y;
    put(x, y);
  };
  const keep = (): void => {
    if (alpha > 0.02) seen.push(...path);
  };
  const g = {
    save: () => saved.push([m, alpha]),
    restore: () => ([m, alpha] = saved.pop()!),
    translate: (x: number, y: number) => mul([1, 0, 0, 1, x, y]),
    rotate: (a: number) => mul([Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0]),
    scale: (x: number, y: number) => mul([x, 0, 0, y, 0, 0]),
    beginPath: () => (path = []),
    closePath: () => {},
    moveTo: go,
    lineTo: go,
    quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => {
      const { x: ax, y: ay } = at;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        go((1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t * t * x, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t * t * y);
      }
    },
    bezierCurveTo: (_a: number, _b: number, _c: number, _d: number, x: number, y: number) => go(x, y),
    arc: (x: number, y: number, r: number, from: number, to: number, back = false) => {
      if (!(r >= 0)) bad++;
      const end = back ? Math.max(from - Math.PI * 2, to > from ? to - Math.PI * 2 : to) : Math.min(from + Math.PI * 2, to < from ? to + Math.PI * 2 : to);
      for (let i = 0; i <= 24; i++) go(x + Math.cos(from + ((end - from) * i) / 24) * r, y + Math.sin(from + ((end - from) * i) / 24) * r);
    },
    ellipse: () => {},
    rect: () => {},
    clip: () => {},
    fill: keep,
    stroke: keep,
    fillRect: (x: number, y: number, w: number, h: number) => void [x, y, w, h].forEach((v) => (bad += Number.isFinite(v) ? 0 : 1)),
    strokeRect: (x: number, y: number, w: number, h: number) => {
      path = [];
      for (const [px, py] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as const) put(px, py);
      keep();
    },
    drawImage: (_i: unknown, ...n: number[]) => void n.forEach((v) => (bad += Number.isFinite(v) ? 0 : 1)),
    createLinearGradient: () => ({ addColorStop: (k: number) => void (bad += k >= 0 && k <= 1 ? 0 : 1) }),
    createRadialGradient: () => ({ addColorStop: (k: number) => void (bad += k >= 0 && k <= 1 ? 0 : 1) }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: () => {},
    get globalAlpha() {
      return alpha;
    },
    set globalAlpha(v: number) {
      if (!Number.isFinite(v) || v < -1e-9) bad++;
      alpha = v;
    },
  };
  return { g: g as unknown as CanvasRenderingContext2D, seen, bad: () => bad };
}

describe('what a skill strikes', () => {
  beforeEach(() => vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ruler().g }) }));
  afterEach(() => vi.unstubAllGlobals());

  /** All the points an effect's shapes have through its whole life, turned so that its aim lies along x. */
  const drawn = (over: Partial<Fx> & { kind: Fx['kind'] }): { x: number; y: number }[] => {
    const f = { x: 0, y: 0, x2: 0, y2: 0, follow: null, hue: 0, r: 1, born: 0, life: DUEL_LIFE[over.kind as DuelLook] ?? 0.5, seed: 4.2, stone: '#4a3a2c', ...over } as Fx;
    const { g, seen, bad } = ruler();
    for (let i = 0; i <= 60; i++) for (const layer of ['under', 'over'] as const) expect(drawDuelFx(g, f, { x: 0, y: 0 }, (f.life * i) / 60.001, 100 + i / 60, layer, 1)).toBe(true);
    expect(bad(), over.kind).toBe(0);
    const [c, s] = [Math.cos(f.d ?? 0), Math.sin(f.d ?? 0)];
    return seen.map((p) => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s }));
  };
  const furthest = (ps: { x: number; y: number }[]): number => Math.max(...ps.map((p) => Math.hypot(p.x, p.y)));

  it('is drawn out to exactly its edge: the wave of dust, the gale, the ring of a landing, the ball of fire', () => {
    const sweep = reach('sweepingStrike') + PLAYER_RADIUS;
    const wave = drawn({ kind: 'dust', r: sweep, a: (200 * Math.PI) / 180, d: 0.7 });
    expect(furthest(wave)).toBeCloseTo(sweep, 1);
    // Nothing of it past its two ends.
    for (const p of wave) if (Math.hypot(p.x, p.y) > 0.1) expect(Math.abs(Math.atan2(p.y, p.x))).toBeLessThanOrEqual((100 * Math.PI) / 180 + 1e-6);
    expect(furthest(drawn({ kind: 'gale', r: 4.5 }))).toBeCloseTo(4.5, 0);
    // (The marks of a vault through the air are up off the floor: the near half of its ring lies clear of them.)
    expect(furthest(drawn({ kind: 'vault', r: 2.5, lead: VAULT_SECS, life: DUEL_LIFE.vault + VAULT_SECS }).filter((p) => p.y > 0))).toBeCloseTo(2.5, 1);
    for (const r of [reach('infernoBurst'), reach('infernoBurst', true)]) {
      const ball = drawn({ kind: 'inferno', r, lead: 0.14, life: DUEL_LIFE.inferno + 0.14, marks: [{ x: 1, y: 0.4, open: true }, { x: -1, y: 1, open: false }] });
      expect(furthest(ball)).toBeCloseTo(r, 1);
    }
    expect([reach('infernoBurst'), reach('infernoBurst', true)]).toEqual([3, 4.5]);
  });

  it('is drawn out to exactly its end: the spearhead and the cross, whichever way they point', () => {
    for (const d of [0, Math.PI / 2, -2.4]) {
      for (const L of [reach('piercingThrust'), reach('piercingThrust') + 5]) {
        const spear = drawn({ kind: 'spear', r: L, a: 1.8, d });
        expect(Math.max(...spear.map((p) => p.x)), `${L}`).toBeGreaterThan(L - 0.05);
        expect(Math.max(...spear.map((p) => p.x)), `${L}`).toBeLessThan(L + 0.3);
        // Its splinters fly a little wide of it.
        expect(Math.max(...spear.map((p) => Math.abs(p.y))), `${L}`).toBeLessThan(1.5);
      }
      const cross = drawn({ kind: 'cross', r: 5, a: 3, d });
      expect(Math.max(...cross.map((p) => p.x))).toBeCloseTo(5, 0);
      expect(Math.max(...cross.map((p) => Math.abs(p.y)))).toBeCloseTo(1.5, 0);
    }
  });

  it('is the lane of a dash, with the half tile it strikes past where it ends', () => {
    for (const [kind, id] of [['lunge', 'bladeLunge'], ['streak', 'flashfire']] as const) {
      const d = SKILLS[id]!.delivery;
      if (d.kind !== 'dash') throw new Error(id);
      const L = d.distance + 0.5;
      const lane = drawn({ kind, x2: L, y2: 0, a: d.width });
      expect(Math.max(...lane.map((p) => p.x)), id).toBeGreaterThan(L - 0.6);
      expect(Math.max(...lane.map((p) => p.x)), id).toBeLessThan(L + 0.4);
      expect(Math.max(...lane.map((p) => Math.abs(p.y))), id).toBeLessThanOrEqual((d.width ?? 0) / 2 + 0.15);
    }
  });

  it('draws the rest without a hitch, and leaves what is not the Duelists’ alone', () => {
    for (const kind of ['tempo', 'opened', 'pop'] as const) for (const power of [0, 1]) expect(drawn({ kind, power, r: 3, a: 2, d: 1 }).length).toBeGreaterThan(0);
    expect(drawDuelFx(ruler().g, { kind: 'burst' } as Fx, { x: 0, y: 0 }, 0, 0, 'under', 1)).toBe(false);
  });
});

describe('what the client keeps of them', () => {
  let ms = 0;
  const clock = (secs: number) => (ms = secs * 1000);
  const stage = (hero: HeroId = 'dragoon', me = 1) => {
    vi.spyOn(performance, 'now').mockImplementation(() => ms);
    clock(100);
    const heroes = [1, 3].map((id): EntitySpawn => ({ id, kind: 'player', team: 'party', name: 'Rowan', radius: 0.45, hero, role: HEROES[hero].role, weapon: weaponFor(hero) }) as EntitySpawn);
    const foe: EntitySpawn = { id: 2, kind: 'mob', team: 'enemy', name: 'Raider', radius: 0.5, mob: 'skirmisher' };
    const map = { w: 2, h: 2, tiles: encodeTiles(createMap(2, 2)) };
    const world = new World({ instanceId: 'i', map, theme: 'orc', lights: [], gates: [], duty: {}, you: me, hotbar: [], entities: [...heroes, foe], time: 0 } as unknown as InstanceStart);
    const snap = (id: number, s: [string, number, number][] = [], x = 0, y = 0): EntitySnap => ({ i: id, x, y, f: 0, hp: 10, mh: 10, s });
    const fx = new Effects();
    const event = (ev: Partial<Extract<GameEvent, { e: 'fx' }>>, strike = 0.1) => duelFx({ e: 'fx', x: 0, y: 0, ...ev } as Extract<GameEvent, { e: 'fx' }>, world, fx, () => strike);
    return { world, snap, fx, event };
  };
  afterEach(() => vi.restoreAllMocks());

  it('a sweep waits for the painted blow, and other people’s are fainter than yours', () => {
    const { world, fx, event } = stage();
    world.actBegan(1, act('sweepingStrike', 100));
    world.actBegan(3, act('sweepingStrike', 100));
    expect(event({ k: 'arc', s: 1, r: 5.45, a: 3.5, d: 1 })).toBe(true);
    expect(event({ k: 'arc', s: 3, r: 5.45, a: 3.5, d: 1 })).toBe(true);
    expect(fx.fx.map((f) => [f.kind, f.born, f.r, f.faint ?? false])).toEqual([['dust', 100.1, 5.45, false], ['dust', 100.1, 5.45, true]]);
  });

  it('a dash that a wall turned aside leaves its mark the way it went, no wider than its user and no further', () => {
    for (const [hero, id, kind] of [['blademaster', 'bladeLunge', 'lunge'], ['flameWarden', 'flashfire', 'streak']] as const) {
      const { world, fx, event } = stage(hero);
      world.actBegan(1, act(id, 100));
      expect(event({ k: 'dash', s: 1, l: 3, d: Math.PI / 2, a: 0 }), id).toBe(true);
      expect(fx.fx[0], id).toMatchObject({ kind, y2: 3 });
      expect(fx.fx[0]!.a, id).toBeLessThanOrEqual(PLAYER_RADIUS * 2);
    }
  });

  it('a crescent already on its way is seen to leave the blade, where an arrow is not hurried', () => {
    for (const [hero, id, loosed] of [['flameWarden', 'blazingCrescent', true], ['flameWarden', 'kindle', undefined], ['bowmaster', 'chargedShot', undefined], ['bowmaster', 'fanOfArrows', undefined]] as const) {
      const { world } = stage(hero);
      world.actBegan(1, act(id, 100));
      expect(world.acts.get(1)?.loosed, id).toBe(loosed);
    }
  });

  it('burns the combo of the lance grown to light in the lance’s own violet, and nothing else', () => {
    const { snap } = stage();
    const swing = { k: 'atk' };
    const grown = snap(1, [['wyrmsReach', 3, 1]]);
    for (const k of ['arc', 'thrust']) {
      expect(duelHue({ k, hue: 215 }, swing, grown), k).toBeGreaterThan(245);
      expect(duelHue({ k, hue: 215 }, swing, grown), k).toBeLessThan(270);
      expect(duelHue({ k, hue: 215 }, swing, snap(1)), k).toBe(215);
      expect(duelHue({ k, hue: 215 }, { k: 'sk' }, grown), k).toBe(215);
    }
    expect(duelHue({ k: 'burst', hue: 20 }, swing, grown)).toBe(20);
    expect(duelHue({ k: 'arc' }, undefined, undefined)).toBeUndefined();
  });

  it('has nothing to do with anyone else’s effects', () => {
    const { world, fx, event } = stage();
    world.actBegan(1, act('dreadLeap', 100));
    expect(event({ k: 'dash', s: 1, l: 3, a: 2 })).toBe(false);
    expect(event({ k: 'burst', x: 1, y: 1, r: 2 })).toBe(false);
    expect(event({ k: 'arc', s: 99, r: 2 })).toBe(false);
    expect(fx.fx).toHaveLength(0);
  });

  it('a vault carries its user over in an arc, and brings its own landing', () => {
    const { world, snap, fx, event } = stage();
    world.applySnapshot(1, [snap(1), snap(2), snap(3)], []);
    world.actBegan(3, act('vaultStrike', 100));
    expect(event({ k: 'dash', s: 3, x: 0, y: 0, d: 0, l: 7 })).toBe(true);
    expect(fx.fx[0]).toMatchObject({ kind: 'vault', x2: 7, y2: 0, r: 2.5, lead: VAULT_SECS });
    // The burst the server sends for the landing is not drawn as well; one somewhere else is.
    expect(event({ k: 'impact', x: 7, y: 0, r: 2.5 })).toBe(true);
    expect(event({ k: 'impact', x: 3, y: 0, r: 2.5 })).toBe(false);
    world.applySnapshot(1.05, [snap(1), snap(2), snap(3, [], 7)], []);
    let last = -1;
    for (let t = 0; t <= VAULT_SECS; t += 0.02) {
      clock(100 + t);
      world.interpolate(0.02);
      const { x } = world.ents.get(3)!;
      expect(x).toBeGreaterThan(last);
      expect(x).toBeLessThanOrEqual(7);
      last = x;
    }
    clock(100.5);
    expect(world.vaulting(3, { x: 7, y: 0 })).toBeNull();
  });

  it('an Inferno Burst knows whom it strikes, and who of them was open', () => {
    const { world, snap, fx, event } = stage('flameWarden');
    world.applySnapshot(1, [snap(1), snap(2, [['burning', 5, 1], ['ablaze', 1.5, 1]], 1, 0), snap(3)], []);
    world.interpolate(0.05);
    world.actBegan(1, act('infernoBurst', 100));
    expect(event({ k: 'burst', s: 1, x: 2, y: 0, r: 3 })).toBe(true);
    expect(fx.fx[0]).toMatchObject({ kind: 'inferno', r: 3, marks: [{ x: -1, y: 0, open: true }] });
    expect(fx.fx[0]!.lead).toBeGreaterThanOrEqual(0.1);
  });

  it('a swing under Twin Tempo leaves a crimson trail that is still there as the next one lands, but not the one after', () => {
    const { world, snap, fx, event } = stage('blademaster');
    const swing: Act = { at: 100, k: 'atk', d: 0, s: WEAPONS.twin_blades!.basic.hits[0], c: 0 };
    world.applySnapshot(1, [snap(1)], []);
    world.actBegan(1, swing);
    expect(world.acts.get(1)?.every).toBeUndefined();
    expect(event({ k: 'arc', s: 1, r: 2, a: 2, d: 0 })).toBe(false);
    world.applySnapshot(1.05, [snap(1, [['twinTempo', 6, 1]])], []);
    world.actBegan(1, swing);
    const every = world.acts.get(1)!.every!;
    expect(every).toBeCloseTo(WEAPONS.twin_blades!.basic.interval / 2, 5);
    expect(event({ k: 'arc', s: 1, r: 2, a: 2, d: 0 })).toBe(true);
    expect(fx.fx[0]).toMatchObject({ kind: 'tempo', follow: 1 });
    expect(TEMPO_FADE).toBeGreaterThan(every);
    expect(TEMPO_FADE).toBeLessThan(every * 2);
  });

  it('a blow that finds its foe open bursts the way it went; a plain one does not', () => {
    const { world, snap, fx } = stage();
    world.applySnapshot(1, [snap(1), snap(2, [], 0, 3), snap(3)], []);
    world.interpolate(0.05);
    const hit = (over: object = {}) => duelHit({ e: 'dmg', s: 1, t: 2, v: 5, ...over } as Extract<GameEvent, { e: 'dmg' }>, world, fx);
    hit();
    expect(fx.fx).toHaveLength(0);
    hit({ o: 1 });
    expect(fx.fx[0]).toMatchObject({ kind: 'opened', x: 0, y: 3 });
    expect(fx.fx[0]!.d).toBeCloseTo(Math.PI / 2, 5);
    // A hero who is hurt is nobody's opening.
    hit({ s: 2, t: 1, o: 1 });
    expect(fx.fx).toHaveLength(1);
  });

  it('whoever the bearer of Kindle strikes flares up, but not from fire that is burning already', () => {
    const { world, snap, fx } = stage('flameWarden');
    world.applySnapshot(1, [snap(1, [['kindle', 5, 1]]), snap(2), snap(3)], []);
    const hit = (over: object = {}) => duelHit({ e: 'dmg', s: 1, t: 2, v: 5, ...over } as Extract<GameEvent, { e: 'dmg' }>, world, fx);
    hit({ n: STATUSES.burning!.name });
    hit({ s: 3 });
    expect(fx.fx).toHaveLength(0);
    hit({ n: 'Ember Cut' });
    expect(fx.fx.map((f) => f.kind)).toEqual(['pop']);
  });

  it('a crescent of fire sets each foe it goes through alight, and not the air beside them', () => {
    const { world, snap, fx, event } = stage('flameWarden');
    world.applySnapshot(1, [snap(1), snap(2, [], 4, 1), snap(3)], []);
    world.interpolate(0.05);
    expect(event({ k: 'impact', s: 1, x: 3, y: 0, r: 0.8 })).toBe(true);
    // Whose shot it is nobody says, or somebody else's: the plain one.
    expect(event({ k: 'impact', x: 3, y: 0, r: 0.8 })).toBe(false);
    expect(fx.fx).toHaveLength(0);
    duelHit({ e: 'dmg', s: 1, t: 2, v: 5, n: SKILLS.blazingCrescent!.name }, world, fx);
    expect(fx.fx).toHaveLength(1);
    expect(fx.fx[0]).toMatchObject({ kind: 'pop', x: 4, y: 1 });
  });

  it('a felled foe lies for as long as it is down, however many snapshots tell of it, and longer if it is felled again', () => {
    const { world, snap } = stage();
    world.applySnapshot(1, [snap(1), snap(2, [['felled', 1.5, 1]])], []);
    const flight = world.flights.get(2)!;
    expect(flight).toMatchObject({ kind: 'felled', at: 100, high: 0 });
    expect(flight.secs).toBeGreaterThanOrEqual(1.5);
    expect(flight.secs).toBeLessThan(1.75);
    const { secs } = flight;
    for (let i = 1; i < 10; i++) {
      clock(100 + i / 10);
      world.applySnapshot(1 + i / 10, [snap(1), snap(2, [['felled', 1.5 - i / 10, 1]])], []);
      world.interpolate(0.1);
    }
    expect(world.flights.get(2)).toBe(flight);
    expect(flight.secs).toBe(secs);
    world.applySnapshot(1.95, [snap(1), snap(2, [['felled', 1.5, 1]])], []);
    expect(world.flights.get(2)!.at + world.flights.get(2)!.secs).toBeGreaterThan(102.3);
    expect(world.flights.get(2)!.at).toBe(100);
  });

  it('a felled foe is not left lying once it can act again, though the word of its fall came late', () => {
    const { world, snap } = stage();
    world.applySnapshot(1, [snap(1), snap(2, [['felled', 1.5, 1]])], []);
    clock(100.02);
    world.applySnapshot(2.6, [snap(1), snap(2)], []);
    const { at, secs } = world.flights.get(2)!;
    expect(at + secs).toBeLessThan(100.8);
  });

  it('a felled foe that dies lies where it fell', () => {
    const { world, snap } = stage();
    world.applySnapshot(1, [snap(1), snap(2, [['felled', 1.5, 1]])], []);
    clock(100.8);
    world.ents.get(2)!.diedAt = 100.8;
    for (const at of [100.8, 101.2, 102, 103]) {
      clock(at);
      world.interpolate(0.1);
      expect(flightPose(world.flights.get(2)!, at, { z: 0, tilt: 0, stretch: 1 }).tilt, String(at)).toBeCloseTo(FLAT, 1);
    }
  });

  it('under Wyrm’s Reach a thrust ends at the wall it meets, but never short of the lance’s own length', () => {
    const { snap, world } = stage();
    const map = createMap(40, 5);
    // A long room, a wall, and another room past it.
    for (let x = 1; x < 39; x++) if (x < 12 || x > 13) map.tiles[2 * map.w + x] = T_FLOOR;
    Object.assign(world, { map });
    const own = reach('piercingThrust');
    const thrust = (x: number, k: 'thrust' | 'arc' = 'thrust') => reached({ e: 'fx', k, s: 1, x, y: 2.5, d: 0, r: own + STATUSES.wyrmsReach!.reach! }, world);
    world.applySnapshot(1, [snap(1), snap(3)], []);
    expect(thrust(1.5).ev.r).toBe(own + 5);
    world.applySnapshot(1.1, [snap(1, [['wyrmsReach', 5, 1]]), snap(3)], []);
    expect(thrust(1.5).ev.r).toBeCloseTo(10.5, 0);
    expect(thrust(9.5).ev.r).toBeCloseTo(own, 5);
    // A sweep keeps its size, and is cut off at the walls instead.
    expect(thrust(9.5, 'arc')).toMatchObject({ walled: true, ev: { r: own + 5 } });
  });

  it('a Piercing Thrust ends at the wall it meets, long or not, for it strikes only what is in sight', () => {
    const { snap, world } = stage();
    const map = createMap(40, 9);
    // A long room, a wall right across it at 12, and another room past it.
    for (let y = 1; y < 8; y++) for (let x = 1; x < 39; x++) if (x < 12 || x > 13) map.tiles[y * map.w + x] = T_FLOOR;
    Object.assign(world, { map });
    const own = reach('piercingThrust');
    const { width } = SKILLS.piercingThrust!.delivery as { width: number };
    const thrust = (x: number, y = 4.5) => reached({ e: 'fx', k: 'thrust', s: 1, x, y, d: 0, r: own, a: width }, world).ev.r;
    world.applySnapshot(1, [snap(1), snap(3)], []);
    world.actBegan(1, act('piercingThrust', 100));
    expect(thrust(2.5)).toBe(own);
    expect(thrust(9.5)).toBeCloseTo(2.5, 0);
    // Right up against it there is still something to see.
    expect(thrust(11.6)).toBe(1);
    // A pillar in the middle of its lane stops all of it; one it only brushes does not, for the foes beside that are struck.
    for (const y of [3, 4, 5]) map.tiles[y * map.w + 5] = T_WALL;
    expect(thrust(2.5)).toBeCloseTo(2.5, 0);
    map.tiles[3 * map.w + 5] = T_FLOOR;
    expect(thrust(2.5, 4.1)).toBe(own);
    // The longer one is stopped too. A blow that does go through walls is left alone.
    world.applySnapshot(1.1, [snap(1, [['wyrmsReach', 5, 1]]), snap(3)], []);
    expect(reached({ e: 'fx', k: 'thrust', s: 1, x: 9.5, y: 4.5, d: 0, r: own + 5, a: width }, world).ev.r).toBeCloseTo(2.5, 0);
    world.actBegan(3, act('executioner', 100 - SKILLS.executioner!.windup));
    expect(reached({ e: 'fx', k: 'thrust', s: 3, x: 10.5, y: 4.5, d: 0, r: 5, a: 3 }, world).ev.r).toBe(5);
  });

  it('a foe thrown into the air is where it is thrown at once: it does not slide', () => {
    const { world, snap } = stage();
    const slides = (world as unknown as { slides: Map<number, unknown> }).slides;
    world.applySnapshot(0, [snap(2, [], 4)], []);
    world.interpolate(0.01);
    world.applySnapshot(0.1, [snap(2, [['airborne', 1, 1]], 1)], []);
    expect(slides.size).toBe(0);
    // And one that does slide is not kept in mind after.
    world.applySnapshot(0.2, [snap(2, [['stun', 1, 1]], 4)], []);
    expect(slides.size).toBe(1);
    clock(101);
    world.interpolate(0.01);
    expect(slides.size).toBe(0);
  });

  it('a helpless foe dragged off slides there, instead of being there at once', () => {
    const { world, snap } = stage();
    const at = (secs: number): number => {
      clock(secs);
      world.interpolate(0.01);
      return world.ents.get(2)!.x;
    };
    world.applySnapshot(0, [snap(2, [], 4)], []);
    expect(at(100)).toBeCloseTo(4, 5);
    clock(100.1);
    world.applySnapshot(0.1, [snap(2, [['stun', 1, 1]], 1)], []);
    let last = at(100.1);
    expect(last).toBeGreaterThan(3.5);
    for (let t = 0.12; t <= 0.1 + SLIDE_SECS; t += 0.02) {
      const x = at(100 + t);
      expect(x).toBeLessThanOrEqual(last);
      // Never more than a jerk at a time: it was three tiles.
      expect(last - x).toBeLessThan(0.6);
      last = x;
    }
    expect(at(100.5)).toBeCloseTo(1, 3);
  });
});

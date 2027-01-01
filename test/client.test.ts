/**
 * The client in play: what you press, when it is sent, and what is seen of a blow and when. It runs
 * the real Game against the real server on a made-up clock (clientRig.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import { session, type Session } from './clientRig.js';
import { heroArtId } from '../src/client/art/heroArt.js';
import { CHIBI_HEROES } from '../src/client/art/heroes/chibi/index.js';
import { findPlace, type Box } from '../src/client/game/fx.js';
import { swingTurn } from '../src/client/game/swing.js';
import { DREAD_LEAP_SECS, stunLeft } from '../src/client/game/tankFx.js';
import { gleamed, SKILLS } from '../src/shared/content/classes.js';
import { GLEAM_WINDOW, ROLL_DISTANCE, SKILL_LOCK } from '../src/shared/constants.js';

const DK = 'tank_greatsword';
const GUARDIAN = 'sword_shield';
const skillsSent = (s: Session): { id: string; at: number }[] => s.sent.flatMap(({ at, msg }) => (msg.t === 'skill' ? [{ id: msg.id, at }] : []));

/** Plays on, noting when (seconds after now) each of these first comes true. */
function firsts<K extends string>(s: Session, seconds: number, of: Record<K, () => boolean>): Record<K, number> {
  const from = s.now();
  const seen = Object.fromEntries(Object.keys(of).map((k) => [k, Infinity])) as Record<K, number>;
  s.run(seconds, () => { for (const k in of) if (seen[k] === Infinity && of[k]()) seen[k] = s.now() - from; });
  return seen;
}

describe('a skill that plants your feet, pressed while the last one still holds the next back', () => {
  it('waits its turn, is sent once however often it is pressed, and then goes off', async () => {
    const s = await session(DK, [{ x: 4 }]);
    s.aim(4, 0);
    s.key('e');
    const leapt = s.now();
    for (let i = 0; i < 4; i++) {
      s.run(0.05);
      s.rightMouse();
    }
    s.run(0.6);
    const [leap, ...rest] = skillsSent(s);
    expect(leap?.id).toBe('dreadLeap');
    expect(rest.map((x) => x.id)).toEqual(['parry']);
    expect(rest[0]!.at - leapt).toBeGreaterThanOrEqual(SKILL_LOCK);
    expect(rest[0]!.at - leapt).toBeLessThan(SKILL_LOCK + 0.1);
    expect(s.me.cast?.skillId).toBe('parry');
  });

  it('is forgotten if you roll before its turn comes: the roll goes all its way', async () => {
    const s = await session(DK, [{ x: 4 }]);
    s.aim(4, 0);
    s.key('e');
    s.run(0.05);
    s.rightMouse();
    s.run(0.15);
    const from = { ...s.game.local };
    s.key(' ');
    s.run(1);
    expect(skillsSent(s).map((x) => x.id)).toEqual(['dreadLeap']);
    expect(s.sent.filter((x) => x.msg.t === 'dodge')).toHaveLength(1);
    expect(Math.hypot(s.game.local.x - from.x, s.game.local.y - from.y)).toBeGreaterThan(ROLL_DISTANCE * 0.9);
    expect(s.me.cast).toBeNull();
    // And one pressed after it is taken as ever.
    s.rightMouse();
    s.run(0.3);
    expect(s.me.cast?.skillId).toBe('parry');
  });

  it('gives way to another such skill pressed after it, even at the last moment', async () => {
    for (const after of [0.05, 0.15, 0.2, 0.21, 0.22, 0.24]) {
      const s = await session(DK, [{ x: 4 }]);
      s.aim(4, 0);
      s.key('e');
      s.run(0.05);
      s.rightMouse();
      s.run(after);
      s.key('q');
      s.run(0.6);
      const ids = skillsSent(s).map((x) => x.id);
      expect(ids, `${after}`).toContain('gravebreaker');
      // Whatever went before it, nothing comes after.
      expect(ids.at(-1), `${after}`).toBe('gravebreaker');
      if (after <= 0.2) expect(ids, `${after}`).toEqual(['dreadLeap', 'gravebreaker']);
    }
  });

  it('is not put off by a press that cannot be taken yet', async () => {
    const s = await session(DK, [{ x: 4 }]);
    s.me.cooldowns.set('deathless', s.inst.now + 20);
    s.run(0.2);
    s.aim(4, 0);
    s.key('e');
    const leapt = s.now();
    s.run(0.05);
    s.rightMouse();
    s.run(0.15);
    s.key('r');
    s.run(0.5);
    const parry = skillsSent(s).find((x) => x.id === 'parry');
    expect(parry!.at - leapt).toBeLessThan(SKILL_LOCK + 0.1);
    expect(s.me.cast?.skillId).toBe('parry');
  });
});

describe('a blow at the end of a wind-up', () => {
  it('is painted, drawn on the ground and counted at one moment, whenever it was pressed and however the messages dawdle', async () => {
    const s = await session(DK, [{ x: 2 }]);
    const { world, fx } = s.game;
    for (let press = 0; press < 24; press++) {
      const label = `press ${press}`;
      s.me.cooldowns.clear();
      s.aim(2, 0);
      // The first word is slow and the last quick in every third, and in every third after it the other way about.
      s.lag = [0.03, 0.07, 0.03][press % 3]!;
      s.run(0.6 + press * 0.017);
      const last = world.acts.get(s.me.id);
      s.key('q');
      expect(firsts(s, 0.3, { began: () => world.acts.get(s.me.id) !== last }).began, label).toBeLessThan(0.3);
      const act = world.acts.get(s.me.id)!;
      expect(act.s, label).toBe('gravebreaker');
      s.lag = [0.03, 0.03, 0.07][press % 3]!;
      fx.fx = [];
      fx.texts = [];
      const painted = act.at + act.d;
      let crater = 0;
      let number = 0;
      let thrown = 0;
      s.run(0.8, () => {
        const flight = world.flights.get(s.foes[0]!.id);
        if (flight && flight.at > act.at) thrown ||= flight.at;
        crater ||= fx.fx.find((f) => f.kind === 'crater')?.born ?? 0;
        number ||= fx.texts[0]?.born ?? 0;
      });
      // A word that is late cannot be helped; one that is early waits.
      const late = press % 3 === 2 ? 0.045 : 0.02;
      expect(crater - painted, label).toBeGreaterThan(-0.01);
      expect(crater - painted, label).toBeLessThan(late);
      expect(Math.abs(number - crater), label).toBeLessThan(0.02);
      expect(Math.abs(thrown - crater), label).toBeLessThan(0.02);
    }
  });
});

describe('a blow that is seen to land after the word of it', () => {
  it('a Dread Leap: numbers, flash, health and falling all wait until he comes down', async () => {
    const s = await session(DK, [{ x: 5, hp: 1 }, { x: 5, y: 1.5 }]);
    const { world, fx } = s.game;
    const [dying, hardy] = s.foes.map((m) => world.ents.get(m.id)!);
    const full = hardy!.snap.hp;
    s.aim(5, 0);
    s.key('e');
    const t = firsts(s, 0.8, {
      told: () => world.acts.get(s.me.id)?.s === 'dreadLeap',
      hit: () => hardy!.snap.hp < full,
      number: () => fx.texts.length > 0,
      flash: () => world.lastHit.has(hardy!.id),
      bar: () => world.hpShown(hardy!, s.now()) < full,
      fallen: () => dying!.diedAt !== null,
    });
    expect(t.hit - t.told).toBeLessThan(0.02);
    for (const what of ['number', 'flash', 'bar', 'fallen'] as const) {
      expect(t[what] - t.told, what).toBeGreaterThan(DREAD_LEAP_SECS - 0.01);
      expect(t[what] - t.told, what).toBeLessThan(DREAD_LEAP_SECS + 0.04);
    }
  });

  it('one that has only just appeared is seen in full health until then, not with none', async () => {
    const s = await session(DK, [{ x: 5 }]);
    const { world } = s.game;
    s.aim(5, 0);
    s.key('e');
    // Between the leap being heard and the next message, so that one message tells of both.
    let id = 0;
    const use = s.inst.requestSkill.bind(s.inst);
    s.inst.requestSkill = (p, skill, aim) => {
      const m = s.inst.spawnMob('brute', s.foes[0]!.x, s.foes[0]!.y + 1, 0, 0);
      s.inst.engage(m);
      id = m.id;
      use(p, skill, aim);
    };
    const seen: number[] = [];
    s.run(0.8, () => {
      const e = world.ents.get(id);
      if (e?.samples.length) seen.push(world.hpShown(e, s.now()) / e.snap.mh);
    });
    expect(seen[0]).toBe(1);
    expect(seen.at(-1)).toBeLessThan(1);
    expect(seen.at(-1)).toBeGreaterThan(0.3);
    for (const [i, share] of seen.entries()) expect(share).toBeLessThanOrEqual(seen[i - 1] ?? 1);
  });

  it('the stun of a gleaming one shows then too, while one that already held them stays in sight', async () => {
    const s = await session(DK, [{ x: 5 }], { drawn: true });
    const foe = s.game.world.ents.get(s.foes[0]!.id)!;
    const stars = vi.spyOn(s.game.renderer as unknown as { drawHeld(): void }, 'drawHeld');
    expect(gleamed(SKILLS.dreadLeap!).effects.some((e) => e.kind === 'stun')).toBe(true);
    for (const again of [false, true]) {
      s.me.gleamUntil = s.inst.now + GLEAM_WINDOW;
      s.me.cooldowns.clear();
      // The second lands a step further on: still on top of it.
      s.aim(again ? 1 : 5, 0);
      s.key('e');
      stars.mockClear();
      const at = firsts(s, 0.7, { told: () => (s.game.world.acts.get(s.me.id)?.at ?? 0) > s.now() - 0.02, held: () => stunLeft(foe.snap, 0) > 0, stars: () => stars.mock.calls.length > 0 });
      if (again) expect(stars.mock.calls.length).toBeGreaterThanOrEqual(0.7 * 60);
      else {
        expect(at.held - at.told).toBeLessThan(0.02);
        expect(at.stars - at.told).toBeGreaterThan(DREAD_LEAP_SECS - 0.01);
        expect(at.stars - at.told).toBeLessThan(DREAD_LEAP_SECS + 0.04);
      }
    }
    s.run(2);
    stars.mockClear();
    s.run(0.2);
    expect(stars).not.toHaveBeenCalled();
  });

  it('a Flash dazzles nobody before its light is seen', async () => {
    const s = await session(GUARDIAN, [{ x: 3 }], { drawn: true });
    const foe = s.game.world.ents.get(s.foes[0]!.id)!;
    const { dazed } = s.game.renderer as unknown as { dazed: Set<number> };
    s.aim(3, 0);
    s.rightMouse();
    const t = firsts(s, 0.8, {
      told: () => (foe.snap.s ?? []).some(([id]) => id === 'blinded'),
      light: () => s.game.fx.fx.some((f) => f.kind === 'blaze' && f.born <= s.now()),
      band: () => dazed.has(foe.id),
    });
    expect(t.light - t.told).toBeGreaterThan(0.05);
    expect(Math.abs(t.band - t.light)).toBeLessThan(0.02);
  });
});

describe('numbers', () => {
  /** How much of the smaller of two boxes the other covers. */
  const covered = (a: Box, b: Box): number => (Math.max(0, Math.min(a.w, b.w, (a.w + b.w) / 2 - Math.abs(a.x - b.x))) * Math.max(0, Math.min(a.h, b.h, (a.h + b.h) / 2 - Math.abs(a.y - b.y)))) / Math.min(a.w * a.h, b.w * b.h);

  it('that come to one spot stand clear of each other, small beside big, together or one soon after another', () => {
    const RISES = 27;
    for (const every of [0, 0.05, 0.1, 0.2, 0.3, 0.48, 0.6]) {
      const shown: (Box & { born: number })[] = [];
      for (let i = 0; i < 24; i++) {
        const born = Math.floor(i / 3) * every;
        const size = [20, 11, 11, 15][i % 4]!;
        const n = { x: 300 + (i % 3) * 4, y: 200, w: size * 0.64 * (3 + (i % 2)), h: size * 0.9 };
        const now = shown.filter((s) => born - s.born < 1.25).map((s) => ({ ...s, y: s.y - (born - s.born) * RISES }));
        if (every && now.length > 12) continue;
        if (!every && i > 8) break;
        const at = findPlace(n, now);
        const placed = { ...n, x: n.x + at.x, y: n.y + at.y };
        for (const other of now) expect(covered(placed, other), `${i}, one lot every ${every} s`).toBe(0);
        // Near enough to be known for whose it is.
        expect(Math.hypot(at.x, at.y), `${i}, one lot every ${every} s`).toBeLessThan(90);
        shown.push({ ...placed, born });
      }
      expect(shown.length).toBeGreaterThan(8);
    }
    expect(findPlace({ x: 5, y: 5, w: 30, h: 14 }, [])).toEqual({ x: 0, y: 0 });
  });

  it('are given their places as they are first drawn, and keep them', async () => {
    const s = await session(DK, [{ x: 2 }], { drawn: true });
    const { fx } = s.game;
    const t = s.foes[0]!;
    fx.texts = [];
    fx.text('1486!', t.x, t.y, '#fff', 20);
    fx.text('97', t.x, t.y, '#fff', 11);
    s.run(0.2);
    fx.text('88', t.x, t.y, '#fff', 11);
    s.run(0.1);
    const [first, second, third] = fx.texts.map((x) => x.place!);
    expect(first).toMatchObject({ x: 0, y: 0 });
    expect(new Set([first, second, third].map((p) => `${Math.round(p!.x)} ${Math.round(p!.y)}`)).size).toBe(3);
    s.run(0.3);
    expect(fx.texts.map((x) => x.place)).toEqual([first, second, third]);
  });
});

describe('the ward of Shield’s Up!', () => {
  it('is drawn wherever the Guardian is carried between two frames, at any frame rate', async () => {
    for (const fps of [60, 30]) {
      const s = await session(GUARDIAN, [{ x: 3 }], { fps, drawn: true });
      const drew = vi.spyOn(s.game.renderer, 'render');
      s.aim(0, -7);
      s.key('r');
      s.run(0.5);
      s.key('e');
      s.run(0.5);
      expect(s.game.local.y).toBeLessThan(s.inst.map.h / 2 - 5);
      // Thrown further still, by a boss.
      for (const far of [12, -12]) {
        s.me.y += far;
        s.me.epoch++;
        s.run(0.5);
      }
      expect(drew.mock.results.every((r) => r.type === 'return')).toBe(true);
      expect(drew.mock.calls.length).toBeGreaterThan(1.9 * fps);
    }
  });
});

describe('where a foe is about to strike', () => {
  it('shows on top of whatever a hero’s blow leaves on the floor', async () => {
    const s = await session('flame_sword', [{ x: 2.5 }], { drawn: true });
    const order: string[] = [];
    const renderer = s.game.renderer as unknown as Record<string, (...args: never[]) => void>;
    for (const name of ['drawGround', 'drawTelegraphEdge', 'drawEntities']) {
      const draw = renderer[name]!.bind(renderer);
      vi.spyOn(renderer, name).mockImplementation((...args) => {
        order.push(name);
        draw(...args);
      });
    }
    const foe = s.foes[0]!;
    s.inst.addTelegraph({ ownerId: foe.id, ability: { id: 'slam', name: 'Slam', cast: 3, potency: 0, pattern: { kind: 'puddles', radius: 5 } } as never, shape: { kind: 'circle', x: foe.x, y: foe.y, radius: 5 }, style: 'aoe', start: s.inst.now, end: s.inst.now + 3, followId: null, minor: false });
    s.run(0.2);
    s.aim(2, 0);
    s.rightMouse();
    s.run(0.35);
    expect(s.game.fx.fx.some((f) => f.kind === 'inferno')).toBe(true);
    expect(order.slice(-3)).toEqual(['drawGround', 'drawTelegraphEdge', 'drawEntities']);
  });
});

describe('the blows of the Duelists', () => {
  it('Executioner does not stop you: you run on while it winds up, over a slow line too, and it lands', async () => {
    for (const lag of [0.03, 0.15]) {
      // In line with where you will have run to, not with where you press.
      const s = await session('twin_blades', [{ x: 4, y: 4.2 }]);
      s.lag = lag;
      const home = s.game.local.y;
      s.aim(4, 0);
      s.key('s');
      s.run(0.3);
      s.rightMouse();
      const hp = s.foes[0]!.hp;
      let slowest = Infinity;
      let y = s.game.local.y;
      s.run(0.4 + 2 * lag, () => {
        slowest = Math.min(slowest, s.game.local.y - y);
        y = s.game.local.y;
      });
      expect(slowest, `${lag}`).toBeGreaterThan(0.05);
      expect(y - home, `${lag}`).toBeGreaterThan(3);
      expect(s.me.cooldowns.has('executioner'), `${lag}`).toBe(true);
      expect(s.foes[0]!.hp, `${lag}`).toBeLessThan(hp);
    }
  });

  it('do not pile up while the tab is in the background, to land all at once on your return', async () => {
    const s = await session('flame_sword', Array.from({ length: 8 }, (_, i) => ({ x: 2 * Math.cos(i), y: 2 * Math.sin(i) })));
    const waiting = (): number => (s.game as unknown as { due: unknown[] }).due.length;
    const home = { x: s.me.x, y: s.me.y };
    s.aim(3, 0);
    s.hidden = true;
    s.me.attacking = true;
    let struck = 0;
    for (let i = 0; i < 40; i++) {
      s.me.cooldowns.clear();
      s.inst.requestSkill(s.me, ['blazingCrescent', 'infernoBurst'][i % 2]!, { x: home.x + 2, y: home.y });
      s.run(0.3);
      struck = Math.max(struck, waiting());
    }
    expect(struck).toBeGreaterThan(0);
    // No more than the blows of the last moment.
    expect(struck).toBeLessThan(40);
    s.hidden = false;
    s.run(1 / 60);
    const now = s.now();
    expect(s.game.fx.fx.filter((f) => ['opened', 'pop'].includes(f.kind) && now - f.born < 0.02).length).toBeLessThan(20);
  });

  it('a Sweeping Strike raises its dust the way the lance goes round, whichever way the Dragoon faces', async () => {
    const s = await session('spear', [{ x: 3 }, { x: -3 }], { drawn: true });
    const turns = [3, -3].map((x) => {
      s.me.cooldowns.clear();
      s.aim(x, 0);
      s.run(0.3);
      s.key('q');
      s.run(0.4);
      const dust = s.game.fx.fx.find((f) => f.kind === 'dust');
      s.run(1.5);
      return dust?.turn;
    });
    const hero = CHIBI_HEROES[heroArtId(s.me.hero)]!;
    expect(turns).toEqual([swingTurn(hero, 'q', 'side'), swingTurn(hero, 'q', 'side', true)]);
    expect(turns[0]).not.toBe(turns[1]);
  });
});

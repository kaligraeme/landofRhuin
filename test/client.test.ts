/**
 * The client in play: what you press, when it is sent, and what is seen of a blow and when. It runs
 * the real Game against the real server on a made-up clock (clientRig.ts).
 */
import { describe, expect, it, vi } from 'vitest';
import { session, type Session } from './clientRig.js';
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

  it('gives way to another such skill pressed after it', async () => {
    const s = await session(DK, [{ x: 4 }]);
    s.aim(4, 0);
    s.key('e');
    s.run(0.05);
    s.rightMouse();
    s.run(0.05);
    s.key('q');
    s.run(0.6);
    expect(skillsSent(s).map((x) => x.id)).toEqual(['dreadLeap', 'gravebreaker']);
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
      s.run(0.8, () => {
        crater ||= fx.fx.find((f) => f.kind === 'crater')?.born ?? 0;
        number ||= fx.texts[0]?.born ?? 0;
      });
      // A word that is late cannot be helped; one that is early waits.
      const late = press % 3 === 2 ? 0.045 : 0.02;
      expect(crater - painted, label).toBeGreaterThan(-0.01);
      expect(crater - painted, label).toBeLessThan(late);
      expect(Math.abs(number - crater), label).toBeLessThan(0.02);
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
  it('that come to one spot together stand clear of each other', async () => {
    const { Effects, slotAt } = await import('../src/client/game/fx.js');
    const fx = new Effects();
    for (let i = 0; i < 9; i++) fx.text(`-${1000 + i}`, 5 + i * 0.01, 5, '#fff', 15);
    const [wide, high] = [36, 15];
    const at = fx.texts.map((t) => slotAt(t.slot, wide, high));
    expect(at[0]).toEqual({ x: 0, y: -0 });
    for (const [i, a] of at.entries()) for (const b of at.slice(i + 1)) expect(Math.abs(a.x - b.x) >= wide || Math.abs(a.y - b.y) >= high, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
    // Somewhere else there is no crowd.
    fx.text('-7', 9, 5, '#fff', 15);
    expect(fx.texts.at(-1)!.slot).toBe(0);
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

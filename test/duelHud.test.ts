/**
 * What the Duelists' skills show on the screen and how they answer the keys: openings on the
 * right-click slot and on the numbers, the Lunge's second use, presses that wait for the lock to end.
 */
import { describe, expect, it } from 'vitest';
import { session, type Session } from './clientRig.js';
import { isFoeOpen, OPEN_COLOR, openFoes, openingOf, reachOf } from '../src/client/game/openings.js';
import { applyStatus, struckBy } from '../src/server/sim/combat.js';
import { SKILL_LOCK } from '../src/shared/constants.js';
import { gleamed, hotbarFor, SKILLS } from '../src/shared/content/classes.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import { lineOfSight, T_WALL } from '../src/shared/map.js';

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
    // A thrust stops at walls, however long; a blast on the ground does not.
    expect(openFoes(skill, plain, [near], () => false)).toEqual([]);
    expect(openFoes(SKILLS.infernoBurst!, plain, [at(5.9)], () => false)).toHaveLength(1);
    expect(openFoes(skill, long, [near, far], (f) => f === far)).toEqual([far]);
    // It is the weapon that grows, not a blast on the ground.
    expect(openFoes(SKILLS.infernoBurst!, long, [at(5.9), at(6.1)])).toHaveLength(1);
  });

  it('the ring agrees with the server’s damage under Wyrm’s Reach, round corners too', async () => {
    const s = await session(LANCE, [{ x: 6, y: 3 }, { x: 9, y: 6 }]);
    const { map } = s.inst;
    // A pillar beside the hero hides both foes: no thrust goes through it, plain or lengthened. Once it is gone, both are struck.
    const pillar = ([[2, 1], [3, 1], [3, 2], [2, 2], [4, 2]] as const).map(([x, y]) => Math.floor(s.me.y + y) * map.w + Math.floor(s.me.x + x));
    const floor = pillar.map((t) => map.tiles[t]!);
    applyStatus(s.inst, s.me, 'wyrmsReach', 6, s.me.id);
    for (const walled of [true, false]) {
      pillar.forEach((t, i) => (map.tiles[t] = walled ? T_WALL : floor[i]!));
      for (const [i, m] of s.foes.entries()) {
        applyStatus(s.inst, m, 'stun', 3, s.me.id);
        expect(lineOfSight(map, s.me, m), `${i}`).toBe(!walled);
        const struck = struckBy(s.inst, s.me, SKILLS.piercingThrust!, m).includes(m);
        expect(struck, `${i}`).toBe(!walled);
        const seen = { x: m.x, y: m.y, spawn: { radius: m.radius }, snap: foe({ s: [['stun', 1, 1]] }) };
        expect(openFoes(SKILLS.piercingThrust!, { x: s.me.x, y: s.me.y, s: [['wyrmsReach', 5, 1]] }, [seen], (f) => lineOfSight(map, s.me, f)).length > 0, `${i}`).toBe(struck);
      }
    }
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

// ── In play ──────────────────────────────────────────────────────────────────────────────────

const LANCE = 'spear';
const BLADES = 'twin_blades';
const EMBER = 'flame_sword';
type Sent = { id: string; at: number; ax: number; ay: number };
const skillsSent = (s: Session): Sent[] => s.sent.flatMap(({ at, msg }) => (msg.t === 'skill' ? [{ id: msg.id, at, ax: msg.ax, ay: msg.ay }] : []));
const ids = (s: Session): string[] => skillsSent(s).map((x) => x.id);
/** Whether the server let the hero use it: it is on cooldown, or being wound up. */
const used = (s: Session, id: string): boolean => (s.me.cooldowns.get(id) ?? 0) > s.inst.now || s.me.cast?.skillId === id;
/** What a test looks at behind the client's private doors. */
const inside = (s: Session) => s.game as unknown as { waiting: { at: number } | null; onEvent(ev: unknown): void; hud: { slots: { id: string; el: HTMLElement; cd: HTMLElement; cdt: HTMLElement; again: HTMLElement | null }[]; formBar: HTMLElement; formName: HTMLElement; formTime: HTMLElement; formFill: HTMLElement } };

/** The classes a slot has, kept up as the game plays on. */
function slotLooks(s: Session, id: string): Set<string> {
  const slot = inside(s).hud.slots.find((x) => x.id === id)!;
  const on = new Set<string>();
  slot.el.classList.toggle = (c: string, is?: boolean) => {
    if (is) on.add(c);
    else on.delete(c);
    return !!is;
  };
  s.run(0.02);
  return on;
}

describe('a skill pressed while the one before it still holds it back', () => {
  /** A pair of quick skills for each of them: the first by key, the second by key or right mouse. */
  const PAIRS: [weapon: string, first: string, second: string | null][] = [
    [LANCE, 'q', null],
    [BLADES, 'q', null],
    [EMBER, 'q', null],
    [EMBER, 'e', null],
    [LANCE, 'e', 'r'],
    ['sword_shield', 'q', null],
    ['tank_greatsword', 'e', 'r'],
    ['staff', 'q', 'e'],
    ['mystic_sword', 'q', null],
    ['bow', 'q', 'e'],
    ['crossbow', 'q', null],
  ];

  it('goes off as soon as it can, once, for every hero and at any moment of the wait', async () => {
    for (const [weapon, first, second] of PAIRS)
      for (const [i, after] of [0.02, 0.1, 0.2, 0.24].entries()) {
        const label = `${weapon} ${first} then ${second ?? 'right click'} after ${after}`;
        const s = await session(weapon, [{ x: 3 }]);
        s.lag = [0.02, 0.05, 0.09, 0.03][i]!;
        s.aim(3, 0);
        s.key(first);
        s.run(after);
        if (second) s.key(second);
        else s.rightMouse();
        s.run(0.45);
        const slot = { q: 2, e: 3, r: 4 };
        const want = [s.me.hotbar[slot[first as 'q']]!, s.me.hotbar[second ? slot[second as 'q'] : 1]!];
        expect(ids(s), label).toEqual(want);
        const [a, b] = skillsSent(s);
        expect(b!.at - a!.at, label).toBeGreaterThanOrEqual(SKILL_LOCK);
        expect(b!.at - a!.at, label).toBeLessThan(SKILL_LOCK + 0.06);
        for (const id of want) expect(used(s, id), `${label}: ${id}`).toBe(true);
      }
  });

  it('flies where the mouse points by then', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    s.aim(3, 0);
    s.key('q');
    s.run(0.05);
    s.rightMouse();
    s.aim(0, -4);
    s.run(0.4);
    const [, thrust] = skillsSent(s);
    expect(thrust!.id).toBe('piercingThrust');
    expect(thrust!.ax - s.me.x).toBeCloseTo(0, 1);
    expect(thrust!.ay - s.me.y).toBeCloseTo(-4, 1);
    expect(s.me.facing).toBeCloseTo(-Math.PI / 2, 1);
  });

  it('gives way to one pressed after it, whichever that is, and to a roll', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    s.aim(3, 0);
    s.key('q');
    s.run(0.05);
    s.key('e');
    s.run(0.05);
    s.rightMouse();
    s.run(0.6);
    expect(ids(s)).toEqual(['sweepingStrike', 'piercingThrust']);
    s.key('e');
    s.run(0.05);
    s.key('r');
    s.run(0.05);
    s.key(' ');
    s.run(0.6);
    expect(ids(s)).toEqual(['sweepingStrike', 'piercingThrust', 'vaultStrike']);
  });

  it('is not held if it is on cooldown, nor pushed out by one that is', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    s.me.cooldowns.set('piercingThrust', s.inst.now + 0.35);
    s.run(0.15);
    s.key('q');
    s.run(0.05);
    s.key('e');
    s.run(0.05);
    s.rightMouse();
    s.run(0.6);
    // The server heard of it and said no; it is over well before the end, but nothing brings it back.
    expect(ids(s)).toEqual(['sweepingStrike', 'piercingThrust', 'vaultStrike']);
    expect(used(s, 'piercingThrust')).toBe(false);
  });

  it('has no second turn if it is the very skill it waits for, pressed twice', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    s.aim(3, 0);
    s.key('e');
    const at = s.now();
    for (let i = 0; i < 3; i++) {
      s.run(0.05);
      s.key('e');
    }
    s.run(0.8);
    // (One pressed once the cooldown is known goes out at once, for the server to say no to.)
    expect(skillsSent(s).filter((x) => x.at - at >= SKILL_LOCK - 0.05)).toEqual([]);
  });

  it('is dropped if you are stunned or fall before its turn, or if that is too long in coming', async () => {
    for (const what of ['stunned', 'fallen', 'late'] as const) {
      const s = await session(LANCE, [{ x: 3 }]);
      s.lag = 0.01;
      s.aim(3, 0);
      s.key('q');
      s.run(0.03);
      s.rightMouse();
      if (what === 'stunned') applyStatus(s.inst, s.me, 'stun', 0.3, s.foes[0]!.id);
      else if (what === 'fallen') s.inst.kill(s.me, null);
      // As if the page had stood still meanwhile (it was out of sight, or asked a question).
      else inside(s).waiting!.at -= 0.4;
      s.run(1.2);
      expect(ids(s), what).toEqual(['sweepingStrike']);
    }
  });

  it('waits out the lock of one that wound up first as well, which only begins as that goes off', async () => {
    for (const after of [0, 0.05, 0.12, 0.2]) {
      const s = await session(BLADES, [{ x: 3 }]);
      s.aim(3, 0);
      s.rightMouse();
      s.run(0.2);
      expect(s.me.cast?.skillId).toBe('executioner');
      // The moment the bar on the screen is full.
      const over = s.game.world.meEntity()!.snap.c![2];
      while (s.game.world.serverNow() < over) s.run(0.005);
      s.run(after);
      s.key('q');
      s.run(0.45);
      expect(ids(s), `${after}`).toEqual(['executioner', 'galeturn']);
      expect(used(s, 'galeturn'), `${after}`).toBe(true);
    }
  });

  it('that came a hair too soon all the same is sent once more, over a slow line too', async () => {
    for (const [first, second] of [[0.1, 0.02], [0.17, 0.09]] as const) {
      const s = await session(LANCE, [{ x: 3 }]);
      s.aim(3, 0);
      // The first message dawdles and the second does not.
      s.lag = first;
      s.key('q');
      s.run(0.05);
      s.rightMouse();
      s.run(first);
      s.lag = second;
      s.run(0.6);
      expect(ids(s), `${first}`).toEqual(['sweepingStrike', 'piercingThrust', 'piercingThrust']);
      expect(used(s, 'piercingThrust'), `${first}`).toBe(true);
      s.run(1);
      expect(ids(s), `${first}`).toHaveLength(3);
    }
  });

  it('that came too soon is not sent again once you have rolled', async () => {
    for (const [weapon, first] of [[LANCE, 'q'], ['tank_greatsword', 'e']] as const) {
      const s = await session(weapon, [{ x: 3 }]);
      s.lag = 0.17;
      s.aim(3, 0);
      s.key(first);
      s.run(0.05);
      s.rightMouse();
      s.run(0.17);
      s.lag = 0.09;
      s.run(0.07);
      expect(ids(s), weapon).toHaveLength(2);
      s.key(' ');
      s.run(1);
      expect(ids(s), weapon).toHaveLength(2);
      expect(used(s, s.me.hotbar[1]!), weapon).toBe(false);
      expect(s.me.cast, weapon).toBeNull();
    }
  });

  it('is not pushed out by the one before it, pressed again before it shows as used', async () => {
    for (const lag of [0.02, 0.06, 0.15, 0.25])
      for (const [weapon, mash, uses] of [[LANCE, 'q', 1], [BLADES, 'q', 1], [EMBER, 'q', 1], [BLADES, 'e', 2]] as const) {
        const label = `${weapon} ${mash} at ${lag}`;
        const s = await session(weapon, [{ x: 3 }]);
        s.lag = lag;
        s.aim(3, 0);
        s.key(mash);
        s.run(0.05);
        // The Lunge has a second use, and only after that is it used up.
        if (uses === 2) {
          s.key(mash);
          s.run(0.25);
        }
        s.rightMouse();
        for (let i = 0; i < 3; i++) {
          s.run(0.05);
          s.key(mash);
        }
        s.run(1);
        expect(ids(s).filter((id) => id === s.me.hotbar[1]), label).toHaveLength(1);
        expect(used(s, s.me.hotbar[1]!), label).toBe(true);
      }
  });

  it('waits no longer on a slow line than on a quick one, after a wind-up too', async () => {
    for (const [weapon, windup] of [[LANCE, 0], [BLADES, 0.4], ['bow', 0.6]] as const)
      for (const after of [0.1, 0.3]) {
        const waits: number[] = [];
        for (const lag of [0.03, 0.1, 0.25]) {
          const s = await session(weapon, [{ x: 3 }]);
          s.lag = lag;
          s.aim(3, 0);
          s.rightMouse();
          s.run(windup + after);
          const at = s.now();
          s.key('q');
          s.run(1.2);
          const sent = skillsSent(s);
          expect(sent.map((x) => x.id), `${weapon} ${lag}`).toEqual([s.me.hotbar[1], s.me.hotbar[2]]);
          expect(used(s, s.me.hotbar[2]!), `${weapon} ${lag}`).toBe(true);
          waits.push(sent[1]!.at - at);
        }
        for (const wait of waits) expect(wait, `${weapon} ${after}`).toBeCloseTo(Math.max(0, SKILL_LOCK + 0.02 - after), 1);
      }
  });

  it('waits for one that the server took just before its cooldown was seen to end', async () => {
    for (const gap of [0.05, 0.1, 0.15]) {
      const s = await session(LANCE, [{ x: 3 }]);
      s.aim(3, 0);
      s.me.cooldowns.set('sweepingStrike', s.inst.now + 0.5);
      s.run(0.3);
      while (s.game.world.me!.cds.sweepingStrike! - s.game.world.serverNow() > s.lag) s.run(0.005);
      s.key('q');
      s.run(gap);
      s.rightMouse();
      s.run(0.6);
      expect(used(s, 'sweepingStrike'), `${gap}`).toBe(true);
      expect(used(s, 'piercingThrust'), `${gap}`).toBe(true);
    }
  });
});

describe('the Lunge’s second use', () => {
  it('goes off at a second press whatever the cooldown says, any way you point, and not at a third', async () => {
    for (const gap of [0.08, 0.5, 1.8]) {
      const s = await session(BLADES, [{ x: 9 }]);
      const from = { x: s.me.x, y: s.me.y };
      s.aim(4, 0);
      s.key('e');
      s.run(gap);
      s.aim(0, 6);
      s.key('e');
      s.run(0.06);
      s.key('e');
      s.run(0.6);
      expect(ids(s), `${gap}`).toEqual(['bladeLunge', 'bladeLunge']);
      expect(s.me.x - from.x, `${gap}`).toBeCloseTo(4, 0);
      expect(s.me.y - from.y, `${gap}`).toBeCloseTo(4, 0);
    }
  });

  it('is not thrown away by a key held down, however soon it repeats and however long the word of the first takes', async () => {
    for (const lag of [0.03, 0.15, 0.25])
      for (const repeats of [0.25, 0.5]) {
        const s = await session(BLADES, [{ x: 9 }]);
        s.lag = lag;
        s.aim(4, 0);
        s.key('e');
        s.run(repeats);
        for (let i = 0; i < 20; i++) {
          s.key('e', true);
          s.run(0.033);
        }
        expect(ids(s), `${lag}, ${repeats}`).toEqual(['bladeLunge']);
        s.key('e');
        s.run(0.1);
        expect(ids(s), `${lag}, ${repeats}`).toEqual(['bladeLunge', 'bladeLunge']);
      }
  });

  it('is there for as long as its slot says so, on a slow line too', async () => {
    for (const lag of [0.03, 0.1, 0.25]) {
      const s = await session(BLADES, [{ x: 9 }]);
      s.lag = lag;
      const looks = slotLooks(s, 'bladeLunge');
      let uses = 0;
      const emit = s.inst.emit.bind(s.inst);
      s.inst.emit = (ev) => {
        if (ev.e === 'act' && ev.k === 'sk' && ev.i === s.me.id) uses++;
        emit(ev);
      };
      s.aim(4, 0);
      s.key('e');
      s.run(1.96);
      expect(looks.has('again'), `${lag}`).toBe(true);
      s.key('e');
      s.run(0.6);
      expect(uses, `${lag}`).toBe(2);
      // Nobody presses again: it goes dark when a press would come too late.
      s.me.cooldowns.clear();
      s.run(lag * 2 + 0.2);
      s.key('e');
      const next = s.now();
      let dark = 0;
      s.run(2.7, () => { if (!dark && s.now() - next > 1 && !looks.has('again')) dark = s.now() - next; });
      expect(dark, `${lag}`).toBeCloseTo(2, 1);
    }
  });

  it('lights its slot meanwhile, whose edge runs down; then the cooldown shows', async () => {
    const s = await session(BLADES, [{ x: 9 }]);
    const looks = slotLooks(s, 'bladeLunge');
    const slot = inside(s).hud.slots.find((x) => x.id === 'bladeLunge')!;
    const left: number[] = [];
    slot.again!.style.setProperty = (_name: string, value: string | null) => void left.push(Number(value));
    expect(looks.has('again')).toBe(false);
    s.aim(4, 0);
    s.key('e');
    s.run(0.2);
    left.length = 0;
    s.run(1);
    expect(looks.has('again')).toBe(true);
    expect(looks.has('unusable')).toBe(false);
    expect(slot.cdt.textContent).toBe('');
    expect(slot.cd.style.background).toBe('');
    for (const [i, x] of left.entries()) expect(x).toBeLessThanOrEqual((left[i - 1] ?? 1) + 0.02);
    expect(left[0]! - left.at(-1)!).toBeCloseTo(0.5, 1);
    s.run(1.2);
    expect(looks.has('again')).toBe(false);
    expect(slot.cdt.textContent).toBe('7');
    expect(slot.cd.style.background).toContain('conic-gradient');
  });

  it('takes a Gleam that came in between: the slot gleams as if it were ready', async () => {
    const s = await session(BLADES, [{ x: 9 }]);
    const looks = slotLooks(s, 'bladeLunge');
    s.aim(4, 0);
    s.key('e');
    s.run(0.3);
    s.me.gleamUntil = s.inst.now + 4;
    s.run(0.2);
    expect(looks.has('gleam')).toBe(true);
    expect(looks.has('again')).toBe(true);
    s.run(1.8);
    expect(looks.has('gleam')).toBe(false);
    expect(looks.has('gleam-soon')).toBe(true);
  });
});

describe('the ring on the right-click slot', () => {
  it('shows while a foe in reach is open, on cooldown and with a Gleam too, and no longer', async () => {
    const s = await session(LANCE, [{ x: 7 }, { x: -12 }]);
    const looks = slotLooks(s, 'piercingThrust');
    const [near, far] = s.foes;
    s.run(0.3);
    expect(looks.has('open')).toBe(false);
    applyStatus(s.inst, far!, 'stun', 0.6, s.me.id);
    s.run(0.3);
    expect(looks.has('open')).toBe(false);
    // The lance of light reaches it, behind you though it is.
    applyStatus(s.inst, s.me, 'wyrmsReach', 6, s.me.id);
    s.run(0.2);
    expect(looks.has('open')).toBe(true);
    s.run(0.4);
    expect(looks.has('open')).toBe(false);
    s.me.cooldowns.set('piercingThrust', s.inst.now + 5);
    s.me.gleamUntil = s.inst.now + 4;
    applyStatus(s.inst, near!, 'felled', 1, s.me.id);
    s.run(0.2);
    expect([...looks].sort()).toEqual(['gleam-soon', 'open']);
    s.me.cooldowns.clear();
    s.run(0.2);
    expect([...looks].sort()).toEqual(['gleam', 'open']);
    s.run(1);
    expect([...looks]).toEqual(['gleam']);
  });

  it('knows each Duelist’s own opening', async () => {
    const own: [string, string, (s: Session) => void][] = [
      [LANCE, 'piercingThrust', (s) => void Object.assign(s.foes[0]!, { cast: { ability: { id: 'cleave', name: 'Cleave', minor: false }, name: 'Cleave', start: s.inst.now, end: s.inst.now + 5 } })],
      [BLADES, 'executioner', (s) => void (s.foes[0]!.hp = s.foes[0]!.maxHp * 0.45)],
      [EMBER, 'infernoBurst', (s) => applyStatus(s.inst, s.foes[0]!, 'ablaze', 2, s.me.id)],
    ];
    for (const [weapon, id, make] of own) {
      const s = await session(weapon, [{ x: 3 }]);
      const looks = slotLooks(s, id);
      s.run(0.2);
      expect(looks.has('open'), weapon).toBe(false);
      make(s);
      s.run(0.2);
      expect(looks.has('open'), weapon).toBe(true);
    }
  });
});

describe('the number of a blow on an open foe', () => {
  const hue = (hex: string): number => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const max = Math.max(r, g, b);
    const d = max - Math.min(r, g, b);
    return (60 * (max === r ? (g - b) / d : max === g ? 2 + (b - r) / d : 4 + (r - g) / d) + 360) % 360;
  };

  it('says OPEN in turquoise, and is larger than a plain one', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    s.aim(3, 0);
    s.game.fx.texts = [];
    s.rightMouse();
    s.run(0.5);
    const [plain] = s.game.fx.texts;
    expect(plain!.text).toMatch(/^\d+!?$/);
    s.me.cooldowns.clear();
    applyStatus(s.inst, s.foes[0]!, 'stun', 2, s.me.id);
    s.game.fx.texts = [];
    s.rightMouse();
    s.run(0.5);
    const [open] = s.game.fx.texts;
    expect(open!.text).toMatch(/^OPEN \d+!?$/);
    expect(open!.color).toBe(OPEN_COLOR);
    expect(open!.size).toBeGreaterThanOrEqual(20);
  });

  it('a critical one still has its mark and is larger again; nobody else’s says anything', async () => {
    const s = await session(LANCE, [{ x: 3 }]);
    const shown = (ev: object) => {
      s.game.fx.texts = [];
      inside(s).onEvent({ e: 'dmg', s: s.me.id, t: s.foes[0]!.id, v: 1200, ...ev });
      return s.game.fx.texts[0]!;
    };
    const [plain, crit, open, both] = [shown({}), shown({ c: 1 }), shown({ o: 1 }), shown({ o: 1, c: 1 })];
    expect([plain.text, crit.text, open.text, both.text]).toEqual(['1200', '1200!', 'OPEN 1200', 'OPEN 1200!']);
    expect(open.size).toBeGreaterThan(plain.size);
    expect(both.size).toBeGreaterThan(Math.max(open.size, crit.size));
    expect(shown({ o: 1, s: s.inst.players.find((p) => p !== s.me)!.id }).text).toBe('1200');
  });

  it('is of a turquoise unlike the green of healing and the blues of barriers and mana', () => {
    // The colours in game.ts and styles.css: healing, health, barriers, mana, an interruption.
    for (const other of ['#8ff0a4', '#6ad48a', '#9fc3ff', '#6db1ff', '#9fd6ff', '#7dd96f']) expect(Math.abs(hue(OPEN_COLOR) - hue(other)), other).toBeGreaterThan(24);
  });
});

describe('a Duelist’s great skill', () => {
  it('counts its seconds down on the bar over the hotbar, whole at first, and blinks in the last', async () => {
    for (const [weapon, name, look, gleams] of [[LANCE, 'Wyrm’s Reach', 'wyrms-reach', 0], [BLADES, 'Twin Tempo', 'twin-tempo', 0], [BLADES, 'Twin Tempo', 'twin-tempo', 2], [EMBER, 'Kindle', 'kindle', 0]] as const) {
      const s = await session(weapon, [{ x: 3 }]);
      const { formBar, formName, formTime, formFill } = inside(s).hud;
      if (gleams) s.me.gleamUntil = s.inst.now + 4;
      s.run(0.2);
      expect(formBar.className, name).not.toContain('show');
      s.key('r');
      s.run(0.2);
      expect(formBar.className, name).toBe(`cast-bar form-bar show lasting ${look}`);
      expect(formName.textContent, name).toContain(name);
      expect(parseFloat(formTime.textContent!), name).toBeCloseTo(5.9 + gleams, 0);
      expect(parseFloat(formFill.style.width), name).toBeGreaterThan(95);
      s.run(3);
      expect(parseFloat(formFill.style.width), name).toBeCloseTo((100 * (2.85 + gleams)) / (6 + gleams), -1);
      s.run(2.2 + gleams);
      expect(formBar.className, name).toContain('ending');
      const gone: string[] = [];
      formBar.classList.remove = (...c: string[]) => void gone.push(...c);
      s.run(1);
      expect(gone, name).toContain('show');
    }
  });

  it('under a Firebeast waits for the form’s own bar, and comes back with what is left of it', async () => {
    const s = await session(EMBER, [{ x: 3 }]);
    const { formName, formFill } = inside(s).hud;
    s.key('r');
    s.run(0.2);
    expect(formName.textContent).toContain('Kindle');
    s.key('f');
    s.run(0.3);
    expect(formName.textContent).toBe('Firebeast');
    expect(parseFloat(formFill.style.width)).toBeGreaterThan(90);
    s.run(5);
    expect(formName.textContent).toContain('Kindle');
    expect(parseFloat(formFill.style.width)).toBeLessThan(20);
  });
});

describe('icons', () => {
  it('a foe on the ground has one like a stunned one; that it is freshly ablaze shows by its ring alone', async () => {
    const { shownStatuses } = await import('../src/client/game/hud.js');
    const list: [string, number, number][] = [['ablaze', 1.2, 1], ['burning', 5, 1], ['felled', 0.8, 1], ['stun', 0.8, 1]];
    expect(shownStatuses(list).map(([id]) => id)).toEqual(['burning', 'felled', 'stun']);
    expect(STATUSES.felled).toMatchObject({ stun: true, debuff: true });
  });
});

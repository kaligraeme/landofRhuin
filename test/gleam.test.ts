/**
 * The Gleam: landing the last hit of a Tank's or a Duelist's combo makes their weapon gleam, and the
 * next special, Q, E or R goes off with its Gleam bonus.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { applyDamage, applyStatus, basicAttack, clearStatuses, dodge, endCast, getStatus, isGleaming, useSkill } from '../src/server/sim/combat.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import type { Monster, Player } from '../src/server/sim/types.js';
import { GLEAM_GRACE, GLEAM_WINDOW, PARTY_EFFECT_RADIUS } from '../src/shared/constants.js';
import { gleamed, SKILLS, WEAPONS, type Effect, type SkillDef } from '../src/shared/content/classes.js';
import { STATUSES } from '../src/shared/content/statuses.js';
import { T_FLOOR } from '../src/shared/map.js';
import type { GameEvent } from '../src/shared/protocol.js';

const COMBOS = Object.values(WEAPONS).filter((w) => w.basic.combo);
/** The skills with a Gleam bonus: special, Q, E and R of every hero whose basic attack is a combo. */
const LIT = COMBOS.flatMap((w) => w.skills.slice(0, 4).map((id) => ({ weapon: w.id, role: w.role, id, skill: SKILLS[id]! })));

interface Fight {
  inst: Instance;
  p: Player;
  /** The other three, well clear of the foes unless a test moves them. */
  others: Player[];
  foe: Monster;
}

/** A hero with a foe that never dies, moves or strikes, in the middle of an open floor, and nobody playing for them. */
function fight(weapon: string, foes: { x: number; y?: number; kind?: 'brute' | 'boss' }[] = [{ x: 2 }]): Fight & { foes: Monster[] } {
  const role = WEAPONS[weapon]!.role;
  const seats: Seat[] = (['tank', 'mage', 'ranger', 'melee'] as const).map((r) => ({
    ownerId: `h-${r}`,
    name: r,
    role: r,
    weapon: r === role ? weapon : { tank: 'sword_shield', mage: 'staff', ranger: 'bow', melee: 'spear' }[r],
  }));
  const inst = new Instance('gleam', seats, { seed: 7, countdown: 0 });
  inst.tick();
  // Open ground, so walls decide nothing here.
  const { map } = inst;
  const c = { x: Math.floor(map.w / 2) + 0.5, y: Math.floor(map.h / 2) + 0.5 };
  for (let y = Math.floor(c.y) - 14; y <= c.y + 14; y++) for (let x = Math.floor(c.x) - 26; x <= c.x + 26; x++) if (x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1) map.tiles[y * map.w + x] = T_FLOOR;
  const boss = [...inst.monsters.values()].find((m) => m.kind === 'boss')!;
  inst.monsters.clear();
  // No room may send its own waves in on us.
  inst.rooms.length = 0;
  const p = inst.players.find((o) => o.role === role)!;
  p.x = c.x;
  p.y = c.y;
  const others = inst.players.filter((o) => o !== p);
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
    return m;
  });
  const foe = placed[0]!;
  p.aim = { x: foe.x, y: foe.y };
  inst.drainEvents();
  return { inst, p, others, foe, foes: placed };
}

/** Lands the whole combo on the foe, from wherever the hero is in it. */
function landCombo({ inst, p, foe }: Fight): void {
  const back = { x: p.x, y: p.y };
  p.x = foe.x - foe.radius - 1;
  p.y = foe.y;
  p.aim = { x: foe.x, y: foe.y };
  do {
    p.basicReadyAt = 0;
    basicAttack(inst, p);
  } while (p.chain !== 0);
  p.x = back.x;
  p.y = back.y;
}

/** Ready to use a skill now: no lock, no cooldown, no other skill winding up. */
function ready(f: Fight, id: string): void {
  endCast(f.p);
  f.p.lockUntil = 0;
  f.p.cooldowns.delete(id);
}

const events = (f: Fight): GameEvent[] => f.inst.drainEvents();
/** Uses a skill at the foe and returns what it did: whether it gleamed, and the events. */
function use(f: Fight, id: string, aim = { x: f.foe.x, y: f.foe.y }): { lit: boolean; evs: GameEvent[] } {
  ready(f, id);
  events(f);
  expect(useSkill(f.inst, f.p, id, aim), id).toBeNull();
  const evs = events(f);
  const act = evs.find((ev) => ev.e === 'act' && ev.i === f.p.id);
  return { lit: act?.e === 'act' && act.g === 1, evs };
}
/** Uses a skill the hero may have to commit to first, and lets it land. */
function useAndLand(f: Fight, id: string): { lit: boolean; evs: GameEvent[] } {
  const { lit, evs } = use(f, id);
  if (SKILLS[id]!.commit) while (f.p.cast) f.inst.tick();
  return { lit, evs: [...evs, ...events(f)] };
}

describe('the Gleam’s bonuses', () => {
  it('belong to the special, Q, E and R of every hero with a combo, and to nothing else', () => {
    expect(LIT).toHaveLength(20);
    expect(Object.values(SKILLS).filter((s) => s.gleam).map((s) => s.id).sort()).toEqual(LIT.map((s) => s.id).sort());
    for (const { skill } of LIT) {
      expect(skill.gleam!.plate, skill.name).toMatch(/^[A-Z]{3,7}$/);
      expect(skill.gleam!.text, skill.name).toMatch(/\.$/);
      for (const e of skill.gleam!.effects ?? []) if (e.kind === 'status') expect(STATUSES[e.status]).toBeDefined();
    }
    // No hero's four bonuses share a word.
    for (const w of COMBOS) expect(new Set(w.skills.slice(0, 4).map((id) => SKILLS[id]!.gleam!.plate)).size, w.name).toBe(4);
  });

  it('only ever add to a skill, and never make it wind up, or wind up differently', () => {
    const size = (e: Effect): number => ('potency' in e && e.potency ? e.potency : 'pct' in e ? e.pct : 'duration' in e ? e.duration : 'amount' in e ? e.amount : 'distance' in e ? e.distance : 0);
    for (const { skill } of LIT) {
      const lit = gleamed(skill);
      expect(lit).not.toBe(skill);
      // Only a wind-up the user is committed to keeps a Gleam: any other could lose it to a step aside.
      expect({ id: lit.id, cooldown: lit.cooldown, mp: lit.mp, windup: lit.windup, iframes: lit.iframes, opening: lit.opening, again: lit.again, aggro: lit.aggro }).toEqual({ id: skill.id, cooldown: skill.cooldown, mp: skill.mp, windup: skill.commit ? skill.windup : 0, iframes: skill.iframes, opening: skill.opening, again: skill.again, aggro: skill.aggro });
      expect({ commit: lit.commit, during: lit.during, liveAim: lit.liveAim, aloft: lit.aloft }).toEqual({ commit: skill.commit, during: skill.during, liveAim: skill.liveAim, aloft: skill.aloft });
      for (const e of skill.effects) {
        const kept = lit.effects.filter((l) => l.kind === e.kind && (!('to' in e) || ('to' in l && l.to === e.to)) && (e.kind !== 'status' || (l.kind === 'status' && l.status === e.status)));
        expect(kept, `${skill.name}: ${e.kind}`).toHaveLength(1);
        expect(size(kept[0]!), `${skill.name}: ${e.kind}`).toBeGreaterThanOrEqual(size(e));
      }
      const reach = (d: typeof lit.delivery): number => ('radius' in d ? d.radius : 0);
      if (skill.delivery.kind !== 'none') expect(lit.delivery.kind, skill.name).toBe(skill.delivery.kind);
      expect(reach(lit.delivery), skill.name).toBeGreaterThanOrEqual(reach(skill.delivery));
    }
  });

  it('never make a guard protect its user any better: nobody has to wait before defending themselves', () => {
    /** Whether a status keeps its bearer from harm. */
    const guards = (id: string): boolean => {
      const s = STATUSES[id]!;
      return (s.dmgTaken ?? 0) < 0 || (s.timesTaken ?? 1) < 1 || !!(s.absorb || s.monsterImmune || s.invulnerable || s.barrier || s.hot || s.lifesteal);
    };
    const TANKS = LIT.filter((s) => s.role === 'tank');
    /** What a skill does for its user's own safety. */
    const own = (s: SkillDef): unknown[] => [
      ...(s.during ?? []).filter((d) => guards(d.status)),
      ...s.effects.filter((e) => e.kind === 'drain' || ('to' in e && e.to !== 'hit' && e.to !== 'allies' && (e.kind !== 'status' || guards(e.status)))),
    ];
    // The parry, the leap out of reach, and the two that no monster can hurt them through.
    expect(TANKS.filter((s) => own(s.skill).length).map((s) => s.id)).toEqual(['parry', 'gravebreaker', 'deathless', 'shieldsUp']);
    for (const { weapon, id, skill } of TANKS) {
      expect(own(gleamed(skill)), id).toEqual(own(skill));
      // And in play: the same health, the same guards on them, and the same blow comes to as much.
      const after = [false, true].map((gleam) => {
        const f = fight(weapon);
        if (gleam) landCombo(f);
        f.p.hp = 5000;
        expect(use(f, id).lit, id).toBe(gleam);
        const kept = f.p.statuses.filter((s) => guards(s.id)).map((s) => ({ id: s.id, left: s.expires - f.inst.now, value: s.value }));
        const hp = f.p.hp;
        applyDamage(f.inst, f.foe, f.p, 3000);
        return { hp, kept, struck: f.p.hp };
      });
      expect(after[1], id).toEqual(after[0]);
    }
  });

  it('say in their tooltips what they do', () => {
    /** Every number the bonus changes, as the text must show it. */
    const shown = (e: Effect): string[] => {
      switch (e.kind) {
        case 'damage':
          return [`otency ${e.potency}`];
        case 'stun':
          return [`${e.duration}s`];
        case 'pull':
          return [`up to ${e.distance} tiles`];
        case 'drain':
        case 'barrier':
        case 'healPct':
        case 'shed':
          return [`${Math.round(e.pct * 100)}%`];
        case 'status':
          return [`${e.duration}s`];
        case 'stagger':
          return ['stagger'];
        case 'combo':
          return [`${['first', 'second', 'third', 'fourth', 'fifth'][e.at]} hit`, 'Scissor Slash'];
        case 'ready':
          return [`${SKILLS[e.skill]!.name} is ready again at once`];
        default:
          throw new Error(`no words for ${e.kind}`);
      }
    };
    for (const { skill } of LIT) {
      const text = skill.gleam!.text;
      /** How much more damage a skill's own statuses let its user deal, in percent. */
      const stronger = (effects: Effect[]): number => Math.round((effects.reduce((n, e) => n * (e.kind === 'status' && e.to === 'self' ? (STATUSES[e.status]!.timesDealt ?? 1) : 1), 1) - 1) * 100);
      if (stronger(skill.gleam!.effects ?? [])) expect(text, skill.name).toContain(`${stronger(gleamed(skill).effects)}% more damage instead of ${stronger(skill.effects)}%`);
      for (const e of skill.gleam!.effects ?? []) for (const s of shown(e)) expect(text, skill.name).toContain(s);
      const d = skill.gleam!.delivery;
      if (d?.kind === 'self' || d?.kind === 'ground') expect(text, skill.name).toContain(`${d.radius} tiles`);
      // What it was before, where the text compares: a number of the plain skill's own.
      const was = [...text.matchAll(/instead of ([\d.]+)/g)].map((m) => Number(m[1]));
      const plain = skill.effects.flatMap((e) => [...('potency' in e ? [e.potency] : []), ...('duration' in e ? [e.duration] : []), ...('pct' in e ? [Math.round(e.pct * 100)] : [])]);
      if ('radius' in skill.delivery) plain.push(skill.delivery.radius);
      plain.push(stronger(skill.effects));
      for (const n of was) expect(plain, skill.name).toContain(n);
      if ((skill.gleam!.effects ?? []).some((e) => 'to' in e && (e.to === 'allies' || e.to === 'party'))) expect(text, skill.name).toContain(`within ${PARTY_EFFECT_RADIUS} tiles`);
    }
  });
});

describe('gleaming', () => {
  for (const w of COMBOS) {
    it(`${w.name}: the fifth hit, landed, makes the weapon gleam, and one skill spends it`, () => {
      const f = fight(w.id);
      const { inst, p } = f;
      const [first, second] = w.skills;
      expect(isGleaming(inst, p)).toBe(false);
      expect(use(f, first).lit).toBe(false);
      p.x = f.foe.x - f.foe.radius - 1;
      // Four hits do not do it, nor does a fifth that misses.
      for (let i = 0; i < 4; i++) {
        p.basicReadyAt = 0;
        p.aim = { x: f.foe.x, y: f.foe.y };
        basicAttack(inst, p);
      }
      f.foe.x += 20;
      basicAttack(inst, p);
      f.foe.x -= 20;
      expect(p.chain).toBe(4);
      expect(isGleaming(inst, p)).toBe(false);
      expect(inst.meSnap(p).gleam).toBeUndefined();
      events(f);
      basicAttack(inst, p);
      expect(p.chain).toBe(0);
      expect(events(f).filter((ev) => ev.e === 'fx' && ev.k === 'gleam')).toEqual([{ e: 'fx', k: 'gleam', t: p.id }]);
      expect(inst.meSnap(p).gleam).toBeCloseTo(inst.now + GLEAM_WINDOW, 1);
      expect(use(f, first).lit).toBe(true);
      expect(inst.meSnap(p).gleam).toBeUndefined();
      expect(use(f, second).lit).toBe(false);
    });
  }

  it('lasts four seconds and a moment’s grace, and a new fifth hit starts them again', () => {
    const f = fight('spear');
    landCombo(f);
    f.inst.now += GLEAM_WINDOW + GLEAM_GRACE - 0.01;
    expect(use(f, 'piercingThrust').lit).toBe(true);
    landCombo(f);
    f.inst.now += GLEAM_WINDOW + GLEAM_GRACE + 0.01;
    expect(use(f, 'piercingThrust').lit).toBe(false);
    landCombo(f);
    f.inst.now += 3;
    landCombo(f);
    expect(f.inst.meSnap(f.p).gleam).toBeCloseTo(f.inst.now + GLEAM_WINDOW, 1);
    // One at a time, however many combos went into it.
    expect(use(f, 'piercingThrust').lit).toBe(true);
    expect(use(f, 'vaultStrike').lit).toBe(false);
  });

  it('is not there at the start of a dungeon', () => {
    const f = fight('spear');
    f.inst.now = 0;
    expect(isGleaming(f.inst, f.p)).toBe(false);
  });

  it('is kept by an attack that would strike nobody: a dash or a vault to safety does not waste it', () => {
    for (const { weapon, id, skill } of LIT.filter((s) => s.skill.effects.some((e) => e.kind === 'damage') && s.skill.delivery.kind !== 'projectile')) {
      const f = fight(weapon);
      landCombo(f);
      const { x, y } = f.p;
      f.foe.x = x + 18;
      expect(use(f, id, { x: x - 5, y }).lit, `${skill.name} at nobody`).toBe(false);
      f.inst.now += skill.windup;
      endCast(f.p);
      expect(isGleaming(f.inst, f.p), skill.name).toBe(true);
      f.p.x = x;
      f.p.y = y;
      f.foe.x = x + 2;
      expect(use(f, id).lit, `${skill.name} at a foe`).toBe(true);
      expect(isGleaming(f.inst, f.p), skill.name).toBe(false);
    }
  });

  it('goes into a skill for a foe that only its wider reach finds', () => {
    for (const [weapon, id, gap] of [
      ['tank_greatsword', 'gravebreaker', 6.3],
      ['flame_sword', 'infernoBurst', 7.1],
    ] as const) {
      const f = fight(weapon);
      landCombo(f);
      f.foe.x = f.p.x + gap;
      const before = f.foe.hp;
      expect(useAndLand(f, id).lit, id).toBe(true);
      expect(f.foe.hp, id).toBeLessThan(before);
    }
  });

  it('goes into Blazing Crescent as it is flung, foe in line or not', () => {
    const f = fight('flame_sword');
    landCombo(f);
    expect(use(f, 'blazingCrescent', { x: f.p.x - 8, y: f.p.y }).lit).toBe(true);
    expect(isGleaming(f.inst, f.p)).toBe(false);
  });

  it('judges a dash by where a wall stops it, not by how far it might have gone', () => {
    const f = fight('flame_sword', [{ x: 5.4 }]);
    const { map } = f.inst;
    for (let y = -4; y <= 4; y++) map.tiles[(Math.floor(f.p.y) + y) * map.w + Math.floor(f.p.x) + 3] = 0;
    landCombo(f);
    const from = { x: f.p.x, y: f.p.y };
    const before = f.foe.hp;
    expect(use(f, 'flashfire').lit).toBe(false);
    expect(f.p.x - from.x).toBeLessThan(3);
    expect(f.foe.hp).toBe(before);
    expect(isGleaming(f.inst, f.p)).toBe(true);
  });

  it('goes into a skill that does nothing to foes, or not at once, whether or not one is near', () => {
    for (const { weapon, id } of LIT.filter((s) => !s.skill.effects.some((e) => e.kind === 'damage' || (e.kind === 'status' && e.to === 'hit')))) {
      const f = fight(weapon);
      landCombo(f);
      f.foe.x += 18;
      expect(use(f, id).lit, id).toBe(true);
    }
  });

  it('is not spent by a press that is refused, a swing, a roll, a role skill, the Elixir or an ultimate', () => {
    const f = fight('spear');
    landCombo(f);
    ready(f, 'piercingThrust');
    f.p.cooldowns.set('piercingThrust', f.inst.now + 3);
    expect(useSkill(f.inst, f.p, 'piercingThrust', f.foe)).toBe('Not ready yet');
    f.p.hp = 100;
    for (const id of ['bloodrush', 'secondWind', 'elixir', 'skewer']) {
      const [x, y] = [f.p.x, f.p.y];
      expect(use(f, id).lit, id).toBe(false);
      f.p.x = x;
      f.p.y = y;
      expect(isGleaming(f.inst, f.p), id).toBe(true);
    }
    expect(dodge(f.inst, f.p, 0, 1)).toBeNull();
    f.p.basicReadyAt = 0;
    basicAttack(f.inst, f.p);
    expect(isGleaming(f.inst, f.p)).toBe(true);
  });

  it('ends with a fall, a wipe or a transformation', () => {
    const down = fight('spear');
    landCombo(down);
    down.inst.kill(down.p, null);
    expect(isGleaming(down.inst, down.p)).toBe(false);

    const cleared = fight('spear');
    landCombo(cleared);
    clearStatuses(cleared.inst, cleared.p);
    expect(isGleaming(cleared.inst, cleared.p)).toBe(false);

    const beast = fight('flame_sword');
    landCombo(beast);
    applyStatus(beast.inst, beast.p, 'firebeast', 5, beast.p.id);
    expect(isGleaming(beast.inst, beast.p)).toBe(false);
    // Its claws are no combo: they never bring one on.
    for (let i = 0; i < 6; i++) {
      beast.p.basicReadyAt = 0;
      basicAttack(beast.inst, beast.p);
    }
    expect(isGleaming(beast.inst, beast.p)).toBe(false);
  });

  it('does not come to Mages and Rangers', () => {
    for (const w of Object.values(WEAPONS).filter((x) => !x.basic.combo)) {
      const f = fight(w.id);
      for (let i = 0; i < 6; i++) {
        f.p.basicReadyAt = 0;
        basicAttack(f.inst, f.p);
      }
      expect(isGleaming(f.inst, f.p), w.name).toBe(false);
    }
  });
});

describe('what each Gleam does', () => {
  /** The damage a skill deals to the foe, plain or gleaming, in potency (averaged over its variance, crits undone). */
  function potency(weapon: string, id: string, gleam: boolean, hurt = false): number {
    const f = fight(weapon);
    let total = 0;
    const n = 24;
    for (let i = 0; i < n; i++) {
      if (gleam) landCombo(f);
      if (hurt) f.foe.hp = f.foe.maxHp * 0.2;
      f.p.x = f.foe.x - 2;
      f.p.y = f.foe.y;
      const { lit, evs } = use(f, id);
      expect(lit, id).toBe(gleam);
      if (f.p.cast) {
        f.p.cast = null;
        return NaN;
      }
      const hit = evs.find((ev) => ev.e === 'dmg' && ev.t === f.foe.id);
      if (hit?.e === 'dmg') total += hit.v / (hit.c ? 1.5 : 1) / (f.p.power / 100);
    }
    return total / n;
  }

  let boss: (weapon: string, id: string, gleam: boolean) => number;
  beforeAll(() => {
    /** How much of a boss's stagger one use of a skill builds. */
    boss = (weapon, id, gleam) => {
      const f = fight(weapon, [{ x: 2.5, kind: 'boss' }]);
      f.foe.staggerMax = 1e6;
      if (gleam) landCombo(f);
      f.foe.stagger = 0;
      f.p.x = f.foe.x - f.foe.radius - 1;
      expect(useAndLand(f, id).lit).toBe(gleam);
      return f.foe.stagger;
    };
  });

  it('POWER, SWIFT and SPREAD: Piercing Thrust, Executioner and Inferno Burst hit harder, and Executioner at once', () => {
    for (const [weapon, id, plain, lit] of [
      ['spear', 'piercingThrust', 400, 500],
      ['flame_sword', 'infernoBurst', 450, 500],
      ['twin_blades', 'executioner', NaN, 550], // plain, it is still winding up
    ] as const) {
      if (plain) expect(potency(weapon, id, false) / plain, id).toBeCloseTo(1, 1);
      else expect(potency(weapon, id, false), id).toBeNaN();
      expect(potency(weapon, id, true) / lit, id).toBeCloseTo(1, 1);
    }
    // And still double on an open foe.
    expect(potency('twin_blades', 'executioner', true, true) / (550 * 2)).toBeCloseTo(1, 1);
  });

  it('BREAK and STUN: foes are stunned for longer, and a boss’s stagger builds faster', () => {
    for (const [weapon, id, plain, lit] of [
      ['tank_greatsword', 'parry', 0, 1.5],
      ['tank_greatsword', 'dreadLeap', 0, 1.5],
      ['sword_shield', 'dawnbreak', 1, 2],
      ['spear', 'vaultStrike', 0, 1.5],
    ] as const) {
      for (const gleam of [false, true]) {
        const f = fight(weapon);
        if (gleam) landCombo(f);
        expect(useAndLand(f, id).lit).toBe(gleam);
        expect((getStatus(f.foe, 'stun')?.expires ?? f.inst.now) - f.inst.now, `${id}, ${gleam ? 'gleaming' : 'plain'}`).toBeCloseTo(gleam ? lit : plain, 5);
      }
      expect(boss(weapon, id, true), id).toBeGreaterThan(boss(weapon, id, false) + 12);
    }
    // The parry itself is the same either way.
    const f = fight('tank_greatsword');
    landCombo(f);
    use(f, 'parry');
    expect(getStatus(f.p, 'parry')!.expires - f.inst.now).toBeCloseTo(3, 5);
  });

  it('GATHER: Gravebreaker reaches further and drags foes in', () => {
    for (const [weapon, id, plain, lit] of [
      ['tank_greatsword', 'gravebreaker', 4.5, 7],
    ] as const) {
      for (const gleam of [false, true]) {
        // One foe close by to land the combo on, one only the Gleam reaches, one beyond it.
        const f = fight(weapon, [{ x: 2 }, { x: 0, y: lit - 0.3 }, { x: 0, y: -lit - 3 }]);
        const [, far, beyond] = f.foes as [Monster, Monster, Monster];
        if (gleam) landCombo(f);
        const gap = (m: Monster): number => Math.hypot(m.x - f.p.x, m.y - f.p.y) - m.radius;
        const [wasFar, wasBeyond] = [gap(far), gap(beyond)];
        expect(wasFar).toBeGreaterThan(plain);
        expect(useAndLand(f, id).lit).toBe(gleam);
        if (gleam) expect(gap(far), id).toBeLessThan(wasFar - 2.5);
        else expect(gap(far), id).toBe(wasFar);
        expect(gap(beyond), id).toBe(wasBeyond);
      }
    }
    // What cannot be dragged feels it too.
    expect(boss('tank_greatsword', 'gravebreaker', true)).toBeGreaterThan(boss('tank_greatsword', 'gravebreaker', false) + 12);
  });

  it('POWER: Deathless makes his blows three quarters stronger instead of half', () => {
    /** Heavy Slash's damage under Deathless next to without it, averaged over its variance. */
    const stronger = (gleam: boolean): number => {
      const f = fight('tank_greatsword');
      const swing = (): number => {
        let total = 0;
        for (let i = 0; i < 60; i++) {
          events(f);
          Object.assign(f.p, { chain: 0, basicReadyAt: 0, x: f.foe.x - 2, y: f.foe.y });
          basicAttack(f.inst, f.p);
          const hit = events(f).find((ev) => ev.e === 'dmg');
          if (hit?.e === 'dmg') total += hit.v / (hit.c ? 1.5 : 1);
        }
        return total;
      };
      const before = swing();
      if (gleam) landCombo(f);
      expect(use(f, 'deathless').lit).toBe(gleam);
      return swing() / before;
    };
    expect(stronger(false)).toBeCloseTo(1.5, 1);
    expect(stronger(true)).toBeCloseTo(1.75, 1);
  });

  it('LIFE: Galeturn heals', () => {
    for (const [weapon, id, plain, lit] of [
      ['twin_blades', 'galeturn', 0, 0.2],
    ] as const) {
      for (const gleam of [false, true]) {
        const f = fight(weapon);
        if (gleam) landCombo(f);
        f.p.hp = 1;
        const { evs } = use(f, id);
        const dealt = evs.reduce((n, ev) => n + (ev.e === 'dmg' && ev.s === f.p.id ? ev.v : 0), 0);
        expect(dealt).toBeGreaterThan(0);
        expect((f.p.hp - 1) / dealt, `${id}, ${gleam ? 'gleaming' : 'plain'}`).toBeCloseTo(gleam ? lit : plain, 2);
      }
    }
  });

  it('SHIELD and HEAL: the Guardian’s light reaches the rest of the party, not the Guardian twice', () => {
    const f = fight('sword_shield');
    const [near, , out] = f.others as [Player, Player, Player];
    out.x = f.p.x - PARTY_EFFECT_RADIUS - 1;
    landCombo(f);
    use(f, 'dawnglide');
    const ward = SKILLS.dawnglide!.gleam!.effects![0] as { pct: number };
    expect(getStatus(near, 'barrier')!.value).toBeCloseTo(near.maxHp * ward.pct, 5);
    expect(getStatus(out, 'barrier')).toBeUndefined();
    expect(getStatus(f.p, 'barrier')).toBeUndefined();

    f.p.x -= 8; // Back from where the glide ended.
    landCombo(f);
    for (const o of f.inst.players) o.hp = 1000;
    use(f, 'shieldsUp');
    const heal = SKILLS.shieldsUp!.gleam!.effects![0] as { pct: number };
    expect(near.hp).toBe(1000 + Math.round(near.maxHp * heal.pct));
    expect(out.hp).toBe(1000);
    expect(f.p.hp).toBe(1000);
    expect(getStatus(f.p, 'shieldsUp')).toBeDefined();
  });

  it('SHIELD: Sweeping Strike guards the Dragoon', () => {
    const f = fight('spear');
    use(f, 'sweepingStrike');
    expect(getStatus(f.p, 'barrier')).toBeUndefined();
    landCombo(f);
    use(f, 'sweepingStrike');
    expect(getStatus(f.p, 'barrier')!.value).toBeCloseTo(f.p.maxHp * 0.12, 5);
  });

  it('DAZZLE: foes Flash blinds, bosses too, hit a tenth more softly', () => {
    for (const kind of ['brute', 'boss'] as const) {
      const f = fight('sword_shield', [{ x: 2.5, kind }]);
      landCombo(f);
      use(f, 'flash');
      const s = getStatus(f.foe, 'dazzled')!;
      expect(s.expires - f.inst.now, kind).toBeCloseTo(6, 5);
      expect(getStatus(f.foe, 'blinded'), kind).toBeDefined();
      expect(STATUSES.dazzled!.dmgDealt).toBe(-0.1);
    }
  });

  it('COMBO: the Lunge puts the Blademaster on the third hit, never further back, and only if it strikes', () => {
    const f = fight('twin_blades');
    landCombo(f);
    // Late in the Gleam, when the place in the combo has lapsed.
    f.inst.now += 3.5;
    use(f, 'bladeLunge');
    expect(f.inst.meSnap(f.p)).toMatchObject({ chain: 2, hold: expect.closeTo(f.inst.now + 3, 1) });
    // Three swings later the weapon gleams again.
    f.p.x = f.foe.x - 2;
    for (let i = 0; i < 3; i++) {
      expect(isGleaming(f.inst, f.p)).toBe(false);
      f.p.basicReadyAt = 0;
      basicAttack(f.inst, f.p);
    }
    expect(isGleaming(f.inst, f.p)).toBe(true);
    f.p.chain = 3;
    f.p.chainResetAt = f.inst.now + 1;
    use(f, 'bladeLunge');
    expect(f.p.chain).toBe(3);
    f.p.chain = 0;
    use(f, 'bladeLunge');
    expect(f.p.chain, 'plain').toBe(0);
  });

  it('SLIP: Flashfire sheds two fifths of the Flame Warden’s aggro on what it strikes, and nothing else', () => {
    const f = fight('flame_sword', [{ x: 2 }, { x: -6 }]);
    const [foe, behind] = f.foes as [Monster, Monster];
    landCombo(f);
    foe.enmity.set(f.p.id, 100000);
    behind.enmity.set(f.p.id, 100000);
    const gained = (): number => foe.enmity.get(f.p.id)! / 0.6 - 100000;
    use(f, 'flashfire');
    expect(foe.enmity.get(f.p.id)!).toBeLessThan(75000);
    expect(gained()).toBeGreaterThan(0); // the dash's own damage counts before it is shed
    expect(behind.enmity.get(f.p.id)).toBe(100000);
  });

  it('WIDE: Blazing Crescent cuts a lane twice as wide and sets it alight, wherever its thrower is by then', () => {
    for (const gleam of [false, true]) {
      const f = fight('flame_sword', [{ x: 2 }, { x: 6, y: 2.2 }]);
      const aside = f.foes[1]!;
      if (gleam) landCombo(f);
      const before = aside.hp;
      expect(use(f, 'blazingCrescent', { x: f.p.x + 8, y: f.p.y }).lit).toBe(gleam);
      f.inst.kill(f.p, null);
      for (let i = 0; i < 20; i++) f.inst.tick();
      expect(aside.hp < before).toBe(gleam);
      expect(!!getStatus(aside, 'burning')).toBe(gleam);
    }
  });

  it('SHARE: Kindle puts the Flame Warden’s fire on the blows of everyone near, for the six seconds of their own', () => {
    const f = fight('flame_sword');
    landCombo(f);
    use(f, 'kindle');
    for (const o of f.others) {
      expect(getStatus(o, 'embers')!.expires - f.inst.now, o.name).toBeCloseTo(6, 5);
      expect(getStatus(o, 'kindle'), o.name).toBeUndefined();
    }
    expect(getStatus(f.p, 'kindle')!.expires - f.inst.now).toBeCloseTo(6, 5);
    expect(getStatus(f.p, 'embers')).toBeUndefined();
    // And their blows catch: an ally's strike sets a foe alight.
    const ranger = f.others.find((o) => o.role === 'ranger')!;
    ranger.x = f.foe.x - 4;
    ranger.y = f.foe.y;
    ranger.aim = { x: f.foe.x, y: f.foe.y };
    f.foe.statuses = [];
    basicAttack(f.inst, ranger);
    for (let i = 0; i < 10; i++) f.inst.tick();
    expect(getStatus(f.foe, 'burning')).toMatchObject({ sourceId: ranger.id });
    // But only the Warden's own fire lays a foe open to Inferno Burst.
    expect(getStatus(f.foe, 'ablaze')).toBeUndefined();
  });
});

describe('AI companions', () => {
  /** Seconds until an AI hero, only this skill ready, uses it on a still foe, its weapon gleaming or not. */
  function waits(weapon: string, id: string, gleam: boolean, setUp: (f: Fight) => void): number {
    const f = fight(weapon);
    if (gleam) landCombo(f);
    f.inst.engage(f.foe);
    f.foe.enmity.set(f.p.id, 1e12);
    f.foe.autoPotency = 0;
    f.p.botControlled = true;
    for (const other of f.p.hotbar) if (other !== id) f.p.cooldowns.set(other, 1e9);
    f.p.lockUntil = 0;
    setUp(f);
    for (let i = 0; i < 100; i++) {
      f.inst.tick();
      if (f.inst.drainEvents().some((ev) => ev.e === 'act' && ev.i === f.p.id && ev.s === id)) return i * 0.05;
    }
    return Infinity;
  }

  it('never sit on a Gleam when a skill is needed now: a Dark Knight at death’s door is Deathless, and a spell is broken off', () => {
    for (const gleam of [false, true]) {
      const dying = (f: Fight): void => {
        f.p.hp = f.p.maxHp * 0.1;
        f.foe.autoPotency = f.foe.mob!.autoPotency;
      };
      expect(waits('tank_greatsword', 'deathless', gleam, dying), `Deathless, ${gleam ? 'gleaming' : 'plain'}`).toBeLessThan(0.3);
      const bolt = (f: Fight): void => {
        const caster = f.inst.spawnMob('caster', f.foe.x, f.foe.y, 0, 0);
        caster.hp = caster.maxHp = 1e9;
        f.foe.hp = 0;
        f.foe.dead = true;
        f.inst.engage(caster);
        const ability = caster.mob!.abilities.find((a) => a.interruptible)!;
        caster.cast = { ability, name: ability.name, start: f.inst.now, end: f.inst.now + 2.5, telegraphs: [], targetId: f.p.id };
      };
      for (const [weapon, id] of [['twin_blades', 'galeturn'], ['spear', 'sweepingStrike']] as const) expect(waits(weapon, id, gleam, bolt), `${id}, ${gleam ? 'gleaming' : 'plain'}`).toBeLessThan(0.3);
    }
  });

  /** Two minutes of an AI hero on foes that never die: how many Gleams came, and what they went into. */
  function play(weapon: string, foes: number, boss = false): { gleams: number; spent: Record<string, number>; idle: Record<string, number> } {
    const f = fight(weapon, Array.from({ length: foes }, (_, i) => ({ x: 2 + (i % 2), y: i > 1 ? 1.5 : 0, kind: boss ? ('boss' as const) : ('brute' as const) })));
    f.p.botControlled = true;
    f.p.cooldowns.set(f.p.hotbar[5]!, 1e9);
    for (const m of f.foes) {
      f.inst.engage(m);
      m.autoPotency = 0;
      m.mob = m.mob && { ...m.mob, abilities: [] };
      m.nextStepAt = 1e9;
      m.inIntro = false;
    }
    let gleams = 0;
    const spent: Record<string, number> = {};
    /** The longest each skill sat ready while the hero was swinging. */
    const idle: Record<string, number> = {};
    const ready: Record<string, number> = {};
    const tank = f.others.find((o) => o.role === 'tank')!;
    for (let i = 0; i < 120 * 20; i++) {
      // The Tank holds them all, so the Duelist is free to fight.
      for (const m of f.foes) m.enmity.set(tank.id, 1e12);
      f.inst.tick();
      f.p.hp = f.p.maxHp;
      for (const id of WEAPONS[weapon]!.skills.slice(0, 4)) {
        ready[id] = (f.p.cooldowns.get(id) ?? 0) <= f.inst.now && f.p.attacking ? (ready[id] ?? 0) + 0.05 : 0;
        idle[id] = Math.max(idle[id] ?? 0, ready[id]!);
      }
      for (const ev of f.inst.drainEvents()) {
        if (ev.e === 'fx' && ev.k === 'gleam' && ev.t === f.p.id) gleams++;
        if (ev.e === 'act' && ev.i === f.p.id && ev.g) spent[ev.s!] = (spent[ev.s!] ?? 0) + 1;
      }
    }
    return { gleams, spent, idle };
  }

  it('Duelists land their combos and put most of their Gleams to use, on more than one skill', () => {
    for (const w of ['spear', 'twin_blades', 'flame_sword']) {
      for (const foes of [1, 3]) {
        const { gleams, spent, idle } = play(w, foes);
        const used = Object.values(spent).reduce((a, b) => a + b, 0);
        expect(gleams, `${w}, ${foes} foes`).toBeGreaterThan(15);
        // The Flame Warden's quick combo brings Gleams on faster than his skills come back.
        expect(used / gleams, `${w}, ${foes} foes: ${JSON.stringify(spent)}`).toBeGreaterThan(0.6);
        expect(Object.keys(spent).length, `${w}, ${foes} foes: ${JSON.stringify(spent)}`).toBeGreaterThan(1);
        // Nor does waiting for a better use of the next one keep a skill on the shelf.
        for (const [id, t] of Object.entries(idle)) expect(t, `${w}, ${foes} foes: seconds ${id} sat ready`).toBeLessThan(6);
      }
    }
  });
});

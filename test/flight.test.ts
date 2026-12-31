/** How a body off the ground is drawn: a foe thrown up by a Gravebreaker, a hero winding up in the air, and a Dread Leap. */
import { describe, expect, it } from 'vitest';
import { dropping, felled, FLAT, type Flight, flightOver, flightPose, LANDING_DUST, middle, shadowScale, sinceTouchdown, throwHeight, TOUCHDOWN, VAULT_HIGH, VAULT_SECS, vaulted } from '../src/client/game/flight.js';
import { SKILLS } from '../src/shared/content/classes.js';

const pose = (f: Flight, now: number) => ({ ...flightPose(f, now, { z: 9, tilt: 9, stretch: 9 }) });
const over = (f: Flight, n = 400) => Array.from({ length: n + 1 }, (_, i) => ({ k: i / n, ...pose(f, f.at + (f.secs * i) / n) }));

const thrown: Flight = { kind: 'thrown', at: 10, secs: 1, high: 3 };
const aloft: Flight = { kind: 'aloft', at: 4, secs: 0.6, high: 3 };
const leap: Flight = { kind: 'leap', at: 0, secs: 0.2, high: 1.7 };
const vault: Flight = { kind: 'vault', at: 2, secs: VAULT_SECS, high: VAULT_HIGH, from: { x: 0, y: 0 } };

describe('a body off the ground', () => {
  it('stands upright on the ground before and after, whatever kind of flight it was', () => {
    for (const f of [thrown, aloft, leap, vault]) {
      for (const now of [f.at - 1, f.at, f.at + f.secs + 0.001, f.at + 5]) expect(pose(f, now), f.kind).toEqual({ z: 0, tilt: 0, stretch: 1 });
      expect(pose(f, f.at + f.secs).z, f.kind).toBeCloseTo(0, 6);
    }
  });

  it('never sinks into the floor, never goes far past its height, and moves smoothly', () => {
    for (const f of [thrown, aloft, leap, vault]) {
      const path = over(f);
      const top = Math.max(...path.map((p) => p.z));
      expect(Math.min(...path.map((p) => p.z)), f.kind).toBeGreaterThanOrEqual(0);
      expect(top, f.kind).toBeGreaterThan(f.high * 0.95);
      expect(top, f.kind).toBeLessThanOrEqual(f.high * 1.06);
      // No jump between one four-hundredth of the flight and the next.
      for (let i = 1; i < path.length; i++) expect(Math.abs(path[i]!.z - path[i - 1]!.z), `${f.kind} at ${path[i]!.k}`).toBeLessThan(f.high * 0.05);
    }
  });

  it('a thrown foe goes up once, tumbles, strikes the ground and bounces a little', () => {
    const path = over(thrown);
    const air = path.filter((p) => p.k < TOUCHDOWN);
    const bounce = path.filter((p) => p.k > TOUCHDOWN);
    expect(Math.max(...air.map((p) => p.tilt))).toBeGreaterThan(1);
    expect(pose(thrown, 10 + TOUCHDOWN).z).toBeCloseTo(0, 5);
    const hop = Math.max(...bounce.map((p) => p.z));
    expect(hop).toBeGreaterThan(0.1);
    expect(hop).toBeLessThan(thrown.high * 0.15);
    // Squashed as it strikes, and on its feet for the bounce.
    expect(bounce[0]!.stretch).toBeLessThan(0.85);
    for (const p of bounce) expect(p.tilt).toBe(0);
  });

  it('is at the top half way through its time in the air, so the arc fills the second it is helpless', () => {
    const top = over(thrown).reduce((a, b) => (b.z > a.z ? b : a));
    expect(top.k).toBeCloseTo(TOUCHDOWN / 2, 1);
  });

  it('a wind-up aloft goes up fast, hangs, and plunges to land exactly as the wind-up ends', () => {
    const at = (k: number) => pose(aloft, aloft.at + aloft.secs * k).z;
    expect(at(0.2)).toBeGreaterThan(aloft.high * 0.8);
    for (const k of [0.45, 0.55, 0.65]) expect(at(k)).toBeGreaterThan(aloft.high * 0.98);
    // Falling faster and faster.
    expect(at(0.8) - at(0.9)).toBeLessThan(at(0.9) - at(0.999));
    expect(at(0.999)).toBeLessThan(0.05 * aloft.high);
    expect(at(1)).toBeCloseTo(0, 6);
  });

  it('raises the dust of a landing only once it has landed, and is done with soon after', () => {
    expect(sinceTouchdown(thrown, 10.5)).toBe(-1);
    expect(sinceTouchdown(thrown, 10 + TOUCHDOWN + 0.1)).toBeCloseTo(0.1, 5);
    expect(sinceTouchdown(aloft, 9)).toBe(-1);
    expect(flightOver(thrown, 11)).toBe(false);
    expect(flightOver(thrown, 11 + LANDING_DUST + 0.01)).toBe(true);
  });

  it('leaves its shadow on the ground, smaller the higher it is', () => {
    expect(shadowScale(0)).toBe(1);
    expect(shadowScale(-1)).toBe(1);
    expect(shadowScale(2)).toBeLessThan(shadowScale(1));
    expect(shadowScale(3.5)).toBeGreaterThan(0.3);
  });

  it('knocked out of the air it drops, quickly, rather than being on the ground at once', () => {
    expect(dropping(3, 0)).toBe(3);
    expect(dropping(3, 1 / 60)).toBeGreaterThan(1);
    expect(dropping(3, 0.1)).toBe(0);
    expect(dropping(3, -1)).toBe(0);
  });

  it('throws a heavier foe less high, but always clear of the ground', () => {
    expect(throwHeight(0.5)).toBeGreaterThan(throwHeight(0.7));
    expect(throwHeight(3)).toBeGreaterThan(1.5);
  });

  it('the Gravebreaker is a wind-up in the air', () => {
    expect(SKILLS.gravebreaker?.aloft).toBeGreaterThan(2);
    expect(SKILLS.gravebreaker?.windup).toBeGreaterThan(0);
  });
});

describe('a body laid on the ground', () => {
  const down = felled(10, 11.5);

  it('goes over, lies flat on its back until it may act again, and is on its feet a moment after', () => {
    const path = over(down);
    expect(pose(down, 9.9)).toEqual({ z: 0, tilt: 0, stretch: 1 });
    expect(pose(down, 10 + down.secs + 0.01)).toEqual({ z: 0, tilt: 0, stretch: 1 });
    // Never off the ground, and never standing on its head.
    for (const p of path) {
      expect(p.z).toBe(0);
      expect(p.tilt).toBeGreaterThanOrEqual(0);
      expect(p.tilt).toBeLessThanOrEqual(FLAT);
    }
    for (let now = 10.4; now < 11.35; now += 0.05) expect(pose(down, now).tilt, `${now}`).toBeCloseTo(FLAT, 1);
    expect(10 + down.secs).toBeGreaterThan(11.5);
    expect(10 + down.secs).toBeLessThan(11.7);
    // It falls faster and faster, and hits the ground with a jar.
    expect(pose(down, 10.05).tilt).toBeLessThan(FLAT * 0.2);
    expect(pose(down, 10.2).tilt).toBeCloseTo(FLAT, 1);
    for (let i = 1; i < path.length; i++) expect(Math.abs(path[i]!.tilt - path[i - 1]!.tilt)).toBeLessThan(0.12);
  });

  it('has time to go down and get up however short it is', () => {
    const brief = felled(10, 10.1);
    expect(Math.max(...over(brief).map((p) => p.tilt))).toBeGreaterThan(FLAT * 0.9);
  });

  it('raises dust as it strikes the ground, once', () => {
    expect(sinceTouchdown(down, 10.1)).toBe(-1);
    expect(sinceTouchdown(down, 10.3)).toBeCloseTo(0.1, 5);
    expect(flightOver(down, 10 + down.secs + LANDING_DUST + 0.01)).toBe(true);
  });

  it('has its middle where it stood while it stands, and half its thickness up when it lies', () => {
    expect(middle(0, 1.2, 0.4)).toBeCloseTo(1.2, 5);
    expect(middle(Math.PI / 2, 1.2, 0.4)).toBeCloseTo(0.4, 5);
    expect(middle(-Math.PI / 2, 1.2, 0.4)).toBeCloseTo(0.4, 5);
    expect(middle(0.7, 1.2, 0.4)).toBeGreaterThan(0.4);
  });
});

describe('a vault', () => {
  it('goes from where it set out to where it lands, never back, long and low over a planted lance', () => {
    expect(vaulted(0)).toBe(0);
    expect(vaulted(1)).toBe(1);
    expect(vaulted(1.4)).toBe(1);
    for (let k = 0.05; k <= 1; k += 0.05) expect(vaulted(k)).toBeGreaterThan(vaulted(k - 0.05));
    for (const k of [0.25, 0.5, 0.75]) expect(pose(vault, vault.at + k * vault.secs).z).toBeGreaterThan(0.75);
    // The clip plants the butt of the lance on the floor for the first half: it must not be lifted far off it.
    expect(VAULT_HIGH).toBeLessThanOrEqual(1.1);
  });

  it('lands about when its user can be hurt again', () => {
    expect(VAULT_SECS).toBeGreaterThan(0.3);
    expect(VAULT_SECS).toBeLessThanOrEqual(0.45);
  });
});

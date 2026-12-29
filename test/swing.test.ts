import { describe, expect, it } from 'vitest';
import { CHIBI_HEROES, CHIBI_VIEWS, type ChibiClip, type ChibiHero } from '../src/client/art/heroes/chibi/index.js';
import { swingTurn } from '../src/client/game/swing.js';

const hero = (id: string): ChibiHero => CHIBI_HEROES[id] as ChibiHero;

describe('the way a sweep goes round', () => {
  it('follows a cut from where the weapon was drawn back to, past the front', () => {
    const dk = hero('hero-dark-knight');
    // Heavy Slash falls from behind the right shoulder: down past the front seen from the side,
    // from the right hand's side to the left's seen from before or behind.
    expect(swingTurn(dk, 'atk1', 'side')).toBe(1);
    expect(swingTurn(dk, 'atk1', 'front')).toBe(-1);
    expect(swingTurn(dk, 'atk1', 'back')).toBe(-1);
  });

  it('goes the other way when the figure is mirrored to face left', () => {
    for (const h of Object.values(CHIBI_HEROES) as ChibiHero[]) for (const clip of ['atk1', 'atk2', 'e'] as ChibiClip[]) expect(swingTurn(h, clip, 'side', true), `${h.id} ${clip}`).toBe(-swingTurn(h, clip, 'side'));
  });

  it('turns a spin the way the body turns, the same seen from every side', () => {
    for (const [id, clip] of [
      ['hero-dark-knight', 'atk2'], ['hero-dark-knight', 'e'], ['hero-guardian', 'atk4'], ['hero-dragoon', 'r'],
      ['hero-blademaster', 'atk4'], ['hero-blademaster', 'q'], ['hero-blademaster', 'ult'], ['hero-flame-warden', 'atk4'],
    ] as const) {
      const h = hero(id);
      const turns = h.poses[clip]!.map((p) => p.turn ?? 0);
      expect(Math.max(...turns) - Math.min(...turns), `${id} ${clip} spins`).toBeGreaterThan(180);
      expect(new Set(CHIBI_VIEWS.map((v) => swingTurn(h, clip, v))).size, `${id} ${clip}`).toBe(1);
    }
  });
});

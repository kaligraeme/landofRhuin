/** The sweeps on the floor go with the painted blow: the same way round, and from the moment it falls. */
import { describe, expect, it } from 'vitest';
import { SKILLS, WEAPONS } from '../src/shared/content/classes.js';
import { CHIBI_HEROES, CHIBI_VIEWS, type ChibiClip, type ChibiHero, type ChibiView } from '../src/client/art/heroes/chibi/index.js';
import { paintChibi } from '../src/client/art/heroes/chibi/painter.js';
import { WINDUP_FRAME } from '../src/client/game/chibiState.js';
import { blowDelay, swingFrame, swingTurn } from '../src/client/game/swing.js';

const hero = (id: string): ChibiHero => CHIBI_HEROES[`hero-${id}`] as ChibiHero;
/** The way a blow goes round seen from the side, from before and from behind. */
const turns = (id: string, clip: ChibiClip): number[] => CHIBI_VIEWS.map((v) => swingTurn(hero(id), clip, v));

/**
 * Which way the arc painted as the blade is swung goes round: every arc fades toward its tail, so
 * the light round the hero, less their figure, grows toward its head. Summed over the runs of
 * light in a ring round them: above 0 clockwise, below anticlockwise.
 */
function painted(h: ChibiHero, clip: ChibiClip, view: ChibiView): number {
  const box = h.frame[view];
  const pose = h.poses[clip]![swingFrame(h, clip)]!;
  const lit = paintChibi(h.design, pose, view, box);
  const bare = paintChibi(h.design, { ...pose, fx: undefined }, view, box);
  const N = 72;
  const light = new Float64Array(N);
  const count = new Float64Array(N);
  for (let y = 0; y < lit.h; y++) {
    for (let x = 0; x < lit.w; x++) {
      const alpha = lit.data[(y * lit.w + x) * 4 + 3]!;
      const dx = x - box.ax;
      const dy = y - (box.ay - 40);
      if (!alpha || bare.data[(y * lit.w + x) * 4 + 3] || Math.hypot(dx, dy) < 50) continue;
      const k = Math.floor((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * N) % N;
      light[k]! += alpha;
      count[k]!++;
    }
  }
  let grows = 0;
  for (let k = 0; k < N; k++) {
    const next = (k + 1) % N;
    if (count[k]! > 12 && count[next]! > 12) grows += light[next]! / count[next]! - light[k]! / count[k]!;
  }
  return grows;
}

describe('the way a sweep goes round', () => {
  it('is the way the arc painted with it does, in every view', () => {
    // (The Spellblade's light keeps its strength to the tail and tapers instead, so hers shows less.)
    for (const [id, clip] of [
      ['dark-knight', 'atk1'], ['dark-knight', 'atk3'], ['dark-knight', 'atk4'], ['guardian', 'atk1'], ['guardian', 'atk2'], ['dragoon', 'atk2'], ['dragoon', 'special'],
      ['blademaster', 'atk1'], ['blademaster', 'atk2'], ['flame-warden', 'atk1'], ['firebeast', 'atk1'], ['firebeast', 'atk2'], ['spellblade', 'atk1'],
    ] as const) {
      for (const view of CHIBI_VIEWS) {
        const way = painted(hero(id), clip, view);
        expect(Math.abs(way), `${id} ${clip} ${view}: the arc fades clearly`).toBeGreaterThan(id === 'spellblade' ? 6 : 25);
        expect(swingTurn(hero(id), clip, view), `${id} ${clip} ${view}`).toBe(Math.sign(way));
      }
    }
  }, 60_000);

  it('follows a cut from where the weapon was drawn back to: over the front, and mirrored seen from behind', () => {
    // Heavy Slash falls from behind the right shoulder.
    expect(turns('dark-knight', 'atk1')).toEqual([1, 1, -1]);
    // Dawnbreaker, over a floor of light that would hide the arc's own fading.
    expect(turns('guardian', 'atk5')).toEqual([1, 1, -1]);
  });

  it('goes with the slash of a blow that kicks first', () => {
    expect(swingFrame(hero('dark-knight'), 'atk3')).toBe(4);
    // Low across the front of him, whichever way he is seen from.
    expect(turns('dark-knight', 'atk3')).toEqual([-1, -1, -1]);
  });

  it('is the same seen from any side for a cut that lies level round the hero', () => {
    expect(turns('dragoon', 'special')).toEqual([-1, -1, -1]);
    expect(turns('dragoon', 'atk3')).toEqual([1, 1, 1]);
  });

  it('is the other way when the figure is mirrored to face left', () => {
    for (const h of Object.values(CHIBI_HEROES) as ChibiHero[]) for (const clip of ['atk1', 'atk2', 'e'] as ChibiClip[]) expect(swingTurn(h, clip, 'side', true), `${h.id} ${clip}`).toBe(-swingTurn(h, clip, 'side'));
  });

  it('turns a spin the way the body turns, the same seen from every side', () => {
    for (const [id, clip] of [
      ['dark-knight', 'atk2'], ['guardian', 'atk4'], ['dragoon', 'r'], ['blademaster', 'atk4'], ['blademaster', 'q'], ['blademaster', 'ult'], ['flame-warden', 'atk4'],
    ] as const) {
      const about = hero(id).poses[clip]!.map((p) => p.turn ?? 0);
      expect(Math.max(...about) - Math.min(...about), `${id} ${clip} spins`).toBeGreaterThan(180);
      expect(new Set(turns(id, clip)).size, `${id} ${clip}`).toBe(1);
    }
  });
});

describe('when a sweep or a lance starts', () => {
  const frame = (h: ChibiHero, clip: ChibiClip): number => h.timing[clip]!.seconds / (h.timing[clip]!.frames - h.timing[clip]!.windup);

  it('is as the painted blow does: at once out of a wind-up the server times, else after the one the clip shows', () => {
    const bm = hero('blademaster');
    expect(blowDelay(bm, 'r', 0.4)).toBe(0);
    // Its Gleam does away with the wind-up, not with the three frames that show one.
    expect(blowDelay(bm, 'r', 0)).toBeCloseTo(3 * WINDUP_FRAME, 1);
    for (const h of Object.values(CHIBI_HEROES) as ChibiHero[]) {
      for (const clip of ['atk1', 'atk5', 'q'] as ChibiClip[]) {
        if (!h.timing[clip]) continue;
        const at = blowDelay(h, clip, 0);
        const shown = h.timing[clip].windup * WINDUP_FRAME;
        expect(at, `${h.id} ${clip} not after it`).toBeLessThanOrEqual(shown);
        expect(at, `${h.id} ${clip} not before it`).toBeGreaterThanOrEqual(Math.max(0, shown - 0.02));
      }
    }
  });

  it('waits for the slash of a kick and a slash', () => {
    const dk = hero('dark-knight');
    const slash = WINDUP_FRAME + 3 * frame(dk, 'atk3');
    expect(blowDelay(dk, 'atk3', 0, 'arc')).toBeCloseTo(slash, 1);
    expect(blowDelay(dk, 'atk3', 0, 'arc')).toBeLessThanOrEqual(slash);
  });

  it('waits for a blade brought down from overhead to come down, if it is a thrust', () => {
    const mage = hero('spellblade');
    expect(blowDelay(mage, 'ult', 0.5, 'thrust')).toBeCloseTo(frame(mage, 'ult'), 1);
    // The rest are driven home on the first frame after the wind-up.
    for (const [id, clip] of [['dark-knight', 'atk5'], ['guardian', 'atk3'], ['dragoon', 'atk1'], ['dragoon', 'atk5'], ['dragoon', 'q'], ['blademaster', 'r'], ['flame-warden', 'atk3']] as const) expect(blowDelay(hero(id), clip, 0, 'thrust'), `${id} ${clip}`).toBe(blowDelay(hero(id), clip, 0));
  });

  it('is over well before the next blow of the combo', () => {
    for (const w of Object.values(WEAPONS)) {
      w.basic.hits.forEach((id, i) => {
        const h = Object.values(CHIBI_HEROES).find((x) => x?.id === `hero-${{ tank_greatsword: 'dark-knight', sword_shield: 'guardian', spear: 'dragoon', twin_blades: 'blademaster', flame_sword: 'flame-warden' }[w.id]}`);
        const k = SKILLS[id]!.delivery.kind;
        const blow = k === 'thrust' ? k : k === 'arc' || k === 'self' ? 'arc' : null;
        if (h && blow) expect(blowDelay(h, `atk${i + 1}` as ChibiClip, 0, blow), id).toBeLessThan(w.basic.interval / 2);
      });
    }
  });

  it('comes sooner by as much as a hurried clip is played faster, and is no later for a slow one', () => {
    const bm = hero('blademaster');
    const { interval } = WEAPONS.twin_blades!.basic;
    for (const clip of ['atk1', 'atk2', 'atk3', 'atk4', 'atk5'] as ChibiClip[]) {
      for (const blow of ['arc', 'thrust'] as const) {
        const usual = blowDelay(bm, clip, 0, blow);
        const quick = blowDelay(bm, clip, 0, blow, interval / 2);
        expect(quick, clip).toBeLessThanOrEqual(usual);
        expect(quick, clip).toBeLessThan(interval / 4);
        expect(blowDelay(bm, clip, 0, blow, 5), clip).toBeCloseTo(usual, 6);
      }
    }
  });
});

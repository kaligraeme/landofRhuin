import { afterEach, expect, it, vi } from 'vitest';
import { CHIBI_CLIPS, CHIBI_HEROES, CHIBI_VIEWS } from '../src/client/art/heroes/chibi/index.js';
import { heroPortrait, heroSprite, preloadClan, type ChibiSheet } from '../src/client/art/sprites.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('reuses the lobby stance and samples both heroes before completing either side view', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('Image', class {});
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('document', { createElement: () => ({ toDataURL: () => 'data:image/png', getContext: () => ({ putImageData() {} }) }) });

  const knight = CHIBI_HEROES['hero-dark-knight']!;
  const guardian = CHIBI_HEROES['hero-guardian']!;
  const pixel = { w: 1, h: 1, data: new Uint8ClampedArray([255, 255, 255, 255]) };
  const portrait = vi.spyOn(knight, 'paint').mockReturnValue(pixel);
  const pending = heroPortrait('darkKnight');
  vi.runAllTimers();
  await pending;
  portrait.mockRestore();

  let early: ChibiSheet | undefined;
  const first = vi.spyOn(knight, 'paint').mockImplementation(() => {
    // The first frame painted after the Guardian appears is the Knight filling in a gap.
    if (heroSprite('guardian').ready) early ??= heroSprite('darkKnight').chibi?.views.side;
    return pixel;
  });
  vi.spyOn(guardian, 'paint').mockReturnValue(pixel);
  preloadClan('orc', ['darkKnight', 'guardian']);
  const stance = heroSprite('darkKnight').chibi?.views.side;
  expect(stance?.frames.battle).toHaveLength(1);
  expect(heroSprite('guardian').ready).toBe(false);
  vi.runAllTimers();

  const full = heroSprite('darkKnight').chibi!.views;
  expect(early).toBeDefined();
  expect(early).not.toBe(stance);
  expect(early).not.toBe(full.side);
  for (const clip of CHIBI_CLIPS) {
    const n = knight.timing[clip].frames;
    expect(early!.frames[clip]).toHaveLength(n);
    expect(new Set(early!.frames[clip]).size).toBeLessThan(n);
    for (const view of CHIBI_VIEWS) {
      expect(new Set(full[view]!.frames[clip]).size).toBe(n);
      const painted = first.mock.calls.filter(([c, , v]) => c === clip && v === view).map(([, i]) => i);
      expect(painted.sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
    }
  }
});

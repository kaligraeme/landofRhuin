import { describe, expect, it } from 'vitest';
import { creatureArt } from '../src/client/art/creature-art.js';

const clans = ['orc', 'dragon', 'undead'] as const;
const mobs = ['brute', 'skirmisher', 'archer', 'caster', 'elite', 'sentry'] as const;
const bosses = ['juggernaut', 'hexer', 'beast', 'warden', 'sovereign'] as const;

const roster = [
  ...clans.flatMap((clan) => [
    ...mobs.map((kind) => `${clan}-${kind}` as const),
    ...bosses.map((kind) => `${clan}-boss-${kind}` as const),
  ]),
];

describe('creature art', () => {
  it.each(roster)('%s resolves to a sprite with its anchors inside the canvas', (id) => {
    const sprite = creatureArt(id);
    expect(sprite.url).toBeTruthy();
    expect(sprite.ax).toBeGreaterThan(0);
    expect(sprite.ax).toBeLessThan(sprite.w);
    expect(sprite.ay).toBeGreaterThan(0);
    expect(sprite.ay).toBeLessThanOrEqual(sprite.h);
    expect(sprite.height).toBeGreaterThan(1);
  });

  it.each(roster)('%s has its eyes marked: in its upper half or near it, and a face no wider than a third of it', (id) => {
    const { eyes, w, ay, h } = creatureArt(id);
    expect(eyes).toBeDefined();
    const [x, y, half] = eyes!;
    expect(x - half).toBeGreaterThan(0);
    expect(x + half).toBeLessThan(w);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(ay * 0.55);
    expect(half).toBeGreaterThan(h * 0.05);
    expect(half * 2).toBeLessThan(w * 0.34);
  });
});

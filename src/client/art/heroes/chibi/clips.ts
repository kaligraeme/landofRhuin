/**
 * The clips of the chibi heroes, by name. A file of its own (index.ts passes it on), so the painter
 * can go by it while the heroes are still being put together.
 */

/**
 * The clips a chibi hero has: all of these, but for the last two hits of a five-hit combo
 * (LONG_COMBO_CLIPS), which only the heroes whose basic attack has five hits have. `ChibiHero.clips`
 * lists a hero's own. The weapon skills' clips are named after the hotbar slot of the skill that
 * plays them (see SLOT_CLIPS), so every hero shares one list whatever its weapon's skills are called.
 */
export const CHIBI_CLIPS = [
  'idle',
  'battle',
  'move',
  'atk1',
  'atk2',
  'atk3',
  'atk4',
  'atk5',
  'special',
  'q',
  'e',
  'r',
  'ult',
  'cast',
  'hurt',
  'kneel',
  'ko',
  'victory',
] as const;
export type ChibiClip = (typeof CHIBI_CLIPS)[number];

/** The fourth and fifth hits of the Tanks' and the Duelists' combos: the other heroes, and the forms, have three. */
export const LONG_COMBO_CLIPS = ['atk4', 'atk5'] as const;
type LongComboClip = (typeof LONG_COMBO_CLIPS)[number];

/** Something for each of a hero's clips: every one has them all but the long combo's, which only some do. */
export type PerClip<T> = Record<Exclude<ChibiClip, LongComboClip>, T> & Partial<Record<LongComboClip, T>>;

/**
 * The weapon skills' clips, named after their hotbar slots (SkillDef.slot in classes.ts): every
 * weapon has one skill in each, so a skill plays the clip of its slot. Role skills and items (the
 * Elixir) play `cast`.
 */
export const SLOT_CLIPS: readonly ChibiClip[] = ['special', 'q', 'e', 'r', 'ult'];

/** The basic attack's hits in order (the act event's chain index picks one). */
export const COMBO_CLIPS: readonly ChibiClip[] = ['atk1', 'atk2', 'atk3', 'atk4', 'atk5'];

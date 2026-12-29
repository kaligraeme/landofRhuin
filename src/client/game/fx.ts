/** Short-lived visual effects and floating combat text, all in world coordinates. */

export interface Fx {
  /**
   * `arc`: a blade's sweep, or a spin; `fan`: a spray of shot, which no blade goes round. `flame`: a
   * burst of fire and embers (a form taking shape or collapsing). `gleam`: a white glint on a hero's
   * weapon (their Gleam), r its size. The rest are the Tanks' skills (tankFx.ts): `crater` and `dawn`
   * the landings of Gravebreaker and Dawnbreak, `blaze` a Flash, `reprisal` the slash a parry ends in,
   * `clash` a spark off its guard, `comet` a Dread Leap, `glide` a Dawnglide.
   */
  kind: 'proj' | 'slash' | 'burst' | 'heal' | 'buff' | 'dash' | 'rift' | 'impact' | 'shout' | 'spark' | 'arc' | 'fan' | 'thrust' | 'roll' | 'flame' | 'gleam' | 'crater' | 'dawn' | 'blaze' | 'reprisal' | 'clash' | 'comet' | 'glide';
  x: number;
  y: number;
  /** Destination or second point. */
  x2: number;
  y2: number;
  /** Entity to follow (heal/buff sparkles). */
  follow: number | null;
  hue: number;
  r: number;
  /** Arc angle, or the width of a thrust or a dash. */
  a?: number;
  /** Direction. */
  d?: number;
  /** Which way a sweep goes round on screen: 1 clockwise, -1 anticlockwise (the renderer finds it from the swing it goes with). */
  turn?: 1 | -1;
  /** A blow of a blade on fire (the Flame Warden's, and the claws of the Firebeast): painted as flame. */
  burns?: boolean;
  /** A reprisal: how hot it burns (0 to 1) for what the parry kept off. A crater: 1 if it drags foes in (GATHER). */
  power?: number;
  /** Someone else's skill: drawn fainter than your own. */
  faint?: boolean;
  /** The colour of the floor it breaks up ("#rrggbb"). */
  stone?: string;
  /** Its shape, worked out once when it is first drawn (cracked ground). */
  path?: Path2D;
  born: number;
  life: number;
  seed: number;
}

export interface FlyText {
  text: string;
  x: number;
  y: number;
  color: string;
  size: number;
  born: number;
  life: number;
  /** Its place among the numbers that came to the same spot at about the same time (`text`): 0 has the spot itself. */
  slot: number;
  /** A word that should not shout (a miss): lighter, and it does not pop. */
  quiet?: boolean;
  /** Goes with this entity, x and y then being offsets from it, rather than staying where it appeared. */
  follow?: number;
  /** Stands over that entity's name rather than on its body. */
  above?: boolean;
}

/** Seconds before the same word is said again of the same entity: a crowd's blows come faster than anyone could read. */
const SAY_AGAIN = 0.9;

/** Seconds before a number has risen clear of the place it took. */
const CROWDED = 0.5;
/** Places round a spot: three abreast, four lines high. */
const SLOTS = 12;

/** How far from its spot (screen pixels) a number in place `slot` stands, if it is `wide` across and `size` high. */
export function slotAt(slot: number, wide: number, size: number): { x: number; y: number } {
  return { x: [0, 1, -1][slot % 3] as number * (wide + 5), y: -Math.floor(slot / 3) * (size + 2) };
}

export class Effects {
  fx: Fx[] = [];
  texts: FlyText[] = [];

  add(f: Omit<Fx, 'born' | 'seed'> & { born?: number }): void {
    this.fx.push({ ...f, born: f.born ?? performance.now() / 1000, seed: Math.random() * 1000 });
    if (this.fx.length > 400) this.fx.splice(0, this.fx.length - 400);
  }

  /** A word over an entity that goes with it, through a dash too. */
  textOver(text: string, id: number, dy: number, color: string, size: number): void {
    this.texts.push({ text, x: 0, y: dy, color, size, born: performance.now() / 1000, life: 1.25, slot: 0, follow: id });
  }

  text(text: string, x: number, y: number, color: string, size = 14, quiet = false): void {
    // Numbers that come to the same spot together take the free places round it, so each can be read.
    const now = performance.now() / 1000;
    const taken = new Set(this.texts.filter((t) => t.follow === undefined && now - t.born < CROWDED && Math.hypot(t.x - x, t.y - y) < 1).map((t) => t.slot));
    let slot = 0;
    while (taken.has(slot) && slot < SLOTS - 1) slot++;
    this.texts.push({ text, x, y, color, size, born: now, life: 1.25, slot, ...(quiet ? { quiet } : {}) });
    if (this.texts.length > 120) this.texts.shift();
  }

  /** A word for what became of a blow on someone, over their name. Said once for all that come together. */
  said(text: string, id: number, color: string, size: number): void {
    if (this.lately(text, id)) return;
    this.texts.push({ text, x: 0, y: 0, color, size, born: performance.now() / 1000, life: 1.1, slot: 0, follow: id, above: true, quiet: true });
  }

  /** Whether a word was said of someone only just now; if not, it counts as said now. */
  lately(text: string, id: number): boolean {
    const now = performance.now() / 1000;
    const key = `${id} ${text}`;
    if (now - (this.words.get(key) ?? -Infinity) < SAY_AGAIN) return true;
    this.words.set(key, now);
    return false;
  }
  private words = new Map<string, number>();

  /** Someone fell: what was being said over them no longer matters. */
  hush(id: number): void {
    this.texts = this.texts.filter((t) => !(t.above && t.follow === id));
  }

  prune(now: number): void {
    this.fx = this.fx.filter((f) => now - f.born < f.life);
    this.texts = this.texts.filter((t) => now - t.born < t.life);
  }
}

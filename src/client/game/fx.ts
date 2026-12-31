/** Short-lived visual effects and floating combat text, all in world coordinates. */

export interface Fx {
  /**
   * `arc`: a blade's sweep, or a spin; `fan`: a spray of shot, which no blade goes round. `flame`: a
   * burst of fire and embers (a form taking shape or collapsing). `gleam`: a white glint on a hero's
   * weapon (their Gleam), r its size. The rest are the Tanks' skills (tankFx.ts): `crater` and `dawn`
   * the landings of Gravebreaker and Dawnbreak, `blaze` a Flash, `reprisal` the slash a parry ends in,
   * `clash` a spark off its guard, `comet` a Dread Leap, `glide` a Dawnglide; and the Duelists'
   * (duelFx.ts): `dust` a Sweeping Strike, `spear` a Piercing Thrust, `vault` a Vault Strike, `gale` a
   * Galeturn, `lunge` a Blademaster's Lunge, `cross` an Executioner, `tempo` a cut of the combo under
   * Twin Tempo, `streak` a Flashfire, `inferno` an Inferno Burst, `pop` a foe struck by a burning blade,
   * `opened` a blow that found its foe open.
   */
  kind: 'proj' | 'slash' | 'burst' | 'heal' | 'buff' | 'dash' | 'rift' | 'impact' | 'shout' | 'spark' | 'arc' | 'fan' | 'thrust' | 'roll' | 'flame' | 'gleam' | 'crater' | 'dawn' | 'blaze' | 'reprisal' | 'clash' | 'comet' | 'glide' | 'dust' | 'spear' | 'vault' | 'gale' | 'lunge' | 'cross' | 'tempo' | 'streak' | 'inferno' | 'pop' | 'opened';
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
  /** Cut off at the walls: what it strikes it strikes only by sight. */
  walled?: boolean;
  /** Whose blow it is, where that is needed of one that stays where it went off: a sweep of dust goes round the way their weapon does. */
  by?: number;
  /** Which way a sweep goes round on screen: 1 clockwise, -1 anticlockwise (the renderer finds it from the swing it goes with). */
  turn?: 1 | -1;
  /** A blow of a blade on fire (the Flame Warden's, and the claws of the Firebeast): painted as flame. */
  burns?: boolean;
  /** A reprisal: how hot it burns (0 to 1) for what the parry kept off. A crater: 1 if it drags foes in (GATHER). A cut under Twin Tempo: 1 for a thrust. */
  power?: number;
  /** Seconds after it begins that the blow itself falls: a vaulter lands, the fire an Inferno Burst drew in goes up. */
  lead?: number;
  /** An Inferno Burst: where the foes it strikes stand (from its middle), and which of them were open. */
  marks?: { x: number; y: number; open: boolean }[];
  /** How hard it shakes the ground near it, once, as its blow falls. */
  quake?: number;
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
  /** Where it stands from its spot (screen pixels), clear of the numbers there when it was first drawn (`findPlace`), and how wide it is. */
  place?: { x: number; y: number; wide: number };
  /** A word that should not shout (a miss): lighter, and it does not pop. */
  quiet?: boolean;
  /** Goes with this entity, x and y then being offsets from it, rather than staying where it appeared. */
  follow?: number;
  /** Stands over that entity's name rather than on its body. */
  above?: boolean;
}

/** Seconds before the same word is said again of the same entity: a crowd's blows come faster than anyone could read. */
const SAY_AGAIN = 0.9;

/** A number on the screen: its middle, and how wide and high it is (pixels). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Places to try round a spot, the nearest first: in half widths to the side and half lines up or down. */
const PLACES = Array.from({ length: 9 * 9 }, (_, i) => ({ x: (i % 9) - 4, y: Math.floor(i / 9) - 4 }))
  .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || a.x - b.x);

/** How far to set a number out from its spot so that it stands clear of those `taken`; where there is no room, where it covers least of them. */
export function findPlace(n: Box, taken: readonly Box[]): { x: number; y: number } {
  let best = { x: 0, y: 0 };
  let least = Infinity;
  for (const p of PLACES) {
    const x = p.x * 0.5 * (n.w + 4);
    const y = p.y * 0.5 * (n.h + 2);
    let covered = 0;
    for (const t of taken) covered += Math.max(0, (n.w + t.w) / 2 + 2 - Math.abs(n.x + x - t.x)) * Math.max(0, (n.h + t.h) / 2 + 1 - Math.abs(n.y + y - t.y));
    if (covered < least) {
      best = { x, y };
      least = covered;
      if (covered === 0) break;
    }
  }
  return best;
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
    this.texts.push({ text, x: 0, y: dy, color, size, born: performance.now() / 1000, life: 1.25, follow: id });
  }

  text(text: string, x: number, y: number, color: string, size = 14, quiet = false): void {
    this.texts.push({ text, x, y, color, size, born: performance.now() / 1000, life: 1.25, ...(quiet ? { quiet } : {}) });
    if (this.texts.length > 120) this.texts.shift();
  }

  /** A word for what became of a blow on someone, over their name. Said once for all that come together. */
  said(text: string, id: number, color: string, size: number): void {
    if (this.lately(text, id)) return;
    this.texts.push({ text, x: 0, y: 0, color, size, born: performance.now() / 1000, life: 1.1, follow: id, above: true, quiet: true });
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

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
  dx: number;
  /** A word that should not shout (a miss): lighter, and it does not pop. */
  quiet?: boolean;
  /** Goes with this entity, x and y then being offsets from it, rather than staying where it appeared. */
  follow?: number;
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
    this.texts.push({ text, x: 0, y: dy, color, size, born: performance.now() / 1000, life: 1.25, dx: 0, follow: id });
  }

  text(text: string, x: number, y: number, color: string, size = 14, quiet = false): void {
    // Spread simultaneous numbers on the same spot so they stay readable.
    const now = performance.now() / 1000;
    const crowd = this.texts.filter((t) => now - t.born < 0.35 && Math.hypot(t.x - x, t.y - y) < 1).length;
    this.texts.push({ text, x, y, color, size, born: now, life: 1.25, dx: (crowd % 2 ? 1 : -1) * Math.min(crowd, 4) * 0.35, ...(quiet ? { quiet } : {}) });
    if (this.texts.length > 120) this.texts.shift();
  }

  prune(now: number): void {
    this.fx = this.fx.filter((f) => now - f.born < f.life);
    this.texts = this.texts.filter((t) => now - t.born < t.life);
  }
}

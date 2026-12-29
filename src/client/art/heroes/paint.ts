/**
 * The pixel canvas a chibi hero's frame is painted on (chibi/raster.ts paints the figure's parts
 * into it, chibi/fx.ts its effects): the figure's pixels, soft effects layers over and under them
 * and an outline round the whole figure; and the colour, point and raster types the art code
 * shares.
 */

/** A point or a direction on screen, in frame pixels (y down). */
export type Vec = readonly [number, number];

/** A colour: red, green and blue, 0 to 255. */
export type RGB = readonly [number, number, number];

/** The near-black the figure is outlined in by default. */
export const INK: RGB = [24, 18, 26];

/** A colour from its hex code (`#rrggbb`); magenta if it is not one. */
export function hex(h: string): RGB {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h);
  return m ? [parseInt(m[1] as string, 16), parseInt(m[2] as string, 16), parseInt(m[3] as string, 16)] : [255, 0, 255];
}

/** RGBA pixels, row by row. */
export interface Raster {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** A box nothing is painted outside of, where one is known. */
  drawn?: Box;
}

/** A box of pixels, its last row and column included. Empty if it ends before it begins. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The effects layers of a frame, and the box that was painted on them (null: not known). */
interface Layers {
  fx: Float32Array;
  under: Float32Array;
  used: Box | null;
}

/** Effects layers are big and most of a frame is empty: one pair for each frame size, used over and over. */
const LAYERS = new Map<string, Layers>();

/** Clear effects layers for a new frame, which has them until the next frame of its size begins. */
function layersFor(w: number, h: number): Layers {
  const key = `${w}x${h}`;
  let l = LAYERS.get(key);
  if (!l) {
    l = { fx: new Float32Array(w * h * 4), under: new Float32Array(w * h * 4), used: null };
    LAYERS.set(key, l);
  } else if (l.used) {
    const { x0, y0, x1, y1 } = l.used;
    for (let y = y0; y <= y1 && x0 <= x1; y++) for (const layer of [l.fx, l.under]) layer.fill(0, (y * w + x0) * 4, (y * w + x1 + 1) * 4);
  } else {
    // The last frame was never finished.
    l.fx.fill(0);
    l.under.fill(0);
  }
  l.used = null;
  return l;
}

/**
 * The canvas one hero frame is painted on: its pixels, and soft effects layers over and under them.
 * Frames are big enough for the widest swing, so most of one is empty; it keeps the box of what has
 * been painted, and whatever goes over the whole picture need only go over that. Paint one at a
 * time: canvases of the same size share their effects layers.
 */
export class Canvas implements Raster {
  readonly data: Uint8ClampedArray;
  /** Soft effects drawn over the figure after it is outlined, and under it (on the ground). */
  readonly fx: Float32Array;
  readonly under: Float32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.data = new Uint8ClampedArray(w * h * 4);
    this.layers = layersFor(w, h);
    this.fx = this.layers.fx;
    this.under = this.layers.under;
    this.x0 = w;
    this.y0 = h;
  }

  private readonly layers: Layers;
  private x0: number;
  private y0: number;
  private x1 = -1;
  private y1 = -1;

  /** Notes that a pixel is painted: for whoever writes to the pixels or layers directly. */
  mark(x: number, y: number): void {
    if (x < this.x0) this.x0 = x;
    if (x > this.x1) this.x1 = x;
    if (y < this.y0) this.y0 = y;
    if (y > this.y1) this.y1 = y;
  }

  /** The box round everything painted so far. */
  painted(): Box {
    return { x0: this.x0, y0: this.y0, x1: this.x1, y1: this.y1 };
  }

  opaque(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h && (this.data[(y * this.w + x) * 4 + 3] as number) > 0;
  }

  setPx(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.mark(x, y);
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = 255;
  }

  /** Outlines the whole figure. */
  outline(c: RGB = INK): this {
    const { w, h, data } = this;
    // The clear pixels beside its own.
    const add: number[] = [];
    const { x0, y0, x1, y1 } = this.painted();
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (data[i * 4 + 3] === 0) continue;
        if (x > 0 && data[(i - 1) * 4 + 3] === 0) add.push(i - 1);
        if (x < w - 1 && data[(i + 1) * 4 + 3] === 0) add.push(i + 1);
        if (y > 0 && data[(i - w) * 4 + 3] === 0) add.push(i - w);
        if (y < h - 1 && data[(i + w) * 4 + 3] === 0) add.push(i + w);
      }
    }
    for (const i of add) this.setPx(i % w, Math.floor(i / w), c);
    return this;
  }

  /** Adds colour to an effects layer (blended over the figure at the end, or under it). */
  glow(x: number, y: number, c: RGB, a: number, under = false): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    this.mark(x, y);
    const layer = under ? this.under : this.fx;
    const i = (y * this.w + x) * 4;
    const prev = layer[i + 3] as number;
    const na = Math.min(1, prev + a * (1 - prev));
    // Newer colour lands on top of what was there.
    for (let k = 0; k < 3; k++) layer[i + k] = ((c[k] as number) * a + (layer[i + k] as number) * prev * (1 - a)) / (na || 1);
    layer[i + 3] = na;
  }

  /** Blends the ground effects under the figure and the effects layer over it. */
  flatten(): Raster {
    const { data: d, fx, under, w, h } = this;
    const drawn = this.painted();
    for (let y = drawn.y0; y <= drawn.y1; y++) {
      for (let i = (y * w + drawn.x0) * 4; i <= (y * w + drawn.x1) * 4; i += 4) {
        const ua = under[i + 3] as number;
        if (ua > 0 && d[i + 3] === 0) {
          for (let k = 0; k < 3; k++) d[i + k] = under[i + k] as number;
          d[i + 3] = ua * 255;
        }
        const a = fx[i + 3] as number;
        if (a <= 0) continue;
        const da = (d[i + 3] as number) / 255;
        const oa = a + da * (1 - a);
        for (let k = 0; k < 3; k++) d[i + k] = ((fx[i + k] as number) * a + (d[i + k] as number) * da * (1 - a)) / oa;
        d[i + 3] = oa * 255;
      }
    }
    this.layers.used = drawn;
    return { w, h, data: d, drawn };
  }
}

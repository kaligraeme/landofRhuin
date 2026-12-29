/**
 * The Spellblade's skills, in the chibi pose format (rig.ts, ChibiPose), with effects of their own
 * painted through `fx.extra`. Wind-up frames come first; with no server wind-up they take 0.06 s
 * each and the rest share the clip's seconds. A weapon skill's clip is named after its hotbar slot.
 *
 *   special  7  (1 wind-up) Runic Ward: the wand drawn in, then raised up ahead of her face, its
 *               tip drawing a circle of light in the air; a ring of her own gold runes spins up
 *               round her off the floor and closes over her as a dome of light
 *   q        8  (1 wind-up) Spellblade Rush: coiled low and wound right back, the sword drawn back,
 *               then a long, low dash with the point thrust level ahead, driving a slim spear of
 *               light three tiles before it with ribbons of violet and cyan wound round it; side on
 *               violet afterimages and speed lines trail her, toward and away from the viewer
 *               streaks burst out round her; a braced skid to a stop, thrown back with the sword
 *               trailing low, boots ploughing the floor, the spear flying on and dying
 *   e        8  (1 wind-up) Arc Lightning: the wand drawn back by her shoulder, then thrust ahead as
 *               lightning crackles from its crystal, the sword held back low
 *   r       10  (2 wind-up) Lifebinding Sigil: the sword driven point down into the floor before her,
 *               she bends over it, the wand held low pointing at the floor; a green-gold rosette
 *               of six petals blooms on the ground round her and petals of light spiral up from it
 *               as she breathes
 *   ult     14  (4 wind-up, stretched over the server's half second) Astral Cleave: the sword
 *               raised high on her right while the wand, raised ahead of her face, pours light over
 *               her head into it and a colossal astral blade, half as long again as she is tall,
 *               grows from its point; then a cleave over the top, clear of her face, both hands
 *               closing on the hilt as it comes down in a deep lunge, its great starlit arc
 *               filling the frame, the astral blade slammed along the floor and a rift of light
 *               running on from it the way she faces, crystal shards bursting up along it (level
 *               side on, straight down or up the screen toward or away from the viewer), where the
 *               server's long blade of force lands
 *   cast     8  (2 wind-up) role skills (Arcane Blink, Mana Font) and the Elixir: the wand twirled
 *               in a short arc of light, then flung up high ahead of her in a flourish, her back
 *               arched and the sword hand swept open behind her; a quick spell circle under her
 *               and sparkles spiralling up
 *
 * Each starts from the battle stance (`fromReady`) and the clips that give way to it end in it
 * (`settle`), so the sword and wand are where the loop holds them. Raised hands go out beside her
 * head, never across her face. A wand raised for a spell goes up and forward ahead of her face
 * (`handB` about `[11, -9, 8]`): side on, the main view, it then stands clear of her hair above
 * and ahead of her head, where held out to her left it would hide behind her hair.
 */
import { hex, type RGB, type Vec } from '../../paint.js';
import { afterimages, DUST, DUST_DARK, glowLine, lightning, puff, ward } from '../fx.js';
import { mixc } from '../raster.js';
import { add3, type ChibiPose, clamp, type FxContext, len3, lerp, type P2, pose, rad, sub3, type V3, weaponAxes } from '../rig.js';
import { both, deepen, DUSK, fromReady, READY, settle } from './moves-core.js';

const S = READY;

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

type Extra = (x: FxContext) => void;

/** A deep violet: the farther of the dash's afterimages. */
const GHOST_FAR: RGB = [74, 44, 140];

/** Fills a screen polygon (convex or not, even-odd) on an effects layer. */
function fill(c: FxContext['c'], q: readonly Vec[], col: RGB, a: number, under = false): void {
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const p of q) {
    y0 = Math.min(y0, p[1]);
    y1 = Math.max(y1, p[1]);
  }
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const xs: number[] = [];
    const yy = y + 0.5;
    for (let i = 0; i < q.length; i++) {
      const p = q[i] as Vec;
      const r = q[(i + 1) % q.length] as Vec;
      if ((p[1] <= yy && r[1] > yy) || (r[1] <= yy && p[1] > yy)) xs.push(p[0] + ((yy - p[1]) / (r[1] - p[1])) * (r[0] - p[0]));
    }
    xs.sort((m, n) => m - n);
    for (let j = 0; j + 1 < xs.length; j += 2) for (let x = Math.ceil((xs[j] as number) - 0.5); x <= Math.floor((xs[j + 1] as number) - 0.5); x++) c.glow(x, y, col, clamp(a, 0, 1), under);
  }
}

/** The ward's colours: pale gold runes and bands with a violet fringe. */
const WARD_AURA = { core: hex('#f4d888'), edge: hex('#b98cff'), hot: hex('#fffbea') };

/** Her own runes for the ward: abstract signs (a diamond, a ringed point, a triangle, an arrow, an hourglass, a star), none of them a letter. */
const SIGNS: readonly (readonly string[])[] = [
  ['..#..', '.#.#.', '#.#.#', '.#.#.', '..#..'],
  ['.###.', '#...#', '#.#.#', '#...#', '.###.'],
  ['..#..', '.#.#.', '.#.#.', '#...#', '#####'],
  ['..#..', '.###.', '#.#.#', '..#..', '..#..'],
  ['#####', '.#.#.', '..#..', '.#.#.', '#####'],
  ['..#..', '#.#.#', '.###.', '#.#.#', '..#..'],
];

/** The ward (fx.ts `ward`) in gold and violet rather than her aura's colours, with her own runes. */
const goldWard =
  (k: number, spin: number, dome = false): Extra =>
  (x) =>
    ward({ ...x, aura: WARD_AURA }, k, { radius: 29, height: 28, spin, runes: 8, dome, glyphs: SIGNS });

/** Healing light: a soft green-gold, warm at its heart. */
const LIFE = { core: hex('#bfe38a'), edge: hex('#f2d27c'), hot: hex('#fbfff0') };

/**
 * The Lifebinding Sigil on the floor round her, `k` from 0 (a spark) to 1 (in full bloom): a
 * double outer ring and, inside it, a rosette of six petals made of six overlapping circles (each
 * through the middle), turning slowly (`spin` degrees), with a small ring at its heart, all
 * green-gold. It lies on the floor, so it shows round her feet and not over her.
 */
const sigil =
  (k: number, spin = 0): Extra =>
  (x) => {
    const { c, rig } = x;
    if (k <= 0) return;
    const g: V3 = [rig.pelvis.o[0], 0, rig.pelvis.o[2]];
    const ease = k * k * (3 - 2 * k);
    const R = 10 + 30 * ease;
    const ring = (cx: number, cz: number, r: number, col: RGB, a: number, inside = Infinity): void => {
      const n = Math.ceil(r * 7);
      for (let i = 0; i < n; i++) {
        const th = (i / n) * Math.PI * 2;
        const px = cx + Math.cos(th) * r;
        const pz = cz + Math.sin(th) * r;
        if (Math.hypot(px - g[0], pz - g[2]) > inside) continue;
        const p = x.proj([px, 0, pz]);
        c.glow(p[0], p[1], col, a, true);
      }
    };
    ring(g[0], g[2], R, LIFE.core, k);
    ring(g[0], g[2], R + 1.2, LIFE.edge, 0.7 * k);
    ring(g[0], g[2], R * 0.86, LIFE.edge, 0.55 * k);
    // The rosette: six circles of half the rosette's radius, centred on a ring of that radius, so
    // each passes through the middle and their overlaps make six petals.
    const rr = R * 0.4;
    for (let i = 0; i < 6; i++) {
      const a0 = rad(spin + i * 60);
      ring(g[0] + Math.cos(a0) * rr, g[2] + Math.sin(a0) * rr, rr, i % 2 ? LIFE.core : LIFE.hot, 0.95 * k, R * 0.84);
    }
    ring(g[0], g[2], R * 0.12, LIFE.hot, k);
    // A faint wash of light inside it.
    const p0 = x.proj(g);
    for (let y = -Math.ceil(R * 0.42); y <= Math.ceil(R * 0.42); y++) for (let xx = -Math.ceil(R); xx <= Math.ceil(R); xx++) if ((xx / R) ** 2 + (y / (R * 0.4)) ** 2 < 0.92) c.glow(p0[0] + xx, p0[1] + y, LIFE.core, 0.12 * k, true);
  };

/** A petal of light, two pixels wide and three tall: a white heart in green-gold. */
const PETAL: [number, number, 'core' | 'edge' | 'hot'][] = [
  [0, -1, 'core'],
  [1, -1, 'edge'],
  [0, 0, 'hot'],
  [1, 0, 'core'],
  [0, 1, 'core'],
];

/**
 * Petals of healing light rising off the sigil, `t` how far they have risen (each takes its own
 * path and rate) and `k` their strength, spiralling slowly up round her as they climb; the ones
 * behind her pass behind her.
 */
const petals =
  (t: number, k: number): Extra =>
  (x) => {
    const { c, rig, hash } = x;
    if (k <= 0) return;
    for (let i = 0; i < 10; i++) {
      const rise = ((t * (0.7 + hash(i, 203) * 0.5) + hash(i, 204)) % 1) * 58;
      const th = hash(i, 201) * Math.PI * 2 + rise * 0.05;
      const r = 12 + hash(i, 202) * 13 - rise * 0.08;
      const p3: V3 = [rig.pelvis.o[0] + Math.cos(th) * r, 3 + rise, rig.pelvis.o[2] + Math.sin(th) * r];
      // Fading in off the floor and out near the top: shrinking to a single mote first.
      const life = Math.sin(Math.PI * Math.min(1, rise / 58)) * k;
      if (life < 0.15) continue;
      const under = x.behind(p3);
      const p = x.proj(p3);
      for (const [dx, dy, tone] of PETAL) {
        if (life < 0.45 && tone !== 'hot') continue;
        c.glow(p[0] + dx, p[1] + dy, LIFE[tone], 1, under);
      }
    }
  };

/** Sparkles spiralling up round her (the cast), `t` how far up they have climbed, `k` their strength. */
const sparkles =
  (t: number, k: number): Extra =>
  (x) => {
    const { c, rig, aura, hash } = x;
    for (let i = 0; i < 10; i++) {
      const th = hash(i, 301) * Math.PI * 2 + t * 4;
      const r = 14 + hash(i, 302) * 8;
      const h = (hash(i, 303) * 30 + t * 50) % 70;
      const p3: V3 = [rig.pelvis.o[0] + Math.cos(th) * r, 4 + h, rig.pelvis.o[2] + Math.sin(th) * r];
      const under = x.behind(p3);
      const p = x.proj(p3);
      const a = k * Math.sin(Math.PI * (h / 70));
      // A tiny four-point star.
      c.glow(p[0], p[1], aura.hot, a, under);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) c.glow(p[0] + dx, p[1] + dy, i % 3 ? aura.core : aura.edge, a * 0.7, under);
    }
  };

/** A blade of light on screen from `S` along `d`, `L` long and `W` broad to either side at its shoulders, tapering to a point; `k` its strength: a white-hot spine, the aura's violet body, a deeper violet edge and a pale cyan rim. */
function lightBlade(x: FxContext, S: Vec, d: Vec, L: number, W: number, k: number, under: boolean): void {
  const { c, aura } = x;
  const at = (t: number, w: number): Vec => [S[0] + d[0] * L * t - d[1] * w, S[1] + d[1] * L * t + d[0] * w];
  const pts = (s: number): Vec[] => {
    const w = W * s;
    return [at(0, w * 0.35), at(0.1, w), at(0.3, w * 0.86), at(0.72, w * 0.72), at(1, 0), at(0.72, -w * 0.72), at(0.3, -w * 0.86), at(0.1, -w), at(0, -w * 0.35)];
  };
  fill(c, pts(1.18), aura.edge, 0.5 * k, under);
  fill(c, pts(1), mixc(aura.core, DUSK, 0.6), 0.8 * k, under);
  fill(c, pts(0.72), aura.core, 0.9 * k, under);
  fill(c, pts(0.42), mixc(aura.core, aura.hot, 0.6), 0.95 * k, under);
  fill(c, pts(0.16), aura.hot, k, under);
  glowLine(c, at(0, 0), at(1, 0), aura.hot, k, under);
}

/**
 * How the cleave is seen, by view: `reach` how far the astral blade's point runs out from her
 * hand (as far as the frame has room for), and where its great arc begins and lands, in degrees on
 * screen (0 right, 90 up), going round clockwise side on and toward the viewer and the other way
 * away from him, as her swing does. Side on it lands on the floor far ahead of her, toward the
 * viewer below her feet, away from him down beyond her left.
 */
const CLEAVING = {
  side: { reach: 168, from: 196, to: -15 },
  front: { reach: 114, from: 178, to: -76 },
  back: { reach: 146, from: 4, to: 206 },
} as const;

/**
 * The astral blade: a colossal blade of violet light grown from the sword's point along its line,
 * `grown` of the way to its full length (its point then as far out as `CLEAVING` has it), `k` its
 * strength. It is drawn on screen along the sword's line, so it reads in every view.
 */
const astral =
  (grown: number, k: number): Extra =>
  (x) => {
    const { rig, tip } = x;
    if (k <= 0 || grown <= 0) return;
    const w = rig.weapon;
    // From two thirds of the way up the sword (clear of the hand and the face beside it raised).
    const G = x.proj(w.o);
    const A = x.proj(add3(w.o, w.u, 26));
    const B = x.proj(tip);
    const dl = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const d: Vec = [(B[0] - A[0]) / dl, (B[1] - A[1]) / dl];
    const from = Math.hypot(A[0] - G[0], A[1] - G[1]);
    const point = Math.hypot(B[0] - G[0], B[1] - G[1]);
    const L = lerp(point, CLEAVING[x.cam.view].reach, grown) - from;
    lightBlade(x, A, d, L, 5 + L * 0.055, k, x.behind(add3(tip, w.u, 30)));
  };

/**
 * The astral blade's great arc: a colossal crescent swept round her hand from where the raised
 * blade stood to where it is now (`landed`: all the way down, see `CLEAVING`), a white-hot cutting
 * edge, the aura's violet within, deepening toward its inner rim, a loose thread of light outside
 * it, tapering to a point at its tail and fading a little that way; `k` its strength. Drawn on
 * screen, so it opens out as broad in every view; it never crosses her face.
 */
const greatArc =
  (landed: boolean, k: number): Extra =>
  (x) => {
    const { c, rig, aura, cam } = x;
    const { reach, from, to } = CLEAVING[cam.view];
    const G = x.proj(rig.weapon.o);
    const B = x.proj(x.tip);
    const now = (Math.atan2(G[1] - B[1], B[0] - G[0]) * 180) / Math.PI;
    const end = landed ? to : now;
    const n = Math.max(6, Math.ceil(Math.abs(end - from) / 4));
    const under = cam.view === 'back';
    const F = x.proj(rig.head.o);
    const at = (t: number, r: number): Vec => {
      const a = rad(lerp(from, end, t));
      return [G[0] + Math.cos(a) * r, G[1] - Math.sin(a) * r];
    };
    const bands: [number, number, RGB, number][] = [
      [-0.08, -0.045, aura.hot, 0.8],
      [0, 0.12, aura.hot, 1],
      [0.12, 0.24, mixc(aura.hot, aura.core, 0.5), 1],
      [0.24, 0.5, aura.core, 0.95],
      [0.5, 0.76, mixc(aura.core, DUSK, 0.6), 0.85],
      [0.76, 1, DUSK, 0.62],
      [1.05, 1.09, aura.core, 0.7],
    ];
    // As it dies it thins to its cutting edge; a short sweep is a slim one.
    const belly = reach * Math.min(k < 0.7 ? 0.2 : 0.46, rad(Math.abs(end - from)) * 0.21);
    // Broad for most of its length, a point at its tail and another at its head.
    const wide = (t: number): number => belly * Math.pow(Math.sin(Math.PI * (0.01 + 0.97 * Math.pow(t, 1.35))), 0.75);
    const out = (t: number): number => reach * (0.9 + 0.1 * Math.sqrt(t));
    const clear = (p: Vec): boolean => under || Math.hypot((p[0] - F[0]) / 25, (p[1] - F[1]) / 26) > 1;
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const fade = 0.5 + 0.5 * Math.pow(t1, 0.7);
      for (const [f0, f1, col, a] of bands) {
        const q = [at(t0, out(t0) - f0 * wide(t0)), at(t1, out(t1) - f0 * wide(t1)), at(t1, out(t1) - f1 * wide(t1)), at(t0, out(t0) - f1 * wide(t0))];
        if (q.every(clear)) fill(c, q, col, a * k * fade, under);
      }
    }
    // Motes of starlight shed along it.
    for (let i = 0; i < 16; i++) {
      const t = 0.12 + 0.86 * x.hash(i, 431);
      const p = at(t, out(t) - wide(t) * (0.25 + 1.1 * x.hash(i, 432)));
      if (!clear(p)) continue;
      c.glow(p[0], p[1], aura.hot, k, under);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) c.glow(p[0] + dx, p[1] + dy, aura.edge, 0.7 * k, under);
      if (i % 3 === 0) for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) c.glow(p[0] + dx, p[1] + dy, aura.core, 0.6 * k, under);
    }
  };

/**
 * Which way her blow runs on screen, along the floor: the way she faces, made level side on and
 * straight down or up the screen toward or away from the viewer, so the slammed blade and the rift
 * show where the server's long blade of force lands. Also how long a stretch of floor looks on
 * screen that way (foreshortened toward and away from the viewer, but never to a stub).
 */
function facing(x: FxContext): { d: Vec; k: number } {
  const fv = x.cam.vec([1, 0, 0]);
  if (Math.abs(fv[0]) > 0.4) return { d: [Math.sign(fv[0]), 0], k: 1 };
  // Away from the viewer it runs up behind her and on past her head, drawn longer so that most
  // of it shows beyond her.
  return fv[1] >= 0 ? { d: [0, 1], k: 0.36 } : { d: [0, -1], k: 0.86 };
}

/** Where the sword's point meets the floor (or the floor under it), on screen. */
const pointOnFloor = (x: FxContext): Vec => x.proj([x.tip[0], 0, x.tip[2]]);

/**
 * The astral blade slammed down along the floor ahead of her: the same colossal blade of light
 * from where the sword's point meets the floor, `len` pixels along the way she faces (see
 * `facing`), `k` its strength. Away from the viewer it lies beyond her, so it passes behind her
 * and shows running on up the screen past her head.
 */
const slam =
  (len: number, k: number): Extra =>
  (x) => {
    if (k <= 0 || len <= 0) return;
    const { d, k: fk } = facing(x);
    const S = pointOnFloor(x);
    lightBlade(x, [S[0] - d[0] * 8 * fk, S[1] - d[1] * 8 * fk], d, (len + 8) * fk, d[1] === 0 ? 4 + len * 0.05 : 5 + len * 0.07, k, x.cam.view === 'back');
  };

/**
 * A rift of light torn on along the floor from the sword's point, the way she faces (see
 * `facing`): `k` how far it has run (0 to 1), `a` its strength and `tall` how high its shards stand
 * (0 to 1). A jagged crack of white-hot light with a violet glow spilling either side, widest
 * near her, and crystal shards bursting up along both its banks, leaning out and on, tallest toward
 * its running end; toward the viewer they are shorter, so they stay clear of her, and away from him
 * it all passes behind her.
 */
const rift =
  (k: number, a: number, tall: number): Extra =>
  (x) => {
    const { c, aura, hash } = x;
    const { d, k: fk } = facing(x);
    const level = d[1] === 0;
    const S = pointOnFloor(x);
    const len = (60 + 130 * k) * fk;
    const under = x.cam.view === 'back';
    const on = (t: number, off: number): Vec => [S[0] + d[0] * len * t - d[1] * off, S[1] + d[1] * len * t + d[0] * off];
    const jag = (s: number): number => (hash(s, 401) - 0.5) * (level ? 5 : 8);
    // The crack, one stretch at a time: its glow, then its core.
    const steps = 22;
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const w0 = Math.pow(1 - t0, 0.6);
      const w1 = Math.pow(1 - t1, 0.6);
      const band = (m: number): Vec[] => [on(t0, jag(s) - m * w0), on(t1, jag(s + 1) - m * w1), on(t1, jag(s + 1) + m * w1), on(t0, jag(s) + m * w0)];
      const f = a * (1 - t0 * 0.4);
      const m = level ? 1 : 1.9;
      fill(c, band(6 * m), DUSK, 0.5 * f, under);
      fill(c, band(3.6 * m), aura.core, 0.85 * f, under);
      fill(c, band(1.6 * m), aura.hot, f, under);
      glowLine(c, on(t0, jag(s)), on(t1, jag(s + 1)), aura.hot, f, under);
    }
    // The shards, the far bank's first, each a slim solid spike lit on one side.
    if (tall <= 0) return;
    const N = level ? 15 : 10;
    for (const bank of [-1, 1]) {
      for (let i = 0; i < N; i++) {
        if ((i % 2 ? 1 : -1) !== bank) continue;
        const t = (i + 0.5 + (hash(i, 411) - 0.5) * 0.7) / N;
        const h = tall * (level ? 46 : 32) * (0.35 + 0.65 * hash(i, 412)) * (0.45 + 0.55 * t);
        if (h < 3) continue;
        const foot = on(t, bank * (level ? 3 : 4 + 4 * hash(i, 414)));
        const lean = level ? d[0] * (0.2 + 0.3 * hash(i, 413)) : -d[1] * bank * (0.22 + 0.3 * hash(i, 413));
        const wide = (level ? 2 : 2.5) + h * 0.1;
        for (let r = 0; r <= Math.round(h); r++) {
          const v = r / h;
          const mid = foot[0] + lean * r;
          const w = Math.max(0.5, wide * (1 - v));
          for (let px = Math.ceil(mid - w - 0.5); px + 0.5 <= mid + w; px++) {
            const f = (px + 0.5 - mid) / w;
            c.glow(px, Math.round(foot[1]) - r, f < -0.25 ? aura.hot : f < 0.35 ? aura.core : DUSK, Math.min(1, a * 1.1), under);
          }
        }
      }
    }
  };

/**
 * Light poured from the wand's crystal into the sword's point: a thin crackling arc between them
 * over her head (`seed` reshapes it), both raised high either side of her so it never crosses her face.
 */
const pour =
  (seed: number, a = 0.7): Extra =>
  (x) =>
    lightning(x, x.tipB, x.tip, { seed, forks: 1, alpha: a, jag: 0.25 });

/** A skid (strength k): furrows ploughed behind her boots, and a bank of dust and grit thrown up ahead of them. */
const skid =
  (k: number): Extra =>
  (x) => {
    const { rig, hash } = x;
    for (const [leg, s] of [[rig.legR, 1], [rig.legL, 2]] as const) {
      if (leg.end[1] > rig.build.ankle + 3) continue;
      const g: V3 = [leg.end[0], 0, leg.end[2]];
      const a = x.proj([g[0] - 3, 0, g[2]]);
      const b = x.proj([g[0] - 3 - 18 * k, 0, g[2]]);
      glowLine(x.c, a, b, [70, 60, 66], 0.8 * k, true);
      glowLine(x.c, [a[0], a[1] + 1], [b[0], b[1] + 1], DUST_DARK, 0.5 * k, true);
      for (let i = 0; i < 3; i++) {
        const p = x.proj([g[0] + 5 + i * 3.5, 0, g[2] + (hash(i, s + 84) - 0.5) * 4]);
        const r = (3 - i * 0.6) * (0.6 + 0.5 * k);
        puff(x.c, p[0], p[1] - r * 0.7 - i, r, i % 2 ? DUST_DARK : DUST, 0.55 * k);
      }
      for (let i = 0; i < 6; i++) {
        const p = x.proj([g[0] + 4 + hash(i, s + 80) * 12 * k, hash(i, s + 81) * 9 * k, g[2] + (hash(i, s + 82) - 0.5) * 6]);
        x.c.glow(p[0], p[1], i % 2 ? DUST : DUST_DARK, 0.9 * k);
      }
    }
  };

// ── Runic Ward ───────────────────────────────────────────────────────────────────────────────

/**
 * The wand raised up and forward, ahead of her face (side on it stands clear of her hair above
 * and in front of her head; toward the viewer it rises beside her head on her left), the sword
 * lowered point down and forward at her right, her chin up to watch the crystal.
 */
const WARD_UP: ChibiPose = pose(S, { x: 0, y: 3, lean: -4, twist: 4, head: -9, look: -4, footF: [8, 0, 5.2], footB: [-7, 0, 4.6], handF: [5, 13, 9], weapon: 150, roll: 10, yaw: 10, handB: [10, -10, 13], weaponB: 22, rollB: 36, yawB: 0, face: 'stern', wind: 0.25, lift: 0.15 });

/** The wand's angles round the circle its tip draws (its middle and how far out), as `weaponB` and `rollB`. */
const CIRCLE = { w: 16, r: 36, a: 26 };
/** The wand's angles `t` turns round that circle (0 at its top-forward point). */
const onCircle = (t: number): Partial<ChibiPose> => ({ weaponB: CIRCLE.w + Math.cos(t * Math.PI * 2) * CIRCLE.a, rollB: CIRCLE.r + Math.sin(t * Math.PI * 2) * CIRCLE.a });

/**
 * The circle of light the wand's tip draws in the air ahead of her, from where it began (`t0`
 * turns round) to where the tip is now (`t1`): a line three pixels wide, white-hot at its head by
 * the crystal and violet behind, fading toward its tail, drawn about her hand where it is now.
 */
const circleTrail =
  (t0: number, t1: number, a = 1): Extra =>
  (x) => {
    const { c, rig, aura } = x;
    const reach = len3(sub3(x.tipB, rig.offhand.o));
    const at = (t: number): Vec => {
      const ang = onCircle(t);
      return x.proj(add3(rig.offhand.o, weaponAxes(ang.weaponB as number, -(ang.rollB as number), 0).u, reach));
    };
    const n = Math.max(2, Math.ceil(Math.abs(t1 - t0) * 40));
    for (let i = 0; i < n; i++) {
      const k = (i + 1) / n;
      const p = at(lerp(t0, t1, i / n));
      const q = at(lerp(t0, t1, k));
      const fade = a * (0.35 + 0.65 * k);
      glowLine(c, [p[0], p[1] - 1], [q[0], q[1] - 1], aura.core, fade * 0.9);
      glowLine(c, [p[0], p[1] + 1], [q[0], q[1] + 1], aura.core, fade * 0.9);
      glowLine(c, p, q, k > 0.7 ? aura.hot : mixc(aura.hot, aura.core, 0.4), fade);
    }
  };

/**
 * A star of light on the wand's crystal, `k` its size (1: rays four pixels long): a white-hot
 * heart with a violet halo, so the raised crystal reads at a glance.
 */
const beacon =
  (k: number): Extra =>
  (x) => {
    const { c, aura } = x;
    const [px, py] = x.proj(x.tipB);
    const r = Math.max(1, Math.round(4 * k));
    for (let i = -r; i <= r; i++) {
      const f = 1 - Math.abs(i) / (r + 1);
      c.glow(px + i, py, i === 0 ? aura.hot : mixc(aura.hot, aura.core, 1 - f), Math.min(1, 0.4 + f));
      c.glow(px, py + i, i === 0 ? aura.hot : mixc(aura.hot, aura.core, 1 - f), Math.min(1, 0.4 + f));
    }
    for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) c.glow(px + i, py + j, aura.core, 0.75);
  };

const runicWard: ChibiPose[] = [
  // Wind-up: the wand drawn in to her chest, its crystal gathering light, the sword lowering.
  fromReady(pose(S, { y: 5, lean: 6, twist: 4, head: 3, look: 0, handF: [6, 13, 9], weapon: 120, roll: 14, yaw: 0, handB: [6, 5, 3], weaponB: 10, rollB: 0, yawB: 0, face: 'closed', fx: { runeB: 0.8, aura: 0.2 } }), 0.6),
  // The wand thrown up ahead of her: a flash at its crystal, the runes rising off the floor.
  pose(WARD_UP, { phase: 0.1, ...onCircle(0), fx: { runeB: 1, impactB: 0.7, aura: 0.4, extra: goldWard(0.25, 0) } }),
  // Its tip draws a circle of light in the air as the ring rises and spins up round her.
  pose(WARD_UP, { y: 2.5, head: -10, lift: 0.2, phase: 0.25, ...onCircle(0.35), fx: { runeB: 1, aura: 0.5, extra: both(goldWard(0.6, 30), circleTrail(0, 0.35), beacon(0.7)) } }),
  pose(WARD_UP, { y: 2.5, head: -10, lift: 0.22, phase: 0.4, ...onCircle(0.7), fx: { runeB: 1, aura: 0.45, extra: both(goldWard(0.9, 62), circleTrail(0, 0.7), beacon(0.8)) } }),
  // The circle closed: the ring closes over her as a dome of light, the barrier.
  pose(WARD_UP, { y: 3, head: -8, lift: 0.2, phase: 0.55, ...onCircle(1), fx: { runeB: 0.8, aura: 0.3, extra: both(goldWard(0.7, 90), goldWard(1, 10, true), circleTrail(0, 1, 0.8), beacon(1)) } }),
  // Back into her guard, the dome fading round her.
  settle(pose(WARD_UP, { handB: [8, 4, 9], weaponB: 70, rollB: 0, handF: [8, 11, 9], weapon: 70 }), 0.5, { lift: 0.3, phase: 0.7, face: 'stern', fx: { runeB: 0.5, extra: goldWard(0.55, 20, true) } }),
  settle(S, 0.9, { phase: 0.85, fx: { runeB: 0.35, extra: goldWard(0.2, 30, true) } }),
];

// ── Spellblade Rush ──────────────────────────────────────────────────────────────────────────

/**
 * The rush of the dash (strength k). Side on, violet afterimages of her trail far behind (copies of
 * her silhouette, under the figure); toward or away from the viewer, where copies would only stack
 * up over her head, long streaks burst out all round her instead.
 */
const dash =
  (k: number): Extra =>
  (x) => {
    const { c, cam, rig, aura, hash } = x;
    const fv = cam.vec([1, 0, 0]);
    if (Math.abs(fv[0]) > 0.4) {
      const dir = fv[0] >= 0 ? 1 : -1;
      const ghosts: [number, RGB, number][] = [
        [54, GHOST_FAR, 0.28],
        [36, GHOST_FAR, 0.45],
        [18, aura.core, 0.55],
      ];
      afterimages(
        c,
        ghosts.map(([off, colour, a]) => ({ dx: -dir * Math.round(off * k), dy: 0, colour, alpha: a * k })),
      );
      return;
    }
    const C = x.proj(add3(rig.pelvis.o, [0, 16, 0]));
    for (let i = 0; i < 18; i++) {
      const th = (i / 18) * Math.PI * 2 + hash(i, 71) * 0.3;
      const r0 = 30 + hash(i, 72) * 9;
      const r1 = r0 + (14 + hash(i, 73) * 20) * k;
      const a: Vec = [C[0] + Math.cos(th) * r0, C[1] + Math.sin(th) * r0 * 1.2];
      const b: Vec = [C[0] + Math.cos(th) * r1, C[1] + Math.sin(th) * r1 * 1.2];
      glowLine(c, a, b, i % 2 ? aura.core : aura.hot, 0.85 * k, true);
      glowLine(c, [a[0] + 1, a[1]], [b[0] + 1, b[1]], aura.edge, 0.4 * k, true);
    }
  };

/**
 * Two ribbons of light wound round the thrust (strength k, turned `spin` of the way round),
 * `len` pixels along it from her hand: narrow at the hilt, flaring past the point and drawn in
 * again to nothing at its end, one the aura's violet and one its pale cyan, the half of each turn
 * beyond the blade passing under it.
 */
const ribbons =
  (k: number, len: number, spin: number): Extra =>
  (x) => {
    const { c, aura, rig } = x;
    const w = rig.weapon;
    const A = x.proj(w.o);
    const B = x.proj(x.tip);
    // As the spear of light does, they show shorter where she thrusts toward or away from the viewer,
    // and turn down the screen or up it with it.
    const seen = Math.hypot(...x.cam.vec(w.u));
    const L = len * clamp(seen, 0.6, 1);
    const own = Math.min(1, seen / 0.6);
    const dl = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
    const dx = ((B[0] - A[0]) / dl) * own;
    const dy = ((B[1] - A[1]) / dl) * own + (x.cam.view === 'back' ? -1 : 1) * (1 - own);
    const l = Math.hypot(dx, dy) || 1;
    const d: Vec = [dx / l, dy / l];
    for (const [strand, col] of [[0, aura.edge], [1, aura.core]] as const) {
      let prev: Vec | null = null;
      for (let i = 0; i <= 60; i++) {
        const t = i / 60;
        const th = (t * 2.1 + spin + strand / 2) * Math.PI * 2;
        const R = 15 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 1.1);
        const along = 8 + L * t + Math.cos(th) * R * 0.3;
        const p: Vec = [A[0] + d[0] * along - d[1] * Math.sin(th) * R, A[1] + d[1] * along + d[0] * Math.sin(th) * R];
        const near = Math.cos(th) >= 0;
        if (prev) {
          const a = k * Math.sin(Math.PI * t) * (near ? 1 : 0.45);
          glowLine(c, prev, p, near ? mixc(col, aura.hot, 0.5) : col, a, !near);
          glowLine(c, [prev[0], prev[1] + 1], [p[0], p[1] + 1], col, a * 0.8, !near);
        }
        prev = p;
      }
    }
  };

/**
 * The dash: low and long, the point thrust ahead in her right hand, a touch above level so that side
 * on, where the camera looks down on her, it and the spear of light run level on screen as the floor's
 * own lance does; angled a little out to her right so that toward and away from the viewer it shows
 * beside her rather than pointing straight at him; the wand flung back behind her.
 */
const DASH: ChibiPose = pose(S, { x: 13, y: 7, lean: 40, twist: -26, head: -24, look: 4, handF: [19, 8, 7], weapon: 80, roll: -14, yaw: 5, big: 1.28, handB: [-11, 9, 12], weaponB: 235, rollB: 14, yawB: 0, face: 'shout', wind: 1.4, lift: 0.1 });

/** A frame of the dash: a slim spear of light driven `len` pixels out from the point (`k` 0 as it bursts out, 1 gone), ribbons wound round it, the wake behind her. */
const thrust = (over: Partial<ChibiPose>, k: number, len: number, spin: number, wake: number): ChibiPose =>
  pose(DASH, { ...over, fx: { rune: 1.2, aura: 0.9, speed: 1, ...over.fx, pierce: { k, len, width: 40 }, extra: both(deepen, dash(wake), ribbons(1 - k * 0.7, 54 + len * 0.7, spin)) } });

const rush: ChibiPose[] = [
  // Coiled low, wound right back, the sword drawn back past her hip, point forward, the wand forward to balance.
  fromReady(pose(S, { x: -9, y: 13, lean: 26, twist: 40, head: -6, look: -22, footF: [8, 0, 5], footB: [-17, 0, 4.6], handF: [-12, 14, 10], weapon: 96, roll: -8, yaw: 8, big: 1.12, handB: [12, 8, 6], weaponB: 76, rollB: 0, yawB: 20, face: 'grit', wind: 0.25, lift: 0.2, fx: { rune: 1, aura: 0.7, dust: 0.6 } }), 0.8),
  // Launch: the back leg drives off, the point shoots forward and the spear of light bursts from it.
  thrust({ x: 8, y: 7, footF: [19, -6, 4.8], footB: [-19, 0, 4.6], phase: 0.1, fx: { dust: 1.2, impact: 0.9 } }, 0.05, 90, 0, 0.7),
  // The dash: long, light strides, barely touching the floor.
  thrust({ y: 3, footF: [24, -5, 4.8], footB: [-17, -10, 4.6], phase: 0.3 }, 0.1, 122, 0.3, 1),
  thrust({ y: 7, footF: [8, 0, 4.8], footB: [10, -12, 4.6], phase: 0.5, fx: { dust: 0.8 } }, 0.15, 134, 0.6, 1),
  thrust({ y: 3, footF: [-16, -10, 4.8], footB: [24, -5, 4.6], phase: 0.7 }, 0.3, 134, 0.9, 0.9),
  // The skid: thrown back, the lead leg braced out well ahead with its heel dug in, both knees
  // bent, the coat flung forward, the sword trailing low behind her on her right; the spear of
  // light goes on without her and dies.
  pose(S, { x: 9, y: 12, lean: -16, twist: 14, head: 0, look: -8, footF: [29, 0, 5.6], footB: [-1, 0, 4.8], handF: [-5, 12, 13], weapon: -146, roll: -36, yaw: -36, big: 1.12, handB: [10, 7, 7], weaponB: 120, rollB: 0, yawB: 40, face: 'grit', wind: -0.7, lift: 0.5, sway: 0.5, phase: 0.85, fx: { rune: 0.7, aura: 0.5, dust: 1.2, speed: 0.4, pierce: { k: 0.62, len: 100, width: 40, rings: 1, from: [44, 34, 4], dir: [1, 0.12, 0.1] }, extra: both(deepen, skid(1.2), dash(0.35)) } }),
  pose(S, { x: 8, y: 8, lean: 2, twist: 4, head: 1, footF: [20, 0, 5], footB: [-5, 0, 4.6], handF: [6, 12, 10], weapon: 100, roll: 10, yaw: 10, handB: [6, 10, 7], weaponB: 105, rollB: -10, yawB: 45, face: 'stern', wind: 0.15, lift: 0.3, phase: 1, fx: { rune: 0.3, dust: 0.5, extra: skid(0.5) } }),
  settle(pose(S, { x: 3, y: 5, lean: 10 }), 0.8, { phase: 1.1 }),
];

// ── Arc Lightning ────────────────────────────────────────────────────────────────────────────

/** The wand thrust out ahead at shoulder height, a little out to her left; the sword held back low. */
const BOLT: ChibiPose = pose(S, { x: 3, y: 6, lean: 12, twist: 24, head: 0, look: -8, footF: [12, 0, 5], footB: [-10, 0, 4.6], handF: [-5, 14, 10], weapon: -128, roll: 8, yaw: -20, handB: [15, 3, 4], weaponB: 86, rollB: 0, yawB: 10, face: 'shout', wind: 0.55 });

const arc: ChibiPose[] = [
  // Wind-up: the wand drawn back by her left shoulder, crackling, the sword swung back.
  fromReady(pose(S, { x: -2, y: 5, lean: 2, twist: -14, head: 2, look: 2, footF: [10, 0, 5], footB: [-10, 0, 4.6], handF: [2, 13, 10], weapon: 160, roll: 10, yaw: -10, handB: [-3, 2, 11], weaponB: 20, rollB: 30, yawB: 0, face: 'grit', wind: 0.3, fx: { runeB: 1, aura: 0.3, lightning: { from: 'off', dir: [0, 1, -0.4], len: 8, seed: 1, forks: 1, alpha: 0.6 } } }), 0.6),
  // Thrust: the bolt leaves the crystal.
  pose(BOLT, { phase: 0.1, fx: { runeB: 1, impactB: 0.6, aura: 0.4, lightning: { seed: 2, len: 64 } } }),
  pose(BOLT, { x: 4, lean: 13, phase: 0.25, fx: { runeB: 1, aura: 0.4, lightning: { seed: 3, len: 72 } } }),
  pose(BOLT, { x: 4, lean: 13, phase: 0.4, wind: 0.5, fx: { runeB: 1, aura: 0.3, lightning: { seed: 4, len: 72, alpha: 0.85 } } }),
  pose(BOLT, { x: 3, lean: 12, phase: 0.55, wind: 0.45, face: 'grit', fx: { runeB: 0.8, lightning: { seed: 5, len: 60, forks: 2, alpha: 0.55 } } }),
  // The last crackle off the crystal as she draws back.
  pose(BOLT, { x: 2, lean: 10, twist: 16, handB: [12, 5, 5], weaponB: 80, phase: 0.7, wind: 0.35, face: 'stern', fx: { runeB: 0.5, lightning: { seed: 6, len: 16, forks: 1, alpha: 0.4 } } }),
  settle(pose(BOLT, { handB: [10, 8, 7], weaponB: 95, handF: [4, 12, 10], weapon: 120 }), 0.55, { phase: 0.85, face: 'stern', fx: { runeB: 0.35 } }),
  settle(BOLT, 0.9, { phase: 1, fx: { runeB: 0.3 } }),
];

// ── Lifebinding Sigil ────────────────────────────────────────────────────────────────────────

/** Feet planted wide for the sigil. */
const PLANT = { footF: [10, 0, 6] as P2, footB: [-9, 0, 5.6] as P2 };

/**
 * Bent over the sword she has driven point down into the floor before her (its lower blade sunk
 * in), her hand on its grip; the wand held low out to her left pointing at the floor, its crystal
 * pouring light into the sigil.
 */
const BLOOM: ChibiPose = pose(S, { x: 1, y: 7, lean: 24, twist: 4, head: 8, look: -2, ...PLANT, handF: [10, 12, 6], weapon: 182, roll: 0, yaw: 0, handB: [5, 15, 12], weaponB: 150, rollB: 24, yawB: 0, face: 'closed', wind: 0.15, lift: 0.2 });

/** The sigil in bloom, `k` how far, `t` how far the petals have risen; she breathes (`b` 0 to 1) and the light lifts her hair. */
const bloom = (k: number, t: number, b: number, phase: number): ChibiPose =>
  pose(BLOOM, { y: 7 - b * 0.8, lean: 24 - b * 3, head: 8 - b * 3, handB: [5, 15 - b, 12], phase, lift: 0.1 + k * 0.06 + b * 0.08, face: b > 0.6 ? 'stern' : 'closed', fx: { runeB: 1, rune: 0.6, extra: both(sigil(k, t * 40), petals(t, k), beacon(0.5 + b * 0.3)) } });

const lifebinding: ChibiPose[] = [
  // Wind-up: the sword turned point down and drawn up high before her, the wand lowered, a green glow gathering.
  fromReady(pose(S, { y: 4, lean: 4, twist: 4, head: 0, ...PLANT, handF: [8, 2, 6], weapon: 182, roll: 0, yaw: 0, handB: [4, 12, 11], weaponB: 140, rollB: 20, yawB: 0, face: 'grit', fx: { runeB: 0.6, rune: 0.5 } }), 0.6),
  // Driven down into the floor: the sigil sparks from the point.
  pose(BLOOM, { y: 8, lean: 27, head: 10, face: 'grit', fx: { runeB: 0.9, rune: 0.9, impact: 0.7, impactAt: [19, 1, 6], dust: 0.6, extra: both(sigil(0.15), beacon(0.4)) } }),
  // The sigil blooms out round her and petals of light rise from it.
  pose(BLOOM, { phase: 0.1, fx: { runeB: 1, rune: 0.8, extra: both(sigil(0.35), petals(0, 0.5), beacon(0.6)) } }),
  bloom(0.6, 0.1, 0.3, 0.2),
  bloom(0.85, 0.2, 0.7, 0.3),
  bloom(1, 0.3, 1, 0.4),
  bloom(1, 0.4, 0.7, 0.5),
  bloom(0.95, 0.5, 0.3, 0.6),
  // The light settles; she draws the sword out and comes back up into her guard.
  settle(pose(BLOOM, { y: 6, lean: 14, head: 4, handB: [6, 9, 9], weaponB: 110, handF: [9, 10, 8], weapon: 120 }), 0.45, { phase: 0.75, face: 'stern', fx: { runeB: 0.5, extra: both(sigil(0.6, 25), petals(0.6, 0.5)) } }),
  settle(S, 0.9, { phase: 0.9, fx: { runeB: 0.3, extra: sigil(0.25, 28) } }),
];

// ── Astral Cleave ────────────────────────────────────────────────────────────────────────────

/**
 * The sword raised high out to her right, tip up and back, her hand beside and behind her head so
 * that side on her arm passes over her hair rather than her cheek, her back arched and her weight
 * thrown well back; the wand raised up ahead of her face on her left (clear of her hair side on),
 * pouring light from its crystal over her head into the sword's point.
 */
const RAISE: ChibiPose = pose(S, { x: -4, y: 4, lean: -12, twist: 0, head: -4, look: 6, footF: [12, 0, 5.4], footB: [-12, 0, 5], handF: [-11, -9, 12], weapon: -26, roll: 24, yaw: -8, big: 1.15, handB: [10, -11, 15], weaponB: 4, rollB: 38, yawB: 0, face: 'grit', wind: 0.35, lift: 0.25 });

/**
 * The cleave lands: down in a long, deep lunge, both hands on the hilt, low and forward, the
 * sword's point driven to the floor ahead of her along the way she faces, the astral blade slammed
 * down along the floor beyond it.
 */
const CLEAVE: ChibiPose = pose(S, { x: 14, y: 14, lean: 34, twist: 8, head: -6, look: -4, footF: [26, 0, 5.8], footB: [-17, 0, 5], handF: [19, 12, 3], handB: undefined, grip: 0, weapon: 122, roll: 0, yaw: 4, big: 1.35, weaponB: 200, rollB: 20, yawB: 0, face: 'shout', wind: 1.2, lift: -0.1 });

const astralCleave: ChibiPose[] = [
  // Wind-up over the server's half second: the sword swept up high on her right...
  fromReady(pose(RAISE, { y: 7, lean: 2, handF: [2, 2, 13], weapon: 20, big: 1.05, handB: [4, 2, 12], weaponB: 20, rollB: 0, face: 'grit', fx: { rune: 0.8, runeB: 0.8, aura: 0.3 } }), 0.6),
  // ...the wand pours light into it and the astral blade grows from its point to its colossal length...
  pose(RAISE, { phase: 0.1, fx: { rune: 1, runeB: 1, aura: 0.6, dust: 0.3, extra: both(pour(1, 0.9), astral(0.3, 0.8), beacon(0.7)) } }),
  pose(RAISE, { y: 5.5, lean: -16, weapon: -32, head: -4, big: 1.22, phase: 0.2, lift: 0.35, fx: { rune: 1.2, runeB: 1.2, aura: 0.8, dust: 0.5, extra: both(pour(2, 0.9), astral(0.66, 0.9), beacon(0.9)) } }),
  pose(RAISE, { x: -6, y: 7, lean: -20, twist: 6, head: -4, handF: [-11, -10, 12.5], weapon: -40, big: 1.3, weaponB: 0, phase: 0.3, lift: 0.45, face: 'shout', fx: { rune: 1.4, runeB: 1.2, aura: 1, dust: 0.8, extra: both(pour(3, 0.7), astral(1, 1), beacon(1)) } }),
  // The cleave: over the top, the sword held up beside her head so that neither the blade nor its
  // light lies over her face, the wand hand coming down to meet it on the hilt...
  pose(CLEAVE, { x: 6, y: 5, lean: 14, twist: 0, head: 0, footF: [24, -6, 5.4], footB: [-14, 0, 5], handF: [-3, -14, 13], handB: [11, 4, 9], weapon: 44, roll: 6, yaw: 0, weaponB: 60, rollB: 20, wind: 0.9, phase: 0.4, fx: { rune: 1.4, aura: 1, extra: both(greatArc(false, 1), astral(1, 1)) } }),
  // ...and slammed along the floor ahead: the floor bursts open along it and the rift runs on.
  pose(CLEAVE, { phase: 0.5, fx: { rune: 1.4, aura: 0.9, impact: 2, dust: 1.4, extra: both(greatArc(true, 0.95), slam(124, 1), rift(0.3, 1, 0.55)) } }),
  pose(CLEAVE, { y: 14.5, lean: 35, big: 1.3, phase: 0.6, wind: 1.1, lift: 0.2, face: 'grit', fx: { rune: 1.2, aura: 0.7, dust: 1, shock: 0.3, extra: both(greatArc(true, 0.5), rift(0.75, 1, 1), slam(122, 0.7)) } }),
  pose(CLEAVE, { y: 14, lean: 34, big: 1.22, phase: 0.7, wind: 0.8, lift: 0.35, face: 'grit', fx: { rune: 1, aura: 0.5, dust: 0.6, shock: 0.65, extra: both(rift(1, 0.95, 0.85), slam(108, 0.35)) } }),
  pose(CLEAVE, { y: 13, lean: 32, big: 1.15, phase: 0.8, wind: 0.55, lift: 0.35, fx: { rune: 0.8, aura: 0.3, dust: 0.3, extra: rift(1, 0.75, 0.6) } }),
  pose(CLEAVE, { y: 12, lean: 29, big: 1.1, phase: 0.9, wind: 0.35, lift: 0.25, face: 'stern', fx: { rune: 0.6, extra: rift(1, 0.5, 0.35) } }),
  // Rising out of it, the wand hand letting go of the hilt.
  pose(CLEAVE, { x: 9, y: 9, lean: 23, head: 1, footF: [20, 0, 5.6], footB: [-13, 0, 5], handF: [14, 12, 5], handB: [6, 11, 8], weaponB: 120, rollB: 0, weapon: 96, big: 1.05, phase: 1, wind: 0.25, lift: 0.25, face: 'stern', fx: { rune: 0.5, extra: rift(1, 0.25, 0.12) } }),
  settle(pose(CLEAVE, { x: 5, y: 7, lean: 15, footF: [15, 0, 5.4], footB: [-11, 0, 5], handF: [11, 11, 7], handB: [6, 10, 8], weaponB: 105, weapon: 80, roll: 20, big: 1 }), 0.4, { big: 1, phase: 1.1, face: 'stern', fx: { rune: 0.4 } }),
  settle(pose(CLEAVE, { x: 2, y: 5, lean: 12, footF: [12, 0, 5], footB: [-10, 0, 4.6], handF: [10, 11, 8], handB: [6, 10, 8], weaponB: 100, weapon: 60, roll: 30, big: 1 }), 0.7, { big: 1, phase: 1.2, fx: { rune: 0.3 } }),
  settle(S, 0.95, { phase: 1.3 }),
];

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The wand's twirl: a short arc of light round her hand traced by its crystal from angle `from` to
 * the pose's own (`weaponB`, in the pose's `rollB` and `yawB`), opaque and two pixels wide, pale
 * violet at its tail turning white at its head, with a sparkle or two along it.
 */
const twirlArc =
  (from: number): Extra =>
  (x) => {
    const { c, rig, aura } = x;
    const p = rig.pose;
    const to = p.weaponB ?? 160;
    const reach = len3(sub3(x.tipB, rig.offhand.o));
    const at = (deg: number): Vec => x.proj(add3(rig.offhand.o, weaponAxes(deg, -(p.rollB ?? 0), -(p.yawB ?? 0)).u, reach));
    const n = Math.max(3, Math.ceil(Math.abs(to - from) / 6));
    const pale = mixc(aura.core, aura.hot, 0.45);
    for (let i = 0; i < n; i++) {
      const t = (i + 1) / n;
      const a = at(lerp(from, to, i / n));
      const b = at(lerp(from, to, t));
      const col = mixc(pale, aura.hot, t);
      glowLine(c, a, b, col, 1);
      glowLine(c, [a[0], a[1] + 1], [b[0], b[1] + 1], t > 0.5 ? pale : aura.core, 1);
      if (i % 3 === 1) {
        for (const [dx, dy] of [[0, -2], [0, 2], [-2, 0], [2, 0]] as const) c.glow(b[0] + dx, b[1] + dy, aura.hot, 0.9);
      }
    }
  };

/**
 * A flourish: the wand flung up high ahead of her, her arm at full stretch, the sword hand swept
 * open out behind her, her back arched and her weight on her front foot, the back heel lifted.
 */
const FLOURISH: ChibiPose = pose(S, { x: 2, y: 2, lean: -8, twist: -6, tilt: -3, head: -10, look: -2, footF: [6, 0, 4.6], footB: [-9, -3, 4.4], handF: [-9, 10, 12], weapon: 228, roll: -20, yaw: 10, handB: [9, -12, 16], weaponB: 8, rollB: 40, yawB: 0, face: 'smirk', wind: 0.35, lift: 0.18 });

const cast: ChibiPose[] = [
  // Wind-up: the wand twirled in close, the sword lowering.
  fromReady(pose(S, { y: 5, lean: 6, twist: 0, head: 2, handF: [6, 12, 9], weapon: 120, roll: 14, yaw: 0, handB: [7, 6, 4], weaponB: 170, rollB: 0, yawB: 20, face: 'closed', fx: { runeB: 0.6, extra: twirlArc(90) } }), 0.6),
  pose(S, { y: 6, lean: 4, twist: 4, head: 1, handF: [6, 13, 9], weapon: 130, roll: 14, yaw: 6, handB: [4, 0, 9], weaponB: 290, rollB: 10, yawB: 0, face: 'closed', lift: 0.2, fx: { runeB: 0.9, circle: 0.3, extra: twirlArc(190) } }),
  // Up with a flourish: a flash at the crystal, the circle under her, sparkles spiralling up; the
  // cape lifts and ripples.
  pose(FLOURISH, { phase: 0.1, lift: 0.2, fx: { runeB: 1, impactB: 0.8, aura: 0.6, circle: 1, extra: both(twirlArc(-40), sparkles(0, 1)) } }),
  pose(FLOURISH, { y: 1.5, head: -11, lift: 0.18, wind: 0.45, phase: 0.3, fx: { runeB: 1, aura: 0.8, circle: 1, extra: both(sparkles(0.2, 1), beacon(1)) } }),
  pose(FLOURISH, { y: 1.5, head: -11, lift: 0.15, wind: 0.42, phase: 0.5, fx: { runeB: 1, aura: 0.6, circle: 0.9, extra: both(sparkles(0.4, 0.9), beacon(0.8)) } }),
  pose(FLOURISH, { y: 2.5, head: -8, handB: [9, -9, 16], lift: 0.12, wind: 0.3, phase: 0.7, face: 'stern', fx: { runeB: 0.8, aura: 0.35, circle: 0.7, extra: both(sparkles(0.6, 0.7), beacon(0.5)) } }),
  settle(pose(FLOURISH, { handB: [5, 5, 10], weaponB: 60, handF: [8, 11, 9], weapon: 70, roll: 0 }), 0.5, { lift: 0.2, phase: 0.85, fx: { runeB: 0.5, circle: 0.4, extra: sparkles(0.8, 0.4) } }),
  settle(S, 0.92, { phase: 1, fx: { runeB: 0.35, circle: 0.12 } }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { special: runicWard, q: rush, e: arc, r: lifebinding, ult: astralCleave, cast };

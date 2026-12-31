/**
 * The Blademaster's skills, in the chibi pose format (rig.ts, ChibiPose), with effects of their own
 * painted through `fx.extra` (moves-core.ts has the shared ones: her cut and spin arcs, the crimson
 * splash, X and floor shock, Cataclysm Blades' whirlwind). Wind-up frames come first: Executioner's
 * and Cataclysm Blades' stretch over the server's wind-up (0.4 and 0.6 s), the others take 0.06 s
 * each, and the rest share the clip's seconds. A weapon skill's clip is named after its hotbar slot.
 *
 *   special  10  (3 wind-up) Executioner, the killing blow: a deep dip with both blades swept back
 *                like wings, then both raised high and crossed overhead, up on the toes, then a leap
 *                up off the floor, light running on out of both sabres into two crossed blades longer
 *                than the body is tall (the wind-up); then a drop into the deepest of lunges, both
 *                brought down at once: a crimson X nearly three times the figure's height towering
 *                behind them, white-hot where its strokes cross, slammed down so its feet bite the
 *                floor ahead, a spray of crimson and a shock rolling out; the slam is held, then a rise
 *   q        10  (1 wind-up) Galeturn: coiled to the left, then two full turns with both arms flung
 *                out and the blades level, short crimson and rose arcs close behind them, while
 *                ribbons of violet-blue wind, a loose strand beside each, run in along the floor from
 *                all round, from as far out as the spin takes hold of foes to right under the feet: a
 *                drain, not a column;
 *                then the turn slows into the stance as the last of it is drawn in
 *   e         7  (1 wind-up) Blademaster's Lunge: pressed down over the back leg, then a lunge so low
 *                the body is nearly level, a knee drawn up under it and the back leg straight out, the
 *                right sabre driven out ahead and the left thrown up behind like a raised wing, a long
 *                crimson streak behind each; then a skid to a stop, boots ploughing the floor and the
 *                left sabre dug into it behind as a brake, throwing sparks. No arcs in it: those are the
 *                combo's. The server does the moving, so it plays in place; it is short, and starts as
 *                low as it stops, for a second lunge springs straight out of the first
 *   r        10  (1 wind-up) Twin Tempo (attacks come twice as fast for a while): both blades gathered
 *                low, flung wide, spun once round in the hands, the left a beat behind the right, each
 *                leaving a wheel of crimson, then brought down and crossed low in front, open like
 *                shears, two great crimson arcs one hard on the other running round through each other
 *                behind the figure, in a drop into a deep crouch, coat and hair snapping up. No wind in
 *                it, nothing blue and no second image of the figure
 *   ult      14  (4 wind-up) Cataclysm Blades: arms spread low with the blades pointing out, she
 *                gathers a huge violet-blue funnel of wind that lifts her coat and hair (the
 *                wind-up), then a ruinous spin, the widest of all her arcs: a crimson ring and a ring
 *                of wind tipped against each other, crossing round her like the hoops of a globe,
 *                long crimson slash marks cut in the air inside them; she ends crouched wide with
 *                both blades swept out low to either side, the coat-tails flaring, as a shock rolls
 *                out along the floor and the rings die away
 *   cast      8  (2 wind-up) role skills (Bloodrush, Second Wind) and the Elixir: the blades
 *                crossed before her chest under her chin, a crimson flare climbing her body from a
 *                sigil on the floor past her head, motes rising, then the blades swept apart and
 *                lowered back into her stance
 *
 * The poses build on the battle stance (moves-core.ts READY); each clip starts from it
 * (`fromReady`) and its last frames ease back into it (`settle`), so the loop takes over smoothly.
 */
import type { RGB, Vec } from '../../paint.js';
import { DUST, DUST_DARK, glowLine, puff } from '../fx.js';
import { type ChibiPose, clamp, DEPTH, type FxContext, lerp, mix, pose, type V3 } from '../rig.js';
import { arc, bladeTip, BLOOD, both, crossMark, CUT, cut, DUSK, fromReady, GALE, type Level, mixRGB, onHead, quake, READY, settle, splash, tipTrails, vortex, wheel, WIND } from './moves-core.js';

const S = READY;

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

const FURROW: RGB = [62, 54, 50];

/** A skid (strength k): furrows ploughed behind the boots and a bank of dust and grit piling up ahead of them. The back boot's, and what lies beyond the figure, stays under it, off the coat. */
const skid =
  (k: number) =>
  (x: FxContext): void => {
    const { rig, hash } = x;
    for (const [leg, s] of [[rig.legR, 1], [rig.legL, 2]] as const) {
      if (leg.end[1] > rig.build.ankle + 3) continue;
      const g: V3 = [leg.end[0], 0, leg.end[2]];
      const a = x.proj([g[0] - 3, 0, g[2]]);
      const b = x.proj([g[0] - 3 - 34 * k, 0, g[2]]);
      glowLine(x.c, a, b, FURROW, 0.85 * k, true);
      glowLine(x.c, [a[0], a[1] + 1], [b[0], b[1] + 1], DUST_DARK, 0.55 * k, true);
      for (let i = 0; i < 6; i++) {
        const p3: V3 = [g[0] + 4 + i * 4.2, 0, g[2] + (hash(i, s + 84) - 0.5) * 9];
        const p = x.proj(p3);
        const r = (6 - i * 0.75) * (0.45 + 0.55 * k);
        puff(x.c, p[0], p[1] - r * 0.7 - (i % 3) * 2.4 * k, r, i % 2 ? DUST_DARK : DUST, 0.6 * k, s === 2 || x.behind(p3));
      }
      for (let i = 0; i < 9; i++) {
        const p3: V3 = [g[0] + 6 + hash(i, s + 80) * 26 * k, hash(i, s + 81) * 18 * k, g[2] + (hash(i, s + 82) - 0.5) * 12];
        const p = x.proj(p3);
        x.c.glow(p[0], p[1], i % 2 ? DUST : DUST_DARK, 0.95 * k, x.behind(p3));
      }
    }
  };

/**
 * The left sabre dragged through the floor as a brake (the lunge's stop): a furrow of crimson
 * light `len` px long behind its point, white-hot where it bites and cooling to blood red, and a
 * plume of sparks thrown up and back along it; `k` its strength.
 */
const gouge =
  (k: number, len: number) =>
  (x: FxContext): void => {
    const { c, rig, hash } = x;
    const tip = bladeTip(rig.offhand);
    const at = (d: number, up = 0, aside = 0): Vec => x.proj([tip[0] - d, up, tip[2] + aside]);
    for (let i = 0; i <= len; i++) {
      const t = i / len;
      const p = at(i);
      const w = Math.round(2.4 * (1 - t));
      for (let j = -w; j <= w; j++) c.glow(p[0], p[1] + j, t < 0.3 && Math.abs(j) < 2 ? CUT.hot : t < 0.65 ? CUT.core : BLOOD, k * (1 - t * 0.7), true);
    }
    for (let i = 0; i < 22; i++) {
      // Each spark a short streak somewhere along its own arc back from the point.
      const t = 0.3 + 0.7 * hash(i, 221);
      const far = (20 + 62 * hash(i, 222)) * (len / 96);
      const high = 8 + 30 * hash(i, 223);
      const aside = (hash(i, 224) - 0.5) * 34;
      const spot = (u: number): Vec => at(far * u, 2 + high * 2.6 * u * (1 - 0.7 * u), aside * u);
      const m = spot(t);
      glowLine(c, spot(t - 4 / far), m, i % 3 ? CUT.core : CUT.thread, 0.9 * k, true);
      c.glow(m[0], m[1], CUT.hot, k, true);
      c.glow(m[0], m[1] + 1, CUT.core, 0.8 * k, true);
    }
  };

/** Dust flung back off the floor by the back boot (strength k): under the figure, so it never drifts over the face or the coat in a deep pose. */
const scuff =
  (k: number) =>
  ({ c, rig, proj, hash }: FxContext): void => {
    const g = rig.legL.end;
    for (let i = 0; i < 9; i++) {
      const p = proj([g[0] - 2 - i * 4.5, 1 + hash(i, 87) * i * 0.9, g[2] + (hash(i, 88) - 0.5) * (6 + i * 1.5)]);
      puff(c, p[0], p[1] - 2, (4.6 - i * 0.35) * (0.6 + 0.4 * k), i % 2 ? DUST_DARK : DUST, 0.7 * k * (1 - i * 0.06), true);
    }
  };

/**
 * Crimson slash marks cut in the air all round her (Cataclysm Blades): `n` long, deliberate strokes
 * (up to 80 px) set evenly round her inside the spinning rings at heights from her knees to over her
 * head, each slanting its own way and bowed a little, a white-hot core down its middle, hot crimson
 * either side, a deep crimson shadow under it and a pale pink lip over it, pointed at both ends;
 * `k` their strength (they thin and fade as it falls), `seed` sets them anew (change it every
 * frame). Strokes behind her pass behind her; none crosses her head.
 */
const slashes =
  (k: number, seed: number, n = 5, radius = 50) =>
  (x: FxContext): void => {
    const { c, rig, hash } = x;
    const head = x.proj(rig.head.o);
    const zc = x.depth(rig.pelvis.o);
    for (let i = 0; i < n; i++) {
      const th = ((i + hash(i, 171 + seed) * 0.5) / n) * Math.PI * 2 + seed * 0.7;
      const rr = radius * (0.55 + 0.4 * hash(i, 172 + seed));
      const p3: V3 = [rig.pelvis.o[0] + Math.cos(th) * rr, 16 + ((i * 0.37 + hash(i, 173 + seed) * 0.5) % 1) * 62, rig.pelvis.o[2] + Math.sin(th) * rr];
      const C = x.proj(p3);
      if (Math.hypot(C[0] - head[0], C[1] - head[1]) < 30) continue;
      const under = x.depth(p3) < zc;
      // Steep or shallow diagonals, never flat or upright, so each reads as a cut.
      const ang = (i % 2 ? 0.55 : -0.55) + (hash(i, 174 + seed) - 0.5) * 0.7;
      const half = (28 + hash(i, 175 + seed) * 12) * (0.75 + 0.25 * k);
      const bow = (hash(i, 176 + seed) - 0.5) * 12;
      const thick = 1.2 + 2.6 * k;
      const d: Vec = [Math.cos(ang), Math.sin(ang)];
      const e = Math.ceil(half) + 4;
      for (let py = Math.floor(C[1]) - e; py <= C[1] + e; py++) {
        for (let px = Math.floor(C[0]) - e; px <= C[0] + e; px++) {
          const dx = px + 0.5 - C[0];
          const dy = py + 0.5 - C[1];
          const t = (dx * d[0] + dy * d[1]) / half;
          if (Math.abs(t) >= 1) continue;
          const w = Math.max(0.5, thick * Math.pow(1 - t * t, 0.9));
          // Across the stroke, + below it.
          const q = (dy * d[0] - dx * d[1] - bow * (0.4 - t * t)) / w;
          if (Math.abs(q) > 1 || onHead(x, px, py)) continue;
          const col: RGB = Math.abs(q) < 0.36 ? CUT.hot : q < -0.75 ? CUT.rim : q < 0.6 ? CUT.core : CUT.deep;
          c.glow(px, py, col, Math.min(1, k * 1.3), under);
        }
      }
    }
  };

/**
 * A crimson gleam where the two blades cross over her head (Executioner's wind-up): a small
 * four-pointed star, white at its heart, `k` its size.
 */
const crossGleam =
  (k: number) =>
  (x: FxContext): void => {
    const { c, rig, aura } = x;
    // Where the blades cross: about two-thirds of the way up each, between them.
    const a = add(rig.weapon.o, rig.weapon.u, 32);
    const b = add(rig.offhand.o, rig.offhand.u, 32);
    const at: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const [px, py] = x.proj(at);
    // Behind her head (seen from behind) it shines out round it rather than over it.
    const under = x.depth(at) < x.depth(rig.head.o);
    const r = Math.round(3 + 5 * k);
    for (let i = -r; i <= r; i++) {
      const f = 1 - Math.abs(i) / (r + 1);
      c.glow(px + i, py, i === 0 ? aura.hot : aura.core, f, under);
      c.glow(px, py + i, i === 0 ? aura.hot : aura.core, f, under);
    }
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.abs(dx) + Math.abs(dy) <= 2) c.glow(px + dx, py + dy, Math.abs(dx) + Math.abs(dy) === 0 ? aura.hot : mixRGB(aura.hot, aura.core, 0.5), 0.9 * k, under);
  };

/**
 * A crimson flare pouring up her body (her role skills): tongues of crimson fire licking up round
 * her from her feet to over her head, white at their roots, crimson, fraying pale pink at their
 * tips, `k` their strength and `rise` (0 to 1, advance it every frame) how far up they have run.
 * Those behind her pass behind her; those before her are laid over her lightly and never over her face.
 */
const flare =
  (k: number, rise: number) =>
  (x: FxContext): void => {
    const { c, rig, aura, hash } = x;
    const g = rig.pelvis.o;
    const zc = x.depth(g);
    const head = x.proj(rig.head.o);
    for (let i = 0; i < 24; i++) {
      const th = (i / 24) * Math.PI * 2 + hash(i, 181) * 0.3;
      const R = 9 + hash(i, 182) * 6;
      const h = ((hash(i, 183) * 0.8 + rise) % 1) * 70;
      const p3: V3 = [g[0] + Math.cos(th) * R, h, g[2] + Math.sin(th) * R];
      const behind = x.depth(p3) < zc;
      const p = x.proj(p3);
      const len = Math.round((8 + hash(i, 184) * 10) * k);
      for (let t = 0; t <= len; t++) {
        const f = t / Math.max(1, len);
        const q: Vec = [Math.round(p[0] + (f > 0.6 ? (i % 2 ? 1 : -1) : 0)), Math.round(p[1] - t)];
        if (!behind && Math.hypot(q[0] - head[0], (q[1] - head[1]) * 1.1) < 12) continue;
        const col: RGB = f < 0.2 ? aura.hot : f < 0.7 ? aura.core : aura.edge;
        c.glow(q[0], q[1], col, (behind ? 1 : 0.75) * k * (1 - f * 0.5), behind);
        if (f < 0.6) c.glow(q[0] + 1, q[1], f < 0.3 ? aura.core : BLOOD, 0.7 * k, behind);
      }
    }
  };

/**
 * The way her dash runs as it is drawn. Side on, the camera's look down would tip all of it into the
 * floor, across the level lance the game lays along the dash: raised a little it runs level too.
 */
const dashWay = (x: FxContext): V3 => (x.cam.view === 'side' ? [1, 0.13, 0] : [1, 0, 0]);

/**
 * The flare climbing her body (her role skills): four long crimson streaks rising from the floor
 * sigil round her past her head, each a white-hot head, a crimson body and a deep crimson tail
 * fading out, with a mote shed beside it; `k` their strength, `rise` (0 to 1, advance it every
 * frame) how far up they have climbed. Those behind her pass behind her; none crosses her face.
 */
const risers =
  (k: number, rise: number) =>
  (x: FxContext): void => {
    const { c, rig, aura, hash } = x;
    const g = rig.pelvis.o;
    const zc = x.depth(g);
    for (let i = 0; i < 4; i++) {
      const th = (i / 4) * Math.PI * 2 + 0.5;
      const R = 19 + hash(i, 185) * 4;
      const head = (rise + i * 0.13) * 100 - 6;
      const len = 22 + hash(i, 186) * 8;
      const base: V3 = [g[0] + Math.cos(th) * R, 0, g[2] + Math.sin(th) * R];
      const behind = x.depth(base) < zc;
      for (let t = 0; t <= len; t++) {
        const h = head - t;
        if (h < 0) break;
        const p = x.proj([base[0], h, base[2]]);
        if (!behind && onFaceAt(x, p)) continue;
        const f = t / len;
        c.glow(p[0], p[1], f < 0.15 ? aura.hot : f < 0.6 ? aura.core : BLOOD, k * (1 - f * 0.85), behind);
        c.glow(p[0] + 1, p[1], f < 0.3 ? aura.core : BLOOD, k * 0.85 * (1 - f), behind);
        if (f < 0.5) c.glow(p[0] - 1, p[1], aura.edge, k * 0.6 * (1 - f), behind);
      }
      const m = x.proj([base[0] + 3, head + 4, base[2]]);
      c.glow(m[0], m[1], aura.edge, k * 0.8, behind);
    }
  };

/**
 * The light running up both blades as they stand crossed overhead (Executioner's wind-up):
 * a long blade of crimson light along each sabre, from its guard through its point and on to `len`
 * lengths of the steel, pointed at its tip, white-hot down its middle; `k` its strength. It passes
 * behind the head. Since both follow the steel, the cross they make is the X about to come down.
 */
const longBlades =
  (k: number, len: number) =>
  (x: FxContext): void => {
    const { c, rig } = x;
    for (const g of [rig.weapon, rig.offhand]) {
      const o = x.proj(g.o);
      const p = x.proj(bladeTip(g));
      const v: Vec = [p[0] - o[0], p[1] - o[1]];
      const L = Math.hypot(v[0], v[1]) * len || 1;
      const d: Vec = [(v[0] * len) / L, (v[1] * len) / L];
      const under = x.depth(bladeTip(g)) < x.depth(rig.head.o);
      const thick = 2 + 7 * k;
      const e = Math.ceil(thick) + 1;
      const b: Vec = [o[0] + d[0] * L, o[1] + d[1] * L];
      for (let py = Math.floor(Math.min(o[1], b[1])) - e; py <= Math.max(o[1], b[1]) + e; py++) {
        for (let px = Math.floor(Math.min(o[0], b[0])) - e; px <= Math.max(o[0], b[0]) + e; px++) {
          const dx = px + 0.5 - o[0];
          const dy = py + 0.5 - o[1];
          const t = (dx * d[0] + dy * d[1]) / L;
          if (t <= 0.04 || t >= 1) continue;
          const w = Math.max(0.5, thick * Math.min(1, 0.35 + t * 2.6) * Math.pow(1 - t, 0.7));
          const q = Math.abs(dy * d[0] - dx * d[1]) / w;
          if (q > 1 || (!under && onHead(x, px, py))) continue;
          c.glow(px, py, q < 0.34 ? CUT.hot : q < 0.72 ? CUT.core : CUT.deep, Math.min(1, k * 1.2) * (q < 0.72 ? 1 : 0.7), under);
        }
      }
    }
  };

/** How far out the drawing wind reaches (Galeturn), just inside what the spin takes hold of. */
const GALE_R = 204;

/**
 * Galeturn's wind: ribbons of violet-blue wind running in along the floor toward the feet from all round,
 * curling a little the way the body spins. Each lies on the floor in one long brush stroke from the rim to
 * the feet: pointed and white-hot at its head, which is its inner end, broad behind it, pale along its
 * leading edge, a loose strand running beside it, and fading out along its tail; bright beats run in along
 * it, so which way the wind goes shows even once it has arrived. Every other one follows a beat behind.
 * `trip` runs them in: 0 when the first set out from the rim, about 1 when they arrive, 2 when their tails
 * have been drawn in after them; advance it every frame. Flecks of light are dragged in over the floor
 * with them. All of it lies under the figure.
 */
const inflow =
  (k: number, trip: number, n = 11) =>
  (x: FxContext): void => {
    const { c, rig, hash } = x;
    const g = rig.pelvis.o;
    const P = x.proj([g[0], 0, g[2]]);
    // How far round a ribbon curls on its way in, as a tangent: a little under 45 degrees off the straight way in.
    const curl = 0.95;
    const slant = 1 / Math.hypot(1, curl);
    /** Where a ribbon's head is on its trip `u`: it gathers speed as it nears the middle. */
    const at = (u: number): number => 13 + (GALE_R - 13) * Math.pow(1 - clamp(u, 0, 1), 1.2);
    const lanes = Array.from({ length: n }, (_, i) => {
      const u = trip - (i % 2) * 0.18 - hash(i, 201) * 0.08;
      return { u, head: at(u), tail: Math.min(GALE_R, at(u - 1)), wide: 17 + 6 * hash(i, 202), beat: hash(i, 206) };
    });
    const step = (Math.PI * 2) / n;
    /** The tone and strength of the wind at a point of the floor (from the feet, flat), or null. */
    const wind = (dx: number, dz: number): [number, number] | null => {
      const r = Math.hypot(dx, dz);
      if (r > GALE_R || r < 12) return null;
      const a = Math.atan2(dz, dx) + curl * Math.log(r / GALE_R);
      const i = Math.round(a / step);
      const lane = lanes[((i % n) + n) % n] as (typeof lanes)[number];
      if (lane.u <= 0 || lane.tail - lane.head < 4) return null;
      // How far along the ribbon, measured the way it runs, so that its ends come to points.
      const off = (a - i * step) * r;
      const along = r - off * curl * slant * slant;
      const t = (along - lane.head) / (lane.tail - lane.head);
      if (t < 0 || t > 1) return null;
      const w = lane.wide * (0.22 + 0.78 * (r / GALE_R)) * Math.sin(Math.PI * Math.pow(0.004 + 0.992 * t, 0.72));
      const q = (off * slant) / Math.max(0.9, w);
      // A ribbon is a broad band with a loose strand running beside it.
      if (Math.abs(q) > 1 || (w > 4 && q < -0.5 && q > -0.74)) return null;
      // Each beat is an arrowhead pointing the way it runs.
      const beat = (r / 74 - Math.abs(q) * 0.2 + trip * 1.9 + lane.beat + 1) % 1;
      const tone = along - lane.head < 10 ? 0 : q < -0.5 ? 3 : q > 0.74 ? 1 : q > 0.48 ? 0 : beat < 0.22 ? 3 : q > -0.12 ? 2 : 4;
      return [tone, 1 - 0.75 * Math.pow(t, 1.6)];
    };
    const tones: RGB[] = [GALE.hot, GALE.rim, GALE.core, GALE.thread, GALE.deep];
    for (let py = Math.floor(P[1] - GALE_R * DEPTH) - 1; py <= P[1] + GALE_R * DEPTH + 4; py++) {
      for (let px = Math.floor(P[0] - GALE_R); px <= P[0] + GALE_R; px++) {
        const dx = px + 0.5 - P[0];
        const dy = py + 0.5 - P[1];
        const top = wind(dx, dy / DEPTH);
        if (top) {
          c.glow(px, py, tones[top[0]] as RGB, k * top[1], true);
          continue;
        }
        // The ribbon's thickness: a dark edge under it.
        const side = wind(dx, (dy - 3) / DEPTH);
        if (side) c.glow(px, py, WIND.deep, k * 0.75 * side[1], true);
      }
    }
    // Flecks dragged in over the floor, each a short streak with its bright end inward.
    for (let i = 0; i < 22; i++) {
      const u = (trip * 0.8 + hash(i, 203)) % 1;
      const r0 = 24 + (GALE_R - 34) * Math.pow(1 - u, 1.2);
      const a0 = hash(i, 204) * Math.PI * 2;
      const p = (r: number): Vec => {
        const a = a0 - curl * Math.log(r / GALE_R);
        return [P[0] + Math.cos(a) * r, P[1] + Math.sin(a) * r * DEPTH - 3 - 12 * (r / GALE_R) * hash(i, 205)];
      };
      const m = p(r0 + 5);
      glowLine(c, p(r0 + 16), m, WIND.core, 0.8 * k, true);
      glowLine(c, m, p(r0), WIND.hot, k, true);
    }
  };

/**
 * The crimson streaks the two blades leave in the lunge: behind each a long swathe of light, as broad at
 * its head as the blade is seen from there (side on never less than `least`), drawn out to a point `len`
 * behind along the line its tip took (`left` false leaves out the left blade's): a pale rim and a white-
 * hot line along that, hot crimson inside, darkening. Under the figure, so it is never hidden. Toward the
 * viewer and away they are drawn longer than they would show, or they would shrink to stubs, and close up
 * with distance.
 */
const wakes =
  (k: number, len: number, o: { least?: number; left?: boolean } = {}) =>
  (x: FxContext): void => {
    const { c, cam, rig, hash } = x;
    const v = cam.vec(dashWay(x));
    const vl = Math.hypot(v[0], v[1]);
    const side = cam.view === 'side';
    const L = len * (side ? vl : vl * 1.7);
    const dusky = mixRGB(CUT.core, CUT.deep, 0.4);
    const mid = x.proj([rig.pelvis.o[0], 30, rig.pelvis.o[2]]);
    const least = o.least ?? 17;
    for (const g of o.left === false ? [rig.weapon] : [rig.weapon, rig.offhand]) {
      const tip = x.proj(bladeTip(g));
      const root = x.proj(add(g.o, g.u, 5));
      // Which way it trails: straight back, and in toward the body's middle when seen end on.
      let d: Vec = [-v[0] / vl, -v[1] / vl];
      if (!side) {
        const inward = (Math.sign(mid[0] - tip[0]) || 1) * 0.32 * Math.min(1, Math.abs(mid[0] - tip[0]) / 24);
        d = [d[0] + inward, d[1]];
        const dl = Math.hypot(d[0], d[1]);
        d = [d[0] / dl, d[1] / dl];
      }
      const n: Vec = [-d[1], d[0]];
      const rel: Vec = [root[0] - tip[0], root[1] - tip[1]];
      const back = rel[0] * d[0] + rel[1] * d[1];
      const across = rel[0] * n[0] + rel[1] * n[1];
      // It lies in from the line of the tip, over the steel; behind a blade level with the floor side on, it rises from it.
      const s = side && Math.abs(across) < least ? (n[1] < 0 ? 1 : -1) : Math.sign(across) || 1;
      const A = side ? Math.max(least, Math.abs(across)) : clamp(Math.abs(across), 14, 24);
      const e = Math.ceil(L + Math.abs(back) + A);
      for (let py = Math.max(0, Math.floor(tip[1] - e)); py <= Math.min(c.h - 1, tip[1] + e); py++) {
        for (let px = Math.max(0, Math.floor(tip[0] - e)); px <= Math.min(c.w - 1, tip[0] + e); px++) {
          const dx = px + 0.5 - tip[0];
          const dy = py + 0.5 - tip[1];
          const q = (dx * n[0] + dy * n[1]) * s;
          if (q < 0 || q > A) continue;
          const t = (dx * d[0] + dy * d[1] - (back * q) / A) / L;
          if (t < 0 || t > 1) continue;
          const w = A * Math.pow(1 - t, 0.8);
          if (q > w) continue;
          const f = q / w;
          const col = q < 1 ? CUT.rim : q < 1 + Math.max(1.2, w * 0.17) ? CUT.hot : f < 0.5 ? CUT.core : f < 0.58 ? CUT.thread : f < 0.8 ? dusky : CUT.deep;
          c.glow(px, py, col, k * Math.pow(1 - t, 0.4) * (f < 0.8 ? 1 : 0.7), true);
        }
      }
      // Slivers of light flying loose beside it.
      for (let i = 0; i < 2; i++) {
        const o = -3 - 4 * i;
        const from = L * (0.1 + 0.25 * hash(i, 212));
        const a: Vec = [tip[0] + n[0] * o * s + d[0] * from, tip[1] + n[1] * o * s + d[1] * from];
        const run = L * (0.4 + 0.25 * hash(i, 213));
        glowLine(c, a, [a[0] + d[0] * run, a[1] + d[1] * run], i % 2 ? CUT.core : CUT.hot, 0.6 * k, true);
      }
    }
  };

/** An arc lying flat to the viewer (`arc`), its middle at a hero-space point: `way` 1 puts its 0 degrees to the right on screen, -1 to the left, 90 being down; `flat` squashes it, and `under` passes it behind the figure. */
const facing =
  (at: V3, way: 1 | -1, from: number, to: number, k: number, r: number, w: number, o: { flat?: number; under?: boolean } = {}) =>
  (x: FxContext): void => {
    const { local } = x.cam;
    // Set back along the line of sight, it stays where it is on screen.
    const mid = o.under ? add(at, local([0, -DEPTH, -1]), 60) : at;
    arc({ at: mid, a: local([way, 0, 0]), b: local([0, -(o.flat ?? 1), 0]), r, w, from, to, k, sparks: k > 0.7 })(x);
  };

/**
 * The wheel of light a sabre leaves spun in the hand (Twin Tempo): an arc round the grip, flat to
 * the viewer and behind the figure, `len` degrees long, its head at the blade, turning on screen the way
 * the blade does.
 */
const pinwheel =
  (hand: 'main' | 'off', len: number, k: number, r = 74, w = 36) =>
  (x: FxContext): void => {
    const g = hand === 'main' ? x.rig.weapon : x.rig.offhand;
    const u = x.cam.vec(g.u);
    const v = x.cam.vec(g.v);
    // The blade's angle grows toward its cutting edge (v), its mirror's in the left hand as well.
    const dir = u[0] * v[1] - u[1] * v[0] >= 0 ? 1 : -1;
    const head = (Math.atan2(u[1], u[0]) * 180) / Math.PI;
    facing(g.o, 1, head - dir * len, head, k, r, w, { under: true })(x);
  };

/**
 * The two great arcs of Twin Tempo's cross, `right` and `left` their strengths: each from high over
 * its blade's own side out, down and round under the body, then up again past the other foot (the left
 * one `grown` of the way), so the two run through each other low down, like two links of a chain. They
 * lie behind the figure, so the crossed blades show against them.
 */
const tempo =
  (right: number, left: number, grown = 1) =>
  (x: FxContext): void => {
    const g = x.rig.pelvis.o;
    const own = x.cam.view === 'back' ? 1 : -1;
    for (const [k, way, full] of [[right, own, 1], [left, own === 1 ? -1 : 1, grown]] as const) {
      if (k <= 0) continue;
      const at = add([g[0] + 8, 46, 0], x.cam.local([1, 0, 0]), way * 42);
      facing(at, way, -84, -84 + 258 * full, k, 98, 42, { flat: 0.78, under: true })(x);
    }
  };

/** Is a screen point on her face (a circle round her head's middle)? */
const onFaceAt = (x: FxContext, p: Vec): boolean => {
  const h = x.proj(x.rig.head.o);
  return Math.hypot(p[0] - h[0], (p[1] - h[1]) * 1.1) < 12;
};

const add = (o: V3, u: V3, k: number): V3 => [o[0] + u[0] * k, o[1] + u[1] * k, o[2] + u[2] * k];

// ── Executioner ──────────────────────────────────────────────────────────────────────────────

/** Both blades raised high and crossed overhead, the back arched, up on the toes: the hands a little apart, so that they cross well above the crown in all three views. */
const RAISED: ChibiPose = pose(S, { x: -4, y: 0, lean: -16, twist: 0, head: -2, look: 0, footF: [9, -4, 5.8], footB: [-10, -1, 5.2], handF: [-8, -15, 17], weapon: 12, roll: -34, yaw: 0, big: 1.25, handB: [8, -15, 17], weaponB: -12, rollB: -24, yawB: 0, bigB: 1.25, face: 'grit', wind: 0.2, lift: 0.6 });
/** Brought down: both blades crossing low in front, dropped into the deepest of lunges. */
const CHOP: ChibiPose = pose(S, { x: 13, y: 17, lean: 44, twist: 0, head: -30, look: -2, footF: [32, 0, 8], footB: [-13, 0, 7], handF: [15, 15, 3], weapon: 128, roll: 40, yaw: 0, big: 1.35, handB: [15, 15, 3], weaponB: 128, rollB: 40, yawB: 0, bigB: 1.35, face: 'shout', wind: 1.1, lift: 0.2, flare: 0.3 });
/** Where the X stands: well ahead, from nearly three times the figure's height down to the floor. */
const X_AHEAD = 98;
const X_SIZE = 300;
const X_THICK = 22;
/** The cut: the shock along the floor (`wave` of the way out), the X over it (strength k, `up` px short of the floor) and the spray of crimson off it (`flung` of the way out). */
const rend = (k: number, flung: number, wave: number, o: { flash?: number; up?: number; land?: number } = {}): ((x: FxContext) => void) => both(quake(wave, [56, 0, 0], 128), crossMark(k, X_SIZE, X_AHEAD, { thick: X_THICK, ...o }), flung < 1 ? splash(flung, [X_AHEAD - 20, 46, 0], 11, 3.2) : undefined);

const special: ChibiPose[] = [
  // Wind-up: a deep dip, both blades swept back like wings...
  fromReady(pose(S, { x: -5, y: 17, lean: 40, twist: 0, head: -20, look: 0, footF: [14, 0, 6.8], footB: [-14, 0, 6.4], handF: [-9, 6, 15], roll: 0, yaw: -34, big: 1.15, handB: [-9, 6, 15], rollB: 0, yawB: -34, bigB: 1.15, face: 'grit', wind: 0.1, lift: 0.3, fx: { rune: 0.7, runeB: 0.7 } }), 0.85, { weapon: -100, weaponB: -100 }),
  // ...raised and crossed overhead, up on the toes, light running up out of them...
  pose(RAISED, { phase: 0.1, fx: { rune: 0.9, runeB: 0.9, aura: 0.5, extra: both(longBlades(0.6, 2), crossGleam(1)) } }),
  // ...and a leap up off the floor, stretched tall, the two blades of light towering overhead.
  pose(RAISED, { x: -2, y: -14, lean: -20, head: -4, footF: [10, -20, 5.8], footB: [-9, -14, 5.2], handF: [-9, -16, 17], handB: [7, -16, 17], big: 1.45, bigB: 1.45, lift: 1, flare: 0.3, phase: 0.2, face: 'shout', fx: { rune: 1, runeB: 1, aura: 1, extra: both(longBlades(1, 3.6), crossGleam(2)) } }),
  // The chop: dropped from the leap, both at once, a crimson X nearly three times the figure's height, white-hot
  // where its strokes cross...
  pose(CHOP, { phase: 0.35, fx: { rune: 1, runeB: 1, extra: both(scuff(1), rend(1, 0, 0.12, { flash: 1, up: 24 })) } }),
  // ...slammed down through the floor as the lunge is held, the spray flying and the shock rolling out.
  pose(CHOP, { y: 17.5, lean: 46, weapon: 132, weaponB: 132, big: 1.25, bigB: 1.25, wind: 0.8, lift: 0.5, phase: 0.5, face: 'shout', fx: { rune: 0.9, runeB: 0.9, extra: both(scuff(0.6), rend(0.95, 0.45, 0.4, { flash: 0.6, land: 1 })) } }),
  pose(CHOP, { y: 17.5, lean: 46, weapon: 132, weaponB: 132, big: 1.15, bigB: 1.15, wind: 0.5, lift: 0.4, phase: 0.62, face: 'grit', fx: { rune: 0.7, runeB: 0.7, extra: rend(0.6, 0.9, 0.75) } }),
  // Rising out of it as the X fades.
  pose(CHOP, { y: 15, lean: 36, handF: [13, 14, 4], weapon: 126, handB: [13, 14, 4], weaponB: 122, big: 1.06, bigB: 1.06, wind: 0.3, lift: 0.3, phase: 0.8, face: 'stern', fx: { rune: 0.3, runeB: 0.3, extra: rend(0.24, 1, 1) } }),
  settle(CHOP, 0.45, { big: 1.04, bigB: 1.04, wind: 0.3, lift: 0.25, phase: 0.9, face: 'stern' }),
  settle(CHOP, 0.72, { big: 1.02, bigB: 1.02, wind: 0.25, lift: 0.15, phase: 1, face: 'smirk' }),
  settle(CHOP, 0.92, { big: 1, bigB: 1, wind: 0.22, lift: 0.05, phase: 1.1, face: 'smirk' }),
];

// ── Galeturn ─────────────────────────────────────────────────────────────────────────────────

/** The spin's turns, frame by frame: two full turns, then slowing. */
const WHIRL = [50, 140, 230, 320, 410, 500, 590, 670];

/** Where her blades' tips run in a spin: arms flung out, the blades swollen. */
const TIPS = 63;
/** How the blades' own arcs lie in the spin: well inside the wind they draw in, the right sabre's crimson, the left's in the dusk where wind and blade run together. */
const TURN_CUT: Level = { height: 36, r: 96, w: 32, open: 0.08, tip: 0.05, tones: CUT };
const TURN_DUSK: Level = { ...TURN_CUT, r: 90, w: 26, tones: DUSK };

/** How far in the wind has run on the spin's first frame. */
const GUST = 0.78;

/** Frame i of the spin: arms flung right out, both blades level out to either side, their arcs behind them, the wind running in along the floor. */
function whirl(i: number, k = 1): ChibiPose {
  const turn = WHIRL[i] as number;
  return pose(S, {
    x: 0,
    y: 5,
    lean: 4,
    twist: 0,
    turn,
    head: 0,
    // Side on the head turns ahead of the body anyway; keep it from leading the spin.
    look: -12,
    footF: [7, i % 2 ? -6 : 0, 6],
    footB: [-7, i % 2 ? 0 : -5, 5.6],
    handF: [2, 6, 17],
    weapon: 90,
    roll: 0,
    yaw: 86,
    big: 1.35,
    handB: [2, 6, 17],
    weaponB: 90,
    rollB: 0,
    yawB: 86,
    bigB: 1.35,
    face: 'shout',
    wind: 0.6,
    flare: 1,
    lift: 0.6,
    sway: -0.4,
    phase: i / 8,
    fx: { rune: 1, runeB: 1, dust: 0.6, extra: both(inflow(1, GUST + i * 0.14), wheel(turn, [130 * k, 95 * k], 1, TURN_CUT, TURN_DUSK), tipTrails(turn + 90, 130 * k, 1, 38, TIPS)) },
  });
}

const q: ChibiPose[] = [
  // Wind-up: coiled right round to her left, the right blade drawn across her body, the left back behind her.
  fromReady(pose(S, { x: -2, y: 13, lean: 16, twist: -34, turn: -52, head: 2, look: 24, footF: [11, 0, 7], footB: [-13, 0, 6.6], handF: [9, 11, -5], weapon: 90, roll: 0, yaw: -72, big: 1.12, handB: [-5, 10, 13], weaponB: 104, rollB: 0, yawB: 122, bigB: 1.12, face: 'grit', wind: 0.3, sway: -0.5, flare: 0.2, fx: { rune: 0.8, runeB: 0.8, dust: 0.4, extra: inflow(0.75, 0.5) } }), 0.75),
  whirl(0, 0.7),
  whirl(1),
  whirl(2),
  whirl(3),
  whirl(4),
  whirl(5),
  whirl(6),
  // Slowing as the last of the wind runs in under the feet.
  pose(whirl(7, 0.5), { lean: 10, y: 12, footF: [14, 0, 8.6], footB: [-13, 0, 8.2], big: 1.2, bigB: 1.2, face: 'grit', fx: { rune: 0.6, runeB: 0.6, dust: 1, extra: both(inflow(0.85, GUST + 7 * 0.14), wheel(670, [130, 90], 0.6, { ...TURN_CUT, height: 28, w: 24 }, { ...TURN_DUSK, height: 28, w: 18 }), tipTrails(670 + 90, 90, 0.6, 32, TIPS - 6)) } }),
  settle(pose(S, { y: 8, lean: 12, turn: 720, flare: 0.5 }), 0.6, { turn: 720, flare: 0.5, wind: 0.3, lift: 0.3, phase: 1.1, face: 'smirk', fx: { extra: inflow(0.5, GUST + 8 * 0.14) } }),
];

// ── Blademaster's Lunge ──────────────────────────────────────────────────────────────────────

/** The lunge: so low the body is nearly level, the lead knee drawn up under it and the back leg straight out behind, the right sabre driven out ahead, the left thrown up and back like a raised wing. */
const LUNGE: ChibiPose = pose(S, { x: 12, y: 13.5, lean: 80, twist: -16, head: -50, look: 6, footF: [31, -1, 6.4], footB: [-20, -2, 5], handF: [17, 2, 17], weapon: 95, roll: 0, yaw: 20, big: 1.45, handB: [-17, -8, 14], weaponB: -56, rollB: 0, yawB: -22, bigB: 1.4, face: 'shout', wind: 1.2, lift: 0.7 });
/** The stop: thrown back against its own speed, both boots ploughing the floor, the right sabre held out ahead and the left dug into the floor behind as a brake. */
const STOP: ChibiPose = pose(S, { x: -1, y: 18, lean: 36, twist: 12, head: -26, look: -2, footF: [27, 0, 8.4], footB: [-13, 0, 7.4], handF: [14, 7, 14], weapon: 84, roll: 0, yaw: 14, big: 1.3, handB: [-18, 0, 14], weaponB: 248, rollB: 0, yawB: -14, bigB: 1.4, face: 'grit', wind: -0.2, lift: 0.4, flare: 0.3, phase: 0.6 });

const e: ChibiPose[] = [
  // Pressed right down over the back leg, both blades drawn back (as low as the stop, so that a second lunge springs straight out of the first).
  fromReady(pose(S, { x: -6, y: 18, lean: 44, twist: 14, head: -20, look: -6, footF: [16, 0, 6.4], footB: [-22, 0, 6], handF: [-6, 6, 13], weapon: 84, roll: 0, yaw: 0, big: 1.12, handB: [-10, 0, 14], weaponB: 300, rollB: 0, yawB: -22, bigB: 1.12, face: 'grit', wind: 0.2, fx: { rune: 0.8, runeB: 0.8, aura: 0.4, extra: scuff(0.4) } }), 0.85),
  // Launch: the back leg drives off the floor, the point goes out.
  pose(LUNGE, { x: 9, y: 13, lean: 70, head: -42, footF: [24, -8, 6], footB: [-22, 0, 5], phase: 0.1, fx: { rune: 1, runeB: 1, extra: both(wakes(1, 90), scuff(1)) } }),
  pose(LUNGE, { phase: 0.25, fx: { rune: 1, runeB: 1, extra: wakes(1, 190) } }),
  pose(LUNGE, { x: 14, y: 14.5, lean: 82, head: -51, footF: [34, 0, 6.4], footB: [-19, -5, 5], big: 1.35, phase: 0.4, fx: { rune: 1, runeB: 1, extra: wakes(0.75, 150) } }),
  // The stop: boots and blade ploughing the floor as the streaks run out behind.
  pose(STOP, { fx: { rune: 1, runeB: 1, extra: both(wakes(0.7, 170, { least: 10, left: false }), gouge(1, 96), skid(1.3)) } }),
  settle(STOP, 0.35, { big: 1.1, bigB: 1.15, wind: 0, lift: 0.4, phase: 0.8, face: 'grit', fx: { rune: 0.4, runeB: 0.4, extra: both(wakes(0.3, 120, { least: 7, left: false }), gouge(0.5, 60), skid(0.9)) } }),
  settle(STOP, 0.85, { wind: 0.22, lift: 0.1, phase: 1, face: 'smirk', fx: { extra: skid(0.3) } }),
];

// ── Twin Tempo ───────────────────────────────────────────────────────────────────────────────

/**
 * Both arms flung wide on a slant, the right back and out, the left ahead and out, so they are wide
 * open in all three views, the blades in one plane with them; `r` and `l` degrees each has been spun
 * on in its hand (0 straight out, growing down, in, up and out again).
 */
const flung = (r: number, l: number, over: Partial<ChibiPose> = {}): ChibiPose =>
  pose(S, { x: 0, y: 2, lean: -8, twist: 22, head: -2, look: -14, footF: [10, 0, 7], footB: [-10, 0, 6.6], handF: [-9, 2, 15], weapon: 90 + r, roll: 0, yaw: 118, big: 1.3, handB: [7, 2, 16], weaponB: 90 + l, rollB: 0, yawB: 58, bigB: 1.3, face: 'shout', wind: 0.2, lift: 0.7, flare: 0.8, ...over });
/** Crossed low in front in a deep crouch, forearm over forearm, the blades' points out to either side near the floor. */
const LOCKED: ChibiPose = pose(S, { x: 3, y: 16, lean: 24, twist: 0, head: -14, look: 0, footF: [18, 0, 9], footB: [-14, 0, 8.4], handF: [13, 14, -3], weapon: 115, roll: 0, yaw: -44, big: 1.3, handB: [13, 12, -3], weaponB: 109, rollB: 0, yawB: -90, bigB: 1.3, face: 'shout', wind: 0.3, lift: 1, flare: 1 });

const r: ChibiPose[] = [
  // Wind-up: both blades gathered low in front.
  fromReady(pose(S, { x: -1, y: 11, lean: 16, twist: 0, head: 4, handF: [8, 14, -2], weapon: 124, roll: 0, yaw: -34, big: 1.1, handB: [8, 12, -2], weaponB: 124, rollB: 0, yawB: -34, bigB: 1.1, face: 'grit', wind: 0.1, fx: { rune: 0.7, runeB: 0.7 } }), 0.75),
  // Both flung wide...
  flung(0, 0, { fx: { rune: 1, runeB: 1, aura: 0.4, extra: both(pinwheel('off', 150, 0.9), pinwheel('main', 150, 0.9)) } }),
  // ...and spun once round in the hands, the left a beat behind the right...
  flung(130, 40, { phase: 0.15, fx: { rune: 1, runeB: 1, aura: 0.5, extra: both(pinwheel('off', 170, 1), pinwheel('main', 210, 1)) } }),
  flung(260, 170, { phase: 0.3, y: 1, fx: { rune: 1, runeB: 1, aura: 0.6, extra: both(pinwheel('off', 220, 1), pinwheel('main', 270, 1)) } }),
  flung(350, 300, { phase: 0.45, y: 0, footF: [10, -2, 7], lift: 1, fx: { rune: 1, runeB: 1, aura: 0.7, extra: both(pinwheel('off', 280, 1), pinwheel('main', 280, 0.85)) } }),
  // ...then down across the body, one hard on the other: the right's arc...
  pose(mix(flung(350, 350), LOCKED, 0.6), { weapon: 115, yaw: -44, handF: [13, 14, -3], big: 1.35, bigB: 1.35, weaponB: 70, yawB: 40, handB: [12, 2, 14], face: 'shout', phase: 0.55, fx: { rune: 1, runeB: 1, aura: 0.8, extra: both(tempo(1, 0.9, 0.56), scuff(0.5)) } }),
  // ...and the left's over it, crossed low, coat and hair snapping up.
  pose(LOCKED, { phase: 0.65, fx: { rune: 1, runeB: 1, aura: 1, extra: both(tempo(0.7, 1), scuff(0.8), splash(0, [20, 12, 0], 4, 2)) } }),
  pose(LOCKED, { y: 15, lift: 0.6, flare: 0.7, wind: 0.2, big: 1.15, bigB: 1.15, face: 'grit', phase: 0.8, fx: { rune: 0.8, runeB: 0.8, aura: 0.6, extra: both(tempo(0.3, 0.5), splash(0.6, [20, 12, 0], 4, 2)) } }),
  settle(LOCKED, 0.5, { lift: 0.3, flare: 0.3, wind: 0.25, big: 1.08, bigB: 1.08, face: 'smirk', phase: 0.9, fx: { rune: 0.5, runeB: 0.5, aura: 0.25 } }),
  settle(LOCKED, 0.88, { lift: 0.08, wind: 0.22, face: 'smirk', phase: 1 }),
];

// ── Cataclysm Blades ─────────────────────────────────────────────────────────────────────────

/** Gathering: arms spread low and wide, both blades pointing out and down, rising as the wind lifts her. */
const gather = (k: number, phase: number): ChibiPose =>
  pose(S, {
    x: 0,
    y: lerp(15, 3, k),
    lean: lerp(24, -4, k),
    twist: lerp(0, -20, k),
    turn: lerp(0, -46, k),
    head: lerp(4, -6, k),
    look: lerp(0, 16, k),
    footF: [12, 0, 7.5],
    footB: [-11, 0, 7],
    handF: [3, lerp(15, 6, k), 16],
    weapon: lerp(146, 104, k),
    roll: 0,
    yaw: 66,
    big: 1 + 0.2 * k,
    handB: [3, lerp(15, 6, k), 16],
    weaponB: lerp(146, 104, k),
    rollB: 0,
    yawB: 66,
    bigB: 1 + 0.2 * k,
    face: k > 0.6 ? 'shout' : 'grit',
    wind: 0.2 + k * 0.3,
    lift: 0.3 + k * 0.7,
    flare: k * 0.8,
    phase,
    fx: { rune: 0.5 + k * 0.5, runeB: 0.5 + k * 0.5, aura: 0.2 + k * 0.4, dust: k * 0.6, extra: vortex(0.4 + k * 0.6, phase * 1.6, { r0: 34 + k * 40, r1: 60 + k * 82, top: 80 + k * 70, n: k > 0.5 ? 5 : 4, thick: 7 + 5 * k, ground: k }) },
  });

/** How the cataclysm's two rings lie, the biggest of all her arcs: one crimson and one of wind, tipped against each other so they cross round her like the hoops of a globe. */
const ULT_CUT: Level = { height: 42, r: 196, w: 92, open: 0.14, tip: 0.2, tones: CUT };
const ULT_WIND: Level = { height: 42, r: 204, w: 96, open: 0.14, tip: -0.2, tones: GALE };

/** The ruinous spin: frame i, both blades out level, a crimson ring and a ring of wind sweeping round her, slash marks everywhere. */
const ULT_TURNS = [75, 185, 295, 405, 515, 625];
const ruin = (i: number): ChibiPose => {
  const turn = ULT_TURNS[i] as number;
  return pose(whirl(i % 8), {
    y: 3,
    turn,
    lean: 2,
    lift: 1,
    phase: 0.4 + i * 0.1,
    fx: { rune: 1, runeB: 1, aura: 0.35, dust: 0.8, extra: both(wheel(turn, [0, 285], 1, ULT_WIND), wheel(turn, [285, 0], 1, ULT_CUT), tipTrails(turn + 90, 140, 1, 40, TIPS), slashes(1, i * 13, 5, 130)) },
  });
};

/** The final pose: both blades swept out low to either side, crouched wide and deep, the coat-tails flaring, as the wind dies. */
const SWEPT: ChibiPose = pose(S, { x: 2, y: 16, lean: 18, twist: 0, turn: 735, head: 0, look: -4, footF: [15, 0, 11], footB: [-14, 0, 10.5], handF: [2, 13, 17], weapon: 112, roll: 0, yaw: 84, big: 1.3, handB: [2, 13, 17], weaponB: 112, rollB: 0, yawB: 84, bigB: 1.3, face: 'shout', wind: 0.4, lift: 0.8, flare: 1 });

const ult: ChibiPose[] = [
  gather(0, 0),
  gather(0.35, 0.1),
  gather(0.7, 0.2),
  gather(1, 0.3),
  ruin(0),
  ruin(1),
  ruin(2),
  ruin(3),
  ruin(4),
  ruin(5),
  pose(SWEPT, { phase: 1, fx: { rune: 1, runeB: 1, aura: 0.6, dust: 1, extra: both(quake(0.3, [0, 0, 0], 200), wheel(735, [215, 135], 0.75, { ...ULT_CUT, height: 24, tip: 0.05, w: 84 }, { ...ULT_WIND, height: 24, r: 196, tip: 0.05, w: 60 }), slashes(0.75, 91, 5, 120)) } }),
  pose(SWEPT, { y: 16.5, phase: 1.1, wind: 0.35, lift: 0.5, flare: 0.8, big: 1.2, bigB: 1.2, face: 'grit', fx: { rune: 0.8, runeB: 0.8, aura: 0.3, dust: 0.5, extra: both(quake(0.62, [0, 0, 0], 200), wheel(765, [195, 120], 0.35, { ...ULT_CUT, height: 20, tip: 0.05, w: 54 }, { ...ULT_WIND, height: 20, r: 196, tip: 0.05, w: 40 }), slashes(0.35, 91, 5, 120)) } }),
  // Held wide as the ring on the floor fades and the coat-tails settle.
  pose(SWEPT, { y: 16, phase: 1.2, wind: 0.25, lift: 0.2, flare: 0.5, big: 1.08, bigB: 1.08, face: 'stern', fx: { rune: 0.5, runeB: 0.5, extra: quake(1, [0, 0, 0], 200) } }),
  settle(SWEPT, 0.75, { turn: 720, wind: 0.22, lift: 0.08, phase: 1.3, face: 'smirk' }),
];

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/** The blades crossed before her chest, angled forward, crossing under her chin so her eyes show over them, the tips out past either side of her face. */
const CROSSED: ChibiPose = pose(S, { x: 0, y: 4, lean: 2, twist: 0, head: 0, look: 0, footF: [9, 0, 6.5], footB: [-9, 0, 6], handF: [11, 14, -1], weapon: 30, roll: -30, yaw: 0, handB: [11, 14, -1], weaponB: 30, rollB: -30, yawB: 0, face: 'grit', wind: 0.2 });

const cast: ChibiPose[] = [
  fromReady(pose(CROSSED, { y: 5, handF: [10, 12, 4], weapon: 50, roll: 0, handB: [10, 12, 4], weaponB: 50, rollB: 0, fx: { rune: 0.5, runeB: 0.5 } }), 0.6),
  pose(CROSSED, { phase: 0.1, fx: { rune: 0.9, runeB: 0.9, aura: 0.5, circle: 0.3 } }),
  // The flare: crimson light climbing her body from the sigil, brightest on the middle frame.
  pose(CROSSED, { y: 3, lean: -2, head: -2, phase: 0.2, lift: 0.8, wind: 0.3, face: 'shout', fx: { rune: 1, runeB: 1, aura: 0.8, glow: 0.4, circle: 0.7, motes: { k: 0.8, rise: 0 }, extra: both(flare(0.6, 0), risers(0.75, 0.05)) } }),
  pose(CROSSED, { y: 3, lean: -3, head: -3, phase: 0.3, lift: 0.9, wind: 0.3, face: 'shout', fx: { rune: 1, runeB: 1, aura: 1, glow: 0.6, circle: 1, motes: { k: 1, rise: 0.25 }, extra: both(flare(1, 0.3), risers(1, 0.35)) } }),
  pose(CROSSED, { y: 3.5, lean: -1, head: -1, phase: 0.4, lift: 0.7, wind: 0.25, face: 'grit', fx: { rune: 0.8, runeB: 0.8, aura: 0.6, circle: 0.8, motes: { k: 0.8, rise: 0.5 }, extra: both(flare(0.5, 0.6), risers(0.6, 0.65)) } }),
  // Lowered: the blades swung apart and down.
  pose(S, { y: 5, lean: 8, twist: 0, head: 1, footF: [10, 0, 6], footB: [-10, 0, 5.5], handF: [8, 12, 11], weapon: 110, roll: 0, yaw: 40, handB: [8, 12, 11], weaponB: 110, rollB: 0, yawB: 40, face: 'stern', wind: 0.3, lift: 0.4, phase: 0.55, fx: { rune: 0.5, runeB: 0.5, aura: 0.3, circle: 0.4, motes: { k: 0.5, rise: 0.75 }, extra: both(cut('main', { from: 30, roll: -30, yaw: 0 }, 0.4, 0.5, { reach: 1.4 }), cut('off', { from: 30, roll: -30, yaw: 0 }, 0.4, 0.5, { reach: 1.4 })) } }),
  settle(pose(S, { y: 5, lean: 10, handF: [9, 12, 10], weapon: 100, yaw: 34, handB: [9, 9, 9], weaponB: 70, yawB: 10 }), 0.55, { wind: 0.25, lift: 0.2, phase: 0.7, face: 'smirk', fx: { circle: 0.15 } }),
  settle(S, 0.9, { phase: 0.85, face: 'smirk' }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { special, q, e, r, ult, cast };

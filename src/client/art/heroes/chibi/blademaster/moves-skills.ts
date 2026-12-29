/**
 * The Blademaster's skills, in the chibi pose format (rig.ts, ChibiPose), with effects of her own
 * painted through `fx.extra` (moves-core.ts has the shared ones: her cut and spin arcs, the crimson
 * splash, X and floor shock, the violet-blue whirlwind). Wind-up frames come first: Executioner's and
 * Cataclysm Blades' stretch over the server's wind-up (0.4 and 0.6 s), the others take 0.06 s
 * each, and the rest share the clip's seconds. A weapon skill's clip is named after its hotbar slot.
 *
 *   special   7  (1 wind-up) Rising Slash: dropped right down on her haunches with both sabres low
 *                behind her, then both ripped up through the foe as she springs high off the floor,
 *                two giant crescents rising with them (face on, one either side of her like wings),
 *                speed lines under her feet, a splash of sparks at the top, and a light landing
 *   q        10  (1 wind-up) Whirlwind: coiled to her left, then two full turns with both arms
 *                flung out and the blades level, two very broad bands sweeping right round her
 *                nearly as far out as the spin hits, one of violet-blue wind and one of the
 *                rose-violet where wind and blade run together, with ribbons of wind low round her
 *                and crimson trails behind both blade tips; then she slows into her stance as the
 *                wind dies
 *   e         8  (1 wind-up) Blademaster's Lunge: coiled low with her weight right back, then a long
 *                lunge so low her body is nearly level, the lead knee far forward, the back leg
 *                straight, the right sabre driven out ahead behind a giant spearhead of light with
 *                rings bursting round it, the left trailing like a wing; afterimages of her washed
 *                crimson and long speed lines behind her; at the end the left sabre whips round
 *                level in a broad moon as she skids to a stop, boots ploughing the floor. The
 *                server moves her, so it plays in place.
 *   r        10  (3 wind-up) Executioner: both blades raised high and crossed over her head on her
 *                toes, then a leap up off the floor, a crimson glow gathering where they cross (the
 *                wind-up); then she drops into the deepest of lunges and brings both down at once: a
 *                towering crimson X ahead of her, from high over her head to the floor, white-hot
 *                where its strokes cross, a spray of crimson and a shock rolling out along the
 *                floor; she holds the slam, then rises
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
import { DUST, DUST_DARK, glowLine, pierce, puff } from '../fx.js';
import { type ChibiPose, type FxContext, lerp, pose, type V3 } from '../rig.js';
import { BLOOD, both, crossMark, CUT, cut, DUSK, fromReady, GALE, type Level, level, mixRGB, onHead, quake, READY, settle, smear, smearB, splash, type Throw, tipTrails, vortex, wheel } from './moves-core.js';

const S = READY;

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

const FURROW: RGB = [62, 54, 50];

/** A skid (strength k): furrows ploughed behind her boots and a bank of dust and grit thrown up ahead of them. */
const skid =
  (k: number) =>
  (x: FxContext): void => {
    const { rig, hash } = x;
    for (const [leg, s] of [[rig.legR, 1], [rig.legL, 2]] as const) {
      if (leg.end[1] > rig.build.ankle + 3) continue;
      const g: V3 = [leg.end[0], 0, leg.end[2]];
      const a = x.proj([g[0] - 3, 0, g[2]]);
      const b = x.proj([g[0] - 3 - 22 * k, 0, g[2]]);
      glowLine(x.c, a, b, FURROW, 0.85 * k, true);
      glowLine(x.c, [a[0], a[1] + 1], [b[0], b[1] + 1], DUST_DARK, 0.55 * k, true);
      for (let i = 0; i < 3; i++) {
        const p = x.proj([g[0] + 5 + i * 3.5, 0, g[2] + (hash(i, s + 84) - 0.5) * 4]);
        const r = (3.2 - i * 0.7) * (0.6 + 0.5 * k);
        puff(x.c, p[0], p[1] - r * 0.7 - i, r, i % 2 ? DUST_DARK : DUST, 0.6 * k);
      }
      for (let i = 0; i < 6; i++) {
        const p = x.proj([g[0] + 4 + hash(i, s + 80) * 12 * k, hash(i, s + 81) * 9 * k, g[2] + (hash(i, s + 82) - 0.5) * 6]);
        x.c.glow(p[0], p[1], i % 2 ? DUST : DUST_DARK, 0.95 * k);
      }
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
 * Afterimages of her lunge: `n` copies of her as painted so far (before effects), each keeping its
 * own shapes and shading, washed toward crimson and fading with distance, set `gap` pixels apart
 * on screen behind her (the farthest first, so the nearer lie over them), under the figure so only
 * what sticks out of it shows: each reads as her silhouette, head, coat-tail and trailing blade.
 * When the lunge runs toward or away from the viewer the copies close up and shrink a little toward
 * her feet, as farther ones would.
 */
const echoes =
  (k: number, n = 3, gap = 13) =>
  (x: FxContext): void => {
    const { c, cam, rig } = x;
    const v = cam.vec(dashWay(x));
    const vl = Math.hypot(v[0], v[1]);
    const side = vl > 0.6;
    const d: Vec = side ? [-v[0] / vl, -v[1] / vl] : [0, -1];
    const step = side ? gap : gap * 0.45;
    const foot = x.proj([rig.pelvis.o[0], 0, rig.pelvis.o[2]]);
    const pix: [number, number, RGB][] = [];
    for (let y = 0; y < c.h; y++) {
      for (let px = 0; px < c.w; px++) {
        if (!c.opaque(px, y)) continue;
        const i = (y * c.w + px) * 4;
        pix.push([px, y, [c.data[i] as number, c.data[i + 1] as number, c.data[i + 2] as number]]);
      }
    }
    // Toward or away from the viewer the copies would stack over her head: one faint one will do.
    const m = side ? n : 1;
    for (let i = m; i >= 1; i--) {
      const f = (i - 1) / Math.max(1, n - 1);
      const a = k * lerp(0.75, 0.3, f) * (side ? 1 : 0.6);
      const wash = 0.45 + 0.25 * f;
      const sc = side ? 1 : 1 - 0.07 * i;
      const ox = d[0] * step * i;
      const oy = d[1] * step * i;
      for (const [px, py, col] of pix) {
        const gx = Math.round(foot[0] + (px - foot[0]) * sc + ox);
        const gy = Math.round(foot[1] + (py - foot[1]) * sc + oy);
        c.glow(gx, gy, mixRGB(col, mixRGB(CRIMSON_GHOST, BLOOD, f), wash), a, true);
      }
    }
  };

const CRIMSON_GHOST: RGB = [232, 74, 92];

/**
 * Speed lines streaming back from her: `n` long, thin lines at different heights along her body,
 * reaching far back past her afterimages, white-hot in their middles and fading out at both ends,
 * behind her on screen. `k` stretches them.
 */
const streaks =
  (k: number, n = 4) =>
  (x: FxContext): void => {
    const { c, cam, rig, aura } = x;
    // Seen end on they would only stand up over her head.
    const way = dashWay(x);
    if (Math.hypot(...cam.vec(way)) < 0.6) return;
    for (let i = 0; i < n; i++) {
      const h = 10 + i * (52 / n) + (i % 2) * 4;
      const r = ((i % 3) - 1) * 6;
      const start: V3 = [rig.pelvis.o[0] - 6 - (i % 2) * 5, h, r];
      const len = (78 + ((i * 13) % 22)) * k;
      const a = x.proj(start);
      const b = x.proj(add(start, way, -len));
      const m = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
      for (let j = 0; j <= m; j++) {
        const t = j / m;
        c.glow(lerp(a[0], b[0], t), lerp(a[1], b[1], t), t < 0.7 ? aura.hot : aura.core, 0.85 * Math.sin(Math.PI * Math.min(1, t * 1.02)), true);
      }
    }
  };

/** Short speed lines streaming down under her feet as she springs up (strength k). */
const upLines =
  (k: number) =>
  (x: FxContext): void => {
    const { c, rig, aura } = x;
    for (let i = 0; i < 3; i++) {
      const at: V3 = [rig.pelvis.o[0] + (i - 1) * 5, Math.max(0, Math.min(rig.legR.end[1], rig.legL.end[1]) - 3 - (i % 2) * 2), rig.pelvis.o[2] + (i - 1) * 4];
      const a = x.proj(at);
      const len = (10 + (i % 2) * 5) * k;
      for (let j = 0; j <= len; j++) c.glow(a[0], a[1] + j, j < 3 ? aura.hot : aura.edge, k * 0.85 * (1 - j / (len + 1)), true);
    }
  };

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

/** Is a screen point on her face (a circle round her head's middle)? */
const onFaceAt = (x: FxContext, p: Vec): boolean => {
  const h = x.proj(x.rig.head.o);
  return Math.hypot(p[0] - h[0], (p[1] - h[1]) * 1.1) < 12;
};

const add = (o: V3, u: V3, k: number): V3 => [o[0] + u[0] * k, o[1] + u[1] * k, o[2] + u[2] * k];

// ── Rising Slash ─────────────────────────────────────────────────────────────────────────────

/** Coiled right down on her haunches, both blades swept back low behind her, points trailing near the floor. */
const RS_CROUCH = pose(S, { x: -5, y: 17, lean: 36, twist: 0, head: -8, look: -2, footF: [12, 0, 7], footB: [-15, 0, 6.6], handF: [-5, 16, 11], weapon: 246, roll: 22, yaw: -24, big: 1.12, handB: [-5, 16, 11], weaponB: 246, rollB: 22, yawB: -24, bigB: 1.12, face: 'grit', wind: 0.1, lift: 0.1, fx: { rune: 0.8, runeB: 0.8, aura: 0.35, dust: 0.3 } });
/** Ripped up through the foe as she springs: her whole body one long line from her back toe to both blades, flung up in front. */
const RS_RIP = pose(S, { x: 8, y: 0, lean: -2, twist: 0, head: -8, look: -2, footF: [16, -5, 5.8], footB: [-3, -1, 5], handF: [14, -7, 13], weapon: 26, roll: 24, yaw: 0, big: 1.35, handB: [14, -7, 13], weaponB: 26, rollB: 24, yawB: 0, bigB: 1.35, face: 'shout', wind: 0.7, lift: 0.4, flare: 0.3, fx: { rune: 1, runeB: 1, impact: 1.2, impactB: 1.2, dust: 1 } });
/** High in the air at the top of the hop, her back arched, the blades thrown up and back, legs tucked. */
const RS_HOP = pose(S, { x: 9, y: -17, lean: -16, twist: 0, head: -8, look: 0, footF: [15, -28, 5.4], footB: [-3, -19, 5], handF: [-1, -13, 13], weapon: -10, roll: 24, yaw: 0, big: 1.3, handB: [-1, -13, 13], weaponB: -10, rollB: 24, yawB: 0, bigB: 1.3, face: 'shout', wind: 0.4, lift: 1, flare: 0.3, phase: 0.2, fx: { rune: 1, runeB: 1 } });
/** Each blade's moon goes round under her and up on its own side, so face on they stand like wings. */
const WING_R: Throw = { reach: 2.35, way: { side: -1, front: 1, back: -1 } };
const WING_L: Throw = { reach: 2.35, way: { side: -1, front: -1, back: 1 } };
const wings = (p: ChibiPose, width: number, alpha = 1): ChibiPose => smear(RS_CROUCH, smearB(RS_CROUCH, p, width, alpha, WING_L), width, alpha, WING_R);

const special: ChibiPose[] = [
  fromReady(RS_CROUCH, 0.75),
  wings(RS_RIP, 0.46),
  wings(pose(RS_HOP, { fx: { ...RS_HOP.fx, extra: both(upLines(1), splash(0, undefined, 7, 1.6), splash(0, 'off', 8, 1.6)) } }), 0.5),
  wings(pose(RS_HOP, { y: -20, footF: [13, -28, 5.4], footB: [-4, -22, 5], handF: [-4, -13, 13], handB: [-4, -13, 13], weapon: -24, weaponB: -24, big: 1.15, bigB: 1.15, lift: 1, phase: 0.35, face: 'grit', fx: { rune: 0.8, runeB: 0.8, extra: both(upLines(0.6), splash(0.6, undefined, 7, 1.6), splash(0.6, 'off', 8, 1.6)) } }), 0.4, 0.5),
  // Landing light on her toes, the blades coming down.
  pose(S, { x: 8, y: 12, lean: 18, twist: -6, head: 3, footF: [17, 0, 6.2], footB: [-10, 0, 5.4], handF: [10, 6, 10], weapon: 50, roll: 16, yaw: 10, big: 1.08, handB: [10, 6, 10], weaponB: 50, rollB: 16, yawB: 0, bigB: 1.08, face: 'grit', wind: 0.3, lift: 0.9, phase: 0.5, fx: { dust: 1, rune: 0.5, runeB: 0.5, extra: both(splash(1, [26, 40, 6], 7, 1.6)) } }),
  settle(pose(S, { x: 5, y: 9, lean: 16, handF: [10, 9, 9], weapon: 70, handB: [10, 7, 8], weaponB: 46 }), 0.55, { wind: 0.3, lift: 0.4, phase: 0.65, face: 'smirk', fx: { dust: 0.3 } }),
  settle(pose(S, { x: 3, y: 7, lean: 14 }), 0.9, { wind: 0.22, lift: 0.08, phase: 0.8, face: 'smirk' }),
];

// ── Whirlwind ────────────────────────────────────────────────────────────────────────────────

/** The spin's turns, frame by frame: two full turns, then slowing. */
const WHIRL = [50, 140, 230, 320, 410, 500, 590, 670];

/** Where her blades' tips run in a spin: arms flung out, the blades swollen. */
const TIPS = 63;
/** How the whirlwind's two vast bands lie, just inside what it hits and opened to the viewer: the right sabre's a violet-blue band of wind, the left's in the dusk where wind and blade run together. */
const WHIRL_BANDS: Level = { height: 34, r: 166, w: 90, open: 0.17, tip: 0.05, tones: GALE };
const WHIRL_BANDS_B: Level = { ...WHIRL_BANDS, w: 76, tones: DUSK };

/** Frame i of the spin: arms flung right out, both blades level out to either side, a broad band sweeping round behind each. */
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
    fx: { rune: 1, runeB: 1, dust: 0.6, extra: both(vortex(k, i * 0.13, { r0: 82, r1: 100, base: 4, top: 44, n: 2, thick: 9 }), wheel(turn, [80 + 115 * k, 45 + 105 * k], 1, WHIRL_BANDS, WHIRL_BANDS_B), tipTrails(turn + 90, 130 * k, 1, 38, TIPS)) },
  });
}

const q: ChibiPose[] = [
  // Wind-up: coiled right round to her left, the right blade drawn across her body, the left back behind her.
  fromReady(pose(S, { x: -2, y: 13, lean: 16, twist: -34, turn: -52, head: 2, look: 24, footF: [11, 0, 7], footB: [-13, 0, 6.6], handF: [9, 11, -5], weapon: 90, roll: 0, yaw: -72, big: 1.12, handB: [-5, 10, 13], weaponB: 104, rollB: 0, yawB: 122, bigB: 1.12, face: 'grit', wind: 0.3, sway: -0.5, flare: 0.2, fx: { rune: 0.8, runeB: 0.8, dust: 0.4, extra: vortex(0.35, 0, { r0: 40, r1: 70, top: 80, n: 2, thick: 7 }) } }), 0.75),
  whirl(0, 0.7),
  whirl(1),
  whirl(2),
  whirl(3),
  whirl(4),
  whirl(5),
  whirl(6),
  // Slowing as the wind dies.
  pose(whirl(7, 0.5), { lean: 10, y: 12, footF: [14, 0, 8.6], footB: [-13, 0, 8.2], big: 1.2, bigB: 1.2, face: 'grit', fx: { rune: 0.6, runeB: 0.6, dust: 1, extra: both(vortex(0.45, 7 * 0.13, { r0: 88, r1: 106, base: 4, top: 40, n: 2, thick: 7 }), wheel(670, [190, 145], 0.6, { ...WHIRL_BANDS, height: 28, w: 62 }, { ...WHIRL_BANDS_B, height: 28, w: 52 }), tipTrails(670 + 90, 90, 0.6, 32, TIPS - 6)) } }),
  settle(pose(S, { y: 8, lean: 12, turn: 720, flare: 0.5 }), 0.6, { turn: 720, flare: 0.5, wind: 0.3, lift: 0.3, phase: 1.1, face: 'smirk', fx: { extra: wheel(715, [160, 120], 0.2, { ...WHIRL_BANDS, height: 24, w: 38 }, { ...WHIRL_BANDS_B, height: 24, w: 32 }) } }),
];

// ── Blademaster's Lunge ──────────────────────────────────────────────────────────────────────

/** The lunge: long and low, her body nearly level, the lead knee far forward and the back leg straight out behind, the right sabre driven out ahead at the end of a straight arm, the left trailing like a wing. */
const LUNGE: ChibiPose = pose(S, { x: 16, y: 17, lean: 60, twist: -24, head: -30, look: 10, footF: [35, 0, 6], footB: [-22, -1, 5], handF: [18, 5, 4], weapon: 90, roll: 0, yaw: 0, big: 1.35, handB: [-13, 14, 12], weaponB: -100, rollB: 0, yawB: -36, bigB: 1.2, face: 'shout', wind: 1.3, lift: 0.1 });
/** The stop: her boots skid as the left sabre whips level round from behind her and right across, the right drawn back to her hip. */
const STOP: ChibiPose = pose(S, { x: 14, y: 14, lean: 22, twist: 26, head: -12, look: -14, footF: [30, 0, 7], footB: [0, 0, 6], handF: [-8, 12, 13], weapon: 232, roll: 10, yaw: 0, big: 1.1, handB: [15, 9, -4], weaponB: 90, rollB: 0, yawB: -46, bigB: 1.3, face: 'shout', wind: 0.4, lift: 0.5, flare: 0.5, sway: 0.4, phase: 0.6 });
/**
 * The spearhead of light her thrust drives ahead of her, `k` of the way spent. Toward the viewer
 * and away it is longer and broader, or its own foreshortening would shrink it to a stub (and her
 * head would hide what is left of it).
 */
const spear =
  (k: number) =>
  (x: FxContext): void => {
    const [len, width, rings] = x.cam.view === 'side' ? [108, 50, 3] : x.cam.view === 'front' ? [132, 60, 2] : [186, 66, 3];
    // Away from the viewer its tail would run down the screen behind her and poke out under her boots.
    const lowest = x.cam.view === 'back' ? x.proj([x.rig.pelvis.o[0], 14, x.rig.pelvis.o[2]])[1] : Infinity;
    pierce(x, x.tip, dashWay(x), k, { len, width, rings, skip: (px, py) => py > lowest || onHead(x, px, py) });
  };
/** The level moon the stop's cut leaves, from behind her left shoulder round to her right (strength k). */
const reap = (k: number, w: number): ((x: FxContext) => void) => level(-172, 46, k, { height: 30, r: 118, w, open: 0.2 });

const e: ChibiPose[] = [
  // Coiled low, her weight right back, the right sabre drawn back level by her ear and the left behind her.
  fromReady(pose(S, { x: -8, y: 15, lean: 14, twist: 34, head: 0, look: -20, footF: [10, 0, 6], footB: [-20, 0, 5.8], handF: [-12, 3, 12], weapon: 86, roll: 0, yaw: 0, big: 1.12, handB: [12, 9, 6], weaponB: 70, rollB: 10, yawB: 0, face: 'grit', wind: 0.2, fx: { rune: 0.8, runeB: 0.5, aura: 0.5, dust: 0.5 } }), 0.8),
  // Launch: the back leg drives off the floor, the point goes out.
  pose(LUNGE, { x: 11, y: 12, lean: 48, head: -22, footF: [26, -6, 5.6], footB: [-20, 0, 5], phase: 0.1, fx: { rune: 1, runeB: 1, dust: 1, extra: both(streaks(0.8), echoes(0.55, 2, 16), spear(0)) } }),
  pose(LUNGE, { phase: 0.25, fx: { rune: 1, runeB: 1, extra: both(streaks(1, 6), echoes(1, 3, 20), spear(0.25)) } }),
  pose(LUNGE, { x: 17, y: 16, big: 1.25, footF: [36, 0, 6], footB: [-20, -4, 5], phase: 0.4, fx: { rune: 1, runeB: 1, dust: 0.6, extra: both(streaks(0.85, 6), echoes(0.85, 3, 20), spear(0.6)) } }),
  // The stop: the left sabre whipped right round, boots ploughing the floor.
  pose(STOP, { fx: { rune: 1, runeB: 1, dust: 1, impactB: 1, extra: both(reap(1, 58), echoes(0.35, 2, 14), skid(1), splash(0, 'off', 9, 1.6)) } }),
  pose(STOP, { y: 13, lean: 19, handB: [13, 10, -6], yawB: -58, bigB: 1.15, wind: 0.2, lift: 0.4, phase: 0.75, face: 'grit', fx: { rune: 0.6, runeB: 0.6, dust: 0.6, extra: both(reap(0.5, 42), skid(0.6), splash(0.6, 'off', 9, 1.6)) } }),
  settle(pose(STOP, { x: 10, y: 10 }), 0.5, { wind: 0.2, lift: 0.3, phase: 0.9, face: 'smirk', fx: { dust: 0.3, extra: skid(0.3) } }),
  settle(pose(STOP, { x: 4, y: 7 }), 0.88, { wind: 0.22, lift: 0.08, phase: 1, face: 'smirk' }),
];

// ── Executioner ──────────────────────────────────────────────────────────────────────────────

/** Both blades raised high and crossed over her head, her back arched, up on her toes. */
const RAISED: ChibiPose = pose(S, { x: -4, y: 0, lean: -16, twist: 0, head: -2, look: 0, footF: [9, -4, 5.8], footB: [-10, -1, 5.2], handF: [-5, -13, 17], weapon: 20, roll: -30, yaw: 0, big: 1.25, handB: [-5, -13, 17], weaponB: -26, rollB: -30, yawB: 0, bigB: 1.25, face: 'grit', wind: 0.2, lift: 0.6 });
/** Brought down: both blades crossing low in front of her, dropped into the deepest of lunges. */
const CHOP: ChibiPose = pose(S, { x: 13, y: 17, lean: 44, twist: 0, head: -30, look: -2, footF: [32, 0, 8], footB: [-13, 0, 7], handF: [15, 15, 3], weapon: 128, roll: 40, yaw: 0, big: 1.35, handB: [15, 15, 3], weaponB: 128, rollB: 40, yawB: 0, bigB: 1.35, face: 'shout', wind: 1.1, lift: 0.2, flare: 0.3 });
/** Where the X hangs: well ahead of her, its arms from high over her head to the floor, nearly as far out as the chop reaches. */
const X_AHEAD = 96;
const X_SIZE = 222;
const X_LIE = { high: 80, thick: 15 };
/** The cut: the shock along the floor (`wave` of the way out), the X over it (strength k) and the spray of crimson off it (`flung` of the way out). */
const rend = (k: number, flung: number, wave: number, flash = 0): ((x: FxContext) => void) => both(quake(wave, [56, 0, 0], 128), crossMark(k, X_SIZE, X_AHEAD, { ...X_LIE, flash }), flung < 1 ? splash(flung, [X_AHEAD - 20, 46, 0], 11, 3.2) : undefined);

const r: ChibiPose[] = [
  // Wind-up: the blades swept up from her stance...
  fromReady(pose(S, { x: -2, y: 7, lean: 2, twist: 0, head: -2, handF: [6, 2, 12], weapon: 14, roll: -10, yaw: 0, handB: [6, 2, 12], weaponB: 14, rollB: -10, yawB: 0, face: 'grit', wind: 0.25, fx: { rune: 0.6, runeB: 0.6 } }), 0.65),
  // ...raised and crossed over her head on her toes, a gleam where they cross...
  pose(RAISED, { phase: 0.1, fx: { rune: 0.9, runeB: 0.9, aura: 0.5, extra: crossGleam(1) } }),
  // ...and a leap up off the floor, stretched tall, the gleam and the aura gathering.
  pose(RAISED, { x: -2, y: -14, lean: -20, head: -4, footF: [10, -20, 5.8], footB: [-9, -14, 5.2], handF: [-6, -14, 17], handB: [-6, -14, 17], weapon: 16, weaponB: -32, big: 1.45, bigB: 1.45, lift: 1, flare: 0.3, phase: 0.2, face: 'shout', fx: { rune: 1, runeB: 1, aura: 1, extra: crossGleam(2) } }),
  // The chop: dropped from the leap, both at once, a giant crimson X from high over her head to the
  // floor, white-hot where its strokes cross, a spray of crimson and a shock along the floor.
  pose(CHOP, { phase: 0.35, fx: { rune: 1, runeB: 1, dust: 1, extra: rend(1, 0, 0.12, 1) } }),
  // Held in the slam as the X burns and the spray flies.
  pose(CHOP, { y: 17.5, lean: 46, weapon: 132, weaponB: 132, big: 1.25, bigB: 1.25, wind: 0.8, lift: 0.5, phase: 0.5, face: 'shout', fx: { rune: 0.9, runeB: 0.9, dust: 0.8, extra: rend(0.85, 0.5, 0.45, 0.5) } }),
  pose(CHOP, { y: 17.5, lean: 46, weapon: 132, weaponB: 132, big: 1.15, bigB: 1.15, wind: 0.5, lift: 0.4, phase: 0.62, face: 'grit', fx: { rune: 0.7, runeB: 0.7, dust: 0.5, extra: rend(0.58, 0.9, 0.75) } }),
  // Rising out of it as the X fades.
  pose(CHOP, { y: 15, lean: 36, handF: [13, 14, 4], weapon: 126, handB: [13, 14, 4], weaponB: 122, big: 1.06, bigB: 1.06, wind: 0.3, lift: 0.3, phase: 0.8, face: 'stern', fx: { rune: 0.3, runeB: 0.3, extra: rend(0.24, 1, 1) } }),
  settle(CHOP, 0.45, { big: 1.04, bigB: 1.04, wind: 0.3, lift: 0.25, phase: 0.9, face: 'stern' }),
  settle(CHOP, 0.72, { big: 1.02, bigB: 1.02, wind: 0.25, lift: 0.15, phase: 1, face: 'smirk' }),
  settle(CHOP, 0.92, { big: 1, bigB: 1, wind: 0.22, lift: 0.05, phase: 1.1, face: 'smirk' }),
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

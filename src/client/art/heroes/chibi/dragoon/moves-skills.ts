/**
 * The Dragoon's skills, in the chibi pose format (rig.ts, ChibiPose), with a few effects of
 * their own painted through `fx.extra`. Wind-up frames come first; none of his skills has a
 * server wind-up, so they take 0.06 s each and the rest share the clip's seconds. A weapon skill's
 * clip is named after its hotbar slot.
 *
 *   special   8  (2 wind-up) Piercing Thrust, the longest and brightest thrust of all: drawn far back
 *                and low while the point gathers its glow, then the deepest lunge, the lance driven out
 *                in the right hand alone, held by the very butt, a great barbed lance of white light far
 *                out past the point with rings of force opening round it, as far as a frame of its view
 *                has room for; its tail runs up after its head as it goes
 *   q         7  (1 wind-up) Sweeping Strike: crouched deep, one knee all but on the floor, the haft
 *                swung round at shin height through 200 degrees in front of them, driving a low wave of
 *                dust and wind before it over the floor, its foot edged in violet: nothing above their
 *                knees, where Haft Sweep of the combo hangs its crescent at their chest
 *   e        12  (1 wind-up) Vault Strike, a pole-vault, long and low: a stride into it and the butt
 *                of the lance rammed into the floor, the lance bending double as they hang from it,
 *                then springing straight under them as they swing up feet first and over, their legs
 *                cutting a great arc of wind, stretched out along the way they fly; the lance is pulled
 *                through overhead and driven down with them in a tall crescent, its point into the
 *                floor as they land (the seventh frame), in a ring of rolling dust with a violet edge.
 *                The game carries them over the floor and up in an arc of its own (game/flight.ts,
 *                `leap`), so it plays in place, but for the butt: that stands on the floor below them.
 *   r        10  (1 wind-up) Wyrm's Reach: sunk low with the lance drawn back, energy drawn in to
 *                their hands, then the lance swept up off the floor and thrust as high as one arm goes,
 *                held by the butt so that all of it towers over them, back arched over a wide stance;
 *                light runs from their hand up the haft, energy coiling round it, and bursts out past
 *                the point, cape and hair streaming, a gust and a ring rolling off the floor. The giant
 *                lance of light it leaves is the game's to draw, for as long as it lasts.
 *   ult      12  (2 wind-up) Skewer: the lance couched low under his arm, a deep crouch while the
 *                energy gathers, then a charge in long bounding strides inside a giant spearhead of
 *                light, its flanks sweeping back past him on both sides, crisp violet echoes of his
 *                silhouette a stride apart behind him, a great burst and a bright ring at the
 *                point, and a skidding stop. The server moves him, so it plays in place.
 *   cast      8  (2 wind-up) role skills (Bloodrush, Second Wind) and the Elixir: the lance
 *                lifted upright beside his shoulder, spun once level round his hips and planted
 *                upright beside him, a flare of violet rays behind him and a burst round him
 *
 * The poses build on the battle stance (moves-core.ts READY); each clip starts from it
 * (`fromReady`) and its last frames ease back into it (`settle`), so the loop takes over smoothly.
 */
import type { RGB, Vec } from '../../paint.js';
import { DUST, DUST_DARK, glowLine, puff, starburst } from '../fx.js';
import { scanPoly } from '../raster.js';
import { add3, type ChibiPose, clamp, dot3, type FxContext, len3, lerp, mul3, norm3, pose, rad, solveRig, sub3, type V3 } from '../rig.js';
import { BUTT_U, DRAGOON, type VaultPose } from './design.js';
import { type Band, both, forceRings, fromReady, gust, headUp, heat, READY, RING_VIOLET, type Room, settle, sliver, thrustLine, withExtra } from './moves-core.js';

const S = READY;
const BUILD = DRAGOON.build;
const W = DRAGOON.weapon;
const TIP = W.tip ?? W.reach[1];

// ── Effects of the skills' own ───────────────────────────────────────────────────────────────

const FURROW: RGB = [62, 54, 50];

/**
 * A skid (strength k): furrows ploughed behind his boots, a bank of dust and grit thrown up ahead
 * of them.
 */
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
        const r = (3.4 - i * 0.7) * (0.6 + 0.5 * k);
        puff(x.c, p[0], p[1] - r * 0.7 - i, r, i % 2 ? DUST_DARK : DUST, 0.6 * k);
      }
      for (let i = 0; i < 7; i++) {
        const p = x.proj([g[0] + 4 + hash(i, s + 80) * 13 * k, hash(i, s + 81) * 10 * k, g[2] + (hash(i, s + 82) - 0.5) * 6]);
        const col: RGB = i % 3 === 0 ? x.aura.core : i % 3 === 1 ? DUST : DUST_DARK;
        x.c.glow(p[0], p[1], col, 0.95 * k);
        x.c.glow(p[0] + 1, p[1], col, 0.7 * k);
      }
    }
  };

/**
 * A level ring of violet wind swept round him by the lance's head (strength k): from `from` to
 * `to` degrees round him (as the engine's `fx.ring`: 90 his right, 0 ahead, in the turn-0 frame)
 * at `height` above the floor, beyond the lance’s `reach`, a crescent over half its radius
 * deep that thickens and brightens toward its head. Its outer rim is the pale lilac edge, then a
 * band of violet, then the core colour fading inward; only the head's leading edge is white. The
 * half behind him goes under the figure. It stops at the floor.
 */
const ringArc =
  (from: number, to: number, height: number, reach = TIP + 4, k = 1) =>
  (x: FxContext): void => {
    const { c, aura, rig } = x;
    const turn = x.rig.pose.turn ?? 0;
    const centre: V3 = [rig.pelvis.o[0], height, rig.pelvis.o[2]];
    const n = Math.max(2, Math.ceil(Math.abs(to - from) / 5));
    const dirs: V3[] = [];
    for (let i = 0; i <= n; i++) {
      const a = (((from + ((to - from) * i) / n) - turn) * Math.PI) / 180;
      dirs.push([Math.cos(a), 0, Math.sin(a)]);
    }
    const radius = reach * 1.22;
    const thick = radius * 0.58;
    const bands: [number, number, RGB, number][] = [
      [0, 0.1, aura.edge, 0.95],
      [0.1, 0.4, RING_VIOLET, 0.78],
      [0.4, 0.75, aura.core, 0.45],
      [0.75, 1, aura.core, 0.16],
    ];
    const at = (d: V3, r: number): Vec => {
      const p = add3(centre, d, r);
      return x.proj(p[1] < 0.5 ? [p[0], 0.5, p[2]] : p);
    };
    for (let i = 0; i < n; i++) {
      const k0 = i / n;
      const k1 = (i + 1) / n;
      const th = (q: number): number => thick * Math.pow(Math.sin((Math.min(1, q * 1.08) * Math.PI) / 2), 0.9);
      const fade = k * (0.3 + 0.7 * Math.pow(k1, 1.1));
      const da = dirs[i] as V3;
      const db = dirs[i + 1] as V3;
      const under = x.depth(add3(centre, add3(da, db), radius / 2)) < x.depth(centre) - 1;
      for (const [f0, f1, col, a] of bands) {
        const quad = [at(da, radius - f0 * th(k0)), at(db, radius - f0 * th(k1)), at(db, radius - f1 * th(k1)), at(da, radius - f1 * th(k0))];
        scanPoly(quad, c.w, c.h, (px, py) => c.glow(px, py, col, a * fade, under));
      }
      // A white line along the leading edge of its head.
      if (k1 > 0.86) glowLine(c, at(da, radius), at(db, radius), aura.hot, k * 0.9 * (k1 - 0.86) / 0.14, under);
    }
  };

// ── Piercing Thrust ──────────────────────────────────────────────────────────────────────────

// Drawn right back: the right hand far behind them and high on the haft, so the point comes in
// close in front of their lead hip and the butt reaches far behind, the haft canted across them so
// toward the viewer its length and point still show; all their weight over the back foot. Then the
// lunge drives it out in the right hand alone, held by the very butt, so all of its length lies out
// ahead of them: the right shoulder thrown forward, the left arm flung back, the body laid out flat
// over the longest stride they have and the face clear above it. It points straight down the lane it
// strikes, not across it, so coming at the viewer and going away the light runs down that lane too.
const P_DRAW = pose(S, { x: -10, y: 11, lean: -6, twist: 38, head: headUp(-6, 4), look: -8, footF: [-18, 0, 5.2], footB: [7, -1, 5.6], handF: [-16, 14, 9], weapon: 82, yaw: -30, big: 1.1, grip: 14, grip2: 32, wind: 0.3, lift: 0.2, sway: 0.3, face: 'grit', fx: { rune: 0.6, aura: 0.3, dust: 0.4 } });
const P_COIL = pose(P_DRAW, { x: -12, y: 14, lean: -8, twist: 42, head: headUp(-8, 4), handF: [-17, 15, 9], weapon: 80, big: 1.15, wind: 0.35, lift: 0.4, phase: 0.1, fx: { rune: 1, aura: 0.7, wisps: 0.72 } });
const P_LUNGE = pose(S, { x: 14, y: 16, lean: 40, twist: -26, head: headUp(40, -2), look: 14, footF: [-15, 0, 5], footB: [33, 0, 6], handF: [18, 10, 5], handB: [-15, 5, 14], elbowB: [-0.6, 0.6, 0.6], weapon: 79, yaw: -4, big: 1.35, grip: -30, wind: 1.1, lift: 0.16, phase: 0.3, face: 'shout', fx: { rune: 1, aura: 0.6, dust: 1, speed: 1 } });
const P_MID = pose(P_LUNGE, { x: 9, y: 13, lean: 26, twist: -8, head: headUp(26), look: 4, footB: [25, -2, 6], handF: [10, 12, 6], handB: [-10, 9, 13], big: 1.28, grip: -18, wind: 0.9, lift: 0.3, phase: 0.2, fx: { rune: 1, aura: 0.7, dust: 0.7, speed: 0.7 } });

/**
 * Where the light of it starts, at their hands, and how far out over the floor it runs. The lane it
 * strikes, 8 tiles of it, the world shows (duelFx.ts): this is the lance's own light, no longer than
 * it is because it points one of four ways, and beside a thrust between two of them a long one would
 * be a second lance, along a lane where nothing is struck.
 */
const P_FROM = 30;
const P_TO = 170;
/** How far down and up the screen it runs, coming at the viewer or going away. */
const P_ROOM: Room = { down: 120, up: 160 };
/** Seen at less than this much of its length it turns toward straight ahead (see `thrustLine`): it would else end well off the line it strikes. */
const P_LEAST = 0.92;
/** Its rings: how far along it each lies and how big it is, largest at the shoulders of the blade. */
const P_RINGS = [[0.1, 14], [0.22, 20], [0.35, 27], [0.49, 36], [0.64, 47], [0.84, 30]] as const;

/** How far up the light its tail has run by the time it is `k` spent. */
const spent = (k: number): number => 0.8 * k;

/**
 * The great lance of light Piercing Thrust drives out along the lance's line, held as in pose `p`,
 * out to `end` pixels: a slender shaft of light sheathing the haft, then a blade `wide` to either
 * side at its shoulders with two barbs swept back from them, drawing out to a long needle point.
 * White-hot through most of its breadth, a pale lilac and a violet rim round that and a glow in the
 * air beyond them, with a long glint of light across the point while it is fresh. `k` is how far
 * spent it is (0 just launched, 1 gone): its tail runs up toward its point as it goes, drawn out to a
 * point of its own, and it narrows and cools from its rim inward and from its tail up, white to lilac
 * to violet, so it never greys. It never covers their head.
 */
const greatLance = (p: ChibiPose, k: number, end: number, wide: number): ((x: FxContext) => void) => {
  const line = thrustLine(p, P_FROM, end, P_LEAST, P_ROOM);
  return (x) => {
    const { c, aura } = x;
    const { s, d, L, seen, at, u } = line(x);
    const w = wide * clamp(0.62 + 0.38 * seen, 0.75, 1) * Math.pow(1 - k, 0.5);
    const under = x.behind(add3(at, u, 20));
    const neck = x.proj(x.rig.neck)[1];
    const hidden = (px: number, py: number): boolean => py < neck && c.opaque(px, py);
    const tail = spent(k);
    const strength = 1 - 0.3 * k * k;
    // How far it reaches to either side, `t` of the way along: the shaft, then the blade out of it.
    const shoulder = 0.62;
    const half = (t: number): number => {
      const q = (t - tail) / (1 - tail);
      if (q <= 0 || t >= 1) return 0;
      const shaft = w * 0.34 * Math.pow(Math.min(1, q * 2.4), 0.8);
      const blade = t < shoulder ? w * Math.pow(clamp((t - 0.44) / (shoulder - 0.44), 0, 1), 1.6) : w * Math.pow((1 - t) / (1 - shoulder), 1.15);
      return t < shoulder ? Math.max(shaft, blade) : blade;
    };
    // Its tail drawn out to a point, however far up the light it has run.
    const drawn = (t: number): number => (k ? Math.pow(clamp((t - tail) / 0.24, 0, 1), 0.8) : 1);
    const glow = 9;
    const E: Vec = [s[0] + d[0] * L, s[1] + d[1] * L];
    const m = w + glow + 2;
    for (let py = Math.floor(Math.min(s[1], E[1]) - m); py <= Math.max(s[1], E[1]) + m; py++) {
      for (let px = Math.floor(Math.min(s[0], E[0]) - m); px <= Math.max(s[0], E[0]) + m; px++) {
        const rx = px + 0.5 - s[0];
        const ry = py + 0.5 - s[1];
        const t = (rx * d[0] + ry * d[1]) / L;
        const h = half(t) * drawn(t);
        if (h <= 0) continue;
        const r = Math.abs(rx * d[1] - ry * d[0]);
        if (r > h + glow * Math.min(1, h / 8) || hidden(px, py)) continue;
        const f = r / Math.max(0.8, h);
        // How hot it is here: violet where it leaves their hand, white from there on; its tail cools first.
        const q = (t - tail) / (1 - tail);
        const lit = clamp(q * 4.5, 0, 1) * Math.pow(1 - k, 0.7);
        const [col, a]: [RGB, number] = f < 0.5 * lit ? [aura.hot, 1] : f < 0.16 + 0.5 * lit ? [aura.edge, 1] : f < 0.86 ? [RING_VIOLET, 0.95] : f <= 1 ? [aura.core, 0.9] : [aura.core, 0.34 * (1 - (r - h) / glow)];
        c.glow(px, py, col, a * strength * clamp(0.5 + q * 3, 0, 1), under);
      }
    }
    // The barbs, swept back from the shoulders and out.
    for (const way of k < 0.6 ? [-1, 1] : []) {
      const path = Array.from({ length: 13 }, (_, j): Vec => {
        const q = j / 12;
        const t = Math.max(tail, shoulder + 0.05 - q * 0.24) * L;
        const r = way * w * (0.55 + 1.05 * Math.pow(q, 0.8));
        return [s[0] + d[0] * t - d[1] * r, s[1] + d[1] * t + d[0] * r];
      });
      sliver(x, path, (q) => w * 0.3 * Math.pow(1 - q, 0.8) * Math.min(1, 0.4 + q * 4), [[-1, 1, RING_VIOLET, 0.95], [-0.45, 0.45, k < 0.4 ? aura.hot : aura.edge, 1]], () => strength * (1 - k * 0.3), () => under);
    }
    // The glint across its point.
    if (k < 0.5) starburst(c, [E[0] - d[0] * 16, E[1] - d[1] * 16], 2.4 * (1 - k), aura.hot, aura.edge, 1 - k, under);
    // Lines of speed beside it.
    for (let i = 0; i < 10; i++) {
      const side = (i % 2 ? 1 : -1) * (w * 1.1 + 6 + x.hash(i, 291) * 16);
      const t0 = lerp(tail, 0.75, x.hash(i, 292));
      const t1 = Math.min(0.97, t0 + 0.16 + x.hash(i, 293) * 0.22);
      const pt = (t: number, o = 0): Vec => [s[0] + d[0] * L * t - d[1] * (side + o), s[1] + d[1] * L * t + d[0] * (side + o)];
      glowLine(c, pt(t0), pt(t1), i % 3 ? RING_VIOLET : aura.hot, 0.95 * (1 - k), under);
      if (i % 2) glowLine(c, pt(t0 + 0.03, 1), pt(t1, 1), aura.core, 0.8 * (1 - k), under);
    }
  };
};
/** The thrust's great lance of light with the rings of force round it, `k` how far spent: each ring is gone soon after the light's tail has run through it. */
const lunge = (k: number): ((x: FxContext) => void) => both(greatLance(P_LUNGE, k, P_TO, 34), forceRings(P_LUNGE, k, P_FROM, P_TO, P_RINGS.filter(([t]) => t > spent(k) - 0.12), P_LEAST, P_ROOM));
const special: ChibiPose[] = [
  fromReady(P_DRAW, 0.88),
  P_COIL,
  withExtra(P_MID, both(greatLance(P_MID, 0, 130, 27), forceRings(P_MID, 0, P_FROM, 130, [[0.2, 16], [0.42, 24], [0.68, 34]], P_LEAST, P_ROOM))),
  withExtra(P_LUNGE, lunge(0)),
  withExtra(pose(P_LUNGE, { x: 15, y: 16.6, lean: 42, head: headUp(42, -2), big: 1.3, wind: 1.15, lift: 0.2, phase: 0.45, face: 'grit', fx: { rune: 1, aura: 0.45, dust: 0.7, speed: 0.6 } }), lunge(0.24)),
  withExtra(pose(P_LUNGE, { y: 15, lean: 36, head: headUp(36, -1), handF: [16, 11, 5], big: 1.22, wind: 0.95, lift: 0.2, phase: 0.6, face: 'grit', fx: { rune: 0.7, dust: 0.3 } }), lunge(0.52)),
  withExtra(pose(P_LUNGE, { x: 9, y: 11, lean: 21, twist: 4, head: headUp(21), look: 0, footB: [27, 0, 6], handF: [9, 13, 6], handB: [-7, 14, 12], weapon: 79, yaw: -10, big: 1.12, grip: -22, wind: 0.7, lift: 0.2, phase: 0.75, face: 'stern', fx: { rune: 0.4 } }), lunge(0.8)),
  settle(pose(P_LUNGE, { x: 9, y: 10, lean: 18, twist: 8, head: headUp(18), look: 0, footB: [24, 0, 6], handF: [4, 15, 6], handB: undefined, weapon: 74, yaw: -22, big: 1, grip: -16, grip2: 16 }), 0.8, { wind: 0.78, lift: 0.1, phase: 0.9, face: 'stern', fx: undefined }),
];

// ── Sweeping Strike ──────────────────────────────────────────────────────────────────────────

/** Dust in the light of the lance: the grey violet its shaded side takes, and the pale lip where it is lit. */
const DUST_VIOLET: RGB = [132, 108, 166];
const DUST_LIT: RGB = [232, 222, 214];
/** What the crest of a bank of dust is built of, from its foot up: how far in from its edge each puff lies, how high, how big, its colour and its strength. */
const CREST: readonly (readonly [number, number, number, RGB, number])[] = [
  [6, 2, 5.6, DUST_VIOLET, 0.8],
  [10, 6, 6, DUST_DARK, 0.6],
  [9, 11, 5.8, DUST, 0.72],
  [6, 16, 5.2, DUST, 0.8],
  [2, 19, 3.4, DUST_LIT, 0.72],
];

/**
 * A bank of dust rolling out over the floor like a breaker, no higher than their shins, with a sharp
 * violet edge along its foot. It runs over `n` steps of `t` from 0 to 1: `at` says where a point of it
 * lies (so far round, so far out, so high), `front` how far out its foot is, `fade` how strong it is and
 * `swell` how high it stands (0 to 1) and `lit` how white-hot its edge is; `edge` how strong that is,
 * where it is not as the dust, and `settled` how much of the skim of dust behind it is down yet. The
 * part farther from the viewer than they are goes under the figure.
 */
function bank(x: FxContext, n: number, o: { at: (t: number, r: number, h: number) => V3; front: (t: number) => number; fade: (t: number) => number; swell: (t: number) => number; lit: (t: number) => number; edge?: (t: number) => number; settled?: (t: number) => number }): void {
  const { c, aura, hash } = x;
  const { at, front, fade } = o;
  const mid = x.depth(x.rig.pelvis.o);
  const under = (p: V3): boolean => x.depth(p) < mid - 1;
  // The dust, farthest from the viewer first: the crest, built up from its shaded foot to a lit lip
  // curling over outward, and a skim of dust thinning away behind it, laid down once the crest has passed.
  const lumps: { p: V3; r: number; col: RGB; a: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const R = front(t);
    const a = fade(t);
    if (a <= 0.02) continue;
    const laid = o.settled?.(t) ?? 1;
    const swell = (0.72 + 0.28 * Math.sin(i * 0.9 + hash(i, 301) * 1.5)) * o.swell(t);
    for (const [j, [inward, up, size, col, s]] of CREST.entries()) {
      const w = hash(i, 310 + j);
      lumps.push({ p: at(t + (w - 0.5) / n, R - inward, 1 + up * swell), r: size * (0.75 + 0.45 * w) * (0.55 + 0.45 * swell), col, a: a * s });
    }
    for (let j = 0; j < 4; j++) {
      const w = hash(i, 320 + j);
      lumps.push({ p: at(t, R - 16 - j * 11 - w * 8, 2 + (4 - j) * 1.6 * w), r: 4.4 - j * 0.4, col: j % 2 ? DUST_VIOLET : DUST_DARK, a: a * laid * (0.34 - j * 0.07) });
    }
  }
  for (const q of lumps.sort((a, b) => x.depth(a.p) - x.depth(b.p))) {
    const p = x.proj(q.p);
    puff(c, p[0], p[1], q.r, q.col, q.a, under(q.p));
  }
  // Its violet edge along the floor.
  const edge = [[-7, -4, aura.core, 0.45], [-4, -1.5, RING_VIOLET, 0.85], [-1.5, 1.5, null, 1], [1.5, 4, RING_VIOLET, 0.85], [4, 6, aura.core, 0.5]] as const;
  for (let i = 0; i < n; i++) {
    const [t0, t1] = [i / n, (i + 1) / n];
    const a = Math.min(1, (o.edge ?? fade)(t1) * 1.4);
    const behind = under(at(t1, front(t1), 0));
    for (const [r0, r1, col, s] of edge) {
      const quad = [at(t0, front(t0) + r0, 0), at(t1, front(t1) + r0, 0), at(t1, front(t1) + r1, 0), at(t0, front(t0) + r1, 0)].map(x.proj);
      scanPoly(quad, c.w, c.h, (px, py) => c.glow(px, py, col ?? heat(x, o.lit(t1)), a * s, behind));
    }
  }
}

/** How far out the lance's head runs in the sweep. */
const HEAD_OUT = 100;

/**
 * The wave Sweeping Strike drives out over the floor, from `from` to `to` degrees round them (as
 * `sweepSheet`: 0 ahead, 90 their right, in the turn-0 frame), strength k: the bank of dust rolling
 * outward, `out` pixels out where it has run longest and still close behind the lance's head where it
 * has just been raised, with streaks of wind racing round inside it. It grows fainter toward where the
 * sweep began, as every trail does.
 */
const breaker =
  (from: number, to: number, out: number, k: number) =>
  (x: FxContext): void => {
    const { c, aura, rig, hash } = x;
    const turn = rig.pose.turn ?? 0;
    const g = rig.pelvis.o;
    const sweep = Math.abs(to - from);
    const at = (t: number, r: number, h: number): V3 => {
      const a = ((from + (to - from) * t - turn) * Math.PI) / 180;
      return [g[0] + Math.cos(a) * r, h, g[2] + Math.sin(a) * r];
    };
    const open = (t: number): number => clamp(((1 - t) * sweep) / 60, 0, 1);
    const front = (t: number): number => HEAD_OUT + (out - HEAD_OUT) * (1 - (1 - open(t)) ** 2);
    const trail = (t: number): number => k * (0.06 + 0.94 * t);
    // The dust has yet to rise right behind the head, where the edge is at its brightest.
    const fade = (t: number): number => trail(t) * clamp((1 - t) * sweep * 0.12, 0, 1);
    bank(x, Math.max(6, Math.ceil(sweep / 2.5)), { at, front, fade, swell: (t) => (0.5 + 0.5 * open(t)) * Math.min(1, t * 5 + 0.3), lit: (t) => k * Math.pow(t, 1.3), edge: trail, settled: (t) => clamp(((1 - t) * sweep - 12) / 30, 0, 1) });
    // The wind inside it: streaks low over the floor, each brightest at its head.
    for (let j = 0; j < 9; j++) {
      const head = 0.94 - 0.8 * hash(j, 331);
      const long = 0.16 + 0.2 * hash(j, 332);
      const r = 0.42 + 0.5 * hash(j, 333);
      const h = 3 + 9 * hash(j, 334);
      let prev: Vec | null = null;
      for (let i = 0; i <= 12; i++) {
        const q = i / 12;
        const t = head - long * (1 - q);
        if (t < 0) continue;
        const p3 = at(t, front(t) * r, h);
        const p = x.proj(p3);
        const under = x.depth(p3) < x.depth(g) - 1;
        if (prev) {
          glowLine(c, prev, p, q > 0.6 ? aura.hot : RING_VIOLET, fade(head) * q, under);
          if (j % 3 === 0) glowLine(c, [prev[0], prev[1] + 1], [p[0], p[1] + 1], aura.core, fade(head) * q * 0.7, under);
        }
        prev = p;
      }
    }
  };

/**
 * The sweep: down on one knee over a long, low base, the body bent far forward and the haft held level
 * just off the floor in both hands, its head out at shin height, so it takes the legs from under
 * whoever stands there; `sweep` is where the head points, in degrees round them in the turn-0 frame
 * (90 their right, 0 ahead, -90 their left). The body turns into it and the haft's yaw does the rest; the
 * head turns back against the body's turn, so they keep their face to the viewer, looking along the
 * sweep.
 */
const sweepPose = (sweep: number, turn: number, over: Partial<ChibiPose> = {}): ChibiPose =>
  pose(S, {
    x: 0,
    y: 19,
    lean: 36,
    twist: (sweep - turn) * 0.16,
    turn,
    head: headUp(38, -4),
    look: 6 - turn * 0.9,
    kneel: 'F',
    footF: [-21, 0, 9],
    footB: [21, 0, 11],
    handF: [6, 18, 8],
    elbowF: [-0.2, -0.2, 1],
    elbowB: [-0.2, -0.2, 1],
    weapon: 93,
    roll: 0,
    yaw: sweep - turn,
    big: 1.35,
    grip: -8,
    grip2: 15,
    wind: 0.8,
    flare: 0.7,
    face: 'shout',
    ...over,
  });

const q: ChibiPose[] = [
  // Wound up: sunk right down and coiled round to their right, the haft drawn back low behind them.
  fromReady(sweepPose(150, 50, { x: -4, y: 20, lean: 34, head: headUp(34, 0), twist: 30, handF: [-3, 19, 10], big: 1.15, wind: 0.3, flare: 0, sway: 0.5, face: 'grit', fx: { rune: 0.7 } }), 0.95),
  sweepPose(48, 18, { phase: 0.15, sway: 0.4, fx: { rune: 1, extra: breaker(130, 48, 150, 1) } }),
  sweepPose(-26, -14, { x: 3, phase: 0.3, wind: 1, sway: -0.3, fx: { rune: 1, extra: breaker(130, -26, 184, 1) } }),
  sweepPose(-98, -36, { phase: 0.45, wind: 1, flare: 1, sway: -0.7, fx: { rune: 1, extra: breaker(118, -98, 196, 1) } }),
  // Follow-through, the haft springing back a little off the end of its swing, the wave running out.
  sweepPose(-84, -34, { y: 18, lean: 32, head: headUp(32, -3), big: 1.24, phase: 0.6, wind: 0.7, flare: 0.8, sway: -0.7, face: 'grit', fx: { rune: 0.6, extra: breaker(70, -104, 200, 0.7) } }),
  settle(sweepPose(-84, -28, { y: 13, lean: 22, face: 'stern', wind: 0.4, flare: 0.3 }), 0.5, { turn: -14, big: 1.08, phase: 0.8, face: 'stern', fx: { extra: breaker(20, -108, 202, 0.36) } }),
  settle(sweepPose(-84, -28), 0.9, { turn: -3, big: 1, phase: 1, wind: 0.78, fx: undefined }),
];

// ── Vault Strike ─────────────────────────────────────────────────────────────────────────────

const deg = (r: number): number => (r * 180) / Math.PI;

/**
 * Sets the lance's angle and the right hand's place along it so that the lance runs through the
 * right hand where the pose puts it (`handF`) with its point at a point in hero space, the left
 * hand a little above the right: the landing drives the point into the floor this way.
 */
function pointAt(p: ChibiPose, at: V3): ChibiPose {
  const rig = solveRig(BUILD, p, W.grip2, W.haft);
  const d = sub3(at, rig.armR.end);
  const len = len3(d);
  const u = norm3(d);
  const flat = Math.hypot(u[1], u[2]) * (u[1] < 0 ? -1 : 1);
  const weapon = deg(Math.atan2(u[0], flat));
  const roll = u[1] < 0 ? deg(Math.atan2(-u[2], -u[1])) : deg(Math.atan2(u[2], u[1]));
  const grip = TIP * (p.big ?? 1) - len;
  return { ...p, weapon, roll, yaw: 0, grip, grip2: grip + 9 };
}

/** How far up the lance from the right hand the left holds it in the vault. */
const SPREAD = 11;

/** The lance's angles in a pose for it to point along `u` with its edge along `v` (unit, square to each other: see `weaponAxes`). */
function anglesOf(u: V3, v: V3): Pick<ChibiPose, 'weapon' | 'roll' | 'yaw'> {
  const th = Math.atan2(u[0], v[0]);
  const up = add3(mul3(u, Math.cos(th)), v, -Math.sin(th));
  const ahead = add3(mul3(u, Math.sin(th)), v, Math.cos(th));
  const roll = Math.atan2(up[2], up[1]);
  return { weapon: deg(th), roll: deg(roll), yaw: deg(Math.atan2(ahead[2] * Math.cos(roll) - ahead[1] * Math.sin(roll), ahead[0])) };
}

/** Which way the lance bows as it bends: ahead of them and a little out to their right, which carries its head clear of theirs to the left. */
const BELLY: V3 = [1, 0, 0.14];

/**
 * The lance as a vaulting pole: slanting up across them from its butt at `butt` (hero space), out to their
 * right, to its head up past their left shoulder, clear of their face in every view; the left hand above
 * the right, and the lance bent `bend` degrees between the right hand and the butt. The right hand is
 * where the pose puts it; how far up the lance it holds comes of how far off the butt is, as far as the
 * haft goes. The game carries them up and over in an arc (see `e`), so while the butt stands on the floor
 * it lies below their own ground point by as much as they are off the ground.
 */
function vaulted(p: ChibiPose, butt: V3, bend: number): VaultPose {
  const to = sub3(butt, solveRig(BUILD, p, W.grip2, W.haft).armR.end);
  const d = norm3(to);
  const b = norm3(add3(BELLY, d, -dot3(BELLY, d)));
  // The butt lies at the end of the arc's chord, which is turned off the lance's line at their hand by half the bend.
  const half = rad(bend) / 2;
  const [c, s] = [Math.cos(half), Math.sin(half)];
  const grip = clamp((len3(to) * half) / (s * (p.big ?? 1)) + BUTT_U, 0, 34 - SPREAD);
  return { ...p, ...anglesOf(add3(mul3(d, -c), b, -s), add3(mul3(b, c), d, -s)), grip, grip2: grip + SPREAD, bend };
}

/** Where the butt of a bending lance is, in hero space. */
function buttOf(p: VaultPose): V3 {
  const { weapon: w } = solveRig(BUILD, p, W.grip2, W.haft);
  const hold = Math.min(p.grip ?? 0, p.grip2 ?? 0);
  const th = Math.max(1e-3, rad(p.bend ?? 0));
  const r = (hold - BUTT_U) / th;
  return add3(add3(w.o, w.u, hold - r * Math.sin(th)), w.v, -r * (1 - Math.cos(th)));
}

/** Dust and a glint of light where the butt digs into the floor, strength k. */
const dig =
  (k: number) =>
  (x: FxContext): void => {
    const at = buttOf(x.rig.pose);
    const p = x.proj(at);
    const under = x.behind(at);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.08 + 0.84 * x.hash(i, 341));
      const r = (4 + 12 * x.hash(i, 342)) * (1.4 - 0.4 * k);
      puff(x.c, p[0] - Math.cos(a) * r * 1.3, p[1] - Math.sin(a) * r * 0.6 - 1, 3.6 - (i % 3) * 0.7, i % 3 === 0 ? DUST_VIOLET : i % 2 ? DUST_DARK : DUST, 0.75 * k, under);
    }
    starburst(x.c, p, 0.9 * k, x.aura.hot, x.aura.core, k, under);
  };

/**
 * An arc of wind cut round their right hand (strength k), from `from` to `to` degrees seen from their
 * right (0 ahead, 90 up, -90 down, -180 behind), `r` pixels out, in a plane turned `turn` degrees to their
 * left: a crescent white along its outer edge, violet within, deepest near its head. It lies under the
 * figure.
 */
const windArc =
  (from: number, to: number, r: number, turn: number, k: number) =>
  (x: FxContext): void => {
    const o = x.rig.armR.end;
    const n = Math.ceil(Math.abs(to - from) / 6);
    const [ahead, left] = [Math.cos(rad(turn)) * r, Math.sin(rad(turn)) * r];
    const path = Array.from({ length: n + 1 }, (_, i): Vec => {
      const a = rad(lerp(from, to, i / n));
      return x.proj([o[0] + Math.cos(a) * ahead, o[1] + Math.sin(a) * r, o[2] - Math.cos(a) * left]);
    });
    const wide = Math.min(13, 0.12 * rad(Math.abs(to - from)) * r);
    const half = (t: number): number => wide * Math.pow(Math.sin(Math.PI * Math.pow(t, 1.5)), 0.8);
    // Seen from behind it goes round the other way, and its outer edge lies on the other side of its path.
    const way = (x.cam.view === 'back' ? -1 : 1) * (x.cam.view === 'side' ? 1 : Math.sign(turn));
    const bands: Band[] = [[-1, -0.35, x.aura.core, 0.3], [-0.35, 0.2, x.aura.core, 0.65], [0.2, 0.62, RING_VIOLET, 0.9], [0.62, 1, heat(x, k), 1]];
    sliver(x, path, half, bands.map(([p, q, col, a]) => (way > 0 ? [p, q, col, a] : [-q, -p, col, a])), (t) => k * (0.35 + 0.65 * Math.pow(t, 0.7)), () => true);
  };

/**
 * The wind of their legs as they swing up and over: round to their left, as the legs go, so that it shows
 * beside the body, not behind the arms, toward the viewer and away.
 */
const swingArc = (from: number, to: number, r: number, k: number): ((x: FxContext) => void) => windArc(from, to, r, 42, k);

/** Where the point strikes the floor on landing (a little under it: it bites in), and the middle of the burst round it. */
const STRIKE: V3 = [27, -7, 9];
const BURST: V3 = [12, 0, 4];

/** The ring of dust thrown up all round as they land, its foot `r` out and standing `high` (0 to 1), strength k. */
const landing = (r: number, high: number, k: number) => (x: FxContext): void =>
  bank(x, 96, {
    at: (t, out, h) => [BURST[0] + Math.cos(t * Math.PI * 2) * out, h, BURST[2] + Math.sin(t * Math.PI * 2) * out],
    front: () => r,
    fade: () => k,
    swell: () => high,
    lit: () => k,
    // Hardly any of it lies inside the ring: under the figure it would only darken the floor.
    settled: () => 0.3,
  });

/** Blades of light flung out along the floor from where the point struck, out to `r` (strength k): every other one shorter. */
const flare =
  (r: number, k: number) =>
  (x: FxContext): void => {
    const o: V3 = [STRIKE[0], 0, STRIKE[2]];
    const n = 14;
    for (let i = 0; i < n; i++) {
      const th = ((i + 0.35 * x.hash(i, 261)) / n) * Math.PI * 2;
      const out: V3 = [Math.cos(th), 0, Math.sin(th)];
      const len = r * (i % 2 ? 0.66 : 1) * (0.86 + 0.14 * x.hash(i, 262));
      const path = Array.from({ length: 9 }, (_, j) => x.proj(add3(o, out, lerp(10, len, j / 8))));
      sliver(x, path, (t) => 4 * Math.pow(Math.min(1, t * 4), 0.7) * Math.pow(1 - t, 0.8), [[-1, -0.4, x.aura.core, 0.8], [-0.4, 0.4, x.aura.hot, 1], [0.4, 1, RING_VIOLET, 0.9]], (t) => k * (1 - 0.5 * t), () => true);
    }
  };

/** The glint where the point bites into the floor, `size` big. */
const bite = (size: number) => (x: FxContext): void => {
  const o: V3 = [STRIKE[0], 0, STRIKE[2]];
  starburst(x.c, x.proj(o), size, x.aura.hot, x.aura.edge, 1, x.behind(o));
};

// The plant: a last long stride into it, both arms thrown up, the butt rammed into the floor ahead of
// them, the lance standing tall over them.
const E_PLANT = vaulted(pose(S, { x: -6, y: 8, lean: -4, twist: 4, head: headUp(-4, -4), look: 0, footF: [-24, -4, 5], footB: [13, 0, 5.6], handF: [17, 1, -6], big: 1.3, wind: 0.9, lift: 0.1, face: 'grit' }), [27, -4, 20], 16);
// The spring: hanging from the lance as it bends double under them, chest and hips thrown forward,
// the right knee driven up, the left leg trailing.
const E_HANG = vaulted(pose(S, { x: -8, y: 4, lean: -26, tilt: 8, twist: 6, head: headUp(-26, -4), look: 0, footF: [17, -26, 4], footB: [-22, -10, 6], handF: [18, 1, -6], big: 1.36, wind: 0.6, lift: -0.2, phase: 0.15, face: 'shout' }), [-28, -24, 24], 84);
// Up and over: swung up feet first, higher than their head and out to their left, their back to the
// floor, the lance springing straight under them.
const E_SWING = vaulted(pose(S, { x: 2, y: -14, lean: -62, tilt: 20, twist: 6, head: headUp(-62, -2), look: 0, footF: [20, -60, -16], footB: [24, -70, 27], handF: [18, 4, -4], big: 1.36, wind: 0.3, lift: -0.6, phase: 0.3, face: 'shout' }), [-42, -38, 22], 58);
// Over the top: stretched out along the way they fly, feet first, the lance let go of the floor and
// trailing under and behind them.
const E_OVER = vaulted(pose(S, { x: 4, y: -20, lean: -60, tilt: 16, twist: 6, head: headUp(-60, 0), look: 0, footF: [31, -50, -12], footB: [29, -42, 25], handF: [13, 11, -4], big: 1.36, wind: 0.6, lift: -0.4, phase: 0.45, face: 'grit' }), [-62, 0, 34], 20);
// Pulled through: the lance heaved up high at their right in one hand, its head swinging over and down,
// the left arm flung out ahead.
const E_HEAVE = pose(S, { x: 6, y: -8, lean: -14, twist: 20, head: headUp(-14, 2), look: -8, footF: [2, -23, 5.4], footB: [20, -20, 5.4], handF: [-7, -13, 14], handB: [15, 1, 8], weapon: 40, roll: 20, yaw: 0, big: 1.34, grip: -10, wind: 0.8, lift: 0.3, phase: 0.6, face: 'shout' });
// Driven down: the whole of them behind the point, dropping onto it.
const E_DROP = pointAt(pose(S, { x: 6, y: -2, lean: 22, twist: 6, head: headUp(22, 0), look: -4, footF: [-10, -13, 6], footB: [15, -9, 6.5], handF: [3, 0, 13], big: 1.34, wind: 1.1, lift: 0.35, phase: 0.7, face: 'shout' }), [48, 4, 8]);
const E_STRIKE = pointAt(pose(S, { x: 6, y: 18, lean: 28, twist: 2, head: headUp(28, -2), look: -4, footF: [-14, 0, 7], footB: [16, 0, 7.5], handF: [-1, 8, 12], big: 1.28, wind: 0.9, lift: 0.3, phase: 0.8, face: 'shout' }), STRIKE);

const e: ChibiPose[] = [
  pose(E_PLANT, { fx: { rune: 0.7, aura: 0.4, dust: 1, speed: 0.7, extra: dig(1) } }),
  pose(E_HANG, { fx: { rune: 0.8, aura: 0.5, extra: both(dig(0.9), swingArc(-170, -44, 58, 0.85)) } }),
  pose(E_SWING, { fx: { rune: 1, aura: 0.5, extra: swingArc(-165, 34, 56, 1) } }),
  pose(E_OVER, { fx: { rune: 1, aura: 0.5, extra: swingArc(-140, 8, 58, 0.75) } }),
  pose(E_HEAVE, { fx: { rune: 1, aura: 0.6 } }),
  pose(E_DROP, { fx: { rune: 1, aura: 0.7, smear: { from: -46, reach: 1.08, width: 0.62 }, way: { front: -1, back: 1 } } }),
  // The landing: the point driven into the floor, crouched over it, in a ring of dust.
  pose(E_STRIKE, { fx: { rune: 1, aura: 0.8, extra: both(flare(96, 1), landing(56, 1, 1), bite(2)) } }),
  pose(E_STRIKE, { y: 18.5, big: 1.22, wind: 0.8, lift: 0.3, phase: 0.9, fx: { rune: 0.9, aura: 0.5, extra: both(flare(100, 0.6), landing(82, 1, 0.95), bite(1)) } }),
  pose(E_STRIKE, { y: 17, lean: 27, head: headUp(27, -2), big: 1.16, wind: 0.6, lift: 0.3, phase: 1, face: 'grit', fx: { rune: 0.6, extra: landing(98, 0.8, 0.66) } }),
  settle(E_STRIKE, 0.5, { weapon: 104, roll: 0, yaw: -22, big: 1.08, grip: -8, grip2: 12, wind: 0.6, lift: 0.2, phase: 1.1, face: 'stern', fx: { extra: landing(106, 0.55, 0.32) } }),
  settle(E_STRIKE, 0.78, { weapon: 74, roll: 0, yaw: -38, big: 1, grip: -8, grip2: 14, wind: 0.72, lift: 0.1, phase: 1.2, fx: undefined }),
  settle(E_STRIKE, 0.94, { weapon: 58, roll: 0, yaw: -44, big: 1, grip: -8, grip2: 14, wind: 0.78, lift: 0.05, phase: 1.3, fx: undefined }),
];

// ── Wyrm's Reach ─────────────────────────────────────────────────────────────────────────────

/** The lance's axis on screen: the point `u` along it from the right hand's rest grip. */
const along = (x: FxContext, u: number): Vec => x.proj(add3(x.rig.weapon.o, x.rig.weapon.u, u));

/**
 * The light running up the lance from their hand, `run` of the way to the point (1 there), strength k: a
 * white-hot sheath round the haft in a violet glow, swelling toward its head, where a knot of light
 * leads it up. It lies over the lance and whatever is behind that.
 */
const surge =
  (run: number, k: number) =>
  (x: FxContext): void => {
    const from = x.rig.pose.grip ?? 0;
    const to = lerp(from + 6, TIP, run);
    const n = 16;
    const path = Array.from({ length: n + 1 }, (_, i) => along(x, lerp(from, to, i / n)));
    // Going away from the viewer, its foot is hidden behind their head.
    // Once it is all the way up it ends in a point, as the steel does.
    const point = (t: number): number => (run < 1 ? 1 : Math.min(1, Math.sqrt((1 - t) * 5)));
    const crown = x.proj(x.rig.head.o)[1] - 16;
    const under = (i: number): boolean => x.cam.view === 'back' && (path[i] as Vec)[1] > crown;
    sliver(x, path, (t) => (3 + 4.5 * t) * point(t), [[-1, -0.5, x.aura.core, 0.5], [-0.5, 0.5, RING_VIOLET, 0.95], [0.5, 1, x.aura.core, 0.5]], (t) => k * (0.5 + 0.5 * t), under);
    // As it goes out its white cools to violet: thinned over the dark haft it would only turn it grey.
    sliver(x, path, (t) => (1.1 + 1.9 * t) * point(t), [[-1, 1, heat(x, k), 1]], (t) => Math.min(1, 1.6 * k) * (0.85 + 0.15 * t), under);
    if (run < 1) {
      const p = path[n] as Vec;
      puff(x.c, p[0], p[1], 9, x.aura.core, 0.4 * k);
      puff(x.c, p[0], p[1], 5.5, x.aura.edge, 0.7 * k);
      starburst(x.c, p, 1.1, x.aura.hot, x.aura.edge, k);
    }
  };

/**
 * The light bursting out past the point as it gets there, strength k: a long blade of it `out` pixels
 * past the steel with two wings swept back from its foot, a star on the point and slivers of light
 * thrown out round it. Only the first breath of the giant lance: that is the game's own to draw, for as
 * long as it lasts.
 */
const outburst =
  (out: number, k: number) =>
  (x: FxContext): void => {
    const a = along(x, TIP - 16);
    const b = along(x, TIP);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    // Seen near end on the lance shows short, but the burst does not.
    const d: Vec = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    // It cools from white to violet as it goes, and only then thins out.
    const bright = Math.min(1, 1.5 * k);
    const at = (s: number, r = 0): Vec => [b[0] + d[0] * s - d[1] * r, b[1] + d[1] * s + d[0] * r];
    for (let i = 0; i < 12; i++) {
      const th = ((i + 0.6 * x.hash(i, 351)) / 12) * Math.PI * 2;
      const [r0, r1] = [10 + 8 * (1 - k), (i % 2 ? 26 : 38) * (0.8 + 0.3 * x.hash(i, 352)) * (1.3 - 0.3 * k)];
      const ray = Array.from({ length: 6 }, (_, j): Vec => {
        const q = lerp(r0, r1, j / 5);
        return [b[0] + Math.cos(th) * q, b[1] + Math.sin(th) * q];
      });
      sliver(x, ray, (t) => 2 * Math.min(1, t * 3) * (1 - t), [[-1, 1, i % 2 ? RING_VIOLET : heat(x, k), 1]], () => bright, () => true);
    }
    for (const way of [-1, 1]) {
      const wing = Array.from({ length: 11 }, (_, j) => at(6 - 30 * (j / 10), way * (3 + 24 * Math.pow(j / 10, 0.8))));
      sliver(x, wing, (t) => 5.5 * Math.pow(1 - t, 0.8) * Math.min(1, 0.5 + t * 4), [[-1, 1, RING_VIOLET, 0.95], [-0.45, 0.45, heat(x, k), 1]], () => bright, () => false);
    }
    const blade = Array.from({ length: 21 }, (_, j) => at(lerp(-24, out, j / 20)));
    const half = (t: number): number => 9 * (t < 0.36 ? Math.pow(t / 0.36, 0.8) : Math.pow((1 - t) / 0.64, 0.9));
    sliver(x, blade, (t) => half(t) + 3.5 * Math.min(1, (1 - t) * 4), [[-1, 1, x.aura.core, 0.4]], () => bright, () => false);
    sliver(x, blade, half, [[-1, -0.62, x.aura.core, 0.95], [-0.62, -0.4, x.aura.edge, 1], [-0.4, 0.4, heat(x, k), 1], [0.4, 0.62, x.aura.edge, 1], [0.62, 1, x.aura.core, 0.95]], () => bright, () => false);
    if (k > 0.6) starburst(x.c, at(out * 0.12), 2.6 * k, x.aura.hot, x.aura.edge, k);
  };

/** Energy coiling up the lance round the light, as a wyrm winds up a tower: from their hand to `run` of the way to the point. */
const coil = (p: ChibiPose, run: number, k: number, spin: number): ChibiPose => {
  const { weapon: w } = solveRig(BUILD, p, W.grip2, W.haft);
  const from = p.grip ?? 0;
  return { ...p, fx: { ...p.fx, swirl: { k, spin, from: add3(w.o, w.u, from), to: add3(w.o, w.u, lerp(from + 14, TIP, run)), radius: 6, taper: 1.9, turns: 1.2 + 1.4 * run } } };
};

/** The wind of the lance swept up off the floor before them: it ends at the point, in the plane the lance lies in. */
const upsweep = (x: FxContext): void => {
  const { o, u } = x.rig.weapon;
  const d = sub3(add3(o, u, TIP - 6), x.rig.armR.end);
  windArc(-22, deg(Math.atan2(d[1], Math.hypot(d[0], d[2]))), len3(d), -deg(Math.atan2(d[2], d[0])), 1)(x);
};

// Sunk low over a long stride, the lance drawn back and down at their right hip, the energy drawn in to their hands.
const R_LOW = pose(S, { x: -5, y: 17, lean: 20, twist: 32, head: headUp(20, 4), look: -10, footF: [-20, 0, 6], footB: [16, 0, 7], handF: [-6, 19, 11], weapon: 104, roll: 0, yaw: 26, big: 1.1, grip: -8, grip2: 8, wind: 0.3, lift: 0.3, sway: 0.3, face: 'grit', fx: { rune: 0.6, aura: 0.6, wisps: 0.72, dust: 0.6 } });
// Swept up before them as they drive up off the floor, held out at the length of the arm.
const R_SWEEP = pose(S, { x: 4, y: 7, lean: 4, twist: -10, head: headUp(4, -2), look: 0, footF: [-20, 0, 6], footB: [19, 0, 7], handF: [17, 0, 13], handB: [-10, 10, 15], weapon: 52, roll: 14, yaw: 0, big: 1.28, grip: -22, wind: 0.8, lift: 0.1, phase: 0.1, face: 'shout', fx: { rune: 0.8, aura: 0.7, dust: 1, extra: upsweep } });
// Thrust up as high as the arm will go, at their right and held by the very butt, so that all of the
// lance towers over them: the back arched, the chest thrown out over a wide stance, the left fist flung
// down and back, cape and hair streaming in the wind of it.
const R_HIGH = pose(S, { x: 0, y: 5, lean: -14, twist: -42, head: headUp(-14, -14), look: 8, footF: [-20, 0, 7], footB: [19, 0, 8], handF: [20, -9, 9], handB: [-12, 8, 17], weapon: 24, roll: 27, yaw: 0, big: 1.4, grip: -26, wind: 1.2, lift: 0.3, phase: 0.2, face: 'shout' });

const r: ChibiPose[] = [
  fromReady(R_LOW, 0.92),
  R_SWEEP,
  withExtra(coil(pose(R_HIGH, { fx: { rune: 0.8, aura: 0.8, dust: 0.6 } }), 0.4, 0.9, 0), both(gust(0.1, 40), surge(0.34, 1))),
  withExtra(coil(pose(R_HIGH, { y: 4.4, wind: 1.25, lift: 0.5, phase: 0.32, fx: { rune: 0.9, aura: 0.9, dust: 0.6 } }), 0.75, 1, 0.3), both(gust(0.3, 48), surge(0.72, 1))),
  withExtra(coil(pose(R_HIGH, { y: 3.4, lean: -17, head: headUp(-17, -15), big: 1.4, wind: 1.35, lift: 0.5, phase: 0.44, fx: { rune: 1, aura: 1, dust: 0.8, shock: 0.25, shockAt: [0, 0, 0] } }), 1, 1, 0.6), both(gust(0.5, 56), surge(1, 1), outburst(44, 1))),
  withExtra(coil(pose(R_HIGH, { y: 4, lean: -16, head: headUp(-16, -15), big: 1.38, wind: 1.35, lift: 0.5, phase: 0.56, fx: { rune: 1, aura: 1, shock: 0.6, shockAt: [0, 0, 0] } }), 1, 0.8, 0.9), both(gust(0.75, 64), surge(1, 0.85), outburst(58, 0.86))),
  withExtra(pose(R_HIGH, { y: 5, big: 1.3, wind: 1.15, lift: 0.4, phase: 0.68, face: 'smirk', fx: { rune: 1, aura: 0.7, shock: 0.92, shockAt: [0, 0, 0] } }), both(gust(1, 70), surge(1, 0.6), outburst(50, 0.5))),
  // Brought down again to the guard, ahead of them and then across, clear of their face, the light
  // going out along it.
  settle(R_HIGH, 0.45, { handF: [15, 6, 11], handB: undefined, weapon: 62, roll: 10, yaw: 4, big: 1.2, grip: -18, wind: 0.95, lift: 0.25, phase: 0.8, face: 'stern', fx: { rune: 1, aura: 0.4, extra: surge(1, 0.6) } }),
  settle(R_HIGH, 0.75, { handB: undefined, weapon: 72, roll: 0, yaw: -26, big: 1.08, grip: -12, wind: 0.86, lift: 0.15, phase: 0.92, face: 'stern', fx: { rune: 0.9, aura: 0.2 } }),
  settle(R_HIGH, 0.94, { handB: undefined, big: 1.02, wind: 0.8, lift: 0.08, phase: 1.04, face: 'stern', fx: { rune: 0.8 } }),
];

// ── Skewer ───────────────────────────────────────────────────────────────────────────────────

/**
 * The charge: low, the lance couched under his right arm, the point forward and a little down,
 * turned a little across toward his left so that toward the viewer the lance still shows its
 * length down the screen.
 */
const COUCH: ChibiPose = pose(S, { x: 10, y: 6, lean: 31, twist: 14, head: headUp(31, 1), look: -4, handF: [0, 17, 6], weapon: 91, roll: 0, yaw: -10, grip: -20, grip2: 16, face: 'shout', wind: 1.2, lift: 0.1 });

/**
 * The prow of light he drives before him, the lance held as in pose `p` (strength k; `spin` winds
 * its streaks along, advance it frame by frame): a giant spearhead with its apex `ahead` pixels out
 * from his middle, `wide` to either side at its shoulders, its flanks sweeping back past him on
 * both sides and drawing out to points, so he rides in the hollow of it as behind the bow wave of a
 * ship. White-hot along its leading edges, violet within, a dart of white light down its middle from
 * the lance's point to the apex, streaks of light streaming back along its faces. It lies under
 * him, so he and the lance stay clear; coming at the viewer or going away it is drawn nearly as
 * long (`thrustLine`).
 */
const prow = (p: ChibiPose, k: number, spin: number, ahead = 214, wide = 50): ((x: FxContext) => void) => {
  const line = thrustLine(p, 4, ahead);
  return (x) => {
    const { c, aura } = x;
    const { s, d, L, seen } = line(x);
    const w = wide * clamp(0.7 + 0.3 * seen, 0.8, 1);
    const A: Vec = [s[0] + d[0] * L, s[1] + d[1] * L];
    // All of it by how far behind the apex: its shoulders, the notch he rides in, the tails' ends.
    const shoulder = L * 0.74;
    const notch = L * 0.68;
    const end = L + 74;
    const outer = (t: number): number => (t < shoulder ? w * (1 - Math.pow(1 - t / shoulder, 1.4)) : w * (1 + 0.2 * Math.pow((t - shoulder) / (end - shoulder), 1.6)));
    const inner = (t: number): number => (t < notch ? 0 : outer(t) * Math.pow((t - notch) / (end - notch), 0.5));
    const m = w * 1.25 + 2;
    // White-hot at full strength, violet as it gathers or fades.
    const hot = k > 0.8 ? aura.hot : RING_VIOLET;
    const B: Vec = [A[0] - d[0] * end, A[1] - d[1] * end];
    for (let py = Math.floor(Math.min(A[1], B[1]) - m); py <= Math.max(A[1], B[1]) + m; py++) {
      for (let px = Math.floor(Math.min(A[0], B[0]) - m); px <= Math.max(A[0], B[0]) + m; px++) {
        const rx = A[0] - px - 0.5;
        const ry = A[1] - py - 0.5;
        const t = rx * d[0] + ry * d[1];
        if (t < 0 || t > end) continue;
        const r = Math.abs(rx * d[1] - ry * d[0]);
        const o = outer(t);
        const i = inner(t);
        if (r > o || r < i) continue;
        // How far in from the leading edge, in pixels and as a share of what there is of it here.
        const e = o - r;
        const q = (o - r) / Math.max(1, o - i);
        const fade = k * (1 - 0.6 * Math.pow(t / end, 2));
        // The dart down the middle.
        const g = r / Math.max(0.5, 9 * Math.pow(Math.min(1, t / (L * 0.3)), 0.8) * Math.pow(clamp(1 - t / notch, 0, 1), 0.5));
        const [col, al]: [RGB, number] = g < 0.5 ? [hot, 1] : g < 1 ? [aura.edge, 0.95] : e < 2.4 ? [hot, 1] : e < 5 ? [aura.edge, 0.95] : q < 0.42 ? [RING_VIOLET, 0.9] : q < 0.74 ? [aura.core, 0.85] : [aura.core, 0.62];
        c.glow(px, py, col, al * fade, true);
      }
    }
    // Streaks streaming back along its faces, each a sliver keeping its share of the way out.
    for (let i = 0; i < 8; i++) {
      const way = i % 2 ? 1 : -1;
      const share = 0.3 + 0.5 * x.hash(i, 271);
      const from = lerp(0.12, 0.95, (x.hash(i, 272) + spin) % 1) * end;
      const path = Array.from({ length: 9 }, (_, j): Vec => {
        const t = Math.min(end, from + (j / 8) * 46);
        const r = way * lerp(inner(t), outer(t), share);
        return [A[0] - d[0] * t - d[1] * r, A[1] - d[1] * t + d[0] * r];
      });
      sliver(x, path, (t) => 1.7 * Math.pow(Math.min(1, t * 5), 0.7) * (1 - t), [[-1, 1, aura.hot, 0.9]], (t) => k * (1 - 0.6 * t), () => true);
    }
  };
};

/**
 * Crisp afterimages of his whole silhouette as painted (strength k): `n` copies trailing a stride
 * apart behind him on screen (however the charge runs in this view: foreshortened toward or away
 * from the viewer), each flat violet with a pale lilac rim round its outline, at about 55%, 35%
 * and 15%, so his ponytail, cape and couched lance read in every echo. Each shows only where it
 * sticks out past him and the nearer echoes, so they step back in clean layers; they lie under the
 * figure.
 */
const echoes =
  (k: number, n = 3, gap = 26) =>
  (x: FxContext): void => {
    const { c, cam, aura } = x;
    let v = cam.vec([-1, 0, 0]);
    const vl = Math.hypot(v[0], v[1]);
    const short = clamp(vl / 0.85, 0.45, 1);
    v = vl > 1e-3 ? [(v[0] / vl) * short, (v[1] / vl) * short] : [0, -short];
    const taken = new Uint8Array(c.w * c.h);
    const pts: number[] = [];
    for (let y = 0; y < c.h; y++) {
      for (let xx = 0; xx < c.w; xx++) {
        if (!c.opaque(xx, y)) continue;
        taken[y * c.w + xx] = 1;
        pts.push(xx, y);
      }
    }
    const strengths = [0.55, 0.35, 0.15];
    for (let i = 1; i <= n; i++) {
      const dx = Math.round(v[0] * gap * i);
      const dy = Math.round(v[1] * gap * i);
      const a = k * (strengths[i - 1] ?? 0.1);
      const inside = (px: number, py: number): boolean => c.opaque(px - dx, py - dy);
      const mine: number[] = [];
      for (let j = 0; j < pts.length; j += 2) {
        const px = (pts[j] as number) + dx;
        const py = (pts[j + 1] as number) + dy;
        if (px < 0 || py < 0 || px >= c.w || py >= c.h || taken[py * c.w + px]) continue;
        const rim = !inside(px - 1, py) || !inside(px + 1, py) || !inside(px, py - 1) || !inside(px, py + 1);
        c.glow(px, py, rim ? aura.edge : RING_VIOLET, rim ? Math.min(1, a * 1.3) : a, true);
        mine.push(py * c.w + px);
      }
      for (const m of mine) taken[m] = 1;
    }
  };

/** The blow at the end of the charge: the stride he strikes home in. */
const HOME = pose(COUCH, { x: 14, y: 5, lean: 34, head: headUp(34, 1), big: 1.35, footF: [-16, -8, 5], footB: [27, -2, 5], phase: 0.7 });
/** Where it lands: on the spearhead's middle line, just ahead of the lance's point. */
const struck = thrustLine(HOME, 4, 138);

/**
 * The burst as the charge strikes home (strength k), hanging where it landed: a ring of violet
 * energy thrown out to `r`, white at its front with violet fading in behind it, and slivers of
 * white light flung out through it, longer and shorter by turns; with a `star` it is still white
 * hot at its heart. It goes behind him, so it never crosses his face.
 */
const blow =
  (r: number, k: number, star = 0) =>
  (x: FxContext): void => {
    const { c, aura, hash } = x;
    const { s, d, L } = struck(x);
    // Nearer him coming at the viewer, where the frame would cut it off.
    const at = d[1] > 0 ? Math.min(L, (x.cam.ay + 24 - s[1]) / d[1]) : L;
    const p: Vec = [s[0] + d[0] * at, s[1] + d[1] * at];
    const band = 5 + r * 0.18;
    for (let dy = -Math.ceil(r) - 1; dy <= r + 1; dy++) {
      for (let dx = -Math.ceil(r) - 1; dx <= r + 1; dx++) {
        const f = r - Math.hypot(dx, dy / 0.9);
        if (f < 0 || f > band) continue;
        c.glow(p[0] + dx, p[1] + dy, f < 1.8 ? aura.hot : f < 4 ? aura.edge : f < band * 0.6 ? RING_VIOLET : aura.core, k * (f < 4 ? 0.95 : 0.8 * (1 - f / band)), true);
      }
    }
    for (let i = 0; i < 12; i++) {
      const th = ((i + 0.5 * hash(i, 281)) / 12) * Math.PI * 2;
      const r0 = r * 0.42;
      const r1 = r * (i % 2 ? 1.1 : 1.36) * (0.92 + 0.14 * hash(i, 282));
      const path = Array.from({ length: 8 }, (_, j): Vec => {
        const q = lerp(r0, r1, j / 7);
        return [p[0] + Math.cos(th) * q, p[1] + Math.sin(th) * q * 0.9];
      });
      sliver(x, path, (t) => 2.6 * Math.pow(Math.min(1, t * 3), 0.7) * (1 - t), [[-1, 0.2, aura.hot, 1], [0.2, 1, RING_VIOLET, 0.9]], () => k, () => true);
    }
    if (star > 0) starburst(c, p, star, aura.hot, aura.core, 1, x.behind(add3(x.tip, x.rig.weapon.u, 10)));
  };

/** One frame of the charge: a bounding stride (`over`), the prow of light before him with its streaks wound on to `spin`, his echoes behind. */
const charge = (over: Partial<ChibiPose>, spin: number, dust = 0): ChibiPose => {
  const p = pose(COUCH, { big: 1.3, ...over });
  return { ...p, fx: { rune: 1, aura: 0.45, speed: 0.6, dust, extra: both(prow(p, 1, spin), echoes(1)) } };
};

const ult: ChibiPose[] = [
  // Couched and crouching, drawn right back over his heels, the energy gathering round the point.
  fromReady(pose(COUCH, { x: -6, y: 13, lean: 20, twist: 26, head: headUp(20, 2), footF: [-18, 0, 5.2], footB: [11, 0, 5.6], handF: [-7, 17, 7], big: 1.08, face: 'grit', wind: 0.3, lift: 0.2, fx: { rune: 0.8, aura: 0.6, dust: 0.5 } }), 0.88),
  withExtra(pose(COUCH, { x: -9, y: 16, lean: 23, twist: 30, head: headUp(23, 2), footF: [-20, 0, 5.2], footB: [11, 0, 5.6], handF: [-8, 17.5, 7], big: 1.15, face: 'grit', wind: 0.4, lift: 0.4, phase: 0.1, fx: { rune: 1, aura: 1, dust: 0.8, wisps: 0.7 } }), prow(pose(COUCH, { x: -9, y: 16, lean: 23, twist: 30, handF: [-8, 17.5, 7], big: 1.15 }), 0.5, 0, 120, 24)),
  // Launch: the back leg drives off, the front knee comes through, the prow of light bursting open.
  ((p: ChibiPose): ChibiPose => ({ ...p, fx: { rune: 1, aura: 0.5, dust: 1, speed: 0.5, extra: both(prow(p, 0.9, 0.12, 180, 42), echoes(0.7, 2)) } }))(pose(COUCH, { x: 8, y: 7, lean: 33, head: headUp(33, 1), big: 1.25, footF: [-20, 0, 5], footB: [16, -7, 5], phase: 0.2 })),
  // The charge: long bounding strides, barely touching the floor, his echoes a stride apart behind him.
  charge({ y: 1, footF: [-18, -10, 5], footB: [26, -4, 5], phase: 0.3 }, 0.25),
  charge({ y: 6, footF: [12, -12, 5], footB: [8, 0, 5], lift: 0.15, phase: 0.4 }, 0.4, 0.7),
  charge({ y: 1, footF: [26, -4, 5], footB: [-18, -10, 5], phase: 0.5 }, 0.55),
  charge({ y: 6, footF: [8, 0, 5], footB: [12, -12, 5], phase: 0.6 }, 0.7, 0.7),
  // Skewered: a great burst of energy at the point, a white flash and a bright ring thrown out round it.
  { ...HOME, fx: { rune: 1, aura: 0.6, speed: 0.5, dust: 1, extra: both(prow(HOME, 0.85, 0.85), echoes(0.8), blow(38, 1, 3)) } },
  // The braced, skidding stop: the lead leg thrust far out, the body thrown back, the point still
  // up, the prow of light running on out ahead of him as it fades.
  withExtra(pose(S, { x: 12, y: 14, lean: -8, twist: 8, head: -1, look: -4, footF: [0, 0, 5.6], footB: [30, 0, 6], handF: [-3, 15, 8], weapon: 80, roll: 0, yaw: -22, big: 1.2, grip: -16, grip2: 18, face: 'grit', wind: -0.2, lift: 0.5, sway: 0.4, phase: 0.85, fx: { aura: 0.5, dust: 1, speed: 0.3 } }), both(skid(1.3), prow(HOME, 0.4, 0.95), blow(56, 0.75))),
  pose(S, { x: 10, y: 10, lean: 4, twist: 14, head: 1, footF: [-4, 0, 5.6], footB: [22, 0, 6], handF: [-3, 16, 7.5], weapon: 64, yaw: -38, big: 1.08, grip: -10, grip2: 16, face: 'stern', wind: 0.3, lift: 0.3, phase: 1, fx: { aura: 0.2, dust: 0.6, extra: skid(0.6) } }),
  settle(pose(S, { x: 6, y: 7, lean: 8, footF: [-8, 0, 5.4], footB: [16, 0, 5.8] }), 0.6, { phase: 1.1, fx: { extra: skid(0.2) } }),
  settle(pose(S, { x: 6, y: 7, lean: 8, footF: [-8, 0, 5.4], footB: [16, 0, 5.8] }), 0.92, { phase: 1.2 }),
];

// ── Cast ─────────────────────────────────────────────────────────────────────────────────────

/** Planted upright beside his right foot, his left fist raised, the energy bursting round him. */
const PLANTED: ChibiPose = pose(S, { x: 0, y: 4, lean: -4, twist: 4, head: -8, look: 4, footF: [-6, 0, 8], footB: [8, 0, 7.5], handF: [-11, 2, 13], handB: [2, -8, 15], weapon: 0, roll: -4, yaw: 0, grip: 10, face: 'shout', wind: 0.6, lift: 0.3, sway: -0.4 });

/**
 * The twirl: gripped at the middle of the haft in his right hand low in front of him, the lance
 * spun round level (`roll` 90 lays the haft's plane flat), so it sweeps round his hips and never
 * passes his face; `weapon` is where it points round him (0 his right, 90 ahead, 180 his left).
 * Its trail is a level violet ring (a ring's angles run the other way: 90 his right, 0 ahead)
 * from where the head was, `from`.
 */
const twirl = (weapon: number, from: number, over: Partial<ChibiPose> = {}): ChibiPose =>
  pose(S, { y: 7, lean: 4, twist: 6, head: headUp(4, 2), look: 0, handF: [8, 17, 5], handB: [-2, 13, 12], weapon, roll: 90, yaw: 0, grip: 4, face: 'grit', wind: 0.4, lift: 0.2, flare: 0.5, fx: { rune: 1, aura: 0.6, extra: ringArc(90 - from, 90 - weapon, 20, 58) }, ...over });

const cast: ChibiPose[] = [
  // Gather: the lance lifted upright beside his right shoulder, out past his head.
  fromReady(pose(PLANTED, { y: 7, lean: 4, head: headUp(4, 2), look: 0, handF: [-6, 6, 13], handB: [2, 14, 9], weapon: 8, roll: 10, grip: 2, face: 'grit', wind: 0.3, lift: 0.1, sway: 0, fx: { rune: 0.6, aura: 0.3 } }), 0.85),
  // The spin: once round, level, round his hips.
  twirl(150, 20, { phase: 0.1 }),
  twirl(300, 40, { y: 6, phase: 0.2, sway: -0.3 }),
  // Planted: the butt struck into the floor, a flare of violet rays behind him and a burst round him.
  pose(PLANTED, { phase: 0.3, fx: { rune: 1, aura: 1, circle: 1, impact: 1, impactAt: [-8, 2, 13], rays: { k: 1, at: 'body', n: 12 }, shock: 0.08, shockAt: [0, 0, 0], dust: 1, extra: gust(0.1, 24) } }),
  pose(PLANTED, { y: 4.7, lean: -6, head: -9, phase: 0.45, lift: 0.4, fx: { rune: 1, aura: 1, circle: 0.9, rays: { k: 0.5, at: 'body', n: 12, spin: 12 }, shock: 0.45, shockAt: [0, 0, 0], extra: gust(0.5, 24) } }),
  pose(PLANTED, { y: 4, lean: -5, head: -8, phase: 0.6, lift: 0.3, face: 'smirk', fx: { rune: 0.8, aura: 0.6, circle: 0.45, shock: 0.8, shockAt: [0, 0, 0], extra: gust(0.9, 24) } }),
  // Back into the stance: the haft swung down across him, the point out past his lead shoulder
  // clear of his face, then into the guard, the energy gone.
  settle(pose(PLANTED, { handB: undefined, handF: [-2, 15, 9], weapon: 64, roll: 0, yaw: -62, grip: -6, grip2: 14, face: 'stern' }), 0.45, { phase: 0.8, fx: { aura: 0.15 } }),
  settle(PLANTED, 0.92, { phase: 1, fx: undefined }),
];

/** The skill clips' poses, by clip: each weapon skill's clip is named after its hotbar slot. */
export const SKILL_MOVES = { special, q, e, r, ult, cast };

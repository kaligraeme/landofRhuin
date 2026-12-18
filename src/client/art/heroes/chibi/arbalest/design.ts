/**
 * The Arbalest, as a chibi: a compact, sturdy crossbowman with a tanned, weathered face, sharp
 * teal eyes, short ginger hair swept back off his brow and a short ginger beard, brass
 * goggles with amber lenses pushed up on his forehead, a weathered brown leather coat to
 * mid-thigh, belted and open over a teal padded jerkin, a steel pauldron on his leading
 * (left) shoulder, a bandolier of bolts across his chest, leather bracers and gloves, dark
 * trousers and heavy boots strapped with brass buckles. He carries a heavy crossbow: a dark walnut
 * stock with brass bands, a steel prod, a cocking lever along the fore-stock and a bolt with
 * orange fletching. His shots flash amber-orange with a white core and leave pale gold trails.
 * Everything here is data for the chibi engine (and his own gear in gear.ts); his moves are in
 * the moves-*.ts files beside it, and hero.ts puts him together.
 */
import { hex } from '../../paint.js';
import { strap } from '../back.js';
import { crossbow } from '../crossbow.js';
import type { ChibiDesign, FaceStyle, Lock } from '../design.js';
import { beard } from '../head.js';
import { collar, plates, skirt } from '../pieces.js';
import { flat, type Hit, type Mat, mat4 } from '../raster.js';
import type { Build } from '../rig.js';
import { buckles, goggles, type LeverSpec, withLever } from './gear.js';

// ── Palette (highlight, light, base, shadow, line) ───────────────────────────────────────────

// Tanned, a little weathered.
const SKIN = mat4('#f8d2ac', '#e6aa80', '#c4845c', '#8e5640', '#4e2618', 0.18);
// Ginger, worn as dark hair is (design `darkHair`): the clumps in a warm ginger, their lit sides a
// pale ginger with a near-white glint on the brightest, rust in their hollows and a deep brown line.
const HAIR = mat4('#fff49e', '#ffa13c', '#eb5622', '#9c2331', '#4b1128', -0.08);
// The beard a touch deeper than the hair on his head, so it reads as a beard and not as more of the face.
const BEARD = mat4('#ffbd4b', '#ec702f', '#b53729', '#711632', '#311128', -0.2);
// Weathered brown leather: the coat, its sleeves and its collar.
const COAT = { ...mat4('#ffd87a', '#d98742', '#924130', '#502139', '#200e21', -0.02), gain: 0.8 };
const COAT_EDGE = mat4('#c89464', '#9a6a44', '#6a4428', '#3a2414', '#170d06');
const COAT_SEAM = mat4('#4e321e', '#3c2616', '#2a1a0e', '#1e1209', '#170d06');
const COAT_IN = mat4('#6a4a34', '#4e3424', '#36221a', '#22150e', '#120a06');
// The padded jerkin under the coat, slate blue, quilted in bands.
const JERKIN = mat4('#b4fbfa', '#42c2ce', '#247386', '#21365d', '#111431', -0.05);
const JERKIN_SEAM = mat4('#46566e', '#3a4860', '#2c3646', '#1e2632', '#161c26');
// Darker, redder leather: the belt, the bracers and the lever's grip.
const STRAP = mat4('#8a5a3c', '#664028', '#462a1a', '#2a180e', '#140b05', -0.05);
// The bandolier, a warmer leather than the coat, so its strap shows crossing his back.
const BANDOLIER = mat4('#b87448', '#8e5232', '#663820', '#402212', '#1a0c06');
// Gloves in a darker, redder leather than the coat, with a tan highlight.
const GLOVE = mat4('#d4a878', '#9a5e3a', '#6e3e24', '#462414', '#1c0c06', -0.02);
const TROUSERS = mat4('#5a5e6c', '#3e424e', '#2a2d36', '#1a1c22', '#0b0c10', -0.08);
const BOOT = mat4('#b87a50', '#804331', '#462331', '#26132a', '#120918', -0.08);
const SOLE = mat4('#2e221c', '#221914', '#18110d', '#0e0a07', '#080504');
const BRASS = mat4('#fff2b8', '#f0c860', '#c0902c', '#7e5612', '#3a2606', 0.05);
const STEEL = { ...mat4('#e8ffff', '#a6d7e5', '#607cab', '#363764', '#161330', -0.1), clear: 1.2 };
const STEEL_EDGE = mat4('#eef0f6', '#c8ccd6', '#9298a8', '#5c6272', '#1c1e27', 0.05);
// Aged brass on the bracers' rims, duller than the buckles.
const BRONZE = mat4('#d8b070', '#a88040', '#7a5a28', '#4e3814', '#24180a');
// Deep amber glass in the goggles (a white glint is its highlight), on a dark leather strap.
const AMBER = mat4('#fffaf0', '#e88a20', '#c46a14', '#a04e0c', '#4a2204');
const GOGGLE_STRAP = mat4('#5a3a26', '#42281a', '#2e1a10', '#1e1008', '#0e0804');
// The crossbow: a warm walnut, its top edge catching the light, a mid-steel prod with a bright
// upper edge, a cream string, and an iron trigger and stirrup.
const WALNUT = mat4('#d49a62', '#a8683c', '#7a4424', '#4c2814', '#1e0c04', 0.05);
const PROD = mat4('#e8ecf4', '#a0a6b4', '#70768a', '#464b5c', '#1c1e27', -0.15);
const IRON = mat4('#a8acb8', '#7c8090', '#565a6a', '#363946', '#16181f');
// The cocking lever's arm, a brighter iron, so it shows when thrown.
const LEVER_IRON = mat4('#d0d4de', '#a0a4b2', '#707484', '#464a5a', '#16181f', 0.05);
const STRING = mat4('#e0d2b0', '#e0d2b0', '#e0d2b0', '#e0d2b0', '#e0d2b0');
// Bolts: pale ash shafts, steel heads, orange fletching.
const SHAFT = mat4('#c09a68', '#9a7448', '#6e5030', '#48331e', '#22160a');
const FLETCH = mat4('#ffc890', '#ff9440', '#d8601c', '#8a340c', '#401606', 0.05);
const BOLT_HEAD = mat4('#f2f4fa', '#c8ccd8', '#8e94a6', '#5a5f70', '#262833', 0.05);
// The belt's lower edge.
const BELT_EDGE = flat(hex('#1e120a'));

// ── Build: compact and sturdy, the Dark Knight's proportions ─────────────────────────────────

const BUILD: Build = {
  hip: 27,
  thigh: 12,
  shin: 12,
  ankle: 4,
  torso: 24,
  neck: 2,
  shoulder: 8.8,
  hipWidth: 4.4,
  shoulderDrop: 3.6,
  upperArm: 9,
  foreArm: 9,
  headUp: 12,
};

// ── Hair: short, swept back ──────────────────────────────────────────────────────────────────
// Short ginger hair combed straight back off a high brow and kept close to the skull: a lift at
// the front, its highest point, sweeping up and back over the brow; broad clumps lying flat back
// over the top, so the crown slopes down behind the lift; short sides lying back over the temples
// clear of the face; and two short points kicking out at the back of the head over short layers
// at the nape. No fringe, so the goggles pushed up on his forehead sit at the hairline over a
// clear band of brow.

const L = (yaw: number, pitch: number, dir: [number, number, number], len: number, w: number, curl?: [number, number, number], give?: number, belly?: number): Lock => ({ yaw, pitch, dir, len, w, curl, give, belly });

const LOCKS: Lock[] = [
  // The lift at the front: three broad clumps up off the brow and raked well back, curling over the top.
  L(-26, 50, [-0.8, 1, -0.15], 6.5, 4.4, [-0.9, -0.4, -0.05], 1.2, 0.4),
  L(2, 52, [-0.75, 1, 0], 7, 5, [-1, -0.45, 0], 1.2, 0.4),
  L(28, 50, [-0.8, 1, 0.15], 6.5, 4.4, [-0.9, -0.4, 0.05], 1.2, 0.4),
  // Lying flat back over the top, sloping down over the crown.
  L(-40, 70, [-1, 0, -0.12], 10, 4.4, [-0.1, -0.5, -0.05], 1.4, 0.3),
  L(10, 76, [-1, 0, 0], 11, 4.8, [-0.1, -0.55, 0], 1.4, 0.3),
  L(55, 70, [-1, 0, 0.12], 10, 4.4, [-0.1, -0.5, 0.05], 1.4, 0.3),
  // The short sides, combed back over the temples and lying close, clear of the face.
  L(78, 36, [-1, 0.1, 0.05], 8, 3.6, [-0.1, -0.3, -0.05], 0.8, 0.35),
  L(-78, 36, [-1, 0.1, -0.05], 8, 3.6, [-0.1, -0.3, 0.05], 0.8, 0.35),
  L(112, 42, [-1, 0, 0.1], 7.5, 3.8, [-0.1, -0.3, -0.05], 1, 0.3),
  L(-112, 42, [-1, 0, -0.1], 7.5, 3.8, [-0.1, -0.3, 0.05], 1, 0.3),
  // The swept clumps' ends kicking out back in points at the back of the head.
  L(160, 36, [-1, 0, 0.3], 6.5, 3.4, [-0.2, 0.25, 0.1], 1.6, 0.3),
  L(180, 42, [-1, 0.05, 0], 7, 3.6, [-0.2, 0.3, 0], 1.6, 0.3),
  L(-160, 36, [-1, 0, -0.3], 6.5, 3.4, [-0.2, 0.25, -0.1], 1.6, 0.3),
  // Short layers at the nape.
  L(135, 12, [-0.45, -1, 0.25], 4.5, 3, [-0.1, 0, 0.05], 0.8, 0.3),
  L(180, 8, [-0.45, -1, 0], 5, 3.2, [-0.1, 0, 0], 0.8, 0.3),
  L(-135, 12, [-0.45, -1, -0.25], 4.5, 3, [-0.1, 0, -0.05], 0.8, 0.3),
];

/** The hair's shell (head space): his hair lies close over the skull, no more than two pixels proud of it. */
const SHELL = { c: [-1.2, 1.4, 0] as const, r: [10.8, 10.6, 10.9] as const };
const SKULL = { c: [0, 0.5, 0] as const, r: [9.4, 9.7, 10.3] as const };

/**
 * His own face glyphs (head.ts FaceStyle): narrow eyes under a solid dark lash, mostly dark
 * teal iris with a white shine and a pale glint low in it; heavy brows, two pixels thick,
 * angled down toward the nose in a soldier's frown; and mouths broad enough to show under his
 * moustache, a toothy grin for the smirk.
 */
const FACE_ARBALEST: FaceStyle = {
  eyes: {
    full: { rows: ['KKKKKK', 'KDDDIK', 'WhDIIW', 'WIIiiK', '.lKKK.'], ax: 2, ay: 2 },
    mid: { rows: ['KKKKK', 'KDDIK', 'WhDIW', 'WIiiK', '.lKK.'], ax: 2, ay: 2 },
    narrow: { rows: ['KKK', 'IhK', 'IiK'], ax: 1, ay: 1 },
    closed: { rows: ['KKKKK', '.lllK'], ax: 2, ay: 0 },
    squeeze: { rows: ['..KKK', 'KK...', '..KKK'], ax: 2, ay: 1 },
    wide: { rows: ['.KKKKK', 'KWhDDK', 'WWhIIW', 'WIIiiW', '.KKKK.'], ax: 2, ay: 2 },
  },
  brows: {
    full: { rows: ['.BBBB', 'BBBB.'], ax: 2, ay: 1 },
    mid: { rows: ['.BBB', 'BBB.'], ax: 1, ay: 1 },
    narrow: { rows: ['.BB', 'BB.'], ax: 1, ay: 1 },
  },
  browsUp: {
    full: { rows: ['BBB..', '.BBBB'], ax: 2, ay: 1 },
    mid: { rows: ['BB..', '.BBB'], ax: 1, ay: 1 },
    narrow: { rows: ['B..', '.BB'], ax: 1, ay: 1 },
  },
  mouths: {
    stern: { rows: ['MMMM'], ax: 2, ay: 0 },
    shout: { rows: ['.MMM.', 'MrrrM', '.MMM.'], ax: 2, ay: 0 },
    grit: { rows: ['MTTTM'], ax: 2, ay: 0 },
    hurt: { rows: ['.MMM.', 'MTTTM', 'MrrrM', '.MMM.'], ax: 2, ay: 1 },
    closed: { rows: ['MMM'], ax: 1, ay: 0 },
    smirk: { rows: ['MTTTM', '.MMM.'], ax: 2, ay: 0 },
  },
};

/**
 * A short beard close over the jaw, with a short tuft under the jaw either side of the chin. The
 * engine's short beard also hangs one under the middle of the chin, but hanging tufts are painted
 * over the face and that one would hide his mouth, so he goes without it: the two either side hang
 * a little lower and longer instead, and the bare patch round his lips is wider, so his grin and
 * his shouts show under the moustache.
 */
const SHORT_BEARD = beard({ kind: 'short', mat: BEARD, len: 3, thick: 0.9, cheek: -6.3, side: -2.4, mouth: [3.4, 2.1] });
const BEARD_GROWTH = { ...SHORT_BEARD, hang: (SHORT_BEARD.hang ?? []).filter((t) => t.yaw !== 0).map((t) => ({ ...t, pitch: t.pitch - 6, len: t.len * 1.3 })) };

// ── The torso: a belted leather coat, open over the jerkin ───────────────────────────────────

const deg = (h: Hit): number => Math.abs((Math.atan2(h.p[2], h.p[0]) * 180) / Math.PI);

function torso(h: Hit, where: 'hips' | 'chest'): Mat | null {
  const u = h.p[1];
  const yaw = deg(h);
  // The hips: the jerkin's skirt and the trousers in the coat's opening, the coat elsewhere.
  if (where === 'hips') {
    if (yaw > 38) return COAT;
    return u > 3.2 ? JERKIN : TROUSERS;
  }
  if (u < 5) return null;
  // A broad belt round the coat, a brass buckle at the front.
  if (u < 8.4) {
    if (yaw < 12 && u > 5.5 && u < 7.9) return yaw < 7 && u > 6.2 && u < 7.2 ? STRAP : BRASS;
    return u > 7.7 ? BELT_EDGE : STRAP;
  }
  // The coat opens in a V over the jerkin, its lapels edged a shade paler; the jerkin is quilted
  // in bands, with a seam down its middle.
  const open = 34 + (u - 8) * 1.6;
  if (yaw < open) {
    if (yaw < 2.2) return JERKIN_SEAM;
    if (u > 9.5 && u < 20 && (u - 9.5) % 3.4 < 0.7) return JERKIN_SEAM;
    return JERKIN;
  }
  if (yaw < open + 5 && u < 21.5) return COAT_EDGE;
  // A seam down the middle of the back.
  if (yaw > 176) return COAT_SEAM;
  return COAT;
}

const BODY_HIPS = [{ c: [0, 3.2, 0] as const, r: [5.6, 5.6, 7.4] as const, id: 1 }];
const BODY_CHEST = [
  { c: [0, 8.5, 0] as const, r: [5.2, 5.2, 7] as const, id: 1 },
  { c: [0.3, 15.5, 0] as const, r: [6.2, 9.2, 8.9] as const, id: 1 },
];

// ── The crossbow ─────────────────────────────────────────────────────────────────────────────

/** A heavy bolt about 24 px: a pale shaft, a broad steel head that glows amber when charged, orange vanes. */
const BOLT = {
  len: 24,
  shaft: SHAFT,
  head: { len: 4, w: 1.8, mat: BOLT_HEAD, glow: hex('#ffb24a') },
  fletch: { len: 3.6, w: 1.5, mat: FLETCH },
};

/** The groove's height over the grip: the stock stands above his hands, so they hold it from under. */
const GROOVE = 5.4;
/** Where the loaded bolt lies across the stock from the grip (toward its top, -v): its point is where shots leave. */
export const BOLT_V = -GROOVE - 0.4;

/** The cocking lever along the right side of the fore-stock, hinged by the prod: folded back, its grip lies by his left hand. */
export const LEVER: LeverSpec = { hinge: 21, len: 11, out: 2.2, v: -2.6, mat: LEVER_IRON, grip: STRAP };

/**
 * A heavy crossbow about 46 px from butt to nose: a deep walnut butt, a long fore-stock standing
 * above his hands (the right on the wrist behind the trigger, the left under the fore-stock), so
 * its lit top edge runs clear from his shoulder to the prod; brass bands, a steel prod 15 px either
 * side, an iron trigger and stirrup, and the lever.
 */
const CROSSBOW = withLever(
  crossbow({
    stock: {
      pts: [
        [-16.5, -4.4],
        [-5, -4],
        [1, -5.2],
        [28, -5.2],
        [29.5, -4],
        [29.5, -1.4],
        [8, -0.8],
        [3, -0.4],
        [1.4, 1],
        [-1.8, 2.4],
        [-7, 3.4],
        [-16, 4.6],
        [-17.4, 0.6],
      ],
      mat: WALNUT,
    },
    prod: { at: 26.5, span: 15, sweep: 4, w: [1.9, 1.1], mat: PROD },
    string: STRING,
    latch: 3.5,
    groove: GROOVE,
    trigger: { at: 0.5, len: 4.2, mat: IRON },
    stirrup: IRON,
    bolt: BOLT,
    grip2: 11,
  }),
  LEVER,
  {
    at: [
      [-14.6, -4.3, 4.3],
      [4.5, -5.3, -0.5],
      [18, -5.3, -0.7],
      [27.5, -5.3, -1.3],
    ],
    mat: BRASS,
  },
  BOLT_V,
);

// ── The design ───────────────────────────────────────────────────────────────────────────────

export const ARBALEST: ChibiDesign = {
  id: 'hero-arbalest',
  build: BUILD,
  head: {
    scale: 1.29,
    skin: SKIN,
    hair: HAIR,
    skull: SKULL,
    jaw: { c: [1.8, -4.1, 0], r: [8, 6.9, 8.4] },
    ear: { c: [-0.6, -3.2, 10], r: [2, 2.8, 1.6] },
    shell: SHELL,
    // A clear band of brow under the goggles at the front; at the sides the short hair comes down
    // over his temples to the sideburns, so no bare skin runs up the side of his head to the strap.
    hairline: { faceYaw: 54, brow: 6.6, temple: -2, nape: -6.5, ear: -1.8 },
    locks: LOCKS,
    darkHair: true,
    lockLine: hex('#6e2c0c'),
    // Combed back: clumps run back over the head from the brow to a point low on the crown.
    whorl: { yaw: 180, pitch: 20, reach: 150, clumps: 9, twist: 0.05 },
    beard: BEARD_GROWTH,
    moustache: { mat: BEARD, len: 3, w: 0.75, droop: 0.6 },
    face: {
      eye: [8.8, -1.7, 3.9],
      lash: hex('#24140e'),
      iris: hex('#147680'),
      irisLight: hex('#52efd8'),
      white: hex('#e8e2d6'),
      shine: hex('#ffffff'),
      brow: hex('#5e2a0e'),
      browUp: 3.5,
      mouth: hex('#3a1208'),
      mouthAt: [9.8, -7],
      noseAt: [10.4, -3.9],
      style: FACE_ARBALEST,
    },
  },
  body: {
    thigh: { mat: TROUSERS, r0: 4.2, r1: 3.6 },
    shin: { mat: TROUSERS, r0: 3.4, r1: 3.2 },
    boot: { mat: BOOT, r: 4.3, top: 0.68, toe: 6.8, heel: 2.6, sole: SOLE, foot: [2.8, 2.6] },
    upperArm: { mat: COAT, r0: 3.6, r1: 3.2 },
    foreArm: { mat: COAT, r0: 3.1, r1: 2.8 },
    cuff: { mat: STRAP, r: 3.3, at: 0.34, rim: BRONZE },
    hand: { mat: GLOVE, r: 2.9 },
    neck: { mat: SKIN, r: 2.7 },
    hips: BODY_HIPS,
    chest: BODY_CHEST,
    torso,
  },
  headPieces: [
    collar({
      outer: COAT,
      lining: COAT_IN,
      c: [-1, 29.5, 0],
      r: [8.2, 11, 9.8],
      bottom: 19.5,
      top: { back: 28.5, side: 26.5, front: 24 },
      open: 52,
    }),
    goggles({
      strap: GOGGLE_STRAP,
      brass: BRONZE,
      glass: AMBER,
      shell: SHELL,
      skull: SKULL,
      up: { front: 8, back: 2.5, lens: 8.6, yaw: 27 },
      down: { front: -0.4, back: 1.6, lens: -1.7, yaw: 25 },
      r: 2.2,
      depth: 1,
    }),
  ],
  outfit: [
    // The steel pauldron on his leading (left) shoulder.
    plates({
      side: -1,
      plates: [
        { c: [0, 3.2, 1.2], r: [6, 4.6, 5.8] },
        { c: [-0.2, -0.2, 2.2], r: [5.2, 3.6, 5] },
        { c: [-0.3, -2.9, 2.8], r: [4.4, 3, 4.2] },
      ],
      mat: STEEL,
      rim: STEEL_EDGE,
    }),
    // The bandolier: over his left shoulder, down to his right hip, a row of bolts along it.
    strap({ mat: BANDOLIER, side: -1, w: 1.7, at: 13, over: { chest: BODY_CHEST, hips: BODY_HIPS, pad: 0.7 }, studs: { every: 2.4, r: 0.75, len: 3.4, mat: SHAFT, from: 0.22, to: 0.72, across: true } }),
    // The coat below the belt: two front flaps and two tails parted by a vent at the back, to mid-thigh.
    skirt({
      outer: COAT,
      inner: COAT_IN,
      waist: 5.6,
      ring: [6.4, 8.4],
      aline: 0.32,
      fan: 0.7,
      give: 0.75,
      folds: true,
      trim: COAT_EDGE,
      panels: [
        { from: 34, to: 92, len: 14, jag: 1 },
        { from: 96, to: 174, len: 16, jag: 1.4, taper: 1.05, kick: 0.15 },
        { from: -174, to: -96, len: 16, jag: 1.4, taper: 1.05, kick: 0.15 },
        { from: -92, to: -34, len: 14, jag: 1 },
      ],
    }),
    buckles({ strap: STRAP, buckle: BRASS, at: 0.62, top: 0.68, r: 4.3 }),
  ],
  weapon: CROSSBOW,
  aura: { core: hex('#ffb24a'), edge: hex('#ffe6a0'), hot: hex('#ffffff') },
};

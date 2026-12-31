/**
 * How a body off its feet is drawn: foes a Gravebreaker throws into the air, foes a Sweeping Strike
 * lays on the ground, and heroes who leap. Only the picture leaves the ground. Where an entity is, what can hit it and where its shadow lies
 * stay as the server says. Pure functions of time, so they can be tested without a browser.
 */
export interface Flight {
  /**
   * `thrown`: hurled up helpless, tumbling, with a bounce as it lands. `aloft`: a wind-up in the air
   * (SkillDef.aloft), up fast, a hang, then a plunge that lands exactly as the wind-up ends. `leap`:
   * one long bound that comes down hard. `vault`: over the heads of a crowd and down again, carried
   * across from where it began (`from`). `felled`: legs swept from under it, it tips over, lies flat
   * and gets up again, never off the ground.
   */
  kind: 'thrown' | 'aloft' | 'leap' | 'vault' | 'felled';
  /** When it left the ground, or its feet (client seconds), and for how long. */
  at: number;
  secs: number;
  /** Tiles off the ground at the top. */
  high: number;
  /** A vault: where it set out. */
  from?: { x: number; y: number };
}

/** How to draw the body: tiles off the ground, radians it leans, and its height against its usual. */
export interface FlightPose {
  z: number;
  tilt: number;
  stretch: number;
}

/** The share of a throw spent in the air: the rest is the bounce. */
export const TOUCHDOWN = 0.8;
/** Seconds the dust of a landing hangs about. */
export const LANDING_DUST = 0.45;
/** How far a thrown body leans at the top of its flight (radians): almost flat on its back. */
const TUMBLE = 1.15;
/** The bounce, as a share of the throw's height. */
const BOUNCE = 0.09;
/** The shares of a wind-up aloft spent going up, and up and hanging there. */
const RISE = 0.4;
const HANG = 0.7;

/** Seconds a felled body takes to go down, and to be back on its feet. */
const TOPPLE = 0.2;
const GET_UP = 0.26;
/** Of the time it takes to get up, how much is after it can act again: it is seen a moment late as it is. */
const LATE_UP = 0.14;
/** How far over a felled body lies (radians): flat on its back. */
export const FLAT = 1.5;

/** Seconds a Vault Strike is in the air on screen, about as long as nothing can touch its user, and how high it goes. The
 *  clip itself swings the body up over a lance planted on the floor (its butt would hang in the air much higher than this). */
export const VAULT_SECS = 0.4;
export const VAULT_HIGH = 1.05;

/** A foe laid on the ground at `at`, helpless until `until`. */
export const felled = (at: number, until: number): Flight => ({ kind: 'felled', at, secs: Math.max(TOPPLE + GET_UP, until + LATE_UP - at), high: 0 });

/** One that is known to be able to act again gets up now, if it was thought to lie there longer (the word of its fall came late). */
export function upAgain(f: Flight, now: number): void {
  if (f.kind === 'felled') f.secs = Math.min(f.secs, Math.max(TOPPLE, now - f.at) + GET_UP);
}

/** One that dies (at `died`) flat on its back does not get up again: it lies there for good. */
export function stayDown(f: Flight, died: number): void {
  if (f.kind === 'felled' && f.at + f.secs - died >= GET_UP) f.secs = FOR_GOOD;
}
const FOR_GOOD = 1e6;

/**
 * How high the middle of a body is while it leans `tilt` with its foot or its flank on the ground:
 * `mid` standing, `half` (half as thick as it is) lying.
 */
export const middle = (tilt: number, mid: number, half: number): number => mid * Math.abs(Math.cos(tilt)) + half * Math.abs(Math.sin(tilt));

/** The share of a vault's way across done `k` (0 to 1) of the way through it: off with a spring, and slower into the landing. */
export const vaulted = (k: number): number => 1 - (1 - Math.min(1, Math.max(0, k))) ** 1.35;

/** Writes how the body looks at `now` into `out` (standing on the ground before and after). */
export function flightPose(f: Flight, now: number, out: FlightPose): FlightPose {
  const k = (now - f.at) / Math.max(0.01, f.secs);
  out.z = 0;
  out.tilt = 0;
  out.stretch = 1;
  if (k <= 0 || k >= 1) return out;
  switch (f.kind) {
    case 'thrown':
      if (k < TOUCHDOWN) {
        const u = k / TOUCHDOWN;
        // Off the ground with a snap, and it hangs at the top longer than a stone would.
        out.z = f.high * (4 * u * (1 - u)) ** 0.8;
        out.tilt = TUMBLE * Math.sin(Math.PI * u) ** 1.3;
        out.stretch = 1 + 0.16 * Math.max(0, 1 - u * 5);
      } else {
        const u = (k - TOUCHDOWN) / (1 - TOUCHDOWN);
        out.z = f.high * BOUNCE * 4 * u * (1 - u);
        out.stretch = 1 - 0.24 * Math.max(0, 1 - u * 2.5);
      }
      break;
    case 'aloft':
      if (k < RISE) {
        const u = k / RISE;
        out.z = f.high * (1 - (1 - u) ** 3);
        out.stretch = 1 + 0.12 * (1 - u);
      } else if (k < HANG) {
        out.z = f.high * (1 + 0.05 * Math.sin((Math.PI * (k - RISE)) / (HANG - RISE)));
      } else {
        const u = (k - HANG) / (1 - HANG);
        out.z = f.high * (1 - u ** 2.2);
        out.stretch = 1 + 0.14 * u;
      }
      break;
    case 'leap': {
      const u = k ** 1.25;
      out.z = f.high * 4 * u * (1 - u);
      break;
    }
    case 'vault': {
      out.z = f.high * (4 * k * (1 - k)) ** 0.85;
      // Drawn out as they spring, gathered as they land.
      out.stretch = 1 + 0.12 * Math.max(0, 1 - k * 5) - 0.12 * Math.max(0, (k - 0.92) / 0.08);
      break;
    }
    case 'felled': {
      const down = (now - f.at) / TOPPLE;
      const up = (f.at + f.secs - now) / GET_UP;
      // Slow to go, hard to land, with one short rock as it does.
      if (down < 1) out.tilt = FLAT * down ** 2.2;
      else if (up < 1) out.tilt = FLAT * up * up * (3 - 2 * up);
      else out.tilt = FLAT - 0.16 * Math.sin(Math.PI * Math.min(1, (down - 1) / 0.7));
      break;
    }
  }
  return out;
}

/** When (seconds into it) a body thrown or felled strikes the ground, or never for one that lands on its feet. */
const strikes = (f: Flight): number => (f.kind === 'thrown' ? f.secs * TOUCHDOWN : f.kind === 'felled' ? TOPPLE : Infinity);

/** Seconds since a body thrown or felled first struck the ground, or -1 before that. */
export const sinceTouchdown = (f: Flight, now: number): number => (now - f.at >= strikes(f) ? now - f.at - strikes(f) : -1);

/** Whether there is nothing left of the flight to draw, its dust included. */
export const flightOver = (f: Flight, now: number): boolean => now - f.at > f.secs + LANDING_DUST;

/** How big and how dark the shadow on the ground is under a body `z` tiles up (1 on the ground). */
export const shadowScale = (z: number): number => 1 / (1 + 0.32 * Math.max(0, z));

/** The fastest a body comes down (tiles per second): one knocked out of the air drops, rather than being on the ground at once. */
const DROP = 45;

/** How high a body last seen `z` tiles up `since` seconds ago may still be, if nothing holds it up any more. */
export const dropping = (z: number, since: number): number => (since < 0 ? 0 : Math.max(0, z - DROP * since));

/** How high a throw sends a foe: the heavier (the wider) the lower. */
export const throwHeight = (radius: number): number => Math.max(1.7, 3.3 - radius * 1.1);

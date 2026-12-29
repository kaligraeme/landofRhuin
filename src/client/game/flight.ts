/**
 * How a body off the ground is drawn: foes a Gravebreaker throws into the air, and heroes who leap.
 * Only the picture leaves the ground. Where an entity is, what can hit it and where its shadow lies
 * stay as the server says. Pure functions of time, so they can be tested without a browser.
 */
export interface Flight {
  /**
   * `thrown`: hurled up helpless, tumbling, with a bounce as it lands. `aloft`: a wind-up in the air
   * (SkillDef.aloft), up fast, a hang, then a plunge that lands exactly as the wind-up ends. `leap`:
   * one long bound that comes down hard.
   */
  kind: 'thrown' | 'aloft' | 'leap';
  /** When it left the ground (client seconds), and for how long. */
  at: number;
  secs: number;
  /** Tiles off the ground at the top. */
  high: number;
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
  }
  return out;
}

/** Seconds since a thrown body first struck the ground, or -1 before that. */
export const sinceTouchdown = (f: Flight, now: number): number => (f.kind === 'thrown' && now - f.at >= f.secs * TOUCHDOWN ? now - f.at - f.secs * TOUCHDOWN : -1);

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

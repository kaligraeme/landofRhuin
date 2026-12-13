/**
 * The music director. The game says what is going on, the title screen and lobby or a dungeon of
 * one of the clans, and the director plays that scene's recorded track:
 *
 * - A new scene crossfades to its track once the track really plays; until then, the one before
 *   it carries on (for a few seconds at most). Asking for the scene already playing changes nothing.
 * - A track loops by starting again on the second player a few seconds before its final chord
 *   dies away and crossfading into it, so it never stops or leaves a gap.
 * - When the party falls, the music dips for a few seconds.
 * - While the music is off (muted, or at volume 0) both players stop and let go of their files, so
 *   nothing streams. Back on, the track carries on where it stopped.
 *
 * The tracks stream through two <audio> elements, the decks, so only the track about to play is
 * fetched and no song is ever decoded whole. With Web Audio each deck runs through its track's gain
 * (which evens out the loudness), its own fader, the dip and the player's volume; without it the
 * director sets the elements' volume instead. Browsers allow sound only after the player
 * interacts, so nothing plays until `unlock()` runs in a click or key press, and a click or key
 * press also brings the music back if something else (a phone call, say) paused it.
 */
import type { ThemeId } from '../../shared/content/monsters.js';
import flameUrl from './tracks/find-the-flame.mp3';
import sanctumUrl from './tracks/sanctum-of-the-divine.mp3';
import shadowsUrl from './tracks/shadows-of-the-deep.mp3';
import fellowshipUrl from './tracks/the-fellowships-last-stand.mp3';

export interface Track {
  title: string;
  url: string;
  /** The gain, in dB, that brings the track to the loudness of the quietest one. */
  db: number;
}

/** What the game can ask for: the title screen and lobby, or a dungeon of one of the clans. */
export type Scene = 'title' | ThemeId;

/** Each scene's track. The main theme also plays as the victory music after a cleared dungeon. */
export const TRACKS: Record<Scene, Track> = {
  title: { title: 'Sanctum of the Divine', url: sanctumUrl, db: 0 },
  dragon: { title: 'Find the Flame', url: flameUrl, db: -0.5 },
  undead: { title: 'Shadows of the Deep', url: shadowsUrl, db: -1.1 },
  orc: { title: "The Fellowship's Last Stand", url: fellowshipUrl, db: -1.8 },
};

// Timings, in seconds.
const SCENE_OUT = 2;
const SCENE_IN = 1.8;
/** A track starts again on the other deck this long before it ends, and the two crossfade over at most LOOP_FADE. */
const LOOP_LEAD = 3;
const LOOP_FADE = 2.5;
/** The track playing waits at most this long for the next one to arrive, then fades out anyway. */
const WAIT = 4;
/** A deck still sounding is turned down over this long before it takes another track, so it does not click. */
const CUT = 0.04;
/** The dip when the party falls: down to a third as the banner comes up, held a few seconds, then back up. */
const DIP = { level: 1 / 3, down: 0.5, hold: 3.5, up: 2 };
const VOLUME_MOVE = 0.1;
/** Coming back on after being off. */
const RESUME_IN = 0.6;

/** A few milliseconds of silence, played on each deck in the first click: Safari allows each element to play on its own. */
const SILENCE = (() => {
  const n = 100;
  const wav = new Uint8Array(44 + n).fill(128, 44);
  const v = new DataView(wav.buffer);
  const text = (at: number, s: string): void => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  text(36, 'data');
  v.setUint32(40, n, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...wav))}`;
})();

type Point = readonly [time: number, value: number];

/**
 * A gain that moves along straight segments. It drives an AudioParam when there is one, so fades
 * run on the audio clock even while timers sleep in a background tab, and it can always tell its
 * value at a given time.
 */
class Envelope {
  private points: Point[];

  constructor(
    private readonly param: AudioParam | null,
    value: number,
  ) {
    this.points = [[0, value]];
    if (param) param.value = value;
  }

  at(t: number): number {
    let prev = this.points[0] as Point;
    for (const p of this.points) {
      if (t < p[0]) return p[0] > prev[0] ? prev[1] + ((p[1] - prev[1]) * (t - prev[0])) / (p[0] - prev[0]) : prev[1];
      prev = p;
    }
    return prev[1];
  }

  /** Where it ends up, and when. */
  get last(): Point {
    return this.points[this.points.length - 1] as Point;
  }

  set(now: number, value: number): void {
    this.points = [[now, value]];
    this.param?.cancelScheduledValues(now);
    this.param?.setValueAtTime(value, now);
  }

  /** Moves from its value at `now` through `points`, each later than `now`. */
  move(now: number, points: Point[]): void {
    const from = this.at(now);
    this.points = [[now, from], ...points];
    const p = this.param;
    if (!p) return;
    p.cancelScheduledValues(now);
    p.setValueAtTime(from, now);
    for (const [t, v] of points) p.linearRampToValueAtTime(v, t);
  }

  /** An equal-power fade, so two tracks crossfading keep their combined loudness. */
  fade(now: number, to: number, seconds: number): void {
    const from = this.at(now);
    const steps = 8;
    this.move(
      now,
      Array.from({ length: steps }, (_, i): Point => {
        const q = ((i + 1) / steps) * (Math.PI / 2);
        return [now + ((i + 1) / steps) * seconds, i === steps - 1 ? to : from + (to - from) * (to > from ? Math.sin(q) : 1 - Math.cos(q))];
      }),
    );
  }
}

interface Deck {
  readonly el: HTMLAudioElement;
  /** The track's own gain, with Web Audio. */
  readonly trim: GainNode | null;
  readonly fader: Envelope;
  /** The track it holds, or null while it is empty (or playing the silence that primes it). */
  track: Track | null;
  /**
   * Its track is on its way and not playing yet: when it was asked for, and how long it fades in
   * once it plays. The crossfade waits for it.
   */
  pending: { since: number; fade: number } | null;
  /** Where in the track to start, in seconds. */
  from: number;
  /** Swaps in the track once the deck has been turned down, when it was still sounding. */
  swap: ReturnType<typeof setTimeout> | null;
  /** The browser refused to let it play: the next click or key press tries again. */
  refused: boolean;
}

/** What the director needs from the browser. Tests pass fakes. */
export interface AudioEnv {
  /** A new AudioContext, or null where there is no Web Audio. */
  context(): AudioContext | null;
  audio(): HTMLAudioElement;
  /** Seconds, for fades when there is no audio clock. */
  now(): number;
  storage(): Pick<Storage, 'getItem' | 'setItem'>;
}

const browser: AudioEnv = {
  context() {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return Ctx ? new Ctx() : null;
  },
  audio: () => new Audio(),
  now: () => performance.now() / 1000,
  storage: () => localStorage,
};

interface Settings {
  volume: number;
  muted: boolean;
}

function loadSettings(env: AudioEnv): Settings {
  try {
    const raw = env.storage().getItem('rhuin.music');
    if (raw) {
      const s = JSON.parse(raw) as Partial<Settings>;
      return { volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : 0.6, muted: !!s.muted };
    }
  } catch {
    // Storage can be unavailable (private windows); the defaults are fine.
  }
  return { volume: 0.6, muted: false };
}

const gainOf = (t: Track): number => 10 ** (t.db / 20);

export class Music {
  private ctx: AudioContext | null = null;
  private decks: Deck[] = [];
  /** The deck with the wanted track, on its way, fading in or playing in full. The other one fades out, holds or waits. */
  private active: Deck | null = null;
  /** Where the wanted track was when the music went off. */
  private parked: { track: Track; time: number } | null = null;
  private master: Envelope;
  private duck = new Envelope(null, 1);
  private want: Scene = 'title';
  private listeners = new Set<() => void>();
  private settings: Settings;

  constructor(private readonly env: AudioEnv = browser) {
    this.settings = loadSettings(env);
    this.master = new Envelope(null, this.level());
  }

  get volume(): number {
    return this.settings.volume;
  }

  get muted(): boolean {
    return this.settings.muted;
  }

  /** The scene the game last asked for. */
  get scene(): Scene {
    return this.want;
  }

  /**
   * The title of the track you can hear: the one fading in or in full, or the one before it while
   * the next is on its way. Null before the first click, while the music is off, or when the track
   * could not be loaded.
   */
  get playing(): string | null {
    if (!this.audible) return null;
    const a = this.active;
    if (a && this.sounding(a)) return a.track?.title ?? null;
    const held = this.decks.find((d) => d !== a && this.sounding(d) && d.fader.last[1] > 0);
    return held?.track?.title ?? null;
  }

  /** The decks and gains, read-only, for browser tests and the curious. */
  get debug(): { master: number; dip: number; players: { track: string | null; active: boolean; loading: boolean; time: number; duration: number; paused: boolean; gain: number }[] } {
    const now = this.now();
    return {
      master: this.master.at(now),
      dip: this.duck.at(now),
      players: this.decks.map((d) => ({ track: d.track?.title ?? null, active: d === this.active, loading: !!d.pending, time: d.el.currentTime, duration: d.el.duration, paused: d.el.paused, gain: d.fader.at(now) })),
    };
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  setVolume(v: number): void {
    this.settings.volume = Math.min(1, Math.max(0, v));
    if (this.settings.volume > 0) this.settings.muted = false;
    this.applyVolume();
  }

  toggleMute(): void {
    this.settings.muted = !this.settings.muted;
    this.applyVolume();
  }

  /**
   * Starts the music on the player's click or key press, the only time browsers allow it. It runs
   * on every one: it tries again whatever the browser refused before, and plays the wanted track
   * again if something outside the game (a phone call, another app, a media key) paused it.
   */
  unlock(): void {
    if (!this.decks.length) this.setUp();
    else {
      for (const d of this.decks) if (!d.track && d.refused) this.prime(d);
      this.wake();
    }
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => undefined);
  }

  /** What should be playing. The track already playing carries on. */
  setScene(scene: Scene): void {
    this.want = scene;
    this.go();
  }

  /** A dungeon cleared: the main theme comes in as the victory music, and the lobby keeps it playing. */
  victory(): void {
    this.setScene('title');
  }

  /** The party fell: the music dips to a third as the banner comes up, holds a few seconds, then comes back. */
  dip(): void {
    if (!this.decks.length) return;
    const now = this.now();
    const { level, down, hold, up } = DIP;
    this.duck.move(now, [
      [now + down, level],
      [now + down + hold, level],
      [now + down + hold + up, 1],
    ]);
    this.setVolumes(now);
  }

  private get audible(): boolean {
    return !this.settings.muted && this.settings.volume > 0;
  }

  private level(): number {
    return this.audible ? this.settings.volume ** 2 * 0.9 : 0;
  }

  private now(): number {
    return this.ctx ? this.ctx.currentTime : this.env.now();
  }

  /** It holds a track that is really playing: not on its way, paused or failed. */
  private sounding(d: Deck): boolean {
    return !!d.track && !d.pending && !d.el.paused && !d.el.error;
  }

  private applyVolume(): void {
    try {
      this.env.storage().setItem('rhuin.music', JSON.stringify(this.settings));
    } catch {
      // Not saved; it still applies for this visit.
    }
    if (this.decks.length) {
      const now = this.now();
      // Off: a quick fade, then the tick stops the decks. Back on: the music carries on and rises gently.
      const back = this.audible && this.master.last[1] === 0;
      if (back) this.resume(now);
      this.master.move(now, [[now + (back ? RESUME_IN : VOLUME_MOVE), this.level()]]);
      this.setVolumes(now);
    }
    for (const fn of this.listeners) fn();
  }

  /** Builds the decks inside the first click and starts the wanted track there. */
  private setUp(): void {
    let ctx: AudioContext | null = null;
    let gains: { master: GainNode; duck: GainNode } | null = null;
    try {
      ctx = this.env.context();
      if (ctx) {
        const master = ctx.createGain();
        const duck = ctx.createGain();
        duck.connect(master);
        master.connect(ctx.destination);
        for (let i = 0; i < 2; i++) {
          const el = this.env.audio();
          const trim = ctx.createGain();
          const fader = ctx.createGain();
          ctx.createMediaElementSource(el).connect(trim);
          trim.connect(fader);
          fader.connect(duck);
          this.decks.push(this.deck(el, trim, new Envelope(fader.gain, 0)));
        }
        gains = { master, duck };
        this.ctx = ctx;
      }
    } catch {
      // No usable Web Audio: fall back to the elements' own volume, on fresh elements.
      this.decks = [];
      ctx?.close?.().catch(() => undefined);
    }
    if (!this.decks.length) for (let i = 0; i < 2; i++) this.decks.push(this.deck(this.env.audio(), null, new Envelope(null, 0)));
    this.master = new Envelope(gains?.master.gain ?? null, this.level());
    this.duck = new Envelope(gains?.duck.gain ?? null, 1);
    setInterval(() => this.tick(), this.ctx ? 250 : 50);
    this.go();
    for (const d of this.decks) if (!d.track) this.prime(d);
  }

  private deck(el: HTMLAudioElement, trim: GainNode | null, fader: Envelope): Deck {
    const d: Deck = { el, trim, fader, track: null, pending: null, from: 0, swap: null, refused: false };
    el.preload = 'none';
    el.addEventListener('ended', () => this.ended(d));
    el.addEventListener('playing', () => this.started(d));
    el.addEventListener('loadedmetadata', () => {
      // Carrying on after the music was off.
      if (d.track && d.from > 0) el.currentTime = d.from;
    });
    return d;
  }

  /** Plays the silence on an idle deck, so the browser lets it play later from a timer. */
  private prime(d: Deck): void {
    d.el.src = SILENCE;
    this.play(d);
  }

  private play(d: Deck): void {
    try {
      d.el.play()?.then(
        () => {
          d.refused = false;
        },
        (e: unknown) => {
          // Not allowed yet (the next click or key press tries again), cut short, or the file failed
          // (it never plays, so it is never faded in): the game carries on without music.
          if ((e as { name?: string } | null)?.name === 'NotAllowedError') d.refused = true;
        },
      );
    } catch {
      // A browser that throws instead of rejecting: no music.
    }
  }

  /** Plays the wanted track's deck again if the browser refused it or something else paused it. A file that failed is not tried again. */
  private wake(): void {
    const a = this.active;
    if (a?.track && this.audible && !a.swap && a.el.paused && !a.el.error) this.play(a);
  }

  /** Crossfades to the wanted scene's track, unless it is already the one playing. */
  private go(): void {
    if (!this.decks.length || !this.audible) return;
    const track = TRACKS[this.want];
    const a = this.active;
    if (a?.track === track) return;
    const now = this.now();
    const b = this.decks.find((d) => d !== a) as Deck;
    if (b.track === track && this.sounding(b)) {
      // Still fading out from a moment ago, or holding while another track was on its way: it
      // comes back rather than starting again.
      b.fader.fade(now, 1, SCENE_IN);
      this.active = b;
      if (a) this.fadeOut(a, now, SCENE_OUT);
    } else {
      // The quieter deck takes the new track. The other one fades out once the new track plays,
      // or carries on fading out if it already is.
      const d = a && this.sounding(b) && b.fader.at(now) > a.fader.at(now) ? a : b;
      const other = d === a ? b : a;
      this.start(d, track, now, SCENE_IN);
      this.active = d;
      if (other?.track && !this.sounding(other)) this.release(other, now);
    }
    this.setVolumes(now);
  }

  /**
   * Loads a track on a deck and plays it from `from` seconds in; it fades in over `fade` seconds
   * once it really plays. A deck still sounding is first turned down for a moment, so it does not click.
   */
  private start(d: Deck, track: Track, now: number, fade: number, from = 0): void {
    const loud = !!d.track && !d.el.paused && d.fader.at(now) > 0.001;
    if (loud) {
      if (d.swap) clearTimeout(d.swap);
      d.fader.move(now, [[now + CUT, 0]]);
    } else this.release(d, now);
    d.track = track;
    d.pending = { since: now, fade };
    d.from = from;
    const load = (): void => {
      d.swap = null;
      if (d.trim) d.trim.gain.value = gainOf(track);
      d.el.src = track.url;
      this.play(d);
    };
    if (loud) d.swap = setTimeout(load, CUT * 1000 + 10);
    else load();
  }

  /** The deck's track really plays: it fades in, and the track it replaces fades out. */
  private started(d: Deck): void {
    if (!d.pending || d.swap) return;
    let seconds = d.pending.fade;
    d.pending = null;
    if (d !== this.active) return;
    const now = this.now();
    for (const o of this.decks) {
      if (o === d || !o.track || o.fader.last[1] === 0) continue;
      if (o.track === d.track && this.sounding(o)) {
        // The loop: the two crossfade before the old one's final chord dies away.
        const left = o.el.duration - o.el.currentTime;
        seconds = Number.isFinite(left) ? Math.min(LOOP_FADE, Math.max(0.3, left - 0.5)) : LOOP_FADE;
        o.fader.fade(now, 0, seconds);
      } else this.fadeOut(o, now, SCENE_OUT);
    }
    d.fader.fade(now, 1, seconds);
    this.setVolumes(now);
  }

  /** Fades a deck out, unless it already is. A deck you cannot hear is emptied at once. */
  private fadeOut(d: Deck, now: number, seconds: number): void {
    if (!this.sounding(d)) this.release(d, now);
    else if (d.fader.last[1] > 0) d.fader.fade(now, 0, seconds);
  }

  /** Stops a deck and empties it, which also stops its download. */
  private release(d: Deck, now: number): void {
    if (d.swap) clearTimeout(d.swap);
    d.swap = null;
    d.fader.set(now, 0);
    d.track = null;
    d.pending = null;
    d.from = 0;
    if (!d.el.getAttribute('src')) return;
    d.el.pause();
    d.el.removeAttribute('src');
    d.el.load();
  }

  /** The music went off: both decks stop and let go of their files, and the wanted track's place is kept. */
  private park(now: number): void {
    const a = this.active;
    this.parked = a?.track ? { track: a.track, time: a.pending ? a.from : a.el.currentTime } : null;
    for (const d of this.decks) if (d.track) this.release(d, now);
    this.active = null;
  }

  /** Back on after being off: the wanted track carries on where it stopped, or starts. */
  private resume(now: number): void {
    const p = this.parked;
    this.parked = null;
    const a = this.active;
    if (!a && p?.track === TRACKS[this.want]) {
      const d = this.decks[0] as Deck;
      this.start(d, p.track, now, RESUME_IN, p.time);
      this.active = d;
    } else if (a?.track === TRACKS[this.want]) this.wake();
    else this.go();
  }

  private ended(d: Deck): void {
    if (d.swap) return;
    // The loop's timer was asleep (in a background tab, say): start again from the top.
    if (d === this.active && d.track && this.audible) {
      d.el.currentTime = 0;
      this.play(d);
    } else this.release(d, this.now());
  }

  /** Starts the track again on the other deck; the two crossfade before the final chord dies away. */
  private loop(a: Deck, track: Track, now: number): void {
    const b = this.decks.find((d) => d !== a) as Deck;
    this.start(b, track, now, LOOP_FADE);
    this.active = b;
  }

  private tick(): void {
    const now = this.now();
    if (!this.audible) {
      if (this.master.at(now) === 0 && this.decks.some((d) => d.track)) this.park(now);
    } else {
      const a = this.active;
      if (a?.pending) {
        // The next track is slow to arrive: the one before it fades out anyway.
        if (now - a.pending.since >= WAIT) for (const d of this.decks) if (d !== a && d.track) this.fadeOut(d, now, SCENE_OUT);
      } else if (a?.track && this.sounding(a) && a.el.duration - a.el.currentTime <= LOOP_LEAD) this.loop(a, a.track, now);
      for (const d of this.decks) if (d !== this.active && d.track && d.fader.last[1] === 0 && now >= d.fader.last[0]) this.release(d, now);
    }
    this.setVolumes(now);
  }

  /** Without Web Audio, sets each element's volume to what the gains would make it. */
  private setVolumes(now: number): void {
    if (this.ctx) return;
    const shared = this.master.at(now) * this.duck.at(now);
    for (const d of this.decks) d.el.volume = d.track ? Math.min(1, gainOf(d.track) * d.fader.at(now) * shared) : 0;
  }
}

/** The one music director for the page. */
export const music = new Music();

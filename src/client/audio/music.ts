/**
 * The music director. The game says what is going on, the title screen and lobby or a dungeon of
 * one of the clans, and the director plays that scene's recorded track:
 *
 * - A new scene crossfades to its track. Asking for the scene already playing changes nothing.
 * - A track loops by starting again on the second player a few seconds before its final chord
 *   dies away and crossfading into it, so it never stops or leaves a gap.
 * - When the party falls, the music dips for a few seconds.
 * - While the music is off (muted, or at volume 0) both players are paused, so nothing streams.
 *
 * The tracks stream through two <audio> elements, the decks, so only the track about to play is
 * fetched and no song is ever decoded whole. With Web Audio each deck runs through its track's gain
 * (which evens out the loudness), its own fader, the dip and the player's volume; without it the
 * director sets the elements' volume instead. Browsers allow sound only after the player
 * interacts, so nothing plays until `unlock()` runs in a click or key press.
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
/** The dip when the party falls: down to a third, held while the banner shows, then back up. */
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
  /** The deck with the wanted track, fading in or playing in full. The other one fades out or waits. */
  private active: Deck | null = null;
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

  /** The title of the track you can hear, or null before the first click or while the music is off. */
  get playing(): string | null {
    const a = this.active;
    return this.audible && a?.track && !a.el.paused ? a.track.title : null;
  }

  /** The decks and gains, read-only, for browser tests and the curious. */
  get debug(): { master: number; dip: number; players: { track: string | null; active: boolean; time: number; duration: number; paused: boolean; gain: number }[] } {
    const now = this.now();
    return {
      master: this.master.at(now),
      dip: this.duck.at(now),
      players: this.decks.map((d) => ({ track: d.track?.title ?? null, active: d === this.active, time: d.el.currentTime, duration: d.el.duration, paused: d.el.paused, gain: d.fader.at(now) })),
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
   * on every one, and tries again whatever the browser refused before.
   */
  unlock(): void {
    if (!this.decks.length) this.setUp();
    for (const d of this.decks) {
      if (!d.refused) continue;
      if (!d.track) this.prime(d);
      else if (d === this.active && this.audible) this.play(d);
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

  /** The party fell: the music dips to a third, holds while the banner shows, then comes back. */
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

  private applyVolume(): void {
    try {
      this.env.storage().setItem('rhuin.music', JSON.stringify(this.settings));
    } catch {
      // Not saved; it still applies for this visit.
    }
    if (this.decks.length) {
      const now = this.now();
      // Off: a quick fade, then the tick pauses the decks. Back on: the music carries on and rises gently.
      const back = this.audible && this.master.last[1] === 0;
      if (back) this.resume();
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
    const d: Deck = { el, trim, fader, track: null, refused: false };
    el.preload = 'none';
    el.addEventListener('ended', () => this.ended(d));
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
          // Not allowed yet (the next click or key press tries again), cut short, or the file failed:
          // the game carries on without music.
          if ((e as { name?: string } | null)?.name === 'NotAllowedError') d.refused = true;
        },
      );
    } catch {
      // A browser that throws instead of rejecting: no music.
    }
  }

  /** Crossfades to the wanted scene's track, unless it is already the one playing. */
  private go(): void {
    if (!this.decks.length || !this.audible) return;
    const track = TRACKS[this.want];
    const a = this.active;
    if (a?.track === track) return;
    const now = this.now();
    const b = this.decks.find((d) => d !== a) as Deck;
    // A track still fading out from a moment ago comes back rather than starting again.
    if (b.track !== track || b.el.paused) this.start(b, track, now);
    b.fader.fade(now, 1, SCENE_IN);
    if (a) this.fadeOut(a, now, SCENE_OUT);
    this.active = b;
    this.setVolumes(now);
  }

  /** Loads a track on a deck and plays it from the top, cutting short whatever the deck held. */
  private start(d: Deck, track: Track, now: number): void {
    this.release(d, now);
    d.track = track;
    if (d.trim) d.trim.gain.value = gainOf(track);
    d.el.src = track.url;
    this.play(d);
  }

  private fadeOut(d: Deck, now: number, seconds: number): void {
    if (d.el.paused) this.release(d, now);
    else d.fader.fade(now, 0, seconds);
  }

  /** Stops a deck and empties it, which also stops its download. */
  private release(d: Deck, now: number): void {
    d.fader.set(now, 0);
    d.track = null;
    if (!d.el.getAttribute('src')) return;
    d.el.pause();
    d.el.removeAttribute('src');
    d.el.load();
  }

  /** Back on after being off: the wanted track carries on where it was paused, or starts. */
  private resume(): void {
    const a = this.active;
    const now = this.now();
    for (const d of this.decks) if (d !== a && d.track && d.el.paused) this.release(d, now);
    if (a?.track === TRACKS[this.want] && a.el.paused) this.play(a);
    else this.go();
  }

  private ended(d: Deck): void {
    // The loop's timer was asleep (in a background tab, say): start again from the top.
    if (d === this.active && d.track && this.audible) {
      d.el.currentTime = 0;
      this.play(d);
    } else this.release(d, this.now());
  }

  /** Starts the track again on the other deck and crossfades into it before the final chord dies away. */
  private loop(a: Deck, track: Track, left: number, now: number): void {
    const b = this.decks.find((d) => d !== a) as Deck;
    const seconds = Math.min(LOOP_FADE, Math.max(0.3, left - 0.5));
    this.start(b, track, now);
    b.fader.fade(now, 1, seconds);
    a.fader.fade(now, 0, seconds);
    this.active = b;
  }

  private tick(): void {
    const now = this.now();
    if (!this.audible) {
      if (this.master.at(now) === 0) for (const d of this.decks) if (!d.el.paused) d.el.pause();
    } else {
      const a = this.active;
      if (a?.track && !a.el.paused) {
        const left = a.el.duration - a.el.currentTime;
        if (left <= LOOP_LEAD) this.loop(a, a.track, left, now);
      }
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

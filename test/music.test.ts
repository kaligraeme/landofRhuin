/**
 * The music director, driven through small fakes of Web Audio and <audio> elements: an audio
 * clock, gains that keep their automation (so a test can read what you would hear at any moment)
 * and elements that take a moment to load, play through their tracks and end.
 */
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Music, TRACKS, type AudioEnv, type Scene } from '../src/client/audio/music.js';
import { THEME_IDS } from '../src/shared/content/monsters.js';

/** Track lengths, in seconds. */
const LENGTH: Record<string, number> = {
  [TRACKS.title.url]: 206.4,
  [TRACKS.dragon.url]: 179.6,
  [TRACKS.undead.url]: 159.6,
  [TRACKS.orc.url]: 187.6,
};

/** An AudioParam that keeps its automation, so its value can be read at any time. */
class FakeParam {
  private base = 1;
  private events: { t: number; v: number; ramp: boolean }[] = [];
  get value(): number {
    return this.base;
  }
  set value(v: number) {
    this.base = v;
    this.events = [];
  }
  cancelScheduledValues(t: number): void {
    this.events = this.events.filter((e) => e.t < t);
  }
  setValueAtTime(v: number, t: number): void {
    this.events.push({ t, v, ramp: false });
  }
  linearRampToValueAtTime(v: number, t: number): void {
    this.events.push({ t, v, ramp: true });
  }
  at(t: number): number {
    let value = this.base;
    let time = 0;
    for (const e of this.events) {
      if (t < e.t) return e.ramp && e.t > time ? value + ((e.v - value) * (t - time)) / (e.t - time) : value;
      value = e.v;
      time = e.t;
    }
    return value;
  }
}

class FakeNode {
  out: FakeNode[] = [];
  connect(to: FakeNode): FakeNode {
    this.out.push(to);
    return to;
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeContext {
  /** When false, resume() is refused, as for a touch that browsers do not count. */
  static allowResume = true;
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  sources = new Map<FakeAudio, FakeNode>();
  resumes = 0;
  createGain(): FakeGain {
    return new FakeGain();
  }
  createMediaElementSource(el: FakeAudio): FakeNode {
    const n = new FakeNode();
    this.sources.set(el, n);
    return n;
  }
  resume(): Promise<void> {
    this.resumes++;
    if (!FakeContext.allowResume) return Promise.reject(new DOMException('No.', 'NotAllowedError'));
    this.state = 'running';
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * An <audio> element. After play() a new file takes `FakeAudio.latency` seconds to arrive; then it
 * fires loadedmetadata and playing, plays through its track at the audio clock's pace and ends. A
 * file in `FakeAudio.broken` fails as Chromium's do: an error, play() rejected, yet not paused.
 */
class FakeAudio {
  /** When set, play() rejects with an error of this name. */
  static refuse: string | null = null;
  static latency = 0;
  static broken = new Set<string>();
  currentTime = 0;
  paused = true;
  volume = 1;
  preload = 'auto';
  error: { code: number } | null = null;
  /** Every source it was given, in order. */
  loads: string[] = [];
  plays = 0;
  private attr: string | null = null;
  private arriving = 0;
  private meta = false;
  private waiting = false;
  private listeners = new Map<string, (() => void)[]>();

  get src(): string {
    return this.attr ?? '';
  }
  set src(v: string) {
    this.attr = v;
    this.loads.push(v);
    this.reset();
    this.arriving = v.startsWith('data:') ? 0 : FakeAudio.latency;
  }
  get duration(): number {
    if (!this.attr || !this.meta) return NaN;
    return this.attr.startsWith('data:') ? 0.0125 : (LENGTH[this.attr] ?? NaN);
  }
  getAttribute(name: string): string | null {
    return name === 'src' ? this.attr : null;
  }
  removeAttribute(name: string): void {
    if (name === 'src') this.attr = null;
  }
  load(): void {
    this.reset();
  }
  play(): Promise<void> {
    this.plays++;
    if (FakeAudio.refuse) return Promise.reject(new DOMException('No.', FakeAudio.refuse));
    if (!this.attr) return Promise.reject(new DOMException('No source.', 'NotSupportedError'));
    if (FakeAudio.broken.has(this.attr)) {
      this.error = { code: 4 };
      this.paused = false;
      return Promise.reject(new DOMException('Failed to load.', 'NotSupportedError'));
    }
    if (this.currentTime >= this.duration) this.currentTime = 0;
    if (this.paused) this.waiting = true;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
  addEventListener(type: string, fn: () => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  run(seconds: number): void {
    if (this.paused || !this.attr || this.error) return;
    if (this.waiting) {
      if (this.arriving > 1e-9) {
        this.arriving -= seconds;
        return;
      }
      this.waiting = false;
      if (!this.meta) {
        this.meta = true;
        this.emit('loadedmetadata');
      }
      this.emit('playing');
      if (this.paused || !this.attr) return;
    }
    this.currentTime += seconds;
    if (this.currentTime >= this.duration) {
      this.currentTime = this.duration;
      this.paused = true;
      this.emit('ended');
    }
  }
  private emit(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }
  private reset(): void {
    this.currentTime = 0;
    this.paused = true;
    this.waiting = false;
    this.meta = false;
    this.error = null;
  }
}

function rig(opts: { webAudio?: boolean; suspended?: boolean; stored?: { volume: number; muted: boolean } } = {}) {
  const ctx = opts.webAudio === false ? null : new FakeContext();
  if (ctx && opts.suspended) ctx.state = 'suspended';
  const audios: FakeAudio[] = [];
  const store = new Map<string, string>(opts.stored ? [['rhuin.music', JSON.stringify(opts.stored)]] : []);
  let clock = 0;
  const env: AudioEnv = {
    context: () => ctx as unknown as AudioContext,
    audio: () => {
      const a = new FakeAudio();
      audios.push(a);
      return a as unknown as HTMLAudioElement;
    },
    now: () => clock,
    storage: () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }),
  };
  const music = new Music(env);
  const now = (): number => (ctx ? ctx.currentTime : clock);
  /** Lets time pass in small steps: the audio clock, the elements and (unless asleep) the timers. */
  const advance = (seconds: number, each?: () => void, timers = true): void => {
    const step = 0.05;
    for (let i = 0; i < Math.round(seconds / step); i++) {
      clock += step;
      if (ctx?.state === 'running') ctx.currentTime += step;
      for (const a of audios) a.run(step);
      if (timers) vi.advanceTimersByTime(step * 1000);
      each?.();
    }
  };
  /** How loud an element is now (or at a moment soon), through every gain on its way out (0 while it is not playing). */
  const loudness = (a: FakeAudio, at = now()): number => {
    if (a.paused || !a.src || a.src.startsWith('data:') || a.error || Number.isNaN(a.duration)) return 0;
    if (!ctx) return a.volume;
    let gain = 1;
    let node = ctx.sources.get(a)?.out[0];
    while (node && node !== ctx.destination) {
      gain *= (node as FakeGain).gain.at(at);
      node = node.out[0];
    }
    return gain;
  };
  /** The element holding a scene's track. */
  const holding = (scene: Scene): FakeAudio[] => audios.filter((a) => a.src === TRACKS[scene].url);
  /** Every track file the elements were given. */
  const fetched = (): string[] => audios.flatMap((a) => a.loads.filter((u) => !u.startsWith('data:')));
  return { music, ctx, audios, store, advance, loudness, holding, fetched, now };
}

/** The player's default volume, 0.6, through the volume curve. */
const FULL = 0.6 ** 2 * 0.9;
const db = (x: number): number => 10 ** (x / 20);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  FakeAudio.refuse = null;
  FakeAudio.latency = 0;
  FakeAudio.broken.clear();
  FakeContext.allowResume = true;
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('the soundtrack', () => {
  it('has the main theme for the title and lobby, and a track for each clan', () => {
    expect(Object.fromEntries(Object.entries(TRACKS).map(([scene, t]) => [scene, t.title]))).toEqual({
      title: 'Sanctum of the Divine',
      dragon: 'Find the Flame',
      undead: 'Shadows of the Deep',
      orc: "The Fellowship's Last Stand",
    });
    expect(TRACKS.title.url).toMatch(/sanctum-of-the-divine\.mp3$/);
    expect(TRACKS.dragon.url).toMatch(/find-the-flame\.mp3$/);
    expect(TRACKS.undead.url).toMatch(/shadows-of-the-deep\.mp3$/);
    expect(TRACKS.orc.url).toMatch(/the-fellowships-last-stand\.mp3$/);
    for (const clan of THEME_IDS) expect(TRACKS[clan], clan).toBeDefined();
    for (const t of Object.values(TRACKS)) expect(existsSync(`.${t.url}`), t.url).toBe(true);
  });

  it('evens out the loudness to the quietest track', () => {
    expect(Object.values(TRACKS).map((t) => t.db)).toEqual([0, -0.5, -1.1, -1.8]);
  });
});

describe('the music director', () => {
  it('stays silent until the first click or key press, then plays the main theme at once', () => {
    const { music, audios, advance, holding, loudness } = rig();
    music.setScene('title');
    advance(2);
    expect(audios).toHaveLength(0);
    expect(music.playing).toBeNull();
    music.unlock();
    // Started inside the click, not later from a timer or a promise.
    const [theme] = holding('title');
    expect(theme?.paused).toBe(false);
    expect(theme?.plays).toBe(1);
    // Reported once it really plays.
    expect(music.playing).toBeNull();
    advance(0.05);
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(2);
    expect(theme?.currentTime).toBeCloseTo(2.05);
    expect(loudness(theme as FakeAudio)).toBeCloseTo(FULL);
  });

  it('primes the second player in the same click, and starts no other file', () => {
    const { music, audios, fetched } = rig();
    music.unlock();
    const other = audios.find((a) => !a.src.endsWith('.mp3')) as FakeAudio;
    // Safari allows each element on its own, so the second one plays a moment of silence now.
    expect(other.loads[0]).toMatch(/^data:audio\/wav;base64,/);
    expect(other.plays).toBe(1);
    expect(fetched()).toEqual([TRACKS.title.url]);
    for (const a of audios) expect(a.preload).toBe('none');
  });

  it.each(THEME_IDS.map((clan) => [clan, TRACKS[clan].title] as const))('plays the %s track in that clan’s dungeons, at its own gain', (clan, title) => {
    const { music, advance, holding, loudness, fetched } = rig();
    music.unlock();
    advance(5);
    music.setScene(clan);
    advance(4);
    expect(music.playing).toBe(title);
    expect(music.scene).toBe(clan);
    const [deck] = holding(clan);
    expect(deck?.currentTime).toBeCloseTo(4);
    expect(loudness(deck as FakeAudio)).toBeCloseTo(FULL * db(TRACKS[clan].db));
    expect(holding('title')).toHaveLength(0);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS[clan].url]);
  });

  it('crossfades to a new scene, and asking for the scene already playing changes nothing', () => {
    const { music, advance, holding, loudness, fetched } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    music.setScene('title');
    advance(1);
    expect(fetched()).toEqual([TRACKS.title.url]);
    expect(theme.currentTime).toBeCloseTo(11);

    music.setScene('orc');
    const orc = holding('orc')[0] as FakeAudio;
    expect(orc.currentTime).toBe(0);
    advance(0.05);
    expect(music.playing).toBe("The Fellowship's Last Stand");
    advance(1);
    // Halfway: the theme on its way out, the orcs on their way in.
    expect(loudness(theme)).toBeGreaterThan(0.1 * FULL);
    expect(loudness(theme)).toBeLessThan(0.9 * FULL);
    expect(loudness(orc)).toBeGreaterThan(0.5 * FULL * db(-1.8));
    advance(1.5);
    expect(theme.paused).toBe(true);
    expect(theme.src).toBe('');
    expect(loudness(orc)).toBeCloseTo(FULL * db(-1.8));
    music.setScene('orc');
    music.setScene('orc');
    advance(1);
    expect(orc.currentTime).toBeCloseTo(3.55);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.orc.url]);
  });

  it('keeps the old track playing until the new one arrives, then crossfades', () => {
    const { music, advance, holding, loudness } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    // A slow connection: the dungeon's track takes 2.5 s to arrive.
    FakeAudio.latency = 2.5;
    music.setScene('dragon');
    const flame = holding('dragon')[0] as FakeAudio;
    advance(2.5);
    expect(loudness(theme)).toBeCloseTo(FULL);
    expect(loudness(flame)).toBe(0);
    expect(music.playing).toBe('Sanctum of the Divine');
    // It arrives, and only then do the two crossfade.
    advance(0.05);
    expect(music.playing).toBe('Find the Flame');
    advance(0.95);
    expect(loudness(theme)).toBeGreaterThan(0.5 * FULL);
    expect(loudness(flame)).toBeGreaterThan(0.5 * FULL * db(-0.5));
    expect(loudness(flame)).toBeLessThan(0.95 * FULL * db(-0.5));
    advance(1.5);
    expect(theme.src).toBe('');
    expect(loudness(flame)).toBeCloseTo(FULL * db(-0.5));
    expect(flame.currentTime).toBeCloseTo(2.5);
  });

  it('fades the old track out after a few seconds when the new one is very slow, and fades the new one in', () => {
    const { music, advance, holding, loudness } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    FakeAudio.latency = 9;
    music.setScene('undead');
    const shadows = holding('undead')[0] as FakeAudio;
    advance(3.9);
    expect(loudness(theme)).toBeCloseTo(FULL);
    advance(2.5);
    // Gone after about 4 s of waiting and a 2 s fade.
    expect(theme.src).toBe('');
    expect(music.playing).toBeNull();
    advance(2.6);
    expect(shadows.currentTime).toBeCloseTo(0);
    expect(loudness(shadows)).toBe(0);
    advance(0.5);
    expect(music.playing).toBe('Shadows of the Deep');
    expect(loudness(shadows)).toBeGreaterThan(0);
    expect(loudness(shadows)).toBeLessThan(0.6 * FULL * db(-1.1));
    advance(2);
    expect(loudness(shadows)).toBeCloseTo(FULL * db(-1.1));
  });

  it('brings back a track that is still fading out rather than starting it again', () => {
    const { music, advance, holding, fetched } = rig();
    music.unlock();
    advance(20);
    music.setScene('dragon');
    advance(0.5);
    music.setScene('title');
    const [theme] = holding('title');
    expect(theme?.currentTime).toBeCloseTo(20.5);
    advance(3);
    expect(music.playing).toBe('Sanctum of the Divine');
    expect(theme?.currentTime).toBeCloseTo(23.5);
    expect(holding('dragon')).toHaveLength(0);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.dragon.url]);
  });

  it('brings back the old track at once when the new one has not arrived yet, and drops the new one', () => {
    const { music, advance, holding, loudness, fetched } = rig();
    music.unlock();
    advance(20);
    const theme = holding('title')[0] as FakeAudio;
    FakeAudio.latency = 1;
    music.setScene('undead');
    advance(0.25);
    music.setScene('title');
    expect(holding('undead')).toHaveLength(0);
    advance(2);
    expect(theme.currentTime).toBeCloseTo(22.25);
    expect(loudness(theme)).toBeCloseTo(FULL);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.undead.url]);
  });

  it('loops by starting the track again on the second player and crossfading, with no gap', () => {
    const { music, advance, holding, loudness, audios } = rig();
    music.unlock();
    advance(1);
    const first = holding('title')[0] as FakeAudio;
    first.currentTime = first.duration - 4;
    advance(0.75);
    expect(holding('title')).toHaveLength(1);
    // Three seconds before the end the second player starts the track from the top.
    let quietest = Infinity;
    let loudest = 0;
    let tail = 0;
    const listen = (): void => {
      const both = Math.hypot(...audios.map((a) => loudness(a))) / FULL;
      quietest = Math.min(quietest, both);
      loudest = Math.max(loudest, both);
      if (first.src && first.currentTime > first.duration - 0.5) tail = Math.max(tail, loudness(first) / FULL);
    };
    advance(0.5, listen);
    const second = holding('title').find((a) => a !== first) as FakeAudio;
    expect(second.currentTime).toBeLessThan(0.5);
    expect(second.paused).toBe(false);
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(3, listen);
    // Equal-power: the two together never dip below about -1 dB, nor rise above full.
    expect(quietest).toBeGreaterThan(0.88);
    expect(loudest).toBeLessThan(1.01);
    // The first one is out before its final chord dies away.
    expect(tail).toBeLessThan(0.02);
    expect(first.paused).toBe(true);
    expect(first.src).toBe('');
    expect(loudness(second)).toBeCloseTo(FULL);
    expect(second.currentTime).toBeGreaterThan(2.5);
  });

  it('starts again from the top when the track ends while the timer slept', () => {
    const { music, advance, holding } = rig();
    music.unlock();
    advance(1);
    const theme = holding('title')[0] as FakeAudio;
    theme.currentTime = theme.duration - 1;
    // A background tab: the audio plays on, but no timer runs.
    advance(1.5, undefined, false);
    expect(theme.paused).toBe(false);
    expect(theme.currentTime).toBeLessThan(1);
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(2);
    expect(theme.currentTime).toBeGreaterThan(2);
  });

  it('turns the quieter player down when a scene changes in the middle of the loop, and lets the louder one fade', () => {
    const { music, advance, holding, loudness, now } = rig();
    music.unlock();
    advance(1);
    const first = holding('title')[0] as FakeAudio;
    first.currentTime = first.duration - 3.5;
    advance(0.8);
    const second = holding('title').find((a) => a !== first) as FakeAudio;
    const tail = loudness(first);
    const fresh = loudness(second);
    expect(tail).toBeGreaterThan(fresh);
    music.setScene('orc');
    // The old tail carries on fading; the quieter fresh start is turned down over a moment, not cut.
    expect(loudness(first)).toBeCloseTo(tail, 2);
    expect(loudness(second, now() + 0.02)).toBeCloseTo(fresh / 2, 2);
    expect(loudness(second, now() + 0.04)).toBeCloseTo(0);
    let drop = 0;
    let prev = loudness(first);
    advance(2.5, () => {
      drop = Math.max(drop, prev - loudness(first));
      prev = loudness(first);
    });
    expect(holding('orc')[0]).toBe(second);
    expect(drop).toBeLessThan(0.15 * FULL);
    expect(first.src).toBe('');
    expect(music.playing).toBe("The Fellowship's Last Stand");
  });

  it('turns the quieter player down when a third scene comes during a crossfade', () => {
    const { music, advance, holding, loudness } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    music.setScene('orc');
    advance(0.3);
    const orc = holding('orc')[0] as FakeAudio;
    const before = loudness(theme);
    music.setScene('dragon');
    expect(loudness(theme)).toBeCloseTo(before, 2);
    advance(0.1);
    // The orcs were quieter, so their player takes the dragons' track.
    expect(holding('dragon')[0]).toBe(orc);
    expect(loudness(theme)).toBeGreaterThan(0.85 * before);
    advance(3);
    expect(music.playing).toBe('Find the Flame');
    expect(theme.src).toBe('');
  });

  it('stops both players and their downloads while the music is off, and carries on where it was', () => {
    const { music, advance, holding, audios, fetched, store } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    music.toggleMute();
    expect(JSON.parse(store.get('rhuin.music') as string)).toEqual({ volume: 0.6, muted: true });
    advance(0.5);
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
    expect(music.playing).toBeNull();
    advance(5);
    expect(fetched()).toEqual([TRACKS.title.url]);
    music.toggleMute();
    // The same file again, from where it stopped.
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.title.url]);
    advance(1);
    expect(music.playing).toBe('Sanctum of the Divine');
    expect(theme.currentTime).toBeGreaterThan(11);
    expect(theme.currentTime).toBeLessThan(11.35);
    expect(music.debug.master).toBeCloseTo(FULL);
    // Volume 0 counts as off too.
    music.setVolume(0);
    advance(0.5);
    expect(audios.every((a) => a.paused && a.src === '')).toBe(true);
    music.setVolume(0.6);
    expect(theme.paused).toBe(false);
    advance(1);
    expect(theme.currentTime).toBeGreaterThan(12);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.title.url, TRACKS.title.url]);
  });

  it('loads nothing while the music is off, then only the wanted track', () => {
    const { music, advance, audios, fetched, holding } = rig({ stored: { volume: 0.6, muted: true } });
    music.unlock();
    music.setScene('dragon');
    advance(3);
    expect(fetched()).toEqual([]);
    expect(music.playing).toBeNull();
    expect(music.scene).toBe('dragon');
    // Both players are still primed in the click, so the music can start later.
    expect(audios.every((a) => a.plays === 1)).toBe(true);
    music.toggleMute();
    expect(fetched()).toEqual([TRACKS.dragon.url]);
    expect(holding('dragon')[0]?.paused).toBe(false);
  });

  it('starts the wanted track from the top when the scene changed while the music was off', () => {
    const { music, advance, holding, fetched } = rig();
    music.unlock();
    advance(10);
    music.toggleMute();
    advance(0.5);
    music.setScene('orc');
    music.toggleMute();
    advance(1);
    expect(music.playing).toBe("The Fellowship's Last Stand");
    expect(holding('orc')[0]?.currentTime).toBeCloseTo(1);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.orc.url]);
  });

  it('plays the music again on the next click when something else paused it', () => {
    const { music, advance, holding } = rig();
    music.unlock();
    advance(5);
    const theme = holding('title')[0] as FakeAudio;
    // A phone call, another app or a media key.
    theme.pause();
    advance(2);
    expect(music.playing).toBeNull();
    expect(theme.currentTime).toBeCloseTo(5);
    music.unlock();
    expect(theme.paused).toBe(false);
    advance(1);
    expect(theme.currentTime).toBeCloseTo(6);
    expect(music.playing).toBe('Sanctum of the Divine');
    // A click while it plays changes nothing.
    const plays = theme.plays;
    music.unlock();
    expect(theme.plays).toBe(plays);
  });

  it('dips to a third for a few seconds when the party falls, then comes back', () => {
    const { music, advance, holding, loudness } = rig();
    music.unlock();
    advance(3);
    const theme = holding('title')[0] as FakeAudio;
    music.dip();
    const heard: number[] = [];
    advance(7, () => heard.push(loudness(theme) / FULL));
    const at = (s: number): number => heard[Math.round(s / 0.05) - 1] as number;
    expect(at(0.25)).toBeCloseTo(2 / 3, 1);
    expect(at(0.5)).toBeCloseTo(1 / 3);
    expect(at(2)).toBeCloseTo(1 / 3);
    expect(at(4)).toBeCloseTo(1 / 3);
    expect(at(5)).toBeCloseTo(2 / 3, 1);
    expect(at(6)).toBeCloseTo(1);
    expect(at(7)).toBeCloseTo(1);
    expect(theme.currentTime).toBeCloseTo(10);
    expect(music.playing).toBe('Sanctum of the Divine');
  });

  it('brings the main theme in as the victory music, and the lobby keeps it playing', () => {
    const { music, advance, holding, fetched } = rig();
    music.unlock();
    music.setScene('undead');
    advance(30);
    music.victory();
    expect(music.scene).toBe('title');
    const theme = holding('title')[0] as FakeAudio;
    expect(theme.currentTime).toBe(0);
    advance(20);
    // Back to the lobby.
    music.setScene('title');
    advance(1);
    expect(theme.currentTime).toBeCloseTo(21);
    expect(holding('undead')).toHaveLength(0);
    expect(fetched().sort()).toEqual([TRACKS.title.url, TRACKS.title.url, TRACKS.undead.url].sort());
  });

  it('keeps the stored volume and its curve', () => {
    const { music, advance, holding, loudness } = rig({ stored: { volume: 0.5, muted: false } });
    music.unlock();
    music.setScene('orc');
    advance(3);
    expect(music.volume).toBe(0.5);
    expect(loudness(holding('orc')[0] as FakeAudio)).toBeCloseTo(0.25 * 0.9 * db(-1.8));
  });

  it('never leaves a refused play() unhandled, and tries again on the next click', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { music, advance, audios } = rig();
      // A touch that browsers do not count yet.
      FakeAudio.refuse = 'NotAllowedError';
      music.unlock();
      await new Promise((r) => setImmediate(r));
      advance(1);
      expect(music.playing).toBeNull();
      FakeAudio.refuse = null;
      music.unlock();
      await new Promise((r) => setImmediate(r));
      advance(1);
      expect(music.playing).toBe('Sanctum of the Divine');
      expect(audios.map((a) => a.plays)).toEqual([2, 2]);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('resumes a suspended audio context on a later click when the first touch did not count', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { music, ctx, advance, holding, loudness } = rig({ suspended: true });
      FakeAudio.refuse = 'NotAllowedError';
      FakeContext.allowResume = false;
      music.unlock();
      await new Promise((r) => setImmediate(r));
      advance(1);
      expect(ctx?.state).toBe('suspended');
      expect(music.playing).toBeNull();
      // The finger lifts: this one counts.
      FakeAudio.refuse = null;
      FakeContext.allowResume = true;
      music.unlock();
      await new Promise((r) => setImmediate(r));
      expect(ctx?.resumes).toBe(2);
      expect(ctx?.state).toBe('running');
      advance(2);
      expect(music.playing).toBe('Sanctum of the Divine');
      expect(loudness(holding('title')[0] as FakeAudio)).toBeCloseTo(FULL);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('carries on without a track that fails to load: it is never reported as playing, nor retried on every key press', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      const { music, advance, holding } = rig();
      music.unlock();
      advance(5);
      FakeAudio.broken.add(TRACKS.orc.url);
      music.setScene('orc');
      const orc = holding('orc')[0] as FakeAudio;
      await new Promise((r) => setImmediate(r));
      const heard = new Set<string | null>();
      advance(7, () => heard.add(music.playing));
      expect(orc.paused).toBe(false);
      expect(orc.error).not.toBeNull();
      expect([...heard]).toEqual(['Sanctum of the Divine', null]);
      expect(holding('title')).toHaveLength(0);
      const tries = orc.plays;
      music.unlock();
      // Nor where a browser pauses an element that failed.
      orc.paused = true;
      music.unlock();
      await new Promise((r) => setImmediate(r));
      expect(orc.plays).toBe(tries);
      // The game carries on: the lobby brings the main theme back.
      music.setScene('title');
      advance(2);
      expect(music.playing).toBe('Sanctum of the Divine');
      // A connection lost halfway through a track: Chromium leaves the element unpaused, silent.
      const theme = holding('title')[0] as FakeAudio;
      theme.error = { code: 2 };
      expect(music.playing).toBeNull();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('sets the elements’ volume where there is no Web Audio', () => {
    const { music, advance, holding } = rig({ webAudio: false });
    music.unlock();
    advance(3);
    expect(holding('title')[0]?.volume).toBeCloseTo(FULL);
    music.setScene('orc');
    advance(3);
    const orc = holding('orc')[0] as FakeAudio;
    expect(orc.volume).toBeCloseTo(FULL * db(-1.8));
    music.dip();
    advance(1);
    expect(orc.volume).toBeCloseTo((FULL * db(-1.8)) / 3);
  });
});

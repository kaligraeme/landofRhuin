/**
 * The music director, driven through small fakes of Web Audio and <audio> elements: an audio
 * clock, gains that keep their automation (so a test can read what you would hear at any moment)
 * and elements that play through their tracks and end.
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
  disconnect(): void {
    this.out = [];
  }
}

class FakeGain extends FakeNode {
  gain = new FakeParam();
}

class FakeContext {
  currentTime = 0;
  state = 'running';
  destination = new FakeNode();
  sources = new Map<FakeAudio, FakeNode>();
  createGain(): FakeGain {
    return new FakeGain();
  }
  createMediaElementSource(el: FakeAudio): FakeNode {
    const n = new FakeNode();
    this.sources.set(el, n);
    return n;
  }
  resume(): Promise<void> {
    this.state = 'running';
    return Promise.resolve();
  }
  close(): Promise<void> {
    return Promise.resolve();
  }
}

/** An <audio> element: it plays through its track at the audio clock's pace and ends. */
class FakeAudio {
  /** When set, play() rejects with an error of this name. */
  static refuse: string | null = null;
  currentTime = 0;
  paused = true;
  volume = 1;
  preload = 'auto';
  /** Every source it was given, in order. */
  loads: string[] = [];
  plays = 0;
  private attr: string | null = null;
  private listeners = new Map<string, (() => void)[]>();

  get src(): string {
    return this.attr ?? '';
  }
  set src(v: string) {
    this.attr = v;
    this.loads.push(v);
    this.currentTime = 0;
    this.paused = true;
  }
  get duration(): number {
    if (!this.attr) return NaN;
    return this.attr.startsWith('data:') ? 0.0125 : (LENGTH[this.attr] ?? NaN);
  }
  getAttribute(name: string): string | null {
    return name === 'src' ? this.attr : null;
  }
  removeAttribute(name: string): void {
    if (name === 'src') this.attr = null;
  }
  load(): void {
    this.currentTime = 0;
    this.paused = true;
  }
  play(): Promise<void> {
    this.plays++;
    if (FakeAudio.refuse) return Promise.reject(new DOMException('No.', FakeAudio.refuse));
    if (!this.attr) return Promise.reject(new DOMException('No source.', 'NotSupportedError'));
    if (this.currentTime >= this.duration) this.currentTime = 0;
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
    if (this.paused || !this.attr) return;
    this.currentTime += seconds;
    if (this.currentTime >= this.duration) {
      this.currentTime = this.duration;
      this.paused = true;
      for (const fn of this.listeners.get('ended') ?? []) fn();
    }
  }
}

function rig(opts: { webAudio?: boolean; stored?: { volume: number; muted: boolean } } = {}) {
  const ctx = opts.webAudio === false ? null : new FakeContext();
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
      if (ctx) ctx.currentTime += step;
      for (const a of audios) a.run(step);
      if (timers) vi.advanceTimersByTime(step * 1000);
      each?.();
    }
  };
  /** How loud an element is now, through every gain on its way out (0 while paused). */
  const loudness = (a: FakeAudio): number => {
    if (a.paused || !a.src || a.src.startsWith('data:')) return 0;
    if (!ctx) return a.volume;
    let gain = 1;
    let node = ctx.sources.get(a)?.out[0];
    while (node && node !== ctx.destination) {
      gain *= (node as FakeGain).gain.at(now());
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
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(2);
    expect(theme?.currentTime).toBeCloseTo(2);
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
    expect(orc.currentTime).toBeCloseTo(3.5);
    expect(fetched()).toEqual([TRACKS.title.url, TRACKS.orc.url]);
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
    advance(0.5, () => {
      quietest = Math.min(quietest, Math.hypot(...audios.map(loudness)) / FULL);
    });
    const second = holding('title').find((a) => a !== first) as FakeAudio;
    expect(second.currentTime).toBeLessThan(0.5);
    expect(second.paused).toBe(false);
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(3, () => {
      quietest = Math.min(quietest, Math.hypot(...audios.map(loudness)) / FULL);
    });
    // Equal-power: the two together never dip below about -1 dB.
    expect(quietest).toBeGreaterThan(0.88);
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

  it('pauses both players while the music is off, and carries on where it was', () => {
    const { music, advance, holding, audios, fetched, store } = rig();
    music.unlock();
    advance(10);
    const theme = holding('title')[0] as FakeAudio;
    music.toggleMute();
    expect(JSON.parse(store.get('rhuin.music') as string)).toEqual({ volume: 0.6, muted: true });
    advance(0.5);
    expect(audios.every((a) => a.paused)).toBe(true);
    expect(music.playing).toBeNull();
    const pausedAt = theme.currentTime;
    expect(pausedAt).toBeLessThan(10.5);
    advance(5);
    expect(theme.currentTime).toBe(pausedAt);
    music.toggleMute();
    expect(music.playing).toBe('Sanctum of the Divine');
    advance(1);
    expect(theme.currentTime).toBeCloseTo(pausedAt + 1);
    expect(music.debug.master).toBeCloseTo(FULL);
    // Volume 0 counts as off too.
    music.setVolume(0);
    advance(0.5);
    expect(audios.every((a) => a.paused)).toBe(true);
    music.setVolume(0.6);
    expect(theme.paused).toBe(false);
    expect(fetched()).toEqual([TRACKS.title.url]);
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

  it('dips to a third when the party falls, holds while the banner shows, then comes back', () => {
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
      const { music, advance, holding, audios } = rig();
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
      // A file that fails to load is not retried on every key press.
      FakeAudio.refuse = 'NotSupportedError';
      music.setScene('orc');
      const orc = holding('orc')[0] as FakeAudio;
      const tries = orc.plays;
      await new Promise((r) => setImmediate(r));
      music.unlock();
      music.unlock();
      await new Promise((r) => setImmediate(r));
      expect(orc.plays).toBe(tries);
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

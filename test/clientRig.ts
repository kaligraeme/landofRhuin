/**
 * The real client `Game` played against the real server `Instance` on one made-up clock, without a
 * browser: the page is a stand-in that takes whatever is asked of it, except that its canvas, like a
 * real one, refuses circles of a size below nothing. Import this before anything of the client.
 */
import { vi } from 'vitest';
import type { Effects } from '../src/client/game/fx.js';
import type { Renderer } from '../src/client/game/renderer.js';
import type { World } from '../src/client/game/world.js';
import { Instance, type Seat } from '../src/server/sim/instance.js';
import type { Monster, Player } from '../src/server/sim/types.js';
import { SNAPSHOT_EVERY, TICK_DT } from '../src/shared/constants.js';
import { ROLE_ORDER, WEAPONS } from '../src/shared/content/classes.js';
import { T_FLOOR } from '../src/shared/map.js';
import type { ClientMsg, ServerMsg } from '../src/shared/protocol.js';

// ── The page ─────────────────────────────────────────────────────────────────────────────────

type Listener = (e: Record<string, unknown>) => void;
const listeners = new Map<string, Listener[]>();
class NodeStub {}
const SIZES: Record<string, number> = { clientWidth: 1280, clientHeight: 720, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, width: 1, height: 1, offsetWidth: 10 };

/** Something that has every property and every method, each of them another such thing. */
function anything(name: string, own: Record<string, unknown> = {}): never {
  const store: Record<PropertyKey, unknown> = { ...own };
  const proxy: unknown = new Proxy(function () {}, {
    get(_t, k) {
      if (k in store) return store[k];
      if (k === Symbol.toPrimitive) return (hint: string) => (hint === 'string' ? name : 0);
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then' || k === 'nodeType') return undefined;
      if (typeof k === 'string' && k in SIZES) return SIZES[k];
      if (k === 'textContent' || k === 'className' || k === 'tagName' || k === 'innerHTML') return '';
      if (k === 'children' || k === 'childNodes') return [];
      if (k === 'getBoundingClientRect') return () => ({ left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720, x: 0, y: 0 });
      if (k === 'addEventListener') return (type: string, run: Listener) => void listeners.set(`${name}:${type}`, [...(listeners.get(`${name}:${type}`) ?? []), run]);
      if (k === 'getContext') return () => (store.context ??= context());
      if (k === 'querySelectorAll') return () => [];
      if (k === 'contains') return () => false;
      return (store[k] = anything(String(k)));
    },
    set(_t, k, v) {
      store[k] = v;
      return true;
    },
    has: () => true,
    apply: () => anything('result'),
    construct: () => anything('made') as object,
    getPrototypeOf: () => NodeStub.prototype,
  });
  return proxy as never;
}

/** A canvas to draw on that minds what a browser's minds. */
function context(): never {
  const round = (name: string, ...at: number[]) => (...args: number[]) => {
    for (const i of at) if (!((args[i] as number) >= 0)) throw new RangeError(`${name} with a radius of ${args[i]}`);
    return anything(name);
  };
  return anything('context', { globalAlpha: 1, arc: round('arc', 2), ellipse: round('ellipse', 2, 3), createRadialGradient: round('gradient', 2, 5), measureText: (s: string) => ({ width: s.length * 8 }) });
}

let clock = 100;
let nextFrame: ((t: number) => void) | null = null;
vi.spyOn(performance, 'now').mockImplementation(() => clock * 1000);
for (const [name, value] of Object.entries({
  Node: NodeStub,
  document: anything('document', { createElement: (tag: string) => anything(tag), createTextNode: () => anything('text'), activeElement: null }),
  window: anything('window', { setTimeout: () => 0, clearTimeout: () => {}, AudioContext: undefined, webkitAudioContext: undefined }),
  localStorage: { getItem: () => null, setItem: () => {} },
  Image: function () { return anything('image'); },
  Audio: function () { return anything('audio'); },
  Path2D: function () { return anything('path'); },
  DOMMatrix: function () { return anything('matrix'); },
  ImageData: function () { return anything('image data'); },
  requestAnimationFrame: (run: (t: number) => void) => ((nextFrame = run), 1),
  cancelAnimationFrame: () => {},
  setTimeout: () => 0,
})) vi.stubGlobal(name, value);

// ── A session ────────────────────────────────────────────────────────────────────────────────

/** What the tests look at in a Game. */
interface Insides {
  world: World;
  fx: Effects;
  renderer: Renderer;
  local: { x: number; y: number };
  mouse: { x: number; y: number };
  zoom: number;
}

export interface Session {
  inst: Instance;
  me: Player;
  foes: Monster[];
  game: Insides;
  /** Seconds a message takes on its way, either way; it may change as you play. */
  lag: number;
  /** Your tab is in the background: messages still come, but no frame is drawn. */
  hidden: boolean;
  /** What the client sent, and when (client seconds). */
  sent: { at: number; msg: ClientMsg }[];
  now(): number;
  /** Plays on for so many seconds; `each` runs after every frame. */
  run(seconds: number, each?: () => void): void;
  /** Presses a key; `held`: it was down already, and the keyboard repeats it. */
  key(k: string, held?: boolean): void;
  rightMouse(): void;
  /** Points the mouse this far from the hero, for the next frame to see. */
  aim(dx: number, dy: number): void;
}

/** You as the hero with this weapon on a wide open floor among still foes. */
export async function session(weapon: string, foes: { x: number; y?: number; hp?: number }[], { fps = 60, drawn = false } = {}): Promise<Session> {
  const { Game } = await import('../src/client/game/game.js');
  const { heroSprite } = await import('../src/client/art/sprites.js');
  const { heroArtId } = await import('../src/client/art/heroArt.js');
  const { CHIBI_CLIPS, CHIBI_HEROES } = await import('../src/client/art/heroes/chibi/index.js');
  listeners.clear();
  const seats: Seat[] = ROLE_ORDER.map((role, i) => ({ ownerId: `h-${i}`, name: role, role, weapon: WEAPONS[weapon]?.role === role ? weapon : { tank: 'tank_greatsword', mage: 'staff', ranger: 'bow', melee: 'spear' }[role] }));
  const inst = new Instance('client', seats, { seed: 7, countdown: 0 });
  inst.tick();
  const { map } = inst;
  const c = { x: Math.floor(map.w / 2) + 0.5, y: Math.floor(map.h / 2) + 0.5 };
  for (let y = Math.floor(c.y) - 14; y <= c.y + 14; y++) for (let x = Math.floor(c.x) - 26; x <= c.x + 26; x++) if (x > 0 && y > 0 && x < map.w - 1 && y < map.h - 1) map.tiles[y * map.w + x] = T_FLOOR;
  inst.monsters.clear();
  inst.rooms.length = 0;
  const me = inst.players.find((p) => p.weapon === weapon) as Player;
  Object.assign(me, c);
  inst.players.filter((p) => p !== me).forEach((o, i) => Object.assign(o, { x: c.x - 11, y: c.y - 2 + i * 2 }));
  const placed = foes.map((f) => {
    const m = inst.spawnMob('brute', c.x + f.x, c.y + (f.y ?? 0), 0, 0);
    Object.assign(m, { hp: f.hp ?? 1e9, maxHp: f.hp ?? 1e9, speed: 0 });
    inst.engage(m);
    Object.assign(m, { autoNext: 1e9, mob: m.mob && { ...m.mob, abilities: [] } });
    return m;
  });
  inst.drainEvents();

  const sent: Session['sent'] = [];
  const up: { at: number; msg: ClientMsg }[] = [];
  const down: { at: number; msg: ServerMsg }[] = [];
  const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const s: Session = {
    inst, me, foes: placed, sent, lag: 0.03, hidden: false,
    get game() { return game; },
    now: () => clock,
    run: (seconds, each) => { for (const end = clock + seconds; clock < end - 1e-9; ) { step(); each?.(); } },
    key: (key, held = false) => fire('window:keydown', { key, repeat: held }),
    rightMouse: () => fire('canvas:mousedown', { button: 2, clientX: game.mouse.x, clientY: game.mouse.y }),
    aim: (dx, dy) => {
      fire('canvas:mousemove', { clientX: 640 + dx * game.zoom, clientY: 360 + dy * game.zoom });
      step();
    },
  };
  // Nothing overtakes what was sent before it.
  const arrives = (way: { at: number }[]): number => Math.max(clock + s.lag, way.at(-1)?.at ?? 0);
  const net = { send: (msg: ClientMsg) => void (sent.push({ at: clock, msg }), up.push({ at: arrives(up), msg: copy(msg) })) };
  const tell = (msg: ServerMsg): void => void down.push({ at: arrives(down), msg: copy(msg) });
  (inst as unknown as { sendPrivate: unknown }).sendPrivate = (p: Player, msg: ServerMsg) => { if (p === me) tell(msg); };
  // The heroes' figures as if they had been painted already.
  for (const p of inst.players) {
    const sprite = heroSprite(p.hero as never) as unknown as Record<string, unknown>;
    const hero = CHIBI_HEROES[heroArtId(p.hero as never) as never];
    const frame = { sx: 0, sy: 0, w: 60, h: 80, ox: -30, oy: -75 };
    const view = { atlas: anything('canvas'), frames: Object.fromEntries(CHIBI_CLIPS.map((clip) => [clip, Array(24).fill(frame)])) };
    Object.assign(sprite, { chibi: { hero, views: { side: view, front: view, back: view } }, ready: true });
  }
  const real = new Game(net as never, copy(inst.startFor(me)));
  const game = real as unknown as Insides;
  if (!drawn) vi.spyOn(game.renderer, 'render').mockImplementation((view) => void Object.assign(game.renderer, { cam: { x: view.me.x, y: view.me.y }, w: 1280, h: 720, zoom: view.zoom }));

  const hear = (m: ClientMsg): void => {
    if (m.t === 'move') inst.handleMove(me, m.x, m.y, m.f, m.ep, { x: m.ax, y: m.ay }, !!m.atk);
    else if (m.t === 'skill') inst.requestSkill(me, m.id, { x: m.ax, y: m.ay });
    else if (m.t === 'dodge') inst.requestDodge(me, m.dx, m.dy);
  };
  const start = clock;
  let ticks = 0;
  const step = (): void => {
    const to = clock + 1 / fps;
    for (;;) {
      const at = [start + (ticks + 1) * TICK_DT, up[0]?.at ?? Infinity, down[0]?.at ?? Infinity];
      const next = Math.min(...at);
      if (next > to) break;
      clock = Math.max(clock, next);
      if (next === at[1]) hear((up.shift() as { msg: ClientMsg }).msg);
      else if (next === at[2]) real.onMessage((down.shift() as { msg: ServerMsg }).msg);
      else {
        inst.tick();
        if (++ticks % SNAPSHOT_EVERY === 0) tell({ t: 'snap', time: Math.round(inst.now * 1000) / 1000, ...inst.takeSnapshot(), me: inst.meSnap(me) } as ServerMsg);
      }
    }
    clock = to;
    if (s.hidden) return;
    const run = nextFrame;
    nextFrame = null;
    run?.(clock * 1000);
  };
  const fire = (of: string, e: Record<string, unknown>): void => { for (const run of listeners.get(of) ?? []) run({ target: null, repeat: false, shiftKey: false, preventDefault: () => {}, ...e }); };
  s.run(0.5);
  return s;
}

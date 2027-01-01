/**
 * Runs a dungeon on the client: reads mouse and keyboard, predicts your own movement and dodge
 * rolls, sends your aim and actions, applies server snapshots and events, and drives the renderer
 * and HUD every frame.
 */
import { PLAYER_RADIUS, ROLL_DISTANCE, ROLL_STAMINA, ROLL_TIME } from '../../shared/constants.js';
import { FORMS, SKILLS, WEAPONS } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { angleTo, dist } from '../../shared/geometry.js';
import { findPath, moveCircle } from '../../shared/map.js';
import type { EntitySnap, GameEvent, InstanceStart, ServerMsg } from '../../shared/protocol.js';
import { h } from '../dom.js';
import type { Net } from '../net.js';
import { preloadClan, queue } from '../art/sprites.js';
import { music } from '../audio/music.js';
import { Casts } from './casts.js';
import { actClip } from './chibiState.js';
import { duelFx, duelHit, duelHue, duelSeen, paintFire, reached } from './duelFx.js';
import { Effects } from './fx.js';
import { Hud, secondUseLeft } from './hud.js';
import { OPEN_COLOR } from './openings.js';
import { PendingForm } from './pendingForm.js';
import { Rooted, roots } from './rooted.js';
import { chibiOf, FELT, Renderer } from './renderer.js';
import { blowDelay } from './swing.js';
import { blowSeen, DREAD_LEAP_HIGH, DREAD_LEAP_SECS, LOOK_LIFE, parryHeat, tankLook, type TankLook } from './tankFx.js';
import { windupLeft, World } from './world.js';

/** Keyboard keys for hotbar slots 2-8 (slot 0 is the held left mouse button, 1 the right). */
const KEY_SLOTS: Record<string, number> = { q: 2, e: 3, r: 4, f: 5, '1': 6, '2': 7, '3': 8 };
const SLOT_DODGE = 9;
/** The most sparks a parry throws at once, however many blows it catches together. */
const CLASHES = 4;
/** How near (tiles) the camera must have come to where a dash took you before you turn to the mouse again, and the longest that may take (seconds). */
const CAUGHT_UP = 0.4;
const CATCH_UP = 0.8;
/** How much lower (tiles) than the others the number of a blow on an open foe starts. */
const OPEN_LOWER = 0.5;
/** The longest a press waits for the skill before it to let go (seconds): after that the moment it was meant for has passed. */
const PRESS_WAITS = 0.4;
/** One that came too soon all the same is sent again after this long (seconds). */
const TRY_AGAIN = 0.05;

/** A skill you pressed, and when (client seconds). `again`: it has been sent once already, too soon, and is to be sent again from then on. */
interface Press {
  id: string;
  at: number;
  again?: number;
}

export class Game {
  readonly el: HTMLElement;
  readonly world: World;
  private canvas = h('canvas', { class: 'world' });
  private renderer: Renderer;
  private hud: Hud;
  private fx = new Effects();
  /** Where you are (predicted locally). */
  private local = { x: 0, y: 0, f: 0 };
  /** Smooths server-driven jumps (dashes, leaps, knockbacks) on screen. */
  private offset = { x: 0, y: 0 };
  private epoch = 0;
  private keys = new Set<string>();
  private mouse = { x: 0, y: 0 };
  private aim = { x: 0, y: 0 };
  private attacking = false;
  private roll: { dx: number; dy: number; until: number } | null = null;
  /** A form (the Firebeast) asked for and not yet confirmed: no roll is predicted meanwhile. */
  private pendingForm = new PendingForm();
  /** A wind-up you are committed to (a parry): no step is predicted until it is over. */
  private rooted = new Rooted();
  private targetId: number | null = null;
  private hoverId: number | null = null;
  private followId: number | null = null;
  private followPath: { x: number; y: number }[] | null = null;
  private followPathAt = 0;
  private zoom = 44;
  private raf = 0;
  private last = performance.now();
  private lastSend = 0;
  private sent = { x: 0, y: 0, f: 0, ax: 0, ay: 0, atk: 0 };
  private hudTick = 0;
  /** When your gleaming weapon last twinkled (client seconds). */
  private twinkleAt = 0;
  private disposers: (() => void)[] = [];

  constructor(
    private net: Net,
    start: InstanceStart,
  ) {
    this.world = new World(start);
    // Animate your own hero first, then the rest of the party.
    const party = start.entities.filter((e) => e.kind === 'player' && e.hero).sort((a, b) => Number(b.id === start.you) - Number(a.id === start.you));
    // (A Flame Warden's fire is quickly painted, and would hold up the frame it is first seen in.)
    if (party.some((e) => e.weapon === 'flame_sword')) queue(paintFire());
    preloadClan(start.theme, party.flatMap((e) => (e.hero ? [e.hero] : [])));
    // The clan's track plays for the whole run, boss fights included.
    music.setScene(start.theme);
    this.renderer = new Renderer(this.canvas);
    this.hud = new Hud(this.world, {
      useSlot: (i) => this.useSlot(i),
      setTarget: (id) => this.setTarget(id),
      leave: () => this.net.send({ t: 'instance.leave' }),
      chat: (text) => this.net.send({ t: 'chat', text }),
    });
    this.el = h('div', { class: 'game' }, this.canvas, this.hud.el);
    this.bindInput();
    this.hud.log(`Entering ${start.duty.name}.`, 'sys');
    this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
  }

  // ── Network ──────────────────────────────────────────────────────────────────────────────

  onMessage(msg: ServerMsg): void {
    // What was put off waits for a frame, but there are none while the tab is in the background: minutes of blows would all land at once on your return.
    this.settle(performance.now() / 1000 - 0.25);
    switch (msg.t) {
      case 'snap': {
        for (const ev of msg.ev) this.onEvent(ev, msg);
        this.world.applySnapshot(msg.time, msg.ents, msg.tgs, msg.pj);
        if (!msg.me) break;
        this.world.me = msg.me;
        const meSnap = msg.ents.find((e) => e.i === msg.me?.id);
        if (!meSnap) break;
        if (this.local.x === 0 && this.local.y === 0) {
          this.local = { x: meSnap.x, y: meSnap.y, f: meSnap.f };
          this.epoch = msg.me.epoch;
        } else if (msg.me.epoch !== this.epoch || meSnap.d) {
          // The server moved us (dash, leap, knockback, respawn) or we are down: take its position,
          // easing the jump on screen.
          if (dist(meSnap, this.local) > 0.05) {
            this.offset.x += this.local.x - meSnap.x;
            this.offset.y += this.local.y - meSnap.y;
            if (Math.hypot(this.offset.x, this.offset.y) > 15) this.offset = { x: 0, y: 0 };
            this.local.x = meSnap.x;
            this.local.y = meSnap.y;
          }
          this.epoch = msg.me.epoch;
          this.roll = null;
        }
        break;
      }
      case 'skillFail':
        this.pendingForm.refused(msg.id);
        this.rooted.refused(msg.id);
        this.casts.refused(msg.id);
        if (msg.reason === 'Not ready yet') this.tooSoon(msg.id);
        else this.hud.error(this.refusal(msg.reason));
        break;
      case 'chat':
        this.hud.chat(msg.from, msg.text);
        break;
      default:
        break;
    }
  }

  /** Puts something off for `wait` seconds (or not at all), to be done on the first frame after. `of`: whom it befalls. */
  private later(wait: number, run: () => void, of?: number): void {
    if (wait <= 0.01) return run();
    const now = performance.now() / 1000;
    if (of !== undefined) this.world.holdBack(of, now + wait, now);
    this.due.push({ at: now + wait, run, of });
    this.due.sort((a, b) => a.at - b.at);
  }
  private due: { at: number; run: () => void; of?: number }[] = [];
  /** Does what was put off until now. */
  private settle(now: number): void {
    while (this.due[0] && this.due[0].at <= now) this.due.shift()?.run();
  }

  /** Seconds until the last blow still on its way to someone (one that has struck, but is yet to be seen to) lands. */
  private pendingOn(id: number): number {
    const last = this.due.findLast((x) => x.of === id);
    return last ? last.at - performance.now() / 1000 : 0;
  }

  /** Seconds until the picture of a hero's blow catches up with the word that it hit (blowSeen). */
  private unseen(ev: Extract<GameEvent, { e: 'dmg' }>): number {
    const act = this.world.acts.get(ev.s);
    const from = this.world.ents.get(ev.s);
    const at = this.world.ents.get(ev.t);
    if (!act?.s || !from || !at || SKILLS[act.s]?.name !== ev.n) return 0;
    const since = performance.now() / 1000 - act.at;
    return Math.max(blowSeen(act.s, since, this.strikeDelay(ev.s), dist(from, at)), duelSeen(act.s, since, (blow) => this.strikeDelay(ev.s, blow), dist(from, at)));
  }

  /** `msg`: the message it came in, for what else that says of the same moment. */
  private onEvent(ev: GameEvent, msg?: Extract<ServerMsg, { t: 'snap' }>): void {
    const w = this.world;
    const pos = (id: number | undefined): { x: number; y: number } | null => {
      if (id === undefined) return null;
      if (id === w.meId) return this.local;
      const e = w.ents.get(id);
      return e ? { x: e.x, y: e.y } : null;
    };
    const now = performance.now() / 1000;
    switch (ev.e) {
      case 'spawn':
        w.addEntity(ev.ent);
        break;
      case 'despawn': {
        const wait = this.pendingOn(ev.i);
        if (wait > 0.01) return this.later(wait, () => this.onEvent(ev), ev.i);
        const e = w.ents.get(ev.i);
        if (e) {
          e.removed = true;
          if (!e.diedAt) w.ents.delete(ev.i);
        }
        if (this.targetId === ev.i) this.targetId = null;
        break;
      }
      case 'death': {
        // Nobody falls before the blow that fells them is seen to land.
        const wait = this.pendingOn(ev.i);
        if (wait > 0.01) return this.later(wait, () => this.onEvent(ev), ev.i);
        this.fx.hush(ev.i);
        const e = w.ents.get(ev.i);
        if (e) e.diedAt = now;
        if (e?.spawn.kind === 'player') this.windupBroken(ev.i);
        if (e?.spawn.kind === 'player' && !w.downAt.has(ev.i)) w.downAt.set(ev.i, now);
        if (e?.spawn.kind === 'boss') this.renderer.shake(1.4);
        if (e?.spawn.team === 'enemy' && this.targetId === ev.i) this.targetId = null;
        break;
      }
      case 'raise': {
        const e = w.ents.get(ev.i);
        if (e) e.diedAt = null;
        w.downAt.delete(ev.i);
        const p = pos(ev.i);
        if (p) this.fx.add({ kind: 'buff', x: p.x, y: p.y, x2: 0, y2: 0, follow: ev.i, hue: 50, r: 1, life: 1.2 });
        break;
      }
      case 'dmg': {
        const wait = msg ? this.unseen(ev) : 0;
        if (wait > 0.01) return this.later(wait, () => this.onEvent(ev), ev.t);
        const t = pos(ev.t);
        if (!t) break;
        // Flash at most a few times a second, or a boss under fire would glow white non-stop.
        if (now - (w.lastHit.get(ev.t) ?? -1) > 0.28) w.lastHit.set(ev.t, now);
        const target = w.ents.get(ev.t);
        const mine = ev.s === w.meId;
        duelHit(ev, w, this.fx);
        if (ev.ab) this.parried(ev.t, ev.s, ev.ab, t, now);
        if (target?.spawn.team === 'party') {
          // A shield or barrier takes some or all of it: show what got through.
          const taken = ev.v - (ev.ab ?? 0);
          if (taken <= 0) {
            if (ev.t === w.meId || ev.v > 1500) this.fx.text('Blocked', t.x, t.y, '#9fc3ff', ev.t === w.meId ? 14 : 11);
          } else {
            w.hurtAt.set(ev.t, now);
            if (ev.t === w.meId || taken > 1500) this.fx.text(`-${taken}`, t.x, t.y, '#ff6b5b', ev.t === w.meId ? 15 : 12);
            if (ev.t === w.meId && taken > 1500) this.renderer.shake(0.6);
          }
        } else if (mine) {
          // A blow that found its foe open says so, in the colour of its ring; a critical one is bigger
          // still, and has its mark. It comes hard on the heels of the blow that opened them, whose
          // number is still there: it starts lower, or being so wide it would be put far off to the side.
          if (ev.o) this.fx.text(`OPEN ${ev.v}${ev.c ? '!' : ''}`, t.x, t.y + OPEN_LOWER, OPEN_COLOR, ev.c ? 26 : 20);
          else this.fx.text(`${ev.v}${ev.c ? '!' : ''}`, t.x, t.y, ev.c ? '#ffd76a' : '#ffffff', ev.c ? 20 : 15);
          if (ev.c) this.renderer.shake(0.25);
        } else if (ev.v > 0) {
          this.fx.text(String(ev.v), t.x, t.y, 'rgba(220, 225, 235, 0.6)', 11);
        }
        break;
      }
      case 'heal': {
        const t = pos(ev.t);
        if (!t || ev.v <= 0) break;
        if (ev.t === w.meId || ev.s === w.meId) this.fx.text(`+${ev.v}${ev.c ? '!' : ''}`, t.x, t.y, '#8ff0a4', ev.c ? 16 : 13);
        break;
      }
      case 'fx':
        this.onFx(ev, pos);
        break;
      case 'act':
        // A wind-up lasts until the word that it is over comes, which the same message tells.
        const cast = ev.d && ev.s ? msg?.ents.find((e) => e.i === ev.i)?.c : undefined;
        if (ev.i === w.meId && ev.k === 'sk' && ev.s) this.wentOff(ev.s, ev.d ?? 0);
        w.actBegan(ev.i, { at: now, k: ev.k, d: cast && msg && cast[4] === ev.s ? windupLeft(cast[2], msg.time) : (ev.d ?? 0), s: ev.s, c: ev.c, ...(ev.g ? { g: ev.g } : {}) });
        if (ev.g) {
          // A skill goes off with its Gleam: a bright glint, and for yours the word for what it adds.
          const p = pos(ev.i);
          const mine = ev.i === w.meId;
          if (p) this.fx.add({ kind: 'gleam', x: p.x, y: p.y, x2: 0, y2: 0, follow: ev.i, hue: 45, r: mine ? 1.7 : 1.2, life: 0.45 });
          const plate = SKILLS[ev.s ?? '']?.gleam?.plate;
          if (mine && ev.s) this.hud.gleamSpent(ev.s);
          if (mine && plate) this.fx.textOver(plate, ev.i, -2, '#ffffff', 15);
        }
        break;
      case 'status': {
        // A form (the Firebeast) takes shape or collapses in a burst of fire and embers.
        if (!STATUSES[ev.id]?.form) break;
        if (ev.i === w.meId) this.pendingForm.settled();
        if (!w.formEvent(ev.i, ev.id, ev.gain, now)) break;
        const p = pos(ev.i);
        if (p) this.fx.add({ kind: 'flame', x: p.x, y: p.y, x2: 0, y2: 0, follow: ev.i, hue: 18, r: ev.gain ? 2.6 : 1.8, life: ev.gain ? 1.1 : 0.8 });
        if (ev.gain && p && dist(p, this.local) < 12) this.renderer.shake(ev.i === w.meId ? 0.7 : 0.35);
        if (ev.i === w.meId && ev.gain) this.hud.error(`You are the ${FORMS[ev.id]?.name ?? 'beast'}!`);
        break;
      }
      case 'gate':
        w.setGate(ev.id, ev.open);
        break;
      case 'banner':
        this.hud.showBanner(ev.text, ev.sub, ev.style);
        if (ev.style === 'wipe') music.dip();
        break;
      case 'log':
        this.hud.log(ev.text, ev.cls ?? 'sys');
        break;
      case 'interrupt': {
        const p = pos(ev.i);
        this.windupBroken(ev.i);
        if (ev.i === this.world.meId) {
          this.rooted.interrupted();
          this.casts.interrupted();
        }
        if (p) this.fx.text('Interrupted', p.x, p.y, '#9fd6ff', 12);
        break;
      }
      case 'duty':
        w.duty = ev.duty;
        break;
      case 'complete':
        w.completedAt = now;
        music.victory();
        setTimeout(() => this.hud.showResults(ev.results, ev.time, ev.wipes, () => this.net.send({ t: 'instance.leave' })), 3500);
        break;
      default:
        break;
    }
  }

  private onFx(sent: Extract<GameEvent, { e: 'fx' }>, pos: (id: number | undefined) => { x: number; y: number } | null): void {
    const { ev, walled } = reached(sent, this.world);
    // The Duelists' skills have looks of their own (duelFx.ts).
    if (duelFx(ev, this.world, this.fx, (blow) => this.strikeDelay(ev.s, blow))) return;
    const s = pos(ev.s);
    const t = pos(ev.t);
    const hue = duelHue(ev, this.world.acts.get(ev.s ?? -1), this.world.ents.get(ev.s ?? -1)?.snap) ?? 40;
    const at = (x?: number, y?: number) => ({ x: x ?? s?.x ?? 0, y: y ?? s?.y ?? 0 });
    const weapon = WEAPONS[this.world.ents.get(ev.s ?? -1)?.spawn.weapon ?? ''];
    const base = { x2: 0, y2: 0, follow: null as number | null, hue, r: ev.r ?? 1, a: ev.a ?? 0, d: ev.d ?? 0, burns: weapon?.id === 'flame_sword' };
    const look = ev.s !== undefined ? tankLook(ev.k, ev.r, this.world.acts.get(ev.s), performance.now() / 1000) : null;
    // (A glide a wall turned aside struck no lane that its wake could show: a slim streak, as below.)
    if (look && !(look === 'glide' && !ev.a)) return this.onTankFx(look, ev, ev.s as number, at(ev.x, ev.y));
    switch (ev.k) {
      case 'arc':
      case 'thrust': {
        // Melee swings are drawn from the attacker's current position so they stay attached.
        const p = at(ev.x, ev.y);
        // What a crossbow sprays is no blade's sweep.
        const sprayed = ev.k === 'arc' && !!weapon?.ranged;
        // Bigger sweeps take a little longer to go round. They start with the painted blow.
        const spin = ev.k === 'arc' && (ev.a ?? 0) > 6;
        const life = ev.k === 'thrust' ? 0.28 : sprayed ? 0.22 : spin ? 0.32 + 0.03 * (ev.r ?? 1) : 0.3;
        this.fx.add({ ...base, kind: sprayed ? 'fan' : ev.k, walled, x: p.x, y: p.y, follow: ev.s ?? null, born: performance.now() / 1000 + this.strikeDelay(ev.s, sprayed ? undefined : ev.k), life });
        break;
      }
      case 'burst':
        if (ev.x !== undefined) this.fx.add({ ...base, kind: 'burst', x: ev.x, y: ev.y as number, life: 0.45 });
        break;
      case 'impact':
        if (ev.x !== undefined) {
          // A Dread Leap's comet brings its own landing.
          const now = performance.now() / 1000;
          if (this.fx.fx.some((f) => f.kind === 'comet' && now - f.born < 0.2 && Math.hypot(f.x2 - (ev.x as number), f.y2 - (ev.y as number)) < 0.3)) break;
          this.fx.add({ ...base, kind: 'impact', x: ev.x, y: ev.y as number, life: 0.45 });
          if ((ev.r ?? 0) > 2 && dist({ x: ev.x, y: ev.y as number }, this.local) < (ev.r ?? 3) + 5) this.renderer.shake(0.5);
        }
        break;
      case 'heal':
      case 'buff':
        if (t) this.fx.add({ ...base, kind: ev.k, x: t.x, y: t.y, follow: ev.t ?? null, life: 0.9 });
        break;
      case 'dash':
        // Where it ended comes with it: the hero has yet to move here when the word arrives.
        this.carried(ev);
        if (ev.x !== undefined && ev.l) this.fx.add({ ...base, kind: 'dash', follow: ev.s ?? null, x: ev.x, y: ev.y as number, x2: ev.x + Math.cos(base.d) * ev.l, y2: (ev.y as number) + Math.sin(base.d) * ev.l, life: ev.a ? 0.42 : 0.35 });
        break;
      case 'roll':
        if (ev.s !== undefined) {
          this.windupBroken(ev.s);
          this.world.travels.delete(ev.s);
        }
        if (ev.x !== undefined) this.fx.add({ ...base, kind: 'roll', x: ev.x, y: ev.y as number, follow: ev.s ?? null, life: 0.4 });
        break;
      case 'evade':
        if (ev.t !== undefined) this.fx.said('Evade', ev.t, '#bfe6ff', 12);
        break;
      case 'immune':
        // A blow on a hero no monster can hurt (the Firebeast, Deathless, Shield's Up!).
        if (ev.t !== undefined) this.fx.said('Immune', ev.t, '#ffb35c', ev.t === this.world.meId ? 13 : 11);
        break;
      case 'miss':
        // A blinded monster struck wide of a hero: said beside the head, clear of the body and of the red numbers.
        if (t && !this.fx.lately('Miss', ev.t as number)) this.fx.text('Miss', t.x + 0.85, t.y - 0.95, '#e6ebf5', ev.t === this.world.meId ? 14 : 11, true);
        break;
      case 'stagger':
        if (t) {
          this.fx.add({ ...base, kind: 'impact', x: t.x, y: t.y, hue: 45, r: 5, life: 0.8 });
          this.fx.text('STAGGERED', t.x, t.y, '#ffd75a', 22);
          this.renderer.shake(1);
        }
        break;
      case 'gleam':
        // A hero landed the last hit of their combo: their weapon gleams.
        if (t) this.fx.add({ ...base, kind: 'gleam', x: t.x, y: t.y, follow: ev.t ?? null, r: ev.t === this.world.meId ? 1.3 : 0.8, life: 0.5 });
        break;
      case 'rift':
        if (ev.x !== undefined) this.fx.add({ ...base, kind: 'rift', x: ev.x, y: ev.y as number, r: ev.r ?? 1.5, life: 0.9 });
        break;
      case 'shout':
        if (s) this.fx.add({ ...base, kind: 'shout', x: s.x, y: s.y, follow: ev.s ?? null, r: 6, life: 0.6 });
        break;
      case 'slash':
        if (t) this.fx.add({ ...base, kind: 'slash', x: t.x, y: t.y, follow: ev.t ?? null, r: 1.2, life: 0.25 });
        break;
      default:
        break;
    }
  }

  /** One of the Tanks' skills goes off: its own look in place of the plain burst, sweep or streak (tankFx.ts). */
  private onTankFx(look: TankLook, ev: Extract<GameEvent, { e: 'fx' }>, id: number, p: { x: number; y: number }): void {
    const w = this.world;
    const now = performance.now() / 1000;
    const mine = id === w.meId;
    const act = w.acts.get(id);
    const quake = (amount: number): void => {
      if (dist(p, this.local) < FELT) this.renderer.shake(mine ? amount : amount * 0.5);
    };
    const fx = { kind: look, x: p.x, y: p.y, x2: 0, y2: 0, follow: null as number | null, hue: ev.hue ?? 40, r: ev.r ?? 1, a: ev.a ?? 0, d: ev.d ?? 0, stone: w.theme.palette.floor, life: LOOK_LIFE[look], born: now + this.strikeDelay(id, ev.k === 'arc' ? ev.k : undefined), ...(mine ? {} : { faint: true }) };
    switch (look) {
      case 'crater':
        this.fx.add({ ...fx, power: act?.g ?? 0 });
        quake(0.9);
        break;
      case 'dawn':
        this.fx.add(fx);
        quake(0.6);
        break;
      case 'blaze':
        this.fx.add(fx);
        // Nobody is dazzled before the light is seen.
        for (const e of w.enemies()) if (dist(e, p) < fx.r + e.spawn.radius) w.holdBack(e.id, fx.born, now);
        break;
      case 'reprisal': {
        // As hot as all the parry kept off: what the client saw land on the guard, or what the server said of yours.
        const kept = Math.max(w.guards.get(id)?.kept ?? 0, mine ? (w.me?.absorbed ?? 0) : 0);
        const power = parryHeat(kept, w.ents.get(id)?.snap.mh ?? 1);
        this.fx.add({ ...fx, power, follow: id });
        w.guards.delete(id);
        quake(0.25 + 0.75 * power);
        break;
      }
      case 'comet':
      case 'glide': {
        this.carried(ev);
        const l = ev.l ?? 0;
        const def = SKILLS[act?.s ?? '']?.delivery;
        this.fx.add({ ...fx, born: now, x2: p.x + Math.cos(fx.d) * l, y2: p.y + Math.sin(fx.d) * l, r: def?.kind === 'leap' ? def.radius : fx.r });
        if (look === 'glide') break;
        w.flights.set(id, { kind: 'leap', at: now, secs: DREAD_LEAP_SECS, high: DREAD_LEAP_HIGH });
        // It shakes the ground when he comes down on it.
        this.later(DREAD_LEAP_SECS, () => quake(0.6));
        break;
      }
      default:
        this.fx.add(fx);
        break;
    }
  }

  /** Seconds from the word that a hero's attack goes off to the painted blow (swing.ts): the slash of it if it is an arc, the thrust if it is one. */
  private strikeDelay(id: number | undefined, blow?: 'arc' | 'thrust'): number {
    const act = id === undefined ? undefined : this.world.acts.get(id);
    const e = id === undefined ? undefined : this.world.ents.get(id);
    const hero = e && chibiOf(this.world, e)?.hero;
    if (!act || !hero) return 0;
    // The word may come a tick before the wind-up has run out here.
    const early = act.d > 0 ? act.at + act.d - performance.now() / 1000 : 0;
    return blowDelay(hero, actClip(act), act.d, blow, act.every) + Math.max(0, Math.min(0.1, early));
  }

  /** A dash, a leap or a blink takes a hero where they aimed: they face the way they go. (One thrown back by their own shot, or vaulting away, keeps their eyes on the foe.) */
  private carried(ev: Extract<GameEvent, { e: 'fx' }>): void {
    if (ev.s === undefined || !ev.l) return;
    const skill = SKILLS[this.world.acts.get(ev.s)?.s ?? ''];
    if (!skill || skill.effects.some((e) => e.kind === 'move' && e.mode === 'away')) return;
    this.world.travels.set(ev.s, { d: ev.d ?? 0, at: performance.now() / 1000 });
  }

  /** Which way you are drawn facing: toward the mouse, but the way you go while a dash or a leap carries you and the camera has yet to catch up (until then the mouse may well point behind you). Only the picture: what the server hears is where you point. */
  private facing(now: number): number {
    const { travels, meId } = this.world;
    const t = travels.get(meId);
    if (!t) return this.local.f;
    if (now - t.at < CATCH_UP && dist(this.renderer.cam, this.local) > CAUGHT_UP) return t.d;
    travels.delete(meId);
    return this.local.f;
  }

  /** A blow on hero `id` was kept off, some or all of it: if they are parrying, their guard burns hotter and throws a spark toward whoever struck. */
  private parried(id: number, from: number, kept: number, at: { x: number; y: number }, now: number): void {
    const guard = this.world.guards.get(id);
    if (!guard) return;
    guard.kept += kept;
    guard.hitAt = now;
    if (this.fx.fx.filter((f) => f.kind === 'clash' && now - f.born < 0.07).length >= CLASHES) return;
    const foe = this.world.ents.get(from);
    const f = id === this.world.meId ? this.local.f : (this.world.ents.get(id)?.f ?? 0);
    // On the guard, as near to the way the blow came as the guard reaches.
    const off = foe ? angleTo(at, foe) - f : 0;
    const turn = f + Math.max(-1, Math.min(1, Math.atan2(Math.sin(off), Math.cos(off))));
    this.fx.add({ kind: 'clash', x: at.x + Math.cos(turn) * 1.6, y: at.y - 0.62 + Math.sin(turn) * 1.6, x2: 0, y2: 0, follow: null, hue: 10, r: id === this.world.meId ? 0.85 : 0.6, d: turn, life: 0.3 });
  }

  /** The words for a refusal: while you are committed to a wind-up, what holds you and what would break it off. */
  private refusal(reason: string): string {
    const cast = this.world.meEntity()?.snap.c;
    return reason === 'Already winding up' && cast && roots(cast[4]) ? `You are committed to ${cast[0]}: only a roll breaks it off` : reason;
  }

  /** A hero's wind-up came to nothing (a roll, a stun): their sprite drops it at once, and with it their guard or their leap. */
  private windupBroken(id: number): void {
    this.world.windupBroken(id);
  }

  // ── Input ────────────────────────────────────────────────────────────────────────────────

  private bindInput(): void {
    const down = (e: KeyboardEvent): void => {
      if (this.hud.chatFocused()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (['w', 'a', 's', 'd', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
        this.keys.add(k);
        this.followId = null;
        e.preventDefault();
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        if (!e.repeat) this.useSlot(SLOT_DODGE);
        return;
      }
      const slot = KEY_SLOTS[k];
      if (slot !== undefined) {
        e.preventDefault();
        this.useSlot(slot, e.repeat);
        return;
      }
      if (k === 'm') music.toggleMute();
      else if (k === 't') this.toggleFollow();
      else if (k === 'Tab') {
        e.preventDefault();
        this.cycleTarget(e.shiftKey);
      } else if (k === 'Escape') {
        this.targetId = null;
        this.followId = null;
        this.net.send({ t: 'target', id: null });
      } else if (k === 'Enter') {
        e.preventDefault();
        this.hud.focusChat();
      } else if (/^F[1-4]$/.test(k)) {
        e.preventDefault();
        const m = this.partyOrder()[Number(k.slice(1)) - 1];
        if (m) this.setTarget(m.id);
      }
    };
    const up = (e: KeyboardEvent): void => {
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      this.keys.delete(k);
    };
    const blur = (): void => {
      this.keys.clear();
      this.attacking = false;
    };
    const mouseUp = (e: MouseEvent): void => {
      if (e.button === 0) this.attacking = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    window.addEventListener('mouseup', mouseUp);
    this.disposers.push(() => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      window.removeEventListener('mouseup', mouseUp);
    });
    this.canvas.addEventListener('mousedown', (e) => {
      this.trackMouse(e);
      if (e.button === 0) {
        this.attacking = true;
        const id = this.pick(e.clientX, e.clientY);
        if (id != null) this.setTarget(id);
      } else if (e.button === 2) this.useSlot(1);
    });
    this.canvas.addEventListener('mousemove', (e) => {
      this.trackMouse(e);
      this.hoverId = this.pick(e.clientX, e.clientY);
      const hovered = this.hoverId != null ? this.world.ents.get(this.hoverId) : undefined;
      // Hovering an enemy makes it your target, so its health and casts show up top.
      if (hovered && hovered.spawn.team === 'enemy' && hovered.id !== this.targetId) this.setTarget(hovered.id);
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoom = Math.min(64, Math.max(18, this.zoom * (e.deltaY > 0 ? 0.9 : 1.1)));
      },
      { passive: false },
    );
  }

  private trackMouse(e: MouseEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.mouse = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private partyOrder() {
    return this.world.partyMembers().sort((a, b) => (a.id === this.world.meId ? -1 : b.id === this.world.meId ? 1 : 0));
  }

  private pick(cx: number, cy: number): number | null {
    const rect = this.canvas.getBoundingClientRect();
    const p = this.renderer.screenToWorld(cx - rect.left, cy - rect.top);
    let best: number | null = null;
    let bestD = Infinity;
    for (const e of this.world.ents.values()) {
      if (e.removed || (e.diedAt && e.spawn.team === 'enemy')) continue;
      if (e.id === this.world.meId) continue;
      let d = Math.hypot(p.x - e.x, p.y - e.y) - e.spawn.radius;
      const box = this.renderer.hitBoxes.get(e.id);
      if (box && p.x >= box.x0 && p.x <= box.x1 && p.y >= box.y0 && p.y <= box.y1) d = Math.min(d, 0.1);
      const bias = e.spawn.team === 'enemy' ? -0.2 : 0;
      if (d < 0.4 && d + bias < bestD) {
        best = e.id;
        bestD = d + bias;
      }
    }
    return best;
  }

  private setTarget(id: number | null): void {
    this.targetId = id;
    this.net.send({ t: 'target', id });
  }

  private cycleTarget(back: boolean): void {
    const list = this.world
      .enemies()
      .filter((e) => dist(e, this.local) < 30)
      .sort((a, b) => dist(a, this.local) - dist(b, this.local));
    if (!list.length) return;
    const i = list.findIndex((e) => e.id === this.targetId);
    const next = list[(i + (back ? -1 : 1) + list.length) % list.length];
    if (next) this.setTarget(next.id);
  }

  private toggleFollow(): void {
    if (this.followId != null) {
      this.followId = null;
      this.hud.error('Stopped following');
      return;
    }
    const t = this.targetId != null ? this.world.ents.get(this.targetId) : undefined;
    const pick = t && t.spawn.team === 'party' && t.id !== this.world.meId ? t : this.world.partyMembers().find((m) => m.spawn.role === 'tank' && m.id !== this.world.meId);
    if (!pick) return this.hud.error('Select a party member to follow');
    this.followId = pick.id;
    this.followPath = null;
    this.hud.error(`Following ${pick.spawn.name}`);
  }

  /** You pressed a slot's key or clicked it. `held`: the key was down already, and only repeats itself. */
  private useSlot(index: number, held = false): void {
    const id = this.world.hotbar[index];
    const def = id ? SKILLS[id] : undefined;
    if (!id || !def) return;
    if (def.slot === 'basic') return; // Hold the left mouse button instead.
    const now = performance.now() / 1000;
    // A key held a moment too long must not throw a skill's second use away: that takes a press of its own.
    if (held && def.again && (secondUseLeft(this.world, id) > 0 || this.casts.untold(id, now) > 0)) return;
    this.hud.pressed(index);
    if (def.slot === 'dodge') return this.dodge();
    // Pressed again while the word of it is still on its way: it is the same press, and must not push
    // out one that came between.
    if (this.sentAlready(id, now)) return;
    // The server takes no skill for a moment after another. One that is ready waits that out here, for
    // it would only be refused (and one to stand still for would hold you in place for nothing until
    // it was); the last one pressed is the one that is wanted. A key held down will come round again.
    if (this.cooldownOf(id) <= 0 && this.casts.lockLeft(now) > 0) {
      if (!held) this.waiting = { id, at: now };
      return;
    }
    this.sendSkill({ id, at: now }, now);
  }
  /** What has been sent, and what the server is known to have made of it. */
  private casts = new Casts();
  /** A skill waiting for the one before it to let go. */
  private waiting: Press | null = null;
  /** The last one sent that was ready, as far as was known, and is still wanted. */
  private tried: Press | null = null;

  /** Sends a skill to go off toward where you point now. */
  private sendSkill(press: Press, now: number): void {
    const { id } = press;
    const cooldown = this.cooldownOf(id);
    // Where you plant your feet is where you are now, not where you were when you last told the
    // server; a roll stops there too.
    if (roots(id) && this.canWindUp() && this.rooted.sent(id, cooldown, now)) {
      this.roll = null;
      this.sendMove(performance.now());
    }
    this.net.send({ t: 'skill', id, ax: round(this.aim.x), ay: round(this.aim.y) });
    this.casts.sent(id, now, cooldown <= 0, !!SKILLS[id]?.gleam?.instant && (this.world.me?.gleam ?? 0) > this.world.serverNow());
    if (cooldown > 0) return;
    this.waiting = null;
    this.tried = press;
    // A form skill off cooldown is as good as taken until the server says otherwise.
    this.pendingForm.sent(id, now);
  }

  /** The word that a skill of yours goes off, after so long a wind-up. */
  private wentOff(id: string, windup: number): void {
    const sent = this.casts.taken(id, windup);
    const again = SKILLS[id]?.again;
    if (again && sent !== undefined) this.world.secondUse.set(id, sent + again);
  }

  /** Seconds until a skill can be used, as far as is known: none for the second use of one, whatever its cooldown says. */
  private cooldownOf(id: string): number {
    return secondUseLeft(this.world, id) > 0 ? 0 : Math.max(0, (this.world.me?.cds[id] ?? 0) - this.world.serverNow());
  }

  /** Whether a skill has been sent and used up, though its cooldown does not show it yet. (One with a second use is not until that is sent too.) */
  private sentAlready(id: string, now: number): boolean {
    return this.casts.untold(id, now) >= (SKILLS[id]?.again && secondUseLeft(this.world, id) <= 0 ? 2 : 1);
  }

  /** Lets the skill that is waiting go, as soon as the one before it does. Not if you fell or were stunned meanwhile, or it has waited too long. */
  private takeTurn(now: number): void {
    const press = this.waiting;
    if (!press) return;
    const snap = this.world.meEntity()?.snap;
    if (!snap || snap.d || stunned(snap) || now - press.at > PRESS_WAITS) this.waiting = null;
    else if (now >= (press.again ?? 0) && this.casts.lockLeft(now) <= 0) {
      this.waiting = null;
      // On cooldown by now: it is the very skill it was waiting for, pressed twice.
      if (this.cooldownOf(press.id) <= 0) this.sendSkill(press, now);
    }
  }

  /** The server says a skill was not ready. If it should have been, its message only overtook the clock by a hair: it has one more turn, unless something else is waiting. */
  private tooSoon(id: string): void {
    const press = this.tried;
    if (press?.id !== id || press.again || this.waiting || this.cooldownOf(id) > 0) return;
    const now = performance.now() / 1000;
    this.waiting = { id, at: now, again: now + TRY_AGAIN };
  }

  /** Whether the server could let you begin a wind-up now: you are up, free to act, and not in one already. */
  private canWindUp(): boolean {
    const snap = this.world.meEntity()?.snap;
    return !!snap && !snap.d && !this.rooted.current(snap.c, performance.now() / 1000) && !this.world.formOf(this.world.meId) && !stunned(snap);
  }

  private dodge(): void {
    const snap = this.world.meEntity()?.snap;
    const me = this.world.me;
    if (!snap || !me || snap.d || this.roll) return;
    // A form cannot roll (the server refuses it too), nor can a hero whose form is on its way.
    const form = this.world.formOf(this.world.meId) ?? this.pendingForm.form(performance.now() / 1000);
    if (form) return this.hud.error(FORMS[form]?.refusal ?? 'You cannot roll now');
    if (me.stamina < ROLL_STAMINA) return this.hud.error('Not enough stamina');
    if (stunned(snap)) return;
    let { dx, dy } = this.moveInput();
    if (!dx && !dy) {
      const a = angleTo(this.local, this.aim);
      dx = Math.cos(a);
      dy = Math.sin(a);
    }
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    this.roll = { dx, dy, until: performance.now() / 1000 + ROLL_TIME };
    // A roll breaks out of a wind-up, and comes before one that has yet to begin.
    this.waiting = null;
    this.tried = null;
    this.casts.rolled(performance.now() / 1000);
    this.rooted.rolled(this.world.meEntity()?.snap.c, performance.now() / 1000);
    this.windupBroken(this.world.meId);
    me.stamina -= ROLL_STAMINA; // Predicted; the next snapshot corrects it.
    this.net.send({ t: 'dodge', dx: round(dx), dy: round(dy) });
  }

  private moveInput(): { dx: number; dy: number } {
    let dx = 0;
    let dy = 0;
    if (this.keys.has('w') || this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('s') || this.keys.has('ArrowDown')) dy += 1;
    if (this.keys.has('a') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('d') || this.keys.has('ArrowRight')) dx += 1;
    return { dx, dy };
  }

  // ── Frame ────────────────────────────────────────────────────────────────────────────────

  private frame(t: number): void {
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.raf = requestAnimationFrame((n) => this.frame(n));
    this.world.interpolate(dt);
    this.aim = this.renderer.screenToWorld(this.mouse.x, this.mouse.y);
    this.updateMovement(dt, t);
    const k = Math.exp(-dt * 14);
    this.offset.x *= k;
    this.offset.y *= k;
    const now = performance.now() / 1000;
    this.settle(now);
    this.takeTurn(now);
    this.fx.prune(now);
    // While your weapon gleams it keeps twinkling, so you need not look down at the hotbar to know.
    if ((this.world.me?.gleam ?? 0) > this.world.serverNow() && now - this.twinkleAt > 0.42) {
      this.twinkleAt = now;
      this.fx.add({ kind: 'gleam', x: this.local.x, y: this.local.y, x2: 0, y2: 0, follow: this.world.meId, hue: 0, r: 0.6, life: 0.4 });
    }
    const at = this.world.vaulting(this.world.meId, this.local) ?? { x: this.local.x + this.offset.x, y: this.local.y + this.offset.y };
    const shown = { ...at, f: this.facing(now) };
    this.renderer.render({ world: this.world, fx: this.fx, me: shown, aim: this.aim, rolling: !!this.roll, targetId: this.targetId, hoverId: this.hoverId, zoom: this.zoom }, dt);
    this.hudTick += dt;
    const full = this.hudTick > 0.1;
    if (full) this.hudTick = 0;
    this.hud.update(this.targetId, this.local, full);
  }

  private updateMovement(dt: number, t: number): void {
    const snap = this.world.meEntity()?.snap;
    if (!snap) return;
    const statuses = snap.s ?? [];
    const rooted = this.rooted.holds(snap.c, this.world.serverNow(), performance.now() / 1000);
    const casting = rooted || (!!snap.c && !roots(snap.c[4]) && !SKILLS[snap.c[4]]?.walk && snap.c[2] - this.world.serverNow() > 0.1);
    const speedMod = statuses.reduce((s, [id, , stacks]) => s + (STATUSES[id]?.speed ?? 0) * stacks, 0);
    const speed = this.roleSpeed() * Math.max(0.3, 1 + speedMod);
    const now = performance.now() / 1000;

    let { dx, dy } = this.moveInput();
    if (this.roll) {
      if (now >= this.roll.until) this.roll = null;
      else {
        const step = (ROLL_DISTANCE / ROLL_TIME) * dt;
        const to = moveCircle(this.world.map, this.local, this.roll.dx * step, this.roll.dy * step, PLAYER_RADIUS);
        this.local.x = to.x;
        this.local.y = to.y;
        dx = 0;
        dy = 0;
      }
    } else if (!dx && !dy && this.followId != null && !snap.d) {
      // Auto-follow: walk toward the followed hero, pathing around walls.
      const f = this.world.ents.get(this.followId);
      if (!f || f.removed) this.followId = null;
      else if (dist(f, this.local) > 2.4) {
        if (!this.followPath || t - this.followPathAt > 400) {
          this.followPath = findPath(this.world.map, this.local, f, PLAYER_RADIUS, 30000);
          this.followPathAt = t;
        }
        while (this.followPath && this.followPath.length > 1 && dist(this.followPath[0] as { x: number; y: number }, this.local) < 0.4) this.followPath.shift();
        const wp = this.followPath?.[0] ?? f;
        dx = wp.x - this.local.x;
        dy = wp.y - this.local.y;
      }
    }
    if ((dx || dy) && !snap.d && !stunned(snap) && !casting && !this.roll) {
      const len = Math.hypot(dx, dy);
      const step = speed * dt;
      const to = moveCircle(this.world.map, this.local, (dx / len) * step, (dy / len) * step, PLAYER_RADIUS);
      this.local.x = to.x;
      this.local.y = to.y;
    }
    if (!snap.d) this.local.f = angleTo(this.local, this.aim);

    // Send position, aim and attack state at up to 20 Hz when anything changes.
    const atk = this.attacking && !snap.d ? 1 : 0;
    const changed =
      Math.abs(this.local.x - this.sent.x) > 0.001 ||
      Math.abs(this.local.y - this.sent.y) > 0.001 ||
      Math.abs(this.local.f - this.sent.f) > 0.05 ||
      Math.abs(this.aim.x - this.sent.ax) > 0.25 ||
      Math.abs(this.aim.y - this.sent.ay) > 0.25 ||
      atk !== this.sent.atk;
    if (changed && (t - this.lastSend > 50 || atk !== this.sent.atk)) this.sendMove(t);
  }

  /** Tells the server where you are, where you aim and whether you hold the attack button. */
  private sendMove(t: number): void {
    const atk = this.attacking && !this.world.meEntity()?.snap.d ? 1 : 0;
    this.lastSend = t;
    this.sent = { x: this.local.x, y: this.local.y, f: this.local.f, ax: this.aim.x, ay: this.aim.y, atk };
    this.net.send({ t: 'move', x: round(this.local.x), y: round(this.local.y), f: Math.round(this.local.f * 100) / 100, ep: this.epoch, ax: round(this.aim.x), ay: round(this.aim.y), atk });
  }

  private roleSpeed(): number {
    const me = this.world.meEntity();
    return me?.spawn.speed ?? 6;
  }
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Whether a hero can do nothing for now. */
const stunned = (snap: EntitySnap): boolean => (snap.s ?? []).some(([id]) => STATUSES[id]?.stun);

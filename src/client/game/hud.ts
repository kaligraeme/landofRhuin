/**
 * The in-dungeon interface: party list, target frame, duty objectives, minimap, hotbar with
 * cooldowns, your health and cast bar, battle log, banners and the results screen.
 */
import { AGGRO_STICK, AGGRO_TANK_STICK, COMBO_HOLD, GLEAM_WINDOW } from '../../shared/constants.js';
import { FORMS, gleamed, HEROES, HOTBAR_KEYS, ROLES, SKILLS, WEAPONS, type RoleId, type SkillDef } from '../../shared/content/classes.js';
import { STATUSES } from '../../shared/content/statuses.js';
import { lineOfSight, T_FLOOR, T_GATE } from '../../shared/map.js';
import type { EntitySnap, MemberResult } from '../../shared/protocol.js';
import { clear, fmtNum, fmtTime, h } from '../dom.js';
import { roleIcon, skillIcon, statusIcon } from '../icons.js';
import { hideTooltip, skillTooltip, withTooltip } from '../ui/common.js';
import { musicControl } from '../ui/musicControl.js';
import './guard.css';
import { OPEN_COLOR, openFoes, openingOf } from './openings.js';
import { countUp, parryHeat } from './tankFx.js';
import type { ClientEntity, World } from './world.js';

/** Seconds before a form no monster can hurt ends at which the monsters on it count as loose for a tank. */
const FORM_TAKE_BACK = 1.5;

/** Statuses that come from someone else's aura: they last as long as you stay near, so they show no seconds. */
const FROM_AURAS = new Set(Object.values(STATUSES).flatMap((s) => (s.aura ? [s.aura.status] : [])));

/** The statuses of yours whose seconds run down on a bar over the hotbar: the bar's look, and what they do for you in a few words. */
const LASTING: Record<string, { look: string; says: string }> = {
  deathless: { look: 'deathless', says: 'nothing can hurt you' },
  shieldsUp: { look: 'shields-up', says: 'nothing can hurt you' },
  wyrmsReach: { look: 'wyrms-reach', says: 'strike from afar' },
  twinTempo: { look: 'twin-tempo', says: 'twice as fast' },
  kindle: { look: 'kindle', says: 'every blow flares' },
};

/** The seconds the player's own skill gives them a status for (without its Gleam), or 0. */
const lasts = (hotbar: readonly string[], status: string): number =>
  hotbar.flatMap((id) => SKILLS[id]?.effects ?? []).reduce((n, e) => (e.kind === 'status' && e.status === status ? Math.max(n, e.duration) : n), 0);

/** Seconds left in which you can use a skill a second time (SkillDef.again), whatever its cooldown says: 0 if you cannot. */
export function secondUseLeft(world: World, skill: string): number {
  // The end the server gives is one a press has to have arrived by: the time left to send it runs out sooner.
  return Math.max(0, Math.min((world.me?.again?.[skill] ?? 0) - world.serverNow(), (world.secondUse.get(skill) ?? Infinity) - performance.now() / 1000));
}

/** The form no monster can hurt (the Firebeast) an entity is in, and its seconds left, if any. */
function immuneForm(snap: EntitySnap): { name: string; left: number } | null {
  const s = (snap.s ?? []).find(([id]) => STATUSES[id]?.monsterImmune);
  return s ? { name: FORMS[s[0]]?.name ?? STATUSES[s[0]]?.name ?? s[0], left: s[1] } : null;
}

export interface HudHandlers {
  useSlot(index: number): void;
  setTarget(id: number | null): void;
  leave(): void;
  chat(text: string): void;
}



interface MemberRow {
  el: HTMLElement;
  name: HTMLElement;
  hp: HTMLElement;
  fill: HTMLElement;
  ghost: HTMLElement;
  shield: HTMLElement;
  mpBar: HTMLElement | null;
  mpFill: HTMLElement | null;
  status: HTMLElement;
  extra: HTMLElement;
}

interface SlotEl {
  el: HTMLElement;
  img: HTMLImageElement;
  cd: HTMLElement;
  cdt: HTMLElement;
  id: string;
  /** The line that runs down as the Gleam does, on a slot whose skill has a Gleam bonus. */
  gleam: HTMLElement | null;
  /** The edge that runs down with the time left for a second use, on a slot whose skill has one. */
  again: HTMLElement | null;
  /** What the slot shows now: its skill; in the basic attack's slot, the combo's next hit or a form's blow. */
  shown: string;
}

/** The combo ladder on the basic attack's slot, for a weapon whose basic attack is a combo. */
interface ComboEl {
  hits: string[];
  /** A pip per hit: `done` for those landed, `next` for the one the next swing is. */
  pips: HTMLElement[];
  /** Runs down until the place in the combo is lost. */
  hold: HTMLElement;
}

/** The statuses that show as icons: all but the short technical ones (that a foe is freshly ablaze, say, which its ring tells). */
export const shownStatuses = (list: EntitySnap['s']): NonNullable<EntitySnap['s']> => (list ?? []).filter(([id]) => STATUSES[id] && !STATUSES[id].hidden);

function statusChips(list: EntitySnap['s'], max = 10): HTMLElement[] {
  return shownStatuses(list)
    .slice(0, max)
    .map(([id, left, stacks]) => {
      const chip = h('div', { class: 'status-chip' }, h('img', { src: statusIcon(id), alt: '' }), left < 900 && !FROM_AURAS.has(id) ? h('span', { class: 't' }, String(Math.ceil(left))) : null, stacks > 1 ? h('span', { class: 'n' }, String(stacks)) : null);
      return withTooltip(chip, () => h('div', null, h('div', { class: 'tt-name' }, STATUSES[id]?.name ?? id), h('div', null, STATUSES[id]?.description ?? '')));
    });
}

export class Hud {
  readonly el: HTMLElement;
  private world: World;
  private handlers: HudHandlers;
  /** Your skill with an opening, if one of yours has one: its slot wears a ring while a foe in reach is open to it. */
  private opening: SkillDef | null;
  private party = h('div', { class: 'hud-panel party-list interactive' });
  private rows = new Map<number, MemberRow>();
  private target = h('div', { class: 'hud-panel target-frame' });
  private tName = h('span', { class: 'tf-name' });
  private tSub = h('span', { class: 'tf-sub' });
  private tPct = h('span', { class: 'tf-pct' });
  private tBar = h('div', { class: 'bar enemy' });
  private tFill = h('div', { class: 'fill' });
  private tGhost = h('div', { class: 'ghost' });
  private tCast = h('div', { class: 'tf-cast' });
  private tCastName = h('div', { class: 'tf-cast-name' });
  private tCastFill = h('div', { class: 'fill' });
  private tStatus = h('div', { class: 'tf-status' });
  private tTot = h('div', { class: 'tf-tot' });
  /** The threat meter: who holds the target's aggro, and how close everyone else is. */
  private tThreat = h('div', { class: 'tf-threat' });
  /** Above the hotbar: you are pulling aggro, you have it, or (for a tank) monsters are loose. */
  private aggroAlert = h('div', { class: 'aggro-alert' });
  private dutyName = h('div', { class: 'duty-name' });
  private dutyMeta = h('div', { class: 'duty-meta' });
  private dutyObj = h('div', { class: 'duty-obj' });
  private mini = h('canvas', { width: 540, height: 400 });
  private miniImg: HTMLCanvasElement | null = null;
  private miniVersion = -1;
  private slots: SlotEl[] = [];
  private combo: ComboEl | null = null;
  private hpLbl = h('span');
  private hpVal = h('span');
  private hpFill = h('div', { class: 'fill' });
  private hpGhost = h('div', { class: 'ghost' });
  private hpShield = h('div', { class: 'shield' });
  private mpWrap = h('div', { class: 'me-bar' });
  private stVal = h('span');
  private stFill = h('div', { class: 'fill' });
  private tStagger = h('div', { class: 'tf-stagger' });
  private tStaggerFill = h('div', { class: 'fill' });
  private mpVal = h('span');
  private mpFill = h('div', { class: 'fill' });
  private castBar = h('div', { class: 'cast-bar' });
  private castName = h('span');
  private castTime = h('span');
  private castFill = h('div', { class: 'fill' });
  /** While you hold a parry: what it has kept off you, counting up. */
  private castKept = h('span', { class: 'kept' });
  private kept = 0;
  private keptAt = 0;
  /** While you have taken a form (the Firebeast), or are under one of your own great skills (LASTING): its name and the seconds it has left. */
  private formBar = h('div', { class: 'cast-bar form-bar' });
  private formName = h('span');
  private formTime = h('span');
  private formFill = h('div', { class: 'fill' });
  /** The status it counts down, when that ends (server clock), and the longest it was seen to have left: the bar's full length. */
  private formShown = '';
  private formEnds: number | null = null;
  private formTotal = 0;
  private errorEl = h('div', { class: 'skill-error' });
  private logLines = h('div', { class: 'log-lines' });
  private chatInput = h('input', { class: 'input interactive', placeholder: 'Press Enter to chat', maxlength: '200', 'aria-label': 'Chat' });
  private banner = h('div', { class: 'banner' });
  private countdown = h('div', { class: 'countdown' });
  private ko = h('div', { class: 'hud-panel ko-note' }, 'You have been knocked out. A Staff mage can raise you, or you will revive when the encounter ends.');
  private flash = h('div', { class: 'raid-flash' });
  private modal = h('div', { class: 'interactive' });
  private errorTimer = 0;
  private bannerQueue: { text: string; sub?: string; style: string }[] = [];
  private bannerBusy = false;
  private dutyKey = '';

  constructor(world: World, handlers: HudHandlers) {
    this.world = world;
    this.handlers = handlers;
    this.opening = openingOf(world.hotbar);
    // Target frame.
    this.tBar.append(this.tGhost, this.tFill);
    const castBar = h('div', { class: 'bar cast' }, this.tCastFill);
    this.tCast.append(this.tCastName, castBar);
    this.tStagger.append(h('div', { class: 'tf-stagger-lbl' }, 'Stagger'), h('div', { class: 'bar stagger' }, this.tStaggerFill));
    this.target.append(h('div', { class: 'tf-head' }, this.tName, this.tSub, this.tPct), this.tBar, this.tStagger, this.tCast, this.tStatus, this.tTot, this.tThreat);
    // Hotbar.
    const hotbar = h('div', { class: 'hud-panel hotbar interactive' });
    world.hotbar.forEach((id, i) => {
      const cd = h('div', { class: 'cd' });
      const cdt = h('div', { class: 'cdt' });
      const img = h('img', { src: skillIcon(id), alt: SKILLS[id]?.name ?? id, draggable: false });
      // Under the cooldown's shade, so that a skill on its way back uncovers its ring as it comes.
      const ring = id === this.opening?.id ? h('div', { class: 'open-ring', style: `--open:${OPEN_COLOR}` }) : null;
      const again = SKILLS[id]?.again ? h('div', { class: 'again-edge' }) : null;
      const el = h('div', { class: 'slot', 'data-skill': id }, img, ring, cd, cdt, again, again ? h('span', { class: 'again-mark' }, '2') : null, h('span', { class: 'key' }, HOTBAR_KEYS[i] === 'Space' ? '␣' : (HOTBAR_KEYS[i] ?? '')));
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        handlers.useSlot(i);
      });
      // While your weapon gleams, a word for what the Gleam would add to the skill, over a line that runs down.
      const bonus = SKILLS[id]?.gleam;
      const gleam = bonus ? h('div', { class: 'gleam-line' }) : null;
      if (bonus) el.append(h('div', { class: 'gleam-plate' }, bonus.plate), gleam as HTMLElement);
      const slot: SlotEl = { el, img, cd, cdt, id, gleam, again, shown: id };
      withTooltip(el, () => skillTooltip(slot.shown, secondUseLeft(world, slot.shown)));
      this.slots.push(slot);
      hotbar.appendChild(el);
      if (i === 0) {
        el.classList.add('basic');
        const basic = WEAPONS[world.meEntity()?.spawn.weapon ?? '']?.basic;
        if (basic?.combo) {
          const pips = basic.hits.map(() => h('i'));
          const hold = h('div', { class: 'combo-hold' });
          this.combo = { hits: basic.hits, pips, hold };
          el.append(h('div', { class: 'combo-pips' }, pips), hold);
        }
      }
      if (i === 5 || i === 7) hotbar.appendChild(h('div', { class: 'slot-sep' }));
    });
    const me = world.meEntity();
    const role = (me?.spawn.role ?? 'tank') as RoleId;
    const hpBar = h('div', { class: 'bar' }, this.hpGhost, this.hpFill, this.hpShield);
    this.hpLbl.textContent = 'HP';
    const hpWrap = h('div', { class: 'me-bar' }, h('div', { class: 'lbl' }, this.hpLbl, this.hpVal), hpBar);
    this.mpWrap.append(h('div', { class: 'lbl' }, h('span', null, ROLES[role].mp > 0 ? 'MP' : ''), this.mpVal), h('div', { class: 'bar mp' }, this.mpFill));

    this.castBar.append(h('div', { class: 'lbl' }, this.castName, this.castKept, this.castTime), h('div', { class: 'bar cast' }, this.castFill));
    this.formBar.append(h('div', { class: 'lbl' }, this.formName, this.formTime), h('div', { class: 'bar form' }, this.formFill));
    const stWrap = h('div', { class: 'me-bar' }, h('div', { class: 'lbl' }, h('span', null, 'Stamina'), this.stVal), h('div', { class: 'bar stamina' }, this.stFill));
    const meBars = h('div', { class: 'me-bars' }, hpWrap, ROLES[role].mp > 0 ? this.mpWrap : null, stWrap);
    // Log and chat.
    this.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        if (this.chatInput.value.trim()) handlers.chat(this.chatInput.value);
        this.chatInput.value = '';
        this.chatInput.blur();
      } else if (e.key === 'Escape') this.chatInput.blur();
    });
    const leave = h('button', { class: 'btn ghost small', onclick: () => confirm('Leave the dungeon? An AI companion will take your place.') && handlers.leave() }, 'Leave dungeon');
    // Who you play, as the lobby named them: the role and the hero.
    const hero = me?.spawn.hero ? HEROES[me.spawn.hero].name : (WEAPONS[me?.spawn.weapon ?? '']?.name ?? '');
    this.el = h(
      'div',
      { class: 'hud' },
      this.flash,
      h(
        'div',
        { class: 'left-col' },
        h('div', { class: 'top-actions interactive' }, leave, musicControl(), h('span', { class: 'who-am-i' }, `${ROLES[role].name} · ${hero}`)),
        this.party,
        h('div', { class: 'keys-help' }, 'WASD move · Mouse aim · Hold left click to attack · Right click, Q, E, R, F skills · 1–3 role skills and elixir · Space dodge · T follow · Wheel zoom · Enter chat'),
      ),
      this.target,
      h('div', { style: 'right:16px;top:16px;width:270px;display:flex;flex-direction:column;gap:10px' }, h('div', { class: 'hud-panel duty-panel', style: 'position:static;width:auto' }, this.dutyName, this.dutyMeta, this.dutyObj), h('div', { class: 'hud-panel minimap', style: 'position:static;width:auto' }, this.mini)),
      h('div', { class: 'hud-panel log interactive' }, this.logLines, this.chatInput),
      // Over the log: in a narrow window the longest warnings by the hotbar reach across it.
      h('div', { class: 'hotbar-wrap' }, this.errorEl, this.aggroAlert, this.castBar, this.formBar, meBars, hotbar),
      this.banner,
      this.countdown,
      this.ko,
      this.modal,
    );
    this.party.addEventListener('mouseleave', hideTooltip);
  }

  focusChat(): void {
    this.chatInput.focus();
  }

  chatFocused(): boolean {
    return document.activeElement === this.chatInput;
  }

  log(text: string, cls = 'sys'): void {
    this.logLines.appendChild(h('div', { class: cls }, text));
    while (this.logLines.childElementCount > 120) this.logLines.firstElementChild?.remove();
    this.logLines.scrollTop = this.logLines.scrollHeight;
  }

  chat(from: string, text: string): void {
    this.logLines.appendChild(h('div', { class: 'chat' }, h('span', { class: 'from' }, `${from}: `), text));
    this.logLines.scrollTop = this.logLines.scrollHeight;
  }

  error(text: string): void {
    this.errorEl.textContent = text;
    this.errorEl.style.opacity = '1';
    clearTimeout(this.errorTimer);
    this.errorTimer = window.setTimeout(() => (this.errorEl.style.opacity = '0'), 1400);
  }

  pressed(index: number): void {
    const s = this.slots[index];
    if (!s) return;
    s.el.classList.add('pressed');
    setTimeout(() => s.el.classList.remove('pressed'), 110);
  }

  /** Your Gleam went into this skill: its slot flares as the others go dark. */
  gleamSpent(skillId: string): void {
    const s = this.slots.find((x) => x.id === skillId);
    if (!s) return;
    s.el.classList.add('gleam-spent');
    setTimeout(() => s.el.classList.remove('gleam-spent'), 350);
  }

  showBanner(text: string, sub: string | undefined, style: string): void {
    this.bannerQueue.push({ text, sub, style });
    if (!this.bannerBusy) this.nextBanner();
  }

  private nextBanner(): void {
    const b = this.bannerQueue.shift();
    if (!b) {
      this.bannerBusy = false;
      return;
    }
    this.bannerBusy = true;
    clear(this.banner, h('div', { class: 'b-text' }, b.text), b.sub ? h('div', { class: 'b-sub' }, b.sub) : null, h('div', { class: 'b-rule' }));
    this.banner.className = `banner ${b.style} show`;
    const hold = b.style === 'complete' || b.style === 'boss' ? 3200 : 2200;
    setTimeout(() => {
      this.banner.classList.remove('show');
      setTimeout(() => this.nextBanner(), 500);
    }, hold);
  }

  showResults(results: MemberResult[], time: number, wipes: number, onLeave: () => void): void {
    const total = results.reduce((s, r) => s + r.damage, 0) || 1;
    clear(
      this.modal,
      h(
        'div',
        { class: 'modal-shade' },
        h(
          'div',
          { class: 'panel modal results' },
          h('div', { class: 'panel-title' }, 'Duty Complete', h('span', { class: 'sub' }, this.world.duty.name)),
          h(
            'div',
            { class: 'body' },
            h('div', { class: 'stats' }, h('div', null, h('b', null, fmtTime(time)), h('span', { class: 'muted small' }, 'Clear time')), h('div', null, h('b', null, String(this.world.duty.bossCount)), h('span', { class: 'muted small' }, 'Bosses defeated')), h('div', null, h('b', null, String(wipes)), h('span', { class: 'muted small' }, 'Wipes'))),
            h(
              'table',
              null,
              h('thead', null, h('tr', null, h('th', null, 'Player'), h('th', null, 'Hero'), h('th', { class: 'num' }, 'Damage'), h('th', { class: 'num' }, 'DPS'), h('th', { class: 'num' }, 'Healing'), h('th', { class: 'num' }, 'KOs'))),
              h(
                'tbody',
                null,
                results.map((r) => {
                  const icon = h('span');
                  icon.innerHTML = roleIcon(r.role, 18);
                  return h(
                    'tr',
                    null,
                    h('td', null, icon, ' ', r.name, r.bot ? h('span', null, ' ', h('span', { class: 'ai-badge' }, 'AI')) : null),
                    h('td', null, HEROES[r.hero]?.name ?? '', ' ', h('span', { class: 'muted small' }, WEAPONS[r.weapon]?.name ?? r.weapon)),
                    h('td', { class: 'num' }, `${fmtNum(r.damage)} `, h('span', { class: 'muted small' }, `${Math.round((r.damage / total) * 100)}%`)),
                    h('td', { class: 'num' }, fmtNum(r.damage / Math.max(1, time))),
                    h('td', { class: 'num' }, fmtNum(r.healing)),
                    h('td', { class: 'num' }, String(r.deaths)),
                  );
                }),
              ),
            ),
            h('div', { class: 'ready-actions' }, h('button', { class: 'btn primary', onclick: onLeave }, 'Return to lobby'), h('button', { class: 'btn ghost', onclick: () => clear(this.modal) }, 'Stay a while')),
          ),
        ),
      ),
    );
  }

  // ── Per-frame update ─────────────────────────────────────────────────────────────────────

  update(targetId: number | null, me: { x: number; y: number }, full: boolean): void {
    const world = this.world;
    const now = world.serverNow();
    const meEnt = world.meEntity();
    const meSnap = meEnt?.snap;
    this.updateHotbar(now, me);
    if (meSnap) {
      const hpPct = (meSnap.hp / meSnap.mh) * 100;
      this.hpVal.textContent = `${fmtNum(meSnap.hp)} / ${fmtNum(meSnap.mh)}`;
      this.hpFill.style.width = `${hpPct}%`;
      this.hpGhost.style.width = `${((meEnt?.ghostHp ?? meSnap.hp) / meSnap.mh) * 100}%`;
      this.hpShield.style.width = `${Math.min(100, ((meSnap.b ?? 0) / meSnap.mh) * 100)}%`;
      if (world.me) {
        this.stVal.textContent = `${world.me.stamina} / ${world.me.maxStamina}`;
        this.stFill.style.width = `${(world.me.stamina / world.me.maxStamina) * 100}%`;
      }
      if (meSnap.mm) {
        this.mpVal.textContent = `${fmtNum(meSnap.mp ?? 0)} / ${fmtNum(meSnap.mm)}`;
        this.mpFill.style.width = `${((meSnap.mp ?? 0) / meSnap.mm) * 100}%`;
      }
      const c = meSnap.c;
      if (c) {
        const p = Math.min(1, Math.max(0, (now - c[1]) / Math.max(0.01, c[2] - c[1])));
        this.castBar.classList.add('show');
        this.castName.textContent = c[0];
        this.castTime.textContent = `${Math.max(0, c[2] - now).toFixed(1)}s`;
        this.updateGuard(world.me?.absorbed, meSnap.mh, p);
      } else {
        this.castBar.classList.remove('show');
        this.kept = 0;
      }
      this.ko.classList.toggle('show', !!meSnap.d);
    }
    this.updateTarget(targetId, now);
    this.updateAggroAlert(me);
    // Raidwide warning: flash the screen edges just before it lands.
    const raid = world.telegraphs.some((t) => t.style === 'raidwide' && t.end - now < 0.9 && t.end - now > 0);
    this.flash.classList.toggle('on', raid);
    if (!full) return;
    this.updateParty(targetId);
    this.updateDuty(now);
    this.drawMinimap(me);
  }

  /**
   * How the bar over the hotbar shows a wind-up `p` (0 to 1) of the way through. A spell's fills up.
   * A parry's is a guard: whole at first, closing on its middle as the slash comes, hotter for all
   * it has kept off you, which counts up over it.
   */
  private updateGuard(absorbed: number | undefined, maxHp: number, p: number): void {
    const guard = absorbed !== undefined;
    this.castBar.classList.toggle('guard', guard);
    this.castFill.style.left = guard ? `${p * 50}%` : '';
    this.castFill.style.width = `${(guard ? 1 - p : p) * 100}%`;
    const at = performance.now() / 1000;
    this.kept = guard ? countUp(this.kept, absorbed, at - this.keptAt) : 0;
    this.keptAt = at;
    const text = guard ? `${fmtNum(Math.round(this.kept))} kept off` : '';
    if (this.castKept.textContent !== text) this.castKept.textContent = text;
    if (guard) this.castBar.style.setProperty('--heat', parryHeat(this.kept, maxHp).toFixed(2));
  }

  private updateHotbar(now: number, me: { x: number; y: number }): void {
    const world = this.world;
    const mine = world.me;
    const meSnap = world.meEntity()?.snap;
    // A form (the Firebeast) has only its own basic attack: the slot shows its blow, and every
    // other skill is greyed until it ends, while a bar counts its seconds down.
    const formStatus = (meSnap?.s ?? []).find(([id]) => STATUSES[id]?.form && FORMS[id]);
    const form = formStatus ? FORMS[formStatus[0]] : undefined;
    // So do your own great skills, for as long as they last. The last second blinks.
    const own = formStatus ? undefined : (meSnap?.s ?? []).find(([id]) => LASTING[id]);
    const lasting = formStatus ?? own;
    if (lasting) {
      const [id, seconds] = lasting;
      if (id !== this.formShown) {
        this.formShown = id;
        this.formEnds = null;
        this.formTotal = lasts(world.hotbar, id);
      }
      // Snapshots come ten times a second: count down smoothly between them from the server clock.
      const ends = (this.formEnds ??= now + Math.max(0, seconds));
      if (Math.abs(now + seconds - ends) > 0.3) this.formEnds = now + seconds;
      const left = Math.max(0, (this.formEnds ?? ends) - now);
      this.formTotal = Math.max(this.formTotal, left);
      const { look, says } = LASTING[id] ?? { look: '', says: '' };
      this.formBar.className = `cast-bar form-bar show${own ? ` lasting ${look}${left < 1 ? ' ending' : ''}` : ''}`;
      this.formName.textContent = form?.name ?? `${STATUSES[id]?.name ?? ''} · ${says}`;
      this.formTime.textContent = `${left.toFixed(1)}s`;
      this.formFill.style.width = `${Math.min(100, (left / Math.max(0.1, this.formTotal)) * 100)}%`;
    } else {
      this.formBar.classList.remove('show');
      this.formShown = '';
    }
    // A combo's slot shows the hit the next swing is, with a pip for each one landed on the way to
    // it, over a line that runs down until the place in the combo is lost.
    const step = this.combo && mine && !form ? mine.chain : 0;
    if (this.combo) {
      this.combo.pips.forEach((pip, i) => (pip.className = i < step ? 'done' : i === step ? 'next' : ''));
      this.combo.hold.style.width = `${Math.min(1, Math.max(0, ((mine?.hold ?? now) - now) / COMBO_HOLD)) * 100}%`;
    }
    // Committed to a wind-up (a parry, a great leap), you can only roll: every other skill is greyed until
    // it is over, and none would take a Gleam now. The one in use stands out, with its Gleam's word if it
    // took it at the press.
    const cast = meSnap?.c;
    const held = cast && now < cast[2] && SKILLS[cast[4]]?.commit ? cast[4] : null;
    const lit = held !== null && !!world.acts.get(world.meId)?.g;
    // Your weapon gleams: every skill with a Gleam bonus that is ready lights up until one is used.
    const gleam = mine?.gleam && !form && !meSnap?.d ? Math.max(0, mine.gleam - now) : 0;
    const ring = !!this.opening && !form && !meSnap?.d && this.foeOpen(this.opening, me, gleam > 0);
    for (const slot of this.slots) {
      const def = SKILLS[slot.id];
      if (!def || !mine) continue;
      const shown = def.slot !== 'basic' ? slot.id : form ? (form.basic.hits[0] as string) : (this.combo?.hits[step] ?? slot.id);
      if (shown !== slot.shown) {
        slot.shown = shown;
        slot.img.src = skillIcon(shown);
        slot.img.alt = SKILLS[shown]?.name ?? shown;
      }
      const locked = !!form && def.slot !== 'basic';
      slot.el.classList.toggle('form-locked', locked);
      slot.el.classList.toggle('form-basic', !!form && def.slot === 'basic');
      // A second use needs no cooldown and costs nothing: the slot is as good as ready until it is gone.
      const again = def.again && !locked && !meSnap?.d ? secondUseLeft(world, slot.id) : 0;
      let remaining = 0;
      const cd = mine.cds[slot.id];
      if (cd && cd > now && !again) remaining = cd - now;
      const frac = def.cooldown > 0 ? Math.min(1, remaining / def.cooldown) : 0;
      slot.cd.style.background = frac > 0 ? `conic-gradient(rgba(0,0,0,0.05) ${(1 - frac) * 360}deg, rgba(6, 8, 14, 0.72) 0deg)` : '';
      if (def.slot === 'dodge') {
        // Rolls left in the stamina bar.
        slot.cdt.textContent = String(Math.floor(mine.stamina / def.stamina));
      } else slot.cdt.textContent = remaining > 0.9 ? String(Math.ceil(remaining)) : '';
      const short = !again && (def.mp > (meSnap?.mp ?? 0) || def.stamina > mine.stamina);
      const busy = held !== null && held !== slot.id && def.slot !== 'dodge';
      slot.el.classList.toggle('held', held === slot.id);
      slot.el.classList.toggle('unusable', short || locked || busy || !!meSnap?.d);
      if (slot.gleam) {
        slot.el.classList.toggle('held-gleam', lit && held === slot.id);
        slot.el.classList.toggle('gleam', gleam > 0 && remaining <= 0 && held === null);
        slot.el.classList.toggle('gleam-soon', gleam > 0 && (remaining > 0 || held !== null) && !(lit && held === slot.id));
        slot.gleam.style.width = `${Math.min(1, gleam / GLEAM_WINDOW) * 100}%`;
      }
      if (slot.again) {
        slot.el.classList.toggle('again', again > 0);
        slot.again.style.setProperty('--left', String(Math.min(1, again / (def.again ?? 1))));
      }
      if (def === this.opening) slot.el.classList.toggle('open', ring);
      slot.el.classList.toggle('glow', def.slot === 'ult' && frac === 0 && !short && !locked && !busy && !meSnap?.d);
    }
  }

  /** Whether a foe in reach is open to your killing blow now, as it would go off: with its Gleam's reach if your weapon gleams. */
  private foeOpen(skill: SkillDef, me: { x: number; y: number }, gleams: boolean): boolean {
    const { world } = this;
    return openFoes(gleams ? gleamed(skill) : skill, { x: me.x, y: me.y, s: world.meEntity()?.snap.s }, world.enemies(), (foe) => lineOfSight(world.map, me, foe)).length > 0;
  }

  private updateTarget(targetId: number | null, now: number): void {
    const t = targetId != null ? this.world.ents.get(targetId) : undefined;
    if (!t || t.removed) {
      this.target.classList.remove('show');
      return;
    }
    this.target.classList.add('show');
    const s = t.snap;
    const enemy = t.spawn.team === 'enemy';
    this.tName.textContent = t.spawn.name;
    this.tSub.textContent = t.spawn.kind === 'boss' ? `Boss ${t.spawn.bossNumber ?? ''}` : enemy ? (t.spawn.mob === 'elite' ? 'Elite' : '') : `${ROLES[(t.spawn.role ?? 'tank') as RoleId].name}${t.spawn.bot ? ' · AI' : ''}`;
    const hp = this.world.hpShown(t, performance.now() / 1000);
    this.tPct.textContent = `${((hp / s.mh) * 100).toFixed(1)}%`;
    this.tBar.className = enemy ? 'bar enemy' : 'bar';
    this.tFill.style.width = `${(hp / s.mh) * 100}%`;
    this.tGhost.style.width = `${(t.ghostHp / s.mh) * 100}%`;
    if (s.g) {
      const staggered = (s.s ?? []).some(([id]) => id === 'staggered');
      this.tStagger.style.display = 'flex';
      this.tStagger.classList.toggle('full', staggered);
      this.tStaggerFill.style.width = `${staggered ? 100 : (s.g[0] / s.g[1]) * 100}%`;
    } else this.tStagger.style.display = 'none';
    if (s.c) {
      const p = Math.min(1, Math.max(0, (now - s.c[1]) / Math.max(0.01, s.c[2] - s.c[1])));
      this.tCast.className = `tf-cast show${s.c[3] ? ' interruptible' : ''}`;
      clear(this.tCastName, h('span', null, s.c[0]), h('span', null, `${Math.max(0, s.c[2] - now).toFixed(1)}s`));
      this.tCastFill.style.width = `${p * 100}%`;
    } else this.tCast.className = 'tf-cast';
    const key = JSON.stringify((s.s ?? []).map((x) => [x[0], Math.ceil(x[1]), x[2]]));
    if (this.tStatus.dataset.key !== key) {
      this.tStatus.dataset.key = key;
      clear(this.tStatus, statusChips(s.s, 14));
    }
    const tot = s.t != null ? this.world.ents.get(s.t) : undefined;
    this.tTot.textContent = tot ? `Targeting ${tot.id === this.world.meId ? 'you' : tot.spawn.name}` : '';
    this.updateThreat(t.spawn.team === 'enemy' ? s.ag : undefined, s.a);
  }

  /**
   * Bars of who holds the target's aggro (100%) and how close the others are to pulling it. The
   * server sends each hero's aggro as a share of the holder's; a monster turns at 110% (130% off
   * a tank), and the bar fills to that line.
   */
  private updateThreat(table: [number, number][] | undefined, holder: number | undefined): void {
    const key = JSON.stringify([table, holder]);
    if (this.tThreat.dataset.key === key) return;
    this.tThreat.dataset.key = key;
    if (!table?.length) {
      clear(this.tThreat);
      return;
    }
    const turnsAt = pullLine(this.world, holder);
    const rows = table.map(([id, pct]) => {
      const who = this.world.ents.get(id);
      const role = (who?.spawn.role ?? 'tank') as RoleId;
      const mine = id === this.world.meId;
      const isHolder = id === holder;
      const fill = isHolder ? 100 : Math.min(100, (pct / turnsAt) * 100);
      return h(
        'div',
        { class: `threat-row${mine ? ' me' : ''}${isHolder ? ' holder' : ''}${!isHolder && pct >= turnsAt * 0.85 ? ' close' : ''}`, title: isHolder ? 'Holds its aggro' : `${pct}% of the holder's aggro: it turns at ${turnsAt}%` },
        h('span', { class: 'threat-name', style: `color:${ROLES[role].color}` }, mine ? 'You' : (who?.spawn.name ?? '?')),
        h('div', { class: 'threat-bar' }, h('div', { class: 'threat-fill', style: `width:${fill.toFixed(1)}%` })),
        h('span', { class: 'threat-pct' }, `${pct}%`),
      );
    });
    clear(this.tThreat, h('div', { class: 'threat-title' }, 'Aggro'), ...rows);
  }

  /**
   * A warning by the hotbar. Not a tank: you are close to pulling a monster off whoever holds it,
   * or something has come for you. A tank: monsters near you are loose on the party. Those on a hero
   * no monster can hurt (the Firebeast) can wait, but must be back on the tank by the time the form
   * ends: they count as loose once it has little time left.
   */
  private updateAggroAlert(me: { x: number; y: number }): void {
    const world = this.world;
    const meEnt = world.meEntity();
    if (!meEnt || meEnt.snap.d) {
      this.aggroAlert.className = 'aggro-alert';
      return;
    }
    const tank = meEnt.spawn.role === 'tank';
    let onMe = 0;
    let loose = 0;
    let onForm = 0;
    let formLeft = Infinity;
    let formName = '';
    let closest = 0;
    const tankLine = Math.round(AGGRO_TANK_STICK * 100);
    for (const e of world.enemies()) {
      if (e.removed || e.diedAt || e.snap.a === undefined || Math.hypot(e.x - me.x, e.y - me.y) > 24) continue;
      if (e.snap.a === world.meId) onMe++;
      else {
        const holder = world.ents.get(e.snap.a);
        if (tank && holder?.spawn.role !== 'tank') {
          const form = holder ? immuneForm(holder.snap) : null;
          if (form && form.left > FORM_TAKE_BACK) {
            onForm++;
            formLeft = Math.min(formLeft, form.left);
            formName = form.name;
          } else loose++;
        }
        const mine = e.snap.ag?.find(([id]) => id === world.meId)?.[1] ?? 0;
        if (holder?.spawn.role === 'tank') closest = Math.max(closest, mine);
      }
    }
    let cls = '';
    let text = '';
    if (tank) {
      if (loose) {
        cls = 'loose';
        text = `${loose} loose on the party — grab ${loose === 1 ? 'it' : 'them'}!`;
      } else if (onForm) {
        cls = 'pulling';
        text = `${onForm} on the ${formName}, harmless for ${Math.ceil(formLeft)}s more — take ${onForm === 1 ? 'it' : 'them'} back as the form ends`;
      }
    } else if (onMe && world.formOf(world.meId)) {
      // No monster can hurt a form (the Firebeast), but it will still be after you when the form ends.
      cls = 'have';
      text = `${onMe === 1 ? 'One is' : `${onMe} are`} after you — they cannot hurt the ${FORMS[world.formOf(world.meId) ?? '']?.name ?? 'beast'}, but get to the tank before it ends`;
    } else if (onMe) {
      cls = 'have';
      text = `You have aggro! ${onMe === 1 ? 'It is' : `${onMe} are`} coming for you — get to the tank`;
    } else if (closest >= tankLine * 0.85) {
      cls = 'pulling';
      text = `Pulling aggro: ${closest}% of the tank's (it turns at ${tankLine}%) — ease off`;
    }
    this.aggroAlert.className = `aggro-alert${cls ? ` show ${cls}` : ''}`;
    if (this.aggroAlert.textContent !== text) this.aggroAlert.textContent = text;
  }

  private updateParty(targetId: number | null): void {
    const world = this.world;
    const members = world.partyMembers().sort((a, b) => (a.id === world.meId ? -1 : b.id === world.meId ? 1 : 0));
    // Which party member each targeted enemy is attacking.
    const aggroOn = targetId != null ? world.ents.get(targetId)?.snap.a : undefined;
    for (const [i, m] of members.entries()) {
      let row = this.rows.get(m.id);
      if (!row) {
        row = this.makeRow(m, i);
        this.rows.set(m.id, row);
        this.party.appendChild(row.el);
      }
      const s = m.snap;
      row.el.classList.toggle('dead', !!s.d);
      row.el.classList.toggle('targeted', targetId === m.id);
      row.hp.textContent = s.d ? 'KO' : fmtNum(s.hp);
      row.fill.style.width = `${(s.hp / s.mh) * 100}%`;
      row.ghost.style.width = `${(m.ghostHp / s.mh) * 100}%`;
      row.shield.style.width = `${Math.min(100, ((s.b ?? 0) / s.mh) * 100)}%`;
      if (row.mpFill && s.mm) row.mpFill.style.width = `${((s.mp ?? 0) / s.mm) * 100}%`;
      const key = JSON.stringify((s.s ?? []).map((x) => [x[0], Math.ceil(x[1]), x[2]]));
      if (row.status.dataset.key !== key) {
        row.status.dataset.key = key;
        clear(row.status, statusChips(s.s, 8));
      }
      const cast = s.c ? h('span', { class: 'cast-mini' }, `▸ ${s.c[0]}`) : null;
      const aggro = aggroOn === m.id ? h('span', { class: 'aggro-pip', title: 'Your target is attacking this hero' }, '◆') : null;
      const extraKey = `${s.c?.[0] ?? ''}|${aggroOn === m.id}|${s.ai ?? ''}`;
      if (row.extra.dataset.key !== extraKey) {
        row.extra.dataset.key = extraKey;
        clear(row.extra, aggro, cast, s.ai && !m.spawn.bot ? h('span', { class: 'ai-badge', title: 'AI is playing for this hero' }, 'AUTO') : null);
      }
    }
  }

  private makeRow(m: ClientEntity, index: number): MemberRow {
    const role = (m.spawn.role ?? 'tank') as RoleId;
    const icon = h('div', { class: 'pl-icon' });
    icon.innerHTML = roleIcon(role, 22);
    const name = h('span', { class: 'pl-name' }, m.spawn.name);
    const hp = h('span', { class: 'pl-hp' });
    const fill = h('div', { class: 'fill' });
    const ghost = h('div', { class: 'ghost' });
    const shield = h('div', { class: 'shield' });
    const extra = h('span');
    const status = h('div', { class: 'pl-status' });
    const hasMp = ROLES[role].mp > 0;
    const mpFill = hasMp ? h('div', { class: 'fill' }) : null;
    const mpBar = hasMp ? h('div', { class: 'bar mp' }, mpFill) : null;
    const el = h(
      'div',
      { class: `pl-member${m.id === this.world.meId ? ' me' : ''}`, title: `F${index + 1}` },
      icon,
      h('div', { class: 'pl-top' }, name, m.spawn.bot ? h('span', { class: 'ai-badge' }, 'AI') : null, extra, hp),
      h('div', { class: 'pl-bars' }, h('div', { class: 'bar' }, ghost, fill, shield), mpBar),
      status,
    );
    el.addEventListener('click', () => this.handlers.setTarget(m.id));
    return { el, name, hp, fill, ghost, shield, mpBar, mpFill, status, extra };
  }

  private updateDuty(now: number): void {
    const d = this.world.duty;
    const elapsed = d.phase === 'countdown' ? 0 : (d.completedAt ?? now) - d.startsAt;
    this.dutyName.textContent = d.name;
    clear(this.dutyMeta, h('span', null, `Bosses ${d.bossesDefeated}/${d.bossCount}${d.wipes ? ` · Wipes ${d.wipes}` : ''}`), h('span', null, fmtTime(elapsed)));
    const key = JSON.stringify(d.rooms.map((r) => [r.status, r.wave])) + d.phase + d.sealed;
    if (key !== this.dutyKey) {
      this.dutyKey = key;
      const current = d.rooms.find((r) => r.status !== 'cleared');
      clear(
        this.dutyObj,
        d.rooms
          .filter((r) => r.kind !== 'entrance')
          .map((r) => {
            const done = r.status === 'cleared';
            const isCur = r === current;
            const label = r.kind === 'boss' ? `Defeat ${r.bossName ?? 'the boss'}` : `Clear the ${r.name}`;
            const right = r.kind === 'trash' && r.status === 'active' ? `${Math.min(r.wave + 1, r.waves)}/${r.waves}` : r.kind === 'boss' && r.status === 'active' && d.sealed ? 'Sealed' : '';
            return h('div', { class: `obj${done ? ' done' : ''}${isCur ? ' current' : ''}${r.kind === 'boss' ? ' boss' : ''}` }, h('span', { class: 'mk' }, done ? '✓' : isCur ? '▸' : r.kind === 'boss' ? '♛' : '·'), h('span', null, label), h('span', { class: 'on' }, right));
          }),
      );
    }
    if (d.phase === 'countdown') {
      const left = Math.max(0, Math.ceil(d.startsAt - now));
      clear(this.countdown, 'The way will open in', h('b', null, String(left)));
    } else if (this.countdown.childElementCount) clear(this.countdown);
  }

  private drawMinimap(me: { x: number; y: number }): void {
    const world = this.world;
    const map = world.map;
    if (this.miniVersion !== world.mapVersion || !this.miniImg) {
      this.miniVersion = world.mapVersion;
      const c = document.createElement('canvas');
      c.width = map.w;
      c.height = map.h;
      const g = c.getContext('2d') as CanvasRenderingContext2D;
      const img = g.createImageData(map.w, map.h);
      for (let i = 0; i < map.tiles.length; i++) {
        const t = map.tiles[i];
        const o = i * 4;
        if (t === T_FLOOR) img.data.set([120, 130, 150, 255], o);
        else if (t === T_GATE) img.data.set([236, 211, 145, 255], o);
        else img.data.set([0, 0, 0, 0], o);
      }
      g.putImageData(img, 0, 0);
      this.miniImg = c;
    }
    const g = this.mini.getContext('2d') as CanvasRenderingContext2D;
    const W = this.mini.width;
    const H = this.mini.height;
    g.clearRect(0, 0, W, H);
    // A 90x66 tile window around you.
    const viewW = 90;
    const viewH = (viewW * H) / W;
    const scale = W / viewW;
    const ox = me.x - viewW / 2;
    const oy = me.y - viewH / 2;
    g.imageSmoothingEnabled = false;
    g.globalAlpha = 0.85;
    g.drawImage(this.miniImg, -ox * scale, -oy * scale, map.w * scale, map.h * scale);
    g.globalAlpha = 1;
    const dot = (x: number, y: number, r: number, color: string): void => {
      g.fillStyle = color;
      g.beginPath();
      g.arc((x - ox) * scale, (y - oy) * scale, r, 0, Math.PI * 2);
      g.fill();
    };
    // Objectives.
    const current = world.duty.rooms.find((r) => r.status !== 'cleared');
    if (current) {
      g.strokeStyle = 'rgba(236, 211, 145, 0.9)';
      g.lineWidth = 3;
      g.setLineDash([8, 6]);
      g.beginPath();
      g.arc((current.center.x - ox) * scale, (current.center.y - oy) * scale, 18, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
    }
    for (const e of world.ents.values()) {
      if (e.removed || e.diedAt) continue;
      if (e.spawn.team === 'enemy') {
        if (e.spawn.kind === 'boss') dot(e.x, e.y, 9, '#ff5b4a');
        else dot(e.x, e.y, 4, '#ff8f6a');
      }
    }
    for (const e of world.partyMembers()) if (e.id !== world.meId) dot(e.x, e.y, 6, ROLES[(e.spawn.role ?? 'tank') as RoleId].color);
    dot(me.x, me.y, 8, '#fff3d0');
  }
}

/** The share of the holder's aggro at which a monster turns: 130% off a tank, 110% otherwise. */
function pullLine(world: World, holder: number | undefined): number {
  const role = holder != null ? world.ents.get(holder)?.spawn.role : undefined;
  return Math.round((role === 'tank' ? AGGRO_TANK_STICK : AGGRO_STICK) * 100);
}

/**
 * The skills you have sent the server and what came of them, as far as is known: which of them still
 * keeps it from taking another (SKILL_LOCK), and which is used though the word of that has yet to
 * come. All of it is counted from when a skill was sent. The server hears of it a moment later, but
 * of the next one just as much later, so this comes out right on any line. The times the server
 * gives are a round trip old by the time a press that goes by them arrives.
 */
import { SKILL_LOCK } from '../../shared/constants.js';
import { SKILLS } from '../../shared/content/classes.js';

/** How long after a lock ends the next skill is sent (seconds), so that a quick message does not bring it a hair too soon. */
export const TURN_MARGIN = 0.02;
/** Seconds after which the word of what came of a skill is no longer waited for. */
const ANSWER_WAIT = 1;

interface Cast {
  id: string;
  /** When it was sent (client seconds), and how long after that it goes off. */
  sent: number;
  windup: number;
  /** It was ready, as far as was known: it is taken to go off until the server says no. */
  ready: boolean;
  /** The server has said that it goes off. */
  taken?: true;
}

const goesOff = (c: Cast): number => c.sent + c.windup;
const commits = (c: Cast): boolean => !!SKILLS[c.id]?.commit;

export class Casts {
  private list: Cast[] = [];

  /** A skill is sent (client seconds). `instant`: its Gleam will spare it its wind-up. */
  sent(id: string, now: number, ready: boolean, instant = false): void {
    this.list = this.list.filter((c) => now < goesOff(c) + ANSWER_WAIT);
    const def = SKILLS[id];
    // (One that commits you is paid for at the press, and holds the next back at once: only the word
    // that you stand in it says why nothing else can be used.)
    this.list.push({ id, sent: now, windup: def && !def.commit && !instant ? def.windup : 0, ready });
  }

  /** The server says a skill goes off, after so long a wind-up. Returns when that press was sent, if it is known. */
  taken(id: string, windup: number): number | undefined {
    const cast = this.unanswered(id, true);
    if (cast) Object.assign(cast, { windup, taken: true });
    return cast?.sent;
  }

  /** The server refused one. */
  refused(id: string): void {
    const cast = this.unanswered(id, false);
    this.list = this.list.filter((c) => c !== cast);
  }

  /** You roll, out of any wind-up. */
  rolled(now: number): void {
    this.list = this.list.filter((c) => goesOff(c) <= now && !(commits(c) && !c.taken));
  }

  /** The server says something broke your wind-up off. */
  interrupted(): void {
    this.list = this.list.filter((c) => !(c.taken && c.windup > 0));
  }

  /** Seconds to wait before the server will take another skill. During a wind-up that is none: it says no to that, and why. */
  lockLeft(now: number): number {
    const from = this.list.filter((c) => (c.ready || c.taken) && now >= goesOff(c)).map(goesOff);
    return Math.max(0, Math.max(0, ...from) + SKILL_LOCK + TURN_MARGIN - now);
  }

  /** How often a skill has been used without its cooldown showing it yet: it was sent and nothing has been heard of it, or its wind-up is only just over. */
  untold(id: string, now: number): number {
    return this.list.filter((c) => c.id === id && c.ready && now < goesOff(c) + ANSWER_WAIT && (!c.taken || (c.windup > 0 && !commits(c) && now >= goesOff(c)))).length;
  }

  /** The press an answer is to: of several of one skill, the one most likely to have gone off, or not to. */
  private unanswered(id: string, went: boolean): Cast | undefined {
    const open = this.list.filter((c) => c.id === id && !c.taken);
    return open.find((c) => c.ready === went) ?? open[0];
  }
}

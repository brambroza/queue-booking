/**
 * Conversation rules of the platform OA bot: bot mode vs "talking to a person",
 * support hours, when to offer a person, when to alert the team.
 *
 * Pure: takes the stored state, the parsed intent and "now", returns what to
 * answer and the next state. The server part only executes the decision.
 */
import type { ParsedIntent, PlatformIntent } from './intents';

export type PlatformUserState = {
  mode: 'bot' | 'human';
  /** ISO time the human mode ends by itself. */
  humanUntil: string | null;
  humanRequestedAt: string | null;
  /** Last hand-off email, for the 30-minute dedup. */
  humanNotifiedAt: string | null;
  /** Last outage (P1) email, for the 1-hour dedup. */
  p1NotifiedAt: string | null;
  unknownStreak: number;
};

export const INITIAL_USER_STATE: PlatformUserState = {
  mode: 'bot',
  humanUntil: null,
  humanRequestedAt: null,
  humanNotifiedAt: null,
  p1NotifiedAt: null,
  unknownStreak: 0,
};

/** How long a person stays with the team before the bot answers again. */
export const HUMAN_MODE_HOURS = 24;
/** One hand-off email per person per this many minutes. */
export const HANDOFF_EMAIL_DEDUP_MINUTES = 30;
/** One outage email per person per this many minutes. */
export const P1_EMAIL_DEDUP_MINUTES = 60;
/** Unknown answers in a row before "talk to a person" is offered first. */
export const UNKNOWN_STREAK_FOR_HUMAN = 2;

/** Support hours, Asia/Bangkok: Monday to Friday, 09:00 up to (not including) 18:00. */
export const SUPPORT_OPEN_HOUR = 9;
export const SUPPORT_CLOSE_HOUR = 18;

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Weekday (0 = Sunday) and minutes after midnight in Bangkok. Thailand has no
 * daylight saving, so a fixed +7 h offset is exact and the server clock zone
 * never matters.
 *
 * @param now - Any instant.
 */
export function bangkokClock(now: Date): { weekday: number; minutes: number } {
  const shifted = new Date(now.getTime() + BANGKOK_OFFSET_MS);
  return { weekday: shifted.getUTCDay(), minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes() };
}

/**
 * Whether the team is at work at this instant.
 *
 * @param now - Any instant.
 */
export function isSupportHours(now: Date): boolean {
  const { weekday, minutes } = bangkokClock(now);
  if (weekday === 0 || weekday === 6) return false;
  return minutes >= SUPPORT_OPEN_HOUR * 60 && minutes < SUPPORT_CLOSE_HOUR * 60;
}

/**
 * Mode in force at `now`: human mode lapses once `humanUntil` has passed.
 *
 * @param state - Stored state.
 * @param now - Current time.
 */
export function effectiveMode(state: PlatformUserState, now: Date): 'bot' | 'human' {
  if (state.mode !== 'human') return 'bot';
  if (!state.humanUntil) return 'human';
  const until = new Date(state.humanUntil).getTime();
  return Number.isFinite(until) && until > now.getTime() ? 'human' : 'bot';
}

function olderThan(iso: string | null, minutes: number, now: Date): boolean {
  if (!iso) return true;
  const t = new Date(iso).getTime();
  return !Number.isFinite(t) || now.getTime() - t >= minutes * 60_000;
}

/** What the bot says. The server turns each kind into LINE messages. */
export type AnswerKind =
  | 'greeting'
  | 'menu'
  | 'pricing'
  | 'plan_detail'
  | 'trial'
  | 'demo_picker'
  | 'demo_link'
  | 'line_setup'
  | 'line_step'
  | 'line_check'
  | 'human_in_hours'
  | 'human_off_hours'
  | 'outage_received'
  | 'secret_warning'
  | 'unknown'
  | 'unknown_offer_human';

export type Decision = {
  /** null = the bot stays silent (the team answers in LINE OA Manager). */
  answer: AnswerKind | null;
  /** State to store. */
  next: PlatformUserState;
  /** Email the team about this person. */
  notifyTeam: boolean;
  /** Also send the outage (P1) email. */
  notifyOutage: boolean;
  /** Intent to write to the log. */
  loggedIntent: PlatformIntent;
  /** False for the fallback answers, for the "could not answer" statistic. */
  matched: boolean;
};

export type DecideInput = {
  state: PlatformUserState;
  parsed: ParsedIntent;
  now: Date;
  /** Sticker, image, file, location: answered as unknown without counting toward the streak. */
  nonText?: boolean;
};

const DIRECT_ANSWERS: Partial<Record<PlatformIntent, AnswerKind>> = {
  pricing: 'pricing',
  pricing_plan_detail: 'plan_detail',
  trial: 'trial',
  line_setup: 'line_setup',
  line_setup_step: 'line_step',
  line_setup_check: 'line_check',
  menu: 'menu',
  human_cancel: 'menu',
};

/**
 * Decide the answer to one message or button press.
 *
 * @param input - Stored state, parsed intent, current time.
 */
export function decideReply(input: DecideInput): Decision {
  const { parsed, now } = input;
  const mode = effectiveMode(input.state, now);
  // Human mode that ran out is cleared the first time the person writes again.
  const state: PlatformUserState = mode === 'bot' && input.state.mode === 'human'
    ? { ...input.state, mode: 'bot', humanUntil: null }
    : input.state;
  const base = { notifyTeam: false, notifyOutage: false, loggedIntent: parsed.intent, matched: true };

  // A credential in the chat is warned about in every mode.
  if (parsed.intent === 'secret_warning') {
    return { ...base, answer: 'secret_warning', next: state };
  }

  if (mode === 'human') {
    if (parsed.intent === 'human_cancel') {
      return { ...base, answer: 'menu', next: { ...state, mode: 'bot', humanUntil: null, unknownStreak: 0 } };
    }
    const outage = Boolean(parsed.outage) && !isSupportHours(now) && olderThan(state.p1NotifiedAt, P1_EMAIL_DEDUP_MINUTES, now);
    return {
      ...base,
      answer: outage ? 'outage_received' : null,
      next: outage ? { ...state, p1NotifiedAt: now.toISOString() } : state,
      notifyOutage: outage,
    };
  }

  if (parsed.intent === 'human') {
    const inHours = isSupportHours(now);
    const notify = olderThan(state.humanNotifiedAt, HANDOFF_EMAIL_DEDUP_MINUTES, now);
    const outage = Boolean(parsed.outage) && !inHours && olderThan(state.p1NotifiedAt, P1_EMAIL_DEDUP_MINUTES, now);
    return {
      ...base,
      answer: outage ? 'outage_received' : inHours ? 'human_in_hours' : 'human_off_hours',
      next: {
        ...state,
        mode: 'human',
        humanRequestedAt: now.toISOString(),
        humanUntil: new Date(now.getTime() + HUMAN_MODE_HOURS * 3_600_000).toISOString(),
        humanNotifiedAt: notify ? now.toISOString() : state.humanNotifiedAt,
        p1NotifiedAt: outage ? now.toISOString() : state.p1NotifiedAt,
        unknownStreak: 0,
      },
      notifyTeam: notify,
      notifyOutage: outage,
    };
  }

  if (parsed.intent === 'trial_demo') {
    const answer: AnswerKind = parsed.businessType || parsed.demoOther ? 'demo_link' : 'demo_picker';
    return { ...base, answer, next: { ...state, unknownStreak: 0 } };
  }

  const direct = DIRECT_ANSWERS[parsed.intent];
  if (direct) return { ...base, answer: direct, next: { ...state, unknownStreak: 0 } };

  // Unknown: a sticker or photo does not count toward offering a person.
  const streak = input.nonText ? state.unknownStreak : state.unknownStreak + 1;
  return {
    ...base,
    loggedIntent: 'unknown',
    matched: false,
    answer: streak >= UNKNOWN_STREAK_FOR_HUMAN ? 'unknown_offer_human' : 'unknown',
    next: { ...state, unknownStreak: streak },
  };
}

/**
 * Answer to a new friend (follow event). The state is reset to the bot.
 *
 * @param state - Stored state, if the person was seen before.
 */
export function decideFollow(state: PlatformUserState): Decision {
  return {
    answer: 'greeting',
    next: { ...state, mode: 'bot', humanUntil: null, unknownStreak: 0 },
    notifyTeam: false,
    notifyOutage: false,
    loggedIntent: 'menu',
    matched: true,
  };
}

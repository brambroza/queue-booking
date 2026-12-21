/**
 * Statistics of the platform OA bot, counted from the event log. Pure.
 */
import { PLATFORM_INTENTS, type PlatformIntent } from './intents';

export type StatEvent = { event_type: string; intent: string | null; matched: boolean | null };

export type PlatformBotStats = {
  /** Messages and button presses (follow / unfollow left out). */
  total: number;
  /** How many of them the bot had an answer for. */
  matched: number;
  unknown: number;
  /** unknown ÷ total, 0–100, one decimal. */
  unknown_rate: number;
  follows: number;
  unfollows: number;
  /** Requests for a person. */
  handoffs: number;
  by_intent: Array<{ intent: PlatformIntent; count: number }>;
};

/**
 * Count what people asked and how often the bot could not answer.
 *
 * @param events - Rows of `platform_line_events` in the period.
 */
export function summarizePlatformEvents(events: StatEvent[]): PlatformBotStats {
  const counts = new Map<PlatformIntent, number>(PLATFORM_INTENTS.map((i) => [i, 0]));
  let total = 0;
  let matched = 0;
  let follows = 0;
  let unfollows = 0;

  for (const e of events) {
    if (e.event_type === 'follow') follows += 1;
    else if (e.event_type === 'unfollow') unfollows += 1;
    else if (e.event_type === 'message' || e.event_type === 'postback') {
      total += 1;
      if (e.matched) matched += 1;
      const intent = (PLATFORM_INTENTS as readonly string[]).includes(e.intent ?? '') ? (e.intent as PlatformIntent) : 'unknown';
      counts.set(intent, (counts.get(intent) ?? 0) + 1);
    }
  }

  const unknown = total - matched;
  return {
    total,
    matched,
    unknown,
    unknown_rate: total > 0 ? Math.round((unknown / total) * 1000) / 10 : 0,
    follows,
    unfollows,
    handoffs: counts.get('human') ?? 0,
    by_intent: [...counts.entries()]
      .map(([intent, count]) => ({ intent, count }))
      .filter((r) => r.count > 0)
      .sort((a, b) => b.count - a.count),
  };
}

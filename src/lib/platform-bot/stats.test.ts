import { describe, expect, it } from 'vitest';
import { summarizePlatformEvents } from './stats';

describe('summarizePlatformEvents', () => {
  it('counts intents, misses and friends', () => {
    const stats = summarizePlatformEvents([
      { event_type: 'follow', intent: 'menu', matched: true },
      { event_type: 'unfollow', intent: null, matched: true },
      { event_type: 'postback', intent: 'pricing', matched: true },
      { event_type: 'message', intent: 'pricing', matched: true },
      { event_type: 'message', intent: 'human', matched: true },
      { event_type: 'message', intent: 'unknown', matched: false },
      { event_type: 'message', intent: 'something_old', matched: false },
    ]);
    expect(stats).toMatchObject({ total: 5, matched: 3, unknown: 2, unknown_rate: 40, follows: 1, unfollows: 1, handoffs: 1 });
    expect(stats.by_intent).toEqual([
      { intent: 'pricing', count: 2 },
      { intent: 'unknown', count: 2 },
      { intent: 'human', count: 1 },
    ]);
  });

  it('handles an empty period', () => {
    expect(summarizePlatformEvents([])).toMatchObject({ total: 0, unknown_rate: 0, by_intent: [] });
  });
});

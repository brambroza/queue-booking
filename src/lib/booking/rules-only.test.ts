import { describe, expect, it } from 'vitest';
import {
  filterOfferedSlots,
  findRuleWindow,
  isMissingRulesOnlyColumn,
  isSlotOffered,
  previewRounds,
  roundStarts,
  type RuleWindow,
} from '@/lib/booking/rules-only';

const BRANCH = 'branch-a';
const OTHER = 'branch-b';

/** Chopper's Cafe, 2026-12-08. */
const CAFE: RuleWindow[] = [
  { branch_id: BRANCH, weekday: null, time_from: '10:00:00', time_to: '11:30:00', capacity: 10 },
  { branch_id: BRANCH, weekday: null, time_from: '12:00:00', time_to: '13:00:00', capacity: 10 },
  { branch_id: BRANCH, weekday: null, time_from: '14:00:00', time_to: '15:00:00', capacity: 10 },
  { branch_id: BRANCH, weekday: null, time_from: '15:30:00', time_to: '16:30:00', capacity: 10 },
  { branch_id: BRANCH, weekday: null, time_from: '17:30:00', time_to: '18:30:00', capacity: 4 },
];

describe('isSlotOffered', () => {
  it('includes time_from and excludes time_to', () => {
    expect(isSlotOffered(CAFE, BRANCH, 3, '10:00')).toBe(true);
    expect(isSlotOffered(CAFE, BRANCH, 3, '11:00:00')).toBe(true);
    expect(isSlotOffered(CAFE, BRANCH, 3, '11:30')).toBe(false);
    expect(isSlotOffered(CAFE, BRANCH, 3, '09:30')).toBe(false);
  });

  it('ignores rules of another branch', () => {
    expect(isSlotOffered(CAFE, OTHER, 3, '10:00')).toBe(false);
  });

  it('honours a weekday rule only on that day', () => {
    const rules: RuleWindow[] = [{ branch_id: null, weekday: 6, time_from: '09:00', time_to: '12:00' }];
    expect(isSlotOffered(rules, BRANCH, 6, '09:00')).toBe(true);
    expect(isSlotOffered(rules, BRANCH, 5, '09:00')).toBe(false);
  });

  it('offers nothing with no rules', () => {
    expect(isSlotOffered([], BRANCH, 3, '10:00')).toBe(false);
  });
});

describe('findRuleWindow', () => {
  it('prefers the most specific rule', () => {
    const rules: RuleWindow[] = [
      { branch_id: null, weekday: null, time_from: '09:00', time_to: '18:00', capacity: 1 },
      { branch_id: null, weekday: 2, time_from: '09:00', time_to: '18:00', capacity: 2 },
      { branch_id: BRANCH, weekday: null, time_from: '09:00', time_to: '18:00', capacity: 3 },
      { branch_id: BRANCH, weekday: 2, time_from: '09:00', time_to: '18:00', capacity: 4 },
    ];
    expect(findRuleWindow(rules, BRANCH, 2, '10:00')?.capacity).toBe(4);
    expect(findRuleWindow(rules, BRANCH, 3, '10:00')?.capacity).toBe(3);
    expect(findRuleWindow(rules, OTHER, 2, '10:00')?.capacity).toBe(2);
    expect(findRuleWindow(rules, OTHER, 3, '10:00')?.capacity).toBe(1);
  });
});

describe('filterOfferedSlots', () => {
  it('leaves the ten rounds the cafe set, out of eighteen', () => {
    const day = previewRounds({ open_time: '09:00:00', close_time: '18:00:00', slot_interval_minutes: 30 }, 30);
    expect(day).toHaveLength(18);
    const offered = filterOfferedSlots(day.map((t) => ({ slot_time: `${t}:00` })), CAFE, BRANCH, 3).map((s) => s.slot_time.slice(0, 5));
    expect(offered).toEqual(['10:00', '10:30', '11:00', '12:00', '12:30', '14:00', '14:30', '15:30', '16:00', '17:30']);
  });
});

describe('previewRounds', () => {
  it('stops when a whole round no longer fits', () => {
    expect(previewRounds({ open_time: '09:00', close_time: '10:30', slot_interval_minutes: 30 }, 60)).toEqual(['09:00', '09:30']);
  });

  it('skips starts inside the break', () => {
    expect(
      previewRounds({ open_time: '11:00', close_time: '14:00', break_start: '12:00', break_end: '13:00', slot_interval_minutes: 30 }, 30),
    ).toEqual(['11:00', '11:30', '13:00', '13:30']);
  });

  it('reads 00:00 closing as the end of the day', () => {
    const rounds = previewRounds({ open_time: '22:00', close_time: '00:00', slot_interval_minutes: 60 }, 60);
    expect(rounds).toEqual(['22:00', '23:00']);
  });

  it('falls back to the interval when the service has no duration', () => {
    expect(previewRounds({ open_time: '09:00', close_time: '10:00', slot_interval_minutes: 30 }, null)).toEqual(['09:00', '09:30']);
  });
});

describe('roundStarts', () => {
  it('lists every round of a consecutive booking', () => {
    expect(roundStarts('10:00:00', 30, 3)).toEqual(['10:00', '10:30', '11:00']);
    expect(roundStarts('10:00', 30, 1)).toEqual(['10:00']);
  });

  it('does not run past midnight', () => {
    expect(roundStarts('23:30', 30, 3)).toEqual(['23:30']);
  });
});

describe('isMissingRulesOnlyColumn', () => {
  it('recognises a missing column', () => {
    expect(isMissingRulesOnlyColumn({ code: '42703', message: 'column services.capacity_rules_only does not exist' })).toBe(true);
    expect(isMissingRulesOnlyColumn({ code: 'PGRST204', message: "Could not find the 'capacity_rules_only' column" })).toBe(true);
    expect(isMissingRulesOnlyColumn({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingRulesOnlyColumn(null)).toBe(false);
  });
});

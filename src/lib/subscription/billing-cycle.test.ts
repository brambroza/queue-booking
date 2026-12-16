import { describe, expect, it } from 'vitest';
import { quotaAnchorDay, quotaBounds, quotaPeriodKey, quotaPeriodLabel, quotaPeriodUnit } from './billing-cycle';

describe('quotaBounds, calendar month', () => {
  it('ends a 30-day month on the 30th, not an invalid 31st', () => {
    expect(quotaBounds('2026-09-21', null)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });

  it('ends February on the 28th in a common year', () => {
    expect(quotaBounds('2026-02-10', null)).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('ends February on the 29th in a leap year', () => {
    expect(quotaBounds('2028-02-10', null)).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('keeps the 31st for 31-day months and does not roll into the next year', () => {
    expect(quotaBounds('2026-12-31', null)).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('works from the first day of the month', () => {
    expect(quotaBounds('2026-04-01', null)).toEqual({ from: '2026-04-01', to: '2026-04-30' });
  });

  it('returns null for malformed input instead of throwing', () => {
    expect(quotaBounds('', null)).toBeNull();
    expect(quotaBounds('2026-9-1', null)).toBeNull();
    expect(quotaBounds('not-a-date', null)).toBeNull();
  });

  it('returns null for a day that does not exist', () => {
    expect(quotaBounds('2026-02-30', null)).toBeNull();
    expect(quotaBounds('2026-13-01', null)).toBeNull();
  });
});

describe('quotaAnchorDay', () => {
  it('starts the round on the day after the last paid day (Bangkok)', () => {
    expect(quotaAnchorDay('professional', '2027-01-14T23:59:59+07:00')).toBe(15);
    expect(quotaAnchorDay('professional', '2027-01-14T16:59:59+00:00')).toBe(15);
    expect(quotaAnchorDay('professional', '2026-12-31T23:59:59+07:00')).toBe(1);
  });

  it('keeps calendar months without a payment cycle', () => {
    expect(quotaAnchorDay('professional', null)).toBeNull();
    expect(quotaAnchorDay('starter', '2027-01-14T23:59:59+07:00')).toBeNull();
    expect(quotaAnchorDay('professional', 'bad')).toBeNull();
  });
});

describe('quotaBounds, payment cycle', () => {
  it('splits on the anchor day and crosses the year', () => {
    expect(quotaBounds('2026-12-14', 15)).toEqual({ from: '2026-11-15', to: '2026-12-14' });
    expect(quotaBounds('2026-12-15', 15)).toEqual({ from: '2026-12-15', to: '2027-01-14' });
    expect(quotaBounds('2027-01-14', 15)).toEqual({ from: '2026-12-15', to: '2027-01-14' });
  });

  it('starts on the last day of a month shorter than the anchor', () => {
    expect(quotaBounds('2027-02-27', 31)).toEqual({ from: '2027-01-31', to: '2027-02-27' });
    expect(quotaBounds('2027-02-28', 31)).toEqual({ from: '2027-02-28', to: '2027-03-30' });
    expect(quotaBounds('2027-03-31', 31)).toEqual({ from: '2027-03-31', to: '2027-04-29' });
  });

  it('is the calendar month for anchor 1', () => {
    expect(quotaBounds('2026-12-16', 1)).toEqual(quotaBounds('2026-12-16', null));
  });

  it.each([1, 2, 15, 28, 29, 30, 31])('covers every day exactly once (anchor %i)', (anchor) => {
    let day = '2027-12-01';
    let round = quotaBounds(day, anchor)!;
    for (let i = 0; i < 500; i += 1) {
      const b = quotaBounds(day, anchor)!;
      expect(b.from <= day && day <= b.to).toBe(true);
      if (b.from !== round.from) {
        expect(b.from).toBe(day);
        expect(round.to).toBe(new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10));
      }
      round = b;
      day = new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);
    }
  });

  it('still rejects impossible dates', () => {
    expect(quotaBounds('2026-02-30', 15)).toBeNull();
  });
});

describe('period key and label', () => {
  it('keeps yyyy-mm for a calendar month, so old alerts still dedup', () => {
    expect(quotaPeriodKey(quotaBounds('2026-11-30', null)!)).toBe('2026-11');
    expect(quotaPeriodLabel('2026-11')).toBe('พ.ย. 2569');
    expect(quotaPeriodUnit('2026-11')).toBe('เดือน');
    expect(quotaPeriodLabel('bad')).toBe('bad');
  });

  it('names both ends of a payment cycle', () => {
    const key = quotaPeriodKey(quotaBounds('2026-12-16', 15)!);
    expect(key).toBe('2026-12-15_2027-01-14');
    expect(quotaPeriodLabel(key)).toBe('15 ธ.ค. 2569 – 14 ม.ค. 2570');
    expect(quotaPeriodUnit(key)).toBe('รอบ');
  });
});

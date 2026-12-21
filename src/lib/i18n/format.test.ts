import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatMoney, formatNumber, formatTime, localeTag } from '@/lib/i18n/format';

describe('localeTag', () => {
  it('maps the two display languages', () => {
    expect(localeTag('th')).toBe('th-TH');
    expect(localeTag('en')).toBe('en-GB');
  });
});

describe('formatDate', () => {
  it('shows the Buddhist year in Thai and the Gregorian year in English', () => {
    expect(formatDate('2026-10-23', 'th')).toBe('23 ต.ค. 2569');
    expect(formatDate('2026-10-23', 'en')).toBe('23 Oct 2026');
  });

  it('supports the other styles', () => {
    expect(formatDate('2026-10-23', 'en', 'short')).toBe('23 Oct');
    expect(formatDate('2026-10-23', 'th', 'short')).toBe('23 ต.ค.');
    expect(formatDate('2026-10-23', 'en', 'long')).toBe('23 October 2026');
    expect(formatDate('2026-10-23', 'th', 'long')).toBe('23 ตุลาคม 2569');
    expect(formatDate('2026-10-23', 'en', 'weekday')).toBe('Fri 23 Oct');
  });

  it('never shifts a plain day', () => {
    expect(formatDate('2026-01-01', 'en')).toBe('1 Jan 2026');
    expect(formatDate('2026-12-31', 'en')).toBe('31 Dec 2026');
  });

  it('prints timestamps on the Bangkok calendar', () => {
    // 18:30 UTC is 01:30 the next day in Bangkok.
    expect(formatDate('2026-10-23T18:30:00Z', 'en')).toBe('24 Oct 2026');
    expect(formatDate(new Date('2026-10-23T18:30:00Z'), 'th')).toBe('24 ต.ค. 2569');
  });

  it('handles empty and unreadable values', () => {
    expect(formatDate(null, 'en')).toBe('-');
    expect(formatDate('', 'th')).toBe('-');
    expect(formatDate('not a date', 'en')).toBe('not a date');
  });
});

describe('formatTime', () => {
  it('trims a clock string without touching it', () => {
    expect(formatTime('09:00')).toBe('09:00');
    expect(formatTime('18:30:00')).toBe('18:30');
  });

  it('prints timestamps in Bangkok time, 24-hour', () => {
    expect(formatTime('2026-10-23T18:30:00Z')).toBe('01:30');
    expect(formatTime('2026-10-23T05:05:00Z')).toBe('12:05');
  });

  it('handles empty and unreadable values', () => {
    expect(formatTime(null)).toBe('-');
    expect(formatTime('later')).toBe('-');
  });
});

describe('formatDateTime', () => {
  it('joins date and time in Bangkok time', () => {
    expect(formatDateTime('2026-10-23T18:30:00Z', 'en')).toBe('24 Oct 2026 01:30');
    expect(formatDateTime('2026-10-23T18:30:00Z', 'th')).toBe('24 ต.ค. 2569 01:30');
  });

  it('handles empty values', () => {
    expect(formatDateTime(undefined, 'en')).toBe('-');
  });
});

describe('formatNumber / formatMoney', () => {
  it('adds thousands separators and drops trailing zeros', () => {
    expect(formatNumber(1500)).toBe('1,500');
    expect(formatNumber(1234567.5)).toBe('1,234,567.5');
    expect(formatNumber(99.999, 0)).toBe('100');
  });

  it('treats a missing number as zero', () => {
    expect(formatNumber(null)).toBe('0');
    expect(formatNumber(Number.NaN)).toBe('0');
  });

  it('labels baht per language', () => {
    expect(formatMoney(1500, 'th')).toBe('1,500 บาท');
    expect(formatMoney(1500, 'en')).toBe('THB 1,500');
    expect(formatMoney(null, 'en')).toBe('THB 0');
  });
});

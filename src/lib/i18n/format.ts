import type { Lang } from '@/lib/i18n/types';

/**
 * Language-aware date, time and money text. Thai shows the Buddhist year
 * (พ.ศ.) as before; English shows the Gregorian year. Times are always the
 * shop's clock (Asia/Bangkok), never the device's.
 *
 * Pure. New code should use these instead of `toLocaleDateString('th-TH')`.
 */

const BANGKOK_TZ = 'Asia/Bangkok';
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export type DateStyle = 'short' | 'medium' | 'long' | 'weekday';

const DATE_OPTIONS: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  /** 23 ต.ค. / 23 Oct */
  short: { day: 'numeric', month: 'short' },
  /** 23 ต.ค. 2569 / 23 Oct 2026 */
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  /** 23 ตุลาคม 2569 / 23 October 2026 */
  long: { day: 'numeric', month: 'long', year: 'numeric' },
  /** ศ. 23 ต.ค. / Fri, 23 Oct */
  weekday: { weekday: 'short', day: 'numeric', month: 'short' },
};

/**
 * Intl locale tag for a display language.
 * @param lang Display language.
 * @returns `th-TH` (Buddhist calendar) or `en-GB` (day before month, 24-hour clock).
 */
export function localeTag(lang: Lang): string {
  return lang === 'th' ? 'th-TH' : 'en-GB';
}

/**
 * Turn a `YYYY-MM-DD` day or an ISO timestamp into a Date plus the zone to print it in.
 * A plain day is pinned to noon UTC so no timezone can shift it to the day before.
 */
function toDate(input: string | Date): { date: Date; timeZone: string } | null {
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : { date: input, timeZone: BANGKOK_TZ };
  const match = DATE_ONLY.exec(input);
  if (match) {
    const [, y, m, d] = match;
    const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12));
    return Number.isNaN(date.getTime()) ? null : { date, timeZone: 'UTC' };
  }
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? null : { date, timeZone: BANGKOK_TZ };
}

/**
 * Format a booking day or a timestamp as a date.
 * @param input `YYYY-MM-DD`, ISO timestamp or Date.
 * @param lang Display language.
 * @param style `short` (no year), `medium` (default), `long`, `weekday`.
 * @returns The date text, `-` for an empty value, the raw input when it cannot be parsed.
 */
export function formatDate(input: string | Date | null | undefined, lang: Lang, style: DateStyle = 'medium'): string {
  if (input === null || input === undefined || input === '') return '-';
  const parsed = toDate(input);
  if (!parsed) return typeof input === 'string' ? input : '-';
  return new Intl.DateTimeFormat(localeTag(lang), { ...DATE_OPTIONS[style], timeZone: parsed.timeZone }).format(parsed.date);
}

/**
 * Format a clock time. `HH:MM[:SS]` strings (booking `start_time`) are trimmed
 * to `HH:MM` untouched; timestamps are printed in Bangkok time, 24-hour.
 * @param input `HH:MM`, `HH:MM:SS`, ISO timestamp or Date.
 * @returns `HH:MM`, or `-` for an empty / unreadable value.
 */
export function formatTime(input: string | Date | null | undefined): string {
  if (input === null || input === undefined || input === '') return '-';
  if (typeof input === 'string') {
    const clock = /^(\d{2}):(\d{2})(:\d{2})?$/.exec(input);
    if (clock) return `${clock[1]}:${clock[2]}`;
  }
  const parsed = toDate(input);
  if (!parsed) return '-';
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: BANGKOK_TZ }).format(parsed.date);
}

/**
 * Format a timestamp as date and time in Bangkok time.
 * @param input ISO timestamp or Date.
 * @param lang Display language.
 * @param style Date part style.
 */
export function formatDateTime(input: string | Date | null | undefined, lang: Lang, style: DateStyle = 'medium'): string {
  if (input === null || input === undefined || input === '') return '-';
  const parsed = toDate(input);
  if (!parsed) return typeof input === 'string' ? input : '-';
  return `${formatDate(parsed.date, lang, style)} ${formatTime(parsed.date)}`;
}

/**
 * Format a number with thousands separators.
 * @param value Number to print.
 * @param maximumFractionDigits Decimal places kept (default 2, trailing zeros dropped).
 */
export function formatNumber(value: number | null | undefined, maximumFractionDigits = 2): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('en-US', { maximumFractionDigits }).format(value);
}

/**
 * Format an amount in baht: `1,500 บาท` in Thai, `THB 1,500` in English.
 * @param amount Baht (not satang).
 * @param lang Display language.
 */
export function formatMoney(amount: number | null | undefined, lang: Lang): string {
  const text = formatNumber(amount);
  return lang === 'th' ? `${text} บาท` : `THB ${text}`;
}

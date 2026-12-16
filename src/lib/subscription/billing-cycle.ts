/**
 * Which days one round of the booking quota covers.
 *
 * A paying shop's quota follows its payment cycle, read from
 * `shop_subscriptions.expires_at` (the last paid day, inclusive, Bangkok): paid
 * until 14 Jan means rounds of 15th–14th. `starts_at` is not usable for this:
 * it is the sign-up date and does not move when the shop pays.
 * Shops without a payment cycle (Starter, no expiry date) keep calendar months.
 *
 * Pure: no I/O, safe to import from client components.
 */
import { addDays, endOfMonth, parseISODate, startOfMonth, toISODate } from '@/lib/dashboard/date-range';

/** Inclusive `booking_date` range of one quota round. */
export type QuotaBounds = { from: string; to: string };

/** Same value as `FREE_PLAN_CODE`; repeated because `enforcement.ts` is server-only. */
const FREE_PLAN = 'starter';

/**
 * Day of the month a shop's quota round starts on, or null for calendar months.
 *
 * Kept after the plan lapses, so the free quota starts on the day after expiry
 * instead of being used up at once by queues taken while the plan was paid.
 *
 * @param planCode - Stored plan code (not the downgraded one).
 * @param expiresAt - `shop_subscriptions.expires_at`.
 * @returns 1–31, or null.
 */
export function quotaAnchorDay(planCode: string | null | undefined, expiresAt: string | null | undefined): number | null {
  if (!expiresAt || planCode === FREE_PLAN) return null;
  const at = new Date(expiresAt);
  if (Number.isNaN(at.getTime())) return null;
  const lastPaidDay = new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  return Number(addDays(lastPaidDay, 1).slice(8, 10));
}

/** Round start in the month of `iso`; a month shorter than the anchor starts on its last day. */
function roundStart(iso: string, anchorDay: number): string {
  const lastDay = Number(endOfMonth(iso).slice(8, 10));
  return `${iso.slice(0, 8)}${String(Math.min(anchorDay, lastDay)).padStart(2, '0')}`;
}

/**
 * The quota round containing `iso`.
 *
 * Bounds are always real dates: Postgres rejects the whole query for a literal
 * `-31` in a 30-day month.
 *
 * @param iso - Any yyyy-mm-dd date; request paths pass unvalidated client input.
 * @param anchorDay - From `quotaAnchorDay`; null = calendar month.
 * @returns The bounds, or null when `iso` is not a real calendar date (answer 400).
 */
export function quotaBounds(iso: string, anchorDay: number | null): QuotaBounds | null {
  try {
    // Round-trip so an impossible day ("2026-02-30") is rejected rather than rolled over.
    if (toISODate(parseISODate(iso)) !== iso) return null;
  } catch {
    return null;
  }
  const monthStart = startOfMonth(iso);
  if (anchorDay === null || anchorDay <= 1) return { from: monthStart, to: endOfMonth(iso) };

  const thisStart = roundStart(iso, anchorDay);
  if (iso >= thisStart) {
    const nextMonth = addDays(endOfMonth(iso), 1);
    return { from: thisStart, to: addDays(roundStart(nextMonth, anchorDay), -1) };
  }
  return { from: roundStart(addDays(monthStart, -1), anchorDay), to: addDays(thisStart, -1) };
}

/**
 * Stable key of a round, used to send each alert once: `yyyy-mm` for a calendar
 * month (unchanged from before), else `from_to`.
 */
export function quotaPeriodKey(bounds: QuotaBounds): string {
  const calendar = bounds.from.endsWith('-01') && bounds.to === endOfMonth(bounds.from);
  return calendar ? bounds.from.slice(0, 7) : `${bounds.from}_${bounds.to}`;
}

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** "15 ธ.ค. 2569" */
function thaiDay(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${THAI_MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(0, 4)) + 543}`;
}

/** "15 ธ.ค. 2569 – 14 ม.ค. 2570" */
export function quotaRangeLabel(bounds: QuotaBounds): string {
  return `${thaiDay(bounds.from)} – ${thaiDay(bounds.to)}`;
}

/** "พ.ย. 2569" or a day range from a period key; returns the input when it is neither. */
export function quotaPeriodLabel(period: string): string {
  const range = /^(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})$/.exec(period);
  if (range) return quotaRangeLabel({ from: range[1], to: range[2] });
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  const month = m ? THAI_MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${month} ${Number(m[1]) + 543}` : period;
}

/** What to call the round in a sentence: "รอบ" for a payment cycle, "เดือน" for a calendar month. */
export function quotaPeriodUnit(period: string): 'รอบ' | 'เดือน' {
  return period.includes('_') ? 'รอบ' : 'เดือน';
}

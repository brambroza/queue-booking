/**
 * Cancellation policy rules (pure — no I/O).
 *
 * A shop may switch on a policy: a customer who cancels at least
 * `cutoffHours` before the queue starts gets the value back (money paid →
 * store credit, package → minutes); cancelling later still cancels the queue
 * but gives nothing back. Switch off = the behaviour before the policy existed.
 *
 * One function, `decideCancelOutcome`, is the single source of the rule for
 * the LIFF cancel route, the LINE postback and the staff portal.
 */

import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

/** Shop cancellation policy as stored on `shops`. */
export type CancelPolicy = {
  enabled: boolean;
  /** Hours before the queue start a customer must cancel by (0–168). */
  cutoffHours: number;
  /** When the switch was last turned on; queues created earlier keep the old behaviour. */
  enabledAt: string | null;
};

export const DEFAULT_CANCEL_CUTOFF_HOURS = 4;
export const MAX_CANCEL_CUTOFF_HOURS = 168;
export const DEFAULT_CANCEL_POLICY: CancelPolicy = { enabled: false, cutoffHours: DEFAULT_CANCEL_CUTOFF_HOURS, enabledAt: null };
/** Quick choices in the portal card; any whole number 0–168 is accepted. */
export const CANCEL_CUTOFF_PRESETS = [1, 2, 4, 12, 24] as const;

/** `code` of the 409 a late cancel returns until the customer accepts losing the value. */
export const CANCEL_LATE_CODE = 'cancel_late';

/** How the queue was paid, as far as a cancel is concerned. */
export type CancelPaymentKind =
  /** Money confirmed (or the queue was fully paid with credit). */
  | 'paid'
  /** Minutes of a prepaid package. */
  | 'package'
  /** Slip uploaded, staff have not approved it yet. */
  | 'slip'
  /** Nothing paid yet (or nothing to pay). */
  | 'unpaid';

export type CancelOutcome = 'credit' | 'credit_pending' | 'package_refund' | 'forfeit' | 'none';

export type CancelDecision = {
  outcome: CancelOutcome;
  /** Baht to add to the customer's credit now (`credit`), or once the slip is approved (`credit_pending`). */
  creditAmount: number;
  /** The policy is on and covers this queue. */
  policyApplies: boolean;
  /** The cancel came no later than the deadline. */
  inTime: boolean;
  /** Last moment a cancel still gives the value back (epoch ms). */
  deadlineMs: number;
  /** A customer must confirm before this cancel is carried out (they lose what they paid). */
  needsConfirm: boolean;
};

const HOUR_MS = 3_600_000;
const BANGKOK_OFFSET_MS = 7 * HOUR_MS;
const ENGLISH_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/**
 * Clamp any stored / typed value to a whole number of hours in range.
 *
 * @param value - Raw value (number, string, null).
 * @returns Hours 0–168; the default (4) when the value is not a number.
 */
export function normalizeCutoffHours(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DEFAULT_CANCEL_CUTOFF_HOURS;
  return Math.min(MAX_CANCEL_CUTOFF_HOURS, Math.max(0, Math.round(n)));
}

/**
 * Start of a queue as epoch ms. `booking_date` + `start_time` are Bangkok wall time.
 *
 * @param bookingDate - `YYYY-MM-DD`.
 * @param startTime - `HH:MM` or `HH:MM:SS`.
 * @returns Epoch ms, or NaN when either part is malformed.
 */
export function bookingStartMs(bookingDate: string, startTime: string): number {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bookingDate);
  const t = /^(\d{2}):(\d{2})/.exec(startTime);
  if (!d || !t) return NaN;
  return Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2])) - BANGKOK_OFFSET_MS;
}

/**
 * Last moment a cancel still gives the value back.
 *
 * @returns Epoch ms (queue start minus the cutoff), NaN when the date / time is malformed.
 */
export function cancelDeadlineMs(bookingDate: string, startTime: string, cutoffHours: number): number {
  return bookingStartMs(bookingDate, startTime) - normalizeCutoffHours(cutoffHours) * HOUR_MS;
}

/**
 * Whether the policy covers a queue: switched on, and the queue was created
 * after the switch was turned on (older queues were never shown the terms).
 *
 * @param policy - Shop policy.
 * @param bookingCreatedAt - `bookings.created_at` (ISO); unknown = covered.
 */
export function policyAppliesToBooking(policy: CancelPolicy, bookingCreatedAt: string | null | undefined): boolean {
  if (!policy.enabled) return false;
  if (!policy.enabledAt || !bookingCreatedAt) return true;
  const enabled = Date.parse(policy.enabledAt);
  const created = Date.parse(bookingCreatedAt);
  if (!Number.isFinite(enabled) || !Number.isFinite(created)) return true;
  return created >= enabled;
}

function money(value: number): number {
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : 0;
}

/**
 * Decide what a cancel gives back.
 *
 * Customer cancel, policy covering the queue:
 *   in time → paid = credit (queue value), slip = credit once the slip is approved, package = minutes back
 *   late    → forfeit (customer must confirm first)
 * Customer cancel, no policy → as before the policy existed: package minutes
 *   always go back, money is left to the shop; credit that paid the queue goes back.
 * Staff cancel → the staff member chooses (`staffRefund`, default true): give back or not, whatever the time.
 * Credit that paid part of an order whose money part was never paid always goes back.
 *
 * @param input.queueValue - Value of this queue in baht (its price: money part + credit part).
 * @param input.creditUsed - Credit that paid (part of) this queue.
 */
export function decideCancelOutcome(input: {
  policy: CancelPolicy;
  bookingDate: string;
  startTime: string;
  bookingCreatedAt?: string | null;
  nowMs: number;
  paymentKind: CancelPaymentKind;
  queueValue: number;
  creditUsed: number;
  actor: 'customer' | 'staff';
  /** Staff choice in the cancel dialog; ignored for customers. */
  staffRefund?: boolean;
}): CancelDecision {
  const deadlineMs = cancelDeadlineMs(input.bookingDate, input.startTime, input.policy.cutoffHours);
  // A malformed date never punishes the customer.
  const inTime = !Number.isFinite(deadlineMs) || input.nowMs <= deadlineMs;
  const policyApplies = policyAppliesToBooking(input.policy, input.bookingCreatedAt);
  const creditUsed = money(input.creditUsed);
  const full = Math.max(money(input.queueValue), creditUsed);
  const base = { policyApplies, inTime, deadlineMs };
  const result = (outcome: CancelOutcome, creditAmount = 0): CancelDecision => {
    // "credit" with nothing to give is just a plain cancel.
    const effective = (outcome === 'credit' || outcome === 'credit_pending') && !(creditAmount > 0) ? 'none' : outcome;
    return {
      ...base,
      outcome: effective,
      creditAmount: effective === 'credit' || effective === 'credit_pending' ? creditAmount : 0,
      needsConfirm: effective === 'forfeit' && input.actor === 'customer',
    };
  };

  if (input.actor === 'staff') {
    const refund = input.staffRefund !== false;
    if (input.paymentKind === 'package') return result(refund ? 'package_refund' : 'forfeit');
    if (input.paymentKind === 'unpaid') return result(refund ? 'credit' : creditUsed > 0 ? 'forfeit' : 'none', creditUsed);
    if (!input.policy.enabled) return result(refund ? 'credit' : 'none', creditUsed);
    if (!refund) return result('forfeit');
    return result(input.paymentKind === 'slip' ? 'credit_pending' : 'credit', full);
  }

  if (input.paymentKind === 'package') {
    return result(!policyApplies || inTime ? 'package_refund' : 'forfeit');
  }
  // The money part was never paid: the order did not complete, credit goes back.
  if (input.paymentKind === 'unpaid') return result('credit', creditUsed);
  if (!policyApplies) return result('credit', creditUsed);
  if (!inTime) return result('forfeit');
  return result(input.paymentKind === 'slip' ? 'credit_pending' : 'credit', full);
}

/**
 * Classify how a queue was paid from its own row and the row that carries the
 * order's payment (the queue itself for a single booking).
 *
 * @param booking - The queue being cancelled.
 * @param payer - The queue holding the payment of the order; null when unknown.
 */
export function classifyCancelPayment(
  booking: { package_id?: string | null; package_minutes?: number | null; package_refunded_at?: string | null; credit_amount?: number | null },
  payer: { payment_status?: string | null; payment_amount?: number | null } | null,
): CancelPaymentKind {
  if (booking.package_id && Number(booking.package_minutes ?? 0) > 0 && !booking.package_refunded_at) return 'package';
  const status = String(payer?.payment_status ?? '');
  if (status === 'paid') return 'paid';
  if (status === 'awaiting_verification') return 'slip';
  // Nothing was billed in money and credit covered the queue: it is paid.
  if (Number(booking.credit_amount ?? 0) > 0 && !(Number(payer?.payment_amount ?? 0) > 0)) return 'paid';
  return 'unpaid';
}

/**
 * Value of one queue for a cancel credit.
 *
 * The price stored on the queue (`price_amount`) is the authority. Orders from
 * before prices were stored fall back to an equal share of what the order paid.
 *
 * @param input.priceAmount - `bookings.price_amount` of this queue.
 * @param input.orderPaidAmount - `payment_amount` of the paying queue.
 * @param input.orderQueueCount - Queues that amount was charged for.
 * @param input.creditUsed - Credit that paid this queue.
 */
export function cancelQueueValue(input: {
  priceAmount: number | null | undefined;
  orderPaidAmount: number | null | undefined;
  orderQueueCount: number;
  creditUsed: number | null | undefined;
}): number {
  const price = Number(input.priceAmount);
  if (Number.isFinite(price) && price > 0) return money(price);
  const paid = Number(input.orderPaidAmount ?? 0);
  const count = Math.max(1, Math.floor(input.orderQueueCount));
  return money(paid / count + Number(input.creditUsed ?? 0));
}

/**
 * How much credit to spend on an order, queue by queue in order.
 *
 * @param balance - Customer credit balance.
 * @param queueAmounts - Price of each queue of the order.
 * @returns Credit per queue (same length) and the total.
 */
export function allocateCredit(balance: number, queueAmounts: number[]): { perQueue: number[]; total: number } {
  let left = money(balance);
  const perQueue = queueAmounts.map((amount) => {
    const use = Math.min(left, money(amount));
    left = money(left - use);
    return money(use);
  });
  return { perQueue, total: money(perQueue.reduce((sum, v) => sum + v, 0)) };
}

/**
 * Deadline as the customer reads it: "14:00", or "14:00 ของวันที่ 8 ธ.ค." when
 * the deadline falls on another day than the queue.
 *
 * @param deadlineMs - From `cancelDeadlineMs`.
 * @param bookingDate - `YYYY-MM-DD` of the queue.
 * @param lang - Display language (default Thai): "14:00 on 8 Dec" in English.
 */
export function formatCancelDeadline(deadlineMs: number, bookingDate: string, lang: Lang = 'th'): string {
  if (!Number.isFinite(deadlineMs)) return '';
  const local = new Date(deadlineMs + BANGKOK_OFFSET_MS);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  const iso = `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-${String(local.getUTCDate()).padStart(2, '0')}`;
  if (iso === bookingDate) return `${hh}:${mm}`;
  const months = lang === 'th' ? THAI_MONTHS_SHORT : ENGLISH_MONTHS_SHORT;
  return serverT(lang, 'api.cancel_deadline_other_day', { time: `${hh}:${mm}`, date: `${local.getUTCDate()} ${months[local.getUTCMonth()]}` });
}

/**
 * The line shown to a customer under "กรุณามาก่อนเวลาประมาณ 10 นาที" (LIFF
 * success screen, order summary, LINE confirmation card).
 *
 * @param input.kind - `money` = paid / to be paid online, `package` = paid with package minutes.
 * @param input.multi - The order has several queues (each has its own deadline).
 * @param input.lang - Display language (default Thai).
 * @returns The sentence, or null when the shop has no policy (nothing is shown).
 */
export function cancelPolicyNotice(input: {
  policy: Pick<CancelPolicy, 'enabled' | 'cutoffHours'> | null | undefined;
  bookingDate: string;
  startTime: string;
  nowMs: number;
  kind: 'money' | 'package';
  multi?: boolean;
  lang?: Lang;
}): string | null {
  if (!input.policy?.enabled) return null;
  const lang: Lang = input.lang ?? 'th';
  const hours = normalizeCutoffHours(input.policy.cutoffHours);
  const gain = serverT(lang, input.kind === 'package' ? 'api.cancel_gain_package' : 'api.cancel_gain_money');
  const loss = serverT(lang, input.kind === 'package' ? 'api.cancel_loss_package' : 'api.cancel_loss_money');
  if (input.multi) {
    return hours === 0
      ? serverT(lang, 'api.cancel_notice_multi_start', { gain, loss })
      : serverT(lang, 'api.cancel_notice_multi_hours', { hours, gain, loss });
  }
  const deadlineMs = cancelDeadlineMs(input.bookingDate, input.startTime, hours);
  if (!Number.isFinite(deadlineMs)) return null;
  if (input.nowMs > deadlineMs) {
    return serverT(lang, 'api.cancel_notice_inside', { hours, loss });
  }
  const deadline = formatCancelDeadline(deadlineMs, input.bookingDate, lang);
  return hours === 0
    ? serverT(lang, 'api.cancel_notice_start', { deadline, gain, loss })
    : serverT(lang, 'api.cancel_notice_hours', { deadline, hours, gain, loss });
}

/**
 * Warning shown before a late cancel is carried out.
 *
 * @param deadlineMs - Deadline that passed.
 * @param bookingDate - `YYYY-MM-DD` of the queue.
 * @param kind - What the customer loses.
 * @param lang - Display language (default Thai).
 */
export function cancelLateMessage(deadlineMs: number, bookingDate: string, kind: 'money' | 'package', lang: Lang = 'th'): string {
  const deadline = formatCancelDeadline(deadlineMs, bookingDate, lang);
  const loss = serverT(lang, kind === 'package' ? 'api.cancel_late_loss_package' : 'api.cancel_late_loss_money');
  return deadline ? serverT(lang, 'api.cancel_late_deadline', { deadline, loss }) : serverT(lang, 'api.cancel_late', { loss });
}

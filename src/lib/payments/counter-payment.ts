/**
 * Counter payment: staff record money received outside the online flow
 * (cash, a transfer straight to the shop, other) and the customer gets the
 * same LINE receipt as after an approved slip. Pure rules only; the writes are
 * in `counter-payment-server.ts`.
 */

import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

/** `bookings.payment_method` values written when staff record the money themselves. */
export const COUNTER_PAYMENT_METHODS = ['cash', 'counter_transfer', 'counter_other'] as const;
export type CounterPaymentMethod = (typeof COUNTER_PAYMENT_METHODS)[number];

/** Largest amount one counter payment accepts (baht). */
export const COUNTER_PAYMENT_MAX_THB = 1_000_000;

/** Evidence slips staff may attach to one booking. */
export const COUNTER_SLIP_MAX_PER_BOOKING = 3;

const LABELS: Record<CounterPaymentMethod, string> = {
  cash: 'เงินสด',
  counter_transfer: 'โอนเงิน',
  counter_other: 'อื่น ๆ',
};

/**
 * Whether a stored `payment_method` is one staff recorded at the counter.
 *
 * @param method - Value of `bookings.payment_method`.
 */
export function isCounterPaymentMethod(method: string | null | undefined): method is CounterPaymentMethod {
  return (COUNTER_PAYMENT_METHODS as readonly string[]).includes(String(method ?? ''));
}

/**
 * Label of a counter payment method, as printed on the receipt.
 *
 * @param method - Counter payment method.
 * @param lang - Language of the label; Thai when omitted (portal, Thai receipts).
 */
export function counterPaymentLabel(method: CounterPaymentMethod, lang: Lang = 'th'): string {
  return lang === 'th' ? LABELS[method] : serverT(lang, `linePay.method_${method}`);
}

/**
 * Parse the amount staff typed.
 *
 * @param value - Raw input ("1,250", "250.50", 250).
 * @returns Baht rounded to satang, or null when it is not a positive amount within the limit.
 */
export function parseCounterAmount(value: string | number | null | undefined): number | null {
  const text = typeof value === 'number' ? String(value) : String(value ?? '').replace(/[,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const amount = Math.round(Number(text) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > COUNTER_PAYMENT_MAX_THB) return null;
  return amount;
}

/** Why staff cannot record a counter payment on a booking. */
export type CounterPaymentBlock = 'cancelled' | 'already_paid' | 'slip_in_review' | 'package' | 'paid_by_other_queue';

/** The booking fields the rule reads. */
export type CounterPaymentBooking = {
  id: string;
  status: string;
  payment_status?: string | null;
  package_id?: string | null;
  payment_hold_booking_id?: string | null;
};

const CLOSED_STATUSES = new Set(['cancelled', 'no_show']);

/**
 * Decide whether staff may record a counter payment on this booking.
 *
 * Refused: a cancelled / no-show queue, money already recorded, a customer
 * slip still waiting for review (approve it in the slip inbox instead, so the
 * same money is not recorded twice), hours taken from a prepaid package, and a
 * queue whose order is paid on another queue.
 *
 * @param booking - Booking row.
 * @returns null when allowed, else the reason.
 */
export function counterPaymentBlock(booking: CounterPaymentBooking): CounterPaymentBlock | null {
  if (CLOSED_STATUSES.has(booking.status)) return 'cancelled';
  const pay = booking.payment_status ?? 'unpaid';
  if (pay === 'paid' || pay === 'refunded') return 'already_paid';
  if (pay === 'awaiting_verification') return 'slip_in_review';
  if (booking.package_id) return 'package';
  if (booking.payment_hold_booking_id && booking.payment_hold_booking_id !== booking.id) return 'paid_by_other_queue';
  return null;
}

/**
 * Thai message for staff when a counter payment is refused.
 *
 * @param block - Reason from `counterPaymentBlock`.
 */
export function counterPaymentBlockMessage(block: CounterPaymentBlock): string {
  switch (block) {
    case 'cancelled':
      return 'คิวนี้ถูกยกเลิกแล้ว รับเงินไม่ได้';
    case 'already_paid':
      return 'คิวนี้บันทึกชำระเงินแล้ว';
    case 'slip_in_review':
      return 'ลูกค้าส่งสลิปรอตรวจอยู่ กรุณาอนุมัติที่หน้าตรวจสลิป';
    case 'package':
      return 'คิวนี้ใช้แพ็กเกจชั่วโมง ไม่ต้องรับเงิน';
    case 'paid_by_other_queue':
      return 'คิวนี้ชำระรวมกับอีกคิวหนึ่ง กรุณารับเงินที่คิวที่ถือยอดชำระ';
  }
}

/**
 * Receipt number printed on the LINE receipt: `RCP-<queue>-<yyyymmdd>` with the
 * Bangkok date of the payment (same shape as the slip receipt).
 *
 * @param queueNumber - Queue number of the booking.
 * @param paidAt - Moment the money was recorded.
 */
export function counterReceiptRef(queueNumber: string, paidAt: Date): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(paidAt)
    .replace(/-/g, '');
  return `RCP-${queueNumber}-${day}`;
}

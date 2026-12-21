/**
 * "ส่งใบเสร็จอีกครั้ง": staff re-send the LINE receipt of a booking that is
 * already paid. Pure rules; the receipt number is rebuilt from the booking so
 * the customer gets the same number as the first time.
 */

import { counterPaymentLabel, counterReceiptRef, isCounterPaymentMethod, type CounterPaymentMethod } from './counter-payment';

/** The booking fields the rules read. */
export type ReceiptBooking = {
  id: string;
  queue_number?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  payment_amount?: number | string | null;
  paid_at?: string | null;
  line_user_id?: string | null;
  omise_charge_id?: string | null;
  bank_provider?: string | null;
  bank_txn_ref?: string | null;
};

/** Why a receipt cannot be sent again. */
export type ReceiptResendBlock = 'not_paid' | 'no_amount' | 'no_line';

/**
 * Decide whether the receipt of this booking can be sent again.
 *
 * @param booking - Booking row.
 * @returns null when allowed, else the reason.
 */
export function receiptResendBlock(booking: ReceiptBooking): ReceiptResendBlock | null {
  if (booking.payment_status !== 'paid') return 'not_paid';
  if (!(Number(booking.payment_amount ?? 0) > 0)) return 'no_amount';
  if (!booking.line_user_id) return 'no_line';
  return null;
}

/**
 * Thai message for staff when a re-send is refused.
 *
 * @param block - Reason from `receiptResendBlock`.
 */
export function receiptResendBlockMessage(block: ReceiptResendBlock): string {
  switch (block) {
    case 'not_paid':
      return 'คิวนี้ยังไม่ได้บันทึกชำระเงิน จึงยังไม่มีใบเสร็จ';
    case 'no_amount':
      return 'คิวนี้ไม่มียอดชำระ จึงไม่มีใบเสร็จ';
    case 'no_line':
      return 'คิวนี้ไม่ได้ผูก LINE ของลูกค้า ส่งใบเสร็จไม่ได้';
  }
}

/**
 * Receipt number of a paid booking, built the same way as when it was first sent:
 * counter payment `RCP-<queue>-<Bangkok date>`, Omise from the charge id, bank
 * app from the bank reference, approved slip `RCP-<queue>-<UTC date>`.
 *
 * @param booking - Paid booking.
 * @param fallbackNow - Used only when `paid_at` is missing.
 */
export function receiptRefForBooking(booking: ReceiptBooking, fallbackNow: Date = new Date()): string {
  const queue = String(booking.queue_number ?? '-');
  const paidAt = booking.paid_at ? new Date(booking.paid_at) : fallbackNow;
  const when = Number.isNaN(paidAt.getTime()) ? fallbackNow : paidAt;
  const method = booking.payment_method ?? '';

  if (isCounterPaymentMethod(method)) return counterReceiptRef(queue, when);
  if ((method === 'omise_promptpay' || method === 'omise_mobile_banking') && booking.omise_charge_id) {
    return booking.omise_charge_id.replace('chrg_', 'RCP-').toUpperCase();
  }
  if (method === 'bank_deeplink' && booking.bank_provider) {
    return `RCP-${booking.bank_provider.toUpperCase()}-${(booking.bank_txn_ref ?? booking.id.slice(0, 8)).toUpperCase()}`;
  }
  // Approved slip: the first receipt used the UTC date of the approval.
  return `RCP-${queue}-${when.toISOString().slice(0, 10).replace(/-/g, '')}`;
}

/**
 * "รับชำระโดย" line of the receipt: only payments staff recorded carry one.
 *
 * @param booking - Paid booking.
 */
export function receiptPaidByLabel(booking: ReceiptBooking): string | null {
  return isCounterPaymentMethod(booking.payment_method) ? counterPaymentLabel(booking.payment_method) : null;
}

/**
 * Counter method behind the "รับชำระโดย" line, so the sender can word it in
 * the customer's language. Null for payments made online.
 *
 * @param booking - Paid booking.
 */
export function receiptPaidByMethod(booking: ReceiptBooking): CounterPaymentMethod | null {
  return isCounterPaymentMethod(booking.payment_method) ? booking.payment_method : null;
}

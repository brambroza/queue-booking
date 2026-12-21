import type { SupabaseClient } from '@supabase/supabase-js';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { pushPaymentReceipt } from '@/lib/payments/receipt';
import { releasePaymentHold } from '@/lib/payments/payment-hold-server';
import {
  counterPaymentBlock,
  counterPaymentBlockMessage,
  counterPaymentLabel,
  counterReceiptRef,
  type CounterPaymentBlock,
  type CounterPaymentMethod,
} from './counter-payment';

/** Payment states a counter payment may replace (never `paid` / `awaiting_verification`). */
const OPEN_PAYMENT_STATUSES = ['unpaid', 'pending_payment', 'failed', 'rejected'];

export type RecordCounterPaymentOptions = {
  shopId: string;
  companyId: string;
  bookingId: string;
  method: CounterPaymentMethod;
  amountTHB: number;
  /** Staff user who received the money. */
  actorId: string;
  /** Sent in the same LINE push before the receipt (the booking confirm card of a new queue). */
  leadMessages?: object[];
};

export type RecordCounterPaymentResult =
  | { ok: true; paidAt: string; queueNumber: string; hasLine: boolean; receiptSent: boolean }
  | { ok: false; status: number; code: CounterPaymentBlock | 'not_found' | 'db_error'; message: string };

/**
 * Record money staff received at the counter and send the customer the LINE receipt.
 *
 * The caller owns authorization: `shopId` must already be the caller's tenant
 * and the branch must be allowed. The booking update is conditional on an open
 * payment state and checked for an affected row, so two staff (or staff racing
 * a slip approval) cannot both record the money.
 *
 * The receipt push is best effort: the payment stays recorded when LINE fails
 * (`receiptSent: false`).
 *
 * @param admin - Service-role client.
 * @param opts - Booking, method, amount and actor.
 */
export async function recordCounterPayment(admin: SupabaseClient, opts: RecordCounterPaymentOptions): Promise<RecordCounterPaymentResult> {
  const { data: booking, error: readError } = await admin
    .from('bookings')
    .select('*')
    .eq('id', opts.bookingId)
    .eq('shop_id', opts.shopId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (readError) {
    console.error('[counter_payment] read error:', readError.message);
    return { ok: false, status: 500, code: 'db_error', message: 'บันทึกรับเงินไม่สำเร็จ ลองใหม่อีกครั้ง' };
  }
  if (!booking) return { ok: false, status: 404, code: 'not_found', message: 'ไม่พบคิวนี้' };

  const block = counterPaymentBlock(booking as { id: string; status: string });
  if (block) return { ok: false, status: 409, code: block, message: counterPaymentBlockMessage(block) };

  const paidAtDate = new Date();
  const paidAt = paidAtDate.toISOString();
  const queueNumber = String(booking.queue_number ?? '-');

  const { data: updated, error: updateError } = await admin
    .from('bookings')
    .update({
      payment_status: 'paid',
      payment_method: opts.method,
      payment_amount: opts.amountTHB,
      paid_at: paidAt,
      payment_reject_reason: null,
      updated_by: opts.actorId,
    })
    .eq('id', booking.id)
    .eq('shop_id', opts.shopId)
    .in('payment_status', OPEN_PAYMENT_STATUSES)
    .select('id');
  if (updateError) {
    console.error('[counter_payment] update error:', updateError.message);
    return { ok: false, status: 500, code: 'db_error', message: 'บันทึกรับเงินไม่สำเร็จ ลองใหม่อีกครั้ง' };
  }
  if (!updated || updated.length === 0) {
    return { ok: false, status: 409, code: 'already_paid', message: counterPaymentBlockMessage('already_paid') };
  }

  const label = counterPaymentLabel(opts.method);
  const previous = { payment_status: booking.payment_status ?? null, payment_method: booking.payment_method ?? null, payment_amount: booking.payment_amount ?? null };

  // Side records: none of them may undo a payment that is already stored.
  const { error: txError } = await admin.from('payment_transactions').insert({
    company_id: opts.companyId,
    shop_id: opts.shopId,
    booking_id: booking.id,
    method: opts.method,
    amount: opts.amountTHB,
    currency: 'THB',
    status: 'successful',
    event_type: 'counter.received',
    raw_event: { received_by: opts.actorId, previous },
    created_by: opts.actorId,
  });
  if (txError) console.error('[counter_payment] transaction log error:', txError.message);

  const { error: logError } = await admin.from('booking_logs').insert({
    company_id: opts.companyId,
    shop_id: opts.shopId,
    booking_id: booking.id,
    action: 'payment_counter_received',
    description: `Counter payment for ${queueNumber}: ${opts.amountTHB} THB (${opts.method})`,
    created_by: opts.actorId,
    updated_by: opts.actorId,
  });
  if (logError) console.error('[counter_payment] booking log error:', logError.message);

  await writeAuditLog({
    companyId: opts.companyId,
    shopId: opts.shopId,
    userId: opts.actorId,
    action: 'booking_counter_payment',
    targetTable: 'bookings',
    targetId: booking.id,
    payload: { queue_number: queueNumber, method: opts.method, amount: opts.amountTHB, previous },
  });

  await safeCreateNotification(admin, {
    companyId: opts.companyId,
    shopId: opts.shopId,
    type: 'payment_verified',
    category: 'billing',
    title: 'รับชำระเงินที่ร้านแล้ว',
    message: `คิว ${queueNumber} รับ ${opts.amountTHB.toLocaleString('th-TH')} บาท (${label})`,
    relatedType: 'booking',
    relatedId: booking.id,
    createdBy: opts.actorId,
  });

  // Queues of the same order held for this payment become confirmed.
  await releasePaymentHold(admin, { shopId: opts.shopId, bookingId: booking.id });

  const hasLine = Boolean(booking.line_user_id);
  const receiptSent = hasLine
    ? await pushPaymentReceipt(admin, {
        bookingId: booking.id,
        shopId: opts.shopId,
        receiptRef: counterReceiptRef(queueNumber, paidAtDate),
        paidAt,
        paidBy: label,
        paidByMethod: opts.method,
        leadMessages: opts.leadMessages,
      })
    : false;

  return { ok: true, paidAt, queueNumber, hasLine, receiptSent };
}

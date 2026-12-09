import type { createAdminClient } from '@/lib/supabase/admin';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { CUSTOMER_CANCELLABLE_STATUSES } from '@/lib/booking/status-flow';
import { planBookingCancel, settleBookingCancel, type CancelSettlement } from '@/lib/credits/credits-server';
import type { CancelPaymentKind } from '@/lib/booking/cancel-policy';

type AdminClient = ReturnType<typeof createAdminClient>;

/** Where the customer pressed "ยกเลิกคิว": the LIFF account tab or a LINE Flex button. */
export type CancelSource = 'liff' | 'line';

export type CancelledBooking = {
  id: string;
  queue_number: string | null;
  booking_date: string;
  start_time: string;
  branch_id: string | null;
  /** Status the booking had before this call (for reply wording + notification metadata). */
  status: string;
};

export type CancelByCustomerResult =
  | { ok: true; booking: CancelledBooking; settlement: CancelSettlement }
  | { ok: false; reason: 'line_user_not_found' | 'booking_not_found' }
  | { ok: false; reason: 'already_cancelled' | 'not_cancellable'; booking: CancelledBooking }
  /** Cancellation policy: past the deadline, nothing comes back — the customer must confirm first. Nothing was written. */
  | { ok: false; reason: 'late_needs_confirm'; booking: CancelledBooking; deadlineMs: number; paymentKind: CancelPaymentKind; queueValue: number; packageMinutes: number };

/** One line for the staff notice / log about what the cancel gave back. */
function settlementText(s: CancelSettlement): string {
  if (s.creditGranted > 0) return ` — ให้เครดิต ${s.creditGranted.toLocaleString('th-TH')} บาท`;
  if (s.creditPending > 0) return ` — เครดิต ${s.creditPending.toLocaleString('th-TH')} บาท จะเข้าเมื่ออนุมัติสลิป`;
  if (s.minutesRefunded > 0) return ` — คืน ${s.minutesRefunded} นาทีเข้าแพ็กเกจ`;
  if (s.outcome === 'forfeit') return ' — ยกเลิกช้า ไม่คืนเครดิต/นาที';
  return '';
}

const SOURCE_LABEL: Record<CancelSource, string> = { liff: 'LIFF', line: 'LINE' };

/**
 * Marker appended to `bookings.note` on a customer cancel.
 *
 * `note` is shared with staff (assignment markers, free text, portal search),
 * so the existing content is kept and the marker is appended after ` | `.
 * Calling twice with the same source does not duplicate the marker.
 *
 * @param existing - Current note on the booking, if any.
 * @param source - Which surface the customer cancelled from.
 */
export function appendCancelNote(existing: string | null | undefined, source: CancelSource): string {
  const marker = `Cancelled by customer via ${SOURCE_LABEL[source]}`;
  const current = (existing ?? '').trim();
  if (!current) return marker;
  if (current === marker || current.endsWith(` | ${marker}`)) return current;
  return `${current} | ${marker}`;
}

/**
 * Customer cancels their own booking. Shared by the LIFF account tab and the
 * LINE Flex "ยกเลิกคิว" postback so both surfaces behave identically:
 * status → `cancelled`, note marker appended, `booking_logs` row, and a
 * high-priority entry in the staff notification center.
 *
 * The booking must belong to the LINE user making the call — a forged booking
 * id from another customer resolves to `booking_not_found`. Only statuses in
 * `CUSTOMER_CANCELLABLE_STATUSES` may be cancelled; nothing is written otherwise.
 *
 * Google Calendar sync is left to the caller (it is server-only and needs env).
 * No LINE push goes to the customer here — they are the actor; the caller replies.
 *
 * @throws When the `bookings` update itself fails.
 */
export async function cancelBookingByCustomer(
  admin: AdminClient,
  args: {
    shopId: string;
    companyId: string;
    externalLineUserId: string;
    bookingId: string;
    source: CancelSource;
    /** The customer saw the late-cancel warning and still wants to cancel. */
    acceptForfeit?: boolean;
  },
): Promise<CancelByCustomerResult> {
  const { data: lineUser } = await admin
    .from('line_users')
    .select('id')
    .eq('shop_id', args.shopId)
    .eq('line_user_id', args.externalLineUserId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!lineUser) return { ok: false, reason: 'line_user_not_found' };

  const { data: booking } = await admin
    .from('bookings')
    .select('id,queue_number,booking_date,start_time,branch_id,status,note')
    .eq('id', args.bookingId)
    .eq('shop_id', args.shopId)
    .eq('line_user_id', lineUser.id)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!booking) return { ok: false, reason: 'booking_not_found' };

  const result: CancelledBooking = {
    id: String(booking.id),
    queue_number: (booking.queue_number as string | null) ?? null,
    booking_date: String(booking.booking_date),
    start_time: String(booking.start_time),
    branch_id: (booking.branch_id as string | null) ?? null,
    status: String(booking.status),
  };

  if (result.status === 'cancelled') return { ok: false, reason: 'already_cancelled', booking: result };
  if (!(CUSTOMER_CANCELLABLE_STATUSES as readonly string[]).includes(result.status)) {
    return { ok: false, reason: 'not_cancellable', booking: result };
  }

  // What this cancel gives back (credit / package minutes / nothing). With the
  // shop's cancellation policy off this is the old behaviour: minutes go back.
  const plan = await planBookingCancel(admin, { shopId: args.shopId, bookingId: String(booking.id), actor: 'customer' });
  if (plan?.decision.needsConfirm && !args.acceptForfeit) {
    return {
      ok: false,
      reason: 'late_needs_confirm',
      booking: result,
      deadlineMs: plan.decision.deadlineMs,
      paymentKind: plan.paymentKind,
      queueValue: plan.queueValue,
      packageMinutes: plan.packageMinutes,
    };
  }

  const { error } = await admin
    .from('bookings')
    .update({ status: 'cancelled', note: appendCancelNote(booking.note as string | null, args.source) })
    .eq('id', booking.id)
    .eq('shop_id', args.shopId);
  if (error) throw error;

  const settlement = await settleBookingCancel(admin, {
    shopId: args.shopId,
    bookingId: String(booking.id),
    plan,
    note: `cancelled by customer (${args.source})`,
  });
  const gave = settlementText(settlement);

  const label = result.queue_number ?? result.id;
  await admin.from('booking_logs').insert({
    company_id: args.companyId,
    shop_id: args.shopId,
    booking_id: booking.id,
    action: args.source === 'liff' ? 'cancel_by_customer_liff' : 'cancel_by_customer_line',
    description: `Customer cancelled booking ${label} via ${SOURCE_LABEL[args.source]}${gave}`,
  });

  await safeCreateNotification(admin, {
    companyId: args.companyId,
    shopId: args.shopId,
    branchId: result.branch_id,
    userId: null,
    type: 'booking_cancelled',
    category: 'bookings',
    priority: 'high',
    title: `${result.queue_number ?? 'Queue'} — ลูกค้ายกเลิกคิว`,
    message: `ลูกค้ายกเลิกคิว ${result.queue_number ?? ''} (${result.booking_date} ${result.start_time.slice(0, 5)}) ผ่าน ${SOURCE_LABEL[args.source]}${gave}`,
    relatedType: 'booking',
    relatedId: result.id,
    actionUrl: '/portal/bookings',
    icon: 'Cancel',
    color: '#c62828',
    metadata: { source: args.source, prev_status: result.status, next_status: 'cancelled', cancelled_by: 'customer', cancel_outcome: settlement.outcome, credit_granted: settlement.creditGranted },
    createdBy: null,
  });

  return { ok: true, booking: result, settlement };
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { safeSyncBookingToGoogleCalendar } from '@/lib/google-calendar/sync';
import { cancelBookingByCustomer } from '@/lib/booking/cancel-by-customer';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { pushMessage } from '@/lib/line/client';
import { rebalanceOrderAfterCustomerCancel } from '@/lib/payments/order-rebalance-server';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';
import { CANCEL_LATE_CODE, cancelLateMessage } from '@/lib/booking/cancel-policy';

const schema = z.object({
  line_user_id: z.string().min(1).max(64).optional(),
  /** LIFF ID token; the verified `sub` is the caller's identity. */
  id_token: z.string().max(4096).optional(),
  booking_id: z.string().uuid(),
  /** Sent after the customer read the late-cancel warning (409 `cancel_late`) and still cancels. */
  accept_forfeit: z.boolean().optional(),
});

/**
 * LIFF account tab "ยกเลิกคิว". Ownership, status guard, log and staff
 * notification live in `cancelBookingByCustomer`, shared with the LINE
 * Flex postback so both surfaces cancel identically.
 */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const { shopKey } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  const payload = parsed.data;

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', clientIp(req)))) return tooManyRequests();

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });

  const caller = await resolveLiffCaller(admin, shop.id, payload.line_user_id, payload.id_token);
  if (!caller.ok) return NextResponse.json({ error: caller.error }, { status: caller.status });

  let result: Awaited<ReturnType<typeof cancelBookingByCustomer>>;
  try {
    result = await cancelBookingByCustomer(admin, {
      shopId: shop.id,
      companyId: shop.company_id,
      externalLineUserId: caller.lineUserId,
      bookingId: payload.booking_id,
      source: 'liff',
      acceptForfeit: payload.accept_forfeit === true,
    });
  } catch (e) {
    console.error('[cancel_booking_failed]', e);
    return NextResponse.json({ error: 'Cancel failed' }, { status: 500 });
  }

  if (!result.ok) {
    // One 404 for "no such user" and "no such booking": no ownership oracle.
    if (result.reason === 'line_user_not_found' || result.reason === 'booking_not_found') {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }
    // Cancellation policy: past the deadline nothing comes back. Nothing was
    // cancelled yet — LIFF shows the warning and re-sends with `accept_forfeit`.
    if (result.reason === 'late_needs_confirm') {
      const kind = result.paymentKind === 'package' ? 'package' : 'money';
      return NextResponse.json(
        {
          error: cancelLateMessage(result.deadlineMs, result.booking.booking_date, kind),
          code: CANCEL_LATE_CODE,
          deadline: Number.isFinite(result.deadlineMs) ? new Date(result.deadlineMs).toISOString() : null,
          loses: kind,
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ error: 'This booking cannot be cancelled' }, { status: 400 });
  }
  const { settlement } = result;
  // The policy dealt with the money of this queue: staff need not check / refund.
  const moneyHandled = settlement.creditGranted > 0 || settlement.creditPending > 0 || settlement.outcome === 'forfeit';

  await safeSyncBookingToGoogleCalendar(shop.id, result.booking.id);

  // A queue of a multi-pick order: re-price the rest and push the new QR to the
  // chat too (LIFF re-reads the amount from /me and /payment/status).
  const rebalance = await rebalanceOrderAfterCustomerCancel(admin, {
    shopId: shop.id,
    companyId: shop.company_id,
    cancelledBookingId: result.booking.id,
    moneyHandled,
  });
  if (rebalance.kind === 'reissued' && rebalance.flex) {
    try {
      const { data: tokenRow } = await admin
        .from('shops')
        .select('line_channel_access_token')
        .eq('id', shop.id)
        .maybeSingle();
      const token = (tokenRow as { line_channel_access_token?: string | null } | null)?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
      if (token) await pushMessage(token, caller.lineUserId, [rebalance.flex]);
    } catch (e) {
      console.warn('[cancel_booking] new payment push failed:', e instanceof Error ? e.message : e);
    }
  }

  return NextResponse.json({
    data: true,
    payment: rebalance.kind === 'reissued'
      ? { booking_id: rebalance.payerBookingId, queue_number: rebalance.payerQueue, amount: rebalance.amountTHB }
      : null,
    /** What the cancel gave back under the shop's cancellation policy. */
    cancel: {
      outcome: settlement.outcome,
      credit_granted: settlement.creditGranted,
      credit_pending: settlement.creditPending,
      minutes_refunded: settlement.minutesRefunded,
    },
  });
}

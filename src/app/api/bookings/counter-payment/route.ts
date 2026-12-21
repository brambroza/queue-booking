import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { assertBranchAllowed } from '@/lib/auth/branch-scope';
import { createAdminClient } from '@/lib/supabase/admin';
import { COUNTER_PAYMENT_MAX_THB, COUNTER_PAYMENT_METHODS } from '@/lib/payments/counter-payment';
import { recordCounterPayment } from '@/lib/payments/counter-payment-server';

const BodySchema = z.object({
  booking_id: z.string().uuid(),
  method: z.enum(COUNTER_PAYMENT_METHODS),
  amount: z.number().positive().max(COUNTER_PAYMENT_MAX_THB).multipleOf(0.01),
});

/**
 * POST /api/bookings/counter-payment — staff received the money for an
 * existing queue (cash / transfer to the shop): mark it paid and send the
 * customer the LINE receipt. Body `{ booking_id, method, amount }`.
 *
 * 409 with `code` when the queue cannot take a counter payment (already paid,
 * slip in review, package, cancelled, paid on another queue of the order).
 */
export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'counter_invalid') }, { status: 400 });
    const body = parsed.data;

    // Tenant + branch check with the caller's own session before the service role writes.
    const { data: booking } = await supabase
      .from('bookings')
      .select('id,branch_id')
      .eq('id', body.booking_id)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    if (!booking) return NextResponse.json({ error: staffText(lang, 'booking_not_found') }, { status: 404 });
    assertBranchAllowed(branchScope, booking.branch_id);

    const result = await recordCounterPayment(createAdminClient(), {
      shopId: profile.shop_id as string,
      companyId: profile.company_id as string,
      bookingId: body.booking_id,
      method: body.method,
      amountTHB: body.amount,
      actorId: user.id,
    });
    if (!result.ok) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });

    return NextResponse.json({
      data: { ok: true, queue_number: result.queueNumber, paid_at: result.paidAt, has_line: result.hasLine, receipt_sent: result.receiptSent },
    });
  } catch (e) {
    const status = getErrorStatus(e);
    if (status !== 401 && status !== 403) console.error('[counter_payment] failed:', e);
    return NextResponse.json({ error: status === 401 || status === 403 ? staffText(lang, 'forbidden_action') : staffText(lang, 'counter_save_failed') }, { status });
  }
}

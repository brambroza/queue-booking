import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { assertBranchAllowed } from '@/lib/auth/branch-scope';
import { createAdminClient } from '@/lib/supabase/admin';
import { hitRateLimit } from '@/lib/security/rate-limit';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { pushPaymentReceipt } from '@/lib/payments/receipt';
import {
  receiptPaidByLabel,
  receiptPaidByMethod,
  receiptRefForBooking,
  receiptResendBlock,
  receiptResendBlockMessage,
  type ReceiptBooking,
} from '@/lib/payments/receipt-resend';

const BodySchema = z.object({ booking_id: z.string().uuid() });

/**
 * POST /api/bookings/receipt-resend — send the LINE receipt of a paid queue to
 * the customer again. Body `{ booking_id }`.
 *
 * Changes no payment data: same receipt number, amount and paid time as the
 * first receipt. Each send is one push of the shop's LINE quota, so a queue
 * accepts 3 re-sends per 10 minutes (429 `code: rate_limited`).
 * 409 with `code` = `not_paid | no_amount | no_line`; 502 `push_failed` when LINE refuses.
 */
export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });
    const shopId = profile.shop_id as string;

    // `*` on purpose: the bank columns ship in later migrations and must not break the read.
    const { data: row } = await supabase
      .from('bookings')
      .select('*')
      .eq('id', parsed.data.booking_id)
      .eq('shop_id', shopId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (!row) return NextResponse.json({ error: staffText(lang, 'booking_not_found') }, { status: 404 });
    assertBranchAllowed(branchScope, row.branch_id);

    const booking = row as ReceiptBooking;
    const block = receiptResendBlock(booking);
    if (block) return NextResponse.json({ error: receiptResendBlockMessage(block), code: block }, { status: 409 });

    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'receiptResend', booking.id))) {
      return NextResponse.json({ error: staffText(lang, 'receipt_rate_limited'), code: 'rate_limited' }, { status: 429 });
    }

    const now = new Date();
    const sent = await pushPaymentReceipt(admin, {
      bookingId: booking.id,
      shopId,
      receiptRef: receiptRefForBooking(booking, now),
      paidAt: booking.paid_at ?? now.toISOString(),
      paidBy: receiptPaidByLabel(booking),
      paidByMethod: receiptPaidByMethod(booking),
    });
    if (!sent) {
      return NextResponse.json(
        { error: staffText(lang, 'receipt_push_failed'), code: 'push_failed' },
        { status: 502 },
      );
    }

    const { error: logError } = await admin.from('booking_logs').insert({
      company_id: profile.company_id,
      shop_id: shopId,
      booking_id: booking.id,
      action: 'payment_receipt_resent',
      description: `Receipt sent again for ${booking.queue_number ?? '-'}`,
      created_by: user.id,
      updated_by: user.id,
    });
    if (logError) console.error('[receipt_resend] booking log error:', logError.message);
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'booking_receipt_resent',
      targetTable: 'bookings',
      targetId: booking.id,
      payload: { queue_number: booking.queue_number ?? null },
    });

    return NextResponse.json({ data: { ok: true } });
  } catch (e) {
    const status = getErrorStatus(e);
    if (status !== 401 && status !== 403) console.error('[receipt_resend] failed:', e);
    return NextResponse.json({ error: status === 401 || status === 403 ? staffText(lang, 'forbidden_action') : staffText(lang, 'receipt_failed') }, { status });
  }
}

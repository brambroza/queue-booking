import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import type { Lang } from '@/lib/i18n/types';
import { getLineUserLanguage } from '@/lib/line/line-user-language';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { pushMessage } from '@/lib/line/client';
import { slipRejectedFlex } from '@/lib/line/messages-payment';
import { approveSlip } from '@/lib/payments/slip/approve';
import { resolveCustomerLiffUrl } from '@/lib/line/liff-url';
import { SLIP_REJECT_CODES, slipRejectReasonText } from '@/lib/payments/slip/reject-presets';

const schema = z
  .object({
    action: z.enum(['approve', 'reject']),
    reject_reason: z.string().trim().max(500).optional(),
    /** Preset reason picked untouched: stored in Thai, sent to the customer in the customer's language. */
    reject_code: z.enum(SLIP_REJECT_CODES).optional(),
  })
  .refine((v) => v.action !== 'reject' || Boolean(v.reject_reason) || Boolean(v.reject_code), {
    message: 'reject_reason is required when rejecting',
  });

/** Push a LINE message to a booking's customer. Never throws — a failed push must not undo a decision. */
async function notifyCustomer(
  admin: ReturnType<typeof createAdminClient>,
  shopId: string,
  lineUserPk: string | null,
  build: (lang: Lang) => object[],
) {
  if (!lineUserPk) return;
  try {
    const [{ data: lineUser }, { data: shopLine }] = await Promise.all([
      admin.from('line_users').select('line_user_id').eq('id', lineUserPk).eq('shop_id', shopId).maybeSingle(),
      admin.from('shops').select('line_channel_access_token').eq('id', shopId).maybeSingle(),
    ]);
    const token = shopLine?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
    if (!token || !lineUser?.line_user_id) return;
    const lang = await getLineUserLanguage(admin, { shopId, lineUserId: lineUser.line_user_id });
    await pushMessage(token, lineUser.line_user_id, build(lang));
  } catch (e) {
    console.error('[slip] customer notify failed:', e instanceof Error ? e.message : e);
  }
}

/**
 * Approve or reject one uploaded slip.
 *
 * Plain `staff` is excluded on purpose: confirming that money arrived is a
 * financial decision, not a queue operation.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const lang = langFromRequest(req);
  try {
    const { id } = await params;
    const { supabase, user, profile } = await requireAuthContext({
      roles: ['super_admin', 'shop_owner', 'branch_manager'],
    });

    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    const { action, reject_reason, reject_code } = parsed.data;

    // Session client + tenant filter: a slip from another shop is simply not found.
    const { data: slip } = await supabase
      .from('payment_slips')
      .select('id,booking_id,status,amount_claimed')
      .eq('id', id)
      .eq('shop_id', profile.shop_id)
      .eq('is_deleted', false)
      .maybeSingle();
    if (!slip) return NextResponse.json({ error: 'Slip not found' }, { status: 404 });

    // Idempotency: a second reviewer acting on the same slip gets a conflict
    // rather than a duplicate transaction row.
    if (slip.status !== 'pending') {
      return NextResponse.json({ error: staffText(lang, 'slip_already_reviewed') }, { status: 409 });
    }

    const { data: booking } = await supabase
      .from('bookings')
      .select('id,queue_number,payment_amount,line_user_id')
      .eq('id', slip.booking_id)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });

    const admin = createAdminClient();
    const { data: shopRow } = await admin
      .from('shops')
      .select('name,shop_key,liff_id,liff_id_login_shop')
      .eq('id', profile.shop_id)
      .maybeSingle();
    // liff.line.me link — a plain app URL opens outside LIFF and cannot log the customer in.
    const uploadUrl = resolveCustomerLiffUrl({
      shopKey: shopRow?.shop_key,
      liffId: shopRow?.liff_id ?? null,
      liffIdLoginShop: shopRow?.liff_id_login_shop ?? null,
      tab: 'account',
      bookingId: booking.id,
      appUrl: process.env.NEXT_PUBLIC_APP_URL ?? null,
    }) ?? null;

    const now = new Date().toISOString();
    const amount = Number(booking.payment_amount ?? 0);

    if (action === 'approve') {
      const result = await approveSlip(admin, {
        slipId: slip.id,
        bookingId: booking.id,
        shopId: profile.shop_id,
        companyId: profile.company_id,
        reviewerId: user.id,
        amountClaimed: slip.amount_claimed === null ? null : Number(slip.amount_claimed),
      });
      if (!result.ok) {
        if (result.reason === 'not_pending') {
          return NextResponse.json({ error: staffText(lang, 'slip_already_reviewed') }, { status: 409 });
        }
        if (result.reason === 'duplicate_trans_ref') {
          return NextResponse.json({ error: staffText(lang, 'slip_duplicate') }, { status: 409 });
        }
        return NextResponse.json({ error: staffText(lang, 'action_failed') }, { status: result.reason === 'booking_not_found' ? 404 : 500 });
      }
      return NextResponse.json({ data: { status: 'approved' } });
    }

    // ── reject ──
    // A preset is stored in Thai (what the slip always held); typed reasons are stored as typed.
    const reason = reject_code ? slipRejectReasonText(reject_code, 'th') : (reject_reason as string);
    const { error: slipError } = await admin
      .from('payment_slips')
      .update({ status: 'rejected', reject_reason: reason, reviewed_by: user.id, reviewed_at: now, updated_by: user.id, next_recheck_at: null })
      .eq('id', slip.id)
      .eq('status', 'pending');
    if (slipError) throw slipError;

    await admin
      .from('bookings')
      .update({ payment_status: 'rejected', payment_reject_reason: reason })
      .eq('id', booking.id)
      .eq('shop_id', profile.shop_id);

    await admin.from('payment_transactions').insert({
      company_id: profile.company_id,
      shop_id: profile.shop_id,
      booking_id: booking.id,
      slip_id: slip.id,
      method: 'bank_transfer',
      amount,
      currency: 'THB',
      status: 'failed',
      event_type: 'slip.rejected',
      note: reason,
      raw_event: { reviewed_by: user.id, reason },
      created_by: user.id,
    });

    await admin.from('booking_logs').insert({
      company_id: profile.company_id,
      shop_id: profile.shop_id,
      booking_id: booking.id,
      action: 'payment_slip_rejected',
      description: `Slip rejected for ${booking.queue_number}: ${reason}`,
      created_by: user.id,
    });

    await notifyCustomer(admin, profile.shop_id, booking.line_user_id, (lang) => [
      slipRejectedFlex({
        shopName: shopRow?.name ?? 'Queue Booking',
        queueNumber: booking.queue_number,
        amountTHB: amount,
        reason: reject_code ? slipRejectReasonText(reject_code, lang) : reason,
        uploadUrl,
        lang,
      }),
    ]);

    return NextResponse.json({ data: { status: 'rejected' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

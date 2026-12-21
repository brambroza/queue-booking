import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { applyNullableBranchScope, assertBranchAllowed } from '@/lib/auth/branch-scope';
import { createAdminClient } from '@/lib/supabase/admin';
import { signSlipUrls } from '@/lib/storage/buckets';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { fnbPaymentActionSchema } from '@/lib/fnb/schemas';
import { approveFnbPayment, markFnbPaidAtCounter, rejectFnbPayment } from '@/lib/fnb/payments-server';

const STAFF_ROLES = ['super_admin', 'shop_owner', 'branch_manager', 'staff'] as const;

type SlipRow = { id: string; payment_id: string; storage_path: string; status: string; created_at: string };

/**
 * Food payments staff still have to look at: slips waiting for a decision,
 * plus QR codes opened but not yet paid. Each waiting slip comes with a
 * short-lived signed URL of the image.
 *
 * Answers an empty list (not an error) on a database where migration
 * 202611300001 has not run, so the order board keeps working.
 */
export async function GET(req: Request) {
  try {
    const { profile, branchScope } = await requireAuthContext({ roles: [...STAFF_ROLES] });
    const admin = createAdminClient();
    const sp = new URL(req.url).searchParams;

    let query = admin
      .from('fnb_payments')
      .select('id,branch_id,booking_id,amount,order_ids,method,status,reject_reason,created_at,updated_at,bookings!fnb_payments_booking_id_fkey(queue_number,resource_name,booking_date,start_time,customers(full_name,nickname))')
      .eq('shop_id', profile.shop_id)
      .in('status', ['awaiting_verification', 'pending_payment', 'rejected'])
      .order('updated_at', { ascending: true });
    query = applyNullableBranchScope(query, branchScope, sp.get('branch_id'));
    const { data, error } = await query.limit(100);
    if (error) return NextResponse.json({ data: [] });

    const rows = (data ?? []) as Array<{ id: string; status: string } & Record<string, unknown>>;
    const waiting = rows.filter((r) => r.status === 'awaiting_verification').map((r) => r.id);
    let slipByPayment = new Map<string, SlipRow>();
    if (waiting.length > 0) {
      const { data: slips } = await admin
        .from('fnb_payment_slips')
        .select('id,payment_id,storage_path,status,created_at')
        .eq('shop_id', profile.shop_id)
        .in('payment_id', waiting)
        .eq('status', 'pending')
        .order('created_at', { ascending: false });
      // Newest pending slip per payment (older ones are already `superseded`).
      slipByPayment = new Map();
      for (const s of (slips ?? []) as SlipRow[]) if (!slipByPayment.has(s.payment_id)) slipByPayment.set(s.payment_id, s);
    }
    const urls = await signSlipUrls(admin, Array.from(slipByPayment.values()).map((s) => s.storage_path));

    return NextResponse.json({
      data: rows.map((r) => {
        const slip = slipByPayment.get(r.id);
        return { ...r, slip_url: slip ? (urls[slip.storage_path] ?? null) : null, slip_at: slip?.created_at ?? null };
      }),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/**
 * Staff decision on a food payment:
 * `approve` (money arrived), `reject` (slip is wrong, customer may resend) or
 * `counter_paid` (cash / card taken at the shop for everything unpaid on a booking).
 */
export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user, profile, branchScope } = await requireAuthContext({ roles: [...STAFF_ROLES] });
    const parsed = fnbPaymentActionSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    const body = parsed.data;
    const shopId = profile.shop_id as string;
    const admin = createAdminClient();

    if (body.action === 'counter_paid') {
      const { data: booking } = await admin.from('bookings').select('id,branch_id').eq('id', body.booking_id).eq('shop_id', shopId).maybeSingle();
      if (!booking) return NextResponse.json({ error: staffText(lang, 'booking_not_found') }, { status: 404 });
      if (booking.branch_id) assertBranchAllowed(branchScope, booking.branch_id as string);

      const result = await markFnbPaidAtCounter(admin, { shopId, bookingId: body.booking_id, userId: user.id });
      if (!result.ok) {
        if (result.reason === 'awaiting_verification') return NextResponse.json({ error: staffText(lang, 'fnb_slip_in_review') }, { status: 409 });
        if (result.reason === 'not_ready') return NextResponse.json({ error: staffText(lang, 'fnb_pay_not_ready') }, { status: 503 });
        return NextResponse.json({ error: staffText(lang, 'fnb_pay_save_failed') }, { status: 400 });
      }
      await writeAuditLog({
        companyId: profile.company_id,
        shopId,
        userId: user.id,
        action: 'data_updated',
        targetTable: 'fnb_payments',
        targetId: result.payment?.id ?? body.booking_id,
        payload: { action: 'counter_paid', booking_id: body.booking_id, amount: result.amount },
      });
      return NextResponse.json({ data: { status: 'paid', amount: result.amount } });
    }

    const { data: payment } = await admin.from('fnb_payments').select('id,branch_id').eq('id', body.id).eq('shop_id', shopId).maybeSingle();
    if (!payment) return NextResponse.json({ error: staffText(lang, 'payment_not_found') }, { status: 404 });
    if (payment.branch_id) assertBranchAllowed(branchScope, payment.branch_id as string);

    const result =
      body.action === 'approve'
        ? await approveFnbPayment(admin, { shopId, paymentId: body.id, userId: user.id })
        : await rejectFnbPayment(admin, { shopId, paymentId: body.id, userId: user.id, reason: body.reason });
    if (!result.ok) {
      if (result.reason === 'not_found') return NextResponse.json({ error: staffText(lang, 'payment_not_found') }, { status: 404 });
      if (result.reason === 'wrong_status') return NextResponse.json({ error: staffText(lang, 'item_stale') }, { status: 409 });
      return NextResponse.json({ error: staffText(lang, 'save_failed_retry') }, { status: 400 });
    }
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'data_updated',
      targetTable: 'fnb_payments',
      targetId: body.id,
      payload: { action: body.action, amount: Number(result.payment.amount), ...(body.action === 'reject' ? { reason: body.reason } : {}) },
    });
    return NextResponse.json({ data: { status: result.payment.status, notified: result.notified } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

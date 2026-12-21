import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { assertBranchAllowed } from '@/lib/auth/branch-scope';
import { createAdminClient } from '@/lib/supabase/admin';
import { sniffImageMime } from '@/lib/utils/image-sniff';
import { PAYMENT_SLIP_BUCKET, SLIP_MAX_BYTES, ensurePaymentSlipBucket } from '@/lib/storage/buckets';
import { COUNTER_SLIP_MAX_PER_BOOKING, isCounterPaymentMethod } from '@/lib/payments/counter-payment';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT_BY_MIME: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * POST /api/bookings/counter-payment/slip — staff attach the transfer slip of a
 * payment they already recorded at the counter. Multipart `booking_id`, `file`
 * (JPEG / PNG / WebP, ≤ 5 MB).
 *
 * Evidence only: the row is stored as `approved` (staff confirmed the money
 * themselves), so it never enters the review queue and never changes the
 * payment state. Kept in the private slip bucket like customer slips.
 */
export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const form = await req.formData().catch(() => null);
    const bookingId = String(form?.get('booking_id') ?? '');
    const file = form?.get('file');
    if (!form || !UUID_RE.test(bookingId) || !(file instanceof File)) {
      return NextResponse.json({ error: staffText(lang, 'counter_slip_invalid') }, { status: 400 });
    }
    if (file.size === 0 || file.size > SLIP_MAX_BYTES) {
      return NextResponse.json({ error: staffText(lang, 'counter_slip_too_big') }, { status: 400 });
    }

    const { data: booking } = await supabase
      .from('bookings')
      .select('id,branch_id,payment_status,payment_method,payment_amount,paid_at')
      .eq('id', bookingId)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    if (!booking) return NextResponse.json({ error: staffText(lang, 'booking_not_found') }, { status: 404 });
    assertBranchAllowed(branchScope, booking.branch_id);
    if (booking.payment_status !== 'paid' || !isCounterPaymentMethod(booking.payment_method as string | null)) {
      return NextResponse.json({ error: staffText(lang, 'counter_slip_not_counter'), code: 'not_counter_payment' }, { status: 409 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = sniffImageMime(bytes);
    if (!mime || !EXT_BY_MIME[mime]) {
      return NextResponse.json({ error: staffText(lang, 'image_types_only') }, { status: 400 });
    }

    const admin = createAdminClient();
    const { count } = await admin
      .from('payment_slips')
      .select('id', { count: 'exact', head: true })
      .eq('booking_id', booking.id)
      .eq('shop_id', profile.shop_id)
      .eq('is_deleted', false);
    if ((count ?? 0) >= COUNTER_SLIP_MAX_PER_BOOKING) {
      return NextResponse.json({ error: staffText(lang, 'counter_slip_full', { max: COUNTER_SLIP_MAX_PER_BOOKING }) }, { status: 409 });
    }

    await ensurePaymentSlipBucket(admin);
    const storagePath = `${profile.shop_id}/${booking.id}/${Date.now()}-${randomBytes(6).toString('hex')}.${EXT_BY_MIME[mime]}`;
    const { error: uploadError } = await admin.storage
      .from(PAYMENT_SLIP_BUCKET)
      .upload(storagePath, bytes, { contentType: mime, upsert: false });
    if (uploadError) {
      console.error('[counter_slip] upload error:', uploadError.message);
      return NextResponse.json({ error: staffText(lang, 'slip_upload_failed') }, { status: 500 });
    }

    const now = new Date().toISOString();
    // Tenant ids come from the auth context and the resolved booking, never from the form.
    const { data: slip, error: insertError } = await admin
      .from('payment_slips')
      .insert({
        company_id: profile.company_id,
        shop_id: profile.shop_id,
        booking_id: booking.id,
        storage_path: storagePath,
        file_size: file.size,
        mime_type: mime,
        amount_claimed: Number(booking.payment_amount ?? 0) > 0 ? Number(booking.payment_amount) : null,
        transferred_at: (booking.paid_at as string | null) ?? null,
        status: 'approved',
        reviewed_by: user.id,
        reviewed_at: now,
        created_by: user.id,
        updated_by: user.id,
      })
      .select('id')
      .single();
    if (insertError || !slip) {
      console.error('[counter_slip] insert error:', insertError?.message);
      await admin.storage.from(PAYMENT_SLIP_BUCKET).remove([storagePath]);
      return NextResponse.json({ error: staffText(lang, 'slip_upload_failed') }, { status: 500 });
    }

    const { error: logError } = await admin.from('booking_logs').insert({
      company_id: profile.company_id,
      shop_id: profile.shop_id,
      booking_id: booking.id,
      action: 'payment_counter_slip_attached',
      description: 'Staff attached a transfer slip to a counter payment',
      created_by: user.id,
      updated_by: user.id,
    });
    if (logError) console.error('[counter_slip] booking log error:', logError.message);

    return NextResponse.json({ data: { ok: true, slip_id: slip.id } });
  } catch (e) {
    const status = getErrorStatus(e);
    if (status !== 401 && status !== 403) console.error('[counter_slip] failed:', e);
    return NextResponse.json({ error: status === 401 || status === 403 ? staffText(lang, 'forbidden_action') : staffText(lang, 'slip_upload_failed') }, { status });
  }
}

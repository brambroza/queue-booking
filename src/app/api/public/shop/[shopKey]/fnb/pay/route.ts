import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { getShopPaymentConfig } from '@/lib/payments/settings';
import { getFnbAccessWithOptions } from '@/lib/fnb/options-server';
import { fnbPayCreateSchema } from '@/lib/fnb/schemas';
import { isFnbPaymentLinkReady, openFnbPayment, toPublicFnbPayment } from '@/lib/fnb/payments-server';
import { clientIp, hitRateLimit, liffSubject, tooManyRequests } from '@/lib/security/rate-limit';

/**
 * LIFF: start paying the food bill of one of the caller's own bookings.
 *
 * Opens (or returns) the single open payment for everything still unpaid on
 * the booking and answers with the shop's PromptPay QR for that amount. The
 * amount is always computed here from the stored orders, never taken from the
 * client. The customer then sends a slip (`/fnb/pay/slip`) and staff approve it.
 *
 * Off unless the shop turned "ชำระค่าอาหารในระบบ" on (default off).
 */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const { shopKey } = await params;
  const parsed = fnbPayCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', liffSubject(req, parsed.data.id_token)))) return tooManyRequests();
  if (!(await hitRateLimit(admin, 'liffIp', clientIp(req)))) return tooManyRequests();

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return NextResponse.json({ error: 'Shop not found' }, { status: 404 });

  const access = await getFnbAccessWithOptions(admin, shop.id);
  if (!access.enabled || !access.options.payEnabled) {
    return NextResponse.json({ error: 'ร้านนี้ยังไม่เปิดชำระค่าอาหารผ่าน LINE กรุณาชำระที่ร้าน' }, { status: 403 });
  }

  const caller = await resolveLiffCaller(admin, shop.id, parsed.data.line_user_id, parsed.data.id_token);
  if (!caller.ok) return NextResponse.json({ error: caller.error }, { status: caller.status });

  const { data: lineUser } = await admin
    .from('line_users')
    .select('id')
    .eq('shop_id', shop.id)
    .eq('line_user_id', caller.lineUserId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!lineUser) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });

  // Ownership first: only the booking's own LINE user may open its payment.
  const { data: booking } = await admin
    .from('bookings')
    .select('id,branch_id')
    .eq('id', parsed.data.booking_id)
    .eq('shop_id', shop.id)
    .eq('line_user_id', lineUser.id)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });

  if (!isFnbPaymentLinkReady()) {
    console.error('[fnb_pay] PAYMENT_LINK_SECRET is not set — food payment QR cannot be signed');
    return NextResponse.json({ error: 'ระบบชำระเงินยังไม่พร้อม กรุณาชำระที่ร้าน' }, { status: 503 });
  }
  const config = await getShopPaymentConfig(admin, shop.id);
  if (!config.promptpayId) return NextResponse.json({ error: 'ร้านยังไม่ได้ตั้งค่าพร้อมเพย์ กรุณาชำระที่ร้าน' }, { status: 409 });

  const result = await openFnbPayment(admin, {
    shopId: shop.id,
    companyId: shop.company_id,
    bookingId: String(booking.id),
    branchId: (booking.branch_id as string | null) ?? null,
    lineUserPk: String(lineUser.id),
  });
  if (!result.ok) {
    if (result.reason === 'nothing_due') return NextResponse.json({ error: 'ไม่มียอดค่าอาหารค้างชำระ' }, { status: 409 });
    if (result.reason === 'not_ready') return NextResponse.json({ error: 'ร้านนี้ยังไม่พร้อมรับชำระค่าอาหารผ่าน LINE กรุณาชำระที่ร้าน' }, { status: 503 });
    return NextResponse.json({ error: 'เริ่มการชำระเงินไม่สำเร็จ กรุณาลองใหม่' }, { status: 500 });
  }

  return NextResponse.json({
    data: {
      ...toPublicFnbPayment(result.payment, shop.shop_key),
      promptpay_display_name: config.promptpayDisplayName,
    },
  });
}

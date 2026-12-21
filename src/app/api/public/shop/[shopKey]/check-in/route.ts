import { apiCallerError, apiError } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { checkInBookingByCustomer } from '@/lib/booking/check-in';
import { checkInDenialMessage } from '@/lib/booking/status-flow';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';
import { sweepScheduledFnbOrders } from '@/lib/fnb/release';

const schema = z.object({
  line_user_id: z.string().min(1).max(64).optional(),
  /** LIFF ID token; the verified `sub` is the caller's identity. */
  id_token: z.string().max(4096).optional(),
  booking_id: z.string().uuid(),
});

/**
 * LIFF "ฉันมาถึงแล้ว": the customer declares arrival on the booking day.
 * Ownership and eligibility are enforced inside `checkInBookingByCustomer`.
 */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(lang, 'invalid_payload', 400);
  const payload = parsed.data;

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', clientIp(req)))) return tooManyRequests(lang);

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return apiError(lang, 'shop_not_found', 404);

  const caller = await resolveLiffCaller(admin, shop.id, payload.line_user_id, payload.id_token);
  if (!caller.ok) return apiCallerError(lang, caller);

  const result = await checkInBookingByCustomer(admin, {
    shopId: shop.id,
    companyId: shop.company_id,
    externalLineUserId: caller.lineUserId,
    bookingId: payload.booking_id,
    todayIso: toBangkokStamp(new Date()).date,
  });
  if (!result.ok) {
    if (result.reason === 'line_user_not_found' || result.reason === 'booking_not_found') {
      return apiError(lang, 'booking_not_found', 404);
    }
    return NextResponse.json({ error: checkInDenialMessage(result.reason, lang), code: `checkin_${result.reason}` }, { status: 400 });
  }
  // The customer is here: food they ordered ahead goes to the kitchen now.
  // Never throws, and is one indexed read for a booking without a pre-order.
  await sweepScheduledFnbOrders(admin, { shopId: shop.id, bookingId: payload.booking_id });
  return NextResponse.json({ data: { ok: true, already: result.already } });
}

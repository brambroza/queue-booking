import { apiCallerError, apiError } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import { getFnbAccess } from '@/lib/subscription/features';
import { fnbRequestCreateSchema } from '@/lib/fnb/schemas';
import { createFnbRequest } from '@/lib/fnb/requests';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';

/** Refusal reason → status + `api` dictionary key (the key is also the response `code`). */
const DENIAL = {
  line_user_not_found: { status: 404, key: 'booking_not_found' },
  booking_not_found: { status: 404, key: 'booking_not_found' },
  booking_not_orderable: { status: 400, key: 'fnb_request_not_allowed' },
  insert_failed: { status: 500, key: 'fnb_request_failed' },
} as const;

/** LIFF: the checked-in customer taps "เรียกพนักงาน" or "ขอเช็คบิล". */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const parsed = fnbRequestCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return apiError(lang, 'invalid_payload', 400);
  const payload = parsed.data;

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', clientIp(req)))) return tooManyRequests(lang);

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return apiError(lang, 'shop_not_found', 404);

  const access = await getFnbAccess(admin, shop.id);
  if (!access.enabled) return apiError(lang, 'fnb_disabled', 403);

  const caller = await resolveLiffCaller(admin, shop.id, payload.line_user_id, payload.id_token);
  if (!caller.ok) return apiCallerError(lang, caller);

  const result = await createFnbRequest(admin, {
    shopId: shop.id,
    companyId: shop.company_id,
    externalLineUserId: caller.lineUserId,
    todayIso: toBangkokStamp(new Date()).date,
    bookingId: payload.booking_id,
    type: payload.request_type,
  });
  if (!result.ok) {
    const d = DENIAL[result.reason];
    return apiError(lang, d.key, d.status);
  }
  return NextResponse.json({ data: { already: result.already } });
}

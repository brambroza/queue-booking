import { apiCallerError, apiError } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import { getFnbAccessWithOptions } from '@/lib/fnb/options-server';
import { fnbOrderCreateSchema } from '@/lib/fnb/schemas';
import { placeFnbOrder } from '@/lib/fnb/orders';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';

/** Refusal reason → status + `api` dictionary key (the key is also the response `code`). */
const DENIAL: Record<'line_user_not_found' | 'booking_not_found' | 'booking_not_orderable' | 'item_unavailable' | 'insert_failed', { status: number; key: string }> = {
  line_user_not_found: { status: 404, key: 'booking_not_found' },
  booking_not_found: { status: 404, key: 'booking_not_found' },
  booking_not_orderable: { status: 400, key: 'fnb_not_orderable' },
  item_unavailable: { status: 409, key: 'fnb_item_unavailable' },
  insert_failed: { status: 500, key: 'fnb_order_failed' },
};

/**
 * LIFF: the customer sends an order for their booking — on site (standard), or
 * before arriving when the shop turned pre-order / pickup on.
 */
export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const parsed = fnbOrderCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    // The raw Zod message never reaches the customer.
    return apiError(lang, 'fnb_order_invalid', 400);
  }
  const payload = parsed.data;

  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffAction', clientIp(req)))) return tooManyRequests(lang);

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return apiError(lang, 'shop_not_found', 404);

  const access = await getFnbAccessWithOptions(admin, shop.id);
  if (!access.enabled) return apiError(lang, 'fnb_order_disabled', 403);

  const caller = await resolveLiffCaller(admin, shop.id, payload.line_user_id, payload.id_token);
  if (!caller.ok) return apiCallerError(lang, caller);

  const result = await placeFnbOrder(admin, {
    shopId: shop.id,
    companyId: shop.company_id,
    externalLineUserId: caller.lineUserId,
    todayIso: toBangkokStamp(new Date()).date,
    input: payload,
    // All off unless the shop turned pre-order / pickup on: then only on-site orders exist.
    options: access.options,
  });
  if (!result.ok) {
    const d = DENIAL[result.reason];
    return apiError(lang, d.key, d.status);
  }
  return NextResponse.json({ data: { order_id: result.orderId, total: result.total, ...(result.scheduled ? { scheduled: true } : {}) } });
}

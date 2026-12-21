import { apiError } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopByKeyOrId } from '@/lib/line/shop-resolver';
import { getFnbAccessWithOptions } from '@/lib/fnb/options-server';
import { getAutoBestsellerIds } from '@/lib/fnb/bestsellers-server';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';

const MENU_COLUMNS = 'id,category,item_name,description,price,image_url,is_available,branch_id,sort_order';

/**
 * Public menu for the LIFF order page. Returns `enabled: false` with an empty
 * list when the owner switch is off or the plan is below Professional, so the
 * page can simply hide the feature. Optional `?branch_id=` narrows to items
 * sold at that branch (plus shop-wide items).
 */
export async function GET(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'fnbRead', clientIp(req)))) return tooManyRequests(lang);

  const shop = await resolveShopByKeyOrId(admin, shopKey);
  if (!shop) return apiError(lang, 'shop_not_found', 404);

  const access = await getFnbAccessWithOptions(admin, shop.id);
  if (!access.enabled) return NextResponse.json({ data: { enabled: false, items: [] } });

  const branchId = new URL(req.url).searchParams.get('branch_id');
  const branchFilter = branchId && /^[0-9a-f-]{36}$/i.test(branchId) ? `branch_id.is.null,branch_id.eq.${branchId}` : null;
  const load = (columns: string) => {
    let query = admin
      .from('fnb_menu_items')
      .select(columns)
      .eq('shop_id', shop.id)
      .eq('active', true)
      .eq('is_deleted', false)
      .order('category', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('item_name', { ascending: true });
    if (branchFilter) query = query.or(branchFilter);
    return query.limit(300);
  };

  // Badge columns ship in 202611300001: on a database without them the same
  // menu is read again without badges instead of disappearing.
  let { data, error } = await load(`${MENU_COLUMNS},is_recommended,is_bestseller`);
  if (error) ({ data, error } = await load(MENU_COLUMNS));
  if (error) {
    console.error('[fnb_public_menu_failed]', error.message);
    return NextResponse.json({ data: { enabled: false, items: [] } });
  }

  const items = ((data ?? []) as unknown) as Array<{ id: string; is_bestseller?: boolean | null } & Record<string, unknown>>;
  // Shop switch (default off): the most-ordered dishes get "ขายดี" too, on top
  // of the ones the shop marked by hand. Off = no extra read at all.
  if (access.options.autoBestseller && items.length > 0) {
    const auto = await getAutoBestsellerIds(admin, shop.id, items.map((i) => i.id), { top: access.options.bestsellerTop, days: access.options.bestsellerDays });
    if (auto.size > 0) {
      return NextResponse.json({ data: { enabled: true, items: items.map((i) => (auto.has(i.id) ? { ...i, is_bestseller: true } : i)) } });
    }
  }
  return NextResponse.json({ data: { enabled: true, items } });
}

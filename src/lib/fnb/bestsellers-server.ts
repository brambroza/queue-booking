import type { createAdminClient } from '@/lib/supabase/admin';
import { cached } from '@/lib/cache/kv';
import { clampBestsellerDays, pickBestsellers, type ItemSales } from '@/lib/fnb/bestsellers';

type AdminClient = ReturnType<typeof createAdminClient>;

/** Sales change slowly; the menu is opened often. One aggregate per shop per ten minutes. */
const SALES_CACHE_SECONDS = 600;

/**
 * Units sold per menu item of a shop over the given number of days, most sold
 * first (at most 50 items).
 *
 * Aggregated in the database by `fnb_item_sales` (migration 202611300001), so
 * only a short list crosses the wire however many orders the shop has. Throws
 * when the function is missing or fails; the cached wrapper turns that into
 * "no best sellers".
 *
 * @param admin - Service-role client (the function is not callable by anyone else).
 * @param shopId - Tenant scope.
 * @param days - How far back to count (the shop's setting).
 * @param now - Clock, for tests.
 */
export async function loadItemSales(admin: AdminClient, shopId: string, days: number, now: Date = new Date()): Promise<ItemSales[]> {
  const since = new Date(now.getTime() - clampBestsellerDays(days) * 86_400_000).toISOString();
  const { data, error } = await admin.rpc('fnb_item_sales', { p_shop_id: shopId, p_since: since, p_limit: 50 });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ menu_item_id: string | null; quantity: number | string | null }>)
    .filter((r): r is { menu_item_id: string; quantity: number | string } => Boolean(r.menu_item_id) && r.quantity !== null)
    .map((r) => ({ menu_item_id: r.menu_item_id, quantity: Number(r.quantity) }));
}

/**
 * Ids of the dishes on the given menu that earn the automatic "ขายดี" badge.
 *
 * Never throws and never blocks the menu: any failure (including a database
 * where the migration has not run) is "no automatic badges". The sales list is
 * cached per shop and window length; the ranking against the visible menu is
 * done per request, so hiding a dish or changing the number of dishes takes
 * effect at once.
 *
 * @param admin - Service-role client.
 * @param shopId - Tenant scope.
 * @param onMenu - Ids of the dishes the caller is about to show.
 * @param rule - The shop's own settings: how many dishes and how many days.
 */
export async function getAutoBestsellerIds(
  admin: AdminClient,
  shopId: string,
  onMenu: Iterable<string>,
  rule: { top: number; days: number },
): Promise<Set<string>> {
  try {
    const days = clampBestsellerDays(rule.days);
    const sales = await cached(`fnb-item-sales:${shopId}:${days}`, { ttlSeconds: SALES_CACHE_SECONDS }, () => loadItemSales(admin, shopId, days));
    return new Set(pickBestsellers(sales, onMenu, { top: rule.top }));
  } catch (e) {
    console.error('[fnb_bestsellers_failed]', e instanceof Error ? e.message : e);
    return new Set();
  }
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { cached, invalidateCache } from '@/lib/cache/kv';
import { resolveShopCached } from '@/lib/line/shop-resolver';
import { DEFAULT_LIFF_THEME, isDefaultLiffTheme, normalizeLiffTheme, type LiffBranding, type LiffTheme } from './liff-theme';

/** Thrown when `shops.liff_theme` does not exist yet (migration 202612030001 not applied). */
export class LiffThemeNotMigratedError extends Error {
  constructor() {
    super('liff_theme column missing');
    this.name = 'LiffThemeNotMigratedError';
  }
}

/** Postgres "undefined column" / PostgREST "column not in schema cache". */
function isMissingColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /liff_theme/.test(error.message ?? '');
}

const cacheKey = (shopId: string) => `liff-theme:${shopId}`;

/**
 * Read a shop's stored theme, normalised.
 *
 * @param admin - Service-role client.
 * @param shopId - `shops.id`.
 * @throws LiffThemeNotMigratedError when the column is missing.
 */
export async function loadLiffTheme(admin: SupabaseClient, shopId: string): Promise<LiffTheme> {
  const { data, error } = await admin.from('shops').select('liff_theme').eq('id', shopId).maybeSingle();
  if (error) {
    if (isMissingColumn(error)) throw new LiffThemeNotMigratedError();
    throw error;
  }
  return normalizeLiffTheme((data as { liff_theme?: unknown } | null)?.liff_theme);
}

/**
 * Store a shop's theme. A theme equal to the default is stored as `null`, so
 * "reset" really returns the shop to the system look.
 *
 * @param admin - Service-role client.
 * @param shopId - `shops.id`; callers must take it from the signed-in profile.
 * @param theme - Already normalised theme.
 * @param userId - Recorded as `updated_by`.
 * @throws LiffThemeNotMigratedError when the column is missing.
 */
export async function saveLiffTheme(admin: SupabaseClient, shopId: string, theme: LiffTheme, userId: string): Promise<void> {
  const { error } = await admin
    .from('shops')
    .update({ liff_theme: isDefaultLiffTheme(theme) ? null : theme, updated_by: userId })
    .eq('id', shopId);
  if (error) {
    if (isMissingColumn(error)) throw new LiffThemeNotMigratedError();
    throw error;
  }
  await invalidateCache([cacheKey(shopId)]);
}

/**
 * Theme + logo for the LIFF layout, from the URL's shop key. Cached 60s like
 * the shop lookup, and never throws: an unknown shop, a missing column or a
 * database error all give the system default, so the booking flow keeps working.
 *
 * @param admin - Service-role client.
 * @param shopRef - Shop key or id from the URL.
 */
export async function loadLiffBranding(admin: SupabaseClient, shopRef: string): Promise<LiffBranding> {
  const fallback: LiffBranding = { theme: { ...DEFAULT_LIFF_THEME }, logoUrl: null };
  try {
    const shop = await resolveShopCached(admin, shopRef);
    if (!shop) return fallback;
    const theme = await cached(cacheKey(shop.id), { ttlSeconds: 60 }, async () => {
      try {
        return await loadLiffTheme(admin, shop.id);
      } catch (error) {
        // Cache the default while the column is missing; other errors are not cached.
        if (error instanceof LiffThemeNotMigratedError) return { ...DEFAULT_LIFF_THEME };
        throw error;
      }
    });
    return { theme: normalizeLiffTheme(theme), logoUrl: shop.logo_url?.trim() || null };
  } catch (error) {
    console.error('[liff_theme_load_failed]', error instanceof Error ? error.message : error);
    return fallback;
  }
}

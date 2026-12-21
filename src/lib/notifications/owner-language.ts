import type { SupabaseClient } from '@supabase/supabase-js';
import { isLang } from '@/lib/i18n/resolve-lang';
import type { Lang } from '@/lib/i18n/types';

/**
 * Language each portal user reads, kept on `users_profile.language`
 * (migration `202612210004_user_language.sql`). The portal reports it through
 * `POST /api/me-language`; emails to the shop owner follow it.
 *
 * Everything here is defensive: before the migration runs the column does not
 * exist, so writes are skipped quietly and reads answer Thai, which is what
 * every owner email was before.
 */

/** Language of an owner whose row holds none: the language of every email before the rollout. */
export const OWNER_DEFAULT_LANG: Lang = 'th';

/** How long to stop trying after the column turned out to be missing. */
const MISSING_COLUMN_PAUSE_MS = 10 * 60 * 1000;
let columnMissingUntil = 0;

/**
 * True for PostgREST / Postgres "column does not exist" answers.
 * @param error Error object of a Supabase call.
 */
export function isMissingLanguageColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const message = error.message ?? '';
  return error.code === '42703' || error.code === 'PGRST204' || (/language/i.test(message) && /column|schema cache/i.test(message));
}

/**
 * Normalize a stored / submitted value to a language, or null when it is not one.
 * @param value Column value or request field.
 */
export function parseUserLanguage(value: unknown): Lang | null {
  return isLang(value) ? value : null;
}

/**
 * Store the language the signed-in user reads, on their own profile row only.
 * Writes only when the stored value differs. Never throws.
 * @param client Session client of the caller (RLS applies) or a service-role client.
 * @param input.userId The caller's own user id: the only row touched.
 * @param input.lang Language the portal is showing.
 * @returns `saved` when the row is right now, `skipped` when the column is missing or the write failed.
 */
export async function rememberUserLanguage(
  client: SupabaseClient,
  input: { userId: string; lang: Lang },
): Promise<'saved' | 'skipped'> {
  if (Date.now() < columnMissingUntil) return 'skipped';
  try {
    const { error } = await client
      .from('users_profile')
      .update({ language: input.lang })
      .eq('id', input.userId)
      .or(`language.is.null,language.neq.${input.lang}`);
    if (!error) return 'saved';
    if (isMissingLanguageColumnError(error)) columnMissingUntil = Date.now() + MISSING_COLUMN_PAUSE_MS;
    else console.error('[owner-language] save failed', error.message);
    return 'skipped';
  } catch (e) {
    console.error('[owner-language] save failed', e instanceof Error ? e.message : e);
    return 'skipped';
  }
}

/**
 * Language to write an email in for the owner of one shop: the stored language
 * of the same `shop_owner` account `resolveShopOwnerContact` writes to.
 * @param admin Service-role client (cron jobs and super_admin routes own no shop session).
 * @param shopId Shop the email is about.
 * @returns The stored language; Thai when the shop has no owner account, none is stored, the column is missing or a read fails.
 */
export async function getShopOwnerLanguage(admin: SupabaseClient, shopId: string): Promise<Lang> {
  if (Date.now() < columnMissingUntil) return OWNER_DEFAULT_LANG;
  try {
    const { data: ownerRoles, error: roleError } = await admin
      .from('user_roles')
      .select('user_id,roles!inner(code)')
      .eq('shop_id', shopId)
      .eq('roles.code', 'shop_owner')
      .eq('is_deleted', false)
      .limit(1);
    if (roleError) return OWNER_DEFAULT_LANG;
    const ownerId = (ownerRoles?.[0] as { user_id?: string } | undefined)?.user_id;
    if (!ownerId) return OWNER_DEFAULT_LANG;

    const { data, error } = await admin
      .from('users_profile')
      .select('language')
      .eq('id', ownerId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) {
      if (isMissingLanguageColumnError(error)) columnMissingUntil = Date.now() + MISSING_COLUMN_PAUSE_MS;
      return OWNER_DEFAULT_LANG;
    }
    return parseUserLanguage((data as { language?: unknown } | null)?.language) ?? OWNER_DEFAULT_LANG;
  } catch {
    return OWNER_DEFAULT_LANG;
  }
}

/** Test hook: forget that the column was found missing. */
export function resetOwnerLanguageForTests() {
  columnMissingUntil = 0;
}

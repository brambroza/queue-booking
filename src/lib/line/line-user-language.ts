import type { SupabaseClient } from '@supabase/supabase-js';
import { isLang } from '@/lib/i18n/resolve-lang';
import type { Lang } from '@/lib/i18n/types';

/**
 * Language each LINE customer reads, kept on `line_users.language`
 * (migration `202612210003_line_user_language.sql`). LIFF reports it with
 * `/me`; LINE cards sent later follow it.
 *
 * Everything here is defensive: before the migration runs the column does not
 * exist, so writes are skipped quietly and reads answer Thai, which is what
 * every card was before.
 */

/** Language of a customer whose row holds none: the language of every card before the rollout. */
export const LINE_USER_DEFAULT_LANG: Lang = 'th';

/** How long to stop trying after the column turned out to be missing. */
const MISSING_COLUMN_PAUSE_MS = 10 * 60 * 1000;
let columnMissingUntil = 0;

/** True for PostgREST / Postgres "column does not exist" answers. */
function isMissingColumnError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42703' || error.code === 'PGRST204' || /language/i.test(error.message ?? '') && /column|schema cache/i.test(error.message ?? '');
}

/**
 * Normalize a stored / submitted value to a language, or null when it is not one.
 * @param value Column value or request field.
 */
export function parseLineUserLanguage(value: unknown): Lang | null {
  return isLang(value) ? value : null;
}

/**
 * Store the language a customer reads. Writes only when the stored value
 * differs, so a LIFF refresh in the same language changes no row. Never throws.
 * @param admin Service-role client (public routes own no session).
 * @param input.shopId Tenant scope of the row.
 * @param input.lineUserRowId `line_users.id` (not the LINE user id).
 * @param input.lang Language LIFF is showing.
 * @returns True when the write went through (or nothing needed changing).
 */
export async function rememberLineUserLanguage(
  admin: SupabaseClient,
  input: { shopId: string; lineUserRowId: string; lang: Lang },
): Promise<boolean> {
  if (Date.now() < columnMissingUntil) return false;
  try {
    const { error } = await admin
      .from('line_users')
      .update({ language: input.lang })
      .eq('shop_id', input.shopId)
      .eq('id', input.lineUserRowId)
      .or(`language.is.null,language.neq.${input.lang}`);
    if (!error) return true;
    if (isMissingColumnError(error)) columnMissingUntil = Date.now() + MISSING_COLUMN_PAUSE_MS;
    else console.error('[line-user-language] save failed', error.message);
    return false;
  } catch (e) {
    console.error('[line-user-language] save failed', e);
    return false;
  }
}

/**
 * Language to write a LINE card in for one customer of a shop.
 * @param admin Service-role or tenant-scoped client.
 * @param input.shopId Tenant scope.
 * @param input.lineUserId LINE user id (`U…`) the card goes to.
 * @returns The stored language; Thai when none is stored, the column is missing or the read fails.
 */
export async function getLineUserLanguage(
  admin: SupabaseClient,
  input: { shopId: string; lineUserId: string },
): Promise<Lang> {
  if (Date.now() < columnMissingUntil) return LINE_USER_DEFAULT_LANG;
  try {
    const { data, error } = await admin
      .from('line_users')
      .select('language')
      .eq('shop_id', input.shopId)
      .eq('line_user_id', input.lineUserId)
      .maybeSingle();
    if (error) {
      if (isMissingColumnError(error)) columnMissingUntil = Date.now() + MISSING_COLUMN_PAUSE_MS;
      return LINE_USER_DEFAULT_LANG;
    }
    return parseLineUserLanguage((data as { language?: unknown } | null)?.language) ?? LINE_USER_DEFAULT_LANG;
  } catch {
    return LINE_USER_DEFAULT_LANG;
  }
}

/**
 * Language stored for one customer, without the Thai default: lets the caller
 * tell "reads Thai" from "never opened LIFF".
 * @param admin Service-role or tenant-scoped client.
 * @param input.shopId Tenant scope.
 * @param input.lineUserId LINE user id (`U…`).
 * @returns The stored language; null when none is stored, the column is missing or the read fails.
 */
export async function getStoredLineUserLanguage(
  admin: SupabaseClient,
  input: { shopId: string; lineUserId: string },
): Promise<Lang | null> {
  if (Date.now() < columnMissingUntil) return null;
  try {
    const { data, error } = await admin
      .from('line_users')
      .select('language')
      .eq('shop_id', input.shopId)
      .eq('line_user_id', input.lineUserId)
      .maybeSingle();
    if (error) {
      if (isMissingColumnError(error)) columnMissingUntil = Date.now() + MISSING_COLUMN_PAUSE_MS;
      return null;
    }
    return parseLineUserLanguage((data as { language?: unknown } | null)?.language);
  } catch {
    return null;
  }
}

/**
 * Language to answer one chat message in. The language the customer chose in
 * LIFF wins. A customer with none stored (never opened LIFF) who writes in
 * Latin letters with no Thai character gets English; everything else, and a
 * button tap that carries no text, gets Thai as before.
 * @param stored Language on `line_users.language`, or null.
 * @param text Text the customer sent ('' for a postback).
 */
export function replyLangFor(stored: Lang | null | undefined, text: string | null | undefined): Lang {
  if (stored) return stored;
  const t = text ?? '';
  if (/[\u0E00-\u0E7F]/.test(t)) return 'th';
  return /[A-Za-z]{2,}/.test(t) ? 'en' : LINE_USER_DEFAULT_LANG;
}

/** Test hook: forget that the column was found missing. */
export function resetLineUserLanguageForTests() {
  columnMissingUntil = 0;
}

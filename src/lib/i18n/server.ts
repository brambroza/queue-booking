import { cached, invalidateCache } from '@/lib/cache/kv';
import { createAdminClient } from '@/lib/supabase/admin';
import { composeDictionary } from '@/lib/i18n/dictionary';
import { getCodeTexts } from '@/lib/i18n/fallback';
import { DEFAULT_LANG, isLang } from '@/lib/i18n/resolve-lang';
import type { I18nPayload, Lang, LanguageOption, TranslationMap } from '@/lib/i18n/types';

/** Seconds a language's texts are served from cache before the table is read again. */
const TRANSLATIONS_TTL_SECONDS = 60;
const LANGUAGES_TTL_SECONDS = 300;

/**
 * Active languages for the switch, in display order.
 * Cached: the list changes only when an admin edits the `languages` table.
 */
export async function getLanguageOptions(): Promise<LanguageOption[]> {
  return cached('i18n:languages', { ttlSeconds: LANGUAGES_TTL_SECONDS }, async () => {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('languages')
      .select('code,name,native_name,is_default')
      .eq('active', true)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    return (data ?? []) as LanguageOption[];
  });
}

/**
 * Active rows of the `translations` table for one language as `namespace.key` → text.
 * Throws on a query error so a failure is never cached as "no overrides".
 */
async function loadDbTexts(lang: Lang, namespaceCode?: string): Promise<TranslationMap> {
  const admin = createAdminClient();
  let query = admin
    .from('translations')
    .select('translation_key,translation_value,translation_namespaces!inner(code)')
    .eq('language_code', lang)
    .eq('active', true);
  if (namespaceCode) query = query.eq('translation_namespaces.code', namespaceCode);
  const { data, error } = await query;
  if (error) throw error;

  const out: TranslationMap = {};
  for (const row of data ?? []) {
    const namespace = String((row.translation_namespaces as { code?: string } | null)?.code ?? 'common');
    out[`${namespace}.${String(row.translation_key)}`] = String(row.translation_value);
  }
  return out;
}

/**
 * Dictionary of one language: code texts overridden by the database, with the
 * other language filling whatever is missing. An unsupported code reads as English.
 * @param languageCode Requested language (`th` | `en`).
 * @param namespaceCode Limit the database overrides to one namespace.
 */
export async function getTranslationsForLanguage(languageCode: string, namespaceCode?: string): Promise<I18nPayload> {
  const lang: Lang = isLang(languageCode) ? languageCode : DEFAULT_LANG;
  const other: Lang = lang === 'th' ? 'en' : 'th';

  return cached(`i18n:texts:${lang}:${namespaceCode ?? '*all'}`, { ttlSeconds: TRANSLATIONS_TTL_SECONDS }, async () => {
    const [dbLang, dbOther] = await Promise.all([loadDbTexts(lang, namespaceCode), loadDbTexts(other, namespaceCode)]);
    const sources = {
      code: { th: getCodeTexts('th'), en: getCodeTexts('en') },
      db: { [lang]: dbLang, [other]: dbOther } as Record<Lang, TranslationMap>,
    };
    return {
      language: lang,
      fallback_language: other,
      translations: composeDictionary(lang, sources),
      fallback_translations: composeDictionary(other, sources),
    };
  });
}

/** Forget cached texts after an admin edits a translation (this instance at once, others within the TTL). */
export async function invalidateTranslationsCache(): Promise<void> {
  await invalidateCache(['i18n:texts:*']);
}

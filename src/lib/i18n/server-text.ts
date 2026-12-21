import { interpolate } from '@/lib/i18n/dictionary';
import { getFallbackByLang } from '@/lib/i18n/fallback';
import type { Lang } from '@/lib/i18n/types';

/**
 * Translate a key outside React (route handlers, pure helpers, LINE message
 * builders). Reads the texts shipped in the code only: no database overrides,
 * so it is synchronous and safe on any hot path.
 * @param lang Display language.
 * @param key Full key with namespace, e.g. `api.slot_full`.
 * @param params Values for `{name}` placeholders.
 * @returns The text; the other language when this one lacks the key; the key itself when unknown.
 */
export function serverT(lang: Lang, key: string, params?: Record<string, string | number> | null): string {
  return interpolate(getFallbackByLang(lang)[key] ?? key, params);
}

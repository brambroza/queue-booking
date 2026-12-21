import type { Lang } from '@/lib/i18n/types';

/** Language of a queue display when nothing says otherwise. */
export const SIGNAGE_DEFAULT_LANG: Lang = 'th';

/**
 * Normalize a query / column value to a display language.
 * @param value `?lang=` value or `signage_settings.language`.
 * @returns `th` or `en`; null for anything else (also empty and wrong case beyond trimming).
 */
export function parseSignageLang(value: unknown): Lang | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return v === 'th' || v === 'en' ? v : null;
}

/**
 * Language of one queue display (TV / kiosk / tablet).
 *
 * Deliberately not the device rule of `resolveLang`: TV browsers usually report
 * English, and a Thai shop's board must not flip to English because of that.
 * Order: `?lang=` on the display URL, then the shop's saved choice, then Thai.
 * @param input.query Value of `?lang=` (invalid values are ignored).
 * @param input.saved `signage_settings.language` of the scope.
 */
export function resolveSignageLang(input: { query?: string | null; saved?: string | null } = {}): Lang {
  return parseSignageLang(input.query) ?? parseSignageLang(input.saved) ?? SIGNAGE_DEFAULT_LANG;
}

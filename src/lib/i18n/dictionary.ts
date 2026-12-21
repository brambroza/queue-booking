import type { Lang, TranslationMap } from '@/lib/i18n/types';

/**
 * A namespace of texts in both languages. The English record is typed by the
 * keys of the Thai one, so a text added in one language and forgotten in the
 * other does not compile.
 */
export type Dictionary = { namespace: string; th: TranslationMap; en: TranslationMap };

/**
 * Declare the texts of one namespace.
 * @param namespace Prefix of every key (`liff` gives `liff.title`).
 * @param th Thai texts, keyed without the prefix.
 * @param en English texts with exactly the same keys.
 * @returns Both maps with prefixed keys, ready for the fallback dictionary.
 */
export function defineDictionary<K extends string>(
  namespace: string,
  th: Record<K, string>,
  en: Record<K, string>,
): Dictionary {
  const prefix = (source: Record<string, string>): TranslationMap =>
    Object.fromEntries(Object.entries(source).map(([key, value]) => [`${namespace}.${key}`, value]));
  return { namespace, th: prefix(th), en: prefix(en) };
}

export type DictionarySources = {
  /** Texts shipped in the code, per language. */
  code: Record<Lang, TranslationMap>;
  /** Overrides stored in the `translations` table, per language. */
  db?: Partial<Record<Lang, TranslationMap>>;
};

/**
 * Build the lookup table for one language. Order, weakest first: the other
 * language (so a missing text shows in the other language, never as a raw
 * key), then this language from code, then this language from the database.
 * @param lang Language being displayed.
 * @param sources Code and database texts of both languages.
 */
export function composeDictionary(lang: Lang, sources: DictionarySources): TranslationMap {
  const other: Lang = lang === 'th' ? 'en' : 'th';
  return {
    ...sources.code[other],
    ...(sources.db?.[other] ?? {}),
    ...sources.code[lang],
    ...(sources.db?.[lang] ?? {}),
  };
}

/**
 * Replace `{name}` placeholders in a translated text.
 * @param template Text such as `Up to {max} slots`.
 * @param values Values by placeholder name; an unknown placeholder is left as is.
 */
export function interpolate(template: string, values?: Record<string, string | number> | null): string {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? String(values[name]) : match,
  );
}

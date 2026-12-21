'use client';

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { getLanguages, getTranslations } from '@/lib/i18n/client';
import { interpolate } from '@/lib/i18n/dictionary';
import { getFallbackByLang } from '@/lib/i18n/fallback';
import { publicLangFromPath } from '@/lib/i18n/public-routes';
import { LANG_CHANGE_EVENT, isLang, langAutoCookieString, langCookieString, parseLangCookie, resolveLang } from '@/lib/i18n/resolve-lang';
import type { Lang, LanguageOption, TranslationMap } from '@/lib/i18n/types';

/** Values for `{name}` placeholders of a text. */
export type TranslateParams = Record<string, string | number>;

type I18nContextValue = {
  lang: Lang;
  /** The person picks a language: remembered for a year and applied everywhere on the page. */
  setLang: (l: Lang) => void;
  /**
   * Follow the device language (LINE app language in LIFF, `navigator.languages`)
   * unless the person already picked one. Thai tag → Thai, anything else → English.
   * Not remembered: it is a guess, not a choice.
   */
  applyDeviceLang: (tags: ReadonlyArray<string | null | undefined>) => void;
  t: (key: string, fallback?: string, params?: TranslateParams) => string;
  tNamespace: (namespace: string, key: string, fallback?: string, params?: TranslateParams) => string;
  languages: LanguageOption[];
  loading: boolean;
  /** Nesting level of this provider (0 = the root one). */
  depth: number;
};

const I18nContext = createContext<I18nContextValue | null>(null);

const LEGACY_STORAGE_KEYS = ['app_language', 'app_lang'] as const;
const DEFAULT_LANGUAGES: LanguageOption[] = [{ code: 'th', name: 'ภาษาไทย' }, { code: 'en', name: 'English' }];

/**
 * Providers on the page, by id. `<html lang>` follows the innermost one: a
 * portal / LIFF boundary knows the request language, the root one only guesses.
 */
const mounted = new Map<string, { depth: number; lang: Lang }>();

/** Point `<html lang>` at the language of the innermost mounted provider. */
function syncHtmlLang() {
  if (typeof document === 'undefined') return;
  let innermost: { depth: number; lang: Lang } | null = null;
  for (const entry of mounted.values()) if (!innermost || entry.depth > innermost.depth) innermost = entry;
  if (innermost) document.documentElement.lang = innermost.lang;
}

function normalizeLegacyKey(key: string) {
  if (key.includes('.')) return key;
  return `menu.${key}`;
}

/** The language the person picked earlier: cookie first, then the pre-cookie localStorage keys. */
function readExplicitChoice(): { lang: Lang | null; fromCookie: boolean } {
  if (typeof document === 'undefined') return { lang: null, fromCookie: false };
  const cookie = parseLangCookie(document.cookie);
  if (cookie) return { lang: cookie, fromCookie: true };
  try {
    for (const key of LEGACY_STORAGE_KEYS) {
      const saved = localStorage.getItem(key);
      if (isLang(saved)) return { lang: saved, fromCookie: false };
    }
  } catch {
    // Storage blocked (private mode, in-app browser): no saved choice.
  }
  return { lang: null, fromCookie: false };
}

/** Remember a picked language in the cookie (server reads it) and localStorage (older code reads it). */
function persistChoice(lang: Lang) {
  if (typeof document === 'undefined') return;
  document.cookie = langCookieString(lang, window.location.protocol === 'https:');
  try {
    for (const key of LEGACY_STORAGE_KEYS) localStorage.setItem(key, lang);
  } catch {
    // Storage blocked: the cookie alone is enough.
  }
}

/**
 * Translation context.
 *
 * The root layout mounts one without `initialLang`: it is statically rendered,
 * so it starts from the page's route language (`/` Thai, `/en` English) and
 * switches to the saved choice after hydration. Dynamic surfaces (portal, LIFF,
 * sign-in) wrap their tree in `I18nRequestBoundary`, which passes the request
 * language as `initialLang` so the first paint is already right.
 *
 * @param props.initialLang Language resolved on the server for this request.
 */
export function I18nProvider({ children, initialLang }: { children: React.ReactNode; initialLang?: Lang }) {
  const parent = useContext(I18nContext);
  const depth = parent ? parent.depth + 1 : 0;
  const id = useId();
  const pathname = usePathname();
  const startLang: Lang = initialLang ?? publicLangFromPath(pathname);

  const [lang, setLangState] = useState<Lang>(startLang);
  const [languages, setLanguages] = useState<LanguageOption[]>(DEFAULT_LANGUAGES);
  const [loading, setLoading] = useState(true);
  /** Texts from the server (code + database overrides) for one language; code texts are used until they arrive. */
  const [remote, setRemote] = useState<{ lang: Lang; texts: TranslationMap } | null>(null);
  const requested = useRef<Lang | null>(null);

  // After hydration: the saved choice wins over what the server / route guessed.
  useEffect(() => {
    const explicit = readExplicitChoice();
    if (!explicit.lang) return;
    if (!explicit.fromCookie) persistChoice(explicit.lang);
    setLangState(explicit.lang);
  }, []);

  // Every provider on the page follows a change made through any of them.
  useEffect(() => {
    const onChange = (event: Event) => {
      const next = (event as CustomEvent<{ lang?: unknown }>).detail?.lang;
      if (isLang(next)) setLangState(next);
    };
    window.addEventListener(LANG_CHANGE_EVENT, onChange);
    return () => window.removeEventListener(LANG_CHANGE_EVENT, onChange);
  }, []);

  useEffect(() => {
    mounted.set(id, { depth, lang });
    syncHtmlLang();
    return () => {
      mounted.delete(id);
      syncHtmlLang();
    };
  }, [id, depth, lang]);

  // Database overrides for the current language. The code texts already show, so a failure changes nothing.
  useEffect(() => {
    let cancelled = false;
    requested.current = lang;
    setLoading(true);
    Promise.all([getLanguages(), getTranslations(lang)])
      .then(([langs, payload]) => {
        if (cancelled || requested.current !== lang) return;
        if (langs?.length) setLanguages(langs);
        if (payload?.translations) setRemote({ lang, texts: payload.translations });
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled && requested.current === lang) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    persistChoice(next);
    setLangState(next);
    window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: next } }));
  }, []);

  const applyDeviceLang = useCallback((tags: ReadonlyArray<string | null | undefined>) => {
    if (readExplicitChoice().lang) return;
    if (!tags.some((tag) => typeof tag === 'string' && tag.trim())) return;
    const next = resolveLang({ deviceTags: tags });
    // Session cookie: API answers and the next server render follow the same language.
    document.cookie = langAutoCookieString(next, window.location.protocol === 'https:');
    setLangState(next);
    window.dispatchEvent(new CustomEvent(LANG_CHANGE_EVENT, { detail: { lang: next } }));
  }, []);

  const dictionary = useMemo<TranslationMap>(
    () => (remote && remote.lang === lang ? remote.texts : getFallbackByLang(lang)),
    [remote, lang],
  );

  const t = useCallback((key: string, fallback?: string, params?: TranslateParams) => {
    const normalized = normalizeLegacyKey(key);
    return interpolate(dictionary[normalized] ?? dictionary[key] ?? fallback ?? normalized, params);
  }, [dictionary]);

  const tNamespace = useCallback(
    (namespace: string, key: string, fallback?: string, params?: TranslateParams) => t(`${namespace}.${key}`, fallback, params),
    [t],
  );

  const value = useMemo<I18nContextValue>(() => ({
    lang,
    setLang,
    applyDeviceLang,
    t,
    tNamespace,
    languages,
    loading,
    depth,
  }), [lang, setLang, applyDeviceLang, t, tNamespace, languages, loading, depth]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

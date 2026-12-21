import { cookies, headers } from 'next/headers';
import { LANG_AUTO_COOKIE, LANG_COOKIE, resolveLang } from '@/lib/i18n/resolve-lang';
import type { Lang } from '@/lib/i18n/types';

/**
 * Display language of the current request: the person's cookie, else the
 * device language (the guess LIFF stored from the LINE app, then
 * `Accept-Language`), else English.
 *
 * Reads cookies and headers, so the calling route renders dynamically. Use it
 * only on surfaces that are dynamic anyway (portal, LIFF, sign-in); the public
 * marketing pages are language-routed (`/` and `/en`) and must stay static.
 */
export async function getRequestLang(): Promise<Lang> {
  try {
    const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
    return resolveLang({
      explicit: cookieStore.get(LANG_COOKIE)?.value ?? cookieStore.get(LANG_AUTO_COOKIE)?.value ?? null,
      acceptLanguage: headerStore.get('accept-language'),
    });
  } catch {
    // Outside a request scope (build, tests): same answer as an unknown device.
    return resolveLang();
  }
}

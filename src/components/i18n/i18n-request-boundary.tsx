import type { ReactNode } from 'react';
import { I18nProvider } from '@/lib/i18n/provider';
import { getRequestLang } from '@/lib/i18n/server-lang';

/**
 * Wrap a dynamic surface (portal, LIFF, sign-in) so its first paint is already
 * in the right language: the person's saved choice, else the device language
 * (Thai device → Thai, any other → English).
 *
 * Server Component. It reads cookies and headers, so everything below renders
 * per request: do not use it on the static marketing pages.
 * @param props.children The surface to render.
 */
export async function I18nRequestBoundary({ children }: { children: ReactNode }) {
  const lang = await getRequestLang();
  return <I18nProvider initialLang={lang}>{children}</I18nProvider>;
}

import type { Metadata } from 'next';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { I18nRequestBoundary } from '@/components/i18n/i18n-request-boundary';

/** Page title in the visitor's language. */
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getRequestLang();
  return { title: serverT(lang, 'portalShell.forgot_title'), robots: { index: false, follow: false } };
}

export default function ForgotPasswordLayout({ children }: { children: React.ReactNode }) {
  return <I18nRequestBoundary>{children}</I18nRequestBoundary>;
}

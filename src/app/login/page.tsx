import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@/components/auth/login-form';
import { LanguageSwitch } from '@/components/layout/language-switch';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';

/** Page title in the visitor's language (the layout already reads the request). */
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getRequestLang();
  return { title: serverT(lang, 'portalShell.login_title'), robots: { index: false, follow: false } };
}

/** Sign-in page for shop owners and staff. */
export default async function LoginPage() {
  const lang = await getRequestLang();
  const t = (key: string) => serverT(lang, `portalShell.${key}`);
  return (
    <main className="min-h-screen grid place-items-center p-4 relative">
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <section className="card w-full max-w-md p-6">
        <h1 className="text-2xl font-bold">{t('login_title')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('login_subtitle')}</p>
        <div className="mt-4">
          <LoginForm />
        </div>
        <p className="mt-4 text-sm">{t('no_account')} <Link className="text-brand-700" href="/register">{t('sign_up')}</Link></p>
      </section>
    </main>
  );
}

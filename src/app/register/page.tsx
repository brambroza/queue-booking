

import type { Metadata } from 'next';
import Link from 'next/link';
import { RegisterForm } from '@/components/auth/register-form';
import { LanguageSwitch } from '@/components/layout/language-switch';
import { Suspense } from 'react';
import { issueFormToken } from '@/lib/security/form-token';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';

/** Page title in the visitor's language. */
export async function generateMetadata(): Promise<Metadata> {
  const lang = await getRequestLang();
  return { title: serverT(lang, 'portalShell.sign_up'), robots: { index: false, follow: false } };
}

// Each load needs a fresh signed form token (bot "filled too fast" check).
export const dynamic = 'force-dynamic';

/** Shop sign-up page. */
export default async function RegisterPage() {
  const lang = await getRequestLang();
  const t = (key: string) => serverT(lang, `portalShell.${key}`);
  return (
    <main className="min-h-screen grid place-items-center p-4 relative">
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <section className="card w-full max-w-md p-6">
        <h1 className="text-2xl font-bold">{t('register_title')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('register_subtitle')}</p>
        <div className="mt-4">
          <Suspense fallback={<div>{t('loading')}</div>}>
            <RegisterForm formToken={issueFormToken()} />
          </Suspense>

        </div>
        <p className="mt-4 text-sm">{t('have_account')} <Link className="text-brand-700" href="/login">{t('login_title')}</Link></p>
      </section>
    </main>
  );
}

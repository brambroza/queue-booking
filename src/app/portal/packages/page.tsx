import { Suspense } from 'react';
import { PageShell } from '@/components/ui/page-shell';
import { PackagesPageClient } from '@/components/packages/packages-page-client';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';

/** `/portal/packages`: prepaid hour packages, in the language of the request. */
export default async function PackagesPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalSettings.page.packages_title')} description={serverT(lang, 'portalSettings.page.packages_desc')}>
      {/* useSearchParams (?id= from a notification) needs a Suspense boundary. */}
      <Suspense fallback={null}>
        <PackagesPageClient />
      </Suspense>
    </PageShell>
  );
}

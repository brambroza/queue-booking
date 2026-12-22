import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { SalesInbox } from '@/components/forms/sales-inbox';

export default async function SalesInboxPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalAdmin.page.sales_title')} description={serverT(lang, 'portalAdmin.page.sales_desc')}>
      <SalesInbox />
    </PageShell>
  );
}

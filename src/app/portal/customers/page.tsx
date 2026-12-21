import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { CustomersCrud } from '@/components/forms/customers-crud';

/** Customer list page. */
export default async function CustomersPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalForms.customers_page_title')} description={serverT(lang, 'portalForms.customers_page_desc')}>
      <CustomersCrud />
    </PageShell>
  );
}

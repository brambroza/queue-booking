import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { FnbOrdersBoard } from '@/components/fnb/fnb-orders-board';

/** Portal page; title and description follow the request language. */
export default async function FnbOrdersPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalOps.page_fnb_orders_title')} description={serverT(lang, 'portalOps.page_fnb_orders_desc')}>
      <FnbOrdersBoard />
    </PageShell>
  );
}

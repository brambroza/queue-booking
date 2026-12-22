import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { ShopShowcaseAdmin } from '@/components/showcase/shop-showcase-admin';

export default async function ShopShowcasePage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalAdmin.page.showcase_title')} description={serverT(lang, 'portalAdmin.page.showcase_desc')}>
      <ShopShowcaseAdmin />
    </PageShell>
  );
}

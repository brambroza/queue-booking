import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { ShopSubscriptionsCrud } from '@/components/forms/shop-subscriptions-crud';

export default async function ShopSubscriptionsPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalAdmin.page.subscriptions_title')} description={serverT(lang, 'portalAdmin.page.subscriptions_desc')}>
      <ShopSubscriptionsCrud />
    </PageShell>
  );
}

import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { FnbMenuManager } from '@/components/fnb/fnb-menu-manager';

/** Portal page; title and description follow the request language. */
export default async function FnbMenuPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalOps.page_fnb_menu_title')} description={serverT(lang, 'portalOps.page_fnb_menu_desc')}>
      <FnbMenuManager />
    </PageShell>
  );
}

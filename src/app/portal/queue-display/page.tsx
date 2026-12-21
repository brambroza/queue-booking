import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { SignageDesignerClient } from '@/components/signage/designer/signage-designer-client';
import { SheetSourceCard } from '@/components/signage/sheet-source-card';

/** Portal page; title and description follow the request language. */
export default async function QueueDisplayPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalOps.page_queue_display_title')} description={serverT(lang, 'portalOps.page_queue_display_desc')}>
      <SheetSourceCard />
      <SignageDesignerClient />
    </PageShell>
  );
}

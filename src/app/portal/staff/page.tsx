import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { StaffCrud } from '@/components/forms/staff-crud';

/** Staff management page. */
export default async function StaffPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalForms.staff_page_title')} description={serverT(lang, 'portalForms.staff_page_desc')}>
      <StaffCrud />
    </PageShell>
  );
}

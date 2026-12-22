import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { TranslationsCrud } from '@/components/forms/translations-crud';

export default async function PortalTranslationsPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: roleRows } = await supabase
    .from('user_roles')
    .select('roles(code)')
    .eq('user_id', user.id)
    .eq('is_deleted', false);
  const isSuperAdmin = (roleRows ?? []).some((r) => (r.roles as { code?: string } | null)?.code === 'super_admin');
  if (!isSuperAdmin) redirect('/portal/dashboard');
  const lang = await getRequestLang();

  return (
    <PageShell
      title={serverT(lang, 'portalAdmin.page.translations_title')}
      description={serverT(lang, 'portalAdmin.page.translations_desc')}
    >
      <TranslationsCrud />
    </PageShell>
  );
}


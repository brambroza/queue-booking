import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { CalendarClient } from '@/components/bookings/calendar-client';

/** Page shell in the language of the request; the client below does the work. */
export default async function CalendarPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalBookings.page_calendar_title')} description={serverT(lang, 'portalBookings.page_calendar_desc')}>
      <CalendarClient />
    </PageShell>
  );
}

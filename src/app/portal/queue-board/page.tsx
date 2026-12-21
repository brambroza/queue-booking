import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { QueueBoardClient } from '@/components/bookings/queue-board-client';

/** Page shell in the language of the request; the client below does the work. */
export default async function QueueBoardPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalBookings.page_queue_board_title')} description={serverT(lang, 'portalBookings.page_queue_board_desc')}>
      <QueueBoardClient />
    </PageShell>
  );
}

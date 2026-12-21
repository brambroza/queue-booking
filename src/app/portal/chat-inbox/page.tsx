import { PageShell } from '@/components/ui/page-shell';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { ChatInboxClient } from '@/components/line/chat-inbox-client';

/** Page shell in the language of the request; the client below does the work. */
export default async function ChatInboxPage() {
  const lang = await getRequestLang();
  return (
    <PageShell title={serverT(lang, 'portalBookings.page_chat_inbox_title')} description={serverT(lang, 'portalBookings.page_chat_inbox_desc')}>
      <ChatInboxClient />
    </PageShell>
  );
}

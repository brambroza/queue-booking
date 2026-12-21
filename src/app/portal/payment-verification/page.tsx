import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';
import { PageShell } from '@/components/ui/page-shell';
import { PaymentVerificationInbox } from '@/components/forms/payment-verification-inbox';

export default async function PaymentVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ booking_id?: string; tab?: string }>;
}) {
  const { booking_id: bookingId, tab } = await searchParams;
  const lang = await getRequestLang();

  return (
    <PageShell title={serverT(lang, 'portalForms.pv_page_title')} description={serverT(lang, 'portalForms.pv_page_desc')}>
      <PaymentVerificationInbox initialBookingId={bookingId} initialTab={tab} />
    </PageShell>
  );
}

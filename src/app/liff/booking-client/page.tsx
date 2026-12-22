import { redirect } from 'next/navigation';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { LiffThemeScope } from '@/components/line/liff-theme-scope';
import { LiffSection, LiffShell } from '@/components/line/liff-ui';
import { getRequestLang } from '@/lib/i18n/server-lang';
import { serverT } from '@/lib/i18n/server-text';

/** Old shared LIFF entry: redirects to the shop's LIFF page, or explains the link when no shop is named. */
export default async function LiffBookingClientEntry({
  searchParams,
}: {
  searchParams: Promise<{ shopKey?: string; shop_key?: string; shopId?: string; shop_id?: string; tab?: string; view?: string; booking_id?: string }>;
}) {
  const qs = await searchParams;
  const ref = qs.shopKey ?? qs.shop_key ?? qs.shopId ?? qs.shop_id;
  const tab = (qs.tab ?? qs.view ?? '').toLowerCase();

  // Payment Flex links carry `booking_id`; the LIFF page opens that queue's payment panel.
  const query = qs.booking_id ? `?booking_id=${encodeURIComponent(qs.booking_id)}` : '';

  if (ref) {
    if (tab === 'account' || tab === 'member') {
      redirect(`/liff/${encodeURIComponent(ref)}/member${query}`);
    }
    // Rich menu "สั่งอาหาร": straight to the order page.
    if (tab === 'order') {
      redirect(`/liff/${encodeURIComponent(ref)}/order`);
    }
    // E-menu link: the menu page.
    if (tab === 'menu') {
      redirect(`/liff/${encodeURIComponent(ref)}/menu`);
    }
    redirect(`/liff/${encodeURIComponent(ref)}${query}`);
  }

  const lang = await getRequestLang();

  return (
    <LiffThemeScope>
      <LiffShell title={serverT(lang, 'liff.entry_title')}>
        <Alert severity="error">{serverT(lang, 'liff.entry_missing_shop')}</Alert>
        <LiffSection title={serverT(lang, 'liff.entry_link_format')}>
          <Stack spacing={0.5}>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'ui-monospace, monospace' }}>
              /liff/booking-client?shop_key=SHOP-XXXXXX
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'ui-monospace, monospace' }}>
              /liff/booking-client?shop_id=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
            </Typography>
          </Stack>
        </LiffSection>
        <Button variant="outlined" fullWidth href="/">{serverT(lang, 'liff.entry_back_home')}</Button>
      </LiffShell>
    </LiffThemeScope>
  );
}

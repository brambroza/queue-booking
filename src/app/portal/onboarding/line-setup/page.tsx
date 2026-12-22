'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Stack,
  Typography,
} from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded';
import AutoAwesomeMosaicRoundedIcon from '@mui/icons-material/AutoAwesomeMosaicRounded';
import { useToast } from '@/components/ui/toast';
import { BoldText } from '@/components/line-settings/bold-text';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { RichMenuIconStudio } from '@/components/onboarding/rich-menu-icon-studio';

type LineSettings = {
  shop_key: string;
  liff_id: string;
  liff_id_login_shop: string;
  line_channel_access_token: string;
  line_channel_secret: string;
};

/** Accept a LIFF id or a `liff.line.me/<id>` URL and return the id. */
function normalizeLiffId(input?: string) {
  if (!input) return '';
  const raw = input.trim();
  const match = raw.match(/liff\.line\.me\/([^/?#]+)/);
  return match?.[1] ?? raw;
}

/** `/portal/onboarding/line-setup`: URLs to paste into LINE Developers and a readiness checklist. */
export default function LineSetupOnboardingPage() {
  const { push } = useToast();
  const { t } = useTranslation('portalSettings');
  /** Translator for the load effect (never a dependency). */
  const tRef = useRef(t);
  tRef.current = t;
  const [data, setData] = useState<LineSettings>({
    shop_key: '',
    liff_id: '',
    liff_id_login_shop: '',
    line_channel_access_token: '',
    line_channel_secret: '',
  });

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/line-settings', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) return push(json.error ?? tRef.current('guide.load_failed'), 'error');
      setData({
        shop_key: json.data?.shop_key ?? '',
        liff_id: json.data?.liff_id ?? '',
        liff_id_login_shop: json.data?.liff_id_login_shop ?? '',
        line_channel_access_token: json.data?.line_channel_access_token ?? '',
        line_channel_secret: json.data?.line_channel_secret ?? '',
      });
    })();
  }, [push]);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';
  const webhookUrl = `${appUrl}/api/line/webhook/${data.shop_key || '{shopKey}'}`;
  const liffBookingEndpoint = `${appUrl}/liff/${data.shop_key || '{shopKey}'}`;
  const liffMemberEndpoint = `${appUrl}/liff/${data.shop_key || '{shopKey}'}/member`;
  const bookingLiffId = normalizeLiffId(data.liff_id);
  const memberLiffId = normalizeLiffId(data.liff_id_login_shop);
  const bookingLiffUrl = bookingLiffId ? `https://liff.line.me/${bookingLiffId}` : '';
  const memberLiffUrl = memberLiffId ? `https://liff.line.me/${memberLiffId}` : '';

  const checklist = useMemo(
    () => [
      { label: 'Webhook URL', ok: Boolean(data.line_channel_secret && data.shop_key) },
      { label: 'LIFF Booking', ok: Boolean(bookingLiffId) },
      { label: 'LIFF Member/Login', ok: Boolean(memberLiffId) },
      { label: 'Channel Access Token', ok: Boolean(data.line_channel_access_token) },
    ],
    [data, bookingLiffId, memberLiffId],
  );

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      push(t('ob.copied', undefined, { label }));
    } catch {
      push(t('ob.copy_failed', undefined, { label }), 'error');
    }
  }

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h5" fontWeight={800}>{t('ob.title')}</Typography>
        <Typography variant="body2" color="text.secondary">
          {t('ob.subtitle')}
        </Typography>
      </Box>

      <Alert severity="info">
        <BoldText text={t('ob.tip')} />
      </Alert>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={700}>{t('ob.checklist_title')}</Typography>
          <Stack direction="row" flexWrap="wrap" gap={1} mt={1}>
            {checklist.map((x) => (
              <Chip key={x.label} color={x.ok ? 'success' : 'default'} label={`${x.label} • ${x.ok ? t('ob.check_ok') : t('ob.check_pending')}`} />
            ))}
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={700}>{t('ob.step1_title')}</Typography>
          <Typography variant="body2" color="text.secondary" mb={1.5}>
            {t('ob.step1')}
          </Typography>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
            <Box sx={{ flex: 1, p: 1.2, borderRadius: 1, bgcolor: 'grey.100', fontFamily: 'monospace', fontSize: 13 }}>
              {webhookUrl}
            </Box>
            <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={() => void copy(webhookUrl, 'Webhook URL')}>
              {t('ob.copy')}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={700}>{t('ob.step2_title')}</Typography>
          <Typography variant="body2" color="text.secondary" mb={1.5}>
            {t('ob.step2')}
          </Typography>
          <Stack spacing={1}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <Box sx={{ flex: 1, p: 1.2, borderRadius: 1, bgcolor: 'grey.100', fontFamily: 'monospace', fontSize: 13 }}>
                Endpoint: {liffBookingEndpoint}
              </Box>
              <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={() => void copy(liffBookingEndpoint, 'LIFF Booking Endpoint')}>
                {t('ob.copy')}
              </Button>
            </Stack>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <Box sx={{ flex: 1, p: 1.2, borderRadius: 1, bgcolor: 'grey.100', fontFamily: 'monospace', fontSize: 13 }}>
                LIFF URL: {bookingLiffUrl || t('ob.not_set', undefined, { field: 'liff_id' })}
              </Box>
              {bookingLiffUrl ? (
                <Button component={Link} href={bookingLiffUrl} target="_blank" variant="outlined" startIcon={<OpenInNewRoundedIcon />}>
                  {t('ob.open')}
                </Button>
              ) : null}
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="subtitle1" fontWeight={700}>{t('ob.step3_title')}</Typography>
          <Typography variant="body2" color="text.secondary" mb={1.5}>
            {t('ob.step3')}
          </Typography>
          <Stack spacing={1}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <Box sx={{ flex: 1, p: 1.2, borderRadius: 1, bgcolor: 'grey.100', fontFamily: 'monospace', fontSize: 13 }}>
                Endpoint: {liffMemberEndpoint}
              </Box>
              <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={() => void copy(liffMemberEndpoint, 'LIFF Member Endpoint')}>
                {t('ob.copy')}
              </Button>
            </Stack>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={1}>
              <Box sx={{ flex: 1, p: 1.2, borderRadius: 1, bgcolor: 'grey.100', fontFamily: 'monospace', fontSize: 13 }}>
                LIFF URL: {memberLiffUrl || t('ob.not_set', undefined, { field: 'liff_id_login_shop' })}
              </Box>
              {memberLiffUrl ? (
                <Button component={Link} href={memberLiffUrl} target="_blank" variant="outlined" startIcon={<OpenInNewRoundedIcon />}>
                  {t('ob.open')}
                </Button>
              ) : null}
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} justifyContent="space-between" alignItems={{ md: 'center' }}>
            <Box>
              <Typography variant="subtitle1" fontWeight={700}>{t('ob.step4_title')}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t('ob.step4')}
              </Typography>
            </Box>
            <Button component={Link} href="/portal/rich-menu" variant="contained" startIcon={<AutoAwesomeMosaicRoundedIcon />} sx={{ whiteSpace: 'nowrap' }}>
              {t('ob.open_builder')}
            </Button>
          </Stack>
        </CardContent>
      </Card>

      <RichMenuIconStudio />

      <Divider />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <Button component={Link} href="/portal/line-settings" variant="contained">{t('go_line_settings')}</Button>
        <Button component={Link} href="/portal/rich-menu" variant="outlined">{t('page.rich_menu_title')}</Button>
        <Button component={Link} href="/portal/rich-menu-guide" variant="outlined">{t('ob.go_guide')}</Button>
      </Stack>
    </Stack>
  );
}


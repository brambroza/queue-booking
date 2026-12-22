'use client';

import Link from 'next/link';
import { Alert, AlertTitle, Button, Stack } from '@mui/material';
import { useTranslation } from '@/lib/i18n/useTranslation';

/** Warning strip on every portal page while the shop is in demo mode. */
export function DemoModeBanner({ show = false }: { show?: boolean }) {
  const { t } = useTranslation('portalAdmin');
  if (!show) return null;

  return (
    <Alert
      severity="warning"
      sx={{
        mb: 2,
        border: '1px solid',
        borderColor: '#f0d7a1',
        bgcolor: '#fff8e8',
      }}
      action={
        <Stack direction="row" spacing={1} sx={{ mr: 1 }}>
          <Button component={Link} href="/portal/line-settings" size="small" variant="contained" color="warning">
            {t('demo.banner_connect')}
          </Button>
          <Button component={Link} href="/portal/demo-sandbox" size="small" variant="outlined" color="warning">
            {t('demo.banner_sandbox')}
          </Button>
        </Stack>
      }
    >
      <AlertTitle sx={{ mb: 0.4 }}>{t('demo.banner_title')}</AlertTitle>
      {t('demo.banner_body')}
    </Alert>
  );
}


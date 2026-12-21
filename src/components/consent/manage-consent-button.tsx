'use client';

import { Button } from '@mui/material';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { CONSENT_KEY } from '@/lib/consent/cookie-consent';

/** ปุ่มจัดการความยินยอมคุกกี้ — ล้างค่าเดิมแล้วรีโหลดเพื่อให้ banner แสดงใหม่ */
export function ManageConsentButton() {
  const { t } = useTranslation('portalShell');
  function reopen() {
    try {
      window.localStorage.removeItem(CONSENT_KEY);
    } catch {
      /* ignore */
    }
    window.location.reload();
  }

  return (
    <Button onClick={reopen} variant="outlined" startIcon={<TuneRoundedIcon />}>
      {t('cookie_manage')}
    </Button>
  );
}

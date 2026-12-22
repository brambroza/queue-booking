'use client';

import { IconButton, Tooltip } from '@mui/material';
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded';
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useColorMode } from '@/components/theme/mui-provider';

/** ปุ่มสลับ light/dark สำหรับ topbar (portal) หรือ navbar (public) */
export function ColorModeToggle({ size = 'medium' }: { size?: 'small' | 'medium' }) {
  const { mode, toggleMode } = useColorMode();
  const isDark = mode === 'dark';
  const { t } = useTranslation('portalShell');

  return (
    <Tooltip title={isDark ? t('light_mode') : t('dark_mode')}>
      <IconButton onClick={toggleMode} size={size} aria-label={t('toggle_color_mode')} color="inherit">
        {isDark ? <LightModeRoundedIcon fontSize="small" /> : <DarkModeRoundedIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
}

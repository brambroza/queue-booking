'use client';

import { useTranslation } from '@/lib/i18n/useTranslation';
import { Box } from '@mui/material';
import LocalFireDepartmentRoundedIcon from '@mui/icons-material/LocalFireDepartmentRounded';
import ThumbUpAltRoundedIcon from '@mui/icons-material/ThumbUpAltRounded';

type Props = {
  /** Shop marked the item "แนะนำ". */
  recommended?: boolean | null;
  /** Shop marked the item "ขายดี". */
  bestseller?: boolean | null;
  /** `inline` sits after a dish name in running text; `stack` floats over a photo. */
  layout?: 'inline' | 'stack';
};

const pill = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 0.25,
  px: 0.75,
  height: 20,
  borderRadius: '10px',
  fontSize: '0.7rem',
  fontWeight: 700,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  color: '#fff',
} as const;

/**
 * "ขายดี" and "แนะนำ" badges of a menu item, as the shop set them in the
 * portal. Renders nothing when the item has neither, so a menu without badges
 * is drawn exactly as before.
 */
export function FnbMenuBadges({ recommended, bestseller, layout = 'inline' }: Props) {
  const { t } = useTranslation('liffFnb');
  if (!recommended && !bestseller) return null;
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        gap: 0.5,
        flexWrap: 'wrap',
        ...(layout === 'inline' ? { ml: 0.75, verticalAlign: 'middle' } : {}),
      }}
    >
      {bestseller ? (
        <Box component="span" sx={{ ...pill, bgcolor: 'error.main', boxShadow: layout === 'stack' ? 1 : 0 }}>
          <LocalFireDepartmentRoundedIcon sx={{ fontSize: 13 }} />
          {t('badge_bestseller')}
        </Box>
      ) : null}
      {recommended ? (
        <Box component="span" sx={{ ...pill, bgcolor: 'primary.main', boxShadow: layout === 'stack' ? 1 : 0 }}>
          <ThumbUpAltRoundedIcon sx={{ fontSize: 12 }} />
          {t('badge_recommended')}
        </Box>
      ) : null}
    </Box>
  );
}

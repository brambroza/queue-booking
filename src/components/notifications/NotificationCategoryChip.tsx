'use client';

import { Chip } from '@mui/material';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { NotificationCategory } from '@/types/notification';

/** Outlined chip naming the notification category in the display language. */
export function NotificationCategoryChip({ category }: { category: NotificationCategory }) {
  const { t: tb } = useTranslation('portalBookings');
  return <Chip size="small" variant="outlined" label={tb(`nt_cat_${category}`, category)} sx={{ textTransform: 'capitalize' }} />;
}

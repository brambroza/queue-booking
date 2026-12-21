'use client';

import { Chip } from '@mui/material';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { NotificationPriority } from '@/types/notification';

/** Coloured chip for the notification priority in the display language. */
export function NotificationPriorityBadge({ priority }: { priority: NotificationPriority }) {
  const { t: tb } = useTranslation('portalBookings');
  const map = {
    low: { color: 'default' as const, label: tb('nt_pri_low') },
    medium: { color: 'info' as const, label: tb('nt_pri_medium') },
    high: { color: 'warning' as const, label: tb('nt_pri_high') },
    critical: { color: 'error' as const, label: tb('nt_pri_critical') },
  };
  const cfg = map[priority] ?? map.medium;
  return <Chip size="small" color={cfg.color} label={cfg.label} />;
}

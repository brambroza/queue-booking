'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Box, Button, Stack, Typography } from '@mui/material';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import CancelIcon from '@mui/icons-material/Cancel';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import StarIcon from '@mui/icons-material/Star';
import PaymentsIcon from '@mui/icons-material/Payments';
import InfoIcon from '@mui/icons-material/Info';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { NotificationItem as TNotificationItem } from '@/types/notification';
import { NotificationPriorityBadge } from '@/components/notifications/NotificationPriorityBadge';
import { NotificationCategoryChip } from '@/components/notifications/NotificationCategoryChip';

function pickIcon(type: string) {
  if (type.includes('booking') || type.includes('queue')) return <EventAvailableIcon fontSize="small" />;
  if (type.includes('cancel') || type.includes('no_show')) return <CancelIcon fontSize="small" />;
  if (type.includes('warning') || type.includes('conflict')) return <WarningAmberIcon fontSize="small" />;
  if (type.includes('vip')) return <StarIcon fontSize="small" />;
  if (type.includes('payment') || type.includes('quota')) return <PaymentsIcon fontSize="small" />;
  return <InfoIcon fontSize="small" />;
}

/** Short "5m ago" style age of a notification, in the screen language. */
function relativeTime(iso: string, now: number, tb: (key: string, fallback?: string, params?: Record<string, string | number>) => string) {
  const d = new Date(iso).getTime();
  const sec = Math.max(0, Math.floor((now - d) / 1000));
  if (sec < 60) return tb('nt_ago_s', undefined, { n: sec });
  const min = Math.floor(sec / 60);
  if (min < 60) return tb('nt_ago_m', undefined, { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return tb('nt_ago_h', undefined, { n: h });
  const day = Math.floor(h / 24);
  return tb('nt_ago_d', undefined, { n: day });
}

export function NotificationItem({
  item,
  onMarkRead,
  onArchive,
}: {
  item: TNotificationItem;
  onMarkRead?: (id: string) => void;
  onArchive?: (id: string) => void;
}) {
  const { t: tb } = useTranslation('portalBookings');
  // The clock lives in state (set after mount, so server and first paint agree);
  // the text is built during render so it follows a language switch.
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [item.created_at]);
  const timeLabel = now === null ? '' : relativeTime(item.created_at, now, tb);

  return (
    <Box
      sx={{
        p: 1.2,
        borderRadius: 2,
        border: '1px solid',
        borderColor: item.is_read ? 'divider' : 'primary.light',
        bgcolor: item.is_read ? 'background.paper' : 'rgba(115,192,136,0.08)',
      }}
    >
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Box sx={{ mt: 0.2, color: 'text.secondary' }}>{pickIcon(item.type)}</Box>
        <Box sx={{ flex: 1 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
            <Typography fontWeight={700} sx={{ lineHeight: 1.2 }}>{item.title}</Typography>
            <Typography variant="caption" color="text.secondary">{timeLabel}</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.4 }}>{item.message || item.body || ''}</Typography>
          <Stack direction="row" spacing={0.8} sx={{ mt: 0.8, flexWrap: 'wrap' }}>
            <NotificationPriorityBadge priority={item.priority} />
            <NotificationCategoryChip category={item.category} />
          </Stack>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            {!item.is_read ? (
              <Button size="small" variant="text" onClick={() => onMarkRead?.(item.id)}>{tb('nt_mark_read')}</Button>
            ) : null}
            {!item.is_archived ? (
              <Button size="small" variant="text" color="inherit" onClick={() => onArchive?.(item.id)}>{tb('nt_archive')}</Button>
            ) : null}
            {item.action_url ? (
              <Button size="small" component={Link} href={item.action_url}>{tb('nt_open')}</Button>
            ) : null}
          </Stack>
        </Box>
      </Stack>
    </Box>
  );
}

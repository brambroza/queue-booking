'use client';

import { Chip } from '@mui/material';
import { useTranslation } from '@/lib/i18n/useTranslation';

const colorMap: Record<string, 'primary' | 'warning' | 'info' | 'secondary' | 'error' | 'default'> = {
  fixed_slot: 'primary',
  flexible_duration: 'warning',
  capacity_based: 'info',
  walk_in: 'secondary',
  request_approval: 'error',
};

/** Booking modes that have a text in the `portalShell` dictionary; anything else shows its raw code. */
const KNOWN_MODES = new Set(['fixed_slot', 'flexible_duration', 'capacity_based', 'walk_in', 'request_approval']);

/** Chip naming how a service is booked (`services.booking_mode`). */
export function BookingModeChip({ mode }: { mode: string }) {
  const { t } = useTranslation('portalShell');
  return <Chip size="small" label={KNOWN_MODES.has(mode) ? t(`mode_${mode}`) : mode} color={colorMap[mode] ?? 'default'} variant="outlined" />;
}

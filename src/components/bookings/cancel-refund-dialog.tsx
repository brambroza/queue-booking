'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
import { formatNumber } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { TranslateParams } from '@/lib/i18n/provider';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';

type Preview = {
  choice: boolean;
  kind: 'credit' | 'credit_pending' | 'package_refund' | null;
  credit_amount: number;
  minutes: number;
};

/** Staff decision before a cancel: go ahead or not, and whether the customer gets the value back. */
export type CancelRefundChoice = { proceed: boolean; refund?: boolean; summary?: string };

type Pending = { queue: string; preview: Preview; resolve: (choice: CancelRefundChoice) => void };

/** Translator of the `portalBookings` namespace. */
type Translate = (key: string, fallback?: string, params?: TranslateParams) => string;

/**
 * What the customer gets back, in words.
 * @param preview Server answer of `/api/bookings/cancel-preview`.
 * @param tb Translator of the `portalBookings` namespace.
 */
function gainText(preview: Preview, tb: Translate): string {
  const amount = formatNumber(preview.credit_amount, 2);
  if (preview.kind === 'package_refund') return tb('cr_gain_minutes', undefined, { minutes: preview.minutes });
  if (preview.kind === 'credit_pending') return tb('cr_gain_credit_pending', undefined, { amount });
  return tb('cr_gain_credit', undefined, { amount });
}

/**
 * Asks staff, before cancelling a paid / package queue in a shop with the
 * cancellation policy on, whether the customer gets credit / minutes back.
 * Staff cancels are not bound by the customer deadline — the shop decides.
 *
 * `ask` resolves `{ proceed: true }` with no dialog when the server says there
 * is nothing to choose (no policy, unpaid queue) or the preview cannot be read;
 * the cancel then behaves as it always did.
 *
 * @returns `ask(bookingId, queueLabel)` and the `dialog` node to render once.
 */
export function useCancelRefundChoice(): { ask: (bookingId: string, queue: string) => Promise<CancelRefundChoice>; dialog: ReactNode } {
  const { t: tb } = useTranslation('portalBookings');
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef<Pending | null>(null);

  const ask = useCallback(async (bookingId: string, queue: string): Promise<CancelRefundChoice> => {
    let preview: Preview | null = null;
    try {
      const res = await fetch(`/api/bookings/cancel-preview?id=${encodeURIComponent(bookingId)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok) preview = (json.data ?? null) as Preview | null;
    } catch {
      preview = null;
    }
    if (!preview?.choice) return { proceed: true };
    return new Promise<CancelRefundChoice>((resolve) => {
      const next = { queue, preview: preview as Preview, resolve };
      pendingRef.current = next;
      setPending(next);
    });
  }, []);

  /** Close the dialog with the staff member's answer. */
  const settle = (choice: CancelRefundChoice) => {
    pendingRef.current?.resolve(choice);
    pendingRef.current = null;
    setPending(null);
  };

  const gain = pending ? gainText(pending.preview, tb) : '';
  const dialog = (
    <Dialog open={Boolean(pending)} onClose={() => settle({ proceed: false })} fullWidth maxWidth="xs">
      <DialogTitle>{tb('cr_title', undefined, { queue: pending?.queue ?? '' })}</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Typography variant="body2">
            {tb(pending?.preview.kind === 'package_refund' ? 'cr_body_package' : 'cr_body_paid')}
          </Typography>
          <Alert severity="info" icon={false}>{tb('cr_if_return', undefined, { gain })}</Alert>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1, px: 3, pb: 2 }}>
        <Button onClick={() => settle({ proceed: false })}>{tb('cr_keep')}</Button>
        <Button color="error" variant="outlined" onClick={() => settle({ proceed: true, refund: false, summary: tb('cr_summary_none') })}>
          {tb('cr_cancel_no_return')}
        </Button>
        <Button color="error" variant="contained" onClick={() => settle({ proceed: true, refund: true, summary: gain })}>
          {tb('cr_cancel_return')}
        </Button>
      </DialogActions>
    </Dialog>
  );

  return { ask, dialog };
}

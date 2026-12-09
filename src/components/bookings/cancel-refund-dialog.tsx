'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';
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

/** What the customer gets back, in words. */
function gainText(preview: Preview): string {
  const amount = preview.credit_amount.toLocaleString('th-TH', { maximumFractionDigits: 2 });
  if (preview.kind === 'package_refund') return `คืน ${preview.minutes} นาทีเข้าแพ็กเกจของลูกค้า`;
  if (preview.kind === 'credit_pending') return `เครดิต ${amount} บาท (เข้าเมื่ออนุมัติสลิป)`;
  return `เครดิต ${amount} บาท ใช้จองครั้งถัดไป`;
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

  const gain = pending ? gainText(pending.preview) : '';
  const dialog = (
    <Dialog open={Boolean(pending)} onClose={() => settle({ proceed: false })} fullWidth maxWidth="xs">
      <DialogTitle>ยกเลิกคิว {pending?.queue} — คืนให้ลูกค้าไหม?</DialogTitle>
      <DialogContent>
        <Stack spacing={1.5}>
          <Typography variant="body2">
            คิวนี้ลูกค้า{pending?.preview.kind === 'package_refund' ? 'ใช้แพ็กเกจ' : 'จ่ายเงินแล้ว'} ร้านเลือกได้ว่าจะคืนหรือไม่ ไม่ขึ้นกับเวลาที่ยกเลิก
          </Typography>
          <Alert severity="info" icon={false}>ถ้าคืน: {gain}</Alert>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1, px: 3, pb: 2 }}>
        <Button onClick={() => settle({ proceed: false })}>ไม่ยกเลิกคิว</Button>
        <Button color="error" variant="outlined" onClick={() => settle({ proceed: true, refund: false, summary: 'ไม่คืนเครดิต/นาที' })}>
          ยกเลิก ไม่คืน
        </Button>
        <Button color="error" variant="contained" onClick={() => settle({ proceed: true, refund: true, summary: gain })}>
          ยกเลิกและคืน
        </Button>
      </DialogActions>
    </Dialog>
  );

  return { ask, dialog };
}

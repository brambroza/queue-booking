'use client';

import { useRef, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import AttachFileRoundedIcon from '@mui/icons-material/AttachFileRounded';
import ClearRoundedIcon from '@mui/icons-material/ClearRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useToast } from '@/components/ui/toast';
import {
  COUNTER_PAYMENT_METHODS,
  counterPaymentLabel,
  parseCounterAmount,
  type CounterPaymentMethod,
} from '@/lib/payments/counter-payment';
import type { BookingRow } from './booking-types';

/** Largest slip photo the server accepts (mirrors `SLIP_MAX_BYTES`). */
const SLIP_MAX_BYTES = 5 * 1024 * 1024;
const SLIP_ACCEPT = 'image/jpeg,image/png,image/webp';

/** What staff fill in when they record money received at the counter. */
export type CounterPaymentDraft = {
  method: CounterPaymentMethod;
  /** Raw text of the amount field. */
  amount: string;
  /** Optional transfer slip (only kept for `counter_transfer`). */
  slip: File | null;
};

/** A counter payment ready to send: parsed amount, slip only for a transfer. */
export type CounterPaymentInput = { method: CounterPaymentMethod; amount: number; slip: File | null };

export const EMPTY_COUNTER_DRAFT: CounterPaymentDraft = { method: 'cash', amount: '', slip: null };

/**
 * Turn the form state into a payload, or null when the amount is not valid.
 *
 * @param draft - Form state.
 */
export function toCounterPaymentInput(draft: CounterPaymentDraft): CounterPaymentInput | null {
  const amount = parseCounterAmount(draft.amount);
  if (amount === null) return null;
  return { method: draft.method, amount, slip: draft.method === 'counter_transfer' ? draft.slip : null };
}

/**
 * Upload the transfer slip of a counter payment already recorded.
 *
 * @param bookingId - Booking the money belongs to.
 * @param file - Slip photo.
 * @returns true when stored.
 */
export async function uploadCounterSlip(bookingId: string, file: File): Promise<boolean> {
  try {
    const form = new FormData();
    form.append('booking_id', bookingId);
    form.append('file', file);
    const res = await fetch('/api/bookings/counter-payment/slip', { method: 'POST', body: form });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Fields of a counter payment: how the money came in, the amount, and an
 * optional transfer slip. Used by the create-booking drawer and by the
 * "รับเงินแล้ว ส่งใบเสร็จ" dialog of an existing booking.
 *
 * @param value - Form state.
 * @param onChange - Called with the next state.
 * @param disabled - Blocks every control (while saving).
 * @param idPrefix - Prefix of the control ids (two instances never share a page section).
 */
export function CounterPaymentFields({
  value,
  onChange,
  disabled = false,
  idPrefix,
}: {
  value: CounterPaymentDraft;
  onChange: (next: CounterPaymentDraft) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const { t } = useTranslation('bookings');
  const { t: tb, lang } = useTranslation('portalBookings');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const amountInvalid = value.amount.trim() !== '' && parseCounterAmount(value.amount) === null;

  function pickFile(file: File | null) {
    if (!file) return;
    if (!SLIP_ACCEPT.split(',').includes(file.type)) {
      setFileError(tb('counter_slip_type', 'รองรับเฉพาะรูป JPEG, PNG หรือ WebP'));
      return;
    }
    if (file.size > SLIP_MAX_BYTES) {
      setFileError(tb('counter_slip_size', 'รูปสลิปต้องไม่เกิน 5 MB'));
      return;
    }
    setFileError(null);
    onChange({ ...value, slip: file });
  }

  return (
    <Stack spacing={1.5}>
      <Stack spacing={0.5}>
        <Typography variant="caption" color="text.secondary">{tb('counter_method', 'รับเงินทางไหน (พิมพ์ลงใบเสร็จ)')}</Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          color="primary"
          value={value.method}
          disabled={disabled}
          onChange={(_, method: CounterPaymentMethod | null) => { if (method) onChange({ ...value, method }); }}
          aria-label={tb('counter_method', 'รับเงินทางไหน (พิมพ์ลงใบเสร็จ)')}
        >
          {COUNTER_PAYMENT_METHODS.map((m) => (
            <ToggleButton key={m} value={m} sx={{ px: 2 }}>{counterPaymentLabel(m, lang)}</ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>

      <TextField
        id={`${idPrefix}-amount`}
        size="small"
        fullWidth
        required
        label={tb('counter_amount', 'ยอดที่รับ (บาท)')}
        value={value.amount}
        disabled={disabled}
        error={amountInvalid}
        helperText={amountInvalid ? tb('counter_amount_invalid', 'กรอกยอดเป็นตัวเลขมากกว่า 0 เช่น 250 หรือ 250.50') : undefined}
        onChange={(e) => onChange({ ...value, amount: e.target.value })}
        slotProps={{ htmlInput: { inputMode: 'decimal', autoComplete: 'off', style: { fontSize: 16 } } }}
      />

      {value.method === 'counter_transfer' ? (
        <Stack spacing={0.5}>
          <input
            ref={fileRef}
            id={`${idPrefix}-slip`}
            type="file"
            accept={SLIP_ACCEPT}
            hidden
            onChange={(e) => { pickFile(e.target.files?.[0] ?? null); e.target.value = ''; }}
          />
          {value.slip ? (
            <Stack direction="row" alignItems="center" spacing={0.5} sx={{ minWidth: 0 }}>
              <AttachFileRoundedIcon fontSize="small" color="action" />
              <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0 }}>{value.slip.name}</Typography>
              <IconButton size="small" disabled={disabled} aria-label={tb('counter_slip_remove', 'เอาสลิปออก')} onClick={() => onChange({ ...value, slip: null })}>
                <ClearRoundedIcon fontSize="small" />
              </IconButton>
            </Stack>
          ) : (
            <Button
              size="small"
              variant="outlined"
              color="inherit"
              startIcon={<AttachFileRoundedIcon />}
              disabled={disabled}
              onClick={() => fileRef.current?.click()}
              sx={{ alignSelf: 'flex-start' }}
            >
              {tb('counter_slip_attach', 'แนบสลิป (ไม่บังคับ)')}
            </Button>
          )}
          <Typography variant="caption" color={fileError ? 'error' : 'text.secondary'}>
            {fileError ?? tb('counter_slip_hint', 'เก็บไว้กับคิวเป็นหลักฐานของร้าน ไม่ส่งให้ลูกค้า')}
          </Typography>
        </Stack>
      ) : null}
    </Stack>
  );
}

/** Amount to suggest for an existing booking: its invoice, else its stored price. */
function suggestedAmount(b: BookingRow): string {
  const amount = Number(b.payment_amount ?? 0) > 0 ? Number(b.payment_amount) : Number(b.price_amount ?? 0);
  return amount > 0 ? String(amount) : '';
}

/**
 * Dialog "รับเงินแล้ว ส่งใบเสร็จ" for an existing booking: records the counter
 * payment, uploads the optional slip, then reports what the customer got.
 *
 * @param booking - Booking to take the money for; null = closed.
 * @param onClose - Close without saving.
 * @param onDone - Called after the payment is recorded (reload the list).
 */
export function CounterPaymentDialog({
  booking,
  onClose,
  onDone,
}: {
  booking: BookingRow | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('bookings');
  const { t: tb, lang } = useTranslation('portalBookings');
  const { push } = useToast();
  const [draft, setDraft] = useState<CounterPaymentDraft>(EMPTY_COUNTER_DRAFT);
  const [saving, setSaving] = useState(false);
  const [openFor, setOpenFor] = useState<string | null>(null);

  // Fresh form each time the dialog opens for another booking.
  if (booking && openFor !== booking.id) {
    setOpenFor(booking.id);
    setDraft({ ...EMPTY_COUNTER_DRAFT, amount: suggestedAmount(booking) });
  }
  if (!booking && openFor !== null) setOpenFor(null);

  const input = toCounterPaymentInput(draft);
  const hasLine = Boolean(booking?.line_user_id);

  async function submit() {
    if (!booking || !input || saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/bookings/counter-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ booking_id: booking.id, method: input.method, amount: input.amount }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: { has_line?: boolean; receipt_sent?: boolean }; error?: string };
      if (!res.ok) {
        push(json.error ?? tb('counter_failed', 'บันทึกรับเงินไม่สำเร็จ ลองใหม่อีกครั้ง'), 'error');
        return;
      }
      const slipOk = input.slip ? await uploadCounterSlip(booking.id, input.slip) : true;
      if (json.data?.receipt_sent) push(tb('counter_ok_receipt', 'บันทึกรับเงินแล้ว และส่งใบเสร็จทาง LINE แล้ว'));
      else if (json.data?.has_line) push(tb('counter_ok_receipt_failed', 'บันทึกรับเงินแล้ว แต่ส่งใบเสร็จทาง LINE ไม่สำเร็จ'), 'error');
      else push(tb('counter_ok_no_line', 'บันทึกรับเงินแล้ว (คิวนี้ไม่มี LINE จึงไม่มีใบเสร็จส่งให้ลูกค้า)'));
      if (!slipOk) push(tb('counter_slip_failed', 'แนบสลิปไม่สำเร็จ การรับเงินบันทึกแล้ว'), 'error');
      onDone();
    } catch {
      push(tb('network_error', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ลองใหม่อีกครั้ง'), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(booking)} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{tb('counter_title', 'รับเงินแล้ว ส่งใบเสร็จ')}{booking ? ` · ${t('queue_unit', 'คิว')} ${booking.queue_number}` : ''}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            {tb('counter_desc', 'คิวจะเป็น "ชำระแล้ว" ทันที ใบชำระหรือ QR ที่ส่งให้ลูกค้าไว้จะไม่ต้องจ่ายอีก')}
          </Typography>
          <CounterPaymentFields value={draft} onChange={setDraft} disabled={saving} idPrefix="counter-dialog" />
          <Alert severity={hasLine ? 'info' : 'warning'}>
            {hasLine
              ? tb('counter_line_yes', 'ลูกค้าจะได้ใบเสร็จรับเงินทาง LINE')
              : tb('counter_line_no', 'คิวนี้ไม่มี LINE ระบบบันทึกรับเงินอย่างเดียว ไม่มีใบเสร็จส่งให้ลูกค้า')}
          </Alert>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button color="inherit" onClick={onClose} disabled={saving}>{t('cancel', 'ยกเลิก')}</Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving || !input}>
          {saving ? tb('saving', 'กำลังบันทึก…') : hasLine ? tb('counter_confirm_receipt', 'รับเงินและส่งใบเสร็จ') : tb('counter_confirm', 'บันทึกรับเงิน')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

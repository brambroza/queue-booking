'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Divider, Drawer, IconButton, Stack, Typography } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import SwapHorizRoundedIcon from '@mui/icons-material/SwapHorizRounded';
import MoreTimeRoundedIcon from '@mui/icons-material/MoreTimeRounded';
import RestoreRoundedIcon from '@mui/icons-material/RestoreRounded';
import ReceiptLongRoundedIcon from '@mui/icons-material/ReceiptLongRounded';
import { counterPaymentBlock, isCounterPaymentMethod } from '@/lib/payments/counter-payment';
import { CounterPaymentDialog } from './counter-payment-fields';
import { receiptResendBlock } from '@/lib/payments/receipt-resend';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useToast } from '@/components/ui/toast';
import { isPaymentExpiredCancel } from '@/lib/booking/restore';
import { END_OF_DAY_MINUTES, effectiveEndMinutes, isExtendableStatus, minutesToTime } from '@/lib/booking/multi-slot';
import { StatusChip } from '@/components/shared/status-chip';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatNumber } from '@/lib/i18n/format';
import { formatDateDMY, formatDateTimeDMY, getTodayISOInBangkok } from '@/lib/utils/date-format';
import { AckChip, PaymentChip } from './bookings-table';
import { CANCELLABLE, MOVABLE, NEXT_STATUSES, RESTORABLE, nextStatusLabel, changeAckState, customerName, customerPhone, hhmm, paymentMethodLabel, type BookingRow } from './booking-types';

/**
 * One titled block of the drawer. `flexShrink: 0` matters: the drawer body is a
 * scrolling flex column, and a card (overflow hidden) would otherwise be
 * squeezed and clip its own buttons instead of letting the body scroll.
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card variant="outlined" sx={{ flexShrink: 0, borderRadius: 2.5 }}>
      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
        <Typography variant="overline" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4, letterSpacing: 0.4, fontWeight: 600, mb: 1.25 }}>
          {title}
        </Typography>
        {children}
      </CardContent>
    </Card>
  );
}

/** Label / value line of the booking summary. */
function InfoRow({ label, children, muted = false }: { label: string; children: React.ReactNode; muted?: boolean }) {
  return (
    <>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" color={muted ? 'text.disabled' : 'text.primary'} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{children}</Typography>
    </>
  );
}

/**
 * New end time `minutes` after the booking's current end, or null when it
 * would pass midnight. A stored end before the start (old UTC bug) counts as
 * start + one slot.
 *
 * @param start - Booking `start_time`.
 * @param end - Stored `end_time`.
 * @param slotMinutes - Service duration.
 * @param minutes - Minutes to add.
 */
function extendedEnd(start: string, end: string | null | undefined, slotMinutes: number, minutes: number): string | null {
  const e = effectiveEndMinutes(start, end, slotMinutes);
  if (e === null || e + minutes > END_OF_DAY_MINUTES) return null;
  return minutesToTime((e + minutes) % END_OF_DAY_MINUTES);
}

/**
 * Booking detail drawer: summary, payment, status transitions, extend and cancel.
 * Moving the slot / resource lives in the move dialog, opened via `onMove`.
 * "ต่อเวลา" is offered only for bookings held by a resource (court, room,
 * trainer) — the server checks that resource is free for the longer window.
 */
export function BookingEditDrawer({
  booking,
  resourceLabel,
  saving,
  onClose,
  onStatus,
  onRestore,
  onMove,
  slotMinutes,
  onExtend,
  onCounterPaid,
}: {
  booking: BookingRow | null;
  resourceLabel: string;
  saving: boolean;
  onClose: () => void;
  onStatus: (b: BookingRow, status: string) => void;
  /** "กู้คิวกลับ" a cancelled booking (owner / manager; the API enforces the role). */
  onRestore?: (b: BookingRow) => void;
  onMove: (b: BookingRow) => void;
  /** Length of one slot of the booking's service; adds a "+1 รอบ" button when not 30. */
  slotMinutes?: number | null;
  /** Extend to a new end time (`HH:MM:SS`). */
  onExtend?: (b: BookingRow, endTime: string) => void;
  /** Enables "รับเงินแล้ว ส่งใบเสร็จ"; called after the payment is recorded. */
  onCounterPaid?: () => void;
}) {
  const { t } = useTranslation('bookings');
  const { t: tb, lang } = useTranslation('portalBookings');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [counterTarget, setCounterTarget] = useState<BookingRow | null>(null);
  const confirm = useConfirm();
  const { push } = useToast();

  /** "ส่งใบเสร็จอีกครั้ง": same receipt to the customer's LINE; payment data is not touched. */
  async function resendReceipt(target: BookingRow) {
    const ok = await confirm({
      tone: 'primary',
      title: tb('receipt_resend_title', 'ส่งใบเสร็จให้ลูกค้าอีกครั้ง?'),
      description: tb('receipt_resend_desc', 'ลูกค้าจะได้ใบเสร็จรับเงินใบเดิมทาง LINE เลขที่และยอดเดิม ใช้โควต้าข้อความ LINE ของร้าน 1 ข้อความ'),
      context: {
        primary: `${t('queue_unit', 'คิว')} ${target.queue_number}`,
        secondary: `${formatNumber(Number(target.payment_amount ?? 0))} ${t('baht', 'บาท')}`,
      },
      confirmLabel: tb('receipt_resend_confirm', 'ส่งใบเสร็จ'),
      onConfirm: async () => {
        const res = await fetch('/api/bookings/receipt-resend', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ booking_id: target.id }),
        });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(json.error ?? tb('receipt_resend_failed', 'ส่งใบเสร็จไม่สำเร็จ ลองใหม่อีกครั้ง'));
      },
    });
    if (ok) push(tb('receipt_resend_ok', 'ส่งใบเสร็จทาง LINE อีกครั้งแล้ว'));
  }

  useEffect(() => { setConfirmCancel(false); setCounterTarget(null); }, [booking?.id]);

  const b = booking;
  const next = b ? NEXT_STATUSES[b.status] ?? [] : [];
  const ack = b ? changeAckState(b) : 'none';
  const extendSteps = Array.from(new Set([30, Number(slotMinutes) || 0].filter((m) => m >= 5))).sort((x, y) => x - y);
  const canExtend = Boolean(b && onExtend && b.resource_id && isExtendableStatus(b.status));
  const canRestore = Boolean(b && onRestore && RESTORABLE.has(b.status));
  const canCounterPay = Boolean(b && onCounterPaid && counterPaymentBlock(b) === null);
  const resendBlock = b ? receiptResendBlock(b) : 'not_paid';
  const restorePast = Boolean(b && b.booking_date < getTodayISOInBangkok());

  return (
    <>
    <Drawer anchor="right" open={Boolean(b)} onClose={saving ? undefined : onClose} PaperProps={{ sx: { width: { xs: '100%', sm: 480, lg: 520 } } }}>
      {b ? (
        <>
          <Stack direction="row" alignItems="flex-start" justifyContent="space-between" spacing={1} sx={{ px: 3, pt: 2.5, pb: 2 }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="h5" fontWeight={700} sx={{ lineHeight: 1.2 }}>{t('queue_unit', 'คิว')} {b.queue_number}</Typography>
              <Typography variant="body2" color="text.secondary" noWrap sx={{ mt: 0.25 }}>
                {customerName(b)}{customerPhone(b) ? ` · ${customerPhone(b)}` : ''}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 1.25 }}>
                <StatusChip status={b.status} />
                <PaymentChip status={b.payment_status} />
              </Stack>
            </Box>
            <IconButton onClick={onClose} aria-label={t('close', 'ปิด')} disabled={saving} sx={{ mt: -0.5, mr: -1 }}><CloseRoundedIcon /></IconButton>
          </Stack>
          <Divider />

          {/* Children must not shrink: the body scrolls instead (see Section). */}
          <Stack spacing={2} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 3, py: 2.5, '& > *': { flexShrink: 0 } }}>
            <Box sx={{ borderRadius: 2.5, bgcolor: 'action.hover', p: 2 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', columnGap: 2, rowGap: 0.75, alignItems: 'baseline' }}>
                <InfoRow label={tb('datetime', 'วันเวลา')}>
                  <b>{formatDateDMY(b.booking_date)}</b> · {hhmm(b.start_time)}{b.end_time ? ` – ${hhmm(b.end_time)}` : ''}
                </InfoRow>
                <InfoRow label={t('service', 'บริการ')}>{b.services?.service_name ?? '-'}</InfoRow>
                {b.branches?.branch_name ? <InfoRow label={t('branch', 'สาขา')}>{b.branches.branch_name}</InfoRow> : null}
                <InfoRow label={resourceLabel} muted={!b.resource_name}>{b.resource_name ?? t('unassigned', 'ยังไม่ระบุ')}</InfoRow>
                {b.note ? <InfoRow label={t('note_short', 'หมายเหตุ')}>{b.note}</InfoRow> : null}
              </Box>
              {ack !== 'none' ? (
                <Stack spacing={0.5} sx={{ mt: 1.5 }}>
                  <AckChip state={ack} />
                  <Typography variant="caption" color="text.secondary">
                    {t('ack_notified_at', 'แจ้งลูกค้าเมื่อ')} {formatDateTimeDMY(b.change_notified_at)}
                    {ack === 'acked' ? ` · ${t('ack_acked_at', 'รับทราบเมื่อ')} ${formatDateTimeDMY(b.change_acknowledged_at)}` : ''}
                  </Typography>
                </Stack>
              ) : null}
              {MOVABLE.has(b.status) ? (
                <Button size="small" variant="outlined" color="secondary" startIcon={<SwapHorizRoundedIcon />} sx={{ mt: 1.75, bgcolor: 'background.paper' }} disabled={saving} onClick={() => onMove(b)}>
                  {t('move_queue', 'โยกย้ายคิว')}
                </Button>
              ) : null}
            </Box>

            {b.payment_method || canCounterPay ? (
              <Section title={t('payment', 'การชำระเงิน')}>
                <Stack spacing={0.75}>
                  {b.payment_method ? (
                    <Stack direction="row" alignItems="baseline" justifyContent="space-between" spacing={2}>
                      <Typography variant="body2" sx={{ minWidth: 0 }}>{paymentMethodLabel(b.payment_method, lang)}</Typography>
                      <Typography variant="subtitle1" fontWeight={700} sx={{ whiteSpace: 'nowrap' }}>
                        {formatNumber(Number(b.payment_amount ?? 0))} {t('baht', 'บาท')}
                      </Typography>
                    </Stack>
                  ) : (
                    <Typography variant="body2" color="text.secondary">{tb('counter_unpaid', 'ยังไม่ได้บันทึกการชำระเงิน')}</Typography>
                  )}
                  {b.payment_reject_reason ? <Typography variant="caption" color="error.main">{t('reject_reason', 'เหตุผลที่ปฏิเสธ')}: {b.payment_reject_reason}</Typography> : null}
                  {canCounterPay ? (
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<ReceiptLongRoundedIcon />}
                      disabled={saving}
                      onClick={() => setCounterTarget(b)}
                      sx={{ alignSelf: 'flex-start', mt: 0.5 }}
                    >
                      {tb('counter_title', 'รับเงินแล้ว ส่งใบเสร็จ')}
                    </Button>
                  ) : null}
                  {resendBlock === null ? (
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<ReceiptLongRoundedIcon />}
                      disabled={saving}
                      onClick={() => void resendReceipt(b)}
                      sx={{ alignSelf: 'flex-start', mt: 0.5 }}
                    >
                      {tb('receipt_resend', 'ส่งใบเสร็จอีกครั้ง')}
                    </Button>
                  ) : resendBlock === 'no_line' ? (
                    <Typography variant="caption" color="text.secondary">
                      {tb('receipt_resend_no_line', 'คิวนี้ไม่ได้ผูก LINE ของลูกค้า จึงส่งใบเสร็จไม่ได้')}
                    </Typography>
                  ) : null}
                  {b.payment_method === 'bank_transfer' || isCounterPaymentMethod(b.payment_method) ? (
                    <Button size="small" variant="text" href={`/portal/payment-verification?booking_id=${b.id}${isCounterPaymentMethod(b.payment_method) ? '&tab=approved' : ''}`} sx={{ alignSelf: 'flex-start', mt: 0.5 }}>
                      {t('view_slip', 'ดูสลิป / ตรวจสอบ')}
                    </Button>
                  ) : null}
                </Stack>
              </Section>
            ) : null}

            {canExtend ? (
              <Section title={tb('extend_time', 'ต่อเวลา')}>
                <Stack spacing={1}>
                  <Typography variant="caption" color="text.secondary">
                    {tb('extend_hint', 'ระบบตรวจว่าว่างในช่วงที่ต่อก่อนบันทึก')} ({resourceLabel})
                  </Typography>
                  <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 1 }}>
                    {extendSteps.map((m) => {
                      const newEnd = extendedEnd(b.start_time, b.end_time, Number(slotMinutes) || 30, m);
                      return (
                        <Button
                          key={m}
                          variant="outlined"
                          startIcon={<MoreTimeRoundedIcon />}
                          disabled={saving || !newEnd}
                          onClick={() => newEnd && onExtend?.(b, newEnd)}
                          sx={{ whiteSpace: 'nowrap' }}
                        >
                          +{m === Number(slotMinutes) && m !== 30 ? `1 ${tb('round', 'รอบ')} (${m} ${tb('minutes', 'นาที')})` : `${m} ${tb('minutes', 'นาที')}`}
                          {newEnd ? ` → ${hhmm(newEnd)}` : ''}
                        </Button>
                      );
                    })}
                  </Box>
                </Stack>
              </Section>
            ) : null}

            {canRestore ? (
              <Section title={tb('restore_section', 'กู้คิวกลับ')}>
                <Stack spacing={1.5}>
                  {isPaymentExpiredCancel(b.note) ? (
                    <Alert severity={b.payment_status === 'paid' ? 'warning' : 'info'}>
                      {b.payment_status === 'paid'
                        ? tb('restore_hint_paid_late', 'ระบบยกเลิกคิวนี้เพราะเลยเวลาชำระ แต่ลูกค้าชำระเงินแล้ว — กู้คิวกลับ หรือคืนเงินลูกค้า')
                        : tb('restore_hint_expired', 'ระบบยกเลิกคิวนี้อัตโนมัติเพราะเลยเวลาชำระเงิน ถ้าลูกค้าโอนมาแล้ว / จ่ายหน้าร้าน กู้คิวกลับได้')}
                    </Alert>
                  ) : (
                    <Typography variant="caption" color="text.secondary">
                      {tb('restore_hint', 'เปลี่ยนคิวที่ยกเลิกแล้วกลับเป็น "ยืนยันแล้ว" ระบบตรวจว่ารอบ / ผู้ให้บริการยังว่างก่อนบันทึก')}
                    </Typography>
                  )}
                  <Button
                    fullWidth
                    variant="contained"
                    color="success"
                    startIcon={<RestoreRoundedIcon />}
                    disabled={saving || restorePast}
                    onClick={() => onRestore?.(b)}
                  >
                    {tb('restore_this', 'กู้คิวกลับ (ยืนยันคิว)')}
                  </Button>
                  {restorePast ? (
                    <Typography variant="caption" color="text.secondary">
                      {tb('restore_past', 'วันที่ของคิวนี้ผ่านไปแล้ว กู้กลับไม่ได้ กรุณาสร้างคิวใหม่')}
                    </Typography>
                  ) : null}
                </Stack>
              </Section>
            ) : null}

            {CANCELLABLE.has(b.status) ? (
              <Section title={t('cancel_booking', 'ยกเลิกการจอง')}>
                {!confirmCancel ? (
                  <Button fullWidth variant="outlined" color="error" disabled={saving} onClick={() => setConfirmCancel(true)}>
                    {t('cancel_this', 'ยกเลิกการจองนี้')}
                  </Button>
                ) : (
                  <Stack spacing={1.5}>
                    <Typography variant="body2" color="error.main" fontWeight={600}>{t('cancel_confirm_title', 'ยืนยันการยกเลิก?')}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t('cancel_confirm_desc', 'คิวนี้จะถูกยกเลิกและแจ้งเตือนไปยังระบบ')}
                    </Typography>
                    <Stack direction="row" spacing={1}>
                      <Button fullWidth variant="contained" color="error" disabled={saving} onClick={() => onStatus(b, 'cancelled')}>
                        {saving ? t('cancelling', 'กำลังยกเลิก…') : t('cancel_yes', 'ใช่ ยกเลิกการจอง')}
                      </Button>
                      <Button fullWidth variant="outlined" color="inherit" disabled={saving} onClick={() => setConfirmCancel(false)}>{t('cancel_no', 'ไม่ใช่')}</Button>
                    </Stack>
                  </Stack>
                )}
              </Section>
            ) : null}
          </Stack>

          {/* Next-status actions stay in reach while the body scrolls. */}
          {next.length > 0 ? (
            <>
              <Divider />
              <Box sx={{ px: 3, pt: 1.5, pb: 2, bgcolor: 'background.paper' }}>
                <Typography variant="overline" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4, letterSpacing: 0.4, fontWeight: 600, mb: 1 }}>
                  {t('change_status', 'เปลี่ยนสถานะ')}
                </Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 1 }}>
                  {next.map((o) => (
                    <Button key={o.status} variant={o.primary ? 'contained' : 'outlined'} color={o.primary ? 'primary' : 'inherit'} disabled={saving} onClick={() => onStatus(b, o.status)} sx={{ whiteSpace: 'nowrap' }}>
                      {nextStatusLabel(o, lang)}
                    </Button>
                  ))}
                </Box>
              </Box>
            </>
          ) : null}
        </>
      ) : null}
    </Drawer>
    <CounterPaymentDialog
      booking={counterTarget}
      onClose={() => setCounterTarget(null)}
      onDone={() => { setCounterTarget(null); onCounterPaid?.(); }}
    />
    </>
  );
}

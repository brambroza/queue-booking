'use client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Divider,
  Drawer,
  FormControlLabel,
  IconButton,
  MenuItem,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { NICKNAME_MAX } from '@/lib/booking/customer-label';
import { formatDateDMY, getTodayISOInBangkok } from '@/lib/utils/date-format';
import { formatNumber } from '@/lib/i18n/format';
import type { Branch, LineUser, Resource, Service } from './booking-types';
import { LineUserPicker } from './line-user-picker';
import { CounterPaymentFields, EMPTY_COUNTER_DRAFT, toCounterPaymentInput, type CounterPaymentDraft, type CounterPaymentInput } from './counter-payment-fields';
import { filterResourcesForService } from '@/lib/booking/resource-service-link';
import { resolveMaxBookingDate, resolveMinBookingDate } from '@/lib/booking/booking-window';
import { maxSlotCount, minSlotCount, slotUnitMinutes } from '@/lib/booking/multi-slot';
import { quoteOrder, quoteSummaryLabel, type ConsecutiveDiscount, type PriceRule } from '@/lib/pricing/quote';

export type CreateDraft = {
  branch_id: string;
  service_id: string;
  booking_date: string;
  start_time: string;
  party_size: string;
  resource_id: string;
  /** Consecutive slots; '' = 1. Only offered for flexible services with a resource. */
  slot_count: string;
  customer_name: string;
  customer_nickname: string;
  customer_phone: string;
  note: string;
};

export type CreateResult = { queueNo: string; branch: string; service: string; date: string; time: string };

/** "฿1,200" — thousands grouping, no decimals unless the price has them. */
function formatBaht(amount: number): string {
  return `฿${formatNumber(amount, 2)}`;
}

/**
 * Price of one slot as `/api/bookings` charges it: the resource's `unit_price`
 * when above 0, otherwise the service price.
 */
function slotPrice(service: Service | undefined, resource: Resource | undefined): number {
  const resourcePrice = Number(resource?.unit_price ?? 0);
  return resourcePrice > 0 ? resourcePrice : Number(service?.price ?? 0);
}

export const EMPTY_CREATE_DRAFT: CreateDraft = {
  branch_id: '', service_id: '', booking_date: '', start_time: '',
  party_size: '', resource_id: '', slot_count: '', customer_name: '', customer_nickname: '', customer_phone: '', note: '',
};

/**
 * Three-step walk-in booking drawer: customer, slot, result.
 * The parent owns submission so the list can refresh after success.
 */
export function BookingCreateDrawer({
  open,
  onClose,
  branches,
  services,
  resources,
  resourceLabel,
  creating,
  result,
  onSubmit,
  onReset,
  multiSlotEnabled = false,
}: {
  open: boolean;
  onClose: () => void;
  branches: Branch[];
  services: Service[];
  resources: Resource[];
  resourceLabel: string;
  creating: boolean;
  /** Set by the parent after a successful create; switches to the result step. */
  result: CreateResult | null;
  /** `counter` = staff already received the money: the queue is created paid and the receipt is sent. */
  onSubmit: (draft: CreateDraft, lineUser: LineUser | null, counter: CounterPaymentInput | null) => void;
  onReset: () => void;
  /** Shop switch `shops.multi_slot_enabled`; hides the slot count picker when off. */
  multiSlotEnabled?: boolean;
}) {
  const { t } = useTranslation('bookings');
  const { t: tb, lang } = useTranslation('portalBookings');
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<CreateDraft>(EMPTY_CREATE_DRAFT);
  const [lineUser, setLineUser] = useState<LineUser | null>(null);
  const [counterOn, setCounterOn] = useState(false);
  const [counter, setCounter] = useState<CounterPaymentDraft>(EMPTY_COUNTER_DRAFT);
  /** Until staff type an amount, the field follows the quoted total. */
  const [counterAmountTouched, setCounterAmountTouched] = useState(false);

  const activeStep = result ? 2 : step;
  const set = (key: keyof CreateDraft) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setDraft((p) => ({
      ...p,
      [key]: e.target.value,
      // A different service or resource has its own slot limit — start again from one.
      ...(key === 'service_id' || key === 'resource_id' ? { slot_count: '' } : {}),
    }));

  const step1Ok = Boolean(draft.branch_id && draft.service_id && draft.customer_name.trim() && draft.customer_phone.trim());
  const step2Ok = Boolean(draft.booking_date && draft.start_time);

  function resetAll() {
    setStep(0);
    setDraft(EMPTY_CREATE_DRAFT);
    setLineUser(null);
    setCounterOn(false);
    setCounter(EMPTY_COUNTER_DRAFT);
    setCounterAmountTouched(false);
    onReset();
  }

  function handleClose() {
    if (creating) return;
    onClose();
    // Reset after the slide-out so the form does not flash empty while closing.
    setTimeout(resetAll, 200);
  }

  // Staff follow the branch's advance-booking window too; the server refuses
  // a later day, this only stops the picker from offering it.
  const today = getTodayISOInBangkok();
  const selectedBranchWindow = branches.find((b) => b.id === draft.branch_id);
  const maxDate = resolveMaxBookingDate(today, selectedBranchWindow) ?? undefined;
  const minDate = resolveMinBookingDate(today, selectedBranchWindow) ?? undefined;
  const dateHelper =
    minDate && maxDate
      ? `${tb('book_between', 'เปิดจองวันที่')} ${formatDateDMY(minDate)} – ${formatDateDMY(maxDate)}`
      : minDate
        ? `${tb('book_from', 'เปิดจองตั้งแต่วันที่')} ${formatDateDMY(minDate)}`
        : maxDate
          ? `${tb('book_until', 'จองล่วงหน้าได้ถึง')} ${formatDateDMY(maxDate)}`
          : undefined;

  // Resources linked to specific services only show up for those services.
  const resourceOptions = filterResourcesForService(
    resources.filter((r) => !r.branch_id || r.branch_id === draft.branch_id),
    draft.service_id,
  );

  // Several consecutive slots only for a flexible service held by a resource.
  const selectedService = services.find((s) => s.id === draft.service_id);
  const slotChoices = multiSlotEnabled && selectedService && draft.resource_id
    ? Array.from({ length: maxSlotCount(selectedService) }, (_, i) => i + 1)
        .filter((n) => n === 1 || n >= minSlotCount(selectedService))
    : [1];

  const selectedResource = resourceOptions.find((r) => r.id === draft.resource_id);

  // A branch or service change can hide the picked resource; drop it so the
  // request never carries an id the staff can no longer see.
  useEffect(() => {
    if (draft.resource_id && !selectedResource) setDraft((p) => ({ ...p, resource_id: '', slot_count: '' }));
  }, [draft.resource_id, selectedResource]);
  const slotCount = Math.max(1, Number(draft.slot_count) || 1);
  /** Time-range prices of the chosen service (Professional+); null = plain price. */
  const [servicePricing, setServicePricing] = useState<{ rules: PriceRule[]; discount: ConsecutiveDiscount | null } | null>(null);
  useEffect(() => {
    setServicePricing(null);
    if (!draft.service_id) return;
    let cancelled = false;
    fetch(`/api/services/${draft.service_id}/price-rules`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const data = json?.data as { plan_allowed?: boolean; shop_enabled?: boolean; rules?: PriceRule[]; discount?: ConsecutiveDiscount | null } | undefined;
        if (!cancelled && data?.plan_allowed && data.shop_enabled !== false) setServicePricing({ rules: data.rules ?? [], discount: data.discount ?? null });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [draft.service_id]);
  // Same engine as /api/bookings; the server re-prices on save.
  const priceQuote = quoteOrder(
    {
      servicePrice: Number(selectedService?.price ?? 0),
      rules: servicePricing?.rules ?? [],
      discount: servicePricing?.discount ?? null,
      enabled: Boolean(servicePricing && draft.start_time),
    },
    [
      {
        date: draft.booking_date || getTodayISOInBangkok(),
        startTime: draft.start_time || '00:00',
        slotCount,
        unitMinutes: selectedService ? slotUnitMinutes(selectedService) : 60,
        branchId: draft.branch_id || null,
        resourceId: draft.resource_id || null,
        resourceUnitPrice: Number(selectedResource?.unit_price ?? 0),
      },
    ],
  );
  const totalPrice = priceQuote.ruled ? priceQuote.total : slotPrice(selectedService, selectedResource) * slotCount;
  const priceSummary = quoteSummaryLabel(priceQuote);

  // Counter payment ("รับเงินแล้ว"): offered only when there is something to pay.
  const counterShown = totalPrice > 0;
  const counterDraft: CounterPaymentDraft = counterAmountTouched ? counter : { ...counter, amount: String(totalPrice) };
  const counterInput = counterOn && counterShown ? toCounterPaymentInput(counterDraft) : null;
  const counterInvalid = counterOn && counterShown && !counterInput;

  return (
    <Drawer anchor="right" open={open} onClose={handleClose} PaperProps={{ sx: { width: { xs: '100%', sm: 520 } } }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 3, py: 2 }}>
        <Typography variant="h6" fontWeight={700}>{t('add_queue', 'เพิ่มคิวใหม่')}</Typography>
        <IconButton onClick={handleClose} aria-label={t('close', 'ปิด')} disabled={creating}><CloseRoundedIcon /></IconButton>
      </Stack>
      <Divider />

      <Box sx={{ px: 3, pt: 2 }}>
        <Stepper activeStep={activeStep} alternativeLabel>
          <Step><StepLabel>{t('step_customer', 'ลูกค้า')}</StepLabel></Step>
          <Step><StepLabel>{t('step_slot', 'วันเวลา')}</StepLabel></Step>
          <Step><StepLabel>{t('step_done', 'เสร็จสิ้น')}</StepLabel></Step>
        </Stepper>
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto', px: 3, py: 3 }}>
        {activeStep === 0 ? (
          <Stack spacing={2}>
            <LineUserPicker
              label={t('line_user', 'LINE User (ไม่บังคับ — ส่งยืนยันอัตโนมัติ)')}
              value={lineUser}
              disabled={creating}
              onChange={(u) => {
                setLineUser(u);
                if (!u) return;
                // Prefill untouched fields from the LINE profile / customer record; never overwrite what staff typed.
                setDraft((p) => ({
                  ...p,
                  customer_name: p.customer_name.trim() ? p.customer_name : (u.full_name?.trim() || u.display_name || ''),
                  customer_nickname: p.customer_nickname.trim() ? p.customer_nickname : (u.nickname ?? ''),
                  customer_phone: p.customer_phone.trim() ? p.customer_phone : (u.phone ?? ''),
                }));
              }}
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField id="create-branch" select required fullWidth size="small" label={t('branch', 'สาขา')} value={draft.branch_id} onChange={set('branch_id')}>
                {branches.map((b) => <MenuItem key={b.id} value={b.id}>{b.branch_name}</MenuItem>)}
              </TextField>
              <TextField id="create-service" select required fullWidth size="small" label={t('service', 'บริการ')} value={draft.service_id} onChange={set('service_id')}>
                {services.map((s) => (
                  <MenuItem key={s.id} value={s.id}>{s.service_name}{s.price ? ` — ${formatBaht(Number(s.price))}` : ''}</MenuItem>
                ))}
              </TextField>
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField id="create-name" required fullWidth size="small" label={t('customer_name', 'ชื่อลูกค้า')} value={draft.customer_name} onChange={set('customer_name')} />
              <TextField id="create-phone" required fullWidth size="small" label={t('customer_phone', 'เบอร์โทร')} value={draft.customer_phone} onChange={set('customer_phone')} placeholder="0812345678" slotProps={{ htmlInput: { inputMode: 'tel' } }} />
            </Stack>
            <TextField
              id="create-nickname"
              fullWidth
              size="small"
              label={t('customer_nickname', 'ชื่อเล่น (ไม่บังคับ)')}
              helperText={t('customer_nickname_hint', 'ใช้เรียกคิว แสดงบนจอคิว')}
              value={draft.customer_nickname}
              onChange={set('customer_nickname')}
              slotProps={{ htmlInput: { maxLength: NICKNAME_MAX } }}
            />
          </Stack>
        ) : null}

        {activeStep === 1 ? (
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField id="create-date" type="date" required fullWidth size="small" label={t('date', 'วันที่')} value={draft.booking_date} onChange={set('booking_date')} helperText={dateHelper} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: minDate ?? today, max: maxDate } }} />
              <TextField id="create-time" type="time" required fullWidth size="small" label={t('time_start', 'เวลาเริ่ม')} value={draft.start_time} onChange={set('start_time')} slotProps={{ inputLabel: { shrink: true } }} />
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField id="create-party" type="number" fullWidth size="small" label={t('party_size', 'จำนวนคน (ไม่บังคับ)')} value={draft.party_size} onChange={set('party_size')} slotProps={{ htmlInput: { min: 1, max: 200 } }} />
              {resourceOptions.length > 0 ? (
                <TextField id="create-resource" select fullWidth size="small" label={`${resourceLabel} (${t('optional', 'ไม่บังคับ')})`} value={draft.resource_id} onChange={set('resource_id')}>
                  <MenuItem value="">{`${t('filter_unassigned', 'ยังไม่ระบุ')}${resourceLabel}`}</MenuItem>
                  {resourceOptions.map((r) => {
                    const price = slotPrice(selectedService, r);
                    return (
                      <MenuItem key={r.id} value={r.id}>
                        {r.resource_code ? `${r.resource_code} · ` : ''}{r.resource_name} (cap {r.capacity})
                        {price > 0 ? ` — ${formatBaht(price)}` : ''}
                      </MenuItem>
                    );
                  })}
                </TextField>
              ) : null}
            </Stack>
            {slotChoices.length > 1 && selectedService ? (
              <TextField id="create-slot-count" select fullWidth size="small" label={tb('slot_count', 'จำนวนรอบต่อเนื่อง')} value={draft.slot_count || '1'} onChange={set('slot_count')}>
                {slotChoices.map((n) => (
                  <MenuItem key={n} value={String(n)}>
                    {n} {tb('round', 'รอบ')} ({n * slotUnitMinutes(selectedService)} {tb('minutes', 'นาที')})
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            {totalPrice > 0 ? (
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ borderRadius: 2, bgcolor: 'action.hover', px: 2, py: 1.25 }}>
                <Typography variant="body2" color="text.secondary">
                  {tb('price', 'ราคา')}
                  {priceSummary ? ` (${priceSummary})` : slotCount > 1 ? ` (${formatBaht(totalPrice / slotCount)} × ${slotCount} ${tb('round', 'รอบ')})` : ''}
                </Typography>
                <Typography variant="subtitle1" fontWeight={700}>{formatBaht(totalPrice)}</Typography>
              </Stack>
            ) : null}
            {counterShown ? (
              <Box sx={{ border: 1, borderColor: counterOn ? 'primary.main' : 'divider', borderRadius: 2, px: 2, py: 1 }}>
                <FormControlLabel
                  control={<Checkbox id="create-counter-paid" checked={counterOn} disabled={creating} onChange={(e) => setCounterOn(e.target.checked)} />}
                  label={
                    <Box>
                      <Typography variant="body2" fontWeight={600}>{tb('counter_toggle', 'รับเงินแล้ว ส่งใบเสร็จให้ลูกค้า')}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {tb('counter_toggle_hint', 'ลูกค้าจ่ายเงินสดหรือโอนให้ร้านแล้ว คิวเป็น "ชำระแล้ว" ทันที ไม่ส่ง QR ให้จ่ายอีก')}
                      </Typography>
                    </Box>
                  }
                  sx={{ alignItems: 'flex-start', m: 0, '& .MuiCheckbox-root': { mt: -0.5, ml: -1 } }}
                />
                {counterOn ? (
                  <Stack spacing={1.5} sx={{ pt: 1.5, pb: 1 }}>
                    <CounterPaymentFields
                      idPrefix="create-counter"
                      value={counterDraft}
                      disabled={creating}
                      onChange={(next) => {
                        if (next.amount !== counterDraft.amount) setCounterAmountTouched(true);
                        setCounter(next);
                      }}
                    />
                    <Alert severity={lineUser ? 'info' : 'warning'}>
                      {lineUser
                        ? tb('counter_line_yes_new', 'ลูกค้าจะได้การ์ดจองคิวและใบเสร็จรับเงินทาง LINE พร้อมกัน')
                        : tb('counter_line_no_new', 'ยังไม่ได้เลือก LINE User ระบบบันทึกรับเงินอย่างเดียว ไม่มีใบเสร็จส่งให้ลูกค้า')}
                    </Alert>
                  </Stack>
                ) : null}
              </Box>
            ) : null}
            <TextField id="create-note" fullWidth size="small" label={t('note', 'หมายเหตุ (ไม่บังคับ)')} value={draft.note} onChange={set('note')} multiline minRows={2} />
          </Stack>
        ) : null}

        {activeStep === 2 && result ? (
          <Stack spacing={2}>
            <Alert severity="success">{t('create_success', 'สร้างคิวสำเร็จ')}</Alert>
            <Box sx={{ borderRadius: 2, bgcolor: 'action.hover', p: 2.5, textAlign: 'center' }}>
              <Typography variant="caption" color="text.secondary">{t('queue_number', 'เลขคิว')}</Typography>
              <Typography variant="h3" fontWeight={800} sx={{ lineHeight: 1.1 }}>{result.queueNo}</Typography>
            </Box>
            <Stack spacing={0.5}>
              <Typography variant="body2"><b>{t('service', 'บริการ')}:</b> {result.service}</Typography>
              <Typography variant="body2"><b>{t('branch', 'สาขา')}:</b> {result.branch}</Typography>
              <Typography variant="body2"><b>{t('date', 'วันที่')}:</b> {formatDateDMY(result.date)} {result.time}</Typography>
            </Stack>
          </Stack>
        ) : null}
      </Box>

      <Divider />
      <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ px: 3, py: 2 }}>
        {activeStep === 0 ? (
          <>
            <Button color="inherit" onClick={handleClose}>{t('cancel', 'ยกเลิก')}</Button>
            <Button variant="contained" disabled={!step1Ok} onClick={() => setStep(1)}>{t('next_slot', 'ถัดไป: วันเวลา')}</Button>
          </>
        ) : null}
        {activeStep === 1 ? (
          <>
            <Button color="inherit" onClick={() => setStep(0)} disabled={creating}>{t('back', 'ย้อนกลับ')}</Button>
            <Button variant="contained" disabled={creating || !step2Ok || counterInvalid} onClick={() => onSubmit(draft, lineUser, counterInput)}>
              {creating ? t('creating', 'กำลังสร้าง…') : t('create_confirm', 'ยืนยันสร้างคิว')}
            </Button>
          </>
        ) : null}
        {activeStep === 2 ? (
          <>
            <Button color="inherit" onClick={resetAll}>{t('create_another', 'จองคิวใหม่')}</Button>
            <Button variant="contained" onClick={handleClose}>{t('done', 'เสร็จสิ้น')}</Button>
          </>
        ) : null}
      </Stack>
    </Drawer>
  );
}

'use client';

import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import AddShoppingCartRoundedIcon from '@mui/icons-material/AddShoppingCartRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { formatDateDMY } from '@/lib/utils/date-format';
import { formatPackageMinutes, packageStatusLabel, parseUsageWindows, usageWindowsLabel, type PackageStatus } from '@/lib/packages/rules';
import { localeTag } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { MEMO_NAME_MAX, customerPickLabel } from '@/lib/booking/customer-label';
import type { PackageTemplate } from './package-templates-card';

type CustomerRef = { full_name?: string | null; nickname?: string | null; memo_name?: string | null; phone?: string | null } | null;
type Row = {
  id: string;
  customer_id: string;
  name: string;
  total_minutes: number;
  remaining_minutes: number;
  price_paid: number;
  expires_on: string | null;
  status: PackageStatus;
  source: string;
  payment_method: string | null;
  payment_note: string | null;
  reject_reason: string | null;
  usage_windows: unknown;
  created_at: string;
  customers: CustomerRef;
};
type Ledger = { id: string; kind: string; minutes: number; balance_after: number; note: string | null; created_at: string; bookings: { queue_number?: string; booking_date?: string; start_time?: string } | null };
type Slip = { id: string; status: string; url: string | null; reject_reason: string | null; created_at: string };
type Detail = Row & { ledger: Ledger[]; slips: Slip[] };
/** A customer in the sell dialog picker, with everything staff need to tell two people apart. */
type Customer = {
  id: string;
  full_name: string;
  nickname: string | null;
  /** ชื่อจำ given by staff. */
  memo_name: string | null;
  phone: string | null;
  /** True when the customer is linked to LINE (can see and use the package in LINE). */
  has_line: boolean;
  line_name: string | null;
  picture_url: string | null;
};

const STATUS_COLOR: Record<string, 'default' | 'success' | 'warning' | 'error' | 'info'> = {
  active: 'success',
  awaiting_verification: 'warning',
  pending_payment: 'info',
  rejected: 'error',
  cancelled: 'default',
};
/** Ledger kinds that have a text (`pkg.ledger_<kind>`). */
const LEDGER_KINDS = ['grant', 'redeem', 'refund', 'adjust', 'void'];
/** Status filters of the list; `labelKey` is a `portalSettings` key. */
const FILTERS: Array<{ value: string; labelKey: string }> = [
  { value: 'awaiting_verification', labelKey: 'pkg.filter_awaiting' },
  { value: 'active', labelKey: 'pkg.filter_active' },
  { value: '', labelKey: 'pkg.filter_all' },
];

function customerLabel(c: CustomerRef): string {
  return customerPickLabel(c);
}

/**
 * LINE profile picture of a customer (first letter when there is none), as in
 * the LINE user picker of the booking drawer.
 */
function CustomerAvatar({ customer, size = 28 }: { customer: Customer; size?: number }) {
  return (
    <Avatar
      src={customer.picture_url ?? undefined}
      alt={customer.line_name ?? customer.full_name}
      sx={{ width: size, height: size, fontSize: Math.round(size * 0.45), flexShrink: 0 }}
      slotProps={{ img: { referrerPolicy: 'no-referrer' } }}
    >
      {(customer.memo_name || customer.nickname || customer.full_name || 'U').charAt(0).toUpperCase()}
    </Avatar>
  );
}

/**
 * One customer as the booking drawer shows a LINE user: picture, then the
 * name staff know in bold with the other name in brackets, details below.
 */
function CustomerOptionRow({ customer }: { customer: Customer }) {
  const { t: tr } = useTranslation('portalSettings');
  const lead = customer.memo_name || customer.nickname || customer.full_name;
  const rest = lead !== customer.full_name ? customer.full_name : '';
  const details = [
    customer.memo_name && customer.nickname && customer.nickname !== customer.full_name ? tr('pkg.nickname', undefined, { name: customer.nickname }) : '',
    customer.phone ?? tr('pkg.no_phone'),
    customer.line_name && customer.line_name !== customer.full_name ? `LINE: ${customer.line_name}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <Stack direction="row" alignItems="center" spacing={1.25} sx={{ minWidth: 0, width: '100%' }}>
      <CustomerAvatar customer={customer} size={36} />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" noWrap>
          <b>{lead}</b>{rest ? ` (${rest})` : ''}
        </Typography>
        <Typography variant="caption" color="text.secondary" noWrap component="div">{details}</Typography>
      </Box>
      <Chip size="small" variant="outlined" color={customer.has_line ? 'success' : 'default'} label={customer.has_line ? 'LINE' : tr('pkg.no_line')} />
    </Stack>
  );
}

/**
 * Map one `/api/customers` row to a picker option.
 */
function toCustomerOption(c: Record<string, unknown>): Customer {
  const lineUser = (c.line_user ?? null) as { display_name?: string | null; picture_url?: string | null } | null;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return {
    id: String(c.id),
    full_name: String(c.full_name ?? ''),
    nickname: text(c.nickname),
    memo_name: text(c.memo_name),
    phone: text(c.phone),
    has_line: Boolean(c.line_user_id),
    line_name: text(lineUser?.display_name),
    picture_url: text(lineUser?.picture_url),
  };
}

/**
 * Packages sold to customers: approve LIFF purchases (slip), sell at the
 * counter, adjust or cancel a balance, see every use. `/portal/packages`.
 *
 * @param props.templates - Current package templates (for the sell dialog).
 * @param props.initialId - Open this package's drawer first (`?id=` from a notification).
 */
export function CustomerPackagesCard({ templates, initialId }: { templates: PackageTemplate[]; initialId?: string | null }) {
  const { push } = useToast();
  const confirm = useConfirm();
  const { openPaywall } = useUpgrade();
  const { t: tr, lang } = useTranslation('portalSettings');
  /** Translator read inside callbacks that must not change identity with the language. */
  const trRef = useRef(tr);
  trRef.current = tr;
  /** Amount with the currency word, e.g. "1,500 บาท" / "THB 1,500". */
  const baht = (amount: number) => tr('baht', undefined, { amount: Number(amount).toLocaleString(localeTag(lang)) });
  const [status, setStatus] = useState('awaiting_verification');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [sellOpen, setSellOpen] = useState(false);
  const [customerOptions, setCustomerOptions] = useState<Customer[]>([]);
  const [sell, setSell] = useState<{ customer: Customer | null; packageId: string; price: string; method: string; note: string }>({ customer: null, packageId: '', price: '', method: 'cash', note: '' });
  const [busy, setBusy] = useState(false);
  /** Memo name (ชื่อจำ) typed for the customer picked in the sell dialog. */
  const [memoDraft, setMemoDraft] = useState('');
  const [memoSaving, setMemoSaving] = useState(false);
  const [adjust, setAdjust] = useState<{ hours: string; reason: string }>({ hours: '', reason: '' });
  /** Text input asked before reject / cancel (the confirm dialog has no text field). */
  const [reasonAsk, setReasonAsk] = useState<{ title: string; label: string; value: string; resolve: (v: string | null) => void } | null>(null);

  function askReason(title: string, label: string, value = ''): Promise<string | null> {
    return new Promise((resolve) => setReasonAsk({ title, label, value, resolve }));
  }

  function closeReason(value: string | null) {
    reasonAsk?.resolve(value && value.trim() ? value.trim() : null);
    setReasonAsk(null);
  }

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (q.trim()) params.set('q', q.trim());
    const res = await fetch(`/api/customer-packages?${params}`, { cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) return push(json.error ?? trRef.current('load_failed'), 'error');
    setRows(json.data ?? []);
  }, [status, q, push]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 250);
    return () => clearTimeout(t);
  }, [load]);

  const openDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/customer-packages?id=${id}`, { cache: 'no-store' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? trRef.current('load_failed'), 'error');
    setAdjust({ hours: '', reason: '' });
    setDetail(json.data);
  }, [push]);

  useEffect(() => {
    if (initialId) void openDetail(initialId);
  }, [initialId, openDetail]);

  async function searchCustomers(text: string) {
    const res = await fetch(`/api/customers?page_size=50${text ? `&q=${encodeURIComponent(text)}` : ''}`, { cache: 'no-store' });
    if (!res.ok) return;
    const json = await res.json();
    setCustomerOptions(((json.data ?? []) as Array<Record<string, unknown>>).map(toCustomerOption));
  }

  /**
   * Save the memo name (ชื่อจำ) of the customer picked in the sell dialog, so
   * staff can find the same person by that name next time.
   */
  async function saveMemoName() {
    const customer = sell.customer;
    if (!customer) return;
    setMemoSaving(true);
    const res = await fetch('/api/customers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: customer.id, memo_name: memoDraft.trim() || null }),
    }).catch(() => null);
    const json = res ? await res.json().catch(() => ({})) : {};
    setMemoSaving(false);
    if (!res || !res.ok) return push(json.error ?? tr('pkg.memo_save_failed'), 'error');
    const memoName = (json.data?.memo_name as string | null) ?? null;
    const updated = { ...customer, memo_name: memoName };
    setSell((s) => (s.customer?.id === customer.id ? { ...s, customer: updated } : s));
    setCustomerOptions((list) => list.map((c) => (c.id === customer.id ? updated : c)));
    setMemoDraft(memoName ?? '');
    push(memoName ? tr('pkg.memo_saved') : tr('pkg.memo_removed'));
    void load();
  }

  async function action(body: Record<string, unknown>, success: string) {
    setBusy(true);
    const res = await fetch('/api/customer-packages', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      push(json.error ?? tr('action_failed'), 'error');
      return false;
    }
    push(success);
    if (detail) await openDetail(detail.id);
    await load();
    return true;
  }

  async function approve(row: Detail) {
    const ok = await confirm({
      tone: 'primary',
      title: tr('pkg.approve_title'),
      description: tr('pkg.approve_desc'),
      context: { primary: `${row.name} · ${baht(row.price_paid)}`, secondary: customerLabel(row.customers) },
      confirmLabel: tr('pkg.approve_confirm'),
    });
    if (ok) await action({ id: row.id, action: 'approve' }, tr('pkg.approved'));
  }

  async function reject(row: Detail) {
    const reason = await askReason(tr('pkg.reject'), tr('pkg.reject_reason_label'), tr('pkg.reject_reason_default'));
    if (!reason) return;
    await action({ id: row.id, action: 'reject', reason }, tr('pkg.rejected'));
  }

  async function cancelPackage(row: Detail) {
    const reason = await askReason(tr('pkg.cancel'), tr('pkg.cancel_reason_label'));
    if (!reason) return;
    const ok = await confirm({
      tone: 'error',
      title: tr('pkg.cancel_title'),
      description: tr('pkg.cancel_desc', undefined, { left: formatPackageMinutes(row.remaining_minutes, lang) }),
      context: { primary: row.name, secondary: customerLabel(row.customers) },
      confirmLabel: tr('pkg.cancel'),
      cancelLabel: tr('pkg.cancel_keep'),
    });
    if (ok) await action({ id: row.id, action: 'cancel', reason }, tr('pkg.cancelled'));
  }

  async function submitAdjust(row: Detail) {
    const minutes = Math.round(Number(adjust.hours) * 60);
    if (!minutes) return push(tr('pkg.adjust_need_hours'), 'error');
    if (!adjust.reason.trim()) return push(tr('pkg.adjust_need_reason'), 'error');
    if (await action({ id: row.id, action: 'adjust', minutes, reason: adjust.reason.trim() }, tr('pkg.adjusted'))) setAdjust({ hours: '', reason: '' });
  }

  async function submitSell() {
    if (!sell.customer || !sell.packageId) return push(tr('pkg.sell_need'), 'error');
    setBusy(true);
    const res = await fetch('/api/customer-packages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_id: sell.customer.id,
        package_id: sell.packageId,
        price_paid: sell.price === '' ? undefined : Number(sell.price),
        payment_method: sell.method,
        payment_note: sell.note || null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    const paywall = readPaywallDetail(res, json);
    if (paywall) return openPaywall(paywall);
    if (!res.ok) return push(json.error ?? tr('pkg.sell_failed'), 'error');
    push(tr('pkg.sold'));
    setSellOpen(false);
    setStatus('active');
    await load();
  }

  const sellable = templates.filter((t) => t.active);

  return (
    <Card>
      <CardContent>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', sm: 'center' }} spacing={1.5} mb={2}>
          <Box>
            <Typography variant="h6" fontWeight={700}>{tr('pkg.title')}</Typography>
            <Typography variant="body2" color="text.secondary">{tr('pkg.subtitle')}</Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<AddShoppingCartRoundedIcon />}
            disabled={sellable.length === 0}
            onClick={() => {
              setSell({ customer: null, packageId: sellable[0]?.id ?? '', price: '', method: 'cash', note: '' });
              setMemoDraft('');
              void searchCustomers('');
              setSellOpen(true);
            }}
          >
            {tr('pkg.sell_button')}
          </Button>
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} mb={1.5}>
          <ToggleButtonGroup size="small" exclusive value={status} onChange={(_, v) => v !== null && setStatus(v)}>
            {FILTERS.map((f) => <ToggleButton key={f.value || 'all'} value={f.value}>{tr(f.labelKey)}</ToggleButton>)}
          </ToggleButtonGroup>
          <TextField size="small" placeholder={tr('pkg.search')} value={q} onChange={(e: ChangeEvent<HTMLInputElement>) => setQ(e.target.value)} sx={{ flex: 1 }} />
        </Stack>
        {loading ? <LinearProgress sx={{ mb: 1 }} /> : null}
        {!loading && rows.length === 0 ? <Typography variant="body2" color="text.secondary">{tr('pkg.empty')}</Typography> : null}
        <Stack spacing={1}>
          {rows.map((r) => (
            <Box
              key={r.id}
              onClick={() => void openDetail(r.id)}
              sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
            >
              <Stack direction="row" justifyContent="space-between" spacing={1} alignItems="center">
                <Box sx={{ minWidth: 0 }}>
                  <Typography fontWeight={600} noWrap>{customerLabel(r.customers)}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {r.name} · {tr('pkg.left', undefined, { left: formatPackageMinutes(r.remaining_minutes, lang) })} / {formatPackageMinutes(r.total_minutes, lang)}
                    {r.expires_on ? ` · ${tr('pkg.until', undefined, { date: formatDateDMY(r.expires_on) })}` : ''}
                  </Typography>
                </Box>
                <Chip size="small" color={STATUS_COLOR[r.status] ?? 'default'} label={packageStatusLabel(r.status, lang)} />
              </Stack>
            </Box>
          ))}
        </Stack>
      </CardContent>

      <Dialog open={sellOpen} onClose={() => setSellOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{tr('pkg.sell_button')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Alert severity="info">{tr('pkg.sell_info')}</Alert>
            <Autocomplete
              options={customerOptions}
              value={sell.customer}
              onChange={(_, v) => {
                setSell((s) => ({ ...s, customer: v }));
                setMemoDraft(v?.memo_name ?? '');
              }}
              onInputChange={(_, text, reason) => reason === 'input' && void searchCustomers(text)}
              getOptionLabel={(c) => customerPickLabel(c)}
              isOptionEqualToValue={(a, b) => a.id === b.id}
              filterOptions={(x) => x}
              noOptionsText={tr('pkg.customer_none')}
              openOnFocus
              slotProps={{ listbox: { sx: { maxHeight: 360 } } }}
              renderOption={(props, c) => {
                const { key, ...rest } = props as typeof props & { key: string };
                return (
                  <Box component="li" key={c.id || key} {...rest}>
                    <CustomerOptionRow customer={c} />
                  </Box>
                );
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={tr('pkg.customer')}
                  size="small"
                  placeholder={tr('pkg.customer_placeholder')}
                  slotProps={{
                    input: {
                      ...params.InputProps,
                      // Picture of the picked customer inside the field, like the booking drawer.
                      startAdornment: sell.customer ? (
                        <Box sx={{ display: 'flex', pl: 0.5, pr: 0.25 }}><CustomerAvatar customer={sell.customer} size={26} /></Box>
                      ) : params.InputProps.startAdornment,
                    },
                  }}
                />
              )}
            />
            {sell.customer ? (
              <Stack spacing={1}>
                {!sell.customer.has_line ? (
                  <Alert severity="warning">{tr('pkg.no_line_warning')}</Alert>
                ) : null}
                <Stack direction="row" spacing={1} alignItems="flex-start">
                  <TextField
                    size="small"
                    label={tr('pkg.memo_label')}
                    placeholder={tr('pkg.memo_placeholder')}
                    value={memoDraft}
                    onChange={(e) => setMemoDraft(e.target.value)}
                    helperText={tr('pkg.memo_help')}
                    slotProps={{ htmlInput: { maxLength: MEMO_NAME_MAX } }}
                    sx={{ flex: 1 }}
                  />
                  <Button
                    variant="outlined"
                    disabled={memoSaving || memoDraft.trim() === (sell.customer.memo_name ?? '')}
                    onClick={() => void saveMemoName()}
                    sx={{ whiteSpace: 'nowrap', mt: 0.25 }}
                  >
                    {tr('pkg.memo_save')}
                  </Button>
                </Stack>
              </Stack>
            ) : null}
            <TextField select size="small" label={tr('pkg.package')} value={sell.packageId} onChange={(e) => setSell((s) => ({ ...s, packageId: e.target.value, price: '' }))}>
              {sellable.map((t) => (
                <MenuItem key={t.id} value={t.id}>{t.name} — {formatPackageMinutes(t.credit_minutes, lang)} · {baht(t.price)}</MenuItem>
              ))}
            </TextField>
            <Stack direction="row" spacing={1.5}>
              <TextField
                size="small"
                type="number"
                label={tr('pkg.price_received')}
                value={sell.price}
                placeholder={String(sellable.find((t) => t.id === sell.packageId)?.price ?? '')}
                onChange={(e) => setSell((s) => ({ ...s, price: e.target.value }))}
                helperText={tr('pkg.price_blank')}
                sx={{ flex: 1 }}
              />
              <TextField select size="small" label={tr('pkg.paid_by')} value={sell.method} onChange={(e) => setSell((s) => ({ ...s, method: e.target.value }))} sx={{ flex: 1 }}>
                <MenuItem value="cash">{tr('pkg.method_cash')}</MenuItem>
                <MenuItem value="bank_transfer">{tr('pkg.method_transfer')}</MenuItem>
                <MenuItem value="other">{tr('pkg.method_other')}</MenuItem>
              </TextField>
            </Stack>
            <TextField size="small" label={tr('pkg.note_optional')} value={sell.note} onChange={(e) => setSell((s) => ({ ...s, note: e.target.value }))} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSellOpen(false)}>{tr('cancel')}</Button>
          <Button variant="contained" onClick={() => void submitSell()} disabled={busy}>{tr('pkg.sell_save')}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(reasonAsk)} onClose={() => closeReason(null)} fullWidth maxWidth="xs">
        <DialogTitle>{reasonAsk?.title}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            size="small"
            sx={{ mt: 1 }}
            label={reasonAsk?.label}
            value={reasonAsk?.value ?? ''}
            onChange={(e) => setReasonAsk((r) => (r ? { ...r, value: e.target.value } : r))}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => closeReason(null)}>{tr('close')}</Button>
          <Button variant="contained" disabled={!reasonAsk?.value.trim()} onClick={() => closeReason(reasonAsk?.value ?? null)}>{tr('next')}</Button>
        </DialogActions>
      </Dialog>

      <Drawer anchor="right" open={Boolean(detail)} onClose={() => setDetail(null)} PaperProps={{ sx: { width: { xs: '100%', sm: 480 }, p: 2.5 } }}>
        {detail ? (
          <Stack spacing={2}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h6" fontWeight={700}>{detail.name}</Typography>
              <IconButton aria-label={tr('close')} onClick={() => setDetail(null)}><CloseRoundedIcon /></IconButton>
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center">
              <Chip size="small" color={STATUS_COLOR[detail.status] ?? 'default'} label={packageStatusLabel(detail.status, lang)} />
              <Typography variant="body2" color="text.secondary">{detail.source === 'liff' ? tr('pkg.source_liff') : tr('pkg.source_staff')}</Typography>
            </Stack>
            <Box>
              <Typography variant="body2">{tr('pkg.d_customer')}: {customerLabel(detail.customers)}</Typography>
              <Typography variant="body2">{tr('pkg.d_price')}: {baht(detail.price_paid)}{detail.payment_note ? ` · ${detail.payment_note}` : ''}</Typography>
              <Typography variant="body2">{tr('pkg.d_left')}: <b>{formatPackageMinutes(detail.remaining_minutes, lang)}</b> {tr('pkg.d_of')} {formatPackageMinutes(detail.total_minutes, lang)}</Typography>
              <Typography variant="body2">{tr('pkg.d_valid_until')}: {detail.expires_on ? formatDateDMY(detail.expires_on) : detail.status === 'active' ? tr('no_expiry') : tr('pkg.d_from_approval')}</Typography>
              <Typography variant="caption" color="text.secondary">{usageWindowsLabel(parseUsageWindows(detail.usage_windows), lang)}</Typography>
              {detail.reject_reason ? <Alert severity="warning" sx={{ mt: 1 }}>{detail.reject_reason}</Alert> : null}
            </Box>

            {detail.slips.length > 0 ? (
              <Box>
                <Typography variant="subtitle2" mb={1}>{tr('pkg.slips')}</Typography>
                <Stack spacing={1}>
                  {detail.slips.map((s) => (
                    <Box key={s.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1 }}>
                      <Typography variant="caption" color="text.secondary">{new Date(s.created_at).toLocaleString(localeTag(lang))} · {s.status}</Typography>
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={s.url} alt={tr('pkg.slips')} style={{ display: 'block', width: '100%', maxHeight: 360, objectFit: 'contain', marginTop: 4 }} />
                        </a>
                      ) : null}
                    </Box>
                  ))}
                </Stack>
              </Box>
            ) : null}

            {['awaiting_verification', 'pending_payment'].includes(detail.status) ? (
              <Stack direction="row" spacing={1}>
                <Button variant="contained" color="success" disabled={busy} onClick={() => void approve(detail)}>{tr('pkg.approve_button')}</Button>
                <Button variant="outlined" color="error" disabled={busy} onClick={() => void reject(detail)}>{tr('pkg.reject')}</Button>
              </Stack>
            ) : null}

            {detail.status === 'active' ? (
              <Box>
                <Typography variant="subtitle2" mb={1}>{tr('pkg.adjust_title')}</Typography>
                <Stack direction="row" spacing={1}>
                  <TextField size="small" type="number" label={tr('pkg.adjust_hours')} value={adjust.hours} onChange={(e) => setAdjust((a) => ({ ...a, hours: e.target.value }))} sx={{ width: 130 }} slotProps={{ htmlInput: { step: 0.5 } }} />
                  <TextField size="small" label={tr('pkg.reason')} value={adjust.reason} onChange={(e) => setAdjust((a) => ({ ...a, reason: e.target.value }))} sx={{ flex: 1 }} />
                  <Button variant="outlined" disabled={busy} onClick={() => void submitAdjust(detail)}>{tr('pkg.adjust_button')}</Button>
                </Stack>
              </Box>
            ) : null}

            {detail.status !== 'cancelled' ? (
              <Box>
                <Button color="error" size="small" disabled={busy} onClick={() => void cancelPackage(detail)}>{tr('pkg.cancel')}</Button>
              </Box>
            ) : null}

            <Divider />
            <Typography variant="subtitle2">{tr('pkg.history')}</Typography>
            {detail.ledger.length === 0 ? <Typography variant="body2" color="text.secondary">{tr('pkg.history_empty')}</Typography> : null}
            <Stack spacing={0.75}>
              {detail.ledger.map((l) => (
                <Stack key={l.id} direction="row" justifyContent="space-between" spacing={1}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2">
                      {LEDGER_KINDS.includes(l.kind) ? tr(`pkg.ledger_${l.kind}`) : l.kind}
                      {l.bookings?.queue_number ? ` · ${tr('pkg.queue')} ${l.bookings.queue_number} ${l.bookings.booking_date ? formatDateDMY(l.bookings.booking_date) : ''} ${String(l.bookings.start_time ?? '').slice(0, 5)}` : ''}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">{new Date(l.created_at).toLocaleString(localeTag(lang))}{l.note ? ` · ${l.note}` : ''}</Typography>
                  </Box>
                  <Box sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <Typography variant="body2" fontWeight={700} color={l.minutes < 0 ? 'error.main' : 'success.main'}>
                      {l.minutes < 0 ? '−' : '+'}{formatPackageMinutes(Math.abs(l.minutes), lang)}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">{tr('pkg.left', undefined, { left: formatPackageMinutes(l.balance_after, lang) })}</Typography>
                  </Box>
                </Stack>
              ))}
            </Stack>
          </Stack>
        ) : null}
      </Drawer>
    </Card>
  );
}

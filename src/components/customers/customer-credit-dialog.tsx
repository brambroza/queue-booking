'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatNumber, localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';

type LedgerLine = {
  id: string;
  kind: string;
  amount: number;
  balance_after: number;
  note: string | null;
  queue: string | null;
  created_at: string;
};

/** `portalForms` key of each ledger line kind. */
const KIND_LABEL_KEY: Record<string, string> = {
  grant: 'cr_kind_grant',
  redeem: 'cr_kind_redeem',
  reverse: 'cr_kind_reverse',
  adjust: 'cr_kind_adjust',
};

/**
 * "9 ธ.ค. 13:10" / "Dec 9, 01:10 PM" in Bangkok time.
 * @param iso - Timestamp of the ledger line.
 * @param lang - Display language.
 */
function formatWhen(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString(localeTag(lang), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Amount with thousands separators and at most 2 decimals (no currency word). */
function baht(value: number): string {
  return formatNumber(value, 2);
}

/**
 * Store credit of one customer: balance, ledger and a staff correction form
 * (`/api/customer-credits`). Credit comes from queues cancelled in time under
 * the shop's cancellation policy and is spent in LIFF on the next booking.
 *
 * @param props.customer - Customer to show; null keeps the dialog closed.
 * @param props.onClose - Called when the dialog is dismissed.
 */
export function CustomerCreditDialog({ customer, onClose }: { customer: { id: string; name: string } | null; onClose: () => void }) {
  const { push } = useToast();
  const { t, lang } = useTranslation('portalForms');
  const tRef = useRef(t);
  tRef.current = t;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(true);
  const [balance, setBalance] = useState(0);
  const [ledger, setLedger] = useState<LedgerLine[]>([]);
  const [direction, setDirection] = useState<'add' | 'subtract'>('add');
  const [amountText, setAmountText] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const customerId = customer?.id ?? null;

  const load = useCallback(async () => {
    if (!customerId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/customer-credits?customer_id=${encodeURIComponent(customerId)}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setError(json.error ?? tRef.current('cr_load_failed'));
      setReady(json.data?.ready !== false);
      setBalance(Number(json.data?.balance ?? 0));
      setLedger((json.data?.ledger ?? []) as LedgerLine[]);
    } catch {
      setError(tRef.current('cr_load_failed_retry'));
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => {
    if (!customerId) return;
    setAmountText('');
    setNote('');
    setDirection('add');
    void load();
  }, [customerId, load]);

  const amount = Number(amountText);
  const amountValid = /^\d{1,6}(\.\d{1,2})?$/.test(amountText.trim()) && amount > 0;
  const overdraw = direction === 'subtract' && amountValid && amount > balance;
  const canSave = amountValid && !overdraw && note.trim().length > 0 && !saving;

  /** Post the correction; the dialog stays open and reloads the ledger. */
  async function onAdjust() {
    if (!customerId || !canSave) return;
    setSaving(true);
    try {
      const res = await fetch('/api/customer-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customer_id: customerId, amount: direction === 'add' ? amount : -amount, note: note.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return push(json.error ?? t('cr_adjust_failed'), 'error');
      push(t(direction === 'add' ? 'cr_added' : 'cr_subtracted', undefined, { amount: baht(amount) }));
      setAmountText('');
      setNote('');
      await load();
    } catch {
      push(t('cr_adjust_failed_retry'), 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={Boolean(customer)} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('cr_title', undefined, { name: customer?.name ?? '' })}</DialogTitle>
      <DialogContent dividers>
        {loading ? (
          <Stack sx={{ alignItems: 'center', py: 4 }}><CircularProgress size={28} /></Stack>
        ) : error ? (
          <Alert severity="error" action={<Button color="inherit" size="small" onClick={() => void load()}>{t('retry')}</Button>}>{error}</Alert>
        ) : !ready ? (
          <Alert severity="info">{t('cr_not_ready')}</Alert>
        ) : (
          <Stack spacing={2}>
            <div>
              <Typography variant="caption" color="text.secondary">{t('cr_balance')}</Typography>
              <Typography variant="h4" sx={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{t('baht_amount', undefined, { amount: baht(balance) })}</Typography>
              <Typography variant="caption" color="text.secondary">{t('cr_balance_hint')}</Typography>
            </div>

            <Divider />
            <Typography variant="subtitle2">{t('cr_adjust')}</Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
              <ToggleButtonGroup size="small" exclusive value={direction} onChange={(_, v) => v && setDirection(v)}>
                <ToggleButton value="add">{t('cr_add')}</ToggleButton>
                <ToggleButton value="subtract">{t('cr_subtract')}</ToggleButton>
              </ToggleButtonGroup>
              <TextField
                id="credit-adjust-amount"
                size="small"
                label={t('cr_amount')}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, '').slice(0, 9))}
                error={overdraw}
                helperText={overdraw ? t('cr_overdraw', undefined, { amount: baht(balance) }) : undefined}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                sx={{ width: { sm: 150 } }}
              />
              <TextField
                id="credit-adjust-note"
                size="small"
                label={t('cr_reason')}
                value={note}
                onChange={(e) => setNote(e.target.value.slice(0, 200))}
                placeholder={t('cr_reason_ph')}
                sx={{ flex: 1 }}
              />
              <Button variant="contained" disabled={!canSave} onClick={() => void onAdjust()}>
                {saving ? t('saving') : direction === 'add' ? t('cr_add_credit') : t('cr_subtract_credit')}
              </Button>
            </Stack>

            <Divider />
            <Typography variant="subtitle2">{t('cr_history')}</Typography>
            {ledger.length === 0 ? (
              <Typography variant="body2" color="text.secondary">{t('cr_empty')}</Typography>
            ) : (
              <Stack divider={<Divider flexItem />}>
                {ledger.map((line) => (
                  <Stack key={line.id} direction="row" spacing={1.5} sx={{ py: 1, alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <div>
                      <Typography variant="body2">
                        {KIND_LABEL_KEY[line.kind] ? t(KIND_LABEL_KEY[line.kind]) : line.kind}
                        {line.queue ? ` · ${t('queue_no', undefined, { queue: line.queue })}` : ''}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatWhen(line.created_at, lang)}
                        {line.kind === 'adjust' && line.note ? ` · ${line.note}` : ''}
                      </Typography>
                    </div>
                    <Stack sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: line.amount >= 0 ? 'success.main' : 'text.primary' }}>
                        {line.amount >= 0 ? '+' : '−'}{baht(Math.abs(line.amount))}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {t('cr_balance_after', undefined, { amount: baht(line.balance_after) })}
                      </Typography>
                    </Stack>
                  </Stack>
                ))}
              </Stack>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('close')}</Button>
      </DialogActions>
    </Dialog>
  );
}

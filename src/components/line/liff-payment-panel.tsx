'use client';

import { ChangeEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Divider, Stack, TextField, Typography } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import UploadRoundedIcon from '@mui/icons-material/UploadRounded';
import { compressImage } from '@/lib/utils/image-compress';
import { KeyValueList, LiffLabel, LiffSection, LiffSkeleton } from '@/components/line/liff-ui';
import { buildSlipEchoText } from '@/lib/line/booking-echo';
import { BankGrid, type BankGridBank } from '@/components/line/bank-grid';
import { isBankAppMethod } from '@/lib/payments/mobile-banking/banks';
import { useTranslation } from '@/lib/i18n/useTranslation';

interface SlipInfo {
  id: string;
  status: string;
  reject_reason: string | null;
  amount_claimed: number | null;
  transferred_at: string | null;
  created_at: string;
  image_url: string | null;
}

interface DeeplinkBank {
  provider: string;
  display_name: string;
}

interface PaymentState {
  booking_id: string;
  queue_number: string;
  payment_status: string | null;
  payment_method: string | null;
  payment_amount: number | null;
  payment_expires_at: string | null;
  payment_reject_reason: string | null;
  qr_image_url: string | null;
  payee: {
    promptpay_display_name: string | null;
    promptpay_masked: string | null;
    bank_name: string | null;
    bank_account_no: string | null;
    bank_account_name: string | null;
    deeplink_banks?: DeeplinkBank[];
    mobile_banking_banks?: Array<{ code: string; name: string }>;
  } | null;
  bank_provider: string | null;
  bank_provider_name: string | null;
  bank_deeplink_url: string | null;
  return_url: string | null;
  slip: SlipInfo | null;
}

type LiffWindowApi = {
  isInClient?: () => boolean;
  openWindow?: (params: { url: string; external?: boolean }) => void;
  getIDToken?: () => string | null;
  sendMessages?: (messages: object[]) => Promise<void>;
};

/** The LIFF SDK when this page runs inside LINE and may post a message as the customer. */
function echoCapableLiff(): LiffWindowApi | null {
  try {
    const liff = (window as Window & { liff?: LiffWindowApi }).liff;
    return liff?.isInClient?.() && liff.sendMessages ? liff : null;
  } catch {
    return null;
  }
}

/**
 * Current LIFF ID token, read live from the SDK so a long-open panel keeps
 * sending a token the server can still verify. Falls back to the prop.
 *
 * @param fallback - Token captured at LIFF init.
 */
function freshIdToken(fallback?: string): string | undefined {
  try {
    const liff = (window as Window & { liff?: LiffWindowApi }).liff;
    return liff?.getIDToken?.() || fallback || undefined;
  } catch {
    return fallback || undefined;
  }
}

/** Client-side ceiling before compression — anything larger is a mistake, not a slip. */
const MAX_RAW_BYTES = 12 * 1024 * 1024;
const SLIP_POLL_INTERVAL_MS = 10_000;
const SLIP_MAX_POLLS = 30; // 5 minutes
const DEEPLINK_POLL_INTERVAL_MS = 3_000;
const DEEPLINK_MAX_POLLS = 100; // 5 minutes

function formatTHB(amount: number) {
  return amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Amount with two decimals and the baht label of the display language.
 * @param amount Baht.
 * @param t Translate function of the `liffPay` namespace.
 */
function moneyLabel(amount: number, t: (key: string, fallback?: string, params?: Record<string, string | number>) => string) {
  return t('money', undefined, { amount: formatTHB(amount) });
}

/** Translate function of the `liffPay` namespace. */
type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string;

/** Minutes left at which the panel warns the customer to send the slip now. */
const URGENT_MS = 3 * 60_000;

/**
 * Payment countdown label, ticking every 15 s (every 5 s in the last minutes).
 * `urgent` = under 3 minutes left, `expired` = deadline passed.
 *
 * @param expiresAt Payment deadline (ISO), or empty when there is none.
 * @param t Translate function, so the label follows the display language.
 */
function useCountdown(expiresAt: string | null | undefined, t: Translate) {
  const [label, setLabel] = useState('');
  const [expired, setExpired] = useState(false);
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    if (!expiresAt) {
      setLabel('');
      setExpired(false);
      setUrgent(false);
      return;
    }
    const tick = () => {
      const left = new Date(expiresAt).getTime() - Date.now();
      if (left <= 0) {
        setExpired(true);
        setUrgent(false);
        return setLabel(t('countdown_expired'));
      }
      setExpired(false);
      setUrgent(left < URGENT_MS);
      const h = Math.floor(left / 3_600_000);
      const m = Math.floor((left % 3_600_000) / 60_000);
      setLabel(h > 0 ? t('countdown_hm', undefined, { h, m }) : t('countdown_m', undefined, { m }));
    };
    tick();
    const id = setInterval(tick, 5_000);
    return () => clearInterval(id);
  }, [expiresAt, t]);
  return { label, expired, urgent };
}

type LateSlipOutcome = 'restored' | 'slot_taken' | 'not_restored';

/**
 * Customer wording for a slip sent after the queue was cancelled for non-payment:
 * alert colour plus the `liffPay` keys of its title and detail.
 */
const LATE_SLIP_TEXT: Record<LateSlipOutcome, { severity: 'success' | 'error' | 'warning'; title: string; detail: string }> = {
  restored: { severity: 'success', title: 'late_restored_title', detail: 'late_restored_detail' },
  slot_taken: { severity: 'error', title: 'late_slot_taken_title', detail: 'late_slot_taken_detail' },
  not_restored: { severity: 'warning', title: 'late_not_restored_title', detail: 'late_not_restored_detail' },
};

/**
 * Open a bank deeplink. Inside LINE the in-app browser cannot hand custom
 * schemes to other apps reliably, so LIFF's openWindow(external) sends it to the
 * system browser, which can. Elsewhere a plain navigation is enough.
 */
export function openBankDeeplink(url: string) {
  const liff = (window as Window & { liff?: LiffWindowApi }).liff;
  if (liff?.isInClient?.() && liff.openWindow) {
    liff.openWindow({ url, external: true });
    return;
  }
  window.location.href = url;
}

/**
 * Payment panel shown after a booking is made with a method that needs the
 * customer to act: bank transfer (QR + slip upload) or a bank-app method
 * (direct bank deeplink / Omise Mobile Banking: open the app, then wait for
 * confirmation).
 */
export function LiffPaymentPanel({
  shopKey,
  bookingId,
  lineUserId,
  idToken,
  onPaid,
}: {
  shopKey: string;
  bookingId: string;
  lineUserId: string;
  /** LIFF ID token — proves the claimed LINE id when the shop verifies tokens. */
  idToken?: string;
  /** @deprecated Colours now come from the MUI theme; the prop is ignored. */
  accent?: string;
  onPaid?: () => void;
}) {
  const { t, lang } = useTranslation('liffPay');
  const [state, setState] = useState<PaymentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [reissuing, setReissuing] = useState(false);
  const [error, setError] = useState('');
  const [amountClaimed, setAmountClaimed] = useState('');
  const [transferredAt, setTransferredAt] = useState('');
  const [pollCount, setPollCount] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/public/shop/${shopKey}/payment/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ line_user_id: lineUserId, booking_id: bookingId, id_token: freshIdToken(idToken) }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? t('load_failed'));
      setState(json.data as PaymentState);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : t('load_failed'));
    } finally {
      setLoading(false);
    }
  }, [shopKey, bookingId, lineUserId, idToken, t]);

  useEffect(() => { void load(); }, [load]);

  const isBankApp = isBankAppMethod(state?.payment_method);
  const isOmiseMobile = state?.payment_method === 'omise_mobile_banking';

  // Poll only while a decision is pending, and give up rather than polling forever.
  // Bank-app confirmations arrive within seconds of the bank PIN, so poll faster.
  useEffect(() => {
    const status = state?.payment_status;
    const waiting = isBankApp ? status === 'pending_payment' : status === 'awaiting_verification';
    const maxPolls = isBankApp ? DEEPLINK_MAX_POLLS : SLIP_MAX_POLLS;
    if (!waiting || pollCount >= maxPolls) return;
    const id = setTimeout(() => {
      setPollCount((n) => n + 1);
      void load();
    }, isBankApp ? DEEPLINK_POLL_INTERVAL_MS : SLIP_POLL_INTERVAL_MS);
    return () => clearTimeout(id);
  }, [state?.payment_status, isBankApp, pollCount, load]);

  useEffect(() => {
    if (state?.payment_status === 'paid') onPaid?.();
  }, [state?.payment_status, onPaid]);

  const countdown = useCountdown(state?.payment_expires_at, t);
  // Set from the upload response when the slip came after the cron cancelled the queue.
  const [lateOutcome, setLateOutcome] = useState<LateSlipOutcome | null>(null);

  async function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    if (picked.size > MAX_RAW_BYTES) {
      setError(t('slip_too_big'));
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    setUploading(true);
    setError('');
    try {
      const compressed = await compressImage(picked);
      const body = new FormData();
      body.append('line_user_id', lineUserId);
      body.append('booking_id', bookingId);
      const token = freshIdToken(idToken);
      if (token) body.append('id_token', token);
      body.append('file', compressed);
      if (amountClaimed) body.append('amount_claimed', amountClaimed);
      if (transferredAt) body.append('transferred_at', new Date(transferredAt).toISOString());
      // Inside LINE the panel posts "ส่งสลิปคิว …" as the customer and the webhook
      // answers "ได้รับสลิปแล้ว" for free; the server then sends no push.
      const echoLiff = echoCapableLiff();
      if (echoLiff) body.append('will_echo', '1');

      const res = await fetch(`/api/public/shop/${shopKey}/payment/slip`, { method: 'POST', body });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? t('slip_upload_failed'));
      const late = json?.data?.late as LateSlipOutcome | null | undefined;
      setLateOutcome(late && late in LATE_SLIP_TEXT ? late : null);
      if (echoLiff && json?.data?.ack === 'echo' && state?.queue_number) {
        try {
          await echoLiff.sendMessages!([{ type: 'text', text: buildSlipEchoText(state.queue_number, lang) }]);
        } catch {
          // The panel already shows "รอร้านตรวจสอบ"; the chat card is a nicety.
        }
      }
      setPollCount(0);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('slip_upload_failed'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  /** Ask the server for a fresh bank-app link (bank deeplink or Omise charge) and open it. */
  async function reissueDeeplink(provider: string) {
    setReissuing(true);
    setError('');
    try {
      const endpoint = isOmiseMobile ? 'mobile-banking' : 'deeplink';
      const token = freshIdToken(idToken);
      const body = isOmiseMobile
        ? { line_user_id: lineUserId, booking_id: bookingId, id_token: token, bank: provider }
        : { line_user_id: lineUserId, booking_id: bookingId, id_token: token, bank_provider: provider };
      const res = await fetch(`/api/public/shop/${shopKey}/payment/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? t('reissue_failed'));
      setPollCount(0);
      await load();
      const url = (json.data as { deeplink_url?: string } | undefined)?.deeplink_url;
      if (url) openBankDeeplink(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('reissue_failed'));
    } finally {
      setReissuing(false);
    }
  }

  if (loading) {
    return (
      <LiffSection title={t('title')}>
        <LiffSkeleton rows={1} button />
      </LiffSection>
    );
  }
  if (!state || (state.payment_method !== 'bank_transfer' && !isBankApp)) return null;

  const amount = Number(state.payment_amount ?? 0);
  const status = state.payment_status;
  const recheck = () => { setPollCount(0); void load(); };

  const amountBlock = (
    <Stack alignItems="center" sx={{ textAlign: 'center', pt: 0.5 }}>
      <Typography variant="caption" color="text.secondary">{t('amount_due')}</Typography>
      <Typography
        variant="h4"
        sx={{ fontWeight: 800, color: 'primary.main', letterSpacing: '-0.02em', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}
      >
        {moneyLabel(amount, t)}
      </Typography>
      {countdown.label ? (
        <Typography
          variant="caption"
          sx={{
            color: countdown.expired ? 'error.main' : countdown.urgent ? 'warning.dark' : 'text.secondary',
            fontWeight: countdown.urgent ? 700 : undefined,
            mt: 0.25,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {countdown.label}
        </Typography>
      ) : null}
    </Stack>
  );

  // ── Paid ──
  if (status === 'paid') {
    return (
      <Alert severity="success" icon={<CheckRoundedIcon fontSize="inherit" />}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('paid_done')}</Typography>
        <Typography variant="caption">{moneyLabel(amount, t)}</Typography>
      </Alert>
    );
  }

  // ── Bank app (direct deeplink or Omise Mobile Banking): open the app, wait for confirmation ──
  if (isBankApp) {
    const bankName = state.bank_provider_name ?? t('bank_default');
    // Both bank-app methods share the same button shape: {code, name}.
    const banks: BankGridBank[] = isOmiseMobile
      ? (state.payee?.mobile_banking_banks ?? [])
      : (state.payee?.deeplink_banks ?? []).map((b) => ({ code: b.provider, name: b.display_name }));
    const canOpen = Boolean(state.bank_deeplink_url) && status === 'pending_payment' && !countdown.expired;
    const reissueBanks = banks.length ? banks : state.bank_provider ? [{ code: state.bank_provider, name: bankName }] : [];
    const otherBanks = banks.filter((b) => b.code !== state.bank_provider);
    const polling = status === 'pending_payment' && pollCount < DEEPLINK_MAX_POLLS;
    return (
      <LiffSection title={t('title')}>
        {status === 'failed' && (
          <Alert severity="error">
            <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('pay_failed_title')}</Typography>
            <Typography variant="caption">{t('pay_failed_hint')}</Typography>
          </Alert>
        )}

        {amountBlock}

        {canOpen ? (
          <Button
            variant="contained"
            size="large"
            fullWidth
            onClick={() => state.bank_deeplink_url && openBankDeeplink(state.bank_deeplink_url)}
          >
            {t('open_app', undefined, { bank: bankName })}
          </Button>
        ) : (
          <Stack spacing={1}>
            <Typography variant="caption" color="text.secondary">
              {status === 'failed' ? t('choose_bank_retry') : t('link_expired')}
            </Typography>
            <BankGrid banks={reissueBanks} disabled={reissuing} onChange={(code) => void reissueDeeplink(code)} />
            {reissuing ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                <CircularProgress size={12} color="inherit" /> {t('issuing')}
              </Typography>
            ) : null}
          </Stack>
        )}

        <Box sx={{ bgcolor: 'grey.100', borderRadius: '12px', px: 1.5, py: 1.25 }}>
          <Typography variant="caption" sx={{ display: 'block', fontWeight: 600 }}>
            {t('app_preset', undefined, { bank: bankName })}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {isOmiseMobile ? t('omise_payee') : ''}{t('back_auto')}
          </Typography>
        </Box>

        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
            {polling ? (
              <Box
                component="span"
                sx={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  bgcolor: 'primary.main',
                  '@keyframes liffPulse': { '0%, 100%': { opacity: 1 }, '50%': { opacity: 0.3 } },
                  animation: 'liffPulse 1.4s ease-in-out infinite',
                  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
                }}
              />
            ) : null}
            {polling ? t('waiting_bank') : t('auto_stopped')}
          </Typography>
          <Button size="small" variant="outlined" color="inherit" onClick={recheck}>{t('check_status')}</Button>
        </Stack>

        {canOpen && otherBanks.length > 0 && (
          <>
            <Divider />
            <LiffLabel>{t('change_bank')}</LiffLabel>
            <BankGrid banks={otherBanks} size="small" disabled={reissuing} onChange={(code) => void reissueDeeplink(code)} />
          </>
        )}

        {error && <Alert severity="error">{error}</Alert>}
      </LiffSection>
    );
  }

  // ── Waiting for the shop to review ──
  if (status === 'awaiting_verification') {
    const lateText = lateOutcome ? LATE_SLIP_TEXT[lateOutcome] : null;
    return (
      <LiffSection title={t('title')}>
        {lateText ? (
          <Alert severity={lateText.severity}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>{t(lateText.title)}</Typography>
            <Typography variant="caption">{t(lateText.detail)}</Typography>
          </Alert>
        ) : (
          <Alert severity="warning">
            <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('slip_review_title')}</Typography>
            <Typography variant="caption">{t('slip_review_detail', undefined, { amount: moneyLabel(amount, t) })}</Typography>
          </Alert>
        )}
        {state.slip?.image_url && (
          <Box
            component="img"
            src={state.slip.image_url}
            alt={t('slip_alt')}
            sx={{ display: 'block', mx: 'auto', maxHeight: 208, maxWidth: '100%', borderRadius: '12px', border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}
          />
        )}
        <Button variant="outlined" fullWidth onClick={recheck}>{t('check_status_again')}</Button>
        {pollCount >= SLIP_MAX_POLLS && (
          <Typography variant="caption" sx={{ color: 'warning.dark' }}>{t('auto_stopped_above')}</Typography>
        )}
      </LiffSection>
    );
  }

  // ── pending_payment / rejected: show the QR and the upload form ──
  const payeeRows = state.payee
    ? [
        ...(state.payee.promptpay_display_name ? [{ label: t('payee'), value: state.payee.promptpay_display_name }] : []),
        ...(state.payee.promptpay_masked ? [{ label: 'PromptPay', value: state.payee.promptpay_masked }] : []),
        ...(state.payee.bank_name && state.payee.bank_account_no
          ? [{ label: t('account'), value: `${state.payee.bank_name} ${state.payee.bank_account_no}` }]
          : []),
        ...(state.payee.bank_account_name ? [{ label: t('account_name'), value: state.payee.bank_account_name }] : []),
      ]
    : [];
  return (
    <LiffSection title={t('title')}>
      {status === 'rejected' && (
        <Alert severity="error">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('slip_rejected_title')}</Typography>
          {state.payment_reject_reason && <Typography variant="caption" sx={{ display: 'block' }}>{t('reason', undefined, { reason: state.payment_reject_reason })}</Typography>}
          <Typography variant="caption">{t('upload_again')}</Typography>
        </Alert>
      )}

      {amountBlock}

      {countdown.urgent && (
        <Alert severity="warning">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('urgent_title')}</Typography>
          <Typography variant="caption">{t('urgent_detail')}</Typography>
        </Alert>
      )}
      {countdown.expired && (
        <Alert severity="error">
          <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('countdown_expired')}</Typography>
          <Typography variant="caption">{t('expired_detail')}</Typography>
        </Alert>
      )}

      {state.qr_image_url && (
        <Stack alignItems="center" spacing={1}>
          <Box
            component="img"
            src={state.qr_image_url}
            alt="PromptPay QR"
            sx={{ width: 224, height: 224, maxWidth: '100%', borderRadius: '16px', border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}
          />
          <Typography variant="caption" color="text.secondary">{t('scan_hint')}</Typography>
        </Stack>
      )}

      {payeeRows.length > 0 && (
        <Box sx={{ bgcolor: 'grey.100', borderRadius: '12px', px: 1.5, py: 1.25 }}>
          <KeyValueList rows={payeeRows} dense />
        </Box>
      )}

      <Divider />
      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>{t('upload_title')}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
        <TextField
          label={t('amount_optional')}
          type="number"
          placeholder={String(amount)}
          value={amountClaimed}
          onChange={(e) => setAmountClaimed(e.target.value)}
          slotProps={{ htmlInput: { inputMode: 'decimal' }, inputLabel: { shrink: true } }}
        />
        <TextField
          label={t('time_optional')}
          type="datetime-local"
          value={transferredAt}
          onChange={(e) => setTransferredAt(e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
        />
      </Box>

      <input
        ref={fileRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={onFileChange}
        disabled={uploading}
      />
      <Button
        variant="contained"
        size="large"
        fullWidth
        disabled={uploading}
        startIcon={uploading ? <CircularProgress size={16} color="inherit" /> : <UploadRoundedIcon />}
        onClick={() => fileRef.current?.click()}
      >
        {uploading ? t('uploading') : t('pick_slip')}
      </Button>
      <Typography variant="caption" color="text.disabled">{t('file_hint')}</Typography>

      {error && <Alert severity="error">{error}</Alert>}
    </LiffSection>
  );
}

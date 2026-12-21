'use client';

import { ChangeEvent, useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, LinearProgress, Stack, Typography } from '@mui/material';
import CardMembershipRoundedIcon from '@mui/icons-material/CardMembershipRounded';
import { useToast } from '@/components/ui/toast';
import { LiffSection, OptionCard } from '@/components/line/liff-ui';
import { formatDateDMY } from '@/lib/utils/date-format';
import { formatDate, formatMoney } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { LiffOwnedPackage, LiffPackagesView, ShopPackagesPublic } from '@/lib/packages/liff-view';
import {
  packageStatusLabel,
  formatPackageMinutes,
  packageChargeFor,
  packageCoversService,
  usageWindowsLabel,
  type PackageQueue,
} from '@/lib/packages/rules';

export type LiffMyPackage = LiffOwnedPackage;
export type LiffCatalogPackage = ShopPackagesPublic['catalog'][number];
export type LiffPackagesData = LiffPackagesView;

/**
 * Package section data. Built from what the page already loads — `base` =
 * `composeLiffPackages(/meta packages, /me packages)` — so opening LIFF makes
 * no package request. `reload()` asks `/packages` once, only after the
 * customer did something (bought, sent a slip, booked with a package); the
 * fresh copy wins until `base` changes again (next /me).
 */
export function useLiffPackages(shopKey: string, lineUserId: string, getIdToken: () => string, base: LiffPackagesView | null) {
  const [fresh, setFresh] = useState<LiffPackagesView | null>(null);
  useEffect(() => {
    setFresh(null);
  }, [base]);
  const reload = useCallback(async () => {
    if (!lineUserId) return;
    try {
      const res = await fetch(`/api/public/shop/${shopKey}/packages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ line_user_id: lineUserId, id_token: getIdToken() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setFresh(json.data as LiffPackagesView);
    } catch {
      // Packages are optional on this page; booking still works without them.
    }
    // getIdToken reads the live SDK token; it is not a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopKey, lineUserId]);
  return { data: fresh ?? base, reload };
}

/** A package that can pay for this order, with the minutes it would take. */
export type PackageChoice = { pkg: LiffMyPackage; minutes: number; enough: boolean; covered: boolean };

/**
 * Which of the caller's packages could pay for the order being built.
 *
 * @param mine - Caller's packages.
 * @param serviceId - Chosen service.
 * @param queues - Picked slots.
 */
export function packageChoicesFor(mine: readonly LiffMyPackage[], serviceId: string, queues: PackageQueue[]): PackageChoice[] {
  if (queues.length === 0) return [];
  return mine
    .filter((p) => p.usable && packageCoversService(p.service_ids, serviceId))
    .map((pkg) => {
      const charge = packageChargeFor(pkg.usage_windows ?? [], queues);
      const minutes = charge.ok ? charge.minutes : 0;
      return { pkg, minutes, covered: charge.ok, enough: charge.ok && minutes <= pkg.remaining_minutes };
    });
}

/**
 * "ชำระด้วยแพ็กเกจ" block on the LIFF booking step. Selecting one sends
 * `customer_package_id` with `/book` (no money is collected).
 */
export function LiffPackagePayPicker({
  choices,
  selectedId,
  onSelect,
}: {
  choices: PackageChoice[];
  selectedId: string;
  onSelect: (id: string) => void;
}) {
  const { t, lang } = useTranslation('liffPay');
  if (choices.length === 0) return null;
  return (
    <LiffSection title={t('pkg_pay_title')}>
      {choices.map((c) => (
        <OptionCard
          key={c.pkg.id}
          icon={<CardMembershipRoundedIcon />}
          title={c.pkg.name}
          subtitle={
            !c.covered
              ? t('pkg_not_covered')
              : !c.enough
                ? t('pkg_not_enough', undefined, { need: formatPackageMinutes(c.minutes, lang), left: formatPackageMinutes(c.pkg.remaining_minutes, lang) })
                : t('pkg_use', undefined, { use: formatPackageMinutes(c.minutes, lang), left: formatPackageMinutes(c.pkg.remaining_minutes - c.minutes, lang) })
          }
          selected={selectedId === c.pkg.id}
          disabled={!c.enough}
          onClick={() => onSelect(selectedId === c.pkg.id ? '' : c.pkg.id)}
        />
      ))}
      <Typography variant="caption" color="text.secondary">{t('pkg_tap_again')}</Typography>
    </LiffSection>
  );
}

/**
 * Member tab: the caller's packages (balance, expiry, pay / re-send slip) and
 * the packages the shop sells online (QR + slip, the shop approves).
 */
export function LiffPackagesPanel({
  shopKey,
  lineUserId,
  getIdToken,
  data,
  reload,
}: {
  shopKey: string;
  lineUserId: string;
  getIdToken: () => string;
  data: LiffPackagesData | null;
  reload: () => Promise<void>;
}) {
  const { push } = useToast();
  const { t, lang } = useTranslation('liffPay');
  const [buying, setBuying] = useState('');
  const [uploading, setUploading] = useState('');
  const [openPay, setOpenPay] = useState('');

  if (!data || !data.enabled) return null;

  async function buy(pkg: LiffCatalogPackage) {
    setBuying(pkg.id);
    try {
      const res = await fetch(`/api/public/shop/${shopKey}/packages/buy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package_id: pkg.id, line_user_id: lineUserId, id_token: getIdToken() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return push(json.error ?? t('pkg_buy_failed'), 'error');
      await reload();
      setOpenPay(String(json.data?.id ?? ''));
    } finally {
      setBuying('');
    }
  }

  async function uploadSlip(pkg: LiffMyPackage, e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(pkg.id);
    try {
      const form = new FormData();
      form.set('customer_package_id', pkg.id);
      form.set('line_user_id', lineUserId);
      form.set('id_token', getIdToken());
      form.set('file', file);
      const res = await fetch(`/api/public/shop/${shopKey}/packages/slip`, { method: 'POST', body: form });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return push(json.error ?? t('pkg_slip_failed'), 'error');
      push(t('pkg_slip_sent'));
      setOpenPay('');
      await reload();
    } finally {
      setUploading('');
    }
  }

  const mine = data.mine.filter((p) => p.status !== 'cancelled');

  return (
    <>
      <LiffSection title={t('pkg_mine')} action={mine.length > 0 ? <Chip size="small" variant="outlined" label={`${mine.length}`} /> : undefined}>
        {mine.length === 0 ? <Typography variant="body2" color="text.secondary">{t('pkg_none')}</Typography> : null}
        {mine.map((p) => {
          const payable = ['pending_payment', 'rejected'].includes(p.status);
          const showPay = payable && (openPay === p.id || p.status === 'rejected');
          return (
            <Box key={p.id} sx={{ border: 1, borderColor: 'divider', borderRadius: '16px', p: 1.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                <Typography sx={{ fontWeight: 700 }}>{p.name}</Typography>
                <Chip size="small" color={p.usable ? 'success' : p.status === 'active' ? 'default' : 'warning'} label={p.status === 'active' && !p.usable ? (p.remaining_minutes > 0 ? t('pkg_expired') : t('pkg_used_up')) : packageStatusLabel(p.status, lang)} />
              </Stack>
              {p.status === 'active' ? (
                <>
                  <Typography variant="body2" sx={{ mt: 0.5 }}>
                    {t('pkg_remaining')} <b>{formatPackageMinutes(p.remaining_minutes, lang)}</b> {t('pkg_remaining_of', undefined, { total: formatPackageMinutes(p.total_minutes, lang) })}
                  </Typography>
                  <LinearProgress variant="determinate" value={Math.min(100, (p.remaining_minutes / Math.max(1, p.total_minutes)) * 100)} sx={{ my: 0.75, borderRadius: 4, height: 6 }} />
                  <Typography variant="caption" color="text.secondary" display="block">
                    {p.expires_on ? t('pkg_valid_until', undefined, { date: lang === 'th' ? formatDateDMY(p.expires_on) : formatDate(p.expires_on, lang) }) : t('pkg_no_expiry')} · {usageWindowsLabel(p.usage_windows ?? [], lang)}
                  </Typography>
                </>
              ) : (
                <Typography variant="body2" sx={{ mt: 0.5 }}>{formatPackageMinutes(p.total_minutes, lang)} · {formatMoney(Number(p.price_paid), lang)}</Typography>
              )}
              {p.status === 'awaiting_verification' ? <Alert severity="info" sx={{ mt: 1 }}>{t('pkg_slip_waiting')}</Alert> : null}
              {p.status === 'rejected' && p.reject_reason ? <Alert severity="warning" sx={{ mt: 1 }}>{t('pkg_slip_rejected', undefined, { reason: p.reject_reason })}</Alert> : null}
              {payable && !showPay ? (
                <Button variant="contained" fullWidth sx={{ mt: 1 }} onClick={() => setOpenPay(p.id)}>{t('pkg_pay_or_slip')}</Button>
              ) : null}
              {showPay ? (
                <Stack spacing={1} sx={{ mt: 1 }} alignItems="center">
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>{t('pkg_scan_pay', undefined, { amount: formatMoney(Number(p.price_paid), lang) })}</Typography>
                  {p.qr_image_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.qr_image_url} alt={t('pkg_qr_alt')} style={{ width: 220, height: 220 }} />
                  ) : null}
                  {data.payee ? (
                    <Typography variant="caption" color="text.secondary" textAlign="center">
                      {[data.payee.name, data.payee.promptpay_masked ? t('pkg_promptpay', undefined, { id: data.payee.promptpay_masked }) : '', data.payee.bank_name && data.payee.bank_account_no ? `${data.payee.bank_name} ${data.payee.bank_account_no}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Typography>
                  ) : null}
                  <Button variant="contained" component="label" fullWidth disabled={uploading === p.id}>
                    {uploading === p.id ? t('pkg_sending') : t('pkg_upload_slip')}
                    <input hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void uploadSlip(p, e)} />
                  </Button>
                </Stack>
              ) : null}
            </Box>
          );
        })}
      </LiffSection>

      {data.catalog.length > 0 ? (
        <LiffSection title={t('pkg_buy_title')}>
          {data.needs_member ? <Alert severity="info">{t('pkg_needs_member')}</Alert> : null}
          {!data.can_buy && !data.needs_member ? <Alert severity="info">{t('pkg_buy_at_shop')}</Alert> : null}
          {data.catalog.map((c) => (
            <Box key={c.id} sx={{ border: 1, borderColor: 'divider', borderRadius: '16px', p: 1.5 }}>
              <Stack direction="row" justifyContent="space-between" alignItems="baseline" spacing={1}>
                <Typography sx={{ fontWeight: 700 }}>{c.name}</Typography>
                <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{formatMoney(Number(c.price), lang)}</Typography>
              </Stack>
              <Typography variant="body2">
                {formatPackageMinutes(c.credit_minutes, lang)} · {c.valid_days ? t('pkg_valid_days', undefined, { days: c.valid_days }) : t('pkg_no_expiry')}
              </Typography>
              <Typography variant="caption" color="text.secondary" display="block">{usageWindowsLabel(c.usage_windows ?? [], lang)}</Typography>
              {c.description ? <Typography variant="caption" color="text.secondary" display="block" sx={{ whiteSpace: 'pre-line' }}>{c.description}</Typography> : null}
              {data.can_buy ? (
                <Button variant="outlined" fullWidth sx={{ mt: 1 }} disabled={buying === c.id} onClick={() => void buy(c)}>
                  {buying === c.id ? t('pkg_creating') : t('pkg_buy_this')}
                </Button>
              ) : null}
            </Box>
          ))}
        </LiffSection>
      ) : null}
    </>
  );
}

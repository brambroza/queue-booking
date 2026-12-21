'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Card, CardContent, Divider, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { FNB_OPTIONS_OFF, type FnbOptions } from '@/lib/fnb/options';
import { BESTSELLER_DAYS_CHOICES, BESTSELLER_MIN_QUANTITY, BESTSELLER_TOP, BESTSELLER_TOP_RANGE, BESTSELLER_WINDOW_DAYS, bestsellerRuleTh } from '@/lib/fnb/bestsellers';
import { useTranslation } from '@/lib/i18n/useTranslation';

type Settings = {
  enabled: boolean;
  options: FnbOptions;
  promptpay_ready: boolean;
};

type ServiceOption = { id: string; service_name: string };

/** Minutes before the booked time a paid pre-order goes to the kitchen. */
const LEAD_CHOICES = [10, 15, 20, 30, 45, 60];

/** Request field of each switch, as `/api/fnb-settings` names them. */
type PatchBody = Partial<{
  fnb_preorder_enabled: boolean;
  fnb_pickup_enabled: boolean;
  fnb_pickup_service_id: string | null;
  fnb_pay_enabled: boolean;
  fnb_preorder_require_prepay: boolean;
  fnb_preorder_lead_minutes: number;
  fnb_photo_menu_enabled: boolean;
  fnb_order_at_booking_enabled: boolean;
  fnb_auto_bestseller_enabled: boolean;
  fnb_bestseller_top: number;
  fnb_bestseller_days: number;
}>;

type Props = {
  /** F&B itself is on (plan allows and the main switch is on). The card is hidden otherwise. */
  masterOn: boolean;
};

/**
 * Portal: the optional F&B switches — pre-order for a booked table, pre-order
 * for pickup, pay the food bill in LIFF. Every one is off until the owner
 * turns it on, and the shop runs the standard flow (order after check-in, pay
 * at the counter) until then.
 *
 * Each change is saved on the spot and reverted when the server refuses it.
 */
export function FnbOptionsCard({ masterOn }: Props) {
  const { t, lang } = useTranslation('portalOps');
  const { push } = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [services, setServices] = useState<ServiceOption[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [resSettings, resServices] = await Promise.all([
      fetch('/api/fnb-settings', { cache: 'no-store' }),
      fetch('/api/services?page_size=100&active=true', { cache: 'no-store' }),
    ]);
    if (resSettings.ok) {
      const json = await resSettings.json();
      setSettings({
        enabled: Boolean(json.data?.enabled),
        options: (json.data?.options as FnbOptions | undefined) ?? FNB_OPTIONS_OFF,
        promptpay_ready: Boolean(json.data?.promptpay_ready),
      });
    }
    if (resServices.ok) {
      const json = await resServices.json();
      setServices(((json.data ?? []) as ServiceOption[]).map((s) => ({ id: s.id, service_name: s.service_name })));
    }
  }, []);

  useEffect(() => {
    if (masterOn) void load();
  }, [masterOn, load]);

  /** Save one change; on refusal show why and reload what is really stored. */
  async function save(body: PatchBody) {
    if (saving) return;
    setSaving(true);
    const res = await fetch('/api/fnb-settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) push((json as { error?: string; message?: string }).error ?? (json as { message?: string }).message ?? t('fnb_save_settings_failed'), 'error');
    await load();
  }

  if (!masterOn || !settings) return null;
  const o = settings.options;
  const bestsellerTop = o.bestsellerTop ?? BESTSELLER_TOP;
  const bestsellerDays = o.bestsellerDays ?? BESTSELLER_WINDOW_DAYS;
  // A stored value outside the offered list (set another way) still shows as itself.
  const dayChoices = BESTSELLER_DAYS_CHOICES.includes(bestsellerDays) ? BESTSELLER_DAYS_CHOICES : [...BESTSELLER_DAYS_CHOICES, bestsellerDays].sort((a, b) => a - b);

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" fontWeight={600}>{t('fnbo_title')}</Typography>
        <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.5 }}>
          {t('fnbo_intro')}
        </Typography>

        <Stack spacing={1.5} divider={<Divider flexItem />}>
          <div>
            <FormControlLabel
              control={<Switch checked={o.photoMenu} disabled={saving} onChange={(e) => void save({ fnb_photo_menu_enabled: e.target.checked })} />}
              label={t('fnbo_photo')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {t('fnbo_photo_hint')}
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={<Switch checked={o.autoBestseller} disabled={saving} onChange={(e) => void save({ fnb_auto_bestseller_enabled: e.target.checked })} />}
              label={t('fnbo_auto_best')}
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1.25 }}>
              {t('fnbo_auto_best_hint', undefined, { rule: lang === 'th' ? bestsellerRuleTh(bestsellerTop, bestsellerDays) : t('fnbo_best_rule', undefined, { top: bestsellerTop, days: bestsellerDays, min: BESTSELLER_MIN_QUANTITY }) })}
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                select
                size="small"
                label={t('fnbo_best_top')}
                value={bestsellerTop}
                disabled={saving}
                onChange={(e) => void save({ fnb_bestseller_top: Number(e.target.value) })}
                sx={{ minWidth: 180 }}
              >
                {Array.from({ length: BESTSELLER_TOP_RANGE.max - BESTSELLER_TOP_RANGE.min + 1 }, (_, i) => BESTSELLER_TOP_RANGE.min + i).map((n) => (
                  <MenuItem key={n} value={n}>{t('fnbo_n_items', undefined, { n })}</MenuItem>
                ))}
              </TextField>
              <TextField
                select
                size="small"
                label={t('fnbo_best_days')}
                value={bestsellerDays}
                disabled={saving}
                onChange={(e) => void save({ fnb_bestseller_days: Number(e.target.value) })}
                sx={{ minWidth: 180 }}
              >
                {dayChoices.map((n) => (
                  <MenuItem key={n} value={n}>{t('n_days', undefined, { n })}</MenuItem>
                ))}
              </TextField>
            </Stack>
          </div>

          <div>
            <FormControlLabel
              control={<Switch checked={o.preorderEnabled} disabled={saving} onChange={(e) => void save({ fnb_preorder_enabled: e.target.checked })} />}
              label={t('fnbo_preorder')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {t('fnbo_preorder_hint')}
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={Boolean(o.orderAtBooking) && (o.preorderEnabled || o.pickupEnabled)}
                  disabled={saving || !(o.preorderEnabled || o.pickupEnabled)}
                  onChange={(e) => void save({ fnb_order_at_booking_enabled: e.target.checked })}
                />
              }
              label={t('fnbo_at_booking')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {t('fnbo_at_booking_hint')}
            </Typography>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.pickupEnabled}
                  disabled={saving || (!o.pickupEnabled && !o.pickupServiceId)}
                  onChange={(e) => void save({ fnb_pickup_enabled: e.target.checked })}
                />
              }
              label={t('fnbo_pickup')}
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              {t('fnbo_pickup_hint')}
            </Typography>
            <TextField
              select
              size="small"
              fullWidth
              label={t('fnbo_pickup_service')}
              value={o.pickupServiceId ?? ''}
              disabled={saving}
              onChange={(e) => void save({ fnb_pickup_service_id: e.target.value || null })}
            >
              <MenuItem value="">{t('not_selected')}</MenuItem>
              {services.map((s) => (
                <MenuItem key={s.id} value={s.id}>{s.service_name}</MenuItem>
              ))}
            </TextField>
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.payEnabled}
                  disabled={saving || (!o.payEnabled && !settings.promptpay_ready)}
                  onChange={(e) => void save({ fnb_pay_enabled: e.target.checked })}
                />
              }
              label={t('fnbo_pay')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {t('fnbo_pay_hint')}
            </Typography>
            {!settings.promptpay_ready ? (
              <Alert severity="info" sx={{ mt: 1 }}>{t('fnbo_pay_need_promptpay')}</Alert>
            ) : null}
          </div>

          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={o.requirePrepay && o.payEnabled}
                  disabled={saving || !o.payEnabled}
                  onChange={(e) => void save({ fnb_preorder_require_prepay: e.target.checked })}
                />
              }
              label={t('fnbo_prepay')}
            />
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              {t('fnbo_prepay_hint')}
            </Typography>
            <TextField
              select
              size="small"
              label={t('fnbo_lead')}
              value={LEAD_CHOICES.includes(o.leadMinutes) ? o.leadMinutes : ''}
              disabled={saving}
              onChange={(e) => void save({ fnb_preorder_lead_minutes: Number(e.target.value) })}
              sx={{ minWidth: 260 }}
            >
              {LEAD_CHOICES.includes(o.leadMinutes) ? null : <MenuItem value="">{t('n_minutes', undefined, { n: o.leadMinutes })}</MenuItem>}
              {LEAD_CHOICES.map((n) => (
                <MenuItem key={n} value={n}>{t('n_minutes', undefined, { n })}</MenuItem>
              ))}
            </TextField>
          </div>
        </Stack>
      </CardContent>
    </Card>
  );
}

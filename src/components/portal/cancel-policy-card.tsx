'use client';

import { useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, Chip, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useConfirm } from '@/components/ui/confirm-dialog';
import {
  CANCEL_CUTOFF_PRESETS,
  DEFAULT_CANCEL_CUTOFF_HOURS,
  MAX_CANCEL_CUTOFF_HOURS,
  cancelDeadlineMs,
  formatCancelDeadline,
  normalizeCutoffHours,
} from '@/lib/booking/cancel-policy';

/** Example queue used in the card's preview line. */
const EXAMPLE_DATE = '2026-01-15';
const EXAMPLE_TIME = '18:00';

/**
 * Owner card on /portal/payment-settings#cancel-policy: switch the shop's
 * cancellation policy on / off and set how many hours before the queue a
 * customer must cancel to get the value back (paid queue → store credit,
 * package → minutes). Saved through `PATCH /api/shop-display-settings`.
 *
 * Off (default) = cancelling behaves as it always did. Before migration
 * 202612090001 the card says the feature is not ready and saves nothing.
 */
export function CancelPolicyCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalForms');
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [savedHours, setSavedHours] = useState(DEFAULT_CANCEL_CUTOFF_HOURS);
  const [hoursText, setHoursText] = useState(String(DEFAULT_CANCEL_CUTOFF_HOURS));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch('/api/shop-display-settings', { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) return setLoadError(true);
        const hours = normalizeCutoffHours(json.data?.cancel_cutoff_hours);
        setReady(json.data?.cancel_policy_ready === true);
        setEnabled(json.data?.cancel_policy_enabled === true);
        setSavedHours(hours);
        setHoursText(String(hours));
      } catch {
        if (alive) setLoadError(true);
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const typed = hoursText.trim();
  const hoursValid = /^\d{1,3}$/.test(typed) && Number(typed) <= MAX_CANCEL_CUTOFF_HOURS;
  const hours = hoursValid ? Number(typed) : savedHours;
  const dirty = hoursValid && hours !== savedHours;
  const exampleDeadline = formatCancelDeadline(cancelDeadlineMs(EXAMPLE_DATE, EXAMPLE_TIME, hours), EXAMPLE_DATE, lang);

  /**
   * Write the policy keys; on failure nothing local changes.
   * @param patch - Keys for `PATCH /api/shop-display-settings`.
   * @returns true when saved.
   */
  async function save(patch: { cancel_policy_enabled?: boolean; cancel_cutoff_hours?: number }): Promise<boolean> {
    setSaving(true);
    try {
      const res = await fetch('/api/shop-display-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? t('cp_save_failed'), 'error');
        return false;
      }
      if (patch.cancel_policy_enabled !== undefined) setEnabled(patch.cancel_policy_enabled);
      if (patch.cancel_cutoff_hours !== undefined) {
        setSavedHours(patch.cancel_cutoff_hours);
        setHoursText(String(patch.cancel_cutoff_hours));
      }
      push(t('cp_saved'));
      return true;
    } catch {
      push(t('cp_save_failed'), 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  /** Turning the policy on changes what customers get back, so the owner confirms the terms first. */
  async function onToggle(next: boolean) {
    if (!next) {
      const ok = await confirm({
        tone: 'warning',
        title: t('cp_off_title'),
        description: t('cp_off_desc'),
        confirmLabel: t('cp_off_confirm'),
        cancelLabel: t('cp_off_cancel'),
      });
      if (ok) await save({ cancel_policy_enabled: false });
      return;
    }
    const ok = await confirm({
      tone: 'primary',
      title: t('cp_on_title'),
      description: t('cp_on_desc', undefined, { hours }),
      confirmLabel: t('cp_on_confirm'),
    });
    if (ok) await save({ cancel_policy_enabled: true, ...(dirty ? { cancel_cutoff_hours: hours } : {}) });
  }

  return (
    <Card id="cancel-policy">
      <CardContent>
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
            <div>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{t('cp_title')}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t('cp_subtitle')}
              </Typography>
            </div>
            <FormControlLabel
              sx={{ m: 0 }}
              control={<Switch checked={enabled} disabled={!loaded || !ready || saving} onChange={(e) => void onToggle(e.target.checked)} />}
              label={enabled ? t('on') : t('off')}
              labelPlacement="start"
            />
          </Stack>

          {loaded && loadError ? <Alert severity="error">{t('load_settings_failed')}</Alert> : null}
          {loaded && !loadError && !ready ? (
            <Alert severity="info">{t('cp_not_ready')}</Alert>
          ) : null}

          {loaded && ready ? (
            <>
              <div>
                <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>{t('cp_cutoff_label')}</Typography>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  {CANCEL_CUTOFF_PRESETS.map((preset) => (
                    <Chip
                      key={preset}
                      label={t('hours_short', undefined, { n: preset })}
                      color={hours === preset ? 'primary' : 'default'}
                      variant={hours === preset ? 'filled' : 'outlined'}
                      onClick={() => setHoursText(String(preset))}
                    />
                  ))}
                  <TextField
                    id="cancel-cutoff-hours"
                    size="small"
                    label={t('cp_custom_hours')}
                    value={hoursText}
                    onChange={(e) => setHoursText(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                    error={!hoursValid}
                    helperText={!hoursValid ? t('cp_hours_range', undefined, { max: MAX_CANCEL_CUTOFF_HOURS }) : undefined}
                    slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    sx={{ width: 150 }}
                  />
                  <Button variant="contained" disabled={!dirty || saving} onClick={() => void save({ cancel_cutoff_hours: hours })}>
                    {t('cp_save_hours')}
                  </Button>
                </Stack>
              </div>

              <Alert severity={enabled ? 'success' : 'info'} icon={false}>
                <Typography variant="body2">
                  <b>{t('cp_in_time_label')}</b> {t('cp_in_time_text')}
                </Typography>
                <Typography variant="body2">
                  <b>{t('cp_late_label')}</b> {t('cp_late_text')}
                </Typography>
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {hours === 0
                    ? t('cp_example_until_start', undefined, { time: EXAMPLE_TIME })
                    : t('cp_example_before', undefined, { time: EXAMPLE_TIME, deadline: exampleDeadline })}
                </Typography>
              </Alert>

              <Typography variant="caption" color="text.secondary">
                {enabled
                  ? t('cp_note_on')
                  : t('cp_note_off')}
              </Typography>
            </>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

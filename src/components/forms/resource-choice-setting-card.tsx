'use client';

import { ChangeEvent, useEffect, useState } from 'react';
import { Card, CardContent, Divider, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';

/** Shop flags on /portal/resources that change how LIFF shows the resource picker. */
type ResourceFlags = {
  require_resource_choice: boolean;
  show_resource_capacity: boolean;
  liff_show_multi_pick_hint: boolean;
  liff_show_price_bands: boolean;
  liff_show_consecutive_discount: boolean;
};

/** Which LIFF texts exist at all — a switch is shown only when its feature is on. */
type HintFeatures = { multi_pick_hint: boolean; price_bands: boolean; consecutive_discount: boolean };

/** Helper lines under the LIFF time grid; each switch hides one line (display only). */
const HINT_SWITCHES: { key: ResourceFlagKey; feature: keyof HintFeatures; labelKey: string; exampleKey: string }[] = [
  { key: 'liff_show_multi_pick_hint', feature: 'multi_pick_hint', labelKey: 'rc_hint_multi', exampleKey: 'rc_hint_multi_ex' },
  { key: 'liff_show_price_bands', feature: 'price_bands', labelKey: 'rc_hint_bands', exampleKey: 'rc_hint_bands_ex' },
  { key: 'liff_show_consecutive_discount', feature: 'consecutive_discount', labelKey: 'rc_hint_discount', exampleKey: 'rc_hint_discount_ex' },
];

type ResourceFlagKey = keyof ResourceFlags;

/**
 * Shop switches on /portal/resources:
 * - hide the LIFF "ไม่ระบุสนาม / ผู้ให้บริการ" option so customers must pick a resource;
 * - show / hide the "N ที่นั่ง" text on LIFF resource cards (default shown);
 * - show / hide each helper line under the LIFF time grid (multi-pick hint,
 *   price bands, consecutive discount — default shown, display only).
 *   A text switch is shown only when its feature is on (multi-pick enabled,
 *   a price rule, a consecutive discount); none on = the whole group is hidden.
 * Each switch saves on toggle through `/api/shop-display-settings` (same pattern as
 * the switches on /portal/services) and reverts when the server refuses.
 *
 * @param props.refreshKey - Bump to reload (e.g. after prices are saved on this page).
 */
export function ResourceChoiceSettingCard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t: tr } = useTranslation('portalCatalog');
  const { push } = useToast();
  const [flags, setFlags] = useState<ResourceFlags>({
    require_resource_choice: false,
    show_resource_capacity: true,
    liff_show_multi_pick_hint: true,
    liff_show_price_bands: true,
    liff_show_consecutive_discount: true,
  });
  const [features, setFeatures] = useState<HintFeatures>({ multi_pick_hint: false, price_bands: false, consecutive_discount: false });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState<ResourceFlagKey | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const res = await fetch('/api/shop-display-settings', { cache: 'no-store' });
        const json = await res.json();
        if (alive && res.ok) {
          setFlags({
            require_resource_choice: json.data?.require_resource_choice === true,
            show_resource_capacity: json.data?.show_resource_capacity !== false,
            liff_show_multi_pick_hint: json.data?.liff_show_multi_pick_hint !== false,
            liff_show_price_bands: json.data?.liff_show_price_bands !== false,
            liff_show_consecutive_discount: json.data?.liff_show_consecutive_discount !== false,
          });
          setFeatures({
            multi_pick_hint: json.data?.hint_features?.multi_pick_hint === true,
            price_bands: json.data?.hint_features?.price_bands === true,
            consecutive_discount: json.data?.hint_features?.consecutive_discount === true,
          });
        }
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  const visibleHints = HINT_SWITCHES.filter((h) => features[h.feature]);

  /**
   * Commit one switch straight away; revert on failure so the UI never lies.
   * @param key - Flag to write.
   * @param next - New value.
   */
  async function onToggle(key: ResourceFlagKey, next: boolean) {
    setFlags((f) => ({ ...f, [key]: next }));
    setSaving(key);
    try {
      const res = await fetch('/api/shop-display-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: next }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFlags((f) => ({ ...f, [key]: !next }));
        push(json.error ?? tr('setting_save_failed'), 'error');
        return;
      }
      push(tr('setting_saved'));
    } catch {
      setFlags((f) => ({ ...f, [key]: !next }));
      push(tr('setting_save_failed'), 'error');
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <CardContent>
        <Stack spacing={2} divider={<Divider flexItem />}>
          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={flags.require_resource_choice}
                  disabled={!loaded || saving !== null}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => void onToggle('require_resource_choice', e.target.checked)}
                />
              }
              label={tr('rc_require')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {tr('rc_require_hint')}
            </Typography>
          </div>
          <div>
            <FormControlLabel
              control={
                <Switch
                  checked={flags.show_resource_capacity}
                  disabled={!loaded || saving !== null}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => void onToggle('show_resource_capacity', e.target.checked)}
                />
              }
              label={tr('rc_capacity')}
            />
            <Typography variant="caption" color="text.secondary" display="block">
              {tr('rc_capacity_hint')}
            </Typography>
          </div>
          {visibleHints.length > 0 ? (
            <div>
              <Typography variant="subtitle2">{tr('rc_hints_title')}</Typography>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                {tr('rc_hints_desc')}
              </Typography>
              {visibleHints.map((h) => (
                <div key={h.key}>
                  <FormControlLabel
                    control={
                      <Switch
                        checked={flags[h.key]}
                        disabled={!loaded || saving !== null}
                        onChange={(e: ChangeEvent<HTMLInputElement>) => void onToggle(h.key, e.target.checked)}
                      />
                    }
                    label={tr(h.labelKey)}
                  />
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ pl: 6, mt: -0.5, mb: 0.5 }}>
                    {tr('rc_example', undefined, { text: tr(h.exampleKey) })}
                  </Typography>
                </div>
              ))}
            </div>
          ) : null}
        </Stack>
      </CardContent>
    </Card>
  );
}

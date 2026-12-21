'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { localeTag } from '@/lib/i18n/format';
import { useUpgrade } from '@/components/subscription/upgrade-provider';
import { useConfirm } from '@/components/ui/confirm-dialog';
import type { SlipAutoMode } from '@/lib/payments/slip/auto-mode';

export interface SlipVerifyProviderView {
  provider: string;
  display_name: string;
  available: boolean;
  enabled: boolean;
  credentials_set: boolean;
  credentials_hint: string | null;
  last_test_at: string | null;
  last_test_ok: boolean | null;
}

export interface SlipVerifyView {
  auto_mode: SlipAutoMode;
  source: 'shop' | 'platform' | 'none';
  provider: string | null;
  plan_locked: boolean;
  plan_code: string | null;
  platform_available: boolean;
  credentials_key_configured: boolean;
  providers: SlipVerifyProviderView[];
}

/** Radio options; `titleKey` / `detailKey` are `portalForms` keys. */
const AUTO_MODE_OPTIONS: { value: SlipAutoMode; titleKey: string; detailKey: string }[] = [
  { value: 'auto_approve', titleKey: 'sv_mode_auto_title', detailKey: 'sv_mode_auto_detail' },
  { value: 'check_only', titleKey: 'sv_mode_check_title', detailKey: 'sv_mode_check_detail' },
  { value: 'off', titleKey: 'sv_mode_off_title', detailKey: 'sv_mode_off_detail' },
];

/** `portalForms` keys of the sign-up steps per vendor. */
const ONBOARDING_KEYS: Record<string, string[]> = {
  easyslip: ['sv_easyslip_step1', 'sv_easyslip_step2', 'sv_easyslip_step3', 'sv_easyslip_step4'],
};

/** Chip that says which key answers slip checks: platform, the shop's own, or none. */
function SourceBadge({ view }: { view: SlipVerifyView }) {
  const { t } = useTranslation('portalForms');
  if (view.source === 'platform') {
    return <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">✓ {t('sv_source_platform')}</span>;
  }
  if (view.source === 'shop') {
    const row = view.providers.find((p) => p.provider === view.provider);
    return (
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
        ✓ {t('sv_source_shop')}{row?.credentials_hint ? ` (…${row.credentials_hint})` : ''}
      </span>
    );
  }
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{t('sv_source_none')}</span>;
}

/**
 * Settings card for the slip verification key. Saves independently of the main
 * payment form; the key is cleared from the input as soon as it is stored.
 */
export function SlipVerifyCard({ view, onSaved }: { view: SlipVerifyView; onSaved: () => void }) {
  const { push } = useToast();
  const { openUpgrade } = useUpgrade();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalForms');
  const vendor = view.providers[0];
  const [autoMode, setAutoMode] = useState<SlipAutoMode>(view.auto_mode);
  const [enabled, setEnabled] = useState(vendor?.enabled ?? false);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => setEnabled(vendor?.enabled ?? false), [vendor?.enabled]);
  useEffect(() => setAutoMode(view.auto_mode), [view.auto_mode]);

  if (!vendor) return null;

  async function save() {
    const modeChanged = autoMode !== view.auto_mode;
    if (modeChanged && autoMode === 'auto_approve') {
      const ok = await confirm({
        tone: 'warning',
        title: t('sv_auto_confirm_title'),
        description: t('sv_auto_confirm_desc'),
        confirmLabel: t('sv_auto_confirm_label'),
      });
      if (!ok) return;
    }

    setSaving(true);
    const body: Record<string, unknown> = { provider: vendor.provider, enabled };
    if (apiKey.trim()) body.credentials = { apiKey: apiKey.trim() };
    if (modeChanged) body.auto_mode = autoMode;
    const res = await fetch('/api/shop-payment-settings/slip-verify', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    setSaving(false);
    if (!res) return push(t('server_unreachable'), 'error');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? t('save_failed'), 'error');
    setApiKey('');
    push(t('sv_saved'));
    onSaved();
  }

  async function testConnection() {
    setTesting(true);
    const res = await fetch('/api/shop-payment-settings/slip-verify/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: vendor.provider }),
    }).catch(() => null);
    setTesting(false);
    if (!res) return push(t('server_unreachable'), 'error');
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return push(json.error ?? t('connect_failed'), 'error');
    push(`${t('sv_connected', undefined, { name: vendor.display_name })}${json.data?.detail ? ` — ${json.data.detail}` : ''}`);
    onSaved();
  }

  const misconfigured = enabled && !vendor.credentials_set && !apiKey.trim();

  return (
    <section id="slip-verify" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5 scroll-mt-24">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-800">{t('sv_title')}</h2>
          <p className="mt-1 text-xs text-slate-500">
            {t('sv_desc')}
          </p>
        </div>
        <SourceBadge view={view} />
      </div>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-slate-800">{t('sv_mode_legend')}</legend>
        {AUTO_MODE_OPTIONS.map((option) => (
          <label
            key={option.value}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
              autoMode === option.value ? 'border-blue-300 bg-blue-50' : 'border-slate-200 bg-white'
            }`}
          >
            <input
              type="radio"
              name="slip-auto-mode"
              className="mt-0.5 h-4 w-4 accent-blue-600"
              checked={autoMode === option.value}
              onChange={() => setAutoMode(option.value)}
            />
            <span>
              <span className="text-sm font-medium text-slate-800">{t(option.titleKey)}</span>
              <span className="mt-0.5 block text-xs text-slate-500">{t(option.detailKey)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {view.source === 'none' && autoMode !== 'off' && !view.plan_locked && view.platform_available && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          {t('sv_no_key')}
        </div>
      )}

      {view.source === 'none' && view.plan_locked && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          <p className="font-medium">{t('sv_plan_locked_title')}</p>
          <p className="mt-1">{t('sv_plan_locked_desc', undefined, { name: vendor.display_name })}</p>
          <button type="button" className="btn-primary mt-2 !py-1 !text-xs" onClick={() => openUpgrade('settings')}>
            {t('sv_view_plans')}
          </button>
        </div>
      )}
      {view.source === 'none' && !view.plan_locked && !view.platform_available && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          {t('sv_platform_unset')}
        </div>
      )}
      {!vendor.available && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          {t('sv_vendor_off')}
        </div>
      )}
      {!view.credentials_key_configured && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {t('sv_no_credentials_key')}
        </div>
      )}
      {misconfigured && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {t('sv_misconfigured')}
        </div>
      )}

      <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 border border-slate-200">
        <input
          id="slip-verify-own-key"
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-blue-600"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <label htmlFor="slip-verify-own-key" className="cursor-pointer">
          <span className="text-sm font-semibold text-slate-800">{t('sv_own_key', undefined, { name: vendor.display_name })}</span>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('sv_own_key_hint')}
          </p>
        </label>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-slate-600">
          {vendor.display_name} API Key
          {vendor.credentials_set && (
            <span className="ml-2 font-normal text-green-600">✓ {t('configured')} {vendor.credentials_hint ? `(…${vendor.credentials_hint})` : ''}</span>
          )}
        </label>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          placeholder={vendor.credentials_set ? t('retype_to_change') : t('sv_key_ph')}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
        <p className="text-xs text-slate-400">
          {t('sv_key_hint')}
          {vendor.last_test_at && (
            <span className={vendor.last_test_ok ? ' text-green-600' : ' text-red-600'}>
              {' '}· {t(vendor.last_test_ok ? 'sv_last_test_ok' : 'sv_last_test_failed', undefined, {
                when: new Date(vendor.last_test_at).toLocaleString(localeTag(lang), { dateStyle: 'short', timeStyle: 'short' }),
              })}
            </span>
          )}
        </p>
      </div>

      <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-700">{t('sv_onboarding_title', undefined, { name: vendor.display_name })}</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {(ONBOARDING_KEYS[vendor.provider] ?? []).map((key) => <li key={key}>{t(key)}</li>)}
        </ol>
      </details>

      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? t('saving') : t('sv_save')}
        </button>
        <button type="button" className="btn-outline" disabled={testing || !vendor.credentials_set} onClick={() => void testConnection()}>
          {testing ? t('testing') : t('test_connection')}
        </button>
      </div>
    </section>
  );
}

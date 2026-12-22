'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';

export interface DeeplinkProviderView {
  provider: string;
  display_name: string;
  available: boolean;
  enabled: boolean;
  environment: 'sandbox' | 'production';
  biller_id: string;
  merchant_name: string;
  session_minutes: number;
  credentials_set: boolean;
  credentials_hint: string | null;
  webhook_url: string | null;
}

interface CredentialField {
  key: string;
  label: string;
  /** `portalForms` key of the placeholder. */
  placeholderKey: string;
}

/** Which secrets each bank needs. Labels mirror the bank portals so owners can copy across. */
const CREDENTIAL_FIELDS: Record<string, CredentialField[]> = {
  scb: [
    { key: 'applicationKey', label: 'Application Key', placeholderKey: 'dl_ph_scb_portal' },
    { key: 'applicationSecret', label: 'Application Secret', placeholderKey: 'dl_ph_scb_portal' },
  ],
  kbank: [
    { key: 'consumerId', label: 'Consumer ID', placeholderKey: 'dl_ph_kbank_portal' },
    { key: 'consumerSecret', label: 'Consumer Secret', placeholderKey: 'dl_ph_kbank_portal' },
    { key: 'partnerId', label: 'Partner ID', placeholderKey: 'dl_ph_kbank_merchant' },
    { key: 'partnerSecret', label: 'Partner Secret', placeholderKey: 'dl_ph_kbank_merchant' },
  ],
};

/** `portalForms` key of the biller field label per bank. */
const BILLER_LABEL_KEY: Record<string, string> = {
  scb: 'dl_biller_scb',
  kbank: 'dl_biller_kbank',
};

/** `portalForms` keys of the sign-up steps per bank. */
const ONBOARDING_KEYS: Record<string, string[]> = {
  scb: ['dl_scb_step1', 'dl_scb_step2', 'dl_scb_step3', 'dl_scb_step4'],
  kbank: ['dl_kbank_step1', 'dl_kbank_step2', 'dl_kbank_step3', 'dl_kbank_step4'],
};

/**
 * Settings card for one bank. Saves independently of the main payment form so a
 * half-filled bank section cannot block saving PromptPay details, and secrets
 * are cleared from the inputs as soon as they are stored.
 */
export function DeeplinkProviderCard({
  view,
  linkSecretConfigured,
  onSaved,
}: {
  view: DeeplinkProviderView;
  linkSecretConfigured: boolean;
  onSaved: () => void;
}) {
  const { push } = useToast();
  const { t } = useTranslation('portalForms');
  const [form, setForm] = useState(view);
  const billerLabel = BILLER_LABEL_KEY[view.provider] ? t(BILLER_LABEL_KEY[view.provider]) : '';
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => setForm(view), [view]);

  const fields = CREDENTIAL_FIELDS[view.provider] ?? [];
  const misconfigured = form.enabled && (!form.biller_id.trim() || !form.credentials_set);

  async function save() {
    setSaving(true);
    const body: Record<string, unknown> = {
      provider: view.provider,
      enabled: form.enabled,
      environment: form.environment,
      biller_id: form.biller_id,
      merchant_name: form.merchant_name,
      session_minutes: form.session_minutes,
    };
    const filled = Object.fromEntries(Object.entries(credentials).filter(([, v]) => v.trim()));
    if (Object.keys(filled).length) body.credentials = filled;

    const res = await fetch('/api/shop-payment-settings/deeplink', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return push(json.error ?? t('save_failed'), 'error');
    setCredentials({});
    push(t('dl_saved', undefined, { name: view.display_name }));
    onSaved();
  }

  async function testConnection() {
    setTesting(true);
    const res = await fetch('/api/shop-payment-settings/deeplink/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: view.provider }),
    });
    const json = await res.json();
    setTesting(false);
    if (!res.ok) return push(json.error ?? t('connect_failed'), 'error');
    push(t('dl_connected', undefined, { name: view.display_name, env: json.data?.environment ?? 'sandbox' }));
  }

  async function copyWebhook() {
    if (!form.webhook_url) return;
    try {
      await navigator.clipboard.writeText(form.webhook_url);
      push(t('dl_webhook_copied'));
    } catch {
      push(t('copy_failed'), 'error');
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-5">
      <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 border border-slate-200">
        <input
          id={`deeplink-toggle-${view.provider}`}
          type="checkbox"
          className="mt-0.5 h-4 w-4 accent-blue-600"
          checked={form.enabled}
          disabled={!view.available}
          onChange={(e) => setForm((s) => ({ ...s, enabled: e.target.checked }))}
        />
        <label htmlFor={`deeplink-toggle-${view.provider}`} className="cursor-pointer">
          <span className="text-sm font-semibold text-slate-800">{t('dl_pay_with', undefined, { name: view.display_name })}</span>
          <p className="mt-0.5 text-xs text-slate-500">
            {t('dl_desc1')}<br />
            {t('dl_desc2')}
          </p>
        </label>
      </div>

      {!view.available && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          {t('dl_unavailable')}
        </div>
      )}
      {!linkSecretConfigured && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {t('dl_no_link_secret')}
        </div>
      )}
      {misconfigured && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {t('dl_misconfigured', undefined, { field: billerLabel })}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">{billerLabel} *</label>
          <input
            className="input"
            value={form.biller_id}
            onChange={(e) => setForm((s) => ({ ...s, biller_id: e.target.value }))}
            placeholder={view.provider === 'scb' ? '0xxxxxxxxxxxxxx' : t('dl_ph_from_bank')}
          />
          <p className="text-xs text-slate-400">{t('dl_biller_hint')}</p>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">{t('dl_merchant_name')}</label>
          <input
            className="input"
            value={form.merchant_name}
            onChange={(e) => setForm((s) => ({ ...s, merchant_name: e.target.value }))}
            placeholder={t('dl_merchant_ph')}
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">{t('dl_environment')}</label>
          <select
            className="input"
            value={form.environment}
            onChange={(e) => setForm((s) => ({ ...s, environment: e.target.value as 'sandbox' | 'production' }))}
          >
            <option value="sandbox">{t('dl_env_sandbox')}</option>
            <option value="production">{t('dl_env_production')}</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">{t('dl_session_minutes')}</label>
          <input
            className="input"
            type="number"
            min={5}
            max={60}
            value={form.session_minutes}
            onChange={(e) => setForm((s) => ({ ...s, session_minutes: Number(e.target.value) || 15 }))}
          />
          <p className="text-xs text-slate-400">{t('dl_session_hint')}</p>
        </div>
      </div>

      <div className="border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold text-slate-800">
          API Credentials
          {form.credentials_set && (
            <span className="ml-2 text-green-600 font-normal">✓ {t('configured')} {form.credentials_hint ? `(…${form.credentials_hint})` : ''}</span>
          )}
        </h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('dl_credentials_hint')}
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {fields.map((f) => (
            <div key={f.key} className="space-y-1">
              <label className="text-xs font-medium text-slate-600">{f.label}</label>
              <input
                className="input"
                type="password"
                autoComplete="new-password"
                placeholder={form.credentials_set ? t('retype_to_change') : t(f.placeholderKey)}
                value={credentials[f.key] ?? ''}
                onChange={(e) => setCredentials((c) => ({ ...c, [f.key]: e.target.value }))}
              />
            </div>
          ))}
        </div>
      </div>

      {form.webhook_url && (
        <div className="border-t border-slate-100 pt-4">
          <h3 className="text-sm font-semibold text-slate-800">{t('dl_webhook_title')}</h3>
          <p className="mt-1 text-xs text-slate-500">{t('dl_webhook_hint')}</p>
          <code className="mt-2 block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 break-all">{form.webhook_url}</code>
          <button type="button" className="btn-outline mt-2 !py-1 !text-xs" onClick={() => void copyWebhook()}>{t('copy')}</button>
        </div>
      )}

      <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        <summary className="cursor-pointer font-medium text-slate-700">{t('dl_onboarding_title')}</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {(ONBOARDING_KEYS[view.provider] ?? []).map((key) => <li key={key}>{t(key)}</li>)}
        </ol>
      </details>

      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className="btn-primary" disabled={saving} onClick={() => void save()}>
          {saving ? t('saving') : t('dl_save', undefined, { name: view.display_name })}
        </button>
        <button type="button" className="btn-outline" disabled={testing || !form.credentials_set} onClick={() => void testConnection()}>
          {testing ? t('testing') : t('test_connection')}
        </button>
      </div>
    </section>
  );
}

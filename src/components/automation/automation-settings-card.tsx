'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { readPaywallDetail, useUpgrade } from '@/components/subscription/upgrade-provider';
import { FOLLOWUP_DELAY_PRESETS } from '@/lib/automation/followup-window';
import { BoldText } from '@/components/line-settings/bold-text';
import { localeTag } from '@/lib/i18n/format';
import type { TranslateParams } from '@/lib/i18n/provider';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { formatBaht, type AutomationSummary } from './automation-types';

/**
 * Label for a follow-up delay preset.
 * @param minutes Delay after the queue is completed.
 * @param t Translator of `portalSettings`.
 */
function delayLabel(minutes: number, t: (key: string, fallback?: string, params?: TranslateParams) => string): string {
  if (minutes >= 1440) return t('auto.delay_next_day');
  if (minutes >= 60) return t('auto.delay_hours', undefined, { n: minutes / 60 });
  return t('auto.delay_minutes', undefined, { n: minutes });
}

/**
 * "ข้อความอัตโนมัติถึงลูกค้า" section of /portal/line-settings: post-service
 * follow-up (every plan) and win-back (Professional+), with the monthly cap
 * that protects the shop's LINE OA message quota.
 */
export function AutomationSettingsCard() {
  const { push } = useToast();
  const { openPaywall, openUpgrade } = useUpgrade();
  const { t, lang } = useTranslation('portalSettings');
  const num = (value: number) => value.toLocaleString(localeTag(lang));
  const [summary, setSummary] = useState<AutomationSummary | null>(null);
  const [form, setForm] = useState<AutomationSummary['settings'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);

  async function load() {
    try {
      const res = await fetch('/api/automation');
      const json = (await res.json().catch(() => ({}))) as { data?: AutomationSummary };
      if (!res.ok || !json.data) {
        setLoadError(true);
        return;
      }
      setSummary(json.data);
      setForm(json.data.settings);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      const res = await fetch('/api/automation', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, google_review_url: form.google_review_url?.trim() || null }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      const paywall = readPaywallDetail(res, json);
      if (paywall) return openPaywall(paywall);
      if (!res.ok) return push(json.error ?? t('save_failed'), 'error');
      push(t('auto.saved'));
      void load();
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <section id="automation" className="mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        {t('auto.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          {t('retry')}
        </button>
      </section>
    );
  }
  if (!summary || !form) {
    return <section id="automation" className="mt-4 h-40 max-w-2xl animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />;
  }

  const locked = !summary.plan.winback_allowed;
  const usedPct = summary.cap.limit > 0 ? Math.min(100, Math.round((summary.cap.used / summary.cap.limit) * 100)) : 100;

  return (
    <section id="automation" className="mt-4 max-w-2xl scroll-mt-20 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-800">{t('auto.title')}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('auto.subtitle')}
        </p>
      </div>

      {!summary.migrated && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('auto.not_ready')}</p>
      )}

      <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            className="mt-1"
            checked={form.followup_enabled}
            onChange={(e) => setForm((s) => (s ? { ...s, followup_enabled: e.target.checked } : s))}
          />
          <span>
            {t('auto.followup_label')}
            <span className="mt-0.5 block text-xs text-slate-500">
              {t('auto.followup_help')}
            </span>
          </span>
        </label>
        {form.followup_enabled && (
          <div className="mt-3 space-y-2 pl-6">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="followup_delay" className="text-xs font-medium text-slate-600">
                {t('auto.send_when')}
              </label>
              <select
                id="followup_delay"
                className="input max-w-[14rem]"
                value={form.followup_delay_minutes}
                onChange={(e) => setForm((s) => (s ? { ...s, followup_delay_minutes: Number(e.target.value) } : s))}
              >
                {FOLLOWUP_DELAY_PRESETS.map((m) => (
                  <option key={m} value={m}>
                    {delayLabel(m, t)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label htmlFor="google_review_url" className="text-xs font-medium text-slate-600">
                {t('auto.review_url')}
              </label>
              <input
                id="google_review_url"
                className="input"
                placeholder="https://g.page/r/.../review"
                value={form.google_review_url ?? ''}
                onChange={(e) => setForm((s) => (s ? { ...s, google_review_url: e.target.value } : s))}
              />
            </div>
          </div>
        )}
      </div>

      <div className={`rounded-lg px-3 py-2 text-sm text-slate-700 ${locked ? 'bg-slate-100' : 'bg-slate-50'}`}>
        <label className={`flex items-start gap-2 ${locked ? 'opacity-60' : ''}`}>
          <input
            type="checkbox"
            className="mt-1"
            disabled={locked}
            checked={form.winback_enabled && !locked}
            onChange={(e) => setForm((s) => (s ? { ...s, winback_enabled: e.target.checked } : s))}
          />
          <span>
            {t('auto.winback_label')} {locked && <span className="ml-1 rounded bg-slate-200 px-1.5 py-0.5 text-[11px]">Professional</span>}
            <span className="mt-0.5 block text-xs text-slate-500">
              {t('auto.winback_help')}
            </span>
          </span>
        </label>
        {summary.preview.overdue > 0 && (
          <p className="mt-2 pl-6 text-xs text-slate-700">
            <BoldText text={t('auto.preview', undefined, { overdue: summary.preview.overdue, reachable: summary.preview.reachable, baht: formatBaht(summary.preview.estimatedBaht) })} />
          </p>
        )}
        {locked ? (
          <div className="mt-2 pl-6">
            <button type="button" className="btn-outline" onClick={() => openUpgrade('automation')}>
              {t('auto.ask_pro')}
            </button>
          </div>
        ) : (
          form.winback_enabled && (
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
              <label htmlFor="winback_default_days" className="text-xs font-medium text-slate-600">
                {t('auto.default_days')}
              </label>
              <input
                id="winback_default_days"
                type="number"
                min={7}
                max={365}
                className="input max-w-[6rem]"
                value={form.winback_default_days}
                onChange={(e) => setForm((s) => (s ? { ...s, winback_default_days: Number(e.target.value) } : s))}
              />
              <span className="text-xs text-slate-600">{t('auto.days')}</span>
            </div>
          )
        )}
      </div>

      <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="automation_monthly_cap" className="text-xs font-medium text-slate-600">
            {t('auto.cap_label')}
          </label>
          <input
            id="automation_monthly_cap"
            type="number"
            min={0}
            max={100000}
            className="input max-w-[7rem]"
            value={form.automation_monthly_cap}
            onChange={(e) => setForm((s) => (s ? { ...s, automation_monthly_cap: Number(e.target.value) } : s))}
          />
          <span className="text-xs text-slate-600">{t('auto.messages')}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
          <div className={`h-full ${usedPct >= 90 ? 'bg-rose-500' : 'bg-emerald-500'}`} style={{ width: `${usedPct}%` }} />
        </div>
        <p className="text-xs text-slate-500">
          {t('auto.cap_used', undefined, { used: num(summary.cap.used), limit: num(summary.cap.limit) })}
          {summary.cap.starter_ceiling && ` ${t('auto.cap_starter')}`}
          {summary.roi.total.converted > 0 &&
            ` · ${t('auto.cap_roi', undefined, { count: summary.roi.total.converted, baht: formatBaht(summary.roi.total.revenue) })}`}
        </p>
      </div>

      <button type="button" className="btn-primary" disabled={saving || !summary.migrated} onClick={() => void save()}>
        {saving ? t('saving') : t('auto.save')}
      </button>
    </section>
  );
}

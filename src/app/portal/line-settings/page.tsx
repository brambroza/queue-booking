'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { PageShell } from '@/components/ui/page-shell';
import { AutomationSettingsCard } from '@/components/automation/automation-settings-card';
import { CustomerGuideCard } from '@/components/line-settings/customer-guide-card';
import { OwnerLineCard } from '@/components/line-settings/owner-line-card';
import { PriceCardSettingsCard } from '@/components/line-settings/price-card-settings-card';
import { PlatformLineLinksCard } from '@/components/line-settings/platform-line-links-card';
import { LineQuotaCard } from '@/components/line-settings/line-quota-card';
import { LiffAutoCard } from '@/components/line-settings/liff-auto-card';
import { LiffThemeCard } from '@/components/line-settings/liff-theme-card';
import { WebhookAutoStatus, type WebhookAutoResult } from '@/components/line-settings/webhook-auto-status';
import { useToast } from '@/components/ui/toast';
import { track } from '@/lib/analytics/track';
import { BoldText } from '@/components/line-settings/bold-text';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { REMINDER_MINUTES_DEFAULT, REMINDER_PRESETS, reminderLeadLabel } from '@/lib/line/booking-reminder';

type ConnectionCheck = { key: string; ok: boolean; message: string };

/** Base URL of the app, shown in the links the owner pastes into the LINE Developers Console. */
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://queuebooking.com';

/** LINE OA of the admin team: a shop adds it as a friend and asks for help with the LINE setup. */
const ADMIN_LINE_FRIEND_URL = 'https://lin.ee/UE1TqpE';

/** `/portal/line-settings`: LINE OA connection, bot switches, reminders and the cards below them. */
export default function LineSettingsPage() {
  const { push } = useToast();
  const { t, lang } = useTranslation('portalSettings');
  /** Translator for the load effect (never a dependency). */
  const tRef = useRef(t);
  tRef.current = t;
  const [form, setForm] = useState({
    line_channel_access_token: '',
    line_channel_secret: '',
    liff_id: '',
    liff_id_login_shop: '',
    auto_reply_enabled: true,
    booking_echo_enabled: true,
    fallback_reply_enabled: true,
    check_queue_reply_enabled: false,
    reminder_enabled: false,
    reminder_minutes: REMINDER_MINUTES_DEFAULT as number,
    shop_key: '',
  });
  const [checks, setChecks] = useState<ConnectionCheck[] | null>(null);
  const [testing, setTesting] = useState(false);
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookResult, setWebhookResult] = useState<WebhookAutoResult | null>(null);
  /** Bumped after a passing connection test so the guide card re-reads the LINE id. */
  const [guideKey, setGuideKey] = useState(0);

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/line-settings');
      const json = await res.json();
      if (!res.ok) return push(json.error ?? tRef.current('load_failed'), 'error');
      setForm({
        line_channel_access_token: json.data.line_channel_access_token ?? '',
        line_channel_secret: json.data.line_channel_secret ?? '',
        liff_id: json.data.liff_id ?? '',
        liff_id_login_shop: json.data.liff_id_login_shop ?? '',
        auto_reply_enabled: Boolean(json.data.auto_reply_enabled),
        booking_echo_enabled: json.data.booking_echo_enabled !== false,
        fallback_reply_enabled: json.data.fallback_reply_enabled !== false,
        check_queue_reply_enabled: json.data.check_queue_reply_enabled === true,
        reminder_enabled: json.data.reminder_enabled === true,
        reminder_minutes: Number(json.data.reminder_minutes) || REMINDER_MINUTES_DEFAULT,
        shop_key: json.data.shop_key ?? '',
      });
    })();
  }, [push]);

  /** A stored value outside the preset list (set by SQL) is kept as an extra option so saving never silently changes it. */
  const reminderOptions: number[] = (REMINDER_PRESETS as readonly number[]).includes(form.reminder_minutes)
    ? [...REMINDER_PRESETS]
    : [...REMINDER_PRESETS, form.reminder_minutes];

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const { reminder_minutes, ...rest } = form;
    // Send the lead time only when it is a preset; the API rejects anything else.
    const payload = (REMINDER_PRESETS as readonly number[]).includes(reminder_minutes) ? { ...rest, reminder_minutes } : rest;
    let res: Response;
    let json: { error?: string };
    try {
      res = await fetch('/api/line-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      json = await res.json().catch(() => ({}));
    } catch {
      return push(t('network_error'), 'error');
    }
    if (!res.ok) return push(json.error ?? t('save_failed'), 'error');
    push(t('ls.saved'));
    // A freshly typed token (not the masked hint) means a new channel: point
    // its webhook at us right away so the owner never pastes the URL by hand.
    const newToken = form.line_channel_access_token && !form.line_channel_access_token.startsWith('••••');
    if (newToken) await setupWebhook(false);
    void testConnection();
  }

  /** Let the system set the webhook URL in LINE and have LINE send a test delivery. */
  async function setupWebhook(overwrite: boolean) {
    setWebhookBusy(true);
    try {
      const res = await fetch('/api/line-settings/webhook-auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ overwrite }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? t('ls.webhook_failed'), 'error');
        return;
      }
      const result = json.data as WebhookAutoResult;
      setWebhookResult(result);
      if (result.skipped) push(t('ls.webhook_skipped'), 'warning');
      else if (result.active && result.test.success) push(t('ls.webhook_done'));
      else push(t('ls.webhook_partial'), 'warning');
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setWebhookBusy(false);
    }
  }

  /** Check the stored credentials against the real LINE API. */
  async function testConnection() {
    setTesting(true);
    try {
      const res = await fetch('/api/line-settings/test', { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? t('ls.test_failed'), 'error');
        return;
      }
      setChecks(json.data.checks as ConnectionCheck[]);
      if (json.data.ok) {
        track('line_connected');
        setGuideKey((k) => k + 1);
        push(t('ls.test_ok'));
      } else {
        push(t('ls.test_incomplete'), 'warning');
      }
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setTesting(false);
    }
  }

  return (
    <PageShell title={t('ls.page_title')} description={t('ls.page_desc')}>
      <section className="mb-4 max-w-2xl rounded-2xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-emerald-900">{t('ls.help_title')}</h2>
        <p className="mt-1 text-sm text-emerald-800">
          {t('ls.help_text')}
        </p>
        <a
          href={ADMIN_LINE_FRIEND_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-block"
          onClick={() => track('cta_clicked', { cta: 'line_admin_help' })}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- official LINE button, image from the LINE CDN */}
          <img src={`https://scdn.line-apps.com/n/line_add_friends/btn/${lang}.png`} alt={t('ls.add_friend')} height={36} className="h-9 w-auto" />
        </a>
      </section>

      <section className="max-w-2xl rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-5 shadow-sm">
        <h2 className="text-sm font-semibold text-slate-800">{t('ls.links_title')}</h2>
        <div className="mt-3 space-y-2 text-sm text-slate-600">
          <p>Webhook URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/api/line/webhook/{form.shop_key || '{shopKey}'}
          </code>
          <button type="button" className="btn-outline" onClick={() => void setupWebhook(true)} disabled={webhookBusy}>
            {webhookBusy ? t('ls.webhook_busy') : t('ls.webhook_auto')}
          </button>
          <p className="text-xs text-slate-500">{t('ls.webhook_help')}</p>
          {webhookResult && <WebhookAutoStatus result={webhookResult} />}
          <p>LIFF Booking URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/liff/{form.shop_key || '{shopKey}'}
          </code>
          <p>LIFF Member URL</p>
          <code className="block rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
            {APP_URL}/liff/{form.shop_key || '{shopKey}'}/member
          </code>
        </div>
      </section>

      <LiffAutoCard
        onProvisioned={({ liffId, liffIdLoginShop }) => {
          setForm((s) => ({ ...s, liff_id: liffId, liff_id_login_shop: liffIdLoginShop }));
          void testConnection();
        }}
      />

      <form onSubmit={onSubmit} className="mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-slate-800">{t('ls.form_title')}</h3>
          <p className="mt-1 text-xs text-slate-500">{t('ls.form_help')}</p>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LINE Channel Access Token</label>
          <input className="input" placeholder={t('ls.ph_token')} value={form.line_channel_access_token} onChange={(e) => setForm((s) => ({ ...s, line_channel_access_token: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LINE Channel Secret</label>
          <input className="input" placeholder={t('ls.ph_secret')} value={form.line_channel_secret} onChange={(e) => setForm((s) => ({ ...s, line_channel_secret: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LIFF Booking ID (`liff_id`)</label>
          <input className="input" placeholder={t('ls.ph_example', undefined, { value: '200xxxxxxx-ABCDEFG' })} value={form.liff_id} onChange={(e) => setForm((s) => ({ ...s, liff_id: e.target.value }))} />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-slate-600">LIFF Member/Login ID (`liff_id_login_shop`)</label>
          <input className="input" placeholder={t('ls.ph_example', undefined, { value: '200xxxxxxx-HIJKLMN' })} value={form.liff_id_login_shop} onChange={(e) => setForm((s) => ({ ...s, liff_id_login_shop: e.target.value }))} />
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={form.auto_reply_enabled} onChange={(e) => setForm((s) => ({ ...s, auto_reply_enabled: e.target.checked }))} />
            {t('ls.auto_reply')}
          </label>
          <label className={`mt-2 flex items-start gap-2 pl-6 ${form.auto_reply_enabled ? '' : 'opacity-50'}`}>
            <input
              type="checkbox"
              className="mt-1"
              checked={form.fallback_reply_enabled}
              disabled={!form.auto_reply_enabled}
              onChange={(e) => setForm((s) => ({ ...s, fallback_reply_enabled: e.target.checked }))}
            />
            <span>
              {t('ls.fallback')}
              <span className="mt-0.5 block text-xs text-slate-500">
                {t('ls.fallback_help')}
              </span>
            </span>
          </label>
          <label className={`mt-2 flex items-start gap-2 pl-6 ${form.auto_reply_enabled ? 'opacity-50' : ''}`}>
            <input
              type="checkbox"
              className="mt-1"
              checked={form.auto_reply_enabled || form.check_queue_reply_enabled}
              disabled={form.auto_reply_enabled}
              onChange={(e) => setForm((s) => ({ ...s, check_queue_reply_enabled: e.target.checked }))}
            />
            <span>
              {t('ls.check_queue')}
              <span className="mt-0.5 block text-xs text-slate-500">
                {t('ls.check_queue_help')}
                {form.auto_reply_enabled ? ` ${t('ls.check_queue_covered')}` : ''}
              </span>
            </span>
          </label>
        </div>
        <label className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="mt-1"
            checked={form.booking_echo_enabled}
            onChange={(e) => setForm((s) => ({ ...s, booking_echo_enabled: e.target.checked }))}
          />
          <span>
            {t('ls.echo')}
            <span className="mt-0.5 block text-xs text-slate-500">
              <BoldText text={t('ls.echo_help')} /> <code>chat_message.write</code>
            </span>
          </span>
        </label>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={form.reminder_enabled}
              onChange={(e) => setForm((s) => ({ ...s, reminder_enabled: e.target.checked }))}
            />
            <span>
              {t('ls.reminder')}
              <span className="mt-0.5 block text-xs text-slate-500">
                {t('ls.reminder_help')}
              </span>
            </span>
          </label>
          {form.reminder_enabled && (
            <div className="mt-3 flex flex-wrap items-center gap-2 pl-6">
              <label htmlFor="reminder_minutes" className="text-xs font-medium text-slate-600">
                {t('ls.reminder_lead')}
              </label>
              <select
                id="reminder_minutes"
                className="input max-w-[12rem]"
                value={form.reminder_minutes}
                onChange={(e) => setForm((s) => ({ ...s, reminder_minutes: Number(e.target.value) }))}
              >
                {reminderOptions.map((m) => (
                  <option key={m} value={m}>
                    {reminderLeadLabel(m, lang)}
                    {(REMINDER_PRESETS as readonly number[]).includes(m) ? '' : ` ${t('ls.custom')}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className="btn-primary">{t('save')}</button>
          <button type="button" className="btn-outline" onClick={() => void testConnection()} disabled={testing}>
            {testing ? t('ls.testing') : t('ls.test')}
          </button>
        </div>

        {checks && (
          <ul className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
            {checks.map((c) => (
              <li key={c.key} className={c.ok ? 'text-emerald-700' : 'text-rose-700'}>
                {c.ok ? '✓' : '✕'} {c.message}
              </li>
            ))}
          </ul>
        )}
      </form>

      <PriceCardSettingsCard />

      <LineQuotaCard />

      <OwnerLineCard />

      <PlatformLineLinksCard />

      <LiffThemeCard />

      <CustomerGuideCard refreshKey={guideKey} />

      <AutomationSettingsCard />
    </PageShell>
  );
}

'use client';

import { FormEvent, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { BoldText } from '@/components/line-settings/bold-text';
import { useTranslation } from '@/lib/i18n/useTranslation';

type Props = {
  /** Called with the new IDs so the settings form shows them without a reload. */
  onProvisioned: (ids: { liffId: string; liffIdLoginShop: string }) => void;
};

/**
 * Owner pastes the LINE Login channel ID + secret; the server creates both
 * LIFF apps with the right endpoints and scopes and saves their IDs.
 */
export function LiffAutoCard({ onProvisioned }: Props) {
  const { push } = useToast();
  const { t } = useTranslation('portalSettings');
  const [channelId, setChannelId] = useState('');
  const [channelSecret, setChannelSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSummary(null);
    try {
      const res = await fetch('/api/line-settings/liff-auto', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login_channel_id: channelId, login_channel_secret: channelSecret }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        push(json.error ?? t('liffauto.failed'), 'error');
        return;
      }
      const data = json.data as { liffId: string; liffIdLoginShop: string; created: string[]; updated: string[] };
      onProvisioned({ liffId: data.liffId, liffIdLoginShop: data.liffIdLoginShop });
      setChannelSecret('');
      const parts = [
        data.created.length ? t('liffauto.created', undefined, { n: data.created.length }) : '',
        data.updated.length ? t('liffauto.updated', undefined, { n: data.updated.length }) : '',
      ].filter(Boolean);
      setSummary(`${t('liffauto.summary', undefined, { booking: data.liffId, member: data.liffIdLoginShop })} (${parts.length ? parts.join(', ') : t('liffauto.reused')})`);
      push(t('liffauto.done'));
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-4 max-w-2xl space-y-3 rounded-2xl border border-sky-200 bg-sky-50 p-5 shadow-sm">
      <div>
        <h3 className="text-sm font-semibold text-sky-900">{t('liffauto.title')}</h3>
        <p className="mt-1 text-xs text-sky-800">
          <BoldText text={t('liffauto.help')} />
        </p>
        <p className="mt-1 text-xs text-amber-700">
          {t('liffauto.warning')}
        </p>
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium text-slate-600">LINE Login Channel ID</label>
        <input className="input" inputMode="numeric" placeholder={t('liffauto.id_placeholder')} value={channelId} onChange={(e) => setChannelId(e.target.value)} />
      </div>
      <div className="space-y-1">
        <label className="text-xs font-medium text-slate-600">LINE Login Channel Secret</label>
        <input className="input" type="password" autoComplete="off" placeholder={t('liffauto.secret_placeholder')} value={channelSecret} onChange={(e) => setChannelSecret(e.target.value)} />
      </div>
      <button className="btn-primary" disabled={busy || !channelId || !channelSecret}>
        {busy ? t('liffauto.busy') : t('liffauto.submit')}
      </button>
      {summary && <p className="text-sm text-emerald-700">✓ {summary}</p>}
    </form>
  );
}

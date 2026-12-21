'use client';

import { useCallback, useEffect, useState } from 'react';
import { BoldText } from '@/components/line-settings/bold-text';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { useTranslation } from '@/lib/i18n/useTranslation';

type QuotaState = {
  available: boolean;
  quota: { type: 'limited' | 'none'; limit: number | null; used: number } | null;
  checked_at: string | null;
  exhausted_at: string | null;
  paused: boolean;
};

/** "11 พ.ย. 14:05" in Bangkok time. */
function formatTime(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleString(localeTag(lang), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * "โควตาข้อความ LINE" section of /portal/line-settings. Shows the OA's monthly
 * push cap and usage straight from LINE, flags when it is used up, and
 * explains which messages are free (replies) and which spend the cap (pushes).
 */
export function LineQuotaCard() {
  const { t, lang } = useTranslation('portalSettings');
  const num = (value: number) => value.toLocaleString(localeTag(lang));
  const [state, setState] = useState<QuotaState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setBusy(true);
    try {
      const res = await fetch(`/api/line-settings/quota${refresh ? '?refresh=1' : ''}`, { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { data?: QuotaState };
      if (!res.ok || !json.data) return setLoadError(true);
      setState(json.data);
      setLoadError(false);
    } catch {
      setLoadError(true);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const shell = 'mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

  if (loadError) {
    return (
      <section id="line-quota" className={`${shell} text-sm text-slate-600`}>
        {t('quota.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>{t('retry')}</button>
      </section>
    );
  }
  if (!state) return <section id="line-quota" className={`${shell} text-sm text-slate-500`}>{t('loading')}</section>;
  if (!state.available) {
    return (
      <section id="line-quota" className={`${shell} text-sm text-slate-600`}>
        {t('quota.not_ready')}
      </section>
    );
  }

  const q = state.quota;
  const pct = q && q.type === 'limited' && q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : null;
  const tone = state.paused || (pct !== null && pct >= 100) ? 'rose' : pct !== null && pct >= 80 ? 'amber' : 'emerald';
  const bar = tone === 'rose' ? 'bg-rose-500' : tone === 'amber' ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <section id="line-quota" className={`${shell} space-y-3`}>
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-800">{t('quota.title')}</h3>
        <p className="mt-1 text-xs text-slate-500">
          <BoldText text={t('quota.subtitle')} />
        </p>
      </div>

      {!q ? (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">
          {t('quota.unreadable')}
        </p>
      ) : q.type === 'none' ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{t('quota.unlimited', undefined, { used: num(q.used) })}</p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium text-slate-800">
              {t('quota.used', undefined, { used: num(q.used), limit: num(q.limit ?? 0) })}
            </span>
            <span className={`text-xs ${tone === 'rose' ? 'text-rose-700' : tone === 'amber' ? 'text-amber-700' : 'text-slate-500'}`}>{pct}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full ${bar}`} style={{ width: `${pct ?? 0}%` }} />
          </div>
        </div>
      )}

      {state.paused && (
        <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">
          <p className="font-medium">{t('quota.paused')}</p>
          <p className="mt-1 text-xs">
            {t('quota.paused_detail')}
            {state.exhausted_at ? ` · ${t('quota.found_at', undefined, { time: formatTime(state.exhausted_at, lang) })}` : ''}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-outline" disabled={busy} onClick={() => void load(true)}>
          {busy ? t('quota.reading') : t('quota.refresh')}
        </button>
        <a className="btn-outline" href="https://manager.line.biz/" target="_blank" rel="noreferrer">
          {t('quota.upgrade_line')}
        </a>
        {state.checked_at ? <span className="text-xs text-slate-500">{t('quota.checked_at', undefined, { time: formatTime(state.checked_at, lang) })}</span> : null}
      </div>
    </section>
  );
}

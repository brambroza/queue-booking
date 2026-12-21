'use client';

import { useTranslation } from '@/lib/i18n/useTranslation';

/** Result of POST /api/line-settings/webhook-auto. */
export type WebhookAutoResult = {
  endpoint: string;
  previousEndpoint: string;
  skipped: boolean;
  active: boolean;
  test: { success: boolean; statusCode: number | null; message: string };
};

/**
 * Checklist for the automatic webhook setup: URL set, "Use webhook" on,
 * and LINE's test delivery.
 */
export function WebhookAutoStatus({ result }: { result: WebhookAutoResult }) {
  const { t } = useTranslation('portalSettings');
  if (result.skipped) {
    return (
      <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
        <p>{t('hook.skipped')}</p>
        <code className="mt-1 block break-all text-xs">{result.previousEndpoint}</code>
        <p className="mt-1">{t('hook.skipped_help')}</p>
      </div>
    );
  }
  const rows = [
    { ok: true, text: t('hook.url_set', undefined, { url: result.endpoint }) },
    ...(result.previousEndpoint && result.previousEndpoint.replace(/\/+$/, '') !== result.endpoint
      ? [{ ok: true, text: t('hook.url_old', undefined, { url: result.previousEndpoint }) }]
      : []),
    {
      ok: result.active,
      text: result.active
        ? t('hook.active')
        : t('hook.inactive'),
    },
    { ok: result.test.success, text: result.test.message },
  ];
  return (
    <ul className="mt-3 space-y-1.5 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      {rows.map((r) => (
        <li key={r.text} className={r.ok ? 'text-emerald-700' : 'text-rose-700'}>
          {r.ok ? '✓' : '✕'} {r.text}
        </li>
      ))}
    </ul>
  );
}

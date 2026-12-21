'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { formatDateTimeDMY } from '@/lib/utils/date-format';

type CalendarStatus = {
  platform_configured: boolean;
  sync_schema_ready: boolean;
  shop_id: string;
  can_manage: boolean;
  connected: boolean;
  calendar_id: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  updated_at: string | null;
};

type SyncSummary = {
  total: number;
  synced: number;
  skipped: number;
  failed: number;
  limited: boolean;
};

/** Result codes of the OAuth round trip (`?google_calendar=`); the text is key `gcal_oauth_<code>`. */
const OAUTH_MESSAGES: Record<string, 'success' | 'error'> = {
  connected: 'success',
  denied: 'error',
  invalid_state: 'error',
  missing_refresh_token: 'error',
  not_configured: 'error',
  error: 'error',
};

export function GoogleCalendarSettings() {
  const { t: tr } = useTranslation('portalCatalog');
  /** Latest translator for the load callback / effect, which must not re-run when texts reload. */
  const trRef = useRef(tr);
  trRef.current = tr;
  const { push } = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await fetch('/api/google-calendar', { cache: 'no-store' });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? trRef.current('gcal_status_failed'));
      const nextStatus = json.data as CalendarStatus;
      setStatus(nextStatus);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : trRef.current('gcal_status_failed'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const oauthResult = url.searchParams.get('google_calendar');
    if (oauthResult && OAUTH_MESSAGES[oauthResult]) {
      push(trRef.current(`gcal_oauth_${oauthResult}`), OAUTH_MESSAGES[oauthResult]);
      url.searchParams.delete('google_calendar');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
    void loadStatus();
  }, [loadStatus, push]);

  async function syncExisting() {
    setSyncing(true);
    const response = await fetch('/api/google-calendar/sync', { method: 'POST' });
    const json = await response.json();
    setSyncing(false);
    if (!response.ok) {
      push(json.error ?? tr('gcal_sync_failed'), 'error');
      return;
    }
    const result = json.data as SyncSummary;
    const suffix = result.limited ? tr('gcal_sync_limited') : '';
    push(`${tr('gcal_sync_done', undefined, { synced: result.synced, total: result.total })}${suffix}`, result.failed > 0 ? 'error' : 'success');
    void loadStatus();
  }

  async function disconnect() {
    const ok = await confirm({
      tone: 'info',
      title: tr('gcal_disconnect_title'),
      description: tr('gcal_disconnect_desc'),
      context: status?.calendar_id ? { primary: status.calendar_id, avatar: 'G' } : undefined,
      confirmLabel: tr('gcal_disconnect_confirm'),
    });
    if (!ok) return;
    setDisconnecting(true);
    const response = await fetch('/api/google-calendar', { method: 'DELETE' });
    const json = await response.json();
    setDisconnecting(false);
    if (!response.ok) {
      push(json.error ?? tr('gcal_disconnect_failed'), 'error');
      return;
    }
    push(tr('gcal_disconnected'));
    void loadStatus();
  }

  return (
    <section id="google-calendar" className="card scroll-mt-6 p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-xl font-bold shadow-sm">
            <span className="text-blue-600">G</span>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-800">Google Calendar</h3>
              {status?.connected ? (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">{tr('gcal_connected')}</span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {tr('gcal_desc')}
            </p>
          </div>
        </div>

        {loading ? (
          <span className="text-sm text-slate-500">{tr('loading')}</span>
        ) : status?.connected ? (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => void syncExisting()} disabled={!status.can_manage || syncing}>
              {syncing ? tr('gcal_syncing') : tr('gcal_sync_existing')}
            </button>
            <button className="btn-outline" onClick={() => void disconnect()} disabled={!status.can_manage || disconnecting}>
              {disconnecting ? tr('gcal_disconnecting') : tr('gcal_disconnect')}
            </button>
          </div>
        ) : status ? (
          <button
            className="btn-primary"
            onClick={() => window.location.assign('/api/google-calendar/connect')}
            disabled={!status.can_manage || !status.platform_configured || !status.sync_schema_ready}
          >
            {tr('gcal_connect')}
          </button>
        ) : null}
      </div>

      {loadError ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <span>{tr('gcal_load_failed', undefined, { error: loadError })}</span>
          <button type="button" className="btn-outline" onClick={() => void loadStatus()}>{tr('retry')}</button>
        </div>
      ) : null}

      {status && !status.platform_configured ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-100 px-3 py-2 text-xs leading-5 text-amber-900">
          {tr('gcal_not_configured')}
        </p>
      ) : null}

      {status && !status.sync_schema_ready ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-100 px-3 py-2 text-xs leading-5 text-amber-900">
          {tr('gcal_schema_before')}
          {' '}<code className="font-mono">202608050001_google_calendar_sync.sql</code>{' '}
          {tr('gcal_schema_after')}
        </p>
      ) : null}

      {status?.connected ? (
        <div className="mt-4 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2">
          <div>
            <span className="block text-xs text-slate-500">{tr('gcal_target')}</span>
            <span className="mt-1 block font-medium text-slate-700">{tr('gcal_primary')}</span>
          </div>
          <div>
            <span className="block text-xs text-slate-500">{tr('gcal_last_sync')}</span>
            <span className="mt-1 block font-medium text-slate-700">{formatDateTimeDMY(status.last_synced_at)}</span>
          </div>
          <div className="sm:col-span-2">
            <span className="block text-xs text-slate-500">{tr('gcal_shop_id')}</span>
            <span className="mt-1 block break-all font-medium text-slate-700">{status.shop_id}</span>
          </div>
        </div>
      ) : null}

      {status?.last_error ? (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {tr('gcal_last_error', undefined, { error: status.last_error })}
        </div>
      ) : null}

      {status && !status.can_manage ? (
        <p className="mt-3 text-xs text-slate-500">{tr('gcal_owner_only')}</p>
      ) : null}
    </section>
  );
}

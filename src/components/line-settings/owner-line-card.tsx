'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { useTranslation } from '@/lib/i18n/useTranslation';

type OwnerLineStatus = {
  available: boolean;
  line_connected?: boolean;
  linked?: boolean;
  display_name?: string | null;
  linked_at?: string | null;
  code_pending_until?: string | null;
};

type LinkCode = { code: string; message: string; expires_at: string; oa_message_url: string | null };

/** "2 พ.ย. 14:05" in Bangkok time. */
function formatTime(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleString(localeTag(lang), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * "LINE เจ้าของร้าน" section of /portal/line-settings: link the owner's own
 * LINE (by sending a one-time code to the shop's OA) so alerts such as
 * "booking quota 80 % used" reach their phone, not only the portal bell.
 */
export function OwnerLineCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalSettings');
  const [status, setStatus] = useState<OwnerLineStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [linkCode, setLinkCode] = useState<LinkCode | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/owner-line');
      const json = (await res.json().catch(() => ({}))) as { data?: OwnerLineStatus };
      if (!res.ok || !json.data) return setLoadError(true);
      setStatus(json.data);
      setLoadError(false);
      if (json.data.linked) setLinkCode(null);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // While a code is shown, look for the link every 5 s so the card flips by itself.
  useEffect(() => {
    if (!linkCode) return;
    const id = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(id);
  }, [linkCode, load]);

  async function post(action: 'create_code' | 'test') {
    setBusy(true);
    try {
      const res = await fetch('/api/owner-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: LinkCode; error?: string };
      if (!res.ok) return push(json.error ?? t('action_failed'), 'error');
      if (action === 'create_code' && json.data) setLinkCode(json.data);
      if (action === 'test') push(t('owner.test_sent'));
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    await confirm({
      tone: 'warning',
      title: t('owner.unlink_title'),
      description: t('owner.unlink_desc'),
      context: { primary: status?.display_name ?? t('owner.name') },
      confirmLabel: t('owner.unlink'),
      cancelLabel: t('owner.unlink_keep'),
      onConfirm: async () => {
        const res = await fetch('/api/owner-line', { method: 'DELETE' });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? t('owner.unlink_failed'));
        }
        push(t('owner.unlinked'));
        await load();
      },
    });
  }

  async function copyMessage() {
    if (!linkCode) return;
    try {
      await navigator.clipboard.writeText(linkCode.message);
      push(t('owner.code_copied'));
    } catch {
      push(t('owner.code_copy_failed'), 'warning');
    }
  }

  const shell = 'mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

  if (loadError) {
    return (
      <section id="owner-line" className={`${shell} text-sm text-slate-600`}>
        {t('owner.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          {t('retry')}
        </button>
      </section>
    );
  }
  if (!status) return <section id="owner-line" className={`${shell} text-sm text-slate-500`}>{t('loading')}</section>;
  if (!status.available) {
    return (
      <section id="owner-line" className={`${shell} text-sm text-slate-600`}>
        {t('owner.not_ready')}
      </section>
    );
  }

  return (
    <section id="owner-line" className={`${shell} space-y-3`}>
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-800">{t('owner.title')}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('owner.subtitle')}
        </p>
      </div>

      {!status.line_connected && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t('owner.need_token')}</p>
      )}

      {status.linked ? (
        <div className="space-y-3">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            ✓ {status.display_name ? t('owner.linked_with', undefined, { name: status.display_name }) : t('owner.linked')}
            {status.linked_at ? ` (${formatTime(status.linked_at, lang)})` : ''}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-outline" disabled={busy} onClick={() => void post('test')}>
              {t('owner.test')}
            </button>
            <button type="button" className="btn-outline" disabled={busy} onClick={() => void post('create_code')}>
              {t('owner.change')}
            </button>
            <button type="button" className="btn-outline" onClick={() => void unlink()}>
              {t('owner.unlink')}
            </button>
          </div>
        </div>
      ) : (
        !linkCode && (
          <button type="button" className="btn-primary" disabled={busy || !status.line_connected} onClick={() => void post('create_code')}>
            {busy ? t('owner.creating_code') : t('owner.link')}
          </button>
        )
      )}

      {linkCode && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p>
            {t('owner.step1')}
            <br />
            {t('owner.step2', undefined, { time: formatTime(linkCode.expires_at, lang) })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg bg-white px-3 py-2 text-base font-semibold tracking-wider text-slate-900">{linkCode.message}</code>
            <button type="button" className="btn-outline" onClick={() => void copyMessage()}>
              {t('copy')}
            </button>
            {linkCode.oa_message_url && (
              <a className="btn-primary" href={linkCode.oa_message_url} target="_blank" rel="noopener noreferrer">
                {t('owner.open_line')}
              </a>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {t('owner.code_note')}
          </p>
        </div>
      )}
    </section>
  );
}

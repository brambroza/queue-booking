'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { localeTag } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { useTranslation } from '@/lib/i18n/useTranslation';

type LinkedPerson = { id: string; display_name: string | null; linked_at: string | null; blocked: boolean };

type LinksStatus = {
  available: boolean;
  can_manage?: boolean;
  limit?: number;
  platform_oa?: { configured: boolean; basic_id: string | null; add_friend_url: string | null };
  code_pending_until?: string | null;
  links?: LinkedPerson[];
};

type LinkCode = {
  code: string;
  message: string;
  expires_at: string;
  add_friend_url: string | null;
  oa_message_url: string | null;
};

/** "2 พ.ย. 14:05" in Bangkok time. */
function formatTime(iso: string, lang: Lang): string {
  return new Date(iso).toLocaleString(localeTag(lang), { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** "14:32" left of a code, or null once it has run out. */
function remaining(expiresAt: string, now: number): string | null {
  const ms = new Date(expiresAt).getTime() - now;
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * "LINE ของทีมร้านบน QueueBooking" section of /portal/line-settings: the people
 * of this shop (up to five) whose LINE is linked to the QueueBooking OA. They
 * receive the shop's alerts there and can ask the bot to check the shop's LINE
 * setup. The owner adds a person with a one-time code and removes anyone;
 * a branch manager only sees the list.
 */
export function PlatformLineLinksCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalSettings');
  const [status, setStatus] = useState<LinksStatus | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [linkCode, setLinkCode] = useState<LinkCode | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/platform-line-links');
      const json = (await res.json().catch(() => ({}))) as { data?: LinksStatus };
      if (!res.ok || !json.data) return setLoadError(true);
      setStatus((previous) => {
        // A new person appeared while a code was on screen: the code was used.
        if (previous?.links && json.data?.links && json.data.links.length > previous.links.length) setLinkCode(null);
        return json.data ?? null;
      });
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // While a code is shown: count down every second, look for the new person every 5 s.
  useEffect(() => {
    if (!linkCode) return;
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    const poll = window.setInterval(() => void load(), 5000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [linkCode, load]);

  async function createCode() {
    setBusy(true);
    try {
      const res = await fetch('/api/platform-line-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_code' }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: LinkCode; error?: string };
      if (!res.ok || !json.data) return push(json.error ?? t('plink.code_failed'), 'error');
      setNow(Date.now());
      setLinkCode(json.data);
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function sendTest(person: LinkedPerson) {
    setBusy(true);
    try {
      const res = await fetch('/api/platform-line-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', link_id: person.id }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return push(json.error ?? t('plink.test_failed'), 'error');
      push(t('plink.test_sent', undefined, { name: person.display_name ?? t('plink.this_line') }));
    } catch {
      push(t('network_error'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function unlink(person: LinkedPerson) {
    await confirm({
      tone: 'error',
      title: t('plink.unlink_title'),
      description: t('plink.unlink_desc'),
      context: { primary: person.display_name ?? t('plink.linked_line'), secondary: person.linked_at ? t('plink.linked_at', undefined, { time: formatTime(person.linked_at, lang) }) : undefined },
      confirmLabel: t('plink.unlink'),
      cancelLabel: t('owner.unlink_keep'),
      onConfirm: async () => {
        const res = await fetch('/api/platform-line-links', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ link_id: person.id }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? t('plink.unlink_failed'));
        }
        push(t('plink.unlinked'));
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
      <section id="platform-line" className={`${shell} text-sm text-slate-600`}>
        {t('plink.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          {t('retry')}
        </button>
      </section>
    );
  }
  if (!status) return <section id="platform-line" className={`${shell} text-sm text-slate-500`}>{t('loading')}</section>;
  if (!status.available) {
    return (
      <section id="platform-line" className={`${shell} text-sm text-slate-600`}>
        {t('plink.not_ready')}
      </section>
    );
  }

  const people = status.links ?? [];
  const limit = status.limit ?? 5;
  const full = people.length >= limit;
  const canManage = Boolean(status.can_manage);
  const oaReady = Boolean(status.platform_oa?.configured);
  const timeLeft = linkCode ? remaining(linkCode.expires_at, now) : null;

  return (
    <section id="platform-line" className={`${shell} space-y-3`}>
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-800">{t('plink.title')}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('plink.subtitle', undefined, { limit })}
        </p>
      </div>

      {!oaReady && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t('plink.oa_not_ready')}</p>}

      {people.length === 0 ? (
        <p className="text-sm text-slate-600">{t('plink.empty')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">
                  {person.display_name ?? t('plink.unknown_name')}
                  {person.blocked && (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-normal text-amber-800">{t('plink.blocked')}</span>
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {person.linked_at ? t('plink.linked_at', undefined, { time: formatTime(person.linked_at, lang) }) : t('plink.linked')}
                  {person.blocked ? ` · ${t('plink.blocked_note')}` : ''}
                </p>
              </div>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-outline" disabled={busy || !oaReady} onClick={() => void sendTest(person)}>
                    {t('plink.test')}
                  </button>
                  <button type="button" className="btn-outline" onClick={() => void unlink(person)}>
                    {t('plink.unlink')}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && !linkCode && (
        <div className="space-y-1">
          <button type="button" className="btn-primary" disabled={busy || full || !oaReady} onClick={() => void createCode()}>
            {busy ? t('owner.creating_code') : t('plink.add')}
          </button>
          {full && <p className="text-xs text-slate-500">{t('plink.full', undefined, { limit })}</p>}
        </div>
      )}
      {!canManage && <p className="text-xs text-slate-500">{t('plink.owner_only')}</p>}

      {linkCode && (
        <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
          <p>
            {t('plink.step1')}
            {linkCode.add_friend_url && (
              <>
                {' '}
                <a className="underline" href={linkCode.add_friend_url} target="_blank" rel="noopener noreferrer">
                  {t('plink.add_friend')}
                </a>
              </>
            )}
            <br />
            {t('plink.step2')}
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
          <p className={timeLeft ? 'text-xs text-slate-500' : 'text-xs text-rose-700'}>
            {timeLeft ? t('plink.code_left', undefined, { time: timeLeft }) : t('plink.code_expired')}
          </p>
          <p className="text-xs text-slate-500">
            {t('plink.code_note')}
          </p>
          <div className="flex flex-wrap gap-2">
            {!timeLeft && (
              <button type="button" className="btn-primary" disabled={busy} onClick={() => void createCode()}>
                {t('plink.new_code')}
              </button>
            )}
            <button type="button" className="btn-outline" onClick={() => setLinkCode(null)}>
              {t('close')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

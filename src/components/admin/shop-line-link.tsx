'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { formatDateTime } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { Lang } from '@/lib/i18n/types';

/**
 * super_admin pieces for /portal/shop-subscriptions: link each shop owner's
 * LINE to the platform OA (QueueBooking) so owner alerts reach them even when
 * the shop has no OA of its own. Data from `/api/admin/shop-line`.
 */

export type ShopLinePerson = { id: string; display_name: string | null; linked_at: string | null; blocked: boolean };

export type ShopLineStatus = {
  platform: {
    linked: boolean;
    display_name: string | null;
    linked_at: string | null;
    code_pending_until: string | null;
    people?: ShopLinePerson[];
  };
  shop_oa: { linked: boolean; display_name: string | null };
};

export type PlatformOa = { configured: boolean; basic_id: string | null; add_friend_url: string | null; webhook_url: string };

type ShopLineData = {
  available: boolean;
  /** Several people per shop (migration 202612210002). */
  multi_link?: boolean;
  link_limit?: number;
  platform_oa: PlatformOa;
  shops: Record<string, ShopLineStatus>;
};

type LinkCode = {
  code: string;
  message: string;
  expires_at: string;
  basic_id: string | null;
  add_friend_url: string | null;
  oa_message_url: string | null;
};

const TONE = { ok: '#059669', warn: '#d97706', muted: 'var(--muted)' } as const;

/**
 * "2 พ.ย. 14:05" in Bangkok time (Thai), or the short English date + time.
 * @param iso Timestamp.
 * @param lang Display language; Thai keeps the format this panel always had.
 */
function formatTime(iso: string, lang: Lang = 'th'): string {
  if (lang !== 'th') return formatDateTime(iso, lang, 'short');
  return new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Load link status for every shop; `reload` after any change. */
export function useShopLineStatuses() {
  const [data, setData] = useState<ShopLineData | null>(null);
  const [error, setError] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/shop-line', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { data?: ShopLineData };
      if (!res.ok || !json.data) return setError(true);
      setData(json.data);
      setError(false);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, error, reload };
}

/** Copy to clipboard with a toast either way. */
function useCopy() {
  const { push } = useToast();
  const { t } = useTranslation('portalAdmin');
  return async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      push(t('link.copied', undefined, { label }));
    } catch {
      push(t('link.copy_failed'), 'warning');
    }
  };
}

/** Top-of-page note: the platform OA's webhook URL and whether env is set. */
export function PlatformOaSetup({ data, error }: { data: ShopLineData | null; error: boolean }) {
  const copy = useCopy();
  const { t } = useTranslation('portalAdmin');
  if (error) return <p className="mt-3 text-xs" style={{ color: TONE.warn }}>{t('link.status_failed')}</p>;
  if (!data) return null;
  const oa = data.platform_oa;
  return (
    <div className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium" style={{ color: 'var(--text)' }}>
          LINE OA QueueBooking {oa.basic_id ?? ''}
        </span>
        <span style={{ color: oa.configured ? TONE.ok : TONE.warn }}>
          {oa.configured ? t('link.env_ok') : t('link.env_missing')}
        </span>
        {!data.available ? <span style={{ color: TONE.warn }}>{t('showcase.not_migrated', undefined, { file: '202611020003' })}</span> : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span>{t('link.webhook_hint')}</span>
        <code className="rounded px-2 py-0.5" style={{ background: 'var(--surface-soft)', color: 'var(--text)' }}>
          {oa.webhook_url}
        </code>
        <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void copy(oa.webhook_url, t('link.lbl_webhook'))}>
          {t('link.copy')}
        </button>
      </div>
    </div>
  );
}

/** Table cell: where this shop's owner alerts go. */
export function ShopLineCell({ status }: { status: ShopLineStatus | undefined }) {
  const { t } = useTranslation('portalAdmin');
  if (!status) return <span className="text-xs" style={{ color: TONE.muted }}>-</span>;
  const { platform, shop_oa: shopOa } = status;
  return (
    <div className="space-y-0.5 text-xs whitespace-nowrap">
      {platform.linked ? (
        <div style={{ color: TONE.ok }}>
          ✓ QueueBooking{platform.display_name ? ` · ${platform.display_name}` : ''}
          {(platform.people?.length ?? 0) > 1 ? ` +${(platform.people?.length ?? 1) - 1}` : ''}
        </div>
      ) : platform.code_pending_until ? (
        <div style={{ color: TONE.warn }}>{t('link.cell_pending')}</div>
      ) : (
        <div style={{ color: TONE.muted }}>{t('link.cell_none')}</div>
      )}
      {shopOa.linked ? <div style={{ color: TONE.muted }}>✓ {t('link.cell_shop_oa')}{shopOa.display_name ? ` · ${shopOa.display_name}` : ''}</div> : null}
    </div>
  );
}

/**
 * Drawer section for one shop: create a link code to send the owner, test,
 * unlink. Polls while a code is pending so the panel flips by itself.
 */
export function ShopLinePanel({
  shopId,
  shopName,
  status,
  oa,
  available,
  linkLimit = 5,
  onChanged,
}: {
  shopId: string;
  shopName: string;
  status: ShopLineStatus | undefined;
  oa: PlatformOa | undefined;
  available: boolean;
  /** People a shop may link; shown when several are supported. */
  linkLimit?: number;
  onChanged: () => Promise<void> | void;
}) {
  const { push } = useToast();
  const confirm = useConfirm();
  const copy = useCopy();
  const { t, lang } = useTranslation('portalAdmin');
  const [linkCode, setLinkCode] = useState<LinkCode | null>(null);
  const [busy, setBusy] = useState<'' | 'create_code' | 'test'>('');

  const linked = Boolean(status?.platform.linked);
  const people = status?.platform.people ?? [];
  const multi = people.length > 0;
  const full = people.length >= linkLimit;

  useEffect(() => {
    setLinkCode(null);
  }, [shopId]);

  // Hide the code once it was used: the first link, or one more person in the list.
  useEffect(() => {
    if (linked) setLinkCode(null);
  }, [linked, people.length]);

  useEffect(() => {
    if (!linkCode) return;
    const id = window.setInterval(() => void onChanged(), 5000);
    return () => window.clearInterval(id);
  }, [linkCode, onChanged]);

  async function post(action: 'create_code' | 'test', linkId?: string) {
    setBusy(action);
    try {
      const res = await fetch('/api/admin/shop-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: shopId, action, ...(linkId ? { link_id: linkId } : {}) }),
      });
      const json = (await res.json().catch(() => ({}))) as { data?: LinkCode; error?: string };
      if (!res.ok) return push(json.error ?? t('link.action_failed'), 'error');
      if (action === 'create_code' && json.data) {
        setLinkCode(json.data);
        void onChanged();
      }
      if (action === 'test') push(t('link.test_sent'));
    } catch {
      push(t('showcase.network'), 'error');
    } finally {
      setBusy('');
    }
  }

  async function unlink(person?: ShopLinePerson) {
    await confirm({
      tone: 'warning',
      title: person ? t('link.unlink_one_title') : t('link.unlink_all_title'),
      description: person
        ? t('link.unlink_one_desc')
        : t('link.unlink_all_desc'),
      context: { primary: shopName, secondary: (person ? person.display_name : status?.platform.display_name) ?? undefined },
      confirmLabel: t('link.unlink'),
      cancelLabel: t('link.unlink_keep'),
      onConfirm: async () => {
        const res = await fetch('/api/admin/shop-line', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ shop_id: shopId, ...(person ? { link_id: person.id } : {}) }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? t('link.unlink_failed'));
        }
        push(t('link.unlinked'));
        await onChanged();
      },
    });
  }

  /** Ready-to-paste message for the admin to send the owner (LINE / SMS). Always Thai: the reader is a Thai shop owner. */
  function ownerInstructions(code: LinkCode): string {
    const lines = [`ร้าน ${shopName}: เชื่อม LINE เพื่อรับแจ้งเตือนจาก QueueBooking`];
    if (code.add_friend_url) lines.push(`1. แอดเพื่อน QueueBooking: ${code.add_friend_url}`);
    lines.push(`${code.add_friend_url ? '2' : '1'}. ส่งข้อความนี้ในแชท QueueBooking ภายใน ${formatTime(code.expires_at)}: ${code.message}`);
    if (code.oa_message_url) lines.push(`หรือกดลิงก์นี้บนมือถือ: ${code.oa_message_url}`);
    return lines.join('\n');
  }

  const disabled = !available || !oa?.configured;

  return (
    <div className="mb-4 rounded-xl border p-3" style={{ borderColor: 'var(--line)', background: 'var(--surface-soft)' }}>
      <p className="mb-1 text-xs font-medium" style={{ color: 'var(--muted)' }}>
        {t('link.title')}
      </p>
      <p className="mb-3 text-xs" style={{ color: 'var(--muted)' }}>
        {t('link.intro')}
      </p>

      {!available ? (
        <p className="text-sm" style={{ color: TONE.warn }}>{t('link.not_ready')}</p>
      ) : !oa?.configured ? (
        <p className="text-sm" style={{ color: TONE.warn }}>{t('link.env_not_set')}</p>
      ) : null}

      {multi ? (
        <ul className="mb-3 space-y-1.5">
          {people.map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span style={{ color: person.blocked ? TONE.warn : TONE.ok }}>
                {person.blocked ? '⚠' : '✓'} {person.display_name ?? t('link.unknown_name')}
                {person.linked_at ? ` (${formatTime(person.linked_at, lang)})` : ''}
                {person.blocked ? ` · ${t('link.blocked')}` : ''}
              </span>
              <span className="flex gap-2">
                <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" disabled={Boolean(busy)} onClick={() => void post('test', person.id)}>
                  {t('link.test_one')}
                </button>
                <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void unlink(person)}>
                  {t('link.unlink_one')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : linked ? (
        <p className="mb-3 text-sm" style={{ color: TONE.ok }}>
          ✓ {status?.platform.display_name ? t('link.linked_with', undefined, { name: status.platform.display_name }) : t('link.linked')}
          {status?.platform.linked_at ? ` (${formatTime(status.platform.linked_at, lang)})` : ''}
        </p>
      ) : (
        <p className="mb-3 text-sm" style={{ color: 'var(--text)' }}>
          {t('link.not_linked')} · {status?.shop_oa.linked ? t('link.via_shop_oa', undefined, { name: status.shop_oa.display_name ?? t('link.linked') }) : t('link.bell_only')}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={linked ? 'btn-outline' : 'btn-primary'} disabled={disabled || Boolean(busy) || (multi && full)} onClick={() => void post('create_code')}>
          {busy === 'create_code' ? t('link.creating') : multi ? t('link.add_person', undefined, { count: people.length, limit: linkLimit }) : linked ? t('link.new_code') : t('link.create_code')}
        </button>
        {linked && !multi ? (
          <>
            <button type="button" className="btn-outline" disabled={Boolean(busy)} onClick={() => void post('test')}>
              {busy === 'test' ? t('link.sending') : t('link.send_test')}
            </button>
            <button type="button" className="btn-outline" onClick={() => void unlink()}>
              {t('link.unlink')}
            </button>
          </>
        ) : null}
      </div>

      {linkCode ? (
        <div className="mt-3 space-y-2 rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
          <p style={{ color: 'var(--text)' }}>
            {t('link.code_hint', undefined, { oa: linkCode.basic_id ?? 'OA QueueBooking', time: formatTime(linkCode.expires_at, lang) })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded px-3 py-1.5 text-base font-semibold tracking-wider" style={{ background: 'var(--surface-soft)', color: 'var(--text)' }}>
              {linkCode.message}
            </code>
            <button type="button" className="btn-outline" onClick={() => void copy(linkCode.message, t('link.lbl_code'))}>
              {t('link.copy_code')}
            </button>
            <button type="button" className="btn-primary" onClick={() => void copy(ownerInstructions(linkCode), t('link.lbl_message'))}>
              {t('link.copy_message')}
            </button>
          </div>
          <p className="text-xs" style={{ color: 'var(--muted)' }}>
            {t('link.code_note')}
          </p>
        </div>
      ) : null}
    </div>
  );
}

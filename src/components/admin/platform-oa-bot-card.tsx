'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { formatDateTime } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import type { Lang } from '@/lib/i18n/types';

/**
 * super_admin card on /portal/shop-subscriptions for the self-service bot of
 * the QueueBooking OA: publish its rich menu, see who is waiting for a person
 * and hand them back to the bot, and read what people asked.
 * Data from `/api/admin/platform-oa/*`.
 */

type RichMenuState = {
  available: boolean;
  configured: boolean;
  /** The OA the env token belongs to, as LINE reports it. null = LINE could not say. */
  oa?: { basic_id: string | null; display_name: string | null } | null;
  rich_menu_id: string | null;
  published_at: string | null;
  buttons: string[];
};

type Handoff = {
  line_user_id: string;
  display_name: string | null;
  requested_at: string | null;
  until: string | null;
  last_text: string | null;
};

type Stats = {
  available: boolean;
  bot_enabled: boolean;
  days?: number;
  total?: number;
  unknown?: number;
  unknown_rate?: number;
  follows?: number;
  unfollows?: number;
  handoffs?: number;
  by_intent?: Array<{ intent: string; count: number }>;
  unanswered?: Array<{ text: string; created_at: string }>;
};

const TONE = { ok: '#059669', warn: '#d97706' } as const;

/** Dictionary key of each bot intent in the stats line. */
const INTENT_KEY: Record<string, string> = {
  pricing: 'bot.intent_pricing',
  pricing_plan_detail: 'bot.intent_pricing_plan_detail',
  trial: 'bot.intent_trial',
  trial_demo: 'bot.intent_trial_demo',
  line_setup: 'bot.intent_line_setup',
  line_setup_step: 'bot.intent_line_setup_step',
  line_setup_check: 'bot.intent_line_setup_check',
  human: 'bot.intent_human',
  human_cancel: 'bot.intent_human_cancel',
  secret_warning: 'bot.intent_secret_warning',
  menu: 'bot.intent_menu',
  unknown: 'bot.intent_unknown',
};

/**
 * "2 พ.ย. 14:05" in Bangkok time (Thai), or the short English date + time.
 * @param iso Timestamp, or null.
 * @param lang Display language.
 */
function formatTime(iso: string | null, lang: Lang): string {
  if (!iso) return '-';
  if (lang !== 'th') return formatDateTime(iso, lang, 'short');
  return new Date(iso).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** GET a `{ data }` answer; null on any failure. */
async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    const json = (await res.json().catch(() => ({}))) as { data?: T };
    return res.ok && json.data ? json.data : null;
  } catch {
    return null;
  }
}

/** Bot of the platform OA: rich menu, people waiting for staff, 30-day stats. */
export function PlatformOaBotCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalAdmin');
  const [menu, setMenu] = useState<RichMenuState | null>(null);
  const [handoffs, setHandoffs] = useState<Handoff[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [open, setOpen] = useState(false);

  const reload = useCallback(async () => {
    const [m, h, s] = await Promise.all([
      getJson<RichMenuState>('/api/admin/platform-oa/rich-menu'),
      getJson<{ available: boolean; handoffs: Handoff[] }>('/api/admin/platform-oa/handoffs'),
      getJson<Stats>('/api/admin/platform-oa/stats?days=30'),
    ]);
    setMenu(m);
    setHandoffs(h?.handoffs ?? []);
    setStats(s);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function changeMenu(method: 'POST' | 'DELETE') {
    const publish = method === 'POST';
    const oaLabel = menu?.oa ? [menu.oa.display_name, menu.oa.basic_id].filter(Boolean).join(' · ') : null;
    await confirm({
      tone: publish ? 'primary' : 'warning',
      title: publish ? t('bot.publish_title') : t('bot.unpublish_title'),
      description: publish
        ? t('bot.publish_desc')
        : t('bot.unpublish_desc'),
      context: { primary: `LINE OA: ${oaLabel ?? t('bot.oa_unknown')}`, secondary: (menu?.buttons ?? []).join(' · ') || undefined },
      acknowledge: publish ? t('bot.publish_ack') : undefined,
      confirmLabel: publish ? t('bot.publish') : t('bot.unpublish'),
      cancelLabel: publish ? undefined : t('link.unlink_keep_menu'),
      onConfirm: async () => {
        const res = await fetch('/api/admin/platform-oa/rich-menu', { method });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? t('link.action_failed'));
        }
        push(publish ? t('bot.published_toast') : t('bot.unpublished_toast'));
        await reload();
      },
    });
  }

  async function closeCase(h: Handoff) {
    await confirm({
      tone: 'primary',
      title: t('bot.close_title'),
      description: t('bot.close_desc'),
      context: { primary: h.display_name ?? t('link.unknown_name'), secondary: h.last_text ?? undefined },
      confirmLabel: t('bot.close_case'),
      onConfirm: async () => {
        const res = await fetch('/api/admin/platform-oa/handoffs', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ line_user_id: h.line_user_id, action: 'close' }),
        });
        if (!res.ok) {
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(json.error ?? t('bot.close_failed'));
        }
        push(t('bot.closed_toast'));
        await reload();
      },
    });
  }

  if (!menu && !stats) return null;
  const notMigrated = stats ? !stats.available : menu ? !menu.available : false;
  const waiting = handoffs?.length ?? 0;

  return (
    <div className="mt-3 rounded-xl border p-3 text-xs" style={{ borderColor: 'var(--line)', color: 'var(--muted)' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium" style={{ color: 'var(--text)' }}>
          {t('bot.title')}
        </span>
        {stats ? (
          <span style={{ color: stats.bot_enabled ? TONE.ok : TONE.warn }}>
            {stats.bot_enabled ? t('bot.on') : t('bot.off')}
          </span>
        ) : null}
        {notMigrated ? <span style={{ color: TONE.warn }}>{t('bot.not_migrated')}</span> : null}
        {waiting > 0 ? <span style={{ color: TONE.warn }}>{t('bot.waiting_badge', undefined, { count: waiting })}</span> : null}
        <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => setOpen((v) => !v)}>
          {open ? t('bot.hide') : t('bot.show')}
        </button>
      </div>

      {open ? (
        <div className="mt-3 space-y-4">
          <section>
            <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
              Rich menu ({(menu?.buttons ?? []).join(' / ')})
            </p>
            {!menu?.configured ? (
              <p style={{ color: TONE.warn }}>{t('bot.no_token')}</p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <p className="w-full" style={{ color: menu.oa ? 'var(--text)' : TONE.warn }}>
                  {menu.oa
                    ? t('bot.menu_target', undefined, { oa: [menu.oa.display_name, menu.oa.basic_id].filter(Boolean).join(' · ') })
                    : t('bot.menu_target_unknown')}
                </p>
                <span style={{ color: menu.rich_menu_id ? TONE.ok : undefined }}>
                  {menu.rich_menu_id ? `✓ ${t('bot.published')} ${formatTime(menu.published_at, lang)} · ${menu.rich_menu_id}` : t('bot.not_published')}
                </span>
                <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" disabled={!menu.available || !menu.oa} onClick={() => void changeMenu('POST')}>
                  {menu.rich_menu_id ? t('bot.republish') : t('bot.publish')}
                </button>
                {menu.rich_menu_id ? (
                  <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void changeMenu('DELETE')}>
                    {t('bot.unpublish')}
                  </button>
                ) : null}
              </div>
            )}
            <p className="mt-1">
              {t('bot.manager_settings')}
            </p>
          </section>

          <section>
            <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
              {t('bot.waiting_title', undefined, { count: waiting })}
            </p>
            {waiting === 0 ? (
              <p>{t('bot.no_cases')}</p>
            ) : (
              <ul className="space-y-1.5">
                {(handoffs ?? []).map((h) => (
                  <li key={h.line_user_id} className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0">
                      <span style={{ color: 'var(--text)' }}>{h.display_name ?? t('link.unknown_name')}</span> · {t('bot.requested_at')} {formatTime(h.requested_at, lang)}
                      {h.last_text ? <span className="block truncate">{t('bot.last_text')} {h.last_text}</span> : null}
                    </span>
                    <button type="button" className="btn-outline !px-2 !py-0.5 text-xs" onClick={() => void closeCase(h)}>
                      {t('bot.close_button')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1">{t('bot.cases_note')}</p>
          </section>

          {stats?.available ? (
            <section>
              <p className="mb-1 font-medium" style={{ color: 'var(--text)' }}>
                {t('bot.last_days', undefined, { days: stats.days ?? 30 })}
              </p>
              <p>
                {t('bot.stats_line', undefined, {
                  total: stats.total ?? 0,
                  unknown: stats.unknown ?? 0,
                  rate: stats.unknown_rate ?? 0,
                  handoffs: stats.handoffs ?? 0,
                  follows: stats.follows ?? 0,
                  unfollows: stats.unfollows ?? 0,
                })}
              </p>
              {(stats.by_intent?.length ?? 0) > 0 ? (
                <p className="mt-1">{stats.by_intent!.map((r) => `${INTENT_KEY[r.intent] ? t(INTENT_KEY[r.intent]) : r.intent} ${r.count}`).join(' · ')}</p>
              ) : null}
              {(stats.unanswered?.length ?? 0) > 0 ? (
                <details className="mt-1">
                  <summary className="cursor-pointer">{t('bot.unanswered', undefined, { count: stats.unanswered!.length })}</summary>
                  <ul className="mt-1 space-y-0.5">
                    {stats.unanswered!.map((u, i) => (
                      <li key={`${u.created_at}-${i}`}>
                        {formatTime(u.created_at, lang)} — {u.text}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { EmptyState } from '@/components/ui/empty-state';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { formatDate } from '@/lib/i18n/format';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { isBusinessType } from '@/lib/line/rich-menu/business-types';
import { hasUnreviewedEdit, type ShowcaseAdminAction, type ShowcaseEligibility, type ShowcaseRow } from '@/lib/showcase/showcase-rules';
import { ShowcaseStatusPill } from './showcase-status-pill';

type Item = {
  row: ShowcaseRow;
  shop: { id: string; name: string; shop_key: string | null; logo_url: string | null; business_type: string | null };
  published: boolean;
  real_bookings: number;
  line_connected: boolean;
  eligibility: ShowcaseEligibility;
};

/** Keys of the reason texts the admin can pick from; editable before sending. */
const REJECT_PRESET_KEYS = ['showcase.preset_quote', 'showcase.preset_logo', 'showcase.preset_not_live'];

/** Review queue for /portal/shop-showcase (super_admin). */
export function ShopShowcaseAdmin() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t, lang } = useTranslation('portalAdmin');
  const { t: ts } = useTranslation('portalSettings');
  const [items, setItems] = useState<Item[] | null>(null);
  const [migrated, setMigrated] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  async function load() {
    try {
      const res = await fetch('/api/admin/shop-showcase');
      const json = (await res.json().catch(() => ({}))) as { data?: { items: Item[]; migrated: boolean } };
      if (!res.ok || !json.data) {
        setLoadError(true);
        return;
      }
      setItems(json.data.items);
      setMigrated(json.data.migrated);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function act(item: Item, action: ShowcaseAdminAction) {
    const reason = reasons[item.shop.id]?.trim() || null;
    if ((action === 'reject' || action === 'unpublish') && !reason) {
      push(t('showcase.reason_required'), 'error');
      return;
    }
    if (action === 'unpublish') {
      const ok = await confirm({
        tone: 'error',
        title: t('showcase.unpublish_title'),
        description: t('showcase.unpublish_desc'),
        context: { primary: item.shop.name, secondary: reason ?? undefined },
        confirmLabel: t('showcase.unpublish'),
      });
      if (!ok) return;
    }
    setBusyId(item.shop.id);
    try {
      const res = await fetch('/api/admin/shop-showcase', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_id: item.shop.id, action, reason }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return push(json.error ?? t('showcase.save_failed'), 'error');
      push(
        action === 'approve' ? t('showcase.approved_toast') : action === 'reject' ? t('showcase.rejected_toast') : action === 'unpublish' ? t('showcase.unpublished_toast') : t('showcase.saved')
      );
      setReasons((r) => ({ ...r, [item.shop.id]: '' }));
      await load();
    } catch {
      push(t('showcase.network'), 'error');
    } finally {
      setBusyId(null);
    }
  }

  if (loadError) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
        {t('showcase.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          {t('showcase.retry')}
        </button>
      </div>
    );
  }
  if (!items) return <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />;
  if (!migrated) {
    return <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{t('showcase.not_migrated', undefined, { file: '202610270001_shop_showcase.sql' })}</p>;
  }
  if (items.length === 0) {
    return <EmptyState title={t('showcase.empty_title')} description={t('showcase.empty_desc')} />;
  }

  const pendingCount = items.filter((i) => i.row.status === 'pending').length;
  const liveCount = items.filter((i) => i.published).length;

  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        {t('showcase.count_pending')} <b>{pendingCount}</b> · {t('showcase.count_live')} <b>{liveCount}</b>
      </p>
      {items.map((item) => {
        const { row, shop } = item;
        const type = isBusinessType(shop.business_type) ? ts(`biz.${shop.business_type}`) : t('showcase.no_type');
        const busy = busyId === shop.id;
        const reviewing = row.status === 'pending';
        return (
          <article key={shop.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                {shop.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={shop.logo_url} alt="" className="h-11 w-11 rounded-lg object-cover" />
                ) : (
                  <span className="grid h-11 w-11 place-items-center rounded-lg bg-slate-200 font-semibold text-slate-600">{shop.name.charAt(0)}</span>
                )}
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800">{shop.name}</p>
                  <p className="text-xs text-slate-500">
                    {type}
                    {row.area_label ? ` · ${row.area_label}` : ''} · {shop.shop_key}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {row.featured && <span className="rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">{t('showcase.featured')}</span>}
                <ShowcaseStatusPill status={row.consent ? row.status : 'revoked'} published={item.published} />
              </div>
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
              <span className={item.real_bookings < 20 ? 'text-rose-600' : 'text-slate-600'}>{t('showcase.real_bookings', undefined, { count: item.real_bookings })}</span>
              <span className={item.line_connected ? 'text-slate-600' : 'text-rose-600'}>LINE {item.line_connected ? t('showcase.line_on') : t('showcase.line_off')}</span>
              <span className="text-slate-500">
                {t('showcase.consented', undefined, {
                  date: row.consented_at
                    ? lang === 'th'
                      ? new Date(row.consented_at).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok' })
                      : formatDate(row.consented_at, lang, 'short')
                    : '-',
                  version: row.consent_version ?? '-',
                })}
              </span>
              {!item.eligibility.ok && <span className="text-amber-700">{t('showcase.check_first')} {item.eligibility.reasons.join(', ')}</span>}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <p className="mb-1 text-xs font-medium text-slate-500">{reviewing ? t('showcase.quote_submitted') : t('showcase.quote_current')}</p>
                <p className="text-slate-800">{row.quote ? `“${row.quote}”` : <span className="text-slate-400">{t('showcase.no_quote')}</span>}</p>
              </div>
              {item.published && (reviewing || hasUnreviewedEdit(row)) && (
                <div className="rounded-lg bg-emerald-50 p-3 text-sm">
                  <p className="mb-1 text-xs font-medium text-emerald-700">{t('showcase.live_now')}</p>
                  <p className="text-slate-800">{row.published_quote ? `“${row.published_quote}”` : '-'}</p>
                </div>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {t('showcase.shows')} {[row.show_logo && t('showcase.f_logo'), row.show_business_type && t('showcase.f_type'), row.show_area && t('showcase.f_area'), row.show_booking_link && t('showcase.f_button')].filter(Boolean).join(', ') || t('showcase.f_name_only')}
            </p>

            {(reviewing || item.published) && row.consent && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex flex-wrap gap-1">
                  {REJECT_PRESET_KEYS.map((p) => (
                    <button key={p} type="button" className="rounded-full border border-slate-200 px-2 py-0.5 text-xs text-slate-600 hover:bg-slate-50" onClick={() => setReasons((r) => ({ ...r, [shop.id]: t(p) }))}>
                      {t(p)}
                    </button>
                  ))}
                </div>
                <input
                  id={`reason-${shop.id}`}
                  className="input"
                  maxLength={300}
                  placeholder={t('showcase.reason_placeholder')}
                  value={reasons[shop.id] ?? ''}
                  onChange={(e) => setReasons((r) => ({ ...r, [shop.id]: e.target.value }))}
                />
                <div className="flex flex-wrap gap-2">
                  {reviewing && (
                    <>
                      <button type="button" className="btn-primary" disabled={busy} onClick={() => void act(item, 'approve')}>
                        {t('showcase.approve')}
                      </button>
                      <button type="button" className="btn-outline" disabled={busy} onClick={() => void act(item, 'reject')}>
                        {t('showcase.reject')}
                      </button>
                    </>
                  )}
                  {item.published && (
                    <>
                      <button type="button" className="btn-outline" disabled={busy} onClick={() => void act(item, row.featured ? 'unfeature' : 'feature')}>
                        {row.featured ? t('showcase.unfeature') : t('showcase.feature')}
                      </button>
                      <button type="button" className="btn-outline text-rose-600" disabled={busy} onClick={() => void act(item, 'unpublish')}>
                        {t('showcase.unpublish')}
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

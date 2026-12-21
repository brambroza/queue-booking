'use client';

import { useEffect, useState } from 'react';
import { useToast } from '@/components/ui/toast';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { BUSINESS_TYPE_LABELS, isBusinessType } from '@/lib/line/rich-menu/business-types';
import { SHOWCASE_AREA_MAX, SHOWCASE_QUOTE_MAX, hasUnreviewedEdit, type ShowcaseOwnerPatch, type ShowcaseRow } from '@/lib/showcase/showcase-rules';
import { ShowcaseStatusPill } from './showcase-status-pill';

type ShopInfo = { name: string; logo_url: string | null; business_type: string | null };
type Summary = { row: ShowcaseRow | null; published: boolean; shop: ShopInfo | null; migrated: boolean };
type Draft = Pick<ShowcaseRow, 'show_logo' | 'show_business_type' | 'show_area' | 'show_booking_link' | 'area_label' | 'quote'>;

const FLAG_LABELS: Array<[keyof Pick<Draft, 'show_logo' | 'show_business_type' | 'show_area' | 'show_booking_link'>, string]> = [
  ['show_logo', 'showcase.flag_logo'],
  ['show_business_type', 'showcase.flag_type'],
  ['show_area', 'showcase.flag_area'],
  ['show_booking_link', 'showcase.flag_button'],
];

/** Fields the owner edits locally before saving. */
function toDraft(row: ShowcaseRow): Draft {
  return {
    show_logo: row.show_logo,
    show_business_type: row.show_business_type,
    show_area: row.show_area,
    show_booking_link: row.show_booking_link,
    area_label: row.area_label,
    quote: row.quote,
  };
}

/** Same card the landing page draws, so the owner sees exactly what goes public. */
function PreviewCard({ shop, draft }: { shop: ShopInfo; draft: Draft }) {
  const { t } = useTranslation('portalAdmin');
  const type = draft.show_business_type && isBusinessType(shop.business_type) ? BUSINESS_TYPE_LABELS[shop.business_type] : null;
  const meta = [type, draft.show_area ? draft.area_label : null].filter(Boolean).join(' · ');
  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-3">
        {draft.show_logo && shop.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shop.logo_url} alt="" className="h-11 w-11 rounded-lg object-cover" />
        ) : (
          <span className="grid h-11 w-11 place-items-center rounded-lg bg-emerald-600 text-base font-semibold text-white">{shop.name.charAt(0)}</span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-800">{shop.name}</p>
          {meta && <p className="text-xs text-slate-500">{meta}</p>}
        </div>
      </div>
      {draft.quote?.trim() && <p className="text-sm text-slate-700">“{draft.quote.trim()}”</p>}
      {draft.show_booking_link && <p className="text-xs font-semibold text-emerald-700">{t('showcase.preview_button')} ›</p>}
    </div>
  );
}

/**
 * "แสดงร้านบนเว็บ GoAlong" section of /portal/settings: PDPA consent, which
 * fields go public, the shop's quote, and the review state.
 */
export function ShowcaseSettingsCard() {
  const { push } = useToast();
  const confirm = useConfirm();
  const { t } = useTranslation('portalAdmin');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await fetch('/api/shop-showcase');
      const json = (await res.json().catch(() => ({}))) as { data?: Summary };
      if (!res.ok || !json.data) {
        setLoadError(true);
        return;
      }
      setSummary(json.data);
      setDraft(json.data.row ? toDraft(json.data.row) : null);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  /** Send a patch; returns true on success. */
  async function send(patch: ShowcaseOwnerPatch, success: string): Promise<boolean> {
    setBusy(true);
    try {
      const res = await fetch('/api/shop-showcase', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        push(res.status === 403 ? t('showcase.owner_only') : json.error ?? t('showcase.save_failed'), 'error');
        return false;
      }
      push(success);
      await load();
      return true;
    } catch {
      push(t('showcase.network'), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function toggleConsent(on: boolean) {
    if (on) {
      await send({ consent: true }, t('showcase.consent_saved'));
      return;
    }
    const ok = await confirm({
      tone: 'warning',
      title: t('showcase.revoke_title'),
      description: summary?.published
        ? t('showcase.revoke_desc_live')
        : t('showcase.revoke_desc'),
      context: summary?.shop ? { primary: summary.shop.name } : undefined,
      confirmLabel: t('showcase.revoke'),
      cancelLabel: t('showcase.revoke_keep'),
    });
    if (ok) await send({ consent: false }, t('showcase.revoked_toast'));
  }

  if (loadError) {
    return (
      <section id="showcase" className="max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm">
        {t('showcase.settings_load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>
          {t('showcase.retry')}
        </button>
      </section>
    );
  }
  if (!summary) {
    return <section id="showcase" className="h-40 max-w-2xl animate-pulse rounded-2xl border border-slate-200 bg-slate-50" />;
  }

  const row = summary.row;
  const consent = Boolean(row?.consent);
  const dirty = Boolean(row && draft && JSON.stringify(toDraft(row)) !== JSON.stringify(draft));
  const pendingEdit = row ? hasUnreviewedEdit(row) : false;
  const canSubmit = consent && !dirty && row && (row.status === 'draft' || row.status === 'rejected' || pendingEdit);

  return (
    <section id="showcase" className="max-w-2xl scroll-mt-20 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="border-b border-slate-100 pb-3">
        <h3 className="text-sm font-semibold text-slate-800">{t('showcase.card_title')}</h3>
        <p className="mt-1 text-xs text-slate-500">
          {t('showcase.card_desc')}
        </p>
      </div>

      {!summary.migrated && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('showcase.not_ready')}</p>
      )}

      {summary.migrated && row && draft && summary.shop && (
        <>
          <label className="flex items-start justify-between gap-3 rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700">
            <span>
              {t('showcase.consent_label')}
              <span className="mt-0.5 block text-xs text-slate-500">{t('showcase.consent_version', undefined, { version: row.consent_version ?? t('showcase.version_current') })} · <a className="underline" href="/privacy-policy">{t('showcase.privacy_link')}</a></span>
            </span>
            <input type="checkbox" className="mt-1 h-4 w-4" checked={consent} disabled={busy} onChange={(e) => void toggleConsent(e.target.checked)} />
          </label>

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-600">{t('showcase.status')}</span>
            <ShowcaseStatusPill status={consent ? row.status : row.status === 'revoked' ? 'revoked' : 'none'} published={summary.published} />
            {pendingEdit && <span className="text-xs text-amber-700">{t('showcase.pending_edit')}</span>}
          </div>
          {row.reject_reason && consent && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{t('showcase.team_says')} {row.reject_reason}</p>
          )}

          <fieldset disabled={!consent || busy} className={`space-y-4 ${consent ? '' : 'opacity-50'}`}>
            <div>
              <p className="mb-2 text-xs font-medium text-slate-600">{t('showcase.fields_title')}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {FLAG_LABELS.map(([key, labelKey]) => (
                  <label key={key} className="flex items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" checked={draft[key]} onChange={(e) => setDraft((d) => (d ? { ...d, [key]: e.target.checked } : d))} />
                    {t(labelKey)}
                  </label>
                ))}
              </div>
              {draft.show_logo && !summary.shop.logo_url && <p className="mt-1 text-xs text-slate-500">{t('showcase.no_logo')}</p>}
            </div>

            <div className="space-y-1">
              <label htmlFor="showcase_area" className="text-xs font-medium text-slate-600">{t('showcase.area_label')}</label>
              <input
                id="showcase_area"
                className="input"
                maxLength={SHOWCASE_AREA_MAX}
                placeholder={t('showcase.area_placeholder')}
                value={draft.area_label ?? ''}
                onChange={(e) => setDraft((d) => (d ? { ...d, area_label: e.target.value } : d))}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="showcase_quote" className="text-xs font-medium text-slate-600">{t('showcase.quote_label')}</label>
              <textarea
                id="showcase_quote"
                className="input min-h-[80px]"
                maxLength={SHOWCASE_QUOTE_MAX}
                placeholder={t('showcase.quote_placeholder')}
                value={draft.quote ?? ''}
                onChange={(e) => setDraft((d) => (d ? { ...d, quote: e.target.value } : d))}
              />
              <p className="text-right text-xs text-slate-400">{(draft.quote ?? '').length}/{SHOWCASE_QUOTE_MAX}</p>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-slate-600">{t('showcase.preview_title')}</p>
              <PreviewCard shop={summary.shop} draft={draft} />
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-outline" disabled={!consent || !dirty || busy} onClick={() => void send(draft, t('showcase.saved'))}>
              {t('showcase.save')}
            </button>
            <button type="button" className="btn-primary" disabled={!canSubmit || busy} onClick={() => void send({ submit: true }, t('showcase.submitted_toast'))}>
              {t('showcase.submit')}
            </button>
            {dirty && <span className="text-xs text-slate-500">{t('showcase.save_first')}</span>}
            {!dirty && row.status === 'pending' && <span className="text-xs text-slate-500">{t('showcase.waiting_review')}</span>}
          </div>
        </>
      )}
    </section>
  );
}

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { describePriceItem } from '@/lib/line/messages-price';
import type { PriceCardItem, PriceCardModel, PriceCardService } from '@/lib/line/price-card';
import type { Lang } from '@/lib/i18n/types';
import { useTranslation } from '@/lib/i18n/useTranslation';

type PriceCardState = {
  enabled: boolean;
  ready: boolean;
  empty: boolean;
  model: PriceCardModel;
  shop_name: string;
  auto_reply_enabled: boolean;
  price_button: 'price_card' | 'message' | null;
  rich_menu_published: boolean;
};

type Translate = (key: string, fallback?: string, params?: Record<string, string | number>) => string;

/**
 * One card of the preview, built from the same texts as the real Flex card.
 * The preview always shows the Thai card: it is what most customers receive.
 */
function PreviewCard({ item, shopName, t }: { item: PriceCardItem; shopName: string; t: Translate }) {
  const cardLang: Lang = 'th';
  const view = describePriceItem(item, cardLang);
  return (
    <div className="flex w-56 shrink-0 flex-col overflow-hidden rounded-2xl bg-white text-slate-900 shadow-sm">
      {item.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.imageUrl} alt={t('pc.photo_alt', undefined, { name: item.title })} className="aspect-[3/2] w-full object-cover" />
      ) : (
        <div className="bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">{shopName}</div>
      )}
      <div className="flex flex-1 flex-col gap-0.5 px-3 py-3">
        <div className="text-base font-semibold leading-snug">{item.title}</div>
        {item.serviceName ? <div className="text-xs text-slate-500">{item.serviceName}</div> : null}
        {item.subtitle ? <div className="text-xs text-slate-500">{item.subtitle}</div> : null}
        {view.single ? <div className="mt-2 text-xl font-semibold text-emerald-700">{view.single}</div> : null}
        {view.unit ? <div className="text-xs text-slate-500">{view.unit}</div> : null}
        {view.rows.map((row, i) => (
          <div key={i} className="flex justify-between gap-2 text-sm">
            <span className="text-slate-700">{row.label}</span>
            <span className="whitespace-nowrap font-semibold">{row.price}</span>
          </div>
        ))}
        {view.discount ? <div className="mt-1 text-xs font-semibold text-emerald-700">{view.discount}</div> : null}
      </div>
      <div className="px-3 pb-3">
        <div className="rounded-lg bg-emerald-600 py-2 text-center text-sm font-medium text-white">{t('pc.book')}</div>
      </div>
    </div>
  );
}

/** One service row of the list layout preview. */
function PreviewListRow({ service }: { service: PriceCardService }) {
  const view = describePriceItem(service, 'th');
  return (
    <div className="border-t border-slate-200 py-2 first:border-t-0">
      <div className="flex justify-between gap-2 text-sm">
        <span className="font-semibold">{service.name}</span>
        {view.single ? <span className="whitespace-nowrap font-semibold">{view.single}</span> : null}
      </div>
      {view.unit ? <div className="text-xs text-slate-500">{view.unit}</div> : null}
      {view.rows.map((row, i) => (
        <div key={i} className="flex justify-between gap-2 text-sm">
          <span className="text-slate-700">{row.label}</span>
          <span className="whitespace-nowrap font-semibold">{row.price}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * "การ์ดราคาใน LINE" section of /portal/line-settings: the switch, where the
 * prices come from, when the bot answers, and the shop's own card as customers
 * get it (`GET /api/price-card`). The card itself is built on the server from
 * the prices of the services / resources pages; nothing is typed in here.
 */
export function PriceCardSettingsCard() {
  const { t } = useTranslation('portalSettings');
  const [state, setState] = useState<PriceCardState | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/price-card', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as { data?: PriceCardState };
      if (!res.ok || !json.data) return setLoadError(true);
      setState(json.data);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Save the switch; on failure the checkbox goes back and the reason shows. */
  const toggle = async (enabled: boolean) => {
    if (!state) return;
    setBusy(true);
    setSaveError(null);
    try {
      const res = await fetch('/api/price-card', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setSaveError(json.error ?? t('pc.save_failed'));
      setState({ ...state, enabled });
    } catch {
      setSaveError(t('pc.save_failed'));
    } finally {
      setBusy(false);
    }
  };

  const shell = 'mt-4 max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm';

  if (loadError) {
    return (
      <section id="price-card" className={`${shell} text-sm text-slate-600`}>
        {t('pc.load_failed')}{' '}
        <button type="button" className="underline" onClick={() => void load()}>{t('retry')}</button>
      </section>
    );
  }
  if (!state) return <section id="price-card" className={`${shell} text-sm text-slate-500`}>{t('loading')}</section>;

  const warnings: string[] = [];
  if (state.enabled && !state.empty) {
    if (!state.price_button) warnings.push(t('pc.no_button'));
    else if (!state.rich_menu_published) warnings.push(t('pc.not_published'));
    else if (state.price_button === 'message' && !state.auto_reply_enabled) warnings.push(t('pc.message_button'));
    if (!state.auto_reply_enabled && state.price_button !== 'message') warnings.push(t('pc.typed_off'));
  }

  return (
    <section id="price-card" className={shell}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">{t('pc.title')}</h2>
        <span className="rounded-full bg-emerald-50 px-3 py-0.5 text-xs text-emerald-800">{t('pc.all_plans')}</span>
      </div>

      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={state.enabled} disabled={busy || !state.ready} onChange={(e) => void toggle(e.target.checked)} />
        <span>
          {t('pc.switch')}
          <span className="mt-0.5 block text-xs text-slate-500">{t('pc.switch_help')}</span>
        </span>
      </label>
      {!state.ready ? <p className="mt-2 text-xs text-amber-800">{t('pc.not_ready')}</p> : null}
      {saveError ? <p role="alert" className="mt-2 text-xs text-rose-700">{saveError}</p> : null}

      <div className="mt-4 text-sm text-slate-700">
        <div className="font-medium text-slate-900">{t('pc.source_title')}</div>
        <p className="mt-0.5">{t('pc.source_body')}</p>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
          <Link className="text-emerald-800 underline" href="/portal/services">{t('pc.link_services')}</Link>
          <Link className="text-emerald-800 underline" href="/portal/resources">{t('pc.link_resources')}</Link>
        </div>
      </div>

      <div className="mt-4 text-sm text-slate-700">
        <div className="font-medium text-slate-900">{t('pc.when_title')}</div>
        <ul className="mt-0.5 list-disc pl-5">
          <li>{t('pc.when_button')}</li>
          <li>{t('pc.when_typed')}</li>
          <li>{t('pc.when_free')}</li>
        </ul>
      </div>

      {warnings.length > 0 ? (
        <div className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {warnings.map((w) => <p key={w}>{w}</p>)}
          <Link className="mt-1 inline-block font-medium underline" href="/portal/rich-menu">{t('pc.go_rich_menu')}</Link>
        </div>
      ) : null}

      <div className="mt-4 rounded-xl bg-slate-200 p-4">
        <div className="text-xs font-medium text-slate-700">{t('pc.preview')}</div>
        {!state.enabled ? (
          <p className="mt-2 rounded-xl bg-white p-4 text-sm text-slate-600">{t('pc.off')}</p>
        ) : state.empty ? (
          <p className="mt-2 rounded-xl bg-white p-4 text-sm text-slate-600">{t('pc.empty')}</p>
        ) : state.model.layout === 'cards' ? (
          <>
            <div className="mt-2 flex gap-2 overflow-x-auto pb-2">
              {state.model.cards.map((item, i) => <PreviewCard key={i} item={item} shopName={state.shop_name} t={t} />)}
            </div>
            {state.model.cards.length > 1 ? <p className="text-xs text-slate-600">{t('pc.preview_swipe')}</p> : null}
          </>
        ) : (
          <>
            <div className="mt-2 max-w-sm rounded-2xl bg-white p-4 text-slate-900">
              {state.model.services.map((service, i) => <PreviewListRow key={i} service={service} />)}
            </div>
            <p className="mt-2 text-xs text-slate-600">{t('pc.preview_list')}</p>
          </>
        )}
      </div>
    </section>
  );
}

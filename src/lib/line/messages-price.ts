/**
 * Flex message of the shop's price card (see `price-card.ts` for the rules).
 *
 * Card layout = a carousel that looks like a LINE "card message": photo, name,
 * price, one "จองคิว" button per card. List layout = the fallback for shops
 * with more than 12 priced items: every service in one bubble.
 */

import { formatMoney, formatNumber } from '@/lib/i18n/format';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';
import type { ConsecutiveDiscount } from '@/lib/pricing/quote';
import { LIST_SERVICES_PER_BUBBLE, type PriceCardItem, type PriceCardLine, type PriceCardModel, type PriceCardService } from './price-card';

const GREEN = '#12a862';

/** Room kept under LINE's 50 KB carousel limit for the list layout. */
const LIST_CAROUSEL_BUDGET_BYTES = 45_000;

/** Short weekday names, index 0 = Sunday. Names of days, not dictionary copy. */
const DAY_NAMES: Record<Lang, readonly string[]> = {
  th: ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

export type PriceCardFlexOptions = {
  shopName: string;
  /** `liff.line.me` link of the booking tab (`resolveCustomerLiffUrl`). No link = no button. */
  bookingUrl?: string;
  lang?: Lang;
};

function tx(lang: Lang, key: string, params?: Record<string, string | number>): string {
  return serverT(lang, `line.${key}`, params);
}

/**
 * "500 บาท" / "390–500 บาท" (English: "THB 500" / "THB 390–500").
 *
 * @param min - Lowest price.
 * @param max - Highest price.
 * @param lang - Display language.
 */
export function priceRangeText(min: number, max: number, lang: Lang): string {
  if (max <= min) return formatMoney(min, lang);
  const range = `${formatNumber(min)}–${formatNumber(max)}`;
  return lang === 'th' ? `${range} บาท` : `THB ${range}`;
}

/**
 * "จ–ศ" for a run of days, "จ, พ, ศ" otherwise, "ทุกวัน" for all seven.
 *
 * @param weekdays - 0 = Sunday … 6 = Saturday, Monday-first order; null = every day.
 * @param lang - Display language.
 */
export function weekdaysLabel(weekdays: readonly number[] | null, lang: Lang): string {
  if (!weekdays || weekdays.length === 0 || weekdays.length >= 7) return tx(lang, 'price_every_day');
  const names = DAY_NAMES[lang];
  const pos = weekdays.map((d) => (d + 6) % 7);
  const isRun = pos.every((p, i) => i === 0 || p === pos[i - 1] + 1);
  if (isRun && weekdays.length >= 2) return `${names[weekdays[0]]}–${names[weekdays[weekdays.length - 1]]}`;
  return weekdays.map((d) => names[d]).join(', ');
}

/** Left-hand label of a price line. */
function lineLabel(line: PriceCardLine, lang: Lang): string {
  if (line.kind === 'band') return `${weekdaysLabel(line.weekdays, lang)} ${line.timeFrom}–${line.timeTo}`;
  if (line.kind === 'other') return tx(lang, 'price_other_times');
  return '';
}

/** "ต่อรอบ (60 นาที)", "60 นาที", "ต่อรอบ" or '' — what the price buys. */
function unitText(item: { perRound: boolean; durationMinutes: number | null }, lang: Lang): string {
  if (item.perRound) {
    return item.durationMinutes ? tx(lang, 'price_per_round_min', { min: item.durationMinutes }) : tx(lang, 'price_per_round');
  }
  return item.durationMinutes ? tx(lang, 'price_minutes', { min: item.durationMinutes }) : '';
}

function discountText(discount: ConsecutiveDiscount, lang: Lang): string {
  return discount.type === 'percent'
    ? tx(lang, 'price_discount_percent', { v: formatNumber(discount.value) })
    : tx(lang, 'price_discount_amount', { v: formatMoney(discount.value, lang) });
}

/** Display-ready texts of one card or list row, for the portal preview. */
export type PriceCardDisplay = {
  /** One price shown large ("500 บาท"), or null when the item has time ranges. */
  single: string | null;
  unit: string;
  rows: Array<{ label: string; price: string }>;
  discount: string | null;
};

/**
 * The same texts `priceCardFlex` prints for one item, so the portal preview
 * cannot drift from the real card.
 *
 * @param item - A card or a list row of the model.
 * @param lang - Display language.
 */
export function describePriceItem(
  item: { lines: PriceCardLine[]; perRound: boolean; durationMinutes: number | null; discount: ConsecutiveDiscount | null },
  lang: Lang,
): PriceCardDisplay {
  const first = item.lines[0];
  const isSingle = item.lines.length === 1 && first.kind !== 'band' && first.kind !== 'other';
  const money = (line: PriceCardLine) => priceRangeText(line.priceMin, line.priceMax, lang);
  return {
    single: isSingle ? (first.kind === 'from' ? tx(lang, 'price_from', { price: money(first) }) : money(first)) : null,
    unit: unitText(item, lang),
    rows: isSingle ? [] : item.lines.map((line) => ({ label: lineLabel(line, lang) || '-', price: money(line) })),
    discount: item.discount ? discountText(item.discount, lang) : null,
  };
}

/** Rows of price lines: one big figure for a single price, a small table for time ranges. */
function priceRows(item: { lines: PriceCardLine[]; perRound: boolean; durationMinutes: number | null }, lang: Lang, big: boolean): object[] {
  const unit = unitText(item, lang);
  const single = item.lines.length === 1 && item.lines[0].kind !== 'band' && item.lines[0].kind !== 'other';
  if (single) {
    const line = item.lines[0];
    const money = priceRangeText(line.priceMin, line.priceMax, lang);
    const text = line.kind === 'from' ? tx(lang, 'price_from', { price: money }) : money;
    return [
      { type: 'text', text, weight: 'bold', size: big ? 'xl' : 'sm', color: big ? '#0b6b37' : '#111827', margin: big ? 'md' : 'none', wrap: true },
      ...(unit ? [{ type: 'text', text: unit, size: 'xs', color: '#6b7280' }] : []),
    ];
  }
  return [
    ...(unit ? [{ type: 'text', text: unit, size: 'xs', color: '#6b7280', margin: big ? 'md' : 'none' }] : []),
    ...item.lines.map((line) => ({
      type: 'box',
      layout: 'horizontal',
      spacing: 'sm',
      contents: [
        { type: 'text', text: lineLabel(line, lang) || '-', size: 'sm', color: '#374151', flex: 3, wrap: true },
        { type: 'text', text: priceRangeText(line.priceMin, line.priceMax, lang), size: 'sm', color: '#111827', weight: 'bold', flex: 2, align: 'end' },
      ],
    })),
  ];
}

function bookButton(opts: PriceCardFlexOptions, lang: Lang): object[] {
  if (!opts.bookingUrl) return [];
  return [{ type: 'button', style: 'primary', color: GREEN, height: 'sm', action: { type: 'uri', label: tx(lang, 'fallback_book'), uri: opts.bookingUrl } }];
}

/** One card of the card-message carousel. */
function cardBubble(item: PriceCardItem, opts: PriceCardFlexOptions, lang: Lang): object {
  const body: object[] = [{ type: 'text', text: item.title, weight: 'bold', size: 'lg', color: '#111827', wrap: true }];
  if (item.serviceName) body.push({ type: 'text', text: item.serviceName, size: 'xs', color: '#6b7280', wrap: true });
  if (item.subtitle) body.push({ type: 'text', text: item.subtitle, size: 'xs', color: '#6b7280', wrap: true });
  body.push(...priceRows(item, lang, true));
  if (item.discount) body.push({ type: 'text', text: discountText(item.discount, lang), size: 'xs', color: '#0b6b37', weight: 'bold', wrap: true, margin: 'sm' });
  if (item.hasMoreDetail) body.push({ type: 'text', text: tx(lang, 'price_more_detail'), size: 'xxs', color: '#6b7280', wrap: true, margin: 'sm' });

  const footer = bookButton(opts, lang);
  return {
    type: 'bubble',
    size: 'kilo',
    ...(item.imageUrl
      ? { hero: { type: 'image', url: item.imageUrl, size: 'full', aspectRatio: '3:2', aspectMode: 'cover' } }
      : {
          header: {
            type: 'box',
            layout: 'vertical',
            backgroundColor: GREEN,
            paddingAll: '12px',
            contents: [{ type: 'text', text: opts.shopName, color: '#ffffff', size: 'xs', weight: 'bold' }],
          },
        }),
    body: { type: 'box', layout: 'vertical', spacing: 'xs', contents: body },
    ...(footer.length > 0 ? { footer: { type: 'box', layout: 'vertical', contents: footer } } : {}),
  };
}

/** One service block of the list layout. */
function listBlock(service: PriceCardService, lang: Lang): object {
  const contents: object[] = [{ type: 'text', text: service.name, weight: 'bold', size: 'md', color: '#111827', wrap: true }];
  if (service.lines.length > 0) contents.push(...priceRows(service, lang, false));
  else if (service.durationMinutes) contents.push({ type: 'text', text: tx(lang, 'price_minutes', { min: service.durationMinutes }), size: 'xs', color: '#6b7280' });
  if (service.discount) contents.push({ type: 'text', text: discountText(service.discount, lang), size: 'xs', color: '#0b6b37', weight: 'bold', wrap: true });
  if (service.hasMoreDetail) contents.push({ type: 'text', text: tx(lang, 'price_more_detail_list'), size: 'xxs', color: '#6b7280', wrap: true });
  return { type: 'box', layout: 'vertical', spacing: 'xs', contents };
}

/** One bubble of the list layout (up to `LIST_SERVICES_PER_BUBBLE` services). */
function listBubble(services: PriceCardService[], hiddenNote: string | null, opts: PriceCardFlexOptions, lang: Lang): object {
  const body: object[] = [];
  services.forEach((service, i) => {
    if (i > 0) body.push({ type: 'separator', margin: 'md' });
    body.push({ ...listBlock(service, lang), ...(i > 0 ? { margin: 'md' } : {}) });
  });
  if (hiddenNote) body.push({ type: 'text', text: hiddenNote, size: 'xs', color: '#6b7280', wrap: true, margin: 'lg' });
  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: GREEN,
      paddingAll: '14px',
      contents: [{ type: 'text', text: tx(lang, 'price_title', { shop: opts.shopName }), color: '#ffffff', weight: 'bold', size: 'md', wrap: true }],
    },
    body: { type: 'box', layout: 'vertical', contents: body },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        ...bookButton(opts, lang),
        { type: 'button', style: 'link', height: 'sm', action: { type: 'message', label: tx(lang, 'btn_contact_staff'), text: tx(lang, 'say_contact_staff') } },
      ],
    },
  };
}

/**
 * Flex message of a shop's prices.
 *
 * @param model - Result of `buildPriceCardModel` (must not be empty).
 * @param opts.shopName - Shop name for the alt text and headers.
 * @param opts.bookingUrl - Link of the "จองคิว" button.
 * @param opts.lang - Language of the card (default Thai). Names the shop typed are never translated.
 * @returns A LINE Flex message: one bubble, or a carousel.
 */
export function priceCardFlex(model: PriceCardModel, opts: PriceCardFlexOptions) {
  const lang: Lang = opts.lang ?? 'th';
  let bubbles: object[];
  if (model.layout === 'cards') {
    bubbles = model.cards.map((item) => cardBubble(item, opts, lang));
  } else {
    // LINE refuses a carousel above 50 KB. Long names and many time ranges can
    // pass that well before 30 services, so bubbles are added only while the
    // whole message stays inside the budget; the rest is counted in the note.
    const chunks: PriceCardService[][] = [];
    for (let i = 0; i < model.services.length; i += LIST_SERVICES_PER_BUBBLE) chunks.push(model.services.slice(i, i + LIST_SERVICES_PER_BUBBLE));
    const build = (count: number) => {
      const shown = chunks.slice(0, count);
      const hidden = model.hiddenCount + chunks.slice(count).reduce((n, c) => n + c.length, 0);
      return shown.map((chunk, i) => listBubble(chunk, i === shown.length - 1 && hidden > 0 ? tx(lang, 'price_list_more', { n: hidden }) : null, opts, lang));
    };
    let count = chunks.length;
    bubbles = build(count);
    while (count > 1 && new TextEncoder().encode(JSON.stringify(bubbles)).length > LIST_CAROUSEL_BUDGET_BYTES) {
      count -= 1;
      bubbles = build(count);
    }
  }
  return {
    type: 'flex',
    altText: tx(lang, 'price_title', { shop: opts.shopName }).slice(0, 400),
    contents: bubbles.length === 1 ? bubbles[0] : { type: 'carousel', contents: bubbles },
  };
}

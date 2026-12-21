/**
 * Flex messages for customer automations (post-service follow-up, win-back).
 * Kept apart from `messages.ts`, which holds the transactional booking cards.
 */

import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

/**
 * Text of an automation card in the customer's language.
 * @param lang Language of the card.
 * @param key Key inside the `linePay` namespace.
 * @param params Values for `{name}` placeholders.
 */
function tx(lang: Lang, key: string, params?: Record<string, string | number>): string {
  return serverT(lang, `linePay.${key}`, params);
}

type FlexButton = Record<string, unknown>;

/** Cuts a label LINE would reject (button labels max 40 chars; we keep it shorter). */
function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Thank-you card sent a while after a completed queue.
 *
 * @param payload.reviewUrl - Shop's review link (https), adds "ให้คะแนนร้าน".
 * @param payload.bookUrl - LIFF booking link, adds "จองครั้งถัดไป".
 */
export function followupThanksFlex(payload: {
  shopName: string;
  service: string;
  customerName?: string | null;
  reviewUrl?: string | null;
  bookUrl?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const greeting = payload.customerName
    ? tx(lang, 'followup_greeting_name', { name: clip(payload.customerName, 30) })
    : tx(lang, 'followup_greeting');
  const buttons: FlexButton[] = [];
  if (payload.reviewUrl) {
    buttons.push({
      type: 'button',
      style: 'primary',
      color: '#12a862',
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'followup_review'), uri: payload.reviewUrl },
    });
  }
  if (payload.bookUrl) {
    buttons.push({
      type: 'button',
      style: payload.reviewUrl ? 'secondary' : 'primary',
      ...(payload.reviewUrl ? {} : { color: '#12a862' }),
      height: 'sm',
      action: { type: 'uri', label: tx(lang, 'followup_book_next'), uri: payload.bookUrl },
    });
  }

  return {
    type: 'flex',
    altText: `${greeting} — ${payload.shopName}`,
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#12a862',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: greeting, color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [
          { type: 'text', text: tx(lang, 'service_row', { service: payload.service }), size: 'sm', color: '#374151', wrap: true },
          {
            type: 'text',
            text: payload.reviewUrl
              ? tx(lang, 'followup_body_review')
              : tx(lang, 'followup_body'),
            size: 'sm',
            color: '#111827',
            wrap: true,
            margin: 'md',
          },
        ],
      },
      ...(buttons.length > 0 ? { footer: { type: 'box', layout: 'vertical', spacing: 'sm', contents: buttons } } : {}),
    },
  };
}

/**
 * "We miss you" card for a regular customer who is past their usual return date.
 *
 * @param payload.daysSince - Days since the last completed visit.
 * @param payload.lastService - Service of that visit, used as the hook.
 */
export function winbackFlex(payload: {
  shopName: string;
  customerName?: string | null;
  lastService?: string | null;
  daysSince: number;
  bookUrl?: string | null;
  /** Language of the card; Thai when omitted. */
  lang?: Lang;
}) {
  const lang = payload.lang ?? 'th';
  const who = payload.customerName ? tx(lang, 'winback_who_name', { name: clip(payload.customerName, 30) }) : tx(lang, 'winback_who');
  const since = payload.daysSince >= 60
    ? tx(lang, 'winback_months', { n: Math.round(payload.daysSince / 30) })
    : tx(lang, 'winback_days', { n: payload.daysSince });
  const hook = payload.lastService
    ? tx(lang, 'winback_hook_service', { service: clip(payload.lastService, 40), since })
    : tx(lang, 'winback_hook', { since });

  return {
    type: 'flex',
    altText: tx(lang, 'winback_alt', { shop: payload.shopName, who }),
    contents: {
      type: 'bubble',
      size: 'kilo',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#12a862',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: payload.shopName, color: '#ffffffcc', size: 'xs' },
          { type: 'text', text: tx(lang, 'winback_title', { who }), color: '#ffffff', weight: 'bold', size: 'xl', margin: 'sm', wrap: true },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        contents: [{ type: 'text', text: hook, size: 'sm', color: '#111827', wrap: true }],
      },
      ...(payload.bookUrl
        ? {
            footer: {
              type: 'box',
              layout: 'vertical',
              spacing: 'sm',
              contents: [
                {
                  type: 'button',
                  style: 'primary',
                  color: '#12a862',
                  height: 'sm',
                  action: { type: 'uri', label: tx(lang, 'winback_book'), uri: payload.bookUrl },
                },
              ],
            },
          }
        : {}),
    },
  };
}

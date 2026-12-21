/**
 * Thai / English pairs of the same screens, for reviewing the two-language
 * rollout. Run with SCREENSHOT_OUTPUT_DIR set so the marketing pictures are
 * left alone:
 *
 *   SCREENSHOT_OUTPUT_DIR=/some/folder npm run screenshots -- i18n-th-login i18n-en-login …
 *
 * None of these needs a portal login: the portal parts use the dev-only
 * preview pages under /dev-preview.
 */
import type { Shot, Viewport } from './shots.mts';

const MOBILE: Viewport = { width: 390, height: 844 };
const LAPTOP: Viewport = { width: 1280, height: 800 };
const CARD: Viewport = { width: 900, height: 1000 };
const TV: Viewport = { width: 1920, height: 1080 };

/** Texts the walk-through clicks or waits for, per language. */
const WORDS = {
  th: { next: 'ถัดไป: เลือกคิว', slots: 'เวลาว่าง ·' },
  en: { next: 'Next: pick a time', slots: 'Available times ·' },
} as const;

const CANCEL_POLICY = { data: { cancel_policy_ready: true, cancel_policy_enabled: true, cancel_cutoff_hours: 4 } };
const CREDITS = {
  data: {
    ready: true,
    balance: 180,
    ledger: [
      { id: '3', kind: 'grant', amount: 180, balance_after: 180, note: null, queue: 'A012', created_at: '2026-12-10T03:05:00Z' },
      { id: '2', kind: 'redeem', amount: -100, balance_after: 0, note: null, queue: 'A004', created_at: '2026-12-02T10:40:00Z' },
    ],
  },
};

/**
 * The shots of one language.
 * @param lang Language to pin with the `app_lang` cookie.
 * @returns Shots named `i18n-<lang>-<screen>`.
 */
function pair(lang: 'th' | 'en'): Shot[] {
  const base = { lang, dir: 'i18n', fixedDate: '2026-12-21' } as const;
  return [
    { ...base, name: `i18n-${lang}-login`, kind: 'display', path: '/login', viewport: LAPTOP },
    { ...base, name: `i18n-${lang}-register`, kind: 'display', path: '/register', viewport: LAPTOP },
    { ...base, name: `i18n-${lang}-liff-services`, kind: 'liff', path: '/liff/{shopKey}', viewport: MOBILE, business: 'barber' },
    {
      ...base,
      name: `i18n-${lang}-liff-slots`,
      kind: 'liff',
      path: '/liff/{shopKey}',
      viewport: MOBILE,
      business: 'barber',
      clickTexts: [WORDS[lang].next],
      waitForText: WORDS[lang].slots,
      scrollToText: WORDS[lang].slots,
    },
    { ...base, name: `i18n-${lang}-liff-my-queue`, kind: 'liff', path: '/liff/{shopKey}/member', viewport: MOBILE, business: 'barber' },
    { ...base, name: `i18n-${lang}-line-cards`, kind: 'display', path: `/dev-preview/line-cards?lang=${lang}`, viewport: { width: 1010, height: 900 }, fullPage: true },
    {
      ...base,
      name: `i18n-${lang}-portal-cancel-policy`,
      kind: 'display',
      path: '/dev-preview/cancel-policy?view=card',
      viewport: CARD,
      routes: { '/api/shop-display-settings': CANCEL_POLICY },
    },
    {
      ...base,
      name: `i18n-${lang}-portal-credit`,
      kind: 'display',
      path: '/dev-preview/cancel-policy?view=credit',
      viewport: CARD,
      routes: { '/api/customer-credits': CREDITS },
    },
    { ...base, name: `i18n-${lang}-signage`, kind: 'display', path: `/dev-preview/signage?lang=${lang}`, viewport: TV },
  ];
}

export const I18N_REVIEW: Shot[] = [...pair('th'), ...pair('en')];

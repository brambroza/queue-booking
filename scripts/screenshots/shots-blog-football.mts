/**
 * Shots for the blog post `football-field-booking-via-line`: the LIFF booking
 * page of a sample football field with a price per time range, two rounds
 * picked in a row and the consecutive-round discount in the order summary.
 *
 * The `football` sample catalog is served in place of the demo shop's own, and
 * `/meta` is patched with the price rules, so no portal login is needed and
 * nothing is written. The shop name is fictional.
 *
 * Output: public/images/product/football/.
 * Run: npm run screenshots -- fb-liff-services fb-liff-price-bands fb-liff-two-rounds
 */

import type { BodyPatch, Shot } from './shots.mts';

const MOBILE = { width: 390, height: 844 };
const LIFF_META = '/api/public/shop/{shopKey}/meta';
const LIFF_SLOTS = '/api/public/shop/{shopKey}/slots';

/** Afternoon price, evening price and the discount per following round, in baht. */
const DAY_PRICE = 800;
const EVENING_PRICE = 1200;
const FOLLOWING_ROUND_DISCOUNT = 100;

type MetaBody = { data?: { shop?: object; services?: Array<{ id: string }> } };

/**
 * Turn on multi-pick and add the price rules of the first service to `/meta`.
 * @param body The sampled `/meta` body.
 * @returns The body with pricing.
 */
const withPricing: BodyPatch = (body) => {
  const meta = body as MetaBody;
  const serviceId = meta.data?.services?.[0]?.id ?? '';
  const rule = (time_from: string, time_to: string, price: number) => ({ resource_id: null, branch_id: null, weekday: null, time_from, time_to, price });
  return {
    ...meta,
    data: {
      ...meta.data,
      shop: {
        ...meta.data?.shop,
        multi_slot_enabled: true,
        one_booking_per_day: false,
        liff_show_multi_pick_hint: true,
        liff_show_price_bands: true,
        liff_show_consecutive_discount: true,
      },
      pricing: {
        [serviceId]: {
          rules: [rule('09:00', '17:00', DAY_PRICE), rule('17:00', '00:00', EVENING_PRICE)],
          discount: { type: 'amount', value: FOLLOWING_ROUND_DISCOUNT },
        },
      },
    },
  };
};

/**
 * Hourly rounds from 15:00 to 23:00, two of them taken.
 * @returns A `/slots` body.
 */
function hourlySlots(): unknown {
  const taken = new Set(['19:00', '20:00']);
  const slots = Array.from({ length: 9 }, (_, i) => `${15 + i}:00`).map((time) => ({
    slot_time: `${time}:00`,
    capacity: 1,
    booked_count: taken.has(time) ? 1 : 0,
    remaining_capacity: taken.has(time) ? 0 : 1,
    is_past: false,
  }));
  return { data: slots, meta: { reason: 'ok', hint: '', open_slots: slots.length - taken.size, today: '', has_working_hours: true, is_holiday: false } };
}

const BASE: Pick<Shot, 'kind' | 'path' | 'viewport' | 'business' | 'dir' | 'patch' | 'routes'> = {
  kind: 'liff',
  path: '/liff/{shopKey}',
  viewport: MOBILE,
  business: 'football',
  dir: 'football',
  patch: { [LIFF_META]: withPricing },
  routes: { [LIFF_SLOTS]: hourlySlots },
};

export const BLOG_FOOTBALL: Shot[] = [
  { ...BASE, name: 'fb-liff-services', fullPage: true },
  { ...BASE, name: 'fb-liff-price-bands', clickTexts: ['สนาม A (7 คน)', 'ถัดไป: เลือกคิว'], waitForText: 'เวลาว่าง ·', fullPage: true },
  { ...BASE, name: 'fb-liff-two-rounds', clickTexts: ['สนาม A (7 คน)', 'ถัดไป: เลือกคิว', '17:00', '18:00'], waitForText: 'เวลาว่าง ·', fullPage: true },
];

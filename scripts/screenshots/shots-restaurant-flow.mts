/**
 * Shots for docs/guides/restaurant-booking-flow.html: one customer booking a
 * table through LINE, from the service list to the shop calling the queue.
 *
 * Output: public/images/product/restaurant-flow/. Sample business: restaurant
 * (ครัวคุณแม่). Every name below is fictional. The booking, the check-in state
 * and the food order are answered from fixtures, so nothing is created.
 *
 * The story the screens tell: on Friday 4 Dec 2026 at 14:20 มะลิ books
 * "จองโต๊ะ 2 ที่นั่ง" at โต๊ะ 3 for 18:00 the same evening and gets queue A012.
 * The day is fixed (`fixedDate`) so every screen and the LINE cards drawn by
 * docs/guides/restaurant-flow-line.mjs show one date on every run.
 */

import { findBusiness } from './catalogs.mts';
import { feed, person } from './shots-signage-scenes.mts';
import type { BodyPatch, PatchContext, Shot } from './shots.mts';

const DIR = 'restaurant-flow';
const MOBILE = { width: 390, height: 844 };
const TV = { width: 1920, height: 1080 };

const QUEUE = 'A012';
const BOOKING_ID = 'sample-restaurant-booking';
const SERVICE = 'จองโต๊ะ 2 ที่นั่ง';
const BRANCH = 'สาขาลาดพร้าว';
const TABLE = 'โต๊ะ 3';
const TIME = '18:00';
const END_TIME = '19:30';
/** The day of the story: she books in the afternoon and comes in the evening. */
const STORY_DAY = '2026-12-04';
/** Id of โต๊ะ 3 in the sample catalog, so her queue card labels it "โต๊ะ" like a real booking. */
const TABLE_ID = findBusiness('restaurant')?.resources.find((r) => r.resource_name === TABLE)?.id ?? null;

const LIFF_META = '/api/public/shop/{shopKey}/meta';
const LIFF_SLOTS = '/api/public/shop/{shopKey}/slots';
const LIFF_BOOK = '/api/public/shop/{shopKey}/book';
const LIFF_MENU = '/api/public/shop/{shopKey}/fnb/menu';
const LIFF_MY_ORDERS = '/api/public/shop/{shopKey}/fnb/my-orders';
const DISPLAY = '/api/public/shop/{shopKey}/display';

/** Lunch rounds already gone by the time the customer books dinner. */
const LUNCH = ['11:00', '11:30', '12:00', '12:30', '13:00', '13:30'];
/** Dinner rounds at โต๊ะ 3: another party holds 20:00, so a 90-minute sitting cannot start from 19:00 on. */
const DINNER: Array<[time: string, free: boolean]> = [
  ['17:00', true],
  ['17:30', true],
  ['18:00', true],
  ['18:30', true],
  ['19:00', false],
  ['19:30', false],
  ['20:00', false],
  ['20:30', false],
];

/**
 * A restaurant's day in the LIFF time grid, in place of the generic office-hours sample.
 * @param body Sampled `/slots` body (its `meta` is kept).
 * @returns Body with lunch and dinner rounds.
 */
const restaurantSlots: BodyPatch = (body) => {
  const slots = body as { meta?: Record<string, unknown> };
  const data = [
    ...LUNCH.map((time) => ({ slot_time: `${time}:00`, capacity: 1, booked_count: 0, remaining_capacity: 1, is_past: true })),
    ...DINNER.map(([time, free]) => ({
      slot_time: `${time}:00`,
      capacity: 1,
      booked_count: free ? 0 : 1,
      remaining_capacity: free ? 1 : 0,
      is_past: false,
    })),
  ];
  return { ...slots, data, meta: { ...slots.meta, open_slots: DINNER.filter(([, free]) => free).length } };
};

/**
 * `/meta` of a restaurant that takes table bookings and nothing else: the demo
 * shop's own extras (hour packages, time-band prices, several slots per order,
 * forced resource choice) are switched off so the screens show the plain flow.
 * @param fnb Whether the shop takes food orders from the table (Professional plan and up).
 * @returns Body patch.
 */
const restaurantMeta = (fnb: boolean): BodyPatch => (body) => {
  const meta = body as { data?: { shop?: Record<string, unknown> } & Record<string, unknown> };
  return {
    ...meta,
    data: {
      ...meta.data,
      shop: {
        ...meta.data?.shop,
        logo_url: null,
        fnb_enabled: fnb,
        multi_slot_enabled: false,
        require_resource_choice: false,
        packages_enabled: false,
        one_booking_per_day: false,
      },
      payment: null,
      pricing: {},
      packages: null,
    },
  };
};

/** Response of "ยืนยันจองคิว": confirmed at once, nothing to pay. */
const bookResponse = (ctx: PatchContext) => ({
  data: {
    booking_id: BOOKING_ID,
    queue_number: QUEUE,
    status: 'confirmed',
    awaiting_payment: false,
    booking_date: ctx.today,
    booking_time: TIME,
    end_time: END_TIME,
    slot_count: 1,
    bookings: [{ booking_id: BOOKING_ID, queue_number: QUEUE, start_time: TIME }],
    branch_name: BRANCH,
    service_name: SERVICE,
    line_push_sent: true,
    line_push_error: null,
    qr_payment_created: false,
    payment: null,
  },
});

/**
 * The customer's queue as LIFF `/me` returns it.
 * @param ctx Capture day.
 * @param status Booking status to show.
 * @returns One booking row.
 */
function tableQueue(ctx: PatchContext, status: 'confirmed' | 'checked_in' | 'called') {
  const arrived = status !== 'confirmed';
  return {
    id: BOOKING_ID,
    queue_number: QUEUE,
    booking_date: ctx.today,
    start_time: `${TIME}:00`,
    end_time: `${END_TIME}:00`,
    status,
    note: null,
    created_at: new Date().toISOString(),
    resource_id: TABLE_ID,
    resource_name: TABLE,
    payment_status: null,
    payment_method: null,
    payment_amount: null,
    payment_expires_at: null,
    bank_provider: null,
    change_notified_at: null,
    change_acknowledged_at: null,
    checked_in_at: arrived ? new Date().toISOString() : null,
    called_at: status === 'called' ? new Date().toISOString() : null,
    branches: { branch_name: BRANCH },
    services: { service_name: SERVICE },
  };
}

/** LIFF `/me` with the customer's one queue in the given state. */
const meWith = (status: 'confirmed' | 'checked_in' | 'called') => (ctx: PatchContext) => ({
  data: {
    customer: { id: 'sample-customer', full_name: 'มะลิ ใจดี', phone: '0800000001', nickname: 'มะลิ' },
    was_registered: false,
    today: ctx.today,
    upcoming: [tableQueue(ctx, status)],
    history: [],
  },
});

/** A short Thai menu for the order-from-the-table screen. */
const MENU = {
  data: {
    enabled: true,
    items: [
      { id: 'm1', category: 'จานหลัก', item_name: 'ต้มยำกุ้งน้ำข้น', description: 'หม้อไฟ ทานได้ 2-3 คน', price: 220, image_url: null, is_available: true },
      { id: 'm2', category: 'จานหลัก', item_name: 'ปลากะพงทอดน้ำปลา', description: null, price: 320, image_url: null, is_available: true },
      { id: 'm3', category: 'จานหลัก', item_name: 'ผัดผักบุ้งไฟแดง', description: null, price: 90, image_url: null, is_available: true },
      { id: 'm4', category: 'จานหลัก', item_name: 'ปูผัดผงกะหรี่', description: null, price: 450, image_url: null, is_available: false },
      { id: 'm5', category: 'เครื่องดื่ม', item_name: 'ชามะนาว', description: null, price: 45, image_url: null, is_available: true },
      { id: 'm6', category: 'เครื่องดื่ม', item_name: 'น้ำเปล่า', description: null, price: 20, image_url: null, is_available: true },
    ],
  },
};

/**
 * The evening she walks into: her queue is being called to โต๊ะ 3. Start times
 * are minutes from the signage sample's 18:30 base.
 */
const eveningBoard = feed(() => ({
  shopName: 'ครัวคุณแม่',
  branchName: BRANCH,
  template: 'classic',
  theme: 'restaurant',
  serviceDone: 9,
  resources: [TABLE, 'โต๊ะ 7', 'โต๊ะ 12', 'โต๊ะ 15'],
  calling: [
    person(QUEUE, 'called', -30, 90, 'มะลิ', SERVICE, TABLE),
    person('A011', 'serving', -60, 90, 'ต้น', 'จองโต๊ะ 4 ที่นั่ง', 'โต๊ะ 7'),
    person('A010', 'serving', -60, 120, 'ออม', 'จองโต๊ะ 6-8 ที่นั่ง', 'โต๊ะ 12'),
  ],
  waiting: [
    person('A013', 'checked_in', 0, 60, 'พิม', 'คิวหน้าร้าน (Walk-in)', 'โต๊ะ 15'),
    person('A014', 'confirmed', 30, 90, 'นัท', 'จองโต๊ะ 4 ที่นั่ง', 'โต๊ะ 7'),
    person('A015', 'confirmed', 90, 90, 'ฝน', SERVICE, TABLE),
    person('A016', 'confirmed', 90, 120, 'บอส', 'จองโต๊ะ 6-8 ที่นั่ง', 'โต๊ะ 12'),
    person('A017', 'confirmed', 120, 90, 'แพร', 'จองโต๊ะ 4 ที่นั่ง', 'โต๊ะ 15'),
  ],
}));

/** The LIFF booking page of the sample restaurant, with a restaurant's hours. */
const LIFF_BOOKING: Pick<Shot, 'kind' | 'path' | 'viewport' | 'business' | 'dir' | 'patch' | 'fixedDate' | 'fixedTime'> = {
  kind: 'liff',
  path: '/liff/{shopKey}',
  viewport: MOBILE,
  business: 'restaurant',
  dir: DIR,
  fixedDate: STORY_DAY,
  fixedTime: '14:20:00',
  patch: { [LIFF_META]: restaurantMeta(false), [LIFF_SLOTS]: restaurantSlots },
};

/** The LIFF "my queue" page of the same customer. */
const LIFF_MEMBER: Pick<Shot, 'kind' | 'path' | 'viewport' | 'business' | 'dir' | 'patch' | 'fixedDate' | 'scrollToText' | 'scrollMargin'> = {
  kind: 'liff',
  path: '/liff/{shopKey}/member',
  viewport: MOBILE,
  business: 'restaurant',
  dir: DIR,
  fixedDate: STORY_DAY,
  patch: { [LIFF_META]: restaurantMeta(false) },
  // The profile form comes first; the queue card is what the step is about.
  scrollToText: 'คิวที่จองอยู่',
  scrollMargin: 20,
};

export const RESTAURANT_FLOW: Shot[] = [
  {
    // Step 1: her details are remembered from LINE; she picks the table size.
    ...LIFF_BOOKING,
    name: 'rf-liff-service',
    waitForText: SERVICE,
  },
  {
    // Step 1, lower half: the table by the window.
    ...LIFF_BOOKING,
    name: 'rf-liff-table',
    clickTexts: [TABLE],
    scrollToText: 'เลือกโต๊ะ',
    scrollMargin: 20,
  },
  {
    // Step 2: only the days the shop is open can be tapped.
    ...LIFF_BOOKING,
    name: 'rf-liff-date',
    clickTexts: [TABLE, 'ถัดไป: เลือกคิว'],
    waitForText: 'เวลาว่าง ·',
    scrollToText: 'เลือกวันที่',
    scrollMargin: 20,
  },
  {
    // Step 2, lower half: free, full and past rounds; 18:00 picked.
    ...LIFF_BOOKING,
    name: 'rf-liff-time',
    clickTexts: [TABLE, 'ถัดไป: เลือกคิว', TIME],
    scrollToText: 'เวลาว่าง ·',
    scrollMargin: 20,
  },
  {
    // After "ยืนยันจองคิว": the queue number.
    ...LIFF_BOOKING,
    name: 'rf-liff-success',
    clickTexts: [TABLE, 'ถัดไป: เลือกคิว', TIME, 'ยืนยันจองคิว'],
    waitForText: 'เลขคิวของคุณ',
    // The "จองคิวสำเร็จ" toast covers the header for a few seconds.
    delayMs: 6000,
    writes: { [LIFF_BOOK]: bookResponse },
  },
  {
    // At the door: "ฉันมาถึงแล้ว".
    ...LIFF_MEMBER,
    name: 'rf-liff-my-queue',
    fixedTime: '17:50:00',
    waitForText: 'ฉันมาถึงแล้ว',
    me: meWith('confirmed'),
  },
  {
    // Checked in, waiting to be called; the shop also takes orders from the table.
    ...LIFF_MEMBER,
    name: 'rf-liff-checked-in',
    fixedTime: '17:52:00',
    waitForText: 'เช็คอินแล้ว',
    me: meWith('checked_in'),
    patch: { [LIFF_META]: restaurantMeta(true) },
  },
  {
    // The shop pressed "เรียกคิว".
    ...LIFF_MEMBER,
    name: 'rf-liff-called',
    fixedTime: '18:01:00',
    waitForText: 'ถึงคิวของคุณแล้ว',
    me: meWith('called'),
  },
  {
    // Ordering from the table (two dishes added, nothing sent).
    name: 'rf-liff-order',
    kind: 'liff',
    path: '/liff/{shopKey}/order',
    viewport: MOBILE,
    business: 'restaurant',
    dir: DIR,
    fixedDate: STORY_DAY,
    fixedTime: '18:10:00',
    me: meWith('checked_in'),
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ['[data-testid="AddRoundedIcon"]', '[data-testid="AddRoundedIcon"]'],
    patch: { [LIFF_META]: restaurantMeta(true) },
    routes: { [LIFF_MENU]: MENU },
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
  },
  {
    // The screen at the front of the shop while her queue is called.
    name: 'rf-signage-tv',
    kind: 'display',
    path: '/display/{shopKey}',
    viewport: TV,
    business: 'restaurant',
    dir: DIR,
    fixedDate: STORY_DAY,
    fixedTime: '18:02:00',
    routes: { [DISPLAY]: eveningBoard },
  },
];

/**
 * Shots for a shop's own "how to order food" picture (docs/guides/shop-order-guide.html):
 * the customer books a table in LINE, orders ahead, checks in and orders at the table.
 *
 * Unlike the other sets these show the REAL shop named by SCREENSHOT_SHOP_KEY:
 * its theme, logo, services, opening hours and menu photos come from the public
 * read endpoints. The customer, the queue and the orders are fixtures (fictional
 * name), and every write is answered here, so nothing is created in the shop.
 *
 * Output: docs/guides/images/shop-order-guide/ (not under public/, because the
 * screens carry one shop's own menu and logo).
 *
 * Run for one shop:
 *   SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- sog-liff-service sog-liff-time ...
 */

import QRCode from 'qrcode';
import type { BodyPatch, PatchContext, Shot } from './shots.mts';

/** Relative to public/images/product, so the files land in docs/guides/images/. */
const DIR = '../../../docs/guides/images/shop-order-guide';
const MOBILE = { width: 390, height: 844 };

/** The story: booked on Friday afternoon for Saturday 11:00. */
const BOOK_DAY = '2026-12-04';
const VISIT_DAY = '2026-12-05';
const TIME = '11:00';
const END_TIME = '11:30';
const QUEUE = 'A007';
const BOOKING_ID = 'sample-shop-order-guide-booking';
const SERVICE = 'จองโต๊ะ';
const BRANCH = 'สาขาหลัก';
const SHOP_NAME = "Chopper's Cafe";

const LIFF_META = '/api/public/shop/{shopKey}/meta';
const LIFF_DAYS = '/api/public/shop/{shopKey}/bookable-days';
const LIFF_SLOTS = '/api/public/shop/{shopKey}/slots';
const LIFF_BOOK = '/api/public/shop/{shopKey}/book';
const LIFF_MY_ORDERS = '/api/public/shop/{shopKey}/fnb/my-orders';
const LIFF_BILL = '/api/public/shop/{shopKey}/fnb/bill';
const LIFF_ORDER = '/api/public/shop/{shopKey}/fnb/order';

/** Response of "ยืนยันจองคิว": confirmed at once, nothing to pay. */
const bookResponse = () => ({
  data: {
    booking_id: BOOKING_ID,
    queue_number: QUEUE,
    status: 'confirmed',
    awaiting_payment: false,
    booking_date: VISIT_DAY,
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
 * @param status Booking status to show.
 * @returns One booking row on the visit day.
 */
function queue(status: 'confirmed' | 'checked_in') {
  return {
    id: BOOKING_ID,
    queue_number: QUEUE,
    booking_date: VISIT_DAY,
    start_time: `${TIME}:00`,
    end_time: `${END_TIME}:00`,
    status,
    note: null,
    created_at: `${BOOK_DAY}T07:20:00Z`,
    service_id: null,
    resource_id: null,
    resource_name: null,
    payment_status: null,
    payment_method: null,
    payment_amount: null,
    payment_expires_at: null,
    bank_provider: null,
    change_notified_at: null,
    change_acknowledged_at: null,
    checked_in_at: status === 'checked_in' ? `${VISIT_DAY}T03:55:00Z` : null,
    called_at: null,
    branches: { branch_name: BRANCH },
    services: { service_name: SERVICE },
  };
}

/** LIFF `/me` with the customer's one queue in the given state (fictional customer). */
const meWith = (status: 'confirmed' | 'checked_in') => (ctx: PatchContext) => ({
  data: {
    customer: { id: 'sample-customer', full_name: 'มะลิ ใจดี', phone: '0800000001', nickname: 'มะลิ' },
    was_registered: false,
    today: ctx.today,
    upcoming: [queue(status)],
    history: [],
  },
});

const NO_ORDERS = { data: [], requests: [] };

/**
 * The two dishes of the story. Names and prices must match the shop's own menu
 * (read from `/fnb/menu`), because the "+" buttons are found by these names.
 */
const DISH_A = { match: 'Choco-Pop', item_name: 'Chopper’s First Miracle Choco-Pop', unit_price: 189 };
const DISH_B = { match: 'Pink Hat', item_name: 'Chopper’s Pink Hat Sundae', unit_price: 199 };
const ORDER_ITEMS = [DISH_A, DISH_B].map(({ item_name, unit_price }) => ({ item_name, unit_price, quantity: 1 }));
const ORDER_TOTAL = DISH_A.unit_price + DISH_B.unit_price;
const addButton = (match: string) => `[aria-label^="เพิ่ม"][aria-label*="${match}"]`;

/** The customer's one order, in the given state (`paid` = the food is paid in the system). */
const myOrders = (status: 'scheduled' | 'preparing' | 'served', paid = false) => ({
  data: [{ id: 'o1', status, total_amount: ORDER_TOTAL, note: null, created_at: `${BOOK_DAY}T07:27:00Z`, ...(paid ? { paid: true } : {}), fnb_order_items: ORDER_ITEMS }],
  requests: [],
});

/** `/fnb/bill` of a shop that takes payment at the counter: an estimate only. */
const BILL = {
  data: {
    booking_amount: 0,
    booking_paid: false,
    fnb_lines: ORDER_ITEMS.map((i) => ({ item_name: i.item_name, quantity: i.quantity, amount: i.unit_price * i.quantity })),
    fnb_total: ORDER_TOTAL,
    fnb_paid: 0,
    fnb_due: ORDER_TOTAL,
    due_total: ORDER_TOTAL,
  },
};

/** A QR that pays nobody: the guide must never carry a scannable payment code. */
const SAMPLE_QR = await QRCode.toDataURL('SAMPLE ONLY - ตัวอย่างหน้าจอ ไม่ใช่ QR สำหรับชำระเงิน', { width: 440, margin: 1 });

/**
 * `/fnb/bill` of the shop once it takes food payments in LINE (the "order and
 * pay right after booking" flow), with the payment in the given state.
 */
const billPay = (state: 'pending_payment' | 'awaiting_verification' | 'paid') => {
  const paid = state === 'paid';
  return {
    data: {
      ...BILL.data,
      fnb_paid: paid ? ORDER_TOTAL : 0,
      fnb_due: paid ? 0 : ORDER_TOTAL,
      due_total: paid ? 0 : ORDER_TOTAL,
      pay_enabled: true,
      payment: paid ? null : { id: 'pay1', status: state, method: 'promptpay', amount: ORDER_TOTAL, reject_reason: null, qr_image_url: SAMPLE_QR, promptpay_display_name: `${SHOP_NAME} (ตัวอย่าง)` },
    },
  };
};

/**
 * The pages take "today" from the server (`/bookable-days`, `/slots`), which is
 * the real capture day; the story has its own days, so both answers carry the
 * shot's date instead. Nothing else in them is changed.
 */
const storyToday: BodyPatch = (body, ctx) => {
  const json = body as { data?: unknown; meta?: Record<string, unknown> };
  const data = json.data && !Array.isArray(json.data) && typeof json.data === 'object' && 'today' in json.data ? { ...json.data, today: ctx.today } : json.data;
  const meta = json.meta && 'today' in json.meta ? { ...json.meta, today: ctx.today } : json.meta;
  return { ...json, data, ...(meta ? { meta } : {}) };
};

/**
 * One row per service name. A shop whose onboarding left several services with
 * the same name would otherwise show the same card several times in the guide.
 */
const uniqueServices: BodyPatch = (body) => {
  const json = body as { data?: { services?: Array<{ service_name?: string }> } & Record<string, unknown> };
  const seen = new Set<string>();
  const services = (json.data?.services ?? []).filter((s) => {
    const key = String(s.service_name ?? '').trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { ...json, data: { ...json.data, services } };
};

/** `/meta` of the story with "order right after booking" and "pay food in LINE" turned on. */
const orderAtBookingOn: BodyPatch = (body, ctx) => {
  const json = uniqueServices(body, ctx) as { data?: { shop?: Record<string, unknown> } & Record<string, unknown> };
  return { ...json, data: { ...json.data, shop: { ...json.data?.shop, fnb_order_at_booking_enabled: true, fnb_pay_enabled: true } } };
};

const PATCH = { [LIFF_META]: uniqueServices, [LIFF_DAYS]: storyToday, [LIFF_SLOTS]: storyToday };

type Base = Pick<Shot, 'kind' | 'viewport' | 'dir' | 'patch'>;
const LIFF: Base = { kind: 'liff', viewport: MOBILE, dir: DIR, patch: PATCH };
const BOOKING = { ...LIFF, path: '/liff/{shopKey}', fixedDate: BOOK_DAY, fixedTime: '14:20:00' };
const MEMBER = { ...LIFF, path: '/liff/{shopKey}/member', scrollToText: 'คิวที่จองอยู่', scrollMargin: 20 };
const ORDER = { ...LIFF, path: '/liff/{shopKey}/order' };
const BEFORE = { fixedDate: BOOK_DAY, fixedTime: '14:26:00' };
const AT_SHOP = { fixedDate: VISIT_DAY, fixedTime: '11:05:00' };

/** Walk to step 2, pick the visit day in the calendar, then the time. */
const PICK_TIME = ['text=ถัดไป: เลือกคิว', `button:text-is("${Number(VISIT_DAY.slice(8))}")`, `button:text-is("${TIME}")`];

/** The booking page of a shop with "order and pay right after booking" on. */
const BOOK_ORDER = { ...BOOKING, patch: { ...PATCH, [LIFF_META]: orderAtBookingOn } };
/** Confirm the booking, then pick the two dishes in the menu that opens by itself. */
const BOOK_AND_PICK = [...PICK_TIME, 'text=ยืนยันจองคิว', addButton(DISH_A.match), addButton(DISH_B.match)];
const SEND_ORDER = 'button:has-text("สั่งล่วงหน้า 2 รายการ")';

export const SHOP_ORDER_GUIDE: Shot[] = [
  {
    // Step 1: the booking page, service list.
    ...BOOKING,
    name: 'sog-liff-service',
    waitForText: SERVICE,
  },
  {
    // Step 2: day and time.
    ...BOOKING,
    name: 'sog-liff-time',
    clickSelectors: PICK_TIME,
    scrollToText: 'เลือกวันที่',
    scrollMargin: 20,
  },
  {
    // After "ยืนยันจองคิว": the queue number.
    ...BOOKING,
    name: 'sog-liff-success',
    clickSelectors: [...PICK_TIME, 'text=ยืนยันจองคิว'],
    waitForText: 'เลขคิวของคุณ',
    delayMs: 6000,
    writes: { [LIFF_BOOK]: bookResponse },
  },
  {
    // Shop switch "เลือกอาหารและชำระเงินต่อทันทีในหน้าจอง" on: right after
    // "ยืนยันจองคิว" the pre-order menu opens over the queue number. Both
    // switches are set in the /meta answer only; the shop's real settings are untouched.
    ...BOOK_ORDER,
    name: 'sog-liff-book-order',
    clickSelectors: [...BOOK_AND_PICK],
    writes: { [LIFF_BOOK]: bookResponse, [LIFF_MY_ORDERS]: NO_ORDERS },
    // Short screen, scrolled to the category chips, like `sog-liff-preorder-menu`.
    viewport: { width: 390, height: 560 },
    scrollToText: 'ขนมหวาน',
    scrollMargin: 14,
    delayMs: 2500,
  },
  {
    // "สั่งล่วงหน้า 2 รายการ" pressed: the bill with the PromptPay QR for the food.
    ...BOOK_ORDER,
    name: 'sog-liff-book-pay',
    clickSelectors: [...BOOK_AND_PICK, SEND_ORDER],
    writes: { [LIFF_BOOK]: bookResponse, [LIFF_ORDER]: { data: { id: 'o1' } }, [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: billPay('pending_payment') },
    waitForText: 'สแกนจ่ายค่าอาหาร',
    scrollToText: 'สแกนจ่ายค่าอาหาร',
    scrollMargin: 150,
    delayMs: 2500,
  },
  {
    // The slip is sent: waiting for the shop to confirm it.
    ...BOOK_ORDER,
    name: 'sog-liff-book-slip',
    clickSelectors: [...BOOK_AND_PICK, SEND_ORDER],
    writes: { [LIFF_BOOK]: bookResponse, [LIFF_ORDER]: { data: { id: 'o1' } }, [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: billPay('awaiting_verification') },
    waitForText: 'รอร้านตรวจสอบ',
    delayMs: 2500,
  },
  {
    // At the table, food already paid: the order shows "ชำระแล้ว".
    ...ORDER,
    ...AT_SHOP,
    name: 'sog-liff-onsite-paid',
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('preparing', true), [LIFF_BILL]: billPay('paid') },
    waitForText: 'เช็คบิล',
    delayMs: 2500,
  },
  {
    // "เช็คบิล" when the food was paid at booking: nothing left to pay.
    ...ORDER,
    ...AT_SHOP,
    fixedTime: '11:40:00',
    name: 'sog-liff-bill-paid',
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('served', true), [LIFF_BILL]: billPay('paid') },
    waitForText: 'เช็คบิล',
    clickTexts: ['เช็คบิล'],
    delayMs: 1500,
  },
  {
    // The queue card before the visit: order ahead from here.
    ...MEMBER,
    ...BEFORE,
    name: 'sog-liff-queue',
    me: meWith('confirmed'),
    waitForText: 'สั่งอาหารล่วงหน้า',
  },
  {
    // Ordering ahead: the shop's photo menu with two dishes picked.
    ...ORDER,
    ...BEFORE,
    name: 'sog-liff-preorder-menu',
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: NO_ORDERS },
    waitForSelector: addButton(DISH_A.match),
    clickSelectors: [addButton(DISH_A.match), addButton(DISH_B.match)],
    // Short screen, scrolled to the category chips: the two picked dishes and
    // the "สั่งล่วงหน้า" bar at the bottom fit in one frame of the poster.
    viewport: { width: 390, height: 560 },
    scrollToText: 'ขนมหวาน',
    scrollMargin: 14,
    delayMs: 2500,
  },
  {
    // The pre-order is in: the shop holds it until she arrives.
    ...ORDER,
    ...BEFORE,
    name: 'sog-liff-preorder-done',
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: BILL },
    waitForText: 'สั่งล่วงหน้าแล้ว',
    scrollToText: 'สั่งล่วงหน้าแล้ว',
    scrollMargin: 420,
    delayMs: 2500,
  },
  {
    // The order page for a customer with no queue: no menu, only the hint to book and check in.
    ...ORDER,
    ...BEFORE,
    name: 'sog-liff-order-none',
    me: (ctx: PatchContext) => {
      const me = meWith('confirmed')(ctx);
      return { ...me, data: { ...me.data, upcoming: [] } };
    },
    waitForText: 'สั่งอาหารได้หลังเช็คอิน',
    delayMs: 1500,
  },
  {
    // E-menu (`/menu`) for a customer with no queue: the menu to look at, and a button to book.
    ...LIFF,
    ...BEFORE,
    path: '/liff/{shopKey}/menu',
    name: 'sog-liff-menu-browse',
    me: (ctx: PatchContext) => {
      const me = meWith('confirmed')(ctx);
      return { ...me, data: { ...me.data, upcoming: [] } };
    },
    waitForText: 'จองโต๊ะเพื่อสั่งอาหาร',
    delayMs: 2500,
  },
  {
    // E-menu for a customer whose queue can order ahead: the same order screen as `/order`.
    ...LIFF,
    ...BEFORE,
    path: '/liff/{shopKey}/menu',
    name: 'sog-liff-menu-queue',
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: NO_ORDERS },
    waitForSelector: addButton(DISH_A.match),
    delayMs: 2500,
  },
  {
    // At the door on the day: "ฉันมาถึงแล้ว".
    ...MEMBER,
    ...AT_SHOP,
    fixedTime: '10:55:00',
    name: 'sog-liff-checkin',
    me: meWith('confirmed'),
    waitForText: 'ฉันมาถึงแล้ว',
  },
  {
    // At the table: order more, call staff, ask for the bill.
    ...ORDER,
    ...AT_SHOP,
    name: 'sog-liff-onsite-menu',
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('preparing'), [LIFF_BILL]: BILL },
    waitForText: 'เช็คบิล',
    delayMs: 2500,
  },
  {
    // "เช็คบิล": the total, paid at the counter.
    ...ORDER,
    ...AT_SHOP,
    fixedTime: '11:40:00',
    name: 'sog-liff-bill',
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('served'), [LIFF_BILL]: BILL },
    waitForText: 'เช็คบิล',
    clickTexts: ['เช็คบิล'],
    delayMs: 1500,
  },
];

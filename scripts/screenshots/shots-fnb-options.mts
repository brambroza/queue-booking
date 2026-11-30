/**
 * Shots for the optional F&B switches (migration 202611300001): the same
 * screens with every switch off (the standard flow) and with them on —
 * pre-order for a booked table, pre-order for pickup, pay the food bill in LIFF.
 *
 * Output: public/images/product/fnb-options/. Sample business: restaurant.
 * `fo-off-*` = switches off, `fo-on-*` = switches on. Every name below is
 * fictional. Orders, bills and payments are answered from fixtures; nothing is
 * created and the QR is a labelled sample, not a payable code.
 */

import QRCode from 'qrcode';
import type { BodyPatch, PatchContext, Shot } from './shots.mts';

const DIR = 'fnb-options';
const MOBILE = { width: 390, height: 844 };
const DESKTOP_TALL = { width: 1440, height: 1500 };
const PORTAL_CONTENT = 'main[data-tour="page-content"]';

/** One evening: she books in the afternoon and comes at 18:00. */
const STORY_DAY = '2026-12-04';
const BEFORE_ARRIVAL = '14:20:00';
const AT_THE_TABLE = '18:10:00';

const QUEUE = 'A012';
const BOOKING_ID = 'sample-fnb-options-booking';
const TABLE = 'โต๊ะ 3';
const BRANCH = 'สาขาลาดพร้าว';
const TABLE_SERVICE_ID = 'svc-table';
const PICKUP_SERVICE_ID = 'svc-pickup';
const PICKUP_SERVICE = 'สั่งกลับบ้าน / มารับเอง';

const LIFF_META = '/api/public/shop/{shopKey}/meta';
const LIFF_MENU = '/api/public/shop/{shopKey}/fnb/menu';
const LIFF_MY_ORDERS = '/api/public/shop/{shopKey}/fnb/my-orders';
const LIFF_BILL = '/api/public/shop/{shopKey}/fnb/bill';

/** A QR that only says it is a sample, so nobody can pay a screenshot. */
const SAMPLE_QR = await QRCode.toDataURL('SAMPLE ONLY - ตัวอย่างหน้าจอ ไม่ใช่ QR สำหรับชำระเงิน', { width: 440, margin: 1 });

/** Stock photo by id, sized for a phone card. Loaded by the browser at capture time; nothing is stored in the repo. */
const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=600&q=70&auto=format&fit=crop`;

/** A menu whose dishes have photos (one without, one sold out), for the photo-menu shots. */
const PHOTO_MENU = {
  data: {
    enabled: true,
    items: [
      { id: 'p1', category: 'จานหลัก', item_name: 'ต้มยำกุ้งน้ำข้น', description: 'กุ้งแม่น้ำ เห็ดฟาง ข่า ตะไคร้ ใบมะกรูด หม้อไฟทานได้ 2-3 คน', price: 220, image_url: photo('1548943487-a2e4e43b4853'), is_available: true, is_recommended: true, is_bestseller: true },
      { id: 'p2', category: 'จานหลัก', item_name: 'ผัดไทยกุ้งสด', description: 'เส้นจันท์ผัดซอสมะขาม กุ้งสด ถั่วงอก กุยช่าย', price: 150, image_url: photo('1559314809-0d155014e29e'), is_available: true, is_bestseller: true },
      { id: 'p3', category: 'จานหลัก', item_name: 'แกงเผ็ดเป็ดย่าง', description: 'เป็ดย่าง สับปะรด มะเขือเทศ ใบโหระพา', price: 180, image_url: photo('1455619452474-d2be8b1e70cd'), is_available: true },
      { id: 'p4', category: 'จานหลัก', item_name: 'ข้าวซอยไก่', description: 'น่องไก่ตุ๋น เส้นไข่ ผักกาดดอง หอมแดง', price: 120, image_url: photo('1569562211093-4ed0d0758f12'), is_available: true, is_recommended: true },
      { id: 'p5', category: 'จานหลัก', item_name: 'ข้าวผัดปู', description: 'เนื้อปูก้อน ไข่ ต้นหอม เสิร์ฟพร้อมมะนาว', price: 160, image_url: photo('1512058564366-18510be2db19'), is_available: true },
      { id: 'p6', category: 'จานหลัก', item_name: 'เนื้อย่างจิ้มแจ่ว', description: 'เนื้อสันนอกย่างถ่าน น้ำจิ้มแจ่วข้าวคั่ว', price: 240, image_url: photo('1504674900247-0877df9cc836'), is_available: false },
      { id: 'p7', category: 'เครื่องดื่ม', item_name: 'ชานมไข่มุกบราวน์ชูการ์', description: 'ชาไทยนมสด ไข่มุกเคี่ยวน้ำตาลทรายแดง', price: 65, image_url: photo('1558857563-b371033873b8'), is_available: true, is_bestseller: true },
      { id: 'p8', category: 'เครื่องดื่ม', item_name: 'สตรอว์เบอร์รีโซดา', description: 'สตรอว์เบอร์รีสด มะนาว ใบสะระแหน่', price: 75, image_url: photo('1497534446932-c925b458314e'), is_available: true },
      { id: 'p9', category: 'เครื่องดื่ม', item_name: 'น้ำเปล่า', description: null, price: 20, image_url: null, is_available: true },
      { id: 'p10', category: 'ของหวาน', item_name: 'เค้กราสป์เบอร์รี', description: 'เค้กเนื้อนุ่มสลับครีมสด ราสป์เบอร์รีสด', price: 95, image_url: photo('1565958011703-44f9829ba187'), is_available: true, is_recommended: true },
      { id: 'p11', category: 'ของหวาน', item_name: 'ช็อกโกแลตซันเดย์', description: 'ไอศกรีมช็อกโกแลต วิปครีม คุกกี้บด', price: 110, image_url: photo('1563805042-7684c019e1cb'), is_available: true },
    ],
  },
};

type PhotoItem = (typeof PHOTO_MENU.data.items)[number] & { is_recommended?: boolean; is_bestseller?: boolean };

/** The same menu with no badge on any dish: what a shop sees before it sets any. */
const PHOTO_MENU_PLAIN = {
  data: { enabled: true, items: (PHOTO_MENU.data.items as PhotoItem[]).map(({ is_recommended: _r, is_bestseller: _b, ...item }) => item) },
};

/**
 * The same menu as the API answers once "ติดป้ายขายดีอัตโนมัติ" is on: two more
 * dishes carry "ขายดี" from sales. Fed to the screen as a fixture — the ranking
 * itself runs on the server and is covered by unit tests, not by this shot.
 */
const PHOTO_MENU_AUTO = {
  data: { enabled: true, items: (PHOTO_MENU.data.items as PhotoItem[]).map((item) => (['p3', 'p5'].includes(item.id) ? { ...item, is_bestseller: true } : item)) },
};

type Flags = Partial<{
  fnb_preorder_enabled: boolean;
  fnb_pickup_enabled: boolean;
  fnb_pickup_service_id: string | null;
  fnb_pay_enabled: boolean;
  fnb_preorder_require_prepay: boolean;
  fnb_preorder_lead_minutes: number;
  fnb_photo_menu_enabled: boolean;
}>;

/** `/meta` of a shop with F&B on and the given optional switches (none = the standard flow). */
const metaWith = (flags: Flags = {}): BodyPatch => (body) => {
  const meta = body as { data?: { shop?: Record<string, unknown> } & Record<string, unknown> };
  return { ...meta, data: { ...meta.data, shop: { ...meta.data?.shop, name: 'ครัวคุณแม่', fnb_enabled: true, ...flags } } };
};

const ALL_ON: Flags = {
  fnb_preorder_enabled: true,
  fnb_pickup_enabled: true,
  fnb_pickup_service_id: PICKUP_SERVICE_ID,
  fnb_pay_enabled: true,
  fnb_preorder_require_prepay: false,
  fnb_preorder_lead_minutes: 20,
};

/** The customer's queue as LIFF `/me` returns it. */
function queue(ctx: PatchContext, status: 'confirmed' | 'checked_in', pickup = false) {
  return {
    id: BOOKING_ID,
    queue_number: pickup ? 'P005' : QUEUE,
    booking_date: ctx.today,
    start_time: '18:00:00',
    end_time: pickup ? '18:15:00' : '19:30:00',
    status,
    note: null,
    created_at: new Date().toISOString(),
    service_id: pickup ? PICKUP_SERVICE_ID : TABLE_SERVICE_ID,
    resource_id: null,
    resource_name: pickup ? null : TABLE,
    payment_status: null,
    payment_method: null,
    payment_amount: null,
    payment_expires_at: null,
    bank_provider: null,
    change_notified_at: null,
    change_acknowledged_at: null,
    checked_in_at: status === 'checked_in' ? new Date().toISOString() : null,
    called_at: null,
    branches: { branch_name: BRANCH },
    services: { service_name: pickup ? PICKUP_SERVICE : 'จองโต๊ะ 2 ที่นั่ง' },
  };
}

const meWith = (status: 'confirmed' | 'checked_in', pickup = false) => (ctx: PatchContext) => ({
  data: {
    customer: { id: 'sample-customer', full_name: 'มะลิ ใจดี', phone: '0800000001', nickname: 'มะลิ' },
    was_registered: false,
    today: ctx.today,
    upcoming: [queue(ctx, status, pickup)],
    history: [],
  },
});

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

const ORDER_ITEMS = [
  { item_name: 'ต้มยำกุ้งน้ำข้น', unit_price: 220, quantity: 1 },
  { item_name: 'ปลากะพงทอดน้ำปลา', unit_price: 320, quantity: 1 },
];
const ORDER_TOTAL = 540;

/** One order of the customer, in the given state. */
const myOrders = (status: 'scheduled' | 'new' | 'served', paid = false) => ({
  data: [{ id: 'o1', status, total_amount: ORDER_TOTAL, note: null, created_at: `${STORY_DAY}T07:25:00Z`, ...(paid ? { paid: true } : {}), fnb_order_items: ORDER_ITEMS }],
  requests: [],
});

const BILL_LINES = ORDER_ITEMS.map((i) => ({ item_name: i.item_name, quantity: i.quantity, amount: i.unit_price * i.quantity }));

/** `/fnb/bill` as the standard flow answers it: an estimate, paid at the counter. */
const billStandard = { data: { booking_amount: 0, booking_paid: false, fnb_lines: BILL_LINES, fnb_total: ORDER_TOTAL, fnb_paid: 0, fnb_due: ORDER_TOTAL, due_total: ORDER_TOTAL } };

type PaymentState = null | 'pending_payment' | 'awaiting_verification' | 'paid';
/** `/fnb/bill` of a shop that takes food payments in LIFF, with the payment in the given state. */
const billPay = (state: PaymentState) => {
  const paid = state === 'paid';
  return {
    data: {
      booking_amount: 0,
      booking_paid: false,
      fnb_lines: BILL_LINES,
      fnb_total: ORDER_TOTAL,
      fnb_paid: paid ? ORDER_TOTAL : 0,
      fnb_due: paid ? 0 : ORDER_TOTAL,
      due_total: paid ? 0 : ORDER_TOTAL,
      pay_enabled: true,
      payment:
        state && !paid
          ? { id: 'pay1', status: state, method: 'promptpay', amount: ORDER_TOTAL, reject_reason: null, qr_image_url: SAMPLE_QR, promptpay_display_name: 'ครัวคุณแม่ (ตัวอย่าง)' }
          : null,
    },
  };
};

type LiffBase = Pick<Shot, 'kind' | 'viewport' | 'business' | 'dir' | 'fixedDate' | 'routes'>;
const LIFF: LiffBase = { kind: 'liff', viewport: MOBILE, business: 'restaurant', dir: DIR, fixedDate: STORY_DAY, routes: { [LIFF_MENU]: MENU } };
const MEMBER = { path: '/liff/{shopKey}/member', scrollToText: 'คิวที่จองอยู่', scrollMargin: 20 };
const ORDER = { path: '/liff/{shopKey}/order' };
const ADD_TWO = ['[data-testid="AddRoundedIcon"]', '[data-testid="AddRoundedIcon"]'];

// ── Portal fixtures ─────────────────────────────────────────────────────────

const OPTIONS_OFF = { preorderEnabled: false, pickupEnabled: false, pickupServiceId: null, payEnabled: false, requirePrepay: false, leadMinutes: 20, photoMenu: false, autoBestseller: false, bestsellerTop: 3, bestsellerDays: 30 };
const OPTIONS_ON = { preorderEnabled: true, pickupEnabled: true, pickupServiceId: PICKUP_SERVICE_ID, payEnabled: true, requirePrepay: false, leadMinutes: 20, photoMenu: true, autoBestseller: true, bestsellerTop: 3, bestsellerDays: 30 };

const settings = (options: typeof OPTIONS_OFF) => ({
  data: { fnb_enabled: true, plan_allowed: true, enabled: true, plan_code: 'professional', options, effective: options, promptpay_ready: true },
});

const SERVICES = {
  data: [
    { id: TABLE_SERVICE_ID, service_name: 'จองโต๊ะ 2 ที่นั่ง' },
    { id: 'svc-table-4', service_name: 'จองโต๊ะ 4 ที่นั่ง' },
    { id: PICKUP_SERVICE_ID, service_name: PICKUP_SERVICE },
  ],
  pagination: { page: 1, page_size: 3, total: 3 },
};

const PORTAL_MENU = {
  data: MENU.data.items.slice(0, 3).map((m, i) => ({ ...m, active: true, sort_order: i, branch_id: null })),
};

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const customer = (full_name: string, nickname: string) => ({ full_name, nickname });
const item = (id: string, item_name: string, unit_price: number, quantity: number) => ({ id, item_name, unit_price, quantity, note: null });

/** Board of the standard flow: orders from tables, nothing about payment. */
const boardStandard = () => ({
  data: [
    {
      id: 'o2', booking_id: 'b2', status: 'new', total_amount: 540, note: null, created_at: at(1),
      fnb_order_items: [item('i1', 'ต้มยำกุ้งน้ำข้น', 220, 1), item('i2', 'ปลากะพงทอดน้ำปลา', 320, 1)],
      bookings: { queue_number: QUEUE, resource_name: TABLE, booking_date: STORY_DAY, start_time: '18:00:00', service_id: TABLE_SERVICE_ID, customers: customer('มะลิ ใจดี', 'มะลิ') },
      booking_resources: { resource_name: TABLE, resource_code: null },
    },
    {
      id: 'o1', booking_id: 'b1', status: 'preparing', total_amount: 135, note: 'ไม่เผ็ด', created_at: at(9),
      fnb_order_items: [item('i3', 'ผัดผักบุ้งไฟแดง', 90, 1), item('i4', 'ชามะนาว', 45, 1)],
      bookings: { queue_number: 'A011', resource_name: 'โต๊ะ 7', booking_date: STORY_DAY, start_time: '17:30:00', service_id: TABLE_SERVICE_ID, customers: customer('ต้น รักดี', 'ต้น') },
      booking_resources: { resource_name: 'โต๊ะ 7', resource_code: null },
    },
  ],
});

/** Same board once the shop tracks payment: paid / unpaid chips and the cash button. */
const boardWithPayment = () => {
  const rows = boardStandard().data;
  return { data: [{ ...rows[0], paid_at: at(3) }, { ...rows[1], paid_at: null }] };
};

/** The "สั่งล่วงหน้า" tab: one paid table pre-order, one unpaid pickup. */
const boardScheduled = () => ({
  data: [
    {
      id: 's1', booking_id: 'b5', status: 'scheduled', total_amount: 540, note: null, created_at: at(220), paid_at: at(215),
      fnb_order_items: [item('i5', 'ต้มยำกุ้งน้ำข้น', 220, 1), item('i6', 'ปลากะพงทอดน้ำปลา', 320, 1)],
      bookings: { queue_number: 'A015', resource_name: TABLE, booking_date: STORY_DAY, start_time: '19:30:00', service_id: TABLE_SERVICE_ID, customers: customer('ฝน ชื่นใจ', 'ฝน') },
      booking_resources: { resource_name: TABLE, resource_code: null },
    },
    {
      id: 's2', booking_id: 'b6', status: 'scheduled', total_amount: 265, note: 'ขอช้อนส้อม 2 ชุด', created_at: at(95), paid_at: null,
      fnb_order_items: [item('i7', 'ต้มยำกุ้งน้ำข้น', 220, 1), item('i8', 'ชามะนาว', 45, 1)],
      bookings: { queue_number: 'P005', resource_name: null, booking_date: STORY_DAY, start_time: '19:00:00', service_id: PICKUP_SERVICE_ID, customers: customer('บอส มั่นคง', 'บอส') },
      booking_resources: null,
    },
  ],
});

/** One slip waiting for staff. */
const paymentsWaiting = () => ({
  data: [
    {
      id: 'pay1', booking_id: 'b7', amount: 410, status: 'awaiting_verification', reject_reason: null, updated_at: at(2), slip_url: 'https://example.com/sample-slip',
      bookings: { queue_number: 'A013', resource_name: 'โต๊ะ 12', booking_date: STORY_DAY, start_time: '18:30:00', customers: customer('พิม ใจงาม', 'พิม') },
    },
  ],
});

type PortalBase = Pick<Shot, 'kind' | 'viewport' | 'business' | 'dir' | 'clipSelector' | 'fixedDate' | 'fixedTime'>;
const PORTAL: PortalBase = { kind: 'portal', viewport: DESKTOP_TALL, business: 'restaurant', dir: DIR, clipSelector: PORTAL_CONTENT, fixedDate: STORY_DAY, fixedTime: AT_THE_TABLE };

export const FNB_OPTIONS: Shot[] = [
  // ── LIFF, switches off: the standard flow ────────────────────────────────
  {
    ...LIFF, ...MEMBER,
    name: 'fo-off-liff-queue',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith() },
    me: meWith('confirmed'),
    waitForText: 'ฉันมาถึงแล้ว',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-off-liff-order',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith() },
    me: meWith('confirmed'),
    waitForText: 'สั่งอาหารได้หลังเช็คอิน',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-off-liff-bill',
    fixedTime: AT_THE_TABLE,
    patch: { [LIFF_META]: metaWith() },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('served'), [LIFF_BILL]: billStandard },
    waitForText: 'ต้มยำกุ้ง',
    clickTexts: ['เช็คบิล'],
  },

  // ── LIFF, switches on ────────────────────────────────────────────────────
  {
    ...LIFF, ...MEMBER,
    name: 'fo-on-liff-queue',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    waitForText: 'สั่งอาหารล่วงหน้า',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-preorder',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ADD_TWO,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-preorder-prepay',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith({ ...ALL_ON, fnb_preorder_require_prepay: true }) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-pickup',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed', true),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ADD_TWO,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-pay-start',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: billPay(null) },
    waitForText: 'ต้มยำกุ้ง',
    clickTexts: ['ดูยอด / ชำระเงิน'],
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-pay-qr',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: billPay('pending_payment') },
    waitForText: 'ต้มยำกุ้ง',
    clickTexts: ['ดูยอด / ชำระเงิน'],
    scrollToText: 'สแกนจ่ายค่าอาหาร',
    scrollMargin: 150,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-pay-waiting',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: myOrders('scheduled'), [LIFF_BILL]: billPay('awaiting_verification') },
    waitForText: 'ต้มยำกุ้ง',
    clickTexts: ['ดูยอด / ชำระเงิน'],
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-paid',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: myOrders('scheduled', true), [LIFF_BILL]: billPay('paid') },
    waitForText: 'สั่งล่วงหน้าแล้ว',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-bill',
    fixedTime: AT_THE_TABLE,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: myOrders('served'), [LIFF_BILL]: billPay(null) },
    waitForText: 'ต้มยำกุ้ง',
    clickTexts: ['เช็คบิล'],
  },

  // ── LIFF: the menu itself, plain list (default) and photo cards ──────────
  {
    ...LIFF, ...ORDER,
    name: 'fo-off-liff-menu-list',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith() },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    delayMs: 1500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-menu',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith({ fnb_photo_menu_enabled: true }) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ['[aria-label="เพิ่ม ต้มยำกุ้งน้ำข้น"]', '[aria-label="เพิ่ม ผัดไทยกุ้งสด"]', '[aria-label="เพิ่ม ผัดไทยกุ้งสด"]'],
    delayMs: 1500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-menu-full',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith({ fnb_photo_menu_enabled: true }) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    fullPage: true,
    delayMs: 2500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-detail',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith({ fnb_photo_menu_enabled: true }) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ['[aria-label="ดูรายละเอียด ต้มยำกุ้งน้ำข้น"]'],
    delayMs: 1500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-preorder',
    fixedTime: BEFORE_ARRIVAL,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith({ ...ALL_ON, fnb_photo_menu_enabled: true }) },
    me: meWith('confirmed'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    clickSelectors: ['[aria-label="เพิ่ม ข้าวซอยไก่"]'],
    delayMs: 1500,
  },

  // ── LIFF: pickup booking, badges off, automatic best sellers ─────────────
  {
    ...LIFF, ...MEMBER,
    name: 'fo-off-liff-pickup-queue',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith() },
    me: meWith('confirmed', true),
    waitForText: 'ฉันมาถึงแล้ว',
  },
  {
    ...LIFF, ...MEMBER,
    name: 'fo-on-liff-pickup-queue',
    fixedTime: BEFORE_ARRIVAL,
    patch: { [LIFF_META]: metaWith(ALL_ON) },
    me: meWith('confirmed', true),
    waitForText: 'สั่งอาหารล่วงหน้า',
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-off-liff-menu-nobadge',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU_PLAIN },
    patch: { [LIFF_META]: metaWith() },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    delayMs: 1500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-menu-manual',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU },
    patch: { [LIFF_META]: metaWith({ fnb_photo_menu_enabled: true }) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    delayMs: 1500,
  },
  {
    ...LIFF, ...ORDER,
    name: 'fo-on-liff-photo-menu-auto',
    fixedTime: AT_THE_TABLE,
    routes: { [LIFF_MENU]: PHOTO_MENU_AUTO },
    patch: { [LIFF_META]: metaWith({ fnb_photo_menu_enabled: true }) },
    me: meWith('checked_in'),
    writes: { [LIFF_MY_ORDERS]: { data: [], requests: [] } },
    waitForText: 'ต้มยำกุ้ง',
    delayMs: 1500,
  },

  // ── Portal: settings card ────────────────────────────────────────────────
  {
    ...PORTAL,
    name: 'fo-off-portal-settings',
    path: '/portal/fnb-menu',
    routes: { '/api/fnb-settings': settings(OPTIONS_OFF), '/api/fnb-menu': PORTAL_MENU, '/api/services': SERVICES },
    waitForText: 'ตัวเลือกเสริม',
  },
  {
    ...PORTAL,
    name: 'fo-on-portal-settings',
    path: '/portal/fnb-menu',
    routes: { '/api/fnb-settings': settings(OPTIONS_ON), '/api/fnb-menu': PORTAL_MENU, '/api/services': SERVICES },
    waitForText: 'ตัวเลือกเสริม',
  },

  // ── Portal: order board ──────────────────────────────────────────────────
  {
    ...PORTAL,
    name: 'fo-off-portal-orders',
    path: '/portal/fnb-orders',
    routes: { '/api/fnb-orders': boardStandard, '/api/fnb-requests': { data: [] }, '/api/fnb-settings': settings(OPTIONS_OFF) },
    waitForText: TABLE,
  },
  {
    ...PORTAL,
    name: 'fo-on-portal-orders',
    path: '/portal/fnb-orders',
    routes: { '/api/fnb-orders': boardWithPayment, '/api/fnb-requests': { data: [] }, '/api/fnb-settings': settings(OPTIONS_ON), '/api/fnb-payments': paymentsWaiting },
    waitForText: 'สลิปค่าอาหารรอตรวจ',
  },
  {
    ...PORTAL,
    name: 'fo-on-portal-orders-scheduled',
    path: '/portal/fnb-orders',
    routes: { '/api/fnb-orders': boardScheduled, '/api/fnb-requests': { data: [] }, '/api/fnb-settings': settings(OPTIONS_ON), '/api/fnb-payments': { data: [] } },
    waitForText: 'เริ่มทำตอนนี้',
    clickTexts: ['สั่งล่วงหน้า'],
  },
];

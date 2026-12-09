/**
 * LIFF shots for docs/guides/cancel-policy-guide.html: a customer books a paid
 * queue in a shop with the cancellation policy on, cancels in time, gets store
 * credit and pays the next booking with it.
 *
 * Output: docs/guides/images/cancel-policy-guide/. Sample business: badminton.
 * Names, accounts and queues are fictional; the booking is answered from a
 * fixture (`writes`), so nothing is created. The portal parts of the guide are
 * captured by docs/guides/build-cancel-policy-guide.sh from the dev preview page.
 *
 * Run:
 *   npm run screenshots -- cp-liff-summary cp-liff-queue cp-liff-credit cp-liff-use-credit cp-liff-success
 */

import type { BodyPatch, PatchContext, Shot } from './shots.mts';

/** Relative to public/images/product, so the files land in docs/guides/images/. */
const DIR = '../../../docs/guides/images/cancel-policy-guide';
const MOBILE = { width: 390, height: 844 };
const MOBILE_LONG = { width: 390, height: 1500 };

/** The story: Thursday 09:30, a court at 15:00 the same day, cancel at least 4 h before. */
const STORY_DAY = '2026-12-10';
const STORY_TIME = '09:30:00';
const SLOT = '15:00';
const CUTOFF_HOURS = 4;
const PRICE = 180;
const SHOP_NAME = 'สมาร์ทแบดมินตัน';
const BRANCH = 'สาขารามอินทรา';
const SERVICE = 'เช่าสนาม 1 ชั่วโมง';
const NOTICE = `ยกเลิกก่อน 11:00 (${CUTOFF_HOURS} ชม. ก่อนถึงคิว) ได้เครดิตไว้ใช้ครั้งถัดไป หลังจากนั้นไม่ได้เครดิตคืน`;

const LIFF_META = '/api/public/shop/{shopKey}/meta';
const LIFF_SLOTS = '/api/public/shop/{shopKey}/slots';
const LIFF_BOOK = '/api/public/shop/{shopKey}/book';

/** Payee details the shop entered (fictional). */
const PAYEE = {
  methods: ['bank_transfer'],
  promptpay_display_name: SHOP_NAME,
  promptpay_masked: '080-xxx-0000',
  bank_name: 'ธนาคารกสิกรไทย',
  bank_account_no: '000-0-00000-0',
  bank_account_name: 'บจก. สมาร์ทแบดมินตัน',
  deeplink_banks: [],
  mobile_banking_banks: [],
};

/** The shop takes bank transfer, has the cancellation policy on and lets the customer skip the court choice; no packages, so the member page stays on the topic. */
const metaWithPolicy: BodyPatch = (body) => {
  const meta = body as { data?: { shop?: Record<string, unknown> } & Record<string, unknown> };
  return {
    ...meta,
    data: { ...meta.data, shop: { ...meta.data?.shop, cancel_policy: { cutoff_hours: CUTOFF_HOURS }, require_resource_choice: false, show_resource_capacity: false }, packages: null, payment: PAYEE },
  };
};

/** Every slot free and none past, so the story's 15:00 can be picked on any run. */
const openSlots: BodyPatch = (body) => {
  const slots = body as { data?: Array<Record<string, unknown>> };
  return { ...slots, data: (slots.data ?? []).map((s) => ({ ...s, is_past: false, booked_count: 0, remaining_capacity: s.capacity ?? 1 })) };
};

/** The customer's paid queue as LIFF `/me` returns it. */
function paidQueue(ctx: PatchContext) {
  return {
    id: 'sample-cancel-policy-booking',
    queue_number: 'A012',
    booking_date: ctx.today,
    start_time: `${SLOT}:00`,
    end_time: '16:00:00',
    status: 'confirmed',
    note: null,
    created_at: `${ctx.today}T02:30:00Z`,
    resource_id: null,
    resource_name: 'สนาม 1',
    payment_status: 'paid',
    payment_method: 'bank_transfer',
    payment_amount: PRICE,
    payment_expires_at: null,
    bank_provider: null,
    change_notified_at: null,
    change_acknowledged_at: null,
    checked_in_at: null,
    called_at: null,
    branches: { branch_name: BRANCH },
    services: { service_name: SERVICE },
  };
}

/**
 * LIFF `/me` of the fictional customer.
 * @param credit Store credit in baht.
 * @param withQueue Whether the paid queue is still booked.
 */
const meWith = (credit: number, withQueue: boolean) => (ctx: PatchContext) => ({
  data: {
    customer: { id: 'sample-customer', full_name: 'มะลิ ใจดี', phone: '0800000001', nickname: 'มะลิ' },
    was_registered: false,
    today: ctx.today,
    upcoming: withQueue ? [paidQueue(ctx)] : [],
    history: [],
    credit_balance: credit,
  },
});

/** Response of "ยืนยันจองคิว" when credit covers the whole price: confirmed, nothing to pay. */
const bookWithCredit = (ctx: PatchContext) => ({
  data: {
    booking_id: 'sample-cancel-policy-booking-2',
    queue_number: 'A015',
    status: 'confirmed',
    awaiting_payment: false,
    booking_date: ctx.today,
    booking_time: SLOT,
    end_time: '16:00',
    slot_count: 1,
    bookings: [{ booking_id: 'sample-cancel-policy-booking-2', queue_number: 'A015', start_time: SLOT }],
    branch_name: BRANCH,
    service_name: SERVICE,
    line_push_sent: true,
    line_push_error: null,
    qr_payment_created: false,
    payment: null,
    credit: { used: PRICE, balance: 0 },
    cancel_policy: { cutoff_hours: CUTOFF_HOURS, kind: 'money', notice: NOTICE },
  },
});

type Base = Pick<Shot, 'kind' | 'business' | 'dir' | 'patch' | 'fixedDate' | 'fixedTime'>;
const LIFF: Base = {
  kind: 'liff',
  business: 'badminton',
  dir: DIR,
  patch: { [LIFF_META]: metaWithPolicy, [LIFF_SLOTS]: openSlots },
  fixedDate: STORY_DAY,
  fixedTime: STORY_TIME,
};
const PICK_SLOT = ['ถัดไป: เลือกคิว', SLOT];

export const CANCEL_POLICY_GUIDE: Shot[] = [
  {
    // Customer 1: the terms above the confirm button.
    ...LIFF,
    name: 'cp-liff-summary',
    path: '/liff/{shopKey}',
    viewport: MOBILE_LONG,
    me: meWith(0, false),
    clickTexts: PICK_SLOT,
    waitForText: 'การยกเลิก',
    
    fullPage: true,
  },
  {
    // Customer 2: the paid queue on the member page, with its cancel button.
    ...LIFF,
    name: 'cp-liff-queue',
    path: '/liff/{shopKey}/member',
    viewport: MOBILE_LONG,
    me: meWith(0, true),
    waitForText: 'A012',
    fullPage: true,
  },
  {
    // Customer 3: after an in-time cancel, the credit on the member page.
    ...LIFF,
    name: 'cp-liff-credit',
    path: '/liff/{shopKey}/member',
    viewport: MOBILE_LONG,
    me: meWith(PRICE, false),
    waitForText: 'เครดิตของฉัน',
    fullPage: true,
  },
  {
    // Customer 4: next booking, "เครดิตของคุณ" switched on.
    ...LIFF,
    name: 'cp-liff-use-credit',
    path: '/liff/{shopKey}',
    viewport: MOBILE_LONG,
    me: meWith(PRICE, false),
    clickTexts: PICK_SLOT,
    waitForText: 'เครดิตของคุณ',
    fullPage: true,
  },
  {
    // Customer 5: booked with credit, the terms under "กรุณามาก่อนเวลา…".
    ...LIFF,
    name: 'cp-liff-success',
    path: '/liff/{shopKey}',
    viewport: MOBILE,
    me: meWith(PRICE, false),
    clickTexts: [...PICK_SLOT, 'ยืนยันจองคิว'],
    waitForText: 'กรุณามาก่อนเวลา',
    delayMs: 6000,
    writes: { [LIFF_BOOK]: bookWithCredit },
    fullPage: true,
  },
];

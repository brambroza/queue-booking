/**
 * Shots for a shop's own "book with your hour package" picture
 * (docs/guides/package-booking-guide.html): the customer opens LIFF, sees the
 * package, books two rounds on a court, pays with the package and sees the
 * hours left.
 *
 * Like the `sog-*` set these show the REAL shop named by SCREENSHOT_SHOP_KEY
 * (services, courts, photos, opening hours come from the public read
 * endpoints). The customer, the package, the queues and every write are
 * fixtures, so nothing is created or deducted in the shop.
 *
 * Output: docs/guides/images/package-booking-guide/ (not under public/,
 * because the screens carry one shop's own courts).
 *
 * Run for one shop:
 *   SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- pkg-liff-before pkg-liff-court pkg-liff-time pkg-liff-pay pkg-liff-success pkg-liff-after
 */

import type { BodyPatch, PatchContext, Shot } from './shots.mts';

/** Relative to public/images/product, so the files land in docs/guides/images/. */
const DIR = '../../../docs/guides/images/package-booking-guide';
const MOBILE = { width: 390, height: 844 };

/** The story: booked on Monday afternoon for Tuesday 18:00 and 19:00. */
const BOOK_DAY = '2026-12-07';
const VISIT_DAY = '2026-12-08';
const TIMES = ['18:00', '19:00'];
const QUEUES = ['A003', 'A004'];
const SERVICE = 'จองคอร์ท';
const BRANCH = 'สาขาหลัก';
/** Card title of the court the story books (the shop's own resource). */
const COURT = 'Court 1';

/** The package of the story: name, size and price of a package the shop really sells. */
const PACKAGE_ID = '00000000-0000-4000-8000-000000000001';
const PACKAGE_NAME = 'แพ็กเกจเรียน 5 ชั่วโมง';
const TOTAL_MINUTES = 300;
const USED_MINUTES = 120;

const LIFF_SLOTS = '/api/public/shop/{shopKey}/slots';
const LIFF_DAYS = '/api/public/shop/{shopKey}/bookable-days';
const LIFF_BOOK = '/api/public/shop/{shopKey}/book';
const LIFF_PACKAGES = '/api/public/shop/{shopKey}/packages';

/**
 * The customer's package as `/me` sends it.
 * @param remaining Minutes left.
 * @returns One active package.
 */
function ownedPackage(remaining: number) {
  return {
    id: PACKAGE_ID,
    name: PACKAGE_NAME,
    total_minutes: TOTAL_MINUTES,
    remaining_minutes: remaining,
    price_paid: 5700,
    expires_on: '2027-01-20',
    status: 'active',
    service_ids: [],
    usage_windows: [],
    payment_expires_at: null,
    reject_reason: null,
    usable: true,
    qr_image_url: null,
  };
}

/**
 * One booked round as LIFF `/me` returns it.
 * @param index 0 = first round, 1 = second.
 * @returns A confirmed queue on the visit day, nothing to pay.
 */
function queue(index: number) {
  const start = TIMES[index];
  const end = `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}:00`;
  return {
    id: `sample-package-guide-booking-${index + 1}`,
    queue_number: QUEUES[index],
    booking_date: VISIT_DAY,
    start_time: `${start}:00`,
    end_time: `${end}:00`,
    status: 'confirmed',
    note: null,
    created_at: `${BOOK_DAY}T07:22:00Z`,
    service_id: null,
    resource_id: null,
    resource_name: COURT,
    payment_status: null,
    payment_method: null,
    payment_amount: null,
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

/** LIFF `/me` of the fictional customer: the package with `remaining` minutes, and her queues. */
const meWith = (remaining: number, booked: boolean) => (ctx: PatchContext) => ({
  data: {
    customer: { id: 'sample-customer', full_name: 'มะลิ ใจดี', phone: '0800000001', nickname: 'มะลิ' },
    was_registered: false,
    today: ctx.today,
    upcoming: booked ? [queue(0), queue(1)] : [],
    history: [],
    packages: [ownedPackage(remaining)],
  },
});

/** Response of "ยืนยันจองคิว" paid with the package: two queues, no money collected. */
const bookResponse = () => ({
  data: {
    booking_id: 'sample-package-guide-booking-1',
    queue_number: QUEUES[0],
    status: 'confirmed',
    awaiting_payment: false,
    booking_date: VISIT_DAY,
    booking_time: TIMES[0],
    end_time: '19:00',
    slot_count: 1,
    bookings: TIMES.map((start_time, i) => ({ booking_id: `sample-package-guide-booking-${i + 1}`, queue_number: QUEUES[i], start_time })),
    branch_name: BRANCH,
    service_name: SERVICE,
    line_push_sent: true,
    line_push_error: null,
    qr_payment_created: false,
    payment: null,
    package: { customer_package_id: PACKAGE_ID, name: PACKAGE_NAME, minutes: USED_MINUTES, remaining_minutes: TOTAL_MINUTES - USED_MINUTES },
  },
});

/** `/packages` refresh after the booking: the same package, two hours less. */
const packagesAfter = {
  data: { enabled: true, catalog: [], mine: [ownedPackage(TOTAL_MINUTES - USED_MINUTES)], can_buy: false, needs_member: false, payee: null },
};

/**
 * The story has its own days and must not show how busy the shop really is:
 * "today" becomes the shot's date and every slot of the day reads as free.
 */
const storySlots: BodyPatch = (body, ctx) => {
  const json = body as { data?: unknown; meta?: Record<string, unknown> };
  const data = Array.isArray(json.data)
    ? json.data.map((slot: Record<string, unknown>) => ({ ...slot, booked_count: 0, remaining_capacity: slot.capacity ?? 1, is_past: false }))
    : json.data && typeof json.data === 'object' && 'today' in json.data
      ? { ...json.data, today: ctx.today }
      : json.data;
  const meta = json.meta && 'today' in json.meta ? { ...json.meta, today: ctx.today } : json.meta;
  return { ...json, data, ...(meta ? { meta } : {}) };
};

const PATCH = { [LIFF_DAYS]: storySlots, [LIFF_SLOTS]: storySlots };

type Base = Pick<Shot, 'kind' | 'viewport' | 'dir' | 'patch'>;
const LIFF: Base = { kind: 'liff', viewport: MOBILE, dir: DIR, patch: PATCH };
const BOOKING = { ...LIFF, path: '/liff/{shopKey}', fixedDate: BOOK_DAY, fixedTime: '14:20:00', me: meWith(TOTAL_MINUTES, false) };
const MEMBER = { ...LIFF, path: '/liff/{shopKey}/member', fixedDate: BOOK_DAY, scrollToText: 'แพ็กเกจของฉัน', scrollMargin: 20 };

/** Pick the court, go to step 2, pick the visit day, then both rounds. */
const PICK_COURT = [`text=${COURT}`];
const PICK_TIMES = [...PICK_COURT, 'text=ถัดไป: เลือกคิว', `button:text-is("${Number(VISIT_DAY.slice(8))}")`, ...TIMES.map((t) => `button:text-is("${t}")`)];
const PICK_PACKAGE = [...PICK_TIMES, `text=${PACKAGE_NAME}`];

export const PACKAGE_GUIDE: Shot[] = [
  {
    // Step 1: member page, the package with all its hours.
    ...MEMBER,
    name: 'pkg-liff-before',
    me: meWith(TOTAL_MINUTES, false),
    waitForText: 'แพ็กเกจของฉัน',
  },
  {
    // Step 2: booking page, the court picked.
    ...BOOKING,
    name: 'pkg-liff-court',
    clickSelectors: PICK_COURT,
    waitForText: SERVICE,
  },
  {
    // Step 3: the day and two rounds picked.
    ...BOOKING,
    name: 'pkg-liff-time',
    clickSelectors: PICK_TIMES,
    scrollToText: 'เลือกวันที่',
    scrollMargin: 20,
  },
  {
    // Step 4: "ชำระด้วยแพ็กเกจ" picked: hours used and hours left.
    ...BOOKING,
    name: 'pkg-liff-pay',
    clickSelectors: PICK_PACKAGE,
    fullPage: true,
  },
  {
    // Step 5: after "ยืนยันจองคิว": queue numbers, nothing to pay.
    ...BOOKING,
    name: 'pkg-liff-success',
    clickSelectors: [...PICK_PACKAGE, 'text=ยืนยันจองคิว'],
    waitForText: 'เลขคิวของคุณ',
    delayMs: 6000,
    writes: { [LIFF_BOOK]: bookResponse, [LIFF_PACKAGES]: packagesAfter },
  },
  {
    // Step 6: member page afterwards: 3 of 5 hours left, the two queues below.
    ...MEMBER,
    name: 'pkg-liff-after',
    me: meWith(TOTAL_MINUTES - USED_MINUTES, true),
    waitForText: 'แพ็กเกจของฉัน',
  },
];

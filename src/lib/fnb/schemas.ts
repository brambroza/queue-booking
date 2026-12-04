import { z } from 'zod';

/**
 * Order lifecycle on the staff board. `cancelled` is terminal, like `served`.
 *
 * `scheduled` (migration 202611300001) is a pre-order that is not in the
 * kitchen yet: it becomes `new` when it is released (see `preorder.ts`). The
 * standard flow never writes it.
 */
export const FNB_ORDER_STATUSES = ['scheduled', 'new', 'preparing', 'served', 'cancelled'] as const;
export type FnbOrderStatus = (typeof FNB_ORDER_STATUSES)[number];

/** Orders that count on the bill: everything that was not cancelled. */
export const FNB_BILLABLE_ORDER_STATUSES: readonly FnbOrderStatus[] = ['scheduled', 'new', 'preparing', 'served'];

/** Booking statuses during which the customer is on site and may order. */
export const FNB_ORDERABLE_BOOKING_STATUSES: readonly string[] = [
  'checked_in',
  'waiting',
  'called',
  'serving',
  'seating',
  'in_service',
];

/** Booking statuses before arrival during which a pre-order may be placed (never `pending_approval`). */
export const FNB_PREORDER_BOOKING_STATUSES: readonly string[] = ['pending', 'confirmed'];

const emptyToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);

/** Portal create / update of one menu item. */
export const fnbMenuItemSchema = z.object({
  category: z.string().trim().min(1).max(60).default('ทั่วไป'),
  item_name: z.string().trim().min(1, 'กรุณากรอกชื่อเมนู').max(120),
  description: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  price: z.coerce.number().min(0, 'ราคาต้องไม่ติดลบ').max(100000),
  image_url: z.preprocess(emptyToNull, z.string().trim().url().max(500).nullable().optional()),
  branch_id: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
  is_available: z.coerce.boolean().default(true),
  active: z.coerce.boolean().default(true),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  /**
   * "แนะนำ" / "ขายดี" badges on the LIFF menu (migration 202611300001).
   * Optional on purpose: omitted = the badge columns are not written at all, so
   * saving a menu item is the same request as before on an older database.
   */
  is_recommended: z.boolean().optional(),
  is_bestseller: z.boolean().optional(),
});
export type FnbMenuItemInput = z.infer<typeof fnbMenuItemSchema>;

/** Customer order from LIFF. Prices are never accepted from the client. */
export const fnbOrderCreateSchema = z.object({
  line_user_id: z.string().min(1).max(64).optional(),
  /** LIFF ID token; the verified `sub` is the caller's identity. */
  id_token: z.string().max(4096).optional(),
  booking_id: z.string().uuid(),
  note: z.preprocess(emptyToNull, z.string().trim().max(300).nullable().optional()),
  items: z
    .array(
      z.object({
        menu_item_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1).max(99),
        note: z.preprocess(emptyToNull, z.string().trim().max(200).nullable().optional()),
      }),
    )
    .min(1, 'ตะกร้าว่าง')
    .max(30),
});
export type FnbOrderCreateInput = z.infer<typeof fnbOrderCreateSchema>;

/** Allowed staff transitions. Cancelling is possible until the order is served. */
const NEXT_STATUS: Record<FnbOrderStatus, readonly FnbOrderStatus[]> = {
  // Staff may start a pre-order early ("เริ่มทำตอนนี้") or cancel it.
  scheduled: ['new', 'preparing', 'cancelled'],
  new: ['preparing', 'served', 'cancelled'],
  preparing: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

/**
 * Whether staff may move an order from one status to another.
 *
 * @param from - Current stored status.
 * @param to - Requested status.
 */
export function canTransitionFnbOrder(from: FnbOrderStatus, to: FnbOrderStatus): boolean {
  return NEXT_STATUS[from]?.includes(to) ?? false;
}

/** Customer buttons on the order sheet. */
export const FNB_REQUEST_TYPES = ['call_staff', 'bill'] as const;
export type FnbRequestType = (typeof FNB_REQUEST_TYPES)[number];

export const FNB_REQUEST_STATUSES = ['open', 'acknowledged', 'closed'] as const;
export type FnbRequestStatus = (typeof FNB_REQUEST_STATUSES)[number];

/** Customer taps "เรียกพนักงาน" or "ขอเช็คบิล" for one of their bookings. */
export const fnbRequestCreateSchema = z.object({
  line_user_id: z.string().min(1).max(64).optional(),
  id_token: z.string().max(4096).optional(),
  booking_id: z.string().uuid(),
  request_type: z.enum(FNB_REQUEST_TYPES),
});
export type FnbRequestCreateInput = z.infer<typeof fnbRequestCreateSchema>;

/** Same idea as the order flow: open → acknowledged → closed, or closed straight away. */
const NEXT_REQUEST_STATUS: Record<FnbRequestStatus, readonly FnbRequestStatus[]> = {
  open: ['acknowledged', 'closed'],
  acknowledged: ['closed'],
  closed: [],
};

/**
 * Whether staff may move a customer request from one status to another.
 *
 * @param from - Current stored status.
 * @param to - Requested status.
 */
export function canTransitionFnbRequest(from: FnbRequestStatus, to: FnbRequestStatus): boolean {
  return NEXT_REQUEST_STATUS[from]?.includes(to) ?? false;
}

/** How a food bill is paid in the system. `counter` = staff confirmed cash / card at the shop. */
export const FNB_PAYMENT_METHODS = ['promptpay', 'counter'] as const;
export type FnbPaymentMethod = (typeof FNB_PAYMENT_METHODS)[number];

export const FNB_PAYMENT_STATUSES = ['pending_payment', 'awaiting_verification', 'paid', 'rejected', 'cancelled'] as const;
export type FnbPaymentStatus = (typeof FNB_PAYMENT_STATUSES)[number];

/** A payment the customer can still act on (show the QR, send a slip). At most one per booking. */
export const FNB_PAYMENT_OPEN_STATUSES: readonly FnbPaymentStatus[] = ['pending_payment', 'awaiting_verification', 'rejected'];

/** LIFF: start (or reopen) the payment of everything unpaid on one booking. */
export const fnbPayCreateSchema = z.object({
  line_user_id: z.string().min(1).max(64).optional(),
  id_token: z.string().max(4096).optional(),
  booking_id: z.string().uuid(),
});

/** Portal: staff decision on a food payment. */
export const fnbPaymentActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), id: z.string().uuid() }),
  z.object({ action: z.literal('reject'), id: z.string().uuid(), reason: z.string().trim().min(1, 'กรุณาระบุเหตุผล').max(300) }),
  /** Cash / card taken at the shop for everything still unpaid on the booking. */
  z.object({ action: z.literal('counter_paid'), booking_id: z.string().uuid() }),
]);
export type FnbPaymentAction = z.infer<typeof fnbPaymentActionSchema>;

/** Portal: the optional switches. Every field is optional so one toggle is one request. */
export const fnbOptionsPatchSchema = z
  .object({
    fnb_enabled: z.boolean().optional(),
    fnb_preorder_enabled: z.boolean().optional(),
    fnb_pickup_enabled: z.boolean().optional(),
    fnb_pickup_service_id: z.preprocess(emptyToNull, z.string().uuid().nullable().optional()),
    fnb_pay_enabled: z.boolean().optional(),
    fnb_preorder_require_prepay: z.boolean().optional(),
    fnb_preorder_lead_minutes: z.coerce.number().int().min(0).max(180).optional(),
    fnb_photo_menu_enabled: z.boolean().optional(),
    fnb_order_at_booking_enabled: z.boolean().optional(),
    fnb_auto_bestseller_enabled: z.boolean().optional(),
    /** Same limits as `BESTSELLER_TOP_RANGE` / `BESTSELLER_DAYS_RANGE` and the database CHECKs. */
    fnb_bestseller_top: z.coerce.number().int().min(1).max(10).optional(),
    fnb_bestseller_days: z.coerce.number().int().min(7).max(90).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'ไม่มีข้อมูลที่จะบันทึก' });
export type FnbOptionsPatch = z.infer<typeof fnbOptionsPatchSchema>;

import { z } from 'zod';
import { BANK_CODES, PAYMENT_METHODS } from '@/types/db';
import { NICKNAME_MAX } from '@/lib/booking/customer-label';
import { RESOURCE_TYPES } from '@/lib/booking/resource-types';
import { ADVANCE_WINDOW_RE } from '@/lib/booking/booking-window';
import { bangkokLocalToIso } from '@/lib/booking/booking-release';
import { endTimeMinutes, timeToMinutes } from '@/lib/booking/multi-slot';
import { breakTimeIssue } from '@/lib/booking/working-hours-break';
import { RESOURCE_IMAGE_MAX } from '@/lib/storage/shop-assets';
import { COUNTER_PAYMENT_MAX_THB, COUNTER_PAYMENT_METHODS } from '@/lib/payments/counter-payment';

/** A stored photo URL. Ownership (own shop-assets prefix) is checked in the route. */
const imageUrlSchema = z.string().trim().url().max(500);
/** Single optional photo; forms send '' for "none". */
const optionalImageUrlSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  imageUrlSchema.optional().nullable(),
);

/** Optional `YYYY-MM-DD` column; forms send '' for "unset". */
const optionalIsoDateSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()))
    .optional()
    .nullable(),
);

export const branchSchema = z.object({
  branch_name: z.string().min(2),
  address: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  open_time: z.string(),
  close_time: z.string(),
  /** Deprecated, no longer in the form: slot capacity is set per service. */
  max_parallel_queues: z.coerce.number().int().min(1).max(100).optional(),
  active: z.coerce.boolean().default(true),
  /** Venue map shown to customers so they can see where each court / room sits. */
  layout_image_url: optionalImageUrlSchema,
  /** Rolling advance-booking limit (`1w`, `3m`); '' / null = unlimited. See booking-window.ts. */
  booking_advance_window: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().regex(ADVANCE_WINDOW_RE).optional().nullable(),
  ),
  /** Fixed last bookable date `YYYY-MM-DD`; '' / null = no fixed end. */
  booking_open_until: optionalIsoDateSchema,
  /** First bookable date `YYYY-MM-DD`; '' / null = from today. See booking-window.ts. */
  booking_open_from: optionalIsoDateSchema,
  /**
   * Moment booking opens (waiting room before it). The form sends a Bangkok
   * `datetime-local` value; stored as an ISO timestamp. '' / null = always open.
   */
  booking_release_at: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return undefined;
      const iso = bangkokLocalToIso(v);
      if (iso === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'เวลาเปิดให้จองไม่ถูกต้อง' });
        return z.NEVER;
      }
      return iso;
    }),
}).refine(
  (b) => !b.booking_open_from || !b.booking_open_until || b.booking_open_from <= b.booking_open_until,
  { message: 'วันที่เปิดจองตั้งแต่ต้องไม่เกินวันที่เปิดจองถึง', path: ['booking_open_from'] },
);

export const serviceSchema = z.object({
  service_name: z.string().min(2),
  booking_mode: z.enum(['fixed_slot', 'flexible_duration', 'capacity_based', 'walk_in', 'request_approval']).default('fixed_slot'),
  duration_minutes: z.coerce.number().int().min(5).optional().nullable(),
  min_duration_minutes: z.coerce.number().int().min(5).optional().nullable(),
  max_duration_minutes: z.coerce.number().int().min(5).optional().nullable(),
  capacity_per_slot: z.coerce.number().int().min(1).default(1),
  requires_approval: z.coerce.boolean().default(false),
  allow_walk_in: z.coerce.boolean().default(false),
  price: z.coerce.number().nonnegative(),
  active: z.coerce.boolean().default(true),
  /** Cover photo shown on the LIFF service card. */
  image_url: optionalImageUrlSchema,
});

/** `HH:MM` or `HH:MM:SS`, 24-hour. */
const timeOfDaySchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Invalid time');

/**
 * One time range of the day in which a service accepts a different number of
 * queues per slot than `services.capacity_per_slot`.
 */
export const capacityRuleSchema = z
  .object({
    /** null = every branch of the shop. */
    branch_id: z.string().uuid().nullable().default(null),
    /** 0 = Sunday … 6 = Saturday; null = every weekday. */
    weekday: z.coerce.number().int().min(0).max(6).nullable().default(null),
    time_from: timeOfDaySchema,
    /** Exclusive. */
    time_to: timeOfDaySchema,
    capacity: z.coerce.number().int().min(1),
    active: z.coerce.boolean().default(true),
  })
  .refine((r) => r.time_from < r.time_to, { message: 'time_from must be before time_to', path: ['time_to'] });

/** Replace-all payload of `PUT /api/services/[id]/capacity-rules`. */
export const capacityRulesPayloadSchema = z.object({
  rules: z.array(capacityRuleSchema).max(50),
  /** Switch "รับจองเฉพาะช่วงเวลาที่กำหนด"; omitted = leave as is. */
  rules_only: z.boolean().optional(),
});

/**
 * One time-range price of a service (`service_price_rules`). `time_to` is
 * exclusive; `00:00` as `time_to` = end of day.
 */
export const priceRuleSchema = z
  .object({
    /** null = every resource of the service. */
    resource_id: z.string().uuid().nullable().default(null),
    /** null = every branch. */
    branch_id: z.string().uuid().nullable().default(null),
    /** 0 = Sunday … 6 = Saturday; null = every day. */
    weekday: z.coerce.number().int().min(0).max(6).nullable().default(null),
    time_from: timeOfDaySchema,
    time_to: timeOfDaySchema,
    price: z.coerce.number().min(0).max(1_000_000),
    active: z.coerce.boolean().default(true),
  })
  .refine((r) => r.time_from < r.time_to || r.time_to.startsWith('00:00'), { message: 'time_from must be before time_to', path: ['time_to'] });

/** Replace-all payload of `PUT /api/services/[id]/price-rules` (rules + discount). */
export const priceRulesPayloadSchema = z.object({
  rules: z.array(priceRuleSchema).max(100),
  discount: z
    .object({
      type: z.enum(['amount', 'percent']),
      value: z.coerce.number().min(0).max(1_000_000),
    })
    .nullable()
    .default(null)
    .refine((d) => !d || d.type !== 'percent' || d.value <= 100, { message: 'percent must be ≤ 100' }),
});

export const workingHourSchema = z
  .object({
    branch_id: z.string().uuid(),
    weekday: z.coerce.number().int().min(0).max(6),
    open_time: z.string(),
    /** `00:00` = midnight at the end of the day (open until midnight). */
    close_time: z.string(),
    break_start: z.string().nullable().optional(),
    break_end: z.string().nullable().optional(),
    slot_interval_minutes: z.coerce.number().int().min(5).max(180),
    /** Deprecated, no longer in the form: slot capacity is set per service. */
    capacity_per_slot: z.coerce.number().int().min(1).max(100).optional(),
    active: z.coerce.boolean().default(true),
  })
  .refine(
    (v) => {
      const open = timeToMinutes(v.open_time);
      const close = open === null ? null : endTimeMinutes(v.close_time, open);
      return open !== null && close !== null && close > open;
    },
    { path: ['close_time'], message: 'เวลาปิดต้องหลังเวลาเปิด (ปิดเที่ยงคืนให้ใส่ 00:00)' },
  )
  // Break must be a complete, ordered pair inside open–close (see breakTimeIssue).
  .superRefine((v, ctx) => {
    const issue = breakTimeIssue(v);
    if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [issue.field], message: issue.message });
  });

/** HTML inputs send '' for an untouched field; treat that as "not provided". */
const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

export const bookingSchema = z.object({
  branch_id: z.string().uuid(),
  service_id: z.string().uuid(),
  customer_name: z.string().trim().min(1),
  /** ชื่อเล่น saved on the customer profile; blank = leave as is. */
  customer_nickname: z.preprocess(emptyToUndefined, z.string().trim().max(NICKNAME_MAX).optional()),
  customer_phone: z.string().min(8),
  line_user_pk: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  line_user_external_id: z.preprocess(emptyToUndefined, z.string().optional()),
  booking_date: z.string(),
  start_time: z.string(),
  party_size: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(200).optional()),
  resource_id: z.preprocess(emptyToUndefined, z.string().uuid().optional().nullable()),
  note: z.string().optional().default(''),
  status: z.enum(['pending', 'pending_approval', 'confirmed', 'waiting', 'called', 'seating', 'serving', 'in_service', 'checked_in', 'completed', 'skipped', 'cancelled', 'no_show']).default('confirmed'),
  /** Lets staff force a method; otherwise the shop's first enabled method wins. */
  payment_method: z.enum(PAYMENT_METHODS).optional(),
  /**
   * Bank app for `bank_deeplink` (scb/kbank only) or `omise_mobile_banking`;
   * the shop's first configured bank when omitted or not offered.
   */
  bank_provider: z.enum(BANK_CODES).optional(),
  /** Staff confirmed booking into a slot that is already full. */
  allow_overbook: z.boolean().optional(),
  /** Deduct the hours from this customer's prepaid package (`customer_packages.id`) instead of a payment. */
  customer_package_id: z.preprocess(emptyToUndefined, z.string().uuid().optional()),
  /** Consecutive slots in one booking; >1 only for `flexible_duration` services with a resource. */
  slot_count: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(24).optional()),
  /**
   * Staff already received the money (cash / transfer to the shop): the queue is
   * created paid, no payment card is sent and the customer gets the LINE receipt.
   */
  counter_payment: z
    .object({
      method: z.enum(COUNTER_PAYMENT_METHODS),
      amount: z.number().positive().max(COUNTER_PAYMENT_MAX_THB).multipleOf(0.01),
    })
    .optional(),
});

export const bookingResourceSchema = z.object({
  resource_type: z.enum(RESOURCE_TYPES),
  resource_code: z.string().trim().min(1).max(40).optional().nullable(),
  resource_name: z.string().trim().min(1).max(120),
  capacity: z.coerce.number().int().min(1).max(1000).default(1),
  unit_price: z.coerce.number().nonnegative().default(0),
  floor: z.string().trim().max(50).optional().nullable(),
  zone: z.string().trim().max(80).optional().nullable(),
  description: z.string().trim().max(500).optional().nullable(),
  active: z.coerce.boolean().default(true),
  /** Services this resource serves; empty / omitted = every service. */
  service_ids: z.array(z.string().uuid()).max(200).optional().nullable(),
  /** Photos of the resource, first = cover. */
  image_urls: z.array(imageUrlSchema).max(RESOURCE_IMAGE_MAX).optional().nullable(),
});

export const bookingResourceBulkSchema = z.object({
  /** Services every generated resource serves; empty / omitted = every service. */
  service_ids: z.array(z.string().uuid()).max(200).optional().nullable(),
  resource_type: z.enum(RESOURCE_TYPES),
  branch_id: z.string().uuid().optional().nullable(),
  floor: z.string().trim().max(50).optional().nullable(),
  zone: z.string().trim().max(80).optional().nullable(),
  capacity: z.coerce.number().int().min(1).max(1000).default(1),
  mode: z.enum(['range', 'list']),
  prefix: z.string().trim().min(1).max(20).optional().nullable(),
  start_number: z.coerce.number().int().min(1).max(9999).optional().nullable(),
  end_number: z.coerce.number().int().min(1).max(9999).optional().nullable(),
  pad_length: z.coerce.number().int().min(0).max(6).optional().nullable(),
  code_list: z.array(z.string().trim().min(1).max(40)).optional(),
  name_prefix: z.string().trim().max(40).optional().nullable(),
  unit_price: z.coerce.number().nonnegative().default(0),
  active: z.coerce.boolean().default(true),
});

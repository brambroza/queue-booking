import type { PaymentMethod, PaymentStatus } from '@/types/db';
import type { StatusPaletteKey } from '@/lib/booking/status-meta';
import { customerLabel } from '@/lib/booking/customer-label';
import { displayThaiPhone } from '@/lib/utils/thai-phone';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';
import { counterPaymentLabel, isCounterPaymentMethod, type CounterPaymentMethod } from '@/lib/payments/counter-payment';

/** One row of `/api/bookings` as rendered by the portal list. */
export type BookingRow = {
  id: string;
  queue_number: string;
  booking_date: string;
  start_time: string;
  end_time?: string | null;
  status: string;
  payment_status?: PaymentStatus | null;
  /** Online method, or how staff received the money at the counter. */
  payment_method?: PaymentMethod | CounterPaymentMethod | null;
  payment_amount?: number | null;
  /** Price stored at booking time (time-range pricing); absent on older rows. */
  price_amount?: number | null;
  /** Set when the hours came from a prepaid package. */
  package_id?: string | null;
  /** Queue that carries the payment of a multi-queue order. */
  payment_hold_booking_id?: string | null;
  payment_reject_reason?: string | null;
  resource_id?: string | null;
  resource_name?: string | null;
  note?: string | null;
  service_id?: string | null;
  branch_id?: string | null;
  /** FK to `line_users.id`; present when the customer booked through LINE. */
  line_user_id?: string | null;
  change_notified_at?: string | null;
  change_acknowledged_at?: string | null;
  /** Set when the customer tapped "ฉันมาถึงแล้ว" in LIFF. */
  checked_in_at?: string | null;
  called_at?: string | null;
  call_count?: number | null;
  branches?: { branch_name: string } | null;
  services?: { service_name: string } | null;
  customers?: { full_name: string; nickname?: string | null; phone: string } | null;
};

export type Branch = {
  id: string;
  branch_name: string;
  /** Advance-booking limit of the branch (see booking-window.ts); unset = unlimited. */
  booking_advance_window?: string | null;
  booking_open_until?: string | null;
  booking_open_from?: string | null;
};
export type Service = {
  id: string;
  service_name: string;
  price?: number | null;
  /** `services.active`; false = hidden from the create drawer. */
  active?: boolean | null;
  /** One slot; also the step of "ต่อเวลา +1 รอบ" and of multi-slot bookings. */
  duration_minutes?: number | null;
  booking_mode?: string | null;
  min_duration_minutes?: number | null;
  max_duration_minutes?: number | null;
};
export type LineUser = {
  id: string;
  line_user_id: string;
  display_name: string | null;
  picture_url?: string | null;
  /** Customer nickname (customers.nickname) linked to this LINE user, if any. */
  nickname?: string | null;
  /** Customer name / staff memo name / phone linked to this LINE user (from `/api/line-users`). */
  full_name?: string | null;
  memo_name?: string | null;
  phone?: string | null;
};
export type Resource = {
  id: string;
  resource_name: string;
  resource_code?: string | null;
  capacity: number;
  resource_type: string;
  /** Price per slot; > 0 overrides `services.price` (same rule as `/api/bookings`). */
  unit_price?: number | null;
  branch_id?: string | null;
  active?: boolean | null;
  /** Services this resource serves; empty / null = every service. */
  service_ids?: string[] | null;
};

/** Statuses offered in the list filter, in booking-flow order. */
export const FILTER_STATUSES = ['pending', 'pending_approval', 'confirmed', 'checked_in', 'waiting', 'called', 'serving', 'completed', 'cancelled', 'no_show'] as const;

/**
 * Payment status presentation. Typed as `Record<PaymentStatus, …>` on purpose:
 * adding a status without a label here is a compile error, not a raw key in the UI.
 */
export const PAYMENT_META: Record<PaymentStatus, { label: string; palette: StatusPaletteKey }> = {
  unpaid: { label: 'ยังไม่ชำระ', palette: 'default' },
  pending_payment: { label: 'รอชำระ', palette: 'warning' },
  awaiting_verification: { label: 'รอตรวจสลิป', palette: 'warning' },
  paid: { label: 'ชำระแล้ว', palette: 'success' },
  rejected: { label: 'สลิปไม่ผ่าน', palette: 'error' },
  failed: { label: 'ชำระไม่สำเร็จ', palette: 'error' },
  refunded: { label: 'คืนเงินแล้ว', palette: 'secondary' },
};

/**
 * Payment status wording in the display language.
 * @param status Payment status of the booking; empty counts as `unpaid`.
 * @param lang Display language (Thai keeps the labels of `PAYMENT_META`).
 * @returns The label, or the raw status when it is not a known one.
 */
export function paymentStatusLabel(status: PaymentStatus | string | null | undefined, lang: Lang = 'th'): string {
  const key = (status ?? 'unpaid') as PaymentStatus;
  if (!PAYMENT_META[key]) return String(status ?? '-');
  return lang === 'th' ? PAYMENT_META[key].label : serverT(lang, `portalBookings.pay_status_${key}`);
}

/**
 * Human label for a payment method.
 * @param method Online method or the way staff received the money at the counter.
 * @param lang Display language (Thai by default, unchanged).
 */
export function paymentMethodLabel(method: PaymentMethod | CounterPaymentMethod | null | undefined, lang: Lang = 'th'): string {
  if (isCounterPaymentMethod(method)) return serverT(lang, 'portalBookings.pay_method_counter', { method: counterPaymentLabel(method, lang) });
  switch (method) {
    case 'bank_transfer':
    case 'bank_deeplink':
    case 'omise_promptpay':
    case 'omise_mobile_banking':
      return serverT(lang, `portalBookings.pay_method_${method}`);
    default:
      return '-';
  }
}

export type NextStatusKind = 'approve' | 'confirm' | 'wait' | 'call' | 'recall' | 'serve' | 'done' | 'no_show';

export type NextStatusOption = { status: string; label: string; kind: NextStatusKind; primary: boolean };

/**
 * Transitions a staff member can trigger from each status, first entry is the primary one.
 *
 * `call` / `recall` write `called` — the API stamps `called_at` + `call_count`
 * and pushes "ถึงคิวของคุณแล้ว" to the customer's LINE. `approve` confirms a
 * `pending_approval` request and pushes the approval Flex.
 */
export const NEXT_STATUSES: Record<string, NextStatusOption[]> = {
  pending: [
    { status: 'confirmed', label: 'ยืนยัน', kind: 'confirm', primary: true },
    { status: 'no_show', label: 'ไม่มา', kind: 'no_show', primary: false },
  ],
  pending_approval: [{ status: 'confirmed', label: 'อนุมัติ', kind: 'approve', primary: true }],
  confirmed: [
    { status: 'called', label: 'เรียกคิว', kind: 'call', primary: true },
    { status: 'waiting', label: 'รอเรียก', kind: 'wait', primary: false },
    { status: 'no_show', label: 'ไม่มา', kind: 'no_show', primary: false },
  ],
  checked_in: [
    { status: 'called', label: 'เรียกคิว', kind: 'call', primary: true },
    { status: 'waiting', label: 'รอเรียก', kind: 'wait', primary: false },
    { status: 'no_show', label: 'ไม่มา', kind: 'no_show', primary: false },
  ],
  waiting: [
    { status: 'called', label: 'เรียกคิว', kind: 'call', primary: true },
    { status: 'serving', label: 'เริ่มบริการ', kind: 'serve', primary: false },
    { status: 'no_show', label: 'ไม่มา', kind: 'no_show', primary: false },
  ],
  called: [
    { status: 'serving', label: 'เริ่มบริการ', kind: 'serve', primary: true },
    { status: 'called', label: 'เรียกซ้ำ', kind: 'recall', primary: false },
    { status: 'no_show', label: 'ไม่มา', kind: 'no_show', primary: false },
  ],
  serving: [{ status: 'completed', label: 'เสร็จสิ้น', kind: 'done', primary: true }],
};

/**
 * Button wording of a staff transition in the display language.
 * @param option Entry of `NEXT_STATUSES`.
 * @param lang Display language (Thai returns `option.label` unchanged).
 */
export function nextStatusLabel(option: Pick<NextStatusOption, 'kind' | 'label'>, lang: Lang = 'th'): string {
  return lang === 'th' ? option.label : serverT(lang, `portalBookings.next_${option.kind}`);
}

export const CANCELLABLE = new Set(['pending', 'pending_approval', 'confirmed', 'checked_in', 'waiting', 'called', 'serving']);

/** Statuses staff can bring back with "กู้คิวกลับ" (`PATCH /api/bookings { restore: true }`). */
export const RESTORABLE = new Set(['cancelled']);

/** Statuses that can still be moved to another slot or resource. */
export const MOVABLE = new Set(['pending', 'pending_approval', 'confirmed', 'checked_in', 'waiting']);

export type ChangeAckState = 'none' | 'pending' | 'acked';

/**
 * Whether the customer has acknowledged the latest shop-initiated change.
 * `none` = never notified (walk-in or never moved).
 */
export function changeAckState(b: Pick<BookingRow, 'change_notified_at' | 'change_acknowledged_at'>): ChangeAckState {
  if (!b.change_notified_at) return 'none';
  if (!b.change_acknowledged_at) return 'pending';
  return new Date(b.change_acknowledged_at).getTime() >= new Date(b.change_notified_at).getTime() ? 'acked' : 'pending';
}

/** Customer name shown in the list — "ชื่อเล่น (ชื่อจริง)" when a nickname is set, `-` with no customer row. */
export function customerName(b: BookingRow): string {
  return customerLabel(b.customers);
}

/** Customer phone or empty string. */
export function customerPhone(b: BookingRow): string {
  return displayThaiPhone(b.customers?.phone);
}

/** `HH:MM` from a DB `time` value. */
export function hhmm(time: string | null | undefined): string {
  return String(time ?? '').slice(0, 5);
}

/**
 * Shift an `HH:MM` label by `deltaMinutes`, clamped to the same day.
 * Returns the input unchanged when it is not a valid label.
 */
export function shiftTime(time: string, deltaMinutes: number): string {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return time;
  const total = Number(m[1]) * 60 + Number(m[2]) + deltaMinutes;
  const clamped = Math.min(23 * 60 + 59, Math.max(0, total));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

/**
 * Add `days` to an ISO `YYYY-MM-DD` date (UTC arithmetic, so no DST surprises).
 */
export function addDays(iso: string, days: number): string {
  const [y, mo, d] = iso.split('-').map(Number);
  if (!y || !mo || !d) return iso;
  const dt = new Date(Date.UTC(y, mo - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

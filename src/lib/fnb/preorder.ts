import { FNB_ORDERABLE_BOOKING_STATUSES, FNB_PREORDER_BOOKING_STATUSES } from './schemas';
import type { FnbOptions } from './options';

/**
 * Pure rules for ordering before arrival. No database, no clock: every
 * function takes "now" as Bangkok-local strings so it can be tested.
 */

/** `onsite` = the standard flow (straight to the kitchen); `preorder` = held as `scheduled`. */
export type FnbOrderMode = 'onsite' | 'preorder';

export type ModeBooking = {
  status: string;
  booking_date: string;
  /** Needed to tell a pickup booking from a table booking; unknown = table. */
  service_id?: string | null;
};

/** Bangkok-local date and time, as `toBangkokStamp` returns them. */
export type LocalNow = { date: string; time: string };

/**
 * Whether a booking is a pickup order: the shop has pickup on and this is a
 * booking of the service it named.
 *
 * @param booking - Booking with its `service_id`.
 * @param options - Switches in effect (`effectiveFnbOptions`).
 */
export function isPickupBooking(booking: { service_id?: string | null }, options: FnbOptions): boolean {
  return options.pickupEnabled && Boolean(options.pickupServiceId) && booking.service_id === options.pickupServiceId;
}

/**
 * How (and whether) food can be ordered on a booking right now.
 *
 * On site today is always the standard flow, exactly `canOrderFoodFor`. Before
 * arrival it is a pre-order, and only when the matching switch is on: pickup
 * for a pickup booking, pre-order for a table booking.
 *
 * @param booking - The customer's booking.
 * @param today - Bangkok date (`YYYY-MM-DD`).
 * @param fnbEnabled - Plan allows AND the main switch is on.
 * @param options - Switches in effect.
 * @returns The mode, or null when no order may be placed.
 */
export function orderModeFor(booking: ModeBooking, today: string, fnbEnabled: boolean, options: FnbOptions): FnbOrderMode | null {
  if (!fnbEnabled || !today) return null;
  if (booking.booking_date === today && FNB_ORDERABLE_BOOKING_STATUSES.includes(booking.status)) return 'onsite';
  if (booking.booking_date < today) return null;
  if (!FNB_PREORDER_BOOKING_STATUSES.includes(booking.status)) return null;
  const allowed = isPickupBooking(booking, options) ? options.pickupEnabled : options.preorderEnabled;
  return allowed ? 'preorder' : null;
}

/**
 * Whether the booking page should open the pre-order menu for the booking it
 * just created (shop switch `orderAtBooking`, default off).
 *
 * Only a single booking that may pre-order right now qualifies: a booking that
 * still waits for its own payment or for the shop's approval cannot order yet,
 * and a multi-pick order has no single queue to attach the food to.
 *
 * @param booking - The booking `/book` just returned.
 * @param bookingCount - Queues created by this press (multi-pick creates several).
 * @param today - Bangkok date (`YYYY-MM-DD`).
 * @param fnbEnabled - Plan allows AND the main switch is on.
 * @param options - Switches in effect.
 */
export function shouldOrderAtBooking(booking: ModeBooking, bookingCount: number, today: string, fnbEnabled: boolean, options: FnbOptions): boolean {
  if (!options.orderAtBooking || bookingCount > 1) return false;
  return orderModeFor(booking, today, fnbEnabled, options) === 'preorder';
}

function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function toDayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

/**
 * Whole minutes from `now` to a booking's start, both Bangkok-local. Negative
 * once the start has passed.
 *
 * @param now - Current Bangkok date and time.
 * @param date - Booking date (`YYYY-MM-DD`).
 * @param time - Booking start (`HH:MM` or `HH:MM:SS`).
 */
export function minutesUntil(now: LocalNow, date: string, time: string): number {
  return (toDayNumber(date) - toDayNumber(now.date)) * 1440 + (toMinutes(time) - toMinutes(now.time));
}

/**
 * When the kitchen should start a paid pre-order, as `HH:MM` on the booking
 * day (clamped at 00:00 rather than wrapping to the day before).
 *
 * @param startTime - Booking start (`HH:MM` or `HH:MM:SS`).
 * @param leadMinutes - Shop setting.
 */
export function kitchenStartTime(startTime: string, leadMinutes: number): string {
  const at = Math.max(0, toMinutes(startTime) - Math.max(0, leadMinutes));
  return `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
}

export type ScheduledDecision = 'release' | 'cancel' | 'keep';

/**
 * What to do with one `scheduled` order.
 *
 * - The booking was cancelled, marked no-show, completed or its day has
 *   passed: the food is not wanted any more → cancel.
 * - The customer is on site today: release, unless the shop insists on
 *   payment first and the order is unpaid.
 * - Paid and the booked time is within the lead time: release, so the food is
 *   ready when the customer walks in.
 * - Unpaid and not arrived: keep. Cooking for someone who has not paid and
 *   has not shown up is the no-show risk the shop wants to avoid.
 *
 * @param input - The order's booking, whether it is paid, the clock and the shop settings.
 */
export function decideScheduledOrder(input: {
  bookingStatus: string;
  bookingDate: string;
  startTime: string;
  bookingDeleted?: boolean;
  paid: boolean;
  now: LocalNow;
  leadMinutes: number;
  requirePrepay: boolean;
}): ScheduledDecision {
  if (input.bookingDeleted) return 'cancel';
  if (['cancelled', 'no_show', 'completed'].includes(input.bookingStatus)) return 'cancel';
  if (input.bookingDate < input.now.date) return 'cancel';

  const onSite = input.bookingDate === input.now.date && FNB_ORDERABLE_BOOKING_STATUSES.includes(input.bookingStatus);
  if (onSite) return input.paid || !input.requirePrepay ? 'release' : 'keep';

  if (!FNB_PREORDER_BOOKING_STATUSES.includes(input.bookingStatus)) return 'keep';
  if (input.paid && minutesUntil(input.now, input.bookingDate, input.startTime) <= Math.max(0, input.leadMinutes)) return 'release';
  return 'keep';
}

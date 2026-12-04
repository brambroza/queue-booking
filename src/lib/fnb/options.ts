/**
 * Pure half of the F&B options: safe to import from client components.
 * Database reads live in `options-server.ts`.
 */

import { BESTSELLER_TOP, BESTSELLER_WINDOW_DAYS, clampBestsellerDays, clampBestsellerTop } from './bestsellers';

/**
 * The optional F&B switches of a shop (migration 202611300001). All default
 * to off; the standard flow (order from the table after check-in, pay at the
 * counter) is what a shop gets when it never touches them.
 */
export type FnbOptions = {
  /** A confirmed table booking may order before arriving. */
  preorderEnabled: boolean;
  /** Bookings of `pickupServiceId` are pickup orders. */
  pickupEnabled: boolean;
  /** Service whose bookings are pickup orders; null = pickup not set up. */
  pickupServiceId: string | null;
  /** The food bill can be paid in LIFF (PromptPay QR + slip). */
  payEnabled: boolean;
  /** An unpaid pre-order is never sent to the kitchen automatically. */
  requirePrepay: boolean;
  /** A paid pre-order goes to the kitchen this many minutes before the booked time. */
  leadMinutes: number;
  /** Display only: the LIFF menu shows large photo cards instead of the plain list. */
  photoMenu: boolean;
  /** The most-ordered items get the "ขายดี" badge automatically. */
  autoBestseller: boolean;
  /** How many items get the automatic badge (shop setting, 1-10). */
  bestsellerTop: number;
  /** How many days of orders the automatic badge counts (shop setting, 7-90). */
  bestsellerDays: number;
  /**
   * The LIFF booking page opens the pre-order menu (and payment) right after a
   * booking is confirmed (migration 202612040001). Off = the customer opens it
   * from "คิวของฉัน" as before.
   */
  orderAtBooking: boolean;
};

export const FNB_LEAD_MINUTES_DEFAULT = 20;
export const FNB_LEAD_MINUTES_MAX = 180;

/** What every shop has before it turns anything on (and on a database without the migration). */
export const FNB_OPTIONS_OFF: FnbOptions = Object.freeze({
  preorderEnabled: false,
  pickupEnabled: false,
  pickupServiceId: null,
  payEnabled: false,
  requirePrepay: false,
  leadMinutes: FNB_LEAD_MINUTES_DEFAULT,
  photoMenu: false,
  autoBestseller: false,
  bestsellerTop: BESTSELLER_TOP,
  bestsellerDays: BESTSELLER_WINDOW_DAYS,
  orderAtBooking: false,
});

export const FNB_OPTION_COLUMNS =
  'fnb_preorder_enabled,fnb_pickup_enabled,fnb_pickup_service_id,fnb_pay_enabled,fnb_preorder_require_prepay,fnb_preorder_lead_minutes,fnb_photo_menu_enabled,fnb_auto_bestseller_enabled,fnb_bestseller_top,fnb_bestseller_days';

/**
 * Column of migration 202612040001. Kept out of `FNB_OPTION_COLUMNS` and read
 * on its own, so a database without it still returns the other switches.
 */
export const FNB_ORDER_AT_BOOKING_COLUMN = 'fnb_order_at_booking_enabled';

export type FnbOptionRow = {
  fnb_preorder_enabled?: boolean | null;
  fnb_pickup_enabled?: boolean | null;
  fnb_pickup_service_id?: string | null;
  fnb_pay_enabled?: boolean | null;
  fnb_preorder_require_prepay?: boolean | null;
  fnb_preorder_lead_minutes?: number | null;
  fnb_photo_menu_enabled?: boolean | null;
  fnb_auto_bestseller_enabled?: boolean | null;
  fnb_bestseller_top?: number | null;
  fnb_bestseller_days?: number | null;
  fnb_order_at_booking_enabled?: boolean | null;
};

/**
 * Stored switches as the app reads them. Only an explicit `true` turns a
 * switch on, so a missing row or column is "off".
 *
 * @param row - The `FNB_OPTION_COLUMNS` of a shop, or null.
 */
export function toFnbOptions(row: FnbOptionRow | null | undefined): FnbOptions {
  if (!row) return { ...FNB_OPTIONS_OFF };
  const lead = Number(row.fnb_preorder_lead_minutes);
  return {
    preorderEnabled: row.fnb_preorder_enabled === true,
    pickupEnabled: row.fnb_pickup_enabled === true,
    pickupServiceId: row.fnb_pickup_service_id ?? null,
    payEnabled: row.fnb_pay_enabled === true,
    requirePrepay: row.fnb_preorder_require_prepay === true,
    leadMinutes: Number.isFinite(lead) ? Math.min(FNB_LEAD_MINUTES_MAX, Math.max(0, Math.round(lead))) : FNB_LEAD_MINUTES_DEFAULT,
    photoMenu: row.fnb_photo_menu_enabled === true,
    autoBestseller: row.fnb_auto_bestseller_enabled === true,
    bestsellerTop: clampBestsellerTop(row.fnb_bestseller_top),
    bestsellerDays: clampBestsellerDays(row.fnb_bestseller_days),
    orderAtBooking: row.fnb_order_at_booking_enabled === true,
  };
}

/**
 * What customers and staff actually get. Everything is off while F&B itself is
 * off (owner switch or plan), pickup needs a service to be named, "must
 * prepay" means nothing without a way to pay, and ordering right after booking
 * needs a kind of pre-order to be on.
 *
 * @param stored - Switches as stored (`toFnbOptions`).
 * @param fnbEnabled - `FnbAccess.enabled`: plan allows AND the main switch is on.
 */
export function effectiveFnbOptions(stored: FnbOptions, fnbEnabled: boolean): FnbOptions {
  if (!fnbEnabled) return { ...FNB_OPTIONS_OFF, leadMinutes: stored.leadMinutes, bestsellerTop: stored.bestsellerTop, bestsellerDays: stored.bestsellerDays };
  const pickupEnabled = stored.pickupEnabled && Boolean(stored.pickupServiceId);
  return {
    preorderEnabled: stored.preorderEnabled,
    pickupEnabled,
    pickupServiceId: pickupEnabled ? stored.pickupServiceId : null,
    payEnabled: stored.payEnabled,
    requirePrepay: stored.requirePrepay && stored.payEnabled,
    leadMinutes: stored.leadMinutes,
    photoMenu: stored.photoMenu,
    autoBestseller: stored.autoBestseller,
    bestsellerTop: stored.bestsellerTop,
    bestsellerDays: stored.bestsellerDays,
    orderAtBooking: stored.orderAtBooking && (stored.preorderEnabled || pickupEnabled),
  };
}

/** True when any switch beyond the standard flow is in effect. */
export function hasFnbExtras(options: FnbOptions): boolean {
  return options.preorderEnabled || options.pickupEnabled || options.payEnabled;
}

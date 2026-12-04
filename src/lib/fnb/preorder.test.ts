import { describe, expect, it } from 'vitest';
import { FNB_OPTIONS_OFF, effectiveFnbOptions, hasFnbExtras, toFnbOptions, type FnbOptions } from './options';
import { decideScheduledOrder, isPickupBooking, kitchenStartTime, minutesUntil, orderModeFor, shouldOrderAtBooking } from './preorder';
import { canOrderFoodFor } from './order-entry';
import { canTransitionFnbOrder } from './schemas';

const TODAY = '2026-11-30';
const TOMORROW = '2026-12-01';
const YESTERDAY = '2026-11-29';
const PICKUP_SERVICE = '00000000-0000-4000-8000-000000000077';
const TABLE_SERVICE = '00000000-0000-4000-8000-000000000078';
const opts = (o: Partial<FnbOptions>): FnbOptions => ({ ...FNB_OPTIONS_OFF, ...o });
const ALL_STATUSES = ['pending', 'pending_approval', 'confirmed', 'checked_in', 'waiting', 'called', 'serving', 'seating', 'in_service', 'completed', 'cancelled', 'no_show'];

describe('toFnbOptions / effectiveFnbOptions', () => {
  it('is all off for a missing row and for a row without the columns', () => {
    expect(toFnbOptions(null)).toEqual(FNB_OPTIONS_OFF);
    expect(toFnbOptions({})).toEqual(FNB_OPTIONS_OFF);
    expect(hasFnbExtras(toFnbOptions({}))).toBe(false);
  });

  it('only an explicit true turns a switch on, and the lead time is clamped', () => {
    const o = toFnbOptions({ fnb_preorder_enabled: true, fnb_pickup_enabled: null, fnb_pay_enabled: true, fnb_preorder_lead_minutes: 999 });
    expect(o.preorderEnabled).toBe(true);
    expect(o.pickupEnabled).toBe(false);
    expect(o.payEnabled).toBe(true);
    expect(o.leadMinutes).toBe(180);
    expect(toFnbOptions({ fnb_preorder_lead_minutes: -5 }).leadMinutes).toBe(0);
  });

  it('everything is off while F&B itself is off', () => {
    const stored = opts({ preorderEnabled: true, pickupEnabled: true, pickupServiceId: PICKUP_SERVICE, payEnabled: true, requirePrepay: true });
    expect(hasFnbExtras(effectiveFnbOptions(stored, false))).toBe(false);
    expect(hasFnbExtras(effectiveFnbOptions(stored, true))).toBe(true);
  });

  it('the photo menu is display only: off by default, on only while F&B is on', () => {
    expect(FNB_OPTIONS_OFF.photoMenu).toBe(false);
    expect(toFnbOptions({ fnb_photo_menu_enabled: true }).photoMenu).toBe(true);
    expect(toFnbOptions({ fnb_photo_menu_enabled: null }).photoMenu).toBe(false);
    expect(effectiveFnbOptions(opts({ photoMenu: true }), true).photoMenu).toBe(true);
    expect(effectiveFnbOptions(opts({ photoMenu: true }), false).photoMenu).toBe(false);
    // It changes how the menu looks, not who may order or how an order is handled.
    expect(hasFnbExtras(opts({ photoMenu: true }))).toBe(false);
  });

  it('pickup needs a service, and "must prepay" needs a way to pay', () => {
    expect(effectiveFnbOptions(opts({ pickupEnabled: true, pickupServiceId: null }), true).pickupEnabled).toBe(false);
    expect(effectiveFnbOptions(opts({ requirePrepay: true, payEnabled: false }), true).requirePrepay).toBe(false);
    expect(effectiveFnbOptions(opts({ requirePrepay: true, payEnabled: true }), true).requirePrepay).toBe(true);
  });
});

describe('orderModeFor', () => {
  it('with every switch off is exactly the standard rule', () => {
    for (const status of ALL_STATUSES) {
      for (const date of [YESTERDAY, TODAY, TOMORROW]) {
        const b = { id: 'a', status, booking_date: date, service_id: TABLE_SERVICE };
        const standard = canOrderFoodFor(b, TODAY, true);
        expect(orderModeFor(b, TODAY, true, FNB_OPTIONS_OFF), `${date}/${status}`).toBe(standard ? 'onsite' : null);
        expect(orderModeFor(b, TODAY, false, FNB_OPTIONS_OFF)).toBeNull();
      }
    }
  });

  it('pre-order lets a confirmed table booking order before arriving, today or later', () => {
    const on = opts({ preorderEnabled: true });
    expect(orderModeFor({ status: 'confirmed', booking_date: TOMORROW, service_id: TABLE_SERVICE }, TODAY, true, on)).toBe('preorder');
    expect(orderModeFor({ status: 'confirmed', booking_date: TODAY, service_id: TABLE_SERVICE }, TODAY, true, on)).toBe('preorder');
    expect(orderModeFor({ status: 'pending', booking_date: TOMORROW }, TODAY, true, on)).toBe('preorder');
    // On site is still the standard order, straight to the kitchen.
    expect(orderModeFor({ status: 'checked_in', booking_date: TODAY }, TODAY, true, on)).toBe('onsite');
  });

  it('never for a booking that is not confirmed, is over, or is in the past', () => {
    const on = opts({ preorderEnabled: true, pickupEnabled: true, pickupServiceId: PICKUP_SERVICE });
    for (const status of ['pending_approval', 'completed', 'cancelled', 'no_show']) {
      expect(orderModeFor({ status, booking_date: TOMORROW }, TODAY, true, on), status).toBeNull();
    }
    expect(orderModeFor({ status: 'confirmed', booking_date: YESTERDAY }, TODAY, true, on)).toBeNull();
    expect(orderModeFor({ status: 'confirmed', booking_date: TOMORROW }, '', true, on)).toBeNull();
  });

  it('each switch only opens its own kind of booking', () => {
    const pickupOnly = opts({ pickupEnabled: true, pickupServiceId: PICKUP_SERVICE });
    expect(orderModeFor({ status: 'confirmed', booking_date: TOMORROW, service_id: PICKUP_SERVICE }, TODAY, true, pickupOnly)).toBe('preorder');
    expect(orderModeFor({ status: 'confirmed', booking_date: TOMORROW, service_id: TABLE_SERVICE }, TODAY, true, pickupOnly)).toBeNull();

    const tableOnly = opts({ preorderEnabled: true });
    expect(orderModeFor({ status: 'confirmed', booking_date: TOMORROW, service_id: TABLE_SERVICE }, TODAY, true, tableOnly)).toBe('preorder');
    // Pickup off: a booking of that service is an ordinary booking again.
    expect(isPickupBooking({ service_id: PICKUP_SERVICE }, tableOnly)).toBe(false);
  });
});

describe('time helpers', () => {
  it('counts minutes across midnight and month ends', () => {
    expect(minutesUntil({ date: TODAY, time: '18:40:00' }, TODAY, '19:00')).toBe(20);
    expect(minutesUntil({ date: TODAY, time: '19:05:00' }, TODAY, '19:00:00')).toBe(-5);
    expect(minutesUntil({ date: TODAY, time: '23:50:00' }, TOMORROW, '00:10')).toBe(20);
  });

  it('kitchen start is lead minutes before, never before midnight', () => {
    expect(kitchenStartTime('19:00', 20)).toBe('18:40');
    expect(kitchenStartTime('19:00:00', 45)).toBe('18:15');
    expect(kitchenStartTime('00:10', 30)).toBe('00:00');
  });
});

describe('decideScheduledOrder', () => {
  const base = { bookingStatus: 'confirmed', bookingDate: TODAY, startTime: '19:00:00', paid: true, now: { date: TODAY, time: '18:00:00' }, leadMinutes: 20, requirePrepay: false };

  it('keeps a paid order until the lead time, then releases it', () => {
    expect(decideScheduledOrder(base)).toBe('keep');
    expect(decideScheduledOrder({ ...base, now: { date: TODAY, time: '18:39:00' } })).toBe('keep');
    expect(decideScheduledOrder({ ...base, now: { date: TODAY, time: '18:40:00' } })).toBe('release');
    expect(decideScheduledOrder({ ...base, now: { date: TODAY, time: '19:30:00' } })).toBe('release');
    expect(decideScheduledOrder({ ...base, bookingDate: TOMORROW, now: { date: TODAY, time: '23:59:00' } })).toBe('keep');
  });

  it('never cooks an unpaid order for someone who has not arrived', () => {
    expect(decideScheduledOrder({ ...base, paid: false, now: { date: TODAY, time: '18:59:00' } })).toBe('keep');
    expect(decideScheduledOrder({ ...base, paid: false, now: { date: TODAY, time: '19:30:00' } })).toBe('keep');
  });

  it('releases on arrival, unless the shop insists on payment first', () => {
    const arrived = { ...base, bookingStatus: 'checked_in', paid: false };
    expect(decideScheduledOrder(arrived)).toBe('release');
    expect(decideScheduledOrder({ ...arrived, requirePrepay: true })).toBe('keep');
    expect(decideScheduledOrder({ ...arrived, requirePrepay: true, paid: true })).toBe('release');
  });

  it('cancels when the booking is gone or its day has passed', () => {
    for (const bookingStatus of ['cancelled', 'no_show', 'completed']) {
      expect(decideScheduledOrder({ ...base, bookingStatus }), bookingStatus).toBe('cancel');
    }
    expect(decideScheduledOrder({ ...base, bookingDeleted: true })).toBe('cancel');
    expect(decideScheduledOrder({ ...base, bookingDate: YESTERDAY })).toBe('cancel');
  });

  it('waits while the booking is still being approved', () => {
    expect(decideScheduledOrder({ ...base, bookingStatus: 'pending_approval', now: { date: TODAY, time: '18:55:00' } })).toBe('keep');
  });
});

describe('scheduled order transitions', () => {
  it('staff may start it early or cancel it; nothing goes back to scheduled', () => {
    expect(canTransitionFnbOrder('scheduled', 'new')).toBe(true);
    expect(canTransitionFnbOrder('scheduled', 'preparing')).toBe(true);
    expect(canTransitionFnbOrder('scheduled', 'cancelled')).toBe(true);
    expect(canTransitionFnbOrder('scheduled', 'served')).toBe(false);
    for (const from of ['new', 'preparing', 'served', 'cancelled'] as const) expect(canTransitionFnbOrder(from, 'scheduled')).toBe(false);
  });
});

describe('order right after booking (shop switch, default off)', () => {
  const booked = { status: 'confirmed', booking_date: TOMORROW, service_id: TABLE_SERVICE };

  it('is off by default and for a row without the column', () => {
    expect(FNB_OPTIONS_OFF.orderAtBooking).toBe(false);
    expect(toFnbOptions({ fnb_preorder_enabled: true }).orderAtBooking).toBe(false);
    expect(shouldOrderAtBooking(booked, 1, TODAY, true, opts({ preorderEnabled: true }))).toBe(false);
  });

  it('needs a kind of pre-order to be in effect', () => {
    expect(effectiveFnbOptions(opts({ orderAtBooking: true }), true).orderAtBooking).toBe(false);
    expect(effectiveFnbOptions(opts({ orderAtBooking: true, preorderEnabled: true }), true).orderAtBooking).toBe(true);
    expect(effectiveFnbOptions(opts({ orderAtBooking: true, pickupEnabled: true }), true).orderAtBooking).toBe(false);
    expect(effectiveFnbOptions(opts({ orderAtBooking: true, pickupEnabled: true, pickupServiceId: PICKUP_SERVICE }), true).orderAtBooking).toBe(true);
    expect(effectiveFnbOptions(opts({ orderAtBooking: true, preorderEnabled: true }), false).orderAtBooking).toBe(false);
  });

  it('opens the menu for one confirmed or pending booking, today or later', () => {
    const on = opts({ orderAtBooking: true, preorderEnabled: true });
    expect(shouldOrderAtBooking(booked, 1, TODAY, true, on)).toBe(true);
    expect(shouldOrderAtBooking({ ...booked, status: 'pending', booking_date: TODAY }, 1, TODAY, true, on)).toBe(true);
  });

  it('stays closed for a booking that cannot pre-order yet, a multi-pick order, or F&B off', () => {
    const on = opts({ orderAtBooking: true, preorderEnabled: true });
    expect(shouldOrderAtBooking({ ...booked, status: 'pending_approval' }, 1, TODAY, true, on)).toBe(false);
    expect(shouldOrderAtBooking({ ...booked, status: '' }, 1, TODAY, true, on)).toBe(false);
    expect(shouldOrderAtBooking(booked, 2, TODAY, true, on)).toBe(false);
    expect(shouldOrderAtBooking(booked, 1, TODAY, false, on)).toBe(false);
    expect(shouldOrderAtBooking(booked, 1, '', true, on)).toBe(false);
  });

  it('follows the pickup switch for a pickup booking', () => {
    const pickupOnly = opts({ orderAtBooking: true, pickupEnabled: true, pickupServiceId: PICKUP_SERVICE });
    expect(shouldOrderAtBooking({ ...booked, service_id: PICKUP_SERVICE }, 1, TODAY, true, pickupOnly)).toBe(true);
    expect(shouldOrderAtBooking(booked, 1, TODAY, true, pickupOnly)).toBe(false);
  });
});

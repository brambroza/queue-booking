import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { createAdminClient } from '@/lib/supabase/admin';
import { FNB_OPTIONS_OFF, type FnbOptions } from './options';
import { placeFnbOrder } from './orders';
import { buildBill } from './bill';
import { sweepScheduledFnbOrders } from './release';
import { approveFnbPayment, markFnbPaidAtCounter, openFnbPayment, rejectFnbPayment, sameOrderSet, sumOrders } from './payments-server';
import { excludeFromQuota } from '@/lib/subscription/usage';

const notify = vi.fn(async () => undefined);
vi.mock('@/lib/notifications/createNotification', () => ({ safeCreateNotification: (...a: unknown[]) => notify(...(a as [])) }));
vi.mock('@/lib/line/client', () => ({ pushMessage: vi.fn(async () => undefined) }));

type Admin = ReturnType<typeof createAdminClient>;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2026-11-30';
const TOMORROW = '2026-12-01';
const opts = (o: Partial<FnbOptions>): FnbOptions => ({ ...FNB_OPTIONS_OFF, ...o });

type Call = { table: string; op: 'select' | 'insert' | 'update'; values?: unknown; filters: Array<[string, ...unknown[]]> };

/**
 * Chainable stub. `rows[table]` answers selects (a function gets the call so a
 * test can answer by filter); every insert / update is recorded in `calls`.
 * An update answers with the rows of `updated[table]` (default: one row).
 */
function stubAdmin(rows: Record<string, unknown | ((call: Call) => unknown)>, updated: Record<string, unknown[]> = {}) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, op: 'select', filters: [] };
    calls.push(call);
    const answer = () => {
      if (call.op === 'update') return { data: updated[table] ?? [{ id: uuid(1) }], error: null };
      if (call.op === 'insert') return { data: { id: uuid(900), ...(call.values as object) }, error: null };
      const preset = rows[table];
      return { data: typeof preset === 'function' ? (preset as (c: Call) => unknown)(call) : (preset ?? null), error: null };
    };
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'is', 'or', 'neq', 'not', 'order', 'limit', 'gte', 'lte']) {
      chain[m] = (...args: unknown[]) => {
        if (m !== 'select') call.filters.push([m, ...args]);
        return chain;
      };
    }
    chain.insert = (values: unknown) => {
      call.op = 'insert';
      call.values = values;
      return chain;
    };
    chain.update = (values: unknown) => {
      call.op = 'update';
      call.values = values;
      return chain;
    };
    const one = async () => {
      const a = answer();
      return { ...a, data: Array.isArray(a.data) ? (a.data[0] ?? null) : a.data };
    };
    chain.maybeSingle = one;
    chain.single = one;
    chain.then = (resolve: (v: unknown) => unknown) => resolve(answer());
    return chain;
  };
  return { admin: { from } as unknown as Admin, calls };
}

beforeEach(() => notify.mockClear());

describe('placeFnbOrder: pre-order', () => {
  const menu = [{ id: uuid(20), item_name: 'ข้าวผัดปู', price: 180, branch_id: null, is_available: true }];
  const booking = { id: uuid(1), queue_number: 'A012', booking_date: TOMORROW, start_time: '19:00:00', status: 'confirmed', branch_id: uuid(5), resource_id: null, resource_name: null, service_id: uuid(30) };
  const args = (options?: FnbOptions) => ({ shopId: uuid(10), companyId: uuid(11), externalLineUserId: 'U' + 'a'.repeat(32), todayIso: TODAY, input: { booking_id: uuid(1), items: [{ menu_item_id: uuid(20), quantity: 2 }] }, options });

  it('is refused while the switch is off', async () => {
    const { admin } = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking, fnb_menu_items: menu });
    expect(await placeFnbOrder(admin, args())).toEqual({ ok: false, reason: 'booking_not_orderable' });
    expect(await placeFnbOrder(admin, args(FNB_OPTIONS_OFF))).toEqual({ ok: false, reason: 'booking_not_orderable' });
  });

  it('is stored as scheduled, with the same columns as a standard order', async () => {
    const { admin, calls } = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking, fnb_menu_items: menu });
    expect(await placeFnbOrder(admin, args(opts({ preorderEnabled: true })))).toEqual({ ok: true, orderId: uuid(900), total: 360, scheduled: true });
    const row = calls.find((c) => c.table === 'fnb_orders' && c.op === 'insert')?.values as Record<string, unknown>;
    expect(row.status).toBe('scheduled');
    expect(Object.keys(row).sort()).toEqual(['booking_id', 'branch_id', 'company_id', 'line_user_id', 'note', 'resource_id', 'shop_id', 'status', 'total_amount']);
  });

  it('an on-site order stays "new" even when pre-order is on', async () => {
    const { admin, calls } = stubAdmin({ line_users: { id: uuid(2) }, bookings: { ...booking, booking_date: TODAY, status: 'checked_in' }, fnb_menu_items: menu });
    expect(await placeFnbOrder(admin, args(opts({ preorderEnabled: true })))).toEqual({ ok: true, orderId: uuid(900), total: 360 });
    expect((calls.find((c) => c.table === 'fnb_orders' && c.op === 'insert')?.values as { status: string }).status).toBe('new');
  });

  it('a pickup booking needs the pickup switch, not the table one', async () => {
    const { admin } = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking, fnb_menu_items: menu });
    const pickup = opts({ pickupEnabled: true, pickupServiceId: uuid(30) });
    expect((await placeFnbOrder(admin, args(pickup))).ok).toBe(true);
    expect(await placeFnbOrder(admin, args(opts({ pickupEnabled: true, pickupServiceId: uuid(31) })))).toEqual({ ok: false, reason: 'booking_not_orderable' });
  });
});

describe('buildBill with paid food', () => {
  const items = [{ item_name: 'ข้าวผัดปู', unit_price: 180, quantity: 2 }, { item_name: 'ชาไทยเย็น', unit_price: 65, quantity: 1 }];

  it('takes paid food off what is due, never below zero', () => {
    const bill = buildBill({ bookingAmount: 0, bookingPaid: true, items, fnbPaid: 360 });
    expect(bill).toMatchObject({ fnb_total: 425, fnb_paid: 360, fnb_due: 65, due_total: 65 });
    expect(buildBill({ bookingAmount: 0, bookingPaid: true, items, fnbPaid: 9999 })).toMatchObject({ fnb_paid: 425, fnb_due: 0, due_total: 0 });
  });

  it('is the standard bill when nothing was paid', () => {
    expect(buildBill({ bookingAmount: 300, bookingPaid: false, items })).toMatchObject({ fnb_paid: 0, fnb_due: 425, due_total: 725 });
  });
});

describe('sweepScheduledFnbOrders', () => {
  const order = (over: Record<string, unknown>, bookingOver: Record<string, unknown> = {}) => ({
    id: uuid(50),
    company_id: uuid(11),
    branch_id: null,
    booking_id: uuid(1),
    total_amount: 360,
    paid_at: null,
    bookings: { queue_number: 'A012', resource_name: null, booking_date: TODAY, start_time: '19:00:00', status: 'confirmed', is_deleted: false, ...bookingOver },
    ...over,
  });
  // 18:45 Bangkok on 2026-11-30.
  const now = new Date('2026-11-30T11:45:00Z');
  const shopRow = { fnb_preorder_enabled: true, fnb_preorder_lead_minutes: 20 };

  it('does nothing, and writes nothing, for a shop with no pre-orders', async () => {
    const { admin, calls } = stubAdmin({ fnb_orders: [] });
    expect(await sweepScheduledFnbOrders(admin, { shopId: uuid(10), now })).toEqual({ released: 0, cancelled: 0 });
    expect(calls.filter((c) => c.op !== 'select')).toHaveLength(0);
    expect(calls).toHaveLength(1);
  });

  it('releases a paid order inside the lead time and rings the kitchen', async () => {
    const { admin, calls } = stubAdmin({ fnb_orders: [order({ paid_at: '2026-11-30T05:00:00Z' })], shops: shopRow });
    expect(await sweepScheduledFnbOrders(admin, { shopId: uuid(10), now })).toEqual({ released: 1, cancelled: 0 });
    const update = calls.find((c) => c.table === 'fnb_orders' && c.op === 'update');
    expect(update?.values).toEqual({ status: 'new' });
    // Conditional on still being scheduled, so two sweeps cannot both release it.
    expect(update?.filters).toContainEqual(['eq', 'status', 'scheduled']);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('leaves an unpaid order alone until the customer arrives', async () => {
    const waiting = stubAdmin({ fnb_orders: [order({})], shops: shopRow });
    expect(await sweepScheduledFnbOrders(waiting.admin, { shopId: uuid(10), now })).toEqual({ released: 0, cancelled: 0 });
    expect(waiting.calls.some((c) => c.op === 'update')).toBe(false);

    const arrived = stubAdmin({ fnb_orders: [order({}, { status: 'checked_in' })], shops: shopRow });
    expect(await sweepScheduledFnbOrders(arrived.admin, { shopId: uuid(10), now })).toEqual({ released: 1, cancelled: 0 });
  });

  it('cancels with a refund warning when a paid order lost its booking', async () => {
    const { admin, calls } = stubAdmin({ fnb_orders: [order({ paid_at: '2026-11-30T05:00:00Z' }, { status: 'cancelled' })], shops: shopRow });
    expect(await sweepScheduledFnbOrders(admin, { shopId: uuid(10), now })).toEqual({ released: 0, cancelled: 1 });
    expect(calls.find((c) => c.op === 'update')?.values).toEqual({ status: 'cancelled' });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('does not count an order another sweep already moved', async () => {
    const { admin } = stubAdmin({ fnb_orders: [order({ paid_at: '2026-11-30T05:00:00Z' })], shops: shopRow }, { fnb_orders: [] });
    expect(await sweepScheduledFnbOrders(admin, { shopId: uuid(10), now })).toEqual({ released: 0, cancelled: 0 });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('food payments', () => {
  const unpaid = [{ id: uuid(50), total_amount: 360, paid_at: null }, { id: uuid(51), total_amount: 65, paid_at: null }];
  const base = { shopId: uuid(10), companyId: uuid(11), bookingId: uuid(1), branchId: null, lineUserPk: uuid(2) };
  const payment = (over: Record<string, unknown> = {}) => ({ id: uuid(70), company_id: uuid(11), shop_id: uuid(10), branch_id: null, booking_id: uuid(1), line_user_id: uuid(2), amount: 425, order_ids: [uuid(50), uuid(51)], method: 'promptpay', status: 'pending_payment', reject_reason: null, paid_at: null, created_at: '', updated_at: '', ...over });

  it('helpers', () => {
    expect(sumOrders([{ id: 'a', total_amount: 60.5 }, { id: 'b', total_amount: 120 }])).toBe(180.5);
    expect(sameOrderSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameOrderSet(['a'], ['a', 'b'])).toBe(false);
  });

  it('opens one payment for everything unpaid, priced from the stored orders', async () => {
    const { admin, calls } = stubAdmin({ fnb_orders: unpaid, fnb_payments: [] });
    const r = await openFnbPayment(admin, base);
    expect(r.ok).toBe(true);
    const insert = calls.find((c) => c.table === 'fnb_payments' && c.op === 'insert')?.values as Record<string, unknown>;
    expect(insert).toMatchObject({ amount: 425, order_ids: [uuid(50), uuid(51)], method: 'promptpay', status: 'pending_payment' });
  });

  it('skips paid orders and refuses when nothing is due', async () => {
    const some = stubAdmin({ fnb_orders: [{ ...unpaid[0], paid_at: '2026-11-30T05:00:00Z' }, unpaid[1]], fnb_payments: [] });
    await openFnbPayment(some.admin, base);
    expect(some.calls.find((c) => c.table === 'fnb_payments' && c.op === 'insert')?.values).toMatchObject({ amount: 65, order_ids: [uuid(51)] });

    const none = stubAdmin({ fnb_orders: unpaid.map((o) => ({ ...o, paid_at: '2026-11-30T05:00:00Z' })), fnb_payments: [] });
    expect(await openFnbPayment(none.admin, base)).toEqual({ ok: false, reason: 'nothing_due' });
  });

  it('reuses the open payment, follows the bill, and freezes while a slip is waiting', async () => {
    const same = stubAdmin({ fnb_orders: unpaid, fnb_payments: [payment()] });
    expect(await openFnbPayment(same.admin, base)).toMatchObject({ ok: true, payment: { id: uuid(70) } });
    expect(same.calls.some((c) => c.op !== 'select')).toBe(false);

    const grown = stubAdmin({ fnb_orders: unpaid, fnb_payments: [payment({ amount: 360, order_ids: [uuid(50)] })] }, { fnb_payments: [payment()] });
    await openFnbPayment(grown.admin, base);
    expect(grown.calls.find((c) => c.table === 'fnb_payments' && c.op === 'update')?.values).toMatchObject({ amount: 425, order_ids: [uuid(50), uuid(51)] });

    const waiting = stubAdmin({ fnb_orders: unpaid, fnb_payments: [payment({ status: 'awaiting_verification', amount: 360, order_ids: [uuid(50)] })] });
    expect(await openFnbPayment(waiting.admin, base)).toMatchObject({ ok: true, payment: { amount: 360, status: 'awaiting_verification' } });
    expect(waiting.calls.some((c) => c.op !== 'select')).toBe(false);
  });

  it('approve marks only the payment\'s unpaid orders as paid', async () => {
    const { admin, calls } = stubAdmin({ fnb_payments: payment({ status: 'awaiting_verification' }), fnb_orders: [] }, { fnb_payments: [payment({ status: 'paid' })] });
    const r = await approveFnbPayment(admin, { shopId: uuid(10), paymentId: uuid(70), userId: uuid(99) });
    expect(r.ok).toBe(true);
    const paid = calls.find((c) => c.table === 'fnb_orders' && c.op === 'update');
    expect(paid?.values).toMatchObject({ payment_id: uuid(70) });
    expect(paid?.filters).toContainEqual(['in', 'id', [uuid(50), uuid(51)]]);
    expect(paid?.filters).toContainEqual(['is', 'paid_at', null]);
  });

  it('approve and reject refuse a payment that is already settled', async () => {
    const paid = stubAdmin({ fnb_payments: payment({ status: 'paid' }) });
    expect(await approveFnbPayment(paid.admin, { shopId: uuid(10), paymentId: uuid(70), userId: uuid(99) })).toEqual({ ok: false, reason: 'wrong_status' });
    const pending = stubAdmin({ fnb_payments: payment() });
    expect(await rejectFnbPayment(pending.admin, { shopId: uuid(10), paymentId: uuid(70), userId: uuid(99), reason: 'ยอดไม่ตรง' })).toEqual({ ok: false, reason: 'wrong_status' });
    const missing = stubAdmin({ fnb_payments: null });
    expect(await approveFnbPayment(missing.admin, { shopId: uuid(10), paymentId: uuid(70), userId: uuid(99) })).toEqual({ ok: false, reason: 'not_found' });
  });

  it('cash at the counter is refused while a slip is waiting (no double payment)', async () => {
    const { admin, calls } = stubAdmin({ bookings: { id: uuid(1), company_id: uuid(11), branch_id: null, line_user_id: uuid(2) }, fnb_orders: unpaid, fnb_payments: [payment({ status: 'awaiting_verification' })] });
    expect(await markFnbPaidAtCounter(admin, { shopId: uuid(10), bookingId: uuid(1), userId: uuid(99) })).toEqual({ ok: false, reason: 'awaiting_verification' });
    expect(calls.some((c) => c.op !== 'select')).toBe(false);
  });

  it('cash at the counter records a paid counter payment for everything unpaid', async () => {
    const { admin, calls } = stubAdmin({ bookings: { id: uuid(1), company_id: uuid(11), branch_id: null, line_user_id: uuid(2) }, fnb_orders: unpaid, fnb_payments: [] });
    const r = await markFnbPaidAtCounter(admin, { shopId: uuid(10), bookingId: uuid(1), userId: uuid(99) });
    expect(r).toMatchObject({ ok: true, amount: 425 });
    expect(calls.find((c) => c.table === 'fnb_payments' && c.op === 'insert')?.values).toMatchObject({ method: 'counter', status: 'paid', amount: 425 });
  });
});

describe('excludeFromQuota', () => {
  it('leaves the count query untouched by default', () => {
    const query = { or: vi.fn() };
    expect(excludeFromQuota(query as never, null)).toBe(query);
    expect(query.or).not.toHaveBeenCalled();
  });

  it('drops only bookings of the excluded service, keeping ones with no service', () => {
    const narrowed = { tag: 'narrowed' };
    const query = { or: vi.fn(() => narrowed) };
    expect(excludeFromQuota(query as never, uuid(30))).toBe(narrowed);
    expect(query.or).toHaveBeenCalledWith(`service_id.is.null,service_id.neq.${uuid(30)}`);
  });
});

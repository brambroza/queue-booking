import { describe, expect, it, vi } from 'vitest';
import type { createAdminClient } from '@/lib/supabase/admin';
import { canOrderFoodFor, resolveOrderEntry } from './order-entry';
import { placeFnbOrder } from './orders';
import { buildBill } from './bill';
import { FNB_ORDERABLE_BOOKING_STATUSES, FNB_ORDER_STATUSES, canTransitionFnbOrder, type FnbOrderStatus } from './schemas';

vi.mock('@/lib/notifications/createNotification', () => ({ safeCreateNotification: vi.fn(async () => undefined) }));

/**
 * Regression lock for the STANDARD F&B flow (order from the table after
 * check-in, pay at the counter). Written before pre-order / pickup / in-LIFF
 * payment were added (2026-11-30): with every new switch off, each of these
 * must keep passing unchanged. Do not edit an expectation here to make a new
 * feature pass — a shop that never turned the new switches on depends on them.
 */

type Admin = ReturnType<typeof createAdminClient>;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const TODAY = '2026-11-30';
const TOMORROW = '2026-12-01';
const YESTERDAY = '2026-11-29';

const ALL_BOOKING_STATUSES = ['pending', 'pending_approval', 'confirmed', 'checked_in', 'waiting', 'called', 'serving', 'seating', 'in_service', 'completed', 'cancelled', 'no_show'];
const ON_SITE = ['checked_in', 'waiting', 'called', 'serving', 'seating', 'in_service'];

/** Chainable stub: each table resolves to preset rows; inserts are recorded. */
function stubAdmin(tables: Record<string, unknown>, inserted: Record<string, unknown[]> = {}) {
  const from = (table: string) => {
    const result = { data: tables[table] ?? null, error: null as { message: string } | null };
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'update', 'is', 'or', 'neq', 'order', 'limit']) chain[m] = () => chain;
    chain.maybeSingle = async () => result;
    chain.single = async () => ({ data: { id: uuid(900) }, error: null });
    chain.insert = (rows: unknown) => {
      (inserted[table] ??= []).push(rows);
      return chain;
    };
    chain.then = (resolve: (v: unknown) => unknown) => resolve(result);
    return chain;
  };
  return { from } as unknown as Admin;
}

const menu = [{ id: uuid(20), item_name: 'ข้าวผัดปู', price: 180, branch_id: null, is_available: true }];
const booking = (status: string, booking_date = TODAY) => ({ id: uuid(1), queue_number: 'A001', booking_date, status, branch_id: uuid(5), resource_id: uuid(6), resource_name: 'โต๊ะ B3' });
const orderArgs = { shopId: uuid(10), companyId: uuid(11), externalLineUserId: 'U' + 'a'.repeat(32), todayIso: TODAY, input: { booking_id: uuid(1), items: [{ menu_item_id: uuid(20), quantity: 2 }] } };

describe('standard F&B: who may order', () => {
  it('on-site statuses are exactly the six the standard flow shipped with', () => {
    expect([...FNB_ORDERABLE_BOOKING_STATUSES]).toEqual(ON_SITE);
  });

  it('LIFF shows the order button only today and only on site', () => {
    for (const status of ALL_BOOKING_STATUSES) {
      const expected = ON_SITE.includes(status);
      expect(canOrderFoodFor({ id: 'a', status, booking_date: TODAY }, TODAY, true), `today/${status}`).toBe(expected);
      expect(canOrderFoodFor({ id: 'a', status, booking_date: TOMORROW }, TODAY, true), `tomorrow/${status}`).toBe(false);
      expect(canOrderFoodFor({ id: 'a', status, booking_date: YESTERDAY }, TODAY, true), `yesterday/${status}`).toBe(false);
      expect(canOrderFoodFor({ id: 'a', status, booking_date: TODAY }, TODAY, false), `fnb off/${status}`).toBe(false);
    }
  });

  it('rich menu entry: a confirmed (not yet arrived) queue cannot order', () => {
    expect(resolveOrderEntry([{ id: 'a', status: 'confirmed', booking_date: TODAY }], TODAY, true)).toEqual({ kind: 'none' });
    expect(resolveOrderEntry([{ id: 'a', status: 'confirmed', booking_date: TOMORROW }], TODAY, true)).toEqual({ kind: 'none' });
    expect(resolveOrderEntry([{ id: 'a', status: 'checked_in', booking_date: TODAY }], TODAY, true)).toEqual({ kind: 'open', bookingId: 'a' });
  });

  it('the server refuses every booking that is not on site today', async () => {
    for (const status of ALL_BOOKING_STATUSES.filter((s) => !ON_SITE.includes(s))) {
      const admin = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking(status), fnb_menu_items: menu });
      expect(await placeFnbOrder(admin, orderArgs), status).toEqual({ ok: false, reason: 'booking_not_orderable' });
    }
    for (const status of ON_SITE) {
      const admin = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking(status, TOMORROW), fnb_menu_items: menu });
      expect(await placeFnbOrder(admin, orderArgs), `tomorrow/${status}`).toEqual({ ok: false, reason: 'booking_not_orderable' });
    }
  });
});

describe('standard F&B: what an order looks like', () => {
  it('goes to the kitchen straight away as "new", with only the original columns', async () => {
    const inserted: Record<string, unknown[]> = {};
    const admin = stubAdmin({ line_users: { id: uuid(2) }, bookings: booking('checked_in'), fnb_menu_items: menu }, inserted);
    expect(await placeFnbOrder(admin, orderArgs)).toEqual({ ok: true, orderId: uuid(900), total: 360 });

    const row = inserted.fnb_orders?.[0] as Record<string, unknown>;
    expect(row.status).toBe('new');
    // A column from a later migration in this insert would break a database
    // where that migration has not run yet.
    expect(Object.keys(row).sort()).toEqual(['booking_id', 'branch_id', 'company_id', 'line_user_id', 'note', 'resource_id', 'shop_id', 'status', 'total_amount']);

    const lines = inserted.fnb_order_items?.[0] as Array<Record<string, unknown>>;
    expect(lines).toHaveLength(1);
    expect(Object.keys(lines[0]).sort()).toEqual(['company_id', 'item_name', 'menu_item_id', 'note', 'order_id', 'quantity', 'shop_id', 'unit_price']);
  });

  it('keeps the four original statuses and their staff transitions', () => {
    for (const s of ['new', 'preparing', 'served', 'cancelled']) expect(FNB_ORDER_STATUSES).toContain(s);
    const allowed: Array<[FnbOrderStatus, FnbOrderStatus]> = [
      ['new', 'preparing'],
      ['new', 'served'],
      ['new', 'cancelled'],
      ['preparing', 'served'],
      ['preparing', 'cancelled'],
    ];
    const standard: FnbOrderStatus[] = ['new', 'preparing', 'served', 'cancelled'];
    for (const from of standard) {
      for (const to of standard) {
        const expected = allowed.some(([f, t]) => f === from && t === to);
        expect(canTransitionFnbOrder(from, to), `${from}→${to}`).toBe(expected);
      }
    }
  });
});

describe('standard F&B: the bill', () => {
  const items = [
    { item_name: 'ข้าวผัดปู', unit_price: 180, quantity: 2 },
    { item_name: 'ชาไทยเย็น', unit_price: 65, quantity: 1 },
  ];

  it('is unpaid booking fee plus all food when nothing was paid in LIFF', () => {
    const bill = buildBill({ bookingAmount: 300, bookingPaid: false, items });
    expect(bill.fnb_total).toBe(425);
    expect(bill.due_total).toBe(725);
    expect(bill.booking_paid).toBe(false);
  });

  it('drops only the booking fee once that was paid online', () => {
    const bill = buildBill({ bookingAmount: 300, bookingPaid: true, items });
    expect(bill.due_total).toBe(425);
    expect(bill.fnb_lines).toEqual([
      { item_name: 'ข้าวผัดปู', quantity: 2, amount: 360 },
      { item_name: 'ชาไทยเย็น', quantity: 1, amount: 65 },
    ]);
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { createAdminClient } from '@/lib/supabase/admin';
import {
  BESTSELLER_DAYS_RANGE,
  BESTSELLER_MIN_QUANTITY,
  BESTSELLER_TOP,
  BESTSELLER_TOP_RANGE,
  BESTSELLER_WINDOW_DAYS,
  bestsellerRuleTh,
  clampBestsellerDays,
  clampBestsellerTop,
  pickBestsellers,
} from './bestsellers';
import { getAutoBestsellerIds, loadItemSales } from './bestsellers-server';
import { FNB_OPTIONS_OFF, effectiveFnbOptions, hasFnbExtras, toFnbOptions } from './options';

type Admin = ReturnType<typeof createAdminClient>;
const sale = (menu_item_id: string, quantity: number) => ({ menu_item_id, quantity });
const MENU = ['a', 'b', 'c', 'd', 'e'];

describe('pickBestsellers', () => {
  it('takes the three most ordered dishes, best first', () => {
    const sales = [sale('a', 12), sale('b', 40), sale('c', 7), sale('d', 25), sale('e', 6)];
    expect(pickBestsellers(sales, MENU)).toEqual(['b', 'd', 'a']);
    expect(BESTSELLER_TOP).toBe(3);
  });

  it('needs a real amount of sales: a new shop gets no badge from its first orders', () => {
    expect(pickBestsellers([sale('a', 1), sale('b', 2), sale('c', BESTSELLER_MIN_QUANTITY - 1)], MENU)).toEqual([]);
    expect(pickBestsellers([sale('a', BESTSELLER_MIN_QUANTITY), sale('b', 2)], MENU)).toEqual(['a']);
    expect(pickBestsellers([], MENU)).toEqual([]);
  });

  it('a dish that is off the menu does not take a place', () => {
    const sales = [sale('gone', 99), sale('a', 30), sale('b', 20), sale('c', 10), sale('d', 9)];
    expect(pickBestsellers(sales, MENU)).toEqual(['a', 'b', 'c']);
  });

  it('breaks a tie the same way every time', () => {
    const sales = [sale('d', 10), sale('b', 10), sale('c', 10), sale('a', 10)];
    expect(pickBestsellers(sales, MENU)).toEqual(['a', 'b', 'c']);
    expect(pickBestsellers([...sales].reverse(), MENU)).toEqual(['a', 'b', 'c']);
  });

  it('uses the number of dishes the shop set', () => {
    const sales = [sale('a', 12), sale('b', 40), sale('c', 7), sale('d', 25), sale('e', 6)];
    expect(pickBestsellers(sales, MENU, { top: 1 })).toEqual(['b']);
    expect(pickBestsellers(sales, MENU, { top: 5 })).toEqual(['b', 'd', 'a', 'c', 'e']);
    // More than the menu has sold: every dish over the floor, no padding.
    expect(pickBestsellers([sale('a', 12), sale('b', 2)], MENU, { top: 10 })).toEqual(['a']);
  });

  it('keeps a shop setting inside the allowed range, and falls back to the default', () => {
    expect(clampBestsellerTop(undefined)).toBe(BESTSELLER_TOP);
    expect(clampBestsellerTop(null)).toBe(BESTSELLER_TOP);
    expect(clampBestsellerTop('abc')).toBe(BESTSELLER_TOP);
    expect(clampBestsellerTop(0)).toBe(BESTSELLER_TOP_RANGE.min);
    expect(clampBestsellerTop(99)).toBe(BESTSELLER_TOP_RANGE.max);
    expect(clampBestsellerTop('5')).toBe(5);
    expect(clampBestsellerDays(undefined)).toBe(BESTSELLER_WINDOW_DAYS);
    expect(clampBestsellerDays(1)).toBe(BESTSELLER_DAYS_RANGE.min);
    expect(clampBestsellerDays(365)).toBe(BESTSELLER_DAYS_RANGE.max);
    expect(clampBestsellerDays(14)).toBe(14);
  });

  it('states its own rule to the shop owner, with the shop settings', () => {
    const standard = bestsellerRuleTh();
    expect(standard).toContain(`${BESTSELLER_TOP} เมนู`);
    expect(standard).toContain(`${BESTSELLER_WINDOW_DAYS} วัน`);
    expect(standard).toContain(String(BESTSELLER_MIN_QUANTITY));
    expect(bestsellerRuleTh(5, 14)).toContain('5 เมนู');
    expect(bestsellerRuleTh(5, 14)).toContain('14 วัน');
  });
});

describe('loading sales', () => {
  const adminWith = (result: { data: unknown; error: { message: string } | null }) => {
    const rpc = vi.fn(async () => result);
    return { admin: { rpc } as unknown as Admin, rpc };
  };

  it('asks the database for one shop only, over the days the shop set', async () => {
    const { admin, rpc } = adminWith({ data: [{ menu_item_id: 'a', quantity: '12' }, { menu_item_id: null, quantity: 3 }], error: null });
    const now = new Date('2026-11-30T10:00:00Z');
    expect(await loadItemSales(admin, 'shop-1', 30, now)).toEqual([{ menu_item_id: 'a', quantity: 12 }]);
    expect(rpc).toHaveBeenLastCalledWith('fnb_item_sales', { p_shop_id: 'shop-1', p_since: '2026-10-31T10:00:00.000Z', p_limit: 50 });
    await loadItemSales(admin, 'shop-1', 7, now);
    expect(rpc).toHaveBeenLastCalledWith('fnb_item_sales', { p_shop_id: 'shop-1', p_since: '2026-11-23T10:00:00.000Z', p_limit: 50 });
  });

  it('gives badges from sales, and reads the database once for repeated menu loads', async () => {
    const { admin, rpc } = adminWith({ data: [{ menu_item_id: 'a', quantity: 30 }, { menu_item_id: 'b', quantity: 4 }], error: null });
    const rule = { top: 3, days: 30 };
    expect([...(await getAutoBestsellerIds(admin, 'shop-cache', MENU, rule))]).toEqual(['a']);
    expect([...(await getAutoBestsellerIds(admin, 'shop-cache', MENU, rule))]).toEqual(['a']);
    expect(rpc).toHaveBeenCalledTimes(1);
    // Hiding the dish frees its place at once, without waiting for the cache.
    expect((await getAutoBestsellerIds(admin, 'shop-cache', ['b', 'c'], rule)).size).toBe(0);
    // A different window is a different question: it is read (and cached) on its own.
    await getAutoBestsellerIds(admin, 'shop-cache', MENU, { top: 3, days: 7 });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('changing the number of dishes takes effect without a new read', async () => {
    const { admin, rpc } = adminWith({ data: [{ menu_item_id: 'a', quantity: 30 }, { menu_item_id: 'b', quantity: 20 }, { menu_item_id: 'c', quantity: 10 }], error: null });
    expect([...(await getAutoBestsellerIds(admin, 'shop-top', MENU, { top: 1, days: 30 }))]).toEqual(['a']);
    expect([...(await getAutoBestsellerIds(admin, 'shop-top', MENU, { top: 2, days: 30 }))]).toEqual(['a', 'b']);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('is "no automatic badges" when the function is missing, never an error', async () => {
    const { admin } = adminWith({ data: null, error: { message: 'function public.fnb_item_sales does not exist' } });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await getAutoBestsellerIds(admin, 'shop-unmigrated', MENU, { top: 3, days: 30 })).size).toBe(0);
    spy.mockRestore();
  });
});

describe('the automatic best-seller switch', () => {
  it('is off by default and only on while F&B is on', () => {
    expect(FNB_OPTIONS_OFF.autoBestseller).toBe(false);
    expect(toFnbOptions({}).autoBestseller).toBe(false);
    const stored = toFnbOptions({ fnb_auto_bestseller_enabled: true });
    expect(stored.autoBestseller).toBe(true);
    expect(effectiveFnbOptions(stored, true).autoBestseller).toBe(true);
    expect(effectiveFnbOptions(stored, false).autoBestseller).toBe(false);
    // A badge on the menu does not change who may order or how an order is handled.
    expect(hasFnbExtras(stored)).toBe(false);
  });

  it('carries the shop settings, defaulting to 3 dishes over 30 days', () => {
    expect(FNB_OPTIONS_OFF).toMatchObject({ bestsellerTop: 3, bestsellerDays: 30 });
    expect(toFnbOptions({})).toMatchObject({ bestsellerTop: 3, bestsellerDays: 30 });
    expect(toFnbOptions({ fnb_bestseller_top: 5, fnb_bestseller_days: 14 })).toMatchObject({ bestsellerTop: 5, bestsellerDays: 14 });
    // Out-of-range values in the database are pulled back in, never trusted.
    expect(toFnbOptions({ fnb_bestseller_top: 50, fnb_bestseller_days: 2 })).toMatchObject({ bestsellerTop: 10, bestsellerDays: 7 });
  });
});

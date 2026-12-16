import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** `booking_date` filters the count query was given. */
let filters: Record<string, string> = {};

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        gte: (_column: string, value: string) => {
          filters.from = value;
          return query;
        },
        lte: (_column: string, value: string) => {
          filters.to = value;
          return query;
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ count: table === 'bookings' ? 7 : 1, error: null }),
      };
      return query;
    },
  }),
}));

import { countShopUsage } from './usage';

// The calendar / payment-cycle rules themselves are tested in billing-cycle.test.ts.
describe('countShopUsage', () => {
  beforeEach(() => {
    filters = {};
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T05:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('counts the calendar month without a payment cycle', async () => {
    const usage = await countShopUsage('s', null);
    expect(usage).toMatchObject({ bookings: 7, branches: 1, quotaPeriod: { from: '2026-12-01', to: '2026-12-31' } });
    expect(filters).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('counts the payment cycle when the shop has one', async () => {
    const usage = await countShopUsage('s', 15);
    expect(usage.quotaPeriod).toEqual({ from: '2026-12-15', to: '2027-01-14' });
    expect(filters).toEqual({ from: '2026-12-15', to: '2027-01-14' });
  });
});

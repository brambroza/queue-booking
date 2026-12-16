import { beforeEach, describe, expect, it, vi } from 'vitest';

let subscription: Record<string, unknown> | null = null;
const STARTER = { code: 'starter', max_monthly_bookings: 50 };

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: table === 'shop_subscriptions' ? subscription : STARTER }),
      };
      return query;
    },
  }),
}));

import { assertQuotaForState, getSubscriptionState, SubscriptionInactiveError, SubscriptionQuotaError } from './enforcement';

const paid = { plan_code: 'professional', is_active: true, subscription_plans: { code: 'professional', max_monthly_bookings: 2000 } };

describe('quota round of a subscription', () => {
  beforeEach(() => {
    subscription = null;
  });

  it('follows the payment cycle of a paid plan', async () => {
    subscription = { ...paid, expires_at: '2999-01-14T16:59:59+00:00' };
    expect(await getSubscriptionState('s')).toMatchObject({ downgraded: false, quotaAnchorDay: 15, limits: { max_monthly_bookings: 2000 } });
  });

  it('keeps the cycle after the plan lapses, on free limits', async () => {
    subscription = { ...paid, expires_at: '2020-01-14T16:59:59+00:00' };
    expect(await getSubscriptionState('s')).toMatchObject({ downgraded: true, quotaAnchorDay: 15, limits: { max_monthly_bookings: 50 } });
  });

  it('uses calendar months without a subscription row or an expiry date', async () => {
    expect((await getSubscriptionState('s')).quotaAnchorDay).toBeNull();
    subscription = { ...paid, expires_at: null };
    expect((await getSubscriptionState('s')).quotaAnchorDay).toBeNull();
  });
});

describe('assertQuotaForState', () => {
  it('refuses at the limit, passes below it, and refuses a suspended shop first', async () => {
    subscription = { ...paid, expires_at: null };
    const state = await getSubscriptionState('s');
    expect(() => assertQuotaForState(state, 'bookings', 1999)).not.toThrow();
    expect(() => assertQuotaForState(state, 'bookings', 2000)).toThrow(SubscriptionQuotaError);
    expect(() => assertQuotaForState({ ...state, active: false }, 'bookings', 0)).toThrow(SubscriptionInactiveError);
    expect(() => assertQuotaForState({ ...state, limits: { ...state.limits, max_monthly_bookings: null } }, 'bookings', 1e6)).not.toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isPriceCardEnabled, isPriceCardSchemaReady, priceCardResourceName } from './price-card-server';

/** Minimal client: `from('shops').select().eq().maybeSingle()` resolves to `result`. */
function fakeClient(result: { data: unknown; error: { message: string } | null }): SupabaseClient {
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => result };
  return { from: () => chain } as unknown as SupabaseClient;
}

describe('isPriceCardEnabled', () => {
  it('is on by default and when the column is missing', async () => {
    expect(await isPriceCardEnabled(fakeClient({ data: { price_card_enabled: true }, error: null }), 's')).toBe(true);
    expect(await isPriceCardEnabled(fakeClient({ data: {}, error: null }), 's')).toBe(true);
    expect(await isPriceCardEnabled(fakeClient({ data: null, error: { message: 'column shops.price_card_enabled does not exist' } }), 's')).toBe(true);
  });

  it('is off only when the shop switched it off', async () => {
    expect(await isPriceCardEnabled(fakeClient({ data: { price_card_enabled: false }, error: null }), 's')).toBe(false);
  });

  it('reports whether the switch can be saved', async () => {
    expect(await isPriceCardSchemaReady(fakeClient({ data: {}, error: null }), 's')).toBe(true);
    expect(await isPriceCardSchemaReady(fakeClient({ data: null, error: { message: 'missing' } }), 's')).toBe(false);
  });
});

describe('priceCardResourceName', () => {
  it('names a court the way LIFF does', () => {
    expect(priceCardResourceName({ resource_name: 'A', resource_code: 'Court 1', resource_type: 'court' })).toBe('Court 1 - A');
    expect(priceCardResourceName({ resource_name: 'ห้อง 1', resource_code: '', resource_type: 'meeting_room' })).toBe('ห้อง 1');
    expect(priceCardResourceName({ resource_name: 'A', resource_code: 'A', resource_type: 'court' })).toBe('A');
    expect(priceCardResourceName({ resource_name: 'ครูเอ', resource_code: null, resource_type: 'trainer' })).toBe('ครูเอ');
  });
});

import type { SupabaseClient } from '@supabase/supabase-js';
import { getFnbAccess, type FnbAccess } from '@/lib/subscription/features';
import { FNB_OPTIONS_OFF, FNB_OPTION_COLUMNS, FNB_ORDER_AT_BOOKING_COLUMN, effectiveFnbOptions, toFnbOptions, type FnbOptionRow, type FnbOptions } from './options';

/**
 * Reads the stored switches defensively: the columns ship in migration
 * 202611300001 and this runs on the customer flow, so a failing read is "all
 * off" instead of an error. The newer column of 202612040001 is read apart,
 * so a database that only has the first migration keeps its switches.
 *
 * @param client - Client allowed to read this shop (session or service-role).
 * @param shopId - Shop to read.
 */
export async function readFnbOptions(client: SupabaseClient, shopId: string): Promise<FnbOptions> {
  const [base, atBooking] = await Promise.all([
    client.from('shops').select(FNB_OPTION_COLUMNS).eq('id', shopId).maybeSingle(),
    client.from('shops').select(FNB_ORDER_AT_BOOKING_COLUMN).eq('id', shopId).maybeSingle(),
  ]);
  if (base.error) return { ...FNB_OPTIONS_OFF };
  const extra = atBooking.error ? null : (atBooking.data as FnbOptionRow | null);
  return toFnbOptions(base.data ? { ...(base.data as FnbOptionRow), ...(extra ?? {}) } : null);
}

export type FnbAccessWithOptions = FnbAccess & {
  /** Switches in effect (all off while F&B is off). */
  options: FnbOptions;
  /** Switches as the owner left them, for the settings screen. */
  storedOptions: FnbOptions;
};

/**
 * F&B access plus the optional switches, for callers that act on pre-order,
 * pickup or in-LIFF payment. Callers that only need "is F&B on" keep using
 * `getFnbAccess`.
 *
 * @param client - Client allowed to read this shop.
 * @param shopId - Shop to check.
 */
export async function getFnbAccessWithOptions(client: SupabaseClient, shopId: string): Promise<FnbAccessWithOptions> {
  const [access, storedOptions] = await Promise.all([getFnbAccess(client, shopId), readFnbOptions(client, shopId)]);
  return { ...access, storedOptions, options: effectiveFnbOptions(storedOptions, access.enabled) };
}

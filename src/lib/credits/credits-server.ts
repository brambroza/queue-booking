import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_CANCEL_POLICY,
  cancelQueueValue,
  classifyCancelPayment,
  decideCancelOutcome,
  normalizeCutoffHours,
  type CancelDecision,
  type CancelPaymentKind,
  type CancelPolicy,
} from '@/lib/booking/cancel-policy';
import { safeRefundPackageForBooking } from '@/lib/packages/packages-server';

/**
 * Server side of the cancellation policy + customer credit (service-role
 * client). Balance writes go through the security-definer functions of
 * migration 202612090001. Every read here is defensive: before that migration
 * the policy reads as off, balances as 0 and grants are no-ops, so booking and
 * cancelling behave exactly as before.
 */

export const CREDIT_NOT_READY = 'ระบบเครดิตยังไม่พร้อม (รอเปิดใช้ฐานข้อมูล)';
export const CREDIT_INSUFFICIENT_CODE = 'credit_insufficient';
export const CREDIT_UNAVAILABLE_CODE = 'credit_unavailable';

const MISSING_SCHEMA = /does not exist|Could not find|schema cache/i;

/**
 * Shop cancellation policy (`shops.cancel_policy_enabled`, `cancel_cutoff_hours`,
 * `cancel_policy_enabled_at`).
 *
 * @param client - Supabase client allowed to read this shop.
 * @param shopId - Shop to read.
 * @returns The policy; switched off on any error / before the migration.
 */
export async function getCancelPolicy(client: SupabaseClient, shopId: string): Promise<CancelPolicy> {
  const { data, error } = await client
    .from('shops')
    .select('cancel_policy_enabled,cancel_cutoff_hours,cancel_policy_enabled_at')
    .eq('id', shopId)
    .maybeSingle();
  if (error || !data) return { ...DEFAULT_CANCEL_POLICY };
  const row = data as { cancel_policy_enabled?: boolean; cancel_cutoff_hours?: number | null; cancel_policy_enabled_at?: string | null };
  return {
    enabled: row.cancel_policy_enabled === true,
    cutoffHours: normalizeCutoffHours(row.cancel_cutoff_hours),
    enabledAt: row.cancel_policy_enabled_at ?? null,
  };
}

/**
 * Whether the credit schema (migration 202612090001) is in place.
 *
 * @returns false when `shops.cancel_policy_enabled` cannot be read.
 */
export async function isCreditSchemaReady(client: SupabaseClient, shopId: string): Promise<boolean> {
  const { error } = await client.from('shops').select('cancel_policy_enabled').eq('id', shopId).maybeSingle();
  return !error;
}

/**
 * A customer's credit balance at this shop, in baht.
 *
 * @returns 0 on any error / before the migration / unknown customer.
 */
export async function getCustomerCreditBalance(admin: SupabaseClient, shopId: string, customerId: string | null | undefined): Promise<number> {
  if (!customerId) return 0;
  const { data, error } = await admin
    .from('customers')
    .select('credit_balance')
    .eq('id', customerId)
    .eq('shop_id', shopId)
    .maybeSingle();
  if (error || !data) return 0;
  const balance = Number((data as { credit_balance?: number | string | null }).credit_balance ?? 0);
  return Number.isFinite(balance) && balance > 0 ? balance : 0;
}

export type CreditFailure = { ok: false; code: string; message: string; status: number };

/**
 * Pay just-created bookings with the customer's credit (atomic in the DB).
 *
 * @param opts.items - Credit per booking; zero amounts are skipped.
 * @returns New balance, or a failure (race: the credit was spent on another device first).
 */
export async function redeemCredit(
  admin: SupabaseClient,
  opts: { shopId: string; customerId: string; items: Array<{ bookingId: string; amount: number }>; actor?: string | null },
): Promise<{ ok: true; balance: number } | CreditFailure> {
  const items = opts.items.filter((i) => i.amount > 0);
  if (items.length === 0) return { ok: true, balance: await getCustomerCreditBalance(admin, opts.shopId, opts.customerId) };
  const { data, error } = await admin.rpc('redeem_customer_credit', {
    p_shop_id: opts.shopId,
    p_customer_id: opts.customerId,
    p_items: items.map((i) => ({ booking_id: i.bookingId, amount: i.amount })),
    p_actor: opts.actor ?? null,
  });
  if (error) {
    const insufficient = /credit_insufficient/.test(error.message);
    if (!insufficient) console.error('[credits] redeem failed:', error.message);
    return {
      ok: false,
      code: insufficient ? CREDIT_INSUFFICIENT_CODE : CREDIT_UNAVAILABLE_CODE,
      message: insufficient ? 'เครดิตไม่พอแล้ว กรุณาจองใหม่อีกครั้ง' : 'ใช้เครดิตไม่ได้ในขณะนี้ กรุณาจองใหม่โดยไม่ใช้เครดิต',
      status: 409,
    };
  }
  return { ok: true, balance: Number(data ?? 0) };
}

/**
 * Add credit for a cancelled booking. Once per cancel (the DB refuses a second
 * grant). Never throws.
 *
 * @returns New balance, or null when nothing was granted.
 */
export async function safeGrantCancelCredit(
  admin: SupabaseClient,
  opts: { shopId: string; bookingId: string; amount: number; note?: string; actor?: string | null },
): Promise<number | null> {
  if (!(opts.amount > 0)) return null;
  try {
    const { data, error } = await admin.rpc('grant_booking_cancel_credit', {
      p_shop_id: opts.shopId,
      p_booking_id: opts.bookingId,
      p_amount: opts.amount,
      p_note: opts.note ?? null,
      p_actor: opts.actor ?? null,
    });
    if (error) {
      if (!MISSING_SCHEMA.test(error.message)) console.error('[credits] grant failed:', error.message);
      return null;
    }
    return data === null || data === undefined ? null : Number(data);
  } catch (e) {
    console.error('[credits] grant error:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Give back the credit that paid a booking whose order never completed
 * (payment deadline passed). Never throws; no credit on the booking = no-op.
 *
 * @returns New balance, or null when nothing was returned.
 */
export async function safeReturnBookingCredit(
  admin: SupabaseClient,
  opts: { shopId: string; bookingId: string; note?: string },
): Promise<number | null> {
  try {
    const { data, error } = await admin
      .from('bookings')
      .select('credit_amount')
      .eq('id', opts.bookingId)
      .eq('shop_id', opts.shopId)
      .maybeSingle();
    if (error || !data) return null;
    const amount = Number((data as { credit_amount?: number | string | null }).credit_amount ?? 0);
    return await safeGrantCancelCredit(admin, { shopId: opts.shopId, bookingId: opts.bookingId, amount, note: opts.note });
  } catch (e) {
    console.error('[credits] return error:', e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Take back the credit a cancel gave, when the booking is restored.
 *
 * @returns `{ ok: true }` (also when nothing was granted) or a failure when the customer already spent it.
 */
export async function reverseCancelCredit(
  admin: SupabaseClient,
  opts: { shopId: string; bookingId: string; actor?: string | null },
): Promise<{ ok: true; reversed: boolean } | { ok: false; message: string }> {
  const { data, error } = await admin.rpc('reverse_booking_cancel_credit', {
    p_shop_id: opts.shopId,
    p_booking_id: opts.bookingId,
    p_actor: opts.actor ?? null,
  });
  if (error) {
    if (MISSING_SCHEMA.test(error.message)) return { ok: true, reversed: false };
    if (/credit_insufficient/.test(error.message)) {
      return { ok: false, message: 'ลูกค้าใช้เครดิตที่ได้คืนจากคิวนี้ไปแล้ว กู้คิวกลับไม่ได้ กรุณาสร้างคิวใหม่แทน' };
    }
    console.error('[credits] reverse failed:', error.message);
    return { ok: false, message: 'กู้คิวกลับไม่สำเร็จ (ปรับเครดิตไม่ได้) กรุณาลองใหม่' };
  }
  return { ok: true, reversed: data !== null && data !== undefined };
}

/**
 * Staff correction of a customer's balance (+/- baht).
 *
 * @returns New balance or a failure with a Thai message.
 */
export async function adjustCredit(
  admin: SupabaseClient,
  opts: { shopId: string; customerId: string; amount: number; note: string; actor: string },
): Promise<{ ok: true; balance: number } | CreditFailure> {
  const { data, error } = await admin.rpc('adjust_customer_credit', {
    p_shop_id: opts.shopId,
    p_customer_id: opts.customerId,
    p_amount: opts.amount,
    p_note: opts.note,
    p_actor: opts.actor,
  });
  if (error) {
    if (MISSING_SCHEMA.test(error.message)) return { ok: false, code: 'not_ready', message: CREDIT_NOT_READY, status: 503 };
    if (/credit_negative/.test(error.message)) return { ok: false, code: 'credit_negative', message: 'ลดเครดิตได้ไม่เกินยอดคงเหลือ', status: 400 };
    if (/credit_unavailable/.test(error.message)) return { ok: false, code: CREDIT_UNAVAILABLE_CODE, message: 'ไม่พบลูกค้า', status: 404 };
    console.error('[credits] adjust failed:', error.message);
    return { ok: false, code: 'error', message: 'ปรับเครดิตไม่สำเร็จ', status: 500 };
  }
  return { ok: true, balance: Number(data ?? 0) };
}

export type CancelPlan = {
  decision: CancelDecision;
  paymentKind: CancelPaymentKind;
  bookingDate: string;
  startTime: string;
  queueValue: number;
  packageMinutes: number;
};

type PlanRow = {
  id: string;
  booking_date: string;
  start_time: string;
  created_at: string | null;
  payment_status: string | null;
  payment_amount: number | null;
};

/** Read optional columns; a missing column (older database) resolves to null. */
async function readOptional<T>(admin: SupabaseClient, shopId: string, bookingId: string, columns: string): Promise<T | null> {
  const { data, error } = await admin.from('bookings').select(columns).eq('id', bookingId).eq('shop_id', shopId).maybeSingle();
  if (error) return null;
  return (data as T | null) ?? null;
}

/**
 * Work out what cancelling a booking gives back, before anything is written.
 *
 * Which queue carries the money of an order: the queue itself, the queue named
 * by `payment_hold_booking_id` (order still on hold), or — once the hold was
 * released on payment — the `payment_hold_released` log of this queue.
 *
 * @param opts.actor - Who cancels; a customer is bound by the deadline, staff choose.
 * @returns The plan, or null when the booking cannot be read (callers fall back to the old behaviour).
 */
export async function planBookingCancel(
  admin: SupabaseClient,
  opts: { shopId: string; bookingId: string; actor: 'customer' | 'staff'; staffRefund?: boolean; nowMs?: number; policy?: CancelPolicy },
): Promise<CancelPlan | null> {
  try {
    const { data, error } = await admin
      .from('bookings')
      .select('id,booking_date,start_time,created_at,payment_status,payment_amount')
      .eq('id', opts.bookingId)
      .eq('shop_id', opts.shopId)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as PlanRow;

    const [policy, hold, pkg, price, credit] = await Promise.all([
      opts.policy ? Promise.resolve(opts.policy) : getCancelPolicy(admin, opts.shopId),
      readOptional<{ payment_hold_booking_id: string | null }>(admin, opts.shopId, row.id, 'payment_hold_booking_id'),
      readOptional<{ package_id: string | null; package_minutes: number | null; package_refunded_at: string | null }>(admin, opts.shopId, row.id, 'package_id,package_minutes,package_refunded_at'),
      readOptional<{ price_amount: number | null }>(admin, opts.shopId, row.id, 'price_amount'),
      readOptional<{ credit_amount: number | null }>(admin, opts.shopId, row.id, 'credit_amount'),
    ]);

    const holdId = hold?.payment_hold_booking_id ?? null;
    let payer: { payment_status: string | null; payment_amount: number | null } = row;
    let orderQueueCount = 1;
    if (holdId && holdId !== row.id) {
      const { data: payerRow } = await admin
        .from('bookings')
        .select('payment_status,payment_amount')
        .eq('id', holdId)
        .eq('shop_id', opts.shopId)
        .maybeSingle();
      if (payerRow) payer = payerRow as typeof payer;
    }
    if (holdId) {
      const { count } = await admin
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('shop_id', opts.shopId)
        .eq('payment_hold_booking_id', holdId)
        .eq('is_deleted', false);
      orderQueueCount = Math.max(1, count ?? 1);
    }

    const creditUsed = Number(credit?.credit_amount ?? 0);
    let paymentKind = classifyCancelPayment({ ...(pkg ?? {}), credit_amount: creditUsed }, payer);
    // Hold released on payment: the link to the paying queue is gone, the log remains.
    if (paymentKind === 'unpaid' && !holdId && row.payment_status !== 'paid') {
      const { data: released } = await admin
        .from('booking_logs')
        .select('id')
        .eq('shop_id', opts.shopId)
        .eq('booking_id', row.id)
        .eq('action', 'payment_hold_released')
        .limit(1);
      if ((released ?? []).length > 0) paymentKind = 'paid';
    }

    const queueValue = cancelQueueValue({
      priceAmount: price?.price_amount ?? null,
      orderPaidAmount: payer.payment_amount,
      orderQueueCount,
      creditUsed,
    });
    const decision = decideCancelOutcome({
      policy,
      bookingDate: row.booking_date,
      startTime: row.start_time,
      bookingCreatedAt: row.created_at,
      nowMs: opts.nowMs ?? Date.now(),
      paymentKind,
      queueValue,
      creditUsed,
      actor: opts.actor,
      staffRefund: opts.staffRefund,
    });
    return {
      decision,
      paymentKind,
      bookingDate: row.booking_date,
      startTime: row.start_time,
      queueValue,
      packageMinutes: Number(pkg?.package_minutes ?? 0),
    };
  } catch (e) {
    console.error('[credits] cancel plan failed:', e instanceof Error ? e.message : e);
    return null;
  }
}

export type CancelSettlement = {
  outcome: CancelDecision['outcome'];
  /** Baht added to the customer's credit now (0 when pending / none). */
  creditGranted: number;
  /** Baht that will be added once the slip is approved. */
  creditPending: number;
  /** Package minutes returned. */
  minutesRefunded: number;
};

/**
 * Carry out the plan after the booking was set to `cancelled`. Never throws.
 *
 * @param opts.plan - From `planBookingCancel`; null = old behaviour (package minutes go back).
 */
export async function settleBookingCancel(
  admin: SupabaseClient,
  opts: { shopId: string; bookingId: string; plan: CancelPlan | null; note: string; actor?: string | null },
): Promise<CancelSettlement> {
  const settlement: CancelSettlement = { outcome: opts.plan?.decision.outcome ?? 'none', creditGranted: 0, creditPending: 0, minutesRefunded: 0 };
  try {
    if (!opts.plan) {
      const balance = await safeRefundPackageForBooking(admin, { shopId: opts.shopId, bookingId: opts.bookingId, note: opts.note, actor: opts.actor });
      if (balance !== null) settlement.outcome = 'package_refund';
      return settlement;
    }
    const { decision } = opts.plan;
    if (decision.outcome === 'package_refund') {
      const balance = await safeRefundPackageForBooking(admin, { shopId: opts.shopId, bookingId: opts.bookingId, note: opts.note, actor: opts.actor });
      if (balance !== null) settlement.minutesRefunded = opts.plan.packageMinutes;
    } else if (decision.outcome === 'credit') {
      const balance = await safeGrantCancelCredit(admin, { shopId: opts.shopId, bookingId: opts.bookingId, amount: decision.creditAmount, note: opts.note, actor: opts.actor });
      if (balance !== null) settlement.creditGranted = decision.creditAmount;
      else settlement.outcome = 'none';
      return settlement;
    } else if (decision.outcome === 'credit_pending') {
      settlement.creditPending = decision.creditAmount;
    }
    // Record the outcome (the grant function writes its own). Ignored before the migration.
    const patch: Record<string, unknown> = { cancel_outcome: decision.outcome };
    if (decision.outcome === 'credit_pending') patch.cancel_credit_amount = decision.creditAmount;
    const { error } = await admin.from('bookings').update(patch).eq('id', opts.bookingId).eq('shop_id', opts.shopId);
    if (error && decision.outcome === 'credit_pending') settlement.creditPending = 0;
  } catch (e) {
    console.error('[credits] cancel settle failed:', e instanceof Error ? e.message : e);
  }
  return settlement;
}

/**
 * A slip was approved (or a payment confirmed) for an order: grant the credit
 * of its queues cancelled in time while the money was still unconfirmed.
 * Never throws.
 *
 * @param payerBookingId - The queue that carries the order's payment.
 * @returns Ids of the queues that received credit.
 */
export async function grantPendingCancelCredits(
  admin: SupabaseClient,
  opts: { shopId: string; payerBookingId: string },
): Promise<string[]> {
  try {
    const { data, error } = await admin
      .from('bookings')
      .select('id,cancel_credit_amount')
      .eq('shop_id', opts.shopId)
      .eq('cancel_outcome', 'credit_pending')
      .or(`id.eq.${opts.payerBookingId},payment_hold_booking_id.eq.${opts.payerBookingId}`);
    if (error) return [];
    const granted: string[] = [];
    for (const row of (data ?? []) as Array<{ id: string; cancel_credit_amount: number | null }>) {
      const balance = await safeGrantCancelCredit(admin, {
        shopId: opts.shopId,
        bookingId: row.id,
        amount: Number(row.cancel_credit_amount ?? 0),
        note: 'cancelled in time, payment confirmed later',
      });
      if (balance !== null) granted.push(row.id);
    }
    return granted;
  } catch (e) {
    console.error('[credits] pending grant failed:', e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * Which cancellation line an order's cards should carry, for callers that only
 * have the booking rows (webhook echo reply, `/booking-notify`).
 *
 * @param opts.bookingIds - Queues of the order.
 * @param opts.moneyBilled - The order has an online invoice.
 * @returns The policy and `money` / `package`, or `kind: null` when the shop
 *   has no policy or the order has nothing to give back.
 */
export async function resolveCancelNoticeKind(
  admin: SupabaseClient,
  opts: { shopId: string; bookingIds: string[]; moneyBilled: boolean },
): Promise<{ policy: CancelPolicy; kind: 'money' | 'package' | null }> {
  const policy = await getCancelPolicy(admin, opts.shopId);
  if (!policy.enabled || opts.bookingIds.length === 0) return { policy, kind: null };
  const [pkg, credit] = await Promise.all([
    admin.from('bookings').select('package_id').eq('shop_id', opts.shopId).in('id', opts.bookingIds),
    admin.from('bookings').select('credit_amount').eq('shop_id', opts.shopId).in('id', opts.bookingIds),
  ]);
  const usesPackage = !pkg.error && ((pkg.data ?? []) as Array<{ package_id: string | null }>).some((r) => r.package_id);
  if (usesPackage) return { policy, kind: 'package' };
  const usesCredit = !credit.error && ((credit.data ?? []) as Array<{ credit_amount: number | null }>).some((r) => Number(r.credit_amount ?? 0) > 0);
  return { policy, kind: opts.moneyBilled || usesCredit ? 'money' : null };
}

import type { Lang } from '@/lib/i18n/types';
import { serverT } from '@/lib/i18n/server-text';
import { getLineUserLanguage } from '@/lib/line/line-user-language';
import type { createAdminClient } from '@/lib/supabase/admin';
import { pushMessage } from '@/lib/line/client';
import { signBookingToken, verifyBookingToken } from '@/lib/payments/tokens';
import { FNB_BILLABLE_ORDER_STATUSES, FNB_PAYMENT_OPEN_STATUSES, type FnbPaymentMethod, type FnbPaymentStatus } from '@/lib/fnb/schemas';
import { sweepScheduledFnbOrders } from '@/lib/fnb/release';

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * Paying the food bill in the system. Deliberately its own tables
 * (`fnb_payments`, `fnb_payment_slips`): the booking-fee flow — payment holds,
 * the expiry cron, the slip inbox — never reads or writes these rows, so a
 * shop's booking payments behave the same whether or not this is used.
 */

export const FNB_PAYMENT_COLUMNS = 'id,company_id,shop_id,branch_id,booking_id,line_user_id,amount,order_ids,method,status,reject_reason,paid_at,created_at,updated_at';

export type FnbPaymentRow = {
  id: string;
  company_id: string;
  shop_id: string;
  branch_id: string | null;
  booking_id: string;
  line_user_id: string | null;
  amount: number | string;
  order_ids: string[] | null;
  method: FnbPaymentMethod;
  status: FnbPaymentStatus;
  reject_reason: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

export type UnpaidOrder = { id: string; total_amount: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Sum of the given orders, to two decimals. */
export function sumOrders(orders: readonly UnpaidOrder[]): number {
  return round2(orders.reduce((sum, o) => sum + o.total_amount, 0));
}

/** True when two payments would cover the same orders (order does not matter). */
export function sameOrderSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

/** HMAC `t` of a food-payment QR (its own namespace, apart from booking and package ids). */
export function signFnbPaymentToken(paymentId: string): string {
  return signBookingToken(`fnbpay:${paymentId}`);
}

/** Verify the `t` of a food-payment QR. */
export function verifyFnbPaymentToken(paymentId: string, token: string | null | undefined): boolean {
  return verifyBookingToken(`fnbpay:${paymentId}`, token);
}

/**
 * Whether a food-payment QR link can be signed here. Production fails closed
 * without `PAYMENT_LINK_SECRET` (the QR would answer 404), so callers refuse
 * up front instead of showing the customer a broken image.
 */
export function isFnbPaymentLinkReady(): boolean {
  return process.env.NODE_ENV !== 'production' || Boolean(process.env.PAYMENT_LINK_SECRET);
}

/** PromptPay QR PNG of an open food payment (amount in the URL as a cache key only). */
export function fnbPaymentQrUrl(shopKey: string, paymentId: string, amountTHB: number): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '');
  const token = signFnbPaymentToken(paymentId);
  return `${base}/api/public/shop/${encodeURIComponent(shopKey)}/fnb/pay/qr?id=${paymentId}${token ? `&t=${token}` : ''}&a=${amountTHB.toFixed(2)}`;
}

/** What LIFF may know about a payment. */
export function toPublicFnbPayment(row: FnbPaymentRow, shopKey: string) {
  const amount = Number(row.amount);
  const open = (FNB_PAYMENT_OPEN_STATUSES as readonly string[]).includes(row.status);
  return {
    id: row.id,
    status: row.status,
    method: row.method,
    amount,
    reject_reason: row.reject_reason,
    qr_image_url: open && row.method === 'promptpay' ? fnbPaymentQrUrl(shopKey, row.id, amount) : null,
  };
}
export type PublicFnbPayment = ReturnType<typeof toPublicFnbPayment>;

/**
 * Orders of a booking that still have to be paid: not cancelled and no
 * `paid_at`. Null when the paid marker cannot be read (migration not run).
 *
 * @param admin - Service-role client.
 * @param args - Shop and booking.
 */
export async function loadUnpaidOrders(admin: AdminClient, args: { shopId: string; bookingId: string }): Promise<UnpaidOrder[] | null> {
  const { data, error } = await admin
    .from('fnb_orders')
    .select('id,total_amount,paid_at')
    .eq('shop_id', args.shopId)
    .eq('booking_id', args.bookingId)
    .eq('is_deleted', false)
    .in('status', [...FNB_BILLABLE_ORDER_STATUSES]);
  if (error) return null;
  return ((data ?? []) as Array<{ id: string; total_amount: number | string; paid_at: string | null }>)
    .filter((o) => !o.paid_at)
    .map((o) => ({ id: o.id, total_amount: Number(o.total_amount) }));
}

/** The payment of a booking the customer can still act on, if any. */
export async function loadOpenFnbPayment(admin: AdminClient, args: { shopId: string; bookingId: string }): Promise<FnbPaymentRow | null> {
  const { data, error } = await admin
    .from('fnb_payments')
    .select(FNB_PAYMENT_COLUMNS)
    .eq('shop_id', args.shopId)
    .eq('booking_id', args.bookingId)
    .in('status', [...FNB_PAYMENT_OPEN_STATUSES])
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) return null;
  return ((data ?? [])[0] as FnbPaymentRow | undefined) ?? null;
}

export type OpenPaymentResult =
  | { ok: true; payment: FnbPaymentRow }
  | { ok: false; reason: 'not_ready' | 'nothing_due' | 'insert_failed' };

/**
 * Opens the payment for everything unpaid on a booking, or returns the one
 * already open.
 *
 * While a slip is waiting for staff the payment is frozen: changing its amount
 * under the reviewer would make the slip look wrong. Anything ordered after
 * that is paid with the next payment. Before a slip is sent, the open payment
 * follows the bill (new orders raise it, cancelled ones lower it).
 *
 * @param admin - Service-role client.
 * @param args - Tenant, booking and the customer's `line_users.id`.
 */
export async function openFnbPayment(
  admin: AdminClient,
  args: { shopId: string; companyId: string; bookingId: string; branchId: string | null; lineUserPk: string | null },
): Promise<OpenPaymentResult> {
  const unpaid = await loadUnpaidOrders(admin, { shopId: args.shopId, bookingId: args.bookingId });
  if (unpaid === null) return { ok: false, reason: 'not_ready' };

  const open = await loadOpenFnbPayment(admin, { shopId: args.shopId, bookingId: args.bookingId });
  if (open?.status === 'awaiting_verification') return { ok: true, payment: open };

  const amount = sumOrders(unpaid);
  const orderIds = unpaid.map((o) => o.id);

  if (unpaid.length === 0 || amount <= 0) {
    // Everything was paid or cancelled meanwhile: a QR for 0 baht helps nobody.
    if (open) await admin.from('fnb_payments').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('id', open.id).eq('shop_id', args.shopId);
    return { ok: false, reason: 'nothing_due' };
  }

  if (open) {
    if (Number(open.amount) === amount && sameOrderSet(open.order_ids ?? [], orderIds)) return { ok: true, payment: open };
    const { data: updated, error } = await admin
      .from('fnb_payments')
      .update({ amount, order_ids: orderIds, updated_at: new Date().toISOString() })
      .eq('id', open.id)
      .eq('shop_id', args.shopId)
      .in('status', ['pending_payment', 'rejected'])
      .select(FNB_PAYMENT_COLUMNS)
      .maybeSingle();
    if (error || !updated) return { ok: false, reason: 'insert_failed' };
    return { ok: true, payment: updated as FnbPaymentRow };
  }

  const { data: created, error } = await admin
    .from('fnb_payments')
    .insert({
      company_id: args.companyId,
      shop_id: args.shopId,
      branch_id: args.branchId,
      booking_id: args.bookingId,
      line_user_id: args.lineUserPk,
      amount,
      order_ids: orderIds,
      method: 'promptpay',
      status: 'pending_payment',
    })
    .select(FNB_PAYMENT_COLUMNS)
    .single();
  if (error || !created) {
    // 23505 = the unique "one open payment per booking" index: a double tap raced us.
    if (error?.code === '23505') {
      const again = await loadOpenFnbPayment(admin, { shopId: args.shopId, bookingId: args.bookingId });
      if (again) return { ok: true, payment: again };
    }
    console.error('[fnb_payment_open_failed]', error?.message);
    return { ok: false, reason: error?.code === '42P01' ? 'not_ready' : 'insert_failed' };
  }
  return { ok: true, payment: created as FnbPaymentRow };
}

/**
 * Marks the orders of a payment as paid. Only orders that are still unpaid and
 * not cancelled are touched, so an order paid twice by mistake keeps its first
 * payment.
 */
async function markOrdersPaid(admin: AdminClient, args: { shopId: string; paymentId: string; orderIds: string[]; at: string }) {
  if (args.orderIds.length === 0) return;
  await admin
    .from('fnb_orders')
    .update({ paid_at: args.at, payment_id: args.paymentId })
    .eq('shop_id', args.shopId)
    .in('id', args.orderIds)
    .is('paid_at', null)
    .in('status', [...FNB_BILLABLE_ORDER_STATUSES]);
}

/**
 * Tells the customer on LINE. Never throws: a customer without LINE, a shop
 * without a token or a LINE API failure must not undo what staff just did.
 *
 * @param args.text - The text, or a function that words it in the customer's stored language.
 */
export async function safeNotifyFnbPayment(
  admin: AdminClient,
  args: { shopId: string; lineUserPk: string | null; text: string | ((lang: Lang) => string) },
): Promise<boolean> {
  try {
    if (!args.lineUserPk) return false;
    const [{ data: lineUser }, { data: shop }] = await Promise.all([
      admin.from('line_users').select('line_user_id').eq('id', args.lineUserPk).eq('shop_id', args.shopId).maybeSingle(),
      admin.from('shops').select('name,line_channel_access_token').eq('id', args.shopId).maybeSingle(),
    ]);
    const to = (lineUser as { line_user_id?: string | null } | null)?.line_user_id;
    const token = (shop as { line_channel_access_token?: string | null } | null)?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
    if (!to || !token) return false;
    const lang = await getLineUserLanguage(admin, { shopId: args.shopId, lineUserId: to });
    const shopName = (shop as { name?: string | null } | null)?.name ?? serverT(lang, 'linePay.shop_fallback');
    const text = typeof args.text === 'function' ? args.text(lang) : args.text;
    await pushMessage(token, to, [{ type: 'text', text: `${shopName}\n${text}` }]);
    return true;
  } catch (e) {
    console.error('[fnb_payment_notify_failed]', e instanceof Error ? e.message : e);
    return false;
  }
}

export type ReviewResult =
  | { ok: true; payment: FnbPaymentRow; notified: boolean }
  | { ok: false; reason: 'not_found' | 'wrong_status' | 'update_failed' };

/**
 * Staff confirm the money arrived. Allowed from any open status: staff may see
 * the transfer in the bank app before the customer sends a slip.
 *
 * Conditional on the status read, so two staff tapping at once cannot both
 * win. A paid pre-order may now be due for the kitchen, so the booking's
 * scheduled orders are swept straight away.
 *
 * @param admin - Service-role client.
 * @param args - Shop, payment and the reviewing user.
 */
export async function approveFnbPayment(admin: AdminClient, args: { shopId: string; paymentId: string; userId: string }): Promise<ReviewResult> {
  const { data: row } = await admin.from('fnb_payments').select(FNB_PAYMENT_COLUMNS).eq('id', args.paymentId).eq('shop_id', args.shopId).maybeSingle();
  const payment = row as FnbPaymentRow | null;
  if (!payment) return { ok: false, reason: 'not_found' };
  if (!(FNB_PAYMENT_OPEN_STATUSES as readonly string[]).includes(payment.status)) return { ok: false, reason: 'wrong_status' };

  const now = new Date().toISOString();
  const { data: updated, error } = await admin
    .from('fnb_payments')
    .update({ status: 'paid', paid_at: now, reviewed_by: args.userId, reviewed_at: now, reject_reason: null, updated_at: now })
    .eq('id', payment.id)
    .eq('shop_id', args.shopId)
    .eq('status', payment.status)
    .select(FNB_PAYMENT_COLUMNS)
    .maybeSingle();
  if (error) return { ok: false, reason: 'update_failed' };
  if (!updated) return { ok: false, reason: 'wrong_status' };

  await markOrdersPaid(admin, { shopId: args.shopId, paymentId: payment.id, orderIds: payment.order_ids ?? [], at: now });
  await admin
    .from('fnb_payment_slips')
    .update({ status: 'approved', reviewed_by: args.userId, reviewed_at: now })
    .eq('payment_id', payment.id)
    .eq('shop_id', args.shopId)
    .eq('status', 'pending');
  await sweepScheduledFnbOrders(admin, { shopId: args.shopId, bookingId: payment.booking_id });

  const notified = await safeNotifyFnbPayment(admin, {
    shopId: args.shopId,
    lineUserPk: payment.line_user_id,
    text: (lang) =>
      serverT(lang, 'linePay.fnb_pay_confirmed', {
        amount: Number(payment.amount).toLocaleString(lang === 'th' ? 'th-TH' : 'en-US'),
      }),
  });
  return { ok: true, payment: updated as FnbPaymentRow, notified };
}

/**
 * Staff reject the slip. The payment stays open (`rejected`) so the customer
 * can send another slip for the same QR.
 *
 * @param admin - Service-role client.
 * @param args - Shop, payment, reviewer and the reason shown to the customer.
 */
export async function rejectFnbPayment(
  admin: AdminClient,
  args: { shopId: string; paymentId: string; userId: string; reason: string },
): Promise<ReviewResult> {
  const { data: row } = await admin.from('fnb_payments').select(FNB_PAYMENT_COLUMNS).eq('id', args.paymentId).eq('shop_id', args.shopId).maybeSingle();
  const payment = row as FnbPaymentRow | null;
  if (!payment) return { ok: false, reason: 'not_found' };
  if (payment.status !== 'awaiting_verification') return { ok: false, reason: 'wrong_status' };

  const now = new Date().toISOString();
  const { data: updated, error } = await admin
    .from('fnb_payments')
    .update({ status: 'rejected', reject_reason: args.reason, reviewed_by: args.userId, reviewed_at: now, updated_at: now })
    .eq('id', payment.id)
    .eq('shop_id', args.shopId)
    .eq('status', 'awaiting_verification')
    .select(FNB_PAYMENT_COLUMNS)
    .maybeSingle();
  if (error) return { ok: false, reason: 'update_failed' };
  if (!updated) return { ok: false, reason: 'wrong_status' };

  await admin
    .from('fnb_payment_slips')
    .update({ status: 'rejected', reject_reason: args.reason, reviewed_by: args.userId, reviewed_at: now })
    .eq('payment_id', payment.id)
    .eq('shop_id', args.shopId)
    .eq('status', 'pending');

  const notified = await safeNotifyFnbPayment(admin, {
    shopId: args.shopId,
    lineUserPk: payment.line_user_id,
    text: (lang) => serverT(lang, 'linePay.fnb_slip_rejected', { reason: args.reason }),
  });
  return { ok: true, payment: updated as FnbPaymentRow, notified };
}

export type CounterPaidResult =
  | { ok: true; payment: FnbPaymentRow | null; amount: number }
  | { ok: false; reason: 'not_ready' | 'booking_not_found' | 'awaiting_verification' | 'insert_failed' };

/**
 * Staff took cash / card at the shop for everything still unpaid on a
 * booking. Recorded as a `counter` payment already `paid`, so the bill and the
 * board agree with the till.
 *
 * Refused while a slip is waiting: staff must approve or reject that slip
 * first, otherwise the same food could be paid twice.
 *
 * @param admin - Service-role client.
 * @param args - Tenant, booking and the staff user.
 */
export async function markFnbPaidAtCounter(
  admin: AdminClient,
  args: { shopId: string; bookingId: string; userId: string },
): Promise<CounterPaidResult> {
  const { data: booking } = await admin
    .from('bookings')
    .select('id,company_id,branch_id,line_user_id')
    .eq('id', args.bookingId)
    .eq('shop_id', args.shopId)
    .maybeSingle();
  if (!booking) return { ok: false, reason: 'booking_not_found' };

  const unpaid = await loadUnpaidOrders(admin, { shopId: args.shopId, bookingId: args.bookingId });
  if (unpaid === null) return { ok: false, reason: 'not_ready' };

  const open = await loadOpenFnbPayment(admin, { shopId: args.shopId, bookingId: args.bookingId });
  if (open?.status === 'awaiting_verification') return { ok: false, reason: 'awaiting_verification' };

  const now = new Date().toISOString();
  // The open QR is superseded by the cash payment (and frees the one-open-per-booking slot).
  if (open) await admin.from('fnb_payments').update({ status: 'cancelled', updated_at: now }).eq('id', open.id).eq('shop_id', args.shopId);

  const amount = sumOrders(unpaid);
  if (unpaid.length === 0) return { ok: true, payment: null, amount: 0 };

  const { data: created, error } = await admin
    .from('fnb_payments')
    .insert({
      company_id: booking.company_id,
      shop_id: args.shopId,
      branch_id: booking.branch_id ?? null,
      booking_id: args.bookingId,
      line_user_id: booking.line_user_id ?? null,
      amount,
      order_ids: unpaid.map((o) => o.id),
      method: 'counter',
      status: 'paid',
      paid_at: now,
      reviewed_by: args.userId,
      reviewed_at: now,
    })
    .select(FNB_PAYMENT_COLUMNS)
    .single();
  if (error || !created) {
    console.error('[fnb_counter_paid_failed]', error?.message);
    return { ok: false, reason: error?.code === '42P01' ? 'not_ready' : 'insert_failed' };
  }

  await markOrdersPaid(admin, { shopId: args.shopId, paymentId: String(created.id), orderIds: unpaid.map((o) => o.id), at: now });
  await sweepScheduledFnbOrders(admin, { shopId: args.shopId, bookingId: args.bookingId });
  return { ok: true, payment: created as FnbPaymentRow, amount };
}

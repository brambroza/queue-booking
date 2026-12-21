import type { SupabaseClient } from '@supabase/supabase-js';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { formatThaiDateLabel } from '@/lib/utils/date-format';
import { formatDate } from '@/lib/i18n/format';
import type { Lang } from '@/lib/i18n/types';
import { getLineUserLanguage } from '@/lib/line/line-user-language';
import { parseBankCode } from '@/lib/payments/mobile-banking/banks';
import type { PaymentMethod } from '@/types/db';
import {
  PAYMENT_HOLD_UNPAID_STATUSES,
  PAYMENT_SETTLED_STATUSES,
  isActiveOrderQueue,
  pickOrderPayer,
  rebalancedOrderAmount,
  retargetOrderNote,
} from './payment-hold';
import { resolvePaymentForBooking } from './resolve';
import { parseStoredBreakdown, requoteStoredOrder, type StoredPriceBreakdown } from '@/lib/pricing/quote';

/**
 * A customer cancelled one queue of a multi-pick order (A002 + A003 paid
 * together through A002). Without this the paying queue kept asking for the
 * whole order (vspin, 2026-11-07: A003 cancelled, A002 still 1,000 instead of 500).
 *
 * - Order not paid yet → amount scaled to the queues still active and the
 *   invoice re-issued (same method, bank-transfer deadline kept); when the
 *   paying queue itself was cancelled, the earliest active queue takes over.
 *   The caller sends the returned Flex to the customer.
 * - Slip already sent / paid → nothing is changed; staff get a high-priority
 *   notice to check the amount or refund.
 *
 * Only orders on payment hold (`payment_hold_booking_id`) are linked, so a
 * multi-pick without online payment is left alone. Never throws.
 */

export type OrderRebalanceResult =
  | { kind: 'reissued'; payerBookingId: string; payerQueue: string; amountTHB: number; flex: object | null }
  | { kind: 'staff_check'; payerQueue: string; expectedTHB: number }
  | { kind: 'none' };

type OrderRow = {
  id: string;
  company_id: string;
  branch_id: string | null;
  service_id: string | null;
  queue_number: string | null;
  booking_date: string;
  start_time: string;
  status: string;
  note: string | null;
  payment_status: string | null;
  payment_method: string | null;
  payment_amount: number | null;
  payment_expires_at: string | null;
  bank_provider: string | null;
  payment_hold_booking_id: string | null;
  resource_id?: string | null;
  price_amount?: number | null;
  price_breakdown?: unknown;
  /** Customer credit that paid (part of) this queue (202612090001). */
  credit_amount?: number | null;
};

const ORDER_COLUMNS =
  'id,company_id,branch_id,service_id,queue_number,booking_date,start_time,status,note,payment_status,payment_method,payment_amount,payment_expires_at,bank_provider,payment_hold_booking_id,resource_id';
/** Columns from 202611160002; read separately so an older database still re-prices proportionally. */
const PRICE_COLUMNS = 'id,price_amount,price_breakdown';

/**
 * New amount of the queues still active, from the price stored on each queue
 * (time-range price; the consecutive discount re-applied only between the
 * queues that remain). Null when any queue has no stored price — the caller
 * then scales the old amount by the number of queues as before.
 */
function storedOrderAmount(active: OrderRow[]): { total: number; perQueue: Map<string, { amount: number; breakdown: StoredPriceBreakdown }> } | null {
  const queues = active.map((r) => ({ row: r, breakdown: parseStoredBreakdown(r.price_breakdown) }));
  if (queues.some((q) => !q.breakdown)) return null;
  const result = requoteStoredOrder(
    queues.map((q) => ({ date: q.row.booking_date, resourceId: q.row.resource_id ?? null, breakdown: q.breakdown! })),
  );
  const perQueue = new Map<string, { amount: number; breakdown: StoredPriceBreakdown }>();
  queues.forEach((q, i) => perQueue.set(q.row.id, { amount: result.amounts[i], breakdown: result.breakdowns[i] }));
  return { total: result.total, perQueue };
}

const PAYMENT_METHODS: readonly PaymentMethod[] = ['omise_promptpay', 'omise_mobile_banking', 'bank_transfer', 'bank_deeplink'];

function asPaymentMethod(value: string | null): PaymentMethod | null {
  return (PAYMENT_METHODS as readonly string[]).includes(String(value)) ? (value as PaymentMethod) : null;
}

/**
 * Language the customer of a booking reads (`line_users.language`); Thai when
 * the booking has no LINE user, nothing is stored or a read fails.
 *
 * @param admin - Service-role client.
 * @param shopId - Tenant scope.
 * @param bookingId - Booking whose customer gets the card.
 */
async function bookingCustomerLanguage(admin: SupabaseClient, shopId: string, bookingId: string): Promise<Lang> {
  try {
    const { data: booking } = await admin.from('bookings').select('line_user_id').eq('id', bookingId).eq('shop_id', shopId).maybeSingle();
    const pk = (booking as { line_user_id?: string | null } | null)?.line_user_id;
    if (!pk) return 'th';
    const { data: lineUser } = await admin.from('line_users').select('line_user_id').eq('id', pk).eq('shop_id', shopId).maybeSingle();
    const externalId = (lineUser as { line_user_id?: string | null } | null)?.line_user_id;
    if (!externalId) return 'th';
    return await getLineUserLanguage(admin, { shopId, lineUserId: externalId });
  } catch {
    return 'th';
  }
}

/**
 * Re-price (or flag) the order of a queue the customer just cancelled.
 *
 * @param admin - Service-role client.
 * @param opts.cancelledBookingId - The queue that was just cancelled.
 */
export async function rebalanceOrderAfterCustomerCancel(
  admin: SupabaseClient,
  opts: {
    shopId: string;
    companyId: string;
    cancelledBookingId: string;
    /**
     * The cancellation policy already dealt with the money of the cancelled
     * queue (credit granted / pending, or forfeited): staff are not asked to
     * check the amount or refund.
     */
    moneyHandled?: boolean;
    /** Language of the re-issued payment card; read from the customer's row when omitted. */
    lang?: Lang;
  },
): Promise<OrderRebalanceResult> {
  try {
    const { data: cancelled } = await admin
      .from('bookings')
      .select('id,payment_hold_booking_id')
      .eq('id', opts.cancelledBookingId)
      .eq('shop_id', opts.shopId)
      .maybeSingle();
    const holdId = (cancelled?.payment_hold_booking_id as string | null | undefined) ?? null;
    if (!holdId) return { kind: 'none' };

    const { data, error } = await admin
      .from('bookings')
      .select(ORDER_COLUMNS)
      .eq('shop_id', opts.shopId)
      .eq('payment_hold_booking_id', holdId)
      .eq('is_deleted', false);
    if (error) {
      console.warn('[order-rebalance] read failed:', error.message);
      return { kind: 'none' };
    }
    const rows = (data ?? []) as OrderRow[];
    const { data: priceRows, error: priceError } = await admin
      .from('bookings')
      .select(PRICE_COLUMNS)
      .eq('shop_id', opts.shopId)
      .in('id', rows.map((r) => r.id));
    if (!priceError) {
      const byId = new Map(((priceRows ?? []) as Array<{ id: string; price_amount: number | null; price_breakdown: unknown }>).map((p) => [p.id, p]));
      for (const r of rows) {
        r.price_amount = byId.get(r.id)?.price_amount ?? null;
        r.price_breakdown = byId.get(r.id)?.price_breakdown ?? null;
      }
    }
    // Credit that paid part of the order (column from 202612090001; missing = none).
    const { data: creditRows, error: creditError } = await admin
      .from('bookings')
      .select('id,credit_amount')
      .eq('shop_id', opts.shopId)
      .in('id', rows.map((r) => r.id));
    if (!creditError) {
      const byId = new Map(((creditRows ?? []) as Array<{ id: string; credit_amount: number | null }>).map((c) => [c.id, c.credit_amount]));
      for (const r of rows) r.credit_amount = byId.get(r.id) ?? null;
    }
    const payer = rows.find((r) => r.id === holdId);
    // Single-queue order, or the payer row is gone: nothing to re-price.
    if (!payer || rows.length < 2) return { kind: 'none' };

    const active = rows.filter((r) => isActiveOrderQueue(r.status));
    const activeAfter = active.length;
    // The amount on the payer was charged for every queue active before this cancel.
    const activeBefore = activeAfter + 1;
    if (activeAfter === 0) return { kind: 'none' };

    const amount = Number(payer.payment_amount ?? 0);
    if (!(amount > 0)) return { kind: 'none' };
    // Queues priced one by one (time-range price / consecutive discount) are
    // re-priced from what was stored; older orders are scaled as before.
    const stored = storedOrderAmount(active);
    // Money still owed = price of the queues left minus the credit that paid them.
    const creditOnActive = active.reduce((sum, r) => sum + Math.max(0, Number(r.credit_amount ?? 0)), 0);
    const newAmount = stored
      ? Math.max(0, Math.round((stored.total - creditOnActive) * 100) / 100)
      : rebalancedOrderAmount(amount, activeBefore, activeAfter);
    const payerQueue = payer.queue_number ?? '-';
    const cancelledQueue = rows.find((r) => r.id === opts.cancelledBookingId)?.queue_number ?? '-';

    if ((PAYMENT_SETTLED_STATUSES as readonly string[]).includes(String(payer.payment_status))) {
      if (opts.moneyHandled) return { kind: 'none' };
      const paid = payer.payment_status === 'paid';
      await safeCreateNotification(admin, {
        companyId: payer.company_id,
        shopId: opts.shopId,
        branchId: payer.branch_id,
        userId: null,
        type: 'payment_amount_check',
        category: 'billing',
        priority: 'high',
        title: `${payerQueue} — ลูกค้ายกเลิกบางคิวหลัง${paid ? 'ชำระเงิน' : 'ส่งสลิป'}`,
        message: `ลูกค้ายกเลิกคิว ${cancelledQueue} ซึ่งชำระรวมที่คิว ${payerQueue} (${amount.toLocaleString('th-TH')} บาท) — ยอดสำหรับคิวที่เหลือคือ ${newAmount.toLocaleString('th-TH')} บาท ${paid ? 'กรุณาคืนเงินส่วนต่างให้ลูกค้า' : 'กรุณาตรวจยอดในสลิปก่อนอนุมัติ'}`,
        relatedType: 'booking',
        relatedId: payer.id,
        actionUrl: paid ? `/portal/bookings?booking_id=${payer.id}` : '/portal/payment-verification',
        icon: 'alert',
        color: 'amber',
        metadata: { reason: 'partial_cancel_after_payment', amount, expected_amount: newAmount },
        createdBy: null,
      });
      return { kind: 'staff_check', payerQueue, expectedTHB: newAmount };
    }
    if (!(PAYMENT_HOLD_UNPAID_STATUSES as readonly string[]).includes(String(payer.payment_status))) {
      return { kind: 'none' };
    }

    const target = pickOrderPayer(active, holdId);
    if (!target) return { kind: 'none' };

    // Each remaining queue keeps its own (re-priced) amount for bills and reports.
    if (stored) {
      for (const [id, entry] of stored.perQueue) {
        await admin
          .from('bookings')
          .update({ price_amount: entry.amount, price_breakdown: entry.breakdown })
          .eq('id', id)
          .eq('shop_id', opts.shopId);
      }
    }
    const targetQueue = target.queue_number ?? '-';
    const moved = target.id !== payer.id;

    if (moved) {
      // The paying queue was cancelled: the order now pays through `target`.
      for (const row of active) {
        const note = retargetOrderNote(row.note, payerQueue, row.id === target.id ? null : targetQueue);
        await admin
          .from('bookings')
          .update({ payment_hold_booking_id: target.id, note })
          .eq('id', row.id)
          .eq('shop_id', opts.shopId);
      }
    }

    // Credit covers everything left: nothing to collect, so the order is
    // confirmed here instead of waiting for a payment that will never come.
    if (newAmount <= 0) {
      await admin
        .from('bookings')
        .update({ payment_amount: 0 })
        .eq('id', target.id)
        .eq('shop_id', opts.shopId);
      await admin
        .from('bookings')
        .update({ status: 'confirmed', payment_hold_booking_id: null })
        .in('id', active.map((r) => r.id))
        .eq('shop_id', opts.shopId)
        .eq('status', 'pending_approval');
      await admin.from('booking_logs').insert({
        company_id: payer.company_id,
        shop_id: opts.shopId,
        booking_id: target.id,
        action: 'payment_rebalanced',
        description: `Customer cancelled ${cancelledQueue} — the rest of the order is covered by credit, confirmed`,
      });
      return { kind: 'none' };
    }

    const [{ data: shop }, { data: branch }, { data: service }] = await Promise.all([
      admin.from('shops').select('name,shop_key').eq('id', opts.shopId).maybeSingle(),
      target.branch_id
        ? admin.from('branches').select('branch_name').eq('id', target.branch_id).eq('shop_id', opts.shopId).maybeSingle()
        : Promise.resolve({ data: null }),
      target.service_id
        ? admin.from('services').select('service_name').eq('id', target.service_id).eq('shop_id', opts.shopId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const shopRow = (shop ?? {}) as { name?: string | null; shop_key?: string | null };
    const timeLabel = [...active]
      .sort((a, b) => a.start_time.localeCompare(b.start_time))
      .map((r) => r.start_time.slice(0, 5))
      .join(', ');

    const lang = opts.lang ?? (await bookingCustomerLanguage(admin, opts.shopId, target.id));
    const payment = await resolvePaymentForBooking({
      lang,
      bookingId: target.id,
      shopId: opts.shopId,
      companyId: payer.company_id,
      shopKey: shopRow.shop_key ?? null,
      amountTHB: newAmount,
      shopName: shopRow.name ?? 'Queue Booking',
      queueNumber: targetQueue,
      serviceName: (service as { service_name?: string | null } | null)?.service_name ?? '-',
      branchName: (branch as { branch_name?: string | null } | null)?.branch_name ?? '-',
      dateLabel: lang === 'th' ? formatThaiDateLabel(target.booking_date) : formatDate(target.booking_date, lang),
      timeLabel,
      requestedMethod: asPaymentMethod(payer.payment_method),
      requestedBankProvider: parseBankCode(payer.bank_provider),
      keepExpiresAt: payer.payment_expires_at,
    });

    if (!payment) {
      // Could not re-issue (method switched off, provider down): at least correct
      // the amount the portal and slip inbox compare against, and tell staff.
      await admin
        .from('bookings')
        .update({ payment_amount: newAmount })
        .eq('id', target.id)
        .eq('shop_id', opts.shopId);
    }

    await admin.from('booking_logs').insert({
      company_id: payer.company_id,
      shop_id: opts.shopId,
      booking_id: target.id,
      action: 'payment_rebalanced',
      description: `Customer cancelled ${cancelledQueue} — order amount ${amount} → ${newAmount}${moved ? ` (now paid through ${targetQueue})` : ''}`,
    });

    await safeCreateNotification(admin, {
      companyId: payer.company_id,
      shopId: opts.shopId,
      branchId: target.branch_id,
      userId: null,
      type: 'payment_rebalanced',
      category: 'billing',
      priority: payment ? 'medium' : 'high',
      title: `${targetQueue} — ยอดชำระเปลี่ยนเป็น ${newAmount.toLocaleString('th-TH')} บาท`,
      message: payment
        ? `ลูกค้ายกเลิกคิว ${cancelledQueue} ระบบปรับยอดที่ต้องชำระจาก ${amount.toLocaleString('th-TH')} เป็น ${newAmount.toLocaleString('th-TH')} บาท${moved ? ` และย้ายการชำระไปที่คิว ${targetQueue}` : ''} แล้วส่ง QR ใหม่ให้ลูกค้า`
        : `ลูกค้ายกเลิกคิว ${cancelledQueue} ยอดที่ควรชำระคือ ${newAmount.toLocaleString('th-TH')} บาท แต่ระบบออกใบชำระใหม่ไม่ได้ กรุณาแจ้งลูกค้าเอง`,
      relatedType: 'booking',
      relatedId: target.id,
      actionUrl: `/portal/bookings?booking_id=${target.id}`,
      icon: 'Payments',
      color: payment ? '#2563eb' : 'amber',
      metadata: { amount, new_amount: newAmount, moved, cancelled_queue: cancelledQueue },
      createdBy: null,
    });

    return { kind: 'reissued', payerBookingId: target.id, payerQueue: targetQueue, amountTHB: newAmount, flex: payment?.flex ?? null };
  } catch (e) {
    console.warn('[order-rebalance] failed:', e instanceof Error ? e.message : e);
    return { kind: 'none' };
  }
}

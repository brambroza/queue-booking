import { serverT } from '@/lib/i18n/server-text';
import { getLineUserLanguage } from '@/lib/line/line-user-language';
import type { createAdminClient } from '@/lib/supabase/admin';
import { pushMessage } from '@/lib/line/client';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { type FnbOrderCreateInput, type FnbOrderStatus } from '@/lib/fnb/schemas';
import { FNB_OPTIONS_OFF, type FnbOptions } from '@/lib/fnb/options';
import { kitchenStartTime, orderModeFor } from '@/lib/fnb/preorder';

type AdminClient = ReturnType<typeof createAdminClient>;

export type PlaceOrderResult =
  /** `scheduled` is set only for a pre-order (held until released to the kitchen). */
  | { ok: true; orderId: string; total: number; scheduled?: true }
  | {
      ok: false;
      reason: 'line_user_not_found' | 'booking_not_found' | 'booking_not_orderable' | 'item_unavailable' | 'insert_failed';
    };

type MenuRow = {
  id: string;
  item_name: string;
  price: number | string;
  branch_id: string | null;
  is_available: boolean;
};

/**
 * Places an order for a booking on behalf of the verified LINE user.
 *
 * The booking must belong to that user, be on site today (checked in or being
 * served) and every line must be a live, available item of this shop sold at
 * the booking's branch. Unit prices and the total always come from the
 * database, never from the request.
 *
 * With `options` (the shop's switches in effect) a booking that has not
 * arrived yet may pre-order: the order is stored as `scheduled` and reaches
 * the kitchen later (`release.ts`). Without `options`, or with every switch
 * off, only the standard on-site order exists.
 *
 * supabase-js has no multi-statement transaction, so if the line insert fails
 * the just-created order is soft-deleted rather than left empty on the board.
 */
export async function placeFnbOrder(
  admin: AdminClient,
  args: { shopId: string; companyId: string; externalLineUserId: string; todayIso: string; input: FnbOrderCreateInput; options?: FnbOptions },
): Promise<PlaceOrderResult> {
  const { data: lineUser } = await admin
    .from('line_users')
    .select('id')
    .eq('shop_id', args.shopId)
    .eq('line_user_id', args.externalLineUserId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!lineUser) return { ok: false, reason: 'line_user_not_found' };

  const { data: booking } = await admin
    .from('bookings')
    .select('id,queue_number,booking_date,start_time,status,branch_id,resource_id,resource_name,service_id')
    .eq('id', args.input.booking_id)
    .eq('shop_id', args.shopId)
    .eq('line_user_id', lineUser.id)
    .eq('is_deleted', false)
    .maybeSingle();
  if (!booking) return { ok: false, reason: 'booking_not_found' };
  // The caller already checked that F&B is on for this shop.
  const mode = orderModeFor(
    { status: String(booking.status), booking_date: String(booking.booking_date), service_id: (booking.service_id as string | null) ?? null },
    args.todayIso,
    true,
    args.options ?? FNB_OPTIONS_OFF,
  );
  if (!mode) return { ok: false, reason: 'booking_not_orderable' };
  const scheduled = mode === 'preorder';

  // Merge duplicate lines so one item appears once on the ticket.
  const wanted = new Map<string, { quantity: number; note: string | null }>();
  for (const line of args.input.items) {
    const prev = wanted.get(line.menu_item_id);
    wanted.set(line.menu_item_id, {
      quantity: Math.min(99, (prev?.quantity ?? 0) + line.quantity),
      note: line.note ?? prev?.note ?? null,
    });
  }

  const { data: menuRows } = await admin
    .from('fnb_menu_items')
    .select('id,item_name,price,branch_id,is_available')
    .eq('shop_id', args.shopId)
    .eq('active', true)
    .eq('is_deleted', false)
    .in('id', Array.from(wanted.keys()));
  const menu = new Map(((menuRows ?? []) as MenuRow[]).map((m) => [m.id, m]));
  const branchId = (booking.branch_id as string | null) ?? null;

  for (const id of wanted.keys()) {
    const item = menu.get(id);
    if (!item || !item.is_available || (item.branch_id && item.branch_id !== branchId)) {
      return { ok: false, reason: 'item_unavailable' };
    }
  }

  const lines = Array.from(wanted.entries()).map(([id, w]) => {
    const item = menu.get(id) as MenuRow;
    return { menu_item_id: id, item_name: item.item_name, unit_price: Number(item.price), quantity: w.quantity, note: w.note };
  });
  const total = Math.round(lines.reduce((sum, l) => sum + l.unit_price * l.quantity, 0) * 100) / 100;

  const { data: order, error: orderError } = await admin
    .from('fnb_orders')
    .insert({
      company_id: args.companyId,
      shop_id: args.shopId,
      branch_id: branchId,
      booking_id: booking.id,
      resource_id: booking.resource_id ?? null,
      line_user_id: lineUser.id,
      status: scheduled ? 'scheduled' : 'new',
      total_amount: total,
      note: args.input.note ?? null,
    })
    .select('id')
    .single();
  if (orderError || !order) return { ok: false, reason: 'insert_failed' };

  const { error: itemsError } = await admin.from('fnb_order_items').insert(
    lines.map((l) => ({ ...l, company_id: args.companyId, shop_id: args.shopId, order_id: order.id })),
  );
  if (itemsError) {
    await admin.from('fnb_orders').update({ is_deleted: true }).eq('id', order.id).eq('shop_id', args.shopId);
    return { ok: false, reason: 'insert_failed' };
  }

  const where = (booking.resource_name as string | null) || (booking.queue_number as string | null) || 'ลูกค้า';
  const count = lines.reduce((sum, l) => sum + l.quantity, 0);
  const startTime = String(booking.start_time ?? '').slice(0, 5);
  const leadMinutes = (args.options ?? FNB_OPTIONS_OFF).leadMinutes;
  await safeCreateNotification(admin, {
    companyId: args.companyId,
    shopId: args.shopId,
    branchId,
    userId: null,
    type: 'booking_updated',
    category: 'bookings',
    // A pre-order is for later: it must not ring like an order to cook now.
    priority: scheduled ? 'medium' : 'high',
    title: scheduled ? `ออเดอร์ล่วงหน้า — ${(booking.queue_number as string | null) || where}` : `ออเดอร์ใหม่ — ${where}`,
    message: scheduled
      ? `${count} รายการ รวม ${total.toLocaleString('th-TH')} บาท · ${String(booking.booking_date)} ${startTime}${startTime ? ` (เริ่มทำ ${kitchenStartTime(startTime, leadMinutes)} เมื่อชำระแล้ว)` : ''}`
      : `${count} รายการ รวม ${total.toLocaleString('th-TH')} บาท`,
    relatedType: 'booking',
    relatedId: String(booking.id),
    actionUrl: '/portal/fnb-orders',
    icon: 'Restaurant',
    color: '#ed6c02',
    metadata: { fnb_order_id: order.id },
    createdBy: null,
  });

  return scheduled ? { ok: true, orderId: String(order.id), total, scheduled: true } : { ok: true, orderId: String(order.id), total };
}

/** `linePay` key of the notice sent to the customer, per order status. */
const STATUS_NOTICE: Partial<Record<FnbOrderStatus, string>> = {
  preparing: 'linePay.fnb_order_preparing',
  served: 'linePay.fnb_order_served',
  cancelled: 'linePay.fnb_order_cancelled',
};

/**
 * Tells the customer on LINE (in their stored language) that their order moved. Never throws: a customer
 * without LINE, a shop without a token or a LINE API failure must not undo the
 * status change staff just made.
 */
export async function safeNotifyFnbOrderStatus(
  admin: AdminClient,
  args: { shopId: string; orderId: string; status: FnbOrderStatus },
): Promise<boolean> {
  try {
    const textKey = STATUS_NOTICE[args.status];
    if (!textKey) return false;
    const { data: order } = await admin
      .from('fnb_orders')
      .select('line_user_id,total_amount')
      .eq('id', args.orderId)
      .eq('shop_id', args.shopId)
      .maybeSingle();
    if (!order?.line_user_id) return false;
    const [{ data: lineUser }, { data: shop }] = await Promise.all([
      admin.from('line_users').select('line_user_id').eq('id', order.line_user_id).eq('shop_id', args.shopId).maybeSingle(),
      admin.from('shops').select('name,line_channel_access_token').eq('id', args.shopId).maybeSingle(),
    ]);
    const to = (lineUser as { line_user_id?: string | null } | null)?.line_user_id;
    const token = (shop as { line_channel_access_token?: string | null } | null)?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
    if (!to || !token) return false;
    const lang = await getLineUserLanguage(admin, { shopId: args.shopId, lineUserId: to });
    const shopName = (shop as { name?: string | null } | null)?.name ?? serverT(lang, 'linePay.shop_fallback');
    await pushMessage(token, to, [{ type: 'text', text: `${shopName}\n${serverT(lang, textKey)}` }]);
    return true;
  } catch (e) {
    console.error('[fnb_order_notify_failed]', e instanceof Error ? e.message : e);
    return false;
  }
}

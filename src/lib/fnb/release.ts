import type { createAdminClient } from '@/lib/supabase/admin';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import { readFnbOptions } from '@/lib/fnb/options-server';
import { decideScheduledOrder, type ScheduledDecision } from '@/lib/fnb/preorder';

type AdminClient = ReturnType<typeof createAdminClient>;

type ScheduledRow = {
  id: string;
  company_id: string;
  branch_id: string | null;
  booking_id: string;
  total_amount: number | string;
  paid_at?: string | null;
  bookings: { queue_number: string | null; resource_name: string | null; booking_date: string; start_time: string | null; status: string; is_deleted: boolean | null } | null;
};

export type SweepResult = { released: number; cancelled: number };

/**
 * Moves the shop's `scheduled` pre-orders along: to the kitchen (`new`) when
 * they are due, or to `cancelled` when their booking is gone. The rule is
 * `decideScheduledOrder`; this only reads, applies and tells staff.
 *
 * There is no cron behind it. It runs wherever someone is looking: the staff
 * board poll, the customer's own order list and the customer's check-in. Each
 * update is conditional on the order still being `scheduled`, so two sweeps at
 * once cannot release (or notify) twice.
 *
 * Never throws and costs one indexed read when the shop has no pre-orders —
 * including on a database where migration 202611300001 has not run.
 *
 * @param admin - Service-role client.
 * @param args - Shop scope, optionally narrowed to one booking; `now` for tests.
 */
export async function sweepScheduledFnbOrders(
  admin: AdminClient,
  args: { shopId: string; bookingId?: string; now?: Date },
): Promise<SweepResult> {
  const result: SweepResult = { released: 0, cancelled: 0 };
  try {
    let query = admin
      .from('fnb_orders')
      .select('id,company_id,branch_id,booking_id,total_amount,paid_at,bookings(queue_number,resource_name,booking_date,start_time,status,is_deleted)')
      .eq('shop_id', args.shopId)
      .eq('status', 'scheduled')
      .eq('is_deleted', false);
    if (args.bookingId) query = query.eq('booking_id', args.bookingId);
    const { data, error } = await query.limit(200);
    if (error || !data || data.length === 0) return result;

    const options = await readFnbOptions(admin, args.shopId);
    const now = toBangkokStamp(args.now ?? new Date());

    for (const row of data as unknown as ScheduledRow[]) {
      const booking = row.bookings;
      const paid = Boolean(row.paid_at);
      const decision: ScheduledDecision = booking
        ? decideScheduledOrder({
            bookingStatus: String(booking.status),
            bookingDate: String(booking.booking_date),
            startTime: String(booking.start_time ?? '00:00'),
            bookingDeleted: booking.is_deleted === true,
            paid,
            now: { date: now.date, time: now.time },
            leadMinutes: options.leadMinutes,
            requirePrepay: options.requirePrepay,
          })
        : 'cancel';
      if (decision === 'keep') continue;

      const { data: updated } = await admin
        .from('fnb_orders')
        .update({ status: decision === 'release' ? 'new' : 'cancelled' })
        .eq('id', row.id)
        .eq('shop_id', args.shopId)
        .eq('status', 'scheduled')
        .select('id');
      if (!updated || updated.length === 0) continue;

      const where = booking?.resource_name || booking?.queue_number || 'ลูกค้า';
      const total = Number(row.total_amount).toLocaleString('th-TH');
      if (decision === 'release') {
        result.released += 1;
        await safeCreateNotification(admin, {
          companyId: row.company_id,
          shopId: args.shopId,
          branchId: row.branch_id,
          userId: null,
          type: 'booking_updated',
          category: 'bookings',
          priority: 'high',
          title: `ออเดอร์ล่วงหน้าถึงเวลาเริ่มทำ — ${where}`,
          message: `รวม ${total} บาท · ${paid ? 'ชำระแล้ว' : 'ยังไม่ชำระ'}${booking?.start_time ? ` · นัด ${String(booking.start_time).slice(0, 5)}` : ''}`,
          relatedType: 'booking',
          relatedId: row.booking_id,
          actionUrl: '/portal/fnb-orders',
          icon: 'Restaurant',
          color: '#ed6c02',
          metadata: { fnb_order_id: row.id, released: true },
          createdBy: null,
        });
      } else {
        result.cancelled += 1;
        // Money was taken for food that will not be made: someone has to decide the refund.
        if (paid) {
          await safeCreateNotification(admin, {
            companyId: row.company_id,
            shopId: args.shopId,
            branchId: row.branch_id,
            userId: null,
            type: 'booking_updated',
            category: 'billing',
            priority: 'high',
            title: `ออเดอร์ล่วงหน้าที่ชำระแล้วถูกยกเลิก — ${where}`,
            message: `คิวถูกยกเลิกหรือเลยวันนัดแล้ว ออเดอร์ ${total} บาทที่ชำระไว้ไม่ได้ทำ กรุณาตรวจสอบการคืนเงินให้ลูกค้า`,
            relatedType: 'booking',
            relatedId: row.booking_id,
            actionUrl: '/portal/fnb-orders',
            icon: 'ReceiptLong',
            color: '#d32f2f',
            metadata: { fnb_order_id: row.id, refund_check: true },
            createdBy: null,
          });
        }
      }
    }
  } catch (e) {
    console.error('[fnb_sweep_failed]', e instanceof Error ? e.message : e);
  }
  return result;
}

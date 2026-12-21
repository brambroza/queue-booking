import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { CREDIT_NOT_READY, adjustCredit, isCreditSchemaReady } from '@/lib/credits/credits-server';

/**
 * Store credit of one customer (cancellation policy, migration 202612090001).
 *
 * GET  `?customer_id=` → balance + the last 50 ledger lines (staff may read).
 * POST `{ customer_id, amount, note }` → staff correction (+/- baht), audit-logged.
 *
 * Balances change only through the security-definer functions (service role);
 * every query is scoped to the caller's shop.
 */

const QuerySchema = z.object({ customer_id: z.string().uuid() });

const AdjustSchema = z.object({
  customer_id: z.string().uuid(),
  /** Baht to add (positive) or take away (negative); never 0. */
  amount: z
    .number()
    .min(-100000)
    .max(100000)
    .refine((v) => v !== 0 && Math.round(v * 100) === v * 100, { message: 'จำนวนเงินไม่ถูกต้อง' }),
  note: z.string().trim().min(1, 'กรุณาระบุเหตุผล').max(200),
});

type LedgerRow = {
  id: string;
  kind: string;
  amount: number;
  balance_after: number;
  note: string | null;
  booking_id: string | null;
  created_at: string;
};

export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, profile } = await requireAuthContext({
      roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'],
    });
    const shopId = profile.shop_id as string;
    const parsed = QuerySchema.safeParse({ customer_id: new URL(req.url).searchParams.get('customer_id') });
    if (!parsed.success) return NextResponse.json({ error: 'Missing customer_id' }, { status: 400 });

    if (!(await isCreditSchemaReady(supabase, shopId))) {
      return NextResponse.json({ data: { ready: false, balance: 0, ledger: [] } });
    }

    const [{ data: customer, error: customerError }, { data: ledger, error: ledgerError }] = await Promise.all([
      supabase
        .from('customers')
        .select('id,credit_balance')
        .eq('id', parsed.data.customer_id)
        .eq('shop_id', shopId)
        .maybeSingle(),
      supabase
        .from('customer_credit_ledger')
        .select('id,kind,amount,balance_after,note,booking_id,created_at')
        .eq('shop_id', shopId)
        .eq('customer_id', parsed.data.customer_id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    if (customerError || ledgerError) {
      console.error('[customer_credits_read_failed]', customerError?.message ?? ledgerError?.message);
      return NextResponse.json({ error: staffText(lang, 'credit_load_failed') }, { status: 400 });
    }
    if (!customer) return NextResponse.json({ error: staffText(lang, 'customer_not_found') }, { status: 404 });

    // Queue numbers for the ledger lines that came from a booking.
    const rows = (ledger ?? []) as LedgerRow[];
    const bookingIds = [...new Set(rows.map((r) => r.booking_id).filter((id): id is string => Boolean(id)))];
    const queueById = new Map<string, string>();
    if (bookingIds.length > 0) {
      const { data: bookings } = await supabase
        .from('bookings')
        .select('id,queue_number,booking_date')
        .eq('shop_id', shopId)
        .in('id', bookingIds);
      for (const b of (bookings ?? []) as Array<{ id: string; queue_number: string | null; booking_date: string }>) {
        queueById.set(b.id, `${b.queue_number ?? '-'} (${b.booking_date})`);
      }
    }

    return NextResponse.json({
      data: {
        ready: true,
        balance: Number((customer as { credit_balance?: number | string | null }).credit_balance ?? 0),
        ledger: rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          amount: Number(r.amount),
          balance_after: Number(r.balance_after),
          note: r.note,
          queue: r.booking_id ? queueById.get(r.booking_id) ?? null : null,
          created_at: r.created_at,
        })),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile } = await requireAuthContext({
      roles: ['super_admin', 'shop_owner', 'branch_manager'],
    });
    const shopId = profile.shop_id as string;
    const parsed = AdjustSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? staffText(lang, 'invalid_payload') }, { status: 400 });
    }
    const body = parsed.data;

    if (!(await isCreditSchemaReady(supabase, shopId))) {
      return NextResponse.json({ error: CREDIT_NOT_READY, code: 'not_ready' }, { status: 503 });
    }
    // Tenant check with the caller's own client before the service role writes.
    const { data: customer } = await supabase
      .from('customers')
      .select('id')
      .eq('id', body.customer_id)
      .eq('shop_id', shopId)
      .maybeSingle();
    if (!customer) return NextResponse.json({ error: staffText(lang, 'customer_not_found') }, { status: 404 });

    const result = await adjustCredit(createAdminClient(), {
      shopId,
      customerId: body.customer_id,
      amount: body.amount,
      note: body.note,
      actor: user.id,
    });
    if (!result.ok) return NextResponse.json({ error: result.message, code: result.code }, { status: result.status });

    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'customer_credit_adjusted',
      targetTable: 'customers',
      targetId: body.customer_id,
      payload: { amount: body.amount, note: body.note, balance_after: result.balance },
    });

    return NextResponse.json({ data: { balance: result.balance } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

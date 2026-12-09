import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCancelPolicy, planBookingCancel } from '@/lib/credits/credits-server';

const QuerySchema = z.object({ id: z.string().uuid() });

/**
 * What cancelling a booking from the portal would give the customer back
 * (cancellation policy, migration 202612090001). The portal calls it before a
 * staff cancel: `choice: true` means staff must pick "give back" or "keep".
 *
 * `choice` is false when the shop has no policy (package minutes then go back
 * automatically, as always) or the queue has nothing to give back.
 */
export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireAuthContext({
      roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'],
    });
    const shopId = profile.shop_id as string;
    const parsed = QuerySchema.safeParse({ id: new URL(req.url).searchParams.get('id') });
    if (!parsed.success) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    // Tenant check with the caller's own client (RLS) before the service role reads.
    const { data: booking } = await supabase
      .from('bookings')
      .select('id')
      .eq('id', parsed.data.id)
      .eq('shop_id', shopId)
      .maybeSingle();
    if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });

    const none = { choice: false, kind: null, credit_amount: 0, minutes: 0 };
    const policy = await getCancelPolicy(supabase, shopId);
    if (!policy.enabled) return NextResponse.json({ data: none });

    const plan = await planBookingCancel(createAdminClient(), { shopId, bookingId: parsed.data.id, actor: 'staff', staffRefund: true, policy });
    if (!plan) return NextResponse.json({ data: none });
    const { outcome, creditAmount } = plan.decision;
    if (outcome !== 'credit' && outcome !== 'credit_pending' && outcome !== 'package_refund') {
      return NextResponse.json({ data: none });
    }
    return NextResponse.json({
      data: {
        choice: true,
        kind: outcome,
        credit_amount: creditAmount,
        minutes: outcome === 'package_refund' ? plan.packageMinutes : 0,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

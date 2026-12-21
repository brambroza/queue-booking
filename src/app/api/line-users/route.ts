import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { escapePostgrestSearch } from '@/lib/utils/postgrest';
import { isMissingMemoNameError } from '@/lib/booking/customer-label';
import { mergeLineUserCustomers, type LineUserCustomerRow, type LineUserRow } from '@/lib/line/line-user-pick';

const QuerySchema = z.object({
  q: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Ids of this shop's LINE users whose customer record matches the search text
 * (name, nickname, memo name or phone). Retries without `memo_name` when that
 * column is not migrated yet.
 */
async function matchCustomerLineUserIds(admin: Admin, shopId: string, safeQ: string): Promise<string[]> {
  const run = (columns: string[]) =>
    admin
      .from('customers')
      .select('line_user_id')
      .eq('shop_id', shopId)
      .eq('is_deleted', false)
      .not('line_user_id', 'is', null)
      .or(columns.map((c) => `${c}.ilike.%${safeQ}%`).join(','))
      .limit(100);
  let { data, error } = await run(['full_name', 'nickname', 'memo_name', 'phone']);
  if (error && isMissingMemoNameError(error)) ({ data, error } = await run(['full_name', 'nickname', 'phone']));
  if (error) throw error;
  return [...new Set((data ?? []).map((c) => String(c.line_user_id)))];
}

/** Customer details of the given LINE users, newest row first; memo name optional. */
async function loadCustomersOf(admin: Admin, shopId: string, lineUserIds: string[]): Promise<LineUserCustomerRow[]> {
  if (!lineUserIds.length) return [];
  const run = (columns: string) =>
    admin
      .from('customers')
      .select(columns)
      .eq('shop_id', shopId)
      .eq('is_deleted', false)
      .in('line_user_id', lineUserIds)
      .order('updated_at', { ascending: false });
  let { data, error } = await run('line_user_id,full_name,nickname,memo_name,phone');
  if (error && isMissingMemoNameError(error)) ({ data, error } = await run('line_user_id,full_name,nickname,phone'));
  if (error) throw error;
  return (data ?? []) as unknown as LineUserCustomerRow[];
}

/**
 * GET /api/line-users?q=&limit= — light LINE-user search for staff pickers
 * (create-booking drawer). No `q` = the most recently active users. `q` matches
 * the LINE display name and the customer's name / nickname / memo name / phone.
 * Always scoped to the caller's shop.
 */
export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const shopId = profile.shop_id as string;
    const { searchParams } = new URL(req.url);
    const parsed = QuerySchema.safeParse({
      q: searchParams.get('q') ?? undefined,
      limit: searchParams.get('limit') ?? undefined,
    });
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'search_invalid') }, { status: 400 });
    const { limit } = parsed.data;
    const safeQ = escapePostgrestSearch(parsed.data.q);

    const admin = createAdminClient();
    let query = admin
      .from('line_users')
      .select('id,line_user_id,display_name,picture_url')
      .eq('shop_id', shopId)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(limit);

    if (safeQ) {
      const customerIds = await matchCustomerLineUserIds(admin, shopId, safeQ);
      const filters = [`display_name.ilike.%${safeQ}%`];
      if (customerIds.length) filters.push(`id.in.(${customerIds.join(',')})`);
      query = query.or(filters.join(','));
    }

    const { data: users, error } = await query;
    if (error) throw error;
    const rows = (users ?? []) as LineUserRow[];
    const customers = await loadCustomersOf(admin, shopId, rows.map((u) => u.id));

    return NextResponse.json({ data: mergeLineUserCustomers(rows, customers) });
  } catch (e) {
    console.error('[line_users_search_failed]', e);
    const status = getErrorStatus(e);
    return NextResponse.json({ error: status === 401 || status === 403 ? staffText(lang, 'forbidden') : staffText(lang, 'line_user_search_failed') }, { status });
  }
}

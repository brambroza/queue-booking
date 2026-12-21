import type { Lang } from '@/lib/i18n/types';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { applyNullableBranchScope, assertBranchWritable } from '@/lib/auth/branch-scope';
import { fnbMenuItemSchema } from '@/lib/fnb/schemas';
import { assertFnbPlan } from '@/lib/subscription/features';
import { subscriptionErrorResponse } from '@/lib/subscription/response';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { findForeignAssetUrl } from '@/lib/storage/shop-assets-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { readFnbOptions } from '@/lib/fnb/options-server';
import { getAutoBestsellerIds } from '@/lib/fnb/bestsellers-server';

const WRITE_ROLES = ['super_admin', 'shop_owner', 'branch_manager'] as const;

/**
 * Writes the "แนะนำ" / "ขายดี" badges of one item, apart from the item itself.
 *
 * The columns ship in migration 202611300001. Kept out of the main insert /
 * update so saving a menu item keeps working on a database where it has not
 * run; there the badges are simply not saved and, when the owner asked for one,
 * the caller gets a message to show.
 *
 * @returns A warning for the owner, or null when saved (or nothing to save).
 */
async function saveMenuBadges(
  supabase: Awaited<ReturnType<typeof requireAuthContext>>['supabase'],
  shopId: string,
  id: string,
  d: { is_recommended?: boolean; is_bestseller?: boolean },
  lang: Lang,
): Promise<string | null> {
  if (d.is_recommended === undefined && d.is_bestseller === undefined) return null;
  const { error } = await supabase
    .from('fnb_menu_items')
    .update({
      ...(d.is_recommended !== undefined ? { is_recommended: d.is_recommended } : {}),
      ...(d.is_bestseller !== undefined ? { is_bestseller: d.is_bestseller } : {}),
    })
    .eq('id', id)
    .eq('shop_id', shopId);
  if (!error) return null;
  console.error('[fnb_menu_badges_not_saved]', error.message);
  return d.is_recommended || d.is_bestseller ? staffText(lang, 'menu_badges_not_saved') : null;
}

/** Menu items of this shop, grouped order (category, sort_order, name). */
export async function GET(req: Request) {
  try {
    const { supabase, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const branchId = new URL(req.url).searchParams.get('branch_id');
    let query = supabase
      .from('fnb_menu_items')
      .select('*')
      .eq('shop_id', profile.shop_id)
      .eq('is_deleted', false)
      .order('category', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('item_name', { ascending: true });
    query = applyNullableBranchScope(query, branchScope, branchId);
    const { data, error } = await query.limit(500);
    if (error) throw error;

    // With "ติดป้ายขายดีอัตโนมัติ" on, mark the dishes that carry the badge
    // from sales, so the owner can see why a dish says "ขายดี" without having
    // ticked it. Same rule and same cache as the customer's menu.
    const rows = (data ?? []) as Array<{ id: string; active?: boolean } & Record<string, unknown>>;
    const options = await readFnbOptions(supabase, profile.shop_id as string);
    if (options.autoBestseller && rows.length > 0) {
      const auto = await getAutoBestsellerIds(
        createAdminClient(),
        profile.shop_id as string,
        rows.filter((r) => r.active !== false).map((r) => r.id),
        { top: options.bestsellerTop, days: options.bestsellerDays },
      );
      if (auto.size > 0) return NextResponse.json({ data: rows.map((r) => (auto.has(r.id) ? { ...r, auto_bestseller: true } : r)) });
    }
    return NextResponse.json({ data: rows });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/** Confirms the branch (if any) is a live branch of this shop. */
async function branchBelongsToShop(
  supabase: Awaited<ReturnType<typeof requireAuthContext>>['supabase'],
  shopId: string,
  branchId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from('branches')
    .select('id')
    .eq('id', branchId)
    .eq('shop_id', shopId)
    .eq('is_deleted', false)
    .maybeSingle();
  return Boolean(data);
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: [...WRITE_ROLES] });
    const shopId = profile.shop_id as string;
    await assertFnbPlan(supabase, shopId);

    const parsed = fnbMenuItemSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const d = parsed.data;
    if (d.image_url && findForeignAssetUrl([d.image_url], shopId)) {
      return NextResponse.json({ error: staffText(lang, 'image_invalid') }, { status: 400 });
    }
    const branchId = d.branch_id ?? null;
    assertBranchWritable(branchScope, branchId);
    if (branchId && !(await branchBelongsToShop(supabase, shopId, branchId))) {
      return NextResponse.json({ error: staffText(lang, 'branch_id_invalid') }, { status: 400 });
    }

    const { data, error } = await supabase
      .from('fnb_menu_items')
      .insert({
        company_id: profile.company_id,
        shop_id: shopId,
        branch_id: branchId,
        category: d.category,
        item_name: d.item_name,
        description: d.description ?? null,
        price: d.price,
        image_url: d.image_url ?? null,
        is_available: d.is_available,
        active: d.active,
        sort_order: d.sort_order,
        created_by: user.id,
        updated_by: user.id,
      })
      .select('id')
      .single();
    if (error) throw error;
    const warning = await saveMenuBadges(supabase, shopId, data.id as string, d, lang);
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'data_created',
      targetTable: 'fnb_menu_items',
      targetId: data.id as string,
      payload: { item_name: d.item_name, price: d.price },
    });
    return NextResponse.json({ data: { id: data.id }, ...(warning ? { warning } : {}) });
  } catch (e) {
    const paywall = subscriptionErrorResponse(e, lang);
    if (paywall) return paywall;
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: [...WRITE_ROLES] });
    const shopId = profile.shop_id as string;
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const id = typeof body?.id === 'string' ? body.id : '';
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    // Flipping "sold out" is a day-to-day action and stays allowed on a lapsed plan.
    const soldOutOnly = Object.keys(body ?? {}).every((k) => k === 'id' || k === 'is_available');
    if (!soldOutOnly) await assertFnbPlan(supabase, shopId);

    const { data: current } = await supabase
      .from('fnb_menu_items')
      .select('branch_id')
      .eq('id', id)
      .eq('shop_id', shopId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (!current) return NextResponse.json({ error: 'Menu item not found' }, { status: 404 });
    assertBranchWritable(branchScope, current.branch_id as string | null);

    if (soldOutOnly) {
      if (typeof body?.is_available !== 'boolean') return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
      const { error } = await supabase
        .from('fnb_menu_items')
        .update({ is_available: body.is_available, updated_by: user.id })
        .eq('id', id)
        .eq('shop_id', shopId);
      if (error) throw error;
      return NextResponse.json({ data: true });
    }

    const parsed = fnbMenuItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid payload' }, { status: 400 });
    }
    const d = parsed.data;
    if (d.image_url && findForeignAssetUrl([d.image_url], shopId)) {
      return NextResponse.json({ error: staffText(lang, 'image_invalid') }, { status: 400 });
    }
    const branchId = d.branch_id ?? null;
    assertBranchWritable(branchScope, branchId);
    if (branchId && !(await branchBelongsToShop(supabase, shopId, branchId))) {
      return NextResponse.json({ error: staffText(lang, 'branch_id_invalid') }, { status: 400 });
    }

    const { error } = await supabase
      .from('fnb_menu_items')
      .update({
        branch_id: branchId,
        category: d.category,
        item_name: d.item_name,
        description: d.description ?? null,
        price: d.price,
        image_url: d.image_url ?? null,
        is_available: d.is_available,
        active: d.active,
        sort_order: d.sort_order,
        updated_by: user.id,
      })
      .eq('id', id)
      .eq('shop_id', shopId);
    if (error) throw error;
    const warning = await saveMenuBadges(supabase, shopId, id, d, lang);
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'data_updated',
      targetTable: 'fnb_menu_items',
      targetId: id,
      payload: { item_name: d.item_name, price: d.price },
    });
    return NextResponse.json({ data: true, ...(warning ? { warning } : {}) });
  } catch (e) {
    const paywall = subscriptionErrorResponse(e, lang);
    if (paywall) return paywall;
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/** Soft delete. Past orders keep their own name/price snapshot. */
export async function DELETE(req: Request) {
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });
    const { data: current } = await supabase
      .from('fnb_menu_items')
      .select('branch_id')
      .eq('id', id)
      .eq('shop_id', profile.shop_id)
      .eq('is_deleted', false)
      .maybeSingle();
    if (!current) return NextResponse.json({ error: 'Menu item not found' }, { status: 404 });
    assertBranchWritable(branchScope, current.branch_id as string | null);

    const { error } = await supabase
      .from('fnb_menu_items')
      .update({ is_deleted: true, active: false, updated_by: user.id })
      .eq('id', id)
      .eq('shop_id', profile.shop_id);
    if (error) throw error;
    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

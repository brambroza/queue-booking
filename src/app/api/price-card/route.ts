import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { invalidateCache } from '@/lib/cache/kv';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { parseIntent } from '@/lib/intent/rule-based';
import { buildPriceCardModel, isPriceCardEmpty } from '@/lib/line/price-card';
import { isPriceCardEnabled, isPriceCardSchemaReady, loadPriceCardData } from '@/lib/line/price-card-server';

const PatchSchema = z.object({ enabled: z.boolean() });

type StoredButton = { action?: { type?: string; text?: string } };

/**
 * Whether the saved rich menu has a button that leads to the price card: the
 * `price_card` action, or a message button whose text the bot reads as a price
 * question (the "…& ราคา" buttons of the templates).
 *
 * @param config - `shops.rich_menu_config` as stored.
 */
function priceButtonKind(config: unknown): 'price_card' | 'message' | null {
  const buttons = (config as { buttons?: StoredButton[] } | null)?.buttons;
  if (!Array.isArray(buttons)) return null;
  if (buttons.some((b) => b?.action?.type === 'price_card')) return 'price_card';
  if (buttons.some((b) => b?.action?.type === 'message' && parseIntent(String(b.action.text ?? '')).intent === 'ask_price')) return 'message';
  return null;
}

/**
 * GET /api/price-card — the shop's price card as customers get it, for the
 * settings card on /portal/line-settings. Read-only, not cached: an owner who
 * just changed a price must see it at once.
 */
export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const shopId = profile.shop_id as string;
    const [{ data: shop, error }, enabled, ready, input] = await Promise.all([
      supabase.from('shops').select('name,auto_reply_enabled,rich_menu_config,line_rich_menu_id').eq('id', shopId).maybeSingle(),
      isPriceCardEnabled(supabase, shopId),
      isPriceCardSchemaReady(supabase, shopId),
      loadPriceCardData(supabase, shopId),
    ]);
    if (error) throw error;
    const model = buildPriceCardModel(input);
    const row = shop as { name?: string | null; auto_reply_enabled?: boolean | null; rich_menu_config?: unknown; line_rich_menu_id?: string | null } | null;
    return NextResponse.json({
      data: {
        enabled,
        ready,
        empty: isPriceCardEmpty(model),
        model,
        shop_name: row?.name ?? '',
        auto_reply_enabled: row?.auto_reply_enabled === true,
        price_button: priceButtonKind(row?.rich_menu_config),
        rich_menu_published: Boolean(row?.line_rich_menu_id),
      },
    });
  } catch (e) {
    console.error('[price_card_get_failed]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: staffText(lang, 'price_card_load_failed') }, { status: getErrorStatus(e) });
  }
}

/**
 * PATCH /api/price-card `{ enabled }` — switch the price card reply on or off.
 * Audit-logged; clears the cached card of the shop.
 */
export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, profile, user } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'price_card_bad_request') }, { status: 400 });
    const shopId = profile.shop_id as string;

    const before = await isPriceCardEnabled(supabase, shopId);
    const { error } = await supabase.from('shops').update({ price_card_enabled: parsed.data.enabled, updated_by: user.id }).eq('id', shopId);
    if (error) {
      // Column missing = migration 202612260001 not run yet.
      console.error('[price_card_patch_failed]', error.message);
      return NextResponse.json({ error: staffText(lang, 'price_card_not_ready'), code: 'price_card_not_ready' }, { status: 503 });
    }
    await invalidateCache([`price-card:${shopId}`]);
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'price_card_reply_changed',
      targetTable: 'shops',
      targetId: shopId,
      payload: { before: { price_card_enabled: before }, after: { price_card_enabled: parsed.data.enabled } },
    });
    return NextResponse.json({ data: { enabled: parsed.data.enabled } });
  } catch (e) {
    console.error('[price_card_patch_failed]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: staffText(lang, 'price_card_bad_request') }, { status: getErrorStatus(e) });
  }
}

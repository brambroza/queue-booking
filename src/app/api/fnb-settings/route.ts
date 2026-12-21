import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { assertFnbPlan } from '@/lib/subscription/features';
import { subscriptionErrorResponse } from '@/lib/subscription/response';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { getShopPaymentConfig } from '@/lib/payments/settings';
import { fnbOptionsPatchSchema } from '@/lib/fnb/schemas';
import { getFnbAccessWithOptions, readFnbOptions } from '@/lib/fnb/options-server';
import { isFnbPaymentLinkReady } from '@/lib/fnb/payments-server';
import { resolveCustomerLiffUrl } from '@/lib/line/liff-url';
import { emenuSignColor } from '@/lib/fnb/emenu-sign';

/**
 * F&B availability for this shop: plan gate, owner switch and the effective
 * result, plus the optional switches (pre-order, pickup, pay in LIFF) as the
 * owner left them (`options`) and as they are in effect (`effective`), and
 * the e-menu link the shop hands to customers (`emenu_url`).
 */
export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const shopId = profile.shop_id as string;
    const [access, payment, shopRow, themeRow] = await Promise.all([
      getFnbAccessWithOptions(supabase, shopId),
      getShopPaymentConfig(supabase, shopId).catch(() => null),
      supabase.from('shops').select('shop_key,name,logo_url,liff_id,liff_id_login_shop').eq('id', shopId).maybeSingle(),
      // The theme column ships in 202612030001: read apart, a missing column only loses the colour.
      supabase.from('shops').select('liff_theme').eq('id', shopId).maybeSingle(),
    ]);
    const shop = (shopRow.data ?? null) as { shop_key?: string | null; name?: string | null; logo_url?: string | null; liff_id?: string | null; liff_id_login_shop?: string | null } | null;
    const theme = themeRow.error ? null : ((themeRow.data as { liff_theme?: { color?: unknown } | null } | null)?.liff_theme ?? null);
    const emenuUrl =
      resolveCustomerLiffUrl({
        shopKey: shop?.shop_key,
        liffId: shop?.liff_id,
        liffIdLoginShop: shop?.liff_id_login_shop,
        tab: 'menu',
        appUrl: process.env.NEXT_PUBLIC_APP_URL,
      }) ?? null;
    return NextResponse.json({
      data: {
        fnb_enabled: access.switchOn,
        plan_allowed: access.planAllowed,
        enabled: access.enabled,
        plan_code: access.planCode,
        options: access.storedOptions,
        effective: access.options,
        /** In-LIFF food payment needs the shop's PromptPay id. */
        promptpay_ready: Boolean(payment?.promptpayId),
        /** Link to the e-menu page; null when the shop has neither a LIFF ID nor an app URL to build it from. */
        emenu_url: emenuUrl,
        /** False = a plain web link (no LIFF ID set): it opens outside LINE's LIFF, where customers cannot order. */
        emenu_url_is_liff: Boolean(emenuUrl?.startsWith('https://liff.line.me/')),
        /** For the printable table sign: shop name, logo (https only) and theme colour. */
        emenu_sign: {
          shop_key: shop?.shop_key ?? null,
          shop_name: shop?.name ?? '',
          logo_url: shop?.logo_url && shop.logo_url.startsWith('https://') ? shop.logo_url : null,
          color: emenuSignColor(theme?.color),
        },
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/**
 * Turn F&B ordering, or one of its optional switches, on or off. Turning
 * anything off is always allowed (a shop whose plan lapsed must still be able
 * to stop it); turning anything on needs Professional+.
 *
 * The optional switches depend on each other, and the checks run against the
 * stored value merged with this request: pickup needs a pickup service, paying
 * in LIFF needs the shop's PromptPay id, "must prepay" needs paying in LIFF,
 * and ordering right after booking needs pre-order or pickup.
 */
export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner'] });
    const parsed = fnbOptionsPatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
    const shopId = profile.shop_id as string;
    const input = parsed.data;

    const turnsOn =
      input.fnb_enabled === true ||
      input.fnb_preorder_enabled === true ||
      input.fnb_pickup_enabled === true ||
      input.fnb_pay_enabled === true ||
      input.fnb_preorder_require_prepay === true ||
      input.fnb_photo_menu_enabled === true ||
      input.fnb_order_at_booking_enabled === true ||
      input.fnb_auto_bestseller_enabled === true;
    if (turnsOn) await assertFnbPlan(supabase, shopId);

    const update: Record<string, unknown> = {};
    if (input.fnb_enabled !== undefined) update.fnb_enabled = input.fnb_enabled;

    const touchesOptions = Object.keys(input).some((k) => k !== 'fnb_enabled' && input[k as keyof typeof input] !== undefined);
    if (touchesOptions) {
      const stored = await readFnbOptions(supabase, shopId);
      const next = {
        preorderEnabled: input.fnb_preorder_enabled ?? stored.preorderEnabled,
        pickupEnabled: input.fnb_pickup_enabled ?? stored.pickupEnabled,
        pickupServiceId: input.fnb_pickup_service_id !== undefined ? input.fnb_pickup_service_id : stored.pickupServiceId,
        payEnabled: input.fnb_pay_enabled ?? stored.payEnabled,
        requirePrepay: input.fnb_preorder_require_prepay ?? stored.requirePrepay,
      };

      if (input.fnb_pickup_service_id) {
        const { data: service } = await supabase
          .from('services')
          .select('id')
          .eq('id', input.fnb_pickup_service_id)
          .eq('shop_id', shopId)
          .eq('is_deleted', false)
          .maybeSingle();
        if (!service) return NextResponse.json({ error: staffText(lang, 'pickup_service_missing') }, { status: 400 });
      }
      if (next.pickupEnabled && !next.pickupServiceId) {
        return NextResponse.json({ error: staffText(lang, 'pickup_service_required') }, { status: 400 });
      }
      if (input.fnb_pay_enabled === true) {
        // Without the link secret the customer would get a QR that does not load.
        if (!isFnbPaymentLinkReady()) {
          console.error('[fnb_settings] PAYMENT_LINK_SECRET is not set — in-LIFF food payment cannot be turned on');
          return NextResponse.json({ error: staffText(lang, 'fnb_pay_not_migrated') }, { status: 503 });
        }
        const payment = await getShopPaymentConfig(supabase, shopId).catch(() => null);
        if (!payment?.promptpayId) {
          return NextResponse.json({ error: staffText(lang, 'fnb_pay_needs_promptpay') }, { status: 400 });
        }
      }
      // Ordering right after booking opens the pre-order menu, so one kind of pre-order must be on.
      if (input.fnb_order_at_booking_enabled === true && !next.preorderEnabled && !(next.pickupEnabled && next.pickupServiceId)) {
        return NextResponse.json({ error: staffText(lang, 'fnb_needs_preorder') }, { status: 400 });
      }
      // "Must prepay" without a way to pay would block every pre-order.
      if (next.requirePrepay && !next.payEnabled) {
        if (input.fnb_preorder_require_prepay === true) {
          return NextResponse.json({ error: staffText(lang, 'fnb_needs_pay') }, { status: 400 });
        }
        next.requirePrepay = false;
        update.fnb_preorder_require_prepay = false;
      }

      if (input.fnb_preorder_enabled !== undefined) update.fnb_preorder_enabled = input.fnb_preorder_enabled;
      if (input.fnb_pickup_enabled !== undefined) update.fnb_pickup_enabled = input.fnb_pickup_enabled;
      if (input.fnb_pickup_service_id !== undefined) update.fnb_pickup_service_id = input.fnb_pickup_service_id;
      if (input.fnb_pay_enabled !== undefined) update.fnb_pay_enabled = input.fnb_pay_enabled;
      if (input.fnb_preorder_require_prepay !== undefined) update.fnb_preorder_require_prepay = next.requirePrepay;
      if (input.fnb_preorder_lead_minutes !== undefined) update.fnb_preorder_lead_minutes = input.fnb_preorder_lead_minutes;
      // Display only: no dependency on the other switches.
      if (input.fnb_photo_menu_enabled !== undefined) update.fnb_photo_menu_enabled = input.fnb_photo_menu_enabled;
      if (input.fnb_order_at_booking_enabled !== undefined) update.fnb_order_at_booking_enabled = input.fnb_order_at_booking_enabled;
      if (input.fnb_auto_bestseller_enabled !== undefined) update.fnb_auto_bestseller_enabled = input.fnb_auto_bestseller_enabled;
      if (input.fnb_bestseller_top !== undefined) update.fnb_bestseller_top = input.fnb_bestseller_top;
      if (input.fnb_bestseller_days !== undefined) update.fnb_bestseller_days = input.fnb_bestseller_days;
      // Pickup cannot stay on without its service.
      if (input.fnb_pickup_service_id === null && stored.pickupEnabled && input.fnb_pickup_enabled === undefined) update.fnb_pickup_enabled = false;
    }

    const { error } = await supabase
      .from('shops')
      .update({ ...update, updated_by: user.id })
      .eq('id', shopId);
    if (error) {
      console.error('[fnb_settings_update_failed]', error.message);
      // 42703 = column missing: the optional switches ship in migrations 202611300001 and 202612040001.
      const notMigrated = touchesOptions && (error.code === '42703' || error.code === 'PGRST204');
      return NextResponse.json(
        { error: notMigrated ? staffText(lang, 'option_not_ready') : staffText(lang, 'settings_save_failed') },
        { status: notMigrated ? 503 : 400 },
      );
    }
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'data_updated',
      targetTable: 'shops',
      targetId: shopId,
      payload: update,
    });
    return NextResponse.json({ data: update });
  } catch (e) {
    const paywall = subscriptionErrorResponse(e, lang);
    if (paywall) return paywall;
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

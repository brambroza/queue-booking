import { apiError } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopCached, type ResolvedShop } from '@/lib/line/shop-resolver';
import { cached } from '@/lib/cache/kv';
import { clientIp, hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';
import { PUBLIC_CACHE_HEADERS } from '@/lib/cache/http';
import { getShopPaymentConfig, toPublicPaymentInfo } from '@/lib/payments/settings';
import { isBookingEchoEnabled } from '@/lib/line/booking-echo';
import { isLineDeliveryPausedCached } from '@/lib/line/quota-server';
import { getLiffBookingHints, isLiffPackagesAlwaysShown, isMultiSlotEnabled, isOneBookingPerDay, isResourceCapacityVisible, isResourceChoiceRequired, isServiceDurationVisible } from '@/lib/booking/display-settings';
import { getShopBookingWindows, resolveMaxBookingDate, resolveMinBookingDate } from '@/lib/booking/booking-window';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import { getFnbAccessWithOptions } from '@/lib/fnb/options-server';
import { FNB_OPTIONS_OFF } from '@/lib/fnb/options';
import { getShopReleaseTimes } from '@/lib/booking/booking-release';
import { loadShopPricingForMeta } from '@/lib/pricing/pricing-server';
import { loadShopPackagesPublic, shopUsesPackages } from '@/lib/packages/packages-server';
import { getCancelPolicy } from '@/lib/credits/credits-server';

/** Seconds the assembled payload is reused. Owner edits show up within this (plus the CDN window). */
const META_TTL_SECONDS = 30;

export async function GET(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const admin = createAdminClient();
  if (!(await hitRateLimit(admin, 'liffRead', clientIp(req)))) return tooManyRequests(lang);
  const shop = await resolveShopCached(admin, shopKey);

  if (!shop) return apiError(lang, 'shop_not_found', 404);

  // Every LIFF open and refresh lands here; without the cache one page load was
  // about 13 queries. The payload holds no per-customer data.
  const data = await cached(`meta:${shop.id}`, { ttlSeconds: META_TTL_SECONDS }, () => loadMeta(admin, shop));
  return NextResponse.json({ data }, { headers: PUBLIC_CACHE_HEADERS.meta });
}

async function loadMeta(admin: ReturnType<typeof createAdminClient>, shop: ResolvedShop) {
  // Photos, floor/zone and the branch venue map let the customer recognise the
  // court / room they liked last time (columns from migration 202609210001).
  // `price` is needed so LIFF can tell whether a booking costs anything and
  // therefore whether to show the payment method picker at all.
  const [
    { data: branches, error: branchesError },
    { data: services, error: servicesError },
    { data: resources, error: resourcesError },
    paymentConfig,
    bookingEchoEnabled,
    showServiceDuration,
    oneBookingPerDay,
    multiSlotEnabled,
    requireResourceChoice,
    showResourceCapacity,
    bookingWindows,
    fnbAccess,
    releaseTimes,
    lineDeliveryPaused,
    pricing,
    packagesEnabled,
    packagesAlwaysShown,
    liffHints,
  ] = await Promise.all([
    admin.from('branches').select('id,branch_name,layout_image_url').eq('shop_id', shop.id).eq('active', true).eq('is_deleted', false),
    admin.from('services').select('id,service_name,duration_minutes,price,image_url,booking_mode,min_duration_minutes,max_duration_minutes').eq('shop_id', shop.id).eq('active', true).eq('is_deleted', false),
    admin
      .from('booking_resources')
      .select('id,branch_id,resource_name,resource_code,resource_type,capacity,unit_price,service_ids,image_urls,floor,zone,description')
      .eq('shop_id', shop.id)
      .eq('active', true)
      .eq('is_deleted', false)
      .order('resource_name', { ascending: true }),
    getShopPaymentConfig(admin, shop.id),
    isBookingEchoEnabled(admin, shop.id),
    isServiceDurationVisible(admin, shop.id),
    isOneBookingPerDay(admin, shop.id),
    isMultiSlotEnabled(admin, shop.id),
    isResourceChoiceRequired(admin, shop.id),
    isResourceCapacityVisible(admin, shop.id),
    // Read apart from the branch select above so the page still loads on a
    // database where migration 202609290002 has not run.
    getShopBookingWindows(admin, shop.id),
    // Plan AND owner switch; false on any failure so the booking page never breaks.
    getFnbAccessWithOptions(admin, shop.id).catch(() => ({ enabled: false, options: FNB_OPTIONS_OFF })),
    // Defensive read: {} before migration 202610220001.
    getShopReleaseTimes(admin, shop.id),
    // True while the shop's LINE OA is out of monthly push quota (202611110001);
    // LIFF then tells the customer to rely on the screen, not the chat.
    isLineDeliveryPausedCached(admin, shop.id),
    // Time-range prices + consecutive discount per service (Professional+);
    // {} = plain prices, exactly as before 202611160002.
    loadShopPricingForMeta(admin, shop.id),
    // LIFF calls /packages only when this is true (no extra load for other shops).
    shopUsesPackages(admin, shop.id),
    // Owner switch on /portal/packages: show "แพ็กเกจของฉัน" even when empty.
    isLiffPackagesAlwaysShown(admin, shop.id),
    // Helper text under the time grid the shop may hide (all shown before 202611160005).
    getLiffBookingHints(admin, shop.id),
  ]);

  // Thrown, not returned empty: a failed read must not be cached as "no branches".
  const loadError = branchesError ?? servicesError ?? resourcesError;
  if (loadError) throw new Error(`meta lookup failed: ${loadError.message}`);

  // Resolved here with the server's Bangkok date, so the LIFF date picker's
  // maximum agrees with what /slots and /book will accept.
  const today = toBangkokStamp(new Date()).date;
  const branchesWithWindow = (branches ?? []).map((b) => ({
    ...b,
    max_booking_date: resolveMaxBookingDate(today, bookingWindows.get(String(b.id))),
    // First bookable date when later than today; null = from today.
    min_booking_date: resolveMinBookingDate(today, bookingWindows.get(String(b.id))),
    // Waiting room: LIFF counts down to this and calls nothing before it.
    booking_release_at: releaseTimes[String(b.id)] ?? null,
  }));

  // Catalog + payee for the LIFF package section, shop-level so it rides this
  // cache; per-customer packages come with /me. Nothing is read for shops
  // that never set packages up.
  // Cancellation policy (202612090001): off before the migration / unless the owner switched it on.
  const cancelPolicy = await getCancelPolicy(admin, shop.id);

  const packagesOn = packagesEnabled || packagesAlwaysShown;
  const packages = packagesOn ? await loadShopPackagesPublic(admin, shop.id, packagesAlwaysShown) : null;

  return {
    // `one_booking_per_day` lets the LIFF warn before the customer picks a
    // slot; the server still enforces it on /book.
    shop: {
      ...shop,
      booking_echo_enabled: bookingEchoEnabled,
      show_service_duration: showServiceDuration,
      one_booking_per_day: oneBookingPerDay,
      multi_slot_enabled: multiSlotEnabled,
      // Hides the "ไม่ระบุ" resource option; /book enforces it too.
      require_resource_choice: requireResourceChoice,
      // Cancel at least N hours before the queue to get credit / package minutes
      // back; null = no policy. LIFF shows the terms, /cancel-booking enforces them.
      cancel_policy: cancelPolicy.enabled ? { cutoff_hours: cancelPolicy.cutoffHours } : null,
      // Hides "N ที่นั่ง" on LIFF resource cards (display only).
      show_resource_capacity: showResourceCapacity,
      fnb_enabled: fnbAccess.enabled,
      // Optional F&B switches (202611300001); all false unless the owner turned them on.
      fnb_preorder_enabled: fnbAccess.options.preorderEnabled,
      fnb_pickup_enabled: fnbAccess.options.pickupEnabled,
      fnb_pickup_service_id: fnbAccess.options.pickupServiceId,
      fnb_pay_enabled: fnbAccess.options.payEnabled,
      fnb_preorder_require_prepay: fnbAccess.options.requirePrepay,
      fnb_preorder_lead_minutes: fnbAccess.options.leadMinutes,
      fnb_photo_menu_enabled: fnbAccess.options.photoMenu,
      // 202612040001: open the pre-order menu right after a booking is confirmed.
      fnb_order_at_booking_enabled: fnbAccess.options.orderAtBooking,
      line_delivery_paused: lineDeliveryPaused,
      packages_enabled: packagesEnabled || packagesAlwaysShown,
      // Display only: hide helper lines under the LIFF time grid.
      liff_show_multi_pick_hint: liffHints.multi_pick_hint,
      liff_show_price_bands: liffHints.price_bands,
      liff_show_consecutive_discount: liffHints.consecutive_discount,
    },
    branches: branchesWithWindow,
    services: services ?? [],
    resources: resources ?? [],
    payment: toPublicPaymentInfo(paymentConfig),
    pricing,
    packages,
  };
}

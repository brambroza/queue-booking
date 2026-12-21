import { apiCallerError, apiError, apiText } from '@/lib/i18n/api-error';
import type { Lang } from '@/lib/i18n/types';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { createAdminClient } from '@/lib/supabase/admin';
import { resolveShopCached, type ResolvedShop } from '@/lib/line/shop-resolver';
import { pushMessage } from '@/lib/line/client';
import { bookingConfirmFlex } from '@/lib/line/messages';
import { packBookingMessages } from '@/lib/line/booking-delivery';
import { refreshLineQuota } from '@/lib/line/quota-server';
import { claimBookingDelivery, releaseBookingDelivery } from '@/lib/line/booking-messages-server';
import { assertQuotaForState, getSubscriptionState, SubscriptionInactiveError, SubscriptionQuotaError } from '@/lib/subscription/enforcement';
import { excludeFromQuota, getQuotaExcludedServiceId } from '@/lib/subscription/usage';
import { quotaBounds, quotaPeriodKey } from '@/lib/subscription/billing-cycle';
import { safeNotifyQuotaExceeded, safeNotifyQuotaThreshold } from '@/lib/subscription/quota-alerts-server';
import { createNotification } from '@/lib/notifications/createNotification';
import { resolvePaymentForBooking, type PaymentBankInfo, type PaymentDeeplinkInfo } from '@/lib/payments/resolve';
import { cardDateLabel } from '@/lib/line/messages-date';
import { safeSyncBookingToGoogleCalendar } from '@/lib/google-calendar/sync';
import { safeRecordAutomationConversion } from '@/lib/automation/record-conversion';
import { resourceBusyMessage, resourceTypeLabel } from '@/lib/booking/resource-types';
import { resourceServesService, resourceServiceMismatchMessage } from '@/lib/booking/resource-service-link';
import { NICKNAME_MAX, normalizeNicknameInput } from '@/lib/booking/customer-label';
import { BANK_CODES, BANK_PROVIDERS, PAYMENT_METHODS } from '@/types/db';
import { detectOmisePlatform, isBankAppMethod } from '@/lib/payments/mobile-banking/banks';
import { resolveInitialBookingStatus } from '@/lib/booking/status-flow';
import { shouldHoldForPayment } from '@/lib/payments/payment-hold';
import { holdBookingsForPayment } from '@/lib/payments/payment-hold-server';
import { isSlotPast, SLOT_PAST_CODE, slotPastMessage } from '@/lib/booking/slot-time';
import { weekdayOf } from '@/lib/dashboard/date-range';
import { isSlotOffered, loadRulesOnlyWindows, roundStarts, SLOT_NOT_OFFERED_CODE, slotNotOfferedMessage } from '@/lib/booking/rules-only';
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import {
  BOOKING_WINDOW_CODE,
  bookingWindowMessage,
  bookingWindowStartMessage,
  getBranchBookingWindow,
  isBeyondBookingWindow,
  isBeforeBookingWindow,
  resolveMaxBookingDate,
  resolveMinBookingDate,
} from '@/lib/booking/booking-window';
import { isMultiSlotEnabled, isOneBookingPerDay, isResourceChoiceRequired } from '@/lib/booking/display-settings';
import { RESOURCE_REQUIRED_CODE, eligibleResourcesFor, isResourceChoiceMissing, resourceRequiredMessage } from '@/lib/booking/resource-choice';
import { DAILY_LIMIT_CODE, DAILY_LIMIT_FREE_STATUSES, dailyLimitMessage, isDailyLimitDbError } from '@/lib/booking/daily-limit';
import { SLOT_FULL_CODE, countSlotBookings, fetchSlotCapacity, isSlotFull, isSlotFullDbError, slotFullMessage } from '@/lib/booking/slot-capacity';
import {
  MULTI_SLOT_NEEDS_RESOURCE_CODE,
  multiSlotNeedsResourceMessage,
  MULTI_SLOT_UNAVAILABLE_CODE,
  MAX_SLOTS_PER_BOOKING,
  MAX_SLOTS_PER_ORDER,
  MULTI_PICK_INVALID_CODE,
  normalizePickedTimes,
  picksOverlap,
  bookingEndTime,
  bookingTimeLabel,
  consecutiveSlotsOpen,
  isSlotCountAllowed,
  multiSlotUnavailableMessage,
  slotUnitMinutes,
  type GridSlot,
} from '@/lib/booking/multi-slot';
import { resolveLiffCaller } from '@/lib/line/liff-identity';
import { clientIp, hitRateLimit, liffSubject, tooManyRequests } from '@/lib/security/rate-limit';
import { acquireSeat, claimIdempotencyKey, settleIdempotencyKey } from '@/lib/security/request-guard';
import { cached, invalidateCache } from '@/lib/cache/kv';
import { getShopReleaseTimes, isReleased, NOT_RELEASED_CODE, notReleasedMessage } from '@/lib/booking/booking-release';
import { quoteOrder, toStoredBreakdown } from '@/lib/pricing/quote';
import { loadServicePricing } from '@/lib/pricing/pricing-server';
import { planPackageCharge, redeemPackage, type PackagePlan } from '@/lib/packages/packages-server';
import { getCancelPolicy, getCustomerCreditBalance, redeemCredit } from '@/lib/credits/credits-server';
import { allocateCredit, cancelPolicyNotice } from '@/lib/booking/cancel-policy';

const bookSchema = z
  .object({
    branch_id: z.string().uuid(),
    service_id: z.string().uuid(),
    booking_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/),
    // A LINE display name can legitimately be a single character, so length is
    // only there to reject blank names.
    customer_name: z.string().trim().min(1).max(120),
    customer_phone: z.string().trim().min(8).max(20).regex(/^[0-9+\-\s()]+$/),
    /** Optional ชื่อเล่น saved on the customer profile; omitted = keep the stored one. */
    nickname: z.string().max(NICKNAME_MAX).optional(),
    line_user_id: z.string().max(64).optional(),
    /** LIFF ID token; required with `line_user_id` when tokens are enforced. */
    id_token: z.string().max(4096).optional(),
    party_size: z.coerce.number().int().min(1).max(200).optional(),
    resource_id: z.string().uuid().optional(),
    /** Consecutive slots in one booking; >1 only for `flexible_duration` services with a resource. */
    slot_count: z.coerce.number().int().min(1).max(MAX_SLOTS_PER_BOOKING).optional(),
    /**
     * Every start time the customer picked (incl. `start_time`); one queue is
     * created per time. Needs `shops.multi_slot_enabled`.
     */
    start_times: z
      .array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/))
      .min(1)
      .max(MAX_SLOTS_PER_ORDER)
      .optional(),
    payment_method: z.enum(PAYMENT_METHODS).optional(),
    /**
     * Pay with one of the caller's prepaid hour packages (`customer_packages.id`)
     * instead of money. Needs a verified LINE identity; ignored payment method.
     */
    customer_package_id: z.string().uuid().optional(),
    /**
     * Pay with the caller's store credit first (credit from queues cancelled in
     * time); the rest, if any, goes through the normal payment. Needs a verified
     * LINE identity; ignored together with a package.
     */
    use_credit: z.boolean().optional(),
    /** Which bank app to open; required with `bank_deeplink` / `omise_mobile_banking`, ignored otherwise. */
    bank_provider: z.enum(BANK_CODES).optional(),
    /** One per press of "ยืนยันจอง": a double tap or client retry replays the first result. */
    idempotency_key: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
    /**
     * True when the LIFF client will send the "ยืนยันคิว …" echo into the chat
     * right after this call. The webhook then answers that echo with the
     * confirmation + payment cards as a free reply, so this route sends no push.
     */
    will_echo: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (isBankAppMethod(value.payment_method) && !value.bank_provider) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bank_provider'], message: 'bank_provider is required' });
    }
    // Direct bank APIs exist for two banks only.
    if (value.payment_method === 'bank_deeplink' && value.bank_provider && !(BANK_PROVIDERS as readonly string[]).includes(value.bank_provider)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['bank_provider'], message: 'bank not supported for bank_deeplink' });
    }
  });

/** Fields of the booking form that have a customer-readable label (`api.field_<name>`). */
const LABELLED_FIELDS = new Set([
  'customer_name',
  'customer_phone',
  'nickname',
  'booking_date',
  'start_time',
  'branch_id',
  'service_id',
  'resource_id',
  'payment_method',
  'bank_provider',
  'slot_count',
  'start_times',
]);

/**
 * 400 naming the first field a customer got wrong. A bare "Invalid payload"
 * leaves them (and support) with no idea which box to fix, but the raw Zod
 * message must not reach the response body either.
 * @param lang Request language.
 * @param path First path segment of the Zod issue.
 * @param code Response code; `invalid_field` (with `field`) unless the caller has a more specific one.
 */
function invalidFieldResponse(lang: Lang, path: PropertyKey | undefined, code?: string): NextResponse {
  if (typeof path === 'string' && LABELLED_FIELDS.has(path)) {
    return apiError(lang, 'invalid_field', 400, {
      code: code ?? 'invalid_field',
      params: { label: apiText(lang, `field_${path}`) },
      extra: { field: path },
    });
  }
  return apiError(lang, 'booking_incomplete', 400, code ? { code } : {});
}

export async function POST(req: Request, { params }: { params: Promise<{ shopKey: string }> }) {
  const lang = langFromRequest(req);
  const { shopKey } = await params;
  const parsed = bookSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return invalidFieldResponse(lang, parsed.error.issues[0]?.path[0]);
  }

  const admin = createAdminClient();
  // Per LINE session plus a loose per-IP ceiling (carrier CGNAT shares IPs).
  if (!(await hitRateLimit(admin, 'liffIp', clientIp(req)))) return tooManyRequests(lang);
  if (!(await hitRateLimit(admin, 'book', liffSubject(req, parsed.data.id_token)))) return tooManyRequests(lang);

  const shop = await resolveShopCached(admin, shopKey);
  if (!shop) return apiError(lang, 'shop_not_found', 404);

  // Waiting room: refused before any customer / slot lookup.
  const releaseAt = (await cached(`release:${shop.id}`, { ttlSeconds: 15 }, () => getShopReleaseTimes(admin, shop.id)))[parsed.data.branch_id];
  if (releaseAt && !isReleased(releaseAt, Date.now())) {
    return NextResponse.json({ error: notReleasedMessage(releaseAt, lang), code: NOT_RELEASED_CODE, release_at: releaseAt }, { status: 400 });
  }

  const idempotencyKey = parsed.data.idempotency_key ? `book:${shop.id}:${parsed.data.idempotency_key}` : null;
  if (idempotencyKey) {
    const claim = await claimIdempotencyKey(idempotencyKey);
    if (claim.state === 'done') return NextResponse.json(claim.response);
    if (claim.state === 'pending') {
      return apiError(lang, 'book_in_progress', 409, { code: BUSY_CODE, extra: { retry_after: 3 } });
    }
  }

  // At a booking rush only a few inserts per shop run at once; the rest are told
  // to retry in a moment instead of piling connections onto the database.
  const seat = await acquireSeat(`book:${shop.id}`, MAX_CONCURRENT_BOOKINGS_PER_SHOP);
  if (!seat) {
    if (idempotencyKey) await settleIdempotencyKey(idempotencyKey, null);
    return busyResponse(lang);
  }

  let response: NextResponse;
  try {
    response = await createBooking(req, shopKey, parsed.data, admin, shop);
  } catch (error) {
    if (idempotencyKey) await settleIdempotencyKey(idempotencyKey, null);
    throw error;
  } finally {
    await seat.release();
  }

  if (response.ok) {
    // The grid other customers see must not keep offering what was just taken.
    void invalidateCache([`slots:${shop.id}:${parsed.data.branch_id}:${parsed.data.service_id}:${parsed.data.booking_date}:*`]);
  }
  if (idempotencyKey) await settleIdempotencyKey(idempotencyKey, response.ok ? await response.clone().json() : null);
  return response;
}

/**
 * Text of a package / credit refusal: the `api.<code>` wording in the request
 * language when the code is one the customer can act on, else the helper's own message.
 * @param lang Request language.
 * @param code Code returned by the package / credit helper.
 * @param fallback The helper's Thai message.
 */
function codedText(lang: Lang, code: string, fallback: string): string {
  return CUSTOMER_CODES.has(code) ? apiText(lang, code) : fallback;
}

/** Package / credit refusal codes that have a customer wording in the `api` dictionary. */
const CUSTOMER_CODES = new Set(['package_not_covered', 'package_insufficient', 'package_unavailable', 'credit_insufficient', 'credit_unavailable']);

/** Bookings of one shop allowed in flight at once (across instances when Redis is set). */
const MAX_CONCURRENT_BOOKINGS_PER_SHOP = 20;
const BUSY_CODE = 'busy';

/**
 * 503 telling the client to retry by itself in a moment.
 * @param lang Request language.
 */
function busyResponse(lang: Lang) {
  return apiError(lang, 'busy', 503, { code: BUSY_CODE, extra: { retry_after: 2 }, headers: { 'Retry-After': '2' } });
}

type BookInput = z.infer<typeof bookSchema>;

async function createBooking(
  req: Request,
  shopKey: string,
  input: BookInput,
  admin: ReturnType<typeof createAdminClient>,
  shop: ResolvedShop,
): Promise<NextResponse> {
  const lang = langFromRequest(req);

  // A LINE identity ties the booking to a customer's history and receives
  // LINE pushes, so it must be proven. A booking without one is still allowed.
  let verifiedLineUserId: string | null = null;
  if (input.line_user_id || input.id_token) {
    const caller = await resolveLiffCaller(admin, shop.id, input.line_user_id, input.id_token);
    if (!caller.ok) return apiCallerError(lang, caller);
    verifiedLineUserId = caller.lineUserId;
  }
  const payload = { ...input, line_user_id: verifiedLineUserId ?? undefined };

  // The LIFF greys these out, but a grid left open past the hour (or a forged
  // request) still reaches here. Same rule as /slots, same Bangkok clock.
  const now = toBangkokStamp(new Date());
  // One queue per picked time; the earliest is the "main" queue that carries
  // the payment for all of them.
  const pickedTimes = normalizePickedTimes([payload.start_time, ...(payload.start_times ?? [])]);
  if (pickedTimes.length === 0) return invalidFieldResponse(lang, 'start_time');
  if (pickedTimes.length > MAX_SLOTS_PER_ORDER) {
    return apiError(lang, 'max_slots', 400, { code: MULTI_PICK_INVALID_CODE, params: { max: MAX_SLOTS_PER_ORDER } });
  }
  const multiPick = pickedTimes.length > 1;
  if (pickedTimes.some((time) => isSlotPast({ date: payload.booking_date, time }, now))) {
    return NextResponse.json({ error: slotPastMessage(lang), code: SLOT_PAST_CODE }, { status: 400 });
  }

  // The LIFF date picker stops at the branch's last bookable date, but a
  // forged request does not. Same helper as /slots.
  const bookingWindow = await getBranchBookingWindow(admin, shop.id, payload.branch_id);
  const minDate = resolveMinBookingDate(now.date, bookingWindow);
  const maxDate = resolveMaxBookingDate(now.date, bookingWindow);
  if (minDate && isBeforeBookingWindow(payload.booking_date, minDate)) {
    return NextResponse.json({ error: bookingWindowStartMessage(minDate, maxDate, lang), code: BOOKING_WINDOW_CODE }, { status: 400 });
  }
  if (maxDate && isBeyondBookingWindow(payload.booking_date, maxDate)) {
    return NextResponse.json({ error: bookingWindowMessage(maxDate, lang), code: BOOKING_WINDOW_CODE }, { status: 400 });
  }

  // The plan decides which bookings count: its payment cycle, or the calendar month.
  const quotaState = await getSubscriptionState(shop.id);
  const bounds = quotaBounds(payload.booking_date, quotaState.quotaAnchorDay);
  if (!bounds) return invalidFieldResponse(lang, 'booking_date');
  // null for every shop unless a super_admin excluded pickup bookings from its
  // quota; cached so a booking rush does not add reads.
  const quotaExcludedServiceId = await cached(`quota-excluded:${shop.id}`, { ttlSeconds: 60 }, async () => ({ id: await getQuotaExcludedServiceId(shop.id) }))
    .then((v) => v.id)
    .catch(() => null);
  const { count: monthlyCount, error: monthlyError } = await excludeFromQuota(
    admin
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('shop_id', shop.id)
      .eq('is_deleted', false)
      .gte('booking_date', bounds.from)
      .lte('booking_date', bounds.to),
    quotaExcludedServiceId,
  );
  // A failed count must not read as "0 used" — that silently disables the quota.
  if (monthlyError) {
    console.error('[public/book] monthly quota count failed', monthlyError.message);
    return apiError(lang, 'book_unavailable', 500);
  }

  // The quota belongs to the shop, not to the person booking. Never surface a
  // plan error (or an unhandled 500) to an end customer on the LIFF screen —
  // tell them politely and alert the shop owner, who is the one who can act.
  let monthlyLimit: number | null = null;
  let planCode: string | null = null;
  try {
    // Each picked slot is its own booking, so the quota must have room for all.
    assertQuotaForState(quotaState, 'bookings', (monthlyCount ?? 0) + pickedTimes.length - 1);
    monthlyLimit = quotaState.limits.max_monthly_bookings;
    planCode = quotaState.planCode;
  } catch (quotaErr) {
    if (quotaErr instanceof SubscriptionQuotaError || quotaErr instanceof SubscriptionInactiveError) {
      // Once per Bangkok day: a rush of refused taps must not flood the bell / owner LINE.
      await safeNotifyQuotaExceeded(admin, {
        companyId: shop.company_id,
        shopId: shop.id,
        source: 'liff',
        inactive: quotaErr instanceof SubscriptionInactiveError,
        metadata: { shop_key: shopKey },
      });
      return apiError(lang, 'shop_cannot_accept', 409);
    }
    throw quotaErr;
  }

  // A package belongs to a LINE-verified customer; a phone number alone is not proof.
  if (payload.customer_package_id && !verifiedLineUserId) {
    return apiError(lang, 'package_needs_line', 403, { code: 'package_unavailable' });
  }

  const [{ data: branch }, { data: service }] = await Promise.all([
    admin.from('branches').select('id,branch_name').eq('id', payload.branch_id).eq('shop_id', shop.id).eq('is_deleted', false).maybeSingle(),
    admin.from('services').select('id,service_name,duration_minutes,capacity_per_slot,price,requires_approval,booking_mode,min_duration_minutes,max_duration_minutes').eq('id', payload.service_id).eq('shop_id', shop.id).eq('is_deleted', false).maybeSingle(),
  ]);
  if (!branch || !service) {
    return apiError(lang, 'invalid_branch_or_service', 400);
  }

  const slotCount = payload.slot_count ?? 1;
  if ((slotCount > 1 || multiPick) && !(await isMultiSlotEnabled(admin, shop.id))) {
    return apiError(lang, 'multi_slot_disabled', 400, { code: MULTI_SLOT_UNAVAILABLE_CODE });
  }
  if (slotCount > 1 && multiPick) {
    return invalidFieldResponse(lang, 'slot_count', MULTI_PICK_INVALID_CODE);
  }
  if (!isSlotCountAllowed(service, slotCount)) {
    return invalidFieldResponse(lang, 'slot_count', MULTI_SLOT_UNAVAILABLE_CODE);
  }

  // Shop switch: no "ไม่ระบุ" resource. Without it a customer could skip a
  // priced court and pay nothing (vspin, 2026-11-06). Only checked when the
  // switch is on and nothing was picked, so other shops pay no extra query.
  if (!payload.resource_id && (await isResourceChoiceRequired(admin, shop.id))) {
    const { data: shopResources, error: resourcesError } = await admin
      .from('booking_resources')
      .select('id,branch_id,resource_type,service_ids')
      .eq('shop_id', shop.id)
      .eq('active', true)
      .eq('is_deleted', false);
    if (resourcesError) {
      console.error('[book] resource choice lookup failed:', resourcesError.message);
      return apiError(lang, 'book_failed', 500);
    }
    const eligible = eligibleResourcesFor(shopResources ?? [], payload.branch_id, payload.service_id);
    if (isResourceChoiceMissing({ required: true, resourceId: null, partySize: payload.party_size ?? null, eligibleCount: eligible.length })) {
      return NextResponse.json(
        { error: resourceRequiredMessage(resourceTypeLabel(eligible[0]?.resource_type), lang), code: RESOURCE_REQUIRED_CODE },
        { status: 400 },
      );
    }
  }

  let lineUserPk: string | null = null;
  if (payload.line_user_id) {
    const { data: lineUser } = await admin
      .from('line_users')
      .upsert({
        company_id: shop.company_id,
        shop_id: shop.id,
        line_user_id: payload.line_user_id,
      }, { onConflict: 'shop_id,line_user_id' })
      .select('id')
      .single();
    lineUserPk = lineUser?.id ?? null;
  }

  let customerId: string | null = null;
  if (lineUserPk) {
    const { data: byLineUser } = await admin
      .from('customers')
      .select('id')
      .eq('shop_id', shop.id)
      .eq('line_user_id', lineUserPk)
      .eq('is_deleted', false)
      .order('updated_at', { ascending: false })
      .limit(1);
    customerId = byLineUser?.[0]?.id ?? null;
  }

  // `undefined` keeps whatever nickname the profile already has; only a value
  // (or an explicit '' → null) sent by the customer changes it.
  const nickname = normalizeNicknameInput(payload.nickname);
  const nicknamePatch = nickname !== undefined ? { nickname } : {};

  if (customerId) {
    await admin
      .from('customers')
      .update({
        full_name: payload.customer_name,
        phone: payload.customer_phone,
        ...nicknamePatch,
        updated_at: new Date().toISOString(),
      })
      .eq('id', customerId)
      .eq('shop_id', shop.id);
  } else {
    // A phone number is not proof of identity. An existing customer row with
    // this phone is reused, but its name and LINE link are never overwritten
    // from an unauthenticated booking — only an unlinked row may gain the
    // caller's (verified) LINE id.
    const { data: byPhone } = await admin
      .from('customers')
      .select('id,line_user_id')
      .eq('shop_id', shop.id)
      .eq('phone', payload.customer_phone)
      .eq('is_deleted', false)
      .maybeSingle();

    let customer: { id: string } | null = null;
    let customerError: { message: string } | null = null;
    if (byPhone) {
      customer = { id: byPhone.id as string };
      if (lineUserPk && !byPhone.line_user_id) {
        await admin.from('customers').update({ line_user_id: lineUserPk }).eq('id', byPhone.id).eq('shop_id', shop.id);
      }
    } else {
      const inserted = await admin
        .from('customers')
        .insert({
          company_id: shop.company_id,
          shop_id: shop.id,
          line_user_id: lineUserPk,
          full_name: payload.customer_name,
          phone: payload.customer_phone,
          ...nicknamePatch,
        })
        .select('id')
        .single();
      customer = inserted.data as { id: string } | null;
      customerError = inserted.error;
    }
    if (customerError || !customer) {
      console.error('[public/book] customer upsert failed', customerError?.message);
      return apiError(lang, 'book_unavailable', 400);
    }
    customerId = customer.id;
  }

  // Shop-wide "one booking per customer per day" (opt-in). Checked here with a
  // clear message; the DB trigger from 202609220002 closes the race two taps
  // could open between this count and the insert below.
  if (await isOneBookingPerDay(admin, shop.id)) {
    // Several picks are several queues on the same day — never allowed here.
    if (multiPick) {
      return NextResponse.json({ error: dailyLimitMessage(payload.booking_date, lang), code: DAILY_LIMIT_CODE }, { status: 409 });
    }
    const { count: sameDayCount, error: sameDayError } = await admin
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('shop_id', shop.id)
      .eq('customer_id', customerId)
      .eq('booking_date', payload.booking_date)
      .eq('is_deleted', false)
      .eq('is_demo', false)
      .not('status', 'in', `(${DAILY_LIMIT_FREE_STATUSES.join(',')})`);
    // A failed count must not read as "0 today" — that silently disables the rule.
    if (sameDayError) {
      console.error('[public/book] daily limit count failed', sameDayError.message);
      return apiError(lang, 'book_unavailable', 500);
    }
    if ((sameDayCount ?? 0) > 0) {
      return NextResponse.json({ error: dailyLimitMessage(payload.booking_date, lang), code: DAILY_LIMIT_CODE }, { status: 409 });
    }
  }

  const partySize = payload.party_size ?? null;
  const unitMin = slotUnitMinutes(service);

  type AssignedResource = {
    resource_id: string;
    resource_name: string;
    resource_type: string | null;
    capacity: number;
    unit_price: number;
  };
  type SlotPlan = { startTime: string; startAt: Date; endAt: Date; endTime: string; resource: AssignedResource | null };

  /**
   * Validate one start time the way a single booking always was: resource
   * free (or a table found for the party), otherwise slot capacity left.
   * `count` > 1 is the consecutive-slot booking of a flexible service.
   */
  async function planSlot(startTime: string, count: number): Promise<{ plan: SlotPlan } | { response: NextResponse }> {
    const startLabel = startTime.length === 5 ? `${startTime}:00` : startTime;
    const startAt = new Date(`${payload.booking_date}T${startLabel}+07:00`);
    const endAt = new Date(startAt.getTime() + unitMin * count * 60000);
    // Same-day end as a Bangkok wall-clock time. A single slot keeps the old
    // behaviour; a multi-slot run must not cross midnight.
    const endTime = bookingEndTime(startTime, unitMin, count)
      ?? (count === 1 ? `${String(endAt.getHours()).padStart(2, '0')}:${String(endAt.getMinutes()).padStart(2, '0')}:00` : null);
    if (!endTime) {
      return { response: invalidFieldResponse(lang, 'slot_count', MULTI_SLOT_UNAVAILABLE_CODE) };
    }

    let resource: AssignedResource | null = null;
    if (payload.resource_id) {
      const { data: selectedResource } = await admin
        .from('booking_resources')
        .select('id,resource_name,resource_type,capacity,unit_price,service_ids')
        .eq('id', payload.resource_id)
        .eq('shop_id', shop!.id)
        .eq('active', true)
        .eq('is_deleted', false)
        .maybeSingle();
      if (selectedResource?.id) {
        // A resource linked to specific services can only be booked for those.
        if (!resourceServesService(selectedResource, payload.service_id)) {
          return {
            response: NextResponse.json(
              { error: resourceServiceMismatchMessage(resourceTypeLabel(selectedResource.resource_type), lang), code: 'resource_service_mismatch' },
              { status: 400 },
            ),
          };
        }
        // The customer named a specific resource, so slot capacity is not enough —
        // two people can pick the same trainer at the same time between renders.
        const { data: isFree } = await admin.rpc('is_resource_available', {
          p_shop_id: shop!.id,
          p_resource_id: selectedResource.id,
          p_start: startAt.toISOString(),
          p_end: endAt.toISOString(),
        });
        if (isFree === false) {
          // English has no resource-type labels yet, so it uses a neutral sentence.
          const busy = lang === 'th' ? resourceBusyMessage(selectedResource.resource_type) : apiText(lang, 'resource_busy');
          return { response: NextResponse.json({ error: multiPick ? `${startTime.slice(0, 5)} — ${busy}` : busy, code: 'resource_busy' }, { status: 409 }) };
        }
        resource = {
          resource_id: selectedResource.id as string,
          resource_name: String(selectedResource.resource_name ?? '-'),
          resource_type: (selectedResource.resource_type as string | null) ?? null,
          capacity: Number(selectedResource.capacity ?? 1),
          unit_price: Number(selectedResource.unit_price ?? 0),
        };
      }
    } else if (partySize && partySize > 0) {
      const { data: candidates } = await admin.rpc('find_available_resources', {
        p_shop_id: shop!.id,
        p_branch_id: payload.branch_id,
        p_resource_type: 'table',
        p_party_size: partySize,
        p_start_time: startAt.toISOString(),
        p_end_time: endAt.toISOString(),
      });
      const top = candidates?.[0] as { resource_id?: string; resource_name?: string; capacity?: number } | undefined;
      if (top?.resource_id) {
        const { data: resourcePrice } = await admin
          .from('booking_resources')
          .select('unit_price')
          .eq('id', top.resource_id)
          .eq('shop_id', shop!.id)
          .maybeSingle();
        resource = {
          resource_id: top.resource_id,
          resource_name: top.resource_name ?? '-',
          resource_type: 'table',
          capacity: Number(top.capacity ?? 1),
          unit_price: Number(resourcePrice?.unit_price ?? 0),
        };
      }
    }

    // More than one consecutive slot is only safe when a resource holds the
    // booking: the resource guard compares time ranges, slot capacity does not.
    if (count > 1) {
      if (!resource) {
        return { response: NextResponse.json({ error: multiSlotNeedsResourceMessage(lang), code: MULTI_SLOT_NEEDS_RESOURCE_CODE }, { status: 400 }) };
      }
      const { data: grid, error: gridError } = await admin.rpc('get_slot_availability', {
        p_shop_id: shop!.id,
        p_branch_id: payload.branch_id,
        p_service_id: payload.service_id,
        p_date: payload.booking_date,
        p_resource_type: resource.resource_type,
        p_party_size: partySize,
        p_resource_id: resource.resource_id,
      });
      if (gridError) {
        console.error('[public/book] multi-slot grid failed', gridError.message);
        return { response: apiError(lang, 'book_unavailable', 500) };
      }
      const gridSlots: GridSlot[] = ((grid ?? []) as Array<{ slot_time: string; remaining_capacity: number }>).map((g) => ({
        ...g,
        is_past: isSlotPast({ date: payload.booking_date, time: g.slot_time }, now),
      }));
      if (!consecutiveSlotsOpen(gridSlots, startTime, unitMin, count)) {
        return {
          response: NextResponse.json(
            { error: multiSlotUnavailableMessage(startTime, endTime, lang), code: MULTI_SLOT_UNAVAILABLE_CODE },
            { status: 409 },
          ),
        };
      }
    }

    // Slot capacity (services.capacity_per_slot, overridden per time range by
    // service_capacity_rules). A booking tied to a resource is governed by the
    // resource check above instead. The DB trigger from 202609290001 /
    // 202610010001 closes the race between this count and the insert below.
    if (!resource) {
      let bookedCount: number;
      let capacity: number;
      try {
        const slotKey = {
          shopId: shop!.id,
          branchId: payload.branch_id,
          serviceId: payload.service_id,
          date: payload.booking_date,
          startTime,
        };
        [capacity, bookedCount] = await Promise.all([
          fetchSlotCapacity(admin, slotKey, service!.capacity_per_slot),
          countSlotBookings(admin, slotKey),
        ]);
      } catch (countErr) {
        console.error('[public/book]', countErr instanceof Error ? countErr.message : countErr);
        return { response: apiError(lang, 'book_unavailable', 500) };
      }
      if (isSlotFull(bookedCount, capacity)) {
        return { response: NextResponse.json({ error: slotFullMessage(startTime, lang), code: SLOT_FULL_CODE }, { status: 409 }) };
      }
    }

    return { plan: { startTime, startAt, endAt, endTime, resource } };
  }

  // Service switch "รับจองเฉพาะช่วงเวลาที่กำหนด": every round of the order
  // must sit inside a capacity rule, resource or not. Same helper as /slots.
  try {
    const ruleWindows = await loadRulesOnlyWindows(admin, shop.id, payload.service_id);
    if (ruleWindows) {
      const bookingWeekday = weekdayOf(payload.booking_date);
      const rounds = pickedTimes.flatMap((time) => roundStarts(time, unitMin, multiPick ? 1 : slotCount));
      if (rounds.some((time) => !isSlotOffered(ruleWindows, payload.branch_id, bookingWeekday, time))) {
        return NextResponse.json({ error: slotNotOfferedMessage(lang), code: SLOT_NOT_OFFERED_CODE }, { status: 400 });
      }
    }
  } catch (rulesErr) {
    console.error('[public/book] rules-only check failed', rulesErr instanceof Error ? rulesErr.message : rulesErr);
    return apiError(lang, 'book_unavailable', 500);
  }

  // Check every picked time before writing anything, so a full later slot
  // never leaves the customer with half an order.
  const plans: SlotPlan[] = [];
  for (const time of pickedTimes) {
    const result = await planSlot(time, multiPick ? 1 : slotCount);
    if ('response' in result) return result.response;
    plans.push(result.plan);
  }
  // Two of the customer's own picks on one resource must not overlap (a 60-min
  // service picked at 09:00 and 09:30) — the checks above cannot see each other.
  if (multiPick && plans.some((p) => p.resource) && picksOverlap(pickedTimes, unitMin)) {
    return NextResponse.json(
      { error: apiText(lang, 'picks_overlap', { minutes: unitMin }), code: MULTI_PICK_INVALID_CODE },
      { status: 400 },
    );
  }

  // Price of every queue (time-range price + consecutive discount, or the old
  // flat price when the shop has no rules / plan below Professional).
  const { pricing, schemaReady: pricingSchemaReady } = await loadServicePricing(admin, {
    shopId: shop.id,
    serviceId: payload.service_id,
    servicePrice: Number((service as unknown as { price?: number } | null)?.price ?? 0),
    planCode,
  });
  const quote = quoteOrder(
    pricing,
    plans.map((plan) => ({
      date: payload.booking_date,
      startTime: plan.startTime,
      slotCount: multiPick ? 1 : slotCount,
      unitMinutes: unitMin,
      branchId: payload.branch_id,
      resourceId: plan.resource?.resource_id ?? null,
      resourceUnitPrice: plan.resource?.unit_price ?? null,
    })),
  );

  // Paying with a prepaid package: checked before anything is written, the
  // minutes are deducted atomically right after the queues are inserted.
  let packagePlan: PackagePlan | null = null;
  if (payload.customer_package_id) {
    if (!customerId) return apiError(lang, 'member_not_found', 409, { code: 'package_unavailable' });
    const planned = await planPackageCharge(admin, {
      shopId: shop.id,
      customerId,
      customerPackageId: payload.customer_package_id,
      serviceId: payload.service_id,
      queues: plans.map((plan) => ({
        date: payload.booking_date,
        startTime: plan.startTime,
        slotCount: multiPick ? 1 : slotCount,
        unitMinutes: unitMin,
      })),
    });
    if (!planned.ok) return NextResponse.json({ error: codedText(lang, planned.code, planned.message), code: planned.code }, { status: planned.status });
    packagePlan = planned;
  }

  // Paying with store credit: planned here, deducted atomically after the
  // queues exist. Only for a LINE-verified customer — a phone number alone is not proof.
  let creditPlan: { perQueue: number[]; total: number } | null = null;
  if (payload.use_credit && !packagePlan && customerId && verifiedLineUserId && quote.total > 0) {
    const balance = await getCustomerCreditBalance(admin, shop.id, customerId);
    const allocation = allocateCredit(balance, quote.lines.map((l) => l.amount));
    if (allocation.total > 0) creditPlan = allocation;
  }

  // A service that needs approval holds its slot as `pending_approval` until
  // staff confirm it from the portal (which pushes the customer an approval Flex).
  const initialStatus = resolveInitialBookingStatus(service);
  const pendingApproval = initialStatus === 'pending_approval';

  const created: Array<{ id: string; queue_number: string; plan: SlotPlan }> = [];
  for (const [planIndex, plan] of plans.entries()) {
    const line = quote.lines[planIndex];
    const { data: row, error } = await admin.from('bookings').insert({
      company_id: shop.company_id,
      shop_id: shop.id,
      branch_id: payload.branch_id,
      service_id: payload.service_id,
      customer_id: customerId,
      line_user_id: lineUserPk,
      booking_date: payload.booking_date,
      start_time: plan.startTime,
      end_time: plan.endTime,
      // queue_number is issued by the assign_queue_number trigger (202609220001).
      status: initialStatus,
      party_size: partySize,
      resource_id: plan.resource?.resource_id ?? null,
      resource_name: plan.resource?.resource_name ?? null,
      resource_capacity: plan.resource?.capacity ?? null,
      // Columns from 202611160002; omitted before it ran so the insert still works.
      ...(pricingSchemaReady && line ? { price_amount: line.amount, price_breakdown: toStoredBreakdown(line, { unitMinutes: unitMin, discount: pricing.enabled ? pricing.discount : null }) } : {}),
      // The extra queues of a multi-pick are paid through the main (first) one.
      ...(created.length > 0 ? { note: `จองพร้อมคิว ${created[0].queue_number} (ชำระรวมที่คิวนั้น)` } : {}),
    }).select('id,queue_number').single();

    if (error || !row) {
      // All or nothing: withdraw the queues of this order already written.
      if (created.length > 0) {
        await admin
          .from('bookings')
          .update({ status: 'cancelled', is_deleted: true })
          .in('id', created.map((c) => c.id))
          .eq('shop_id', shop.id);
      }
      // The trigger caught a concurrent booking the count above missed.
      if (error && isDailyLimitDbError(error.message)) {
        return NextResponse.json({ error: dailyLimitMessage(payload.booking_date, lang), code: DAILY_LIMIT_CODE }, { status: 409 });
      }
      if (error && isSlotFullDbError(error.message)) {
        return NextResponse.json({ error: slotFullMessage(plan.startTime, lang), code: SLOT_FULL_CODE }, { status: 409 });
      }
      console.error('[public/book] insert failed', error?.message);
      return apiError(lang, 'book_unavailable', 400);
    }
    created.push({ id: row.id as string, queue_number: String(row.queue_number), plan });
  }

  // Deduct the package now that every queue exists; a race lost to another
  // device (minutes used up meanwhile) withdraws the whole order like a failed insert.
  let packageRemaining: number | null = null;
  if (packagePlan && customerId) {
    const redeemed = await redeemPackage(admin, {
      shopId: shop.id,
      customerId,
      customerPackageId: packagePlan.pkg.id,
      items: created.map((c, i) => ({ bookingId: c.id, minutes: packagePlan!.perQueue[i] ?? 0 })),
    });
    if (!redeemed.ok) {
      await admin
        .from('bookings')
        .update({ status: 'cancelled', is_deleted: true })
        .in('id', created.map((c) => c.id))
        .eq('shop_id', shop.id);
      return NextResponse.json({ error: codedText(lang, redeemed.code, redeemed.message), code: redeemed.code }, { status: redeemed.status });
    }
    packageRemaining = redeemed.remaining;
  }

  // Same for store credit: a race lost (credit spent on another device) withdraws the order.
  let creditBalance: number | null = null;
  if (creditPlan && customerId) {
    const redeemed = await redeemCredit(admin, {
      shopId: shop.id,
      customerId,
      items: created.map((c, i) => ({ bookingId: c.id, amount: creditPlan!.perQueue[i] ?? 0 })),
    });
    if (!redeemed.ok) {
      await admin
        .from('bookings')
        .update({ status: 'cancelled', is_deleted: true })
        .in('id', created.map((c) => c.id))
        .eq('shop_id', shop.id);
      return NextResponse.json({ error: codedText(lang, redeemed.code, redeemed.message), code: redeemed.code }, { status: redeemed.status });
    }
    creditBalance = redeemed.balance;
  }
  const creditUsed = creditPlan?.total ?? 0;
  /** Money still to collect online after credit. */
  const amountDue = Math.max(0, Math.round((quote.total - creditUsed) * 100) / 100);

  const booking = { id: created[0].id, queue_number: created[0].queue_number };
  const assignedResource = plans[0].resource;
  const endTime = plans[0].endTime;
  /** Time shown in messages: the range of a consecutive booking, or every picked time. */
  const orderTimeLabel = multiPick
    ? pickedTimes.join(', ')
    : bookingTimeLabel(payload.start_time, endTime, slotCount);
  const queueNumber = String(booking.queue_number);
  /** Every queue number of this order, for staff messages. */
  const orderQueueLabel = created.map((c) => c.queue_number).join(', ');

  await admin.from('booking_logs').insert(
    created.map((c) => ({
      company_id: shop.company_id,
      shop_id: shop.id,
      booking_id: c.id,
      action: 'create_via_liff',
      description: multiPick ? `Created booking ${c.queue_number} (order ${orderQueueLabel})` : `Created booking ${c.queue_number}`,
    })),
  );

  const assignments = created
    .filter((c) => c.plan.resource?.resource_id)
    .map((c) => ({
      company_id: shop.company_id,
      shop_id: shop.id,
      branch_id: payload.branch_id,
      booking_id: c.id,
      resource_id: c.plan.resource!.resource_id,
      note: payload.resource_id ? 'manual_assign' : 'auto_assign_by_party_size',
    }));
  if (assignments.length > 0) {
    await admin.from('booking_resource_assignments').insert(assignments);
  }

  // Payment setup — non-blocking, never fails the booking. Runs before the
  // staff notice and the LINE confirmation so both can say "รอชำระเงิน".
  // Runs regardless of line_user_id: the QR and slip upload live on-screen in
  // LIFF now, so a customer without a LINE push still needs a payable invoice.
  let paymentFlex: object | null = null;
  let awaitingPayment = false;
  let paymentInfo: {
    method: string;
    amount: number;
    qr_image_url: string;
    expires_at: string | null;
    bank: PaymentBankInfo | null;
    deeplink: PaymentDeeplinkInfo | null;
  } | null = null;

  // Paid with a package, or credit covered everything = nothing to collect online.
  if (!packagePlan && !(creditUsed > 0 && amountDue <= 0)) try {
    // Every slot of every queue, priced by `quoteOrder`; a multi-pick order
    // pays for all its queues through the main one.
    const paymentPrice = amountDue;
    const dateLabel = cardDateLabel(payload.booking_date, lang);
    const payment = await resolvePaymentForBooking({
      bookingId: booking.id,
      shopId: shop.id,
      companyId: shop.company_id,
      shopKey: shop.shop_key,
      amountTHB: paymentPrice,
      shopName: shop.name ?? 'Queue Booking',
      queueNumber,
      serviceName: service.service_name ?? '-',
      branchName: branch.branch_name ?? '-',
      dateLabel,
      timeLabel: orderTimeLabel,
      requestedMethod: payload.payment_method ?? null,
      requestedBankProvider: payload.bank_provider ?? null,
      platformType: detectOmisePlatform(req.headers.get('user-agent')),
      lang,
    });

    if (payment) {
      paymentInfo = {
        method: payment.method,
        amount: payment.amountTHB,
        qr_image_url: payment.qrImageUrl,
        expires_at: payment.expiresAt,
        bank: payment.bank,
        deeplink: payment.deeplink,
      };

      paymentFlex = payment.flex;
      // An online payment holds the order as pending_approval until paid;
      // the payment-expiry cron releases the seat when the deadline passes.
      if (shouldHoldForPayment(initialStatus, Boolean(payment.expiresAt))) {
        awaitingPayment = await holdBookingsForPayment(admin, {
          shopId: shop.id,
          payingBookingId: booking.id,
          bookingIds: created.map((c) => c.id),
        });
      }
    }
  } catch (payErr) {
    console.error('[payments] setup error (booking still created):', payErr instanceof Error ? payErr.message : payErr);
  }

  const bookingStatus = awaitingPayment ? 'pending_approval' : initialStatus;

  try {
    await createNotification(admin, {
      companyId: shop.company_id,
      shopId: shop.id,
      branchId: payload.branch_id,
      userId: null,
      type: 'booking_created',
      category: 'bookings',
      priority: pendingApproval ? 'high' : 'medium',
      title: awaitingPayment
        ? `${orderQueueLabel} — จองใหม่ รอชำระเงิน`
        : pendingApproval ? `${orderQueueLabel} — คำขอจองใหม่ รออนุมัติ` : `New booking ${orderQueueLabel}`,
      message: awaitingPayment
        ? `ลูกค้าจอง ${payload.booking_date} ${orderTimeLabel} (${service.service_name}) — คิวจะยืนยันอัตโนมัติเมื่อชำระเงิน ถ้าไม่ชำระภายในเวลาที่กำหนดระบบจะยกเลิกให้`
        : pendingApproval
        ? `ลูกค้าขอจอง ${payload.booking_date} ${orderTimeLabel} (${service.service_name}) กรุณากด "อนุมัติ" ในหน้าคิว`
        : `Customer booked ${payload.booking_date} ${orderTimeLabel}`,
      relatedType: 'booking',
      relatedId: booking.id,
      actionUrl: '/portal/bookings',
      icon: pendingApproval ? 'PendingActions' : 'EventAvailable',
      color: pendingApproval ? '#d97706' : '#2e7d32',
      metadata: { source: 'liff', queue_number: queueNumber, queue_numbers: created.map((c) => c.queue_number), status: bookingStatus, awaiting_payment: awaitingPayment },
      createdBy: null,
    });
  } catch (e) {
    await admin.from('activity_logs').insert({
      company_id: shop.company_id,
      shop_id: shop.id,
      action: 'notification_create_failed_liff_booking',
      description: e instanceof Error ? e.message : 'unknown error',
      payload: {
        queue_number: queueNumber,
        booking_id: booking.id,
      },
    });
  }

  // After the response: a Google round trip per queue must not hold the customer
  // (and a booking seat) at a rush.
  after(async () => {
    for (const c of created) await safeSyncBookingToGoogleCalendar(shop.id, c.id);
    // Keep the shop's LINE push quota readout current (LINE calls are free, cached 10 min).
    await refreshLineQuota(admin, shop.id);
    // Credit a recent follow-up / win-back push with this order (ROI card).
    const unitPrice = Number((service as unknown as { price?: number } | null)?.price ?? 0);
    await safeRecordAutomationConversion(admin, {
      shopId: shop.id,
      customerId,
      bookingId: booking.id,
      revenue: quote.ruled ? quote.total : unitPrice * slotCount * created.length,
    });
    // 80 / 90 / 100 % of the monthly quota → bell + owner LINE, once per threshold.
    await safeNotifyQuotaThreshold(admin, {
      companyId: shop.company_id,
      shopId: shop.id,
      before: monthlyCount ?? 0,
      after: (monthlyCount ?? 0) + created.length,
      limit: monthlyLimit,
      period: quotaPeriodKey(bounds),
      planCode,
    });
  });

  let linePushSent = false;
  let linePushError: string | null = null;

  // Cancellation policy line for the cards and the LIFF success screen: only
  // when the shop switched the policy on and the order has something to give back.
  const cancelPolicy = await getCancelPolicy(admin, shop.id);
  const cancelNoticeKind: 'money' | 'package' | null = !cancelPolicy.enabled
    ? null
    : packagePlan
      ? 'package'
      : paymentInfo || creditUsed > 0
        ? 'money'
        : null;

  // Non-blocking LINE confirmation message to customer.
  // LINE delivery. One call carries every card (confirmations + payment): LINE
  // bills a push per request, not per card. When the LIFF client is about to
  // send the booking echo, nothing is pushed at all — the webhook answers the
  // echo with the same cards as a free reply (`buildBookingDeliveryMessages`),
  // and `/booking-notify` is the client's fallback if the echo cannot be sent.
  let qrPaymentCreated = false;
  const lineDelivery: 'echo' | 'push' | 'none' = payload.line_user_id ? (payload.will_echo ? 'echo' : 'push') : 'none';
  if (lineDelivery === 'push' && payload.line_user_id) {
    const { data: shopLine } = await admin
      .from('shops')
      .select('line_channel_access_token')
      .eq('id', shop.id)
      .maybeSingle();

    const token = shopLine?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
    if (token) {
      const dateLabel = cardDateLabel(payload.booking_date, lang);
      const branchName = branch?.branch_name ?? '-';
      const serviceName = service?.service_name ?? '-';
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
      const liffUrl = appUrl ? `${appUrl}/liff/${encodeURIComponent(shop.shop_key)}` : undefined;

      // One card per queue (max 4) so each keeps its own cancel button, then the payment card.
      const confirmCards = created.map((c) =>
        bookingConfirmFlex({
          shopName: shop.name ?? 'Queue Booking',
          queueNumber: c.queue_number,
          branch: branchName,
          service: serviceName,
          date: dateLabel,
          time: multiPick ? c.plan.startTime.slice(0, 5) : bookingTimeLabel(payload.start_time, endTime, slotCount),
          assignedTo: c.plan.resource?.resource_name ?? null,
          assignedLabel: c.plan.resource ? resourceTypeLabel(c.plan.resource.resource_type, lang) : null,
          liffUrl,
          pendingApproval,
          awaitingPayment,
          bookingId: c.id,
          lang,
          cancelNotice: cancelNoticeKind
            ? cancelPolicyNotice({ policy: cancelPolicy, bookingDate: payload.booking_date, startTime: c.plan.startTime, nowMs: Date.now(), kind: cancelNoticeKind, lang })
            : null,
        }),
      );
      const bookingIds = created.map((c) => c.id);
      // Claim first so an echo from an older client cannot deliver the cards twice.
      const claimed = await claimBookingDelivery(admin, shop.id, bookingIds);
      if (claimed) {
        try {
          await pushMessage(token, payload.line_user_id, packBookingMessages(confirmCards, paymentFlex));
          linePushSent = true;
          qrPaymentCreated = Boolean(paymentFlex);
        } catch (e) {
          linePushError = e instanceof Error ? e.message : 'unknown error';
          await releaseBookingDelivery(admin, shop.id, bookingIds);
          await admin.from('activity_logs').insert({
            company_id: shop.company_id,
            shop_id: shop.id,
            action: 'line_push_booking_failed',
            description: linePushError,
          });
        }
      }
    } else {
      linePushError = 'LINE channel access token is missing';
    }
  }

  return NextResponse.json({
    data: {
      booking_id: booking.id,
      queue_number: booking.queue_number,
      status: bookingStatus,
      /** True when the order is held until paid (lapses at `payment.expires_at`). */
      awaiting_payment: awaitingPayment,
      booking_date: payload.booking_date,
      booking_time: payload.start_time.slice(0, 5),
      end_time: endTime.slice(0, 5),
      slot_count: slotCount,
      /** Every queue of a multi-pick order; the first carries the payment. */
      bookings: created.map((c) => ({ booking_id: c.id, queue_number: c.queue_number, start_time: c.plan.startTime.slice(0, 5) })),
      branch_name: branch.branch_name,
      service_name: service.service_name,
      line_push_sent: linePushSent,
      line_push_error: linePushError,
      qr_payment_created: qrPaymentCreated,
      /** `echo` = client must send the booking echo (webhook replies with the cards) or call /booking-notify. */
      line_delivery: lineDelivery,
      payment: paymentInfo,
      /** Paid with a prepaid package: minutes taken and what is left. */
      package: packagePlan
        ? { customer_package_id: packagePlan.pkg.id, name: packagePlan.pkg.name, minutes: packagePlan.minutes, remaining_minutes: packageRemaining }
        : null,
      /** Store credit spent on this order and what is left. */
      credit: creditUsed > 0 ? { used: creditUsed, balance: creditBalance, amount_due: amountDue } : null,
      /** Cancellation policy in force for this order (null = shop has none / nothing to give back). */
      cancel_policy: cancelNoticeKind
        ? {
            cutoff_hours: cancelPolicy.cutoffHours,
            kind: cancelNoticeKind,
            notice: cancelPolicyNotice({
              policy: cancelPolicy,
              bookingDate: payload.booking_date,
              startTime: plans[0].startTime,
              nowMs: Date.now(),
              kind: cancelNoticeKind,
              multi: created.length > 1,
              lang,
            }),
          }
        : null,
      /** Order price from `quoteOrder` (one line per queue, in pick order). */
      price: {
        total: quote.total,
        ruled: quote.ruled,
        lines: quote.lines.map((l, i) => ({ booking_id: created[i]?.id ?? null, start_time: l.startTime, amount: l.amount, slots: l.slots })),
      },
    },
  });
}

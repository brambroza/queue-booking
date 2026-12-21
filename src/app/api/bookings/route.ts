import type { Lang } from '@/lib/i18n/types';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { after, NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { applyBranchScope, assertBranchAllowed } from '@/lib/auth/branch-scope';
import { bookingSchema } from '@/lib/booking/schemas';
import { createAdminClient } from '@/lib/supabase/admin';
import { pushMessage } from '@/lib/line/client';
import { bookingConfirmFlex } from '@/lib/line/messages';
import { assertQuotaForState, getSubscriptionState, SubscriptionInactiveError, SubscriptionQuotaError } from '@/lib/subscription/enforcement';
import { subscriptionErrorResponse } from '@/lib/subscription/response';
import { excludeFromQuota, getQuotaExcludedServiceId } from '@/lib/subscription/usage';
import { quotaBounds, quotaPeriodKey } from '@/lib/subscription/billing-cycle';
import { safeNotifyQuotaExceeded, safeNotifyQuotaThreshold } from '@/lib/subscription/quota-alerts-server';
import { safeCreateNotification } from '@/lib/notifications/createNotification';
import { resolvePaymentForBooking } from '@/lib/payments/resolve';
import { detectOmisePlatform } from '@/lib/payments/mobile-banking/banks';
import { getTodayISOInBangkok } from '@/lib/utils/date-format';
import { cardDateLabel } from '@/lib/line/messages-date';
import { getLineUserLanguage } from '@/lib/line/line-user-language';
import { safeSyncBookingToGoogleCalendar } from '@/lib/google-calendar/sync';
import { isPersonResourceType, resourceBusyMessage, resourceTypeLabel } from '@/lib/booking/resource-types';
import { resourceServesService, resourceServiceMismatchMessage } from '@/lib/booking/resource-service-link';
import { safeNotifyBookingChange } from '@/lib/line/notify-booking-change';
import { safeNotifyBookingStatus } from '@/lib/line/notify-booking-status';
import { shouldNotifyCancellation } from '@/lib/booking/status-meta';
import { isApprovalTransition, isCallTransition } from '@/lib/booking/status-flow';
import { SLOT_FULL_CODE, countSlotBookings, fetchSlotCapacity, isSlotFull, occupiesSlot, slotFullStaffMessage } from '@/lib/booking/slot-capacity';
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
import { toBangkokStamp } from '@/lib/line/booking-reminder';
import {
  RESTORE_LOG_ACTION,
  RESTORE_PAST_CODE,
  RESTORED_STATUS,
  checkRestorable,
  restoreGroup,
  restoreRefusedMessage,
  restoredNote,
} from '@/lib/booking/restore';
import { checkRestoreSeats } from '@/lib/booking/restore-server';
import { isMultiSlotEnabled } from '@/lib/booking/display-settings';
import { quoteOrder, toStoredBreakdown } from '@/lib/pricing/quote';
import { loadServicePricing } from '@/lib/pricing/pricing-server';
import { planPackageCharge, redeemPackage, reredeemPackageForBooking, safeRefundPackageForBooking, type PackagePlan } from '@/lib/packages/packages-server';
import { planBookingCancel, reverseCancelCredit, settleBookingCancel } from '@/lib/credits/credits-server';
import { escapePostgrestSearch } from '@/lib/utils/postgrest';
import { recordCounterPayment } from '@/lib/payments/counter-payment-server';
import { bookingOrderColumns, parseBookingSort } from '@/lib/booking/list-sort';
import {
  MULTI_SLOT_NEEDS_RESOURCE_CODE,
  MULTI_SLOT_NEEDS_RESOURCE_MESSAGE,
  MULTI_SLOT_UNAVAILABLE_CODE,
  END_OF_DAY_MINUTES,
  bookingDurationMinutes,
  bookingEndTime,
  bookingTimeLabel,
  endTimeMinutes,
  isExtendableStatus,
  isSlotCountAllowed,
  minutesToTime,
  slotUnitMinutes,
  timeToMinutes,
} from '@/lib/booking/multi-slot';

/** Minimal shape needed to call a Postgres function — works for both the session and admin clients. */
type RpcClient = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toInt(v: string | null, fallback: number) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * True when nothing else holds this resource during the window.
 * `excludeBookingId` lets a booking be rescheduled or reassigned without
 * colliding with its own current row.
 */
async function isResourceFree(
  supabase: RpcClient,
  args: { shopId: string; resourceId: string; startAt: Date; endAt: Date; excludeBookingId?: string }
): Promise<boolean> {
  const { data } = await supabase.rpc('is_resource_available', {
    p_shop_id: args.shopId,
    p_resource_id: args.resourceId,
    p_start: args.startAt.toISOString(),
    p_end: args.endAt.toISOString(),
    p_exclude_booking_id: args.excludeBookingId ?? null,
  });
  return data !== false;
}

export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const { searchParams } = new URL(req.url);
    const date = searchParams.get('date');
    const status = searchParams.get('status');
    const branchId = searchParams.get('branch_id');
    const serviceId = searchParams.get('service_id');
    const resourceId = searchParams.get('resource_id');
    const q = searchParams.get('q');
    const page = toInt(searchParams.get('page'), 1);
    const pageSize = Math.min(toInt(searchParams.get('page_size'), 20), 100);
    // `sort=datetime|queue` + `dir=asc|desc`; unknown values fall back to date/time ascending.
    const sort = parseBookingSort(searchParams.get('sort'), searchParams.get('dir'));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from('bookings')
      .select('*, branches(branch_name), services(service_name), customers(full_name,nickname,phone)', { count: 'exact' })
      .eq('shop_id', profile.shop_id)
      .eq('is_deleted', false);
    for (const { column, ascending } of bookingOrderColumns(sort)) query = query.order(column, { ascending });

    // `id` = one booking (deep link from a notification, `/portal/bookings?booking_id=`).
    const bookingId = searchParams.get('id');
    if (bookingId) {
      if (!UUID_RE.test(bookingId)) return NextResponse.json({ error: staffText(lang, 'invalid_id') }, { status: 400 });
      query = query.eq('id', bookingId);
    }
    if (date) query = query.eq('booking_date', date);
    if (status) query = query.eq('status', status);
    query = applyBranchScope(query, branchScope, branchId);
    if (serviceId) query = query.eq('service_id', serviceId);
    if (resourceId) query = resourceId === 'none' ? query.is('resource_id', null) : query.eq('resource_id', resourceId);
    const safeQ = escapePostgrestSearch(q);
    if (safeQ) query = query.or(`queue_number.ilike.%${safeQ}%,note.ilike.%${safeQ}%`);

    const { data, error, count } = await query.range(from, to);
    if (error) throw error;
    return NextResponse.json({ data, pagination: { page, page_size: pageSize, total: count ?? 0 } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const parsed = bookingSchema.safeParse(await req.json());
    if (!parsed.success) {
      // Field names only — enough for staff to see which box is wrong, no internal detail leaked.
      const fields = Array.from(new Set(parsed.error.issues.map((i) => i.path.join('.')).filter(Boolean)));
      return NextResponse.json(
        { error: fields.length ? staffText(lang, 'invalid_fields', { fields: fields.join(', ') }) : staffText(lang, 'invalid_payload') },
        { status: 400 },
      );
    }

    const payload = parsed.data;
    assertBranchAllowed(branchScope, payload.branch_id);

    // Staff are bound by the branch's advance-booking window exactly like
    // customers (decided 2026-09-29) — no override, unlike slot capacity.
    const todayIso = toBangkokStamp(new Date()).date;
    const bookingWindow = await getBranchBookingWindow(supabase, profile.shop_id, payload.branch_id);
    const minDate = resolveMinBookingDate(todayIso, bookingWindow);
    const maxDate = resolveMaxBookingDate(todayIso, bookingWindow);
    if (minDate && isBeforeBookingWindow(payload.booking_date, minDate)) {
      return NextResponse.json({ error: bookingWindowStartMessage(minDate, maxDate), code: BOOKING_WINDOW_CODE }, { status: 400 });
    }
    if (maxDate && isBeyondBookingWindow(payload.booking_date, maxDate)) {
      return NextResponse.json({ error: bookingWindowMessage(maxDate), code: BOOKING_WINDOW_CODE }, { status: 400 });
    }

    // The plan decides which bookings count: its payment cycle, or the calendar month.
    const quotaState = await getSubscriptionState(profile.shop_id);
    const bounds = quotaBounds(payload.booking_date, quotaState.quotaAnchorDay);
    if (!bounds) return NextResponse.json({ error: staffText(lang, 'invalid_booking_date') }, { status: 400 });
    // null unless a super_admin excluded pickup bookings from this shop's quota.
    const quotaExcludedServiceId = await getQuotaExcludedServiceId(profile.shop_id).catch(() => null);
    const { count: monthlyCount, error: monthlyError } = await excludeFromQuota(
      supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('shop_id', profile.shop_id)
        .eq('is_deleted', false)
        .gte('booking_date', bounds.from)
        .lte('booking_date', bounds.to),
      quotaExcludedServiceId,
    );
    // A failed count must not read as "0 used" — that silently disables the quota.
    if (monthlyError) {
      console.error('[bookings] monthly quota count failed', monthlyError.message);
      return NextResponse.json({ error: staffText(lang, 'quota_check_failed') }, { status: 500 });
    }
    let monthlyLimit: number | null = null;
    let planCode: string | null = null;
    try {
      assertQuotaForState(quotaState, 'bookings', monthlyCount ?? 0);
      monthlyLimit = quotaState.limits.max_monthly_bookings;
      planCode = quotaState.planCode;
    } catch (quotaErr) {
      // Staff see the paywall toast; the owner hears it too (once per day), in the bell and on LINE.
      if (quotaErr instanceof SubscriptionQuotaError || quotaErr instanceof SubscriptionInactiveError) {
        await safeNotifyQuotaExceeded(createAdminClient(), {
          companyId: profile.company_id,
          shopId: profile.shop_id,
          source: 'staff',
          inactive: quotaErr instanceof SubscriptionInactiveError,
          metadata: { user_id: user.id },
        });
      }
      throw quotaErr;
    }

    const partySize = payload.party_size ?? null;
    const lineUserPk = payload.line_user_pk ?? null;

    let customerId: string | null = null;
    if (lineUserPk) {
      const { data: existingByLine } = await supabase
        .from('customers')
        .select('id')
        .eq('shop_id', profile.shop_id)
        .eq('line_user_id', lineUserPk)
        .eq('is_deleted', false)
        .order('updated_at', { ascending: false })
        .limit(1);
      customerId = existingByLine?.[0]?.id ?? null;
    }

    // Only a nickname staff actually typed touches the profile; blank keeps the stored one.
    const nicknamePatch = payload.customer_nickname ? { nickname: payload.customer_nickname } : {};

    if (!customerId) {
      const { data: customer, error: customerError } = await supabase
        .from('customers')
        .upsert(
          {
            company_id: profile.company_id,
            shop_id: profile.shop_id,
            line_user_id: lineUserPk,
            full_name: payload.customer_name,
            phone: payload.customer_phone,
            ...nicknamePatch,
            // The phone may belong to a soft-deleted customer (the unique key
            // counts those too): booking with it brings that customer back,
            // instead of hanging the queue on a hidden record.
            is_deleted: false,
            created_by: user.id,
            updated_by: user.id,
          },
          { onConflict: 'shop_id,phone' },
        )
        .select('id')
        .single();
      if (customerError || !customer) throw customerError ?? new Error('Customer upsert failed');
      customerId = customer.id;
    } else {
      await supabase
        .from('customers')
        .update({ full_name: payload.customer_name, phone: payload.customer_phone, ...nicknamePatch, updated_by: user.id })
        .eq('id', customerId)
        .eq('shop_id', profile.shop_id);
    }

    const { data: service } = await supabase
      .from('services')
      .select('duration_minutes,service_name,price,capacity_per_slot,booking_mode,min_duration_minutes,max_duration_minutes')
      .eq('id', payload.service_id)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();

    const slotCount = payload.slot_count ?? 1;
    if (slotCount > 1 && !(await isMultiSlotEnabled(supabase, profile.shop_id))) {
      return NextResponse.json({ error: staffText(lang, 'multi_slot_off'), code: MULTI_SLOT_UNAVAILABLE_CODE }, { status: 400 });
    }
    if (slotCount > 1 && (!service || !isSlotCountAllowed(service, slotCount))) {
      return NextResponse.json({ error: staffText(lang, 'slot_count_over'), code: MULTI_SLOT_UNAVAILABLE_CODE }, { status: 400 });
    }
    const unitMin = slotUnitMinutes(service ?? {});
    const startLabel = payload.start_time.length === 5 ? `${payload.start_time}:00` : payload.start_time;
    const startAt = new Date(`${payload.booking_date}T${startLabel}+07:00`);
    const endAt = new Date(startAt.getTime() + unitMin * slotCount * 60000);
    const endTime = bookingEndTime(payload.start_time, unitMin, slotCount)
      ?? (slotCount === 1 ? `${String(endAt.getHours()).padStart(2, '0')}:${String(endAt.getMinutes()).padStart(2, '0')}:00` : null);
    if (!endTime) {
      return NextResponse.json({ error: staffText(lang, 'past_midnight'), code: MULTI_SLOT_UNAVAILABLE_CODE }, { status: 400 });
    }

    let assignedResource: {
      resource_id: string;
      resource_name: string;
      resource_type: string | null;
      capacity: number;
      unit_price: number;
    } | null = null;
    if (payload.resource_id) {
      const { data: selectedResource } = await supabase
        .from('booking_resources')
        .select('id,branch_id,resource_name,resource_type,capacity,unit_price,service_ids')
        .eq('id', payload.resource_id)
        .eq('shop_id', profile.shop_id)
        .eq('is_deleted', false)
        .eq('active', true)
        .maybeSingle();
      // Staff picked a resource on purpose: never fall through to a booking that
      // holds nothing (inactive / deleted / other branch) — the court stays open.
      if (!selectedResource || (selectedResource.branch_id && selectedResource.branch_id !== payload.branch_id)) {
        return NextResponse.json(
          { error: staffText(lang, 'resource_unavailable'), code: 'resource_unavailable' },
          { status: 400 },
        );
      }
      // A resource linked to specific services can only be booked for those.
      if (!resourceServesService(selectedResource, payload.service_id)) {
        return NextResponse.json(
          { error: resourceServiceMismatchMessage(resourceTypeLabel(selectedResource.resource_type)) },
          { status: 400 },
        );
      }
      const free = await isResourceFree(supabase, {
        shopId: profile.shop_id,
        resourceId: selectedResource.id as string,
        startAt,
        endAt,
      });
      if (!free) {
        return NextResponse.json({ error: resourceBusyMessage(selectedResource.resource_type) }, { status: 409 });
      }
      assignedResource = {
        resource_id: selectedResource.id as string,
        resource_name: String(selectedResource.resource_name ?? '-'),
        resource_type: (selectedResource.resource_type as string | null) ?? null,
        capacity: Number(selectedResource.capacity ?? 1),
        unit_price: Number(selectedResource.unit_price ?? 0),
      };
    } else if (partySize && partySize > 0) {
      const { data: candidates } = await supabase.rpc('find_available_resources', {
        p_shop_id: profile.shop_id,
        p_branch_id: payload.branch_id,
        p_resource_type: 'table',
        p_party_size: partySize,
        p_start_time: startAt.toISOString(),
        p_end_time: endAt.toISOString(),
      });
      const top = candidates?.[0] as { resource_id?: string; resource_name?: string; capacity?: number } | undefined;
      if (top?.resource_id) {
        const { data: resourcePrice } = await supabase
          .from('booking_resources')
          .select('unit_price')
          .eq('id', top.resource_id)
          .eq('shop_id', profile.shop_id)
          .maybeSingle();
        assignedResource = {
          resource_id: top.resource_id,
          resource_name: top.resource_name ?? '-',
          resource_type: 'table',
          capacity: Number(top.capacity ?? 1),
          unit_price: Number(resourcePrice?.unit_price ?? 0),
        };
      }
    }

    // Several slots in one booking only when a resource holds it — the resource
    // check above already covered the whole run (endAt spans every slot).
    if (slotCount > 1 && !assignedResource) {
      return NextResponse.json({ error: MULTI_SLOT_NEEDS_RESOURCE_MESSAGE, code: MULTI_SLOT_NEEDS_RESOURCE_CODE }, { status: 400 });
    }

    // Slot capacity (services.capacity_per_slot, overridden per time range by
    // service_capacity_rules). Staff may overbook on purpose, so a full slot is
    // refused once and the portal re-sends with `allow_overbook` after they
    // confirm. Resource bookings are governed by the resource check above.
    if (!assignedResource && !payload.allow_overbook && occupiesSlot(payload.status)) {
      const slotKey = {
        shopId: profile.shop_id,
        branchId: payload.branch_id,
        serviceId: payload.service_id,
        date: payload.booking_date,
        startTime: payload.start_time,
      };
      const [capacity, bookedCount] = await Promise.all([
        fetchSlotCapacity(supabase, slotKey, service?.capacity_per_slot),
        countSlotBookings(supabase, slotKey),
      ]);
      if (isSlotFull(bookedCount, capacity)) {
        return NextResponse.json(
          { error: slotFullStaffMessage(payload.start_time, bookedCount, capacity), code: SLOT_FULL_CODE },
          { status: 409 },
        );
      }
    }

    // Same engine as LIFF: time-range price + consecutive discount, or the
    // old flat price when there are no rules / plan below Professional.
    const { pricing, schemaReady: pricingSchemaReady } = await loadServicePricing(supabase, {
      shopId: profile.shop_id,
      serviceId: payload.service_id,
      servicePrice: Number((service as unknown as { price?: number } | null)?.price ?? 0),
      planCode,
    });
    const quote = quoteOrder(pricing, [
      {
        date: payload.booking_date,
        startTime: payload.start_time,
        slotCount,
        unitMinutes: unitMin,
        branchId: payload.branch_id,
        resourceId: assignedResource?.resource_id ?? null,
        resourceUnitPrice: assignedResource?.unit_price ?? null,
      },
    ]);
    const priceLine = quote.lines[0];

    // Staff may take the hours from the customer's prepaid package.
    let packagePlan: PackagePlan | null = null;
    if (payload.customer_package_id && payload.counter_payment) {
      return NextResponse.json({ error: staffText(lang, 'package_no_payment'), code: 'package' }, { status: 400 });
    }
    if (payload.customer_package_id) {
      if (!customerId) return NextResponse.json({ error: staffText(lang, 'customer_not_found'), code: 'package_unavailable' }, { status: 409 });
      const planned = await planPackageCharge(createAdminClient(), {
        shopId: profile.shop_id,
        customerId,
        customerPackageId: payload.customer_package_id,
        serviceId: payload.service_id,
        queues: [{ date: payload.booking_date, startTime: payload.start_time, slotCount, unitMinutes: unitMin }],
      });
      if (!planned.ok) return NextResponse.json({ error: planned.message, code: planned.code }, { status: planned.status });
      packagePlan = planned;
    }

    const { data: inserted, error } = await supabase
      .from('bookings')
      .insert({
        company_id: profile.company_id,
        shop_id: profile.shop_id,
        branch_id: payload.branch_id,
        service_id: payload.service_id,
        customer_id: customerId,
        line_user_id: lineUserPk,
        booking_date: payload.booking_date,
        start_time: payload.start_time,
        end_time: endTime,
        // queue_number is issued by the assign_queue_number trigger (202609220001).
        status: payload.status,
        party_size: partySize,
        resource_id: assignedResource?.resource_id ?? null,
        resource_name: assignedResource?.resource_name ?? null,
        resource_capacity: assignedResource?.capacity ?? null,
        ...(pricingSchemaReady && priceLine ? { price_amount: priceLine.amount, price_breakdown: toStoredBreakdown(priceLine, { unitMinutes: unitMin, discount: pricing.enabled ? pricing.discount : null }) } : {}),
        note: payload.note,
        created_by: user.id,
        updated_by: user.id,
      })
      .select('id,queue_number')
      .single();

    if (error || !inserted) throw error ?? new Error('Create booking failed');
    const queueNumber = String(inserted.queue_number);

    if (packagePlan && customerId) {
      const redeemed = await redeemPackage(createAdminClient(), {
        shopId: profile.shop_id,
        customerId,
        customerPackageId: packagePlan.pkg.id,
        items: [{ bookingId: inserted.id, minutes: packagePlan.minutes }],
        actor: user.id,
      });
      if (!redeemed.ok) {
        await supabase.from('bookings').update({ status: 'cancelled', is_deleted: true }).eq('id', inserted.id).eq('shop_id', profile.shop_id);
        return NextResponse.json({ error: redeemed.message, code: redeemed.code }, { status: redeemed.status });
      }
    }

    await supabase.from('booking_logs').insert({
      company_id: profile.company_id,
      shop_id: profile.shop_id,
      booking_id: inserted.id,
      action: 'create',
      description: `Created booking ${queueNumber}`,
      created_by: user.id,
      updated_by: user.id,
    });

    if (assignedResource?.resource_id) {
      await supabase.from('booking_resource_assignments').insert({
        company_id: profile.company_id,
        shop_id: profile.shop_id,
        branch_id: payload.branch_id,
        booking_id: inserted.id,
        resource_id: assignedResource.resource_id,
        assigned_by: user.id,
        note: payload.resource_id ? 'manual_assign' : 'auto_assign_by_party_size',
      });
    }

    await safeCreateNotification(supabase, {
      companyId: profile.company_id,
      shopId: profile.shop_id,
      branchId: payload.branch_id,
      userId: user.id,
      type: 'booking_created',
      category: 'bookings',
      priority: 'medium',
      title: `New booking ${queueNumber}`,
      message: `Booking created for ${payload.booking_date} ${payload.start_time.slice(0, 5)}`,
      relatedType: 'booking',
      relatedId: inserted.id,
      actionUrl: '/portal/bookings',
      icon: 'EventAvailable',
      color: '#2e7d32',
      metadata: { queue_number: queueNumber, status: payload.status },
      createdBy: user.id,
    });

    await safeSyncBookingToGoogleCalendar(profile.shop_id, inserted.id);

    let linePushSent = false;
    let linePushError: string | null = null;
    let qrPaymentCreated = false;
    // Staff already took the money: the confirm card waits and goes out in one
    // push together with the receipt (one unit of the shop's LINE quota).
    const counterPayment = payload.counter_payment ?? null;
    let counterLeadMessages: object[] = [];

    if (payload.line_user_external_id) {
      const adminLine = createAdminClient();
      const [{ data: shop }, { data: branch }] = await Promise.all([
        adminLine.from('shops').select('name,shop_key,line_channel_access_token').eq('id', profile.shop_id).maybeSingle(),
        adminLine.from('branches').select('branch_name').eq('id', payload.branch_id).maybeSingle(),
      ]);

      const token = shop?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
      const shopName = shop?.name ?? 'Queue Booking';
      // Cards follow the language this customer reads in LIFF (Thai when nothing is stored).
      const customerLang = await getLineUserLanguage(adminLine, { shopId: profile.shop_id, lineUserId: payload.line_user_external_id });
      const dateLabel = cardDateLabel(payload.booking_date, customerLang);
      const timeLabel = bookingTimeLabel(payload.start_time, endTime, slotCount);
      const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/+$/, '');
      const liffUrl = shop?.shop_key && appUrl ? `${appUrl}/liff/${encodeURIComponent(shop.shop_key)}` : undefined;

      // LINE booking confirmation
      const confirmMessage = bookingConfirmFlex({
        shopName,
        queueNumber,
        branch: branch?.branch_name ?? '-',
        service: (service as unknown as { service_name?: string } | null)?.service_name ?? '-',
        date: dateLabel,
        time: timeLabel,
        assignedTo: assignedResource?.resource_name ?? null,
        assignedLabel: assignedResource ? resourceTypeLabel(assignedResource.resource_type, customerLang) : null,
        liffUrl,
        bookingId: inserted.id,
        lang: customerLang,
      });
      if (!token) {
        linePushError = 'LINE token not configured';
      } else if (counterPayment) {
        counterLeadMessages = [confirmMessage];
      } else {
        try {
          await pushMessage(token, payload.line_user_external_id, [confirmMessage]);
          linePushSent = true;
        } catch (e) {
          linePushError = e instanceof Error ? e.message : 'LINE push failed';
        }
      }

      // Payment setup — non-blocking, never fails the booking. Nothing to
      // collect when the hours came from a prepaid package or staff already
      // received the money.
      if (!packagePlan && !counterPayment) try {
        const paymentPrice = quote.total;
        const payment = await resolvePaymentForBooking({
          bookingId: inserted.id,
          shopId: profile.shop_id,
          companyId: profile.company_id,
          shopKey: shop?.shop_key ?? null,
          amountTHB: paymentPrice,
          shopName,
          queueNumber,
          serviceName: (service as unknown as { service_name?: string } | null)?.service_name ?? '-',
          branchName: branch?.branch_name ?? '-',
          dateLabel,
          timeLabel,
          lang: customerLang,
          requestedMethod: payload.payment_method ?? null,
          requestedBankProvider: payload.bank_provider ?? null,
          // Staff usually book from a desktop; the hint is optional for Omise anyway.
          platformType: detectOmisePlatform(req.headers.get('user-agent')),
        });
        if (payment && token) {
          await pushMessage(token, payload.line_user_external_id, [payment.flex]);
          qrPaymentCreated = true;
        }
      } catch (payErr) {
        console.error('[payments] setup error (booking still created):', payErr instanceof Error ? payErr.message : payErr);
      }
    }

    // Counter payment: mark the new queue paid and send confirm + receipt in one
    // push. The queue is already created, so a failure here is reported, not thrown.
    let counterPaymentRecorded: boolean | null = null;
    let receiptSent = false;
    if (counterPayment) {
      const recorded = await recordCounterPayment(createAdminClient(), {
        shopId: profile.shop_id,
        companyId: profile.company_id,
        bookingId: inserted.id,
        method: counterPayment.method,
        amountTHB: counterPayment.amount,
        actorId: user.id,
        leadMessages: counterLeadMessages,
      });
      counterPaymentRecorded = recorded.ok;
      if (recorded.ok) {
        receiptSent = recorded.receiptSent;
        if (recorded.receiptSent) linePushSent = true;
        else if (recorded.hasLine && !linePushError) linePushError = staffText(lang, 'receipt_line_failed');
      } else {
        console.error('[counter_payment] new booking not marked paid:', recorded.code);
        // The confirm card was held back for the receipt push: send it on its own.
        if (payload.line_user_external_id && counterLeadMessages.length > 0) {
          try {
            const { data: lineShop } = await createAdminClient().from('shops').select('line_channel_access_token').eq('id', profile.shop_id).maybeSingle();
            const lineToken = lineShop?.line_channel_access_token || process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
            if (lineToken) {
              await pushMessage(lineToken, payload.line_user_external_id, counterLeadMessages);
              linePushSent = true;
            }
          } catch (e) {
            linePushError = e instanceof Error ? e.message : 'LINE push failed';
          }
        }
      }
    }

    // 80 / 90 / 100 % of the monthly quota → bell + owner LINE, once per threshold.
    after(() =>
      safeNotifyQuotaThreshold(createAdminClient(), {
        companyId: profile.company_id,
        shopId: profile.shop_id,
        before: monthlyCount ?? 0,
        after: (monthlyCount ?? 0) + 1,
        limit: monthlyLimit,
        period: quotaPeriodKey(bounds),
        planCode,
      }),
    );

    return NextResponse.json({
      data: {
        ok: true,
        id: inserted.id,
        queue_number: queueNumber,
        line_push_sent: linePushSent,
        line_push_error: linePushError,
        qr_payment_created: qrPaymentCreated,
        // null = no counter payment asked; false = queue created but the money was not recorded.
        counter_payment_recorded: counterPaymentRecorded,
        receipt_sent: receiptSent,
      },
    });
  } catch (e) {
    const quota = subscriptionErrorResponse(e, lang);
    if (quota) return quota;
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/** Roles allowed to bring a cancelled booking back. */
const RESTORE_ROLES = new Set<string>(['super_admin', 'shop_owner', 'branch_manager']);

type RestoreRow = {
  id: string;
  queue_number: string | null;
  status: string;
  branch_id: string | null;
  service_id: string | null;
  booking_date: string;
  start_time: string;
  end_time: string | null;
  resource_id: string | null;
  resource_name: string | null;
  note: string | null;
  is_deleted: boolean | null;
  payment_hold_booking_id?: string | null;
};

const RESTORE_COLUMNS = 'id,queue_number,status,branch_id,service_id,booking_date,start_time,end_time,resource_id,resource_name,note,is_deleted';

/**
 * Bring a cancelled booking back as `confirmed` (e.g. the payment cron
 * cancelled it and the customer paid late). Every queue of the same held LIFF
 * order comes back with it. Each queue is checked first: its resource must be
 * free and its slot not full — a full slot returns 409 `slot_full` once so
 * staff can confirm the overbook, same as create / move. The payment hold is
 * cleared so the cron never touches the queue again; payment rows are left as
 * they are (collect at the counter or check the slip inbox).
 */
async function restoreCancelledBooking(args: {
  supabase: Awaited<ReturnType<typeof requireAuthContext>>['supabase'];
  userId: string;
  shopId: string;
  companyId: string;
  bookingId: string;
  allowOverbook: boolean;
  lang: Lang;
}): Promise<NextResponse> {
  const { supabase, shopId, bookingId, lang } = args;

  // `payment_hold_booking_id` exists only after migration 202610250002.
  let withHold = true;
  let target: RestoreRow | null = null;
  {
    const { data, error } = await supabase
      .from('bookings')
      .select(`${RESTORE_COLUMNS},payment_hold_booking_id`)
      .eq('id', bookingId)
      .eq('shop_id', shopId)
      .maybeSingle();
    if (error) {
      withHold = false;
      const fallback = await supabase.from('bookings').select(RESTORE_COLUMNS).eq('id', bookingId).eq('shop_id', shopId).maybeSingle();
      if (fallback.error) throw fallback.error;
      target = fallback.data as RestoreRow | null;
    } else {
      target = data as RestoreRow | null;
    }
  }
  if (!target) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });

  const today = getTodayISOInBangkok();
  const check = checkRestorable(target, today);
  if (!check.ok) {
    return NextResponse.json(
      { error: restoreRefusedMessage(check.reason), code: check.reason === 'past' ? RESTORE_PAST_CODE : undefined },
      { status: 400 },
    );
  }

  let siblings: RestoreRow[] = [];
  if (withHold && target.payment_hold_booking_id) {
    const { data } = await supabase
      .from('bookings')
      .select(RESTORE_COLUMNS)
      .eq('shop_id', shopId)
      .eq('payment_hold_booking_id', target.payment_hold_booking_id)
      .eq('status', 'cancelled')
      .eq('is_deleted', false);
    siblings = (data ?? []) as RestoreRow[];
  }
  const group = restoreGroup(target, siblings, today);

  // Validate every queue before writing any (same seat checks as the late-slip restore).
  const seats = await checkRestoreSeats(supabase, { shopId, rows: group, allowOverbook: args.allowOverbook });
  if (!seats.ok) {
    return NextResponse.json(
      seats.kind === 'slot_full' ? { error: seats.message, code: seats.code } : { error: seats.message },
      { status: 409 },
    );
  }

  // Queues paid with a prepaid package got their minutes back on cancel; take
  // them again (all or nothing) before anything is restored.
  const packageAdmin = createAdminClient();
  const reredeemed: string[] = [];
  for (const row of group) {
    const result = await reredeemPackageForBooking(packageAdmin, { shopId, bookingId: row.id, actor: args.userId });
    if (!result.ok) {
      for (const id of reredeemed) await safeRefundPackageForBooking(packageAdmin, { shopId, bookingId: id, note: 'restore rolled back', actor: args.userId });
      return NextResponse.json({ error: staffText(lang, 'queue_prefixed', { queue: row.queue_number ?? row.id, message: result.message }), code: result.code }, { status: result.status });
    }
    reredeemed.push(row.id);
  }
  // Credit the cancel gave back (cancellation policy) is taken again; refused
  // when the customer already spent it.
  for (const row of group) {
    const reversed = await reverseCancelCredit(packageAdmin, { shopId, bookingId: row.id, actor: args.userId });
    if (!reversed.ok) {
      for (const id of reredeemed) await safeRefundPackageForBooking(packageAdmin, { shopId, bookingId: id, note: 'restore rolled back', actor: args.userId });
      return NextResponse.json({ error: staffText(lang, 'queue_prefixed', { queue: row.queue_number ?? row.id, message: reversed.message }), code: 'credit_insufficient' }, { status: 409 });
    }
  }

  const restored: RestoreRow[] = [];
  for (const row of group) {
    const update: Record<string, unknown> = { status: RESTORED_STATUS, note: restoredNote(row.note), updated_by: args.userId };
    if (withHold) update.payment_hold_booking_id = null;
    const { data: updated, error } = await supabase
      .from('bookings')
      .update(update)
      .eq('id', row.id)
      .eq('shop_id', shopId)
      .eq('status', 'cancelled')
      .select('id');
    if (error) throw error;
    if (updated && updated.length > 0) restored.push(row);
  }
  if (restored.length === 0) {
    return NextResponse.json({ error: staffText(lang, 'booking_status_changed') }, { status: 409 });
  }

  await supabase.from('booking_logs').insert(
    restored.map((r) => ({
      company_id: args.companyId,
      shop_id: shopId,
      booking_id: r.id,
      action: RESTORE_LOG_ACTION,
      description: `Restored ${r.queue_number ?? r.id} from cancelled to ${RESTORED_STATUS}${args.allowOverbook ? ' (overbook allowed)' : ''}`,
      created_by: args.userId,
    })),
  );

  const queues = restored.map((r) => r.queue_number ?? '-').join(', ');
  await safeCreateNotification(supabase, {
    companyId: args.companyId,
    shopId,
    branchId: target.branch_id,
    userId: args.userId,
    type: 'booking_confirmed',
    category: 'bookings',
    priority: 'medium',
    title: `${queues} — กู้คิวกลับแล้ว`,
    message: `คิว ${queues} (${target.booking_date} ${String(target.start_time).slice(0, 5)}) ถูกกู้กลับจากสถานะยกเลิกเป็นยืนยันแล้ว`,
    relatedType: 'booking',
    relatedId: target.id,
    actionUrl: `/portal/bookings?booking_id=${target.id}`,
    icon: 'EventAvailable',
    color: '#2e7d32',
    metadata: { prev_status: 'cancelled', next_status: RESTORED_STATUS, restored_ids: restored.map((r) => r.id) },
    createdBy: args.userId,
  });
  for (const r of restored) await safeSyncBookingToGoogleCalendar(shopId, r.id);

  // One "ร้านยืนยันคิวของคุณแล้ว" per restored queue (each card has its own cancel button).
  let lineNotified = false;
  for (const r of restored) {
    const notice = await safeNotifyBookingStatus({ shopId, bookingId: r.id, kind: 'approved' });
    lineNotified = lineNotified || notice.sent;
  }

  return NextResponse.json({
    data: { ok: true, line_notified: lineNotified, restored: restored.map((r) => ({ id: r.id, queue_number: r.queue_number })) },
  });
}

export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile, roles, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    const body = await req.json();
    const id = body.id as string;
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const { data: before } = await supabase
      .from('bookings')
      .select('id,queue_number,status,branch_id,service_id,booking_date,start_time,end_time,resource_id,resource_name,call_count')
      .eq('id', id)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    if (!before) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    assertBranchAllowed(branchScope, before.branch_id);

    // --- Restore ("กู้คิวกลับ"): cancelled → confirmed, owner / manager only ---
    if (body.restore === true) {
      if (!roles.some((r) => RESTORE_ROLES.has(r))) {
        return NextResponse.json({ error: staffText(lang, 'restore_forbidden') }, { status: 403 });
      }
      return restoreCancelledBooking({
        lang,
        supabase,
        userId: user.id,
        shopId: profile.shop_id,
        companyId: profile.company_id,
        bookingId: id,
        allowOverbook: body.allow_overbook === true,
      });
    }

    // --- Extend ("ต่อเวลา"): change only end_time of a resource booking ---
    if (body.end_time !== undefined) {
      const rawEnd = typeof body.end_time === 'string' ? body.end_time : '';
      const startMin = timeToMinutes(String(before.start_time));
      // A stored end before the start (old UTC bug) is ignored here; 00:00 is
      // end of day, so a booking already running to midnight cannot grow.
      const storedEndMin = startMin === null ? null : endTimeMinutes(before.end_time as string | null, startMin);
      const prevEndMin = startMin !== null && storedEndMin !== null && storedEndMin > startMin ? storedEndMin : null;
      const newEndMin = startMin === null ? null : endTimeMinutes(rawEnd, startMin);
      if (newEndMin === null || startMin === null) {
        return NextResponse.json({ error: staffText(lang, 'end_time_invalid') }, { status: 400 });
      }
      if (!(await isMultiSlotEnabled(supabase, profile.shop_id))) {
        return NextResponse.json({ error: staffText(lang, 'multi_slot_off'), code: MULTI_SLOT_UNAVAILABLE_CODE }, { status: 400 });
      }
      if (!before.resource_id) {
        return NextResponse.json({ error: staffText(lang, 'extend_needs_resource'), code: MULTI_SLOT_NEEDS_RESOURCE_CODE }, { status: 400 });
      }
      if (!isExtendableStatus(before.status as string)) {
        return NextResponse.json({ error: staffText(lang, 'extend_closed') }, { status: 400 });
      }
      if (newEndMin <= startMin || (prevEndMin !== null && newEndMin <= prevEndMin)) {
        return NextResponse.json({ error: staffText(lang, 'extend_not_later') }, { status: 400 });
      }
      const newEndTime = minutesToTime(newEndMin % END_OF_DAY_MINUTES);
      const startAt = new Date(`${String(before.booking_date)}T${String(before.start_time).slice(0, 5)}:00+07:00`);
      const endAt = new Date(startAt.getTime() + (newEndMin - startMin) * 60_000);
      const free = await isResourceFree(supabase, {
        shopId: profile.shop_id,
        resourceId: String(before.resource_id),
        startAt,
        endAt,
        excludeBookingId: id,
      });
      if (!free) {
        const { data: res } = await supabase
          .from('booking_resources')
          .select('resource_type')
          .eq('id', before.resource_id)
          .eq('shop_id', profile.shop_id)
          .maybeSingle();
        return NextResponse.json({ error: resourceBusyMessage(res?.resource_type ?? null) }, { status: 409 });
      }

      const { error } = await supabase
        .from('bookings')
        .update({ end_time: newEndTime, updated_by: user.id })
        .eq('id', id)
        .eq('shop_id', profile.shop_id);
      if (error) throw error;

      const queueLabel = before.queue_number ?? id;
      const description = `Extended ${queueLabel} to ${newEndTime.slice(0, 5)} (was ${String(before.end_time ?? '-').slice(0, 5)})`;
      await supabase.from('booking_logs').insert({
        company_id: profile.company_id,
        shop_id: profile.shop_id,
        booking_id: id,
        action: 'update',
        description,
        created_by: user.id,
      });
      await safeCreateNotification(supabase, {
        companyId: profile.company_id,
        shopId: profile.shop_id,
        branchId: before.branch_id,
        userId: user.id,
        type: 'booking_updated',
        category: 'bookings',
        priority: 'low',
        title: `${queueLabel} — ต่อเวลาถึง ${newEndTime.slice(0, 5)}`,
        message: description,
        relatedType: 'booking',
        relatedId: id,
        actionUrl: '/portal/bookings',
        icon: 'MoreTime',
        color: '#1565c0',
        metadata: { prev_end_time: before.end_time ?? null, new_end_time: newEndTime },
        createdBy: user.id,
      });
      await safeSyncBookingToGoogleCalendar(profile.shop_id, id);
      return NextResponse.json({ data: { ok: true, end_time: newEndTime } });
    }

    // --- Move: date / time and/or resource (trainer, stylist, table) in one step ---
    // One request so a slot + provider change validates once, writes once and
    // pushes the customer a single LINE notice.
    const wantsSlot = body.booking_date !== undefined || body.start_time !== undefined;
    const wantsResource = body.resource_id !== undefined;
    if (wantsSlot || wantsResource) {
      const newDate = (body.booking_date as string | undefined) ?? String(before.booking_date);
      const rawTime = (body.start_time as string | undefined) ?? String(before.start_time);
      const newTime = rawTime.length === 5 ? `${rawTime}:00` : rawTime;
      const prevResourceId = (before.resource_id as string | null) ?? null;
      const nextResourceId = wantsResource ? ((body.resource_id as string | null) || null) : prevResourceId;

      const slotChanged = newDate !== String(before.booking_date) || newTime.slice(0, 5) !== String(before.start_time).slice(0, 5);
      const resourceChanged = nextResourceId !== prevResourceId;
      if (!slotChanged && !resourceChanged) return NextResponse.json({ data: { ok: true, line_notified: false } });

      // Moving to another day follows the branch's advance-booking window too.
      // Only a date change is checked: a booking made before the limit was
      // tightened can still change its time or provider on its own day.
      if (newDate !== String(before.booking_date)) {
        const todayIso = toBangkokStamp(new Date()).date;
        const bookingWindow = await getBranchBookingWindow(supabase, profile.shop_id, String(before.branch_id));
        const minDate = resolveMinBookingDate(todayIso, bookingWindow);
        const maxDate = resolveMaxBookingDate(todayIso, bookingWindow);
        if (minDate && isBeforeBookingWindow(newDate, minDate)) {
          return NextResponse.json({ error: bookingWindowStartMessage(minDate, maxDate), code: BOOKING_WINDOW_CODE }, { status: 400 });
        }
        if (maxDate && isBeyondBookingWindow(newDate, maxDate)) {
          return NextResponse.json({ error: bookingWindowMessage(maxDate), code: BOOKING_WINDOW_CODE }, { status: 400 });
        }
      }

      const [{ data: svc }, { data: prevResource }, { data: selected }] = await Promise.all([
        supabase.from('services').select('duration_minutes,capacity_per_slot').eq('id', before.service_id).eq('shop_id', profile.shop_id).maybeSingle(),
        prevResourceId
          ? supabase.from('booking_resources').select('resource_type').eq('id', prevResourceId).eq('shop_id', profile.shop_id).maybeSingle()
          : Promise.resolve({ data: null as { resource_type: string | null } | null }),
        nextResourceId && resourceChanged
          ? supabase.from('booking_resources').select('id,resource_name,resource_type,capacity,service_ids').eq('id', nextResourceId).eq('shop_id', profile.shop_id).eq('is_deleted', false).eq('active', true).maybeSingle()
          : Promise.resolve({ data: null as { id: string; resource_name: string | null; resource_type: string | null; capacity: number | null; service_ids: string[] | null } | null }),
      ]);
      if (nextResourceId && resourceChanged && !selected) {
        return NextResponse.json({ error: staffText(lang, 'resource_not_found') }, { status: 400 });
      }
      if (selected && !resourceServesService(selected, before.service_id as string | null)) {
        return NextResponse.json(
          { error: resourceServiceMismatchMessage(resourceTypeLabel(selected.resource_type)) },
          { status: 400 },
        );
      }

      const startAt = new Date(`${newDate}T${newTime}+07:00`);
      // Keep the booking's own length (a multi-slot or extended booking stays long).
      const durationMin = bookingDurationMinutes(
        String(before.start_time),
        before.end_time as string | null,
        Math.max(Number(svc?.duration_minutes ?? 30), 5),
      );
      const endAt = new Date(startAt.getTime() + durationMin * 60_000);
      const newStartMin = timeToMinutes(newTime);
      // Ending exactly at midnight stores 00:00 (end of day, see endTimeMinutes).
      const endTime = newStartMin !== null && newStartMin + durationMin <= END_OF_DAY_MINUTES
        ? minutesToTime((newStartMin + durationMin) % END_OF_DAY_MINUTES)
        : `${String(endAt.getHours()).padStart(2, '0')}:${String(endAt.getMinutes()).padStart(2, '0')}:00`;

      // Whatever holds the booking after the move must be free in the target
      // window. Exclude this booking so its own old slot never blocks it.
      if (nextResourceId) {
        const free = await isResourceFree(supabase, {
          shopId: profile.shop_id,
          resourceId: nextResourceId,
          startAt,
          endAt,
          excludeBookingId: id,
        });
        if (!free) {
          const busyType = selected?.resource_type ?? prevResource?.resource_type ?? null;
          return NextResponse.json({ error: resourceBusyMessage(busyType) }, { status: 409 });
        }
      }

      // Moving into a full slot needs the same confirmation as creating one there.
      if (slotChanged && !nextResourceId && body.allow_overbook !== true && before.service_id && occupiesSlot(before.status)) {
        const slotKey = {
          shopId: profile.shop_id,
          branchId: String(before.branch_id),
          serviceId: String(before.service_id),
          date: newDate,
          startTime: newTime,
        };
        const [capacity, bookedCount] = await Promise.all([
          fetchSlotCapacity(supabase, slotKey, svc?.capacity_per_slot),
          countSlotBookings(supabase, { ...slotKey, excludeBookingId: id }),
        ]);
        if (isSlotFull(bookedCount, capacity)) {
          return NextResponse.json(
            { error: slotFullStaffMessage(newTime, bookedCount, capacity), code: SLOT_FULL_CODE },
            { status: 409 },
          );
        }
      }

      const update: Record<string, unknown> = { updated_by: user.id };
      if (slotChanged) {
        update.booking_date = newDate;
        update.start_time = `${newTime.slice(0, 5)}:00`;
        update.end_time = endTime;
      }
      if (resourceChanged) {
        update.resource_id = selected?.id ?? null;
        update.resource_name = selected?.resource_name ?? null;
        update.resource_capacity = selected ? Number(selected.capacity ?? 1) : null;
      }
      const { data: updatedRow, error } = await supabase
        .from('bookings')
        .update(update)
        .eq('id', id)
        .eq('shop_id', profile.shop_id)
        .select('queue_number')
        .maybeSingle();
      if (error) throw error;

      // Moving to another day can re-issue the queue number when the old one is
      // taken there (trigger trg_bookings_reassign_queue_number, 202611160001).
      const newQueueNumber = (updatedRow?.queue_number as string | null | undefined) ?? before.queue_number;
      const queueLabel = newQueueNumber ?? id;
      const nextResourceType = selected?.resource_type ?? prevResource?.resource_type ?? null;
      const assignedLabel = resourceTypeLabel(nextResourceType);
      const logLines: string[] = [];
      if (slotChanged) logLines.push(`Rescheduled ${before.queue_number ?? id} to ${newDate} ${newTime.slice(0, 5)}`);
      if (newQueueNumber && before.queue_number && newQueueNumber !== before.queue_number) {
        logLines.push(`Queue number ${before.queue_number} → ${newQueueNumber} (taken on ${newDate})`);
      }
      if (resourceChanged) {
        logLines.push(selected ? `Assigned ${assignedLabel} ${selected.resource_name} to ${queueLabel}` : `Removed assigned resource from ${queueLabel}`);
      }
      await supabase.from('booking_logs').insert({
        company_id: profile.company_id,
        shop_id: profile.shop_id,
        booking_id: id,
        action: 'update',
        description: logLines.join('; '),
        created_by: user.id,
      });

      await safeCreateNotification(supabase, {
        companyId: profile.company_id,
        shopId: profile.shop_id,
        branchId: before.branch_id,
        userId: user.id,
        type: slotChanged ? 'booking_rescheduled' : 'booking_updated',
        category: 'bookings',
        priority: 'medium',
        title: slotChanged
          ? `${queueLabel} rescheduled`
          : `${queueLabel} — ${selected ? `${assignedLabel}: ${selected.resource_name}` : 'ถอดผู้ให้บริการ'}`,
        message: logLines.join('; '),
        relatedType: 'booking',
        relatedId: id,
        actionUrl: '/portal/bookings',
        icon: slotChanged ? 'EventRepeat' : 'AssignmentInd',
        color: '#1565c0',
        metadata: {
          prev_date: before.booking_date,
          prev_time: before.start_time,
          new_date: newDate,
          new_time: newTime.slice(0, 5),
          prev_resource: before.resource_name ?? null,
          next_resource: resourceChanged ? selected?.resource_name ?? null : before.resource_name ?? null,
        },
        createdBy: user.id,
      });
      await safeSyncBookingToGoogleCalendar(profile.shop_id, id);

      // Customer notice: a moved slot always matters; a provider swap only when
      // the provider is a person (a different table is the shop's business).
      const personInvolved = isPersonResourceType(selected?.resource_type) || isPersonResourceType(prevResource?.resource_type);
      const kind = slotChanged ? 'moved' : resourceChanged && personInvolved ? 'reassigned' : null;
      let lineNotified = false;
      if (kind) {
        const notice = await safeNotifyBookingChange({
          shopId: profile.shop_id,
          bookingId: id,
          kind,
          prev: { booking_date: String(before.booking_date), start_time: String(before.start_time), resource_name: before.resource_name ?? null },
          resourceType: nextResourceType,
        });
        lineNotified = notice.sent;
      }
      return NextResponse.json({ data: { ok: true, line_notified: lineNotified } });
    }

    // --- Status update ---
    const status = body.status as string | undefined;
    if (!status) return NextResponse.json({ error: 'Missing status or date/time for reschedule' }, { status: 400 });

    // "เรียกคิว": stamp who called and how many times, so the signage sorts by
    // called_at and a repeat call can say "ครั้งที่ 2" in the customer's LINE.
    const isCall = isCallTransition(before.status as string, status);
    const callCount = isCall ? Number(before.call_count ?? 0) + 1 : Number(before.call_count ?? 0);
    const update: Record<string, unknown> = { status, updated_by: user.id };
    if (isCall) {
      update.called_at = new Date().toISOString();
      update.called_by = user.id;
      update.call_count = callCount;
    }

    const isCancelled = status === 'cancelled';
    // What the cancel gives back: package minutes (as always) and, with the
    // shop's cancellation policy on, store credit for a paid queue. Staff may
    // untick it in the dialog (`refund: false`). Planned before the write.
    const cancelAdmin = isCancelled ? createAdminClient() : null;
    const cancelPlan = cancelAdmin && before.status !== 'cancelled'
      ? await planBookingCancel(cancelAdmin, { shopId: profile.shop_id, bookingId: id, actor: 'staff', staffRefund: body.refund !== false })
      : null;

    const { error } = await supabase
      .from('bookings')
      .update(update)
      .eq('id', id)
      .eq('shop_id', profile.shop_id);
    if (error) throw error;

    // Not on no_show. Once per cancel (the DB refuses a second refund / grant).
    const cancelSettlement = cancelAdmin && before.status !== 'cancelled'
      ? await settleBookingCancel(cancelAdmin, { shopId: profile.shop_id, bookingId: id, plan: cancelPlan, note: 'cancelled by staff', actor: user.id })
      : null;
    const isApproval = isApprovalTransition(before.status as string, status);
    await safeCreateNotification(supabase, {
      companyId: profile.company_id,
      shopId: profile.shop_id,
      branchId: before.branch_id,
      userId: user.id,
      type: isCancelled ? 'booking_cancelled' : isApproval ? 'booking_confirmed' : status === 'called' ? 'booking_updated' : 'booking_confirmed',
      category: 'bookings',
      priority: isCancelled ? 'high' : 'medium',
      title: `${before.queue_number ?? 'Queue'} → ${status}`,
      message: isCall
        ? `Called ${before.queue_number ?? id} (call #${callCount})`
        : `Status changed from ${before.status} to ${status}`,
      relatedType: 'booking',
      relatedId: id,
      actionUrl: '/portal/bookings',
      icon: isCancelled ? 'Cancel' : isCall ? 'Campaign' : 'EventAvailable',
      color: isCancelled ? '#c62828' : '#1565c0',
      metadata: { prev_status: before.status, next_status: status, call_count: isCall ? callCount : undefined },
      createdBy: user.id,
    });
    await safeSyncBookingToGoogleCalendar(profile.shop_id, id);

    // Customer-facing LINE notices per transition. Each helper never throws.
    // - cancelled: only the first cancellation; re-saving must not push twice.
    // - called: "ถึงคิวของคุณแล้ว" (repeat calls re-push with the count).
    // - pending_approval → confirmed: "ร้านยืนยันคิวของคุณแล้ว".
    let lineNotified = false;
    if (isCancelled && shouldNotifyCancellation(before)) {
      const notice = await safeNotifyBookingChange({
        shopId: profile.shop_id,
        bookingId: id,
        kind: 'cancelled',
        prev: { booking_date: String(before.booking_date), start_time: String(before.start_time) },
      });
      lineNotified = notice.sent;
    } else if (isCall) {
      const notice = await safeNotifyBookingStatus({ shopId: profile.shop_id, bookingId: id, kind: 'called', callCount });
      lineNotified = notice.sent;
    } else if (isApproval) {
      const notice = await safeNotifyBookingStatus({ shopId: profile.shop_id, bookingId: id, kind: 'approved' });
      lineNotified = notice.sent;
    }
    return NextResponse.json({
      data: {
        ok: true,
        line_notified: lineNotified,
        call_count: isCall ? callCount : undefined,
        /** What a cancel gave back (cancellation policy / package). */
        cancel: cancelSettlement
          ? {
              outcome: cancelSettlement.outcome,
              credit_granted: cancelSettlement.creditGranted,
              credit_pending: cancelSettlement.creditPending,
              minutes_refunded: cancelSettlement.minutesRefunded,
            }
          : undefined,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function DELETE(req: Request) {
  try {
    const { supabase, user, profile, branchScope } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

    const { data: before } = await supabase
      .from('bookings')
      .select('id,queue_number,status,is_deleted,branch_id,booking_date,start_time')
      .eq('id', id)
      .eq('shop_id', profile.shop_id)
      .maybeSingle();
    if (!before) return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    assertBranchAllowed(branchScope, before.branch_id);

    const { error } = await supabase
      .from('bookings')
      .update({ is_deleted: true, status: 'cancelled', updated_by: user.id })
      .eq('id', id)
      .eq('shop_id', profile.shop_id);

    if (error) throw error;

    // Same as a staff cancel with "give back" ticked: package minutes, and store
    // credit for a paid queue when the shop's cancellation policy is on.
    if (before.status !== 'cancelled') {
      const cancelAdmin = createAdminClient();
      const cancelPlan = await planBookingCancel(cancelAdmin, { shopId: profile.shop_id, bookingId: id, actor: 'staff', staffRefund: true });
      await settleBookingCancel(cancelAdmin, { shopId: profile.shop_id, bookingId: id, plan: cancelPlan, note: 'deleted by staff', actor: user.id });
    }

    // Notify only after the soft-delete is committed, so a failed write never
    // tells the customer their queue is gone while the row is still live. The
    // lookup inside does not filter is_deleted, so the row is still found.
    // A booking that was already cancelled or deleted was told once already.
    if (shouldNotifyCancellation(before)) {
      await safeNotifyBookingChange({
        shopId: profile.shop_id,
        bookingId: before.id,
        kind: 'cancelled',
        prev: { booking_date: String(before.booking_date), start_time: String(before.start_time) },
      });
    }

    if (before) {
      await safeCreateNotification(supabase, {
        companyId: profile.company_id,
        shopId: profile.shop_id,
        branchId: before.branch_id,
        userId: user.id,
        type: 'booking_cancelled',
        category: 'bookings',
        priority: 'high',
        title: `${before.queue_number ?? 'Queue'} cancelled`,
        message: 'Booking was cancelled by staff',
        relatedType: 'booking',
        relatedId: before.id,
        actionUrl: '/portal/bookings',
        icon: 'Cancel',
        color: '#c62828',
        metadata: { deleted: true },
        createdBy: user.id,
      });
      await safeSyncBookingToGoogleCalendar(profile.shop_id, before.id);
    }
    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { isValidLiffId, normalizeLiffId } from '@/lib/line/liff-id';
import { isBookingEchoEnabled } from '@/lib/line/booking-echo';
import { isFallbackReplyEnabled } from '@/lib/line/fallback-reply';
import { isCheckQueueReplyEnabled } from '@/lib/line/check-queue-reply';
import { getReminderSettings, REMINDER_PRESETS } from '@/lib/line/booking-reminder';

const PatchSchema = z.object({
  line_channel_access_token: z.string().trim().max(500).optional().nullable(),
  line_channel_secret: z.string().trim().max(200).optional().nullable(),
  liff_id: z.string().trim().max(200).optional().nullable(),
  liff_id_login_shop: z.string().trim().max(200).optional().nullable(),
  auto_reply_enabled: z.boolean().optional(),
  booking_echo_enabled: z.boolean().optional(),
  fallback_reply_enabled: z.boolean().optional(),
  check_queue_reply_enabled: z.boolean().optional(),
  reminder_enabled: z.boolean().optional(),
  // Only the portal presets are accepted; the DB range is wider on purpose.
  reminder_minutes: z
    .number()
    .int()
    .refine((v) => (REMINDER_PRESETS as readonly number[]).includes(v), { message: 'reminder_minutes ต้องเป็นค่าที่ระบบกำหนดไว้' })
    .optional(),
});

/** Marker prefix of a masked secret hint, e.g. "••••abcd". */
const MASK_PREFIX = '••••';

/**
 * Show only the last 4 characters of a stored secret.
 *
 * @param value - Stored secret or null.
 * @returns Masked hint, or null when nothing is stored.
 */
function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  return `${MASK_PREFIX}${value.slice(-4)}`;
}

/**
 * True when the client did not send a new secret: field omitted, or the
 * masked hint from GET sent back unchanged.
 */
function isMaskedOrUnchanged(value: string | null | undefined): boolean {
  return value === undefined || (typeof value === 'string' && value.startsWith(MASK_PREFIX));
}

export async function GET(req: Request) {
  try {
    const { supabase, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const { data, error } = await supabase
      .from('shops')
      .select('id,name,shop_key,line_channel_access_token,line_channel_secret,liff_id,liff_id_login_shop,auto_reply_enabled')
      .eq('id', profile.shop_id)
      .single();
    if (error) throw error;
    // Read separately so a not-yet-migrated column cannot blank the whole page.
    const [bookingEchoEnabled, fallbackReplyEnabled, checkQueueReplyEnabled, reminder] = await Promise.all([
      isBookingEchoEnabled(supabase, profile.shop_id as string),
      isFallbackReplyEnabled(supabase, profile.shop_id as string),
      isCheckQueueReplyEnabled(supabase, profile.shop_id as string),
      getReminderSettings(supabase, profile.shop_id as string),
    ]);
    // Secrets never leave the server in full: the form shows a hint and sends
    // a new value only when the owner types one.
    const { line_channel_access_token: token, line_channel_secret: secret, ...rest } = data as Record<string, unknown> & {
      line_channel_access_token?: string | null;
      line_channel_secret?: string | null;
    };
    return NextResponse.json({
      data: {
        ...rest,
        line_channel_access_token: maskSecret(token),
        line_channel_secret: maskSecret(secret),
        line_channel_access_token_set: Boolean(token),
        line_channel_secret_set: Boolean(secret),
        booking_echo_enabled: bookingEchoEnabled,
        fallback_reply_enabled: fallbackReplyEnabled,
        check_queue_reply_enabled: checkQueueReplyEnabled,
        reminder_enabled: reminder.enabled,
        reminder_minutes: reminder.minutes,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { supabase, user, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner'] });
    const body = PatchSchema.parse(await req.json());

    // Accept a pasted LIFF URL and store the bare ID. Saving the URL verbatim
    // used to succeed and then break booking with no visible cause.
    const liffId = normalizeLiffId(body.liff_id);
    const liffIdLoginShop = normalizeLiffId(body.liff_id_login_shop);

    for (const [label, value] of [
      [staffText(lang, 'liff_booking_label'), liffId],
      [staffText(lang, 'liff_member_label'), liffIdLoginShop],
    ] as const) {
      if (value && !isValidLiffId(value)) {
        return NextResponse.json(
          { error: staffText(lang, 'liff_id_format', { label }) },
          { status: 400 }
        );
      }
    }

    const { data: beforeShop } = await supabase
      .from('shops')
      .select('id,line_channel_access_token,line_channel_secret,liff_id,liff_id_login_shop,auto_reply_enabled')
      .eq('id', profile.shop_id)
      .maybeSingle();

    // A masked hint (or an omitted field) means "keep what is stored"; an
    // explicit empty string clears it.
    const tokenPatch = isMaskedOrUnchanged(body.line_channel_access_token)
      ? {}
      : { line_channel_access_token: body.line_channel_access_token || null };
    const secretPatch = isMaskedOrUnchanged(body.line_channel_secret)
      ? {}
      : { line_channel_secret: body.line_channel_secret || null };

    const { error } = await supabase
      .from('shops')
      .update({
        ...tokenPatch,
        ...secretPatch,
        liff_id: liffId || null,
        liff_id_login_shop: liffIdLoginShop || null,
        auto_reply_enabled: Boolean(body.auto_reply_enabled),
        updated_by: user.id,
      })
      .eq('id', profile.shop_id);
    if (error) throw error;

    // Kept out of the update above on purpose: the column ships in migration
    // 202608240002, and a missing column must not block a token change.
    let bookingEchoEnabled: boolean | null = null;
    if (body.booking_echo_enabled !== undefined) {
      const { error: echoError } = await supabase
        .from('shops')
        .update({ booking_echo_enabled: body.booking_echo_enabled, updated_by: user.id })
        .eq('id', profile.shop_id);
      if (echoError) console.error('[line_settings_booking_echo_failed]', echoError.message);
      else bookingEchoEnabled = body.booking_echo_enabled;
    }

    // Same isolation for the fallback-reply column (migration 202610020001).
    // Unlike the others, a failure is reported back (after the rest is saved
    // and audited): this switch changes what customers see, so a silent no-op
    // would leave the shop believing the menu is off when it is not.
    let fallbackReplyEnabled: boolean | null = null;
    let fallbackReplyFailed = false;
    if (body.fallback_reply_enabled !== undefined) {
      const { error: fallbackError } = await supabase
        .from('shops')
        .update({ fallback_reply_enabled: body.fallback_reply_enabled, updated_by: user.id })
        .eq('id', profile.shop_id);
      if (fallbackError) {
        console.error('[line_settings_fallback_reply_failed]', fallbackError.message);
        fallbackReplyFailed = true;
      } else {
        fallbackReplyEnabled = body.fallback_reply_enabled;
      }
    }

    // Same isolation for the check-queue-reply column (migration 202612210001).
    // Turning it ON and failing is reported back: the shop would otherwise
    // believe customers get an answer. A failed OFF equals the default (off).
    let checkQueueReplyEnabled: boolean | null = null;
    let checkQueueReplyFailed = false;
    if (body.check_queue_reply_enabled !== undefined) {
      const { error: checkQueueError } = await supabase
        .from('shops')
        .update({ check_queue_reply_enabled: body.check_queue_reply_enabled, updated_by: user.id })
        .eq('id', profile.shop_id);
      if (checkQueueError) {
        console.error('[line_settings_check_queue_reply_failed]', checkQueueError.message);
        checkQueueReplyFailed = body.check_queue_reply_enabled === true;
      } else {
        checkQueueReplyEnabled = body.check_queue_reply_enabled;
      }
    }

    // Same isolation for the reminder columns (migration 202609120004).
    let reminderAfter: { enabled: boolean; minutes: number } | null = null;
    if (body.reminder_enabled !== undefined || body.reminder_minutes !== undefined) {
      const patch: Record<string, unknown> = { updated_by: user.id };
      if (body.reminder_enabled !== undefined) patch.reminder_enabled = body.reminder_enabled;
      if (body.reminder_minutes !== undefined) patch.reminder_minutes = body.reminder_minutes;
      const { error: reminderError } = await supabase.from('shops').update(patch).eq('id', profile.shop_id);
      if (reminderError) console.error('[line_settings_reminder_failed]', reminderError.message);
      else reminderAfter = await getReminderSettings(supabase, profile.shop_id as string);
    }

    await writeAuditLog({
      companyId: profile.company_id,
      shopId: profile.shop_id,
      userId: user.id,
      action: 'line_settings_token_changed',
      targetTable: 'shops',
      targetId: profile.shop_id ?? null,
      payload: {
        before: {
          liff_id: beforeShop?.liff_id ?? null,
          liff_id_login_shop: beforeShop?.liff_id_login_shop ?? null,
          auto_reply_enabled: beforeShop?.auto_reply_enabled ?? null,
          has_line_channel_access_token: Boolean(beforeShop?.line_channel_access_token),
          has_line_channel_secret: Boolean(beforeShop?.line_channel_secret),
        },
        after: {
          liff_id: liffId || null,
          liff_id_login_shop: liffIdLoginShop || null,
          auto_reply_enabled: Boolean(body.auto_reply_enabled),
          booking_echo_enabled: bookingEchoEnabled,
          fallback_reply_enabled: fallbackReplyEnabled,
          check_queue_reply_enabled: checkQueueReplyEnabled,
          reminder_enabled: reminderAfter?.enabled ?? null,
          reminder_minutes: reminderAfter?.minutes ?? null,
          has_line_channel_access_token: 'line_channel_access_token' in tokenPatch
            ? Boolean(tokenPatch.line_channel_access_token)
            : Boolean(beforeShop?.line_channel_access_token),
          has_line_channel_secret: 'line_channel_secret' in secretPatch
            ? Boolean(secretPatch.line_channel_secret)
            : Boolean(beforeShop?.line_channel_secret),
        },
      },
    });

    if (fallbackReplyFailed) {
      return NextResponse.json(
        { error: staffText(lang, 'fallback_reply_not_saved') },
        { status: 500 }
      );
    }

    if (checkQueueReplyFailed) {
      return NextResponse.json(
        { error: staffText(lang, 'check_queue_reply_not_saved') },
        { status: 500 }
      );
    }

    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

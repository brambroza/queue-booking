import type { Lang } from '@/lib/i18n/types';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';
import { fetchOaIdentity, platformLineToken } from '@/lib/line/owner-line-server';
import { LineApiError } from '@/lib/line/rich-menu/line-api';
import {
  PlatformRichMenuError,
  loadPlatformRichMenu,
  publishPlatformRichMenu,
  unpublishPlatformRichMenu,
} from '@/lib/platform-bot/rich-menu-server';
import { PLATFORM_RICH_MENU_BUTTONS, PLATFORM_RICH_MENU_IMAGE_PATH } from '@/lib/platform-bot/rich-menu';

/**
 * super_admin: the four-button rich menu of the platform OA (QueueBooking).
 * GET state · POST create on LINE + upload the image + set as default ·
 * DELETE unpublish. No body: the menu is fixed in code.
 *
 * The menu goes to the OA that owns the env token (`LINE_CHANNEL_ACCESS_TOKEN`),
 * never to a shop's OA: no shop token is read here. GET returns that OA's name
 * and basic id as LINE reports them, and POST refuses when LINE cannot say
 * which OA the token belongs to.
 */

/**
 * Map a LINE / config error to a response the admin can read.
 * @param e Thrown error.
 * @param lang Request language.
 */
function failure(e: unknown, lang: Lang): NextResponse {
  if (e instanceof PlatformRichMenuError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof LineApiError) {
    console.error('[platform-oa/rich-menu] LINE:', e.status, e.message);
    return NextResponse.json({ error: staffText(lang, 'line_rejected', { status: e.status }) }, { status: 502 });
  }
  return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
}

export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    await requireAuthContext({ roles: ['super_admin'] });
    const token = platformLineToken();
    const [state, oa] = await Promise.all([loadPlatformRichMenu(createAdminClient()), fetchOaIdentity(token)]);
    return NextResponse.json({
      data: {
        ...state,
        configured: Boolean(token),
        oa,
        image_path: PLATFORM_RICH_MENU_IMAGE_PATH,
        buttons: PLATFORM_RICH_MENU_BUTTONS.map((b) => b.label),
      },
    });
  } catch (e) {
    return failure(e, lang);
  }
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user } = await requireAuthContext({ roles: ['super_admin'] });
    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'ownerLine', `platform-rich-menu:${user.id}`))) return tooManyRequests(lang);
    const token = platformLineToken();
    if (!token) return NextResponse.json({ error: staffText(lang, 'platform_token_missing') }, { status: 400 });

    const oa = await fetchOaIdentity(token);
    if (!oa) {
      return NextResponse.json({ error: staffText(lang, 'platform_token_unverified') }, { status: 502 });
    }

    const state = await publishPlatformRichMenu(admin, token, user.id);
    await writeAuditLog({
      userId: user.id,
      action: 'platform_oa_rich_menu_published',
      targetTable: 'platform_settings',
      payload: { rich_menu_id: state.rich_menu_id, oa_basic_id: oa.basic_id, oa_name: oa.display_name },
    });
    return NextResponse.json({ data: state });
  } catch (e) {
    return failure(e, lang);
  }
}

export async function DELETE(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user } = await requireAuthContext({ roles: ['super_admin'] });
    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'ownerLine', `platform-rich-menu:${user.id}`))) return tooManyRequests(lang);
    const token = platformLineToken();
    if (!token) return NextResponse.json({ error: staffText(lang, 'platform_token_missing') }, { status: 400 });

    const state = await unpublishPlatformRichMenu(admin, token, user.id);
    await writeAuditLog({ userId: user.id, action: 'platform_oa_rich_menu_unpublished', targetTable: 'platform_settings' });
    return NextResponse.json({ data: state });
  } catch (e) {
    return failure(e, lang);
  }
}

import type { Lang } from '@/lib/i18n/types';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/audit/activity-log';
import { hitRateLimit, tooManyRequests } from '@/lib/security/rate-limit';
import { lineAddFriendUrl } from '@/lib/line/customer-guide';
import {
  OWNER_LINK_CODE_TTL_MINUTES,
  generateOwnerLinkCode,
  hashOwnerLinkCode,
  oaMessageUrl,
  ownerLinkMessage,
} from '@/lib/line/owner-line';
import { fetchOaBasicId, loadShopPlatformLinks, platformLineToken, safePushOwnerLine } from '@/lib/line/owner-line-server';
import { MAX_PLATFORM_LINKS_PER_SHOP, canAddLink } from '@/lib/line/platform-links';

/**
 * LINE accounts of the shop's people on the platform OA (QueueBooking): they
 * get the shop's alerts there and may ask the bot to check the shop's setup.
 *
 * GET list (shop_owner, branch_manager) · POST `create_code` | `test`
 * (shop_owner) · DELETE one person (shop_owner). Every query is scoped to the
 * caller's own shop; a link id of another shop answers 404.
 */

const PostSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('create_code') }),
  z.object({ action: z.literal('test'), link_id: z.string().uuid() }),
]);
const DeleteSchema = z.object({ link_id: z.string().uuid() });

/** Text in the caller's language. @param lang Request language. */
const NOT_READY = (lang: Lang) => staffText(lang, 'not_migrated');

export async function GET(req: Request) {
  try {
    const { profile, roles } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const shopId = profile.shop_id as string;
    const admin = createAdminClient();
    const token = platformLineToken();

    const [{ available, links }, pending, basicId] = await Promise.all([
      loadShopPlatformLinks(admin, shopId),
      admin.from('shops').select('platform_line_link_code_expires_at').eq('id', shopId).maybeSingle(),
      fetchOaBasicId(token),
    ]);
    if (!available) return NextResponse.json({ data: { available: false } });

    const expires = pending.error ? null : (pending.data as { platform_line_link_code_expires_at?: string | null } | null)?.platform_line_link_code_expires_at ?? null;
    return NextResponse.json({
      data: {
        available: true,
        can_manage: roles.includes('super_admin') || roles.includes('shop_owner'),
        limit: MAX_PLATFORM_LINKS_PER_SHOP,
        platform_oa: { configured: Boolean(token), basic_id: basicId, add_friend_url: lineAddFriendUrl(basicId) },
        code_pending_until: expires && new Date(expires).getTime() > Date.now() ? expires : null,
        // The LINE user id stays on the server: the portal only needs the row id.
        links: links.map((l) => ({
          id: l.id,
          display_name: l.display_name ?? null,
          linked_at: l.linked_at ?? null,
          blocked: Boolean(l.blocked_at),
        })),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner'] });
    const parsed = PostSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });

    const shopId = profile.shop_id as string;
    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'ownerLine', `platform:${shopId}`))) return tooManyRequests(lang);

    const token = platformLineToken();
    if (!token) return NextResponse.json({ error: staffText(lang, 'platform_oa_not_ready') }, { status: 503 });

    const { available, links } = await loadShopPlatformLinks(admin, shopId);
    if (!available) return NextResponse.json({ error: NOT_READY(lang) }, { status: 503 });

    if (parsed.data.action === 'test') {
      const linkId = parsed.data.link_id;
      if (!links.some((l) => l.id === linkId)) return NextResponse.json({ error: staffText(lang, 'item_not_found') }, { status: 404 });
      const result = await safePushOwnerLine(
        admin,
        shopId,
        'ทดสอบการแจ้งเตือนจาก QueueBooking ✅\nต่อไปนี้ระบบจะแจ้งเรื่องสำคัญของร้านมาที่แชทนี้',
        { only: 'platform', linkId },
      );
      if (!result.sent) {
        return NextResponse.json({ error: staffText(lang, 'platform_push_failed') }, { status: 400 });
      }
      return NextResponse.json({ data: { sent: true } });
    }

    if (!canAddLink(links.length)) {
      return NextResponse.json(
        { error: staffText(lang, 'link_limit', { max: MAX_PLATFORM_LINKS_PER_SHOP }), code: 'link_limit' },
        { status: 409 },
      );
    }

    const code = generateOwnerLinkCode();
    const expiresAt = new Date(Date.now() + OWNER_LINK_CODE_TTL_MINUTES * 60_000).toISOString();
    const { error } = await admin
      .from('shops')
      .update({ platform_line_link_code_hash: hashOwnerLinkCode(code), platform_line_link_code_expires_at: expiresAt })
      .eq('id', shopId);
    if (error) {
      console.error('[platform-line-links] create code failed:', error.message);
      return NextResponse.json({ error: NOT_READY(lang) }, { status: 503 });
    }

    const message = ownerLinkMessage(code);
    const basicId = await fetchOaBasicId(token);
    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'platform_line_link_code_created',
      targetTable: 'shops',
      targetId: shopId,
    });
    return NextResponse.json({
      data: {
        code,
        message,
        expires_at: expiresAt,
        basic_id: basicId,
        add_friend_url: lineAddFriendUrl(basicId),
        oa_message_url: oaMessageUrl(basicId, message),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function DELETE(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner'] });
    const parsed = DeleteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });

    const shopId = profile.shop_id as string;
    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'ownerLine', `platform:${shopId}`))) return tooManyRequests(lang);

    // Tenant scope: the row must belong to the caller's shop.
    const { data, error } = await admin
      .from('shop_platform_line_links')
      .delete()
      .eq('id', parsed.data.link_id)
      .eq('shop_id', shopId)
      .select('id,line_user_id,display_name')
      .maybeSingle();
    if (error) {
      console.error('[platform-line-links] unlink failed:', error.message);
      return NextResponse.json({ error: NOT_READY(lang) }, { status: 503 });
    }
    if (!data) return NextResponse.json({ error: staffText(lang, 'item_not_found') }, { status: 404 });
    const removed = data as { id: string; line_user_id: string; display_name?: string | null };

    // The old single column must not bring this person back if the table is ever unavailable.
    const legacy = await admin
      .from('shops')
      .update({ platform_line_user_id: null, platform_line_display_name: null, platform_line_linked_at: null })
      .eq('id', shopId)
      .eq('platform_line_user_id', removed.line_user_id);
    if (legacy.error) console.warn('[platform-line-links] legacy column not cleared:', legacy.error.message);

    await writeAuditLog({
      companyId: profile.company_id,
      shopId,
      userId: user.id,
      action: 'platform_line_unlinked',
      targetTable: 'shop_platform_line_links',
      targetId: removed.id,
      payload: { display_name: removed.display_name ?? null },
    });
    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

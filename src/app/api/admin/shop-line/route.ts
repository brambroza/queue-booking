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
import { MAX_PLATFORM_LINKS_PER_SHOP, canAddLink, isMissingLinksTableError } from '@/lib/line/platform-links';

/**
 * super_admin: link each shop owner's LINE to the platform OA (QueueBooking)
 * for owner alerts. GET status of every shop · POST `create_code` | `test` ·
 * DELETE unlink. The owner finishes the link by sending the code to the OA
 * (`/api/line/webhook/platform`).
 *
 * A shop may link up to five people (`shop_platform_line_links`); the same
 * table the shop manages itself at `/api/platform-line-links`. While that table
 * does not exist the old single column on `shops` is used.
 */

const ShopIdSchema = z.string().uuid();
const PostSchema = z.object({ shop_id: ShopIdSchema, action: z.enum(['create_code', 'test']), link_id: z.string().uuid().optional() });
const DeleteSchema = z.object({ shop_id: ShopIdSchema, link_id: z.string().uuid().optional() });

type PlatformRow = {
  id: string;
  platform_line_user_id?: string | null;
  platform_line_display_name?: string | null;
  platform_line_linked_at?: string | null;
  platform_line_link_code_expires_at?: string | null;
};
type ShopOaRow = { id: string; owner_line_user_id?: string | null; owner_line_display_name?: string | null };

export type ShopLinePerson = { id: string; display_name: string | null; linked_at: string | null; blocked: boolean };

export type ShopLineStatus = {
  platform: {
    linked: boolean;
    display_name: string | null;
    linked_at: string | null;
    code_pending_until: string | null;
    /** People linked on the platform OA; empty while the links table is missing. */
    people: ShopLinePerson[];
  };
  shop_oa: { linked: boolean; display_name: string | null };
};

/** Webhook URL to paste into the QueueBooking channel in LINE Developers. */
function platformWebhookUrl(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '');
  return `${base}/api/line/webhook/platform`;
}

export async function GET(req: Request) {
  try {
    await requireAuthContext({ roles: ['super_admin'] });
    const admin = createAdminClient();
    const token = platformLineToken();

    // Each link has its own migration; read them apart so one missing column set does not blank the other.
    const [platform, shopOa, basicId, linkRows] = await Promise.all([
      admin
        .from('shops')
        .select('id,platform_line_user_id,platform_line_display_name,platform_line_linked_at,platform_line_link_code_expires_at')
        .eq('is_deleted', false),
      admin.from('shops').select('id,owner_line_user_id,owner_line_display_name').eq('is_deleted', false),
      fetchOaBasicId(token),
      admin.from('shop_platform_line_links').select('id,shop_id,display_name,linked_at,blocked_at').order('linked_at', { ascending: true }),
    ]);
    const linksAvailable = !linkRows.error;
    if (linkRows.error && !isMissingLinksTableError(linkRows.error)) console.error('[admin/shop-line] links:', linkRows.error.message);
    if (platform.error) console.error('[admin/shop-line] platform columns:', platform.error.message);

    const now = Date.now();
    const statuses: Record<string, ShopLineStatus> = {};
    const empty = (): ShopLineStatus => ({
      platform: { linked: false, display_name: null, linked_at: null, code_pending_until: null, people: [] },
      shop_oa: { linked: false, display_name: null },
    });
    for (const row of (platform.error ? [] : platform.data ?? []) as PlatformRow[]) {
      const s = (statuses[row.id] ??= empty());
      const pending = row.platform_line_link_code_expires_at;
      s.platform = {
        // Once the links table exists it is the only source; the old column is the fallback.
        linked: linksAvailable ? false : Boolean(row.platform_line_user_id),
        display_name: linksAvailable ? null : row.platform_line_display_name ?? null,
        linked_at: linksAvailable ? null : row.platform_line_linked_at ?? null,
        code_pending_until: pending && new Date(pending).getTime() > now ? pending : null,
        people: [],
      };
    }
    type LinkRow = { id: string; shop_id: string; display_name?: string | null; linked_at?: string | null; blocked_at?: string | null };
    for (const row of (linksAvailable ? linkRows.data ?? [] : []) as LinkRow[]) {
      const s = statuses[row.shop_id];
      if (!s) continue; // deleted shop
      s.platform.people.push({ id: row.id, display_name: row.display_name ?? null, linked_at: row.linked_at ?? null, blocked: Boolean(row.blocked_at) });
      if (!s.platform.linked) {
        s.platform.linked = true;
        s.platform.display_name = row.display_name ?? null;
        s.platform.linked_at = row.linked_at ?? null;
      }
    }
    for (const row of (shopOa.error ? [] : shopOa.data ?? []) as ShopOaRow[]) {
      const s = (statuses[row.id] ??= empty());
      s.shop_oa = { linked: Boolean(row.owner_line_user_id), display_name: row.owner_line_display_name ?? null };
    }

    return NextResponse.json({
      data: {
        available: !platform.error,
        multi_link: linksAvailable,
        link_limit: MAX_PLATFORM_LINKS_PER_SHOP,
        platform_oa: {
          configured: Boolean(token && process.env.LINE_CHANNEL_SECRET),
          basic_id: basicId,
          add_friend_url: lineAddFriendUrl(basicId),
          webhook_url: platformWebhookUrl(),
        },
        shops: statuses,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function POST(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user } = await requireAuthContext({ roles: ['super_admin'] });
    const parsed = PostSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });
    const { shop_id: shopId, action, link_id: linkId } = parsed.data;

    const admin = createAdminClient();
    if (!(await hitRateLimit(admin, 'ownerLine', `admin:${shopId}`))) return tooManyRequests(lang);

    const token = platformLineToken();
    if (!token) return NextResponse.json({ error: staffText(lang, 'platform_token_missing') }, { status: 400 });

    const { data: shop, error: shopError } = await admin
      .from('shops')
      .select('id,name,company_id')
      .eq('id', shopId)
      .eq('is_deleted', false)
      .maybeSingle();
    if (shopError) throw shopError;
    if (!shop) return NextResponse.json({ error: staffText(lang, 'shop_not_found') }, { status: 404 });

    if (action === 'test') {
      const result = await safePushOwnerLine(
        admin,
        shopId,
        `ทดสอบการแจ้งเตือนร้าน "${shop.name}" จาก QueueBooking ✅\nต่อไปนี้ระบบจะแจ้งเรื่องสำคัญของร้านมาที่แชทนี้`,
        { only: 'platform', linkId },
      );
      if (!result.sent) {
        const message = result.reason === 'not_linked'
          ? staffText(lang, 'shop_line_not_linked')
          : result.reason === 'not_migrated'
            ? staffText(lang, 'not_migrated')
            : staffText(lang, 'shop_line_push_failed');
        return NextResponse.json({ error: message }, { status: 400 });
      }
      return NextResponse.json({ data: { sent: true } });
    }

    const existing = await loadShopPlatformLinks(admin, shopId);
    if (existing.available && !canAddLink(existing.links.length)) {
      return NextResponse.json(
        { error: staffText(lang, 'shop_link_limit', { max: MAX_PLATFORM_LINKS_PER_SHOP }), code: 'link_limit' },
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
      console.error('[admin/shop-line] create code failed:', error.message);
      return NextResponse.json({ error: staffText(lang, 'link_code_failed') }, { status: 503 });
    }

    const message = ownerLinkMessage(code);
    const basicId = await fetchOaBasicId(token);
    await writeAuditLog({
      companyId: shop.company_id,
      shopId,
      userId: user.id,
      action: 'platform_line_code_created',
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
    const { user } = await requireAuthContext({ roles: ['super_admin'] });
    const parsed = DeleteSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });
    const { shop_id: shopId, link_id: linkId } = parsed.data;

    const admin = createAdminClient();

    // One person: remove that row only (scoped to the shop named in the request).
    if (linkId) {
      const removed = await admin
        .from('shop_platform_line_links')
        .delete()
        .eq('id', linkId)
        .eq('shop_id', shopId)
        .select('id,line_user_id,company_id')
        .maybeSingle();
      if (removed.error) throw removed.error;
      if (!removed.data) return NextResponse.json({ error: staffText(lang, 'item_not_found') }, { status: 404 });
      const row = removed.data as { id: string; line_user_id: string; company_id?: string | null };
      await admin
        .from('shops')
        .update({ platform_line_user_id: null, platform_line_display_name: null, platform_line_linked_at: null })
        .eq('id', shopId)
        .eq('platform_line_user_id', row.line_user_id);
      await writeAuditLog({
        companyId: row.company_id ?? null,
        shopId,
        userId: user.id,
        action: 'platform_line_unlinked',
        targetTable: 'shop_platform_line_links',
        targetId: row.id,
      });
      return NextResponse.json({ data: true });
    }

    // Whole shop: every linked person, the old column and any pending code.
    const cleared = await admin.from('shop_platform_line_links').delete().eq('shop_id', shopId);
    if (cleared.error && !isMissingLinksTableError(cleared.error)) throw cleared.error;
    const { data: shop, error } = await admin
      .from('shops')
      .update({
        platform_line_user_id: null,
        platform_line_display_name: null,
        platform_line_linked_at: null,
        platform_line_link_code_hash: null,
        platform_line_link_code_expires_at: null,
      })
      .eq('id', shopId)
      .select('id,company_id')
      .maybeSingle();
    if (error) throw error;
    if (!shop) return NextResponse.json({ error: staffText(lang, 'shop_not_found') }, { status: 404 });

    await writeAuditLog({
      companyId: shop.company_id,
      shopId,
      userId: user.id,
      action: 'platform_line_unlinked',
      targetTable: 'shops',
      targetId: shopId,
    });
    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

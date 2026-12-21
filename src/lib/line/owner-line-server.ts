/**
 * Server side of the owner LINE link: push an alert to the owner and store the
 * link when a webhook receives a valid code. Service-role client only.
 *
 * Two independent links, because a LINE user id is per provider:
 * - platform: owner is a friend of the QueueBooking OA (env token), linked by a
 *   super_admin from /portal/shop-subscriptions → `/api/line/webhook/platform`
 * - shop: owner is a friend of the shop's own OA (shop token), linked by the
 *   owner from /portal/line-settings → `/api/line/webhook/[shopKey]`
 * Alerts go to the platform link first and fall back to the shop link.
 *
 * The platform link is many-to-many (`shop_platform_line_links`): an alert goes
 * to every linked person who has not blocked the OA. While that table does not
 * exist (migration not run) the old single column `shops.platform_line_user_id`
 * is used.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { multicastMessage, pushMessage } from '@/lib/line/client';
import { normalizeBasicId } from '@/lib/line/customer-guide';
import { hashOwnerLinkCode, isOwnerLinkCodeValid } from '@/lib/line/owner-line';
import {
  activeRecipients,
  canAddLink,
  isLinkLimitDbError,
  isMissingLinksTableError,
  type PlatformLink,
  type PlatformLinkOutcome,
} from '@/lib/line/platform-links';

export type OwnerLineChannel = 'platform' | 'shop';

export type OwnerPushResult = {
  sent: boolean;
  channel?: OwnerLineChannel;
  reason?: 'not_linked' | 'no_token' | 'not_migrated' | 'push_failed';
};

type Deps = { push?: typeof pushMessage; multicast?: typeof multicastMessage; platformToken?: string };

/** QueueBooking OA token from env, or '' when not configured. */
export function platformLineToken(): string {
  return process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '';
}

type OwnerTargets = {
  platform_line_user_id?: string | null;
  owner_line_user_id?: string | null;
  line_channel_access_token?: string | null;
};

/** Read both links; each column set is optional so one missing migration does not hide the other. */
async function loadOwnerTargets(admin: SupabaseClient, shopId: string): Promise<OwnerTargets | null> {
  const [platform, shop] = await Promise.all([
    admin.from('shops').select('platform_line_user_id').eq('id', shopId).maybeSingle(),
    admin.from('shops').select('owner_line_user_id,line_channel_access_token').eq('id', shopId).maybeSingle(),
  ]);
  if (platform.error && shop.error) return null;
  return {
    ...(platform.error ? {} : (platform.data as OwnerTargets | null) ?? {}),
    ...(shop.error ? {} : (shop.data as OwnerTargets | null) ?? {}),
  };
}

const LINK_COLUMNS = 'id,shop_id,line_user_id,display_name,linked_at,blocked_at';

/**
 * People linked to one shop on the platform OA.
 *
 * @param admin - Service-role client.
 * @param shopId - Shop.
 * @returns `available: false` when the links table does not exist yet.
 */
export async function loadShopPlatformLinks(
  admin: SupabaseClient,
  shopId: string,
): Promise<{ available: boolean; links: PlatformLink[] }> {
  const { data, error } = await admin
    .from('shop_platform_line_links')
    .select(LINK_COLUMNS)
    .eq('shop_id', shopId)
    .order('linked_at', { ascending: true });
  if (error) {
    if (!isMissingLinksTableError(error)) console.error('[owner-line] links load failed:', error.message);
    return { available: false, links: [] };
  }
  return { available: true, links: (data ?? []) as PlatformLink[] };
}

type ShopEmbed = { name?: string | null; is_deleted?: boolean | null };

/**
 * Shops one LINE person is linked to on the platform OA, with the shop name.
 * Falls back to the old single column when the links table is missing; such a
 * row uses the shop id as its link id.
 *
 * @param admin - Service-role client.
 * @param userId - LINE user id from a webhook event that passed the signature check.
 */
export async function loadUserPlatformLinks(admin: SupabaseClient, userId: string): Promise<PlatformLink[]> {
  const { data, error } = await admin
    .from('shop_platform_line_links')
    .select(`${LINK_COLUMNS},shops(name,is_deleted)`)
    .eq('line_user_id', userId);
  if (!error) {
    return ((data ?? []) as Array<PlatformLink & { shops?: ShopEmbed | ShopEmbed[] | null }>).map((row) => {
      const shop = Array.isArray(row.shops) ? row.shops[0] : row.shops;
      return {
        id: row.id,
        shop_id: row.shop_id,
        line_user_id: row.line_user_id,
        display_name: row.display_name ?? null,
        linked_at: row.linked_at ?? null,
        blocked_at: row.blocked_at ?? null,
        shop_name: shop?.name ?? null,
        shop_deleted: shop ? Boolean(shop.is_deleted) : true,
      };
    });
  }
  if (!isMissingLinksTableError(error)) {
    console.error('[owner-line] user links load failed:', error.message);
    return [];
  }
  const legacy = await admin
    .from('shops')
    .select('id,name,platform_line_linked_at')
    .eq('platform_line_user_id', userId)
    .eq('is_deleted', false);
  if (legacy.error) return [];
  return ((legacy.data ?? []) as Array<{ id: string; name?: string | null; platform_line_linked_at?: string | null }>).map((shop) => ({
    id: shop.id,
    shop_id: shop.id,
    line_user_id: userId,
    linked_at: shop.platform_line_linked_at ?? null,
    blocked_at: null,
    shop_name: shop.name ?? null,
    shop_deleted: false,
  }));
}

/**
 * Mark every link of a LINE person as blocked (unfollow) or clear the mark
 * (follow). Never throws; a missing table is ignored.
 *
 * @param admin - Service-role client.
 * @param userId - LINE user id on the platform OA.
 * @param blocked - true on unfollow, false on follow.
 */
export async function setPlatformLinksBlocked(admin: SupabaseClient, userId: string, blocked: boolean, now: Date = new Date()): Promise<void> {
  try {
    const { error } = await admin
      .from('shop_platform_line_links')
      .update({ blocked_at: blocked ? now.toISOString() : null })
      .eq('line_user_id', userId);
    if (error && !isMissingLinksTableError(error)) console.error('[owner-line] block stamp failed:', error.message);
  } catch (e) {
    console.error('[owner-line] block stamp failed:', e instanceof Error ? e.message : e);
  }
}

/**
 * Push a plain text message to the people linked to a shop. Never throws.
 * Platform OA first (everyone linked who has not blocked it, one multicast
 * request); the shop's OA when nobody is linked there or the send fails.
 *
 * Cost: the platform OA is charged one message per recipient.
 *
 * @param admin - Service-role client.
 * @param shopId - Shop to alert.
 * @param text - Message (LINE caps text at 5,000 chars).
 * @param deps.only - Restrict to one channel (the test buttons).
 * @param deps.linkId - Platform channel: send to this one linked person only (test button per person).
 */
export async function safePushOwnerLine(
  admin: SupabaseClient,
  shopId: string,
  text: string,
  deps: Deps & { only?: OwnerLineChannel; linkId?: string } = {},
): Promise<OwnerPushResult> {
  const push = deps.push ?? pushMessage;
  const multicast = deps.multicast ?? multicastMessage;
  const message = [{ type: 'text', text: text.slice(0, 5000) }];
  try {
    const targets = await loadOwnerTargets(admin, shopId);
    if (!targets) return { sent: false, reason: 'not_migrated' };

    let last: OwnerPushResult = { sent: false, reason: 'not_linked' };
    if (deps.only !== 'shop') {
      const { available, links } = await loadShopPlatformLinks(admin, shopId);
      const recipients = !available
        ? targets.platform_line_user_id ? [targets.platform_line_user_id] : []
        : deps.linkId
          ? links.filter((l) => l.id === deps.linkId).map((l) => l.line_user_id)
          : activeRecipients(links);
      if (recipients.length > 0) {
        const token = deps.platformToken ?? platformLineToken();
        if (!token) {
          last = { sent: false, channel: 'platform', reason: 'no_token' };
        } else {
          try {
            if (recipients.length === 1) await push(token, recipients[0], message);
            else await multicast(token, recipients, message);
            return { sent: true, channel: 'platform' };
          } catch (e) {
            console.error('[owner-line] platform push failed:', e instanceof Error ? e.message : e);
            last = { sent: false, channel: 'platform', reason: 'push_failed' };
          }
        }
      }
    }
    if (deps.only !== 'platform' && targets.owner_line_user_id) {
      if (!targets.line_channel_access_token) return { sent: false, channel: 'shop', reason: 'no_token' };
      try {
        await push(targets.line_channel_access_token, targets.owner_line_user_id, message);
        return { sent: true, channel: 'shop' };
      } catch (e) {
        console.error('[owner-line] shop push failed:', e instanceof Error ? e.message : e);
        return { sent: false, channel: 'shop', reason: 'push_failed' };
      }
    }
    return last;
  } catch (e) {
    console.error('[owner-line] push failed:', e instanceof Error ? e.message : e);
    return { sent: false, reason: 'push_failed' };
  }
}

export type OwnerLinkOutcome = 'linked' | 'invalid' | 'error';

/**
 * Store the sender as the shop's owner LINE (shop OA) when the code matches.
 * The code is cleared on success so it works once.
 *
 * @param admin - Service-role client.
 * @param shopId - Shop whose webhook received the message.
 * @param args.userId - LINE user id of the sender.
 * @param args.code - Code parsed from the message.
 * @param args.displayName - Sender's LINE display name, if known.
 */
export async function linkOwnerLineFromCode(
  admin: SupabaseClient,
  shopId: string,
  args: { userId: string; code: string; displayName: string | null; now?: Date },
): Promise<OwnerLinkOutcome> {
  const now = args.now ?? new Date();
  try {
    const { data, error } = await admin
      .from('shops')
      .select('owner_line_link_code_hash,owner_line_link_code_expires_at')
      .eq('id', shopId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as { owner_line_link_code_hash?: string | null; owner_line_link_code_expires_at?: string | null } | null;
    if (!isOwnerLinkCodeValid(args.code, row?.owner_line_link_code_hash, row?.owner_line_link_code_expires_at, now)) return 'invalid';

    const { error: updateError } = await admin
      .from('shops')
      .update({
        owner_line_user_id: args.userId,
        owner_line_display_name: args.displayName,
        owner_line_linked_at: now.toISOString(),
        owner_line_link_code_hash: null,
        owner_line_link_code_expires_at: null,
      })
      .eq('id', shopId)
      // Only the row that still holds this code: two sends of the same code link once.
      .eq('owner_line_link_code_hash', row!.owner_line_link_code_hash!);
    if (updateError) throw new Error(updateError.message);
    return 'linked';
  } catch (e) {
    console.error('[owner-line] link failed:', e instanceof Error ? e.message : e);
    return 'error';
  }
}

/**
 * Platform OA: find the shop by code hash (no shop in the URL) and link the
 * sender to it. The code is cleared first, so it works once whatever happens
 * next. A person already linked to that shop is told so; a shop with five
 * people refuses a sixth. Expired or unknown codes are `invalid`.
 *
 * While the links table does not exist the old behaviour applies: the sender
 * replaces the shop's single platform LINE.
 *
 * @param admin - Service-role client.
 * @param args.userId - LINE user id of the sender (platform provider).
 * @param args.code - Code parsed from the message.
 * @param args.displayName - Sender's LINE display name, if known.
 * @returns Outcome, the shop's name for the reply, and the link row id.
 */
export async function linkPlatformLineFromCode(
  admin: SupabaseClient,
  args: { userId: string; code: string; displayName: string | null; now?: Date },
): Promise<{ outcome: PlatformLinkOutcome; shopName?: string; linkId?: string }> {
  const now = args.now ?? new Date();
  try {
    const hash = hashOwnerLinkCode(args.code);
    const { data, error } = await admin
      .from('shops')
      .select('id,name,company_id,platform_line_link_code_hash,platform_line_link_code_expires_at')
      .eq('platform_line_link_code_hash', hash)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) throw new Error(error.message);
    const row = data as {
      id: string;
      name?: string | null;
      company_id?: string | null;
      platform_line_link_code_hash?: string | null;
      platform_line_link_code_expires_at?: string | null;
    } | null;
    if (!row || !isOwnerLinkCodeValid(args.code, row.platform_line_link_code_hash, row.platform_line_link_code_expires_at, now)) {
      return { outcome: 'invalid' };
    }
    const shopName = row.name ?? undefined;

    const { available, links } = await loadShopPlatformLinks(admin, row.id);
    if (!available) {
      // Links table not migrated: one person per shop, as before.
      const { error: updateError } = await admin
        .from('shops')
        .update({
          platform_line_user_id: args.userId,
          platform_line_display_name: args.displayName,
          platform_line_linked_at: now.toISOString(),
          platform_line_link_code_hash: null,
          platform_line_link_code_expires_at: null,
        })
        .eq('id', row.id)
        .eq('platform_line_link_code_hash', hash);
      if (updateError) throw new Error(updateError.message);
      return { outcome: 'linked', shopName, linkId: row.id };
    }

    // Only the row that still holds this code: two sends of the same code use it once.
    const { error: clearError } = await admin
      .from('shops')
      .update({ platform_line_link_code_hash: null, platform_line_link_code_expires_at: null })
      .eq('id', row.id)
      .eq('platform_line_link_code_hash', hash);
    if (clearError) throw new Error(clearError.message);

    const existing = links.find((l) => l.line_user_id === args.userId);
    if (existing) {
      const { error: touchError } = await admin
        .from('shop_platform_line_links')
        .update({ display_name: args.displayName ?? existing.display_name ?? null, blocked_at: null })
        .eq('id', existing.id)
        .eq('shop_id', row.id);
      if (touchError) console.error('[owner-line] link refresh failed:', touchError.message);
      return { outcome: 'already_linked', shopName, linkId: existing.id };
    }
    if (!canAddLink(links.length)) return { outcome: 'link_limit', shopName };

    const inserted = await admin
      .from('shop_platform_line_links')
      .insert({
        shop_id: row.id,
        company_id: row.company_id ?? null,
        line_user_id: args.userId,
        display_name: args.displayName,
        linked_at: now.toISOString(),
      })
      .select('id')
      .maybeSingle();
    if (inserted.error) {
      if (isLinkLimitDbError(inserted.error)) return { outcome: 'link_limit', shopName };
      if (inserted.error.code === '23505') return { outcome: 'already_linked', shopName };
      throw new Error(inserted.error.message);
    }
    return { outcome: 'linked', shopName, linkId: (inserted.data as { id?: string } | null)?.id };
  } catch (e) {
    console.error('[owner-line] platform link failed:', e instanceof Error ? e.message : e);
    return { outcome: 'error' };
  }
}

/**
 * Basic id (e.g. "@queuebooking") of an OA, or null on any failure.
 *
 * @param token - Channel access token of that OA.
 */
export async function fetchOaBasicId(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const res = await fetch('https://api.line.me/v2/bot/info', { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    const info = (await res.json()) as { basicId?: string };
    return normalizeBasicId(info.basicId);
  } catch {
    return null;
  }
}

/**
 * Which OA a channel access token belongs to, as LINE reports it
 * (`/v2/bot/info`). Shown before an action that changes that OA, so the
 * person can see it is the intended account. null on any failure.
 *
 * @param token - Channel access token of that OA.
 */
export async function fetchOaIdentity(token: string | null | undefined): Promise<{ basic_id: string | null; display_name: string | null } | null> {
  if (!token) return null;
  try {
    const res = await fetch('https://api.line.me/v2/bot/info', { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!res.ok) return null;
    const info = (await res.json()) as { basicId?: string; displayName?: string };
    return { basic_id: normalizeBasicId(info.basicId), display_name: info.displayName?.trim() || null };
  } catch {
    return null;
  }
}

/**
 * LINE display name of a user as seen by an OA, or null.
 *
 * @param token - Channel access token of that OA.
 * @param userId - LINE user id.
 */
export async function fetchLineDisplayName(token: string, userId: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return null;
    return ((await res.json()) as { displayName?: string }).displayName ?? null;
  } catch {
    return null;
  }
}

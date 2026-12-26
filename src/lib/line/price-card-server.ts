/**
 * Server side of the shop price card: read the shop's prices, build the card
 * and reply with it. Rules live in `price-card.ts`, the Flex in `messages-price.ts`.
 *
 * Every reply is a LINE reply message (free), never a push.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { cached } from '@/lib/cache/kv';
import { getLiffBookingHints, isServiceDurationVisible } from '@/lib/booking/display-settings';
import { resourceTypeLabel } from '@/lib/booking/resource-types';
import type { Lang } from '@/lib/i18n/types';
import { serverT } from '@/lib/i18n/server-text';
import { replyMessage } from '@/lib/line/client';
import { loadShopPricingForMeta } from '@/lib/pricing/pricing-server';
import { hitRateLimit } from '@/lib/security/rate-limit';
import { isOwnShopAssetUrl } from '@/lib/storage/shop-assets';
import { env } from '@/lib/utils/env';
import { priceCardFlex } from './messages-price';
import { buildPriceCardModel, isPriceCardEmpty, type PriceCardInput, type PriceCardModel } from './price-card';

/** Seconds a shop's price model stays cached on the webhook path. */
const PRICE_CARD_TTL_SECONDS = 60;

type ServiceRow = {
  id: string;
  service_name: string | null;
  duration_minutes: number | null;
  price: number | string | null;
  image_url?: string | null;
  booking_mode?: string | null;
};

type ResourceRow = {
  id: string;
  resource_name: string | null;
  resource_code?: string | null;
  resource_type?: string | null;
  unit_price?: number | string | null;
  service_ids?: string[] | null;
  image_urls?: string[] | null;
  zone?: string | null;
  description?: string | null;
};

/**
 * Read a shop's price card switch without letting a missing column break the caller.
 *
 * `shops.price_card_enabled` ships in migration 202612260001 with default on.
 * Until it has run the query errors, and this is on the webhook path, so an
 * error resolves to the column default (on).
 *
 * @param client - Supabase client allowed to read this shop.
 * @param shopId - Shop to read the flag for.
 * @returns false only when the shop switched the price card off.
 */
export async function isPriceCardEnabled(client: SupabaseClient, shopId: string): Promise<boolean> {
  const { data, error } = await client.from('shops').select('price_card_enabled').eq('id', shopId).maybeSingle();
  if (error) return true;
  return (data as { price_card_enabled?: boolean | null } | null)?.price_card_enabled !== false;
}

/**
 * Whether migration 202612260001 has run (the switch can be saved).
 *
 * @param client - Supabase client allowed to read this shop.
 * @param shopId - Shop.
 */
export async function isPriceCardSchemaReady(client: SupabaseClient, shopId: string): Promise<boolean> {
  const { error } = await client.from('shops').select('price_card_enabled').eq('id', shopId).maybeSingle();
  return !error;
}

/**
 * A photo URL LINE may fetch: https and inside this shop's own `shop-assets` folder.
 *
 * @param url - Stored URL.
 * @param shopId - Owner of the record.
 */
function ownImage(url: string | null | undefined, shopId: string): string | null {
  const value = (url ?? '').trim();
  if (!value.startsWith('https://')) return null;
  return isOwnShopAssetUrl(value, shopId, env.supabaseUrl) ? value : null;
}

/**
 * Name of a court / room as LIFF shows it: "Court 1 - A" when the shop set a
 * code, just the name when the code is empty or repeats the name / type label.
 * Same rule as `resourceDisplayName` in the LIFF booking client.
 *
 * @param row - Resource row.
 */
export function priceCardResourceName(row: Pick<ResourceRow, 'resource_name' | 'resource_code' | 'resource_type'>): string {
  const name = (row.resource_name ?? '').trim();
  const code = (row.resource_code ?? '').trim();
  if (!code || code === name || code === resourceTypeLabel(row.resource_type)) return name;
  return `${code} - ${name}`;
}

/**
 * Load what the price card needs. Tenant-scoped by `shop_id` on every query.
 * Throws when services or resources cannot be read, so an error is never
 * cached as "this shop has no prices".
 *
 * @param client - Service-role client (webhook) or a session client (portal).
 * @param shopId - Shop.
 * @returns Input of `buildPriceCardModel`.
 */
export async function loadPriceCardData(client: SupabaseClient, shopId: string): Promise<PriceCardInput> {
  const [servicesRes, resourcesRes, pricing, showDuration, hints] = await Promise.all([
    client
      .from('services')
      .select('id,service_name,duration_minutes,price,image_url,booking_mode')
      .eq('shop_id', shopId)
      .eq('active', true)
      .eq('is_deleted', false),
    client
      .from('booking_resources')
      .select('id,resource_name,resource_code,resource_type,unit_price,service_ids,image_urls,zone,description')
      .eq('shop_id', shopId)
      .eq('active', true)
      .eq('is_deleted', false)
      .order('resource_name', { ascending: true }),
    loadShopPricingForMeta(client, shopId),
    isServiceDurationVisible(client, shopId),
    getLiffBookingHints(client, shopId),
  ]);
  if (servicesRes.error) throw new Error(`price card services: ${servicesRes.error.message}`);
  if (resourcesRes.error) throw new Error(`price card resources: ${resourcesRes.error.message}`);

  return {
    services: ((servicesRes.data ?? []) as ServiceRow[]).map((row) => ({
      id: row.id,
      name: row.service_name ?? '',
      durationMinutes: Number(row.duration_minutes ?? 0),
      price: Number(row.price ?? 0),
      imageUrl: ownImage(row.image_url, shopId),
      flexible: row.booking_mode === 'flexible_duration',
    })),
    resources: ((resourcesRes.data ?? []) as ResourceRow[]).map((row) => ({
      id: row.id,
      name: priceCardResourceName(row),
      zone: row.zone ?? null,
      description: row.description ?? null,
      imageUrl: ownImage(row.image_urls?.[0], shopId),
      unitPrice: Number(row.unit_price ?? 0),
      serviceIds: row.service_ids ?? null,
    })),
    pricing,
    showDuration,
    showPriceBands: hints.price_bands,
    showConsecutiveDiscount: hints.consecutive_discount,
  };
}

/**
 * Price model of a shop for the webhook, cached 60 s so a busy chat reads the
 * database at most once a minute per instance.
 *
 * @param admin - Service-role client.
 * @param shopId - Shop.
 */
export async function getPriceCardModel(admin: SupabaseClient, shopId: string): Promise<PriceCardModel> {
  return cached(`price-card:${shopId}`, { ttlSeconds: PRICE_CARD_TTL_SECONDS }, async () => buildPriceCardModel(await loadPriceCardData(admin, shopId)));
}

/** What `replyPriceCard` did. */
export type PriceCardReply = 'sent' | 'off' | 'empty' | 'limited' | 'error';

/**
 * Reply to one event with the shop's price card. Never throws: the webhook
 * must answer 200 whatever happens here.
 *
 * @param admin - Service-role client.
 * @param shop - Shop of the webhook (already verified by its own signature).
 * @param args.userId - LINE user id of the sender (rate limit key).
 * @param args.replyToken - Reply token of the event.
 * @param args.token - The shop's channel access token.
 * @param args.lang - Reads the reply language; called only when a card is sent.
 * @param args.bookingUrl - Link of the "จองคิว" button.
 * @returns `sent` when the card went out; `off` / `empty` let the caller fall back.
 */
export async function replyPriceCard(
  admin: SupabaseClient,
  shop: { id: string; name: string },
  args: { userId: string; replyToken: string; token: string; lang: () => Promise<Lang>; bookingUrl?: string },
): Promise<PriceCardReply> {
  try {
    if (!(await isPriceCardEnabled(admin, shop.id))) return 'off';
    if (!(await hitRateLimit(admin, 'priceCard', `${shop.id}:${args.userId}`))) return 'limited';
    const model = await getPriceCardModel(admin, shop.id);
    if (isPriceCardEmpty(model)) return 'empty';
    await replyMessage(args.token, args.replyToken, [priceCardFlex(model, { shopName: shop.name, bookingUrl: args.bookingUrl, lang: await args.lang() })]);
    return 'sent';
  } catch (e) {
    console.error('[price_card_failed]', e instanceof Error ? e.message : e);
    return 'error';
  }
}

/**
 * Text for a customer who pressed the price button of a shop with no price to show.
 *
 * @param lang - Reply language.
 */
export function priceAskStaffText(lang: Lang): string {
  return serverT(lang, 'lineBot.price_ask_staff');
}

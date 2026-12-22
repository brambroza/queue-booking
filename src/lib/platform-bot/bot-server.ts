/**
 * Server side of the platform OA bot: reads and writes the conversation state,
 * asks LINE about a shop's channel, alerts the team, and sends the reply.
 *
 * Service-role client only (called from `/api/line/webhook/platform` after the
 * signature check). Every answer is a reply message — the bot never pushes.
 *
 * Works without the bot tables (migration not run): it then answers statelessly,
 * with no log, no dedup and no human mode.
 *
 * Security rules that must stay:
 * - the shop is found from the sender's LINE user id only, never from a value
 *   in the message; a postback carries at most a link row id, checked against
 *   the sender's own links;
 * - no part of a shop's token, secret or LIFF id is put in a message or a log;
 * - a message that looks like a credential is not stored and not emailed.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { cached } from '@/lib/cache/kv';
import { replyMessage } from '@/lib/line/client';
import { resolveCustomerLiffUrl } from '@/lib/line/liff-url';
import { fetchLineDisplayName, loadUserPlatformLinks, setPlatformLinksBlocked } from '@/lib/line/owner-line-server';
import { pickShopChoices, resolveOwnLink, type PlatformLink } from '@/lib/line/platform-links';
import { BUSINESS_TYPE_LABELS } from '@/lib/line/rich-menu/business-types';
import type { LineWebhookEvent } from '@/lib/line/types';
import { webhookUrl } from '@/lib/line/webhook-provision';
import { buildDetailTable, sendSalesEmail } from '@/lib/notifications/sales-email';
import { isLineConnected, loadSetupStatuses } from '@/lib/onboarding/status';
import { hitRateLimit } from '@/lib/security/rate-limit';
import { createUpgradeRequest } from '@/lib/subscription/upgrade-request';
import { botLinks, planByCode, type BotLinks } from './answers';
import { INITIAL_USER_STATE, decideFollow, decideReply, isSupportHours, type Decision, type PlatformUserState } from './conversation';
import { loggableText, parsePlatformIntent, parsePlatformPostback, type IntentSource, type ParsedIntent } from './intents';
import {
  checkFailedMessages,
  demoLinkMessages,
  demoPickerMessages,
  diagnosisMessages,
  greetingMessages,
  humanMessages,
  lineSetupMessages,
  lineStepMessages,
  linkHelpMessages,
  menuMessages,
  outageMessages,
  planDetailMessages,
  pricingMessages,
  REPLY_MESSAGE_MAX,
  secretWarningMessages,
  shopPickerMessages,
  trialMessages,
  type LineMessage,
} from './messages';
import { diagnoseSetup, type Diagnosis, type LineChecks } from './setup-diagnosis';

const LINE_API = 'https://api.line.me';
const LINE_CHECK_TIMEOUT_MS = 3000;
const LINE_CHECK_CACHE_SECONDS = 30;

/** Kill switch: `PLATFORM_BOT_ENABLED=false` leaves only the link-code flow. Default on. */
export function isPlatformBotEnabled(): boolean {
  return (process.env.PLATFORM_BOT_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

export type BotDeps = {
  reply?: typeof replyMessage;
  fetchImpl?: typeof fetch;
  sendEmail?: typeof sendSalesEmail;
  now?: Date;
  appUrl?: string;
};

/** Work that does not change the reply (email, profile lookup); the route runs it after the response. */
export type DeferredTask = () => Promise<void>;

type UserRow = {
  display_name?: string | null;
  mode?: string | null;
  human_requested_at?: string | null;
  human_until?: string | null;
  human_notified_at?: string | null;
  p1_notified_at?: string | null;
  unknown_streak?: number | null;
};

async function loadUser(admin: SupabaseClient, userId: string): Promise<{ state: PlatformUserState; displayName: string | null; known: boolean }> {
  const fallback = { state: INITIAL_USER_STATE, displayName: null, known: false };
  try {
    const { data, error } = await admin
      .from('platform_line_users')
      .select('display_name,mode,human_requested_at,human_until,human_notified_at,p1_notified_at,unknown_streak')
      .eq('line_user_id', userId)
      .maybeSingle();
    if (error || !data) return fallback;
    const row = data as UserRow;
    return {
      known: true,
      displayName: row.display_name ?? null,
      state: {
        mode: row.mode === 'human' ? 'human' : 'bot',
        humanUntil: row.human_until ?? null,
        humanRequestedAt: row.human_requested_at ?? null,
        humanNotifiedAt: row.human_notified_at ?? null,
        p1NotifiedAt: row.p1_notified_at ?? null,
        unknownStreak: Math.max(0, Number(row.unknown_streak ?? 0)),
      },
    };
  } catch {
    return fallback;
  }
}

async function saveUser(
  admin: SupabaseClient,
  userId: string,
  next: PlatformUserState,
  extra: Record<string, unknown>,
): Promise<void> {
  try {
    const { error } = await admin.from('platform_line_users').upsert(
      {
        line_user_id: userId,
        mode: next.mode,
        human_requested_at: next.humanRequestedAt,
        human_until: next.humanUntil,
        human_notified_at: next.humanNotifiedAt,
        p1_notified_at: next.p1NotifiedAt,
        unknown_streak: next.unknownStreak,
        ...extra,
      },
      { onConflict: 'line_user_id' },
    );
    if (error) console.warn('[platform-bot] state not saved:', error.message);
  } catch (e) {
    console.warn('[platform-bot] state not saved:', e instanceof Error ? e.message : e);
  }
}

type LogInput = {
  webhookEventId: string | null;
  userId: string;
  eventType: 'follow' | 'unfollow' | 'message' | 'postback';
  intent: string | null;
  matched: boolean;
  source: IntentSource;
  text: string | null;
  shopId: string | null;
};

/**
 * Write one event to the log. The unique index on `webhook_event_id` makes
 * this the dedup of LINE redelivery.
 *
 * @returns `duplicate` when LINE already delivered this event; `unavailable` when the table cannot be written.
 */
async function logEvent(admin: SupabaseClient, input: LogInput): Promise<'ok' | 'duplicate' | 'unavailable'> {
  try {
    const { error } = await admin.from('platform_line_events').insert({
      webhook_event_id: input.webhookEventId,
      line_user_id: input.userId,
      event_type: input.eventType,
      intent: input.intent,
      matched: input.matched,
      source: input.source,
      text: input.text,
      shop_id: input.shopId,
    });
    if (!error) return 'ok';
    if (error.code === '23505') return 'duplicate';
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

type LineProbe = { tokenValid: boolean | null; webhookMatches: boolean | null; webhookActive: boolean | null };

/**
 * Ask LINE about a shop's channel with the shop's own token. Returns booleans
 * only. Throws when LINE cannot be reached, so the failure is not cached.
 */
async function probeLine(token: string, expectedWebhook: string | null, fetchImpl: typeof fetch): Promise<LineProbe> {
  const headers = { Authorization: `Bearer ${token}` };
  const call = (path: string) =>
    fetchImpl(`${LINE_API}${path}`, { headers, cache: 'no-store', signal: AbortSignal.timeout(LINE_CHECK_TIMEOUT_MS) });

  const [info, hook] = await Promise.all([call('/v2/bot/info'), call('/v2/bot/channel/webhook/endpoint')]);
  if (info.status === 401 || info.status === 403) return { tokenValid: false, webhookMatches: null, webhookActive: null };
  if (!info.ok) throw new Error(`LINE bot info ${info.status}`);
  if (hook.status >= 500) throw new Error(`LINE webhook endpoint ${hook.status}`);
  if (!hook.ok) return { tokenValid: true, webhookMatches: false, webhookActive: false };

  const body = (await hook.json().catch(() => ({}))) as { endpoint?: string; active?: boolean };
  const endpoint = (body.endpoint ?? '').replace(/\/+$/, '');
  return {
    tokenValid: true,
    webhookMatches: expectedWebhook ? endpoint === expectedWebhook : null,
    webhookActive: body.active === true,
  };
}

type ShopRow = {
  id: string;
  name?: string | null;
  shop_key?: string | null;
  line_channel_access_token?: string | null;
  line_channel_secret?: string | null;
  liff_id?: string | null;
  liff_id_login_shop?: string | null;
};

/**
 * Setup check of one shop the sender is linked to.
 *
 * @param admin - Service-role client.
 * @param shopId - Shop id taken from the sender's own link row.
 * @returns Diagnosis, or null when the shop cannot be read.
 */
export async function checkShopSetup(admin: SupabaseClient, shopId: string, links: BotLinks, deps: BotDeps = {}): Promise<Diagnosis | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const { data, error } = await admin
    .from('shops')
    .select('id,name,shop_key,line_channel_access_token,line_channel_secret,liff_id,liff_id_login_shop')
    .eq('id', shopId)
    .eq('is_deleted', false)
    .maybeSingle();
  if (error || !data) {
    if (error) console.error('[platform-bot] shop load failed:', error.message);
    return null;
  }
  const shop = data as ShopRow;

  // Own migration: a missing column must not fail the whole check.
  const rich = await admin.from('shops').select('rich_menu_published_at').eq('id', shopId).maybeSingle();
  const richMenuPublished = !rich.error && Boolean((rich.data as { rich_menu_published_at?: string | null } | null)?.rich_menu_published_at);

  const setup = (await loadSetupStatuses(admin, [{ id: shop.id, lineConnected: isLineConnected(shop) }])).get(shop.id);
  if (!setup) return null;

  const appUrl = deps.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? '';
  let expectedWebhook: string | null = null;
  try {
    expectedWebhook = shop.shop_key ? webhookUrl(appUrl, shop.shop_key) : null;
  } catch {
    expectedWebhook = null;
  }

  let probe: LineProbe = { tokenValid: null, webhookMatches: null, webhookActive: null };
  const token = shop.line_channel_access_token;
  if (token) {
    try {
      probe = await cached(`platform-bot:line-check:${shop.id}`, { ttlSeconds: LINE_CHECK_CACHE_SECONDS, staleSeconds: 0 }, () =>
        probeLine(token, expectedWebhook, fetchImpl),
      );
    } catch (e) {
      // Message only: a LINE error body could echo request details.
      console.warn('[platform-bot] LINE check unavailable:', e instanceof Error ? e.name : 'error');
    }
  }

  const line: LineChecks = {
    hasToken: Boolean(token),
    hasSecret: Boolean(shop.line_channel_secret),
    hasLiff: Boolean(shop.liff_id),
    ...probe,
  };
  const bookingUrl = resolveCustomerLiffUrl({
    shopKey: shop.shop_key,
    liffId: shop.liff_id,
    liffIdLoginShop: shop.liff_id_login_shop,
    tab: 'booking',
    appUrl,
  });
  return diagnoseSetup({ shopName: shop.name ?? 'ของคุณ', setup, line, richMenuPublished, links, bookingUrl: bookingUrl ?? null });
}

type Built = { messages: LineMessage[]; shopId: string | null };

/** Setup guide or setup check, depending on which shops the sender is linked to. */
async function buildLineAnswer(
  admin: SupabaseClient,
  userId: string,
  parsed: ParsedIntent,
  kind: 'line_setup' | 'line_check',
  links: BotLinks,
  deps: BotDeps,
): Promise<Built> {
  const userLinks: PlatformLink[] = await loadUserPlatformLinks(admin, userId);
  const choices = pickShopChoices(userLinks);
  if (choices.length === 0) {
    return { messages: kind === 'line_check' ? linkHelpMessages(links) : lineSetupMessages(links), shopId: null };
  }

  // A link id from a button counts only when it is one of the sender's own rows.
  const picked = resolveOwnLink(userLinks, parsed.linkId, userId);
  const target = picked ? { linkId: picked.id, shopId: picked.shop_id } : choices.length === 1 ? choices[0] : null;
  if (!target) return { messages: shopPickerMessages(choices), shopId: null };

  const diagnosis = await checkShopSetup(admin, target.shopId, links, deps);
  if (!diagnosis) return { messages: checkFailedMessages(), shopId: target.shopId };
  return { messages: diagnosisMessages(diagnosis, choices.length > 1 ? target.linkId : null), shopId: target.shopId };
}

async function buildAnswer(
  admin: SupabaseClient,
  userId: string,
  decision: Decision,
  parsed: ParsedIntent,
  links: BotLinks,
  deps: BotDeps,
  now: Date,
): Promise<Built> {
  const plain = (messages: LineMessage[]): Built => ({ messages, shopId: null });
  switch (decision.answer) {
    case 'greeting':
      return plain(greetingMessages());
    case 'menu':
      return plain(menuMessages());
    case 'pricing':
      return plain(pricingMessages(links));
    case 'plan_detail': {
      const plan = parsed.planCode ? planByCode(parsed.planCode) : null;
      return plain(plan ? planDetailMessages(plan, links) : pricingMessages(links));
    }
    case 'trial':
      return plain(trialMessages(links));
    case 'demo_picker':
      return plain(demoPickerMessages());
    case 'demo_link': {
      const type = parsed.businessType ?? null;
      return plain(demoLinkMessages(links, type, type ? BUSINESS_TYPE_LABELS[type] : null));
    }
    case 'line_step':
      return plain(lineStepMessages(parsed.step ?? 1, links));
    case 'line_setup':
    case 'line_check':
      return buildLineAnswer(admin, userId, parsed, decision.answer, links, deps);
    case 'human_in_hours':
    case 'human_off_hours':
      return plain(humanMessages(isSupportHours(now)));
    case 'outage_received':
      return plain(outageMessages());
    case 'secret_warning':
      return plain(secretWarningMessages(links));
    // A message the bot does not understand ("ok", "ขอบคุณ", a sticker) gets no
    // answer: a "cannot answer that" reply to small talk annoyed people. The
    // miss is still logged as `unknown` for the stats, and the menu buttons
    // remain how to reach a person.
    case 'unknown':
    case 'unknown_offer_human':
      return plain([]);
    default:
      return plain([]);
  }
}

/**
 * Tell the team somebody asked for a person: one email and one Sales Inbox
 * lead. Never throws. The email carries the person's last messages; a message
 * that looked like a credential was never stored, so it cannot appear here.
 */
async function notifyTeam(
  admin: SupabaseClient,
  args: { userId: string; displayName: string | null; outage: boolean; token: string; now: Date },
  deps: BotDeps,
): Promise<void> {
  const send = deps.sendEmail ?? sendSalesEmail;
  try {
    const name = args.displayName ?? (await fetchLineDisplayName(args.token, args.userId)) ?? 'ไม่ทราบชื่อ';
    const [recent, userLinks] = await Promise.all([
      admin
        .from('platform_line_events')
        .select('text,created_at')
        .eq('line_user_id', args.userId)
        .not('text', 'is', null)
        .order('created_at', { ascending: false })
        .limit(5),
      loadUserPlatformLinks(admin, args.userId),
    ]);
    const lines = ((recent.error ? [] : recent.data ?? []) as Array<{ text?: string | null }>)
      .map((r) => r.text ?? '')
      .filter(Boolean)
      .reverse();
    const shops = pickShopChoices(userLinks);
    const shopNames = shops.map((s) => s.shopName).join(', ');

    const subject = args.outage ? `[P1] แจ้งระบบล่มทาง LINE OA — ${name}` : `[LINE OA] ขอติดต่อเจ้าหน้าที่ — ${name}`;
    await send({
      subject,
      html: buildDetailTable(args.outage ? 'แจ้งระบบล่ม (นอกเวลาทำการ)' : 'ขอติดต่อเจ้าหน้าที่', [
        ['ชื่อ LINE', name],
        ['ร้านที่ผูก', shopNames || 'ยังไม่ผูกกับร้าน'],
        ['ข้อความล่าสุด', lines.length > 0 ? lines.join('\n') : '(ยังไม่มีข้อความ)'],
        ['เวลา', args.now.toISOString()],
        ['ตอบที่', 'LINE OA Manager > แชท (https://chat.line.biz/)'],
      ]),
    });

    if (!args.outage) {
      await createUpgradeRequest(admin, {
        companyId: null,
        shopId: shops[0]?.shopId ?? null,
        requestedPlanCode: 'line_oa_chat',
        contactName: name,
        note: [`ขอติดต่อเจ้าหน้าที่ทาง LINE OA`, shopNames ? `ร้าน: ${shopNames}` : null, ...lines].filter(Boolean).join('\n').slice(0, 2000),
        source: 'line_oa',
        shopName: shops[0]?.shopName ?? null,
        notifySales: false,
      });
    }
  } catch (e) {
    console.error('[platform-bot] team notify failed:', e instanceof Error ? e.message : e);
  }
}

/**
 * Handle one event of the platform OA that is not a link code.
 *
 * @param admin - Service-role client.
 * @param event - Event from a body that passed the signature check.
 * @param token - Channel access token of the platform OA (env).
 * @returns Tasks to run after the HTTP response.
 */
export async function handlePlatformBotEvent(
  admin: SupabaseClient,
  event: LineWebhookEvent,
  token: string,
  deps: BotDeps = {},
): Promise<{ deferred: DeferredTask[] }> {
  const deferred: DeferredTask[] = [];
  const userId = event.source?.userId;
  if (!userId) return { deferred };
  const now = deps.now ?? new Date();
  const reply = deps.reply ?? replyMessage;
  const links = botLinks(deps.appUrl ?? process.env.NEXT_PUBLIC_APP_URL ?? '');
  const webhookEventId = event.webhookEventId ?? null;

  if (event.type === 'unfollow') {
    await setPlatformLinksBlocked(admin, userId, true, now);
    await logEvent(admin, { webhookEventId, userId, eventType: 'unfollow', intent: null, matched: true, source: 'system', text: null, shopId: null });
    try {
      await admin.from('platform_line_users').update({ unfollowed_at: now.toISOString(), last_seen_at: now.toISOString() }).eq('line_user_id', userId);
    } catch {
      // table not migrated
    }
    return { deferred };
  }

  const isFollow = event.type === 'follow';
  const isPostback = event.type === 'postback';
  const isMessage = event.type === 'message';
  if (!isFollow && !isPostback && !isMessage) return { deferred };

  // Flood guard before any database work; over the limit the bot stays silent.
  if (!(await hitRateLimit(admin, 'platformBot', userId))) return { deferred };

  const rawText = isMessage && event.message?.type === 'text' ? event.message.text ?? '' : null;
  const nonText = isMessage && event.message?.type !== 'text';
  const parsed: ParsedIntent = isFollow
    ? { intent: 'menu', source: 'system' }
    : isPostback
      ? parsePlatformPostback(event.postback?.data)
      : parsePlatformIntent(rawText);

  const user = await loadUser(admin, userId);
  const decision = isFollow ? decideFollow(user.state) : decideReply({ state: user.state, parsed, now, nonText });

  const built = decision.answer ? await buildAnswer(admin, userId, decision, parsed, links, deps, now) : { messages: [], shopId: null };

  const logged = await logEvent(admin, {
    webhookEventId,
    userId,
    eventType: isFollow ? 'follow' : isPostback ? 'postback' : 'message',
    intent: decision.loggedIntent,
    matched: decision.matched,
    source: parsed.source,
    text: loggableText(rawText, parsed.intent),
    shopId: built.shopId,
  });
  if (logged === 'duplicate') return { deferred };
  // Without the log table there is no dedup: trust LINE's own redelivery flag.
  if (logged === 'unavailable' && event.deliveryContext?.isRedelivery) return { deferred };

  if (isFollow) await setPlatformLinksBlocked(admin, userId, false, now);
  await saveUser(admin, userId, decision.next, {
    last_intent: decision.loggedIntent,
    last_seen_at: now.toISOString(),
    ...(isFollow ? { followed_at: now.toISOString(), unfollowed_at: null } : {}),
    ...(decision.next.mode === 'human' && user.state.mode !== 'human' ? { human_closed_by: null } : {}),
  });

  if (built.messages.length > 0 && event.replyToken) {
    try {
      await reply(token, event.replyToken, built.messages.slice(0, REPLY_MESSAGE_MAX));
    } catch (e) {
      // Reply tokens are single use and short lived: no retry.
      console.error('[platform-bot] reply failed:', e instanceof Error ? e.message : e);
    }
  }

  // Without a stored state the dedup windows cannot hold, but the team must still hear about it.
  if (decision.notifyTeam) {
    deferred.push(() => notifyTeam(admin, { userId, displayName: user.displayName, outage: false, token, now }, deps));
  }
  if (decision.notifyOutage) {
    deferred.push(() => notifyTeam(admin, { userId, displayName: user.displayName, outage: true, token, now }, deps));
  }
  if (!user.displayName && (isFollow || !user.known)) {
    deferred.push(async () => {
      const name = await fetchLineDisplayName(token, userId);
      if (!name) return;
      try {
        await admin.from('platform_line_users').update({ display_name: name.slice(0, 100) }).eq('line_user_id', userId);
      } catch {
        // table not migrated
      }
    });
  }
  return { deferred };
}

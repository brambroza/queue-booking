import { NextResponse, after } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyLineSignature } from '@/lib/line/signature';
import { replyMessage } from '@/lib/line/client';
import { looksLikeOwnerLinkMessage, parseOwnerLinkMessage } from '@/lib/line/owner-line';
import { fetchLineDisplayName, linkPlatformLineFromCode, platformLineToken } from '@/lib/line/owner-line-server';
import { linkOutcomeMessage } from '@/lib/line/platform-links';
import { handlePlatformBotEvent, isPlatformBotEnabled, type DeferredTask } from '@/lib/platform-bot/bot-server';
import { linkResultMessages } from '@/lib/platform-bot/messages';
import type { LineWebhookBody, LineWebhookEvent } from '@/lib/line/types';

/**
 * Webhook of the platform OA (QueueBooking), signed with the platform channel
 * secret from env — the only webhook that uses env credentials; shop webhooks
 * (`/api/line/webhook/[shopKey]`) never fall back to them.
 *
 * Two jobs, in this order:
 * 1. A shop person sending the `OWNER-XXXXXXXX` code from the portal: links
 *    that LINE account to the shop. Always on, never gated by the bot switch.
 * 2. Everything else: the self-service bot (`src/lib/platform-bot/`), unless
 *    `PLATFORM_BOT_ENABLED=false`. Reply messages only.
 *
 * After the signature check the answer is always 200, even when a handler
 * fails, so LINE does not redeliver.
 */

function isLinkEvent(event: LineWebhookEvent): boolean {
  return event.type === 'message' && event.message?.type === 'text' && looksLikeOwnerLinkMessage(event.message.text);
}

async function handleLinkEvent(admin: ReturnType<typeof createAdminClient>, event: LineWebhookEvent, token: string) {
  const userId = event.source?.userId;
  const replyToken = event.replyToken;
  if (!userId || !replyToken) return;

  const code = parseOwnerLinkMessage(event.message?.text);
  const displayName = code ? await fetchLineDisplayName(token, userId) : null;
  const result = code
    ? await linkPlatformLineFromCode(admin, { userId, code, displayName })
    : { outcome: 'invalid' as const, shopName: undefined, linkId: undefined };

  const linkId = result.outcome === 'linked' || result.outcome === 'already_linked' ? result.linkId : null;
  try {
    await replyMessage(token, replyToken, linkResultMessages(linkOutcomeMessage(result.outcome, result.shopName), isPlatformBotEnabled() ? linkId : null));
  } catch (e) {
    console.error('[platform-webhook] reply failed:', e instanceof Error ? e.message : e);
  }
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  const signature = req.headers.get('x-line-signature') ?? '';

  const secret = process.env.LINE_CHANNEL_SECRET ?? '';
  const token = platformLineToken();
  if (!secret || !token) {
    console.error('[platform-webhook] LINE_CHANNEL_SECRET / LINE_CHANNEL_ACCESS_TOKEN not set');
    return NextResponse.json({ error: 'LINE channel config missing' }, { status: 400 });
  }
  if (!verifyLineSignature(secret, rawBody, signature)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
  }

  let body: LineWebhookBody;
  try {
    body = JSON.parse(rawBody) as LineWebhookBody;
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  // LINE's "Verify" button sends an empty events array: answer 200.
  const events = Array.isArray(body.events) ? body.events : [];
  const links = events.filter(isLinkEvent);
  const others = isPlatformBotEnabled() ? events.filter((e) => !isLinkEvent(e)) : [];
  if (links.length === 0 && others.length === 0) {
    return NextResponse.json({ ok: true, linked_attempts: 0 });
  }

  const admin = createAdminClient();
  const deferred: DeferredTask[] = [];
  await Promise.all([
    ...links.map((event) =>
      handleLinkEvent(admin, event, token).catch((e) => {
        console.error('[platform-webhook] link handler failed:', e instanceof Error ? e.message : e);
      }),
    ),
    ...others.map(async (event) => {
      try {
        const result = await handlePlatformBotEvent(admin, event, token);
        deferred.push(...result.deferred);
      } catch (e) {
        console.error('[platform-webhook] bot handler failed:', e instanceof Error ? e.message : e);
      }
    }),
  ]);

  // Email and profile lookups must not delay the 200 LINE is waiting for.
  if (deferred.length > 0) {
    after(async () => {
      await Promise.allSettled(deferred.map((task) => task()));
    });
  }
  return NextResponse.json({ ok: true, linked_attempts: links.length });
}

import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { isPlatformBotEnabled } from '@/lib/platform-bot/bot-server';
import { summarizePlatformEvents, type StatEvent } from '@/lib/platform-bot/stats';

/**
 * super_admin: what people asked the platform OA bot in the last N days and
 * how often it had no answer, plus the latest questions it could not answer
 * (the input for new keywords).
 */

const QuerySchema = z.object({ days: z.coerce.number().int().min(1).max(92).default(30) });

const PAGE = 1000;
/** Upper bound of rows read for one summary. */
const MAX_ROWS = 20_000;

export async function GET(req: Request) {
  const lang = langFromRequest(req);
  try {
    await requireAuthContext({ roles: ['super_admin'] });
    const parsed = QuerySchema.safeParse({ days: new URL(req.url).searchParams.get('days') ?? undefined });
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });
    const { days } = parsed.data;
    const since = new Date(Date.now() - days * 86_400_000).toISOString();

    const admin = createAdminClient();
    const events: StatEvent[] = [];
    let truncated = false;
    // PostgREST returns at most 1,000 rows per request.
    for (let from = 0; from < MAX_ROWS; from += PAGE) {
      const { data, error } = await admin
        .from('platform_line_events')
        .select('event_type,intent,matched')
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .range(from, from + PAGE - 1);
      if (error) return NextResponse.json({ data: { available: false, bot_enabled: isPlatformBotEnabled() } });
      events.push(...((data ?? []) as StatEvent[]));
      if ((data?.length ?? 0) < PAGE) break;
      if (from + PAGE >= MAX_ROWS) truncated = true;
    }

    const missed = await admin
      .from('platform_line_events')
      .select('text,created_at')
      .eq('matched', false)
      .not('text', 'is', null)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(20);

    return NextResponse.json({
      data: {
        available: true,
        bot_enabled: isPlatformBotEnabled(),
        days,
        truncated,
        ...summarizePlatformEvents(events),
        unanswered: ((missed.error ? [] : missed.data ?? []) as Array<{ text: string | null; created_at: string }>).map((r) => ({
          text: r.text ?? '',
          created_at: r.created_at,
        })),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

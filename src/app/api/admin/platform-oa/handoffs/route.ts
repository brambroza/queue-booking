import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/audit/activity-log';

/**
 * super_admin: people on the platform OA (QueueBooking) who asked for a person.
 * GET the open cases with each one's last message · PATCH `close` hands the
 * person back to the bot. The team still answers in LINE OA Manager.
 */

const PatchSchema = z.object({ line_user_id: z.string().min(1).max(64), action: z.literal('close') });

type UserRow = {
  line_user_id: string;
  display_name?: string | null;
  human_requested_at?: string | null;
  human_until?: string | null;
};

export async function GET(req: Request) {
  try {
    await requireAuthContext({ roles: ['super_admin'] });
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('platform_line_users')
      .select('line_user_id,display_name,human_requested_at,human_until')
      .eq('mode', 'human')
      .gt('human_until', new Date().toISOString())
      .order('human_requested_at', { ascending: false })
      .limit(100);
    if (error) return NextResponse.json({ data: { available: false, handoffs: [] } });

    const users = (data ?? []) as UserRow[];
    const handoffs = await Promise.all(
      users.map(async (u) => {
        const last = await admin
          .from('platform_line_events')
          .select('text,created_at')
          .eq('line_user_id', u.line_user_id)
          .not('text', 'is', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();
        const row = last.error ? null : (last.data as { text?: string | null; created_at?: string | null } | null);
        return {
          line_user_id: u.line_user_id,
          display_name: u.display_name ?? null,
          requested_at: u.human_requested_at ?? null,
          until: u.human_until ?? null,
          last_text: row?.text ?? null,
          last_text_at: row?.created_at ?? null,
        };
      }),
    );
    return NextResponse.json({ data: { available: true, handoffs } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user } = await requireAuthContext({ roles: ['super_admin'] });
    const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });

    const admin = createAdminClient();
    const { data, error } = await admin
      .from('platform_line_users')
      .update({ mode: 'bot', human_until: null, human_closed_by: user.id, unknown_streak: 0 })
      .eq('line_user_id', parsed.data.line_user_id)
      .eq('mode', 'human')
      .select('line_user_id')
      .maybeSingle();
    if (error) {
      console.error('[platform-oa/handoffs] close failed:', error.message);
      return NextResponse.json({ error: staffText(lang, 'not_migrated') }, { status: 503 });
    }
    if (!data) return NextResponse.json({ error: staffText(lang, 'handoff_not_found') }, { status: 404 });

    await writeAuditLog({
      userId: user.id,
      action: 'platform_oa_handoff_closed',
      targetTable: 'platform_line_users',
      payload: { line_user_id: parsed.data.line_user_id },
    });
    return NextResponse.json({ data: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

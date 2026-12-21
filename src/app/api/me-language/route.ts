import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { rememberUserLanguage } from '@/lib/notifications/owner-language';

const BodySchema = z.object({ language: z.enum(['th', 'en']) });

/**
 * Any signed-in portal user: store the language the portal is showing on the
 * caller's own profile row, so emails the system sends them later (booking
 * quota, LINE quota, onboarding) use it.
 *
 * Touches only `users_profile.language` of `user.id` through the session
 * client. Before migration `202612210004_user_language.sql` runs the write is
 * skipped and the answer is still 200 (`saved: false`).
 */
export async function POST(req: Request) {
  try {
    const { supabase, user } = await requireAuthContext();
    const parsed = BodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Invalid payload', code: 'invalid_payload' }, { status: 400 });

    const result = await rememberUserLanguage(supabase, { userId: user.id, lang: parsed.data.language });
    return NextResponse.json({ data: { saved: result === 'saved' } });
  } catch (e) {
    const status = getErrorStatus(e);
    return NextResponse.json({ error: status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Unexpected error' }, { status });
  }
}

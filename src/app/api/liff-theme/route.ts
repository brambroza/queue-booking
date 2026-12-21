import type { Lang } from '@/lib/i18n/types';
import { staffText } from '@/lib/i18n/api-error';
import { langFromRequest } from '@/lib/i18n/resolve-lang';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthContext, getErrorStatus } from '@/lib/auth/context';
import { createAdminClient } from '@/lib/supabase/admin';
import { LIFF_FONT_KEYS, LIFF_HEADER_STYLES, LIFF_LOGO_SHAPES, normalizeLiffTheme } from '@/lib/liff-theme/liff-theme';
import { LiffThemeNotMigratedError, loadLiffTheme, saveLiffTheme } from '@/lib/liff-theme/liff-theme-server';

/** Whole theme on every save; `.strict()` rejects unknown keys so nothing else lands in the jsonb. */
const ThemeSchema = z
  .object({
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable(),
    font: z.enum(LIFF_FONT_KEYS),
    show_logo: z.boolean(),
    logo_shape: z.enum(LIFF_LOGO_SHAPES),
    header: z.enum(LIFF_HEADER_STYLES),
  })
  .strict();

/** Text in the caller's language. @param lang Request language. */
const NOT_MIGRATED = (lang: Lang) => ({ error: staffText(lang, 'feature_not_ready'), code: 'not_migrated' });

/** The shop's LIFF theme plus the name/logo the preview needs. Readable by every staff role. */
export async function GET(req: Request) {
  try {
    const { profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager', 'staff'] });
    // Service role, scoped to the caller's own shop id from the verified profile.
    const admin = createAdminClient();
    const shopId = profile.shop_id as string;
    const { data: shop, error } = await admin.from('shops').select('name,shop_key,logo_url').eq('id', shopId).maybeSingle();
    if (error) throw error;
    try {
      const theme = await loadLiffTheme(admin, shopId);
      return NextResponse.json({ data: { theme, shop, migrated: true } });
    } catch (e) {
      if (e instanceof LiffThemeNotMigratedError) {
        return NextResponse.json({ data: { theme: normalizeLiffTheme(null), shop, migrated: false } });
      }
      throw e;
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Unexpected error' }, { status: getErrorStatus(e) });
  }
}

/** Save the shop's LIFF theme. Same roles that may edit the shop profile. */
export async function PATCH(req: Request) {
  const lang = langFromRequest(req);
  try {
    const { user, profile } = await requireAuthContext({ roles: ['super_admin', 'shop_owner', 'branch_manager'] });
    const body = ThemeSchema.parse(await req.json());
    const theme = normalizeLiffTheme(body);
    await saveLiffTheme(createAdminClient(), profile.shop_id as string, theme, user.id);
    return NextResponse.json({ data: { theme } });
  } catch (e) {
    if (e instanceof LiffThemeNotMigratedError) return NextResponse.json(NOT_MIGRATED(lang), { status: 400 });
    if (e instanceof z.ZodError || e instanceof SyntaxError) return NextResponse.json({ error: staffText(lang, 'invalid_payload') }, { status: 400 });
    console.error('[liff_theme_update_failed]', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: staffText(lang, 'save_failed') }, { status: getErrorStatus(e) });
  }
}

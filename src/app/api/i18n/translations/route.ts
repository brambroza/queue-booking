import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getTranslationsForLanguage } from '@/lib/i18n/server';

const QuerySchema = z.object({
  lang: z.enum(['th', 'en']).catch('en'),
  namespace: z.string().regex(/^[a-z0-9_.-]{1,64}$/i).optional().catch(undefined),
});

/** Same texts for every visitor and keyed fully by the URL, so the CDN may answer. */
const CACHE_HEADERS = { 'Cache-Control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' };

/**
 * GET `?lang=th|en[&namespace=]` → dictionary of that language (code texts +
 * database overrides). Public and identical for everyone; holds no shop data.
 */
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const query = QuerySchema.parse({
      lang: searchParams.get('lang') ?? undefined,
      namespace: searchParams.get('namespace') ?? undefined,
    });
    const data = await getTranslationsForLanguage(query.lang, query.namespace);
    return NextResponse.json({ data }, { headers: CACHE_HEADERS });
  } catch (e) {
    console.error('[i18n/translations]', e);
    return NextResponse.json({ error: 'Failed to load translations' }, { status: 500 });
  }
}

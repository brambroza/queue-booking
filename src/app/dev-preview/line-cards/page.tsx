import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LineCardsPreview } from './preview-client';

export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

/**
 * Dev-only stage that draws the LINE cards a customer receives, from the real
 * builders, in one language (`?lang=th|en`), so both languages can be captured
 * side by side without a LINE account. In production this page is 404.
 */
export default async function LineCardsPreviewPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { lang } = await searchParams;
  return <LineCardsPreview lang={lang === 'en' ? 'en' : 'th'} />;
}

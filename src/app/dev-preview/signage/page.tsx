import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SignagePreview } from './preview-client';

export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

/**
 * Dev-only stage for the real queue display board with sample data in one
 * language (`?lang=th|en`), so both languages can be captured without a shop.
 * In production this page is 404.
 */
export default async function SignagePreviewPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { lang } = await searchParams;
  return <SignagePreview lang={lang === 'en' ? 'en' : 'th'} />;
}

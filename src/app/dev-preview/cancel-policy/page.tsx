import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CancelPolicyPreview } from './preview-client';

export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

/**
 * Dev-only stage for the portal parts of the cancellation policy (settings
 * card, staff cancel dialog, customer credit dialog), so the guide picture can
 * be captured without a portal login. The components are the real ones; their
 * API calls are answered by the capture script
 * (docs/guides/build-cancel-policy-guide.sh). In production this page is 404.
 */
export default async function CancelPolicyPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { view } = await searchParams;
  return <CancelPolicyPreview view={view ?? 'card'} />;
}

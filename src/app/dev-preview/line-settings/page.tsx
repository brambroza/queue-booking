import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import LineSettingsPage from '@/app/portal/line-settings/page';
import { UpgradeProvider } from '@/components/subscription/upgrade-provider';

export const metadata: Metadata = { title: 'Preview', robots: { index: false, follow: false } };

/**
 * Dev-only stage for the real LINE settings page, so the blog and guide
 * pictures can be captured without a portal login. Its API calls are answered
 * by docs/guides/capture-line-setup-portal.mjs. In production this page is 404.
 */
export default function LineSettingsPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <UpgradeProvider>
      <LineSettingsPage />
    </UpgradeProvider>
  );
}

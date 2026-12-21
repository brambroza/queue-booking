import { I18nRequestBoundary } from '@/components/i18n/i18n-request-boundary';
import { LiffThemeScope } from '@/components/line/liff-theme-scope';
import { loadLiffBranding } from '@/lib/liff-theme/liff-theme-server';
import type { LiffBranding } from '@/lib/liff-theme/liff-theme';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * Every route under `/liff/[shopKey]` renders inside the light-only LIFF theme,
 * tinted with that shop's colour, font and logo. Loaded on the server so the
 * first paint is already in the shop's look (no flash of the default green),
 * and in the customer's language (saved choice, else device language).
 */
export default async function LiffShopLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ shopKey: string }>;
}) {
  const { shopKey } = await params;
  let branding: LiffBranding | undefined;
  try {
    branding = await loadLiffBranding(createAdminClient(), shopKey);
  } catch {
    // Missing server env etc.: keep the booking flow up in the system look.
    branding = undefined;
  }
  return (
    <I18nRequestBoundary>
      <LiffThemeScope branding={branding}>{children}</LiffThemeScope>
    </I18nRequestBoundary>
  );
}

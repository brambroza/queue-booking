'use client';

import type { ReactNode } from 'react';
import { PageShell } from '@/components/ui/page-shell';
import { useTranslation } from '@/lib/i18n/useTranslation';

/** Catalog pages whose heading and description live in `portalCatalog` as `page_<name>_title` / `page_<name>_desc`. */
export type CatalogPageName = 'services' | 'resources' | 'branches' | 'working_hours' | 'holidays' | 'settings';

/**
 * `PageShell` for the catalog pages with the heading and description in the
 * portal language. A client component so the text follows the language switch at
 * once; the page itself stays a Server Component.
 * @param props.page Which catalog page (picks the heading and the description).
 * @param props.children Page body.
 */
export function CatalogPageShell({ page, children }: { page: CatalogPageName; children: ReactNode }) {
  const { t: tr } = useTranslation('portalCatalog');
  return (
    <PageShell title={tr(`page_${page}_title`)} description={tr(`page_${page}_desc`)}>
      {children}
    </PageShell>
  );
}

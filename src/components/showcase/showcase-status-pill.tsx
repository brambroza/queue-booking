'use client';

import { useTranslation } from '@/lib/i18n/useTranslation';
import type { ShowcaseStatus } from '@/lib/showcase/showcase-rules';

const STYLES: Record<ShowcaseStatus | 'none', { labelKey: string; className: string }> = {
  none: { labelKey: 'showcase.st_none', className: 'bg-slate-100 text-slate-600' },
  draft: { labelKey: 'showcase.st_draft', className: 'bg-slate-100 text-slate-600' },
  pending: { labelKey: 'showcase.st_pending', className: 'bg-amber-100 text-amber-800' },
  approved: { labelKey: 'showcase.st_approved', className: 'bg-emerald-100 text-emerald-800' },
  rejected: { labelKey: 'showcase.st_rejected', className: 'bg-rose-100 text-rose-700' },
  revoked: { labelKey: 'showcase.st_revoked', className: 'bg-slate-100 text-slate-600' },
};

/** Review state of a shop's showcase entry; a pending re-review of a live shop still reads as live. */
export function ShowcaseStatusPill({ status, published }: { status: ShowcaseStatus | 'none'; published?: boolean }) {
  const { t } = useTranslation('portalAdmin');
  const style = STYLES[status];
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style.className}`}>{t(style.labelKey)}</span>
      {published && status === 'pending' && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STYLES.approved.className}`}>{t('showcase.st_approved')}</span>}
    </span>
  );
}

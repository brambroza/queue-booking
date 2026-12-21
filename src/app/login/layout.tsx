import type { ReactNode } from 'react';
import { I18nRequestBoundary } from '@/components/i18n/i18n-request-boundary';

/**
 * Renders the page in the visitor's language from the first paint.
 * @param props.children The page.
 */
export default function Layout({ children }: { children: ReactNode }) {
  return <I18nRequestBoundary>{children}</I18nRequestBoundary>;
}

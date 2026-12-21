import { NextResponse } from 'next/server';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';
import { SubscriptionInactiveError, SubscriptionQuotaError } from '@/lib/subscription/enforcement';
import { SubscriptionFeatureLockedError } from '@/lib/subscription/features';

/** Thai text a `SubscriptionInactiveError` carries when the caller gave none. */
const DEFAULT_INACTIVE_MESSAGE_TH = 'แพ็กเกจร้านถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ';

/**
 * Name of a plan-gated feature in the reader's language. Thai keeps the label
 * the route passed (so Thai answers are unchanged); English is keyed by the
 * feature code.
 * @param e Paywall error.
 * @param lang Display language.
 */
export function featureLockedLabel(e: SubscriptionFeatureLockedError, lang: Lang): string {
  return lang === 'th' ? e.featureLabel : serverT(lang, `apiStaff.paywall_feature_${e.feature}`);
}

/**
 * Message of a feature paywall in the reader's language.
 * @param e Paywall error.
 * @param lang Display language (Thai = the error's own message).
 */
export function featureLockedMessage(e: SubscriptionFeatureLockedError, lang: Lang): string {
  if (lang === 'th') return e.message;
  return serverT(lang, 'apiStaff.paywall_feature_locked', { label: featureLockedLabel(e, lang) });
}

/**
 * Message of a quota paywall in the reader's language.
 * @param e Quota error.
 * @param lang Display language (Thai = the error's own message).
 */
export function quotaExceededMessage(e: SubscriptionQuotaError, lang: Lang): string {
  if (lang === 'th') return e.message;
  return serverT(lang, 'apiStaff.paywall_quota', { limit: e.limit, label: serverT(lang, `apiStaff.paywall_quota_${e.feature}`) });
}

/**
 * Converts a subscription error into a structured response the client can use
 * to render an upgrade prompt. Returns null for anything else so callers can
 * fall through to their normal error handling.
 *
 * @param e - The value caught in a route handler's catch block.
 * @param lang - Language of the caller (default Thai: the answer is exactly what it was).
 */
export function subscriptionErrorResponse(e: unknown, lang: Lang = 'th'): NextResponse | null {
  if (e instanceof SubscriptionQuotaError) {
    const message = quotaExceededMessage(e, lang);
    const detail = lang === 'th' ? e.toJSON() : { ...e.toJSON(), feature_label: serverT(lang, `apiStaff.paywall_quota_${e.feature}`), message };
    return NextResponse.json({ error: message, subscription: detail }, { status: e.status });
  }
  if (e instanceof SubscriptionFeatureLockedError) {
    const message = featureLockedMessage(e, lang);
    const detail = lang === 'th' ? e.toJSON() : { ...e.toJSON(), feature_label: featureLockedLabel(e, lang), message };
    return NextResponse.json({ error: message, subscription: detail }, { status: e.status });
  }
  if (e instanceof SubscriptionInactiveError) {
    // A custom message (written by the thrower) is kept as is; only the default one has an English twin.
    const message = lang !== 'th' && e.message === DEFAULT_INACTIVE_MESSAGE_TH ? serverT(lang, 'apiStaff.paywall_inactive') : e.message;
    return NextResponse.json(
      { error: message, subscription: { kind: e.kind, message } },
      { status: e.status }
    );
  }
  return null;
}

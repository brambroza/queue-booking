import { NextResponse } from 'next/server';
import { serverT } from '@/lib/i18n/server-text';
import type { Lang } from '@/lib/i18n/types';

export type ApiErrorOptions = {
  /** `code` in the body; defaults to the dictionary key. Keep an existing code when the route already had one. */
  code?: string;
  /** Values for `{name}` placeholders of the text. */
  params?: Record<string, string | number> | null;
  /** Extra body fields next to `error` / `code` (`retry_after`, `release_at`, …). */
  extra?: Record<string, unknown>;
  /** Response headers. */
  headers?: Record<string, string>;
};

/**
 * Text of one customer-facing API message.
 * @param lang Request language (`langFromRequest(req)`).
 * @param key Key inside the `api` namespace, without the prefix.
 * @param params Placeholder values.
 */
export function apiText(lang: Lang, key: string, params?: Record<string, string | number> | null): string {
  return serverT(lang, `api.${key}`, params);
}

/**
 * Error response of a public route: `{ error, code, ...extra }` with the text
 * in the customer's language and a stable code the client can branch on.
 * @param lang Request language.
 * @param key Key inside the `api` namespace; also the default `code`.
 * @param status HTTP status.
 * @param options Code override, placeholder values, extra body fields, headers.
 */
export function apiError(lang: Lang, key: string, status: number, options: ApiErrorOptions = {}): NextResponse {
  return NextResponse.json(
    { error: apiText(lang, key, options.params), code: options.code ?? key, ...(options.extra ?? {}) },
    { status, ...(options.headers ? { headers: options.headers } : {}) },
  );
}

/**
 * Error response for a failed `resolveLiffCaller` / booking-owner lookup. The
 * helpers answer with a status only worth three wordings: 401 = identity not
 * proven, 404 = nothing of this caller found, anything else = bad request.
 * @param lang Request language.
 * @param failure The helper's `{ status }` result.
 * @param notFoundKey Text for a 404 (default `booking_not_found`: no ownership oracle).
 */
export function apiCallerError(lang: Lang, failure: { status: number }, notFoundKey = 'booking_not_found'): NextResponse {
  if (failure.status === 401) return apiError(lang, 'auth_failed', 401);
  if (failure.status === 404) return apiError(lang, notFoundKey, 404);
  return apiError(lang, 'invalid_payload', failure.status);
}

/**
 * Text of one staff (portal) API message, in the `apiStaff` namespace.
 * @param lang Request language (`langFromRequest(req)`).
 * @param key Key inside the `apiStaff` namespace, without the prefix.
 * @param params Placeholder values.
 */
export function staffText(lang: Lang, key: string, params?: Record<string, string | number> | null): string {
  return serverT(lang, `apiStaff.${key}`, params);
}

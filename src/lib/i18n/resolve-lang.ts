import type { Lang } from '@/lib/i18n/types';

/**
 * One rule for the display language of every surface (portal, LIFF, LINE cards):
 *   1. what the person picked themselves (cookie),
 *   2. the device language: Thai when it starts with `th`, English for anything else,
 *   3. English when nothing is known.
 *
 * Pure: no `window`, no `next/headers`. Callers pass in what they could read.
 *
 * The customer mobile app keeps a copy of this rule in
 * `mobile/src/lib/i18n/resolve-lang.ts`: change both together.
 */

/** Cookie holding the language the person picked. Readable by server and client. */
export const LANG_COOKIE = 'app_lang';

/**
 * Session cookie holding the language taken from the device when the server
 * could not see it (LINE app language inside LIFF). A guess, not a choice:
 * `LANG_COOKIE` always wins over it.
 */
export const LANG_AUTO_COOKIE = 'app_lang_auto';

/** One year, in seconds. */
export const LANG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Language used when neither a choice nor a device language is known. */
export const DEFAULT_LANG: Lang = 'en';

/** Browser event fired when the language changes, so every provider on the page follows. */
export const LANG_CHANGE_EVENT = 'app-lang-change';

/**
 * Narrow an unknown value to a supported language code.
 * @param value Anything (cookie value, query param, DB column).
 */
export function isLang(value: unknown): value is Lang {
  return value === 'th' || value === 'en';
}

/**
 * Language for one BCP 47 tag: `th`, `th-TH`, `TH_th` are Thai; every other tag is English.
 * @param tag Language tag from the browser, LINE app or a stored profile.
 * @returns The language, or null when the tag is empty / not a string.
 */
export function langFromTag(tag: string | null | undefined): Lang | null {
  if (typeof tag !== 'string') return null;
  const clean = tag.trim().toLowerCase();
  if (!clean || clean === '*') return null;
  return /^th([-_]|$)/.test(clean) ? 'th' : 'en';
}

/**
 * Language of the most preferred tag in an `Accept-Language` header.
 * Only the top preference counts: `en-US,th;q=0.9` is an English device.
 * @param header Raw header value.
 * @returns The language, or null when the header carries no usable tag.
 */
export function langFromAcceptLanguage(header: string | null | undefined): Lang | null {
  if (typeof header !== 'string' || !header.trim()) return null;
  let best: { tag: string; q: number } | null = null;
  for (const part of header.split(',')) {
    const [rawTag, ...params] = part.trim().split(';');
    const tag = rawTag?.trim() ?? '';
    if (!tag || tag === '*') continue;
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    if (!Number.isFinite(q) || q <= 0) continue;
    // First tag wins a tie, as the header lists preferences in order.
    if (!best || q > best.q) best = { tag, q };
  }
  return best ? langFromTag(best.tag) : null;
}

export type ResolveLangInput = {
  /** The person's own choice (cookie / saved setting). Wins when valid. */
  explicit?: string | null;
  /** Device language tags, most preferred first (`navigator.languages`, LINE app language). */
  deviceTags?: ReadonlyArray<string | null | undefined> | null;
  /** `Accept-Language` request header (server side). */
  acceptLanguage?: string | null;
};

/**
 * Pick the display language.
 * @param input What the caller knows about the person and the device.
 * @returns `th` or `en`; English when nothing usable was given.
 */
export function resolveLang(input: ResolveLangInput = {}): Lang {
  if (isLang(input.explicit)) return input.explicit;
  for (const tag of input.deviceTags ?? []) {
    const lang = langFromTag(tag);
    if (lang) return lang;
  }
  return langFromAcceptLanguage(input.acceptLanguage) ?? DEFAULT_LANG;
}

/**
 * Read a language cookie out of a `Cookie` header / `document.cookie` string.
 * @param cookieHeader Raw cookie string.
 * @param name Cookie to read: the person's choice (default) or the device guess.
 * @returns The stored language, or null when absent or not a supported code.
 */
export function parseLangCookie(cookieHeader: string | null | undefined, name: string = LANG_COOKIE): Lang | null {
  if (typeof cookieHeader !== 'string') return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    return isLang(value) ? value : null;
  }
  return null;
}

/**
 * Display language of an API request, from what the browser sends by itself:
 * the choice cookie, then the device-guess cookie, then `Accept-Language`.
 * For route handlers whose answer is not shared through the CDN.
 * @param req Incoming request (only its headers are read).
 */
export function langFromRequest(req: { headers: { get(name: string): string | null } }): Lang {
  const cookie = req.headers.get('cookie');
  return resolveLang({
    explicit: parseLangCookie(cookie) ?? parseLangCookie(cookie, LANG_AUTO_COOKIE),
    acceptLanguage: req.headers.get('accept-language'),
  });
}

/**
 * `document.cookie` assignment that stores the picked language for a year.
 * Not httpOnly on purpose: the client writes it and it holds no secret.
 * @param lang Language to store.
 * @param secure Add `Secure` (https pages).
 */
export function langCookieString(lang: Lang, secure = false): string {
  return `${LANG_COOKIE}=${lang}; Path=/; Max-Age=${LANG_COOKIE_MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * `document.cookie` assignment that stores the device-guessed language until the browser closes.
 * @param lang Language taken from the device.
 * @param secure Add `Secure` (https pages).
 */
export function langAutoCookieString(lang: Lang, secure = false): string {
  return `${LANG_AUTO_COOKIE}=${lang}; Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;
}

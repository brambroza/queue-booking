import { describe, expect, it } from 'vitest';
import {
  LANG_COOKIE_MAX_AGE,
  langAutoCookieString,
  langFromRequest,
  langCookieString,
  langFromAcceptLanguage,
  langFromTag,
  parseLangCookie,
  resolveLang,
} from '@/lib/i18n/resolve-lang';

describe('langFromTag', () => {
  it('reads Thai tags as Thai', () => {
    expect(langFromTag('th')).toBe('th');
    expect(langFromTag('th-TH')).toBe('th');
    expect(langFromTag('TH_th')).toBe('th');
  });

  it('reads every other language as English', () => {
    expect(langFromTag('en-US')).toBe('en');
    expect(langFromTag('ja')).toBe('en');
    expect(langFromTag('zh-Hant-TW')).toBe('en');
    // Not Thai: only the primary subtag `th` counts.
    expect(langFromTag('tha')).toBe('en');
  });

  it('returns null for an empty or missing tag', () => {
    expect(langFromTag('')).toBeNull();
    expect(langFromTag('  ')).toBeNull();
    expect(langFromTag('*')).toBeNull();
    expect(langFromTag(null)).toBeNull();
    expect(langFromTag(undefined)).toBeNull();
  });
});

describe('langFromAcceptLanguage', () => {
  it('uses the most preferred tag only', () => {
    expect(langFromAcceptLanguage('th-TH,th;q=0.9,en;q=0.8')).toBe('th');
    expect(langFromAcceptLanguage('en-US,en;q=0.9,th;q=0.8')).toBe('en');
    expect(langFromAcceptLanguage('ja,th;q=0.9')).toBe('en');
  });

  it('honours q-values over order', () => {
    expect(langFromAcceptLanguage('en;q=0.5, th;q=0.9')).toBe('th');
  });

  it('skips wildcards, q=0 and broken parts', () => {
    expect(langFromAcceptLanguage('*, th;q=0.5')).toBe('th');
    expect(langFromAcceptLanguage('th;q=0, en;q=0.3')).toBe('en');
    expect(langFromAcceptLanguage('th;q=abc, en;q=0.3')).toBe('en');
  });

  it('returns null with nothing usable', () => {
    expect(langFromAcceptLanguage('')).toBeNull();
    expect(langFromAcceptLanguage('*')).toBeNull();
    expect(langFromAcceptLanguage(null)).toBeNull();
  });
});

describe('resolveLang', () => {
  it('lets the explicit choice win over the device', () => {
    expect(resolveLang({ explicit: 'en', deviceTags: ['th-TH'] })).toBe('en');
    expect(resolveLang({ explicit: 'th', acceptLanguage: 'en-US' })).toBe('th');
  });

  it('ignores an explicit value that is not a supported language', () => {
    expect(resolveLang({ explicit: 'fr', deviceTags: ['th'] })).toBe('th');
    expect(resolveLang({ explicit: '', acceptLanguage: 'th' })).toBe('th');
  });

  it('follows the device: Thai stays Thai, anything else is English', () => {
    expect(resolveLang({ deviceTags: ['th-TH', 'en'] })).toBe('th');
    expect(resolveLang({ deviceTags: ['ko-KR', 'th'] })).toBe('en');
    expect(resolveLang({ deviceTags: [null, '', 'th'] })).toBe('th');
  });

  it('prefers device tags over the request header', () => {
    expect(resolveLang({ deviceTags: ['th'], acceptLanguage: 'en-US' })).toBe('th');
  });

  it('falls back to English when nothing is known', () => {
    expect(resolveLang()).toBe('en');
    expect(resolveLang({ explicit: null, deviceTags: [], acceptLanguage: null })).toBe('en');
  });
});

describe('language cookie', () => {
  it('reads the cookie among others', () => {
    expect(parseLangCookie('a=1; app_lang=en; b=2')).toBe('en');
    expect(parseLangCookie('app_lang=th')).toBe('th');
  });

  it('rejects other names and unsupported values', () => {
    expect(parseLangCookie('my_app_lang=en')).toBeNull();
    expect(parseLangCookie('app_lang=fr')).toBeNull();
    expect(parseLangCookie('')).toBeNull();
    expect(parseLangCookie(null)).toBeNull();
  });

  it('builds a one-year, site-wide cookie', () => {
    expect(langCookieString('en')).toBe(`app_lang=en; Path=/; Max-Age=${LANG_COOKIE_MAX_AGE}; SameSite=Lax`);
    expect(langCookieString('th', true)).toContain('; Secure');
  });

  it('round-trips', () => {
    expect(parseLangCookie(langCookieString('en').split(';')[0])).toBe('en');
  });
});

describe('langFromRequest', () => {
  const req = (headers: Record<string, string>) => ({ headers: { get: (name: string) => headers[name] ?? null } });

  it('prefers the choice cookie, then the device guess, then the header', () => {
    expect(langFromRequest(req({ cookie: 'app_lang=th; app_lang_auto=en', 'accept-language': 'en' }))).toBe('th');
    expect(langFromRequest(req({ cookie: 'app_lang_auto=th', 'accept-language': 'en' }))).toBe('th');
    expect(langFromRequest(req({ 'accept-language': 'th-TH' }))).toBe('th');
    expect(langFromRequest(req({}))).toBe('en');
  });

  it('builds a session cookie for the device guess', () => {
    expect(langAutoCookieString('en')).toBe('app_lang_auto=en; Path=/; SameSite=Lax');
    expect(parseLangCookie('app_lang_auto=en', 'app_lang_auto')).toBe('en');
    expect(parseLangCookie('app_lang_auto=en')).toBeNull();
  });
});

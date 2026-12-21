import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getLineUserLanguage,
  getStoredLineUserLanguage,
  replyLangFor,
  parseLineUserLanguage,
  rememberLineUserLanguage,
  resetLineUserLanguageForTests,
} from '@/lib/line/line-user-language';

type Result = { data?: unknown; error: { code?: string; message?: string } | null };

/** Minimal chainable stand-in for the Supabase query builder that records the calls. */
function fakeClient(result: Result) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const name of ['from', 'update', 'select', 'eq', 'or']) {
    builder[name] = (...args: unknown[]) => {
      calls.push([name, args]);
      return builder;
    };
  }
  builder.maybeSingle = async () => result;
  builder.then = (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve);
  return { client: builder as unknown as SupabaseClient, calls };
}

beforeEach(() => {
  resetLineUserLanguageForTests();
  vi.restoreAllMocks();
});

describe('parseLineUserLanguage', () => {
  it('accepts only the two languages', () => {
    expect(parseLineUserLanguage('en')).toBe('en');
    expect(parseLineUserLanguage('th')).toBe('th');
    expect(parseLineUserLanguage('fr')).toBeNull();
    expect(parseLineUserLanguage(null)).toBeNull();
  });
});

describe('rememberLineUserLanguage', () => {
  it('updates inside the shop and only when the value differs', async () => {
    const { client, calls } = fakeClient({ error: null });
    expect(await rememberLineUserLanguage(client, { shopId: 's1', lineUserRowId: 'r1', lang: 'en' })).toBe(true);
    expect(calls).toContainEqual(['update', [{ language: 'en' }]]);
    expect(calls).toContainEqual(['eq', ['shop_id', 's1']]);
    expect(calls).toContainEqual(['eq', ['id', 'r1']]);
    expect(calls).toContainEqual(['or', ['language.is.null,language.neq.en']]);
  });

  it('stops trying for a while when the column is missing', async () => {
    const missing = fakeClient({ error: { code: '42703', message: 'column line_users.language does not exist' } });
    expect(await rememberLineUserLanguage(missing.client, { shopId: 's1', lineUserRowId: 'r1', lang: 'en' })).toBe(false);
    const next = fakeClient({ error: null });
    expect(await rememberLineUserLanguage(next.client, { shopId: 's1', lineUserRowId: 'r1', lang: 'en' })).toBe(false);
    expect(next.calls).toHaveLength(0);
  });

  it('never throws on another error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client } = fakeClient({ error: { code: '500', message: 'boom' } });
    expect(await rememberLineUserLanguage(client, { shopId: 's1', lineUserRowId: 'r1', lang: 'th' })).toBe(false);
  });
});

describe('getLineUserLanguage', () => {
  it('returns the stored language', async () => {
    const { client, calls } = fakeClient({ data: { language: 'en' }, error: null });
    expect(await getLineUserLanguage(client, { shopId: 's1', lineUserId: 'U1' })).toBe('en');
    expect(calls).toContainEqual(['eq', ['shop_id', 's1']]);
    expect(calls).toContainEqual(['eq', ['line_user_id', 'U1']]);
  });

  it('falls back to Thai when nothing is stored, the row is missing or the read fails', async () => {
    expect(await getLineUserLanguage(fakeClient({ data: { language: null }, error: null }).client, { shopId: 's', lineUserId: 'U' })).toBe('th');
    expect(await getLineUserLanguage(fakeClient({ data: null, error: null }).client, { shopId: 's', lineUserId: 'U' })).toBe('th');
    expect(await getLineUserLanguage(fakeClient({ error: { code: '42703', message: 'column does not exist' } }).client, { shopId: 's', lineUserId: 'U' })).toBe('th');
  });
});

describe('getStoredLineUserLanguage', () => {
  it('returns the stored language and null when none is stored', async () => {
    expect(await getStoredLineUserLanguage(fakeClient({ data: { language: 'en' }, error: null }).client, { shopId: 's', lineUserId: 'U1' })).toBe('en');
    expect(await getStoredLineUserLanguage(fakeClient({ data: { language: null }, error: null }).client, { shopId: 's', lineUserId: 'U1' })).toBeNull();
    expect(await getStoredLineUserLanguage(fakeClient({ data: null, error: null }).client, { shopId: 's', lineUserId: 'U1' })).toBeNull();
  });

  it('scopes the read to the shop', async () => {
    const { client, calls } = fakeClient({ data: { language: 'th' }, error: null });
    await getStoredLineUserLanguage(client, { shopId: 'shop-1', lineUserId: 'U1' });
    expect(calls).toContainEqual(['eq', ['shop_id', 'shop-1']]);
    expect(calls).toContainEqual(['eq', ['line_user_id', 'U1']]);
  });

  it('answers null when the column is missing, then stops asking', async () => {
    const { client, calls } = fakeClient({ data: null, error: { code: '42703', message: 'column line_users.language does not exist' } });
    expect(await getStoredLineUserLanguage(client, { shopId: 's', lineUserId: 'U1' })).toBeNull();
    const before = calls.length;
    expect(await getStoredLineUserLanguage(client, { shopId: 's', lineUserId: 'U1' })).toBeNull();
    expect(calls.length).toBe(before);
  });
});

describe('replyLangFor', () => {
  it('lets the stored language win', () => {
    expect(replyLangFor('th', 'Check my queue')).toBe('th');
    expect(replyLangFor('en', 'เช็คคิวของฉัน')).toBe('en');
  });

  it('guesses from the text when nothing is stored', () => {
    expect(replyLangFor(null, 'Check my queue')).toBe('en');
    expect(replyLangFor(null, 'เช็คคิวของฉัน')).toBe('th');
    expect(replyLangFor(null, 'จองคิว court A')).toBe('th');
  });

  it('answers Thai for a tap, numbers or an emoji', () => {
    expect(replyLangFor(null, '')).toBe('th');
    expect(replyLangFor(undefined, null)).toBe('th');
    expect(replyLangFor(null, '10:30')).toBe('th');
    expect(replyLangFor(null, '🙏')).toBe('th');
  });
});

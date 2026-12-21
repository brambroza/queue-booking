import { beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getShopOwnerLanguage,
  isMissingLanguageColumnError,
  parseUserLanguage,
  rememberUserLanguage,
  resetOwnerLanguageForTests,
} from '@/lib/notifications/owner-language';

type Result = { data?: unknown; error: { code?: string; message?: string } | null };

/** Chainable stand-in for the Supabase query builder: answers per table, records the calls. */
function fakeClient(byTable: Record<string, Result>) {
  const calls: Array<[string, unknown[]]> = [];
  const make = (table: string) => {
    const builder: Record<string, unknown> = {};
    for (const name of ['update', 'select', 'eq', 'or', 'limit']) {
      builder[name] = (...args: unknown[]) => {
        calls.push([`${table}.${name}`, args]);
        return builder;
      };
    }
    const result = byTable[table] ?? { data: null, error: null };
    builder.maybeSingle = async () => result;
    builder.then = (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve);
    return builder;
  };
  const client = { from: (table: string) => make(table) } as unknown as SupabaseClient;
  return { client, calls };
}

beforeEach(() => resetOwnerLanguageForTests());

describe('parseUserLanguage', () => {
  it('accepts only the two languages', () => {
    expect(parseUserLanguage('en')).toBe('en');
    expect(parseUserLanguage('th')).toBe('th');
    expect(parseUserLanguage('EN')).toBeNull();
    expect(parseUserLanguage(undefined)).toBeNull();
  });
});

describe('isMissingLanguageColumnError', () => {
  it('knows the Postgres and PostgREST answers', () => {
    expect(isMissingLanguageColumnError({ code: '42703' })).toBe(true);
    expect(isMissingLanguageColumnError({ code: 'PGRST204' })).toBe(true);
    expect(isMissingLanguageColumnError({ message: "Could not find the 'language' column in the schema cache" })).toBe(true);
    expect(isMissingLanguageColumnError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(isMissingLanguageColumnError(null)).toBe(false);
  });
});

describe('rememberUserLanguage', () => {
  it('updates only the caller row and only when the value differs', async () => {
    const { client, calls } = fakeClient({ users_profile: { error: null } });
    expect(await rememberUserLanguage(client, { userId: 'u1', lang: 'en' })).toBe('saved');
    expect(calls).toContainEqual(['users_profile.update', [{ language: 'en' }]]);
    expect(calls).toContainEqual(['users_profile.eq', ['id', 'u1']]);
    expect(calls).toContainEqual(['users_profile.or', ['language.is.null,language.neq.en']]);
  });

  it('skips quietly while the column is missing, then stops asking', async () => {
    const first = fakeClient({ users_profile: { error: { code: '42703', message: 'column "language" does not exist' } } });
    expect(await rememberUserLanguage(first.client, { userId: 'u1', lang: 'en' })).toBe('skipped');
    const second = fakeClient({ users_profile: { error: null } });
    expect(await rememberUserLanguage(second.client, { userId: 'u1', lang: 'en' })).toBe('skipped');
    expect(second.calls).toHaveLength(0);
  });
});

describe('getShopOwnerLanguage', () => {
  it('reads the language of the shop owner account', async () => {
    const { client, calls } = fakeClient({
      user_roles: { data: [{ user_id: 'owner-1' }], error: null },
      users_profile: { data: { language: 'en' }, error: null },
    });
    expect(await getShopOwnerLanguage(client, 'shop-1')).toBe('en');
    expect(calls).toContainEqual(['user_roles.eq', ['shop_id', 'shop-1']]);
    expect(calls).toContainEqual(['users_profile.eq', ['id', 'owner-1']]);
  });

  it('answers Thai when nothing is stored, no owner exists or a read fails', async () => {
    expect(await getShopOwnerLanguage(fakeClient({ user_roles: { data: [{ user_id: 'o' }], error: null }, users_profile: { data: { language: null }, error: null } }).client, 's')).toBe('th');
    expect(await getShopOwnerLanguage(fakeClient({ user_roles: { data: [], error: null } }).client, 's')).toBe('th');
    expect(await getShopOwnerLanguage(fakeClient({ user_roles: { data: null, error: { message: 'boom' } } }).client, 's')).toBe('th');
    expect(await getShopOwnerLanguage(fakeClient({ user_roles: { data: [{ user_id: 'o' }], error: null }, users_profile: { data: { language: 'fr' }, error: null } }).client, 's')).toBe('th');
  });

  it('answers Thai and pauses when the column is missing', async () => {
    const missing = fakeClient({
      user_roles: { data: [{ user_id: 'o' }], error: null },
      users_profile: { data: null, error: { code: '42703' } },
    });
    expect(await getShopOwnerLanguage(missing.client, 's')).toBe('th');
    const next = fakeClient({ user_roles: { data: [{ user_id: 'o' }], error: null }, users_profile: { data: { language: 'en' }, error: null } });
    expect(await getShopOwnerLanguage(next.client, 's')).toBe('th');
    expect(next.calls).toHaveLength(0);
  });
});

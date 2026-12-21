import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashOwnerLinkCode } from './owner-line';
import { linkPlatformLineFromCode, loadUserPlatformLinks, safePushOwnerLine } from './owner-line-server';

type Row = Record<string, unknown>;
type StubOptions = {
  /** `shops.platform_*` columns not migrated. */
  missingPlatform?: boolean;
  /** Rows of `shop_platform_line_links`; undefined = the table does not exist. */
  links?: Row[];
  /** Error returned by an insert into the links table. */
  insertError?: { code?: string; message: string };
};

const MISSING_TABLE = { code: '42P01', message: 'relation "public.shop_platform_line_links" does not exist' };

/** Stub of the two tables these functions touch. Records every update and insert. */
function stubAdmin(shop: Row | null, opts: StubOptions = {}) {
  const updates: Array<{ table: string; patch: Row }> = [];
  const inserts: Array<{ table: string; row: Row }> = [];
  const admin = {
    from: (table: string) => {
      let cols = '';
      let patch: Row | null = null;
      let inserted: Row | null = null;
      const filters: Array<[string, unknown]> = [];
      const isLinks = table === 'shop_platform_line_links';

      const linkRows = () => (opts.links ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
      const settle = () => {
        if (isLinks) {
          if (opts.links === undefined) return { data: null, error: MISSING_TABLE };
          if (inserted) {
            inserts.push({ table, row: inserted });
            return opts.insertError ? { data: null, error: opts.insertError } : { data: [{ id: 'new-link' }], error: null };
          }
          if (patch) {
            updates.push({ table, patch });
            return { data: null, error: null };
          }
          return { data: linkRows(), error: null };
        }
        if (patch) {
          updates.push({ table, patch });
          return { data: null, error: null };
        }
        if (opts.missingPlatform && cols.includes('platform_')) return { data: null, error: { message: 'column does not exist' } };
        const match = shop && filters.every(([k, v]) => k === 'id' || k === 'is_deleted' || shop[k] === v);
        // Like PostgREST: only the selected columns come back.
        const picked = match ? Object.fromEntries(cols.split(',').filter((c) => c in shop).map((c) => [c, shop[c]])) : null;
        return { data: picked ? [picked] : [], error: null };
      };

      const q = {
        select: (c: string) => {
          cols = c;
          return q;
        },
        update: (p: Row) => {
          patch = p;
          return q;
        },
        insert: (r: Row) => {
          inserted = r;
          return q;
        },
        eq: (k: string, v: unknown) => {
          filters.push([k, v]);
          return q;
        },
        order: () => q,
        maybeSingle: async () => {
          const r = settle();
          return { data: Array.isArray(r.data) ? r.data[0] ?? null : r.data, error: r.error };
        },
        then: (resolve: (v: { data: unknown; error: unknown }) => void) => resolve(settle()),
      };
      return q;
    },
  };
  return { admin: admin as unknown as SupabaseClient, updates, inserts };
}

const person = (id: string, userId: string, over: Row = {}): Row => ({
  id,
  shop_id: 's1',
  line_user_id: userId,
  display_name: userId,
  linked_at: '2026-12-01T00:00:00Z',
  blocked_at: null,
  ...over,
});

describe('safePushOwnerLine', () => {
  const both = { platform_line_user_id: 'Uplat', owner_line_user_id: 'Ushop', line_channel_access_token: 'shop-token' };
  const deps = () => ({ push: vi.fn().mockResolvedValue(undefined), multicast: vi.fn().mockResolvedValue(undefined), platformToken: 'plat-token' });

  it('sends one multicast to everyone linked', async () => {
    const d = deps();
    const { admin } = stubAdmin(both, { links: [person('a', 'U1'), person('b', 'U2'), person('c', 'U3')] });
    expect(await safePushOwnerLine(admin, 's1', 'hi', d)).toEqual({ sent: true, channel: 'platform' });
    expect(d.multicast).toHaveBeenCalledTimes(1);
    expect(d.multicast).toHaveBeenCalledWith('plat-token', ['U1', 'U2', 'U3'], [{ type: 'text', text: 'hi' }]);
    expect(d.push).not.toHaveBeenCalled();
  });

  it('skips people who blocked the OA', async () => {
    const d = deps();
    const { admin } = stubAdmin(both, { links: [person('a', 'U1'), person('b', 'U2', { blocked_at: '2026-12-05T00:00:00Z' })] });
    await safePushOwnerLine(admin, 's1', 'hi', d);
    expect(d.push).toHaveBeenCalledWith('plat-token', 'U1', expect.any(Array));
    expect(d.multicast).not.toHaveBeenCalled();
  });

  it('falls back to the shop OA when the multicast fails', async () => {
    const d = deps();
    d.multicast.mockRejectedValue(new Error('LINE 500'));
    const { admin } = stubAdmin(both, { links: [person('a', 'U1'), person('b', 'U2')] });
    expect(await safePushOwnerLine(admin, 's1', 'hi', d)).toEqual({ sent: true, channel: 'shop' });
    expect(d.push).toHaveBeenLastCalledWith('shop-token', 'Ushop', expect.any(Array));
  });

  it('falls back to the shop OA when nobody is linked on the platform', async () => {
    const d = deps();
    const { admin } = stubAdmin(both, { links: [] });
    expect(await safePushOwnerLine(admin, 's1', 'hi', d)).toEqual({ sent: true, channel: 'shop' });
    // The old column is not read once the table exists.
    expect(d.push).toHaveBeenCalledTimes(1);
    expect(d.push).toHaveBeenCalledWith('shop-token', 'Ushop', expect.any(Array));
  });

  it('uses the old single column while the links table is missing', async () => {
    const d = deps();
    const { admin } = stubAdmin(both);
    expect(await safePushOwnerLine(admin, 's1', 'hi', d)).toEqual({ sent: true, channel: 'platform' });
    expect(d.push).toHaveBeenCalledWith('plat-token', 'Uplat', [{ type: 'text', text: 'hi' }]);
  });

  it('uses the shop OA when the platform columns are not migrated either', async () => {
    const d = deps();
    const { admin } = stubAdmin(both, { missingPlatform: true });
    expect(await safePushOwnerLine(admin, 's1', 'hi', d)).toEqual({ sent: true, channel: 'shop' });
  });

  it('sends a test to one linked person only', async () => {
    const d = deps();
    const { admin } = stubAdmin(both, { links: [person('a', 'U1'), person('b', 'U2')] });
    await safePushOwnerLine(admin, 's1', 'hi', { ...d, only: 'platform', linkId: 'b' });
    expect(d.push).toHaveBeenCalledTimes(1);
    expect(d.push).toHaveBeenCalledWith('plat-token', 'U2', expect.any(Array));
  });

  it('respects only', async () => {
    const d = deps();
    d.push.mockRejectedValue(new Error('blocked'));
    const { admin } = stubAdmin(both, { links: [person('a', 'U1')] });
    expect(await safePushOwnerLine(admin, 's1', 'hi', { ...d, only: 'platform' })).toEqual({ sent: false, channel: 'platform', reason: 'push_failed' });
    expect(d.push).toHaveBeenCalledTimes(1);
  });

  it('reports not_linked', async () => {
    const { admin } = stubAdmin({}, { links: [] });
    expect(await safePushOwnerLine(admin, 's1', 'hi', deps())).toEqual({ sent: false, reason: 'not_linked' });
  });
});

describe('linkPlatformLineFromCode', () => {
  const now = new Date('2026-11-02T10:00:00Z');
  const shop = (over: Row = {}): Row => ({
    id: 's1',
    name: 'ร้าน A',
    company_id: 'c1',
    platform_line_link_code_hash: hashOwnerLinkCode('K7M2Q9XA'),
    platform_line_link_code_expires_at: '2026-11-02T10:10:00Z',
    ...over,
  });
  const args = { userId: 'U1', code: 'K7M2Q9XA', displayName: 'Som', now };

  it('adds the sender next to the people already linked', async () => {
    const { admin, updates, inserts } = stubAdmin(shop(), { links: [person('a', 'U9')] });
    expect(await linkPlatformLineFromCode(admin, args)).toEqual({ outcome: 'linked', shopName: 'ร้าน A', linkId: 'new-link' });
    expect(inserts[0].row).toMatchObject({ shop_id: 's1', company_id: 'c1', line_user_id: 'U1', display_name: 'Som' });
    // The code is used up; the old single column is not overwritten.
    expect(updates[0]).toEqual({ table: 'shops', patch: { platform_line_link_code_hash: null, platform_line_link_code_expires_at: null } });
  });

  it('does not add a second row for the same person', async () => {
    const { admin, inserts, updates } = stubAdmin(shop(), { links: [person('a', 'U1', { blocked_at: '2026-10-01T00:00:00Z' })] });
    expect(await linkPlatformLineFromCode(admin, args)).toEqual({ outcome: 'already_linked', shopName: 'ร้าน A', linkId: 'a' });
    expect(inserts).toHaveLength(0);
    expect(updates.find((u) => u.table === 'shop_platform_line_links')?.patch).toMatchObject({ blocked_at: null, display_name: 'Som' });
  });

  it('refuses a sixth person and still uses up the code', async () => {
    const five = ['U2', 'U3', 'U4', 'U5', 'U6'].map((u, i) => person(`l${i}`, u));
    const { admin, inserts, updates } = stubAdmin(shop(), { links: five });
    expect(await linkPlatformLineFromCode(admin, args)).toEqual({ outcome: 'link_limit', shopName: 'ร้าน A' });
    expect(inserts).toHaveLength(0);
    expect(updates[0].patch).toMatchObject({ platform_line_link_code_hash: null });
  });

  it('maps the database backstop to the same answers', async () => {
    const limit = stubAdmin(shop(), { links: [], insertError: { code: 'P0001', message: 'link_limit' } });
    expect((await linkPlatformLineFromCode(limit.admin, args)).outcome).toBe('link_limit');
    const dup = stubAdmin(shop(), { links: [], insertError: { code: '23505', message: 'duplicate key' } });
    expect((await linkPlatformLineFromCode(dup.admin, args)).outcome).toBe('already_linked');
  });

  it('keeps the old single link while the table is missing', async () => {
    const { admin, updates } = stubAdmin(shop());
    expect(await linkPlatformLineFromCode(admin, args)).toMatchObject({ outcome: 'linked', shopName: 'ร้าน A' });
    expect(updates[0].patch).toMatchObject({ platform_line_user_id: 'U1', platform_line_display_name: 'Som', platform_line_link_code_hash: null });
  });

  it('rejects unknown or expired codes', async () => {
    const { admin, updates, inserts } = stubAdmin(shop({ platform_line_link_code_expires_at: '2026-11-02T09:00:00Z' }), { links: [] });
    expect((await linkPlatformLineFromCode(admin, args)).outcome).toBe('invalid');
    expect((await linkPlatformLineFromCode(admin, { ...args, code: 'ZZZZZZZZ' })).outcome).toBe('invalid');
    expect(updates).toHaveLength(0);
    expect(inserts).toHaveLength(0);
  });
});

describe('loadUserPlatformLinks', () => {
  it('returns only the rows of that LINE user, with the shop name', async () => {
    const { admin } = stubAdmin(null, {
      links: [
        person('a', 'U1', { shops: { name: 'ร้าน A', is_deleted: false } }),
        person('b', 'U2', { shop_id: 's2', shops: { name: 'ร้าน B', is_deleted: false } }),
        person('c', 'U1', { shop_id: 's3', shops: [{ name: 'ร้าน C', is_deleted: true }] }),
      ],
    });
    const links = await loadUserPlatformLinks(admin, 'U1');
    expect(links.map((l) => [l.id, l.shop_name, l.shop_deleted])).toEqual([
      ['a', 'ร้าน A', false],
      ['c', 'ร้าน C', true],
    ]);
  });
});

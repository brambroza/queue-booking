import { describe, expect, it } from 'vitest';
import {
  MAX_PLATFORM_LINKS_PER_SHOP,
  activeRecipients,
  canAddLink,
  isLinkLimitDbError,
  isMissingLinksTableError,
  linkOutcomeMessage,
  pickShopChoices,
  resolveOwnLink,
  shopChoiceLabel,
  type PlatformLink,
} from './platform-links';

const link = (over: Partial<PlatformLink>): PlatformLink => ({
  id: 'l1',
  shop_id: 's1',
  line_user_id: 'U1',
  linked_at: '2026-12-01T00:00:00Z',
  blocked_at: null,
  shop_name: 'ร้าน A',
  shop_deleted: false,
  ...over,
});

describe('canAddLink', () => {
  it('refuses the sixth person', () => {
    expect(MAX_PLATFORM_LINKS_PER_SHOP).toBe(5);
    expect(canAddLink(0)).toBe(true);
    expect(canAddLink(4)).toBe(true);
    expect(canAddLink(5)).toBe(false);
  });
});

describe('pickShopChoices', () => {
  it('returns nothing for a person with no shop', () => {
    expect(pickShopChoices([])).toEqual([]);
  });

  it('puts the latest link first and leaves deleted shops out', () => {
    const choices = pickShopChoices([
      link({ id: 'old', shop_id: 's1', linked_at: '2026-11-01T00:00:00Z' }),
      link({ id: 'gone', shop_id: 's2', shop_deleted: true, linked_at: '2026-12-20T00:00:00Z' }),
      link({ id: 'new', shop_id: 's3', shop_name: 'ร้าน C', linked_at: '2026-12-10T00:00:00Z' }),
    ]);
    expect(choices.map((c) => c.linkId)).toEqual(['new', 'old']);
    expect(choices[0]).toMatchObject({ shopId: 's3', shopName: 'ร้าน C', label: 'ร้าน C' });
  });

  it('offers at most twelve shops', () => {
    const many = Array.from({ length: 13 }, (_, i) => link({ id: `l${i}`, shop_id: `s${i}`, linked_at: `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z` }));
    const choices = pickShopChoices(many);
    expect(choices).toHaveLength(12);
    expect(choices.map((c) => c.linkId)).not.toContain('l0');
  });

  it('cuts a long shop name to a LINE label', () => {
    const label = shopChoiceLabel('ร้านตัดผมสุภาพบุรุษสาขาลาดพร้าว 71');
    expect(label.length).toBe(20);
    expect(label.endsWith('…')).toBe(true);
    expect(shopChoiceLabel('  ')).toBe('ร้านของฉัน');
  });
});

describe('resolveOwnLink', () => {
  const mine = [link({ id: 'mine', line_user_id: 'U1' }), link({ id: 'deleted', line_user_id: 'U1', shop_deleted: true })];

  it('accepts a link of the sender', () => {
    expect(resolveOwnLink(mine, 'mine', 'U1')?.shop_id).toBe('s1');
  });

  it('refuses a link id that is not among the sender links', () => {
    expect(resolveOwnLink(mine, 'somebody-else', 'U1')).toBeNull();
    expect(resolveOwnLink(mine, null, 'U1')).toBeNull();
  });

  it('refuses a row that belongs to another LINE user even if it was loaded', () => {
    expect(resolveOwnLink([link({ id: 'x', line_user_id: 'U2' })], 'x', 'U1')).toBeNull();
  });

  it('refuses a deleted shop', () => {
    expect(resolveOwnLink(mine, 'deleted', 'U1')).toBeNull();
  });
});

describe('activeRecipients', () => {
  it('skips people who blocked the OA and repeats nobody', () => {
    expect(
      activeRecipients([
        link({ id: 'a', line_user_id: 'U1' }),
        link({ id: 'b', line_user_id: 'U2', blocked_at: '2026-12-02T00:00:00Z' }),
        link({ id: 'c', line_user_id: 'U3' }),
        link({ id: 'd', line_user_id: 'U1' }),
      ]),
    ).toEqual(['U1', 'U3']);
    expect(activeRecipients([])).toEqual([]);
  });
});

describe('linkOutcomeMessage', () => {
  it('has an answer for every outcome', () => {
    expect(linkOutcomeMessage('linked', 'ร้าน A')).toContain('เชื่อม LINE นี้กับร้าน "ร้าน A" แล้ว');
    expect(linkOutcomeMessage('already_linked', 'ร้าน A')).toContain('อยู่แล้ว');
    expect(linkOutcomeMessage('link_limit', 'ร้าน A')).toContain('ครบ 5 คน');
    expect(linkOutcomeMessage('invalid')).toContain('รหัสไม่ถูกต้องหรือหมดอายุ');
    expect(linkOutcomeMessage('error')).toContain('ไม่สำเร็จ');
    expect(linkOutcomeMessage('linked')).toContain('ของคุณ');
  });
});

describe('database errors', () => {
  it('recognises the trigger and a missing table', () => {
    expect(isLinkLimitDbError({ message: 'link_limit' })).toBe(true);
    expect(isLinkLimitDbError({ message: 'duplicate key' })).toBe(false);
    expect(isMissingLinksTableError({ code: '42P01', message: 'relation "public.shop_platform_line_links" does not exist' })).toBe(true);
    expect(isMissingLinksTableError({ code: 'PGRST205', message: "Could not find the table 'public.shop_platform_line_links' in the schema cache" })).toBe(true);
    expect(isMissingLinksTableError({ code: '23505', message: 'duplicate key value violates unique constraint "shop_platform_line_links_shop_id_line_user_id_key"' })).toBe(false);
    expect(isMissingLinksTableError(null)).toBe(false);
  });
});

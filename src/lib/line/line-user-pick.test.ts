import { describe, expect, it } from 'vitest';
import { lineUserPrimaryLabel, lineUserSecondaryLabel, mergeLineUserCustomers } from './line-user-pick';

const users = [
  { id: 'u1', line_user_id: 'Uaaa', display_name: 'Nat', picture_url: 'https://x/p.jpg' },
  { id: 'u2', line_user_id: 'Ubbb', display_name: 'Bee' },
];

describe('mergeLineUserCustomers', () => {
  it('keeps the user order and fills blanks with null', () => {
    const out = mergeLineUserCustomers(users, []);
    expect(out.map((u) => u.id)).toEqual(['u1', 'u2']);
    expect(out[1]).toEqual({ id: 'u2', line_user_id: 'Ubbb', display_name: 'Bee', picture_url: null, full_name: null, nickname: null, memo_name: null, phone: null });
  });

  it('takes the first non-blank value per field, newest row first', () => {
    const out = mergeLineUserCustomers(users, [
      { line_user_id: 'u1', full_name: 'ณัฐพล', nickname: ' ', memo_name: null, phone: '' },
      { line_user_id: 'u1', full_name: 'เก่า', nickname: 'นัท', memo_name: 'พี่นัท สนาม 2', phone: '0812345678' },
      { line_user_id: null, full_name: 'ไม่มี LINE' },
    ]);
    expect(out[0]).toMatchObject({ full_name: 'ณัฐพล', nickname: 'นัท', memo_name: 'พี่นัท สนาม 2', phone: '0812345678' });
    expect(out[1].full_name).toBeNull();
  });
});

describe('labels', () => {
  it('prefers memo name, then nickname, then display name', () => {
    expect(lineUserPrimaryLabel({ display_name: 'Nat', nickname: 'นัท', memo_name: 'พี่นัท' })).toBe('พี่นัท');
    expect(lineUserPrimaryLabel({ display_name: 'Nat', nickname: 'นัท' })).toBe('นัท');
    expect(lineUserPrimaryLabel({ display_name: 'Nat' })).toBe('Nat');
    expect(lineUserPrimaryLabel({ display_name: '  ' })).toBe('LINE User');
  });

  it('lists the other names and phone once', () => {
    expect(lineUserSecondaryLabel({ display_name: 'Nat', nickname: 'นัท', memo_name: 'พี่นัท', full_name: 'Nat', phone: '0812345678' }))
      .toBe('LINE: Nat · นัท · 0812345678');
    expect(lineUserSecondaryLabel({ display_name: 'Nat' })).toBe('');
  });
});

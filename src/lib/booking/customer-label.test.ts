import { describe, expect, it } from 'vitest';
import {
  customerLabel,
  customerNickname,
  customerPickLabel,
  isMissingMemoNameError,
  memoNamePatch,
  MEMO_NAME_MAX,
  nicknamePatch,
  normalizeMemoNameInput,
  normalizeNicknameInput,
  NICKNAME_MAX,
} from './customer-label';

describe('customerLabel', () => {
  it('leads with the nickname and keeps the real name in brackets', () => {
    expect(customerLabel({ full_name: 'ณัฐพล ใจดี', nickname: 'นัท' })).toBe('นัท (ณัฐพล ใจดี)');
  });

  it('falls back to the real name when there is no nickname', () => {
    expect(customerLabel({ full_name: 'ณัฐพล', nickname: null })).toBe('ณัฐพล');
    expect(customerLabel({ full_name: 'ณัฐพล', nickname: '   ' })).toBe('ณัฐพล');
  });

  it('does not repeat a nickname that equals the real name', () => {
    expect(customerLabel({ full_name: 'นัท', nickname: 'นัท' })).toBe('นัท');
  });

  it('returns a dash for a booking without a customer row', () => {
    expect(customerLabel(null)).toBe('-');
    expect(customerLabel({ full_name: '', nickname: '' })).toBe('-');
  });
});

describe('customerNickname', () => {
  it('trims and nulls blanks', () => {
    expect(customerNickname({ nickname: '  นัท ' })).toBe('นัท');
    expect(customerNickname({ nickname: '' })).toBeNull();
    expect(customerNickname(undefined)).toBeNull();
  });
});

describe('normalizeNicknameInput', () => {
  it('keeps undefined (do not touch) distinct from empty (clear)', () => {
    expect(normalizeNicknameInput(undefined)).toBeUndefined();
    expect(normalizeNicknameInput('')).toBeNull();
    expect(normalizeNicknameInput('  ')).toBeNull();
    expect(normalizeNicknameInput(null)).toBeNull();
  });

  it('trims and caps at the column limit', () => {
    expect(normalizeNicknameInput(' นัท ')).toBe('นัท');
    expect(normalizeNicknameInput('x'.repeat(NICKNAME_MAX + 20))).toHaveLength(NICKNAME_MAX);
  });
});

describe('nicknamePatch', () => {
  it('leaves the stored nickname alone when the field is omitted', () => {
    expect(nicknamePatch(undefined)).toEqual({});
    expect({ full_name: 'ณัฐพล', ...nicknamePatch(undefined) }).not.toHaveProperty('nickname');
  });

  it('clears on empty or null and writes a trimmed value otherwise', () => {
    expect(nicknamePatch('')).toEqual({ nickname: null });
    expect(nicknamePatch(null)).toEqual({ nickname: null });
    expect(nicknamePatch(' นัท ')).toEqual({ nickname: 'นัท' });
  });
});

describe('memo name (ชื่อจำ)', () => {
  it('trims, clears on blank and leaves the stored value on undefined', () => {
    expect(normalizeMemoNameInput('  พี่ต้น เสื้อแดง ')).toBe('พี่ต้น เสื้อแดง');
    expect(normalizeMemoNameInput('   ')).toBeNull();
    expect(normalizeMemoNameInput(null)).toBeNull();
    expect(normalizeMemoNameInput(undefined)).toBeUndefined();
    expect(normalizeMemoNameInput('ก'.repeat(MEMO_NAME_MAX + 10))).toHaveLength(MEMO_NAME_MAX);
  });

  it('builds an update fragment only when the field was sent', () => {
    expect(memoNamePatch(undefined)).toEqual({});
    expect(memoNamePatch('')).toEqual({ memo_name: null });
    expect(memoNamePatch('โค้ชเอ')).toEqual({ memo_name: 'โค้ชเอ' });
  });

  it('recognises the missing-column error only', () => {
    expect(isMissingMemoNameError({ code: '42703', message: 'column customers.memo_name does not exist' })).toBe(true);
    expect(isMissingMemoNameError({ code: 'PGRST204', message: "Could not find the 'memo_name' column" })).toBe(true);
    expect(isMissingMemoNameError({ code: '42703', message: 'column customers.other does not exist' })).toBe(false);
    expect(isMissingMemoNameError({ code: '23514', message: 'violates check constraint "customers_memo_name_len"' })).toBe(false);
    expect(isMissingMemoNameError(null)).toBe(false);
  });
});

describe('customerPickLabel', () => {
  it('leads with the memo name, then name, nickname and phone', () => {
    expect(customerPickLabel({ memo_name: 'พี่ต้น เสื้อแดง', full_name: 'Ton T.', nickname: 'ต้น', phone: '0812345678' })).toBe(
      'พี่ต้น เสื้อแดง · Ton T. (ต้น) · 0812345678',
    );
  });

  it('skips empty parts and a memo equal to the name', () => {
    expect(customerPickLabel({ full_name: 'Ton T.', phone: null })).toBe('Ton T.');
    expect(customerPickLabel({ memo_name: 'Ton T.', full_name: 'Ton T.' })).toBe('Ton T.');
    expect(customerPickLabel(null)).toBe('-');
    expect(customerPickLabel({})).toBe('-');
  });
});

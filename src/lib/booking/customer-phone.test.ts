import { describe, expect, it } from 'vitest';
import { isDuplicatePhoneError, phoneTakenMessage } from './customer-phone';

describe('isDuplicatePhoneError', () => {
  it('matches the unique(shop_id, phone) violation', () => {
    expect(
      isDuplicatePhoneError({
        code: '23505',
        message: 'duplicate key value violates unique constraint "customers_shop_id_phone_key"',
      }),
    ).toBe(true);
    expect(isDuplicatePhoneError({ code: '23505', message: 'duplicate key', details: 'Key (shop_id, phone)=(x, 081) already exists.' })).toBe(true);
  });

  it('ignores other errors', () => {
    expect(isDuplicatePhoneError(null)).toBe(false);
    expect(isDuplicatePhoneError({ code: '23505', message: 'violates unique constraint "uq_bookings_queue_number_per_day"' })).toBe(false);
    expect(isDuplicatePhoneError({ code: '42501', message: 'customers_shop_id_phone_key' })).toBe(false);
  });
});

describe('phoneTakenMessage', () => {
  it('names the holder when known', () => {
    expect(phoneTakenMessage({ full_name: 'สมชาย', nickname: 'ชาย' })).toContain('ชาย (สมชาย)');
  });

  it('falls back to a generic message', () => {
    expect(phoneTakenMessage(null)).toBe('เบอร์นี้ถูกใช้กับลูกค้ารายอื่นในร้านแล้ว');
    expect(phoneTakenMessage({ full_name: '', nickname: null })).toBe('เบอร์นี้ถูกใช้กับลูกค้ารายอื่นในร้านแล้ว');
  });
});

import { describe, expect, it } from 'vitest';
import { isSlipRejectCode, SLIP_REJECT_CODES, slipRejectReasonText } from './reject-presets';

describe('slip reject presets', () => {
  it('words every code in both languages', () => {
    for (const code of SLIP_REJECT_CODES) {
      const th = slipRejectReasonText(code);
      const en = slipRejectReasonText(code, 'en');
      expect(th).not.toContain('linePay.');
      expect(en).not.toContain('linePay.');
      expect(/[ก-๙]/.test(th)).toBe(true);
      expect(/[ก-๙]/.test(en)).toBe(false);
    }
  });

  it('keeps the Thai wording the portal always sent', () => {
    expect(slipRejectReasonText('amount')).toBe('ยอดเงินไม่ตรง');
    expect(slipRejectReasonText('duplicate')).toBe('สลิปซ้ำ / ถูกใช้ไปแล้ว');
  });

  it('accepts only known codes', () => {
    expect(isSlipRejectCode('unclear')).toBe(true);
    expect(isSlipRejectCode('other')).toBe(false);
    expect(isSlipRejectCode(null)).toBe(false);
  });
});

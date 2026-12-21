import { describe, expect, it } from 'vitest';
import { followupThanksFlex, winbackFlex } from '@/lib/line/messages-automation';
import {
  deeplinkPaymentFlex,
  paymentReceiptFlex,
  qrPaymentFlex,
  slipReceivedFlex,
  slipReceivedHint,
  slipRejectedFlex,
  transferPaymentFlex,
} from '@/lib/line/messages-payment';
import { counterPaymentLabel } from '@/lib/payments/counter-payment';

const THAI = /[฀-๿]/;

/** Payload values with no Thai, so any Thai found comes from the card's own texts. */
const base = {
  shopName: 'Demo Shop',
  queueNumber: 'A001',
  service: 'Court 1 hour',
  branch: 'Main',
  date: '23 Oct 2026',
  time: '10:00',
  amountTHB: 1500,
};

const englishCards: Array<[string, unknown]> = [
  ['qr', qrPaymentFlex({ ...base, qrImageUrl: 'https://x/qr.png', expiresAt: '2026-10-23T03:00:00Z', isTest: true, lang: 'en' })],
  [
    'transfer',
    transferPaymentFlex({
      ...base,
      qrImageUrl: 'https://x/qr.png',
      payeeName: 'Demo Co',
      promptpayMasked: 'xxx-xxx-1234',
      bankName: 'SCB',
      bankAccountNo: '123',
      expiresAt: '2026-10-23T03:00:00Z',
      uploadUrl: 'https://liff.line.me/1',
      lang: 'en',
    }),
  ],
  [
    'deeplink',
    deeplinkPaymentFlex({
      ...base,
      bankName: 'K PLUS',
      deeplinkUrl: 'https://bank/app',
      fallbackUrl: 'https://x/return',
      expiresAt: '2026-10-23T03:00:00Z',
      accountUrl: 'https://liff.line.me/1',
      lang: 'en',
    }),
  ],
  ['slip received', slipReceivedFlex({ shopName: 'Demo Shop', queueNumber: 'A001', amountTHB: 1500, lang: 'en' })],
  ['slip received late', slipReceivedFlex({ shopName: 'Demo Shop', queueNumber: 'A001', amountTHB: 1500, late: 'slot_taken', lang: 'en' })],
  ['slip rejected', slipRejectedFlex({ shopName: 'Demo Shop', queueNumber: 'A001', amountTHB: 1500, reason: 'Wrong amount', uploadUrl: 'https://liff.line.me/1', lang: 'en' })],
  [
    'receipt',
    paymentReceiptFlex({ ...base, receiptRef: 'RCP-A001-20261023', paidAt: '2026-10-23T03:00:00Z', paidBy: counterPaymentLabel('cash', 'en'), lang: 'en' }),
  ],
  ['follow-up', followupThanksFlex({ shopName: 'Demo Shop', service: 'Haircut', customerName: 'Ann', reviewUrl: 'https://g.page/x', bookUrl: 'https://liff.line.me/1', lang: 'en' })],
  ['follow-up plain', followupThanksFlex({ shopName: 'Demo Shop', service: 'Haircut', bookUrl: 'https://liff.line.me/1', lang: 'en' })],
  ['win-back', winbackFlex({ shopName: 'Demo Shop', customerName: 'Ann', lastService: 'Haircut', daysSince: 75, bookUrl: 'https://liff.line.me/1', lang: 'en' })],
  ['win-back plain', winbackFlex({ shopName: 'Demo Shop', daysSince: 20, lang: 'en' })],
];

describe('payment and automation cards in English', () => {
  it.each(englishCards)('%s card has no Thai text and no missing key', (_name, card) => {
    const json = JSON.stringify(card);
    expect(json).not.toMatch(THAI);
    expect(json).not.toContain('linePay.');
    expect(json.toLowerCase()).not.toMatch(/deposit|refund/);
  });

  it('writes money and dates the English way', () => {
    const json = JSON.stringify(englishCards[0][1]);
    expect(json).toContain('THB 1,500.00');
    expect(json).toContain('2026');
    expect(json).not.toContain('2569');
  });

  it('words every late-slip hint and counter method', () => {
    for (const late of [null, 'restored', 'slot_taken', 'not_restored'] as const) {
      expect(slipReceivedHint(late, 'en')).not.toMatch(THAI);
    }
    expect(counterPaymentLabel('cash', 'en')).toBe('Cash');
    expect(counterPaymentLabel('counter_transfer', 'en')).toBe('Bank transfer');
    expect(counterPaymentLabel('counter_other', 'en')).toBe('Other');
  });
});

describe('Thai cards are unchanged when no language is given', () => {
  it('payment cards', () => {
    const qr = JSON.stringify(qrPaymentFlex({ ...base, qrImageUrl: 'https://x/qr.png', expiresAt: '2026-10-23T03:00:00Z' }));
    expect(qr).toContain('ชำระเงิน 1,500.00 บาท – คิว A001');
    expect(qr).toContain('สแกน QR Code ด้วยแอปธนาคารเพื่อชำระเงิน');
    expect(qr).toContain('หมดอายุ: 23 ต.ค. 2569');
    expect(qr).toContain('บริการ: Court 1 hour');

    const transfer = JSON.stringify(transferPaymentFlex({ ...base, qrImageUrl: 'https://x/qr.png', payeeName: 'Demo Co', uploadUrl: 'https://liff.line.me/1' }));
    expect(transfer).toContain('โอนเงิน + แนบสลิป');
    expect(transfer).toContain('ผู้รับ: Demo Co');
    expect(transfer).toContain('"label":"อัปโหลดสลิป"');

    const receipt = JSON.stringify(paymentReceiptFlex({ ...base, receiptRef: 'RCP-1', paidAt: '2026-10-23T03:00:00Z', paidBy: 'เงินสด' }));
    expect(receipt).toContain('ใบเสร็จรับเงิน 1,500.00 บาท – คิว A001');
    expect(receipt).toContain('รับชำระโดย: เงินสด');
    expect(receipt).toContain('วันที่: 23 Oct 2026  10:00');
    expect(receipt).toContain('ขอบคุณที่ใช้บริการค่ะ');

    expect(slipReceivedHint()).toBe('กำลังรอร้านตรวจสอบ จะแจ้งผลให้ทราบทางนี้ค่ะ');
    expect(JSON.stringify(slipRejectedFlex({ shopName: 'S', queueNumber: 'A001', amountTHB: 20, reason: 'x' }))).toContain('ยอด: 20.00 บาท');
    expect(counterPaymentLabel('cash')).toBe('เงินสด');
  });

  it('automation cards', () => {
    const followup = followupThanksFlex({ shopName: 'S', service: 'ตัดผม', customerName: 'แอน', reviewUrl: 'https://g.page/x' });
    expect(followup.altText).toBe('ขอบคุณคุณแอน — S');
    const winback = winbackFlex({ shopName: 'S', customerName: 'แอน', lastService: 'ตัดผม', daysSince: 75 });
    expect(winback.altText).toBe('S คิดถึงคุณแอน — จองคิวได้เลย');
    expect(JSON.stringify(winback)).toContain('ครั้งล่าสุดคุณมาใช้บริการ \\"ตัดผม\\" เมื่อ 3 เดือน ก่อน ถึงเวลาดูแลตัวเองอีกครั้งแล้วหรือยังคะ');
    expect(JSON.stringify(winbackFlex({ shopName: 'S', daysSince: 20 }))).toContain('ไม่ได้เจอกัน 20 วัน แล้ว ถึงเวลาแวะมาอีกครั้งหรือยังคะ');
  });
});

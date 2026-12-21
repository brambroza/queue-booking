import { describe, expect, it } from 'vitest';
import {
  bookingApprovedFlex,
  bookingCalledFlex,
  bookingCancelLateFlex,
  bookingCancelPromptFlex,
  bookingCancelledFlex,
  bookingChangedFlex,
  bookingConfirmFlex,
  bookingConfirmMessage,
  bookingPaymentExpiredFlex,
  bookingReminderFlex,
  bookingSelfCancelledFlex,
  cardDateLabel,
  fallbackMessage,
  liffEntryMessage,
  myBookingStatusMessage,
  slotMessage,
} from '@/lib/line/messages';
import { reminderLeadLabel } from '@/lib/line/booking-reminder';

const THAI = /[฀-๿]/;

/** Shop-entered values are Latin here so any Thai left in a card comes from the builder. */
const base = {
  shopName: 'Demo Shop',
  queueNumber: 'A001',
  branch: 'Main',
  service: 'Haircut',
  date: '21 Dec 2026',
  time: '10:00',
  bookingId: 'b-1',
  liffUrl: 'https://liff.line.me/1-x',
};

const english: Array<[string, () => unknown]> = [
  ['slotMessage', () => slotMessage('21 Dec', ['10:00', '11:00'], 'en')],
  ['fallbackMessage', () => fallbackMessage('en')],
  ['liffEntryMessage', () => liffEntryMessage('https://x', 'en')],
  ['bookingConfirmMessage', () => bookingConfirmMessage({ ...base, assignedTo: 'Ann', lang: 'en' })],
  ['myBookingStatusMessage owed', () => myBookingStatusMessage({ ...base, status: 'pending_approval', assignedTo: 'Court 1', lang: 'en', payment: { state: 'owed', amountTHB: 500, payQueue: 'A002', expiresLabel: '10:15', payUrl: 'https://x', slip: true } })],
  ['myBookingStatusMessage in review', () => myBookingStatusMessage({ ...base, status: 'confirmed', lang: 'en', payment: { state: 'in_review', amountTHB: 500, payQueue: 'A001' } })],
  ['myBookingStatusMessage paid', () => myBookingStatusMessage({ ...base, status: 'serving', lang: 'en', payment: { state: 'paid', amountTHB: 500, payQueue: 'A001' } })],
  ['myBookingStatusMessage confirmed', () => myBookingStatusMessage({ ...base, status: 'confirmed', lang: 'en' })],
  ['bookingConfirmFlex', () => bookingConfirmFlex({ ...base, assignedTo: 'Ann', cancelNotice: 'Free until 08:00', lang: 'en' })],
  ['bookingConfirmFlex legacy cancel', () => bookingConfirmFlex({ ...base, bookingId: undefined, pendingApproval: true, lang: 'en' })],
  ['bookingConfirmFlex awaiting payment', () => bookingConfirmFlex({ ...base, awaitingPayment: true, lang: 'en' })],
  ['bookingApprovedFlex', () => bookingApprovedFlex({ ...base, lang: 'en' })],
  ['bookingCalledFlex', () => bookingCalledFlex({ ...base, assignedTo: 'Room 2', callCount: 1, lang: 'en' })],
  ['bookingCalledFlex repeat', () => bookingCalledFlex({ ...base, callCount: 3, lang: 'en' })],
  ['bookingChangedFlex', () => bookingChangedFlex({ ...base, prevDate: '20 Dec 2026', prevTime: '09:00', newDate: base.date, newTime: base.time, prevAssignedTo: null, assignedTo: 'Ann', lang: 'en' })],
  ['bookingChangedFlex reassigned', () => bookingChangedFlex({ ...base, prevDate: base.date, prevTime: base.time, newDate: base.date, newTime: base.time, reassignedOnly: true, prevAssignedTo: 'Ann', assignedTo: null, assignedLabel: 'Trainer', lang: 'en' })],
  ['bookingReminderFlex', () => bookingReminderFlex({ ...base, assignedTo: 'Ann', minutesBefore: 90, lang: 'en' })],
  ['bookingCancelledFlex', () => bookingCancelledFlex({ ...base, lang: 'en' })],
  ['bookingCancelPromptFlex', () => bookingCancelPromptFlex({ ...base, lang: 'en' })],
  ['bookingSelfCancelledFlex', () => bookingSelfCancelledFlex({ ...base, outcomeText: 'You got THB 500 credit', lang: 'en' })],
  ['bookingPaymentExpiredFlex', () => bookingPaymentExpiredFlex({ ...base, lang: 'en' })],
  ['bookingCancelLateFlex', () => bookingCancelLateFlex({ ...base, warning: 'Nothing comes back', confirmLabel: 'Cancel anyway', lang: 'en' })],
];

describe('LINE booking cards in English', () => {
  it.each(english)('%s has no Thai text', (_name, build) => {
    const json = JSON.stringify(build());
    expect(json).not.toMatch(THAI);
    // An unknown key would be printed as "line.some_key".
    expect(json).not.toMatch(/"line\.[a-z_]+/);
  });

  it('keeps postback data the same in both languages', () => {
    const th = JSON.stringify(bookingConfirmFlex(base));
    const en = JSON.stringify(bookingConfirmFlex({ ...base, lang: 'en' }));
    expect(th).toContain('action=cancel_booking&booking_id=b-1');
    expect(en).toContain('action=cancel_booking&booking_id=b-1');
    expect(JSON.stringify(bookingChangedFlex({ ...base, prevDate: 'a', prevTime: 'b', newDate: 'c', newTime: 'd', lang: 'en' }))).toContain('action=ack_change&booking_id=b-1');
  });

  it('sends the English bot phrases from message buttons', () => {
    const confirm = JSON.stringify(bookingConfirmFlex({ ...base, bookingId: undefined, lang: 'en' }));
    expect(confirm).toContain('"text":"Check my queue"');
    expect(confirm).toContain('"text":"Cancel queue"');
    expect(JSON.stringify(fallbackMessage('en'))).toContain('"text":"Book a queue"');
  });
});

describe('LINE booking cards in Thai (default)', () => {
  it('is the same with no language and with th', () => {
    expect(bookingConfirmFlex(base)).toEqual(bookingConfirmFlex({ ...base, lang: 'th' }));
    expect(fallbackMessage()).toEqual(fallbackMessage('th'));
  });

  it('keeps the wording every card had before', () => {
    const confirm = bookingConfirmFlex({ ...base, assignedTo: 'Ann' });
    expect(confirm.altText).toBe('จองคิวสำเร็จ เลขคิว A001');
    expect(JSON.stringify(confirm)).toContain('ผู้ให้บริการ: Ann');
    expect(JSON.stringify(confirm)).toContain('"text":"เช็คคิวของฉัน"');
    expect(bookingConfirmMessage(base).text).toBe('จองคิวสำเร็จค่ะ\nเลขคิว: A001\nสาขา: Main\nบริการ: Haircut\nวันที่: 21 Dec 2026\nเวลา: 10:00\n\nกรุณามาก่อนเวลาประมาณ 10 นาทีค่ะ');
    expect(bookingApprovedFlex(base).altText).toBe('ร้านยืนยันคิว A001 — 21 Dec 2026 10:00');
    expect(bookingReminderFlex({ ...base, minutesBefore: 30 }).altText).toBe('เตือนคิว A001 อีก 30 นาที — 21 Dec 2026 10:00');
    expect(bookingChangedFlex({ ...base, prevDate: 'x', prevTime: 'y', newDate: 'x', newTime: 'y', reassignedOnly: true, prevAssignedTo: 'Ann', assignedTo: null, assignedLabel: 'เทรนเนอร์' }).altText).toBe('เปลี่ยนเทรนเนอร์ของคุณ เลขคิว A001 — x y');
    const status = myBookingStatusMessage({ ...base, status: 'confirmed', payment: { state: 'owed', amountTHB: 500, payQueue: 'A002' } });
    expect(String(status.text)).toContain('สถานะ: รอชำระเงิน');
    expect(String(status.text)).toContain('ยอดที่ต้องชำระ: 500.00 บาท (ชำระรวมที่คิว A002)');
  });
});

describe('reminderLeadLabel', () => {
  it('words the lead time in each language', () => {
    expect(reminderLeadLabel(30)).toBe('30 นาที');
    expect(reminderLeadLabel(90)).toBe('1 ชั่วโมง 30 นาที');
    expect(reminderLeadLabel(30, 'en')).toBe('30 minutes');
    expect(reminderLeadLabel(60, 'en')).toBe('1 hour');
    expect(reminderLeadLabel(90, 'en')).toBe('1 hour 30 minutes');
    expect(reminderLeadLabel(2880, 'en')).toBe('2 days');
  });
});

describe('cardDateLabel', () => {
  it('uses the Buddhist year in Thai and the Gregorian year in English', () => {
    expect(cardDateLabel('2026-12-21')).toContain('2569');
    expect(cardDateLabel('2026-12-21', 'en')).toContain('2026');
    expect(cardDateLabel('2026-12-21', 'en')).not.toMatch(THAI);
  });
});

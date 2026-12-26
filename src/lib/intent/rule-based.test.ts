import { describe, expect, it } from 'vitest';
import { parseIntent } from './rule-based';

describe('parseIntent — cancel vs book precedence', () => {
  it('reads "ยกเลิกการจอง" as a cancel, not a new booking', () => {
    expect(parseIntent('ยกเลิกการจอง').intent).toBe('cancel_booking');
    expect(parseIntent('ยกเลิกคิว').intent).toBe('cancel_booking');
  });

  it('still books when there is no cancel word', () => {
    expect(parseIntent('จองคิว').intent).toBe('book_queue');
  });
});

describe('parseIntent — English', () => {
  it('understands the texts English LINE cards send', () => {
    expect(parseIntent('Check my queue').intent).toBe('check_my_booking');
    expect(parseIntent('Cancel queue').intent).toBe('cancel_booking');
    expect(parseIntent('Book a queue').intent).toBe('book_queue');
    expect(parseIntent('Free slots today').intent).toBe('ask_available_slots');
    expect(parseIntent('Free slots tomorrow').intent).toBe('ask_available_slots');
    expect(parseIntent('Contact staff').intent).toBe('contact_staff');
    expect(parseIntent('Book a queue 2026-12-21 10:00').intent).toBe('book_queue');
  });

  it('keeps cancel ahead of book and check ahead of book', () => {
    expect(parseIntent('cancel my booking').intent).toBe('cancel_booking');
    expect(parseIntent('my booking').intent).toBe('check_my_booking');
    expect(parseIntent('please reschedule my appointment').intent).toBe('reschedule_booking');
    expect(parseIntent('I want an appointment').intent).toBe('book_queue');
    expect(parseIntent('what is your address?').intent).toBe('ask_shop_info');
  });

  it('matches whole words only', () => {
    expect(parseIntent('facebook').intent).toBe('unknown');
    expect(parseIntent('hello').intent).toBe('unknown');
    expect(parseIntent('thanks').intent).toBe('unknown');
  });

  it('reads an ISO date and the time', () => {
    const parsed = parseIntent('Book a queue 2026-12-21 10:00');
    expect(parsed.date).toBe('2026-12-21');
    expect(parsed.time).toBe('10:00:00');
    expect(parseIntent('คิวว่าง 2026-12-22').date).toBe('2026-12-22');
  });

  it('leaves Thai results as they were', () => {
    expect(parseIntent('เช็คคิวของฉัน').intent).toBe('check_my_booking');
    expect(parseIntent('คิวว่างวันนี้').intent).toBe('ask_available_slots');
    expect(parseIntent('ติดต่อเจ้าหน้าที่').intent).toBe('contact_staff');
  });
  it('reads a price question in both languages', () => {
    for (const text of ['ราคา', 'ราคาเท่าไหร่คะ', 'ตัดผมกี่บาท', 'ค่าสนามเท่าไร', 'ค่าบริการ', 'จองราคาเท่าไหร่', 'Prices', 'how much is a court?', 'what are your rates']) {
      expect(parseIntent(text).intent, text).toBe('ask_price');
    }
  });

  it('answers the "…& ราคา" buttons of the rich menu templates', () => {
    for (const text of ['ขอดูบริการและราคา', 'ขอดูราคาและรอบ', 'ขอดูราคาและโปรโมชัน', 'ขอดูแพ็กเกจและราคา', 'ขอดูคอร์สและราคา']) {
      expect(parseIntent(text).intent, text).toBe('ask_price');
    }
  });

  it('the price rule does not take over other questions', () => {
    expect(parseIntent('จองคิว 2026-12-27 10:00').intent).toBe('book_queue');
    expect(parseIntent('ยกเลิกคิว').intent).toBe('cancel_booking');
    expect(parseIntent('ยกเลิกแล้วได้ราคาคืนไหม').intent).toBe('cancel_booking');
    expect(parseIntent('รอคิวอีกเท่าไหร่').intent).toBe('unknown');
    expect(parseIntent('ขอดูบริการ').intent).toBe('unknown');
    expect(parseIntent('Book a queue').intent).toBe('book_queue');
    expect(parseIntent('Check my queue').intent).toBe('check_my_booking');
    expect(parseIntent('cancel, the price is too high').intent).toBe('cancel_booking');
  });
});

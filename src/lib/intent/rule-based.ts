export type Intent =
  | 'ask_available_slots'
  | 'book_queue'
  | 'cancel_booking'
  | 'reschedule_booking'
  | 'check_my_booking'
  | 'ask_shop_info'
  | 'ask_price'
  | 'contact_staff'
  | 'unknown';

export interface ParsedIntent {
  intent: Intent;
  date?: string;
  time?: string;
  raw: string;
}

function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseDate(text: string): string | undefined {
  const now = new Date();
  if (/วันนี้|\btoday\b/.test(text)) return toISODate(now);
  if (/พรุ่งนี้|\btomorrow\b/.test(text)) return toISODate(new Date(now.getTime() + 24 * 60 * 60 * 1000));

  // ISO date first (the slot quick replies send one): the day/month pattern
  // below would read "2026-12-21" as 26 December 2021.
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) {
    const d = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
    if (!Number.isNaN(d.getTime()) && d.getUTCMonth() === Number(iso[2]) - 1) return toISODate(d);
  }

  const dm = text.match(/(?:วันที่\s*)?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
  if (dm) {
    const dd = Number(dm[1]);
    const mm = Number(dm[2]);
    const yyyy = dm[3] ? Number(dm[3].length === 2 ? `20${dm[3]}` : dm[3]) : now.getFullYear();
    const d = new Date(yyyy, mm - 1, dd);
    if (!Number.isNaN(d.getTime())) return toISODate(d);
  }
  return undefined;
}

function parseTime(text: string): string | undefined {
  const m = text.match(/(\d{1,2})[:\.](\d{2})/);
  if (!m) return undefined;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`;
}

export function parseIntent(text: string): ParsedIntent {
  const t = text.toLowerCase().trim();
  const date = parseDate(t);
  const time = parseTime(t);

  if (/คิวว่าง|ว่างไหม|มีคิว|ช่วงบ่าย|ช่วงเช้า/.test(t)) return { intent: 'ask_available_slots', date, time, raw: text };
  // "ยกเลิก" first: "ยกเลิกการจอง" must not read as a new booking.
  if (/ยกเลิกคิว|ยกเลิก/.test(t)) return { intent: 'cancel_booking', date, time, raw: text };
  // Before "จอง": "จองราคาเท่าไหร่" asks the price. No bare "เท่าไหร่": "รอคิวอีกเท่าไหร่" does not.
  if (/ราคา|กี่บาท|ค่าบริการ|ค่าสนาม|ค่าเช่า|ค่าใช้จ่าย|เรท/.test(t)) return { intent: 'ask_price', date, time, raw: text };
  if (/จองคิว|จอง|นัด/.test(t)) return { intent: 'book_queue', date, time, raw: text };
  if (/เลื่อนนัด|เลื่อนคิว|เปลี่ยนเวลา/.test(t)) return { intent: 'reschedule_booking', date, time, raw: text };
  if (/เช็คคิว|คิวของฉัน|นัดของฉัน/.test(t)) return { intent: 'check_my_booking', date, time, raw: text };
  if (/ข้อมูลร้าน|ที่อยู่|เวลาเปิดปิด|เบอร์ติดต่อ/.test(t)) return { intent: 'ask_shop_info', date, time, raw: text };
  if (/ติดต่อ|เจ้าหน้าที่|พนักงาน|แอดมิน/.test(t)) return { intent: 'contact_staff', date, time, raw: text };
  return { intent: englishIntent(t), date, time, raw: text };
}

/**
 * Intent of an English message. Runs only after the Thai rules found nothing,
 * so Thai behaviour is unchanged. Whole words only: "book" must not match
 * "facebook", "cancel" still wins over "booking" ("cancel my booking").
 * The English buttons on LINE cards send exactly "Check my queue",
 * "Cancel queue", "Book a queue", "Free slots today", "Free slots tomorrow",
 * "Contact staff", "Prices" and "Book a queue {date} {time}".
 *
 * @param t - Lower-cased, trimmed message text.
 * @returns The intent, or `unknown`.
 */
function englishIntent(t: string): Intent {
  if (/\bfree (slots?|times?|queues?)\b|\bavailable\b|\bavailability\b|\bany (slots?|queues?)\b|\bopen slots?\b/.test(t)) return 'ask_available_slots';
  if (/\bcancel(s|led|ling|lation)?\b/.test(t)) return 'cancel_booking';
  if (/\breschedul(e|ed|ing)\b|\bchange (the |my )?(time|date)\b|\bmove my (queue|booking|appointment)\b/.test(t)) return 'reschedule_booking';
  if (/\bcheck (my )?(queue|booking|appointment)\b|\bmy (queue|bookings?|appointments?|reservations?)\b|\bqueue status\b/.test(t)) return 'check_my_booking';
  if (/\bprices?\b|\bpricing\b|\bhow much\b|\brates?\b|\bfees?\b|\bcost\b/.test(t)) return 'ask_price';
  if (/\bbook(ing)?\b|\bappointment\b|\breserv(e|ation)\b/.test(t)) return 'book_queue';
  if (/\bshop info(rmation)?\b|\baddress\b|\bopening hours\b|\bopen(ing)? times?\b|\bphone number\b|\blocation\b/.test(t)) return 'ask_shop_info';
  if (/\bcontact\b|\bstaff\b|\badmin\b|\bagent\b|\bhuman\b/.test(t)) return 'contact_staff';
  return 'unknown';
}

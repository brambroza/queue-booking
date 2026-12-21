import { describe, expect, it } from 'vitest';
import { buildLineQuotaExhaustedEmail } from '@/lib/line/quota-server';
import { SUPPORT_CONTACT, buildGoLiveEmail, buildSetupGuideEmail, layout, ownerDisplayName } from '@/lib/notifications/onboarding-emails';
import { buildAdminQuotaEmail, buildOwnerQuotaEmail, quotaPeriodLabelFor, type QuotaEmailInput } from '@/lib/notifications/quota-emails';
import { FALLBACK_OWNER_NAME } from '@/lib/notifications/shop-owner-contact';

const THAI = /[ก-๙]/;
/** A placeholder left unfilled or a key printed raw means a broken text. */
const BROKEN = /\{\w+\}|email\.\w+/;

const quota: QuotaEmailInput = {
  ownerName: 'Jane Smith',
  shopName: 'Court & Co',
  shopKey: 'SHOP-TEST',
  threshold: 90,
  used: 90,
  limit: 100,
  period: '2026-12',
  planCode: 'starter',
  appUrl: 'https://app.example.com/',
};

describe('owner emails in English', () => {
  const mails = [
    buildSetupGuideEmail({ ownerName: 'Jane Smith' }, 'en'),
    buildGoLiveEmail({ ownerName: 'Jane Smith', shopName: 'Court & Co' }, 'en'),
    buildOwnerQuotaEmail(quota, 'en'),
    buildOwnerQuotaEmail({ ...quota, threshold: 100, used: 100, period: '2026-12-15_2027-01-14', planCode: 'enterprise', appUrl: null }, 'en'),
    buildLineQuotaExhaustedEmail({ ownerName: 'Jane Smith', shopName: 'Court & Co', appUrl: 'https://app.example.com' }, 'en'),
    buildLineQuotaExhaustedEmail({ ownerName: FALLBACK_OWNER_NAME, shopName: null, appUrl: '' }, 'en'),
  ];

  it('carry no Thai, no raw key and no empty placeholder', () => {
    for (const mail of mails) {
      for (const part of [mail.subject, mail.html, mail.text]) {
        expect(part).not.toMatch(THAI);
        expect(part).not.toMatch(BROKEN);
      }
      expect(mail.html).toContain('<html lang="en">');
    }
  });

  it('never use the words the product avoids', () => {
    for (const mail of mails) expect(`${mail.subject} ${mail.text}`).not.toMatch(/deposit|refund/i);
  });

  it('greet a nameless owner with an English word', () => {
    expect(ownerDisplayName(FALLBACK_OWNER_NAME, 'en')).toBe('shop owner');
    expect(ownerDisplayName(FALLBACK_OWNER_NAME, 'th')).toBe(FALLBACK_OWNER_NAME);
    expect(ownerDisplayName('สมชาย', 'en')).toBe('สมชาย');
    expect(mails[5].html).toContain('Dear shop owner,');
  });

  it('escape hostile names in the HTML part only', () => {
    const evil = buildOwnerQuotaEmail({ ...quota, ownerName: '<script>x</script>', shopName: '<img src=x>' }, 'en');
    expect(evil.html).not.toContain('<script>');
    expect(evil.html).not.toContain('<img src=x>');
    expect(evil.text).toContain('<img src=x>');
    const line = buildLineQuotaExhaustedEmail({ ownerName: '<b>o</b>', shopName: '<i>s</i>', appUrl: '' }, 'en');
    expect(line.html).not.toContain('<b>o</b>');
    expect(line.html).not.toContain('<i>s</i>');
  });

  it('word the quota round with Gregorian dates', () => {
    expect(quotaPeriodLabelFor('2026-12', 'en')).toBe('Dec 2026');
    expect(quotaPeriodLabelFor('2026-12-15_2027-01-14', 'en')).toBe('15 Dec 2026 – 14 Jan 2027');
    expect(quotaPeriodLabelFor('2026-12', 'th')).toBe('ธ.ค. 2569');
    expect(quotaPeriodLabelFor('odd', 'en')).toBe('odd');
    expect(mails[2].subject).toBe('[QueueBooking] Court & Co has used 90% of its booking quota for Dec 2026');
    expect(mails[3].text).toContain('this billing round');
    expect(mails[2].text).toContain(`Phone: ${SUPPORT_CONTACT.phone}`);
  });
});

describe('Thai stays the default', () => {
  it('for every owner builder and the shared layout', () => {
    expect(buildSetupGuideEmail({ ownerName: 'สมชาย' }).subject).toBe('QueueBooking ระบบจองคิวผ่าน LINE OA');
    expect(buildGoLiveEmail({ ownerName: 'สมชาย', shopName: 'ร้านเอ' }).text).toContain('อำนาจ กองเพชร');
    expect(buildOwnerQuotaEmail({ ...quota, shopName: 'ร้านเอ' }).subject).toBe('[QueueBooking] ร้านเอ ใช้โควต้าการจองเดือน ธ.ค. 2569 ไปแล้ว 90%');
    expect(layout('x')).toContain('<html lang="th">');
    expect(layout('x')).toContain('ระบบจองคิวผ่าน LINE OA');
    const line = buildLineQuotaExhaustedEmail({ ownerName: 'สมชาย', shopName: 'ร้านเอ', appUrl: 'https://a.test' });
    expect(line.subject).toBe('[QueueBooking] ข้อความ LINE ของร้านหมดโควตาเดือนนี้ — ร้านเอ');
    expect(line.html).toContain('เรียนคุณ สมชาย');
    expect(line.text).toContain('ร้าน ร้านเอ');
  });

  it('and the team email is Thai whatever the owner reads', () => {
    const team = buildAdminQuotaEmail({ ...quota, ownerEmail: null, ownerEmailStatus: 'no_email', ownerLineStatus: 'not_linked' });
    expect(team.html).toMatch(THAI);
  });
});

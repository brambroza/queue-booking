import { describe, expect, it } from 'vitest';
import { loggableText, looksLikeSecret, normalizeText, parsePlatformIntent, parsePlatformPostback, postback } from './intents';

const intentOf = (text: string | null) => parsePlatformIntent(text).intent;

describe('parsePlatformIntent', () => {
  it.each([
    ['ราคาเท่าไหร่คะ', 'pricing'],
    ['แพ็กเกจมีอะไรบ้าง', 'pricing'],
    ['ค่าบริการกี่บาท', 'pricing'],
    ['Price?', 'pricing'],
    ['อยากทดลองใช้', 'trial'],
    ['สมัครยังไง', 'trial'],
    ['มี demo ไหม', 'trial'],
    ['เชื่อมไลน์ยังไง', 'line_setup'],
    ['ตั้งค่า LINE ไม่ผ่าน', 'line_setup'],
    ['webhook ขึ้น error', 'line_setup'],
    ['token', 'line_setup'],
    ['Rich menu ไม่ขึ้น', 'line_setup'],
    ['ลูกค้าจองไม่ได้', 'line_setup'],
    ['ช่วยเช็คการตั้งค่าให้หน่อย', 'line_setup_check'],
    ['ขอคุยกับคน', 'human'],
    ['ขอสายแอดมิน', 'human'],
    ['ติดต่อเจ้าหน้าที่', 'human'],
    ['กลับไปคุยกับบอท', 'human_cancel'],
    ['เมนู', 'human_cancel'],
    ['สวัสดีครับ', 'menu'],
    ['hi', 'menu'],
    ['Hello', 'menu'],
    ['วันนี้อากาศดี', 'unknown'],
    ['', 'unknown'],
  ])('%s → %s', (text, intent) => {
    expect(intentOf(text)).toBe(intent);
  });

  it('prefers price over the wide word "ฟรี"', () => {
    expect(intentOf('ฟรีไหม ราคาเท่าไหร่')).toBe('pricing');
    expect(intentOf('ใช้ฟรีได้ไหม')).toBe('trial');
  });

  it('does not read "hi" inside another word', () => {
    expect(intentOf('this is nothing')).toBe('unknown');
  });

  it('treats the two spellings of LINE alike', () => {
    expect(normalizeText('  เชื่อม   ไลน์ ')).toBe('เชื่อม line');
    expect(intentOf('เชื่อม Line')).toBe('line_setup');
  });

  it('flags an outage report', () => {
    expect(parsePlatformIntent('ระบบล่มค่ะ')).toMatchObject({ intent: 'human', outage: true });
    expect(parsePlatformIntent('คุยกับคน').outage).toBeUndefined();
  });

  it('never turns a link code into an intent', () => {
    expect(intentOf('OWNER-K7M2Q9XA')).toBe('unknown');
    expect(intentOf('owner - token')).toBe('unknown');
  });

  it('handles null and very long text', () => {
    expect(intentOf(null)).toBe('unknown');
    expect(intentOf(`${'ก'.repeat(5000)} ราคา`)).toBe('unknown');
    expect(intentOf(`ราคา ${'ก'.repeat(5000)}`)).toBe('pricing');
  });
});

describe('secret detection', () => {
  const hexSecret = '0123456789abcdef0123456789abcdef';
  const longToken = `${'Ab3+/x9Z'.repeat(20)}=`;

  it('catches a channel secret, an access token and a labelled value', () => {
    expect(looksLikeSecret(`secret ของร้านคือ ${hexSecret}`)).toBe(true);
    expect(looksLikeSecret(longToken)).toBe(true);
    expect(looksLikeSecret('access token: abcDEF1234567890abcdXYZ')).toBe(true);
    expect(looksLikeSecret('Channel secret = abcdefghij0123456789')).toBe(true);
  });

  it('wins over every other intent', () => {
    expect(intentOf(`ขอคุยกับคน ${hexSecret}`)).toBe('secret_warning');
    expect(intentOf(`ราคา ${longToken}`)).toBe('secret_warning');
  });

  it('leaves ordinary words and links alone', () => {
    expect(looksLikeSecret('token')).toBe(false);
    expect(looksLikeSecret('channel secret อยู่ตรงไหน')).toBe(false);
    expect(looksLikeSecret('https://queuebooking.com/portal/line-settings')).toBe(false);
    expect(looksLikeSecret('OWNER-K7M2Q9XA')).toBe(false);
    expect(looksLikeSecret('โทร 0812345678')).toBe(false);
  });

  it('never returns the text of a credential message for the log', () => {
    expect(loggableText(`นี่ค่ะ ${hexSecret}`, 'secret_warning')).toBeNull();
    // Even when a caller passes the wrong intent.
    expect(loggableText(longToken, 'unknown')).toBeNull();
    expect(loggableText('ราคาเท่าไหร่', 'pricing')).toBe('ราคาเท่าไหร่');
    expect(loggableText('ก'.repeat(900), 'unknown')).toHaveLength(500);
    expect(loggableText(null, 'unknown')).toBeNull();
  });
});

describe('parsePlatformPostback', () => {
  const linkId = '3f1c8a52-6c0e-4d0b-9a0e-1b2c3d4e5f60';

  it('round-trips every button', () => {
    expect(parsePlatformPostback(postback.pricing())).toMatchObject({ intent: 'pricing', source: 'quick_reply' });
    expect(parsePlatformPostback(postback.pricing(true))).toMatchObject({ intent: 'pricing', source: 'rich_menu' });
    expect(parsePlatformPostback(postback.plan('business'))).toMatchObject({ intent: 'pricing_plan_detail', planCode: 'business' });
    expect(parsePlatformPostback(postback.trial(true))).toMatchObject({ intent: 'trial', source: 'rich_menu' });
    expect(parsePlatformPostback(postback.demoPicker())).toEqual({ intent: 'trial_demo', source: 'quick_reply' });
    expect(parsePlatformPostback(postback.demo('spa'))).toMatchObject({ intent: 'trial_demo', businessType: 'spa' });
    expect(parsePlatformPostback(postback.demo('other'))).toMatchObject({ intent: 'trial_demo', demoOther: true });
    expect(parsePlatformPostback(postback.lineSetup(true))).toMatchObject({ intent: 'line_setup', source: 'rich_menu' });
    expect(parsePlatformPostback(postback.lineStep(4))).toMatchObject({ intent: 'line_setup_step', step: 4 });
    expect(parsePlatformPostback(postback.lineCheck())).toMatchObject({ intent: 'line_setup_check', linkId: undefined });
    expect(parsePlatformPostback(postback.lineCheck(linkId))).toMatchObject({ intent: 'line_setup_check', linkId });
    expect(parsePlatformPostback(postback.human(true))).toMatchObject({ intent: 'human', source: 'rich_menu' });
    expect(parsePlatformPostback(postback.bot())).toMatchObject({ intent: 'human_cancel' });
    expect(parsePlatformPostback(postback.menu())).toMatchObject({ intent: 'menu' });
  });

  it.each([
    [''],
    [null],
    ['a=drop_table'],
    ['a=plan&code=platinum'],
    ['a=demo&type=casino'],
    ['a=line_step&n=7'],
    ['a=line_step&n=abc'],
    ['a=line_check&link=not-a-uuid'],
    ['a=line_check&link=../../shops'],
    [`a=pricing&x=${'y'.repeat(300)}`],
  ])('falls back to the menu for %s', (data) => {
    expect(parsePlatformPostback(data).intent).toBe('menu');
  });

  it('ignores a shop id smuggled into the data', () => {
    const parsed = parsePlatformPostback('a=line_check&shop_id=3f1c8a52-6c0e-4d0b-9a0e-1b2c3d4e5f60');
    expect(parsed).toEqual({ intent: 'line_setup_check', linkId: undefined, source: 'quick_reply' });
  });
});

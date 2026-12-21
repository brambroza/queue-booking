import { describe, expect, it } from 'vitest';
import { INITIAL_USER_STATE, bangkokClock, decideFollow, decideReply, effectiveMode, isSupportHours, type PlatformUserState } from './conversation';
import { parsePlatformIntent, parsePlatformPostback, postback } from './intents';

/** Bangkok wall time → instant. 2026-12-21 is a Monday. */
const bkk = (iso: string) => new Date(`${iso}+07:00`);
const typed = (text: string) => parsePlatformIntent(text);
const human = (now: Date): PlatformUserState =>
  decideReply({ state: INITIAL_USER_STATE, parsed: typed('คุยกับคน'), now }).next;

describe('support hours (Asia/Bangkok)', () => {
  it.each([
    ['2026-12-25T17:59:00', true], // Friday
    ['2026-12-25T18:00:00', false],
    ['2026-12-26T10:00:00', false], // Saturday
    ['2026-12-27T10:00:00', false], // Sunday
    ['2026-12-21T08:59:00', false], // Monday
    ['2026-12-21T09:00:00', true],
  ])('%s → %s', (time, open) => {
    expect(isSupportHours(bkk(time))).toBe(open);
  });

  it('does not depend on the server time zone', () => {
    // 02:30 UTC Monday = 09:30 Bangkok Monday
    expect(isSupportHours(new Date('2026-12-21T02:30:00Z'))).toBe(true);
    // 18:30 UTC Sunday = 01:30 Bangkok Monday
    expect(bangkokClock(new Date('2026-12-20T18:30:00Z'))).toEqual({ weekday: 1, minutes: 90 });
  });
});

describe('decideReply', () => {
  const now = bkk('2026-12-21T10:00:00');

  it('answers the main topics and resets the unknown streak', () => {
    const state = { ...INITIAL_USER_STATE, unknownStreak: 1 };
    const d = decideReply({ state, parsed: typed('ราคา'), now });
    expect(d).toMatchObject({ answer: 'pricing', matched: true, notifyTeam: false });
    expect(d.next.unknownStreak).toBe(0);
    expect(decideReply({ state, parsed: typed('ทดลองใช้'), now }).answer).toBe('trial');
    expect(decideReply({ state, parsed: typed('เชื่อมไลน์'), now }).answer).toBe('line_setup');
    expect(decideReply({ state, parsed: parsePlatformPostback(postback.lineCheck()), now }).answer).toBe('line_check');
    expect(decideReply({ state, parsed: parsePlatformPostback(postback.lineStep(2)), now }).answer).toBe('line_step');
    expect(decideReply({ state, parsed: parsePlatformPostback(postback.plan('starter')), now }).answer).toBe('plan_detail');
  });

  it('shows the demo picker, then the link', () => {
    expect(decideReply({ state: INITIAL_USER_STATE, parsed: parsePlatformPostback(postback.demoPicker()), now }).answer).toBe('demo_picker');
    expect(decideReply({ state: INITIAL_USER_STATE, parsed: parsePlatformPostback(postback.demo('pet')), now }).answer).toBe('demo_link');
    expect(decideReply({ state: INITIAL_USER_STATE, parsed: parsePlatformPostback(postback.demo('other')), now }).answer).toBe('demo_link');
  });

  it('offers a person after two misses in a row', () => {
    const first = decideReply({ state: INITIAL_USER_STATE, parsed: typed('อะไรนะ'), now });
    expect(first).toMatchObject({ answer: 'unknown', matched: false, loggedIntent: 'unknown' });
    const second = decideReply({ state: first.next, parsed: typed('งง'), now });
    expect(second.answer).toBe('unknown_offer_human');
    const reset = decideReply({ state: second.next, parsed: typed('ราคา'), now });
    expect(reset.next.unknownStreak).toBe(0);
  });

  it('does not count a sticker toward the streak', () => {
    const d = decideReply({ state: INITIAL_USER_STATE, parsed: typed(''), now, nonText: true });
    expect(d.answer).toBe('unknown');
    expect(d.next.unknownStreak).toBe(0);
  });

  it('hands over to the team in hours', () => {
    const d = decideReply({ state: INITIAL_USER_STATE, parsed: typed('คุยกับคน'), now });
    expect(d).toMatchObject({ answer: 'human_in_hours', notifyTeam: true, notifyOutage: false });
    expect(d.next.mode).toBe('human');
    expect(d.next.humanUntil).toBe(new Date(now.getTime() + 24 * 3_600_000).toISOString());
  });

  it('says so outside hours', () => {
    const d = decideReply({ state: INITIAL_USER_STATE, parsed: typed('คุยกับคน'), now: bkk('2026-12-26T11:00:00') });
    expect(d.answer).toBe('human_off_hours');
    expect(d.notifyTeam).toBe(true);
  });

  it('stays silent in human mode, whatever is typed', () => {
    const state = human(now);
    const later = new Date(now.getTime() + 5 * 60_000);
    for (const text of ['ราคา', 'สวัสดี', 'ยังอยู่ไหม', 'คุยกับคน']) {
      const d = decideReply({ state, parsed: typed(text), now: later });
      expect(d.answer).toBeNull();
      expect(d.notifyTeam).toBe(false);
      expect(d.next.mode).toBe('human');
    }
  });

  it('returns to the bot on request', () => {
    const state = human(now);
    for (const parsed of [typed('กลับไปคุยกับบอท'), typed('เมนู'), parsePlatformPostback(postback.bot())]) {
      const d = decideReply({ state, parsed, now });
      expect(d.answer).toBe('menu');
      expect(d.next).toMatchObject({ mode: 'bot', humanUntil: null });
    }
  });

  it('returns to the bot when human mode has run out', () => {
    const state = human(now);
    const nextDay = new Date(now.getTime() + 24 * 3_600_000 + 1000);
    expect(effectiveMode(state, new Date(now.getTime() + 23 * 3_600_000))).toBe('human');
    expect(effectiveMode(state, nextDay)).toBe('bot');
    const d = decideReply({ state, parsed: typed('ราคา'), now: nextDay });
    expect(d.answer).toBe('pricing');
    expect(d.next.mode).toBe('bot');
  });

  it('sends one hand-off email per 30 minutes', () => {
    const first = decideReply({ state: INITIAL_USER_STATE, parsed: typed('คุยกับคน'), now });
    const back = decideReply({ state: first.next, parsed: typed('เมนู'), now }).next;
    const soon = decideReply({ state: back, parsed: typed('คุยกับคน'), now: new Date(now.getTime() + 29 * 60_000) });
    expect(soon.answer).toBe('human_in_hours');
    expect(soon.notifyTeam).toBe(false);
    const late = decideReply({ state: back, parsed: typed('คุยกับคน'), now: new Date(now.getTime() + 30 * 60_000) });
    expect(late.notifyTeam).toBe(true);
  });

  it('raises an outage only outside hours, once an hour', () => {
    const night = bkk('2026-12-21T22:00:00');
    const first = decideReply({ state: INITIAL_USER_STATE, parsed: typed('ระบบล่ม'), now: night });
    expect(first).toMatchObject({ answer: 'outage_received', notifyTeam: true, notifyOutage: true });
    expect(first.next.mode).toBe('human');

    const again = decideReply({ state: first.next, parsed: typed('ระบบล่มจริง ๆ'), now: new Date(night.getTime() + 10 * 60_000) });
    expect(again).toMatchObject({ answer: null, notifyOutage: false });
    const hourLater = decideReply({ state: first.next, parsed: typed('ระบบล่ม'), now: new Date(night.getTime() + 61 * 60_000) });
    expect(hourLater).toMatchObject({ answer: 'outage_received', notifyOutage: true });

    const day = decideReply({ state: INITIAL_USER_STATE, parsed: typed('ระบบล่ม'), now });
    expect(day).toMatchObject({ answer: 'human_in_hours', notifyOutage: false });
  });

  it('warns about a credential in every mode without changing the mode', () => {
    const secret = typed('0123456789abcdef0123456789abcdef');
    expect(decideReply({ state: INITIAL_USER_STATE, parsed: secret, now })).toMatchObject({ answer: 'secret_warning', notifyTeam: false });
    const inHuman = decideReply({ state: human(now), parsed: secret, now });
    expect(inHuman.answer).toBe('secret_warning');
    expect(inHuman.next.mode).toBe('human');
  });
});

describe('decideFollow', () => {
  it('greets and puts a returning friend back with the bot', () => {
    const d = decideFollow({ ...INITIAL_USER_STATE, mode: 'human', humanUntil: '2099-01-01T00:00:00Z', unknownStreak: 3 });
    expect(d.answer).toBe('greeting');
    expect(d.next).toMatchObject({ mode: 'bot', humanUntil: null, unknownStreak: 0 });
  });
});

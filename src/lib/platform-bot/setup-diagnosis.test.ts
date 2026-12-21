import { describe, expect, it } from 'vitest';
import { buildSetupStatus } from '@/lib/onboarding/status';
import { botLinks } from './answers';
import { diagnoseSetup, type DiagnosisInput, type LineChecks } from './setup-diagnosis';

const links = botLinks('https://queuebooking.example');
const lineOk: LineChecks = { hasToken: true, hasSecret: true, hasLiff: true, tokenValid: true, webhookMatches: true, webhookActive: true };
const fullSetup = buildSetupStatus({ branches: 1, services: 1, workingHours: 1, lineConnected: true, bookings: 1 });

const input = (over: Partial<DiagnosisInput> = {}, line: Partial<LineChecks> = {}): DiagnosisInput => ({
  shopName: 'ร้านทดสอบ',
  setup: fullSetup,
  line: { ...lineOk, ...line },
  richMenuPublished: true,
  links,
  bookingUrl: 'https://liff.line.me/123-abc?shop_key=SHOP-1&tab=booking',
  ...over,
});

describe('diagnoseSetup', () => {
  it('reports a finished shop', () => {
    const d = diagnoseSetup(input());
    expect(d).toMatchObject({ completed: 5, total: 5, ready: true, firstIssue: null, lineUnreachable: false, suggestRichMenu: false });
    expect(d.items.every((i) => i.state === 'ok')).toBe(true);
  });

  it('suggests a rich menu without calling it an error', () => {
    const d = diagnoseSetup(input({ richMenuPublished: false }));
    expect(d.ready).toBe(true);
    expect(d.suggestRichMenu).toBe(true);
  });

  it('starts with the earliest missing step', () => {
    const setup = buildSetupStatus({ branches: 0, services: 0, workingHours: 0, lineConnected: false, bookings: 0 });
    const d = diagnoseSetup(input({ setup }, { hasToken: false, hasSecret: false, hasLiff: false, tokenValid: null, webhookMatches: null, webhookActive: null }));
    expect(d.completed).toBe(0);
    expect(d.firstIssue).toMatchObject({ key: 'branch', linkUrl: links.branches });
  });

  it('asks for the token before anything LINE-side', () => {
    const setup = buildSetupStatus({ branches: 1, services: 1, workingHours: 1, lineConnected: false, bookings: 0 });
    const d = diagnoseSetup(input({ setup }, { hasToken: false, tokenValid: null, webhookMatches: null, webhookActive: null }));
    expect(d.firstIssue?.key).toBe('token');
    expect(d.firstIssue?.linkUrl).toBe(links.lineSettings);
    // No token = the LINE checks are simply not done, not "LINE unreachable".
    expect(d.lineUnreachable).toBe(false);
    expect(d.items.find((i) => i.key === 'webhook_active')?.state).toBe('todo');
  });

  it('reports a missing secret', () => {
    expect(diagnoseSetup(input({}, { hasSecret: false })).firstIssue?.key).toBe('secret');
  });

  it('reports a token LINE rejects, and does not judge the webhook yet', () => {
    const d = diagnoseSetup(input({}, { tokenValid: false, webhookMatches: null, webhookActive: null }));
    expect(d.firstIssue?.key).toBe('token_valid');
    expect(d.lineUnreachable).toBe(false);
  });

  it('reports a webhook pointing elsewhere before the switch', () => {
    const d = diagnoseSetup(input({}, { webhookMatches: false, webhookActive: false }));
    expect(d.firstIssue?.key).toBe('webhook_url');
  });

  it('reports "Use webhook" off and sends the owner to LINE Developers', () => {
    const d = diagnoseSetup(input({}, { webhookActive: false }));
    expect(d.firstIssue).toMatchObject({ key: 'webhook_active', linkUrl: 'https://developers.line.biz/console/' });
    expect(d.ready).toBe(false);
  });

  it('reports a missing LIFF', () => {
    expect(diagnoseSetup(input({}, { hasLiff: false })).firstIssue?.key).toBe('liff');
  });

  it('reports no first booking, with the shop LIFF link', () => {
    const setup = buildSetupStatus({ branches: 1, services: 1, workingHours: 1, lineConnected: true, bookings: 0 });
    const d = diagnoseSetup(input({ setup }));
    expect(d.completed).toBe(4);
    expect(d.firstIssue).toMatchObject({ key: 'first_booking', linkUrl: 'https://liff.line.me/123-abc?shop_key=SHOP-1&tab=booking' });
    expect(diagnoseSetup(input({ setup, bookingUrl: null })).firstIssue?.linkUrl).toBe(links.bookings);
  });

  it('gives a partial result when LINE cannot be reached', () => {
    const d = diagnoseSetup(input({}, { tokenValid: null, webhookMatches: null, webhookActive: null }));
    expect(d.lineUnreachable).toBe(true);
    expect(d.ready).toBe(false);
    // Nothing known to be wrong, so no step is blamed.
    expect(d.firstIssue).toBeNull();
    expect(d.items.filter((i) => i.state === 'unknown').map((i) => i.key)).toEqual(['token_valid', 'webhook_url', 'webhook_active']);
  });

  it('never puts a credential-shaped value in its output', () => {
    const out = JSON.stringify(diagnoseSetup(input({}, { webhookActive: false })));
    expect(out).not.toMatch(/[0-9a-f]{32}/i);
    expect(out).not.toMatch(/[A-Za-z0-9+/=]{100,}/);
    expect(Object.keys(diagnoseSetup(input()))).not.toContain('token');
  });
});

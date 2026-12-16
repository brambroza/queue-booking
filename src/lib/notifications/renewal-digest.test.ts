import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildRenewalDigest, renewalDateLabel, resolveRenewalRecipients, type RenewalRow } from './renewal-digest';

const row: RenewalRow = {
  shopName: 'ร้าน <A>',
  shopKey: 'SHOP-1',
  planCode: 'professional',
  daysLeft: 7,
  expiresAt: '2027-01-14T16:59:59+00:00',
  ownerName: 'สมชาย',
  ownerEmail: 'owner@example.com',
  phone: '0812345678',
};

describe('resolveRenewalRecipients', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('adds the renewal addresses to the sales one, each once', () => {
    vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@example.com');
    vi.stubEnv('SUBSCRIPTION_NOTIFY_EMAIL', 'a@example.com, Sales@example.com');
    expect(resolveRenewalRecipients()).toEqual(['a@example.com', 'sales@example.com']);
  });

  it('keeps the sales recipient when the new variable is not set', () => {
    vi.stubEnv('SALES_NOTIFY_EMAIL', 'sales@example.com');
    vi.stubEnv('SUBSCRIPTION_NOTIFY_EMAIL', '');
    expect(resolveRenewalRecipients()).toEqual(['sales@example.com']);
  });
});

describe('buildRenewalDigest', () => {
  it('shows the Bangkok expiry day', () => {
    expect(renewalDateLabel('2027-01-14T16:59:59+00:00')).toBe('14 ม.ค. 2570');
    expect(renewalDateLabel('2027-01-14T18:00:00+00:00')).toBe('15 ม.ค. 2570');
  });

  it('names the shop, date and contact, and escapes shop text', () => {
    const { subject, html } = buildRenewalDigest([row], 'https://x.com/');
    expect(subject).toContain('ในอีก 7 วัน (14 ม.ค. 2570)');
    expect(html).toContain('ร้าน &lt;A&gt; (SHOP-1)');
    expect(html).toContain('สมชาย · 0812345678 · owner@example.com');
    expect(html).toContain('https://x.com/portal/shop-subscriptions');
  });

  it('puts the most urgent shop first and tolerates missing contacts', () => {
    const { subject, html } = buildRenewalDigest([row, { ...row, shopName: 'B', daysLeft: 1, ownerName: null, ownerEmail: null, phone: null }]);
    expect(subject).toContain('2 ร้าน');
    expect(html.indexOf('>B (')).toBeLessThan(html.indexOf('&lt;A&gt;'));
    expect(html).toContain('ติดต่อ: ไม่มีข้อมูล');
    expect(html).not.toContain('<a href');
  });
});

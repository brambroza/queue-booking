/**
 * Internal email listing shops whose paid plan is about to expire.
 * Pure apart from reading env in `resolveRenewalRecipients`.
 */
import { buildDetailTable, resolveSalesRecipient } from '@/lib/notifications/sales-email';
import { quotaPeriodLabel } from '@/lib/subscription/billing-cycle';

export type RenewalRow = {
  shopName: string;
  shopKey: string | null;
  planCode: string | null;
  daysLeft: number;
  /** `shop_subscriptions.expires_at`, the last paid day. */
  expiresAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  phone: string | null;
};

/**
 * Who gets the renewal email: `SUBSCRIPTION_NOTIFY_EMAIL` (comma-separated) on
 * top of the sales recipient, each address once.
 */
export function resolveRenewalRecipients(): string[] {
  const all = `${process.env.SUBSCRIPTION_NOTIFY_EMAIL ?? ''},${resolveSalesRecipient()}`
    .split(',')
    .map((address) => address.trim().toLowerCase())
    .filter(Boolean);
  return [...new Set(all)];
}

/** "14 ม.ค. 2570", on the Bangkok calendar. */
export function renewalDateLabel(expiresAt: string): string {
  const day = new Date(new Date(expiresAt).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  return `${Number(day.slice(8, 10))} ${quotaPeriodLabel(day.slice(0, 7))}`;
}

/**
 * Subject + HTML of the digest, the most urgent shop first.
 *
 * @param rows - At least one shop.
 * @param appUrl - Base URL; the admin link is left out when it is not https.
 */
export function buildRenewalDigest(rows: RenewalRow[], appUrl?: string | null): { subject: string; html: string } {
  const sorted = [...rows].sort((a, b) => a.daysLeft - b.daysLeft);
  const table = buildDetailTable(
    'แพ็กเกจร้านที่ใกล้หมดอายุ',
    sorted.map((row) => [
      `${row.shopName}${row.shopKey ? ` (${row.shopKey})` : ''}`,
      [
        `แพ็กเกจ ${row.planCode ?? '-'} · เหลือ ${row.daysLeft} วัน · หมดอายุ ${renewalDateLabel(row.expiresAt)}`,
        `ติดต่อ: ${[row.ownerName, row.phone, row.ownerEmail].filter(Boolean).join(' · ') || 'ไม่มีข้อมูล'}`,
      ].join('\n'),
    ]),
  );
  const link = appUrl && /^https:\/\//.test(appUrl)
    ? `<p style="font-family:Arial,sans-serif"><a href="${appUrl.replace(/\/+$/, '')}/portal/shop-subscriptions">เปิดหน้าแพ็กเกจร้าน</a></p>`
    : '';
  const first = sorted[0];
  const subject = sorted.length === 1
    ? `[QueueBooking] ${first.shopName} แพ็กเกจจะหมดอายุในอีก ${first.daysLeft} วัน (${renewalDateLabel(first.expiresAt)})`
    : `[QueueBooking] แพ็กเกจใกล้หมดอายุ ${sorted.length} ร้าน`;
  return { subject, html: table + link };
}

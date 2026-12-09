/**
 * Captures the portal parts of docs/guides/cancel-policy-guide.html from the
 * dev-only preview page /dev-preview/cancel-policy (real components, no login).
 * Every /api call is answered here from sample data; nothing reaches the server.
 *
 * Usage: node docs/guides/capture-cancel-policy-portal.mjs [baseUrl]
 */
import { chromium } from 'playwright';

const BASE = (process.argv[2] ?? 'http://localhost:3000').replace(/\/+$/, '');
const OUT = 'docs/guides/images/cancel-policy-guide';

/** Sample answers per API path (fictional customer and queues). */
const API = {
  '/api/shop-display-settings': { data: { cancel_policy_ready: true, cancel_policy_enabled: true, cancel_cutoff_hours: 4 } },
  '/api/bookings/cancel-preview': { data: { choice: true, kind: 'credit', credit_amount: 180, minutes: 0 } },
  '/api/customer-credits': {
    data: {
      ready: true,
      balance: 180,
      ledger: [
        { id: '3', kind: 'grant', amount: 180, balance_after: 180, note: null, queue: 'A012', created_at: '2026-12-10T03:05:00Z' },
        { id: '2', kind: 'redeem', amount: -100, balance_after: 0, note: null, queue: 'A004', created_at: '2026-12-02T10:40:00Z' },
        { id: '1', kind: 'adjust', amount: 100, balance_after: 100, note: 'ชดเชยสนามไม่พร้อม', queue: null, created_at: '2026-11-28T09:15:00Z' },
      ],
    },
  },
};

/** view → element to capture. */
const SHOTS = [
  { view: 'card', file: 'cp-portal-card.png', selector: '#preview-card', wait: 'ตัวอย่าง: คิว' },
  { view: 'cancel', file: 'cp-portal-cancel.png', selector: '.MuiDialog-paper', wait: 'ยกเลิกและคืน' },
  { view: 'credit', file: 'cp-portal-credit.png', selector: '.MuiDialog-paper', wait: 'เครดิตคงเหลือ' },
];

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 2, colorScheme: 'light', locale: 'th-TH', timezoneId: 'Asia/Bangkok' });
await context.addInitScript(() => {
  try {
    localStorage.setItem('qb-color-mode', 'light');
    localStorage.setItem('qb-cookie-consent', JSON.stringify({ necessary: true, analytics: false, marketing: false, version: 1, updatedAt: new Date().toISOString() }));
  } catch { /* storage unavailable */ }
  const hide = () => { const s = document.createElement('style'); s.textContent = 'nextjs-portal{display:none!important}'; document.head?.appendChild(s); };
  if (document.head) hide(); else document.addEventListener('DOMContentLoaded', hide);
});
await context.route(`${BASE}/api/**`, async (route) => {
  const body = API[new URL(route.request().url()).pathname];
  if (route.request().method() === 'GET' && body) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  return route.abort();
});
for (const shot of SHOTS) {
  const page = await context.newPage();
  await page.goto(`${BASE}/dev-preview/cancel-policy?view=${shot.view}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText(shot.wait).first().waitFor({ timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
  await page.locator(shot.selector).first().screenshot({ path: `${OUT}/${shot.file}` });
  console.log(`ok ${shot.file}`);
  await page.close();
}
await browser.close();

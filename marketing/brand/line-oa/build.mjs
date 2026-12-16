// Renders the LINE OA profile images from logo.html. Run: node marketing/brand/line-oa/build.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.dirname(fileURLToPath(import.meta.url));
const variants = [
  ['full', 'queuebooking-line-oa-logo.png'],
  ['mark-only', 'queuebooking-line-oa-mark.png'],
  ['mark-only green', 'queuebooking-line-oa-mark-green.png'],
];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 640, height: 640 }, deviceScaleFactor: 2 });
for (const [variant, file] of variants) {
  await page.goto(`file://${path.join(dir, 'logo.html')}?v=${encodeURIComponent(variant)}`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(dir, file) });
}
// Preview: the three images inside LINE's round crop.
await page.setViewportSize({ width: 1000, height: 380 });
await page.setContent(`<body style="margin:0;background:#8fa3b8;display:flex;gap:40px;justify-content:center;align-items:center;height:380px">${variants
  .map(([, f]) => `<img src="file://${path.join(dir, f)}" style="width:260px;height:260px;border-radius:50%">`)
  .join('')}</body>`);
await page.screenshot({ path: path.join(dir, 'preview-round.png') });
await browser.close();

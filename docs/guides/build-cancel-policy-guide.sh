#!/usr/bin/env bash
# Renders the "cancellation policy + customer credit" guide picture (shop side
# 3 steps, customer side 5 steps) from docs/guides/cancel-policy-guide.html.
#
# The screens in it are the real UI with sample data. Refresh them first (dev
# server running; nothing is written to any shop):
#   SCREENSHOT_BASE_URL=http://localhost:3000 npm run screenshots -- \
#     cp-liff-summary cp-liff-queue cp-liff-credit cp-liff-use-credit cp-liff-success
#   node docs/guides/capture-cancel-policy-portal.mjs http://localhost:3000
# The portal parts come from the dev-only page /dev-preview/cancel-policy, so
# no portal login is needed. Step text lives in the HTML.
#
# Output: docs/guides/images/cancel-policy-guide/cancel-policy-guide.png
# (1080px-wide poster captured at 2x = 2160px wide).
#
# Usage: docs/guides/build-cancel-policy-guide.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

OUT=docs/guides/images/cancel-policy-guide/cancel-policy-guide.png
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1400 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/cancel-policy-guide.html', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const box = await page.locator('#poster').boundingBox();
await page.locator('#poster').screenshot({ path: '$OUT' });
console.log('poster ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' css px');
await browser.close();
"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"

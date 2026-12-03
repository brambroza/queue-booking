#!/usr/bin/env bash
# Renders the LINE OA setup infographic (6-step picture for shop owners,
# new flow with auto webhook + auto LIFF) from docs/guides/line-setup-infographic.html.
#
# Output is a 1080px-wide poster captured at 2x (2160px wide PNG).
# Step text mirrors /portal/line-settings labels (liff-auto-card.tsx, page.tsx) —
# update the HTML when they change, then rerun this script.
#
# Usage: docs/guides/build-line-setup-infographic.sh [out_file]
#   default out_file: public/docs/line-setup-infographic.png
set -euo pipefail
cd "$(dirname "$0")/../.."

OUT="${1:-public/docs/line-setup-infographic.png}"
mkdir -p "$(dirname "$OUT")"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1400 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/line-setup-infographic.html', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const box = await page.locator('#poster').boundingBox();
await page.locator('#poster').screenshot({ path: '$OUT' });
console.log('poster ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' css px');
await browser.close();
"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"

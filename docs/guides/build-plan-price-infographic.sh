#!/usr/bin/env bash
# Renders the plan price infographic (the picture sales sends in LINE when a
# prospect asks the price) from docs/guides/plan-price-infographic.html.
#
# Output is a 1080px-wide poster captured at 2x (2160px wide PNG).
# Prices and limits are copied by hand from src/components/public/content.ts —
# update the HTML when they change, then rerun this script.
#
# Usage: docs/guides/build-plan-price-infographic.sh [out_file]
#   default out_file: public/docs/plan-price-infographic.png
set -euo pipefail
cd "$(dirname "$0")/../.."

OUT="${1:-public/docs/plan-price-infographic.png}"
mkdir -p "$(dirname "$OUT")"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1400 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/plan-price-infographic.html', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const box = await page.locator('#poster').boundingBox();
await page.locator('#poster').screenshot({ path: '$OUT' });
console.log('poster ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' css px');
await browser.close();
"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"

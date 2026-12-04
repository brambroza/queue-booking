#!/usr/bin/env bash
# Renders a shop's "book a table and order food in LINE" picture (8 steps, for
# the shop to send its customers) from docs/guides/shop-order-guide.html.
#
# The screens in it are the shop's real LIFF pages. Refresh them first (dev
# server running, nothing is written to the shop):
#   SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- \
#     sog-liff-service sog-liff-time sog-liff-success sog-liff-queue \
#     sog-liff-preorder-menu sog-liff-checkin sog-liff-onsite-menu sog-liff-bill
# Shop name, logo (images/shop-order-guide/shop-logo.png) and the step text live
# in the HTML; the two dishes of the story live in shots-shop-order-guide.mts.
#
# Output is a 1080px-wide poster captured at 2x (2160px wide PNG).
#
# Usage: docs/guides/build-shop-order-guide.sh [out_file]
#   default out_file: docs/guides/images/shop-order-guide/chopper-cafe-order-guide.png
#   (not under public/: the picture belongs to one shop)
set -euo pipefail
cd "$(dirname "$0")/../.."

OUT="${1:-docs/guides/images/shop-order-guide/chopper-cafe-order-guide.png}"
mkdir -p "$(dirname "$OUT")"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1400 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/shop-order-guide.html', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const box = await page.locator('#poster').boundingBox();
await page.locator('#poster').screenshot({ path: '$OUT' });
console.log('poster ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' css px');
await browser.close();
"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"

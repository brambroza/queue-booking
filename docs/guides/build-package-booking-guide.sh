#!/usr/bin/env bash
# Renders a shop's "book a court with your hour package" picture (6 steps, for
# the shop to send its customers) from docs/guides/package-booking-guide.html.
#
# The screens in it are the shop's real LIFF pages. Refresh them first (dev
# server running, nothing is written to the shop):
#   SCREENSHOT_SHOP_KEY=SHOP-XXXXXX npm run screenshots -- \
#     pkg-liff-before pkg-liff-court pkg-liff-time pkg-liff-pay pkg-liff-success pkg-liff-after
# Shop name and step text live in the HTML; the court, the two rounds and the
# package of the story live in scripts/screenshots/shots-package-guide.mts.
#
# Output is a 1080px-wide poster captured at 2x (2160px wide PNG).
#
# Usage: docs/guides/build-package-booking-guide.sh [admin]
#   (no argument) customer poster -> docs/guides/images/package-booking-guide/vspin-package-booking-guide.png
#   admin         the admin's "take hours off by hand" poster (package-admin-deduct.html,
#                 drawn panels, no screenshots) -> .../vspin-package-admin-deduct.png
#   (not under public/: the pictures belong to one shop)
set -euo pipefail
cd "$(dirname "$0")/../.."

DIR=docs/guides/images/package-booking-guide
if [ "${1:-}" = "admin" ]; then SRC=package-admin-deduct.html; OUT="$DIR/vspin-package-admin-deduct.png"
else SRC=package-booking-guide.html; OUT="$DIR/vspin-package-booking-guide.png"; fi
mkdir -p "$(dirname "$OUT")"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1080, height: 1400 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/$SRC', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const box = await page.locator('#poster').boundingBox();
await page.locator('#poster').screenshot({ path: '$OUT' });
console.log('poster ' + Math.round(box.width) + 'x' + Math.round(box.height) + ' css px');
await browser.close();
"
echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"

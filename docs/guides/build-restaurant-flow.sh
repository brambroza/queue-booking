#!/usr/bin/env bash
# Rebuilds public/docs/restaurant-booking-flow.pdf from docs/guides/restaurant-booking-flow.html.
#
# The pictures come from two runs (both need the dev server, see scripts/screenshots/README.md):
#   npm run screenshots -- rf-liff-service rf-liff-table rf-liff-date rf-liff-time rf-liff-success \
#     rf-liff-my-queue rf-liff-checked-in rf-liff-called rf-liff-order rf-signage-tv
#   node docs/guides/restaurant-flow-line.mjs
# They show a fixed story day (Friday 4 Dec 2026), so a re-capture changes only the UI, not the dates.
#
# Prints with Playwright's Chromium (already installed for the screenshots), so a
# Chrome window left open on this Mac does not block the headless run.
set -euo pipefail
cd "$(dirname "$0")/../.."

OUT="public/docs/restaurant-booking-flow.pdf"
mkdir -p "$(dirname "$OUT")"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto('file://$PWD/docs/guides/restaurant-booking-flow.html', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.pdf({ path: '$OUT', format: 'A4', printBackground: true, preferCSSPageSize: true });
await browser.close();
"

echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"
if command -v pdfinfo >/dev/null; then pdfinfo "$OUT" | grep -E '^Pages'; fi
missing=$(grep -o 'images/product/restaurant-flow/[a-z0-9._-]*' docs/guides/restaurant-booking-flow.html | sort -u | while read -r f; do [ -f "public/$f" ] || echo "  $f"; done)
if [ -n "$missing" ]; then printf 'Pictures missing:\n%s\n' "$missing"; fi

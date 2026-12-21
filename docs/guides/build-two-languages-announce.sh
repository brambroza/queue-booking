#!/usr/bin/env bash
# Renders the LINE announcement image of the two-language feature from
# docs/guides/two-languages-announce.html to PNG at 2x (2160px wide).
# Usage: docs/guides/build-two-languages-announce.sh [out_dir]   (default docs/guides/images/announce)
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:-docs/guides/images/announce}"
mkdir -p "$OUT"
node --input-type=module -e "
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1180, height: 1200 }, deviceScaleFactor: 2 });
await page.goto('file://$PWD/docs/guides/two-languages-announce.html', { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.locator('#info').screenshot({ path: '$OUT/two-languages-info.png' });
await browser.close();
"
ls -la "$OUT/two-languages-info.png"

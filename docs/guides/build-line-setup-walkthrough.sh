#!/usr/bin/env bash
# Rebuilds the Thai + English LINE OA connection walkthrough PDFs:
#   public/docs/line-setup-walkthrough-th.pdf
#   public/docs/line-setup-walkthrough-en.pdf
# Source text lives in docs/guides/line-setup-walkthrough.mjs (one file, both
# languages); it regenerates the two HTML files before printing.
set -euo pipefail
cd "$(dirname "$0")/../.."

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
if [ ! -x "$CHROME" ]; then
  echo "Chrome not found at $CHROME (set CHROME=/path/to/chrome)" >&2
  exit 1
fi

node docs/guides/line-setup-walkthrough.mjs
for lang in th en; do
  OUT="public/docs/line-setup-walkthrough-$lang.pdf"
  "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --virtual-time-budget=8000 \
    --print-to-pdf="$OUT" "file://$PWD/docs/guides/line-setup-walkthrough-$lang.html" >/dev/null 2>&1
  echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"
  if command -v pdfinfo >/dev/null; then pdfinfo "$OUT" | grep -E '^Pages'; fi
done

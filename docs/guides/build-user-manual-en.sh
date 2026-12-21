#!/usr/bin/env bash
# Rebuilds the English user manuals issued by GoAlong Co., Ltd.:
#   public/docs/user-manual-admin-en.pdf
#   public/docs/user-manual-customer-en.pdf
# and the same two manuals as Word files (.docx).
# Source text: docs/guides/user-manual-en.mjs (it regenerates both HTML files).
set -euo pipefail
cd "$(dirname "$0")/../.."

CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
if [ ! -x "$CHROME" ]; then
  echo "Chrome not found at $CHROME (set CHROME=/path/to/chrome)" >&2
  exit 1
fi

node docs/guides/user-manual-en.mjs
for who in admin customer; do
  OUT="public/docs/user-manual-$who-en.pdf"
  "$CHROME" --headless=new --disable-gpu --no-pdf-header-footer --virtual-time-budget=8000 \
    --print-to-pdf="$OUT" "file://$PWD/docs/guides/user-manual-$who-en.html" >/dev/null 2>&1
  echo "wrote $OUT ($(du -h "$OUT" | cut -f1))"
done

# Word versions. The two npm packages live in a temp folder, not in the app.
WORK="${DOCX_WORK_DIR:-$(mktemp -d)}"
if [ ! -d "$WORK/node_modules/docx" ]; then
  npm install --prefix "$WORK" --no-save --silent docx@9 node-html-parser@7
fi
mkdir -p "$WORK/img"
NODE_PATH="$WORK/node_modules" node docs/guides/user-manual-docx.cjs "$WORK/img"
for who in admin customer; do
  zip -qd "public/docs/user-manual-$who-en.docx" '*/' >/dev/null 2>&1 || true # folder entries upset Word's co-editing
done

#!/usr/bin/env bash
# サーバー上で画面とRSSを作り直す。毎朝のタイマーと deploy.sh の両方から呼ばれる。
set -euo pipefail
SITE=/var/www/jobun-diff.yukistude.dev
cd "$SITE/app"
export SITE_URL=https://jobun-diff.yukistude.dev OUT_DIR="$SITE/html"
# 二つ同時に走って出力を壊さないように順番待ちする
exec flock "$SITE/build.lock" node scripts/build.mjs

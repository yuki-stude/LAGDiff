#!/usr/bin/env bash
# 条文diff を https://jobun-diff.yukistude.dev/ に公開する。Git Bash で実行する。
#   ./deploy/deploy.sh setup   初回だけ: サーバー準備用のファイルを送る
#   ./deploy/deploy.sh         更新: ファイルを送り、サーバーで作り直す
#   （接続先は DEPLOY_HOST で変えられる。既定は ubuntu@153.126.181.235）
set -euo pipefail
HOST="${DEPLOY_HOST:-ubuntu@153.126.181.235}"
APP=/var/www/jobun-diff.yukistude.dev/app
cd "$(dirname "$0")/.."
FILES=(index.html watch.txt icons scripts deploy)   # 送るものだけを列挙する

# 新しいフォルダに展開してから入れ替える
send() {
  tar -czf - "${FILES[@]}" | ssh "$HOST" "set -e
    rm -rf $1.new && mkdir -p $1.new && tar -xzf - -C $1.new
    rm -rf $1 && mv $1.new $1"
}

case "${1:-}" in
  setup)
    send '~/jobun-setup'
    echo "送りました。サーバーで次を実行してください:"
    echo "  ssh -t $HOST 'sudo bash ~/jobun-setup/deploy/server-setup.sh'" ;;
  '')
    ssh "$HOST" "test -d $APP" || { echo "!! 先に setup を済ませてください（README）" >&2; exit 1; }
    send "$APP"
    ssh "$HOST" "bash $APP/deploy/build-on-server.sh"
    echo "公開しました: https://jobun-diff.yukistude.dev/" ;;
  *) echo "使い方: $0 [setup]" >&2; exit 1 ;;
esac

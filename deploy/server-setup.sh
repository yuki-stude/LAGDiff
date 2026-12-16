#!/usr/bin/env bash
# サーバーで「初回だけ」実行する準備スクリプト（何度実行しても壊れない）。
#   sudo bash ~/jobun-setup/deploy/server-setup.sh
#
# やること: Node.js を入れる / 公開フォルダを作る / 最初のRSSと画面を作る /
#           nginx に登録 / certbot で https 化 / 毎朝の更新を登録
# ほかのサイトの設定には触れない。
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "sudo bash $0 で実行してください" >&2; exit 1; }

SITE=jobun-diff.yukistude.dev
ROOT=/var/www/$SITE
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DEPLOY_USER="${SUDO_USER:-ubuntu}"

echo "== 1. Node.js"
if ! command -v node >/dev/null; then
  apt-get update -q
  DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends nodejs
fi
node --version

echo "== 2. 公開フォルダと最初のビルド"
mkdir -p "$ROOT/app"
cp -r "$SRC/." "$ROOT/app/"
chown -R "$DEPLOY_USER:$DEPLOY_USER" "$ROOT"
sudo -u "$DEPLOY_USER" bash "$ROOT/app/deploy/build-on-server.sh"

echo "== 3. nginx"
# certbot が https の設定を書き足した後なら上書きしない
if ! grep -qs "managed by Certbot" "/etc/nginx/sites-available/$SITE"; then
  cp "$SRC/deploy/nginx.conf" "/etc/nginx/sites-available/$SITE"
fi
ln -sf "/etc/nginx/sites-available/$SITE" "/etc/nginx/sites-enabled/$SITE"
if ! nginx -t; then
  rm -f "/etc/nginx/sites-enabled/$SITE"
  echo "!! nginx の設定に問題があるので、このサイトの登録を取り消しました" >&2
  exit 1
fi
systemctl reload nginx

echo "== 4. https（certbot）"
certbot --nginx --non-interactive --redirect --cert-name "$SITE" -d "$SITE"

echo "== 5. 毎朝の更新"
sed "s/@USER@/$DEPLOY_USER/" "$SRC/deploy/jobun-diff.service" > /etc/systemd/system/jobun-diff.service
cp "$SRC/deploy/jobun-diff.timer" /etc/systemd/system/jobun-diff.timer
systemctl daemon-reload
systemctl enable --now jobun-diff.timer
systemctl start jobun-diff.service   # タイマーと同じ条件で一度動かして確かめる
systemctl list-timers jobun-diff.timer --no-pager

echo
echo "== 完了: https://$SITE/"

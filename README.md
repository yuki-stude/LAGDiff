# 条文diff

法令の改正前と改正後を、GitHubのような赤と緑の差分で見せるビューアです。改正はRSSで通知します。

https://jobun-diff.yukistude.dev/

データは [e-Gov法令検索](https://laws.e-gov.go.jp/)（デジタル庁）の法令APIから取得し、加工しています。差分は機械的に計算したもので、正式な新旧対照表ではありません。

## 使い方

- 法令名で検索し、二つの時点を選びます。
- 表示中の比較はURLに残るので、そのまま共有できます。
  `?law=法令ID&from=古い版のID&to=新しい版のID`（`from` を省くと `to` の一つ前の版と比べます）

## RSS

| ファイル | 内容 |
|---|---|
| `feed-act.xml` | 法律の公布と施行（直近14日） |
| `feed.xml` | 政令・省令・規則も含むすべての法令の公布と施行（直近14日） |
| `feeds/法令ID.xml` | `watch.txt` に書いた法令ごとの改正（最新20件） |

法令ごとのRSSを増やすには、`watch.txt` に法令IDを書き足します。

## 仕組み

- 差分は、ブラウザが法令APIから条文を取得して計算します。
- RSSは、サーバーのタイマー（`jobun-diff.timer`）が毎朝6:17に `scripts/build.mjs` を動かして作り直します。失敗したときは、前回のファイルがそのまま残ります。

手元で試すには（Node.js 18以上）：

```
node scripts/build.mjs
npx serve dist
```

## 公開

さくらのVPS（Ubuntu 24.04 + nginx、`ubuntu@153.126.181.235`）に置きます。コマンドはGit Bashで、このフォルダから実行します。

| サーバー上の場所 | 中身 |
|---|---|
| `/var/www/jobun-diff.yukistude.dev/html` | 公開するファイル（毎朝作り直す） |
| `/var/www/jobun-diff.yukistude.dev/app` | 画面の元ファイルとスクリプト |

**初回だけ**

```
./deploy/deploy.sh setup
ssh -t ubuntu@153.126.181.235 'sudo bash ~/jobun-setup/deploy/server-setup.sh'
```

**更新するとき**（`index.html` や `watch.txt` を変えたあと）

```
./deploy/deploy.sh
```

**毎朝の更新の状態を見る**（サーバーで）

```
systemctl list-timers jobun-diff.timer
journalctl -u jobun-diff -n 30
```

nginxやタイマーの設定を変えたときは、初回の手順をもう一度実行します。ただし、https化したあとのnginxの設定は上書きしないので、サーバーの `/etc/nginx/sites-available/jobun-diff.yukistude.dev` を直接直します。

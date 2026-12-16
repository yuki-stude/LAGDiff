// 公開用ファイルを作る: 画面(index.html)と、改正を知らせるRSS。
// 実行: node scripts/build.mjs   （Node 18以上、依存パッケージなし）
// 環境変数: SITE_URL = 公開先のURL、OUT_DIR = 出力先（既定は dist）
// 途中で失敗したら出力先には触れないので、公開中のファイルは壊れない。
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.env.OUT_DIR || 'dist';
const files = new Map();   // 出力するファイル。全部そろってから書き出す
const SITE = (process.env.SITE_URL || 'http://localhost:8000').replace(/\/+$/, '') + '/';
const V1 = 'https://laws.e-gov.go.jp/api/1/updatelawlists/';
const V2 = 'https://laws.e-gov.go.jp/api/2/law_revisions/';
const DAYS = 14;      // 何日分の更新をRSSに載せるか
const FRESH = 60;     // 施行・公布からこの日数を過ぎた登録は、過去データの訂正とみなして載せない
const PER_LAW = 20;   // 法令ごとのRSSに載せる件数
const DAY = 864e5;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const unesc = s => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n]));
const isoDate = s => s ? s.replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3') : '';
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY;
const todayJST = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);

async function get(url) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
      const body = await r.text();
      if (r.ok || r.status === 404) return { status: r.status, body };
      throw new Error('HTTP ' + r.status);
    } catch (e) {
      if (n === 4) throw new Error(`${url} を取得できません: ${e.message}`);
      await sleep(n * 5000);
    }
  }
}

/* e: {kind:'enf'|'prom', date, lawId, law, rev, enf, undecided, amend, amendNo} */
function item(e) {
  const isNew = !e.amendNo;
  const when = e.undecided ? '施行日未定' : e.enf + ' 施行';
  const head = e.kind === 'enf' ? (isNew ? '制定・施行' : '施行') : (isNew ? '公布' : '改正公布');
  const desc = [isNew ? '新しく制定された法令です。' : `${e.amend}（${e.amendNo}）による改正。`, when + '。', e.undecided ? `施行期日：${e.undecided}。` : ''].join('');
  return `<item>
<title>${esc(`【${head}】${e.law}（${when}）`)}</title>
<link>${esc(`${SITE}?law=${encodeURIComponent(e.lawId)}&to=${encodeURIComponent(e.rev)}`)}</link>
<guid isPermaLink="false">${esc(e.rev + '#' + e.kind)}</guid>
<pubDate>${new Date(e.date + 'T00:00:00Z').toUTCString().replace('GMT', '+0900')}</pubDate>
<description>${esc(desc)}</description>
</item>`;
}
function feed(file, title, desc, link, events) {
  files.set(file, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>${esc(title)}</title>
<link>${esc(link)}</link>
<atom:link href="${esc(SITE + file)}" rel="self" type="application/rss+xml"/>
<description>${esc(desc + ' 出典：e-Gov法令検索（デジタル庁）のデータを加工して作成。')}</description>
<language>ja</language>
<lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${events.map(item).join('\n')}
</channel></rss>
`);
}

/* ---- 全法令: e-Govの「更新法令一覧」から ---- */
async function recentEvents() {
  const seen = new Map();
  let daysWithData = 0;
  for (let i = DAYS - 1; i >= 0; i--) {
    const day = new Date(Date.parse(todayJST) - i * DAY).toISOString().slice(0, 10);
    const { status, body } = await get(V1 + day.replaceAll('-', ''));
    await sleep(200);
    if (status === 404) {                      // 更新のない日も404で返る
      if (!body.includes('０件')) throw new Error(`更新法令一覧の応答が想定と違います（${day}）: ${body.slice(0, 200)}`);
      continue;
    }
    daysWithData++;
    const entries = body.match(/<LawNameListInfo>[\s\S]*?<\/LawNameListInfo>/g);
    if (!entries) throw new Error(`更新法令一覧を読み取れません（${day}）: ${body.slice(0, 200)}`);
    for (const x of entries) {
      const t = k => unesc(x.match(new RegExp(`<${k}>([^<]*)</${k}>`))?.[1] ?? '').trim();
      const rev = t('LawUrl').split('lawid=')[1], enf = isoDate(t('EnforcementDate'));
      const prom = isoDate(t('AmendPromulgationDate') || t('PromulgationDate'));
      if (!rev) throw new Error(`版のIDを読み取れません（${day}）: ${x.slice(0, 300)}`);
      const kind = enf && enf <= day ? 'enf' : 'prom';
      if (daysBetween(kind === 'enf' ? enf : prom, day) > FRESH) continue;
      const key = rev + '#' + kind;
      if (!seen.has(key)) seen.set(key, {
        kind, date: day, lawId: t('LawId'), law: t('LawName'), type: t('LawTypeName'), rev, enf,
        undecided: enf ? '' : t('EnforcementComment') || '未定', amend: t('AmendName'), amendNo: t('AmendNo'),
      });
    }
  }
  if (!daysWithData) throw new Error(`直近${DAYS}日の更新が1件も取れません。APIの仕様が変わった可能性があります。`);
  return [...seen.values()].reverse();
}

/* ---- watch.txt の法令: 改正履歴から ---- */
async function lawEvents(id) {
  const { status, body } = await get(V2 + encodeURIComponent(id));
  if (status === 404) throw new Error(`watch.txt の法令ID ${id} が見つかりません。`);
  const revs = JSON.parse(body).revisions;
  const law = (revs.find(r => r.current_revision_status === 'CurrentEnforced') || revs[0]).law_title;
  const events = revs.map(r => {
    const future = r.current_revision_status === 'UnEnforced';
    return {
      kind: future ? 'prom' : 'enf', date: (future && r.amendment_promulgate_date) || r.amendment_enforcement_date,
      lawId: id, law: r.law_title, rev: r.law_revision_id, enf: r.amendment_enforcement_date,
      undecided: future ? r.amendment_enforcement_comment || '' : '', amend: r.amendment_law_title, amendNo: r.amendment_law_num,
    };
  }).filter(e => e.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, PER_LAW);
  return { law, events };
}

files.set('index.html', fs.readFileSync('index.html'));
for (const f of fs.readdirSync('icons')) files.set('icons/' + f, fs.readFileSync('icons/' + f));

const all = await recentEvents(), acts = all.filter(e => e.type === '法律');
feed('feed.xml', '条文diff：すべての法令の改正', '法律・政令・省令・規則の公布と施行。', SITE, all);
feed('feed-act.xml', '条文diff：法律の改正', '法律の公布と施行。', SITE, acts);

const ids = fs.readFileSync('watch.txt', 'utf8').split(/\r?\n/).map(l => l.replace(/#.*/, '').trim()).filter(Boolean);
const laws = {};
for (const id of ids) {
  const { law, events } = await lawEvents(id);
  await sleep(200);
  laws[id] = law;
  feed(`feeds/${id}.xml`, `条文diff：${law}の改正`, `${law}の改正の公布と施行。`, `${SITE}?law=${encodeURIComponent(id)}`, events);
}
files.set('feeds/index.json', JSON.stringify({ updated: new Date().toISOString(), laws }));

// 1ファイルずつ、書き終えてから置き換える（閲覧中の人に書きかけを見せない）
for (const [file, body] of files) {
  const to = path.join(OUT, file);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.writeFileSync(to + '.tmp', body);
  fs.renameSync(to + '.tmp', to);
}
// watch.txt から外した法令のRSSを消す
for (const f of fs.readdirSync(path.join(OUT, 'feeds')))
  if (!files.has('feeds/' + f)) fs.rmSync(path.join(OUT, 'feeds', f));
console.log(`全法令 ${all.length}件、法律 ${acts.length}件、法令ごとのRSS ${ids.length}本を ${OUT} に作りました（${SITE}）`);

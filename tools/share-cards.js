// Share pages (|S10-P4, |Q1183 (a), |Q1184 (a), |Q1185 (a)): for each case and grant MCEW follows, f/<id>/index.html, the page a
// shared link opens, with the tags Facebook, Messages, WhatsApp and X read for its picture and words, and f/<id>/card.png, that
// picture (look A: MCEW, "FOLLOW THIS CASE", its name, what subscribing gives you, Subscribe). The page sends a person on to the
// case's page at Subscribe (../../?follow=<id>); the picture is for the apps, which don't run the page.
// Also f/mcew.png, the picture for a link to MCEW itself (index.html names it).
// It writes only under f/, and a file only when it would change; it never removes one (a closed case keeps its page).
// Run by .github/workflows/share-cards.yml every 30 minutes, on GitHub. By hand:
//   node tools/share-cards.js                      the cases and grants from the live backend (config.js's address)
//   node tools/share-cards.js --data file.json --out dir    from a file shaped like the backend's "cases" answer, into dir
// Env: SHARE_CHROME=chrome to use the machine's Chrome (GitHub's runners have it); FONT_DIR, Inter's woff2 files (@fontsource/inter).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const arg = k => { const i = process.argv.indexOf(k); return i === -1 ? '' : process.argv[i + 1]; };
const OUT = path.resolve(arg('--out') || ROOT);
const SITE = (arg('--site') || 'https://a-cuita.github.io/mcew/').replace(/\/?$/, '/');

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ID = /^K[0-9a-f]{10}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = d => /^\d{4}-\d{2}-\d{2}$/.test(d) ? MONTHS[Number(d.slice(5, 7)) - 1] + ' ' + Number(d.slice(8, 10)) + ', ' + d.slice(0, 4) : d;

// What MCEW follows: from the backend, as the home page asks for it (signed out: open cases and grants only).
async function fromBackend() {
  const cfg = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');
  const api = (cfg.match(/MCEW_API\s*=\s*'([^']+)'/) || [])[1];
  if (!api) throw new Error('config.js names no backend.');
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'cases' }) });
  const j = await r.json();
  if (!j.ok) throw new Error('The backend said: ' + (j.error || 'no'));
  return j.data;
}

// One entry's words: on the card, in the page's tags.
function wordsOf(x) {
  const noun = x.kind === 'Grant' ? 'grant' : 'case';
  const facts = x.kind === 'Grant' ? [x.deadline ? (x.deadline === 'Open' ? 'Open for applications' : 'Deadline ' + day(x.deadline)) : '', x.amount || ''].filter(Boolean).join(' · ') : '';
  return { noun, title: 'Follow the ' + noun + ': ' + x.title,
    desc: (facts ? facts + '. ' : '') + 'Get an email each time there\'s news on it, from MCEW, Montgomery Civic & Enviro Watch. No account needed.' };
}

function pageOf(x, v) {
  const w = wordsOf(x), url = SITE + 'f/' + x.id + '/', to = '../../?follow=' + x.id;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(w.title)} · MCEW</title>
<meta name="description" content="${esc(w.desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="MCEW · Montgomery Civic &amp; Enviro Watch">
<meta property="og:title" content="${esc(w.title)}">
<meta property="og:description" content="${esc(w.desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(url + 'card.png?v=' + v)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(w.title)}, on MCEW">
<meta name="twitter:card" content="summary_large_image">
<script>location.replace(${JSON.stringify(to)});</script>
<style>body { font-family: system-ui, sans-serif; margin: 40px 16px; color: #1f2933; } a { color: #1d4ed8; }</style>
</head>
<body>
<p>${esc(w.title)}</p>
<p><a href="${esc(to)}">Open it on MCEW, and subscribe</a></p>
</body>
</html>
`;
}

// The picture, 1200 by 630 (look A, the mockup of Dec 23).
function fontFaces() {
  const dir = process.env.FONT_DIR;
  if (!dir) return '';
  return [400, 700, 800].map(wt => {
    const f = path.join(dir, 'inter-latin-' + wt + '-normal.woff2');
    return fs.existsSync(f) ? `@font-face{font-family:Inter;font-weight:${wt};src:url(data:font/woff2;base64,${fs.readFileSync(f).toString('base64')}) format('woff2')}` : '';
  }).join('');
}
function cardHtml(o) {
  const grant = o.kind === 'Grant', ink = grant ? '#be185d' : '#0f766e', tint = grant ? '#fce7f3' : '#ccfbf1';
  return `<!doctype html><html><head><meta charset="utf-8"><style>${fontFaces()}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2933;background:#fff}
.card{position:absolute;inset:0;background:#fff;border-left:28px solid ${ink};padding:56px 64px 48px 64px;display:flex;flex-direction:column}
.brand{font-size:30px}.brand b{font-weight:800;letter-spacing:.5px}.brand span{color:#5f6b7a;margin-left:12px;font-size:26px}
.tag{align-self:flex-start;margin-top:44px;background:${tint};color:${ink};font-weight:800;font-size:26px;letter-spacing:2px;padding:8px 22px;border-radius:999px}
h1{margin-top:22px;font-size:${o.big ? 68 : 56}px;line-height:1.12;font-weight:800;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.line{margin-top:22px;font-size:30px;color:#5f6b7a}
.foot{margin-top:auto;display:flex;align-items:center;justify-content:space-between;font-size:26px;color:#5f6b7a}
.go{background:#1d4ed8;color:#fff;font-weight:700;padding:12px 28px;border-radius:12px;font-size:28px}
</style></head><body><div class="card">
<div class="brand"><b>MCEW</b><span>Montgomery Civic &amp; Enviro Watch</span></div>
<div class="tag">${esc(o.tag)}</div>
<h1>${esc(o.head)}</h1>
<p class="line">${esc(o.line)}</p>
<div class="foot"><span>${esc(SITE.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</span><span class="go">${esc(o.go)}</span></div>
</div></body></html>`;
}

function writeIfChanged(file, data) {
  if (fs.existsSync(file) && Buffer.compare(fs.readFileSync(file), Buffer.from(data)) === 0) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  return true;
}

async function main() {
  const data = arg('--data') ? JSON.parse(fs.readFileSync(arg('--data'), 'utf8')) : await fromBackend();
  const list = [].concat((data.cases || []).map(c => Object.assign({ kind: 'Case' }, c)), (data.grants || []).map(c => Object.assign({ kind: 'Grant' }, c)))
    .filter(x => ID.test(String(x.id)) && String(x.title || '').trim());
  let pw;
  try { pw = require('playwright'); } catch (e) { pw = require('playwright-core'); }
  const b = await pw.chromium.launch(process.env.SHARE_CHROME ? { channel: process.env.SHARE_CHROME } : {});
  const pg = await b.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const shot = async o => { await pg.setContent(cardHtml(o)); await pg.evaluate(() => document.fonts.ready); return pg.screenshot({ type: 'png' }); };
  const changed = [];
  for (const x of list) {
    const w = wordsOf(x), dir = path.join(OUT, 'f', x.id);
    const card = { kind: x.kind, tag: 'FOLLOW THIS ' + w.noun.toUpperCase(), head: x.title, line: 'Get an email each time there\'s news. No account needed.', go: 'Subscribe', big: x.title.length <= 42 };
    // The picture is made again only when what's on it changes, so an unchanged case changes no file.
    const v = crypto.createHash('sha256').update(JSON.stringify([card, SITE, fontFaces().length])).digest('hex').slice(0, 10);
    const page = pageOf(x, v), pageFile = path.join(dir, 'index.html');
    const had = fs.existsSync(pageFile) ? fs.readFileSync(pageFile, 'utf8') : '';
    if (had.indexOf('card.png?v=' + v + '"') === -1 || !fs.existsSync(path.join(dir, 'card.png'))) { writeIfChanged(path.join(dir, 'card.png'), await shot(card)); changed.push(x.id + ' picture'); }
    if (writeIfChanged(pageFile, page)) changed.push(x.id + ' page');
  }
  const site = path.join(OUT, 'f', 'mcew.png');
  if (!fs.existsSync(site)) {
    writeIfChanged(site, await shot({ kind: 'Case', tag: 'CASES AND GRANTS WE\'RE FOLLOWING', head: 'Montgomery\'s meetings, item by item', line: 'Follow a case or a grant: an email each time there\'s news. No account needed.', go: 'Open MCEW', big: true }));
    changed.push('mcew picture');
  }
  await b.close();
  console.log(list.length + ' cases and grants; ' + (changed.length ? 'changed: ' + changed.join(', ') : 'nothing changed') + '.');
}
main().catch(e => { console.error('Share pages: ' + e.message); process.exit(1); });

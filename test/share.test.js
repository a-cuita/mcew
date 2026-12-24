// Share pages (|S10-P4, |Q1183–|Q1185): tools/share-cards.js on test data: each case's and grant's page, with the words and the
// picture the apps show, and the way on to the case at Subscribe; nothing written again when nothing changed; a picture made again
// when its words change; and 404.html sending a link whose share page isn't up yet on to the case. Run: node test/share.test.js
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + '  → ' + JSON.stringify(got)); } };
const ROOT = path.join(__dirname, '..'), OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'mcew-share-'));
const data = path.join(OUT, 'data.json');
fs.copyFileSync(path.join(__dirname, 'share-data.json'), data);
const run = () => execFileSync(process.execPath, [path.join(ROOT, 'tools/share-cards.js'), '--data', data, '--out', OUT], { encoding: 'utf8', env: process.env });
const pngSize = f => { const b = fs.readFileSync(f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const read = f => fs.readFileSync(path.join(OUT, 'f', f), 'utf8');

(async () => {
  const first = run();
  check('a first run: three pages and pictures, and MCEW\'s own picture', /^3 cases and grants; changed: /.test(first) && /mcew picture/.test(first), first);
  const p = read('K0a1b2c3d4e/index.html');
  check('a case\'s page: its title and words for the apps', p.includes('<meta property="og:title" content="Follow the case: Newtown waste facility, 1401 N Decatur St">') &&
    p.includes('content="Get an email each time there&#39;s news on it, from MCEW, Montgomery Civic &amp; Enviro Watch. No account needed."'), p);
  check('…its own address, and its picture at 1200 by 630, with a version', p.includes('<meta property="og:url" content="https://a-cuita.github.io/mcew/f/K0a1b2c3d4e/">') &&
    /<meta property="og:image" content="https:\/\/a-cuita\.github\.io\/mcew\/f\/K0a1b2c3d4e\/card\.png\?v=[0-9a-f]{10}">/.test(p) && p.includes('summary_large_image'), p);
  check('…and the way on to the case at Subscribe, for a person', p.includes('location.replace("../../?follow=K0a1b2c3d4e")') && p.includes('<a href="../../?follow=K0a1b2c3d4e">'), p);
  check('a title\'s < & > are kept as words, not as page', read('K1f2e3d4c5b/index.html').includes('&lt;b&gt;&amp;&lt;/b&gt;') && !read('K1f2e3d4c5b/index.html').includes('<b>&</b>'), null);
  const gp = read('K9a8b7c6d5e/index.html');
  check('a grant\'s page: "Follow the grant", with its deadline and amount', gp.includes('content="Follow the grant: Section 319 grants"') && gp.includes('Deadline January 15, 2027 · $5,000 to $25,000. Get an email'), gp);
  check('an entry whose id isn\'t a case\'s is left out', !fs.existsSync(path.join(OUT, 'f', 'not-an-id')), null);
  check('the pictures: 1200 by 630', ['K0a1b2c3d4e/card.png', 'K9a8b7c6d5e/card.png', 'mcew.png'].every(f => pngSize(path.join(OUT, 'f', f)).join('x') === '1200x630'), null);
  const t0 = fs.statSync(path.join(OUT, 'f', 'K0a1b2c3d4e', 'card.png')).mtimeMs;
  const second = run();
  check('run again with nothing changed: nothing written', /nothing changed\.$/.test(second.trim()) && fs.statSync(path.join(OUT, 'f', 'K0a1b2c3d4e', 'card.png')).mtimeMs === t0, second);
  const d = JSON.parse(fs.readFileSync(data, 'utf8')); d.cases[0].title = 'Newtown waste facility, withdrawn'; fs.writeFileSync(data, JSON.stringify(d));
  const v0 = p.match(/card\.png\?v=([0-9a-f]{10})/)[1], third = run(), p2 = read('K0a1b2c3d4e/index.html');
  check('a title changed: its page and picture again, with a new version (so the apps fetch it again)', /K0a1b2c3d4e picture, K0a1b2c3d4e page/.test(third) && !/K9a8b7c6d5e/.test(third) &&
    p2.includes('Follow the case: Newtown waste facility, withdrawn') && !p2.includes('?v=' + v0), third);
  d.cases.pop(); d.cases.pop(); fs.writeFileSync(data, JSON.stringify(d)); run();
  check('a case no longer listed (closed) keeps its page', fs.existsSync(path.join(OUT, 'f', 'K1f2e3d4c5b', 'index.html')), null);

  // In a browser: the share page sends a person on; 404.html does too, for a share page not up yet.
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), pg = await ctx.newPage();
  await pg.route('https://mcew.test/**', rt => {
    const u = new URL(rt.request().url());
    if (u.pathname === '/mcew/f/K0a1b2c3d4e/') return rt.fulfill({ contentType: 'text/html', body: read('K0a1b2c3d4e/index.html') });
    if (u.pathname === '/mcew/') return rt.fulfill({ contentType: 'text/html', body: '<p>MCEW' + u.search + '</p>' });
    return rt.fulfill({ status: 404, contentType: 'text/html', body: fs.readFileSync(path.join(ROOT, '404.html'), 'utf8') });
  });
  await pg.goto('https://mcew.test/mcew/f/K0a1b2c3d4e/'); await pg.waitForURL('**/mcew/?follow=K0a1b2c3d4e');
  check('a person opening a share page goes on to the case at Subscribe', (await pg.textContent('p')) === 'MCEW?follow=K0a1b2c3d4e', pg.url());
  await pg.goto('https://mcew.test/mcew/f/K5555555555/'); await pg.waitForURL('**/mcew/?follow=K5555555555');
  check('a share page not up yet: 404.html sends them on all the same', pg.url() === 'https://mcew.test/mcew/?follow=K5555555555', pg.url());
  await pg.goto('https://mcew.test/mcew/nothing-here');
  check('any other missing page: "That page isn\'t on MCEW."', /That page isn't on MCEW\./.test(await pg.textContent('body')), null);
  await b.close();
  fs.rmSync(OUT, { recursive: true, force: true });
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})();

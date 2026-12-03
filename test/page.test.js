// The public page in a browser, at phone width, against the backend in the stand-in (test/gas.js):
// the calendar, a meeting, signing in, a comment and a reply, a reaction, and nothing running off the side.
// Run: node test/page.test.js   (SHOT=1 saves screenshots in test/shots/)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { load } = require('./gas');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + '  → ' + JSON.stringify(got)); } };
const ROOT = path.join(__dirname, '..'), SITE = 'https://mcew.test/', API = 'https://api.test/exec';
const NOW = Date.parse('2026-12-03T18:00:00Z');

const g = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'] } });
const H = ['Meeting Body', 'Meeting Date', 'Item #', 'Case / Docket ID', 'Property Address / Location', 'Subject / Request Summary', 'Talking Points / Hearing Strategy', 'Outcome', 'Vote'];
g.__tracker('TRK', [H,
  ['City Council', '2026-12-01', 7, 'RZ-2026-015', '40 East Fleming Road', 'Rezone from FH to M-3 for concrete crushing.', 'PRIVATE NOTE', 'Deferred', '6-3'],
  ['City Council', '2026-12-01', 3, 'DP-2026-040', '100 Example Street', 'A development plan.', '', '', ''],
  ['Planning Commission', '2026-12-10', 1, 'DP-2026-037', '250 Example Road', 'A warehouse.', '', '', ''],
  ['Board of Adjustment', '2026-12-17', 3, 'BD-2026-070', '1401 North Decatur Street', 'An administrative review of use classification.', '', '', ''],
  ['Board of Adjustment', '2026-12-17', 4, 'BD-2026-071', '1401 North Decatur Street', 'A special exception for a Class E use.', '', '', '']]);
g.setup();

async function open(b, connected) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/Chicago' });
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.clock.install({ time: new Date(NOW) });
  await pg.route(SITE + '**', rt => {
    const u = new URL(rt.request().url());
    if (u.pathname === '/config.js') return rt.fulfill({ contentType: 'text/javascript', body: 'window.MCEW_API = ' + JSON.stringify(connected ? API : '') + ';' });
    const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' });
    rt.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'text/html', body: fs.readFileSync(f) });
  });
  await pg.route(API, rt => {
    const out = g.doPost({ postData: { contents: rt.request().postData() } });
    rt.fulfill({ contentType: 'application/json', body: out.s, headers: { 'access-control-allow-origin': '*' } });
  });
  await pg.goto(SITE);
  return { pg, ctx, errs };
}
const overflow = pg => pg.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const shot = async (pg, n) => { if (process.env.SHOT) { fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true }); await pg.screenshot({ path: path.join(__dirname, 'shots', n + '.png'), fullPage: true }); } };

(async () => {
  const b = await chromium.launch();
  try {
    // Before the backend is deployed.
    let { pg, ctx } = await open(b, false);
    await pg.waitForSelector('.err');
    check('not connected yet: the page says the calendar connects once its backend is deployed', /connects once its backend is deployed/.test(await pg.textContent('#view')), await pg.textContent('#view'));
    await ctx.close();

    // The calendar.
    let errs;
    ({ pg, ctx, errs } = await open(b, true));
    await pg.waitForSelector('.grid .chip');
    const chips = await pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip')).map(d => d.querySelector('.num').textContent + ':' + [...d.querySelectorAll('.chip')].map(c => c.textContent).join('+')));
    check('the calendar opens on December 2026, with CC on the 1st, PC on the 10th and BOA on the 17th: ' + chips.join(' '),
      (await pg.textContent('.month-head h2')) === 'December 2026' && chips.join(' ') === '1:CC 10:PC 17:BOA', chips);
    check('today, the 3rd, is marked', (await pg.$eval('.day.today .num', e => e.textContent)) === '3', null);
    const coming = await pg.$$eval('.mrow', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim()));
    check('coming up: the Planning Commission on the 10th, then the Board of Adjustment on the 17th; recently: the Council on the 1st', /^PC Planning Commission Thu, Dec 10 · 1 item/.test(coming[0]) &&
      /^BOA Board of Adjustment Thu, Dec 17 · 2 items/.test(coming[1]) && /^CC City Council Tue, Dec 1 · 2 items/.test(coming[2]), coming);
    check('on a phone, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '1-calendar');
    await pg.click('.month-head button >> nth=1');
    check('› goes to January 2027', (await pg.textContent('.month-head h2')) === 'January 2027', null);
    await pg.click('.month-head button >> nth=0');

    // A meeting.
    await pg.click('.grid .chip.cc');
    await pg.waitForSelector('.item');
    const items = await pg.$$eval('.item', xs => xs.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
    check('…item 3, then item 7 (RZ-2026-015, Deferred · 6-3), each with its subject and address', items.length === 2 && /^Item 3 DP-2026-040/.test(items[0]) && /^Item 7 RZ-2026-015 Deferred · 6-3 Rezone from FH to M-3/.test(items[1]) && /40 East Fleming Road/.test(items[1]), items);
    check('…none of the tracker\'s own notes', !items.join(' ').includes('PRIVATE'), null);
    check('the address of the page names the meeting', /#\/m\/2026-12-01\/city-council$/.test(pg.url()), pg.url());
    check('on a phone, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));

    // A reaction signed out asks you to sign in; then signing in.
    const it7 = '#item-2026-12-01-City-Council-7';
    await pg.click(it7 + ' .react >> nth=0');
    check('👍 signed out opens Sign in', await pg.isVisible('#signin'), null);
    await pg.fill('#si-email', 'ana@example.org');
    await pg.click('#si-go');
    await pg.waitForSelector('#si-code-row:not([hidden])');
    const code = g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1];
    check('a code is emailed, and the sheet says where it went', /We sent a code to ana@example.org/.test(await pg.textContent('#si-say')), await pg.textContent('#si-say'));
    await pg.fill('#si-code', '000000'); await pg.click('#si-go');
    await pg.waitForFunction(() => document.getElementById('si-err').textContent);
    check('a wrong code says so', (await pg.textContent('#si-err')) === 'That isn\'t the code we sent.', await pg.textContent('#si-err'));
    await pg.fill('#si-code', code); await pg.click('#si-go');
    await pg.waitForSelector('#si-name-row:not([hidden])');
    await pg.fill('#si-name', 'Ana A.'); await pg.click('#si-go');
    await pg.waitForSelector('#signin', { state: 'hidden' });
    check('signed in: the top says Ana A., with Sign out', /Ana A\.\s*Sign out/.test(await pg.textContent('#who')), await pg.textContent('#who'));
    check('…and stays signed in on this device', !!(await pg.evaluate(() => localStorage.getItem('mcew-token'))), null);

    // Comment, reply, react.
    await pg.click(it7 + ' .talk');
    await pg.waitForSelector(it7 + ' .composer textarea');
    check('no comments yet', /No comments yet/.test(await pg.textContent(it7 + ' .thread')), null);
    await pg.fill(it7 + ' .composer textarea', 'The trucks would pass the school.');
    await pg.click(it7 + ' .composer .btn.primary');
    await pg.waitForSelector(it7 + ' .comment');
    check('a comment: shown with her name, and the button counts it', /Ana A\./.test(await pg.textContent(it7 + ' .comment')) && /The trucks would pass the school\./.test(await pg.textContent(it7 + ' .comment')) &&
      (await pg.textContent(it7 + ' .talk')) === '💬 1 comment', await pg.textContent(it7 + ' .talk'));
    await pg.click(it7 + ' .comment .btn.link >> text=Reply');
    await pg.waitForSelector(it7 + ' .replying');
    await pg.fill(it7 + ' .composer textarea', 'And the dust.');
    await pg.click(it7 + ' .composer .btn.primary');
    await pg.waitForSelector(it7 + ' .comment.reply');
    check('a reply sits under it', /And the dust\./.test(await pg.textContent(it7 + ' .comment.reply')) && (await pg.textContent(it7 + ' .talk')) === '💬 2 comments', null);
    await pg.click(it7 + ' .bar .react >> nth=0');
    await pg.waitForFunction(s => document.querySelector(s + ' .bar .react').getAttribute('aria-pressed') === 'true', it7);
    check('👍 on the item: 1, and pressed', (await pg.textContent(it7 + ' .bar .react')) === '👍 1', await pg.textContent(it7 + ' .bar .react'));
    check('…it\'s in the community Sheet', Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Reactions.data.length === 2, null);
    check('on a phone, with a thread open, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '2-meeting');
    await pg.click('.back');
    await pg.waitForSelector('.mrow');
    check('back on the calendar, the Council\'s row counts its comments', /💬 2/.test(await pg.$$eval('.mrow', rs => rs.map(r => r.textContent).join(' '))), null);
    check('no page errors', errs.length === 0, errs);
    await ctx.close();
  } catch (e) { fail++; console.log('FAIL crashed: ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' ')); }
  await b.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})();

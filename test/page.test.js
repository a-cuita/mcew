// The public page in a browser, at phone width, against the backend in the stand-in (test/gas.js):
// the calendar, a meeting, signing in, a comment and a reply, a reaction, and nothing running off the side;
// the watersheds (|S9-P22) on an item's map and in the explorer; and the preview, as the dev link serves it.
// Leaflet's cdnjs copy, in the preview, is stood in by the site's own (vendor/leaflet-1.9.4).
// Run: node test/page.test.js   (SHOT=1 saves screenshots in test/shots/)
const fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { load } = require('./gas');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + '  → ' + JSON.stringify(got)); } };
const ROOT = path.join(__dirname, '..'), SITE = 'https://mcew.test/', API = 'https://api.test/exec';
const NOW = Date.parse('2026-12-03T18:00:00Z');

const g = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'], SITE_URL: SITE } });
let slow = 0;   // ms the stand-in backend waits before answering, to see a press while it waits
g.__places['40 East Fleming Road'] = { lat: 32.3601, lng: -86.2502 };   // the geocoder's suggestion for item 7
// Map tiles and OpenStreetMap's search, stood in: a blank tile, and one place found.
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const FOUND = [{ display_name: '40 East Fleming Road, Montgomery, Alabama', lat: '32.3605', lon: '-86.2510' }];
const FAR = [{ display_name: 'Somewhere far, Alabama', lat: '33.0000', lon: '-85.0000' }];
const searched = [], posted = [], fetchedSheds = [], cdnjs = [];
const H = ['Meeting Body', 'Meeting Date', 'Item #', 'Case / Docket ID', 'Property Address / Location', 'Subject / Request Summary', 'Talking Points / Hearing Strategy', 'Outcome', 'Vote'];
g.__tracker('TRK', [H,
  ['City Council', '2026-12-01', 7, 'RZ-2026-015', '40 East Fleming Road', 'Rezone from FH to M-3 for concrete crushing.', 'PRIVATE NOTE', 'Deferred', '6-3'],
  ['City Council', '2026-12-01', 3, 'DP-2026-040', '100 Example Street', 'A development plan.', '', '', ''],
  ['Planning Commission', '2026-12-10', 1, 'DP-2026-037', '250 Example Road', 'A warehouse.', '', '', ''],
  ['Board of Adjustment', '2026-12-17', 3, 'BD-2026-070', '1401 North Decatur Street', 'An administrative review of use classification.', '', '', ''],
  ['Board of Adjustment', '2026-12-17', 4, 'BD-2026-071', '1401 North Decatur Street', 'A special exception for a Class E use.', '', '', '']]);
g.setup();
g.LOCAL.DOCS_FOLDER_ID = 'ROOT';   // MCEW Documents, in the stand-in's Drive (|S9-P25)
g.DriveApp.__folder('ROOT', 'MCEW Documents');

async function open(b, connected, opt = {}) {
  const ctx = await b.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, timezoneId: 'America/Chicago' },
    opt.geo ? { geolocation: opt.geo, permissions: ['geolocation'] } : {}));
  if (opt.preview) {
    // google.script.run, as Apps Script gives it to a page it serves, answered by the stand-in's apiRun.
    await ctx.exposeFunction('__apiRun', json => g.apiRun(json));
    await ctx.addInitScript(() => {
      const runner = (ok, no) => ({ withSuccessHandler: f => runner(f, no), withFailureHandler: f => runner(ok, f),
        apiRun: json => { window.__apiRun(json).then(s => ok && ok(s), e => no && no(e)); } });
      window.google = { script: { run: runner(null, null), url: { getLocation: cb => cb({ hash: '', parameter: window.__go ? { go: window.__go } : {}, parameters: {} }) } } };
    });
  }
  if (opt.go) await ctx.addInitScript(go => { window.__go = go; }, opt.go);   // the dev link's ?go=, as google.script.url gives it (|S10-P4)
  const pg = await ctx.newPage(), errs = [];
  pg.on('pageerror', e => errs.push(String(e)));
  await pg.clock.install({ time: new Date(NOW) });
  await pg.route(SITE + '**', rt => {
    const u = new URL(rt.request().url());
    if (u.pathname === '/config.js') return rt.fulfill({ contentType: 'text/javascript', body: 'window.MCEW_API = ' + JSON.stringify(connected ? API : '') + ';' });
    if (u.pathname === '/watersheds.json') fetchedSheds.push(u.href);
    const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname === '/preview' ? 'backend/Preview.html' : u.pathname);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' });
    rt.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.json') ? 'application/json' : 'text/html', body: fs.readFileSync(f) });
  });
  await pg.route('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/**', rt => {
    cdnjs.push(rt.request().url());
    const f = path.join(ROOT, 'vendor/leaflet-1.9.4', new URL(rt.request().url()).pathname.split('/1.9.4/')[1]);
    rt.fulfill({ contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : 'image/png', body: fs.readFileSync(f) });
  });
  await pg.route('https://tile.openstreetmap.org/**', rt => rt.fulfill({ contentType: 'image/png', body: TILE }));
  await pg.route('https://drive.google.com/thumbnail**', rt => rt.fulfill({ contentType: 'image/png', body: TILE }));   // Drive's first-page pictures, stood in
  await pg.route('https://nominatim.openstreetmap.org/**', rt => { searched.push(rt.request().url()); rt.fulfill({ contentType: 'application/json', body: JSON.stringify(/q=Faraway/.test(rt.request().url()) ? FAR : FOUND), headers: { 'access-control-allow-origin': '*' } }); });
  await pg.route(API, async rt => {
    posted.push(rt.request().postData());
    const out = g.doPost({ postData: { contents: rt.request().postData() } });
    if (slow) await new Promise(r => setTimeout(r, slow));
    rt.fulfill({ contentType: 'application/json', body: out.s, headers: { 'access-control-allow-origin': '*' } });
  });
  await pg.goto(SITE + (opt.preview ? 'preview' : ''));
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
    check('signed out, there\'s no Add to the calendar', !(await pg.$('.intro .row .btn')), null);
    check('the switches say what they do, and look like switches, with a knob (|C1510)', (await pg.textContent('.switch-hint')) === 'Tap one to show or hide it on the calendar.' &&
      (await pg.$eval('.switches .switch', e => getComputedStyle(e, '::before').width)) === '26px', null);
    check('the calendar\'s switches, where its legend was (|Q1159): Local government, Coalition events, Grants, each with its colours, all on',
      (await pg.$$eval('.switches .switch', bs => bs.map(b => b.textContent + ':' + b.getAttribute('aria-pressed')).join('|'))) === 'CCPCBOA Local government:true|EV Coalition events:true|GR Grants:true', await pg.$$eval('.switches .switch', bs => bs.map(b => b.textContent)));
    const coming = await pg.$$eval('.mrow', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim()));
    check('coming up: the Planning Commission on the 10th, then the Board of Adjustment on the 17th; recently: the Council on the 1st', /^PC Planning Commission Thu, Dec 10 · 1 item/.test(coming[0]) &&
      /^BOA Board of Adjustment Thu, Dec 17 · 2 items/.test(coming[1]) && /^CC City Council Tue, Dec 1 · 2 items/.test(coming[2]), coming);
    check('on a phone, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    const foot = await pg.$eval('#pills', p => [p.className, [...p.querySelectorAll('a')].map(a => a.textContent + ' ' + a.getAttribute('href')).join(','),
      !!p.previousElementSibling.querySelector('.grid'), /^Coming up/.test((n => { while (n && n.hidden) n = n.nextElementSibling; return n; })(p.nextElementSibling).textContent)].join('|'));
    check('the pills between the calendar and Coming up (|S9-U31); signed out, only "Explore Montgomery Area Watersheds" (|S9-U21)', foot === 'explore|Explore Montgomery Area Watersheds #/watersheds|true|true', foot);
    await shot(pg, '1-calendar');
    await pg.click('.month-head button >> nth=1');
    check('› goes to January 2027', (await pg.textContent('.month-head h2')) === 'January 2027', null);
    await pg.click('.month-head button >> nth=0');

    // A meeting.
    await pg.click('.grid .chip.cc');
    await pg.waitForSelector('.item');
    const items = await pg.$$eval('.item', xs => xs.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
    check('a result stands out in its own colour (|C1512): Deferred, filled amber', (await pg.$eval('#item-2026-12-01-City-Council-7 .outcome', e => e.className)).includes('res-held') &&
      (await pg.$eval('#item-2026-12-01-City-Council-7 .outcome', e => getComputedStyle(e).backgroundColor)) === 'rgb(254, 243, 199)', await pg.$eval('#item-2026-12-01-City-Council-7 .outcome', e => e.className));
    check('…item 3, then item 7 (RZ-2026-015, Deferred · 6-3), each with its subject and address', items.length === 2 && /^Item 3 DP-2026-040/.test(items[0]) && /^Item 7 RZ-2026-015 Deferred · 6-3 Rezone from FH to M-3/.test(items[1]) && /40 East Fleming Road/.test(items[1]), items);
    check('…none of the tracker\'s own notes', !items.join(' ').includes('PRIVATE'), null);
    check('the address of the page names the meeting', /#\/m\/2026-12-01\/city-council$/.test(pg.url()), pg.url());
    check('on a phone, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));

    // A reaction signed out asks you to sign in; then signing in.
    const it7 = '#item-2026-12-01-City-Council-7';
    await pg.click(it7 + ' .react >> nth=0');
    check('👍 signed out opens Sign in', await pg.isVisible('#signin'), null);
    check('Sign in asks for the email alone first: the code and name are out of sight', await pg.isVisible('#si-email') && await pg.isHidden('#si-code-row') && await pg.isHidden('#si-name-row'), null);
    await pg.fill('#si-email', 'ana@example.org');
    await pg.click('#si-go');
    await pg.waitForSelector('#si-code-row:not([hidden])');
    const code = g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1];
    check('…then the code alone', await pg.isVisible('#si-code') && await pg.isHidden('#si-email-row') && await pg.isHidden('#si-name-row'), null);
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
    slow = 600;
    await pg.click(it7 + ' .composer .btn.primary');
    const busy = await pg.$eval(it7 + ' .composer .btn.primary', b => b.textContent + '|' + b.disabled + '|' + b.classList.contains('busy'));
    check('pressing Post shows at once: "Posting…", greyed, and it can\'t be pressed twice (|C1294)', busy === 'Posting…|true|true', busy);
    await pg.waitForSelector(it7 + ' .comment');
    await pg.waitForSelector('#toast.show');
    check('…then a notice: "Comment posted."', (await pg.textContent('#toast')) === 'Comment posted.', await pg.textContent('#toast'));
    slow = 0;
    check('a comment: shown with her name, and the button counts it', /Ana A\./.test(await pg.textContent(it7 + ' .comment')) && /The trucks would pass the school\./.test(await pg.textContent(it7 + ' .comment')) &&
      (await pg.textContent(it7 + ' .talk')) === '💬 1 comment', await pg.textContent(it7 + ' .talk'));
    await pg.click(it7 + ' .comment .btn.link >> text=Reply');
    await pg.waitForSelector(it7 + ' .replying');
    await pg.fill(it7 + ' .composer textarea', 'And the dust.');
    await pg.click(it7 + ' .composer .btn.primary');
    await pg.waitForSelector(it7 + ' .comment.reply');
    check('a reply sits under it', /And the dust\./.test(await pg.textContent(it7 + ' .comment.reply')) && (await pg.textContent(it7 + ' .talk')) === '💬 2 comments', null);
    slow = 800;
    await pg.click(it7 + ' .bar .react >> nth=0');
    const atOnce = await pg.$eval(it7 + ' .bar .react', b => b.textContent + '|' + b.getAttribute('aria-pressed'));
    const veiled = await pg.evaluate(() => { const v = document.querySelector('.working-veil'); return !!v && !v.hidden; });
    check('👍 on the item shows at once, pressed and counted, with no dimmed screen while it saves (your C1544 note)', atOnce === '👍 1|true' && !veiled, [atOnce, veiled]);
    await pg.waitForTimeout(1000); slow = 0;
    check('👍 on the item: 1, and pressed, once saved', (await pg.textContent(it7 + ' .bar .react')) === '👍 1' &&
      (await pg.getAttribute(it7 + ' .bar .react', 'aria-pressed')) === 'true', await pg.textContent(it7 + ' .bar .react'));
    // On a comment: at once too, and what you're typing stays; a save that fails puts it back, with a notice.
    await pg.fill(it7 + ' .composer textarea', 'A draft.');
    slow = 800;
    await pg.click(it7 + ' .comment:not(.reply) .react >> nth=1');
    const cOnce = await pg.textContent(it7 + ' .comment:not(.reply) .react >> nth=1');
    await pg.waitForTimeout(1000); slow = 0;
    check('❤️ on a comment: at once, and still 1 once saved; the draft in the box is kept', cOnce === '❤️ 1' && (await pg.textContent(it7 + ' .comment:not(.reply) .react >> nth=1')) === '❤️ 1' &&
      (await pg.inputValue(it7 + ' .composer textarea')) === 'A draft.', cOnce);
    const cdata = Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Comments.data;
    const gone = cdata.findIndex(r => r[4] === 'And the dust.'), goneRow = cdata.splice(gone, 1)[0];
    slow = 400;
    await pg.click(it7 + ' .comment.reply .react >> nth=0');
    const rOnce = await pg.textContent(it7 + ' .comment.reply .react >> nth=0');
    await pg.waitForSelector('#toast.show.bad'); slow = 0;
    check('a reaction that can\'t save (its comment gone) goes back, with the reason', rOnce === '👍 1' && (await pg.textContent(it7 + ' .comment.reply .react >> nth=0')) === '👍' &&
      /That comment isn't here now\./.test(await pg.textContent('#toast')), [rOnce, await pg.textContent('#toast')]);
    cdata.splice(gone, 0, goneRow);
    await pg.fill(it7 + ' .composer textarea', '');
    check('…they\'re in the community Sheet: the item\'s and the comment\'s', Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Reactions.data.length === 3, null);
    check('on a phone, with a thread open, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '2-meeting');
    await pg.click('.back');
    await pg.waitForSelector('.mrow');
    check('back on the calendar, the Council\'s row counts its comments', /💬 2/.test(await pg.$$eval('.mrow', rs => rs.map(r => r.textContent).join(' '))), null);
    check('no page errors', errs.length === 0, errs);
    await ctx.close();

    // The admin: Report from someone else's view, the email's link, Hide, and Invite.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.waitForSelector('.grid .chip');
    await pg.click('#who .btn');
    await pg.fill('#si-email', 'owner@example.org'); await pg.click('#si-go');
    await pg.waitForSelector('#si-code-row:not([hidden])');
    await pg.fill('#si-code', g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1]); await pg.click('#si-go');
    await pg.waitForSelector('#si-name-row:not([hidden])');
    await pg.fill('#si-name', 'MCEW Admin'); await pg.click('#si-go');
    await pg.waitForSelector('#signin', { state: 'hidden' });
    // The Archivist guide's tour starts by itself for an admin too, the first time (|S9-U31): all nine steps. ✕ closes it, kept as skipped.
    await pg.waitForSelector('#tour .tour-card h2');
    check('an admin\'s first sign-in: the Archivist guide\'s tour starts by itself, 1 of 14, in the middle', (await pg.textContent('#tour .tour-count')) === 'Archivist guide · 1 / 14' &&
      await pg.evaluate(() => document.getElementById('tour').classList.contains('centred')), await pg.textContent('#tour .tour-count'));
    await pg.click('#tour .tour-x');
    await pg.waitForFunction(() => !document.getElementById('tour'));
    const views = () => Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets['Guide views'].data;
    await pg.waitForFunction(() => true);
    check('…✕ closes it, kept as Skipped for version 1', views().length === 2 && views()[1][1] === 'Archivist' && views()[1][3] === 'Skipped', views());
    check('an admin: "· admin", with Invite and Sign out at the top', /MCEW Admin · admin\s*Invite\s*Sign out/.test(await pg.textContent('#who')), await pg.textContent('#who'));
    await pg.click('.grid .chip.cc');
    await pg.waitForSelector(it7 + ' .talk');
    await pg.click(it7 + ' .talk');
    await pg.waitForSelector(it7 + ' .comment');
    pg.once('dialog', d => d.accept('Not about the case.'));
    slow = 600;
    await pg.click(it7 + ' .comment:not(.reply) .btn.link >> text=Report');
    const rb = await pg.$eval(it7 + ' .comment:not(.reply) .c-acts', e => [...e.querySelectorAll('.btn.link')].map(x => x.textContent + (x.disabled ? '(off)' : '')).join(' '));
    check('pressing Report shows at once: "Reporting…"', /Reporting…\(off\)/.test(rb), rb);
    await pg.waitForFunction(() => document.getElementById('toast').classList.contains('show'));
    const rmail = g.__mail[g.__mail.length - 1];
    check('…then "Reported. An admin will look at it.", and the button says Reported', (await pg.textContent('#toast')) === 'Reported. An admin will look at it.' &&
      /Reported\(off\)/.test(await pg.$eval(it7 + ' .comment:not(.reply) .c-acts', e => [...e.querySelectorAll('.btn.link')].map(x => x.textContent + (x.disabled ? '(off)' : '')).join(' '))), await pg.textContent('#toast'));
    check('…and the admins get an email with a link to it', rmail.subject === 'MCEW: a comment was reported' && rmail.to === 'owner@example.org' && /#\/m\/2026-12-01\/city-council\/7\/C/.test(rmail.body), rmail.body);
    slow = 0;
    const link = rmail.body.match(/(https:\/\/mcew\.test\/#\S+)/)[1];
    await pg.goto(SITE + '#/'); await pg.waitForSelector('.grid .chip');
    await pg.goto(link);
    await pg.waitForSelector('.comment.flash');
    check('the email\'s link opens the meeting, the item\'s comments, and the reported comment, lit up', /The trucks would pass the school\./.test(await pg.textContent('.comment.flash')), await pg.textContent('.comment.flash'));
    await shot(pg, '3-reported');
    slow = 600;
    await pg.click(it7 + ' .comment.reply .btn.link >> text=Hide');
    const hb = await pg.$eval(it7 + ' .comment.reply .c-acts', e => [...e.querySelectorAll('.btn.link')].map(x => x.textContent + (x.disabled ? '(off)' : '')).join(' '));
    check('pressing Hide shows at once: "Hiding…" (|C1294)', /Hiding…\(off\)/.test(hb), hb);
    await pg.waitForSelector(it7 + ' .comment.reply.hidden-c');
    await pg.waitForFunction(() => document.getElementById('toast').textContent.startsWith('Hidden'));
    check('…then "Hidden. Only admins can see it now.", and the reply is faded with Show', (await pg.textContent('#toast')) === 'Hidden. Only admins can see it now.' &&
      /Show/.test(await pg.textContent(it7 + ' .comment.reply .c-acts')), await pg.textContent('#toast'));
    slow = 0;
    await pg.click('#who .btn >> text=Invite');
    await pg.waitForSelector('#invite:not([hidden])');
    await pg.fill('#iv-emails', 'bee@example.org\ncal@example.org');
    await pg.fill('#iv-note', 'Come see the Fleming Road case.');
    await pg.click('#iv-go');
    await pg.waitForFunction(() => /Sent to 2 addresses/.test(document.getElementById('iv-say').textContent));
    const inv = g.__mail.slice(-2);
    check('Invite: two invitations sent, the sheet says so, and each email has the note and the link', (await pg.textContent('#toast')) === 'Invitations sent: 2.' && inv[0].to === 'bee@example.org' &&
      inv[1].to === 'cal@example.org' && /Come see the Fleming Road case\./.test(inv[0].body) && inv[0].body.includes('Open it: ' + SITE), inv.map(m => m.to));
    check('on a phone, with the invite sheet open, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '4-invite');
    await pg.click('#iv-cancel');

    // The calendar, from an admin (|S9-P16).
    await pg.click('.back');
    await pg.waitForSelector('text=Add to the calendar');
    await pg.click('text=Add to the calendar');
    await pg.waitForSelector('#entry:not([hidden])');
    check('Add to the calendar: a City meeting by default, with no title or place to fill', (await pg.inputValue('#en-kind')) === 'City Council' && await pg.isHidden('#en-title-row'), null);
    await pg.fill('#en-date', '2026-12-15'); await pg.fill('#en-time', '17:00'); await pg.fill('#en-note', 'The agenda is posted the Friday before.');
    await pg.click('#en-save');
    await pg.waitForSelector('#entry', { state: 'hidden' });
    await pg.waitForSelector('.grid .chip.cc.pending');
    const c15 = await pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip.pending')).map(d => d.querySelector('.num').textContent));
    const row15 = (await pg.$$eval('.mrow', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim()))).find(t => /Dec 15/.test(t));
    check('the Council on the 15th: outlined, as its agenda isn\'t in, and in Coming up with its time', c15.join() === '15' && /^CC City Council Tue, Dec 15 · 5:00 PM · agenda not posted yet/.test(row15) &&
      (await pg.textContent('#toast')) === 'Added to the calendar.', [c15, row15]);
    await pg.click('.grid .chip.cc.pending');
    await pg.waitForSelector('text=The agenda isn\'t posted yet');
    check('…it opens: its time, its note, and that the agenda isn\'t posted yet', /5:00 PM/.test(await pg.textContent('.card')) && /posted the Friday before/.test(await pg.textContent('.card')), await pg.textContent('.card'));
    await shot(pg, '5-pending');
    await pg.click('.back');
    await pg.waitForSelector('text=Add to the calendar');
    await pg.click('text=Add to the calendar');
    await pg.selectOption('#en-kind', 'Event');
    check('another event asks for a title, a place and a link', await pg.isVisible('#en-title-row') && await pg.isVisible('#en-place-row') && await pg.isVisible('#en-link-row'), null);
    await pg.fill('#en-date', '2026-12-12'); await pg.fill('#en-time', '10:00'); await pg.fill('#en-title', 'Creek clean-up');
    await pg.fill('#en-place', 'Example Park'); await pg.fill('#en-link', 'https://example.org/creek');
    await pg.click('#en-save');
    await pg.waitForSelector('.grid .chip.ev');
    check('…it shows as EV on the 12th', (await pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip.ev')).map(d => d.querySelector('.num').textContent))).join() === '12', null);
    await pg.click('.grid .chip.ev');
    await pg.waitForSelector('.item h1');
    check('…and opens to its own page: title, day and time, place, link', (await pg.textContent('.item h1')) === 'Creek clean-up' && /Saturday, December 12, 2026 · 10:00 AM/.test(await pg.textContent('.item .when')) &&
      /Example Park/.test(await pg.textContent('.item')) && (await pg.getAttribute('.item a.src', 'href')) === 'https://example.org/creek', await pg.textContent('.item'));
    await pg.click('.item .talk');
    await pg.waitForSelector('.item .composer textarea');
    await pg.fill('.item .composer textarea', 'Bring gloves.');
    await pg.click('.item .composer .btn.primary');
    await pg.waitForSelector('.item .comment');
    check('…people comment on it as on an agenda item (|Q1045 (a))', /Bring gloves\./.test(await pg.textContent('.item .comment')) && (await pg.textContent('.item .talk')) === '💬 1 comment', null);
    check('on a phone, an event\'s page doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '6-event');
    await pg.click('.item .row .btn >> text=Change');
    await pg.waitForSelector('#entry:not([hidden])');
    await pg.fill('#en-time', '09:30');
    await pg.click('#en-save');
    await pg.waitForFunction(() => /9:30 AM/.test((document.querySelector('.item .when') || {}).textContent || ''));
    check('Change: the event\'s new time, and a notice', (await pg.textContent('#toast')) === 'Entry saved.', await pg.textContent('#toast'));
    await pg.click('.item .row .btn >> text=Change');
    pg.once('dialog', d => d.accept());
    await pg.click('#en-remove');
    await pg.waitForSelector('text=Add to the calendar');
    check('Remove: asks first, then it\'s off the calendar', !(await pg.$('.grid .chip.ev')) && (await pg.textContent('#toast')) === 'Removed from the calendar.', null);
    // Where an item is (|S9-P17): ⋯, Map, a suggestion, search, Save, Approve.
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .map-btn');
    const corner = await pg.$eval('#item-2026-12-01-City-Council-3 .item-top', t => [...t.querySelectorAll('.item-tools > *')].map(x => (x.classList.contains('map-btn') ? 'map-btn' : x.className) + ':' + x.textContent.slice(0, 3)).join(','));
    check('an admin: 🗺️ right on each item card, beside ⋯ in its corner (|S9-U31), and no Map in ⋯', /^map-btn:🗺️,menu-anchor:⋯/.test(corner) &&
      !(await pg.$$eval(it7 + ' .menu .btn', bs => bs.some(x => /Map/.test(x.textContent)))) && (await pg.getAttribute(it7 + ' .map-btn', 'aria-label')) === 'Map', corner);
    await pg.click(it7 + ' .map-btn');
    await pg.waitForSelector('#mapsheet .leaflet-container');
    await pg.waitForSelector('.leaflet-tooltip >> text=Suggested');
    check('the map opens over the page with the item\'s own words, and a suggestion that isn\'t a pin', /40 East Fleming Road/.test(await pg.textContent('#mp-words')) &&
      /No pin yet/.test(await pg.textContent('#mp-say')) && !(await pg.$('.leaflet-marker-icon')) && await pg.isVisible('#mp-suggest'), await pg.textContent('#mp-say'));
    await pg.fill('#mp-q', 'Fleming Road');
    await pg.click('#mp-go');
    await pg.waitForSelector('#mp-results .btn');
    check('search looks inside Montgomery', /viewbox=-86\.55,32\.55,-86\.05,32\.20/.test(searched[0]) && /bounded=1/.test(searched[0]) && /q=Fleming%20Road/.test(searched[0]), searched);
    await pg.click('#mp-results .btn');
    await pg.waitForSelector('.leaflet-marker-icon');
    check('picking a result puts the pin there', /Moved/.test(await pg.textContent('#mp-say')), await pg.textContent('#mp-say'));
    // The Watersheds switch (|S9-P22).
    check('the Watersheds switch: off to start, with no outlines and no line under the map', (await pg.getAttribute('#mp-sheds', 'aria-pressed')) === 'false' && await pg.isHidden('#mp-shed') &&
      !(await pg.$('.leaflet-mcewSheds-pane path')), null);
    await pg.click('#mp-sheds');
    await pg.waitForSelector('#mp-shed:not([hidden])');
    check('…on: the 37 outlines, and the line says which watershed the pin is in, and what that flows into', (await pg.$$('.leaflet-mcewSheds-pane path')).length === 37 &&
      (await pg.textContent('#mp-shed')) === 'In the Galbraith Mill Creek-Coosa River watershed, which flows into Jackson Lake-Alabama River. Explore this watershed', await pg.textContent('#mp-shed'));
    const pinAt = () => pg.$eval('#mp-map .leaflet-marker-icon', e => e.style.transform);
    const before = await pinAt(), mb = await pg.$eval('#mp-map', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    await pg.mouse.click(mb.x + mb.w / 2 + 60, mb.y + mb.h / 2 + 40);
    await pg.waitForFunction(b => document.querySelector('#mp-map .leaflet-marker-icon').style.transform !== b, before);
    check('…with it on, a tap on the map still moves an admin\'s pin', /Moved/.test(await pg.textContent('#mp-say')) && /^In the /.test(await pg.textContent('#mp-shed')), await pg.textContent('#mp-say'));
    await pg.click('#mp-go');
    await pg.waitForSelector('#mp-results .btn');
    await pg.click('#mp-results .btn');
    check('on a phone, with the map open, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '7-map');
    await pg.click('#mp-save');
    await pg.waitForFunction(() => /^Saved/.test(document.getElementById('toast').textContent));
    const placed = () => Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Places.data.find(r => r[0] === '2026-12-01|City Council|7');
    check('Save: kept for admins only, and the 🗺️ says so', (await pg.textContent('#toast')) === 'Saved: only admins see it.' && placed()[3] === 'Draft' && placed()[1] === 32.3605 &&
      (await pg.textContent(it7 + ' .map-btn')) === '🗺️ not public yet' && (await pg.getAttribute(it7 + ' .map-btn', 'aria-label')) === 'Map (not public yet)', placed());
    check('…no note on a pin not yet approved', !(await pg.isVisible('#mp-map .map-note')), null);
    const xAt = await pg.evaluate(() => { const s = document.querySelector('#mapsheet .sheet').getBoundingClientRect(), x = document.getElementById('mp-close').getBoundingClientRect();
      return { right: Math.round(s.right - x.right), top: Math.round(x.top - s.top), text: document.getElementById('mp-close').textContent, label: document.getElementById('mp-close').getAttribute('aria-label'),
        bottomClose: [...document.querySelectorAll('#mapsheet .btn')].some(b => b.textContent.trim() === 'Close') }; });
    check('the map pop-up\'s close is an × at its top right, and there\'s no Close button at the bottom (|C1339)', xAt.text === '×' && xAt.label === 'Close' && xAt.right >= 0 && xAt.right <= 24 &&
      xAt.top >= 0 && xAt.top <= 24 && !xAt.bottomClose, xAt);
    await pg.click('#mp-approve');
    await pg.waitForFunction(() => /^Approved/.test(document.getElementById('toast').textContent));
    check('Approve: public', (await pg.textContent('#toast')) === 'Approved: everyone can see it now.' && placed()[3] === 'Approved' && /Public/.test(await pg.textContent('#mp-say')), placed());
    check('…and now the note shows on its map', await pg.isVisible('#mp-map .map-note'), null);
    await pg.click('#mp-close');
    check('the admin\'s run: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Someone signed out: ⋯ only where a pin is approved; the pin, and directions.
    const shedsBefore = fetchedSheds.length;
    ({ pg, ctx, errs } = await open(b, true));
    const postedBefore = posted.length;
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .map-btn');
    // The sign-in wall (|S9-P25): how many comments, for anyone; their words, for members.
    check('signed out: item 7 still says how many comments it has', /^💬 \d+ comments?$/.test(await pg.textContent(it7 + ' .talk')), await pg.textContent(it7 + ' .talk'));
    await pg.click(it7 + ' .talk');
    await pg.waitForSelector(it7 + ' .wall');
    check('…opening them asks you to sign in, and shows none of them', (await pg.textContent(it7 + ' .wall p')) === 'Sign in to read the comments and join the conversation.' &&
      !(await pg.$(it7 + ' .comment')) && !posted.slice(postedBefore).some(x => /"action":"thread"/.test(x)), posted.slice(postedBefore));
    await shot(pg, '8a-wall');
    check('on a phone, the sign-in prompt doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await pg.click(it7 + ' .talk');
    check('signed out: 🗺️ on item 7, which has an approved pin, none on item 3, and no ⋯ anywhere', !(await pg.$('#item-2026-12-01-City-Council-3 .map-btn')) && !(await pg.$('.more')), null);
    const wallMapCheck = async () => check('signed out, the map pop-up: no row of admin\'s buttons at its foot', await pg.isHidden('#mp-acts'), null);
    await pg.click(it7 + ' .map-btn');
    await pg.waitForSelector('#mapsheet .leaflet-marker-icon');
    check('…its map: the pin, Directions in Apple Maps and Google Maps, and no admin\'s buttons or suggestion', (await pg.getAttribute('#mp-apple', 'href')) === 'https://maps.apple.com/?daddr=32.3605,-86.251' &&
      (await pg.getAttribute('#mp-google', 'href')) === 'https://www.google.com/maps/dir/?api=1&destination=32.3605,-86.251' && await pg.isHidden('#mp-save') && await pg.isHidden('#mp-approve') &&
      await pg.isHidden('#mp-find') && !(await pg.$('.leaflet-tooltip')), await pg.getAttribute('#mp-apple', 'href'));
    check('…and the note in its corner: the location may not be precise (|M1743)', (await pg.textContent('#mp-map .map-note')) === 'Location may not be precise: placed from the agenda\'s address or description.' &&
      await pg.isVisible('#mp-map .map-note'), await pg.textContent('#mp-map .map-note'));
    await wallMapCheck();
    await shot(pg, '8-map-public');
    await pg.click('#mp-sheds');
    await pg.waitForSelector('#mp-shed:not([hidden])');
    await pg.waitForSelector('.shed-name');
    check('signed out, Watersheds on: the line names the pin\'s watershed, and the name is on the map', /^In the Galbraith Mill Creek-Coosa River watershed/.test(await pg.textContent('#mp-shed')) &&
      (await pg.$$eval('.shed-name', es => es.map(e => e.textContent))).includes('Galbraith Mill Creek-Coosa River'), await pg.$$eval('.shed-name', es => es.map(e => e.textContent)));
    check('…kept on this phone for the next map', (await pg.evaluate(() => localStorage.getItem('mcew-sheds-on'))) === '1', null);
    check('on a phone, with the watersheds on, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '9-map-sheds');
    await pg.click('#mp-shed a');
    await pg.waitForSelector('.shed-info h2');
    check('Explore this watershed: the map closes, and the explorer opens at the pin\'s watershed', (await pg.evaluate(() => location.hash)) === '#/watersheds/031502010104' &&
      (await pg.textContent('.shed-info h2')) === 'Galbraith Mill Creek-Coosa River' && await pg.isHidden('#mapsheet'), await pg.evaluate(() => location.hash));
    const flows = await pg.$$eval('.shed-info p', ps => ps.map(p => p.textContent));
    check('…where the rivers meet (|Q1057 (b)), its size and code, its larger watersheds, what it flows into, and on to the Gulf',
      flows[0] === 'Where the Coosa and Tallapoosa rivers meet, and the Alabama River begins.' && flows[1] === '29,394 acres · HUC-12 031502010104' &&
      flows[2] === 'Larger watersheds: Mortar Creek-Alabama River, then Upper Alabama.' && flows[3] === 'Flows into: Jackson Lake-Alabama River.' &&
      flows[4] === 'Then on to: Middle Alabama → Lower Alabama → Mobile-Tensaw → Mobile Bay → the Gulf.', flows);
    check('the line under the map names the watershed picked, and nothing scrolled to it (|C1329)', (await pg.textContent('#ex-map + p')) === 'Galbraith Mill Creek-Coosa River: its details are below the map.' &&
      (await pg.evaluate(() => scrollY)) === 0, [await pg.textContent('#ex-map + p'), await pg.evaluate(() => scrollY)]);
    await pg.waitForSelector('#ex-map .map-note:not([hidden])');
    check('the note, on the watersheds page\'s map with its pinned items (|M1743)', (await pg.textContent('#ex-map .map-note')) === 'Pins may not be precise: each was placed from the agenda\'s address or description.', await pg.textContent('#ex-map .map-note'));
    check('the two USGS spellings corrected (|Q1055 (b))', (await pg.evaluate(() => [MCEWSheds.byCode('031502010302').properties.name, MCEWSheds.about(MCEWSheds.byCode('031502010501')).larger[0]].join('|'))) ===
      'Little Sandy Creek|Tallawassee Creek-Alabama River', null);
    await pg.waitForSelector('.shed-info .mrow');
    const here = await pg.$$eval('.shed-info .mrow', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim() + ' ' + r.getAttribute('href')));
    check('…and the agenda item with an approved pin in it: item 7, linked to it (|Q1053 (b))', here.length === 1 && /^CC Item 7 · RZ-2026-015 Tue, Dec 1 · City Council Rezone from FH to M-3/.test(here[0]) &&
      here[0].endsWith('#/m/2026-12-01/city-council/7'), here);
    check('on a phone, the explorer doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '10-explorer');
    await pg.click('.shed-info .flow a');
    await pg.waitForFunction(() => document.querySelector('.shed-info h2').textContent === 'Jackson Lake-Alabama River');
    check('Flows into, tapped: that watershed, which has no pinned item yet, and the address follows', (await pg.evaluate(() => location.hash)) === '#/watersheds/031502010105' &&
      /None yet: no agenda item in this watershed has a public pin\./.test(await pg.textContent('.shed-info')), await pg.textContent('.shed-info'));
    const n = searched.length;
    await pg.fill('.find input', '36104');
    await pg.click('.find .btn');
    await pg.waitForSelector('.results .btn');
    check('a zip code is searched as one, around the watersheds', /postalcode=36104/.test(searched[n]) && !/[?&]q=/.test(searched[n]) && /viewbox=-86\.59,32\.55,-85\.85,31\.83/.test(searched[n]) && /bounded=1/.test(searched[n]), searched[n]);
    const mapTop = () => pg.$eval('#ex-map', e => Math.round(e.getBoundingClientRect().top));
    await pg.evaluate(() => window.scrollTo(0, 120));
    const topBefore = await mapTop();
    await pg.click('.results .btn');
    await pg.waitForFunction(() => document.querySelector('.shed-info h2').textContent === 'Galbraith Mill Creek-Coosa River');
    const topAfter = await mapTop();
    check('…a result: marked on the map, and its watershed picked', !!(await pg.$('#ex-map .leaflet-marker-icon[title="Found"]')), null);
    check('…and the map stays where it was on the screen as the results close above it (|C1329)', Math.abs(topAfter - topBefore) <= 1, [topBefore, topAfter]);
    await pg.click('.leaflet-mcewDots-pane path');
    await pg.waitForSelector('.leaflet-popup-content .mrow');
    check('the dot of a pinned item, tapped: which item it is', /Item 7 · RZ-2026-015/.test(await pg.textContent('.leaflet-popup-content')), await pg.textContent('.leaflet-popup-content'));
    await shot(pg, '11-explorer-found');
    await pg.click('.leaflet-popup-content .mrow');
    await pg.waitForSelector('.item.flash');
    check('…its link: the meeting, at item 7, lit up, with its comments still closed', (await pg.getAttribute('.item.flash', 'id')) === it7.slice(1) && !(await pg.$(it7 + ' .composer')), await pg.getAttribute('.item.flash', 'id'));
    await pg.goto(SITE + '#/watersheds');
    await pg.waitForSelector('.leaflet-mcewSheds-pane path');
    await pg.fill('.find input', 'Faraway');
    await pg.click('.find .btn');
    await pg.waitForSelector('.results .btn');
    check('an address is searched as words', /q=Faraway/.test(searched[searched.length - 1]), searched[searched.length - 1]);
    await pg.click('.results .btn');
    await pg.waitForFunction(() => /outside the 37/.test((document.querySelector('.shed-info') || {}).textContent || ''));
    check('…a place outside them all says so', (await pg.textContent('.shed-info')) === 'That place is outside the 37 watersheds on this map.', await pg.textContent('.shed-info'));
    await pg.goto(SITE + '#/watersheds/999999999999');
    await pg.waitForSelector('#toast.show');
    check('a watershed that isn\'t on the map says so', (await pg.textContent('#toast')) === 'That watershed isn\'t on this map.', await pg.textContent('#toast'));
    await pg.goto(SITE + '#/');
    await pg.waitForSelector('.grid .chip');
    await pg.click('.explore a');
    await pg.waitForSelector('.leaflet-mcewSheds-pane path');
    await pg.waitForSelector('.leaflet-mcewDots-pane path');
    const start = [await pg.evaluate(() => location.hash), (await pg.$$('#ex-map .leaflet-mcewSheds-pane path')).length, await pg.isHidden('.shed-info'), (await pg.$$('.leaflet-mcewDots-pane path')).length];
    check('the chip on the calendar opens the explorer: the 37 watersheds and the one pinned item, nothing picked yet', start.join() === '#/watersheds,37,true,1', start);
    await shot(pg, '12-explorer-start');
    await pg.click('.back');
    await pg.waitForSelector('.grid .chip');
    check('← The calendar goes back', (await pg.evaluate(() => location.hash)) === '#/', null);
    check('the watersheds came from the site\'s own file, once a visit', fetchedSheds.length - shedsBefore === 1 && /watersheds\.json\?v=1$/.test(fetchedSheds[shedsBefore]), fetchedSheds);
    check('signed out: no page errors', errs.length === 0, errs);
    await ctx.close();

    // A report email's link, opened signed out (|S9-P25): the sign-in prompt, then the comment, lit up.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(link);
    await pg.waitForSelector(it7 + ' .wall');
    check('a report link signed out: the sign-in prompt where the comment would be', !(await pg.$('.comment')), null);
    check('…words only: no button in it, the Sign in at the top right is the way in (your Dec 9 note)', !(await pg.$(it7 + ' .wall .btn')) && (await pg.textContent('#who .btn')) === 'Sign in', null);
    await pg.click('#who .btn');
    await pg.fill('#si-email', 'ana@example.org'); await pg.click('#si-go');
    await pg.waitForSelector('#si-code-row:not([hidden])');
    await pg.fill('#si-code', g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1]); await pg.click('#si-go');
    await pg.waitForSelector('.comment.flash');
    check('…signed in: the comments, with the reported one lit up', /The trucks would pass the school\./.test(await pg.textContent('.comment.flash')) && /Ana A\./.test(await pg.textContent('#who')), await pg.textContent('#who'));
    check('the report link: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Documents (|S9-P25): nothing for visitors; a member shares; an admin approves, adds a big file by hand, and places.
    let later = NOW;   // the stand-in's clock moves on 16 minutes a sign-in, past the limit of 3 codes in 15 minutes
    let signInVeil = null;
    const signIn = async (pg, email) => {
      g.__clock(later += 16 * 6e4);
      await pg.click('#who .btn');
      await pg.fill('#si-email', email);
      if (!signInVeil) {   // the first time: Send code dims the screen while it waits (|S0-U40)
        slow = 800; await pg.click('#si-go');
        await pg.waitForSelector('.working-veil:not([hidden])');
        signInVeil = await pg.textContent('.working-veil');
        await pg.waitForSelector('.working-veil', { state: 'hidden' }); slow = 0;
        check('signing in: Send code dims and blurs the screen with "Sending the code…" while it waits', signInVeil === 'Sending the code…', signInVeil);
      } else await pg.click('#si-go');
      await pg.waitForSelector('#si-code-row:not([hidden])');
      await pg.fill('#si-code', g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1]); await pg.click('#si-go');
      await pg.waitForSelector('#signin', { state: 'hidden' });
    };
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .talk');
    check('a visitor: no 📄 on an agenda item', !(await pg.$('.docs-btn')), null);
    await pg.goto(SITE + '#/'); await pg.waitForSelector('.grid .chip');
    check('…no Documents library at the foot of the calendar', !(await pg.$('.docs-chip')), null);
    await pg.goto(SITE + '#/watersheds/031502010104'); await pg.waitForSelector('.shed-info .mrow');
    check('…and no Documents under a watershed', !/Documents/.test(await pg.textContent('.shed-info')), await pg.textContent('.shed-info'));
    await pg.goto(SITE + '#/documents'); await pg.waitForSelector('.card h1');
    check('…the Library\'s own address says to sign in, and shows nothing', /Sign in to see the documents\./.test(await pg.textContent('#view')) && !(await pg.$('.doc')), await pg.textContent('#view'));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/'); await pg.waitForSelector('.grid .chip');
    check('a member: Documents library at the foot of the calendar, beside the watersheds', (await pg.$$eval('.explore a', as => as.map(a => a.textContent).join('|'))) === 'Explore Montgomery Area Watersheds|Documents library', null);
    check('…and no Read in an agenda (|S9-P32)', !(await pg.$('[data-guide="read-agenda"]')), null);
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .docs-btn');
    check('…📄 on each agenda item, named Documents for a screen reader', (await pg.textContent(it7 + ' .docs-btn')) === '📄' && (await pg.getAttribute(it7 + ' .docs-btn', 'aria-label')) === 'Documents', await pg.textContent(it7 + ' .docs-btn'));
    await pg.click(it7 + ' .docs-btn');
    await pg.waitForSelector(it7 + ' .docs .btn');
    check('…none yet, and Add a document', /No documents here yet\./.test(await pg.textContent(it7 + ' .docs')), await pg.textContent(it7 + ' .docs'));
    await pg.click(it7 + ' .docs .btn >> text=Add a document');
    await pg.waitForSelector('#docsheet:not([hidden])');
    await pg.waitForFunction(() => document.getElementById('doc-shed').options.length > 30);
    check('the sheet: the file, the 20 MB line, and the item as its first place', (await pg.textContent('#doc-limit')) === '20 MB limit. For a larger file, email it, or a link to it, to helpabrotherout.319@gmail.com, and an admin will add it.' &&
      (await pg.textContent('#doc-places')).startsWith('CC Tue, Dec 1 · Item 7') && await pg.isVisible('#doc-file'), await pg.textContent('#doc-places'));
    await pg.setInputFiles('#doc-file', { name: 'huge.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(21 * 1024 * 1024, 1) });
    await pg.click('#doc-go');
    check('over 20 MB: refused before it\'s sent, saying where to send it', /over 20 MB\. For a larger file, email it/.test(await pg.textContent('#doc-err')), await pg.textContent('#doc-err'));
    await pg.setInputFiles('#doc-file', { name: 'Truck route.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a truck route') });
    check('…choosing another file clears that', (await pg.textContent('#doc-err')) === '', await pg.textContent('#doc-err'));
    await pg.fill('#doc-title', 'The truck route');
    await pg.fill('#doc-note', 'From the hearing on Dec 1. The route runs past the school on Fleming Road and the creek crossing, both named in the staff report, page 4.');
    await pg.selectOption('#doc-shed', '031502010310');
    await pg.fill('#doc-item-q', 'warehouse');
    await pg.waitForSelector('#doc-item-results .btn');
    await pg.click('#doc-item-results .btn');
    const placesNow = await pg.$$eval('#doc-places .place', ps => ps.map(p => p.firstChild.textContent.trim()));
    check('…more places: a watershed from the list, an agenda item by search', placesNow.join(' | ') === 'CC Tue, Dec 1 · Item 7 | Caney Branch-Catoma Creek watershed | PC Thu, Dec 10 · Item 1', placesNow);
    await shot(pg, '14-doc-sheet');
    check('on a phone, the sheet doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await pg.click('#doc-go');
    await pg.waitForSelector('#docsheet', { state: 'hidden' });
    await pg.waitForSelector(it7 + ' .doc');
    check('Share: "Shared. An admin will look at it before others see it.", and it shows to her as waiting', (await pg.textContent('#toast')) === 'Shared. An admin will look at it before others see it.' &&
      /Waiting for an admin to approve it: only you and the admins can see it\./.test(await pg.textContent(it7 + ' .doc')), await pg.textContent(it7 + ' .doc'));
    check('…the admins got an email', g.__mail[g.__mail.length - 1].subject === 'MCEW: a document is waiting for approval', null);
    check('…her one button on it, while it waits, says Remove (|S0-U21)', (await pg.$$eval(it7 + ' .doc .c-acts .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Remove',
      await pg.$$eval(it7 + ' .doc .c-acts .btn', bs => bs.map(x => x.textContent)));
    check('a member: no errors', errs.length === 0, errs);
    await ctx.close();

    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'owner@example.org');
    // Preview as an archivist (|M1794): the guide's page, for an admin, with its list of spots and actions.
    await pg.goto(SITE + '#/guide/Archivist');
    await pg.waitForSelector('.guide-step');
    check('an admin, the guide\'s page: Take the tour, Take it as an archivist, when it starts by itself, and the spots and actions for the Guides tab, fourteen steps',
      (await pg.$$eval('.guide .btn', bs => bs.map(b => b.textContent).join('|'))) === 'Take the tour|Take it as an archivist' && /^It starts by itself once for each person/.test(await pg.textContent('.guide p.muted')) &&
      /item-more: An item's ⋯/.test(await pg.textContent('.guide-ref')) && /open:note-box/.test(await pg.textContent('.guide-ref')) && /opening-line: A line of the opening/.test(await pg.textContent('.guide-ref')) && (await pg.$$('.guide-step')).length === 14, null);
    const viewsBefore = JSON.stringify(Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets['Guide views'].data);
    await pg.click('.guide .btn >> text=Take it as an archivist');
    await pg.waitForFunction(() => { const t = document.getElementById('tour'); return t && !t.classList.contains('busy'); });
    check('…Take it as an archivist: the tour as an archivist has it, thirteen steps', (await pg.textContent('#tour .tour-count')) === 'Archivist guide · 1 / 13', await pg.textContent('#tour .tour-count'));
    await pg.click('#tour .tour-x');
    await pg.waitForFunction(() => !document.getElementById('tour'));
    await pg.waitForFunction(() => true);
    check('…and a preview isn\'t kept as seen', JSON.stringify(Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets['Guide views'].data) === viewsBefore, null);
    // Read in an agenda, for an admin (|S9-P32): and Bring in from the tracker, until the Deploy.
    await pg.goto(SITE + '#/agenda');
    await pg.waitForSelector('.reader textarea');
    await pg.click('button >> text=Bring in from the tracker');
    await pg.waitForFunction(() => /Nothing new in the tracker\.|Brought in/.test(document.getElementById('toast').textContent));
    check('an admin: Read in an agenda has Bring in from the tracker, and nothing new is there', (await pg.textContent('#toast')) === 'Nothing new in the tracker.', await pg.textContent('#toast'));
    await pg.goto(SITE + '#/documents');
    await pg.waitForSelector('.doc.waiting');
    check('the Library, for an admin: one waiting for approval, and the steps for a file over 20 MB', /Waiting for approval \(1\)/.test(await pg.textContent('#view')) &&
      (await pg.$$eval('.steps li', ls => ls.map(l => l.textContent)))[0] === 'In Google Drive, put it in MCEW Documents › Waiting for approval.', await pg.textContent('#view'));
    await pg.click('.doc.waiting .btn >> text=Approve…');
    await pg.waitForSelector('#docsheet:not([hidden])');
    await pg.check('#doc-library');
    await pg.click('#doc-approve');
    await pg.waitForSelector('#docsheet', { state: 'hidden' });
    await pg.waitForFunction(() => !document.querySelector('.doc.waiting'));
    const libText = await pg.textContent('#view');
    check('Approve, with the Library added: "Approved: members can see it now.", listed with its four places', (await pg.textContent('#toast')) === 'Approved: members can see it now.' &&
      /The truck route/.test(libText) && /CC Tue, Dec 1 · Item 7/.test(libText) && /Caney Branch-Catoma Creek watershed/.test(libText) && /PC Thu, Dec 10 · Item 1/.test(libText) && /The Library/.test(libText), libText);
    const wf = Object.values(g.DriveApp.__folders).find(f => f.name === 'Waiting for approval');
    wf.createFile(g.Utilities.newBlob([1, 2, 3], 'application/pdf', 'Galbraith Mill WMP.pdf'));
    await pg.reload();
    await pg.waitForSelector('.doc.stray .btn >> text=Add');
    const strayBox = await pg.$eval('.doc.stray .doc-title', e => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), text: e.textContent }; });
    check('a file put in Drive by hand: under Waiting for approval, counted, laid out like the others, with Add (your Dec 9 notes)', strayBox.text === 'Galbraith Mill WMP.pdf' && strayBox.w > 120 && strayBox.h < 30 &&
      /Waiting for approval \(1\)/.test(await pg.textContent('#view')) && (await pg.textContent('.doc.stray .doc-wait')) === 'Put in Drive by hand: not on the site yet' &&
      !/In Drive, not on the site yet/.test(await pg.textContent('#view')), strayBox);
    await shot(pg, '15c-stray');
    await pg.click('.doc.stray .btn >> text=Add');
    await pg.waitForSelector('#docsheet:not([hidden])');
    await pg.waitForFunction(() => document.getElementById('doc-shed').options.length > 30);
    await pg.fill('#doc-title', 'Galbraith Mill Watershed Management Plan');
    await pg.selectOption('#doc-shed', '031502010104');
    await pg.click('#doc-go');
    await pg.waitForSelector('#docsheet', { state: 'hidden' });
    await pg.waitForFunction(() => /Galbraith Mill Watershed Management Plan/.test(document.getElementById('view').textContent));
    check('a file put in Drive by hand: Add, a place, Add and approve: "Added and approved."', (await pg.textContent('#toast')) === 'Added and approved.' && /Nothing waiting\./.test(await pg.textContent('#view')), await pg.textContent('#toast'));
    // The Library's tools (your Dec 9 ask): search, sort, a watershed filter.
    check('the Library: two documents, newest first', (await pg.textContent('.lib-count')) === '2 documents.' &&
      (await pg.$$eval('.lib-tools + .lib-count + div .doc-title', ts => ts.map(t => t.textContent))).join(' | ') === 'Galbraith Mill Watershed Management Plan | The truck route', null);
    await pg.fill('.lib-tools input', 'school');
    check('…search finds the note\'s words: 1 of 2', (await pg.textContent('.lib-count')) === '1 of 2 documents.', await pg.textContent('.lib-count'));
    await pg.fill('.lib-tools input', '');
    await pg.selectOption('.lib-tools select >> nth=0', 'az');
    check('…sorted A to Z', (await pg.$$eval('.lib-tools + .lib-count + div .doc-title', ts => ts.map(t => t.textContent))).join(' | ') === 'Galbraith Mill Watershed Management Plan | The truck route', null);
    check('…the filter lists the places in use: the Library, each watershed and each agenda item, under their names (|C1495)',
      (await pg.$$eval('.lib-tools select >> nth=1', () => null).catch(() => null), true) && (await pg.$$eval('.lib-tools select:nth-of-type(2) optgroup', gs => gs.map(g => g.label).join('|'))).split('|').every(l => ['The Library', 'Cases and grants', 'Watersheds', 'Agenda items'].includes(l)) &&
      (await pg.$eval('.lib-tools select:nth-of-type(2) option', o => o.textContent)) === 'Everywhere', await pg.$$eval('.lib-tools select:nth-of-type(2) optgroup', gs => gs.map(g => g.label)));
    await pg.selectOption('.lib-tools select >> nth=1', 'shed:031502010310');
    check('…filtered to Caney Branch-Catoma Creek: the truck route alone', (await pg.$$eval('.lib-tools + .lib-count + div .doc-title', ts => ts.map(t => t.textContent))).join(' | ') === 'The truck route', null);
    await shot(pg, '15-library-admin');
    // View as a member (your Dec 9 note): the admin's buttons gone, until switched back.
    await pg.click('button >> text=View as a member');
    await pg.waitForSelector('button >> text=Admin view');
    check('View as a member: no admin\'s section, no Places or Remove, and the top says so', !/Waiting for approval/.test(await pg.textContent('#view')) && !(await pg.$('.doc .btn >> text=Places')) &&
      /MCEW Admin · as a member/.test(await pg.textContent('#who')) && !/Invite/.test(await pg.textContent('#who')), await pg.textContent('#who'));
    await shot(pg, '15b-as-member');
    await pg.goto(SITE + '#/');
    await pg.waitForSelector('#pills a');
    check('…and on the calendar, no Archivist guide among the pills (|S9-U31)', !(await pg.$('#pills .guide-chip')), await pg.textContent('#pills'));
    await pg.goto(SITE + '#/documents');
    await pg.waitForSelector('#who .btn >> text=Admin view');
    await pg.click('#who .btn >> text=Admin view');
    await pg.waitForSelector('.doc .btn >> text=Places');
    check('…and Admin view brings them back', /MCEW Admin · admin/.test(await pg.textContent('#who')) && /Waiting for approval/.test(await pg.textContent('#view')), null);
    check('on a phone, the Library doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    check('an admin: no errors', errs.length === 0, errs);
    await ctx.close();

    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .docs-btn');
    check('a member: item 7 counts two documents, its own and its watershed\'s', (await pg.textContent(it7 + ' .docs-btn')) === '📄 2', await pg.textContent(it7 + ' .docs-btn'));
    await pg.click(it7 + ' .docs-btn');
    await pg.waitForSelector(it7 + ' .doc a');
    check('the documents open in their own drawer, headed Documents (your Dec 9 note)', (await pg.textContent(it7 + ' .docs .docs-head')) === 'Documents' &&
      (await pg.$eval(it7 + ' .docs', e => getComputedStyle(e).borderLeftStyle)) === 'solid', null);
    await pg.waitForFunction(s => [...document.querySelectorAll(s + ' .doc-thumb img')].length === 2 && [...document.querySelectorAll(s + ' .doc-thumb img')].every(i => i.complete && i.naturalWidth > 0), it7);
    check('…each with a picture of its first page, from Drive', (await pg.$$eval(it7 + ' .doc-thumb img', is => is.every(i => /^https:\/\/drive\.google\.com\/thumbnail\?id=X\d+&sz=w200$/.test(i.src)))), await pg.$$eval(it7 + ' .doc-thumb img', is => is.map(i => i.src)));
    const clampH = await pg.$eval(it7 + ' .doc-note.clamp', e => e.clientHeight);
    check('…a long note cut to two lines, with "read more…" in italics', clampH > 0 && clampH < 60 && (await pg.$eval(it7 + ' .read-more em', e => e.textContent)) === 'read more…', clampH);
    await pg.click(it7 + ' .read-more');
    const afterTap = await pg.evaluate(s => ({ clamp: document.querySelectorAll(s + ' .doc-note.clamp').length, more: document.querySelectorAll(s + ' .read-more').length,
      notes: [...document.querySelectorAll(s + ' .doc-note')].map(n => n.textContent.slice(-12)) }), it7);
    check('…and a tap shows it all', afterTap.clamp === 0 && afterTap.more === 0 && afterTap.notes.some(t => /page 4\.$/.test(t)), afterTap);
    const rows7 = await pg.$$eval(it7 + ' .doc', ds => ds.map(d => d.innerText.replace(/\s+/g, ' ')));
    check('…the watershed\'s plan says where it\'s from; each opens from its link', rows7.some(t => /Galbraith Mill Watershed Management Plan .*From its watershed, Galbraith Mill Creek-Coosa River/.test(t)) && rows7.some(t => /^The truck route/.test(t)) &&
      (await pg.$$eval(it7 + ' .doc a', as => as.every(a => a.href.startsWith('https://drive.google.com/file/d/') && a.target === '_blank'))), rows7);
    await shot(pg, '16-item-docs');
    await pg.goto(SITE + '#/watersheds/031502010104');
    await pg.waitForSelector('.shed-info .docs .doc');
    check('…and under the watershed on the map page, its Documents', /Galbraith Mill Watershed Management Plan/.test(await pg.textContent('.shed-info .docs')), await pg.textContent('.shed-info .docs'));
    check('a member, after: no errors', errs.length === 0, errs);
    await ctx.close();

    // The Archivist (Dec 12, 2026): Record result and Report live in ⋯ (your |C1350), and Reporting live, for members only.
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .talk');
    check('a member: no Record result or Report live, and no Reporting live while there are no notes', !(await pg.$('.menu .btn >> text=Record result')) && !(await pg.$('.menu .btn >> text=Report live')) &&
      !(await pg.isVisible(it7 + ' .live')), null);
    await ctx.close();
    const accounts = Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Accounts.data;
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Archivist';
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    // The Archivist guide's tour (|S9-U31, Coalition Builder's pattern from MoCiSN, |M1794): it starts by itself the first time she has the role.
    const tourStep = async n => { await pg.waitForFunction(n => { const t = document.getElementById('tour'); return t && !t.classList.contains('busy') && !t.classList.contains('waiting') && t.querySelector('.tour-count').textContent.endsWith(' ' + n + ' / 13'); }, n); await pg.waitForTimeout(150); };
    const onSpot = name => pg.evaluate(name => {
      const t = document.getElementById('tour'), h = t.querySelector('.tour-hole').getBoundingClientRect(), c = t.querySelector('.tour-card').getBoundingClientRect();
      const s = [...document.querySelectorAll('[data-guide="' + name + '"]')].find(e => { const r = e.getBoundingClientRect(); return r.width || r.height; });
      const r = s && s.getBoundingClientRect(), vw = document.documentElement.clientWidth;
      return { head: t.querySelector('h2').textContent, on: !!r && !t.classList.contains('centred') && Math.abs(h.left - (r.left - 6)) < 2 && Math.abs(h.top - (r.top - 6)) < 2 && Math.abs(h.width - (r.width + 12)) < 2,
        // On screen, and clear of the lit spot (|C1389): the card covers nothing it points at.
        cardIn: c.left >= 0 && c.right <= vw && c.top >= 0 && c.bottom <= innerHeight && (c.bottom <= h.top + 1 || c.top >= h.bottom - 1 || c.right <= h.left + 1 || c.left >= h.right - 1),
        hash: location.hash, rects: { hole: [h.top, h.bottom, h.left, h.right].map(Math.round), card: [c.top, c.bottom, c.left, c.right].map(Math.round), spot: r && [r.top, r.bottom, r.left, r.right].map(Math.round), vh: innerHeight, sy: Math.round(scrollY), docH: document.documentElement.scrollHeight } };
    }, name);
    const tourNext = async n => { await pg.click('#tour .tour-row .primary'); await tourStep(n); };
    await tourStep(1);
    const tourLook = await pg.$eval('#tour .tour-card', c => { const cs = getComputedStyle(c); return cs.backgroundColor + '|' + cs.boxShadow; });
    check('the tour\'s card is amber, its own color, with an amber ring, so it never reads as one of the page\'s cards', /^rgb\(254, 243, 199\)\|rgb\(245, 158, 11\) 0px 0px 0px 2px/.test(tourLook), tourLook);
    check('an archivist\'s first sign-in: the Archivist guide\'s tour starts by itself, thirteen steps, the first in the middle', (await pg.textContent('#tour .tour-count')) === 'Archivist guide · 1 / 13' &&
      (await pg.textContent('#tour h2')) === 'Welcome, archivist' && await pg.evaluate(() => document.getElementById('tour').classList.contains('centred')) && (await pg.textContent('#tour .tour-row')) === 'SkipNext', null);
    await tourNext(2);
    let at = await onSpot('guide-pill');
    check('Next: "This guide, any time", the spotlight on her Archivist guide pill', at.head === 'This guide, any time' && at.on && at.cardIn, at);
    // The meeting's heading and its opening (Dec 22): the sessions, the prayer's line, Meeting notes, and the minutes' card.
    await tourNext(3);
    at = await onSpot('session-times');
    check('…"The meeting\'s sessions": it opens the latest meeting with an agenda, the spotlight on its sessions in the heading', at.head === 'The meeting\'s sessions' && at.on && at.cardIn && /^#\/m\//.test(at.hash), at);
    await tourNext(4);
    at = await onSpot('opening-line');
    check('…"The prayer": on the prayer\'s line in the heading', at.head === 'The prayer' && at.on && at.cardIn, at);
    await tourNext(5);
    at = await onSpot('meeting-notes');
    check('…"Meeting notes": on the Meeting notes line', at.head === 'Meeting notes' && at.on && at.cardIn, at);
    await tourNext(6);
    at = await onSpot('opening');
    check('…"The minutes": on the minutes\' card, before item 1', at.head === 'The minutes' && at.on && at.cardIn, at);
    await tourNext(7);
    at = await onSpot('item');
    check('…"An agenda item": the spotlight on its first item', at.head === 'An agenda item' && at.on && at.cardIn, at);
    await tourNext(8);
    at = await onSpot('item-more');
    check('…"Your tools": on the item\'s ⋯', at.head === 'Your tools' && at.on && at.cardIn, at);
    await tourNext(9);
    at = await onSpot('menu-result');
    check('…"Record a result": ⋯ opened, the spotlight on Record result, the card on screen', at.head === 'Record a result' && at.on && at.cardIn && (await pg.$$('#tour li')).length === 2, at);
    await tourNext(10);
    at = await onSpot('menu-live');
    check('…"Report live": on Report live, the menu still open', at.head === 'Report live' && at.on && at.cardIn, at);
    await tourNext(11);
    at = await onSpot('live-time');
    check('…"A note\'s day and time": the note box opened, the spotlight on its day and time', at.head === 'A note\'s day and time' && at.on && at.cardIn, at);
    check('…and the box isn\'t focused, so a phone\'s keyboard doesn\'t come up and throw the tour off (|C1483)', await pg.evaluate(() => !document.activeElement || !/^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName)), await pg.evaluate(() => document.activeElement && document.activeElement.tagName));
    await shot(pg, '23-tour');
    await tourNext(12);
    at = await onSpot('speakers');
    check('…"Who\'s speaking": on the speaker buttons over the box', at.head === 'Who\'s speaking' && at.on && at.cardIn, at);
    await tourNext(13);
    check('…the last step says Done, and Back goes back', (await pg.textContent('#tour h2')) === 'Change or remove a note' && (await pg.textContent('#tour .tour-row')) === 'BackDone', null);
    await pg.click('#tour .tour-row .btn:not(.primary)'); await tourStep(12);
    await tourNext(13);
    await pg.click('#tour .tour-row .primary');
    await pg.waitForFunction(() => !document.getElementById('tour'));
    await pg.waitForFunction(() => true);
    const anaId = accounts.find(r => r[1] === 'ana@example.org')[0];
    check('Done: the tour closes, the note box it opened closes, and she\'s kept as Finished', !(await pg.$('[data-guide="live-cancel"]')) &&
      views().some(r => r[0] === anaId && r[1] === 'Archivist' && r[3] === 'Finished'), views());
    await pg.reload(); await pg.waitForSelector(it7 + ' .talk'); await pg.waitForTimeout(1200);
    check('…and on a reload it doesn\'t start again', !(await pg.$('#tour')), null);
    // The Archivist guide's page: a pill under the calendar, Take the tour, and its steps to read, from the Guides tab.
    await pg.goto(SITE + '#/');
    await pg.waitForSelector('#pills .guide-chip');
    check('an archivist: "Archivist guide" among the pills, after the watersheds and the Documents library (|S9-U31)',
      (await pg.$$eval('#pills a', as => as.map(a => a.textContent).join('|'))) === 'Explore Montgomery Area Watersheds|Documents library|Archivist guide', await pg.textContent('#pills'));
    await pg.click('#pills .guide-chip');
    await pg.waitForSelector('.guide-step');
    const gSteps = await pg.$$eval('.guide-step', cs => cs.map(c => [c.querySelector('h2').textContent, c.querySelectorAll('li').length]));
    check('…its page: Take the tour, its thirteen steps to read, without the admins\' step or their list of spots',
      gSteps.length === 13 && gSteps[0][0] === '1. Welcome, archivist' && gSteps[8][0] === '9. Record a result' && gSteps[8][1] === 2 && !(await pg.$('.guide-ref')) &&
      (await pg.$$eval('.guide .btn', bs => bs.map(b => b.textContent).join('|'))) === 'Take the tour' && (await pg.evaluate(() => location.hash)) === '#/guide/Archivist', gSteps);
    await pg.click('.guide .btn >> text=Take the tour');
    await tourStep(1);
    await pg.keyboard.press('Escape');
    await pg.waitForFunction(() => !document.getElementById('tour'));
    await pg.waitForFunction(() => true);
    check('…Take the tour replays it; Escape closes it, and Finished stands', views().find(r => r[0] === anaId)[3] === 'Finished', views());
    // Round 3 (|C1389): words made longer, as an admin might write them, and the card still covers nothing it points at, on a phone;
    // and while the meeting loads, the card says so on the dimmed page.
    const gRows3 = Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Guides.data, gText3 = gRows3.map(r => r[4]);
    gRows3.slice(1).forEach(r => { r[4] = r[4] + '\n' + 'These words were made longer, the way an admin might write them, to see that the card keeps clear of what it points at. '.repeat(2); });
    await pg.goto(SITE + '#/guide/Archivist'); await pg.reload(); await pg.waitForSelector('.guide-step');
    await pg.click('.guide .btn >> text=Take the tour');
    await tourStep(1);
    await tourNext(2);
    const longAt = [await onSpot('guide-pill')];
    slow = 1200;
    await pg.click('#tour .tour-row .primary');
    await pg.waitForSelector('#tour .tour-wait');
    const waitSaid = await pg.evaluate(() => ({ say: document.querySelector('#tour .tour-wait').textContent, head: document.querySelector('#tour h2').textContent,
      centred: document.getElementById('tour').classList.contains('centred') }));
    await shot(pg, '26-tour-waiting');
    await tourStep(3);
    slow = 0;
    check('while the meeting loads, the dimmed page says "Opening the meeting…" under the step\'s heading', waitSaid.say === 'Opening the meeting…' && waitSaid.head === 'The meeting\'s sessions' && waitSaid.centred, waitSaid);
    longAt.push(await onSpot('session-times'));
    for (const [n, name] of [[4, 'opening-line'], [5, 'meeting-notes'], [6, 'opening'], [7, 'item'], [8, 'item-more'], [9, 'menu-result'], [10, 'menu-live'], [11, 'live-time'], [12, 'speakers']]) { await tourNext(n); longAt.push(await onSpot(name)); }
    await shot(pg, '27-tour-long');
    check('with longer words, every step\'s card is on screen and covers nothing it points at', longAt.every(x => x.on && x.cardIn), longAt.filter(x => !(x.on && x.cardIn)).map(x => [x.head, x.on, x.cardIn, x.rects]));
    await pg.keyboard.press('Escape');
    await pg.waitForFunction(() => !document.getElementById('tour'));
    gRows3.forEach((r, i) => { r[4] = gText3[i]; });
    await pg.goto(SITE + '#/guide/Archivist'); await pg.waitForSelector('.guide-step');
    check('on a phone, the guide doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '22-guide');
    const gRows = Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Guides.data, gWas = gRows.find(r => r[3] === 'Report live')[4];
    gRows.find(r => r[3] === 'Report live')[4] = 'Edited in the Sheet, with no new code.';
    await pg.reload();
    await pg.waitForSelector('.guide-step');
    check('…edited in the Guides tab, the guide reads the new words on a reload', /Edited in the Sheet, with no new code\./.test(await pg.textContent('#view')), null);
    gRows.find(r => r[3] === 'Report live')[4] = gWas;
    // Read in an agenda (|S9-P32): the tracker's reader, on the site, for an archivist; pasted with its numbered lists.
    await pg.goto(SITE + '#/');
    await pg.waitForSelector('[data-guide="read-agenda"]');
    await pg.click('[data-guide="read-agenda"]');
    await pg.waitForSelector('.reader textarea');
    const agendaHtml = '<p>CITY COUNCIL</p><p>REGULAR MEETING</p><p>Tuesday, January 6, 2027</p><p>CONSENT AGENDA</p><ol><li>Resolution approving the paving of Example Lane.</li></ol>' +
      '<p>OLD BUSINESS</p><ol start="2"><li>RZ-2026-099: a rezoning request of Example Holdings LLC for property located at 200 Test Avenue from an R-1 to a B-2 Zoning District.</li></ol>' +
      '<p>NEW BUSINESS</p><ol start="3"><li>DP-2027-001: a development plan for property located at 300 Sample Road.</li></ol><p>COUNCIL AS A COMMITTEE</p>';
    await pg.evaluate(html => { const ta = document.querySelector('.reader textarea'), dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', 'no numbers here');
      ta.focus(); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, agendaHtml);
    check('a paste keeps its list numbers: Old Business\'s list starts at 2, New Business\'s at 3', /^2\. RZ-2026-099/m.test(await pg.inputValue('.reader textarea')) && /^3\. DP-2027-001/m.test(await pg.inputValue('.reader textarea')), await pg.inputValue('.reader textarea'));
    await pg.click('.reader button >> text=Read it');
    await pg.waitForSelector('.reader-items li');
    const readOut = await pg.evaluate(() => ({ note: document.querySelector('.reader-note').textContent, body: document.querySelector('.reader-meta select').value, date: document.querySelector('.reader-meta input').value,
      items: [...document.querySelectorAll('.reader-items li strong')].map(x => x.textContent) }));
    check('Read it: "Read 3 agenda items, numbered 1 to 3.", the City Council on Jan 6, 2027, and each item with its case and address',
      readOut.note === 'Read 3 agenda items, numbered 1 to 3.' && readOut.body === 'City Council' && readOut.date === '2027-01-06' &&
      readOut.items.join('|') === 'Item 1|Item 2 · RZ-2026-099 · 200 Test Avenue|Item 3 · DP-2027-001 · 300 Sample Road', readOut);
    check('on a phone, Read in an agenda doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '24-reader');
    await pg.click('.reader-out button >> text=Add 3 items to the City Council');
    await pg.waitForFunction(() => location.hash === '#/m/2027-01-06/city-council');
    await pg.waitForSelector('#item-2027-01-06-City-Council-2');
    check('Add: "Added 3 items.", and the meeting opens with them, from the Agenda tab', /Added 3 items\./.test(await pg.textContent('#toast')) && (await pg.$$('article.item:not(.own)')).length === 3 &&
      Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Agenda.data.some(r => r[12] === '2027-01-06|City Council|2' && r[3] === 'RZ-2026-099'), await pg.textContent('#toast'));
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .item-top .more');
    const menuPick = async (label) => { await pg.click(it7 + ' .item-top .more'); await pg.click(it7 + ' .menu .btn >> text=' + label); };
    await pg.click(it7 + ' .item-top .more');
    const drop = await pg.evaluate(s => { const b = document.querySelector(s + ' .item-top .more').getBoundingClientRect(), m = document.querySelector(s + ' .menu').getBoundingClientRect();
      return { below: m.top >= b.bottom && m.top - b.bottom < 12, right: Math.abs(m.right - b.right) < 2, pos: getComputedStyle(document.querySelector(s + ' .menu')).position }; }, it7);
    check('⋯ opens a drop-down from its corner, over the card (|C1372)', drop.below && drop.right && drop.pos === 'absolute', drop);
    await shot(pg, '21-menu');
    await pg.mouse.click(3, 420);   // the page's margin, clear of the menu
    check('…a tap elsewhere closes it', !(await pg.isVisible(it7 + ' .menu')), null);
    await pg.click(it7 + ' .item-top .more'); await pg.keyboard.press('Escape');
    check('…and so does Escape', !(await pg.isVisible(it7 + ' .menu')), null);
    check('Archivist in her Role cell: nothing new under the item\'s words; ⋯ holds Record result and Report live', !(await pg.$('.rec-row')) &&
      (await pg.$$eval(it7 + ' .menu .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Record result|Report live' && (await pg.textContent(it7 + ' .outcome')) === 'Deferred · 6-3', null);
    await menuPick('Record result');
    await pg.waitForSelector('#resultsheet:not([hidden])');
    check('the sheet: the item, the six results (Public hearing only its own), and the vote', /^Item 7 · RZ-2026-015: /.test(await pg.textContent('#rs-item')) &&
      (await pg.$$eval('#rs-results .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Approved|Denied|Held over|Withdrawn|Public hearing only|No action' &&
      (await pg.$$eval('#rs-votes .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Unanimous|Counted|No vote' && (await pg.textContent('#rs-shows')) === 'Pick the result.', null);
    await pg.click('#rs-save');
    check('Save with no result: "Pick the result."', (await pg.textContent('#rs-err')) === 'Pick the result.', null);
    await pg.click('#rs-results .btn >> text=Denied');
    check('…picking one clears it', (await pg.textContent('#rs-err')) === '', null);
    await pg.click('#rs-votes .btn >> text=Counted');
    await pg.fill('#rs-for', '4'); await pg.fill('#rs-against', '4'); await pg.fill('#rs-abstaining', '1');
    check('…Denied, counted 4, 4 and 1: "Shows as: Denied · 4 for, 4 against, 1 abstaining"', (await pg.textContent('#rs-shows')) === 'Shows as: Denied · 4 for, 4 against, 1 abstaining' &&
      (await pg.getAttribute('#rs-results .btn >> text=Denied', 'aria-pressed')) === 'true', await pg.textContent('#rs-shows'));
    await shot(pg, '19-result-sheet');
    check('on a phone, the sheet doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await pg.click('#rs-save');
    await pg.waitForSelector('#resultsheet', { state: 'hidden' });
    check('Save: "Result saved.", the item shows it at once, and ⋯ says Change result', (await pg.textContent('#toast')) === 'Result saved.' &&
      (await pg.textContent(it7 + ' .outcome')) === 'Denied · 4 for, 4 against, 1 abstaining' && (await pg.textContent(it7 + ' .menu .btn >> nth=-2')) === 'Change result', await pg.textContent(it7 + ' .outcome'));
    await pg.reload(); await pg.waitForSelector(it7 + ' .item-top .more');
    check('…and after a reload, for everyone, with who recorded it', (await pg.textContent(it7 + ' .outcome')) === 'Denied · 4 for, 4 against, 1 abstaining' &&
      (await pg.getAttribute(it7 + ' .outcome', 'title')) === 'Recorded by Ana A.', null);
    await menuPick('Change result');
    await pg.waitForSelector('#resultsheet:not([hidden])');
    await pg.click('#rs-results .btn >> text=Public hearing only');
    await pg.click('#rs-votes .btn >> text=No vote');
    check('Public hearing only, no vote: "Shows as: Public hearing only"', (await pg.textContent('#rs-shows')) === 'Shows as: Public hearing only', await pg.textContent('#rs-shows'));
    await pg.click('#rs-save');
    await pg.waitForSelector('#resultsheet', { state: 'hidden' });
    check('…saved: the top line says Public hearing only', (await pg.textContent(it7 + ' .outcome')) === 'Public hearing only', await pg.textContent(it7 + ' .outcome'));
    await menuPick('Change result');
    await pg.waitForSelector('#resultsheet:not([hidden])');
    pg.once('dialog', d => d.accept());
    await pg.click('#rs-clear');
    await pg.waitForSelector('#resultsheet', { state: 'hidden' });
    check('Clear result: the tracker\'s outcome shows again', (await pg.textContent(it7 + ' .outcome')) === 'Deferred · 6-3', await pg.textContent(it7 + ' .outcome'));
    // Reporting live.
    await menuPick('Report live');
    await pg.waitForSelector(it7 + ' .live textarea');
    check('Report live: the Reporting live section opens, ready to type', (await pg.textContent(it7 + ' .live-head')) === 'Reporting live' &&
      (await pg.evaluate(s => document.activeElement === document.querySelector(s + ' .live textarea'), it7)), [await pg.textContent(it7 + ' .live-head'), await pg.evaluate(() => document.activeElement.outerHTML.slice(0, 80))]);
    await pg.fill(it7 + ' .live textarea', 'Concerns from the audience:\n- traffic on Fleming Road');
    await pg.click(it7 + ' .live .btn >> text=Post');
    await pg.waitForSelector(it7 + ' .live-note');
    const meta = await pg.textContent(it7 + ' .live-meta');
    // Its time, with the day too when it isn't the meeting's (the stand-in's clock is Dec 3; the meeting, Dec 1).
    check('Post: the note, with its time and her name; the box stays open, empty, for the next', /^(Dec \d{1,2}, )?\d{1,2}:\d\d [AP]M · Ana A\.$/.test(meta) &&
      (await pg.textContent(it7 + ' .live-text')) === 'Concerns from the audience:\n- traffic on Fleming Road' && (await pg.inputValue(it7 + ' .live textarea')) === '',
      [meta, await pg.textContent(it7 + ' .live-text'), await pg.inputValue(it7 + ' .live textarea').catch(e => 'no box')]);
    const def = await pg.evaluate(s => ({ day: document.querySelector(s + ' .live-when input[type=date]').value, at: document.querySelector(s + ' .live-when input[type=time]').value }), it7);
    check('the note box has its day and time, filled with now', /^\d{4}-\d\d-\d\d$/.test(def.day) && /^\d\d:\d\d$/.test(def.at), def);
    await pg.fill(it7 + ' .live-when input[type=date]', '2026-12-01'); await pg.fill(it7 + ' .live-when input[type=time]', '17:20');
    await pg.fill(it7 + ' .live textarea', 'Answer from the City: a traffic study comes first.');
    await pg.click(it7 + ' .live .btn >> text=Post');
    await pg.waitForFunction(s => document.querySelectorAll(s + ' .live-note').length === 2, it7);
    const notes2 = await pg.$$eval(it7 + ' .live-meta', ms => ms.map(m => m.textContent));
    check('a note given the meeting\'s day and 5:20 PM: shown first, as 5:20 PM, no date (|Q1060)', notes2[0] === '5:20 PM · Ana A.', notes2);
    check('…and the box keeps that day and time for the next one', (await pg.inputValue(it7 + ' .live-when input[type=date]')) === '2026-12-01' && (await pg.inputValue(it7 + ' .live-when input[type=time]')) === '17:20', null);
    const order = await pg.evaluate(s => { const c = document.querySelector(s), kids = [...c.children]; return { live: kids.indexOf(c.querySelector('.live')), subject: kids.indexOf(c.querySelector('.subject')), bar: kids.indexOf(c.querySelector('.bar')), docs: kids.indexOf(c.querySelector('.docs')), thread: kids.indexOf(c.querySelector('.thread')) }; }, it7);
    check('between the item\'s words and its comments and documents', order.subject < order.live && order.live < order.bar && order.live < order.docs && order.live < order.thread, order);
    const colours = await pg.evaluate(s => ({ live: getComputedStyle(document.querySelector(s + ' .live')).borderLeftColor, docs: getComputedStyle(document.querySelector(s + ' .docs')).borderLeftColor }), it7);
    check('in a colour of its own, not the documents\' green', colours.live !== colours.docs && colours.live === 'rgb(185, 28, 28)', colours);
    await shot(pg, '20-reporting-live');
    check('on a phone, Reporting live doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await pg.click(it7 + ' .live .btn >> text=Cancel');
    await pg.click(it7 + ' .live-note:has-text("Concerns from the audience") .btn >> text=Change');
    await pg.fill(it7 + ' .live-note textarea', 'Concerns from the audience: traffic on Fleming Road.');
    g.__clock(later += 6e4);   // a minute on: changed
    await pg.click(it7 + ' .live-note .btn >> text=Save');
    await pg.waitForFunction(s => [...document.querySelectorAll(s + ' .live-meta')].some(m => /changed$/.test(m.textContent)), it7);
    check('Change: the new words, marked changed', (await pg.textContent(it7 + ' .live-note:has-text("Concerns from the audience") .live-text')) === 'Concerns from the audience: traffic on Fleming Road.', null);
    pg.once('dialog', d => d.accept());
    await pg.click(it7 + ' .live-note:has-text("Answer from the City") .btn >> text=Remove');
    await pg.waitForFunction(s => document.querySelectorAll(s + ' .live-note').length === 1, it7);
    check('Remove: the note goes; Add a note is there for the next', (await pg.isVisible(it7 + ' .live .btn >> text=Add a note')), null);
    // The meeting's own (|S9-P30, round 2, Dec 18): in the meeting's heading (|Q1071 (a), |C1400): its sessions, and a Meeting notes
    // line that opens to its notes and Add an item not on the agenda; no card above the agenda, and no opening cards for now (|Q1072).
    const H = '#view > .card';
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(H + ' .session');
    const own0 = await pg.evaluate(H => { const h = document.querySelector(H), first = document.querySelector('article.item');
      return { inHead: !!h.querySelector('.sessions') && !!h.querySelector('.meeting-notes'), sessions: [...h.querySelectorAll('.session')].map(x => x.textContent),
        toggle: h.querySelector('.meeting-toggle').textContent, closed: h.querySelector('.meeting-panel').hidden,
        noCard: !document.querySelector('.own-card'), first: first.querySelector('.num').textContent, firstOwn: first.classList.contains('own'),
        second: document.querySelectorAll('article.item')[1].querySelector('.num').textContent,
        prayer: h.querySelector('.opening-line') && h.querySelector('.opening-line strong').textContent,
        members: [...h.querySelectorAll('.opening-line .speaker')].map(x => x.textContent).join('|'), guest: !!h.querySelector('.opening-line input'),
        pledge: /Pledge/.test(document.getElementById('view').textContent), mayorCard: [...document.querySelectorAll('article.item .num')].some(x => /Mayor/.test(x.textContent)) }; }, H);
    check('an archivist: in the meeting\'s heading, its two sessions to call to order and a closed Meeting notes line; no card above the agenda',
      own0.inHead && own0.sessions.join('|') === 'Work sessionCalled to order|Regular sessionusually 10:00 AMCalled to order' && own0.toggle === 'Meeting notes ▸' && own0.closed && own0.noCard, own0);
    // The opening (Dec 22, your |Q1073 to |Q1077), as the Meeting setup tab keeps each part.
    check('the prayer: a line in the heading, "Prayer:", with the Council\'s own speakers to tap (not Public or Answer) and a box for a guest\'s name',
      own0.prayer === 'Prayer:' && own0.members === 'Mayor|City Attorney|City Clerk' && own0.guest, own0);
    check('the minutes: a card of their own, first, before item 1; the pledge left out; the Mayor\'s message not a card',
      own0.first === 'Approval of the minutes' && own0.firstOwn && /^Item /.test(own0.second) && !own0.pledge && !own0.mayorCard, own0);
    slow = 1200;
    await pg.click(H + ' .opening-line .speaker >> text=Mayor');
    await pg.waitForSelector('.working-veil:not([hidden])');
    const veilSaid = await pg.evaluate(() => { const v = document.querySelector('.working-veil'), cs = getComputedStyle(v), r = v.getBoundingClientRect();
      return { text: v.textContent, bg: cs.backgroundColor, blur: cs.backdropFilter || cs.webkitBackdropFilter, full: r.width >= innerWidth && r.height >= innerHeight }; });
    await pg.waitForSelector('.working-veil', { state: 'hidden' });
    slow = 0;
    check('a press that waits (|S0-U40): the whole screen dims and blurs at once, "Saving…" in the middle, until it\'s saved',
      veilSaid.text === 'Saving…' && veilSaid.bg === 'rgba(15, 23, 42, 0.38)' && /blur\(3px\)/.test(veilSaid.blur) && veilSaid.full, veilSaid);
    await pg.waitForSelector(H + ' .opening-who');
    check('a tap on Mayor: the line says "Prayer: Mayor", with Change', (await pg.textContent(H + ' .opening-line')) === 'Prayer:MayorChange', await pg.textContent(H + ' .opening-line'));
    await pg.click(H + ' .opening-line .btn >> text=Change');
    await pg.fill(H + ' .opening-line input', 'Rev. Pat Example');
    await pg.click(H + ' .opening-line .btn >> text=Save');
    await pg.waitForFunction(H => /Rev\. Pat Example/.test(document.querySelector(H + ' .opening-who') ? document.querySelector(H + ' .opening-who').textContent : ''), H);
    check('Change, a guest typed and saved: "Prayer: Rev. Pat Example"', (await pg.textContent(H + ' .opening-line')) === 'Prayer:Rev. Pat ExampleChange', await pg.textContent(H + ' .opening-line'));
    const mins = 'article.item.own';
    await pg.click(mins + ' .item-top .more');
    check('the minutes\' ⋯: Record result and Report live, like an item', (await pg.$$eval(mins + ' .menu .btn', bs => bs.map(b => b.textContent).join('|'))) === 'Record result|Report live', null);
    await pg.click(mins + ' .menu .btn >> text=Record result');
    await pg.waitForSelector('#resultsheet:not([hidden])');
    check('…its sheet names the minutes', /Approval of the minutes/.test(await pg.textContent('#rs-item')), await pg.textContent('#rs-item'));
    await pg.click('#rs-results .btn >> text=Approved'); await pg.click('#rs-votes .btn >> text=Unanimous'); await pg.click('#rs-save');
    await pg.waitForSelector('#resultsheet', { state: 'hidden' });
    check('…a result on the minutes, shown on their card', (await pg.textContent(mins + ' .outcome')) === 'Approved · unanimous', await pg.textContent(mins + ' .item-top'));
    await pg.click(H + ' .session:has-text("Work session") .btn >> text=Called to order');
    await pg.waitForFunction(H => /Called to order \S/.test(document.querySelector(H + ' .session').textContent), H);
    check('Called to order: a tap keeps its time', /^Work sessionCalled to order .+Adjourned$/.test(await pg.textContent(H + ' .session')), await pg.textContent(H + ' .session'));
    await pg.click(H + ' .session .btn.link');
    await pg.fill(H + ' .session input[type=time]', '11:00');
    await pg.click(H + ' .session .btn >> text=Save');
    await pg.waitForFunction(H => /Called to order Dec 3, 11:00 AM/.test(document.querySelector(H + ' .session').textContent), H);
    await pg.waitForFunction(s => / · Work session · /.test(document.querySelector(s + ' .live-meta').textContent), it7);
    check('…its time changed to 11:00 AM, and the notes already on the page say "Work session" at once, with no reload', true, null);
    const it3 = '#item-2026-12-01-City-Council-3';
    await pg.click(it3 + ' .item-top .more'); await pg.click(it3 + ' .menu .btn >> text=Report live');
    await pg.waitForSelector(it3 + ' .speakers');
    check('the note box: a speaker button for each speaker set up, All\'s first', (await pg.$$eval(it3 + ' .speakers .btn', bs => bs.map(b => b.textContent).join('|'))) === 'Public|Answer|Mayor|City Attorney|City Clerk', null);
    await pg.click(it3 + ' .speakers .btn >> text=Mayor'); await pg.keyboard.type('We will look at it.');
    await pg.click(it3 + ' .speakers .btn >> text=Answer'); await pg.keyboard.type('Thank you.');
    check('a tap puts "Name: " in the note where you\'re typing, on a line of its own', (await pg.inputValue(it3 + ' .composer textarea')) === 'Mayor: We will look at it.\nAnswer: Thank you.', await pg.inputValue(it3 + ' .composer textarea'));
    await pg.click(it3 + ' .composer .btn >> text=Post');
    await pg.waitForSelector(it3 + ' .live-note');
    check('posted: the note says its session, the work session, by its time, with nothing typed', / · Work session · Ana A\.$/.test(await pg.textContent(it3 + ' .live-meta')), await pg.textContent(it3 + ' .live-meta'));
    await pg.click(it3 + ' .composer .btn >> text=Cancel');
    await pg.click(H + ' .meeting-toggle');
    check('Meeting notes opens: its Reporting live with Add a note and Mayor\'s message, and Add an item not on the agenda', (await pg.textContent(H + ' .meeting-toggle')) === 'Meeting notes ▾' &&
      await pg.isVisible(H + ' .meeting-panel .live .btn >> text=Add a note') && await pg.isVisible(H + ' .meeting-panel [data-guide="note-starter"]') &&
      (await pg.textContent(H + ' .meeting-panel [data-guide="note-starter"]')) === 'Mayor\'s message' && await pg.isVisible(H + ' [data-guide="add-item"]'), null);
    await pg.click(H + ' .meeting-panel [data-guide="note-starter"]');
    await pg.waitForSelector(H + ' .meeting-panel .composer textarea');
    check('Mayor\'s message: a note started with its name, ready to type', (await pg.inputValue(H + ' .meeting-panel .composer textarea')) === 'Mayor\'s message: ' &&
      (await pg.evaluate(() => document.activeElement.tagName)) === 'TEXTAREA', await pg.inputValue(H + ' .meeting-panel .composer textarea'));
    await pg.keyboard.type('Thanks to the crews after the storm.');
    await pg.click(H + ' .meeting-panel .composer .btn >> text=Post');
    await pg.waitForSelector(H + ' .meeting-panel .live-note');
    check('…posted to Meeting notes', (await pg.textContent(H + ' .meeting-panel .live-text')) === 'Mayor\'s message: Thanks to the crews after the storm.', await pg.textContent(H + ' .meeting-panel .live-text'));
    pg.once('dialog', d => d.accept());
    await pg.click(H + ' .meeting-panel .live-note .btn >> text=Remove');
    await pg.waitForFunction(H => !document.querySelector(H + ' .meeting-panel .live-note'), H);
    await pg.click(H + ' .meeting-panel .composer .btn >> text=Cancel');
    await pg.click(H + ' .meeting-panel .live .btn >> text=Add a note');
    await pg.waitForSelector(H + ' .meeting-panel .speakers');
    await pg.click(H + ' .meeting-panel .speakers .btn >> text=Mayor'); await pg.keyboard.type('The budget passed last week.');
    await pg.click(H + ' .meeting-panel .composer .btn >> text=Post');
    await pg.waitForSelector(H + ' .meeting-panel .live-note');
    check('a note about the whole meeting, with the speaker buttons, saying its session', (await pg.textContent(H + ' .meeting-panel .live-text')) === 'Mayor: The budget passed last week.' &&
      / · Work session · Ana A\.$/.test(await pg.textContent(H + ' .meeting-panel .live-meta')), await pg.textContent(H + ' .meeting-panel .live-meta'));
    await shot(pg, '25-meeting');
    await pg.click(H + ' .meeting-panel .composer .btn >> text=Cancel');
    await pg.click(H + ' .btn >> text=Add an item not on the agenda');
    await pg.fill(H + ' .add-item textarea', 'A walk-on resolution on storm drains.');
    await pg.click(H + ' .btn >> text=Add the item');
    await pg.waitForSelector('#item-2026-12-01-City-Council-A1');
    check('Add an item: it comes after the agenda\'s own, "Added", "Not on the published agenda", with its words and its ⋯',
      (await pg.textContent('#item-2026-12-01-City-Council-A1 .num')) === 'Added' && (await pg.textContent('#item-2026-12-01-City-Council-A1 .case')) === 'Not on the published agenda' &&
      (await pg.textContent('#item-2026-12-01-City-Council-A1 .subject')) === 'A walk-on resolution on storm drains.' && !!(await pg.$('#item-2026-12-01-City-Council-A1 .more')), null);
    check('on a phone, the meeting\'s heading doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    check('an archivist: no errors', errs.length === 0, errs);
    await ctx.close();
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Member';
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .live-note');
    check('a member reads Reporting live, with nothing to change or add', (await pg.textContent(it7 + ' .live-text')) === 'Concerns from the audience: traffic on Fleming Road.' &&
      !(await pg.$(it7 + ' .live .btn')), null);
    check('…and in the meeting\'s heading, its times and Meeting notes (1), with nothing to tap or add', /Called to order Dec 3, 11:00 AM/.test(await pg.textContent('#view > .card .sessions')) &&
      !(await pg.$('#view > .card .session .btn')) && (await pg.textContent('#view > .card .meeting-toggle')) === 'Meeting notes (1) ▸' && !(await pg.$('#view > .card [data-guide="add-item"]')), null);
    check('…the prayer\'s line as saved, with nothing to tap; the minutes\' card with their result; no Mayor\'s message button',
      (await pg.textContent('#view > .card .opening-line')) === 'Prayer:Rev. Pat Example' && !(await pg.$('#view > .card .opening-line .btn')) &&
      (await pg.textContent('article.item.own .outcome')) === 'Approved · unanimous' && !(await pg.$('[data-guide="note-starter"]')), null);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .talk');
    check('signed out: no Reporting live at all, and nothing of the meeting\'s own in its heading', !(await pg.$(it7 + ' .live')) && !/Reporting live/.test(await pg.textContent(it7)) && !(await pg.$('.sessions')) && !(await pg.$('.meeting-notes')) &&
      !(await pg.$('.opening-line')) && !(await pg.$('article.item.own')), null);
    await ctx.close();

    // 319 grants in our watersheds (|S9-P26): a page of its own, open to anyone; names in full.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/watersheds');
    await pg.waitForSelector('.link-319');
    await pg.click('.link-319');
    await pg.waitForSelector('.grant');
    await pg.waitForSelector('#map-319 .leaflet-interactive');
    const g319 = await pg.evaluate(() => ({ h1: document.querySelector('#view h1').textContent, cards: [...document.querySelectorAll('.grant')].map(c => c.querySelector('h2').textContent + ': ' + [...c.querySelectorAll('li')].map(l => l.textContent).join(', ')),
      text: document.getElementById('view').innerText, shapes: document.querySelectorAll('#map-319 path.leaflet-interactive').length, mail: (document.querySelector('a[href^="mailto:"]') || {}).href }));
    check('the watersheds page links to "319 grants in our watersheds", open to anyone', (await pg.evaluate(() => location.hash)) === '#/319' && g319.h1 === '319 grants in our watersheds', g319.h1);
    check('…the three watersheds, each with its recipients named in full', g319.cards.sort().join(' | ') ===
      'Caney Branch-Catoma Creek: Alabama State University | Galbraith Mill Creek-Coosa River: The Montgomery Zoo, Faulkner University | Jackson Lake-Alabama River: Help A Brother Out Foundation' &&
      !/\bASU\b|\bHABO\b/.test(g319.text) && g319.shapes === 3, [g319.cards, g319.shapes]);
    check('…what a 319 grant is, that a coalition is forming, and the email line', /Section 319 of the federal Clean Water Act/.test(g319.text) && /A coalition is forming around them\./.test(g319.text) &&
      /Interested\? Email helpabrotherout\.319@gmail\.com\./.test(g319.text) && g319.mail === 'mailto:helpabrotherout.319@gmail.com', g319.text.slice(0, 300));
    check('on a phone, the 319 page doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '18-319');
    await pg.click('.grant a >> nth=0');
    await pg.waitForSelector('.shed-info h2');
    const picked319 = await pg.textContent('.shed-info');
    check('…its link opens that watershed, which lists its 319 grants and links back', /319 grants here/.test(picked319) && /Help A Brother Out Foundation|The Montgomery Zoo, Faulkner University|Alabama State University/.test(picked319) &&
      !!(await pg.$('.shed-info a[href="#/319"]')), picked319.slice(0, 300));
    await pg.goto(SITE + '#/watersheds/031502010304');
    await pg.waitForSelector('.shed-info h2');
    check('…and a watershed without one doesn\'t mention them', !/319 grants here/.test(await pg.textContent('.shed-info')), null);
    check('the 319 page: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Light only (your note of Dec 23): a phone set to dark mode still gets the light page, and the map's bubble stays light with dark words.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.emulateMedia({ colorScheme: 'dark' });
    await pg.goto(SITE + '#/watersheds');
    await pg.waitForSelector('.leaflet-mcewDots-pane path');
    await pg.click('.leaflet-mcewDots-pane path');
    await pg.waitForSelector('.leaflet-popup-content .mrow');
    const bubble = await pg.evaluate(() => {
      const lum = c => { const v = c.match(/\d+/g).slice(0, 3).map(Number); return (0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2]) / 255; };
      return { bg: lum(getComputedStyle(document.querySelector('.leaflet-popup-content-wrapper')).backgroundColor), text: lum(getComputedStyle(document.querySelector('.leaflet-popup-content strong')).color) };
    });
    check('a phone in dark mode: the bubble light, its words dark, and the page light (your note, Dec 23)', bubble.bg > 0.9 && bubble.text < 0.3 &&
      (await pg.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(246, 247, 249)', bubble);
    await pg.waitForTimeout(400);
    await shot(pg, '17-dark-bubble');
    check('dark mode: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Use my location (|Q1052 (a)): asked only on the press, and it stays on the phone.
    ({ pg, ctx, errs } = await open(b, true, { geo: { latitude: 32.3777, longitude: -86.3006 } }));
    await pg.goto(SITE + '#/watersheds');
    await pg.waitForSelector('.leaflet-mcewSheds-pane path');
    const asked = await pg.evaluate(() => navigator.permissions.query({ name: 'geolocation' }).then(p => p.state));
    const nPosted = posted.length, nSearched = searched.length;
    await pg.click('text=Use my location');
    await pg.waitForSelector('.shed-info h2');
    check('Use my location, at the Capitol: Jackson Lake-Alabama River, marked "You are here"', (await pg.textContent('.shed-info h2')) === 'Jackson Lake-Alabama River' &&
      !!(await pg.$('#ex-map .leaflet-marker-icon[title="You are here"]')), [asked, await pg.textContent('.shed-info')]);
    check('…and the location went nowhere: no request carried it', posted.slice(nPosted).every(x => !/32\.37|86\.30/.test(x)) && searched.length === nSearched, posted.slice(nPosted));
    check('my location: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Cases we're following (|S10-P4, round 1): a Caseworker's case, Add to a case, Subscribe with no account, an update emailed,
    // the warning on Add a document, and the preview's links from an email.
    const PV = 'https://script.example.org/macros/s/DEV/dev?p=preview';
    g.LOCAL.PREVIEW_URL = PV;
    const cbook = Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets;
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/'); await pg.waitForSelector('.grid .chip'); await pg.waitForTimeout(300);
    check('cases: signed out, with none yet, no Cases we\'re following', !!(await pg.$('[data-guide="cases"]')) === false || await pg.isHidden('[data-guide="cases"]'), null);
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Caseworker';
    await signIn(pg, 'ana@example.org');
    await pg.waitForSelector('[data-guide="cases"]:not([hidden])');
    const csOrder = await pg.$$eval('#view > *', es => es.filter(e => !e.hidden).map(e => e.getAttribute('data-guide') || e.className).join(','));
    check('a Caseworker: Cases we\'re following between the pills and Coming up, "No cases yet", and New case', /pills,cases,coming-up/.test(csOrder) &&
      /No cases yet\. Press New case to start one\./.test(await pg.textContent('[data-guide="cases"]')) && !!(await pg.$('[data-guide="new-case"]')), csOrder);
    await pg.click('[data-guide="new-case"]');
    await pg.waitForSelector('#casesheet:not([hidden])');
    await pg.waitForFunction(() => /^The newest/.test(document.querySelector('#casesheet .cs-count').textContent));
    check('New case asks for what\'s at stake, where, and what\'s next (|C1507)', (await pg.getAttribute('#casesheet .cs-summary', 'placeholder')) === 'What\'s at stake, where, and what\'s next.', null);
    const browse = await pg.$$eval('#casesheet .cs-results .btn', bs => bs.map(x => x.textContent));
    check('New case: Title, a few lines, and Its agenda items to pick, not docket numbers to know (your words, Dec 23): none yet, the agenda newest first, and what a pick brings',
      (await pg.textContent('#casesheet .cs-head')) === 'New case' && (await pg.textContent('#casesheet .cs-chosen')) === 'None yet.' && browse.length === 9 &&
      /^CC Wed, Jan 6 · Item 1: Resolution approving/.test(browse[0]) && /^BOA Thu, Dec 17 · Item 3 · BD-2026-070: An administrative review/.test(browse[3]) && /^CC Tue, Dec 1 · Item A1/.test(browse[8]) &&
      /The newest 9\. Search to find older ones\./.test(await pg.textContent('#casesheet .cs-count')) &&
      /An item's docket number comes with it: later agenda items with the same number show on the case by themselves\./.test(await pg.textContent('#casesheet')), browse);
    await pg.click('#casesheet .cs-bodies .btn >> text=Planning Commission');
    check('…narrowed to a body: the Planning Commission\'s one item', (await pg.$$eval('#casesheet .cs-results .btn', bs => bs.map(x => x.textContent).join('|'))) === 'PC Thu, Dec 10 · Item 1 · DP-2026-037: A warehouse.' &&
      (await pg.getAttribute('#casesheet .cs-bodies .btn.on', 'data-body')) === 'Planning Commission', null);
    await pg.click('#casesheet .cs-bodies .btn >> text=All');
    await pg.fill('#casesheet .cs-q', 'decatur');
    check('…searched by words: "decatur" finds the two items at 1401 North Decatur Street', (await pg.$$('#casesheet .cs-results .btn')).length === 2 && /^2 matches\./.test(await pg.textContent('#casesheet .cs-count')), null);
    await pg.click('#casesheet .cs-results .btn >> nth=0'); await pg.click('#casesheet .cs-results .btn >> nth=1');
    check('…tapped: ✓ on each, and their docket numbers chosen, with the address', (await pg.$$eval('#casesheet .cs-results .btn', bs => bs.every(x => x.textContent.startsWith('✓ ')))) &&
      (await pg.$$eval('#casesheet .cs-chosen .place', ps => ps.map(x => x.firstChild.textContent.trim()).join('|'))) === 'BD-2026-070 · 1401 North Decatur Street|BD-2026-071 · 1401 North Decatur Street', null);
    await pg.fill('#casesheet .cs-q', 'BD-2027-001');
    check('…a docket number on no agenda yet: offered to add as it is', (await pg.textContent('#casesheet .cs-results')) === 'Add BD-2027-001 as a docket number', await pg.textContent('#casesheet .cs-results'));
    await pg.click('#casesheet .cs-results .btn');
    check('…added', (await pg.$$('#casesheet .cs-chosen .place')).length === 3 && (await pg.inputValue('#casesheet .cs-q')) === '', null);
    await pg.click('#casesheet .cs-chosen .place >> nth=2 >> .btn');
    check('…× takes one off', (await pg.$$('#casesheet .cs-chosen .place')).length === 2, null);
    check('on a phone, New case doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '19-new-case');
    await pg.fill('#casesheet .cs-title', 'Newtown waste facility');
    await pg.fill('#casesheet .cs-summary', 'The zoning case for a waste facility at 1401 N Decatur St.');
    slow = 800; await pg.click('#casesheet .btn.primary');
    await pg.waitForSelector('.working-veil:not([hidden])');
    const csVeil = await pg.textContent('.working-veil');
    await pg.waitForSelector('.working-veil', { state: 'hidden' }); slow = 0;
    check('Save dims the screen with "Saving…" while it waits (|S0-U40)', csVeil === 'Saving…', csVeil);
    await pg.waitForSelector('.on-case .on-row');
    const kid = (await pg.evaluate(() => location.hash)).slice(4);
    check('…then the case\'s own page: its tag, title, few lines and docket numbers', /^K[0-9a-f]{10}$/.test(kid) && (await pg.textContent('#view h1')) === 'Newtown waste facility' &&
      /1401 N Decatur St\./.test(await pg.textContent('#view > .card')) && /Docket numbers: BD-2026-070, BD-2026-071/.test(await pg.textContent('#view > .card')), kid);
    const onRows = await pg.$$eval('.on-case .on-row', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim()));
    check('On this case: the two Board of Adjustment items its docket numbers bring, each with Take off', onRows.length === 2 && /^BOA Thu, Dec 17 · Item 3 · BD-2026-070 An administrative review/.test(onRows[0]) &&
      /Item 4 · BD-2026-071/.test(onRows[1]) && onRows.every(r => /Take off$/.test(r)), onRows);
    check('Subscribe: email, first name, last name and zip code, each saying why (|Q1161)', (await pg.$$eval('.sub-form label', ls => ls.map(l => l.firstChild.textContent).join('|'))) === 'Email|First name|Last name (optional)|Zip code' &&
      (await pg.$$eval('.sub-form .why', ps => ps.map(p => p.textContent).join('|'))) === 'For this case\'s updates, and to contact you about it. Nothing else.|So our emails can greet you by name.|Only its first letter shows to the people running this case.|To map where interest in this case comes from.', null);
    check('Updates: a box to write one, with Email the subscribers (0) ticked', !!(await pg.$('[data-guide="case-post"] textarea')) && /Email the subscribers \(0\)/.test(await pg.textContent('[data-guide="case-post"]')) &&
      await pg.isChecked('[data-guide="case-post"] input[type=checkbox]'), null);
    check('Subscribers: 0 subscribed', /0 subscribed/.test(await pg.textContent('.subscribers')), null);
    check('on a phone, the case\'s page doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '20-case');
    // Add to a case, from an item's ⋯: a Caseworker who isn't an archivist sees only that in it.
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .item-top .more');
    await pg.click(it7 + ' .item-top .more');
    check('an item\'s ⋯, for a Caseworker: Add to a case, and no Record result or Report live', (await pg.$$eval(it7 + ' .menu .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Add to a case', null);
    await pg.click(it7 + ' [data-guide="menu-case"]');
    await pg.waitForSelector('#casechooser .cc-row');
    check('Add to a case: what it is, and each case with Add', /Item 7 · RZ-2026-015: Rezone/.test(await pg.textContent('#casechooser .cc-what')) && (await pg.textContent('#casechooser .cc-row')) === 'Newtown waste facilityAdd', await pg.textContent('#casechooser .cc-row'));
    await pg.click('#casechooser .cc-row .btn');
    await pg.waitForFunction(() => /Take off/.test(document.querySelector('#casechooser .cc-row').textContent));
    check('…Add: ✓ beside it, and Take off', (await pg.textContent('#casechooser .cc-row .cc-title')) === '✓ Newtown waste facility', null);
    await shot(pg, '21-chooser');
    await pg.click('#casechooser .x');
    await pg.reload(); await pg.waitForSelector(it7 + ' .case-chips');
    check('the item now names its case at the foot of its words (|Q1169, |C1513): "On CASE …", a link', (await pg.textContent(it7 + ' .case-chips')) === 'On CASE Newtown waste facility' &&
      (await pg.$eval(it7 + ' .case-chips', e => !!e.previousElementSibling && !e.nextElementSibling.classList.contains('subject'))) &&
      (await pg.$eval(it7 + ' .case-chip .tag', e => e.getBoundingClientRect().height < 24)) &&
      (await pg.getAttribute(it7 + ' .case-chip', 'href')) === '#/c/' + kid, await pg.textContent(it7 + ' .case-chips'));
    await pg.$eval(it7, e => e.scrollIntoView()); await shot(pg, '21b-item-case');
    await pg.click(it7 + ' .item-top .more');
    check('…and its ⋯ says Add to another case', (await pg.$$eval(it7 + ' .menu .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Add to another case', null);
    await pg.keyboard.press('Escape');
    await pg.goto(SITE + '#/m/2026-12-17/board-of-adjustment'); await pg.waitForSelector('#item-2026-12-17-Board-of-Adjustment-3 .case-chips');
    check('an item its docket number brought names the case too', (await pg.textContent('#item-2026-12-17-Board-of-Adjustment-3 .case-chips')) === 'On CASE Newtown waste facility', null);
    await pg.click('#item-2026-12-17-Board-of-Adjustment-3 .item-top .more');
    await pg.click('#item-2026-12-17-Board-of-Adjustment-3 [data-guide="menu-case"]'); await pg.waitForSelector('#casechooser:not([hidden]) .cc-row');
    check('…its chooser says it\'s "On it by its docket number" (|C1507)', /✓ Newtown waste facilityOn it by its docket number/.test(await pg.textContent('#casechooser .cc-row')), await pg.textContent('#casechooser .cc-row'));
    await pg.click('#casechooser .x');
    // On an event's page, and on a document in the Library.
    let ev1 = cbook.Events.data.find(r => r[1] === 'Event');
    if (!ev1) { ev1 = ['E1a2b3c4d5e', 'Event', "'2027-01-05", "'17:00", 'Community meeting on Newtown', 'Example Church', '', '', '', new Date(NOW), new Date(NOW)]; cbook.Events.data.push(ev1); }
    if (ev1) {
      await pg.goto(SITE + '#/e/' + ev1[0]); await pg.waitForSelector('.item h1');
      check('an event\'s page, for a Caseworker: Add to a case', !!(await pg.$('.item .btn >> text=Add to a case')), null);
      await pg.click('.item .btn >> text=Add to a case'); await pg.waitForSelector('#casechooser:not([hidden]) .cc-row');
      await pg.click('#casechooser .cc-row .btn >> text=Add'); await pg.waitForFunction(() => /Take off/.test(document.querySelector('#casechooser .cc-row').textContent));
      await pg.click('#casechooser .x');
      await pg.reload(); await pg.waitForSelector('.item .on-cases');
      check('…on it now, its page says "Part of the case" with a link, and the button says Add to another case (|C1493)', (await pg.textContent('.item .on-cases')) === 'Part of the case Newtown waste facility' &&
        (await pg.getAttribute('.item .on-cases a', 'href')) === '#/c/' + kid && !!(await pg.$('.item .btn >> text=Add to another case')), await pg.textContent('.item .on-cases'));
    } else check('an event\'s page, for a Caseworker: Add to a case (no event to try)', false, null);
    await pg.goto(SITE + '#/documents'); await pg.waitForSelector('.doc');
    check('a document in the Library, for a Caseworker: Add to a case', !!(await pg.$('.doc .btn >> text=Add to a case')), null);
    check('the Library: Add a document at the top, in its first card (|C1495)', !!(await pg.$('#view > .card:first-of-type .btn >> text=Add a document')), null);
    await pg.click('.doc .btn >> text=Add to a case');
    await pg.waitForSelector('#casechooser:not([hidden]) .cc-row');
    await pg.click('#casechooser .cc-row .btn >> text=Add');
    await pg.waitForFunction(() => /Take off/.test(document.querySelector('#casechooser .cc-row').textContent));
    await pg.click('#casechooser .x');
    await pg.reload(); await pg.waitForSelector('.doc .case-chips');
    check('the document names its case, and its button says Add to another case (|Q1169)', /CASE Newtown waste facility/.test(await pg.textContent('.doc .case-chips')) &&
      !!(await pg.$('.doc .btn >> text=Add to another case')), null);
    check('the Library at phone width: nothing runs off the side (|C1515)', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '22b-library-case');
    // The warning on Add a document (|Q1160): for a member, with the admin's review; for an admin, without it.
    await pg.click('#view .btn >> text=Add a document');
    await pg.waitForSelector('#docsheet:not([hidden])');
    check('Add a document: the warning, plainly, with "An admin reviews every upload…"', await pg.isVisible('#doc-warn') &&
      /Anyone with a document's link can open it\. Don't upload anything that isn't meant for the public, or anything with private or sensitive information\. An admin reviews every upload before it's approved and shown on the site\./.test(await pg.textContent('#doc-warn')) &&
      await pg.isVisible('#doc-warn-review'), await pg.textContent('#doc-warn'));
    check('…in its red box', (await pg.$eval('#doc-warn', e => getComputedStyle(e).borderTopWidth)) === '2px', null);
    await shot(pg, '22-doc-warn');
    await pg.click('#doc-cancel');
    // The case now: the item put on by hand, by date with the others, and the document.
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.case-docs .doc');
    check('the case\'s page: newest first (|C1492): the event in January, the two Board items, then the Council item, and the document under Documents',
      (await pg.$$eval('.on-case .on-row strong', s => s.map(x => x.textContent).join('|'))) === 'Community meeting on Newtown|Thu, Dec 17 · Item 3 · BD-2026-070|Thu, Dec 17 · Item 4 · BD-2026-071|Tue, Dec 1 · Item 7 · RZ-2026-015' &&
      /Public on this page: off/.test(await pg.textContent('.case-docs .doc')), await pg.$$eval('.on-case .on-row strong', s => s.map(x => x.textContent)));
    check('the case\'s page: no page errors so far', errs.length === 0, errs);
    await ctx.close();
    // Signed out: the case on the home page, its page, the document kept for members, and Subscribe.
    slow = 800;
    ({ pg, ctx, errs } = await open(b, true));
    await pg.waitForSelector('.working-veil:not([hidden])');
    const calVeil = await pg.textContent('.working-veil');
    await pg.waitForSelector('.grid .chip'); slow = 0;
    check('a first visit: "Loading the calendar…" while it waits; then the calendar and the cases at once (your note, Dec 23)', calVeil === 'Loading the calendar…' &&
      !!(await pg.$('[data-guide="cases"]:not([hidden]) .mrow')), calVeil);
    await pg.goto(SITE + '#/'); await pg.waitForSelector('[data-guide="cases"]:not([hidden]) .mrow');
    check('signed out, the home page: Cases we\'re following, the case with "No updates yet", and no New case', /^CASE Newtown waste facility No updates yet$/.test((await pg.$eval('[data-guide="cases"] .mrow', e => e.innerText)).replace(/\s+/g, ' ').trim()) &&
      !(await pg.$('[data-guide="new-case"]')), await pg.textContent('[data-guide="cases"]'));
    await shot(pg, '23-home-cases');
    await pg.click('[data-guide="cases"] .mrow'); await pg.waitForSelector('.on-case');
    check('…its page: no Change, no box to post, no Take off, no subscribers; the document is for members, with Sign in', !(await pg.$('#view .btn >> text=Change')) && !(await pg.$('[data-guide="case-post"]')) &&
      !/Take off/.test(await pg.textContent('.on-case')) && !(await pg.$('.subscribers')) && /2 documents on this case for members\. Sign in to see them/.test(await pg.textContent('.case-docs')), await pg.textContent('.case-docs'));   // the one added, and one from its Council item (|C1507)
    const subMail = g.__mail.length;
    g.LOCAL.SEND_FROM = 'sender@example.org';
    check('Subscribe is folded to one button (|C1501), its form hidden', (await pg.textContent('.sub-open')) === 'Subscribe to updates on this case' && await pg.isHidden('.sub-form'), null);
    await pg.click('.sub-open');
    check('…opened: no box focused for you, so no keyboard comes up (|C1517)', (await pg.evaluate(() => document.activeElement.tagName)) !== 'INPUT', await pg.evaluate(() => document.activeElement.tagName));
    await pg.fill('.sub-form input[type=email]', 'pat@example.org');
    await pg.click('.sub-form .btn.primary');
    await pg.waitForSelector('.sub-form .err:not(:empty)');
    check('Subscribe with no first name: "Type your first name."', (await pg.textContent('.sub-form .err')) === 'Type your first name.', null);
    await pg.fill('.sub-form input[autocomplete=given-name]', 'Pat'); await pg.fill('.sub-form input[autocomplete=family-name]', 'Lee');
    await pg.click('.sub-form .btn.primary'); await pg.waitForFunction(() => document.querySelector('.sub-form .err').textContent === 'Type your zip code.');
    check('…with no zip code: "Type your zip code." (your note on C1497)', true, null);
    await pg.fill('.sub-form input[autocomplete=postal-code]', '36104');
    slow = 800; await pg.click('.sub-form .btn.primary');
    await pg.waitForSelector('.working-veil:not([hidden])');
    const subVeil = await pg.textContent('.working-veil');
    await pg.waitForSelector('.working-veil', { state: 'hidden' }); slow = 0;
    await pg.waitForSelector('.sub-done'); await pg.waitForTimeout(600);
    const doneBox = await pg.$eval('.sub-done', e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom, innerHeight]; });
    check('Subscribe dims the screen with "Subscribing…", then says to look for an email from HABO\'s address (|C1497)', subVeil === 'Subscribing…' &&
      (await pg.textContent('.sub-done')) === 'Check your email: look for one from sender@example.org, and tap the link in it to confirm. Then you\'re subscribed.', subVeil);
    check('…and the message is in view, not off the screen (|C1497)', doneBox[0] >= 0 && doneBox[1] <= doneBox[2], doneBox);
    check('…and under it, where to look if it isn\'t in the inbox (Dec 30, in chat)', (await pg.textContent('.sub-junk')) === 'Not in your inbox? Look in your junk or spam folder, and mark it Not spam so the updates reach you.', await pg.textContent('.subscribe'));
    await shot(pg, 'subscribe-done');
    const cmail = g.__mail[g.__mail.length - 1], ctok = (cmail.body.match(/#\/s\/confirm\/([0-9a-f]{32})/) || [])[1];
    check('…and the confirming email went to that address, linking back to the site', g.__mail.length === subMail + 1 && cmail.to === 'pat@example.org' && !!ctok && cmail.body.indexOf(SITE + '#/s/confirm/' + ctok) !== -1, cmail.body);
    await pg.goto(SITE + '#/s/confirm/' + ctok); await pg.waitForSelector('#view h1');
    check('its link: "You\'re subscribed", with Go to the case', (await pg.textContent('#view h1')) === 'You\'re subscribed' && /news on Newtown waste facility/.test(await pg.textContent('#view')) &&
      (await pg.getAttribute('#view a.btn', 'href')) === '#/c/' + kid, await pg.textContent('#view'));
    await pg.reload(); await pg.waitForFunction(() => (document.querySelector('#view h1') || {}).textContent === 'You\'re already subscribed');
    check('its link tapped again: "You\'re already subscribed", and nothing changes (Dec 30, in chat)', /news on Newtown waste facility/.test(await pg.textContent('#view')), await pg.textContent('#view'));
    check('signed out: no page errors', errs.length === 0, errs);
    await ctx.close();
    // The Caseworker posts an update, emailed; then switches the document to public, and closes the case.
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('[data-guide="case-post"]');
    check('a Caseworker sees 1 subscribed: Pat L. · 36104, and 36104: 1', /1 subscribed/.test(await pg.textContent('.subscribers')) && /36104: 1/.test(await pg.textContent('.subscribers .chips')) &&
      (await pg.textContent('.subscribers li')) === 'Pat L. · 36104' && /Email the subscribers \(1\)/.test(await pg.textContent('[data-guide="case-post"]')), await pg.textContent('.subscribers'));
    const upMail = g.__mail.length;
    await pg.fill('[data-guide="case-post"] textarea', '121 Disposal withdrew its application before the Board of Adjustment.');
    slow = 800; await pg.click('[data-guide="case-post"] .btn.primary');
    await pg.waitForSelector('.working-veil:not([hidden])');
    const upVeil = await pg.textContent('.working-veil');
    await pg.waitForSelector('.working-veil', { state: 'hidden' }); slow = 0;
    await pg.waitForSelector('.update');
    check('the notice shows above the dimmed screen (|C1520)', Number(await pg.$eval('#toast', e => getComputedStyle(e).zIndex)) > Number(await pg.$eval('.working-veil', e => getComputedStyle(e).zIndex)), null);
    check('Post dims the screen with "Posting…"; then "Posted, and emailed to 1 of 1."', upVeil === 'Posting…' && /Posted, and emailed to 1 of 1\./.test(await pg.textContent('#toast')), [upVeil, await pg.textContent('#toast')]);
    check('…the update on the page, with "Emailed to 1 of 1 · posted by Ana A."', /121 Disposal withdrew/.test(await pg.textContent('.update')) && /Emailed to 1 of 1 · posted by Ana A\./.test(await pg.textContent('.update')), await pg.textContent('.update'));
    const umail = g.__mail[g.__mail.length - 1];
    check('…and the email to Pat: the update, the case\'s link, why, and Unsubscribe', g.__mail.length === upMail + 1 && umail.to === 'pat@example.org' && umail.subject === 'Newtown waste facility: an update' &&
      umail.body.indexOf(SITE + '#/c/' + kid) !== -1 && /Unsubscribe, with one tap: /.test(umail.body) && umail.body.indexOf('#/s/stop/' + ctok) !== -1, umail.body);
    // Change an update on the page (|C1501): the email already sent stays.
    await pg.click('.update .btn >> text=Change');
    check('Change: its words in a box, saying the email already sent stays as it was', /The email already sent stays as it was/.test(await pg.textContent('.update')), null);
    await pg.fill('.update textarea', '121 Disposal withdrew its application before the Board of Adjustment on Dec 17.');
    const mailB4 = g.__mail.length;
    await pg.click('.update .btn >> text=Save');
    await pg.waitForFunction(() => /Changed /.test(document.querySelector('.update').textContent));
    check('…saved: the new words, "Changed" with its time, and no email', /on Dec 17\./.test(await pg.textContent('.update .note')) && g.__mail.length === mailB4, await pg.textContent('.update'));
    await pg.fill('[data-guide="case-post"] textarea', 'A test to remove.');
    await pg.uncheck('[data-guide="case-post"] input[type=checkbox]');
    await pg.click('[data-guide="case-post"] .btn.primary'); await pg.waitForFunction(() => document.querySelectorAll('.update').length === 2);
    pg.once('dialog', d => d.accept());
    await pg.click('.update >> nth=0 >> .btn >> text=Remove');
    await pg.waitForFunction(() => document.querySelectorAll('.update').length === 1);
    check('Remove: off the page; the first update stays', /121 Disposal/.test(await pg.textContent('.update')), null);
    // Light formatting (|Q1167): B, I and • over the box, drawn on the page.
    check('B, I and • over the box, saying a web address becomes a link', (await pg.$$eval('[data-guide="case-post"] .fmt-bar .btn', bs => bs.map(b => b.getAttribute('aria-label')).join('|'))) === 'Bold|Italic|Bulleted list' &&
      /A web address becomes a link by itself\./.test(await pg.textContent('[data-guide="case-post"] .fmt-bar')), null);
    await pg.fill('[data-guide="case-post"] textarea', 'The hearing is Jan 21');
    await pg.$eval('[data-guide="case-post"] textarea', t => t.setSelectionRange(15, 21));
    await pg.click('[data-guide="case-post"] .fmt-bar .btn[aria-label=Bold]');
    await pg.$eval('[data-guide="case-post"] textarea', t => { t.value += '\nBring a neighbor\nSee https://example.org/agenda'; const a = t.value.indexOf('Bring'); t.setSelectionRange(a, a + 16); });
    await pg.click('[data-guide="case-post"] .fmt-bar .btn[aria-label="Bulleted list"]');
    check('…Bold wraps what\'s picked; • starts its line', (await pg.inputValue('[data-guide="case-post"] textarea')) === 'The hearing is **Jan 21**\n- Bring a neighbor\nSee https://example.org/agenda', await pg.inputValue('[data-guide="case-post"] textarea'));
    await pg.click('[data-guide="case-post"] .btn.primary'); await pg.waitForFunction(() => document.querySelectorAll('.update').length === 2);
    check('…posted: bold, a bulleted list and a link on the page', (await pg.textContent('.update .formatted b')) === 'Jan 21' && (await pg.textContent('.update .formatted li')) === 'Bring a neighbor' &&
      (await pg.getAttribute('.update .formatted a', 'href')) === 'https://example.org/agenda', await pg.innerHTML('.update .formatted'));
    pg.once('dialog', d => d.accept());
    await pg.click('.update >> nth=0 >> .btn >> text=Remove'); await pg.waitForFunction(() => document.querySelectorAll('.update').length === 1);
    // A follow-up under the update (|Q1171).
    await pg.click('.update .c-acts .btn >> text=Follow up');
    await pg.fill('.follow-composer textarea', 'The Board meets on it again on Jan 21.');
    await pg.uncheck('.follow-composer input[type=checkbox]');
    await pg.click('.follow-composer .btn.primary'); await pg.waitForSelector('.update .follow-up');
    check('Follow up: under its update, "Follow-up" with its time, and its words', /^Follow-up · /.test(await pg.textContent('.follow-up .when')) && /meets on it again on Jan 21/.test(await pg.textContent('.follow-up .formatted')) &&
      (await pg.$$('.updates > .update')).length === 1, await pg.textContent('.updates'));
    check('…its documents: the one from its Council item, marked with it, a link (|C1507)', /From its agenda item, CC Tue, Dec 1 · Item 7/.test(await pg.textContent('.case-docs')), await pg.textContent('.case-docs'));
    // The bar with the case's name, as the title card scrolls away (|C1501).
    check('the title bar is hidden at the top of the page', await pg.isHidden('#casebar'), null);
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForSelector('#casebar:not([hidden])');
    check('…scrolled down: the bar shows the case\'s name, under the site\'s header', /Newtown waste facility/.test(await pg.textContent('#casebar')) &&
      (await pg.$eval('#casebar', e => Math.round(e.getBoundingClientRect().top))) === (await pg.$eval('.top', e => Math.round(e.offsetHeight))) + 6 &&
      (await pg.$eval('#casebar', e => getComputedStyle(e).position)) === 'fixed', null);
    // Fixed, the bar moves nothing: scrolling a little, then back, never flickers it (|C1516).
    const flicker = await pg.evaluate(async () => {
      const bar = document.getElementById('casebar'); let flips = 0, was = bar.hidden;
      const mo = new MutationObserver(() => { if (bar.hidden !== was) { flips++; was = bar.hidden; } }); mo.observe(bar, { attributes: true });
      const h1 = document.querySelector('#view h1'), y = h1.getBoundingClientRect().top + scrollY;
      for (const dy of [0, 5, 10, 15, 20, 25, 30]) { scrollTo(0, y - 60 + dy); await new Promise(r => setTimeout(r, 60)); }
      mo.disconnect(); return flips;
    });
    check('…and scrolling past the title flips it once at most, with no flicker', flicker <= 1, flicker);
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForSelector('#casebar:not([hidden])');
    await pg.click('#casebar'); await pg.waitForFunction(() => scrollY === 0);
    check('…a tap on it goes back to the top', (await pg.evaluate(() => scrollY)) === 0, null);
    await pg.waitForTimeout(120);
    check('…and back at the top, the bar is gone (it stayed there on a laptop, Dec 24)', await pg.isHidden('#casebar'), null);
    // A laptop's window: scrolled down and quickly back up, the bar comes and goes with the title.
    await pg.setViewportSize({ width: 1440, height: 860 });
    await pg.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await pg.waitForSelector('#casebar:not([hidden])');
    await pg.evaluate(async () => { for (let y = scrollY; y > 0; y -= 400) { scrollTo(0, y); await new Promise(r => requestAnimationFrame(r)); } scrollTo(0, 0); });
    await pg.waitForTimeout(120);
    check('…on a laptop\'s window too: scrolled quickly back to the top, no bar', await pg.isHidden('#casebar'), null);
    await pg.setViewportSize({ width: 390, height: 844 });
    await pg.click('.case-docs .doc .toggle');
    await pg.waitForFunction(() => /Public on this page: on/.test(document.querySelector('.case-docs .doc').textContent));
    check('Public on this page: on', (await pg.getAttribute('.case-docs .doc .toggle', 'aria-pressed')) === 'true', null);
    await shot(pg, '24-case-caseworker');
    // Dec 27, 2026: Add a document right on the case's page, in the Library's own sheet; it goes on this case too.
    await pg.waitForTimeout(2500);   // the last notice gone
    if (process.env.SHOT) { const dc = await pg.$('.case-docs'); await dc.scrollIntoViewIfNeeded(); await pg.screenshot({ path: path.join(__dirname, 'shots', '24b-case-documents.png') }); }
    // A fresh load draws the page, then again once who you are comes back; the first answer can land after the second draw began.
    slow = 500;
    await pg.evaluate(() => { window.dispatchEvent(new Event('hashchange')); setTimeout(() => window.dispatchEvent(new Event('hashchange')), 100); });
    await pg.waitForTimeout(1600); slow = 0;
    await pg.waitForSelector('.case-docs');
    const copies = (await pg.$$eval('#view section.card.on-case', s => s.length)) + '|' + (await pg.$$eval('#view section.card.case-docs', s => s.length));
    check('a case\'s page drawn twice at once, as a fresh load does, shows once, not twice (your words, Dec 27: "two duplicate versions of the page")', copies === '1|1', copies);
    await pg.click('.case-docs .btn >> text=Add a document');
    await pg.waitForSelector('#docsheet:not([hidden])');
    const cardsOrder = await pg.$$eval('#view section.card', cs => cs.map(x => x.className));
    check('the case\'s documents are a card of their own, Documents, right after On this case, with Add a document in it (your words, Dec 27)',
      cardsOrder.indexOf('card case-docs') === cardsOrder.indexOf('card on-case') + 1 && (await pg.textContent('.case-docs h2')) === 'Documents' && !(await pg.$('.on-case .btn >> text=Add a document')), cardsOrder);
    check('Add a document on a case\'s page opens the Library\'s sheet, saying it goes on this case too, with its places',
      (await pg.textContent('#doc-head')) === 'Add a document' && /^It goes on .+ too\./.test(await pg.textContent('#doc-say')) && await pg.isVisible('#doc-file') && await pg.isChecked('#doc-library'),
      [await pg.textContent('#doc-say'), await pg.textContent('#doc-places')]);
    const csheets = () => Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets;
    const linksBefore = csheets()['Case links'].data.length;
    await pg.setInputFiles('#doc-file', { name: 'Bodycam policy.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 a policy') });
    await pg.fill('#doc-title', 'The bodycam policy');
    await pg.click('#doc-go');
    await pg.waitForSelector('#docsheet[hidden]', { state: 'attached', timeout: 8000 });
    await pg.waitForTimeout(300);
    const docLink = csheets()['Case links'].data.slice(linksBefore).find(r => /^doc:/.test(r[1]));
    check('…Share: the document goes on the case, its link kept in the Case links tab', !!docLink && docLink[0] === kid, csheets()['Case links'].data.slice(linksBefore));
    await pg.waitForSelector('.case-docs .docs-waiting, .case-docs .doc >> text=The bodycam policy', { timeout: 8000 }).catch(() => {});
    check('…and the case\'s page says it\'s on it: waiting for an admin, or listed if it needed none', /Waiting for an admin to approve: The bodycam policy/.test(await pg.textContent('.case-docs')) ||
      /The bodycam policy/.test(await pg.textContent('.case-docs .doc-title >> nth=0').catch(() => '')), await pg.textContent('.case-docs'));
    check('a Caseworker\'s case page: no page errors', errs.length === 0, errs);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.update');
    check('signed out now: the update, with no "Emailed"; the document shows, public', /121 Disposal withdrew/.test(await pg.textContent('.updates')) && !/Emailed/.test(await pg.textContent('.updates')) &&
      !!(await pg.$('.case-docs .doc a.doc-title')) && /Public on this page/.test(await pg.textContent('.case-docs .doc')), await pg.textContent('.case-docs'));
    await pg.goto(SITE + '#/s/stop/' + ctok); await pg.waitForSelector('#view h1');
    check('the Unsubscribe link: "You\'re unsubscribed", with the way back to subscribe again', (await pg.textContent('#view h1')) === 'You\'re unsubscribed' && /No more emails will come about Newtown waste facility\./.test(await pg.textContent('#view')) &&
      cbook.Subscribers.data.find(r => r[2] === 'pat@example.org')[6] === 'Unsubscribed', await pg.textContent('#view'));
    check('signed out, the case: no page errors', errs.length === 0, errs);
    await ctx.close();
    // Comments and questions on the case's page (|M1953, |Q1173–|Q1177): signed out, Sign in; a member asks; the one running it answers.
    g.__clock(later += 16 * 6e4);
    g.__api('askCode', { email: 'lee@example.org' });
    g.__api('verify', { email: 'lee@example.org', code: g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1], name: 'Lee M.' });
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.case-talk .wall');
    check('signed out, a case\'s page: Comments and questions, right below Updates, saying to sign in to read them (|Q1175 (a))', (await pg.textContent('.case-talk h2')) === 'Comments and questions' &&
      /Sign in to read the comments/.test(await pg.textContent('.case-talk')) && await pg.$eval('.updates', e => e.nextElementSibling.classList.contains('case-talk')), await pg.textContent('.case-talk'));
    await signIn(pg, 'lee@example.org');
    await pg.waitForSelector('.case-talk .composer textarea');
    const talkMail = g.__mail.length;
    await pg.fill('.case-talk .composer textarea', 'When does the Board of Adjustment hear it next?');
    slow = 800; await pg.click('.case-talk .composer .btn.primary');
    await pg.waitForSelector('.working-veil:not([hidden])');
    const talkVeil = await pg.textContent('.working-veil');
    await pg.waitForSelector('.working-veil', { state: 'hidden' }); slow = 0;
    await pg.waitForSelector('.case-talk .comment');
    check('signed in, a member asks: Post dims the screen with "Posting…", and the question shows with their name, unmarked', talkVeil === 'Posting…' && /Lee M\./.test(await pg.textContent('.case-talk .comment .c-head')) &&
      /When does the Board of Adjustment hear it next\?/.test(await pg.textContent('.case-talk .comment')) && !(await pg.$('.case-talk .runs-tag')), talkVeil);
    const tm = g.__mail.slice(talkMail);
    check('…and Ana, who runs the case, gets an email linking to it (|Q1176 (a))', tm.length === 1 && tm[0].to === 'ana@example.org' && tm[0].body.indexOf(SITE + '#/c/' + kid + '/C') !== -1, tm.map(m => m.to));
    const qlink = (tm[0].body.match(/#\/c\/K[0-9a-f]{10}\/C[A-Za-z0-9]+/) || [''])[0];
    check('a question: no page errors', errs.length === 0, errs);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + qlink); await pg.waitForSelector('.case-talk .comment.flash');
    check('the email\'s link opens the case at the question, marked', /When does the Board/.test(await pg.textContent('.case-talk .comment.flash')), null);
    await pg.click('.case-talk .comment .btn >> text=Reply');
    await pg.fill('.case-talk .composer textarea', 'January 21. We will post an update before then.');
    await pg.click('.case-talk .composer .btn.primary');
    await pg.waitForSelector('.case-talk .comment.reply');
    check('Ana replies: under the question, "Runs this case" beside the name (|Q1177 (a))', (await pg.textContent('.case-talk .comment.reply .runs-tag')) === 'Runs this case' &&
      /Ana A\./.test(await pg.textContent('.case-talk .comment.reply .c-head')), await pg.textContent('.case-talk .comment.reply'));
    await shot(pg, '24b-case-talk');
    const tagBox = await pg.$eval('.case-talk .comment.reply .c-head', e => [e.scrollWidth, e.clientWidth, e.getBoundingClientRect().height]);
    check('…the name, the tag and the time on one line at phone width, nothing off the side', tagBox[0] <= tagBox[1] + 1 && tagBox[2] < 30 &&
      (await pg.evaluate(() => document.documentElement.scrollWidth)) <= 390, tagBox);
    check('replying: no page errors', errs.length === 0, errs);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.case-talk .wall');
    check('signed out again: "2 comments so far.", their words kept for members', /2 comments so far\./.test(await pg.textContent('.case-talk')) && !/When does the Board/.test(await pg.textContent('.case-talk')), await pg.textContent('.case-talk'));
    await ctx.close();
    // Share (|Q1178–|Q1186): at first for admins only, until an admin shows it to everyone; its menu, the QR code in it (|Q1179),
    // the flyer (look B), and its link: the case's share page (f/K…/), which opens the page at Subscribe.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.subscribe');
    check('signed out, at first: no Share (admins only, |Q1186 (a))', !(await pg.$('.share-btn')), null);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'owner@example.org');
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.share-btn');
    check('an admin sees Share, "Only admins see Share for now.", and Show Share to everyone', /Only admins see Share for now\./.test(await pg.textContent('#view > .card')) &&
      (await pg.textContent('.share-all')) === 'Show Share to everyone', await pg.textContent('#view > .card'));
    pg.once('dialog', dl => dl.accept());
    await pg.click('.share-all'); await pg.waitForSelector('.share-all >> text=Hide Share from everyone');
    check('…which, after OK, shows it to everyone: "Everyone sees Share now."', /Everyone sees Share now\./.test(await pg.textContent('#toast')) && !/Only admins see Share/.test(await pg.textContent('#view > .card')), await pg.textContent('#toast'));
    check('the admin\'s switch: no page errors', errs.length === 0, errs);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: SITE.replace(/\/$/, '') });
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.share-btn');
    await pg.click('.share-btn'); await pg.waitForSelector('#sharesheet:not([hidden]) .share-opt');
    const opts = await pg.$$eval('#sharesheet .share-opt', a => a.map(x => x.textContent));
    check('signed out, Share on a case\'s page: "Share this case", its name, and the choices, the QR code first', (await pg.textContent('#sh-head')) === 'Share this case' &&
      (await pg.textContent('#sharesheet .sh-what')) === 'Newtown waste facility' && opts.join('|') === 'Show QR code|Text message|Email|Facebook|WhatsApp|X|Copy link', opts);
    const hrefs = await pg.$$eval('#sharesheet a.share-opt', a => a.map(x => x.getAttribute('href'))), shareUrl = SITE + 'f/' + kid + '/';
    const dec = hrefs.map(h => decodeURIComponent(h));
    check('…each carries the link (the case\'s share page) and says what it is', hrefs[0].startsWith('sms:?&body=') && dec[0].includes('Follow the case "Newtown waste facility" on MCEW') && dec[0].endsWith(shareUrl) &&
      hrefs[1].startsWith('mailto:?subject=') && dec[1].includes('subject=Follow the case "Newtown waste facility"') && dec[1].endsWith(shareUrl) &&
      hrefs[2] === 'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(shareUrl) && hrefs[3].startsWith('https://wa.me/?text=') && dec[3].endsWith(shareUrl) &&
      hrefs[4].startsWith('https://twitter.com/intent/tweet?text=') && dec[4].endsWith('&url=' + shareUrl), dec);
    check('…the apps open in a new tab; no "Other apps" where the browser has no share menu of its own', (await pg.getAttribute('#sharesheet a.share-opt >> nth=2', 'target')) === '_blank' && !opts.includes('Other apps'), null);
    await pg.click('#sharesheet .share-opt >> text=Copy link'); await pg.waitForSelector('#toast.show');
    check('Copy link: "Link copied.", the link on the clipboard', (await pg.textContent('#toast')) === 'Link copied.' && (await pg.evaluate(() => navigator.clipboard.readText())) === shareUrl, await pg.textContent('#toast'));
    await pg.click('#sharesheet .share-opt >> text=Show QR code'); await pg.waitForSelector('#sharesheet canvas.qr');
    const qr = await pg.$eval('#sharesheet canvas.qr', cv => { const x = cv.getContext('2d'); const px = (a, b) => x.getImageData(a, b, 1, 1).data[0];
      return { w: cv.width, h: cv.height, shown: cv.getBoundingClientRect().width, corner: px(5, 5), finder: px(4 * 8 + 4, 4 * 8 + 4), data: cv.toDataURL('image/png') }; });
    check('Show QR code: a large code, white round its edge, its corner square dark, and Save picture and Back', qr.w >= 200 && qr.h > qr.w && qr.corner === 255 && qr.finder === 0 &&
      qr.shown <= 320 && /Point a phone's camera at it/.test(await pg.textContent('#sharesheet')) && !!(await pg.$('#sharesheet .btn >> text=Save picture')), [qr.w, qr.h, qr.shown, qr.corner, qr.finder]);
    if (process.env.QR_OUT) fs.writeFileSync(process.env.QR_OUT, Buffer.from(qr.data.split(',')[1], 'base64'));
    await shot(pg, '24c-share-qr');
    const [fl] = await Promise.all([pg.waitForEvent('download'), pg.click('#sharesheet .btn >> text=Save picture')]);
    const flBytes = fs.readFileSync(await fl.path());
    check('Save picture: the flyer (look B, |Q1184 (a)), 1200 by 630, "MCEW case flyer.png"', fl.suggestedFilename() === 'MCEW case flyer.png' &&
      flBytes.readUInt32BE(16) === 1200 && flBytes.readUInt32BE(20) === 630, [fl.suggestedFilename(), flBytes.readUInt32BE(16), flBytes.readUInt32BE(20)]);
    if (process.env.FLYER_OUT) fs.writeFileSync(process.env.FLYER_OUT, flBytes);
    await pg.click('#sharesheet .btn >> text=Back'); await pg.waitForSelector('#sharesheet .share-opts');
    check('…Back: the menu again', (await pg.$$('#sharesheet .share-opt')).length === 7, null);
    await pg.click('#sharesheet .x');
    await ctx.close();
    // Where the browser has a share menu of its own (a phone): Other apps hands it the title, the words and the link.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.addInitScript(() => { navigator.share = d => { window.__shared = d; return Promise.resolve(); }; });
    await pg.goto(SITE + '#/c/' + kid); await pg.reload(); await pg.waitForSelector('.share-btn');
    await pg.click('.share-btn'); await pg.click('#sharesheet .share-opt >> text=Other apps');
    const handed = await pg.evaluate(() => window.__shared);
    check('Other apps, on a phone: the phone\'s own menu gets the link and the words', !!handed && handed.url === SITE + 'f/' + kid + '/' && /^Follow the case "Newtown waste facility"/.test(handed.text), handed);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await pg.addInitScript(() => { navigator.share = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' })); });
    await pg.goto(SITE + '#/c/' + kid); await pg.reload(); await pg.waitForSelector('.share-btn');
    await pg.click('.share-btn'); await pg.click('#sharesheet .share-opt >> text=Other apps'); await pg.waitForSelector('#toast.show.bad');
    check('…and where a frame stops it opening, a notice says so', (await pg.textContent('#toast')) === 'Your phone\'s share menu can\'t open here. Use one of the choices above.', await pg.textContent('#toast'));
    await ctx.close();
    // The shared link: the page at Subscribe, open, with no box focused.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '?follow=' + kid); await pg.waitForSelector('.sub-form');
    check('the shared link opens the case\'s page with Subscribe open, nothing focused, at #/c/…/subscribe', !(await pg.$('.sub-open')) && await pg.isVisible('.sub-form') &&
      (await pg.evaluate(() => location.hash)) === '#/c/' + kid + '/subscribe' && (await pg.evaluate(() => document.activeElement.tagName)) !== 'INPUT', await pg.evaluate(() => location.href));
    check('sharing: no page errors', errs.length === 0, errs);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('#view .btn >> text=Close the case');
    pg.once('dialog', d => d.accept());
    await pg.click('#view .btn >> text=Close the case');
    await pg.waitForSelector('#view .btn >> text=Reopen');
    check('Close the case: it says it\'s closed; no Subscribe, no box to post', /This case is closed: no more updates are coming\./.test(await pg.textContent('#view > .card')) && !(await pg.$('.sub-form')) && !(await pg.$('[data-guide="case-post"]')), null);
    check('…and no Share, since it can\'t be subscribed to', !(await pg.$('.share-btn')), null);
    await pg.goto(SITE + '#/'); await pg.waitForSelector('[data-guide="cases"]:not([hidden])');
    check('…and on the home page, a Caseworker sees "No cases yet" with New case', /No cases yet/.test(await pg.textContent('[data-guide="cases"]')), null);
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Member';
    check('closing: no page errors', errs.length === 0, errs);
    await ctx.close();
    // Grants (round 2): a Grant curator's grant, its dates on the calendar, and the calendar's switches.
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Grant curator';
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'ana@example.org');
    await pg.waitForSelector('[data-guide="grants"]:not([hidden])');
    const gOrder = await pg.$$eval('#view > *', es => es.filter(e => !e.hidden).map(e => e.getAttribute('data-guide') || e.className).join(','));
    check('a Grant curator: Grants we\'re following below Coming up and Recently, "No grants yet", and New grant; no Cases section with no cases to run', /coming-up,grants$/.test(gOrder) &&
      /No grants yet\. Press New grant to start one\./.test(await pg.textContent('[data-guide="grants"]')) && !!(await pg.$('[data-guide="new-grant"]')) && !/cases/.test(gOrder), gOrder);
    await pg.click('[data-guide="new-grant"]');
    await pg.waitForSelector('#casesheet:not([hidden])');
    check('New grant: a deadline or Open, an amount or award range, important dates, and its agenda items optional', (await pg.textContent('#casesheet .cs-head')) === 'New grant' && await pg.isVisible('#casesheet .cs-deadline') &&
      /Open: it takes applications any time/.test(await pg.textContent('#casesheet .cs-grant')) && await pg.isVisible('#casesheet .cs-amount') && (await pg.textContent('#casesheet .cs-pick .label')) === 'Its agenda items (optional)', null);
    await pg.fill('#casesheet .cs-title', 'Section 319 grants');
    await pg.fill('#casesheet .cs-summary', 'Nonpoint source pollution projects in our watersheds.');
    await pg.fill('#casesheet .cs-deadline', '2026-12-15');
    await pg.fill('#casesheet .cs-amount', '$5,000 to $25,000');
    await pg.click('#casesheet .cs-grant .btn >> text=Add a date'); await pg.click('#casesheet .cs-grant .btn >> text=Add a date');
    await pg.fill('#casesheet .cs-date >> nth=0 >> input[type=date]', '2026-12-30'); await pg.fill('#casesheet .cs-date >> nth=0 >> .cs-what', 'Letter of intent due');
    await pg.fill('#casesheet .cs-date >> nth=1 >> input[type=date]', '2026-12-08'); await pg.fill('#casesheet .cs-date >> nth=1 >> .cs-what', 'Webinar');
    check('on a phone, New grant doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await pg.click('#casesheet .btn.primary');
    await pg.waitForSelector('.grant-dates');
    const gid = (await pg.evaluate(() => location.hash)).slice(4);
    check('the grant\'s page: GRANT, its deadline, amount, few lines, and its important dates in date order', (await pg.textContent('#view > .card .tag')) === 'GRANT' &&
      (await pg.textContent('.grant-facts .when')) === 'Deadline: Tuesday, December 15, 2026' && (await pg.textContent('.grant-amount')) === 'Amount: $5,000 to $25,000' &&
      (await pg.$$eval('.grant-dates li', ls => ls.map(l => l.textContent).join('|'))) === 'Tue, Dec 8, 2026 · Webinar|Wed, Dec 30, 2026 · Letter of intent due', gid);
    check('…"Subscribe to updates on this grant", "On this grant", and Close the grant', (await pg.textContent('.subscribe h2')) === 'Subscribe to updates on this grant' && (await pg.textContent('.on-case h2')) === 'On this grant' &&
      !!(await pg.$('#view .btn >> text=Close the grant')) && /this grant's updates/.test(await pg.textContent('.sub-form')), null);
    await shot(pg, '25-grant');
    // Change is for those who run it (|C1527): a grant nobody is on (as one an admin made) has none for a Grant curator.
    cbook.Cases.data.find(r => r[0] === gid)[12] = '';
    await pg.reload(); await pg.waitForSelector('.grant-dates');
    check('a grant a Grant curator isn\'t on: no Change, no box to post (|C1527)', !(await pg.$('#view .btn >> text=Change')) && !(await pg.$('[data-guide="case-post"]')), null);
    cbook.Cases.data.find(r => r[0] === gid)[12] = accounts.find(r => r[1] === 'ana@example.org')[0];
    await pg.reload(); await pg.waitForSelector('.grant-dates');
    await pg.goto(SITE + '#/'); await pg.waitForSelector('[data-guide="grants"] .mrow');
    const gChips = async () => pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip.gr')).map(d => d.querySelector('.num').textContent).join(','));
    check('the calendar: GR on the 8th, 15th and 30th; Coming up has the webinar; Grants we\'re following has the grant with its deadline and amount', (await gChips()) === '8,15,30' &&
      /^GRANT Section 319 grants Tue, Dec 8 · Webinar$/.test((await pg.$$eval('[data-guide="coming-up"] .mrow', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ').trim()))).find(t => /^GRANT/.test(t)) || '') &&
      /^GRANT Section 319 grants Deadline: Tue, Dec 15, 2026 · \$5,000 to \$25,000$/.test((await pg.$eval('[data-guide="grants"] .mrow', e => e.innerText)).replace(/\s+/g, ' ').trim()), await gChips());
    await shot(pg, '26-calendar-grants');
    await pg.click('.switches .switch[data-layer=grants]');
    check('Grants switched off: no GR on the calendar, none in Coming up', (await gChips()) === '' && !(await pg.$$eval('[data-guide="coming-up"] .mrow', rs => rs.some(r => /^GRANT/.test(r.innerText)))) &&
      (await pg.getAttribute('.switches .switch[data-layer=grants]', 'aria-pressed')) === 'false', null);
    await pg.reload(); await pg.waitForSelector('.grid .chip');
    check('…and this phone remembers it', (await gChips()) === '' && (await pg.getAttribute('.switches .switch[data-layer=grants]', 'aria-pressed')) === 'false', null);
    await pg.click('.switches .switch[data-layer=grants]');
    await pg.click('.switches .switch[data-layer=gov]');
    check('Local government off, Grants back on: only the grant\'s days have chips', (await pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip')).map(d => d.querySelector('.num').textContent).join(','))) === '8,15,30', null);
    await pg.click('.switches .switch[data-layer=gov]');
    check('…and Local government back on: CC on the 1st again', (await pg.$$eval('.grid .day', ds => ds.filter(d => d.querySelector('.chip.cc')).map(d => d.querySelector('.num').textContent).join(','))).split(',')[0] === '1', null);
    await pg.click('.grid .chip.gr >> nth=0');
    await pg.waitForSelector('.grant-dates');
    check('a GR chip opens the grant', (await pg.evaluate(() => location.hash)) === '#/c/' + gid, null);
    await pg.goto(SITE + '#/m/2026-12-01/city-council'); await pg.waitForSelector(it7 + ' .item-top .more');
    await pg.click(it7 + ' .item-top .more');
    check('an item\'s ⋯, for a Grant curator: Add to a grant', (await pg.$$eval(it7 + ' .menu .btn', bs => bs.map(x => x.textContent).join('|'))) === 'Add to a grant', null);
    await pg.click(it7 + ' [data-guide="menu-case"]'); await pg.waitForSelector('#casechooser:not([hidden]) .cc-row');
    check('…its chooser: "Add to a grant", the grant, and New grant', (await pg.textContent('#casechooser .cc-head')) === 'Add to a grant' && /^Section 319 grants/.test(await pg.textContent('#casechooser .cc-row')) &&
      !!(await pg.$('#casechooser .btn >> text=New grant')) && !(await pg.$('#casechooser .btn >> text=New case')), null);
    check('grants: no page errors', errs.length === 0, errs);
    await ctx.close();
    accounts.find(r => r[1] === 'ana@example.org')[3] = 'Member';
    // Who runs it (|Q1166): for an admin, its people with ×, and Add someone.
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'owner@example.org');
    await pg.goto(SITE + '#/c/' + kid); await pg.waitForSelector('.run-by');
    check('an admin sees "Run by Ana A." with ×, and Add someone (none to add: no other Caseworkers)', /^Run by Ana A\./.test(await pg.textContent('.run-by')) && !!(await pg.$('.run-by .btn[aria-label="Take Ana A. off"]')) &&
      (await pg.textContent('.run-by select option')) === 'No Caseworkers to add' && /needs the Caseworker role/.test(await pg.textContent('.run-by .hint')), await pg.textContent('.run-by'));
    await pg.click('.run-by .btn[aria-label="Take Ana A. off"]');
    await pg.waitForFunction(() => /the admins only, so far/.test(document.querySelector('.run-by').textContent));
    check('× takes Ana off: run by the admins only, so far', cbook.Cases.data.find(r => r[0] === kid)[12] === '', null);
    check('who runs it: no page errors', errs.length === 0, errs);
    await ctx.close();
    // The warning, for an admin: without the review sentence.
    ({ pg, ctx, errs } = await open(b, true));
    await signIn(pg, 'owner@example.org');
    await pg.goto(SITE + '#/documents'); await pg.waitForSelector('.doc');
    await pg.click('#view .btn >> text=Add a document'); await pg.waitForSelector('#docsheet:not([hidden])');
    check('Add a document, for an admin: the warning, without "An admin reviews every upload…"', await pg.isVisible('#doc-warn') && await pg.isHidden('#doc-warn-review'), null);
    await ctx.close();
    // The preview (|S9-P22), as the dev link serves it: one file, asking the backend by google.script.run.
    require('child_process').execFileSync('node', [path.join(ROOT, 'tools', 'preview.js')]);
    const before0 = posted.length, sheds0 = fetchedSheds.length;
    ({ pg, ctx, errs } = await open(b, false, { preview: true }));
    await pg.waitForSelector('.grid .chip');
    check('the preview: its notice at the top, and the calendar, from the backend by google.script.run', /^Preview, on the dev link: only you can open it\./.test(await pg.textContent('.preview-bar')) &&
      (await pg.$$('.grid .chip')).length >= 3 && posted.length === before0, posted.length - before0);
    check('on a phone, the preview doesn\'t run off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '13-preview');
    await pg.click('.explore a');
    await pg.waitForSelector('.leaflet-mcewSheds-pane path');
    await pg.waitForSelector('.leaflet-mcewDots-pane path');
    check('…its explorer: Leaflet from cdnjs, the watersheds from inside the page, and the pinned item', (await pg.$$('#ex-map .leaflet-mcewSheds-pane path')).length === 37 && fetchedSheds.length === sheds0 &&
      cdnjs.some(u => u.endsWith('/leaflet.js')) && cdnjs.some(u => u.endsWith('/leaflet.css')), [fetchedSheds.length - sheds0, cdnjs]);
    await pg.click('#who .btn');
    await pg.fill('#si-email', 'owner@example.org'); await pg.click('#si-go');
    await pg.waitForSelector('#si-code-row:not([hidden])');
    await pg.fill('#si-code', g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/)[1]); await pg.click('#si-go');
    await pg.waitForSelector('#signin', { state: 'hidden' });
    check('…signing in works there too: you, as an admin', /MCEW Admin · admin/.test(await pg.textContent('#who')) && posted.length === before0, await pg.textContent('#who'));
    check('the preview: no page errors', errs.length === 0, errs);
    await ctx.close();
    // In the preview, a case's emails link back to the preview (?go=, |S10-P4), and that link opens the page there.
    cbook.Cases.data.find(r => r[0] === kid)[5] = 'Following';   // reopened, in the Sheet
    ({ pg, ctx, errs } = await open(b, false, { preview: true, go: 'c/' + kid }));
    await pg.waitForSelector('.sub-open');
    check('the preview opened at ?go=c/…: the case\'s page', (await pg.textContent('#view h1')) === 'Newtown waste facility', await pg.evaluate(() => location.hash));
    await pg.click('.sub-open');
    await pg.fill('.sub-form input[type=email]', 'bo@example.org'); await pg.fill('.sub-form input[autocomplete=given-name]', 'Bo'); await pg.fill('.sub-form input[autocomplete=postal-code]', '36108');
    await pg.click('.sub-form .btn.primary'); await pg.waitForSelector('.sub-done');
    const pmail = g.__mail[g.__mail.length - 1], ptok = (pmail.body.match(/go=s%2Fconfirm%2F([0-9a-f]{32})/) || [])[1];
    check('…Subscribe there: its confirming email links back to the preview', pmail.to === 'bo@example.org' && !!ptok && pmail.body.indexOf(PV + '&go=s%2Fconfirm%2F' + ptok) !== -1, pmail.body);
    await ctx.close();
    ({ pg, ctx, errs } = await open(b, false, { preview: true, go: 's%2Fconfirm%2F' + ptok }));   // as if it came still encoded
    await pg.waitForSelector('#view h1');
    check('…and that link, in the preview: "You\'re subscribed"', (await pg.textContent('#view h1')) === 'You\'re subscribed', await pg.textContent('#view'));
    check('the preview\'s links: no page errors', errs.length === 0, errs);
    await ctx.close();
    // Share in the preview (|Q1178): the preview's own link, at Subscribe; and the QR code from the copy inside the page.
    ({ pg, ctx, errs } = await open(b, false, { preview: true, go: 'c/' + kid + '/subscribe' }));
    await pg.waitForSelector('.sub-form');
    check('the preview at ?go=c/…/subscribe: Subscribe open', !(await pg.$('.sub-open')) && await pg.isVisible('.sub-form'), null);
    await pg.click('.share-btn'); await pg.waitForSelector('#sharesheet:not([hidden]) .share-opt');
    const pvh = decodeURIComponent(await pg.getAttribute('#sharesheet a.share-opt >> nth=0', 'href'));
    check('…its Share hands out the live site\'s link, the one that works for anyone (|Q1186 (a))', pvh.endsWith(SITE + 'f/' + kid + '/'), pvh);
    await pg.click('#sharesheet .share-opt >> text=Show QR code'); await pg.waitForSelector('#sharesheet canvas.qr');
    check('…and the QR code shows, from the copy inside the page', !!(await pg.$('#sharesheet canvas.qr')), null);
    check('sharing in the preview: no page errors', errs.length === 0, errs);
    await ctx.close();
  } catch (e) { fail++; console.log('FAIL crashed: ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' ')); }
  await b.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})();

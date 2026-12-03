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

const g = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'], SITE_URL: SITE } });
let slow = 0;   // ms the stand-in backend waits before answering, to see a press while it waits
g.__places['40 East Fleming Road'] = { lat: 32.3601, lng: -86.2502 };   // the geocoder's suggestion for item 7
// Map tiles and OpenStreetMap's search, stood in: a blank tile, and one place found.
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const FOUND = [{ display_name: '40 East Fleming Road, Montgomery, Alabama', lat: '32.3605', lon: '-86.2510' }];
const searched = [];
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
  await pg.route('https://tile.openstreetmap.org/**', rt => rt.fulfill({ contentType: 'image/png', body: TILE }));
  await pg.route('https://nominatim.openstreetmap.org/**', rt => { searched.push(rt.request().url()); rt.fulfill({ contentType: 'application/json', body: JSON.stringify(FOUND), headers: { 'access-control-allow-origin': '*' } }); });
  await pg.route(API, async rt => {
    const out = g.doPost({ postData: { contents: rt.request().postData() } });
    if (slow) await new Promise(r => setTimeout(r, slow));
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
    check('signed out, there\'s no Add to the calendar', !(await pg.$('.intro .btn')), null);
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
    await pg.waitForSelector(it7 + ' .more');
    check('an admin: ⋯ on each item card, and the map only behind it', !!(await pg.$('#item-2026-12-01-City-Council-3 .more')) && await pg.isHidden(it7 + ' .menu'), null);
    await pg.click(it7 + ' .more');
    await pg.click(it7 + ' .menu .btn >> text=Map');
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
    check('on a phone, with the map open, nothing runs off the side', (await overflow(pg)) <= 0, await overflow(pg));
    await shot(pg, '7-map');
    await pg.click('#mp-save');
    await pg.waitForFunction(() => /^Saved/.test(document.getElementById('toast').textContent));
    const placed = () => Object.values(g.__books).find(x => x.name === 'MCEW Public — community').sheets.Places.data.find(r => r[0] === '2026-12-01|City Council|7');
    check('Save: kept for admins only, and ⋯ says so', (await pg.textContent('#toast')) === 'Saved: only admins see it.' && placed()[3] === 'Draft' && placed()[1] === 32.3605 &&
      (await pg.textContent(it7 + ' .menu .btn')) === 'Map (not public yet)', placed());
    await pg.click('#mp-approve');
    await pg.waitForFunction(() => /^Approved/.test(document.getElementById('toast').textContent));
    check('Approve: public', (await pg.textContent('#toast')) === 'Approved: everyone can see it now.' && placed()[3] === 'Approved' && /Public/.test(await pg.textContent('#mp-say')), placed());
    await pg.click('#mp-close');
    check('the admin\'s run: no page errors', errs.length === 0, errs);
    await ctx.close();

    // Someone signed out: ⋯ only where a pin is approved; the pin, and directions.
    ({ pg, ctx, errs } = await open(b, true));
    await pg.goto(SITE + '#/m/2026-12-01/city-council');
    await pg.waitForSelector(it7 + ' .more');
    check('signed out: ⋯ on item 7, which has an approved pin, and none on item 3', !(await pg.$('#item-2026-12-01-City-Council-3 .more')), null);
    await pg.click(it7 + ' .more');
    await pg.click(it7 + ' .menu .btn >> text=Map');
    await pg.waitForSelector('#mapsheet .leaflet-marker-icon');
    check('…its map: the pin, Directions in Apple Maps and Google Maps, and no admin\'s buttons or suggestion', (await pg.getAttribute('#mp-apple', 'href')) === 'https://maps.apple.com/?daddr=32.3605,-86.251' &&
      (await pg.getAttribute('#mp-google', 'href')) === 'https://www.google.com/maps/dir/?api=1&destination=32.3605,-86.251' && await pg.isHidden('#mp-save') && await pg.isHidden('#mp-approve') &&
      await pg.isHidden('#mp-find') && !(await pg.$('.leaflet-tooltip')), await pg.getAttribute('#mp-apple', 'href'));
    await shot(pg, '8-map-public');
    check('signed out: no page errors', errs.length === 0, errs);
    await ctx.close();
  } catch (e) { fail++; console.log('FAIL crashed: ' + String(e && e.stack || e).split('\n').slice(0, 4).join(' ')); }
  await b.close();
  console.log(pass + ' passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})();

// The public backend on a made-up docket: the calendar, a meeting, signing in with a code,
// comments and replies, reactions, reports, an admin hiding a comment, and the limits.
// Run: node test/api.test.js
const { load } = require('./gas');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + '  → ' + JSON.stringify(got)); } };

const NOW = Date.parse('2026-12-03T18:00:00Z');
const g = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'], SITE_URL: 'https://example.org/mcew/' } });
const H = ['', 'Meeting Body', 'Meeting Date', 'Item #', 'Case / Docket ID', 'Property Address / Location', 'Zoning District', 'Presented By', 'Representing',
  'Subject / Request Summary', 'Priority / Interest Level', 'AI Generated Content', 'Reference Links / Docs', 'Research & Regulatory Notes',
  'Talking Points / Hearing Strategy', 'Case', 'Outcome', 'Vote', 'Source', 'Suggested case', 'Added'];
const row = o => H.map(h => (h in o ? o[h] : ''));
g.__tracker('TRK', [H,
  row({ 'Meeting Body': 'City Council', 'Meeting Date': new g.Date('2026-12-01T06:00:00Z'), 'Item #': 7, 'Case / Docket ID': 'RZ-2026-015', 'Property Address / Location': '40 East Fleming Road',
    'Subject / Request Summary': 'Rezone from FH to M-3 for concrete crushing.', 'Priority / Interest Level': 'High · Oppose', 'Talking Points / Hearing Strategy': 'PRIVATE NOTE', 'Outcome': 'Deferred', 'Vote': '6-3' }),
  row({ 'Meeting Body': 'City Council', 'Meeting Date': '2026-12-01', 'Item #': 3, 'Case / Docket ID': 'DP-2026-040', 'Property Address / Location': '100 Example Street', 'Subject / Request Summary': 'A development plan.' }),
  row({ 'Meeting Body': 'Board of Adjustment', 'Meeting Date': '2026-12-17', 'Item #': 3, 'Case / Docket ID': 'BD-2026-070', 'Property Address / Location': '1401 North Decatur Street', 'Subject / Request Summary': 'An administrative review of use classification.' }),
  row({ 'Meeting Body': 'Board of Adjustment', 'Meeting Date': '12/17/2026', 'Item #': 4, 'Case / Docket ID': 'BD-2026-071', 'Property Address / Location': '1401 North Decatur Street', 'Subject / Request Summary': 'A special exception for a Class E use.' }),
  row({ 'Meeting Body': 'Planning Commission', 'Meeting Date': '2026-12-10', 'Item #': 1, 'Case / Docket ID': 'DP-2026-037', 'Property Address / Location': '250 Example Road', 'Subject / Request Summary': 'A warehouse.' }),
  row({ 'Meeting Body': 'County Commission', 'Meeting Date': '2026-12-02', 'Item #': 1, 'Case / Docket ID': 'X-1', 'Subject / Request Summary': 'Not one of the three.' })
]);
const api = g.__api;

// Before setup.
check('before setup: "The site isn\'t set up yet."', api('meetings').error === 'The site isn\'t set up yet.', api('meetings'));
const said = g.setup();
const book = Object.values(g.__books).find(b => b.name === 'MCEW Public — community');
check('setup makes the community Sheet with its twenty-one tabs (Cases, Case updates, Case links and Subscribers new, |S10-P4), and reads the agenda: "' + said + '"', /the agenda has 5 items/.test(said) &&
  Object.keys(book.sheets).join(',') === 'Accounts,Codes,Sessions,Comments,Reactions,Reports,Invites,Events,Places,Documents,Results,Live,Guides,Guide views,Agenda,Meeting setup,Meeting times,Cases,Case updates,Case links,Subscribers', said);

// The calendar and a meeting.
const ms = api('meetings').data.meetings;
check('the calendar: four meetings of the three bodies, in date order, with their item counts; the County Commission isn\'t one',
  ms.map(m => m.date + ' ' + m.body + ' ' + m.items).join(' / ') === '2026-12-01 City Council 2 / 2026-12-10 Planning Commission 1 / 2026-12-17 Board of Adjustment 2', ms);
const mt = api('meeting', { body: 'City Council', date: '2026-12-01' }).data;
const it7 = mt.items.find(i => i.item === '7');
check('a meeting: its items in item order, with their public columns', mt.items.map(i => i.item).join(',') === '3,7' && it7.caseId === 'RZ-2026-015' && it7.outcome === 'Deferred' && it7.vote === '6-3' && it7.key === '2026-12-01|City Council|7', mt.items);
check('…and none of the tracker\'s own: priority, notes, talking points', !JSON.stringify(mt).includes('PRIVATE NOTE') && !JSON.stringify(mt).includes('Oppose') && !('priority' in it7), Object.keys(it7));
check('a date typed 12/17/2026 is the same meeting as 2026-12-17', api('meeting', { body: 'Board of Adjustment', date: '2026-12-17' }).data.items.length === 2, null);
check('no meeting that day: says so', /There's no City Council meeting on 2026-12-02/.test(api('meeting', { body: 'City Council', date: '2026-12-02' }).error), null);

// Signing in.
const code = () => (g.__mail[g.__mail.length - 1].subject.match(/(\d{6})$/) || [])[1];
check('a bad email: "That doesn\'t look like an email address."', api('askCode', { email: 'nope' }).error === 'That doesn\'t look like an email address.', null);
const a1 = api('askCode', { email: 'Ana@Example.org' });
check('a code is emailed (from your own address, with no SEND_FROM), good for 15 minutes', a1.ok && g.__mail.length === 1 && g.__mail[0].to === 'ana@example.org' && g.__mail[0].from === '' && /^\d{6}$/.test(code()) && /It works for 15 minutes/.test(g.__mail[0].body), g.__mail[0]);
check('the wrong code: "That isn\'t the code we sent."', api('verify', { email: 'ana@example.org', code: '000000' }).error === 'That isn\'t the code we sent.', null);
const v1 = api('verify', { email: 'ana@example.org', code: code() }).data;
check('the right code, the first time: it asks for a name', v1.needName === true, v1);
const v2 = api('verify', { email: 'ana@example.org', code: code(), name: '  Ana  A. ' }).data;
const ana = v2.token;
check('with a name: signed in as "Ana A.", a member', ana && v2.me.name === 'Ana A.' && v2.me.admin === false, v2);
check('the code works once', /run out/.test(api('verify', { email: 'ana@example.org', code: code(), name: 'X' }).error), null);
check('the email is never sent to the page', !JSON.stringify(v2).includes('example.org'), v2);
api('askCode', { email: 'ana@example.org' }); api('askCode', { email: 'ana@example.org' });
check('a 4th code in 15 minutes: refused', /3 codes in 15 minutes/.test(api('askCode', { email: 'ana@example.org' }).error), null);
g.__clock(NOW + 16 * 6e4);
api('askCode', { email: 'owner@example.org' });
const adm = api('verify', { email: 'owner@example.org', code: code(), name: 'MCEW Admin' }).data;
check('an email in ADMIN_EMAILS signs in as an admin', adm.me.admin === true, adm.me);
for (let i = 0; i < 6; i++) api('verify', { email: 'cal@example.org', code: '111111' });
api('askCode', { email: 'cal@example.org' });
const c1 = code();
for (let i = 0; i < 5; i++) api('verify', { email: 'cal@example.org', code: '999999' });
check('five wrong tries: even the right code is refused', /Too many tries/.test(api('verify', { email: 'cal@example.org', code: c1, name: 'Cal' }).error), null);
// Codes from Help A Brother Out's address, the way the litter app sends.
g.LOCAL.SEND_FROM = 'sender@example.org';
check('SEND_FROM set: setup says codes go out from it', /Codes go out from sender@example\.org, as the litter app's do\./.test(g.setup()), g.setup());
g.__clock(NOW + 40 * 6e4);
api('askCode', { email: 'dee@example.org' });
const last = g.__mail[g.__mail.length - 1];
check('…and the code is sent from it, as Help A Brother Out Foundation, to the one who asked', last.from === 'Help A Brother Out Foundation <sender@example.org>' && last.to === 'dee@example.org' && last.who === 'me' &&
  /^Your MCEW sign-in code: \d{6}$/.test(last.subject) && /It works for 15 minutes\./.test(last.body), last);
check('me: signed in, or not', api('me', { token: ana }).data.me.name === 'Ana A.' && api('me', { token: 'nonsense' }).data.me === null, null);

// Comments.
const key = '2026-12-01|City Council|7';
check('commenting signed out: "Sign in first."', api('comment', { item: key, text: 'Hi' }).error === 'Sign in first.', null);
const t1 = api('comment', { token: ana, item: key, text: '  The trucks would come right past the school.  ' }).data;
check('a comment: in the thread, by Ana A., trimmed, marked as hers', t1.comments.length === 1 && t1.comments[0].name === 'Ana A.' && t1.comments[0].text === 'The trucks would come right past the school.' && t1.comments[0].mine, t1.comments);
const cid = t1.comments[0].id;
const t2 = api('comment', { token: adm.token, item: key, text: 'Thanks: noted for the Council.', parent: cid }).data;
check('a reply sits under it', t2.comments.length === 1 && t2.comments[0].replies.length === 1 && t2.comments[0].replies[0].name === 'MCEW Admin', t2.comments);
const t3 = api('comment', { token: ana, item: key, text: 'A reply to the reply.', parent: t2.comments[0].replies[0].id }).data;
check('a reply to a reply stays one level deep', t3.comments[0].replies.length === 2, t3.comments[0].replies.map(r => r.text));
check('a reply to another item\'s comment: refused', /isn't on this item/.test(api('comment', { token: ana, item: '2026-12-01|City Council|3', text: 'x', parent: cid }).error), null);
check('an empty comment, and one too long: refused', /Write something/.test(api('comment', { token: ana, item: key, text: '   ' }).error) && /2,000 characters/.test(api('comment', { token: ana, item: key, text: 'x'.repeat(2001) }).error), null);
check('an item that isn\'t on the docket: refused', /isn't on the docket/.test(api('comment', { token: ana, item: '2026-12-01|City Council|99', text: 'x' }).error), null);
check('the meeting counts its comments', api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === key).comments === 3 &&
  api('meetings').data.meetings[0].comments === 3, null);
for (let i = 0; i < 8; i++) api('comment', { token: ana, item: key, text: 'Comment ' + i });
check('the 11th comment in an hour: refused', /10 comments this hour/.test(api('comment', { token: ana, item: key, text: 'one more' }).error), null);

// Reactions, reports, hiding.
let r = api('react', { token: ana, target: 'i:' + key, reaction: '👍' }).data;
check('a 👍 on the item, marked as hers', r.itemReactions['👍'].n === 1 && r.itemReactions['👍'].mine, r.itemReactions);
r = api('react', { token: ana, target: 'i:' + key, reaction: '👍' }).data;
check('pressed again, it\'s taken back', r.itemReactions['👍'].n === 0, r.itemReactions);
r = api('react', { token: adm.token, target: 'c:' + cid, reaction: '❤️' }).data;
check('a ❤️ on a comment', r.comments[0].reactions['❤️'].n === 1, r.comments[0].reactions);
check('a reaction that isn\'t one of the three: refused', /React with one of/.test(api('react', { token: ana, target: 'c:' + cid, reaction: '🔥' }).error), null);
// A report (|Q1044 (a)): kept, and emailed to the admins with a link to the comment.
check('reporting your own comment: refused', api('report', { token: ana, commentId: cid, why: 'x' }).error === 'That\'s your own comment.', null);
const rid = t2.comments[0].replies[0].id, sentBefore = g.__mail.length;
const rp = api('report', { token: ana, commentId: rid, why: 'test' }).data;
const rmail = g.__mail[g.__mail.length - 1];
check('a report is kept, and told to the one admin', rp.reported && rp.told === 1 && book.sheets.Reports.data.length === 2 && g.__mail.length === sentBefore + 1, [rp, book.sheets.Reports.data.length]);
check('…by email from Help A Brother Out to the admin: who reported, the comment and who wrote it, the item, why', rmail.to === 'owner@example.org' &&
  rmail.from === 'Help A Brother Out Foundation <sender@example.org>' && rmail.subject === 'MCEW: a comment was reported' &&
  /^Ana A\. reported a comment on MCEW\./.test(rmail.body) && /The comment, by MCEW Admin:\n"Thanks: noted for the Council\."/.test(rmail.body) &&
  /On: City Council, December 1, item 7 \(RZ-2026-015\): Rezone from FH to M-3/.test(rmail.body) && /Why: test/.test(rmail.body), rmail.body);
check('…with a link that opens the comment on the page', rmail.body.includes('https://example.org/mcew/#/m/2026-12-01/city-council/7/' + rid), rmail.body);
const rp2 = api('report', { token: ana, commentId: rid, why: 'again' }).data;
check('reporting it again: no second row and no second email', rp2.already === true && book.sheets.Reports.data.length === 2 && g.__mail.length === sentBefore + 1, rp2);
const more = [];
for (let i = 0; i < 5; i++) more.push(api('comment', { token: adm.token, item: '2026-12-01|City Council|3', text: 'Admin note ' + i }).data.comments[i].id);
for (let i = 0; i < 4; i++) api('report', { token: ana, commentId: more[i] });
check('a 6th report in an hour from one person: refused', /5 reports this hour/.test(api('report', { token: ana, commentId: more[4] }).error) && book.sheets.Reports.data.length === 6, book.sheets.Reports.data.length);
check('a member can\'t hide a comment', /Only an admin/.test(api('hide', { token: ana, commentId: cid }).error), null);
api('hide', { token: adm.token, commentId: cid });
const seen = api('thread', { item: key, token: ana }).data.comments.find(c => c.id === cid), seenAdmin = api('thread', { item: key, token: adm.token }).data.comments.find(c => c.id === cid);
check('hidden: others see it\'s hidden without its words; an admin still sees them', seen.hidden && seen.text === '' && seenAdmin.text === 'The trucks would come right past the school.', [seen, seenAdmin]);
check('…and it no longer counts on the meeting', api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === key).comments === 10, null);
api('hide', { token: adm.token, commentId: cid, hidden: false });
check('shown again', !api('thread', { item: key, token: ana }).data.comments.find(c => c.id === cid).hidden, null);
// The sign-in wall (|S9-P25): the comments' words for members only; how many, for anyone.
const walled = api('thread', { item: key }), stale = api('thread', { item: key, token: 'nonsense' });
check('signed out, an item\'s comments: refused, "Sign in to read the comments."', walled.ok === false && walled.error === 'Sign in to read the comments.' && walled.code === 'signed-out' && !('data' in walled), walled);
check('…and with a sign-in that no longer works', stale.ok === false && stale.code === 'signed-out', stale);
check('…while how many there are still shows to anyone, on the agenda and the calendar', api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === key).comments === 11 &&
  api('meetings').data.meetings[0].comments > 0, null);
// Inviting people, for an admin.
check('a member can\'t invite', /Only an admin/.test(api('invite', { token: ana, emails: 'bee@example.org' }).error), null);
check('an address that isn\'t one: refused, named', /These don't look like email addresses: not-an-email\./.test(api('invite', { token: adm.token, emails: 'bee@example.org, not-an-email' }).error), null);
check('nothing to send to: refused', /at least one email address/.test(api('invite', { token: adm.token, emails: '  ' }).error), null);
const mailBefore = g.__mail.length;
const iv = api('invite', { token: adm.token, emails: 'Bee@Example.org\nana@example.org; bee@example.org', note: 'Come talk about the Fleming Road case.' }).data;
const im = g.__mail.slice(mailBefore);
check('two invitations (one address twice counts once); Ana has signed in before, and the page is told so', iv.sent === 2 && iv.members.join() === 'ana@example.org' && im.length === 2 && book.sheets.Invites.data.length === 3, [iv, im.length]);
check('…each from Help A Brother Out, from the admin by name, with the note, the link, and how to sign in', im[0].to === 'bee@example.org' && im[0].from === 'Help A Brother Out Foundation <sender@example.org>' &&
  im[0].subject === 'MCEW Admin invited you to MCEW' && /MCEW Admin wrote:\n"Come talk about the Fleming Road case\."/.test(im[0].body) &&
  /Open it: https:\/\/example\.org\/mcew\//.test(im[0].body) && /use this email address \(bee@example\.org\)/.test(im[0].body), im[0]);
const many = n => Array.from({ length: n }, (_, i) => 'p' + n + '-' + i + '@example.org').join('\n');
check('more than 20 at once: refused', /more than 20 at once/.test(api('invite', { token: adm.token, emails: many(21) }).error), null);
api('invite', { token: adm.token, emails: many(20) }); api('invite', { token: adm.token, emails: many(19) });
check('more than 50 in a day: refused, with how many are left', /more than 50 invitations today\. 9 left\./.test(api('invite', { token: adm.token, emails: 'x1@example.org\n' + many(9) }).error), null);
// The calendar, from an admin (|S9-P16): a meeting before its agenda, and other events.
g.__clock(NOW + 3 * 36e5);
const A = adm.token, mOn = (d, b) => api('meetings').data.meetings.find(x => x.date === d && x.body === b);
check('a member can\'t change the calendar', /Only an admin can change the calendar/.test(api('saveEvent', { token: ana, kind: 'City Council', date: '2026-12-15' }).error), null);
check('an entry needs what it is, a date, and (another event) a title', /Pick what it is/.test(api('saveEvent', { token: A, kind: 'Picnic', date: '2026-12-15' }).error) &&
  /Pick its date/.test(api('saveEvent', { token: A, kind: 'City Council', date: '' }).error) && /Give it a title/.test(api('saveEvent', { token: A, kind: 'Event', date: '2026-12-12' }).error), null);
const dec15 = api('saveEvent', { token: A, kind: 'City Council', date: '2026-12-15', time: '17:00', note: 'The agenda is posted the Friday before.' }).data;
const m15 = mOn('2026-12-15', 'City Council');
check('a Council meeting before its agenda: on the calendar, waiting for its agenda, with its time and note', m15 && m15.pending === true && m15.items === 0 && m15.time === '17:00' && m15.note === 'The agenda is posted the Friday before.' && m15.id === dec15.id, m15);
check('…one entry a day for a body: a second is refused', /already has an entry that day/.test(api('saveEvent', { token: A, kind: 'City Council', date: '2026-12-15' }).error), null);
const p15 = api('meeting', { body: 'City Council', date: '2026-12-15' }).data;
check('…and it opens: no items yet, with its entry', p15.pending === true && p15.items.length === 0 && p15.entry.time === '17:00', p15);
api('saveEvent', { token: A, kind: 'City Council', date: '2026-12-01', time: '17:00' });
const m01 = mOn('2026-12-01', 'City Council');
check('an entry for a meeting whose agenda is in: one meeting, its items and its time', m01.items === 2 && !m01.pending && m01.time === '17:00' && api('meetings').data.meetings.filter(x => x.date === '2026-12-01').length === 1, m01);
check('the date and time are kept as text in the Sheet, so it can\'t turn them into its own', book.sheets.Events.data.slice(1).every(r => /^'\d{4}-\d\d-\d\d$/.test(r[2]) && (r[3] === '' || /^'\d\d:\d\d$/.test(r[3]))), book.sheets.Events.data);
check('a link that isn\'t a web address: refused', /starts http/.test(api('saveEvent', { token: A, kind: 'Event', date: '2026-12-12', title: 'X', link: 'ftp://example.org' }).error), null);
const ev = api('saveEvent', { token: A, kind: 'Event', date: '2026-12-12', time: '10:00', title: 'Creek clean-up', place: 'Example Park', link: 'https://example.org/creek', note: 'Gloves provided.' }).data;
const mEv = mOn('2026-12-12', 'Event');
check('another event: on the calendar with its title, time and place', mEv && mEv.title === 'Creek clean-up' && mEv.time === '10:00' && mEv.place === 'Example Park' && mEv.id === ev.id, mEv);
const e1 = api('event', { id: ev.id }).data.event;
check('…its own page: title, date, time, place, link, note', e1.title === 'Creek clean-up' && e1.date === '2026-12-12' && e1.link === 'https://example.org/creek' && e1.note === 'Gloves provided.' && e1.key === 'ev|' + ev.id, e1);
const te = api('comment', { token: ana, item: 'ev|' + ev.id, text: 'I can bring bags.' }).data;
check('…comments on it, as on an agenda item (|Q1045 (a)), counted on the calendar', te.comments.length === 1 && te.item.title === 'Creek clean-up' && !('_row' in te.item) && mOn('2026-12-12', 'Event').comments === 1, te.item);
const re = api('react', { token: ana, target: 'i:ev|' + ev.id, reaction: '❤️' }).data;
check('…and reactions', re.itemReactions['❤️'].n === 1, re.itemReactions);
api('report', { token: A, commentId: te.comments[0].id, why: 'test' });
const em = g.__mail[g.__mail.length - 1];
check('a report on an event\'s comment: the email names the event, and its link opens the event', /On: the event "Creek clean-up", December 12/.test(em.body) &&
  em.body.includes('https://example.org/mcew/#/e/' + ev.id + '/' + te.comments[0].id), em.body);
api('saveEvent', { token: A, id: dec15.id, kind: 'City Council', date: '2026-12-15', time: '18:00', note: '' });
check('an entry changed: its new time, still one entry', mOn('2026-12-15', 'City Council').time === '18:00' && book.sheets.Events.data.filter(r => r[1] === 'City Council' && String(r[2]) === "'2026-12-15").length === 1, mOn('2026-12-15', 'City Council'));
check('a member can\'t remove an entry', /Only an admin/.test(api('removeEvent', { token: ana, id: dec15.id }).error), null);
api('removeEvent', { token: A, id: dec15.id });
check('removed: the Dec 15 meeting is off the calendar', !mOn('2026-12-15', 'City Council'), null);
check('an event that isn\'t there: says so', /isn't on the calendar now/.test(api('event', { id: 'Enope' }).error), null);
check('the meetings list in date order, the bodies first on a day, then events', api('meetings').data.meetings.map(x => x.date.slice(5) + ' ' + (x.title || x.body)).join(' / ') ===
  '12-01 City Council / 12-10 Planning Commission / 12-12 Creek clean-up / 12-17 Board of Adjustment', api('meetings').data.meetings);
// Where an item is (|S9-P17): a pin an admin places, public only once approved; a suggestion from the address.
g.__places['40 East Fleming Road'] = { lat: 32.3601, lng: -86.2502 };
g.__places['1401 North Decatur Street'] = { lat: 33.9, lng: -84.4 };   // found, but outside the city
const pk = '2026-12-01|City Council|7';
const pa = api('place', { token: A, item: pk }).data;
check('an admin opens an item\'s map: a suggestion from its address, looked for inside Montgomery, and no pin yet', pa.pin === null && pa.suggestion.lat === 32.3601 && pa.suggestion.from === '40 East Fleming Road' &&
  g.__geocoded.join() === '40 East Fleming Road, Montgomery, AL', [pa, g.__geocoded]);
api('place', { token: A, item: pk });
check('…the suggestion is kept, so it\'s looked for once', g.__geocoded.length === 1, g.__geocoded);
const pm = api('place', { token: ana, item: pk }).data;
check('a member: no pin, and never the suggestion', pm.pin === null && !('suggestion' in pm) && pm.state === '', pm);
check('a member can\'t place a pin', /Only an admin can place a pin/.test(api('savePlace', { token: ana, item: pk, lat: 32.36, lng: -86.25 }).error), null);
check('a pin needs a spot on the map', /Put the pin on the map first/.test(api('savePlace', { token: A, item: pk, lat: '', lng: -86.25 }).error), null);
const ps = api('savePlace', { token: A, item: pk, lat: 32.36012345678, lng: -86.2533 }).data;
check('Save: the admin\'s pin, not public yet', ps.pin.lat === 32.360123 && ps.state === 'Draft' && api('place', { token: ana, item: pk }).data.pin === null, ps);
const itm = t => api('meeting', { token: t, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === pk).pin;
check('…an admin sees it marked on the agenda; a member and someone signed out don\'t', itm(A) === 'Draft' && itm(ana) === '' && itm('') === '', [itm(A), itm(ana)]);
api('savePlace', { token: A, item: pk, lat: 32.3611, lng: -86.2540, approve: true });
const pub = api('place', { item: pk }).data;
check('Approve: public, to anyone, signed in or not', pub.pin.lat === 32.3611 && pub.state === 'Approved' && itm('') === 'Approved' && !('suggestion' in pub), pub);
api('savePlace', { token: A, item: pk, lat: 32.3611, lng: -86.2540 });
check('Save again: back to admins only', api('place', { item: pk }).data.pin === null && itm('') === '', null);
const pc = api('place', { token: A, item: '2026-12-01|City Council|3' }).data;
check('an address the geocoder can\'t find: no suggestion', pc.suggestion === null && g.__geocoded.length === 2, pc);
const pd = api('place', { token: A, item: '2026-12-17|Board of Adjustment|3' }).data;
check('a spot found outside the city isn\'t suggested', pd.suggestion === null, pd);
check('an event has no pin: its place is in its words', /its own words/.test(api('place', { token: A, item: 'ev|' + ev.id }).error), null);
check('the Places tab: one row an item', book.sheets.Places.data.length === 4, book.sheets.Places.data.length);
// The explorer's agenda items (|S9-P22): approved pins only, with what lists and opens them.
check('pins: none while item 7\'s pin is for admins only', api('pins').data.pins.length === 0, api('pins').data);
api('savePlace', { token: A, item: pk, lat: 32.3611, lng: -86.2540, approve: true });
api('savePlace', { token: A, item: '2026-12-01|City Council|3', lat: 32.37, lng: -86.30 });
const pins = api('pins').data.pins;
check('pins: item 7 once approved, and not item 3, which is saved for admins only', pins.length === 1 && pins[0].key === pk && pins[0].lat === 32.3611 && pins[0].lng === -86.254 &&
  pins[0].date === '2026-12-01' && pins[0].body === 'City Council' && pins[0].item === '7' && pins[0].caseId === 'RZ-2026-015' && /concrete crushing/.test(pins[0].subject), pins);
check('…only what lists and opens it: none of the tracker\'s own words, and no one\'s account', Object.keys(pins[0]).sort().join() === 'address,body,caseId,date,item,key,lat,lng,subject' &&
  !JSON.stringify(pins).includes('PRIVATE') && !JSON.stringify(pins).includes('Oppose'), Object.keys(pins[0]));
// The preview (|S9-P22): the same answers by google.script.run, and its page on the dev link.
check('apiRun answers as doPost does, as JSON text', g.apiRun(JSON.stringify({ action: 'pins' })) === JSON.stringify(api('pins')), g.apiRun(JSON.stringify({ action: 'pins' })));
check('apiRun: a request it can\'t read, or doesn\'t know, says so', JSON.parse(g.apiRun('{nope')).error === 'That request wasn\'t readable.' && JSON.parse(g.apiRun('{"action":"dropTables"}')).error === 'Unknown request.', null);
const gone = JSON.parse(g.apiRun(JSON.stringify({ action: 'savePlace', token: 'nope', item: pk, lat: 1, lng: 1 })));
check('apiRun: an error keeps its code, as doPost\'s does ("' + gone.code + '")', gone.ok === false && gone.code === 'signed-out' && gone.code === api('savePlace', { token: 'nope', item: pk, lat: 1, lng: 1 }).code, gone);
const fs = require('fs'), path = require('path'), PV = path.join(__dirname, '..', 'backend', 'Preview.html');
const had = fs.existsSync(PV) ? fs.readFileSync(PV) : null;
if (had) fs.renameSync(PV, PV + '.away');
check('?p=preview with no Preview.html: "There\'s no preview here."', JSON.parse(g.doGet({ parameter: { p: 'preview' } }).s).error === 'There\'s no preview here.', null);
fs.writeFileSync(PV, '<p>the preview</p>');
const pg = g.doGet({ parameter: { p: 'preview' } });
check('?p=preview: the page, titled, with the phone\'s viewport', pg.html === '<p>the preview</p>' && pg.title === 'MCEW · Preview' && pg.meta.viewport === 'width=device-width, initial-scale=1', pg);
fs.unlinkSync(PV);
if (had) fs.renameSync(PV + '.away', PV);
check('without ?p=preview, doGet answers as before', JSON.parse(g.doGet({ parameter: {} }).s).data.name === 'MCEW Public' && JSON.parse(g.doGet().s).data.name === 'MCEW Public', null);
// Documents (|S9-P25): members only; a member shares, an admin approves and says where each shows.
g.LOCAL.DOCS_FOLDER_ID = 'ROOT';
g.DriveApp.__folder('ROOT', 'MCEW Documents');
const B64 = s => Buffer.from(s).toString('base64'), files = g.DriveApp.__files, folderOf = id => g.DriveApp.__folders[files[id].parent].name;
api('askCode', { email: 'bee@example.org' });
const bee = api('verify', { email: 'bee@example.org', code: code(), name: 'Bee B.' }).data.token;
const shed7 = g.shedOf_(32.3611, -86.254), sheds = g.SHEDS;
check('item 7\'s approved pin is in a watershed the backend knows: ' + (sheds[shed7] || {}).n, /^\d{12}$/.test(shed7), shed7);
const out1 = api('docs', { place: 'item:' + pk }), up0 = api('uploadDoc', { places: ['item:' + pk], name: 'a.pdf', data: B64('x') });
check('signed out, documents: refused, and nothing can be shared', out1.code === 'signed-out' && up0.code === 'signed-out', [out1, up0]);
const mOut = api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === pk), mIn = api('meeting', { token: bee, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === pk);
check('signed out, an agenda item says nothing about documents; signed in, how many (none yet)', !('docs' in mOut) && mIn.docs === 0, [Object.keys(mOut), mIn.docs]);
const mailsBefore = g.__mail.length;
const u1 = api('uploadDoc', { token: ana, places: ['item:' + pk], name: 'Truck route.pdf', type: 'application/pdf', title: '  The truck route  ', note: 'From the hearing.', data: B64('%PDF-1.4 truck route') });
const d1 = u1.data && u1.data.doc;
check('a member shares a PDF on item 7: waiting for approval, private, in Waiting for approval', d1 && d1.state === 'Waiting' && d1.title === 'The truck route' && d1.url === '' &&
  folderOf(Object.keys(files).pop()) === 'Waiting for approval' && files[Object.keys(files).pop()].sharing === 'PRIVATE', u1);
const dmail = g.__mail[g.__mail.length - 1];
check('…and the admins are emailed, with what it is, where it would show, and the Library\'s link', g.__mail.length === mailsBefore + 1 && dmail.subject === 'MCEW: a document is waiting for approval' && dmail.to === 'owner@example.org' &&
  /^Ana A\. shared a document on MCEW\./.test(dmail.body) && /Title: The truck route/.test(dmail.body) && /Where it would show: City Council, 2026-12-01, item 7/.test(dmail.body) && dmail.body.includes('https://example.org/mcew/#/documents'), dmail.body);
const seenBy = t => api('docs', { token: t, place: 'item:' + pk }).data.docs;
check('waiting: only its sharer and the admins see it; the admin with its link', seenBy(bee).length === 0 && seenBy(ana).length === 1 && seenBy(ana)[0].mine && seenBy(A)[0].url.startsWith('https://drive.google.com/file/d/'), [seenBy(bee), seenBy(ana)]);
check('a program can\'t be shared', /can't be shared here/.test(api('uploadDoc', { token: ana, places: ['library'], name: 'setup.exe', data: B64('MZ') }).error), null);
const big = api('uploadDoc', { token: ana, places: ['library'], name: 'big.pdf', data: 'A'.repeat(Math.ceil(20 * 1024 * 1024 / 3) * 4 + 12) });
check('over 20 MB: refused, saying where to send it', /over 20 MB\. For a larger file, email it, or a link to it, to helpabrotherout\.319@gmail\.com, and an admin will add it\./.test(big.error), big.error);
check('a place the site doesn\'t know, or none: refused', /isn't one the site knows/.test(api('uploadDoc', { token: ana, places: ['shed:000000000000'], name: 'a.pdf', data: B64('x') }).error) &&
  /Say where it shows/.test(api('uploadDoc', { token: ana, places: [], name: 'a.pdf', data: B64('x') }).error) && /isn't one the site knows/.test(api('uploadDoc', { token: ana, places: ['item:2026-12-01|City Council|99'], name: 'a.pdf', data: B64('x') }).error), null);
check('a member can\'t approve or place one', /Only an admin/.test(api('placeDoc', { token: ana, id: d1.id, approve: true }).error), null);
const p1 = api('placeDoc', { token: A, id: d1.id, places: ['item:' + pk, 'shed:' + shed7, 'library'], approve: true }).data.doc;
const f1 = Object.values(files).find(f => f.name === 'Truck route.pdf');
check('an admin approves it, in three places: Shared, its link open to whoever has it', p1.state === 'Approved' && p1.places.join() === 'item:' + pk + ',shed:' + shed7 + ',library' &&
  folderOf(f1.id) === 'Shared' && f1.sharing === 'ANYONE_WITH_LINK/VIEW', [p1, f1.sharing]);
check('…now any member sees it on item 7, on its watershed, and in the Library', seenBy(bee).length === 1 && api('docs', { token: bee, place: 'shed:' + shed7 }).data.docs.length === 1 &&
  api('docs', { token: bee, place: 'library' }).data.docs.length === 1 && seenBy(bee)[0].url.startsWith('https://drive.google.com/file/d/'), seenBy(bee));
const w1 = api('uploadDoc', { token: A, places: ['shed:' + shed7], name: 'Watershed plan.pdf', type: 'application/pdf', data: B64('%PDF plan') }).data.doc;
check('an admin\'s own document is approved as it\'s shared', w1.state === 'Approved', w1);
const on7 = seenBy(bee), viaShed = on7.find(d => d.id === w1.id);
check('a watershed\'s document shows on the agenda items pinned in it, saying so', on7.length === 2 && viaShed && viaShed.via === sheds[shed7].n &&
  api('docs', { token: bee, place: 'item:' + pk }).data.shed.code === shed7, on7);
check('…and item 7 counts both; item 3, with no pin, none', api('meeting', { token: bee, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === pk).docs === 2 &&
  api('meeting', { token: bee, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === '2026-12-01|City Council|3').docs === 0, null);
const mine = api('uploadDoc', { token: bee, places: ['library'], name: 'Notes.txt', type: 'text/plain', data: B64('notes') }).data.doc;
check('a member can\'t remove someone else\'s, or an approved one', /Only an admin/.test(api('removeDoc', { token: bee, id: d1.id }).error), null);
check('…but takes back their own while it waits: into Removed', api('removeDoc', { token: bee, id: mine.id }).data.removed && folderOf(Object.values(files).find(f => f.name === 'Notes.txt').id) === 'Removed', null);
api('removeDoc', { token: A, id: d1.id });
check('an admin removes one: into Removed, its link closed, gone from the site, and not deleted', folderOf(f1.id) === 'Removed' && f1.sharing === 'PRIVATE/NONE' && seenBy(bee).length === 1 &&
  api('placeDoc', { token: A, id: d1.id, title: 'x' }).error === 'That document isn\'t on the site now.' && !!files[f1.id], f1.sharing);
// Over 20 MB: an admin puts the file in Waiting for approval by hand, and adds it from the Library.
const waiting = Object.values(g.DriveApp.__folders).find(f => f.name === 'Waiting for approval');
const handFile = waiting.createFile(g.Utilities.newBlob([1, 2, 3], 'application/pdf', 'Caney Branch WMP.pdf'));
const lib = t => api('docs', { token: t, place: 'all' }).data;
check('the Library, for an admin: the file put in by hand, as not on the site yet; a member doesn\'t get that list', lib(A).strays.length === 1 && lib(A).strays[0].name === 'Caney Branch WMP.pdf' && !('strays' in lib(bee)), lib(A).strays);
check('a member can\'t add one from Drive', /Only an admin/.test(api('addFromDrive', { token: bee, fileId: handFile.getId(), places: ['library'] }).error), null);
const hf = api('addFromDrive', { token: A, fileId: handFile.getId(), title: 'Caney Branch Watershed Management Plan', places: ['shed:031502010310'] }).data.doc;
check('an admin adds it: approved, in Shared, its link open, and no longer listed as not on the site', hf.state === 'Approved' && hf.title === 'Caney Branch Watershed Management Plan' && folderOf(handFile.getId()) === 'Shared' &&
  files[handFile.getId()].sharing === 'ANYONE_WITH_LINK/VIEW' && lib(A).strays.length === 0 && api('docs', { token: bee, place: 'shed:031502010310' }).data.docs.length === 1, hf);
check('a file that\'s on the site already can\'t be added again', /isn't in Waiting for approval/.test(api('addFromDrive', { token: A, fileId: handFile.getId(), places: ['library'] }).error), null);
check('the three folders, inside MCEW Documents', Object.values(g.DriveApp.__folders).filter(f => f.parent === 'ROOT').map(f => f.name).sort().join(', ') === 'Removed, Shared, Waiting for approval', null);
const its = api('items', { token: bee }).data.items;
check('the agenda items to choose from, newest first; signed out, refused', its[0].date >= its[its.length - 1].date && its.some(i => i.key === pk) && api('items', {}).code === 'signed-out', its.map(i => i.date));
for (let i = 0; i < 9; i++) api('uploadDoc', { token: bee, places: ['library'], name: 'n' + i + '.txt', data: B64('n') });
check('the 11th document in an hour from one member: refused', /10 documents this hour/.test(api('uploadDoc', { token: bee, places: ['library'], name: 'n.txt', data: B64('n') }).error), null);
// The Archivist (Dec 12, 2026): no hourly limit on comments, and a meeting's results recorded on its items.
g.__clock(NOW + 5 * 36e5);
const k7 = '2026-12-01|City Council|7', acct = () => book.sheets.Accounts.data.find(r => r[1] === 'ana@example.org');
for (let i = 0; i < 10; i++) api('comment', { token: ana, item: k7, text: 'At the meeting ' + i });
check('a member: the 11th comment in an hour is still refused', /10 comments this hour/.test(api('comment', { token: ana, item: k7, text: 'eleven' }).error), null);
check('a member can\'t record a result', api('result', { token: ana, item: k7, result: 'Denied' }).error === 'Only an archivist or an admin can record a result.', null);
acct()[3] = 'Archivist';
check('Archivist in her Role cell: the meeting says so', api('meeting', { token: ana, body: 'City Council', date: '2026-12-01' }).data.me.archivist === true, null);
check('an archivist: the 11th and 12th comments in the hour go in', api('comment', { token: ana, item: k7, text: 'eleven' }).ok && api('comment', { token: ana, item: k7, text: 'twelve' }).ok, null);
for (let i = 0; i < 11; i++) api('comment', { token: adm.token, item: k7, text: 'Admin at the meeting ' + i });
check('an admin: no hourly limit either', api('comment', { token: adm.token, item: k7, text: 'the 12th' }).ok, null);
let rs = api('result', { token: ana, item: k7, result: 'Denied', unanimous: false, for: '4', against: 4, abstaining: '1' });
let m7 = () => api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === k7);
check('Denied, 4 for, 4 against, 1 abstaining: the item shows it, over the tracker\'s Deferred, with who recorded it',
  rs.ok && m7().outcome === 'Denied' && m7().vote === '4 for, 4 against, 1 abstaining' && m7().recorded.by === 'Ana A.', [rs, m7()]);
rs = api('result', { token: adm.token, item: k7, result: 'Approved', unanimous: true, for: '9' });
check('changed to Approved, unanimous: one row for the item, the counts let go', rs.data.outcome === 'Approved' && rs.data.vote === 'unanimous' && m7().vote === 'unanimous' &&
  book.sheets.Results.data.length === 2 && book.sheets.Results.data[1][3] === '', [rs.data, book.sheets.Results.data]);
check('no abstentions: not said', api('result', { token: ana, item: k7, result: 'Approved', for: 7, against: 2, abstaining: 0 }).data.vote === '7 for, 2 against', null);
rs = api('result', { token: ana, item: k7, result: 'Public hearing only' });
check('Public hearing only, a result of its own, with no vote: shows as just that', rs.ok && m7().outcome === 'Public hearing only' && m7().vote === '', [rs, m7()]);
check('…No action and No vote still there for the edge cases', api('result', { token: ana, item: k7, result: 'No action' }).data.outcome === 'No action', null);
check('a result that isn\'t one of the six: "Pick the result."', api('result', { token: ana, item: k7, result: 'Tabled' }).error === 'Pick the result.', null);
check('a count that isn\'t a whole number, 0 to 50: refused', /The against count is a whole number, 0 to 50/.test(api('result', { token: ana, item: k7, result: 'Denied', against: '4.5' }).error), null);
check('signed out: "Sign in first."', api('result', { item: k7, result: 'Denied' }).error === 'Sign in first.', null);
rs = api('result', { token: ana, item: k7, clear: true });
check('cleared: the tracker\'s own outcome shows again (Deferred · 6-3), and the row stays, emptied', rs.data.outcome === 'Deferred' && rs.data.vote === '6-3' && !rs.data.recorded &&
  m7().outcome === 'Deferred' && m7().vote === '6-3' && !m7().recorded && book.sheets.Results.data.length === 2 && book.sheets.Results.data[1][1] === '', [rs.data, m7()]);
// Reporting live (Dec 12, 2026): an archivist's notes at the meeting, for members only.
const k1 = '2026-12-01|City Council|3';
let lv = api('addLive', { token: ana, item: k1, text: '  Concerns from the audience:\n- traffic on the road  ' });
check('an archivist adds a note: kept as written (trimmed), with her name and its time', lv.ok && lv.data.live.length === 1 && lv.data.live[0].text === 'Concerns from the audience:\n- traffic on the road' &&
  lv.data.live[0].by === 'Ana A.' && lv.data.live[0].mine === true && lv.data.live[0].at === g.Date.now(), lv);
for (let i = 0; i < 12; i++) api('addLive', { token: ana, item: k1, text: 'Note ' + i });
check('no hourly limit: 13 notes in a minute go in', api('meeting', { token: ana, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === k1).live.length === 13, null);
check('signed out, the meeting says nothing of the notes', !('live' in api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === k1)), null);
check('an empty note: "Write something first."', api('addLive', { token: ana, item: k1, text: '  ' }).error === 'Write something first.', null);
const nid = lv.data.live[0].id;
g.__clock(NOW + 5 * 36e5 + 6e4);
lv = api('editLive', { token: ana, id: nid, text: 'Concerns from the audience: traffic.' });
check('its writer changes it: the new words, marked changed', lv.ok && lv.data.live[0].text === 'Concerns from the audience: traffic.' && lv.data.live[0].edited === true, lv.data && lv.data.live[0]);
acct()[3] = 'Member';
check('a member can\'t add a note, or change hers', api('addLive', { token: ana, item: k1, text: 'x' }).error === 'Only an archivist or an admin can report live.' &&
  api('editLive', { token: ana, id: nid, text: 'x' }).error === 'Only its writer or an admin can change a note.', null);
const asMember = api('meeting', { token: ana, body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === k1).live;
check('…but a member reads them, none of them hers to change', asMember.length === 13 && asMember.every(n => n.mine === false), asMember.length);
lv = api('removeLive', { token: adm.token, id: nid });
check('an admin removes a note: gone from the item, its row kept and marked Removed', lv.ok && lv.data.live.length === 12 && !lv.data.live.some(n => n.id === nid) &&
  book.sheets.Live.data.length === 14 && book.sheets.Live.data.find(r => r[0] === nid)[6] === true, [lv.data && lv.data.live.length, book.sheets.Live.data.length]);
// Its own time (|Q1060): a note written after the meeting keeps when it happened.
const atMeeting = Date.parse('2026-12-01T23:20:00Z');   // 5:20 PM in Montgomery
acct()[3] = 'Archivist';
lv = api('addLive', { token: ana, item: k1, text: 'Written after: the audience asked about traffic.', at: atMeeting });
const back = lv.data.live.find(n => n.text.startsWith('Written after'));
check('a note given its time: kept at that time, ordered by it, and not marked changed', back.at === atMeeting && lv.data.live[0].id === back.id && back.edited === false, [back, lv.data.live.map(n => n.at)]);
check('a time ahead of now: refused', /can't be ahead of now/.test(api('addLive', { token: ana, item: k1, text: 'x', at: g.Date.now() + 36e5 }).error), null);
lv = api('editLive', { token: ana, id: back.id, text: back.text, at: atMeeting + 6e4 });
check('Change moves its time too', lv.data.live.find(n => n.id === back.id).at === atMeeting + 6e4, lv.data.live.find(n => n.id === back.id));
acct()[3] = 'Member';
check('a removed note can\'t be changed', api('editLive', { token: adm.token, id: nid, text: 'x' }).error === 'That note isn\'t there now.', null);

// The agenda, the site's own (|S9-P32, Dec 16): copied once from the tracker, keys and all, then read only from the Agenda tab.
const aTab = () => book.sheets.Agenda.data, trk = g.__books.TRK.sheets['Master Docket Tracker'].data;
check('the Agenda tab: the tracker\'s five items at the three bodies, copied once with their keys, and none of its private columns',
  aTab().length === 6 && aTab().slice(1).map(r => r[12]).sort().join() === '2026-12-01|City Council|3,2026-12-01|City Council|7,2026-12-10|Planning Commission|1,2026-12-17|Board of Adjustment|3,2026-12-17|Board of Adjustment|4' &&
  !JSON.stringify(aTab()).includes('PRIVATE NOTE') && aTab()[1][13] === 'Copied from the tracker' && !!g.__props.AGENDA_COPIED, aTab().map(r => r[12]));
trk.push(row({ 'Meeting Body': 'City Council', 'Meeting Date': '2026-12-01', 'Item #': 9, 'Case / Docket ID': 'RZ-2026-090', 'Subject / Request Summary': 'Added to the tracker later.' }));
g.__clock(g.Date.now() + 6 * 6e4);   // past the five minutes the agenda is kept
check('the tracker isn\'t read again: an item added there later isn\'t on the site', api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.length === 2, null);
check('a member can\'t bring in from the tracker', /Only an admin/.test(api('agendaFromTracker', { token: ana }).error), null);
let ag = api('agendaFromTracker', { token: adm.token });
check('an admin\'s Bring in from the tracker: the one new item, and the meeting shows it', ag.ok && ag.data.added === 1 &&
  api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.length === 3 && api('agendaFromTracker', { token: adm.token }).data.added === 0, ag);
const newAgenda = [{ item: '1', caseId: 'RZ-2027-001', address: '200 Test Avenue', subject: 'A rezoning from R-1 to B-2.' }, { item: '2', subject: 'A resolution on paving.' }];
check('a member can\'t add an agenda', /Only an archivist or an admin/.test(api('addAgenda', { token: ana, body: 'City Council', date: '2027-01-06', items: newAgenda }).error), null);
acct()[3] = 'Archivist';
ag = api('addAgenda', { token: ana, body: 'City Council', date: '2027-01-06', items: newAgenda });
const jan6 = api('meeting', { body: 'City Council', date: '2027-01-06' }).data.items;
check('an archivist adds an agenda read on the site: two items, on the calendar, under their keys', ag.ok && ag.data.added === 2 && ag.data.kept === 0 &&
  jan6.length === 2 && jan6[0].key === '2027-01-06|City Council|1' && jan6[0].caseId === 'RZ-2027-001' && api('meetings').data.meetings.some(m => m.date === '2027-01-06' && m.items === 2), [ag, jan6]);
ag = api('addAgenda', { token: ana, body: 'City Council', date: '2027-01-06', items: newAgenda.concat([{ item: '3', subject: 'A late item.' }]) });
check('read again with one more: the two already there kept as they are, the new one added', ag.data.added === 1 && ag.data.kept === 2 &&
  api('meeting', { body: 'City Council', date: '2027-01-06' }).data.items.length === 3, ag);
check('refused: another body, no date, an item with no number, an item with no words', /Pick the City Council/.test(api('addAgenda', { token: ana, body: 'County', date: '2027-01-06', items: newAgenda }).error) &&
  /meeting's date/.test(api('addAgenda', { token: ana, body: 'City Council', date: 'soon', items: newAgenda }).error) &&
  /needs its number/.test(api('addAgenda', { token: ana, body: 'City Council', date: '2027-01-07', items: [{ subject: 'x' }] }).error) &&
  /has no words/.test(api('addAgenda', { token: ana, body: 'City Council', date: '2027-01-07', items: [{ item: '1' }] }).error), null);
aTab().push(['Planning Commission', '2027-01-14', 5, '', '', '', '', '', 'Typed in the Sheet by hand.']);
g.__clock(g.Date.now() + 6 * 6e4);
check('a row typed in the Agenda tab by hand, with no Key: read, and keyed', api('meeting', { body: 'Planning Commission', date: '2027-01-14' }).data.items[0].key === '2027-01-14|Planning Commission|5', null);
acct()[3] = 'Member';

// The meeting's own (|S9-P30, Dec 17): the Meeting setup tab, filled in by hand; session times; notes and a result on the opening
// and on the whole meeting; items that came up at the meeting.
const sTab = () => book.sheets['Meeting setup'].data, tTab = () => book.sheets['Meeting times'].data, CC1 = { body: 'City Council', date: '2026-12-01' };
check('the Meeting setup tab: its headings, and roles only to start, no names', sTab()[0].join() === 'Body,Kind,Label,Note,Order,Time,Kept as' && sTab().length === 12 &&
  sTab().slice(1).map(r => r[2]).join('|') === 'Public|Answer|Mayor|City Attorney|City Clerk|Work session|Regular session|Prayer|Pledge of Allegiance|Approval of the minutes|Mayor\'s message', sTab().map(r => r[2]));
let mo = api('meeting', Object.assign({ token: ana }, CC1)).data.own;
check('a member reads the meeting\'s own: the Council\'s speakers (All\'s first), its two sessions, its four-part opening, no times yet',
  mo.setup.speakers.map(x => x.label).join('|') === 'Public|Answer|Mayor|City Attorney|City Clerk' && mo.setup.sessions.map(x => x.name).join('|') === 'Work session|Regular session' &&
  mo.setup.sessions[1].time === '10:00 AM' && mo.opening.map(o => o.title).join('|') === 'Prayer|Pledge of Allegiance|Approval of the minutes|Mayor\'s message' &&
  Object.keys(mo.times).length === 0 && mo.meeting.key === '2026-12-01|City Council|meeting', mo);
// How each part of the opening is kept (Dec 22, |Q1073 to |Q1077): the prayer a Line, the pledge Left out, the minutes a Card,
// the Mayor's message a Note; the prayer's buttons are the body's own speakers, not All's.
check('the opening, each part as it\'s kept: Prayer a line, the pledge left out, the minutes a card, the Mayor\'s message a note',
  sTab().slice(8).map(r => r[2] + ':' + r[6]).join('|') === 'Prayer:Line|Pledge of Allegiance:Left out|Approval of the minutes:Card|Mayor\'s message:Note' &&
  mo.opening.map(o => o.title + ':' + o.kept).join('|') === 'Prayer:line|Pledge of Allegiance:left out|Approval of the minutes:card|Mayor\'s message:note', mo.opening.map(o => o.kept));
check('the body\'s own speakers are its members; All\'s aren\'t', mo.setup.speakers.map(x => x.label + ':' + x.member).join('|') === 'Public:false|Answer:false|Mayor:true|City Attorney:true|City Clerk:true', mo.setup.speakers);
// A Meeting setup tab from before Kept as: the column comes, each opening part filled in by its name; one you change stays.
sTab()[0][6] = ''; sTab().slice(1).forEach(r => { r[6] = ''; });
mo = api('meeting', Object.assign({ token: ana }, CC1)).data.own;
check('a tab from before: Kept as added once, each part filled in by its name', sTab()[0][6] === 'Kept as' &&
  sTab().slice(8).map(r => r[6]).join('|') === 'Line|Left out|Card|Note' && sTab().slice(1, 8).every(r => r[6] === '') && mo.opening[0].kept === 'line', sTab().map(r => r[6]));
sTab()[10][6] = 'Note';   // the minutes changed by hand to a note
mo = api('meeting', Object.assign({ token: ana }, CC1)).data.own;
check('a part changed by hand stays as you set it', mo.opening[2].kept === 'note' && sTab()[10][6] === 'Note', mo.opening[2]);
sTab()[10][6] = 'Card';
mo = api('meeting', Object.assign({ token: ana }, CC1)).data.own;
check('signed out: none of it', api('meeting', CC1).data.own === null, null);
const pcOwn = api('meeting', { token: ana, body: 'Planning Commission', date: '2026-12-10' }).data.own;
check('a body with no sessions set up has one, "Meeting", and only All\'s speakers', pcOwn.setup.sessions.map(x => x.name).join() === 'Meeting' && pcOwn.setup.speakers.length === 2 && pcOwn.opening.length === 0, pcOwn.setup);
check('a member can\'t record the meeting\'s times', /Only an archivist or an admin/.test(api('meetingTime', Object.assign({ token: ana, session: 'Work session', which: 'start' }, CC1)).error), null);
acct()[3] = 'Archivist';
let tm = api('meetingTime', Object.assign({ token: ana, session: 'Work session', which: 'start' }, CC1));
check('an archivist taps Called to order for the work session: kept, with its time', tm.ok && tm.data.times['Work session'].start > 0 && !tm.data.times['Work session'].end && tTab().length === 2, tm);
const at9 = Date.parse('2026-12-01T15:00:00Z');   // 9:00 AM in Montgomery
tm = api('meetingTime', Object.assign({ token: ana, session: 'Work session', which: 'start', at: at9 }, CC1));
check('changed to 9:00 AM: the same row', tm.data.times['Work session'].start === at9 && tTab().length === 2, tm.data);
tm = api('meetingTime', Object.assign({ token: ana, session: 'Work session', which: 'end', at: at9 + 50 * 6e4 }, CC1));
check('adjourned at 9:50 AM', tm.data.times['Work session'].end === at9 + 50 * 6e4, tm.data);
check('refused: a session the Council doesn\'t have', /isn't one of the City Council's sessions/.test(api('meetingTime', Object.assign({ token: ana, session: 'Lunch', which: 'start' }, CC1)).error), null);
tm = api('meetingTime', Object.assign({ token: ana, session: 'Work session', which: 'end', clear: true }, CC1));
check('cleared: adjourned is empty again, called to order kept', !tm.data.times['Work session'].end && tm.data.times['Work session'].start === at9, tm.data);
let ln = api('addLive', { token: ana, item: '2026-12-01|City Council|opening|Approval of the minutes', text: 'Minutes approved without changes.' });
check('a note on a part of the opening', ln.ok && ln.data.live.length === 1, ln);
// The prayer: who gave it, kept as a note on its part; the latest stands.
let pr = api('addLive', { token: ana, item: '2026-12-01|City Council|opening|Prayer', text: 'D2 - Beard' });
check('the prayer\'s line: who gave it, kept on its part', pr.ok && pr.data.live.length === 1 && pr.data.live[0].text === 'D2 - Beard', pr);
const minutes = api('result', { token: ana, item: '2026-12-01|City Council|opening|Approval of the minutes', result: 'Approved', unanimous: true });
check('…and its result', minutes.ok && minutes.data.outcome === 'Approved', minutes);
ln = api('addLive', { token: ana, item: '2026-12-01|City Council|meeting', text: 'I had to leave at 11.' });
check('a note about the whole meeting', ln.ok && ln.data.live[0].text === 'I had to leave at 11.', ln);
mo = api('meeting', Object.assign({ token: ana }, CC1)).data.own;
check('the meeting says so: the minutes\' note and result, and the meeting\'s note', mo.opening[2].live.length === 1 && mo.opening[2].outcome === 'Approved' && mo.meeting.live.length === 1, mo);
check('refused: a part that isn\'t in the opening, and a meeting that isn\'t there', /isn't part of the City Council's opening/.test(api('addLive', { token: ana, item: '2026-12-01|City Council|opening|Fireworks', text: 'x' }).error) &&
  /no City Council meeting on 2026-12-02/.test(api('addLive', { token: ana, item: '2026-12-02|City Council|meeting', text: 'x' }).error), null);
const ai = api('addMeetingItem', Object.assign({ token: ana, subject: 'A walk-on resolution on storm drains.' }, CC1));
const ai2 = api('addMeetingItem', Object.assign({ token: ana, subject: 'Another one.' }, CC1));
const ccItems = api('meeting', Object.assign({ token: ana }, CC1)).data.items;
check('items not on the agenda: A1 and A2, after the agenda\'s own, in the Agenda tab', ai.data.key === '2026-12-01|City Council|A1' && ai2.data.key === '2026-12-01|City Council|A2' &&
  ccItems.slice(-2).map(x => x.item).join() === 'A1,A2' && aTab().some(r => r[12] === '2026-12-01|City Council|A1'), ccItems.map(x => x.item));
check('…and one takes a result like any item', api('result', { token: ana, item: ai.data.key, result: 'Approved', unanimous: true }).ok, null);
check('refused: an item with no words', /Say what the item is/.test(api('addMeetingItem', Object.assign({ token: ana, subject: ' ' }, CC1)).error), null);
acct()[3] = 'Member';
check('a member can\'t add an item', /Only an archivist or an admin/.test(api('addMeetingItem', Object.assign({ token: ana, subject: 'x' }, CC1)).error), null);

// Guides (|S9-U31, Dec 16): the Guides tab, written once with the Archivist guide's tour, then edited by hand in the Sheet;
// and who has seen it, finished or skipped (Coalition Builder's pattern, |M1794). Once per person, no versions (|Q1069 (a), Dec 18).
const gTab = () => book.sheets.Guides.data, vTab = () => book.sheets['Guide views'].data;
const ARCH = 'Welcome, archivist|This guide, any time|The meeting\'s sessions|The prayer|Meeting notes|The minutes|An agenda item|Your tools|Record a result|Report live|A note\'s day and time|Who\'s speaking|Change or remove a note';
check('the Guides tab: its headings, no Version, and the Archivist guide\'s fourteen steps, written once', gTab()[0].join() === 'Guide,Who,Step,Heading,Text,Target,Action' &&
  gTab().length === 15 && gTab().slice(1).every(r => r[0] === 'Archivist' && r.length === 7), gTab()[1]);
check('sign-in brings the guides with it: an admin\'s, all fourteen steps, not seen yet', adm.guides && adm.guides.length === 1 && adm.guides[0].steps.length === 14 &&
  adm.guides[0].seen === false && !('version' in adm.guides[0]), adm.guides);
let gm = api('me', { token: ana }).data;
check('a member: no guides', Array.isArray(gm.guides) && gm.guides.length === 0, gm.guides);
check('a member can\'t mark a guide seen that isn\'t theirs', /no guide by that name/.test(api('guideSeen', { token: ana, guide: 'Archivist', outcome: 'Finished' }).error), null);
acct()[3] = 'Archivist';
gm = api('me', { token: ana }).data;
check('an archivist: the Archivist guide, its thirteen steps in order, without the admins\' step, each with its spot and action', gm.guides.length === 1 && gm.guides[0].name === 'Archivist' &&
  gm.guides[0].steps.map(s => s.heading).join('|') === ARCH && gm.guides[0].steps[7].target === 'item-more' && gm.guides[0].steps[8].action === 'open:item-menu' &&
  gm.guides[0].steps[3].target === 'opening-line' && gm.guides[0].steps[5].target === 'opening', gm.guides);
const ga = api('me', { token: adm.token }).data.guides;
check('an admin: all fourteen, the last marked for admins', ga[0].steps.length === 14 && ga[0].steps[13].who === 'admin' && ga[0].steps[13].heading === 'Editing this guide', ga);
// A Guides tab from before Dec 22 (nine steps): the five new steps come in once; one you delete isn't put back.
const added = gTab().splice(10, 5);
g.__props.GUIDE_ADDS_1 = '';
delete g.__props.GUIDE_ADDS_1;
api('me', { token: ana });
check('a Guides tab from before: the five new steps added once, at the end, with their spots', gTab().length === 15 && gTab().slice(10).map(r => r[3]).join('|') === added.map(r => r[3]).join('|') &&
  api('me', { token: ana }).data.guides[0].steps.map(s => s.heading).join('|') === ARCH && gTab().length === 15, gTab().map(r => r[3]));
gTab().splice(11, 1);
api('me', { token: ana });
check('…and a step you delete isn\'t put back', gTab().length === 14, gTab().length);
gTab().splice(11, 0, added[1]);
let gs = api('guideSeen', { token: ana, guide: 'Archivist', outcome: 'Skipped' });
check('skipped: kept as Skipped, one row, its Version left blank, and the guide says it\'s seen', gs.ok && gs.data.guides[0].seen === true && gs.data.guides[0].outcome === 'Skipped' &&
  vTab().length === 2 && vTab()[1][1] === 'Archivist' && vTab()[1][2] === '' && vTab()[1][3] === 'Skipped', vTab());
gs = api('guideSeen', { token: ana, guide: 'Archivist', outcome: 'Finished' });
check('then finished: the same row, changed in place to Finished', gs.data.guides[0].outcome === 'Finished' && vTab().length === 2 && vTab()[1][3] === 'Finished', vTab());
gs = api('guideSeen', { token: ana, guide: 'Archivist', outcome: 'Skipped' });
check('replayed and closed early: still Finished', gs.data.guides[0].outcome === 'Finished' && vTab()[1][3] === 'Finished', vTab());
check('signed out: marking a guide seen asks you to sign in', /Sign in/.test(api('guideSeen', { guide: 'Archivist', outcome: 'Finished' }).error), null);
vTab().push(['P-other', 'Archivist', 1, 'Finished', new g.Date()]);   // a row from before |Q1069, with its Version: still read, and not hers
check('a row from before, with a Version, is read the same, by its person', api('me', { token: ana }).data.guides[0].seen === true && vTab().length === 3, null);
vTab().splice(2);
const gWas2 = gTab()[2][4]; gTab()[2][4] = 'Changed by hand.';
gTab().push(['Archivist', 'Archivist', 1.5, 'Before you start', 'Sign in on your phone.']);
gTab().push(['Members', 'Member', 1, 'Welcome', 'Read the items.\n- one\n- two']);
gTab().push(['Members', 'Member', 2, '', '']);   // an empty step is left out
gm = api('me', { token: ana }).data;
check('edited in the Sheet: the new words, a new step in its Step order, the Archivist guide still seen, and a members\' guide not seen yet, its empty step left out',
  gm.guides.map(x => x.name).join() === 'Archivist,Members' && gm.guides[0].steps[1].heading === 'Before you start' && gm.guides[0].steps[2].text === 'Changed by hand.' &&
  gm.guides[0].seen === true && gm.guides[1].steps.length === 1 && gm.guides[1].seen === false, gm.guides);
acct()[3] = 'Member';
gm = api('me', { token: ana }).data;
check('a member again: only the members\' guide', gm.guides.length === 1 && gm.guides[0].name === 'Members', gm.guides);
check('signed out: no guides', api('me', {}).data.guides.length === 0, null);
gTab().splice(10); gTab()[2][4] = gWas2; vTab().splice(1);   // back as written at first, nobody seen

api('signOut', { token: ana });
check('signed out: the token no longer works', /Sign in/.test(api('comment', { token: ana, item: key, text: 'x' }).error), null);
check('a request that isn\'t one: "Unknown request."', api('dropTables').error === 'Unknown request.', null);
// The move to HABO (|S9-P25): a community Sheet named in Local.js is the one used, over setup()'s own.
const moved = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'], SITE_URL: 'https://example.org/mcew/' } });
moved.__tracker('TRK', [H, row({ 'Meeting Body': 'City Council', 'Meeting Date': '2026-12-01', 'Item #': 7, 'Case / Docket ID': 'RZ-2026-015', 'Subject / Request Summary': 'x' })]);
const copied = moved.SpreadsheetApp.create('MCEW Public — community (HABO\'s copy)');
moved.LOCAL.COMMUNITY_SHEET_ID = copied.getId();
const movedSaid = moved.setup(), booksAfter = Object.keys(moved.__books);
check('the Sheet named in Local.js is used, and setup() makes no other', movedSaid.includes('docs.example.org/' + copied.getId()) && booksAfter.join() === 'TRK,' + copied.getId() &&
  !moved.__props.COMMUNITY_SHEET_ID && Object.keys(copied.sheets).length === 21, [movedSaid, booksAfter]);

console.log(pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;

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
check('setup makes the community Sheet with its six tabs, and reads the docket: "' + said + '"', /the docket reads 5 items/.test(said) &&
  Object.keys(book.sheets).join(',') === 'Accounts,Codes,Sessions,Comments,Reactions,Reports', said);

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
check('a code is emailed, from "MCEW", good for 15 minutes', a1.ok && g.__mail.length === 1 && g.__mail[0].to === 'ana@example.org' && g.__mail[0].name === 'MCEW' && /^\d{6}$/.test(code()), g.__mail[0]);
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
// Codes from Help A Brother Out's address: a "Send mail as" address in the owner's Gmail.
g.LOCAL.SEND_FROM = 'Sender@Example.org';
check('SEND_FROM set but not a Send mail as address yet: setup says so', /Codes can't go out yet: sender@example\.org isn't a "Send mail as" address/.test(g.setup()), g.setup());
g.__clock(NOW + 40 * 6e4);
const n0 = g.__mail.length;
check('…and a code isn\'t sent from your own address instead: the page is told it can\'t send yet', /can't send sign-in codes yet/.test(api('askCode', { email: 'dee@example.org' }).error) && g.__mail.length === n0, null);
g.__aliases.push('sender@example.org');
check('once it is, setup says codes go out from it', /Codes go out from sender@example\.org\./.test(g.setup()), g.setup());
api('askCode', { email: 'dee@example.org' });
check('…and the code is sent from it, named MCEW', g.__mail[g.__mail.length - 1].from === 'sender@example.org' && g.__mail[g.__mail.length - 1].name === 'MCEW', g.__mail[g.__mail.length - 1]);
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
check('a report is kept', api('report', { token: ana, commentId: cid, why: 'test' }).data.reported && book.sheets.Reports.data.length === 2, null);
check('a member can\'t hide a comment', /Only an admin/.test(api('hide', { token: ana, commentId: cid }).error), null);
api('hide', { token: adm.token, commentId: cid });
const seen = api('thread', { item: key, token: ana }).data.comments.find(c => c.id === cid), seenAdmin = api('thread', { item: key, token: adm.token }).data.comments.find(c => c.id === cid);
check('hidden: others see it\'s hidden without its words; an admin still sees them', seen.hidden && seen.text === '' && seenAdmin.text === 'The trucks would come right past the school.', [seen, seenAdmin]);
check('…and it no longer counts on the meeting', api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.key === key).comments === 10, null);
api('hide', { token: adm.token, commentId: cid, hidden: false });
check('shown again', !api('thread', { item: key }).data.comments.find(c => c.id === cid).hidden, null);
api('signOut', { token: ana });
check('signed out: the token no longer works', /Sign in/.test(api('comment', { token: ana, item: key, text: 'x' }).error), null);
check('a request that isn\'t one: "Unknown request."', api('dropTables').error === 'Unknown request.', null);

console.log(pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;

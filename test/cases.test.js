// Cases we're following (|S10-P4, round 1): roles that layer, a Caseworker's cases, what's on them (by hand and by docket
// number), documents public on a case's page, subscribing with no account, confirming, unsubscribing, and an update's emails,
// with Gmail stopping partway and Send the rest. Run: node test/cases.test.js
const { load } = require('./gas');
let pass = 0, fail = 0;
const check = (name, ok, got) => { if (ok) { pass++; console.log('PASS ' + name); } else { fail++; console.log('FAIL ' + name + '  → ' + JSON.stringify(got)); } };

const NOW = Date.parse('2026-12-23T16:00:00Z');
const PREVIEW = 'https://script.example.org/macros/s/DEV/dev?p=preview';
const g = load({ now: NOW, local: { TRACKER_SHEET_ID: 'TRK', ADMIN_EMAILS: ['owner@example.org'], SITE_URL: 'https://example.org/mcew/', PREVIEW_URL: PREVIEW, SEND_FROM: 'sender@example.org' } });
const H = ['', 'Meeting Body', 'Meeting Date', 'Item #', 'Case / Docket ID', 'Property Address / Location', 'Zoning District', 'Presented By', 'Representing',
  'Subject / Request Summary', 'Priority / Interest Level', 'AI Generated Content', 'Reference Links / Docs', 'Research & Regulatory Notes',
  'Talking Points / Hearing Strategy', 'Case', 'Outcome', 'Vote', 'Source', 'Suggested case', 'Added'];
const row = o => H.map(h => (h in o ? o[h] : ''));
g.__tracker('TRK', [H,
  row({ 'Meeting Body': 'City Council', 'Meeting Date': '2026-12-01', 'Item #': 7, 'Case / Docket ID': 'RZ-2026-015', 'Property Address / Location': '40 East Fleming Road', 'Subject / Request Summary': 'Rezone for concrete crushing.' }),
  row({ 'Meeting Body': 'Board of Adjustment', 'Meeting Date': '2026-12-17', 'Item #': 3, 'Case / Docket ID': 'BD-2026-070', 'Property Address / Location': '1401 North Decatur Street', 'Subject / Request Summary': 'An administrative review of use classification.' }),
  row({ 'Meeting Body': 'Board of Adjustment', 'Meeting Date': '2026-12-17', 'Item #': 4, 'Case / Docket ID': 'BD-2026-071 ', 'Property Address / Location': '1401 North Decatur Street', 'Subject / Request Summary': 'A special exception for a Class E use.' }),
  row({ 'Meeting Body': 'Board of Adjustment', 'Meeting Date': '2027-01-21', 'Item #': 2, 'Case / Docket ID': 'bd-2026-070', 'Property Address / Location': '1401 North Decatur Street', 'Subject / Request Summary': 'Held over from December.' })
]);
const api = g.__api;
g.setup();
const book = Object.values(g.__books).find(b => b.name === 'MCEW Public — community');
const mail = g.__mail;
const code = () => (mail[mail.length - 1].subject.match(/(\d{6})$/) || [])[1];
let minute = 0;
const signIn = (email, name) => { g.__clock(NOW + (++minute) * 6e4); api('askCode', { email }); const c = code(); api('verify', { email, code: c }); return api('verify', { email, code: c, name }).data.token; };
const A = signIn('owner@example.org', 'MCEW Admin'), sam = signIn('sam@example.org', 'Sam S.'), ana = signIn('ana@example.org', 'Ana A.'), kim = signIn('kim@example.org', 'Kim K.');
const acct = e => book.sheets.Accounts.data.find(r => r[1] === e);
g.__clock(NOW + 3600e3);

// Roles that layer (|Q1152, |Q1156 (a)).
check('a member is no Caseworker', api('me', { token: sam }).data.me.caseworker === false, api('me', { token: sam }).data.me);
acct('sam@example.org')[3] = 'Caseworker';
acct('kim@example.org')[3] = ' archivist ,Caseworker';
const samMe = api('me', { token: sam }).data.me, kimMe = api('me', { token: kim }).data.me;
check('Role "Caseworker": a Caseworker, not an admin or an archivist', samMe.caseworker === true && samMe.admin === false && samMe.archivist === false, samMe);
check('Role " archivist ,Caseworker": both, in any case and order, with spaces', kimMe.caseworker === true && kimMe.archivist === true && kimMe.admin === false, kimMe);
check('a Caseworker can\'t invite people, hide a comment or record a result; an archivist who\'s a Caseworker records results',
  /Only an admin can invite/.test(api('invite', { token: sam, emails: 'x@example.org' }).error) &&
  /Only an archivist or an admin/.test(api('result', { token: sam, item: '2026-12-01|City Council|7', result: 'Denied' }).error) &&
  api('result', { token: kim, item: '2026-12-01|City Council|7', result: 'Denied', unanimous: true }).ok, null);
acct('ana@example.org')[3] = 'Admin, Archivist';
check('Role "Admin, Archivist": an admin', api('me', { token: ana }).data.me.admin === true && g.adminEmails_().indexOf('ana@example.org') !== -1, api('me', { token: ana }).data.me);
acct('ana@example.org')[3] = 'Member';

// Making a case.
check('a member can\'t make a case', /Only a Caseworker or an admin/.test(api('saveCase', { token: ana, title: 'X' }).error), null);
check('signed out, neither', api('saveCase', { title: 'X' }).code === 'signed-out', null);
check('a case needs a title', /Give the case a title/.test(api('saveCase', { token: sam, title: '  ' }).error), null);
const k1 = api('saveCase', { token: sam, title: '  Newtown   waste facility ', summary: 'The zoning case for a waste facility at 1401 N Decatur St.', dockets: 'bd-2026-070,  BD-2026-071' }).data.id;
const caseRow = () => book.sheets.Cases.data.find(r => r[0] === k1);
check('a Caseworker makes one: kept with its docket numbers in capitals, Following', /^K[0-9a-f]{10}$/.test(k1) && caseRow()[1] === 'Case' && caseRow()[2] === 'Newtown waste facility' &&
  caseRow()[4] === 'BD-2026-070, BD-2026-071' && caseRow()[5] === 'Following', caseRow());
let home = api('cases', {}).data;
check('the home page\'s list, signed out: the case, with no updates yet', home.cases.length === 1 && home.cases[0].title === 'Newtown waste facility' && home.cases[0].updates === 0 && home.can === false, home);
let pg = api('case', { id: k1 }).data.case;
check('its page, signed out: the three items its docket numbers bring, newest first (|C1492; one spaced, one in small letters), and no subscribers',
  pg.dated.map(d => d.date + ' ' + d.item + (d.auto ? ' auto' : '')).join(' / ') === '2027-01-21 2 auto / 2026-12-17 3 auto / 2026-12-17 4 auto' && !('subscribers' in pg) && pg.state === 'Following', pg.dated);
check('…each with its meeting, subject and address', pg.dated[1].body === 'Board of Adjustment' && /administrative review/.test(pg.dated[1].subject) && pg.dated[1].address === '1401 North Decatur Street', pg.dated[1]);
check('an unknown case: "That case isn\'t on MCEW now."', api('case', { id: 'K0000000000' }).error === 'That case isn\'t on MCEW now.', null);

// Tagging by hand, and taking off.
const ev = api('saveEvent', { token: A, kind: 'Event', date: '2027-01-05', time: '17:00', title: 'Community meeting on Newtown', place: 'Example Church' }).data.id;
check('a member can\'t put things on a case', /Only a Caseworker or an admin/.test(api('tagCase', { token: ana, id: k1, target: 'ev:' + ev }).error), null);
check('a Caseworker puts an event on it, and an agenda item', api('tagCase', { token: sam, id: k1, target: 'ev:' + ev }).ok && api('tagCase', { token: sam, id: k1, target: 'item:2026-12-01|City Council|7' }).ok, null);
check('what isn\'t there can\'t go on: an item not on the docket, an event that isn\'t, a meeting\'s own notes',
  /isn't on the docket/.test(api('tagCase', { token: sam, id: k1, target: 'item:2026-12-01|City Council|99' }).error) &&
  /isn't on the calendar/.test(api('tagCase', { token: sam, id: k1, target: 'ev:E0000000000' }).error) &&
  /can't be put on a case/.test(api('tagCase', { token: sam, id: k1, target: 'item:2026-12-17|Board of Adjustment|meeting' }).error) &&
  /can't be put on a case/.test(api('tagCase', { token: sam, id: k1, target: 'nonsense' }).error), null);
pg = api('case', { id: k1 }).data.case;
check('on its page now: the Council item and the event, newest first with the rest', pg.dated.map(d => d.kind + ' ' + d.date).join(' / ') ===
  'item 2027-01-21 / event 2027-01-05 / item 2026-12-17 / item 2026-12-17 / item 2026-12-01', pg.dated.map(d => d.kind + ' ' + d.date));
check('…the Council item with its recorded result, the event with its title', pg.dated[4].outcome === 'Denied' && pg.dated.find(d => d.kind === 'event').title === 'Community meeting on Newtown', pg.dated[4]);
check('the event\'s own page names the case it\'s on (|C1493)', JSON.stringify(api('event', { id: ev }).data.event.cases) === JSON.stringify([{ id: k1, title: 'Newtown waste facility', kind: 'Case', closed: false }]), api('event', { id: ev }).data.event.cases);
check('Take off an item its docket number brought: it stays off', api('untagCase', { token: sam, id: k1, target: 'item:2026-12-17|Board of Adjustment|4' }).ok &&
  !api('case', { id: k1 }).data.case.dated.some(d => d.item === '4'), null);
check('put back by hand: on again, still marked as brought by its docket number', api('tagCase', { token: sam, id: k1, target: 'item:2026-12-17|Board of Adjustment|4' }).ok && api('case', { id: k1 }).data.case.dated.some(d => d.item === '4' && d.auto), null);
// On by hand and by its docket number (your case's items 3 and 4): marked by its docket number, and one Take off takes it off.
check('an item on by hand and by docket number reads as by its docket number', (it => it && it.auto)(api('cases', { token: sam, target: 'item:2026-12-17|Board of Adjustment|4' }).data.cases.find(c => c.id === k1)), null);
check('the chooser: which cases a target is on, for a Caseworker only', api('cases', { token: sam, target: 'ev:' + ev }).data.cases[0].on === true &&
  api('cases', { token: sam, target: 'item:2026-12-17|Board of Adjustment|3' }).data.cases[0].on === true && !('on' in api('cases', { token: ana, target: 'ev:' + ev }).data.cases[0]), null);

// Documents on a case: members see them; public on this page, anyone (|Q1155, |Q1160 (a)).
g.LOCAL.DOCS_FOLDER_ID = 'ROOT';
g.DriveApp.__folder('ROOT', 'MCEW Documents');
const B64 = s => Buffer.from(s).toString('base64');
const d1 = api('uploadDoc', { token: A, places: ['library'], name: 'Site plan.pdf', type: 'application/pdf', title: 'The site plan', data: B64('%PDF plan') }).data.doc.id;
const d2 = api('uploadDoc', { token: ana, places: ['library'], name: 'Mine.pdf', type: 'application/pdf', title: 'Waiting one', data: B64('%PDF w') }).data.doc.id;
check('a document waiting for approval can\'t go on a case', /approved/.test(api('tagCase', { token: sam, id: k1, target: 'doc:' + d2 }).error), null);
check('an approved one can', api('tagCase', { token: sam, id: k1, target: 'doc:' + d1 }).ok, null);
let out = api('case', { id: k1 }).data.case;
check('signed out: the document isn\'t shown, but its count is', out.docs.length === 0 && out.docsHidden === 1, out);
out = api('case', { id: k1, token: ana }).data.case;
check('a member sees it, with its link', out.docs.length === 1 && out.docs[0].title === 'The site plan' && /drive\.google\.com\/file\/d\//.test(out.docs[0].url) && out.docs[0].public === false, out.docs);
check('the Library says which cases a document is on (|C1495)', api('docs', { token: ana, place: 'library' }).data.docs.find(x => x.id === d1).cases.map(c => c.title).join() === 'Newtown waste facility', null);
check('a member can\'t switch it to public', /Only a Caseworker/.test(api('docPublic', { token: ana, id: k1, doc: d1, on: true }).error), null);
check('a Caseworker switches it to public on this page: signed out, it shows', api('docPublic', { token: sam, id: k1, doc: d1, on: true }).ok &&
  api('case', { id: k1 }).data.case.docs.length === 1 && api('case', { id: k1 }).data.case.docsHidden === 0, api('case', { id: k1 }).data.case);
check('…and the Library keeps its rule: signed out, no documents there', api('docs', { place: 'library' }).code === 'signed-out', null);
check('public needs it on the case', /isn't on this case/.test(api('docPublic', { token: sam, id: k1, doc: d2, on: true }).error), null);

// Subscribing, with no account (|Q1148, |Q1161).
const before = mail.length;
check('a first name and a zip code are needed (your note on |C1497); a zip code is 5 numbers', /first name/.test(api('subscribe', { id: k1, email: 'pat@example.org' }).error) &&
  /Type your zip code/.test(api('subscribe', { id: k1, email: 'pat@example.org', first: 'Pat' }).error) &&
  /5 numbers/.test(api('subscribe', { id: k1, email: 'pat@example.org', first: 'Pat', zip: '3610' }).error) && /email address/.test(api('subscribe', { id: k1, email: 'pat', first: 'Pat' , zip: '36108' }).error), null);
const s1 = api('subscribe', { id: k1, email: ' Pat@Example.org ', first: ' Pat ', last: 'Lee', zip: '36104' });
const cm = mail[mail.length - 1], subs = () => book.sheets.Subscribers.data.slice(1), pat = () => subs().find(r => r[2] === 'pat@example.org');
check('subscribe: a confirming email to that address, from HABO\'s; the answer names HABO\'s address to look for (|C1497) and not theirs', s1.ok && s1.data.from === 'sender@example.org' && JSON.stringify(s1).indexOf('pat@') === -1 && mail.length === before + 1 &&
  cm.to === 'pat@example.org' && /sender@example\.org/.test(cm.from) && cm.subject === 'Confirm: updates on Newtown waste facility', cm);
const tok = (cm.body.match(/#\/s\/confirm\/([0-9a-f]{32})/) || [])[1];
check('…its link goes to the site, with the case\'s name and what we do with the data', !!tok && cm.body.indexOf('https://example.org/mcew/#/s/confirm/' + tok) !== -1 && /^Hi Pat,/.test(cm.body) &&
  /your email is for this case's updates and to contact you about it, only/.test(cm.body) && /only its first letter shows to the people running this case/.test(cm.body) && /your zip code, to map where interest in the case comes from/.test(cm.body), cm.body);
check('…kept as Waiting, with its zip code as text, from the Site', pat()[6] === 'Waiting' && pat()[5] === "'36104" && pat()[8] === 'Site' && pat()[7] === tok, pat());
check('not subscribed until confirmed: a Caseworker sees 0, and 1 waiting', api('case', { id: k1, token: sam }).data.case.subscribers.subscribed === 0 && api('case', { id: k1, token: sam }).data.case.subscribers.waiting === 1, null);
// Dec 30, in chat: subscribing again while waiting sends the same link, so the first email's link still works.
api('subscribe', { id: k1, email: 'pat@example.org', first: 'Pat', last: 'Lee', zip: '36104' });
const cm2 = mail[mail.length - 1];
check('subscribing again while waiting: a second email with the same link, so either email works', cm2.subject === 'Confirm: updates on Newtown waste facility' &&
  cm2.body.indexOf('#/s/confirm/' + tok) !== -1 && pat()[7] === tok && pat()[6] === 'Waiting' && subs().filter(r => r[2] === 'pat@example.org').length === 1, [cm2.body, pat()]);
const cf = api('confirmSub', { sub: tok });
check('Confirm: subscribed, and the page learns the case', cf.ok && cf.data.title === 'Newtown waste facility' && cf.data.id === k1 && pat()[6] === 'Subscribed' && !cf.data.already, cf);
const confirmedAt = pat()[10];
const cf2 = api('confirmSub', { sub: tok });
check('the confirm link tapped again: it says so, and changes nothing', cf2.ok && cf2.data.already === true && cf2.data.state === 'Subscribed' && pat()[10] === confirmedAt, cf2);
check('a link that isn\'t one: refused', /isn't one MCEW knows/.test(api('confirmSub', { sub: 'f'.repeat(32) }).error) && /isn't one MCEW knows/.test(api('unsubscribe', { sub: 'nope' }).error), null);
// In the preview, links go back to the preview.
const pv = JSON.parse(g.apiRun(JSON.stringify({ action: 'subscribe', id: k1, email: 'bo@example.org', first: 'Bo', zip: '36108' })));
const pm = mail[mail.length - 1], bo = () => subs().find(r => r[2] === 'bo@example.org');
const btok = (pm.body.match(/go=s%2Fconfirm%2F([0-9a-f]{32})/) || [])[1];
check('subscribed in the preview: its link opens the preview at the confirm page, and it\'s kept as Preview', pv.ok && !!btok && pm.body.indexOf(PREVIEW + '&go=s%2Fconfirm%2F' + btok) !== -1 && bo()[8] === 'Preview', pm.body);
api('confirmSub', { sub: btok });
api('subscribe', { id: k1, email: 'bo@example.org', first: 'Bo' , zip: '36108' });
const am = mail[mail.length - 1];
check('subscribing again when subscribed: an email saying so, with its Unsubscribe link', am.subject === 'You\'re already subscribed: Newtown waste facility' && /s%2Fstop%2F[0-9a-f]{32}/.test(am.body) && bo()[6] === 'Subscribed', am);
api('subscribe', { id: k1, email: 'bo@example.org', first: 'Bo' , zip: '36108' });
check('a 4th try in an hour for one email: refused', /3 tries in an hour/.test(api('subscribe', { id: k1, email: 'bo@example.org', first: 'Bo' , zip: '36108' }).error), null);
api('subscribe', { id: k1, email: 'cy@example.org', first: 'Cy', last: 'dee', zip: '36104' });
api('confirmSub', { sub: subs().find(r => r[2] === 'cy@example.org')[7] });
const sw = api('case', { id: k1, token: sam }).data.case.subscribers;
check('a Caseworker sees each as first name and last initial with zip code, a count by zip code, and no emails',
  sw.subscribed === 3 && sw.list.map(x => x.name + ' ' + x.zip).join(' / ') === 'Bo 36108 / Cy D. 36104 / Pat L. 36104' &&
  sw.byZip.map(z => z.zip + ':' + z.n).join(' ') === '36104:2 36108:1' && JSON.stringify(sw).indexOf('@') === -1, sw);
check('a member sees no subscribers', !('subscribers' in api('case', { id: k1, token: ana }).data.case), null);

// An update, and its emails (|Q1151 (a)).
check('a member can\'t post', /Only a Caseworker/.test(api('postUpdate', { token: ana, id: k1, text: 'x' }).error) && /Write the update/.test(api('postUpdate', { token: sam, id: k1, text: ' ' }).error), null);
const m0 = mail.length;
const p1 = api('postUpdate', { token: sam, id: k1, text: '121 Disposal withdrew its application before the Board of Adjustment.', email: true }).data;
const sentNow = mail.slice(m0);
check('posted with Email the subscribers: one email to each of the 3, from HABO\'s address', p1.sent === 3 && p1.meant === 3 && p1.stopped === '' && sentNow.length === 3 &&
  sentNow.map(m => m.to).sort().join(' ') === 'bo@example.org cy@example.org pat@example.org' && sentNow.every(m => /sender@example\.org/.test(m.from) && m.subject === 'Newtown waste facility: an update'), sentNow.map(m => m.to));
const patMail = sentNow.find(m => m.to === 'pat@example.org'), boMail = sentNow.find(m => m.to === 'bo@example.org');
check('…each with the update, the case\'s link, why they get it, and their own Unsubscribe', /^Hi Pat,\n\n121 Disposal withdrew/.test(patMail.body) && patMail.body.indexOf('https://example.org/mcew/#/c/' + k1) !== -1 &&
  /because you subscribed to updates on "Newtown waste facility"/.test(patMail.body) && patMail.body.indexOf('#/s/stop/' + tok) !== -1 && boMail.body.indexOf(PREVIEW + '&go=c%2F' + k1) !== -1 &&
  boMail.body.indexOf('s%2Fstop%2F' + btok) !== -1 && patMail.body.indexOf(btok) === -1, patMail.body);
check('the email carries a formatted part too, and its plain words', /<p>121 Disposal withdrew/.test(patMail.html) && /Unsubscribe, with one tap<\/a>/.test(patMail.html), patMail.html);
// Light formatting (|Q1167 (a)): bold, italic, a list, a link; plain words for mail that shows text only.
const f0 = mail.length;
api('postUpdate', { token: sam, id: k1, text: 'The hearing is **Jan 21**, *at 5 PM*.\n- Bring a neighbor\n- Wear green\nhttps://example.org/agenda.', email: true });
const fm = mail.slice(f0).find(m => m.to === 'pat@example.org');
check('a formatted update: bold, italic, a bulleted list and a link in the email\'s formatted part', /<b>Jan 21<\/b>/.test(fm.html) && /<i>at 5 PM<\/i>/.test(fm.html) &&
  /<ul><li>Bring a neighbor<\/li><li>Wear green<\/li><\/ul>/.test(fm.html) && /<a href="https:\/\/example.org\/agenda">https:\/\/example.org\/agenda<\/a>\./.test(fm.html), fm.html);
check('…and its plain words: no marks, the list with •', /The hearing is Jan 21, at 5 PM\.\n• Bring a neighbor\n• Wear green\nhttps:\/\/example.org\/agenda\./.test(fm.body), fm.body);
check('a < in an update is shown as written, never as a tag', /&lt;script&gt;/.test(g.htmlOf_('<script>x</script>')), g.htmlOf_('<script>x</script>'));
api('removeUpdate', { token: sam, id: k1, update: api('case', { id: k1, token: sam }).data.case.updates[0].id });
pg = api('case', { id: k1, token: sam }).data.case;
check('on its page: the update, with Sent 3 of 3 for a Caseworker', pg.updates.length === 1 && pg.updates[0].sent === 3 && pg.updates[0].meant === 3 && pg.updates[0].emailed === true && pg.updates[0].by === 'Sam S.', pg.updates);
check('…and for anyone, its words and time only', (u => u.text === '121 Disposal withdrew its application before the Board of Adjustment.' && !('sent' in u) && !('by' in u))(api('case', { id: k1 }).data.case.updates[0]), null);
check('the home page: 1 update, latest first', api('cases', {}).data.cases[0].updates === 1, null);
g.__clock(NOW + 2 * 3600e3);
const m1 = mail.length;
const p2 = api('postUpdate', { token: sam, id: k1, text: 'A note for the page only.' }).data;
check('posted without Email the subscribers: no emails, newest first on the page', p2.meant === 0 && mail.length === m1 && api('case', { id: k1 }).data.case.updates[0].text === 'A note for the page only.', p2);
// Change and Remove an update (|C1501): the page only.
const upId = api('case', { id: k1, token: sam }).data.case.updates[0].id, m3 = mail.length;
check('a member can\'t change or remove an update', /Only a Caseworker/.test(api('editUpdate', { token: ana, id: k1, update: upId, text: 'x' }).error) && /Only a Caseworker/.test(api('removeUpdate', { token: ana, id: k1, update: upId }).error), null);
const ed = api('editUpdate', { token: sam, id: k1, update: upId, text: 'A note for the page, changed.' });
const edU = api('case', { id: k1 }).data.case.updates[0];
check('Change: the new words, marked changed, and no email', ed.ok && edU.text === 'A note for the page, changed.' && edU.changed > 0 && mail.length === m3 && book.sheets['Case updates'].data[0].slice(8).join('|') === 'Changed|Removed|Parent', edU);
check('Remove: off the page, kept in the Sheet as Removed', api('removeUpdate', { token: sam, id: k1, update: upId }).ok && !api('case', { id: k1 }).data.case.updates.some(u => u.id === upId) &&
  book.sheets['Case updates'].data.find(r => r[0] === upId)[9] === true && api('cases', {}).data.cases[0].updates === 1, null);
check('a removed update can\'t be changed', /isn't on the page/.test(api('editUpdate', { token: sam, id: k1, update: upId, text: 'x' }).error), null);
const un = api('unsubscribe', { sub: tok });
check('Unsubscribe: one tap, and the page learns the case', un.ok && un.data.title === 'Newtown waste facility' && pat()[6] === 'Unsubscribed', un);
const cf3 = api('confirmSub', { sub: tok });
check('after unsubscribing, the old confirm link subscribes no one: it says it was used (Dec 30, in chat)', cf3.ok && cf3.data.used === true && cf3.data.state === 'Unsubscribed' && pat()[6] === 'Unsubscribed', cf3);
// Gmail stops partway (its daily cap): the update says how many, and Send the rest sends the others.
api('subscribe', { id: k1, email: 'di@example.org', first: 'Di' , zip: '36108' }); api('confirmSub', { sub: subs().find(r => r[2] === 'di@example.org')[7] });
g.__clock(NOW + 3 * 3600e3);
const real = g.Gmail.Users.Messages.send;
let n = 0;
g.Gmail.Users.Messages.send = (m, w) => { if (++n > 1) throw new Error('Service invoked too many times for one day: email.'); real(m, w); };
const m2 = mail.length;
const p3 = api('postUpdate', { token: sam, id: k1, text: 'The hearing moved to January 21.', email: true }).data;
check('Gmail stops after 1 of 3: says so; Pat, unsubscribed, isn\'t one of them', p3.sent === 1 && p3.meant === 3 && /Gmail stopped after 1/.test(p3.stopped) && /Send the rest/.test(p3.stopped) &&
  mail.slice(m2).every(m => m.to !== 'pat@example.org'), p3);
check('…and the page keeps 1 of 3', (u => u.sent === 1 && u.meant === 3)(api('case', { id: k1, token: sam }).data.case.updates[0]), null);
g.Gmail.Users.Messages.send = real;
const r1 = api('sendRest', { token: sam, id: k1 }).data;
const restTo = mail.slice(m2).map(m => m.to);
check('Send the rest: the other 2, nobody twice', r1.sent === 3 && r1.meant === 3 && r1.stopped === '' && restTo.length === 3 && new Set(restTo).size === 3, [r1, restTo]);
check('…then nothing is left to send', /Every email of the newest update has gone/.test(api('sendRest', { token: sam, id: k1 }).error), null);

// Picking agenda items in New case (your words, Dec 23): one with no docket number is put on the case as it is.
g.__tracker('TRK', [H, row({ 'Meeting Body': 'City Council', 'Meeting Date': '2026-12-01', 'Item #': 9, 'Case / Docket ID': '', 'Subject / Request Summary': 'A resolution with no docket number.' })]);
book.sheets.Agenda.data.push(['City Council', "'2026-12-01", 9, '', '', '', '', '', 'A resolution with no docket number.', '', '', '', '2026-12-01|City Council|9', '', '']);
g.CacheService.getScriptCache().remove('docket');
const k2 = api('saveCase', { token: sam, title: 'Storm drains', dockets: 'RZ-2026-015', items: ['2026-12-01|City Council|9'] }).data.id;
const k2page = api('case', { id: k2 }).data.case;
check('a case made with a picked item that has no docket number: on it by hand, beside the one its docket number brings', k2page.dated.map(d => d.item + (d.auto ? ' auto' : ' by hand')).join(' / ') === '7 auto / 9 by hand', k2page.dated);
check('a picked item that isn\'t on the docket: refused', /isn't on the docket/.test(api('saveCase', { token: sam, title: 'X', items: ['2026-12-01|City Council|99'] }).error), null);
check('the agenda to pick from carries each item\'s address', api('items', { token: sam }).data.items.some(i => i.address === '1401 North Decatur Street'), null);

// Grants (round 2, |M1911, |Q1158, |Q1159): the same machine, run by a Grant curator.
book.sheets.Cases.data[0] = book.sheets.Cases.data[0].slice(0, 9);   // a Cases tab from before round 2
g.caseHeadDone_ = false;
api('cases', {});
check('a Cases tab from before round 2 gains Deadline, Amount, Dates and People at its end', book.sheets.Cases.data[0].slice(9).join('|') === 'Deadline|Amount|Dates|People', book.sheets.Cases.data[0]);
check('a Caseworker can\'t make a grant', /Only a Grant curator or an admin/.test(api('saveCase', { token: sam, kind: 'Grant', title: 'X' }).error), null);
acct('ana@example.org')[3] = 'Grant curator';
const anaMe = api('me', { token: ana }).data.me;
check('Role "Grant curator": a Grant curator, nothing else', anaMe.curator === true && anaMe.caseworker === false && anaMe.admin === false, anaMe);
check('a grant\'s deadline is a date or Open; each important date needs its date and what it is',
  /a date, or Open/.test(api('saveCase', { token: ana, kind: 'Grant', title: 'X', deadline: 'soon' }).error) &&
  /needs its date/.test(api('saveCase', { token: ana, kind: 'Grant', title: 'X', dates: [{ date: '', what: 'x' }] }).error) &&
  /Say what each important date is/.test(api('saveCase', { token: ana, kind: 'Grant', title: 'X', dates: [{ date: '2027-01-05', what: ' ' }] }).error), null);
const gr = api('saveCase', { token: ana, kind: 'Grant', title: 'Section 319 grants', summary: 'Nonpoint source pollution projects.', deadline: '2027-01-15', amount: '$5,000 to $25,000',
  dates: [{ date: '2027-01-05', what: 'Letter of intent due' }, { date: '2026-12-30', what: 'Webinar' }] }).data.id;
const grRow = () => book.sheets.Cases.data.find(r => r[0] === gr);
check('a Grant curator makes one: Kind Grant, its deadline as text, its amount, its dates a line each', grRow()[1] === 'Grant' && grRow()[9] === "'2027-01-15" && grRow()[10] === '$5,000 to $25,000' &&
  grRow()[11] === '2027-01-05 | Letter of intent due\n2026-12-30 | Webinar', grRow());
home = api('cases', {}).data;
check('the home page: the grant in grants, with its deadline and amount, not in cases', home.grants.length === 1 && home.grants[0].deadline === '2027-01-15' && home.grants[0].amount === '$5,000 to $25,000' &&
  !home.cases.some(c => c.id === gr), home.grants);
check('…and its dates for the calendar, in date order: the webinar, the letter of intent, the deadline', home.grantDates.map(d => d.date + ' ' + d.what).join(' / ') === '2026-12-30 Webinar / 2027-01-05 Letter of intent due / 2027-01-15 Deadline' &&
  home.grantDates.every(d => d.id === gr && d.title === 'Section 319 grants'), home.grantDates);
pg = api('case', { id: gr, token: ana }).data;
check('its page: Kind Grant, deadline, amount, dates in order; the curator runs it', pg.case.kind === 'Grant' && pg.case.deadline === '2027-01-15' && pg.case.dates.map(d => d.what).join('|') === 'Webinar|Letter of intent due' &&
  pg.can === true && 'subscribers' in pg.case, pg.case);
check('a Caseworker doesn\'t run grants, and a Grant curator doesn\'t run cases', api('case', { id: gr, token: sam }).data.can === false && /Only a Grant curator/.test(api('postUpdate', { token: sam, id: gr, text: 'x' }).error) &&
  /Only a Caseworker/.test(api('postUpdate', { token: ana, id: k1, text: 'x' }).error) && /Only a Caseworker/.test(api('tagCase', { token: ana, id: k1, target: 'ev:' + ev }).error), null);
check('a Grant curator puts a document on the grant; the chooser marks it on the grant only for them', api('tagCase', { token: ana, id: gr, target: 'doc:' + d1 }).ok &&
  api('cases', { token: ana, target: 'doc:' + d1 }).data.grants[0].on === true && !('on' in api('cases', { token: ana, target: 'doc:' + d1 }).data.cases[0]), null);
api('subscribe', { id: gr, email: 'eve@example.org', first: 'Eve' , zip: '36108' });
const gm = mail[mail.length - 1];
check('subscribing to a grant: its email speaks of the grant', gm.subject === 'Confirm: updates on Section 319 grants' && /your email is for this grant's updates/.test(gm.body) && /the people running this grant/.test(gm.body) && /interest in the grant comes from/.test(gm.body), gm.body);
api('confirmSub', { sub: subs().find(r => r[2] === 'eve@example.org')[7] });
const gp = api('postUpdate', { token: ana, id: gr, text: 'The webinar is recorded.', email: true }).data;
const gu = mail[mail.length - 1];
check('a grant\'s update, emailed: "The grant on MCEW"', gp.sent === 1 && /The grant on MCEW: /.test(gu.body) && /this grant's updates/.test(gu.body), gu.body);
check('a change: deadline Open, the dates gone', api('saveCase', { token: ana, id: gr, title: 'Section 319 grants', deadline: 'open', dates: [] }).ok && grRow()[9] === 'Open' && grRow()[11] === '' &&
  api('cases', {}).data.grants[0].deadline === 'Open' && api('cases', {}).data.grantDates.length === 0, grRow());
acct('ana@example.org')[3] = 'Member';

// The calendar's one answer carries the cases (your note, Dec 23); a meeting's items name the cases they're on (|Q1169 (a)).
const cal = api('meetings', {}).data;
check('the calendar\'s answer: the meetings, and the cases and grants with them', Array.isArray(cal.meetings) && cal.cases && cal.cases.cases.some(c => c.id === k1) && Array.isArray(cal.cases.grants), Object.keys(cal));
const boa = api('meeting', { body: 'Board of Adjustment', date: '2026-12-17' }).data.items;
check('a meeting\'s item names its cases, by docket number or by hand', boa.find(i => i.item === '3').cases.map(c => c.title).join() === 'Newtown waste facility' &&
  api('meeting', { body: 'City Council', date: '2026-12-01' }).data.items.find(i => i.item === '7').cases.some(c => c.id === k1), boa.map(i => i.cases));

// Follow-ups (|Q1171 (a)): under an update, for everyone, emailed like any update.
const topU = api('postUpdate', { token: sam, id: k1, text: 'The Board of Adjustment meets on the case in January.' }).data.update, f1 = mail.length;
const fu = api('postUpdate', { token: sam, id: k1, parent: topU, text: 'It is the **21st**, at 5 PM.', email: true }).data;
const fuMail = mail.slice(f1);
let fuPage = api('case', { id: k1 }).data.case;
check('a follow-up: under its update, not an update of its own', fuPage.updates[0].id === topU && fuPage.updates[0].followUps.length === 1 && fuPage.updates[0].followUps[0].text === 'It is the **21st**, at 5 PM.' &&
  !fuPage.updates.some(u => u.id === fu.update), fuPage.updates.map(u => u.id));
check('…emailed: "a follow-up", naming the update it follows', fuMail.length >= 1 && fuMail.every(m => m.subject === 'Newtown waste facility: a follow-up') &&
  /A follow-up to: "The Board of Adjustment meets on the case in January\."/.test(fuMail[0].body) && /It is the 21st, at 5 PM\./.test(fuMail[0].body), fuMail[0] && fuMail[0].body);
api('postUpdate', { token: sam, id: k1, parent: topU, text: 'Second follow-up.' });
check('…follow-ups in order, oldest first', api('case', { id: k1 }).data.case.updates[0].followUps.map(f => f.text).join('|') === 'It is the **21st**, at 5 PM.|Second follow-up.', null);
check('no follow-up to a follow-up, nor to an update that isn\'t there', /isn't on the page/.test(api('postUpdate', { token: sam, id: k1, parent: fu.update, text: 'x' }).error) &&
  /isn't on the page/.test(api('postUpdate', { token: sam, id: k1, parent: 'N0000000000', text: 'x' }).error), null);
api('removeUpdate', { token: sam, id: k1, update: topU });
check('removing an update takes its follow-ups off with it', !api('case', { id: k1 }).data.case.updates.some(u => u.id === topU) &&
  !api('case', { id: k1 }).data.case.updates.some(u => u.followUps.some(f => f.id === fu.update)), null);
// The documents of a case's items, on it by themselves (|C1507, |Q1172 (a)); Add to a case says an item is on it by its docket number.
const d3 = api('uploadDoc', { token: A, places: ['item:2026-12-17|Board of Adjustment|3'], name: 'Cleanup plan.pdf', type: 'application/pdf', title: 'The cleanup plan', data: B64('%PDF c') }).data.doc.id;
let dpg = api('case', { id: k1, token: ana }).data.case;
check('a document on one of its agenda items shows on the case, marked with the item, members only', dpg.docs.some(x => x.id === d3 && x.fromItem && x.fromItem.body === 'Board of Adjustment' && x.fromItem.item === '3' && !x.target) &&
  api('case', { id: k1 }).data.case.docsHidden >= 1 && !api('case', { id: k1 }).data.case.docs.some(x => x.id === d3), dpg.docs.map(x => x.title + ':' + JSON.stringify(x.fromItem || '')));
const ch3 = api('cases', { token: sam, target: 'item:2026-12-17|Board of Adjustment|3' }).data.cases.find(c => c.id === k1);
check('the chooser: an item its docket number brings is on it, marked auto', ch3.on === true && ch3.auto === true, ch3);
const linksB4 = book.sheets['Case links'].data.length, tg3 = api('tagCase', { token: sam, id: k1, target: 'item:2026-12-17|Board of Adjustment|3' }).data;
check('…Add for it makes no second copy by hand', tg3.auto === true && book.sheets['Case links'].data.length === linksB4, tg3);

// Who runs a case (|C1505, |Q1166 (a)): an admin, or those put on it; whoever makes one is on it.
check('Sam made the case, so Sam runs it', caseRow()[12] === acct('sam@example.org')[0] && api('case', { id: k1, token: sam }).data.can === true &&
  api('case', { id: k1, token: sam }).data.case.people.map(p => p.name).join() === 'Sam S.', caseRow()[12]);
acct('kim@example.org')[3] = 'Caseworker';
check('another Caseworker, not on it, can\'t run it: no tools, refused', api('case', { id: k1, token: kim }).data.can === false &&
  /Only the Caseworkers on this case, or an admin/.test(api('postUpdate', { token: kim, id: k1, text: 'x' }).error) &&
  !('on' in api('cases', { token: kim, target: 'ev:' + ev }).data.cases.find(c => c.id === k1)), null);
check('only an admin says who runs it', /Only an admin can say who runs/.test(api('assignCase', { token: sam, id: k1, account: acct('kim@example.org')[0] }).error), null);
const cand = api('case', { id: k1, token: A }).data.case.candidates;
check('an admin sees who may be put on it: Caseworkers not on it yet; an admin without the role isn\'t one', cand.map(x => x.name).join() === 'Kim K.', cand);
acct('owner@example.org')[3] = 'Admin, Caseworker';
check('an admin who holds the Caseworker role too is one to choose (|C1511)', api('case', { id: k1, token: A }).data.case.candidates.map(x => x.name).join() === 'Kim K.|MCEW Admin'.split('|').sort().join(), api('case', { id: k1, token: A }).data.case.candidates);
acct('owner@example.org')[3] = 'Admin';
check('an admin puts Kim on it: Kim runs it now', api('assignCase', { token: A, id: k1, account: acct('kim@example.org')[0] }).ok && api('case', { id: k1, token: kim }).data.can === true &&
  api('postUpdate', { token: kim, id: k1, text: 'From Kim.' }).ok, caseRow()[12]);
check('someone without the role can\'t be put on it', /needs the Caseworker role first/.test(api('assignCase', { token: A, id: k1, account: acct('ana@example.org')[0] }).error), null);
check('…and taken off: Kim can\'t run it again', api('assignCase', { token: A, id: k1, account: acct('kim@example.org')[0], on: false }).ok && api('case', { id: k1, token: kim }).data.can === false, caseRow()[12]);

// Closing.
check('a member can\'t close it', /Only a Caseworker/.test(api('closeCase', { token: ana, id: k1 }).error), null);
check('closed: off the home page, its page kept, saying Closed; no subscribing, no updates', api('closeCase', { token: sam, id: k1 }).ok && !api('cases', {}).data.cases.some(c => c.id === k1) &&
  api('case', { id: k1 }).data.case.state === 'Closed' && /closed/.test(api('subscribe', { id: k1, email: 'ed@example.org', first: 'Ed' , zip: '36108' }).error) &&
  /closed/.test(api('postUpdate', { token: sam, id: k1, text: 'x' }).error), null);
check('Reopen: back on the home page', api('closeCase', { token: sam, id: k1, closed: false }).ok && api('cases', {}).data.cases.some(c => c.id === k1), null);
check('a change: its title and docket numbers', api('saveCase', { token: sam, id: k1, title: 'Newtown waste facility, 1401 N Decatur', summary: 'x', dockets: 'BD-2026-070' }).ok &&
  caseRow()[2] === 'Newtown waste facility, 1401 N Decatur' && !api('case', { id: k1 }).data.case.dated.some(d => d.item === '4' && d.auto), caseRow());

// Comments and questions on a case's or grant's page (|M1953, |Q1173–|Q1177): an agenda item's comments, under the key cs|K….
acct('sam@example.org')[3] = 'Caseworker'; acct('kim@example.org')[3] = 'Member'; acct('ana@example.org')[3] = 'Grant curator'; acct('owner@example.org')[3] = 'Admin';
api('assignCase', { token: A, id: k1, account: acct('sam@example.org')[0] });
grRow()[12] = acct('ana@example.org')[0];
const ck = 'cs|' + k1;
check('signed out: the comments need a sign-in, and the page says how many', api('thread', { item: ck }).code === 'signed-out' && api('case', { id: k1 }).data.case.comments === 0, null);
check('signed out, no comment; nor on a case that isn\'t there', api('comment', { item: ck, text: 'Hi' }).code === 'signed-out' &&
  /isn't on MCEW now/.test(api('comment', { token: kim, item: 'cs|K0000000000', text: 'x' }).error), null);
let m0c = mail.length;
let th = api('comment', { token: kim, item: ck, text: 'When is the next hearing?' }).data;
const cm1 = th.comments[0].id;
check('a member comments: it shows, on the case, not marked as by one who runs it', th.comments.length === 1 && th.comments[0].text === 'When is the next hearing?' && th.comments[0].runs === false &&
  th.item.id === k1 && th.item.kind === 'Case' && th.item.title === caseRow()[2], th);
let em = mail.slice(m0c);
check('Sam, who runs it, gets an email: who wrote, the words, and a link to the comment on the case\'s page (|Q1176 (a))', em.length === 1 && em[0].to === 'sam@example.org' &&
  em[0].subject === 'MCEW: a comment on the case "' + caseRow()[2] + '"' && /^Kim K\. commented on the case/.test(em[0].body) && em[0].body.includes('"When is the next hearing?"') &&
  em[0].body.includes('https://example.org/mcew/#/c/' + k1 + '/' + cm1) && /because you run this case/.test(em[0].body), em);
m0c = mail.length;
th = api('comment', { token: sam, item: ck, text: 'January 21, at the Board of Adjustment.', parent: cm1 }).data;
check('Sam replies: under the comment, marked as by one who runs it (|Q1177 (a)); no email to the one who wrote it', th.comments[0].replies.length === 1 &&
  th.comments[0].replies[0].runs === true && mail.length === m0c, th.comments[0]);
check('the count on its page, for everyone', api('case', { id: k1 }).data.case.comments === 2, null);
check('a reaction on a comment', api('react', { token: ana, target: 'c:' + cm1, reaction: '👍' }).data.comments[0].reactions['👍'].n === 1, null);
m0c = mail.length;
const rpc = api('report', { token: ana, commentId: cm1, why: 'Off topic' });
em = mail.slice(m0c);
check('Report: the admins\' email names the case, and links to the comment on its page', rpc.ok && em.length >= 1 &&
  em.every(x => x.body.includes('On: the case "' + caseRow()[2] + '"') && x.body.includes('#/c/' + k1 + '/' + cm1)), em);
check('Hide: an admin hides it, and the count drops', api('hide', { token: A, commentId: cm1 }).data.comments[0].hidden === true && api('case', { id: k1 }).data.case.comments === 1, null);
api('hide', { token: A, commentId: cm1, hidden: false });
api('assignCase', { token: A, id: k1, account: acct('sam@example.org')[0], on: false });
m0c = mail.length;
api('comment', { token: kim, item: ck, text: 'Thanks.' });
em = mail.slice(m0c);
check('nobody runs it: the admins get the email, saying why', em.length === 1 && em[0].to === 'owner@example.org' && /as an admin, since nobody runs this case yet/.test(em[0].body), em);
check('…and then an admin\'s comment shows as by one who runs it', api('comment', { token: A, item: ck, text: 'Noted.' }).data.comments.slice(-1)[0].runs === true, null);
m0c = mail.length;
th = api('comment', { token: kim, item: 'cs|' + gr, text: 'Who can apply?' }).data;
em = mail.slice(m0c);
check('on a grant: the Grant curator on it gets "a comment on the grant"', th.item.kind === 'Grant' && em.length === 1 && em[0].to === 'ana@example.org' &&
  em[0].subject === 'MCEW: a comment on the grant "Section 319 grants"' && /because you run this grant/.test(em[0].body), em);
th = api('comment', { token: ana, item: 'cs|' + gr, text: 'Nonprofits and local governments.', parent: th.comments[0].id }).data;
check('…and the curator\'s reply shows as by one who runs it', th.comments[0].replies[0].runs === true, th.comments[0]);
m0c = mail.length;
const pvc = JSON.parse(g.apiRun(JSON.stringify({ action: 'comment', token: kim, item: 'cs|' + gr, text: 'From the preview.' })));
em = mail.slice(m0c);
check('a comment made in the preview: the email links to the preview, at the comment', pvc.ok && em.length === 1 && em[0].body.includes(PREVIEW + '&go=' + encodeURIComponent('c/' + gr + '/C')), em);

// Dec 27, 2026: Add a document on a case's page. Who runs it shares one in the Library's way, and it goes on the case too;
// like every member's it waits for an admin, told only to who runs it, and shows on the case once approved.
const kimWas = acct('kim@example.org')[3]; acct('kim@example.org')[3] = 'Caseworker';
api('assignCase', { token: A, id: k1, account: acct('kim@example.org')[0] });
const kd = api('uploadDoc', { token: kim, places: ['library'], name: 'Bodycam policy.pdf', type: 'application/pdf', title: 'The bodycam policy', data: B64('%PDF policy'), caseId: k1 });
const kdId = kd.ok && kd.data.doc.id;
check('a Caseworker on the case adds a document from its page: shared, waiting, and on the case', kd.ok && kd.data.onCase === k1 && kd.data.doc.state === 'Waiting' &&
  book.sheets['Case links'].data.some(r => r[0] === k1 && r[1] === 'doc:' + kdId && r[3] === '' && r[4] === acct('kim@example.org')[0]), kd.error || kd.data);
const kv = api('case', { id: k1, token: kim }).data.case;
check('…the case says it\'s waiting, to who runs it; it isn\'t listed yet', JSON.stringify(kv.docsWaiting) === '["The bodycam policy"]' && !kv.docs.some(x => x.id === kdId), [kv.docsWaiting, kv.docs.map(x => x.id)]);
check('…and a member sees nothing of it', api('case', { id: k1, token: ana }).data.case.docsWaiting === undefined && !api('case', { id: k1, token: ana }).data.case.docs.some(x => x.id === kdId), null);
api('placeDoc', { token: A, id: kdId, title: 'The bodycam policy', note: '', places: ['library'], approve: true });
check('once an admin approves it, it\'s on the case\'s page, and in the Library', api('case', { id: k1, token: ana }).data.case.docs.some(x => x.id === kdId) &&
  api('case', { id: k1, token: kim }).data.case.docsWaiting.length === 0 && api('docs', { token: ana, place: 'library' }).data.docs.some(x => x.id === kdId), null);
check('a Caseworker not on the case can\'t add one to it', /Only the Caseworkers on this case/.test(api('uploadDoc', { token: sam, places: ['library'], name: 'x.pdf', data: B64('%PDF x'), caseId: k1 }).error || '') ||
  /Only a Caseworker/.test(api('uploadDoc', { token: sam, places: ['library'], name: 'x.pdf', data: B64('%PDF x'), caseId: k1 }).error || ''), null);
check('…nor someone without the role', /Only a Caseworker or an admin/.test(api('uploadDoc', { token: ana, places: ['library'], name: 'y.pdf', data: B64('%PDF y'), caseId: k1 }).error || ''), null);
api('assignCase', { token: A, id: k1, account: acct('kim@example.org')[0], on: false });
acct('kim@example.org')[3] = kimWas;

// Share (|Q1178 (a), |Q1183 (a)): the link it hands out is the case's share page on the site, f/K…/, in the preview too (|Q1186 (a));
// and only admins see Share until an admin shows it to everyone.
check('Share\'s link: the case\'s share page on the site', api('case', { id: k1 }).data.case.share === 'https://example.org/mcew/f/' + k1 + '/', api('case', { id: k1 }).data.case.share);
const pvs = JSON.parse(g.apiRun(JSON.stringify({ action: 'case', id: gr }))).data.case.share;
check('…the same in the preview: the link that has to work for anyone', pvs === 'https://example.org/mcew/f/' + gr + '/', pvs);
check('at first, only admins see Share', api('case', { id: k1 }).data.case.shareAll === false, null);
check('only an admin can show it to everyone; then everyone does', /Only an admin/.test(api('shareForAll', { token: sam, on: true }).error) &&
  api('shareForAll', { token: A, on: true }).data.shareAll === true && api('case', { id: k1 }).data.case.shareAll === true, null);
check('…and an admin can hide it again', api('shareForAll', { token: A, on: false }).data.shareAll === false && api('case', { id: gr }).data.case.shareAll === false, null);

console.log(pass + ' passed, ' + fail + ' failed');
process.exitCode = fail ? 1 : 0;

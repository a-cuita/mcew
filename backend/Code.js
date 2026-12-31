/* MCEW Public: the backend of the public site (a-cuita.github.io/mcew).
 *
 * Since |S9-P32 (Dec 16, 2026) the agenda is its own: the Agenda tab in the community Sheet, copied once from
 * the tracker's docket (its public columns only), and added to from the site by an admin or an archivist.
 * The tracker is read only for that copy, and never written to.
 * Its own Sheet ("MCEW Public — community", made by setup()) holds the people who
 * sign in, their comments and reactions, and reports. Private settings (the
 * tracker Sheet's id, the admins' emails) are in Local.js, which stays out of GitHub.
 *
 * The page calls doPost with {action, ...}; every answer is {ok, data} or {ok:false, error}. The preview
 * (|S9-P22), served from the dev link, sends the same requests by google.script.run.
 */

var BODIES = ['City Council', 'Planning Commission', 'Board of Adjustment'];
// The docket's public columns, by heading. Priorities, stances, notes and drafts are the tracker's own.
var PUBLIC_COLS = { body: 'Meeting Body', date: 'Meeting Date', item: 'Item #', caseId: 'Case / Docket ID', address: 'Property Address / Location',
  zoning: 'Zoning District', presentedBy: 'Presented By', representing: 'Representing', subject: 'Subject / Request Summary',
  outcome: 'Outcome', vote: 'Vote', source: 'Source' };
var TAB = {
  accounts: { name: 'Accounts', head: ['Account ID', 'Email', 'Name', 'Role', 'State', 'Created', 'Last seen'] },
  codes: { name: 'Codes', head: ['Email', 'Code hash', 'Expires', 'Tries', 'Asked'] },
  sessions: { name: 'Sessions', head: ['Token hash', 'Account ID', 'Created', 'Last used'] },
  comments: { name: 'Comments', head: ['Comment ID', 'Item', 'Parent', 'Account ID', 'Text', 'Created', 'Hidden', 'Hidden by'] },
  reactions: { name: 'Reactions', head: ['Target', 'Account ID', 'Reaction', 'At'] },
  reports: { name: 'Reports', head: ['Comment ID', 'Account ID', 'At', 'Why'] },
  invites: { name: 'Invites', head: ['Email', 'Invited by', 'At', 'Note'] },
  // Calendar entries an admin adds (|S9-P16): a City meeting before its agenda is in, or another event.
  events: { name: 'Events', head: ['Event ID', 'Kind', 'Date', 'Time', 'Title', 'Place', 'Link', 'Note', 'By', 'Created', 'Updated'] },
  // Where an agenda item is (|S9-P17): the pin an admin places, public only once Approved, and a suggestion from its address.
  places: { name: 'Places', head: ['Item', 'Lat', 'Lng', 'State', 'By', 'At', 'Suggested lat', 'Suggested lng', 'Suggested from'] },
  // Documents (|S9-P25): the catalog. A file lives in one folder; its Places say where it shows, one a line:
  // item:<an agenda item's key>, shed:<a watershed's HUC-12>, or library. Changing them moves no file.
  documents: { name: 'Documents', head: ['Doc ID', 'Title', 'Note', 'Places', 'State', 'File ID', 'File name', 'Type', 'Size', 'By', 'At', 'Approved by', 'Approved at'] },
  // A meeting's results, as an archivist records them at the meeting (Dec 12, 2026): one row an item, changed in place.
  // Shown in place of the tracker's Outcome and Vote. Result empty: cleared, and the tracker's show again.
  results: { name: 'Results', head: ['Item', 'Result', 'Unanimous', 'For', 'Against', 'Abstaining', 'By', 'At'] },
  // Reporting live (Dec 12, 2026): what an archivist records at the meeting, as it happens; members only.
  // A note removed stays in the Sheet, marked Removed.
  live: { name: 'Live', head: ['Note ID', 'Item', 'Account ID', 'Text', 'Created', 'Updated', 'Removed'] },
  // Guides (|S9-U31, Dec 16, 2026): kept in the Sheet, edited by an admin by hand, so a guide's words change with no new code.
  // A row is one step of a tour over the real screens (Coalition Builder's pattern from MoCiSN, |M1794).
  // Who: Archivist (archivists and admins), Member (anyone signed in) or Admin. Target: a named spot on the page to point at
  // (blank, or not found: the step shows in the middle). Action: what the page opens first. A guide starts by itself once for
  // each person who may read it, and after that only when asked (|Q1069 (a), Dec 18: no versions to keep).
  guides: { name: 'Guides', head: ['Guide', 'Who', 'Step', 'Heading', 'Text', 'Target', 'Action'] },
  // Who has seen a guide, and whether they finished it or skipped it (|M1794): one row per person and guide. Its Version column
  // is from before |Q1069 and is left blank now.
  guideViews: { name: 'Guide views', head: ['Account ID', 'Guide', 'Version', 'Outcome', 'At'] },
  // The agenda (|S9-P32): one row per agenda item, the docket's public columns, and the item's Key (date|body|item), which
  // its comments, pins, documents, results and notes are kept under. A row typed in by hand with no Key gets one when read.
  agenda: { name: 'Agenda', head: ['Meeting Body', 'Meeting Date', 'Item #', 'Case / Docket ID', 'Property Address / Location', 'Zoning District',
    'Presented By', 'Representing', 'Subject / Request Summary', 'Outcome', 'Vote', 'Source', 'Key', 'Added by', 'Added'] },
  // Each body's setup for a live meeting (|S9-P30, your |Q1062 (a)): filled in by hand. Kind is Speaker (a button that puts
  // "Label: " in a note; Body "All" for every body), Session (a part of the meeting, with its usual Time), or Opening
  // (what comes before the agenda: the prayer, the minutes…). Order sorts them; Note is for you. Kept as (an Opening's,
  // your |Q1077 (a)): Line, a line in the meeting's heading saying who (the prayer, |Q1073 (a)); Card, a card of its own
  // before item 1, with an item's tools (the minutes, |Q1075 (a)); Note, a button in Meeting notes that starts a note (the
  // Mayor's message, |Q1076 (a)); Left out (the pledge, |Q1074 (a)). Blank: by its name, or a Card.
  setup: { name: 'Meeting setup', head: ['Body', 'Kind', 'Label', 'Note', 'Order', 'Time', 'Kept as'] },
  // When each session was called to order and adjourned (|S9-P30, |Q1064 (a)): an archivist's taps. Meeting is date|body.
  times: { name: 'Meeting times', head: ['Meeting', 'Session', 'Called to order', 'Adjourned', 'By', 'At'] },
  // Cases we're following (|S10-P4, Dec 23, 2026), kept by Cases.js. A case: its few lines, its docket numbers (agenda items
  // with one of them show on it by themselves), and State Following or Closed. Kind is Case (Grant comes in round 2).
  // A Grant (round 2) adds its Deadline (a date, or Open), its Amount or award range, and its important Dates, a line each.
  // People: the account ids of who runs it (|Q1166 (a)), besides the admins.
  cases: { name: 'Cases', head: ['Case ID', 'Kind', 'Title', 'Summary', 'Dockets', 'State', 'By', 'Created', 'Updated', 'Deadline', 'Amount', 'Dates', 'People'] },
  // A case's updates, newest last. Emailed: whether it went to the subscribers; Sent of Meant: how many it reached.
  // Changed: when its words were last changed (on the page only); Removed: taken off the page, kept here (|C1501).
  // Parent: for a follow-up (|Q1171 (a)), the update it follows.
  caseUpdates: { name: 'Case updates', head: ['Update ID', 'Case ID', 'Text', 'By', 'At', 'Emailed', 'Sent', 'Meant', 'Changed', 'Removed', 'Parent'] },
  // What's tagged to a case: item:<an agenda item's key>, ev:<an event's id> or doc:<a document's id>. Public: a document
  // anyone may open from that case's page. Removed: taken off (for an item that its docket number brought, kept off).
  caseLinks: { name: 'Case links', head: ['Case ID', 'Target', 'Public', 'Removed', 'By', 'At'] },
  // Who gets a case's updates by email, with no MCEW account (|Q1148): Waiting until they tap Confirm (|Q1154), then
  // Subscribed, or Unsubscribed. Token: in their confirm and unsubscribe links. Via: Site, or Preview (links go back there).
  subscribers: { name: 'Subscribers', head: ['Subscriber ID', 'Case ID', 'Email', 'First name', 'Last name', 'Zip code', 'State', 'Token', 'Via',
    'Asked', 'Confirmed', 'Ended', 'Last sent'] }
};
// The Meeting setup tab's first rows, roles only: the councilors' names are yours to add, one row each.
TAB.setup.seed = [
  ['All', 'Speaker', 'Public', 'Someone from the public', 1, '', ''],
  ['All', 'Speaker', 'Answer', 'The answer to a question', 2, '', ''],
  ['City Council', 'Speaker', 'Mayor', '', 10, '', ''],
  ['City Council', 'Speaker', 'City Attorney', '', 11, '', ''],
  ['City Council', 'Speaker', 'City Clerk', '', 12, '', ''],
  ['City Council', 'Session', 'Work session', '', 1, '', ''],
  ['City Council', 'Session', 'Regular session', '', 2, '10:00 AM', ''],
  ['City Council', 'Opening', 'Prayer', '', 1, '', 'Line'],
  ['City Council', 'Opening', 'Pledge of Allegiance', '', 2, '', 'Left out'],
  ['City Council', 'Opening', 'Approval of the minutes', '', 3, '', 'Card'],
  ['City Council', 'Opening', 'Mayor\'s message', '', 4, '', 'Note']
];
// How an opening part is kept (|Q1077 (a)): what's typed in Kept as, or, blank, by its name.
var KEPT = ['line', 'card', 'note', 'left out'];
function keptOf_(kept, label) {
  var k = String(kept || '').trim().toLowerCase();
  if (KEPT.indexOf(k) !== -1) return k;
  var l = String(label || '');
  return /prayer|invocation/i.test(l) ? 'line' : /pledge/i.test(l) ? 'left out' : /mayor/i.test(l) ? 'note' : 'card';
}
// A Meeting setup tab from before Kept as (Dec 22): the column is added once, each opening part filled in by its name,
// so you see how each is kept and can change it.
function keptColumn_() {
  var sh = tab_(community_(), TAB.setup), col = TAB.setup.head.indexOf('Kept as') + 1;
  if (String(sh.getRange(1, col).getValue()).trim() === 'Kept as') return;
  withLock_(function () {
    if (String(sh.getRange(1, col).getValue()).trim() === 'Kept as') return;
    sh.getRange(1, col).setValue('Kept as');
    var last = sh.getLastRow();
    if (last < 2) return;
    var v = sh.getRange(2, 1, last - 1, col).getValues();
    v.forEach(function (r, i) {
      if (String(r[1]).trim().toLowerCase() === 'opening' && String(r[2]).trim() && !String(r[col - 1]).trim()) {
        var k = keptOf_('', r[2]);
        sh.getRange(i + 2, col).setValue(k === 'left out' ? 'Left out' : k.charAt(0).toUpperCase() + k.slice(1));
      }
    });
  });
}
// The Guides tab's first rows, written once, when the tab is made. After that, the Sheet's rows are the guide.
var GUIDE_SEED = [
  ['Archivist', 'Archivist', 1, 'Welcome, archivist', 'You record a meeting as it happens: what was said on each agenda item, and what the meeting decided. Members read it on the item; signed out, nothing of it shows. You have no hourly limit on comments or notes.\nThis tour shows you where everything is.', '', 'open:calendar'],
  ['Archivist', 'Archivist', 2, 'This guide, any time', 'Your Archivist guide is here, under the calendar. Open it to read the steps again or take the tour again.', 'guide-pill', 'open:calendar'],
  ['Archivist', 'Archivist', 3, 'An agenda item', 'At a meeting, open it from the calendar. Each agenda item has a card of its own.', 'item', 'open:meeting'],
  ['Archivist', 'Archivist', 4, 'Your tools', 'Your tools for an item are in ⋯, in its corner.', 'item-more', 'open:meeting'],
  ['Archivist', 'Archivist', 5, 'Record a result', 'Pick the result and the vote, then Save.\n- Results: Approved, Denied, Held over, Withdrawn, Public hearing only or No action.\n- Votes: Unanimous, Counted (for, against and abstaining) or No vote.\nIt shows on the item for everyone. After that, ⋯ says Change result.', 'menu-result', 'open:item-menu'],
  ['Archivist', 'Archivist', 6, 'Report live', 'Opens the item\'s Reporting live section, with a box for your note. Type what was said and press Post; the box stays open for the next.', 'menu-live', 'open:item-menu'],
  ['Archivist', 'Archivist', 7, 'A note\'s day and time', 'Each note has a day and a time, filled with now. For a note written after the fact, set them to when it happened: the next note keeps them. Notes show in the order they happened.', 'live-time', 'open:note-box'],
  ['Archivist', 'Archivist', 8, 'Change or remove a note', 'Under a note, press Change to fix its words or its time, or Remove, then OK. A removed note stays in the community Sheet, marked Removed.', 'live-change', 'open:meeting'],
  ['Archivist', 'Admin', 9, 'Editing this guide', 'This guide is the Guides tab in the community Sheet, one row for each step, in Step order. Who: Archivist, Member or Admin. Target: a spot to point at, from the list on the guide\'s page. Action: what to open first. A guide starts by itself once for each person who may read it; after that, from its pill. A new name in Guide makes a new guide.', '', 'open:calendar']
];
// The Archivist guide's steps for the meeting's heading and its opening (Dec 22, |S9-P30): in the seed for a new Guides tab, and
// added once to a tab from before, by guideAdds_. A step you delete isn't put back.
var GUIDE_ADDS = [
  ['Archivist', 'Archivist', 2.5, 'The meeting\'s sessions', 'In the meeting\'s heading, each session has Called to order and Adjourned. Tap one when it happens, or tap its time to change it. Each note is marked with the session it falls in.', 'session-times', 'open:meeting'],
  ['Archivist', 'Archivist', 2.6, 'The prayer', 'Who gave the prayer goes on its line in the heading: tap a member\'s name, or type a guest\'s name and press Save. Change fixes it.', 'opening-line', 'open:meeting'],
  ['Archivist', 'Archivist', 2.7, 'Meeting notes', 'Notes about the whole meeting, not one item: Mayor\'s message starts one with its name. Add an item not on the agenda is for something brought up on the day.', 'meeting-notes', 'open:meeting'],
  ['Archivist', 'Archivist', 2.8, 'The minutes', 'Approval of the minutes has a card of its own, before item 1, with an item\'s ⋯: Record result and Report live.', 'opening', 'open:meeting'],
  ['Archivist', 'Archivist', 7.5, 'Who\'s speaking', 'The buttons over the box put a speaker\'s name in your note with one tap. An admin sets them for each body in the Meeting setup tab.', 'speakers', 'open:note-box']
];
TAB.guides.seed = GUIDE_SEED.concat(GUIDE_ADDS);
// Once (Dec 22): GUIDE_ADDS into a Guides tab made before them, each unless a step with its heading is there already.
function guideAdds_() {
  var props = PropertiesService.getScriptProperties(), flag = 'GUIDE_ADDS_1';
  if (props.getProperty(flag)) return;
  withLock_(function () {
    if (props.getProperty(flag)) return;
    var have = rows_(TAB.guides).map(function (r) { return String(r.Guide).trim() + '|' + String(r.Heading || '').trim(); });
    GUIDE_ADDS.forEach(function (g) { if (have.indexOf(g[0] + '|' + g[3]) === -1) append_(TAB.guides, { Guide: g[0], Who: g[1], Step: g[2], Heading: g[3], Text: g[4], Target: g[5], Action: g[6] }); });
    props.setProperty(flag, new Date().toISOString());
  });
}
// What a meeting can do with an item, as an archivist picks it.
// "Public hearing only" is its own result (your |C1351, Dec 12): No action and No vote stay for the edge cases.
var RESULTS = ['Approved', 'Denied', 'Held over', 'Withdrawn', 'Public hearing only', 'No action'];
// The three folders inside MCEW Documents (LOCAL.DOCS_FOLDER_ID), made by the site the first time it needs each.
var DOC_FOLDERS = { waiting: 'Waiting for approval', shared: 'Shared', removed: 'Removed' };
// What can be shared: documents and pictures, never programs.
var DOC_TYPES = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv|jpe?g|png|gif|webp|heic)$/i;
// Montgomery, roughly: where a suggestion is looked for (south-west and north-east corners).
var CITY_BOUNDS = { s: 32.20, w: -86.55, n: 32.55, e: -86.05 };
var EVENT = 'Event';   // an entry's Kind when it isn't one of the three bodies
var REACTIONS = ['👍', '❤️', '‼️'];
var LIMITS = { commentsAnHour: 10, codesPerQuarterHour: 3, codeMinutes: 15, codeTries: 5, textMax: 2000, nameMax: 40, sessionDays: 180,
  reportsAnHour: 5, invitesPerSend: 20, invitesADay: 50, noteMax: 500, docBytes: 20 * 1024 * 1024, docsAnHour: 10, titleMax: 150, placesMax: 40 };
// Each body's part of a meeting's address on the page (#/m/2026-12-10/planning-commission).
var SLUGS = { 'City Council': 'city-council', 'Planning Commission': 'planning-commission', 'Board of Adjustment': 'board-of-adjustment' };

function local_() { return typeof LOCAL !== 'undefined' ? LOCAL : {}; }

/* ── The web app ── */

function doGet(e) {
  if (e && e.parameter && e.parameter.p === 'preview') return preview_();
  return out_({ ok: true, data: { name: 'MCEW Public', site: local_().SITE_URL || '' } });
}
function doPost(e) {
  var json = e && e.postData ? e.postData.contents : '{}';
  return out_(handle_(json, 'Site'));
}
// Where this request came from: Site (doPost), or Preview (apiRun). A link in an email goes back to the same (|S10-P4).
var via_ = 'Site';
// One request, as JSON text, to its answer: {ok, data}, or {ok:false, error, code}. The site sends it by doPost;
// the preview by google.script.run, through apiRun. Cases.js's own requests are in CASE_ACTIONS.
function handle_(json, via) {
  var req;
  via_ = via === 'Preview' ? 'Preview' : 'Site';
  try { req = JSON.parse(json); } catch (err) { return { ok: false, error: 'That request wasn\'t readable.' }; }
  var name = String(req && req.action || '');
  var fn = ACTIONS[name] || (typeof CASE_ACTIONS !== 'undefined' && CASE_ACTIONS.hasOwnProperty(name) ? CASE_ACTIONS[name] : null);
  if (!fn) return { ok: false, error: 'Unknown request.' };
  try { return { ok: true, data: fn(req) }; }
  catch (err) { return { ok: false, error: String(err.message || err), code: err.code || '' }; }
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ── The preview (|S9-P22): the whole page served from this script, to try new work first ── */

// On the dev link (?p=preview) it opens only for those who can edit this script: you. Its file, Preview.html, is made from the
// site's own files by tools/preview.js, is pushed to dev mode only, and never goes to GitHub.
// Before a Deploy it comes out of the push: clasp pushes only when a file's words change, so taking it out goes with one (Dec 30).
function preview_() {
  var page;
  try { page = HtmlService.createHtmlOutputFromFile('Preview'); }
  catch (err) { return out_({ ok: false, error: 'There\'s no preview here.' }); }
  return page.setTitle('MCEW · Preview').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
// The preview's way in: the same requests as doPost, sent by google.script.run, answered as JSON text.
function apiRun(json) { return JSON.stringify(handle_(String(json || '{}'), 'Preview')); }

var ACTIONS = {
  meetings: calendar_,
  meeting: meeting_,
  thread: thread_,
  askCode: askCode_,
  verify: verify_,
  me: me_,
  signOut: signOut_,
  comment: comment_,
  react: react_,
  report: report_,
  hide: hide_,
  invite: invite_,
  event: event_,
  saveEvent: saveEvent_,
  removeEvent: removeEvent_,
  place: place_,
  savePlace: savePlace_,
  pins: pins_,
  items: items_,
  docs: docs_,
  uploadDoc: uploadDoc_,
  placeDoc: placeDoc_,
  removeDoc: removeDoc_,
  addFromDrive: addFromDrive_,
  result: result_,
  addLive: addLive_,
  editLive: editLive_,
  removeLive: removeLive_,
  guideSeen: guideSeen_,
  addAgenda: addAgenda_,
  agendaFromTracker: agendaFromTracker_,
  meetingTime: meetingTime_,
  addMeetingItem: addMeetingItem_
};

/* ── Setup: run once from the editor, by the owner ── */

// Makes the community Sheet (if there isn't one) and its tabs, and checks the tracker can be read.
function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = communityId_();
  var ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('MCEW Public — community');
  if (!id) props.setProperty('COMMUNITY_SHEET_ID', ss.getId());
  Object.keys(TAB).forEach(function (k) { tab_(ss, TAB[k]); });
  var items = docket_(true), from = String(local_().SEND_FROM || '').trim();
  var sends = from ? 'Codes go out from ' + from + ', as the litter app\'s do.' : 'Codes go out from your own address: SEND_FROM isn\'t set.';
  return 'Community Sheet: ' + ss.getUrl() + ' · the agenda has ' + items.length + ' items at ' + BODIES.join(', ') + '. ' + sends;
}

/* ── Sheets ── */

// The community Sheet: the one named in Local.js (the site running as HABO, |S9-P25), or the one setup() made.
function communityId_() { return String(local_().COMMUNITY_SHEET_ID || '').trim() || PropertiesService.getScriptProperties().getProperty('COMMUNITY_SHEET_ID'); }
function community_() {
  var id = communityId_();
  if (!id) throw new Error('The site isn\'t set up yet.');
  return SpreadsheetApp.openById(id);
}
function tab_(ss, t) {
  var sh = ss.getSheetByName(t.name);
  if (!sh) {
    sh = ss.insertSheet(t.name);
    sh.getRange(1, 1, 1, t.head.length).setValues([t.head]);
    sh.setFrozenRows(1);
    if (t.seed) sh.getRange(2, 1, t.seed.length, t.head.length).setValues(t.seed);   // a tab's first rows, written once (the Guides tab's)
  }
  return sh;
}
// Every row of a tab as objects by heading, with its row number.
function rows_(t) {
  var sh = tab_(community_(), t), v = sh.getDataRange().getValues();
  return v.slice(1).map(function (r, i) {
    var o = { _row: i + 2 };
    t.head.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  }).filter(function (o) { return o[t.head[0]] !== '' && o[t.head[0]] != null; });
}
function append_(t, obj) {
  var sh = tab_(community_(), t);
  sh.appendRow(t.head.map(function (h) { return obj[h] == null ? '' : obj[h]; }));
}
function set_(t, row, heading, value) {
  tab_(community_(), t).getRange(row, t.head.indexOf(heading) + 1).setValue(value);
}
function withLock_(work) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return work(); } finally { lock.releaseLock(); }
}
function ms_(v) { return v instanceof Date ? v.getTime() : (Date.parse(String(v || '')) || 0); }
function clean_(v, max) { return String(v == null ? '' : v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max); }
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Chicago', 'yyyy-MM-dd');
  var s = String(v || '').trim().replace(/^'/, ''), m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s) || null, us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if (us) return us[3] + '-' + ('0' + us[1]).slice(-2) + '-' + ('0' + us[2]).slice(-2);
  return '';
}

/* ── The agenda (|S9-P32): the community Sheet's Agenda tab; the tracker's docket read only to copy it ── */

// Each agenda item at the three bodies, by its key (date|body|item), from the Agenda tab. Kept five minutes.
// The first time, the tab is filled from the tracker's docket (|Q1068 (a)), so every item keeps its key.
function docket_(fresh) {
  var cache = CacheService.getScriptCache(), had = fresh ? null : cache.get('docket');
  if (had) return JSON.parse(had);
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('AGENDA_COPIED') && local_().TRACKER_SHEET_ID) {
    withLock_(function () { if (!props.getProperty('AGENDA_COPIED')) { fromTracker_(); props.setProperty('AGENDA_COPIED', String(new Date().getTime())); } });
  }
  var items = [], seen = {};
  rows_(TAB.agenda).forEach(function (r) {
    var it = agendaItem_(r);
    if (!it) return;
    var key = String(r.Key || '').trim();
    if (!key) {
      key = it.date + '|' + it.body + '|' + (it.item || ('#' + it.caseId));
      if (seen[key]) key += '|' + (++seen[key]);
    }
    seen[key] = seen[key] || 1;
    it.key = key;
    items.push(it);
  });
  try { cache.put('docket', JSON.stringify(items), 300); } catch (e) { /* too big to keep: read again next time */ }
  return items;
}
// An Agenda row as an item, or null if it isn't one of the three bodies or has no date.
function agendaItem_(r) {
  var body = String(r['Meeting Body'] || '').trim(), date = day_(r['Meeting Date']);
  if (BODIES.indexOf(body) === -1 || !date) return null;
  var it = {};
  Object.keys(PUBLIC_COLS).forEach(function (k) { it[k] = k === 'date' ? date : clean_(r[PUBLIC_COLS[k]], 3000); });
  it.body = body;
  return it;
}
// The tracker's docket, its public columns only, keyed as the site always has: what the Agenda tab was copied from.
function trackerDocket_() {
  var id = local_().TRACKER_SHEET_ID;
  if (!id) return [];
  var sh = SpreadsheetApp.openById(id).getSheetByName('Master Docket Tracker');
  if (!sh) throw new Error('The docket isn\'t where it was.');
  var v = sh.getDataRange().getValues(), h = -1;
  for (var r = 0; r < Math.min(v.length, 15); r++) if (v[r].indexOf('Meeting Body') !== -1) { h = r; break; }
  if (h === -1) throw new Error('The docket\'s headings aren\'t where they were.');
  var col = {};
  Object.keys(PUBLIC_COLS).forEach(function (k) { col[k] = v[h].indexOf(PUBLIC_COLS[k]); });
  var items = [], seen = {};
  v.slice(h + 1).forEach(function (row) {
    var g = function (k) { return col[k] === -1 ? '' : row[col[k]]; };
    var body = String(g('body') || '').trim(), date = day_(g('date'));
    if (BODIES.indexOf(body) === -1 || !date) return;
    var it = {};
    Object.keys(PUBLIC_COLS).forEach(function (k) { it[k] = k === 'date' ? date : clean_(g(k), 3000); });
    it.body = body;
    var key = date + '|' + body + '|' + (it.item || ('#' + it.caseId));
    if (seen[key]) key += '|' + (++seen[key]); else seen[key] = 1;
    it.key = key;
    items.push(it);
  });
  return items;
}
// Adds to the Agenda tab the tracker's items it doesn't have yet, by key. The first copy, and an admin's
// "Bring in from the tracker" while the live site still reads it (until the Deploy). Returns how many.
function fromTracker_(by) {
  var have = {};
  rows_(TAB.agenda).forEach(function (r) { if (r.Key) have[String(r.Key)] = true; });
  var add = trackerDocket_().filter(function (it) { return !have[it.key]; });
  if (add.length) appendAgenda_(add, by || 'Copied from the tracker');
  return add.length;
}
function appendAgenda_(items, by) {
  var sh = tab_(community_(), TAB.agenda), now = new Date();
  var rows = items.map(function (it) {
    var o = { Key: it.key, 'Added by': by, Added: now };
    Object.keys(PUBLIC_COLS).forEach(function (k) { o[PUBLIC_COLS[k]] = k === 'date' ? "'" + it.date : (it[k] == null ? '' : it[k]); });
    return TAB.agenda.head.map(function (h) { return o[h] == null ? '' : o[h]; });
  });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, TAB.agenda.head.length).setValues(rows);
  CacheService.getScriptCache().remove('docket');
}
// An agenda read in on the site (|S9-P32, |Q1067 (a)), by an admin or an archivist: its items, added under their keys.
// An item number already there is kept as it is, with everything under it; only new numbers are added.
function addAgenda_(req) {
  var a = accountOf_(req.token, true);
  if (!recorder_(a)) throw new Error('Only an archivist or an admin can add an agenda.');
  var body = String(req.body || ''), date = day_(req.date);
  if (BODIES.indexOf(body) === -1) throw new Error('Pick the City Council, the Planning Commission or the Board of Adjustment.');
  if (!date) throw new Error('Give the meeting\'s date.');
  var list = Array.isArray(req.items) ? req.items : [];
  if (!list.length) throw new Error('There are no items to add.');
  if (list.length > 150) throw new Error('That\'s more items than an agenda has: check what was read.');
  docket_();   // the first copy from the tracker, if it hasn't happened, before the lock below (it takes the lock itself)
  return withLock_(function () {
    var have = {};
    docket_(true).forEach(function (it) { have[it.key] = true; });
    var add = [], kept = 0, seen = {};
    list.forEach(function (x) {
      var n = String(x && x.item || '').trim();
      if (!/^\d{1,3}$/.test(n)) throw new Error('Each item needs its number.');
      var key = date + '|' + body + '|' + n;
      if (have[key] || seen[key]) { kept++; return; }
      seen[key] = true;
      var it = { key: key, body: body, date: date, item: Number(n) };
      ['caseId', 'address', 'zoning', 'presentedBy', 'representing'].forEach(function (k) { it[k] = clean_(x[k], 300); });
      it.subject = clean_(x.subject, 3000);
      if (!it.subject) throw new Error('Item ' + n + ' has no words.');
      add.push(it);
    });
    if (add.length) appendAgenda_(add, a['Account ID']);
    return { added: add.length, kept: kept, key: date + '|' + body };
  });
}
// An admin's "Bring in from the tracker" (|S9-P32): what's been added to the tracker since the copy.
function agendaFromTracker_(req) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can bring in from the tracker.');
  if (!local_().TRACKER_SHEET_ID) throw new Error('The site isn\'t set to read the tracker.');
  return withLock_(function () { return { added: fromTracker_(a['Account ID']) }; });
}
// What a comment is on: an agenda item, an event, or a case's or grant's page, by its key cs|K… (|M1953, |Q1173 (a)).
function threadOf_(key) { return /^cs\|/.test(key) ? caseThread_(key) : itemByKey_(key); }
function itemByKey_(key) {
  if (/^ev\|/.test(key)) {
    var e = events_().filter(function (x) { return x.key === key; })[0];
    if (!e) throw new Error('That event isn\'t on the calendar now.');
    return e;
  }
  var own = ownItem_(key);
  if (own) return own;
  var it = docket_().filter(function (x) { return x.key === key; })[0];
  if (!it) throw new Error('That agenda item isn\'t on the docket now.');
  return it;
}
// The meeting's own (|S9-P30): date|body|meeting, its notes about the whole meeting; date|body|opening|Label, a part of its
// opening (the prayer, the minutes…), with notes and a result like an item. Null for any other key.
function ownItem_(key) {
  var m = /^(\d{4}-\d{2}-\d{2})\|([^|]+)\|(meeting|opening\|(.+))$/.exec(String(key));
  if (!m || BODIES.indexOf(m[2]) === -1) return null;
  var has = docket_().some(function (x) { return x.date === m[1] && x.body === m[2]; }) || events_().some(function (e) { return e.kind === m[2] && e.date === m[1]; });
  if (!has) throw new Error('There\'s no ' + m[2] + ' meeting on ' + m[1] + '.');
  if (m[4] && !setupFor_(m[2]).opening.some(function (o) { return o.label === m[4]; })) throw new Error('That isn\'t part of the ' + m[2] + '\'s opening now.');
  return { key: key, date: m[1], body: m[2], item: '', own: true, subject: m[4] || 'The meeting' };
}
// A body's setup, from the Meeting setup tab: its speakers (with All's), its sessions (one, "Meeting", if it has none),
// and its opening, each in Order.
function setupFor_(body) {
  var out = { speakers: [], sessions: [], opening: [] };
  keptColumn_();
  rows_(TAB.setup).map(function (r) { return { body: String(r.Body || '').trim(), kind: String(r.Kind || '').trim().toLowerCase(), label: clean_(r.Label, 80),
    note: clean_(r.Note, 200), order: Number(r.Order) || 0, time: clean_(r.Time, 20), kept: r['Kept as'], row: r._row }; })
    .filter(function (r) { return r.label && (r.body === body || (r.body.toLowerCase() === 'all' && r.kind === 'speaker')); })
    .sort(function (x, y) { return x.order - y.order || x.row - y.row; })
    .forEach(function (r) {
      // A member is the body's own speaker (the prayer's buttons, |Q1073 (a)); All's (Public, Answer) aren't.
      if (r.kind === 'speaker') out.speakers.push({ label: r.label, note: r.note, member: r.body === body });
      else if (r.kind === 'session') out.sessions.push({ name: r.label, time: r.time });
      else if (r.kind === 'opening') out.opening.push({ label: r.label, kept: keptOf_(r.kept, r.label) });
    });
  if (!out.sessions.length) out.sessions.push({ name: 'Meeting', time: '' });
  return out;
}
// A meeting's session times (|Q1064 (a)): each session's called to order and adjourned, as ms (0 if not yet).
function timesFor_(date, body) {
  var key = date + '|' + body, out = {};
  rows_(TAB.times).forEach(function (r) { if (String(r.Meeting) === key) out[String(r.Session)] = { start: ms_(r['Called to order']), end: ms_(r.Adjourned) }; });
  return out;
}
// An archivist taps Called to order or Adjourned (or changes or clears one): kept per meeting and session, changed in place.
function meetingTime_(req) {
  var a = accountOf_(req.token, true);
  if (!recorder_(a)) throw new Error('Only an archivist or an admin can record the meeting\'s times.');
  var date = day_(req.date), body = String(req.body || ''), session = String(req.session || ''), which = req.which === 'end' ? 'Adjourned' : 'Called to order';
  ownItem_(date + '|' + body + '|meeting');   // the meeting is there
  if (!setupFor_(body).sessions.some(function (x) { return x.name === session; })) throw new Error('That isn\'t one of the ' + body + '\'s sessions.');
  var at = req.clear === true ? '' : (liveAt_(req.at) || new Date());
  return withLock_(function () {
    var key = date + '|' + body, had = rows_(TAB.times).filter(function (r) { return String(r.Meeting) === key && String(r.Session) === session; })[0];
    if (had) { set_(TAB.times, had._row, which, at); set_(TAB.times, had._row, 'By', a['Account ID']); set_(TAB.times, had._row, 'At', new Date()); }
    else if (at) { var row = { Meeting: key, Session: session, By: a['Account ID'], At: new Date() }; row[which] = at; append_(TAB.times, row); }
    return { times: timesFor_(date, body) };
  });
}
// An item that came up at the meeting, not on the published agenda (|S9-P30, your c): an archivist adds it; it's kept in the
// Agenda tab as A1, A2… for that meeting, and takes notes and a result like any item.
function addMeetingItem_(req) {
  var a = accountOf_(req.token, true);
  if (!recorder_(a)) throw new Error('Only an archivist or an admin can add an item.');
  var date = day_(req.date), body = String(req.body || ''), subject = clean_(req.subject, 3000);
  ownItem_(date + '|' + body + '|meeting');   // the meeting is there
  if (!subject) throw new Error('Say what the item is.');
  return withLock_(function () {
    var n = 1;
    docket_(true).forEach(function (it) { var m = /^A(\d+)$/.exec(String(it.item)); if (it.date === date && it.body === body && m) n = Math.max(n, Number(m[1]) + 1); });
    var key = date + '|' + body + '|A' + n;
    appendAgenda_([{ key: key, body: body, date: date, item: 'A' + n, subject: subject }], a['Account ID']);
    return { key: key };
  });
}

/* ── Calendar entries (|S9-P16) ── */

// Every entry, as the page shows it. Another event is commented on like an agenda item, by its key ev|ID.
function events_() {
  return rows_(TAB.events).map(function (r) {
    return { id: r['Event ID'], kind: r.Kind, date: day_(r.Date), time: time_(r.Time), title: String(r.Title || ''), place: String(r.Place || ''),
      link: String(r.Link || ''), note: String(r.Note || ''), key: 'ev|' + r['Event ID'], _row: r._row };
  }).filter(function (e) { return e.date; });
}
function eventOut_(e) { var o = {}; ['id', 'kind', 'date', 'time', 'title', 'place', 'link', 'note', 'key'].forEach(function (k) { o[k] = e[k]; }); return o; }
// A time as HH:MM, 24-hour, from what the Sheet holds (text, or a Sheets time).
function time_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'America/Chicago', 'HH:mm');
  var m = /^(\d{1,2}):(\d{2})/.exec(String(v || '').trim().replace(/^'/, ''));
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
function adminOf_(req, what) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can ' + what + '.');
  return a;
}
// One event, with its reactions, for its own page.
function event_(req) {
  var e = itemByKey_('ev|' + String(req.id || '')), me = accountOf_(req.token, false);
  var comments = rows_(TAB.comments).filter(function (c) { return c.Item === e.key && !isHidden_(c); }).length;
  // The cases and grants it's on (|C1493), each a link on its page.
  return { event: Object.assign(eventOut_(e), { comments: comments, reactions: tally_(rows_(TAB.reactions), 'i:' + e.key, me),
    cases: typeof casesOn_ === 'function' ? casesOn_('ev:' + e.id) : [] }), me: meOut_(me) };
}
// An admin adds an entry, or changes one (with its id). A City meeting has one entry a day.
function saveEvent_(req) {
  var a = adminOf_(req, 'change the calendar');
  var kind = String(req.kind || ''), date = day_(req.date), time = String(req.time || '').trim();
  if (BODIES.indexOf(kind) === -1 && kind !== EVENT) throw new Error('Pick what it is.');
  if (!date) throw new Error('Pick its date.');
  if (time && !time_(time)) throw new Error('That time isn\'t one.');
  var title = clean_(req.title, 100), place = clean_(req.place, 120), link = clean_(req.link, 300), note = clean_(req.note, LIMITS.noteMax);
  if (kind === EVENT && !title) throw new Error('Give it a title.');
  if (link && !/^https?:\/\/\S+$/.test(link)) throw new Error('A link starts http:// or https://.');
  if (kind !== EVENT) { title = ''; place = ''; link = ''; }
  return withLock_(function () {
    var all = events_(), id = String(req.id || ''), had = id ? all.filter(function (e) { return e.id === id; })[0] : null;
    if (id && !had) throw new Error('That entry isn\'t on the calendar now.');
    if (kind !== EVENT && all.some(function (e) { return e.kind === kind && e.date === date && e.id !== id; }))
      throw new Error('The ' + kind + ' already has an entry that day. Change that one.');
    // The date and time are kept as text (a leading '), so the Sheet doesn't turn them into its own dates and times.
    var row = { 'Event ID': had ? had.id : 'E' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), Kind: kind, Date: "'" + date, Time: time ? "'" + time_(time) : '', Title: title,
      Place: place, Link: link, Note: note, By: a['Account ID'], Created: had ? '' : new Date(), Updated: new Date() };
    if (had) {
      ['Kind', 'Date', 'Time', 'Title', 'Place', 'Link', 'Note', 'Updated'].forEach(function (h) { set_(TAB.events, had._row, h, row[h]); });
    } else append_(TAB.events, row);
    return { id: row['Event ID'], meetings: meetings_().meetings };
  });
}
// An admin removes an entry. Comments on an event stay in the Sheet, out of sight.
function removeEvent_(req) {
  adminOf_(req, 'change the calendar');
  return withLock_(function () {
    var e = events_().filter(function (x) { return x.id === String(req.id || ''); })[0];
    if (!e) throw new Error('That entry isn\'t on the calendar now.');
    tab_(community_(), TAB.events).deleteRow(e._row);
    return { removed: true, meetings: meetings_().meetings };
  });
}

/* ── Who's signed in ── */

function accountOf_(token, need) {
  var t = String(token || '');
  if (!t) { if (need) { var e = new Error('Sign in first.'); e.code = 'signed-out'; throw e; } return null; }
  var h = hash_(t), s = rows_(TAB.sessions).filter(function (x) { return x['Token hash'] === h; })[0];
  var a = s && rows_(TAB.accounts).filter(function (x) { return x['Account ID'] === s['Account ID']; })[0];
  if (!a || a.State === 'Blocked' || Date.now() - ms_(s['Last used']) > LIMITS.sessionDays * 864e5) {
    if (need) { var e2 = new Error('Sign in again.'); e2.code = 'signed-out'; throw e2; }
    return null;
  }
  if (Date.now() - ms_(s['Last used']) > 36e5) set_(TAB.sessions, s._row, 'Last used', new Date());
  return a;
}
function meOut_(a) { return a ? { id: a['Account ID'], name: a.Name, admin: isAdmin_(a), archivist: hasRole_(a, 'archivist'), caseworker: hasRole_(a, 'caseworker'), curator: hasRole_(a, 'grant curator') } : null; }
// A person's roles (|S10-P4, |Q1156 (a)): the Accounts tab's Role cell holds one or several, with commas, as
// "Archivist, Caseworker", in any order and any case. Blank, or Member: a member.
function rolesOf_(a) { return a ? String(a.Role || '').split(',').map(function (r) { return r.trim().toLowerCase(); }).filter(Boolean) : []; }
function hasRole_(a, role) { return rolesOf_(a).indexOf(role) !== -1; }
function isAdmin_(a) { return hasRole_(a, 'admin'); }
// An archivist or an admin: records results, and comments with no hourly limit (Dec 12, 2026).
function recorder_(a) { return isAdmin_(a) || hasRole_(a, 'archivist'); }
// A Caseworker or an admin (|S10-P4, |Q1152): makes and closes cases, tags things to them, posts their updates and emails them.
function caseworker_(a) { return isAdmin_(a) || hasRole_(a, 'caseworker'); }
// A Grant curator or an admin (|Q1158): the same, for grants.
function grantCurator_(a) { return isAdmin_(a) || hasRole_(a, 'grant curator'); }
function emailOf_(v) {
  var e = String(v || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 120) throw new Error('That doesn\'t look like an email address.');
  return e;
}

// A 6-digit code by email, good for 15 minutes. It says the same whether or not the email has an account.
function askCode_(req) {
  var email = emailOf_(req.email);
  return withLock_(function () {
    var mine = rows_(TAB.codes).filter(function (c) { return c.Email === email; });
    var recent = mine.filter(function (c) { return Date.now() - ms_(c.Asked) < 15 * 6e4; });
    if (recent.length >= LIMITS.codesPerQuarterHour) throw new Error('That\'s ' + LIMITS.codesPerQuarterHour + ' codes in 15 minutes. Use the newest one, or wait a little.');
    var code = String(Math.floor(100000 + Math.random() * 900000));
    append_(TAB.codes, { Email: email, 'Code hash': hash_(email + '|' + code), Expires: new Date(Date.now() + LIMITS.codeMinutes * 6e4), Tries: 0, Asked: new Date() });
    mail_(email, 'Your MCEW sign-in code: ' + code,
      'Your code to sign in to MCEW, Montgomery Civic & Enviro Watch: ' + code + '\n\nIt works for ' + LIMITS.codeMinutes + ' minutes. If you didn\'t ask for it, you can ignore this email.\n\n' + (local_().SITE_URL || ''));
    return { sent: true, minutes: LIMITS.codeMinutes };
  });
}
// The code, then (the first time) a name to show beside your comments.
function verify_(req) {
  var email = emailOf_(req.email), code = String(req.code || '').replace(/\D/g, '');
  return withLock_(function () {
    var c = rows_(TAB.codes).filter(function (x) { return x.Email === email && ms_(x.Expires) > Date.now(); }).pop();
    if (!c) throw new Error('That code has run out. Ask for a new one.');
    if (Number(c.Tries) >= LIMITS.codeTries) throw new Error('Too many tries. Ask for a new code.');
    if (c['Code hash'] !== hash_(email + '|' + code)) {
      set_(TAB.codes, c._row, 'Tries', Number(c.Tries) + 1);
      throw new Error('That isn\'t the code we sent.');
    }
    var a = rows_(TAB.accounts).filter(function (x) { return x.Email === email; })[0];
    if (a && a.State === 'Blocked') throw new Error('This account can\'t sign in.');
    if (!a) {
      var name = clean_(req.name, LIMITS.nameMax).replace(/\s+/g, ' ');
      if (!name) return { needName: true };
      if (name.length < 2) throw new Error('Your name needs at least 2 letters.');
      var admins = (local_().ADMIN_EMAILS || []).map(function (x) { return String(x).toLowerCase(); });
      a = { 'Account ID': 'P' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), Email: email, Name: name, Role: admins.indexOf(email) !== -1 ? 'Admin' : 'Member', State: 'Active', Created: new Date(), 'Last seen': new Date() };
      append_(TAB.accounts, a);
    } else {
      set_(TAB.accounts, a._row, 'Last seen', new Date());
    }
    set_(TAB.codes, c._row, 'Expires', new Date(0));   // a code works once
    var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    append_(TAB.sessions, { 'Token hash': hash_(token), 'Account ID': a['Account ID'], Created: new Date(), 'Last used': new Date() });
    return { token: token, me: meOut_(a), guides: guidesFor_(a) };
  });
}
// Codes go out from Help A Brother Out's address (LOCAL.SEND_FROM), the way the litter app sends its
// own: through Gmail's API as the owner, from one of the owner's "Send mail as" addresses, which needs
// only Gmail's send permission. With no SEND_FROM, from the owner's own address.
// With html (a case's update, |Q1167 (a)), the email carries both: the formatted one, and the plain words for mail that shows text only.
function mail_(to, subject, body, html) {
  var from = String(local_().SEND_FROM || '').trim();
  var word = function (t) { return '=?UTF-8?B?' + Utilities.base64Encode(t, Utilities.Charset.UTF_8) + '?='; };
  var b64 = function (t) { return Utilities.base64Encode(t, Utilities.Charset.UTF_8).replace(/(.{76})/g, '$1\r\n'); };
  var head = (from ? ['From: ' + word('Help A Brother Out Foundation') + ' <' + from + '>'] : []).concat(['To: ' + to, 'Subject: ' + word(subject), 'MIME-Version: 1.0']);
  var cut = 'mcew-' + Utilities.getUuid().replace(/-/g, '');
  var mime = (html ? head.concat(['Content-Type: multipart/alternative; boundary="' + cut + '"', '',
    '--' + cut, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(body),
    '--' + cut, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(html), '--' + cut + '--', ''])
    : head.concat(['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(body), ''])).join('\r\n');
  Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(mime) }, 'me');
}
function me_(req) { var a = accountOf_(req.token, false); return { me: meOut_(a), guides: a ? guidesFor_(a) : [] }; }
// The guides someone may read, from the Guides tab (|S9-U31): each with whether this person has seen it and how, and its
// steps in Step order with who each is for, so an admin viewing as a member sees only a member's steps.
// The tab is made with GUIDE_SEED the first time (tab_).
function guidesFor_(a) {
  if (!a) return [];
  guideAdds_();
  var sees = { member: true, archivist: recorder_(a), admin: isAdmin_(a), caseworker: caseworker_(a), 'grant curator': grantCurator_(a) }, by = {}, order = [];
  rows_(TAB.guides).forEach(function (r) {
    var name = String(r.Guide).trim(), who = String(r.Who || 'Member').trim().toLowerCase(), text = String(r.Text || '').trim();
    if (!name || !sees[who] || !(String(r.Heading || '').trim() || text)) return;
    if (!by[name]) { by[name] = []; order.push(name); }
    by[name].push({ who: who, step: Number(r.Step) || 0, row: r._row, heading: String(r.Heading || '').trim(), text: text,
      target: String(r.Target || '').trim(), action: String(r.Action || '').trim() });
  });
  var seen = {};
  rows_(TAB.guideViews).forEach(function (r) {
    if (r['Account ID'] !== a['Account ID']) return;
    var g = String(r.Guide), o = String(r.Outcome);
    if (!seen[g] || o === 'Finished') seen[g] = o;   // Finished stands
  });
  return order.map(function (name) {
    var steps = by[name].sort(function (x, y) { return x.step - y.step || x.row - y.row; });
    return { name: name, seen: !!seen[name], outcome: seen[name] || '',
      steps: steps.map(function (s) { return { who: s.who, heading: s.heading, text: s.text, target: s.target, action: s.action }; }) };
  });
}
// A guide seen (|M1794): finished, or skipped (✕ or Skip), kept apart. One row per person and guide, changed in place.
function guideSeen_(req) {
  return withLock_(function () {
    var a = accountOf_(req.token, true);
    var name = String(req.guide || '').trim(), outcome = req.outcome === 'Finished' ? 'Finished' : 'Skipped';
    if (!guidesFor_(a).some(function (g) { return g.name === name; })) throw new Error('There\'s no guide by that name for you.');
    var had = rows_(TAB.guideViews).filter(function (r) { return r['Account ID'] === a['Account ID'] && String(r.Guide) === name; });
    // Finished stands: a guide finished, then replayed and closed early, stays Finished.
    if (had.length) { if (!had.some(function (r) { return r.Outcome === 'Finished'; })) { set_(TAB.guideViews, had[0]._row, 'Outcome', outcome); set_(TAB.guideViews, had[0]._row, 'At', new Date()); } }
    else append_(TAB.guideViews, { 'Account ID': a['Account ID'], Guide: name, Version: '', Outcome: outcome, At: new Date() });
    return { guides: guidesFor_(a) };
  });
}
function signOut_(req) {
  var h = hash_(String(req.token || ''));
  withLock_(function () {
    rows_(TAB.sessions).filter(function (s) { return s['Token hash'] === h; }).forEach(function (s) { set_(TAB.sessions, s._row, 'Last used', new Date(0)); });
  });
  return { me: null };
}

/* ── The calendar and a meeting ── */

// Every meeting of the three bodies: its day, its body, how many items and comments; and the calendar's
// entries (|S9-P16): a City meeting's time and note, a meeting whose agenda isn't in yet, and other events.
// The home page's one request (|S10-P4, your note of Dec 23): the meetings, and the cases and grants we're following, together,
// so the page draws them at once.
function calendar_(req) {
  var out = meetings_();
  if (typeof cases_ === 'function') out.cases = cases_(req || {});
  return out;
}
function meetings_() {
  var items = docket_(), comments = rows_(TAB.comments), byItem = {};
  comments.forEach(function (c) { if (!isHidden_(c)) byItem[c.Item] = (byItem[c.Item] || 0) + 1; });
  var m = {};
  items.forEach(function (it) {
    var k = it.date + '|' + it.body;
    m[k] = m[k] || { date: it.date, body: it.body, items: 0, comments: 0 };
    m[k].items++;
    m[k].comments += byItem[it.key] || 0;
  });
  events_().forEach(function (e) {
    if (e.kind === EVENT) {
      m[e.key] = { date: e.date, body: EVENT, items: 0, comments: byItem[e.key] || 0, id: e.id, title: e.title, time: e.time, place: e.place };
      return;
    }
    var k = e.date + '|' + e.kind;
    m[k] = m[k] || { date: e.date, body: e.kind, items: 0, comments: 0, pending: true };
    m[k].id = e.id; m[k].time = e.time; m[k].note = e.note;
  });
  var order = function (b) { var i = BODIES.indexOf(b); return i === -1 ? BODIES.length : i; };
  // By day; on a day, the bodies in their order, then other events by time (no time last), then title.
  var sortKey = function (x) { return [x.date, order(x.body), x.time || '99:99', x.title || ''].join('|'); };
  return { meetings: Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) {
    var ka = sortKey(a), kb = sortKey(b);
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  }), bodies: BODIES };
}
// One meeting's agenda, item by item, each with its comment count and reactions.
function meeting_(req) {
  var date = day_(req.date), body = String(req.body || '');
  var items = docket_().filter(function (it) { return it.date === date && it.body === body; });
  var entry = events_().filter(function (e) { return e.kind === body && e.date === date; })[0];
  if (!items.length && !entry) throw new Error('There\'s no ' + body + ' meeting on ' + date + ' on the docket.');
  var me = accountOf_(req.token, false), comments = rows_(TAB.comments), reactions = rows_(TAB.reactions), admin = isAdmin_(me);
  var pins = {};
  rows_(TAB.places).forEach(function (p) { if (p.State === 'Approved' || (admin && p.State === 'Draft')) pins[p.Item] = p.State; });
  items.sort(function (a, b) { return (parseFloat(a.item) || 999) - (parseFloat(b.item) || 999); });
  // Signed in, each item says how many documents it has, its watershed's included (|S9-P25); signed out, nothing.
  var docCount = me ? docCounter_() : null, results = results_(), live = me ? live_(me) : null, onCases = typeof casesForItems_ === 'function' ? casesForItems_() : null;
  // The meeting's own, for members (|S9-P30): its setup, its session times, its notes about the whole meeting, and its opening.
  var own = null;
  if (me) {
    var setup = setupFor_(body), mk = date + '|' + body;
    var ownOut = function (key, title) { var r = results[key], o = { key: key, title: title, own: true, live: live[key] || [] }; if (r) { o.outcome = r.result; o.vote = r.vote; o.recorded = r; } return o; };
    own = { setup: setup, times: timesFor_(date, body), meeting: ownOut(mk + '|meeting', 'The meeting'),
      opening: setup.opening.map(function (o) { return Object.assign(ownOut(mk + '|opening|' + o.label, o.label), { kept: o.kept }); }) };
  }
  return { date: date, body: body, me: meOut_(me), entry: entry ? eventOut_(entry) : null, pending: !items.length, own: own, items: items.map(function (it) {
    var out = Object.assign({}, it, { comments: comments.filter(function (c) { return c.Item === it.key && !isHidden_(c); }).length,
      reactions: tally_(reactions, 'i:' + it.key, me), pin: pins[it.key] || '' });
    if (docCount) out.docs = docCount(it.key);
    var r = results[it.key];
    if (r) { out.outcome = r.result; out.vote = r.vote; out.recorded = r; }
    if (live) out.live = live[it.key] || [];   // members only: signed out, the item says nothing of it
    if (onCases) out.cases = onCases[it.key] || [];   // the cases and grants it's on (|Q1169 (a))
    return out;
  }) };
}

/* ── Results, recorded at the meeting (Dec 12, 2026) ── */

// The vote as the item shows it: "unanimous", or "4 for, 4 against, 1 abstaining" (abstaining only when there are some).
function voteText_(unanimous, f, ag, ab) {
  if (unanimous) return 'unanimous';
  var out = [];
  if (f !== '') out.push(f + ' for');
  if (ag !== '') out.push(ag + ' against');
  if (ab !== '' && ab > 0) out.push(ab + ' abstaining');
  return out.join(', ');
}
function count_(v) { return v === '' || v == null ? '' : Number(v); }
function isTrue_(v) { return v === true || v === 'TRUE'; }
// Each item's recorded result, by key, with who recorded it and when.
function results_() {
  var out = {}, names = null;
  rows_(TAB.results).forEach(function (r) {
    if (!r.Result) return;
    names = names || names_();
    var f = count_(r.For), ag = count_(r.Against), ab = count_(r.Abstaining), u = isTrue_(r.Unanimous);
    out[r.Item] = { result: String(r.Result), unanimous: u, for: f, against: ag, abstaining: ab, vote: voteText_(u, f, ag, ab), by: names[r.By] || '', at: ms_(r.At) };
  });
  return out;
}
/* ── Reporting live (Dec 12, 2026): notes an archivist takes at the meeting ── */

// Each item's notes, oldest first, for a member; mine: an archivist's own to change (or any, for an admin).
function live_(me) {
  var out = {}, names = null, admin = isAdmin_(me);
  rows_(TAB.live).forEach(function (r) {
    if (isTrue_(r.Removed) || !r.Text) return;
    names = names || names_();
    (out[r.Item] = out[r.Item] || []).push({ id: String(r['Note ID']), text: String(r.Text), at: ms_(r.Created), edited: ms_(r.Updated) > ms_(r.Created) + 1000,
      by: names[r['Account ID']] || '', mine: admin || (recorder_(me) && r['Account ID'] === me['Account ID']) });
  });
  Object.keys(out).forEach(function (k) { out[k].sort(function (a, b) { return a.at - b.at; }); });
  return out;
}
function liveText_(v) {
  var text = clean_(v, LIMITS.textMax + 1);
  if (!text) throw new Error('Write something first.');
  if (text.length > LIMITS.textMax) throw new Error('A note is ' + LIMITS.textMax.toLocaleString() + ' characters at most.');
  return text;
}
// A note's own time (your answer on |Q1060, Dec 12): when it happened at the meeting, given by its writer; never ahead of now.
function liveAt_(v) {
  if (v === '' || v == null) return null;
  var t = Number(v);
  if (!(t > Date.UTC(2020, 0, 1)) || t > Date.now() + 10 * 6e4) throw new Error('That time isn\'t one a note can have: it can\'t be ahead of now.');
  return new Date(t);
}
function liveNote_(id) { return rows_(TAB.live).filter(function (r) { return String(r['Note ID']) === id && !isTrue_(r.Removed); })[0] || null; }
// An archivist or an admin adds a note to an item, with no hourly limit.
function addLive_(req) {
  var a = accountOf_(req.token, true);
  if (!recorder_(a)) throw new Error('Only an archivist or an admin can report live.');
  var it = itemByKey_(String(req.item || '')), text = liveText_(req.text), at = liveAt_(req.at) || new Date();
  return withLock_(function () {
    append_(TAB.live, { 'Note ID': 'L' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), Item: it.key, 'Account ID': a['Account ID'], Text: text, Created: at, Updated: at, Removed: false });
    return { item: it.key, live: live_(a)[it.key] || [] };
  });
}
// Its writer, or an admin, changes a note or removes it (marked Removed: nothing is deleted).
function liveMine_(req) {
  var a = accountOf_(req.token, true), n = liveNote_(String(req.id || ''));
  if (!n) throw new Error('That note isn\'t there now.');
  if (!isAdmin_(a) && !(recorder_(a) && n['Account ID'] === a['Account ID'])) throw new Error('Only its writer or an admin can change a note.');
  return { a: a, n: n };
}
function editLive_(req) {
  var text = liveText_(req.text), at = liveAt_(req.at);
  return withLock_(function () {
    var m = liveMine_(req);
    if (at && Math.abs(at.getTime() - ms_(m.n.Created)) >= 6e4) set_(TAB.live, m.n._row, 'Created', at);
    set_(TAB.live, m.n._row, 'Text', text);
    set_(TAB.live, m.n._row, 'Updated', new Date());
    return { item: m.n.Item, live: live_(m.a)[m.n.Item] || [] };
  });
}
function removeLive_(req) {
  return withLock_(function () {
    var m = liveMine_(req);
    set_(TAB.live, m.n._row, 'Removed', true);
    return { item: m.n.Item, live: live_(m.a)[m.n.Item] || [] };
  });
}

// An archivist or an admin records an item's result, changes it, or clears it (clear: true).
function result_(req) {
  var a = accountOf_(req.token, true);
  if (!recorder_(a)) throw new Error('Only an archivist or an admin can record a result.');
  var it = itemByKey_(String(req.item || ''));
  if (/^ev\|/.test(it.key)) throw new Error('A result is for an agenda item.');
  var clear = req.clear === true, result = String(req.result || ''), unanimous = !clear && req.unanimous === true;
  if (!clear && RESULTS.indexOf(result) === -1) throw new Error('Pick the result.');
  var num = function (v, what) {
    if (clear || unanimous || v === '' || v == null) return '';
    var n = Number(v);
    if (!(n >= 0 && n <= 50 && Math.floor(n) === n)) throw new Error('The ' + what + ' count is a whole number, 0 to 50.');
    return n;
  };
  var f = num(req.for, 'for'), ag = num(req.against, 'against'), ab = num(req.abstaining, 'abstaining');
  return withLock_(function () {
    var had = rows_(TAB.results).filter(function (r) { return r.Item === it.key; })[0];
    var row = { Item: it.key, Result: clear ? '' : result, Unanimous: unanimous, For: f, Against: ag, Abstaining: ab, By: a['Account ID'], At: new Date() };
    if (had) ['Result', 'Unanimous', 'For', 'Against', 'Abstaining', 'By', 'At'].forEach(function (h) { set_(TAB.results, had._row, h, row[h]); });
    else if (!clear) append_(TAB.results, row);
    var r = results_()[it.key] || null;
    // Cleared: the tracker's own outcome and vote, if it has them.
    return { item: it.key, outcome: r ? r.result : (it.outcome || ''), vote: r ? r.vote : (it.vote || ''), recorded: r };
  });
}
function isHidden_(c) { return c.Hidden === true || c.Hidden === 'TRUE'; }
function tally_(reactions, target, me) {
  var out = {};
  REACTIONS.forEach(function (r) { out[r] = { n: 0, mine: false }; });
  reactions.filter(function (x) { return x.Target === target; }).forEach(function (x) {
    if (!out[x.Reaction]) return;
    out[x.Reaction].n++;
    if (me && x['Account ID'] === me['Account ID']) out[x.Reaction].mine = true;
  });
  return out;
}

/* ── Comments ── */

// An item's comments, oldest first, each with its replies; a hidden one shows as hidden (its text to admins only).
// An item's comments, for members only (|S9-P25, your Dec 9 words): anyone can see how many there are, on the
// calendar and the agenda, but their words, names and reactions need a sign-in.
function thread_(req) {
  var me = accountOf_(req.token, false);
  if (!me) { var out = new Error('Sign in to read the comments.'); out.code = 'signed-out'; throw out; }
  var it = threadOf_(String(req.item || '')), admin = isAdmin_(me);
  var names = {}, runs = it.caseRow ? runners_(it.caseRow).ids : [];
  rows_(TAB.accounts).forEach(function (a) { names[a['Account ID']] = a.Name; });
  var reactions = rows_(TAB.reactions);
  var all = rows_(TAB.comments).filter(function (c) { return c.Item === it.key; }).sort(function (a, b) { return ms_(a.Created) - ms_(b.Created); });
  var view = function (c) {
    var hidden = isHidden_(c);
    return { id: c['Comment ID'], parent: c.Parent || '', name: names[c['Account ID']] || 'Someone', at: ms_(c.Created), mine: !!(me && c['Account ID'] === me['Account ID']),
      hidden: hidden, text: hidden && !admin ? '' : String(c.Text), reactions: tally_(reactions, 'c:' + c['Comment ID'], me), replies: [],
      runs: runs.indexOf(String(c['Account ID'])) !== -1 };   // "Runs this case" beside the name (|Q1177 (a))
  };
  var top = all.filter(function (c) { return !c.Parent; }).map(view), byId = {};
  top.forEach(function (c) { byId[c.id] = c; });
  all.filter(function (c) { return c.Parent; }).forEach(function (c) { if (byId[c.Parent]) byId[c.Parent].replies.push(view(c)); });
  var item = it.caseRow ? { key: it.key, id: it.id, kind: it.kind, title: it.title } : /^ev\|/.test(it.key) ? eventOut_(it) : it;
  return { item: item, me: meOut_(me), comments: top, itemReactions: tally_(reactions, 'i:' + it.key, me) };
}
function comment_(req) {
  var a = accountOf_(req.token, true), it = threadOf_(String(req.item || ''));
  var text = clean_(req.text, LIMITS.textMax + 1), made = null;
  if (text.length < 1) throw new Error('Write something first.');
  if (text.length > LIMITS.textMax) throw new Error('A comment is ' + LIMITS.textMax.toLocaleString() + ' characters at most.');
  var out = withLock_(function () {
    var all = rows_(TAB.comments);
    var parent = String(req.parent || '');
    if (parent) {
      var p = all.filter(function (c) { return c['Comment ID'] === parent; })[0];
      if (!p || p.Item !== it.key) throw new Error('That comment isn\'t on this item.');
      if (p.Parent) parent = p.Parent;   // replies stay one level deep
    }
    if (!recorder_(a) && all.filter(function (c) { return c['Account ID'] === a['Account ID'] && Date.now() - ms_(c.Created) < 36e5; }).length >= LIMITS.commentsAnHour)
      throw new Error('That\'s ' + LIMITS.commentsAnHour + ' comments this hour. Try again a little later.');
    made = { id: 'C' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), parent: parent };
    append_(TAB.comments, { 'Comment ID': made.id, Item: it.key, Parent: parent, 'Account ID': a['Account ID'], Text: text, Created: new Date(), Hidden: false });
    return thread_({ item: it.key, token: req.token });
  });
  // On a case or a grant, those who run it hear of it by email (|Q1176 (a)); a failed email never loses the comment.
  if (it.caseRow) { try { tellRunners_(it.caseRow, made, a, text); } catch (err) { console.log('comment email: ' + err); } }
  return out;
}
// A reaction on an item (i:key) or a comment (c:id); pressing it again takes it back.
function react_(req) {
  var a = accountOf_(req.token, true), target = String(req.target || ''), r = String(req.reaction || '');
  if (REACTIONS.indexOf(r) === -1) throw new Error('React with one of ' + REACTIONS.join(' ') + '.');
  var item;
  if (/^i:/.test(target)) item = threadOf_(target.slice(2)).key;
  else if (/^c:/.test(target)) {
    var c = rows_(TAB.comments).filter(function (x) { return x['Comment ID'] === target.slice(2); })[0];
    if (!c) throw new Error('That comment isn\'t here now.');
    item = c.Item;
  } else throw new Error('React to what?');
  return withLock_(function () {
    var had = rows_(TAB.reactions).filter(function (x) { return x.Target === target && x['Account ID'] === a['Account ID'] && x.Reaction === r; })[0];
    if (had) tab_(community_(), TAB.reactions).deleteRow(had._row);
    else append_(TAB.reactions, { Target: target, 'Account ID': a['Account ID'], Reaction: r, At: new Date() });
    return thread_({ item: item, token: req.token });
  });
}
// A report on a comment: kept in Reports, and emailed to every admin (|Q1044 (a)). Once per person per
// comment, and a few an hour, so the admins' inbox can't be flooded.
function report_(req) {
  var a = accountOf_(req.token, true), id = String(req.commentId || '');
  var c = rows_(TAB.comments).filter(function (x) { return x['Comment ID'] === id; })[0];
  if (!c) throw new Error('That comment isn\'t here now.');
  if (c['Account ID'] === a['Account ID']) throw new Error('That\'s your own comment.');
  var why = clean_(req.why, 300), count = 0;
  var fresh = withLock_(function () {
    var all = rows_(TAB.reports);
    if (all.some(function (r) { return r['Comment ID'] === id && r['Account ID'] === a['Account ID']; })) return false;
    if (all.filter(function (r) { return r['Account ID'] === a['Account ID'] && Date.now() - ms_(r.At) < 36e5; }).length >= LIMITS.reportsAnHour)
      throw new Error('That\'s ' + LIMITS.reportsAnHour + ' reports this hour. An admin will see them; try again a little later.');
    append_(TAB.reports, { 'Comment ID': id, 'Account ID': a['Account ID'], At: new Date(), Why: why });
    count = all.filter(function (r) { return r['Comment ID'] === id; }).length + 1;
    return true;
  });
  if (!fresh) return { reported: true, already: true };
  var told = 0;
  try { told = tellAdmins_(a, c, why, count); } catch (err) { console.log('report email: ' + err); }
  return { reported: true, told: told };
}
// The admins: the emails in the settings, and any account made an admin in the Sheet.
function adminEmails_() {
  var out = (local_().ADMIN_EMAILS || []).map(function (x) { return String(x).trim().toLowerCase(); }).filter(Boolean);
  rows_(TAB.accounts).forEach(function (x) { var e = String(x.Email).toLowerCase(); if (isAdmin_(x) && x.State !== 'Blocked' && out.indexOf(e) === -1) out.push(e); });
  return out;
}
// Where a comment is on the page: its meeting, its item opened, and the comment shown.
function commentLink_(c) {
  if (/^cs\|/.test(String(c.Item))) return caseLink_(via_, 'c/' + String(c.Item).slice(3) + '/' + c['Comment ID']);
  if (/^ev\|/.test(String(c.Item))) return (local_().SITE_URL || '') + '#/e/' + String(c.Item).slice(3) + '/' + c['Comment ID'];
  var p = String(c.Item).split('|'), slug = SLUGS[p[1]] || '';
  return (local_().SITE_URL || '') + '#/m/' + p[0] + '/' + slug + '/' + encodeURIComponent(p.slice(2).join('|')) + '/' + c['Comment ID'];
}
function tellAdmins_(by, c, why, count) {
  var names = {};
  rows_(TAB.accounts).forEach(function (x) { names[x['Account ID']] = x.Name; });
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var when = function (d) { return months[Number(d.slice(5, 7)) - 1] + ' ' + Number(d.slice(8, 10)); };
  var on;
  if (/^cs\|/.test(String(c.Item))) {
    var k = rows_(TAB.cases).filter(function (x) { return 'cs|' + x['Case ID'] === String(c.Item); })[0];
    on = k ? 'the ' + nounOf_(kindOf_(k)) + ' "' + k.Title + '"' : 'a case';
  } else if (/^ev\|/.test(String(c.Item))) {
    var ev = events_().filter(function (x) { return x.key === c.Item; })[0] || { title: 'an event', date: '' };
    on = 'the event "' + ev.title + '"' + (ev.date ? ', ' + when(ev.date) : '');
  } else {
    var p = String(c.Item).split('|'), it = docket_().filter(function (x) { return x.key === c.Item; })[0] || {};
    on = p[1] + ', ' + when(p[0]) + ', item ' + (it.item || p.slice(2).join('|')) +
      (it.caseId ? ' (' + it.caseId + ')' : '') + (it.subject ? ': ' + String(it.subject).slice(0, 160) : '');
  }
  var body = (names[by['Account ID']] || 'Someone') + ' reported a comment on MCEW.\n\n' +
    'The comment, by ' + (names[c['Account ID']] || 'someone') + ':\n"' + String(c.Text).slice(0, 1000) + '"\n\n' +
    'On: ' + on + '\n' +
    'Why: ' + (why || 'No reason given.') + '\n' +
    (count > 1 ? 'Reports on this comment so far: ' + count + '.\n' : '') +
    '\nOpen it, and Hide it there if it should go: ' + commentLink_(c) + '\n';
  var to = adminEmails_();
  to.forEach(function (e) { mail_(e, 'MCEW: a comment was reported', body); });
  return to.length;
}
// An admin invites people: each address gets an email from the Help A Brother Out address with the
// site's link and the admin's note. Signing in stays open to anyone, as before.
function invite_(req) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can invite people.');
  var list = String(req.emails || '').split(/[\s,;]+/).filter(Boolean), bad = [], emails = [];
  list.forEach(function (x) {
    try { var e = emailOf_(x); if (emails.indexOf(e) === -1) emails.push(e); } catch (err) { bad.push(x); }
  });
  if (bad.length) throw new Error('These don\'t look like email addresses: ' + bad.slice(0, 5).join(', ') + '.');
  if (!emails.length) throw new Error('Put in at least one email address.');
  if (emails.length > LIMITS.invitesPerSend) throw new Error('That\'s more than ' + LIMITS.invitesPerSend + ' at once. Send them in smaller groups.');
  var note = clean_(req.note, LIMITS.noteMax);
  var members = [];
  withLock_(function () {
    var today = rows_(TAB.invites).filter(function (x) { return x['Invited by'] === a['Account ID'] && Date.now() - ms_(x.At) < 864e5; }).length;
    if (today + emails.length > LIMITS.invitesADay) throw new Error('That would be more than ' + LIMITS.invitesADay + ' invitations today. ' + Math.max(0, LIMITS.invitesADay - today) + ' left.');
    var known = rows_(TAB.accounts).map(function (x) { return String(x.Email).toLowerCase(); });
    emails.forEach(function (e) {
      if (known.indexOf(e) !== -1) members.push(e);
      append_(TAB.invites, { Email: e, 'Invited by': a['Account ID'], At: new Date(), Note: note });
    });
  });
  var site = local_().SITE_URL || '';
  emails.forEach(function (e) {
    mail_(e, a.Name + ' invited you to MCEW',
      a.Name + ' invited you to MCEW, Montgomery Civic & Enviro Watch: the City\'s meetings, item by item, where neighbours talk about what\'s on each agenda.\n\n' +
      (note ? a.Name + ' wrote:\n"' + note + '"\n\n' : '') +
      'Open it: ' + site + '\n\n' +
      'To comment, press Sign in and use this email address (' + e + '). We\'ll email you a 6-digit code: no password.\n');
  });
  return { sent: emails.length, members: members };
}
// An admin hides a comment, or shows it again. Its text stays in the Sheet.
function hide_(req) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can hide a comment.');
  return withLock_(function () {
    var c = rows_(TAB.comments).filter(function (x) { return x['Comment ID'] === String(req.commentId || ''); })[0];
    if (!c) throw new Error('That comment isn\'t here now.');
    set_(TAB.comments, c._row, 'Hidden', req.hidden !== false);
    set_(TAB.comments, c._row, 'Hidden by', req.hidden !== false ? a['Account ID'] : '');
    return thread_({ item: c.Item, token: req.token });
  });
}

/* ── Where an item is (|S9-P17) ── */

function num_(v) { var n = Number(v); return v === '' || v == null || isNaN(n) ? null : n; }
function placeRow_(key) { return rows_(TAB.places).filter(function (p) { return p.Item === key; })[0] || null; }
// An item's place. Everyone gets the approved pin, or none. An admin also gets a pin not yet approved, and a
// suggestion found from the item's address the first time an admin opens it; a suggestion is never public.
function place_(req) {
  var it = itemByKey_(String(req.item || '')), me = accountOf_(req.token, false), admin = isAdmin_(me);
  if (/^ev\|/.test(it.key)) throw new Error('An event\'s place is in its own words.');
  var p = placeRow_(it.key);
  if (admin && (!p || num_(p['Suggested lat']) === null) && !(p && p['Suggested from'])) p = suggest_(it, p);
  var out = { item: it.key, pin: null, state: p ? String(p.State || '') : '' };
  if (p && num_(p.Lat) !== null && (p.State === 'Approved' || admin)) out.pin = { lat: num_(p.Lat), lng: num_(p.Lng) };
  if (!admin && out.state !== 'Approved') out.state = '';
  if (admin) out.suggestion = p && num_(p['Suggested lat']) !== null ? { lat: num_(p['Suggested lat']), lng: num_(p['Suggested lng']), from: String(p['Suggested from'] || '') } : null;
  return out;
}
// A spot from the item's address, by Google's geocoder in Apps Script, inside the city. Kept, so it's looked
// for once; an address like "Citywide / See Subject" isn't looked for at all. A failure only means no suggestion.
function suggest_(it, p) {
  var addr = String(it.address || '').trim(), found = null, from = 'none';
  if (addr && !/citywide|see subject/i.test(addr)) {
    try {
      var g = Maps.newGeocoder().setBounds(CITY_BOUNDS.s, CITY_BOUNDS.w, CITY_BOUNDS.n, CITY_BOUNDS.e).geocode(addr + ', Montgomery, AL');
      var r = g && g.status === 'OK' && g.results && g.results[0];
      var loc = r && r.geometry && r.geometry.location;
      if (loc && loc.lat >= CITY_BOUNDS.s && loc.lat <= CITY_BOUNDS.n && loc.lng >= CITY_BOUNDS.w && loc.lng <= CITY_BOUNDS.e) { found = loc; from = addr; }
    } catch (err) { console.log('geocode: ' + err); return p; }
  }
  return withLock_(function () {
    var row = placeRow_(it.key);
    var vals = { 'Suggested lat': found ? found.lat : '', 'Suggested lng': found ? found.lng : '', 'Suggested from': from };
    if (row) Object.keys(vals).forEach(function (h) { set_(TAB.places, row._row, h, vals[h]); });
    else append_(TAB.places, Object.assign({ Item: it.key, Lat: '', Lng: '', State: '', By: '', At: '' }, vals));
    return placeRow_(it.key);
  });
}
// Every agenda item with an approved pin, newest first (|S9-P22): where it is, and enough to list it and open it.
// Public, as approved pins are; the explorer finds which watershed each is in.
function pins_() {
  var byKey = {}, out = [];
  docket_().forEach(function (it) { byKey[it.key] = it; });
  rows_(TAB.places).forEach(function (p) {
    var it = byKey[p.Item], lat = num_(p.Lat), lng = num_(p.Lng);
    if (!it || p.State !== 'Approved' || lat === null || lng === null) return;
    out.push({ key: it.key, date: it.date, body: it.body, item: it.item, caseId: it.caseId, subject: String(it.subject || '').slice(0, 300),
      address: it.address, lat: lat, lng: lng });
  });
  out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (parseFloat(a.item) || 999) - (parseFloat(b.item) || 999); });
  return { pins: out };
}
// An admin places an item's pin: Save keeps it for admins only; Approve makes it public (|S9-P17).
function savePlace_(req) {
  var a = adminOf_(req, 'place a pin'), it = itemByKey_(String(req.item || ''));
  if (/^ev\|/.test(it.key)) throw new Error('An event\'s place is in its own words.');
  var lat = num_(req.lat), lng = num_(req.lng);
  if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new Error('Put the pin on the map first.');
  lat = Math.round(lat * 1e6) / 1e6; lng = Math.round(lng * 1e6) / 1e6;
  withLock_(function () {
    var row = placeRow_(it.key), state = req.approve === true ? 'Approved' : 'Draft';
    var vals = { Lat: lat, Lng: lng, State: state, By: a['Account ID'], At: new Date() };
    if (row) Object.keys(vals).forEach(function (h) { set_(TAB.places, row._row, h, vals[h]); });
    else append_(TAB.places, Object.assign({ Item: it.key, 'Suggested lat': '', 'Suggested lng': '', 'Suggested from': '' }, vals));
  });
  return place_(req);
}

/* ── Documents (|S9-P25): for members only; a member shares, an admin approves and says where each shows ── */

// The watershed a place is in, from USGS's outlines (Sheds.js), or ''.
function shedOf_(lat, lng) {
  var inside = function (ring) {
    var c = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j];
      if ((a[1] > lat) !== (b[1] > lat) && lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  };
  for (var code in SHEDS) {
    var ps = SHEDS[code].p;
    for (var k = 0; k < ps.length; k++) {
      if (!inside(ps[k][0])) continue;
      var hole = false;
      for (var h = 1; h < ps[k].length; h++) if (inside(ps[k][h])) hole = true;
      if (!hole) return code;
    }
  }
  return '';
}
// Each agenda item's watershed, from its approved pin.
function itemSheds_() {
  var out = {};
  rows_(TAB.places).forEach(function (p) {
    var lat = num_(p.Lat), lng = num_(p.Lng);
    if (p.State === 'Approved' && lat !== null && lng !== null) out[p.Item] = shedOf_(lat, lng);
  });
  return out;
}
function placesOf_(v) { return String(v || '').split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean); }
// Where a document shows, checked: an agenda item on the docket, one of the 37 watersheds, or the Library.
function checkPlaces_(list) {
  var keys = {}, out = [];
  docket_().forEach(function (it) { keys[it.key] = true; });
  (Array.isArray(list) ? list : []).forEach(function (x) {
    var p = String(x || '').trim();
    if (!p || out.indexOf(p) !== -1) return;
    if (p === 'library' || (/^shed:\d{12}$/.test(p) && SHEDS[p.slice(5)]) || (/^item:/.test(p) && keys[p.slice(5)])) out.push(p);
    else throw new Error('One of its places isn\'t one the site knows: ' + p.slice(0, 60));
  });
  if (!out.length) throw new Error('Say where it shows: an agenda item, a watershed, or the Library.');
  if (out.length > LIMITS.placesMax) throw new Error('That\'s more than ' + LIMITS.placesMax + ' places.');
  return out;
}
function docFolder_(which) {
  var id = String(local_().DOCS_FOLDER_ID || '').trim();
  if (!id) throw new Error('Documents aren\'t set up yet.');
  var root = DriveApp.getFolderById(id), name = DOC_FOLDERS[which], it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}
function docRow_(id) { return rows_(TAB.documents).filter(function (d) { return d['Doc ID'] === id; })[0] || null; }
function docOut_(d, me, names, via) {
  var approved = d.State === 'Approved', admin = isAdmin_(me);
  return { id: d['Doc ID'], title: String(d.Title), note: String(d.Note || ''), places: placesOf_(d.Places), state: String(d.State),
    name: String(d['File name']), type: String(d.Type), size: Number(d.Size) || 0, by: names[d.By] || 'Someone', at: ms_(d.At),
    mine: d.By === me['Account ID'], via: via || '',
    url: approved || admin ? 'https://drive.google.com/file/d/' + d['File ID'] + '/view' : '',
    thumb: approved ? 'https://drive.google.com/thumbnail?id=' + d['File ID'] + '&sz=w200' : '' };   // its first page, drawn by Drive
}
function names_() { var n = {}; rows_(TAB.accounts).forEach(function (a) { n[a['Account ID']] = a.Name; }); return n; }
// How many approved documents each item has, its watershed's included: for meeting_, signed in.
function docCounter_() {
  var docs = rows_(TAB.documents).filter(function (d) { return d.State === 'Approved'; }), sheds = null;
  return function (key) {
    sheds = sheds || itemSheds_();
    var shed = sheds[key] ? 'shed:' + sheds[key] : '';
    return docs.filter(function (d) { var ps = placesOf_(d.Places); return ps.indexOf('item:' + key) !== -1 || (shed && ps.indexOf(shed) !== -1); }).length;
  };
}
// The agenda items, for choosing where a document shows: newest first.
function items_(req) {
  accountOf_(req.token, true);
  return { items: docket_().map(function (it) {
    return { key: it.key, date: it.date, body: it.body, item: it.item, caseId: it.caseId, subject: String(it.subject || '').slice(0, 120), address: String(it.address || '').slice(0, 120) };
  }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (parseFloat(a.item) || 999) - (parseFloat(b.item) || 999); }) };
}
// The documents for a place (item:…, shed:…, library), or all of them (all). Approved ones for any member; one
// waiting for approval only to its sharer and to admins. An item's list takes in its watershed's documents.
// For all, an admin also gets the files sitting in Waiting for approval that aren't on the site yet.
function docs_(req) {
  var me = accountOf_(req.token, true), admin = isAdmin_(me), place = String(req.place || 'all'), names = names_();
  var rows = rows_(TAB.documents).filter(function (d) { return d.State === 'Approved' || (d.State === 'Waiting' && (admin || d.By === me['Account ID'])); });
  var shed = '';
  if (/^item:/.test(place)) { var s = itemSheds_()[place.slice(5)]; shed = s ? 'shed:' + s : ''; }
  var out = [];
  rows.forEach(function (d) {
    var ps = placesOf_(d.Places);
    if (place === 'all' || ps.indexOf(place) !== -1) out.push(docOut_(d, me, names, ''));
    else if (shed && ps.indexOf(shed) !== -1) out.push(docOut_(d, me, names, SHEDS[shed.slice(5)].n));
  });
  out.sort(function (a, b) { return b.at - a.at; });
  // The cases and grants each is on (|C1495): the Library filters by them too.
  if (typeof casesByTarget_ === 'function') { var on = casesByTarget_(); out.forEach(function (x) { x.cases = on['doc:' + x.id] || []; }); }
  var res = { docs: out, place: place, shed: shed ? { code: shed.slice(5), name: SHEDS[shed.slice(5)].n } : null };
  if (admin && place === 'all') res.strays = strays_();
  return res;
}
// Files in Waiting for approval that aren't in the catalog: an admin put them there by hand (over 20 MB).
function strays_() {
  if (!String(local_().DOCS_FOLDER_ID || '').trim()) return [];
  var known = {}, out = [], files = docFolder_('waiting').getFiles();
  rows_(TAB.documents).forEach(function (d) { known[d['File ID']] = true; });
  while (files.hasNext()) {
    var f = files.next();
    if (!known[f.getId()]) out.push({ fileId: f.getId(), name: f.getName(), type: f.getMimeType(), size: f.getSize(), at: ms_(f.getDateCreated()) });
  }
  return out;
}
// A member shares a file: into Waiting for approval, and the admins are told. An admin's own is approved at once.
function uploadDoc_(req) {
  var me = accountOf_(req.token, true), admin = isAdmin_(me);
  var name = clean_(req.name, 200).replace(/[\\/]/g, '-'), title = clean_(req.title, LIMITS.titleMax) || name, note = clean_(req.note, LIMITS.noteMax);
  if (!name || !DOC_TYPES.test(name)) throw new Error('That kind of file can\'t be shared here: PDFs, Word, Excel, PowerPoint, text and pictures can.');
  var places = checkPlaces_(req.places);
  // From a case's page (Dec 27, 2026): its document goes on that case too, for whoever runs it. Like every member's, it waits for
  // an admin's approval, and shows on the case once approved.
  var onCase = req.caseId ? caseRow_(req.caseId) : null;
  if (onCase) runnerOf_(req, onCase);
  var data = String(req.data || '');
  if (!data) throw new Error('Choose a file first.');
  if (data.length > Math.ceil(LIMITS.docBytes / 3) * 4 + 8) throw new Error('That file is over 20 MB. For a larger file, email it, or a link to it, to helpabrotherout.319@gmail.com, and an admin will add it.');
  var bytes = Utilities.base64Decode(data);
  if (bytes.length > LIMITS.docBytes) throw new Error('That file is over 20 MB. For a larger file, email it, or a link to it, to helpabrotherout.319@gmail.com, and an admin will add it.');
  return withLock_(function () {
    var hour = rows_(TAB.documents).filter(function (d) { return d.By === me['Account ID'] && Date.now() - ms_(d.At) < 36e5; });
    if (!admin && hour.length >= LIMITS.docsAnHour) throw new Error('That\'s ' + LIMITS.docsAnHour + ' documents this hour. Try again later.');
    var file = docFolder_('waiting').createFile(Utilities.newBlob(bytes, String(req.type || 'application/octet-stream'), name));
    var row = { 'Doc ID': 'D' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), Title: title, Note: note, Places: places.join('\n'), State: 'Waiting',
      'File ID': file.getId(), 'File name': name, Type: file.getMimeType(), Size: bytes.length, By: me['Account ID'], At: new Date(), 'Approved by': '', 'Approved at': '' };
    append_(TAB.documents, row);
    if (onCase) append_(TAB.caseLinks, { 'Case ID': String(onCase['Case ID']), Target: 'doc:' + row['Doc ID'], Public: '', Removed: '', By: me['Account ID'], At: new Date() });
    if (admin) approveDoc_(docRow_(row['Doc ID']), me);
    else tellAdminsDoc_(me, row);
    return { doc: docOut_(docRow_(row['Doc ID']), me, names_(), ''), onCase: onCase ? String(onCase['Case ID']) : '' };
  });
}
// Approved: into Shared, and its link opens for whoever has it (your answer 2 (a), Dec 9): only members see the link.
function approveDoc_(d, me) {
  var file = DriveApp.getFileById(d['File ID']);
  file.moveTo(docFolder_('shared'));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  set_(TAB.documents, d._row, 'State', 'Approved');
  set_(TAB.documents, d._row, 'Approved by', me['Account ID']);
  set_(TAB.documents, d._row, 'Approved at', new Date());
}
// An admin changes a document's title, note or places, and can approve it.
function placeDoc_(req) {
  var me = adminOf_(req, 'change a document');
  return withLock_(function () {
    var d = docRow_(String(req.id || ''));
    if (!d || d.State === 'Removed') throw new Error('That document isn\'t on the site now.');
    if (req.places !== undefined) set_(TAB.documents, d._row, 'Places', checkPlaces_(req.places).join('\n'));
    if (req.title !== undefined) set_(TAB.documents, d._row, 'Title', clean_(req.title, LIMITS.titleMax) || String(d['File name']));
    if (req.note !== undefined) set_(TAB.documents, d._row, 'Note', clean_(req.note, LIMITS.noteMax));
    if (req.approve === true && d.State === 'Waiting') approveDoc_(docRow_(d['Doc ID']), me);
    return { doc: docOut_(docRow_(d['Doc ID']), me, names_(), '') };
  });
}
// Removed: into Removed, its link closed. Nothing is deleted. An admin, or its sharer while it waits.
function removeDoc_(req) {
  var me = accountOf_(req.token, true);
  return withLock_(function () {
    var d = docRow_(String(req.id || ''));
    if (!d || d.State === 'Removed') throw new Error('That document isn\'t on the site now.');
    if (!isAdmin_(me) && !(d.By === me['Account ID'] && d.State === 'Waiting')) throw new Error('Only an admin can remove a document.');
    var file = DriveApp.getFileById(d['File ID']);
    file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    file.moveTo(docFolder_('removed'));
    set_(TAB.documents, d._row, 'State', 'Removed');
    return { removed: true };
  });
}
// An admin adds a file put in Waiting for approval by hand (over 20 MB), approved as it's added.
function addFromDrive_(req) {
  var me = adminOf_(req, 'add a document');
  return withLock_(function () {
    var fileId = String(req.fileId || ''), stray = strays_().filter(function (f) { return f.fileId === fileId; })[0];
    if (!stray) throw new Error('That file isn\'t in Waiting for approval, or it\'s on the site already.');
    var places = checkPlaces_(req.places), file = DriveApp.getFileById(fileId);
    var row = { 'Doc ID': 'D' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), Title: clean_(req.title, LIMITS.titleMax) || stray.name, Note: clean_(req.note, LIMITS.noteMax),
      Places: places.join('\n'), State: 'Waiting', 'File ID': fileId, 'File name': stray.name, Type: file.getMimeType(), Size: file.getSize(), By: me['Account ID'], At: new Date(),
      'Approved by': '', 'Approved at': '' };
    append_(TAB.documents, row);
    approveDoc_(docRow_(row['Doc ID']), me);
    return { doc: docOut_(docRow_(row['Doc ID']), me, names_(), '') };
  });
}
// The admins hear of a document waiting for approval, with a link to the Library, where it's approved.
function tellAdminsDoc_(by, row) {
  var labels = { library: 'the Library' }, docket = {};
  docket_().forEach(function (it) { docket[it.key] = it; });
  var where = placesOf_(row.Places).map(function (p) {
    if (labels[p]) return labels[p];
    if (/^shed:/.test(p)) return 'the ' + SHEDS[p.slice(5)].n + ' watershed';
    var it = docket[p.slice(5)] || {};
    return (it.body || '') + ', ' + (it.date || '') + ', item ' + (it.item || '');
  }).join('; ');
  var body = by.Name + ' shared a document on MCEW. It waits for an admin to approve it before anyone else sees it.\n\n' +
    'Title: ' + row.Title + '\nFile: ' + row['File name'] + ' (' + Math.round(row.Size / 1024) + ' KB)\nWhere it would show: ' + where + '\n' +
    (row.Note ? 'Note: ' + row.Note + '\n' : '') + '\nApprove it, or remove it, in the Library: ' + (local_().SITE_URL || '') + '#/documents\n';
  adminEmails_().forEach(function (e) { mail_(e, 'MCEW: a document is waiting for approval', body); });
}

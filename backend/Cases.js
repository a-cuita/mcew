/* MCEW Public: cases we're following, and their updates by email (|S10-P4, round 1, Dec 23, 2026).
 *
 * A Caseworker (or an admin) makes a case, tags agenda items, events and documents to it, and posts its updates; an
 * agenda item whose Case / Docket ID is one of the case's docket numbers is on it by itself (|Q1150 (a)). Anyone, with
 * no MCEW account, subscribes to a case's updates by email (|Q1148), and is subscribed once they tap Confirm in the
 * email that comes first (|Q1154 (a)). An email goes out only when a Caseworker posts an update with Email the
 * subscribers ticked (|Q1151 (a)), one to each subscriber, from Help A Brother Out's address (|Q1153 (a)), each with a
 * one-tap Unsubscribe. Gmail caps a day's sending: when it stops partway, the update says how many it reached, and
 * Send the rest sends the others later.
 * Round 2 (|M1911, |Q1158, |Q1159): grants, the same machine with a different paint job. A row of the Cases tab is a Case
 * or a Grant; a Grant curator runs grants as a Caseworker runs cases. A grant has a deadline (a date, or Open), an amount or
 * award range, and its important dates, which the calendar shows when its Grants switch is on (|Q1163 (a)).
 * The tabs are in Code.js's TAB (cases, caseUpdates, caseLinks, subscribers). handle_ finds these requests in CASE_ACTIONS.
 */

var CASE_ACTIONS = {
  cases: cases_,
  case: case_,
  saveCase: saveCase_,
  closeCase: closeCase_,
  tagCase: tagCase_,
  untagCase: untagCase_,
  docPublic: docPublic_,
  subscribe: subscribe_,
  confirmSub: confirmSub_,
  unsubscribe: unsubscribe_,
  postUpdate: postUpdate_,
  sendRest: sendRest_,
  assignCase: assignCase_,
  editUpdate: editUpdate_,
  removeUpdate: removeUpdate_,
  shareForAll: shareForAll_
};
var CASE_KIND = 'Case', GRANT_KIND = 'Grant';
var CASE_LIMITS = { titleMax: 120, summaryMax: 1500, updateMax: 3000, dockets: 20, docketMax: 40, nameMax: 40, asksAnHour: 3, saveEvery: 25,
  amountMax: 80, dates: 20, whatMax: 80 };

/* ── Reading cases ── */

// A row's kind: Grant, or a Case (blank included).
function kindOf_(c) { return String(c && c.Kind || '').trim() === GRANT_KIND ? GRANT_KIND : CASE_KIND; }
function nounOf_(kind) { return kind === GRANT_KIND ? 'grant' : 'case'; }
// Who runs a kind: a Caseworker runs cases, a Grant curator grants (|Q1158); an admin, both.
function canManage_(a, kind) { return kind === GRANT_KIND ? grantCurator_(a) : caseworker_(a); }
function managerOf_(req, kind) {
  var a = accountOf_(req.token, true);
  if (!canManage_(a, kind)) throw new Error(kind === GRANT_KIND ? 'Only a Grant curator or an admin can do that.' : 'Only a Caseworker or an admin can do that.');
  return a;
}
// Who runs one case or grant (|C1505, |Q1166 (a)): an admin, or a Caseworker (a Grant curator, for a grant) the admin put on it,
// or who made it. The Cases tab's People holds their account ids.
function peopleOf_(c) { return String(c && c.People || '').split(/[\s,;]+/).filter(Boolean); }
function canRun_(a, c) { return isAdmin_(a) || (canManage_(a, kindOf_(c)) && peopleOf_(c).indexOf(String(a['Account ID'])) !== -1); }
function runnerOf_(req, c) {
  var kind = kindOf_(c), a = managerOf_(req, kind);
  if (!canRun_(a, c)) throw new Error(kind === GRANT_KIND ? 'Only the Grant curators on this grant, or an admin, can do that.' : 'Only the Caseworkers on this case, or an admin, can do that.');
  return a;
}
// The Cases tab's headings, written once if a tab made before round 2 lacks the grants' columns at its end.
// The same for the Case updates tab's Changed and Removed (|C1501).
var caseHeadDone_ = false;
function caseHead_() {
  if (caseHeadDone_) return;
  caseHeadDone_ = true;
  [TAB.cases, TAB.caseUpdates].forEach(function (t) {
    var sh = tab_(community_(), t), have = sh.getRange(1, 1, 1, t.head.length).getValues()[0];
    t.head.forEach(function (h, i) { if (!String(have[i] || '').trim()) sh.getRange(1, i + 1).setValue(h); });
  });
}
function caseRow_(id) {
  caseHead_();
  var c = rows_(TAB.cases).filter(function (r) { return String(r['Case ID']) === String(id || ''); })[0];
  if (!c) throw new Error('That case isn\'t on MCEW now.');
  return c;
}
// A grant's deadline (|Q1159): a date, Open (it takes applications any time), or none; and its important dates, a line each.
function deadlineOf_(v) { var s = String(v || '').trim().replace(/^'/, ''); return /^open$/i.test(s) ? 'Open' : day_(s); }
function datesOf_(v) {
  return String(v || '').split(/\n+/).map(function (l) {
    var m = /^\s*'?(\d{4}-\d{2}-\d{2})\s*\|?\s*(.*)$/.exec(l);
    return m ? { date: m[1], what: m[2].trim() } : null;
  }).filter(Boolean).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
}
// A docket number as the Agenda tab's Case / Docket ID is compared: no spaces at its ends, in capitals.
function docketKey_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }
function docketsOf_(v) { return String(v || '').split(/[\s,;]+/).map(docketKey_).filter(Boolean); }
// Every case's links, by case: { target: {row, public, removed} }.
function caseLinks_() {
  var out = {};
  rows_(TAB.caseLinks).forEach(function (r) {
    var id = String(r['Case ID']), t = String(r.Target || '').trim();
    if (!t) return;
    (out[id] = out[id] || {})[t] = { row: r._row, public: isTrue_(r.Public), removed: isTrue_(r.Removed) };
  });
  return out;
}
// What's on a case: its links not taken off, and the agenda items its docket numbers bring (auto), unless taken off.
function taggedOf_(c, links, items) {
  var mine = links[String(c['Case ID'])] || {}, out = {};
  Object.keys(mine).forEach(function (t) { if (!mine[t].removed) out[t] = { auto: false, public: mine[t].public }; });
  var dockets = docketsOf_(c.Dockets);
  if (dockets.length) items.forEach(function (it) {
    var t = 'item:' + it.key;
    // By its docket number: marked so, even when it was put on by hand too (|C1507), and one Take off takes it off.
    if (dockets.indexOf(docketKey_(it.caseId)) !== -1 && !(mine[t] && mine[t].removed)) { if (out[t]) out[t].auto = true; else out[t] = { auto: true, public: false }; }
  });
  return out;
}
// Which cases and grants each target is on, by hand (a link not taken off), for the pages that show it (|C1493, |C1495).
function casesByTarget_() {
  var rows = {}, out = {};
  rows_(TAB.cases).forEach(function (c) { rows[String(c['Case ID'])] = c; });
  rows_(TAB.caseLinks).forEach(function (r) {
    var c = rows[String(r['Case ID'])], t = String(r.Target || '').trim();
    if (!c || !t || isTrue_(r.Removed)) return;
    (out[t] = out[t] || []).push({ id: String(c['Case ID']), title: String(c.Title), kind: kindOf_(c), closed: String(c.State) === 'Closed' });
  });
  return out;
}
function casesOn_(target) { return casesByTarget_()[target] || []; }
// A case's updates, newest first, without the ones taken off the page.
function updatesOf_(id) {
  return rows_(TAB.caseUpdates).filter(function (u) { return String(u['Case ID']) === String(id) && !isTrue_(u.Removed); })
    .sort(function (a, b) { return ms_(b.At) - ms_(a.At) || b._row - a._row; });
}
// The home page's lists (Cases we're following, |S10-U3; Grants we're following, |M1911): each one still followed, its latest
// news first, and the grants' deadlines and important dates for the calendar. With a target (item:…, ev:…, doc:…), the chooser
// of someone who runs cases or grants also learns which ones it's on.
function cases_(req) {
  caseHead_();
  var me = accountOf_(req.token, false), links = caseLinks_(), items = docket_(), target = String(req.target || '');
  var ups = {};
  rows_(TAB.caseUpdates).forEach(function (u) {
    if (isTrue_(u.Removed)) return;
    var id = String(u['Case ID']), at = ms_(u.At);
    ups[id] = ups[id] || { n: 0, at: 0 };
    ups[id].n++; if (at > ups[id].at) ups[id].at = at;
  });
  var out = { cases: [], grants: [], grantDates: [] };
  rows_(TAB.cases).filter(function (c) { return String(c.State) !== 'Closed'; }).forEach(function (c) {
    var id = String(c['Case ID']), u = ups[id] || { n: 0, at: 0 }, kind = kindOf_(c);
    var o = { id: id, title: String(c.Title), updates: u.n, latest: u.at || ms_(c.Created) };
    if (target && me && canRun_(me, c)) { var tg = taggedOf_(c, links, items)[target]; o.on = !!tg; if (tg && tg.auto) o.auto = true; }
    if (kind === GRANT_KIND) {
      o.deadline = deadlineOf_(c.Deadline); o.amount = String(c.Amount || '');
      if (/^\d/.test(o.deadline)) out.grantDates.push({ id: id, title: o.title, date: o.deadline, what: 'Deadline' });
      datesOf_(c.Dates).forEach(function (d) { out.grantDates.push({ id: id, title: o.title, date: d.date, what: d.what }); });
      out.grants.push(o);
    } else out.cases.push(o);
  });
  out.cases.sort(function (a, b) { return b.latest - a.latest; });
  out.grants.sort(function (a, b) { return b.latest - a.latest; });
  out.grantDates.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  out.me = meOut_(me); out.can = caseworker_(me); out.canGrant = grantCurator_(me);
  return out;
}
// A case's own page: its few lines, its updates (newest first), and what's on it; for a Caseworker, its subscribers too.
// A document on it shows to members (|Q1160 (a)); signed out, only the ones switched to public on this page (|Q1155).
function case_(req) {
  var c = caseRow_(req.id), me = accountOf_(req.token, false), kind = kindOf_(c), can = !!me && canRun_(me, c), id = String(c['Case ID']);
  var items = docket_(), tagged = taggedOf_(c, caseLinks_(), items), results = results_();
  var byKey = {}; items.forEach(function (it) { byKey[it.key] = it; });
  var evs = {}; events_().forEach(function (e) { evs[e.id] = e; });
  var docs = {}, waiting = {}; rows_(TAB.documents).forEach(function (d) { if (d.State === 'Approved') docs[String(d['Doc ID'])] = d; else if (d.State === 'Waiting') waiting[String(d['Doc ID'])] = d; });
  var docsWaiting = [];   // on it, but not approved yet (Dec 27): told only to who runs it
  var names = names_(), dated = [], files = [], hidden = 0;
  Object.keys(tagged).forEach(function (t) {
    var on = tagged[t], k = t.indexOf(':') === -1 ? '' : t.slice(0, t.indexOf(':')), v = t.slice(k.length + 1);
    if (k === 'item' && byKey[v]) {
      var it = byKey[v], r = results[v];
      dated.push({ target: t, kind: 'item', auto: on.auto, key: it.key, date: it.date, body: it.body, item: it.item, caseId: it.caseId, subject: it.subject,
        address: it.address, outcome: r ? r.result : it.outcome, vote: r ? r.vote : it.vote });
    } else if (k === 'ev' && evs[v]) {
      var e = evs[v];
      dated.push({ target: t, kind: 'event', id: e.id, date: e.date, time: e.time, title: e.title, place: e.place });
    } else if (k === 'doc' && !docs[v] && waiting[v]) {
      if (can) docsWaiting.push(String(waiting[v].Title));
    } else if (k === 'doc' && docs[v]) {
      var d = docs[v];
      if (!me && !on.public) { hidden++; return; }
      files.push({ target: t, kind: 'doc', id: String(d['Doc ID']), title: String(d.Title), note: String(d.Note || ''), name: String(d['File name']), type: String(d.Type),
        size: Number(d.Size) || 0, by: names[d.By] || 'Someone', at: ms_(d.At), public: on.public,
        url: 'https://drive.google.com/file/d/' + d['File ID'] + '/view', thumb: 'https://drive.google.com/thumbnail?id=' + d['File ID'] + '&sz=w200' });
    }
  });
  // Newest first (|C1492): the next hearing and the latest news on top; a day's items in item order.
  dated.sort(function (a, b) { return a.date > b.date ? -1 : a.date < b.date ? 1 : (parseFloat(a.item) || 999) - (parseFloat(b.item) || 999); });
  // The documents of its agenda items, on it by themselves, marked with their item (your |C1507, |Q1172 (a)); members only.
  var have = {}; files.forEach(function (x) { have[x.id] = true; });
  dated.filter(function (x) { return x.kind === 'item'; }).forEach(function (x) {
    Object.keys(docs).forEach(function (did) {
      var d = docs[did];
      if (have[did] || placesOf_(d.Places).indexOf('item:' + x.key) === -1) return;
      have[did] = true;
      if (!me) { hidden++; return; }
      files.push({ target: '', kind: 'doc', id: did, title: String(d.Title), note: String(d.Note || ''), name: String(d['File name']), type: String(d.Type),
        size: Number(d.Size) || 0, by: names[d.By] || 'Someone', at: ms_(d.At), public: false, fromItem: { body: x.body, date: x.date, item: x.item, key: x.key },
        url: 'https://drive.google.com/file/d/' + d['File ID'] + '/view', thumb: 'https://drive.google.com/thumbnail?id=' + d['File ID'] + '&sz=w200' });
    });
  });
  files.sort(function (a, b) { return b.at - a.at; });
  // Its updates, newest first, each with its follow-ups under it, oldest first (|Q1171 (a)).
  var upOut = function (u) {
    var o = { id: String(u['Update ID']), text: String(u.Text), at: ms_(u.At), changed: ms_(u.Changed) || 0 };
    if (can) { o.by = names[u.By] || ''; o.emailed = isTrue_(u.Emailed); o.sent = Number(u.Sent) || 0; o.meant = Number(u.Meant) || 0; }
    return o;
  };
  var all = updatesOf_(id), tops = all.filter(function (u) { return !String(u.Parent || ''); });
  var ups = tops.map(function (u) {
    var o = upOut(u);
    o.followUps = all.filter(function (f) { return String(f.Parent || '') === o.id; }).reverse().map(upOut);
    return o;
  });
  var out = { id: id, kind: kind, title: String(c.Title), summary: String(c.Summary || ''), dockets: docketsOf_(c.Dockets), state: String(c.State) === 'Closed' ? 'Closed' : 'Following',
    updates: ups, dated: dated, docs: files, docsHidden: hidden };
  if (can) out.docsWaiting = docsWaiting;
  if (kind === GRANT_KIND) { out.deadline = deadlineOf_(c.Deadline); out.amount = String(c.Amount || ''); out.dates = datesOf_(c.Dates); }
  if (can) out.subscribers = subscribersOf_(id);
  out.share = shareLink_(id); out.shareAll = shareAll_();
  // How many comments it has (|Q1175 (a)): shown to everyone; their words need a sign-in.
  out.comments = rows_(TAB.comments).filter(function (x) { return x.Item === 'cs|' + id && !isHidden_(x); }).length;
  // Who runs it (|Q1166 (a)): for those who run it; an admin also gets who may be put on it, with Add someone.
  if (can) {
    var accts = rows_(TAB.accounts), on = peopleOf_(c);
    out.people = on.map(function (p) { var x = accts.filter(function (r) { return String(r['Account ID']) === p; })[0]; return { id: p, name: x ? String(x.Name) : 'Someone' }; });
    // Anyone holding the role, an admin too when they hold it (|C1511: "Admin, Caseworker").
    var role = kind === GRANT_KIND ? 'grant curator' : 'caseworker';
    if (isAdmin_(me)) out.candidates = accts.filter(function (r) { return r.State !== 'Blocked' && hasRole_(r, role) && on.indexOf(String(r['Account ID'])) === -1; })
      .map(function (r) { return { id: String(r['Account ID']), name: String(r.Name) }; }).sort(function (x, y) { return x.name < y.name ? -1 : 1; });
  }
  return { case: out, me: meOut_(me), can: can };
}
// For a Caseworker (|Q1157): each subscriber as first name and last initial, with their zip code, and a count by zip code.
// Their emails stay in the Sheet, for the admins.
function subscribersOf_(id) {
  var subs = rows_(TAB.subscribers).filter(function (s) { return String(s['Case ID']) === id; });
  var on = subs.filter(function (s) { return s.State === 'Subscribed'; }), zips = {};
  on.forEach(function (s) { var z = String(s['Zip code'] || '').replace(/^'/, '') || 'No zip code'; zips[z] = (zips[z] || 0) + 1; });
  return { subscribed: on.length, waiting: subs.filter(function (s) { return s.State === 'Waiting'; }).length,
    list: on.map(function (s) {
      var last = String(s['Last name'] || '').trim();
      return { name: String(s['First name'] || '').trim() + (last ? ' ' + last.charAt(0).toUpperCase() + '.' : ''), zip: String(s['Zip code'] || '').replace(/^'/, '') };
    }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; }),
    byZip: Object.keys(zips).sort(function (a, b) { return zips[b] - zips[a] || (a < b ? -1 : 1); }).map(function (z) { return { zip: z, n: zips[z] }; }) };
}

/* ── A Caseworker's changes ── */

// A new case, or a change to one (with its id): a title, a few lines, and its docket numbers. The Caseworker picks agenda
// items rather than typing numbers (your words, Dec 23): an item with a docket number brings it (the page sends it in
// dockets); one with none comes in items, and is put on the case by hand.
// A grant adds its deadline (a date, or Open), its amount or award range, and its important dates (|Q1159).
function saveCase_(req) {
  var had = req.id ? caseRow_(req.id) : null, kind = had ? kindOf_(had) : req.kind === GRANT_KIND ? GRANT_KIND : CASE_KIND, a = had ? runnerOf_(req, had) : managerOf_(req, kind);
  var title = clean_(req.title, CASE_LIMITS.titleMax).replace(/\s+/g, ' '), summary = clean_(req.summary, CASE_LIMITS.summaryMax);
  var dockets = docketsOf_(req.dockets), keys = Array.isArray(req.items) ? req.items.map(String) : [];
  if (!title) throw new Error('Give the ' + nounOf_(kind) + ' a title.');
  var grant = { Deadline: '', Amount: '', Dates: '' };
  if (kind === GRANT_KIND) {
    var dl = String(req.deadline || '').trim();
    if (dl && !/^open$/i.test(dl) && !day_(dl)) throw new Error('A deadline is a date, or Open.');
    grant.Deadline = /^open$/i.test(dl) ? 'Open' : dl ? "'" + day_(dl) : '';
    grant.Amount = clean_(req.amount, CASE_LIMITS.amountMax);
    var dates = Array.isArray(req.dates) ? req.dates : [];
    if (dates.length > CASE_LIMITS.dates) throw new Error('That\'s more than ' + CASE_LIMITS.dates + ' important dates.');
    grant.Dates = dates.map(function (d) {
      var day = day_(d && d.date), what = clean_(d && d.what, CASE_LIMITS.whatMax).replace(/\s+/g, ' ');
      if (!day) throw new Error('Each important date needs its date.');
      if (!what) throw new Error('Say what each important date is.');
      return day + ' | ' + what;
    }).join('\n');
  }
  if (keys.length > 50) throw new Error('That\'s more than 50 agenda items at once.');
  keys.forEach(function (k) { caseTarget_('item:' + k); });
  if (dockets.length > CASE_LIMITS.dockets) throw new Error('That\'s more than ' + CASE_LIMITS.dockets + ' docket numbers.');
  if (dockets.some(function (d) { return d.length > CASE_LIMITS.docketMax; })) throw new Error('A docket number is ' + CASE_LIMITS.docketMax + ' letters at most.');
  return withLock_(function () {
    var id = String(req.id || '');
    if (id) {
      var c = caseRow_(id);
      set_(TAB.cases, c._row, 'Title', title); set_(TAB.cases, c._row, 'Summary', summary);
      set_(TAB.cases, c._row, 'Dockets', dockets.join(', ')); set_(TAB.cases, c._row, 'Updated', new Date());
      if (kind === GRANT_KIND) ['Deadline', 'Amount', 'Dates'].forEach(function (h) { set_(TAB.cases, c._row, h, grant[h]); });
    } else {
      id = 'K' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
      append_(TAB.cases, { 'Case ID': id, Kind: kind, Title: title, Summary: summary, Dockets: dockets.join(', '), State: 'Following',
        By: a['Account ID'], Created: new Date(), Updated: new Date(), Deadline: grant.Deadline, Amount: grant.Amount, Dates: grant.Dates,
        People: isAdmin_(a) ? '' : String(a['Account ID']) });   // whoever makes one runs it (|Q1166 (a))
    }
    keys.forEach(function (k) {
      var t = 'item:' + k, had = linkRow_(id, t);
      if (had) { if (had.removed) set_(TAB.caseLinks, had.row, 'Removed', ''); }
      else append_(TAB.caseLinks, { 'Case ID': id, Target: t, Public: '', Removed: '', By: a['Account ID'], At: new Date() });
    });
    return { id: id };
  });
}
// Closed: off the home page, its page kept, no more updates (Reopen brings it back).
function closeCase_(req) {
  runnerOf_(req, caseRow_(req.id));
  return withLock_(function () {
    var c = caseRow_(req.id);
    set_(TAB.cases, c._row, 'State', req.closed === false ? 'Following' : 'Closed');
    set_(TAB.cases, c._row, 'Updated', new Date());
    return { id: String(c['Case ID']), state: req.closed === false ? 'Following' : 'Closed' };
  });
}
// What a target names, checked: an agenda item, an event, or an approved document.
function caseTarget_(t) {
  t = String(t || '');
  var m = /^(item|ev|doc):(.+)$/.exec(t);
  if (!m) throw new Error('That can\'t be put on a case.');
  if (m[1] === 'item') {
    if (/^ev\|/.test(m[2]) || ownItem_(m[2])) throw new Error('That can\'t be put on a case.');
    itemByKey_(m[2]);
  } else if (m[1] === 'ev') {
    if (!events_().some(function (e) { return e.id === m[2] && e.kind === EVENT; })) throw new Error('That event isn\'t on the calendar now.');
  } else {
    var d = docRow_(m[2]);
    if (!d || d.State !== 'Approved') throw new Error('Only a document that\'s been approved can go on a case.');
  }
  return t;
}
function linkRow_(id, t) { return (caseLinks_()[String(id)] || {})[t] || null; }
function tagCase_(req) {
  var a = runnerOf_(req, caseRow_(req.id)), t = caseTarget_(req.target);
  return withLock_(function () {
    var c = caseRow_(req.id), id = String(c['Case ID']), had = linkRow_(id, t);
    // An item its docket number brings is on it already (|C1507): no second copy by hand.
    if (!had && /^item:/.test(t) && taggedOf_(c, caseLinks_(), docket_())[t]) return { id: id, target: t, on: true, auto: true };
    if (had) { set_(TAB.caseLinks, had.row, 'Removed', ''); set_(TAB.caseLinks, had.row, 'By', a['Account ID']); set_(TAB.caseLinks, had.row, 'At', new Date()); }
    else append_(TAB.caseLinks, { 'Case ID': id, Target: t, Public: '', Removed: '', By: a['Account ID'], At: new Date() });
    return { id: id, target: t, on: true };
  });
}
// Take off: a link is kept, marked Removed, so an item its docket number brings stays off too.
function untagCase_(req) {
  var a = runnerOf_(req, caseRow_(req.id)), t = String(req.target || '');
  if (!/^(item|ev|doc):./.test(t)) throw new Error('That isn\'t on the case.');
  return withLock_(function () {
    var c = caseRow_(req.id), id = String(c['Case ID']), had = linkRow_(id, t);
    if (had) { set_(TAB.caseLinks, had.row, 'Removed', true); set_(TAB.caseLinks, had.row, 'By', a['Account ID']); set_(TAB.caseLinks, had.row, 'At', new Date()); }
    else append_(TAB.caseLinks, { 'Case ID': id, Target: t, Public: '', Removed: true, By: a['Account ID'], At: new Date() });
    return { id: id, target: t, on: false };
  });
}
// A document on a case, switched to public on that case's page only (|Q1155, |Q1160 (a)); the Library keeps its rule.
function docPublic_(req) {
  runnerOf_(req, caseRow_(req.id));
  var t = 'doc:' + String(req.doc || '');
  return withLock_(function () {
    var c = caseRow_(req.id), had = linkRow_(c['Case ID'], t);
    if (!had || had.removed) throw new Error('That document isn\'t on this case now.');
    set_(TAB.caseLinks, had.row, 'Public', req.on ? true : '');
    return { doc: String(req.doc), public: !!req.on };
  });
}

/* ── Subscribing, with no account ── */

// A link in an email: back to the site, or, for a subscription made in the preview, to the preview (LOCAL.PREVIEW_URL,
// the dev link's ?p=preview), which opens the page at it (?go=).
function caseLink_(via, path) {
  var pv = String(local_().PREVIEW_URL || '');
  if (via === 'Preview' && pv) return pv + (pv.indexOf('?') === -1 ? '?' : '&') + 'go=' + encodeURIComponent(path);
  return (local_().SITE_URL || '') + '#/' + path;
}
// The link Share hands out (|Q1178 (a), |Q1183 (a)): the case's share page on the site, f/K…/, which carries the picture and
// the words Facebook, Messages, WhatsApp and X show (made by tools/share-cards.js), and sends a person on to the page at
// Subscribe. The live site's link, in the preview too (|Q1186 (a)): it's the link that has to work for anyone.
function shareLink_(id) { return String(local_().SITE_URL || '').replace(/[?#].*$/, '').replace(/\/?$/, '/') + 'f/' + id + '/'; }
// Who sees Share (|Q1186 (a)): only admins, until an admin shows it to everyone, once its checks on the live site have passed.
function shareAll_() { return PropertiesService.getScriptProperties().getProperty('SHARE_FOR_ALL') === 'yes'; }
function shareForAll_(req) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can do that.');
  PropertiesService.getScriptProperties().setProperty('SHARE_FOR_ALL', req.on === false ? 'no' : 'yes');
  return { shareAll: shareAll_() };
}
// What we do with what a subscriber gives us (|Q1161, your words): said under each box on the page, and here in every email.
function keptFor_(noun) {
  noun = noun || 'case';
  return 'What we do with what you gave us: your email is for this ' + noun + '\'s updates and to contact you about it, only; your first name, ' +
    'so we can greet you by name; your zip code, to map where interest in the ' + noun + ' comes from; and your last name, if you gave it: ' +
    'only its first letter shows to the people running this ' + noun + '.';
}
function hi_(s) { var f = String(s['First name'] || '').trim(); return f ? 'Hi ' + f + ',' : 'Hi,'; }
function subByToken_(token) {
  var t = String(token || '');
  if (!/^[0-9a-f]{32}$/.test(t)) return null;
  return rows_(TAB.subscribers).filter(function (s) { return s.Token === t; })[0] || null;
}
// Subscribe to updates on this case (|Q1148): an email and a first name; a last name and a zip code if they like (|Q1161).
// A confirming email comes first. The answer is the same whether or not the email was subscribed already.
function subscribe_(req) {
  var c = caseRow_(req.id), id = String(c['Case ID']);
  if (String(c.State) === 'Closed') throw new Error('This ' + nounOf_(kindOf_(c)) + ' is closed: no more updates are coming.');
  var email = emailOf_(req.email), first = clean_(req.first, CASE_LIMITS.nameMax).replace(/\s+/g, ' '), last = clean_(req.last, CASE_LIMITS.nameMax).replace(/\s+/g, ' ');
  var zip = String(req.zip || '').trim();
  if (!first) throw new Error('Type your first name.');
  if (!zip) throw new Error('Type your zip code.');   // needed now (your note on |C1497)
  if (!/^\d{5}$/.test(zip)) throw new Error('A zip code is 5 numbers.');
  return withLock_(function () {
    var mine = rows_(TAB.subscribers).filter(function (s) { return String(s['Case ID']) === id && String(s.Email).toLowerCase() === email; })[0];
    // Three tries an hour for one email on one case, so nobody fills someone's inbox with confirming emails.
    var asks = CacheService.getScriptCache(), k = 'sub-asks:' + id + ':' + email, n = Number(asks.get(k) || 0);
    if (n >= CASE_LIMITS.asksAnHour) throw new Error('That\'s ' + CASE_LIMITS.asksAnHour + ' tries in an hour for that email. Check your email, or try again later.');
    asks.put(k, String(n + 1), 3600);
    // Still waiting to confirm: the same link again, so the first email's link works too (Dec 30, in chat). A new one only
    // for someone new, or who unsubscribed: the link they used before stays used.
    var token = mine && mine.State === 'Waiting' && /^[0-9a-f]{32}$/.test(String(mine.Token)) ? String(mine.Token) : Utilities.getUuid().replace(/-/g, ''), title = String(c.Title);
    if (mine && mine.State === 'Subscribed') {
      set_(TAB.subscribers, mine._row, 'First name', first); set_(TAB.subscribers, mine._row, 'Last name', last);
      set_(TAB.subscribers, mine._row, 'Zip code', zip ? "'" + zip : ''); set_(TAB.subscribers, mine._row, 'Asked', new Date());
      mail_(email, 'You\'re already subscribed: ' + title,
        hi_({ 'First name': first }) + '\n\nYou already get the updates on "' + title + '" from MCEW, Montgomery Civic & Enviro Watch. Nothing has changed.\n\n' +
        'To stop them, tap: ' + caseLink_(mine.Via, 's/stop/' + mine.Token) + '\n\nHelp A Brother Out Foundation');
      return { sent: true, from: String(local_().SEND_FROM || '') };
    }
    var row = { 'Subscriber ID': mine ? mine['Subscriber ID'] : 'U' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), 'Case ID': id, Email: email,
      'First name': first, 'Last name': last, 'Zip code': zip ? "'" + zip : '', State: 'Waiting', Token: token, Via: via_, Asked: new Date(), Confirmed: '', Ended: '', 'Last sent': '' };
    if (mine) ['First name', 'Last name', 'Zip code', 'State', 'Token', 'Via', 'Asked', 'Confirmed', 'Ended'].forEach(function (h) { set_(TAB.subscribers, mine._row, h, row[h]); });
    else append_(TAB.subscribers, row);
    mail_(email, 'Confirm: updates on ' + title,
      hi_(row) + '\n\nTap this link to start getting updates on "' + title + '" from MCEW, Montgomery Civic & Enviro Watch:\n' + caseLink_(via_, 's/confirm/' + token) +
      '\n\nIf you didn\'t ask for this, you can ignore this email, and nothing more will come.\n\n' + keptFor_(nounOf_(kindOf_(c))) + '\n\nHelp A Brother Out Foundation');
    // The address the email comes from, for the page to name (|C1497): from the site's private settings, not the code.
    return { sent: true, from: String(local_().SEND_FROM || '') };
  });
}
// The confirm link (|Q1154): subscribed from now on. Its token comes as sub (token is a signed-in person's).
// It does its work once (Dec 30, in chat): tapped again it changes nothing, and once they've unsubscribed it
// doesn't subscribe them again; for that they subscribe again on the case's page.
function confirmSub_(req) {
  return withLock_(function () {
    var s = subByToken_(req.sub);
    if (!s) throw new Error('That link isn\'t one MCEW knows. Subscribe again on the case\'s page.');
    var c = caseRow_(s['Case ID']), out = { id: String(c['Case ID']), kind: kindOf_(c), title: String(c.Title) };
    if (s.State === 'Waiting') {
      set_(TAB.subscribers, s._row, 'State', 'Subscribed'); set_(TAB.subscribers, s._row, 'Confirmed', new Date()); set_(TAB.subscribers, s._row, 'Ended', '');
      out.state = 'Subscribed';
    } else if (s.State === 'Subscribed') { out.state = 'Subscribed'; out.already = true; }
    else { out.state = 'Unsubscribed'; out.used = true; }
    return out;
  });
}
// The Unsubscribe link in every email: one tap, and no more come.
function unsubscribe_(req) {
  return withLock_(function () {
    var s = subByToken_(req.sub);
    if (!s) throw new Error('That link isn\'t one MCEW knows.');
    var c = caseRow_(s['Case ID']);
    if (s.State !== 'Unsubscribed') { set_(TAB.subscribers, s._row, 'State', 'Unsubscribed'); set_(TAB.subscribers, s._row, 'Ended', new Date()); }
    return { id: String(c['Case ID']), kind: kindOf_(c), title: String(c.Title), state: 'Unsubscribed' };
  });
}

/* ── Updates, and their emails ── */

// A Caseworker posts an update; with Email the subscribers ticked, each subscriber gets it (|Q1151 (a)).
function postUpdate_(req) {
  var a = runnerOf_(req, caseRow_(req.id)), text = clean_(req.text, CASE_LIMITS.updateMax), parent = String(req.parent || '');
  if (!text) throw new Error(parent ? 'Write the follow-up first.' : 'Write the update first.');
  var made = withLock_(function () {
    var c = caseRow_(req.id), id = String(c['Case ID']);
    if (String(c.State) === 'Closed') throw new Error('This ' + nounOf_(kindOf_(c)) + ' is closed. Reopen it to post an update.');
    // A follow-up (|Q1171 (a)): under an update of this case still on the page, and not under another follow-up.
    var p = parent ? rows_(TAB.caseUpdates).filter(function (x) { return String(x['Update ID']) === parent && String(x['Case ID']) === id && !isTrue_(x.Removed); })[0] : null;
    if (parent && (!p || String(p.Parent || ''))) throw new Error('That update isn\'t on the page now.');
    caseHead_();
    var subs = req.email ? rows_(TAB.subscribers).filter(function (s) { return String(s['Case ID']) === id && s.State === 'Subscribed'; }) : [];
    var u = { 'Update ID': 'N' + Utilities.getUuid().replace(/-/g, '').slice(0, 10), 'Case ID': id, Text: text, By: a['Account ID'], At: new Date(),
      Emailed: !!req.email, Sent: 0, Meant: subs.length, Parent: parent, _parentText: p ? String(p.Text) : '' };
    append_(TAB.caseUpdates, u);
    set_(TAB.cases, c._row, 'Updated', new Date());
    return { c: c, u: u, subs: subs };
  });
  var sent = made.subs.length ? sendUpdate_(made.c, made.u, made.subs, 0) : { sent: 0, stopped: '' };
  return { id: String(made.c['Case ID']), update: made.u['Update ID'], sent: sent.sent, meant: made.subs.length, stopped: sent.stopped };
}
// Send the rest: the newest update's emails that didn't go, to those subscribed when it was posted.
function sendRest_(req) {
  var c = caseRow_(req.id);
  runnerOf_(req, c);
  var id = String(c['Case ID']), u = updatesOf_(id)[0];
  if (!u || !isTrue_(u.Emailed) || Number(u.Sent) >= Number(u.Meant)) throw new Error('Every email of the newest update has gone.');
  var subs = rows_(TAB.subscribers).filter(function (s) {
    return String(s['Case ID']) === id && s.State === 'Subscribed' && String(s['Last sent']) !== String(u['Update ID']) && ms_(s.Confirmed) <= ms_(u.At);
  });
  var sent = sendUpdate_(c, u, subs, Number(u.Sent) || 0);
  return { id: id, update: String(u['Update ID']), sent: Number(u.Sent || 0) + sent.sent, meant: Number(u.Meant) || 0, stopped: sent.stopped };
}
// One email to each subscriber, each with its own Unsubscribe. Each one sent is marked on its subscriber (Last sent), and the
// update's Sent count kept, every few, so a stop partway (Gmail's daily cap) leaves Send the rest knowing who's left.
function sendUpdate_(c, u, subs, before) {
  var title = String(c.Title), id = String(c['Case ID']), noun = nounOf_(kindOf_(c)), sent = 0, stopped = '', done = [];
  var save = function () {
    withLock_(function () {
      done.forEach(function (row) { set_(TAB.subscribers, row, 'Last sent', u['Update ID']); });
      var row = rows_(TAB.caseUpdates).filter(function (x) { return String(x['Update ID']) === String(u['Update ID']); })[0];
      if (row) set_(TAB.caseUpdates, row._row, 'Sent', before + sent);
    });
    done = [];
  };
  for (var i = 0; i < subs.length; i++) {
    var s = subs[i];
    try {
      var why = 'You\'re getting this because you subscribed to updates on "' + title + '" on MCEW, Montgomery Civic & Enviro Watch. ' + keptFor_(noun);
      var link = caseLink_(s.Via, 'c/' + id), stop = caseLink_(s.Via, 's/stop/' + s.Token);
      var lead = String(u.Parent || '') ? 'A follow-up to: "' + firstWords_(u._parentText || parentText_(u.Parent)) + '"\n\n' : '';
      mail_(String(s.Email), title + (lead ? ': a follow-up' : ': an update'),
        hi_(s) + '\n\n' + lead + plainOf_(String(u.Text)) + '\n\nThe ' + noun + ' on MCEW: ' + link + '\n\n--\n' + why + '\n\nUnsubscribe, with one tap: ' + stop + '\n\nHelp A Brother Out Foundation',
        '<div style="font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2933;max-width:600px">' +
        '<p>' + esc_(hi_(s)) + '</p>' + (lead ? '<p style="color:#5f6b7a"><i>' + esc_(lead.trim()) + '</i></p>' : '') + htmlOf_(String(u.Text)) + '<p><a href="' + esc_(link) + '">The ' + noun + ' on MCEW</a></p>' +
        '<hr style="border:0;border-top:1px solid #d9dee5"><p style="font-size:13px;color:#5f6b7a">' + esc_(why) + '</p>' +
        '<p style="font-size:13px"><a href="' + esc_(stop) + '">Unsubscribe, with one tap</a></p><p style="font-size:13px;color:#5f6b7a">Help A Brother Out Foundation</p></div>');
    } catch (err) {
      stopped = 'Gmail stopped after ' + (before + sent) + ' (' + String(err.message || err) + '). Press Send the rest later, or tomorrow.';
      break;
    }
    sent++; done.push(s._row);
    if (done.length >= CASE_LIMITS.saveEvery) save();
  }
  save();
  return { sent: sent, stopped: stopped };
}

// Change an update's words (|C1501): on the page only, marked with when (an email already sent isn't sent again).
function updateRow_(req) {
  var c = caseRow_(req.id), u = rows_(TAB.caseUpdates).filter(function (x) { return String(x['Update ID']) === String(req.update || '') && String(x['Case ID']) === String(c['Case ID']) && !isTrue_(x.Removed); })[0];
  if (!u) throw new Error('That update isn\'t on the page now.');
  return { c: c, u: u };
}
function editUpdate_(req) {
  runnerOf_(req, caseRow_(req.id));
  var text = clean_(req.text, CASE_LIMITS.updateMax);
  if (!text) throw new Error('Write the update first.');
  return withLock_(function () {
    var f = updateRow_(req);
    caseHead_();
    set_(TAB.caseUpdates, f.u._row, 'Text', text); set_(TAB.caseUpdates, f.u._row, 'Changed', new Date());
    return { update: String(f.u['Update ID']), changed: true };
  });
}
// Remove an update from the page; its row stays in the Sheet, marked Removed.
function removeUpdate_(req) {
  runnerOf_(req, caseRow_(req.id));
  return withLock_(function () {
    var f = updateRow_(req);
    caseHead_();
    set_(TAB.caseUpdates, f.u._row, 'Removed', true);
    return { update: String(f.u['Update ID']), removed: true };
  });
}

// An admin puts someone on a case or grant, or takes them off (|Q1166 (a)): an account with the Caseworker role (a Grant curator, for a grant).
function assignCase_(req) {
  var a = accountOf_(req.token, true);
  if (!isAdmin_(a)) throw new Error('Only an admin can say who runs a case or a grant.');
  return withLock_(function () {
    var c = caseRow_(req.id), kind = kindOf_(c), who = String(req.account || ''), on = peopleOf_(c);
    var x = rows_(TAB.accounts).filter(function (r) { return String(r['Account ID']) === who; })[0];
    if (req.on !== false) {
      if (!x || x.State === 'Blocked') throw new Error('That account isn\'t one MCEW knows.');
      if (!hasRole_(x, kind === GRANT_KIND ? 'grant curator' : 'caseworker')) throw new Error(String(x.Name) + ' needs the ' + (kind === GRANT_KIND ? 'Grant curator' : 'Caseworker') + ' role first, in the Accounts tab.');
      if (on.indexOf(who) === -1) on.push(who);
    } else on = on.filter(function (p) { return p !== who; });
    caseHead_();
    set_(TAB.cases, c._row, 'People', on.join(', '));
    return { id: String(c['Case ID']), people: on };
  });
}

/* ── Light formatting of an update (|Q1167 (a)): **bold**, *italic*, a line starting "- " in a bulleted list, a web address a link ── */

function esc_(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
// One line's words, escaped, with bold, italic and links.
function inlineHtml_(line) {
  return esc_(line)
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, function (u) { return '<a href="' + u + '">' + u + '</a>'; })
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, '$1<i>$2</i>');
}
function htmlOf_(text) {
  var out = [], list = null, para = [];
  var endPara = function () { if (para.length) { out.push('<p>' + para.map(inlineHtml_).join('<br>') + '</p>'); para = []; } };
  var endList = function () { if (list) { out.push('<ul>' + list.map(function (l) { return '<li>' + inlineHtml_(l) + '</li>'; }).join('') + '</ul>'); list = null; } };
  String(text).split('\n').forEach(function (l) {
    var m = /^\s*[-•]\s+(.*)$/.exec(l);
    if (m) { endPara(); (list = list || []).push(m[1]); }
    else if (!l.trim()) { endPara(); endList(); }
    else { endList(); para.push(l); }
  });
  endPara(); endList();
  return out.join('');
}
// The same, as plain words: the marks taken out, and a list's lines starting "•".
function plainOf_(text) {
  return String(text).split('\n').map(function (l) { return l.replace(/^\s*[-•]\s+/, '• '); }).join('\n')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, '$1$2');
}
// Which cases and grants still followed each agenda item is on (|Q1169 (a)): by hand, or by its docket number.
function casesForItems_() {
  caseHead_();
  var links = caseLinks_(), items = docket_(), out = {};
  rows_(TAB.cases).forEach(function (c) {
    if (String(c.State) === 'Closed') return;
    var tagged = taggedOf_(c, links, items), x = { id: String(c['Case ID']), title: String(c.Title), kind: kindOf_(c) };
    Object.keys(tagged).forEach(function (t) { if (/^item:/.test(t)) (out[t.slice(5)] = out[t.slice(5)] || []).push(x); });
  });
  return out;
}

// A follow-up's email names the update it follows by its first words.
function parentText_(id) { var p = rows_(TAB.caseUpdates).filter(function (x) { return String(x['Update ID']) === String(id); })[0]; return p ? String(p.Text) : ''; }
function firstWords_(t) { var s = plainOf_(String(t)).replace(/\s+/g, ' ').trim(); return s.length > 60 ? s.slice(0, 57).replace(/\s+\S*$/, '') + '…' : s; }

/* ── Comments and questions on its page (|M1953, |Q1173–|Q1177) ── */

// Kept with the agenda items' comments, in the Comments tab, under the key cs|K…: replies, reactions, Report and Hide work as there.
function caseThread_(key) {
  var c = caseRow_(String(key).slice(3));
  return { key: 'cs|' + String(c['Case ID']), id: String(c['Case ID']), kind: kindOf_(c), title: String(c.Title), caseRow: c };
}
// Who runs it, for "Runs this case" beside a name (|Q1177 (a)) and for a comment's email (|Q1176 (a)): those on it who hold
// the role; if nobody, the admins.
function runners_(c) {
  var kind = kindOf_(c), on = peopleOf_(c), accts = rows_(TAB.accounts).filter(function (a) { return a.State !== 'Blocked'; });
  var id = function (a) { return String(a['Account ID']); };
  var people = accts.filter(function (a) { return on.indexOf(id(a)) !== -1 && canManage_(a, kind); });
  if (people.length) return { ids: people.map(id), emails: people.map(function (a) { return String(a.Email).toLowerCase(); }), admins: false };
  return { ids: accts.filter(isAdmin_).map(id), emails: adminEmails_(), admins: true };
}
// The email to those who run it: who wrote, the words, and a link to the comment on the page. Not to the one who wrote it.
function tellRunners_(c, made, by, text) {
  var noun = nounOf_(kindOf_(c)), r = runners_(c), me = String(by.Email).toLowerCase(), title = String(c.Title);
  var to = r.emails.filter(function (e) { return e && e !== me; });
  var body = (by.Name || 'Someone') + (made.parent ? ' replied' : ' commented') + ' on the ' + noun + ' "' + title + '" on MCEW:\n\n"' +
    String(text).slice(0, 1000) + '"\n\nOpen it to answer: ' + caseLink_(via_, 'c/' + c['Case ID'] + '/' + made.id) + '\n\n' +
    (r.admins ? 'You get this as an admin, since nobody runs this ' + noun + ' yet.' : 'You get this because you run this ' + noun + ' on MCEW.') + '\n';
  to.forEach(function (e) { mail_(e, 'MCEW: ' + (made.parent ? 'a reply' : 'a comment') + ' on the ' + noun + ' "' + title + '"', body); });
  return to.length;
}

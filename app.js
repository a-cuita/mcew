/* MCEW's public page: the meetings calendar, a meeting's agenda item by item, comments,
 * reactions, and signing in with an emailed code. Plain JavaScript; every bit of text
 * that came from a person is set with textContent, never as HTML. */
(function () {
  'use strict';
  var BODIES = { 'City Council': { abbr: 'CC', cls: 'cc', slug: 'city-council' }, 'Planning Commission': { abbr: 'PC', cls: 'pc', slug: 'planning-commission' },
    'Board of Adjustment': { abbr: 'BOA', cls: 'boa', slug: 'board-of-adjustment' } };
  var EV = { abbr: 'EV', cls: 'ev', name: 'Coalition events' };   // an admin's other events (|S9-P16): the coalition's own, since |Q1159
  var CS = { abbr: 'CASE', cls: 'cs' };   // a case we're following (|S10-P4)
  var GR = { abbr: 'GR', tag: 'GRANT', cls: 'gr', name: 'Grants' };   // a grant we're following, and its dates on the calendar (|S10-P4, round 2)
  var REACTIONS = ['👍', '❤️', '‼️'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var state = { token: store('get', 'mcew-token') || '', me: null, meetings: null, month: null, open: {}, replyTo: {}, focus: '' };
  var $ = function (id) { return document.getElementById(id); };

  /* ── Small helpers ── */
  function store(op, k, v) {
    try { if (op === 'get') return localStorage.getItem(k); if (op === 'set') localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) { return null; }
    return null;
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // A named spot a guide's step can point at (|S9-U31): the Guides tab's Target column names it; GUIDE_SPOTS lists them all.
  function spotted(e, name) { e.setAttribute('data-guide', name); return e; }
  function button(label, cls, go) { var b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', go); return b; }
  // A press that waits on the backend shows it at once (|C1294): the button says what it's doing and
  // can't be pressed twice, and a notice says when it's done, or what went wrong.
  // Every press that waits on the server (|S0-U40): the whole screen dims and blurs at once, with what's happening in the middle,
  // and nothing can be pressed until the answer comes; after 20 seconds presses work again, so a slow signal never leaves it stuck.
  var veil = null, veilTimer = null, waiting = 0;
  function cover(label) {
    if (!veil) { veil = el('div', 'working-veil'); veil.setAttribute('role', 'status'); veil.appendChild(el('div', 'working-box')); document.body.appendChild(veil); }
    waiting++;
    veil.firstChild.textContent = label || 'Working…';
    veil.hidden = false;
    clearTimeout(veilTimer);
    veilTimer = setTimeout(function () { waiting = 0; veil.hidden = true; }, 20000);
    var done = false;
    return function () { if (done) return; done = true; waiting = Math.max(0, waiting - 1); if (!waiting) { clearTimeout(veilTimer); veil.hidden = true; } };
  }
  function act(b, doing, work, done) {
    var was = b.textContent, lift = cover(doing);
    b.disabled = true; b.classList.add('busy'); if (doing) b.textContent = doing;
    return work().then(function (d) {
      lift();
      b.classList.remove('busy'); b.disabled = false; b.textContent = was;
      if (done) toast(typeof done === 'function' ? done(d) : done);
      return d;
    }, function (err) {
      lift();
      b.classList.remove('busy'); b.disabled = false; b.textContent = was;
      toast(err.message || 'Something went wrong. Try again.', true);
      throw err;
    });
  }
  var toastTimer = null;
  function toast(text, bad) {
    if (!text) return;
    var t = $('toast');
    t.textContent = text; t.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = 'toast'; }, bad ? 6000 : 3000);
  }
  function dayOf(s) { var p = String(s).split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }
  function iso(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function longDay(s) { return dayOf(s).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }); }
  function shortDay(s) { return dayOf(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); }
  function ago(ms) {
    var s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ago';
    return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  function bodyBySlug(slug) { for (var b in BODIES) if (BODIES[b].slug === slug) return b; return ''; }
  // 17:00 → 5:00 PM
  function clock(t) {
    var m = /^(\d\d):(\d\d)$/.exec(t || '');
    if (!m) return '';
    var h = Number(m[1]);
    return ((h + 11) % 12 + 1) + ':' + m[2] + (h < 12 ? ' AM' : ' PM');
  }
  function hrefOf(x) { return x.body === 'Grant' ? '#/c/' + x.id : x.body === 'Event' ? '#/e/' + x.id : '#/m/' + x.date + '/' + BODIES[x.body].slug; }
  function look(x) { return x.body === 'Grant' ? GR : x.body === 'Event' ? EV : BODIES[x.body]; }

  /* ── The backend ── */
  // The preview (|S9-P22) is served by the backend itself, and asks it by google.script.run; the site, by a POST.
  function preview() { return !!(window.MCEW_RUN && window.google && google.script && google.script.run); }
  function send(req) {
    if (preview()) return new Promise(function (ok, no) {
      google.script.run.withSuccessHandler(function (s) { try { ok(JSON.parse(s)); } catch (e) { no(new Error('Something went wrong. Try again.')); } })
        .withFailureHandler(function (e) { no(new Error((e && e.message) || 'Something went wrong. Try again.')); })
        .apiRun(JSON.stringify(req));
    });
    return fetch(window.MCEW_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) })
      .then(function (r) { return r.json(); });
  }
  var CASE_CHANGES = ['saveCase', 'closeCase', 'tagCase', 'untagCase', 'postUpdate', 'sendRest', 'editUpdate', 'removeUpdate', 'signOut', 'verify'];
  function api(action, body) {
    if (!window.MCEW_API && !preview()) return Promise.reject(Object.assign(new Error('not-connected'), { code: 'not-connected' }));
    var req = Object.assign({ action: action, token: state.token }, body || {});
    return send(req)
      .then(function (j) {
        if (j.ok && CASE_CHANGES.indexOf(action) !== -1) state.cases = null;   // the calendar asks for the cases again, with the meetings
        if (j.ok) return j.data;
        if (j.code === 'signed-out') signedOut();
        throw Object.assign(new Error(j.error || 'Something went wrong.'), { code: j.code });
      });
  }
  function failed(box, err) {
    box.textContent = '';
    box.appendChild(el('p', 'err', err.code === 'not-connected' ? 'The calendar connects once its backend is deployed.' : err.message || 'Something went wrong. Try again.'));
  }

  /* ── Who's signed in ── */
  // "View as a member" (|S9-P25): an admin sees the site as a member does, without the admin's buttons, on this phone,
  // until switched back. Only the page changes; the backend still knows you're an admin.
  var asMember = store('get', 'mcew-as-member') === '1';
  function isAdmin() { return !!(state.me && state.me.admin && !asMember); }
  // An archivist or an admin records a meeting's results (Dec 12, 2026); not while an admin views as a member.
  function canRecord() { return !!(state.me && (state.me.admin || state.me.archivist) && !asMember); }
  // A Caseworker or an admin (|S10-P4, |Q1152): makes cases, puts things on them, posts their updates; not while an admin views as a member.
  function canCase() { return !!(state.me && (state.me.admin || state.me.caseworker) && !asMember); }
  // A Grant curator or an admin (|Q1158): the same, for grants.
  function canGrant() { return !!(state.me && (state.me.admin || state.me.curator) && !asMember); }
  function canManage(kind) { return kind === 'Grant' ? canGrant() : canCase(); }
  // What Add to a case says, for who can do it: cases, grants, or both.
  function addLabel() { return canCase() && canGrant() ? 'Add to a case or grant' : canGrant() ? 'Add to a grant' : 'Add to a case'; }
  // Once it's on one (|C1493): Add to another case.
  function anotherLabel() { return canCase() && canGrant() ? 'Add to another case or grant' : canGrant() ? 'Add to another grant' : 'Add to another case'; }
  // The cases and grants something is on, each a small tag linking to it.
  function caseChips(list, lead) {
    var box = el('div', 'case-chips');
    if (lead) box.appendChild(el('span', 'case-on', lead));
    list.forEach(function (x) {
      var a = el('a', 'case-chip'), g = x.kind === 'Grant';
      a.href = '#/c/' + x.id;
      a.appendChild(el('span', 'tag ' + (g ? GR.cls : CS.cls), g ? GR.tag : CS.abbr));
      a.appendChild(document.createTextNode(' ' + x.title));
      box.appendChild(a);
    });
    return box;
  }
  // An update's light formatting (|Q1167 (a)), drawn safely: **bold**, *italic*, a line starting "- " in a bulleted list,
  // a web address a link. Nothing a person wrote is ever read as HTML.
  function inline(box, line) {
    var re = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])|\*\*([^*\n]+)\*\*|(^|[^*\w])\*([^*\n]+)\*(?=[^*\w]|$)/g, at = 0, m;
    while ((m = re.exec(line))) {
      var start = m.index + (m[3] ? m[3].length : 0);
      box.appendChild(document.createTextNode(line.slice(at, start)));
      if (m[1]) { var a = el('a', null, m[1]); a.href = m[1]; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); }
      else if (m[2]) box.appendChild(el('b', null, m[2]));
      else box.appendChild(el('i', null, m[4]));
      at = m.index + m[0].length;
    }
    box.appendChild(document.createTextNode(line.slice(at)));
  }
  function formatted(text) {
    var box = el('div', 'note formatted'), para = null, list = null;
    String(text).split('\n').forEach(function (l) {
      var m = /^\s*[-•]\s+(.*)$/.exec(l);
      if (m) { para = null; if (!list) { list = el('ul'); box.appendChild(list); } var li = el('li'); inline(li, m[1]); list.appendChild(li); }
      else if (!l.trim()) { para = null; list = null; }
      else { list = null; if (para) para.appendChild(el('br')); else { para = el('p'); box.appendChild(para); } inline(para, l); }
    });
    return box;
  }
  // B, I and • over a box: bold or italic around what's picked, or a bullet at the start of its lines.
  function formatBar(ta) {
    var bar = el('div', 'fmt-bar');
    var wrap = function (mark) {
      var a = ta.selectionStart, z = ta.selectionEnd, v = ta.value, mid = v.slice(a, z) || 'words';
      ta.value = v.slice(0, a) + mark + mid + mark + v.slice(z);
      ta.focus(); ta.setSelectionRange(a + mark.length, a + mark.length + mid.length);
    };
    var bullet = function () {
      var v = ta.value, a = v.lastIndexOf('\n', ta.selectionStart - 1) + 1, z = ta.selectionEnd, lines = v.slice(a, z).split('\n');
      var out = lines.map(function (l) { return /^\s*[-•]\s+/.test(l) ? l : '- ' + l; }).join('\n');
      ta.value = v.slice(0, a) + out + v.slice(z);
      ta.focus(); ta.setSelectionRange(a + out.length, a + out.length);
    };
    var b = button('B', 'small fmt', function () { wrap('**'); }); b.setAttribute('aria-label', 'Bold'); b.title = 'Bold';
    var i = button('I', 'small fmt', function () { wrap('*'); }); i.setAttribute('aria-label', 'Italic'); i.title = 'Italic';
    var u = button('•', 'small fmt', bullet); u.setAttribute('aria-label', 'Bulleted list'); u.title = 'Bulleted list';
    bar.appendChild(b); bar.appendChild(i); bar.appendChild(u);
    bar.appendChild(el('span', 'hint', 'A web address becomes a link by itself.'));
    return bar;
  }
  function setAsMember(on) { asMember = on; store('set', 'mcew-as-member', on ? '1' : '0'); drawWho(); route(); toast(on ? 'Viewing as a member.' : 'Back to the admin view.'); }
  function drawWho() {
    var w = $('who');
    w.textContent = '';
    if (state.me) {
      w.appendChild(el('span', 'me', state.me.name + (isAdmin() ? ' · admin' : state.me.admin ? ' · as a member' : '')));
      if (isAdmin()) w.appendChild(button('Invite', 'small', openInvite));
      if (state.me.admin && asMember) w.appendChild(button('Admin view', 'small', function () { setAsMember(false); }));
      w.appendChild(button('Sign out', 'small', function () { api('signOut').catch(function () {}); signedOut(); route(); toast('Signed out.'); }));
    } else {
      w.appendChild(button('Sign in', 'small primary', openSignIn));
    }
  }
  function signedOut() { state.token = ''; state.me = null; state.guides = null; store('del', 'mcew-token'); endTour(true); drawWho(); }
  var si = { step: 'email', after: null };
  function openSignIn(after) {
    si.step = 'email'; si.after = typeof after === 'function' ? after : null;
    $('si-email-row').hidden = false; $('si-code-row').hidden = true; $('si-name-row').hidden = true;
    $('si-say').textContent = 'We\'ll email you a 6-digit code. No password.';
    $('si-go').textContent = 'Send the code';
    $('si-err').textContent = '';
    $('signin').hidden = false;
    $('si-email').focus();
  }
  function closeSignIn() { $('signin').hidden = true; }
  $('si-cancel').addEventListener('click', closeSignIn);
  $('signin').addEventListener('click', function (e) { if (e.target === $('signin')) closeSignIn(); });
  $('signin-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var go = $('si-go'), email = $('si-email').value.trim();
    go.disabled = true; $('si-err').textContent = '';
    var lift = cover(si.step === 'email' ? 'Sending the code…' : 'Signing in…');   // the screen dims while it waits (|S0-U40)
    var done = function () { lift(); go.disabled = false; };
    if (si.step === 'email') {
      api('askCode', { email: email }).then(function (d) {
        si.step = 'code';
        $('si-email-row').hidden = true; $('si-code-row').hidden = false;
        $('si-say').textContent = 'We sent a code to ' + email + '. It works for ' + d.minutes + ' minutes.';
        $('si-go').textContent = 'Sign in';
        $('si-code').value = ''; $('si-code').focus();
      }, function (err) { $('si-err').textContent = err.message; }).then(done);
      return;
    }
    api('verify', { email: email, code: $('si-code').value, name: si.step === 'name' ? $('si-name').value : '' }).then(function (d) {
      if (d.needName) {
        si.step = 'name';
        $('si-code-row').hidden = true; $('si-name-row').hidden = false;
        $('si-say').textContent = 'Welcome. What name should show beside your comments?';
        $('si-go').textContent = 'Continue';
        $('si-name').focus();
        return;
      }
      state.token = d.token; state.me = d.me; state.guides = d.guides || []; store('set', 'mcew-token', d.token);
      closeSignIn(); drawWho();
      if (si.after) si.after(); else route();
      autoTour();
    }, function (err) { $('si-err').textContent = err.message; }).then(done);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('signin').hidden) closeSignIn();
    if (!$('invite').hidden) closeInvite();
    if (!$('entry').hidden) closeEntry();
    if (!$('mapsheet').hidden) closeMap();
    if (!$('docsheet').hidden) closeDocSheet();
    if (!$('resultsheet').hidden) closeResult();
    closeMenus();
  });

  /* ── Inviting people, for an admin ── */
  function openInvite() {
    $('iv-err').textContent = ''; $('iv-say').textContent = 'Each gets an email from Help A Brother Out with the site\'s link and your note.';
    $('invite').hidden = false;
    $('iv-emails').focus();
  }
  function closeInvite() { $('invite').hidden = true; }
  $('iv-cancel').addEventListener('click', closeInvite);
  $('invite').addEventListener('click', function (e) { if (e.target === $('invite')) closeInvite(); });
  $('invite-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('iv-err').textContent = '';
    act($('iv-go'), 'Sending…', function () { return api('invite', { emails: $('iv-emails').value, note: $('iv-note').value }); }, function (d) {
      return 'Invitations sent: ' + d.sent + '.';
    }).then(function (d) {
      $('iv-emails').value = '';
      $('iv-say').textContent = 'Sent to ' + d.sent + (d.sent === 1 ? ' address.' : ' addresses.') +
        (d.members.length ? ' Already signed in before: ' + d.members.join(', ') + '.' : '') + ' Add more, or Close.';
    }, function (err) { $('iv-err').textContent = err.message; });
  });

  /* ── The calendar ── */
  // A guide's steps this person may see now (|S9-U31): an admin viewing as a member sees a member's steps only.
  function guideSteps(g) {
    return g.steps.filter(function (s) { return s.who === 'member' || (s.who === 'archivist' && canRecord()) || (s.who === 'admin' && isAdmin()); });
  }
  function drawPills(foot) {
    foot.textContent = '';
    var go = spotted(el('a', 'chip-link', 'Explore Montgomery Area Watersheds'), 'watersheds-pill');
    go.href = '#/watersheds';
    foot.appendChild(go);
    if (state.token) { var lib = spotted(el('a', 'chip-link docs-chip', 'Documents library'), 'documents-pill'); lib.href = '#/documents'; foot.appendChild(lib); }
    (state.token ? state.guides || [] : []).forEach(function (g) {
      if (!guideSteps(g).length) return;
      var a = spotted(el('a', 'chip-link guide-chip', g.name + ' guide'), 'guide-pill');
      a.href = '#/guide/' + encodeURIComponent(g.name);
      foot.appendChild(a);
    });
  }
  // A step's words: a line starting "- " is a point in a list; nothing from the Sheet is read as HTML.
  function guideText(box, text) {
    var list = null;
    String(text || '').split('\n').forEach(function (line) {
      line = line.trim();
      if (!line) { list = null; return; }
      if (/^[-•] /.test(line)) {
        if (!list) { list = el('ul'); box.appendChild(list); }
        list.appendChild(el('li', null, line.slice(2)));
      } else { list = null; box.appendChild(el('p', null, line)); }
    });
  }
  // The named spots and actions a guide's row may use (|M1794): the list on the guide's page, for an admin.
  var GUIDE_SPOTS = [['calendar', 'The calendar'], ['pills', 'The pills under the calendar'], ['guide-pill', 'A guide\'s pill'],
    ['documents-pill', 'Documents library'], ['watersheds-pill', 'Explore Montgomery Area Watersheds'], ['coming-up', 'Coming up'],
    ['account', 'Your name and Sign out, at the top'], ['read-agenda', 'Read in an agenda, on the calendar'], ['agenda-paste', 'Where an agenda is pasted'],
    ['item', 'An agenda item\'s card'], ['item-result', 'An item\'s result'],
    ['item-map', 'An item\'s 🗺️'], ['item-more', 'An item\'s ⋯'], ['menu-result', 'Record result, in ⋯'], ['menu-live', 'Report live, in ⋯'],
    ['live', 'An item\'s Reporting live section'], ['live-note', 'A note'], ['live-add', 'Add a note'], ['live-time', 'A note\'s day and time'],
    ['live-post', 'Post'], ['live-change', 'Change, under a note'], ['live-remove', 'Remove, under a note'],
    ['session-times', 'The sessions and their times, in the meeting\'s heading'], ['meeting-notes', 'Meeting notes, in the meeting\'s heading'],
    ['speakers', 'The speaker buttons over a note'], ['add-item', 'Add an item not on the agenda, in Meeting notes'],
    ['opening-line', 'A line of the opening in the heading, like the prayer'], ['opening', 'A card of the opening, like the minutes'],
    ['note-starter', 'A button in Meeting notes that starts a note, like the Mayor\'s message'],
    ['cases', 'Cases we\'re following, on the calendar'], ['new-case', 'New case'], ['menu-case', 'Add to a case, in ⋯'],
    ['case-subscribe', 'Subscribe, on a case\'s page'], ['case-post', 'Posting an update, on a case\'s page'], ['case-on', 'On this case, on a case\'s page']];
  var GUIDE_ACTIONS = [['open:calendar', 'The calendar'], ['open:meeting', 'The latest meeting with an agenda'],
    ['open:item-menu', 'The first item\'s ⋯'], ['open:note-box', 'The first item\'s box for a note']];
  // A guide's page: Take the tour, then its steps to read, in order.
  function drawGuide(name) {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var g = (state.token ? state.guides || [] : []).filter(function (x) { return x.name === name; })[0], steps = g ? guideSteps(g) : [];
    var head = el('section', 'card guide');
    head.appendChild(el('h1', null, name + ' guide'));
    v.appendChild(head);
    if (!steps.length) {
      head.appendChild(el('p', 'muted', !state.token ? 'Sign in to read this guide.' : state.guides ? 'There\'s no guide by that name for you.' : 'Loading the guide…'));
      return;
    }
    var row = el('div', 'row');
    row.appendChild(button('Take the tour', 'primary', function () { startTour(g); }));
    // Preview as an archivist (|M1794): the tour without the admins' steps, not recorded as seen.
    if (isAdmin() && g.steps.some(function (s) { return s.who === 'archivist'; })) row.appendChild(button('Take it as an archivist', '', function () { startTour(g, { asArchivist: true }); }));
    head.appendChild(row);
    if (isAdmin()) {
      head.appendChild(el('p', 'muted', 'It starts by itself once for each person who may read it; after that, from its pill or here.'));
      var ref = el('details', 'guide-ref');
      ref.appendChild(el('summary', null, 'Spots and actions for the Guides tab'));
      var sp = el('ul');
      GUIDE_SPOTS.forEach(function (x) { sp.appendChild(el('li', null, x[0] + ': ' + x[1])); });
      ref.appendChild(el('p', null, 'Target, one of these (or two with | between, the first found is used):'));
      ref.appendChild(sp);
      var ac = el('ul');
      GUIDE_ACTIONS.forEach(function (x) { ac.appendChild(el('li', null, x[0] + ': ' + x[1])); });
      ref.appendChild(el('p', null, 'Action, what opens before the step:'));
      ref.appendChild(ac);
      head.appendChild(ref);
    }
    steps.forEach(function (s, i) {
      var c = el('section', 'card guide-step');
      if (s.heading) c.appendChild(el('h2', null, (i + 1) + '. ' + s.heading));
      guideText(c, s.text);
      v.appendChild(c);
    });
  }

  /* ── Reading in an agenda (|S9-P32, Dec 16): the tracker's Agenda Reader, moved onto the site with its Dec 12 fix
     (|S9-P27), for an archivist or an admin. Pasted from the City's page, read here, then added to the Agenda tab. ── */

  // A paste's formatting as text (Dec 12, 2026): one line a paragraph, and each item of a numbered list with its number
  // in front, counted from the list's own start (the City's Old Business list starts at 8).
  function agendaTextFromHtml(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var out = [], line = '';
    var BLOCK = /^(P|DIV|H[1-6]|LI|TR|TABLE|TBODY|SECTION|ARTICLE|UL|OL|BLOCKQUOTE|HEADER|FOOTER|CENTER|DL|DT|DD)$/;
    function flush(beforeChild) {
      if (beforeChild && /^\s*\d{1,3}\.\s*$/.test(line)) return;   // an item's number stays with its words
      var t = line.replace(/[ \t\u00a0]+/g, ' ').trim();
      if (t) out.push(t);
      line = '';
    }
    function walk(node) {
      if (node.nodeType === 3) { line += node.nodeValue.replace(/\s+/g, ' '); return; }
      if (node.nodeType !== 1 || /^(SCRIPT|STYLE|HEAD|TITLE)$/.test(node.tagName)) return;
      if (node.tagName === 'BR') { flush(false); return; }
      var block = BLOCK.test(node.tagName);
      if (block) flush(true);
      if (node.tagName === 'LI' && node.parentNode && node.parentNode.tagName === 'OL') {
        var n = parseInt(node.parentNode.getAttribute('start'), 10);
        if (isNaN(n)) n = 1;
        for (var s = node.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === 'LI') n++;
        line = n + '. ';
      }
      for (var c = node.firstChild; c; c = c.nextSibling) walk(c);
      if (block) flush(false);
    }
    walk(doc.body);
    flush(false);
    return out.join('\n');
  }
  // What the reader says it read: the count, and whether the numbers run 1, 2, 3…
  function agendaCountNote(parsed) {
    var nums = parsed.items.map(function (c) { return parseInt(c.item, 10); });
    var n = nums.length;
    if (!n) return 'Read no agenda items. Check what was pasted.';
    var seen = {}, twice = [], missing = [], top = Math.max.apply(null, nums);
    nums.forEach(function (x) { if (seen[x]) twice.push(x); seen[x] = true; });
    for (var i = 1; i <= top; i++) if (!seen[i]) missing.push(i);
    var said = 'Read ' + n + ' agenda item' + (n === 1 ? '' : 's') + ', numbered ' + Math.min.apply(null, nums) + ' to ' + top + '.';
    if (parsed.countedInOrder) said += ' Check the numbers against the City\'s page: they didn\'t come with the copy, so they were counted in order.';
    if (missing.length) said += ' Check the agenda: no item ' + missing.join(', ') + '.';
    if (twice.length) said += ' Check the agenda: item ' + twice.join(', ') + ' read twice.';
    return said;
  }
  // The agenda reader (|S1-U20 in the tracker): City Council, Board of Adjustment and Planning Commission agendas.
  // On the site, an item keeps only what the page shows; the tracker's priority and its stand-in words
  // ("Citywide / See Subject", "CC-Item-3") are left out.
  function parseRawAgenda(raw, body, dateStr) {
    var text = String(raw || '').replace(/\r\n/g, '\n');
    var headSample = text.substring(0, 800);
    // No item numbers at all (pasted as plain text): each line under Consent Agenda, Old Business and New Business
    // is an item, counted in order, up to Council as a Committee or Public Communications on Non-Agenda Items.
    var countedInOrder = false;
    if (!/(?:^|\n)[ \t]*(?:WITHDRAWN\s+)?(?:ITEM\s*#?\s*)?\d{1,2}[.):]\s+/i.test(text)) {
      var SECTION = /^(?:CONSENT\s+AGENDA|OLD\s+BUSINESS|NEW\s+BUSINESS|UNFINISHED\s+BUSINESS)\s*:?\s*$/i;
      var lines = text.split('\n').map(function (l) { return l.replace(/[ \t\u00a0]+/g, ' ').trim(); });
      var start = -1;
      for (var li = 0; li < lines.length; li++) if (SECTION.test(lines[li])) { start = li; break; }
      if (start !== -1) {
        var found = [];
        for (li = start; li < lines.length; li++) {
          var l = lines[li];
          if (!l || SECTION.test(l)) continue;
          if (/^(?:Council\s+as\s+a\s+Committee|Public\s+Communications\s+on\s+Non-Agenda|Adjourn)/i.test(l)) break;
          if (/^Consent\s+Agenda\s+Items\b/i.test(l) || /^\(/.test(l)) continue;   // the Consent Agenda's note
          found.push((found.length + 1) + '. ' + l);
        }
        if (found.length) { text = found.join('\n'); countedInOrder = true; }
      }
    }
    if (/\bCITY\s+COUNCIL\b|\bCOUNCIL\s+CHAMBERS\b|\bREGULAR\s+COUNCIL\b|\bCOUNCILOR\b/i.test(headSample)) body = 'City Council';
    else if (/\bBOARD\s+OF\s+ADJUSTMENT\b/i.test(headSample)) body = 'Board of Adjustment';
    else if (/\bPLANNING\s+COMMISSION\b/i.test(headSample)) body = 'Planning Commission';
    var months = { january: '01', february: '02', march: '03', april: '04', may: '05', june: '06', july: '07', august: '08', september: '09', october: '10', november: '11', december: '12' };
    var mDate = headSample.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(20\d{2})\b/i);
    if (mDate) dateStr = mDate[3] + '-' + months[mDate[1].toLowerCase()] + '-' + ('0' + mDate[2]).slice(-2);
    var rawBlocks = text.split(/(?:\n|^)(?=\s*(?:(?:WITHDRAWN\s+)?(?:ITEM\s*#?\s*)?\d{1,2}[.):]\s+|(?:Ordinance|Resolution)\s+(?:No\.?\s*)?[\w-]+))/i);
    var items = [];
    rawBlocks.forEach(function (blk) {
      var cleanBlk = blk.trim();
      if (!cleanBlk) return;
      var mNum = cleanBlk.match(/^(?:WITHDRAWN\s+)?(?:ITEM\s*#?\s*)?(\d{1,2})[.):]\s+([\s\S]+)/i);
      var isOrdRes = /^(?:Ordinance|Resolution)\s+(?:No\.?\s*)?[\w-]+/i.test(cleanBlk);
      if (!mNum && !isOrdRes) return;
      var itemNum = mNum ? mNum[1] : String(items.length + 1);
      var bodyText = mNum ? mNum[2].trim() : cleanBlk;
      // An item ends at the next heading, or at the closing lines (Dec 12, 2026).
      bodyText = bodyText.split(/\n\s*(?:ADJOURNMENT|PUBLIC\s+COMMENT\s+PERIOD|COMMUNICATIONS|PUBLIC\s+COMMUNICATIONS|MAYOR.?S\s+MESSAGE|COUNCIL\s+AS\s+A\s+COMMITTEE|CONSENT\s+AGENDA|OLD\s+BUSINESS|NEW\s+BUSINESS|UNFINISHED\s+BUSINESS)\b/i)[0].trim();
      var oneLine = bodyText.replace(/\s+/g, ' ').trim();
      if (oneLine.length < 12) return;
      var caseMatch = oneLine.match(/\b((?:BD|DP|RZ)-\d{4}-\d+(?:-\d+)?)\b/i) || oneLine.match(/\b((?:Ordinance|Resolution)\s+(?:No\.?\s*)?\d[\w-]*)\b/i);
      var presMatch = bodyText.match(/PRESENTED\s+BY:\s*([^\n]+)/i) || oneLine.match(/sponsored\s+by\s+(?:Councilor\s+|Councilmember\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
      var repMatch = bodyText.match(/REPRESENTING:\s*([^\n]+)/i) || oneLine.match(/(?:by\s+and\s+between|application\s+of|request\s+of|for\s+applicant|for\s+entity)\s+([^,.;]+)/i);
      var subjMatch = bodyText.match(/SUBJECT:\s*([\s\S]+)/i);
      var subject = (subjMatch ? subjMatch[1] : oneLine).replace(/\s+/g, ' ').trim();
      var addrMatch = subject.match(/(?:located\s+at|property\s+at|premises\s+at|at\s+location|known\s+as|doing\s+business\s+at|d\/b\/a\s+[^,]+\s+at)\s+([^,.;]+?)(?=\s+in\s+an?\b|\s+from\s+an?\b|,|\.|$)/i) ||
                      subject.match(/\b(\d{2,5}\s+(?:[NSEW]\.?\s+)?[A-Z0-9][a-zA-Z0-9\s]{2,28}\s+(?:Street|St|Avenue|Ave|Boulevard|Blvd|Road|Rd|Drive|Dr|Highway|Hwy|Lane|Ln|Court|Ct|Parkway|Pkwy|Place|Pl|Circle|Cir|Way))\b/i);
      var zoningMatch = subject.match(/\b((?:M-1-Q|M-1|M-3|FH|AGR-1|AGR-2|T4-R|T4-O|T-5|B-2-Q|B-2|B-3|O-1|R-\d+-[a-zA-Z]+|INST|PUD)[^.,;]*?(?:Zoning\s+Districts?|District)?)/i);
      items.push({
        item: itemNum,
        caseId: caseMatch ? caseMatch[1].replace(/\s+/g, ' ') : '',
        address: addrMatch ? addrMatch[1].trim() : '',
        zoning: zoningMatch ? zoningMatch[1].trim() : '',
        presentedBy: presMatch ? presMatch[1].trim() : '',
        representing: repMatch ? repMatch[1].trim() : '',
        subject: subject.substring(0, 3000)
      });
    });
    return { body: body, date: dateStr, countedInOrder: countedInOrder, items: items };
  }
  // The page: paste, Read it, see what was read, Add.
  function drawReader() {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var card = el('section', 'card reader');
    card.appendChild(el('h1', null, 'Read in an agenda'));
    v.appendChild(card);
    if (!canRecord()) { card.appendChild(el('p', 'muted', state.token && !state.me ? 'Loading…' : 'Only an archivist or an admin can read in an agenda.')); return; }
    card.appendChild(el('p', null, 'On the City\'s page, copy the agenda from its title to the end, and paste it here. Its numbered lists come with it.'));
    var ta = spotted(el('textarea'), 'agenda-paste'); ta.rows = 10; ta.placeholder = 'Paste the agenda here'; ta.setAttribute('aria-label', 'The agenda, pasted');
    // A paste keeps its list numbers (|S9-P27): read from its formatting, when it has any.
    ta.addEventListener('paste', function (e) {
      var html = e.clipboardData && e.clipboardData.getData('text/html');
      if (!html || !/<li[\s>]/i.test(html)) return;   // no list in it: the browser pastes it as it is
      var text = agendaTextFromHtml(html), a = ta.selectionStart, b = ta.selectionEnd;
      if (!text) return;
      e.preventDefault();
      ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
      ta.selectionStart = ta.selectionEnd = a + text.length;
    });
    card.appendChild(ta);
    var row = el('div', 'row reader-meta'), sel = el('select'), day = el('input');
    sel.setAttribute('aria-label', 'The body');
    Object.keys(BODIES).forEach(function (b) { var o = el('option', null, b); o.value = b; sel.appendChild(o); });
    day.type = 'date'; day.setAttribute('aria-label', 'The meeting\'s date');
    row.appendChild(sel); row.appendChild(day);
    var read = button('Read it', 'primary', function () { show(parseRawAgenda(ta.value, sel.value, day.value)); });
    row.appendChild(read);
    card.appendChild(row);
    var out = el('div', 'reader-out');
    card.appendChild(out);
    function show(parsed) {
      out.textContent = '';
      sel.value = parsed.body; if (parsed.date) day.value = parsed.date;
      var say = el('p', 'reader-note', agendaCountNote(parsed));
      out.appendChild(say);
      if (!parsed.items.length) return;
      if (!day.value) { out.appendChild(el('p', 'err', 'Give the meeting\'s date: it wasn\'t in what was pasted.')); }
      var had = (state.meetings || []).filter(function (m) { return m.body === sel.value && m.date === day.value; })[0];
      if (had && had.items) out.appendChild(el('p', 'muted', 'The ' + sel.value + ' on ' + shortDay(day.value) + ' already has ' + had.items + ' item' + (had.items === 1 ? '' : 's') + '. Those numbers are kept as they are, with their comments and results; only new numbers are added.'));
      var list = el('ol', 'reader-items');
      parsed.items.forEach(function (it) {
        var li = el('li');
        li.appendChild(el('strong', null, 'Item ' + it.item + (it.caseId ? ' · ' + it.caseId : '') + (it.address ? ' · ' + it.address : '')));
        li.appendChild(el('span', 'muted', ' ' + (it.subject.length > 220 ? it.subject.slice(0, 220) + '…' : it.subject)));
        list.appendChild(li);
      });
      out.appendChild(list);
      var go = button('Add ' + parsed.items.length + ' item' + (parsed.items.length === 1 ? '' : 's') + ' to the ' + sel.value, 'primary', function () {
        act(go, 'Adding…', function () { return api('addAgenda', { body: sel.value, date: day.value, items: parsed.items }); }, null).then(function (d) {
          state.meetings = null;
          toast(d.kept ? 'Added ' + d.added + '; ' + d.kept + ' were there already.' : 'Added ' + d.added + ' item' + (d.added === 1 ? '' : 's') + '.');
          location.hash = '#/m/' + day.value + '/' + BODIES[sel.value].slug;
        }, function () {});
      });
      out.appendChild(go);
    }
    if (isAdmin()) {
      var tr = el('section', 'card');
      tr.appendChild(el('h2', null, 'From the tracker'));
      tr.appendChild(el('p', 'muted', 'Until the Deploy, the live site still reads your tracker. Anything added there since the copy can be brought in here, once.'));
      var bring = button('Bring in from the tracker', '', function () {
        act(bring, 'Bringing in…', function () { return api('agendaFromTracker'); }, null).then(function (d) {
          state.meetings = null;
          toast(d.added ? 'Brought in ' + d.added + ' item' + (d.added === 1 ? '' : 's') + '.' : 'Nothing new in the tracker.');
        }, function () {});
      });
      tr.appendChild(bring);
      v.appendChild(tr);
    }
  }

  /* ── Guided tours (|S9-U31): Coalition Builder's pattern from MoCiSN (|M1794). The page dims, a spotlight sits on the real
     control the step names, and a card says what it's for. A step whose spot isn't on the screen shows in the middle. ── */
  var tour = null;
  // The first spot by that name that's on the page and has a size; "a|b" tries a, then b.
  function spot(name) {
    var names = String(name || '').split('|');
    for (var i = 0; i < names.length; i++) {
      var n = names[i].trim().replace(/[^a-z0-9-]/gi, '');
      if (!n) continue;
      var all = document.querySelectorAll('[data-guide="' + n + '"]');
      for (var j = 0; j < all.length; j++) { var r = all[j].getBoundingClientRect(); if (r.width || r.height) return all[j]; }
    }
    return null;
  }
  function waitFor(test, ms) {
    return new Promise(function (ok) { var t0 = Date.now(); (function poll() { var v = test(); if (v || Date.now() - t0 >= ms) ok(v); else setTimeout(poll, 100); })(); });
  }
  // The latest meeting with an agenda, today's or before; or else the next.
  function latestMeeting() {
    var today = iso(new Date()), ms = (state.meetings || []).filter(function (x) { return x.body !== 'Event' && x.items > 0; });
    var past = ms.filter(function (x) { return x.date <= today; });
    return past.length ? past[past.length - 1] : ms[0] || null;
  }
  function tourAction(action) {
    var a = String(action || '').trim();
    if (a === 'open:calendar') {
      if (!spot('calendar')) location.hash = '#/';
      return waitFor(function () { return spot('calendar'); }, 6000);
    }
    if (a !== 'open:meeting' && a !== 'open:item-menu' && a !== 'open:note-box') return Promise.resolve();
    var ready = spot('item') ? Promise.resolve() : (state.meetings ? Promise.resolve() : api('meetings').then(function (d) { state.meetings = d.meetings; }))
      .then(function () { var m = latestMeeting(); if (m) location.hash = hrefOf(m); return waitFor(function () { return spot('item'); }, 8000); });
    return ready.then(function () {
      if (a === 'open:meeting') { closeMenus(); return; }
      if (a === 'open:note-box' && spot('live-time')) return;
      var more = spot('item-more');
      if (more && more.getAttribute('aria-expanded') !== 'true') more.click();
      if (a === 'open:note-box') {
        var rl = spot('menu-live');
        if (rl) { rl.click(); if (tour) tour.openedBox = true; }
        return waitFor(function () { return spot('live-time'); }, 1500);
      }
    });
  }
  function startTour(g, opts) {
    endTour(true);
    var asArch = !!(opts && opts.asArchivist);
    var steps = asArch ? g.steps.filter(function (s) { return s.who !== 'admin'; }) : guideSteps(g);
    if (!steps.length) return;
    var root = el('div', 'tour'), hole = el('div', 'tour-hole'), card = el('div', 'tour-card');
    root.id = 'tour';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', g.name + ' guide');
    root.appendChild(hole); root.appendChild(card);
    root.addEventListener('click', function (e) { e.stopPropagation(); });   // the page's own taps (a menu closing) wait for the tour
    document.body.appendChild(root);
    tour = { g: g, steps: steps, i: 0, record: !asArch, openedBox: false, el: root, hole: hole, card: card, target: null, n: 0 };
    showStep();
  }
  function showStep() {
    var t = tour;
    if (!t) return;
    var s = t.steps[t.i], n = ++t.n;
    t.placed = false;
    t.el.classList.add('busy');
    // A step that has to open something first (the agenda, loading) says so on the dimmed page, not a blank wait (|C1389).
    var waitSay = setTimeout(function () { if (tour === t && t.n === n) drawWaiting(s); }, 250);
    tourAction(s.action).then(function () { return s.target ? waitFor(function () { return spot(s.target); }, 1500) : null; }).then(function (target) {
      clearTimeout(waitSay);
      if (tour !== t || t.n !== n) return;
      t.target = target || null;
      drawStep(s);
      t.el.classList.remove('busy'); t.el.classList.remove('waiting');
      placeTour();
      setTimeout(placeTour, 80);
    });
  }
  function drawWaiting(s) {
    var t = tour, c = t.card;
    c.textContent = '';
    var x = button('✕', 'small tour-x', function () { endTour(false, 'Skipped'); });
    x.setAttribute('aria-label', 'Close the guide');
    c.appendChild(x);
    c.appendChild(el('p', 'tour-count', t.g.name + ' guide · ' + (t.i + 1) + ' / ' + t.steps.length));
    if (s.heading) c.appendChild(el('h2', null, s.heading));
    c.appendChild(el('p', 'tour-wait', /^open:(meeting|item-menu|note-box)$/.test(s.action) ? 'Opening the meeting…' : s.action === 'open:calendar' ? 'Opening the calendar…' : 'One moment…'));
    t.target = null;
    t.el.classList.remove('busy'); t.el.classList.add('waiting');
    placeTour();
  }
  function drawStep(s) {
    var t = tour, c = t.card, last = t.i === t.steps.length - 1;
    c.textContent = '';
    var x = button('✕', 'small tour-x', function () { endTour(false, 'Skipped'); });
    x.setAttribute('aria-label', 'Close the guide');
    c.appendChild(x);
    c.appendChild(el('p', 'tour-count', t.g.name + ' guide · ' + (t.i + 1) + ' / ' + t.steps.length));
    if (s.heading) c.appendChild(el('h2', null, s.heading));
    guideText(c, s.text);
    var row = el('div', 'tour-row');
    row.appendChild(t.i ? button('Back', 'small', function () { t.i--; showStep(); }) : button('Skip', 'small', function () { endTour(false, 'Skipped'); }));
    var next = button(last ? 'Done' : 'Next', 'small primary', function () { if (last) endTour(false, 'Finished'); else { t.i++; showStep(); } });
    row.appendChild(next);
    c.appendChild(row);
    try { next.focus({ preventScroll: true }); } catch (e) { next.focus(); }
  }
  // Where the card goes (|C1389): where it covers nothing it points at, however long its words. Below the spot, above it, or
  // beside it, whichever has room for the card as tall as its words make it. With room nowhere, the page first moves the spot
  // so the two fit; a spot taller than the room left is lit only from its top, with the card under the lit part.
  function placeTour() {
    var t = tour;
    if (!t) return;
    var M = 12, G = 12, P = 6, vw = document.documentElement.clientWidth, vh = window.innerHeight, card = t.card, hole = t.hole;
    var r = t.target && document.contains(t.target) ? t.target.getBoundingClientRect() : null;
    t.el.classList.toggle('centred', !r);
    card.style.maxHeight = '';
    var cw = card.offsetWidth, ch = card.offsetHeight, left, top;
    if (!r) {
      card.style.left = Math.round((vw - cw) / 2) + 'px'; card.style.top = Math.round(Math.max(M, (vh - ch) / 2)) + 'px';
      return;
    }
    var below = function (x) { return x.bottom + P + G + ch <= vh - M; }, above = function (x) { return x.top - P - G - ch >= M; };
    var right = function (x) { return x.right + P + G + cw <= vw - M; }, leftSide = function (x) { return x.left - P - G - cw >= M; };
    var onScreen = function (x) { return x.top - P >= 0 && x.bottom + P <= vh; };
    if (!t.placed) {   // once a step: bring the spot on screen, and make room for the card when there's none
      t.placed = true;
      if (!onScreen(r) || !(below(r) || above(r) || right(r) || leftSide(r))) {
        var pair = r.height + 2 * P + G + ch;
        var want = pair + 2 * M <= vh ? (vh - pair) / 2 + P : M + P;   // the spot and the card centred together, or the spot at the top
        window.scrollBy(0, r.top - want);
        r = t.target.getBoundingClientRect();
      }
    }
    var holeH = r.height + 2 * P, mid = function () { return Math.min(Math.max(M, r.left + r.width / 2 - cw / 2), vw - cw - M); };
    if (below(r)) { left = mid(); top = r.bottom + P + G; }
    else if (above(r)) { left = mid(); top = r.top - P - G - ch; }
    else if (right(r)) { left = r.right + P + G; top = Math.min(Math.max(M, r.top - P), vh - ch - M); }
    else if (leftSide(r)) { left = r.left - P - G - cw; top = Math.min(Math.max(M, r.top - P), vh - ch - M); }
    else {
      // The spot is taller than the room the card leaves: light its top part, and put the card under it. A card that would
      // leave almost nothing lit gives up some height and scrolls inside instead.
      var ht = r.top - P;
      if (vh - M - ch - G - Math.max(M, ht) < 80) { card.style.maxHeight = Math.round(vh * 0.45) + 'px'; ch = card.offsetHeight; }
      holeH = Math.max(40, vh - M - ch - G - ht);
      left = mid(); top = ht + holeH + G;
    }
    hole.style.left = (r.left - P) + 'px'; hole.style.top = (r.top - P) + 'px'; hole.style.width = (r.width + 2 * P) + 'px'; hole.style.height = holeH + 'px';
    card.style.left = Math.round(left) + 'px'; card.style.top = Math.round(top) + 'px';
  }
  window.addEventListener('resize', placeTour);
  window.addEventListener('scroll', placeTour, true);
  document.addEventListener('keydown', function (e) {
    if (!tour) return;
    if (e.key === 'Escape') endTour(false, 'Skipped');
  });
  // Ends the tour. Finished or skipped is kept for this person (|M1794), so it doesn't start by itself again.
  function endTour(quiet, outcome) {
    var t = tour;
    if (!t) return;
    tour = null;
    t.el.remove();
    closeMenus();
    if (t.openedBox) { var cancel = spot('live-cancel'); if (cancel) cancel.click(); }
    if (quiet || !t.record) return;
    t.g.seen = true; if (t.g.outcome !== 'Finished') t.g.outcome = outcome;
    api('guideSeen', { guide: t.g.name, outcome: outcome }).then(function (d) { if (d && d.guides) state.guides = d.guides; }, function () {});
  }
  // A guide this person hasn't seen starts by itself, once (|M1794, |Q1069 (a)): an archivist's the first time they have the role.
  function autoTour() {
    if (tour || !state.token || !state.guides) return;
    var g = state.guides.filter(function (x) { return !x.seen && guideSteps(x).length; })[0];
    if (g) setTimeout(function () { if (!tour && state.token) startTour(g); }, 400);
  }
  function drawCalendar() {
    var v = $('view');
    v.textContent = '';
    var intro = el('section', 'card intro');
    intro.appendChild(el('h1', null, 'The City\'s meetings, item by item'));
    intro.appendChild(el('p', 'muted', 'Open a meeting to see its agenda, each item on its own, and talk about the items with your neighbours.'));
    // The calendar's switches, where its legend was (|Q1159, |Q1164 (a)): Local government, Coalition events and Grants, each with
    // its colours, all on at first; a phone remembers what its person turns off.
    var legend = spotted(el('div', 'legend switches'), 'calendar-switches');
    LAYERS.forEach(function (l) {
      var sw = button('', 'small toggle switch', function () {
        var off = layersOff(), i = off.indexOf(l[0]);
        if (i === -1) off.push(l[0]); else off.splice(i, 1);
        store('set', 'mcew-cal-off', JSON.stringify(off));
        drawSwitches(legend); if (redrawCal) redrawCal();
      });
      sw.dataset.layer = l[0];
      (l[0] === 'gov' ? Object.keys(BODIES).map(function (b) { return BODIES[b]; }) : [l[0] === 'coal' ? EV : GR]).forEach(function (b) { sw.appendChild(el('span', 'tag ' + b.cls, b.abbr)); });
      sw.appendChild(document.createTextNode(' ' + l[1]));
      legend.appendChild(sw);
    });
    legend.appendChild(el('p', 'switch-hint', 'Tap one to show or hide it on the calendar.'));
    drawSwitches(legend);
    intro.appendChild(legend);
    if (canRecord()) {
      var add = el('div', 'row');
      if (isAdmin()) add.appendChild(button('Add to the calendar', 'small', function () { openEntry(null); }));
      // Reading an agenda in, on the site (|S9-P32): for an archivist or an admin.
      var rd = spotted(el('a', 'btn small', 'Read in an agenda'), 'read-agenda'); rd.href = '#/agenda';
      add.appendChild(rd);
      intro.appendChild(add);
    }
    v.appendChild(intro);
    var cal = spotted(el('section', 'card'), 'calendar'), list = spotted(el('section', 'card'), 'coming-up');
    // Cases we're following (|S10-U3): between the pills and Coming up, with the same rows.
    var cs = spotted(el('section', 'card cases'), 'cases');
    cs.hidden = true;
    // Grants we're following (|M1911): below Recently, the same rows.
    var gs = spotted(el('section', 'card grants'), 'grants');
    gs.hidden = true;
    // The pills, between the calendar and Coming up (|S9-U31, Dec 16): the watershed explorer (|S9-U21), the Documents library
    // for members, and a guide for each one this person may read (the Guides tab in the community Sheet).
    var foot = spotted(el('div', 'explore'), 'pills');
    foot.id = 'pills';
    drawPills(foot);
    v.appendChild(cal); v.appendChild(foot); v.appendChild(cs); v.appendChild(list); v.appendChild(gs);
    cal.appendChild(el('p', 'muted', 'Loading the meetings…'));
    var redrawCal = null;
    // The meetings and the cases come in one answer, kept for the next time the calendar is drawn, so the cases draw with the
    // meetings, not after them (your note, Dec 23). Coming back, both draw at once from what's kept, and the cases are asked
    // for again quietly and put in place when they come.
    var fresh = !state.meetings || !state.cases;
    // While the first answer comes, the screen dims with what it's doing (your note, Dec 23), as a press does (|S0-U40).
    var liftCal = fresh ? cover('Loading the calendar…') : function () {};
    var got = !fresh ? Promise.resolve([state.meetings, state.cases]) :
      api('meetings').then(function (d) { liftCal(); state.meetings = d.meetings; state.cases = d.cases || null; return [d.meetings, state.cases]; },
        function (err) { liftCal(); throw err; });
    var gotCases = got.then(function (r) {
      if (r[1]) { drawCases(cs, r[1]); drawGrants(gs, r[1]); } else { cs.remove(); gs.remove(); }
      if (!fresh) api('cases').then(function (d) { state.cases = d; if (cs.isConnected) { drawCases(cs, d); drawGrants(gs, d); } }, function () {});
      return r[1];
    });
    Promise.all([got.then(function (r) { return r[0]; }), gotCases]).then(function (r) {
      if (!state.month) {
        var t = new Date();
        state.month = new Date(t.getFullYear(), t.getMonth(), 1);
      }
      // The grants' deadlines and important dates, on the calendar with the meetings (|Q1163 (a)).
      var all = r[0].concat(((r[1] && r[1].grantDates) || []).map(function (gd) { return { date: gd.date, body: 'Grant', id: gd.id, title: gd.title, what: gd.what }; }))
        .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
      redrawCal = function () { var off = layersOff(), ms = all.filter(function (x) { return off.indexOf(layerOf(x)) === -1; }); drawMonth(cal, ms); drawComing(list, ms); };
      redrawCal();
    }, function (err) { failed(cal, err); list.remove(); });
  }
  var LAYERS = [['gov', 'Local government'], ['coal', 'Coalition events'], ['grants', 'Grants']];
  function layersOff() { try { var v = JSON.parse(store('get', 'mcew-cal-off') || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function layerOf(x) { return x.body === 'Grant' ? 'grants' : x.body === 'Event' ? 'coal' : 'gov'; }
  function drawSwitches(box) {
    var off = layersOff();
    [].forEach.call(box.querySelectorAll('.switch'), function (b) { var on = off.indexOf(b.dataset.layer) === -1; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
  }
  function drawMonth(box, ms) {
    box.textContent = '';
    var m = state.month, head = el('div', 'month-head');
    head.appendChild(button('‹', 'small', function () { state.month = new Date(m.getFullYear(), m.getMonth() - 1, 1); drawMonth(box, ms); }));
    head.appendChild(el('h2', null, MONTHS[m.getMonth()] + ' ' + m.getFullYear()));
    head.appendChild(button('›', 'small', function () { state.month = new Date(m.getFullYear(), m.getMonth() + 1, 1); drawMonth(box, ms); }));
    head.firstChild.setAttribute('aria-label', 'Last month'); head.lastChild.setAttribute('aria-label', 'Next month');
    box.appendChild(head);
    var grid = el('div', 'grid');
    ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].forEach(function (d) { grid.appendChild(el('div', 'dow', d)); });
    var first = new Date(m.getFullYear(), m.getMonth(), 1), days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate(), today = iso(new Date());
    for (var i = 0; i < first.getDay(); i++) grid.appendChild(el('div', 'day empty'));
    for (var d = 1; d <= days; d++) {
      var key = iso(new Date(m.getFullYear(), m.getMonth(), d)), cell = el('div', 'day' + (key === today ? ' today' : ''));
      cell.appendChild(el('span', 'num', String(d)));
      ms.filter(function (x) { return x.date === key; }).forEach(function (x) {
        var b = look(x), chip = button(b.abbr, 'chip ' + b.cls + (x.pending ? ' pending' : ''), function () { location.hash = hrefOf(x); });
        var says = x.body === 'Grant' ? x.title + ': ' + x.what : x.body === 'Event' ? x.title + (x.time ? ', ' + clock(x.time) : '') :
          x.body + (x.time ? ', ' + clock(x.time) : '') + ': ' + (x.pending ? 'agenda not posted yet' : x.items + ' item' + (x.items === 1 ? '' : 's'));
        chip.title = says;
        chip.setAttribute('aria-label', says + ', ' + longDay(x.date));
        cell.appendChild(chip);
      });
      grid.appendChild(cell);
    }
    box.appendChild(grid);
  }
  function meetingRow(x) {
    var b = look(x), a = el('a', 'mrow');
    a.href = hrefOf(x);
    a.appendChild(el('span', 'tag ' + b.cls, b.tag || b.abbr));
    var t = el('span', 'mtext');
    t.appendChild(el('strong', null, x.body === 'Event' || x.body === 'Grant' ? x.title : x.body));
    var bits = [shortDay(x.date)];
    if (x.time) bits.push(clock(x.time));
    if (x.body === 'Grant') bits.push(x.what);
    else if (x.body === 'Event') { if (x.place) bits.push(x.place); }
    else bits.push(x.pending ? 'agenda not posted yet' : x.items + ' item' + (x.items === 1 ? '' : 's'));
    if (x.comments) bits.push('💬 ' + x.comments);
    t.appendChild(el('span', 'muted', bits.join(' · ')));
    a.appendChild(t);
    return a;
  }
  function drawComing(box, ms) {
    box.textContent = '';
    var today = iso(new Date()), next = ms.filter(function (x) { return x.date >= today; }).slice(0, 8), past = ms.filter(function (x) { return x.date < today; }).slice(-3).reverse();
    box.appendChild(el('h2', null, 'Coming up'));
    if (!next.length) box.appendChild(el('p', 'muted', layersOff().length ? 'Nothing coming up with the calendar\'s switches as they are.' : 'No meetings on the calendar yet.'));
    next.forEach(function (x) { box.appendChild(meetingRow(x)); });
    if (past.length) {
      box.appendChild(el('h3', null, 'Recently'));
      past.forEach(function (x) { box.appendChild(meetingRow(x)); });
    }
  }

  /* ── Cases we're following (|S10-P4, round 1, Dec 23, 2026) ── */
  // The home page's list, between the pills and Coming up: each case still followed, its latest news first. A Caseworker
  // sees New case there; with no cases, nobody else sees the section.
  function drawCases(box, d) {
    box.textContent = '';
    var can = canCase();
    if (!d.cases.length && !can) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(el('h2', null, 'Cases we\'re following'));
    if (!d.cases.length) box.appendChild(el('p', 'muted', 'No cases yet. Press New case to start one.'));
    d.cases.forEach(function (x) { box.appendChild(caseRow(x)); });
    if (can) {
      var row = el('div', 'row');
      row.appendChild(spotted(button('New case', 'small', function () { openCaseSheet(null, 'Case'); }), 'new-case'));
      box.appendChild(row);
    }
  }
  function caseRow(x) {
    var a = el('a', 'mrow');
    a.href = '#/c/' + x.id;
    a.appendChild(el('span', 'tag ' + CS.cls, CS.abbr));
    var t = el('span', 'mtext');
    t.appendChild(el('strong', null, x.title));
    t.appendChild(el('span', 'muted', x.updates ? 'Updated ' + shortDay(iso(new Date(x.latest))) + ' · ' + x.updates + ' update' + (x.updates === 1 ? '' : 's') : 'No updates yet'));
    a.appendChild(t);
    return a;
  }
  // Grants we're following (|M1911), below Recently: each grant still followed, with its deadline and amount; New grant for a Grant curator.
  function drawGrants(box, d) {
    box.textContent = '';
    var can = canGrant(), list = d.grants || [];
    if (!list.length && !can) { box.hidden = true; return; }
    box.hidden = false;
    box.appendChild(el('h2', null, 'Grants we\'re following'));
    if (!list.length) box.appendChild(el('p', 'muted', 'No grants yet. Press New grant to start one.'));
    list.forEach(function (x) {
      var a = el('a', 'mrow');
      a.href = '#/c/' + x.id;
      a.appendChild(el('span', 'tag ' + GR.cls, GR.tag));
      var t = el('span', 'mtext');
      t.appendChild(el('strong', null, x.title));
      t.appendChild(el('span', 'muted', [deadlineText(x.deadline, true), x.amount].filter(Boolean).join(' · ') || (x.updates ? x.updates + ' update' + (x.updates === 1 ? '' : 's') : 'No updates yet')));
      a.appendChild(t);
      box.appendChild(a);
    });
    if (can) {
      var row = el('div', 'row');
      row.appendChild(spotted(button('New grant', 'small', function () { openCaseSheet(null, 'Grant'); }), 'new-grant'));
      box.appendChild(row);
    }
  }
  function deadlineText(d, short) {
    if (d === 'Open') return 'Deadline: Open' + (short ? '' : ', it takes applications any time');
    return d ? 'Deadline: ' + (short ? shortDay(d) + ', ' + dayOf(d).getFullYear() : longDay(d)) : '';
  }
  function stamp(ms) {
    var d = new Date(ms);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  }
  // A case's own page: its few lines, Subscribe, its updates, what's on it; a Caseworker's tools and its subscribers.
  // Only the newest draw of a case's page fills it (Dec 27, 2026, your words: "two duplicate versions of the page"): on a fresh load
  // the page is drawn, then drawn again once who you are comes back, and the first answer could land after the second draw began.
  var caseDraws = 0;
  function drawCase(id, focus) {
    var v = $('view'), mine = ++caseDraws;
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var head = el('section', 'card');
    head.appendChild(el('p', 'muted', 'Loading the case…'));
    v.appendChild(head);
    var liftCase = cover('Loading the case…');
    api('case', { id: id }).then(function (d) {
      liftCase();
      if (mine !== caseDraws || !head.isConnected) return;   // a newer draw has the page now
      if (d.me) { state.me = d.me; drawWho(); }
      // Whether this person runs this one (|C1527): the backend says, by who's on it, not by role alone.
      var c = d.case, grant = c.kind === 'Grant', noun = grant ? 'grant' : 'case', can = !!d.can && !asMember, open = c.state !== 'Closed', redraw = function () { drawCase(id); };
      head.textContent = '';
      head.appendChild(el('span', 'tag ' + (grant ? GR.cls : CS.cls), grant ? GR.tag : CS.abbr));
      head.appendChild(el('h1', null, c.title));
      if (!open) head.appendChild(el('p', 'doc-wait', 'This ' + noun + ' is closed: no more updates are coming.'));
      if (grant && (c.deadline || c.amount)) {
        var facts = el('div', 'grant-facts');
        if (c.deadline) facts.appendChild(el('p', 'when', deadlineText(c.deadline)));
        if (c.amount) facts.appendChild(el('p', 'grant-amount', 'Amount: ' + c.amount));
        head.appendChild(facts);
      }
      if (c.summary) head.appendChild(el('p', 'note', c.summary));
      if (c.dockets.length) head.appendChild(el('p', 'muted', 'Docket number' + (c.dockets.length === 1 ? '' : 's') + ': ' + c.dockets.join(', ')));
      if (grant && c.dates.length) {
        head.appendChild(el('h3', null, 'Important dates'));
        var ul = el('ul', 'grant-dates');
        c.dates.forEach(function (x) { ul.appendChild(el('li', null, shortDay(x.date) + ', ' + dayOf(x.date).getFullYear() + ' · ' + x.what)); });
        head.appendChild(ul);
      }
      // Who runs it (|C1505, |Q1166 (a)): an admin puts people on it, or takes them off.
      if (c.people) {
        var rb = el('div', 'run-by');
        rb.appendChild(el('span', 'label', 'Run by '));
        if (!c.people.length) rb.appendChild(el('span', 'muted', isAdmin() ? 'the admins only, so far' : 'the admins'));
        c.people.forEach(function (p) {
          var ch = el('span', 'place', p.name + ' ');
          if (isAdmin()) {
            var xb = button('×', 'small link', function () {
              act(xb, 'Taking off…', function () { return api('assignCase', { id: id, account: p.id, on: false }); }, p.name + ' is off it.').then(redraw, function () {});
            });
            xb.setAttribute('aria-label', 'Take ' + p.name + ' off'); ch.appendChild(xb);
          }
          rb.appendChild(ch);
        });
        if (isAdmin()) {
          var sel = el('select', 'run-add'); sel.setAttribute('aria-label', 'Add someone');
          var o0 = el('option', null, (c.candidates || []).length ? 'Add someone…' : 'No ' + (grant ? 'Grant curators' : 'Caseworkers') + ' to add'); o0.value = ''; sel.appendChild(o0);
          (c.candidates || []).forEach(function (p) { var op = el('option', null, p.name); op.value = p.id; sel.appendChild(op); });
          sel.disabled = !(c.candidates || []).length;
          sel.addEventListener('change', function () {
            var who = sel.value, nm = sel.options[sel.selectedIndex].textContent;
            if (!who) return;
            var lift = cover('Adding ' + nm + '…');
            api('assignCase', { id: id, account: who }).then(function () { lift(); toast(nm + ' runs it now.'); redraw(); }, function (err) { lift(); toast(err.message, true); sel.value = ''; });
          });
          rb.appendChild(sel);
          rb.appendChild(el('p', 'hint', 'Someone needs the ' + (grant ? 'Grant curator' : 'Caseworker') + ' role in the Accounts tab to be added.'));
        }
        head.appendChild(rb);
      }
      var tools = el('div', 'row');
      if (can) {
        tools.appendChild(button('Change', 'small', function () { openCaseSheet(c); }));
        var cl = button(open ? 'Close the ' + noun : 'Reopen', 'small', function () {
          if (open && !confirm('Close this ' + noun + '? It leaves the home page, its page stays, and no more updates can be posted. You can reopen it.')) return;
          act(cl, open ? 'Closing…' : 'Reopening…', function () { return api('closeCase', { id: id, closed: open }); }, open ? 'Closed.' : 'Reopened.').then(redraw, function () {});
        });
        tools.appendChild(cl);
      }
      // Share, while it can be subscribed to (|Q1178 (a), |Q1180 (a)). Only admins see it until an admin shows it to everyone,
      // once its checks on the live site have passed (|Q1186 (a)).
      if (open && c.share && (c.shareAll || isAdmin())) tools.appendChild(button('Share', 'small share-btn', function () { openShare(c); }));
      if (open && c.share && isAdmin()) {
        var sw = button(c.shareAll ? 'Hide Share from everyone' : 'Show Share to everyone', 'small link share-all', function () {
          if (!c.shareAll && !confirm('Show Share to everyone, on every case and grant?')) return;
          act(sw, c.shareAll ? 'Hiding…' : 'Showing…', function () { return api('shareForAll', { on: !c.shareAll }); },
            c.shareAll ? 'Only admins see Share again.' : 'Everyone sees Share now.').then(redraw, function () {});
        });
        tools.appendChild(sw);
      }
      if (tools.firstChild) head.appendChild(tools);
      if (open && c.share && isAdmin() && !c.shareAll) head.appendChild(el('p', 'hint share-note', 'Only admins see Share for now.'));
      // As the title card scrolls away, a bar with the case's name stays at the top; a tap on it goes back up (|C1501).
      var bar = el('button', 'casebar'); bar.type = 'button'; bar.id = 'casebar'; bar.hidden = true;
      bar.appendChild(el('span', 'tag ' + (grant ? GR.cls : CS.cls), grant ? GR.tag : CS.abbr));
      bar.appendChild(el('span', 'casebar-title', c.title));
      bar.appendChild(el('span', 'casebar-up', '↑'));
      bar.setAttribute('aria-label', c.title + ': back to the top');
      bar.addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
      v.insertBefore(bar, v.firstChild);
      // Fixed over the page, so showing it moves nothing (|C1516); shown only once the title has scrolled under the header.
      // Worked out from where the title is, each frame it scrolls: a quick scroll back up could leave it showing at the top
      // of the page on a laptop (Dec 24), when it went by the first of several notices of the title coming and going.
      var title = head.querySelector('h1'), ticking = false;
      var place = function () {
        ticking = false;
        if (!bar.isConnected) { window.removeEventListener('scroll', onMove); window.removeEventListener('resize', onMove); return; }
        var topH = document.querySelector('.top').offsetHeight;
        bar.style.top = (topH + 6) + 'px';
        var gone = title.getBoundingClientRect().bottom <= topH;
        if (bar.hidden === gone) bar.hidden = !gone;
      };
      var onMove = function () { if (!ticking) { ticking = true; requestAnimationFrame(place); } };
      window.addEventListener('scroll', onMove, { passive: true });
      window.addEventListener('resize', onMove);
      place();
      var shared = focus === 'subscribe', sub = open ? subscribeBox(c, shared) : null;
      if (sub) v.appendChild(sub);
      v.appendChild(updatesBox(c, can, open, redraw));
      v.appendChild(talkBox(c, shared ? '' : focus));
      v.appendChild(onCaseBox(c, can, redraw));
      var docsCard = caseDocsBox(c, can, redraw);
      if (docsCard) v.appendChild(docsCard);
      if (can) v.appendChild(subscribersBox(c));
      if (shared && sub) setTimeout(function () { sub.scrollIntoView({ block: 'start' }); window.scrollBy(0, -(document.querySelector('.top').offsetHeight + 60)); }, 0);
    }, function (err) { liftCase(); if (mine === caseDraws) failed(head, err); });
  }
  // Subscribe to updates on this case (|Q1148): no account needed. Each box says why we ask (|Q1161, your words).
  function subscribeBox(c, openNow) {
    var box = spotted(el('section', 'card subscribe'), 'case-subscribe'), noun = c.kind === 'Grant' ? 'grant' : 'case';
    // Folded until it's wanted (|C1501): one button, which opens the form where it is.
    // No box is focused for you, so a phone's keyboard comes up only when you tap one (|C1517).
    var open = button('Subscribe to updates on this ' + noun, 'primary sub-open', function () { open.remove(); inner.hidden = false; });
    box.appendChild(open);
    var inner = el('div', 'sub-inner'); inner.hidden = true;
    // A shared link opens it already open (|Q1178 (a)), still with no box focused.
    if (openNow) { open.remove(); inner.hidden = false; }
    inner.appendChild(el('h2', null, 'Subscribe to updates on this ' + noun));
    inner.appendChild(el('p', 'muted', 'An email each time there\'s news on this ' + noun + '. You don\'t need an MCEW account.'));
    box.appendChild(inner);
    var form = el('form', 'sub-form'), err = el('p', 'err');
    form.noValidate = true;
    var field = function (label, type, max, why, auto) {
      var l = el('label', null, label), i = el('input');
      i.type = type; i.maxLength = max; if (auto) i.autocomplete = auto;
      l.appendChild(i);
      form.appendChild(l);
      form.appendChild(el('p', 'hint why', why));
      return i;
    };
    var email = field('Email', 'email', 120, 'For this ' + noun + '\'s updates, and to contact you about it. Nothing else.', 'email');
    var first = field('First name', 'text', 40, 'So our emails can greet you by name.', 'given-name');
    var last = field('Last name (optional)', 'text', 40, 'Only its first letter shows to the people running this ' + noun + '.', 'family-name');
    var zip = field('Zip code', 'text', 5, 'To map where interest in this ' + noun + ' comes from.', 'postal-code');
    zip.inputMode = 'numeric';
    form.appendChild(err);
    var go = button('Subscribe', 'primary', function () {});
    go.type = 'submit';
    var row = el('div', 'row'); row.appendChild(go); form.appendChild(row);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      act(go, 'Subscribing…', function () { return api('subscribe', { id: c.id, email: email.value, first: first.value, last: last.value, zip: zip.value }); }).then(function (d) {
        // The message takes the form's place in the same box, and the screen doesn't jump (|C1497): the box keeps its top where
        // it was, and the message is brought into view gently.
        // Once, with no animation, and only if the message is out of view (|C1518): nothing else moves the page.
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        inner.style.minHeight = inner.offsetHeight + 'px';
        inner.textContent = '';
        var done = el('p', 'sub-done', 'Check your email' + (d && d.from ? ': look for one from ' + d.from + ',' : ',') + ' and tap the link in it to confirm. Then you\'re subscribed.');
        inner.appendChild(done);
        // Where it often lands (Dec 30, in chat).
        inner.appendChild(el('p', 'sub-junk', 'Not in your inbox? Look in your junk or spam folder, and mark it Not spam so the updates reach you.'));
        var r = done.getBoundingClientRect(), head = document.querySelector('.top').offsetHeight + 60;
        if (r.top < head || r.bottom > innerHeight) window.scrollTo(0, window.scrollY + r.top - Math.max(head, (innerHeight - r.height) / 2));
      }, function (x) { err.textContent = x.message; });
    });
    inner.appendChild(form);
    return box;
  }
  // Its updates, newest first. A Caseworker writes one here, with Email the subscribers ticked and how many it reaches.
  /* ── Share (|Q1178 (a), |Q1179: the QR code in its menu, with Messages, Facebook, email, WhatsApp and the rest) ── */
  var shareSheet = null, qrLib = null;
  function openShare(c) {
    var noun = c.kind === 'Grant' ? 'grant' : 'case', url = c.share;
    var text = 'Follow the ' + noun + ' "' + c.title + '" on MCEW, Montgomery Civic & Enviro Watch: subscribe for email updates.';
    if (!shareSheet) {
      shareSheet = el('div', 'scrim'); shareSheet.id = 'sharesheet';
      var sh = el('div', 'sheet'), hd = el('div', 'sheet-head');
      sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-labelledby', 'sh-head');
      var h = el('h2', null, ''); h.id = 'sh-head'; hd.appendChild(h);
      var x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close';
      x.addEventListener('click', function () { shareSheet.hidden = true; });
      hd.appendChild(x); sh.appendChild(hd);
      sh.appendChild(el('p', 'muted sh-what'));
      sh.appendChild(el('div', 'sh-body'));
      shareSheet.appendChild(sh);
      shareSheet.addEventListener('click', function (e) { if (e.target === shareSheet) shareSheet.hidden = true; });
      document.body.appendChild(shareSheet);
    }
    shareSheet.querySelector('#sh-head').textContent = 'Share this ' + noun;
    shareSheet.querySelector('.sh-what').textContent = c.title;
    var body = shareSheet.querySelector('.sh-body');
    var menu = function () {
      body.textContent = '';
      var list = el('div', 'share-opts');
      list.appendChild(button('Show QR code', 'share-opt', function () { showQr(body, url, c.title, noun, menu); }));
      var link = function (label, href) {
        var a = el('a', 'btn share-opt', label); a.href = href;
        if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; } else if (preview()) a.target = '_top';
        list.appendChild(a);
      };
      var enc = encodeURIComponent;
      link('Text message', 'sms:?&body=' + enc(text + ' ' + url));
      link('Email', 'mailto:?subject=' + enc('Follow the ' + noun + ' "' + c.title + '"') + '&body=' + enc(text + '\n\n' + url));
      link('Facebook', 'https://www.facebook.com/sharer/sharer.php?u=' + enc(url));
      link('WhatsApp', 'https://wa.me/?text=' + enc(text + ' ' + url));
      link('X', 'https://twitter.com/intent/tweet?text=' + enc(text) + '&url=' + enc(url));
      var copy = button('Copy link', 'share-opt', function () {
        var done = function () { toast('Link copied.'); };
        var by = function () { box.hidden = false; box.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Copy the link from the box.', true); } };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, by); else by();
      });
      list.appendChild(copy);
      // The phone's own share menu, for every other app it has (Instagram, Nextdoor…), where the phone offers one.
      // A frame (the preview, inside Google's) can stop it opening: then a notice says so, rather than nothing happening.
      if (navigator.share) list.appendChild(button('Other apps', 'share-opt', function () {
        var no = function (e) { if (!e || e.name !== 'AbortError') toast('Your phone\'s share menu can\'t open here. Use one of the choices above.', true); };
        try { navigator.share({ title: c.title, text: text, url: url }).catch(no); } catch (e) { no(e); }
      }));
      body.appendChild(list);
      var box = el('input', 'share-link'); box.readOnly = true; box.value = url; box.hidden = true; box.setAttribute('aria-label', 'The link');
      body.appendChild(box);
      body.appendChild(el('p', 'hint', 'The link opens this ' + noun + '\'s page with Subscribe open.'));
    };
    menu();
    shareSheet.hidden = false;
  }
  // The QR library: the site's own copy (vendor/), or, in the preview, the copy already in the page.
  function loadQr() {
    if (window.qrcode) return Promise.resolve(window.qrcode);
    if (qrLib) return qrLib;
    qrLib = new Promise(function (ok, no) {
      var js = document.createElement('script'); js.src = 'vendor/qrcode-generator-1.4.4/qrcode.js';
      js.onload = function () { ok(window.qrcode); }; js.onerror = function () { qrLib = null; no(new Error('The QR code didn\'t load. Try again.')); };
      document.head.appendChild(js);
    });
    return qrLib;
  }
  // A large code for someone in front of you to scan, with the title under it, to save as a picture for a flyer.
  function showQr(body, url, title, noun, back) {
    body.textContent = '';
    body.appendChild(el('p', 'muted', 'Making the code…'));
    loadQr().then(function (qrcode) {
      var q = qrcode(0, 'M'); q.addData(url); q.make();
      var n = q.getModuleCount(), cell = 8, quiet = 4, side = (n + quiet * 2) * cell, pad = 16, lines = [];
      var cv = document.createElement('canvas'), ctx = cv.getContext('2d');
      ctx.font = '600 22px system-ui, sans-serif';
      String(title).split(/\s+/).forEach(function (w) {
        var last = lines[lines.length - 1];
        if (last !== undefined && ctx.measureText(last + ' ' + w).width <= side - pad * 2) lines[lines.length - 1] = last + ' ' + w; else lines.push(w);
      });
      lines = lines.slice(0, 3);
      cv.width = side; cv.height = side + 34 + lines.length * 28 + pad;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.fillStyle = '#000000';
      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) ctx.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
      ctx.textAlign = 'center';
      ctx.font = '400 18px system-ui, sans-serif'; ctx.fillText('Scan to follow the ' + noun + ' on MCEW', side / 2, side + 8);
      ctx.font = '600 22px system-ui, sans-serif';
      lines.forEach(function (l, i) { ctx.fillText(l, side / 2, side + 40 + i * 28); });
      cv.className = 'qr'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', 'QR code for ' + title);
      body.textContent = '';
      body.appendChild(cv);
      body.appendChild(el('p', 'hint', 'Point a phone\'s camera at it: it opens this ' + noun + '\'s page, at Subscribe. Save picture saves it with the ' + noun + '\'s name, for a flyer.'));
      var row = el('div', 'row');
      row.appendChild(button('Save picture', 'small primary', function () {
        var a = document.createElement('a'); a.href = flyer(q, title, noun, url).toDataURL('image/png'); a.download = 'MCEW ' + noun + ' flyer.png';
        document.body.appendChild(a); a.click(); a.remove();
      }));
      row.appendChild(button('Back', 'small', back));
      body.appendChild(row);
    }, function (err) { body.textContent = ''; body.appendChild(el('p', 'err', err.message)); body.appendChild(button('Back', 'small', back)); });
  }

  // The flyer Save picture makes (look B, |Q1184 (a)): MCEW's name, "FOLLOW THIS CASE", the case's name, what subscribing
  // gives you, the site, and the QR code with "Scan to subscribe"; 1200 by 630, the same look as a shared link's picture.
  function flyer(q, title, noun, url) {
    var cv = document.createElement('canvas'), x = cv.getContext('2d'), W = 1200, H = 630, L = 92, TW = 640;
    cv.width = W; cv.height = H;
    var ink = noun === 'grant' ? '#be185d' : '#0f766e', tint = noun === 'grant' ? '#fce7f3' : '#ccfbf1';
    var font = function (w, px) { x.font = w + ' ' + px + 'px Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'; };
    var wrap = function (text, width, most) {
      var lines = [];
      String(text).split(/\s+/).forEach(function (w) {
        var last = lines[lines.length - 1];
        if (last !== undefined && x.measureText(last + ' ' + w).width <= width) lines[lines.length - 1] = last + ' ' + w; else lines.push(w);
      });
      if (lines.length > most) { lines = lines.slice(0, most); var t = lines[most - 1]; while (t && x.measureText(t + '…').width > width) t = t.replace(/\s*\S+$/, ''); lines[most - 1] = t + '…'; }
      return lines;
    };
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
    x.fillStyle = ink; x.fillRect(0, 0, 28, H);
    font('800', 30); x.fillStyle = '#1f2933'; x.fillText('MCEW', L, 86);
    var bw = x.measureText('MCEW').width;
    font('400', 26); x.fillStyle = '#5f6b7a'; x.fillText('Montgomery Civic & Enviro Watch', L + bw + 12, 86);
    font('800', 26);
    var label = 'FOLLOW THIS ' + noun.toUpperCase(), pw = x.measureText(label).width + 44;
    x.fillStyle = tint; x.beginPath();
    if (x.roundRect) x.roundRect(L, 136, pw, 46, 23); else x.rect(L, 136, pw, 46);
    x.fill(); x.fillStyle = ink; x.fillText(label, L + 22, 169);
    font('800', 60); x.fillStyle = '#1f2933';
    var tl = wrap(title, TW, 3), y = 262;
    tl.forEach(function (l) { x.fillText(l, L, y); y += 67; });
    font('400', 30); x.fillStyle = '#5f6b7a';
    wrap('Get an email each time there\'s news. No account needed.', TW, 2).forEach(function (l) { x.fillText(l, L, y + 6); y += 36; });
    font('400', 26); x.fillText(String(url).replace(/^https?:\/\//, '').replace(/\/f\/.*$/, ''), L, 578);
    var n = q.getModuleCount(), cell = Math.floor(276 / (n + 8)), side = (n + 8) * cell, qx = 822 + Math.floor((300 - side) / 2), qy = 146 + Math.floor((300 - side) / 2);
    x.strokeStyle = '#d9dee5'; x.lineWidth = 2; x.strokeRect(822, 146, 300, 300);
    x.fillStyle = '#000000';
    for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) x.fillRect(qx + (k + 4) * cell, qy + (r + 4) * cell, cell, cell);
    font('700', 26); x.fillStyle = ink; x.textAlign = 'center'; x.fillText('Scan to subscribe', 972, 486); x.textAlign = 'left';
    return cv;
  }

  // Comments and questions (|M1953, |Q1173 (a)): an agenda item's comments, on the page, under the key cs|K…. Members read and
  // write them (|Q1174 (a), |Q1175 (a)); signed out, how many there are. A link to one (#/c/K…/C…) opens the page at it.
  function talkBox(c, focus) {
    var box = el('section', 'card case-talk');
    box.appendChild(el('h2', null, 'Comments and questions'));
    if (!state.token && c.comments) box.appendChild(el('p', 'muted', c.comments + ' comment' + (c.comments === 1 ? '' : 's') + ' so far.'));
    var thread = el('div', 'thread');
    box.appendChild(thread);
    if (focus) state.focus = focus;
    loadThread(thread, 'cs|' + c.id, null);
    return box;
  }
  function updatesBox(c, can, open, redraw) {
    var box = el('section', 'card updates');
    box.appendChild(el('h2', null, 'Updates'));
    if (can && open) {
      var comp = spotted(el('div', 'composer case-composer'), 'case-post'), ta = el('textarea'), n = c.subscribers ? c.subscribers.subscribed : 0;
      ta.rows = 3; ta.maxLength = 3000; ta.placeholder = 'What\'s new on this ' + (c.kind === 'Grant' ? 'grant' : 'case'); ta.setAttribute('aria-label', 'The update');
      var lab = el('label', 'check'), tick = el('input');
      tick.type = 'checkbox'; tick.checked = true;
      lab.appendChild(tick); lab.appendChild(document.createTextNode(' Email the subscribers (' + n + ')'));
      var post = button('Post', 'small primary', function () {
        var text = ta.value;
        act(post, 'Posting…', function () { return api('postUpdate', { id: c.id, text: text, email: tick.checked }); }, function (d) {
          return d.stopped || (d.meant ? 'Posted, and emailed to ' + d.sent + ' of ' + d.meant + '.' : 'Posted.');
        }).then(redraw, function () {});
      });
      comp.appendChild(formatBar(ta)); comp.appendChild(ta); comp.appendChild(lab);
      var pr = el('div', 'row'); pr.appendChild(post); comp.appendChild(pr);
      box.appendChild(comp);
    }
    if (!c.updates.length) box.appendChild(el('p', 'muted', 'No updates yet.'));
    // The newest of all, update or follow-up: the one Send the rest is for.
    var newest = null;
    c.updates.forEach(function (u) { [u].concat(u.followUps || []).forEach(function (x) { if (!newest || x.at > newest.at) newest = x; }); });
    var n = c.subscribers ? c.subscribers.subscribed : 0;
    var one = function (u, follow) {
      var r = el('div', follow ? 'update follow-up' : 'update');
      r.appendChild(el('p', 'when', (follow ? 'Follow-up · ' : '') + stamp(u.at)));
      r.appendChild(formatted(u.text));
      if (u.changed) r.appendChild(el('p', 'muted', 'Changed ' + stamp(u.changed)));
      if (!can) return r;
      var said = u.emailed ? 'Emailed to ' + u.sent + ' of ' + u.meant + (u.by ? ' · posted by ' + u.by : '') : 'Not emailed' + (u.by ? ' · posted by ' + u.by : '');
      r.appendChild(el('p', 'muted', said));
      // Change and Remove (|C1501): on the page only; an email already sent isn't sent again.
      var ua = el('div', 'c-acts');
      ua.appendChild(button('Change', 'small link', function () {
        var ed = el('div', 'composer'), ta2 = el('textarea'), sv = button('Save', 'small primary', function () {
          act(sv, 'Saving…', function () { return api('editUpdate', { id: c.id, update: u.id, text: ta2.value }); }, 'Changed on the page' + (u.emailed ? ': the email already sent stays as it was.' : '.')).then(redraw, function () {});
        });
        ta2.rows = 4; ta2.maxLength = 3000; ta2.value = u.text; ta2.setAttribute('aria-label', 'The update');
        ed.appendChild(formatBar(ta2)); ed.appendChild(ta2);
        var er = el('div', 'row'); er.appendChild(sv); er.appendChild(button('Cancel', 'small', redraw)); ed.appendChild(er);
        if (u.emailed) ed.appendChild(el('p', 'hint', 'This changes the page only. The email already sent stays as it was.'));
        ua.replaceWith(ed); ta2.focus({ preventScroll: true });
      }));
      var rmU = button('Remove', 'small link', function () {
        if (!confirm('Remove this ' + (follow ? 'follow-up' : 'update') + ' from the page?' + (!follow && u.followUps && u.followUps.length ? ' Its follow-ups go with it.' : '') + (u.emailed ? ' The email already sent stays sent.' : ''))) return;
        act(rmU, 'Removing…', function () { return api('removeUpdate', { id: c.id, update: u.id }); }, 'Removed from the page.').then(redraw, function () {});
      });
      ua.appendChild(rmU);
      // A follow-up (|Q1171 (a)): under its update, for everyone, emailed like any update.
      if (!follow && open) ua.appendChild(button('Follow up', 'small link', function () {
        var fc = el('div', 'composer follow-composer'), ta3 = el('textarea');
        ta3.rows = 3; ta3.maxLength = 3000; ta3.placeholder = 'What\'s happened since'; ta3.setAttribute('aria-label', 'The follow-up');
        var lab3 = el('label', 'check'), tick3 = el('input'); tick3.type = 'checkbox'; tick3.checked = true;
        lab3.appendChild(tick3); lab3.appendChild(document.createTextNode(' Email the subscribers (' + n + ')'));
        var pf = button('Post the follow-up', 'small primary', function () {
          act(pf, 'Posting…', function () { return api('postUpdate', { id: c.id, parent: u.id, text: ta3.value, email: tick3.checked }); }, function (d) {
            return d.stopped || (d.meant ? 'Posted, and emailed to ' + d.sent + ' of ' + d.meant + '.' : 'Posted.');
          }).then(redraw, function () {});
        });
        fc.appendChild(formatBar(ta3)); fc.appendChild(ta3); fc.appendChild(lab3);
        var fr = el('div', 'row'); fr.appendChild(pf); fr.appendChild(button('Cancel', 'small', redraw)); fc.appendChild(fr);
        ua.replaceWith(fc); ta3.focus({ preventScroll: true });
      }));
      r.appendChild(ua);
      if (newest && u.id === newest.id && u.emailed && u.sent < u.meant) {
        var rest = button('Send the rest', 'small', function () {
          act(rest, 'Sending…', function () { return api('sendRest', { id: c.id }); }, function (d) { return d.stopped || 'Sent: ' + d.sent + ' of ' + d.meant + '.'; }).then(redraw, function () {});
        });
        var rr = el('div', 'row'); rr.appendChild(rest); r.appendChild(rr);
      }
      return r;
    };
    c.updates.forEach(function (u) {
      var r = one(u, false);
      (u.followUps || []).forEach(function (f) { r.appendChild(one(f, true)); });
      box.appendChild(r);
    });
    return box;
  }
  // Its documents, in a card of their own (Dec 27, 2026, your words: "It should be its own section/card"): who runs it adds one
  // right here, in the Library's own sheet, and it goes on this case too.
  function caseDocsBox(c, can, redraw) {
    var noun = c.kind === 'Grant' ? 'grant' : 'case';
    if (!can && !c.docs.length && !c.docsHidden) return null;
    var box = spotted(el('section', 'card case-docs'), 'case-docs');
    box.appendChild(el('h2', null, 'Documents'));
    if (!c.docs.length && !c.docsHidden && !(c.docsWaiting || []).length) box.appendChild(el('p', 'muted', 'None on this ' + noun + ' yet.'));
    var takeOff = function (t, b) {
      if (!confirm('Take this off the ' + noun + '?')) return;
      act(b, 'Taking off…', function () { return api('untagCase', { id: c.id, target: t }); }, 'Taken off.').then(redraw, function () {});
    };
    c.docs.forEach(function (x) {
      var r = el('div', 'doc'), body = el('div', 'doc-body');
      r.appendChild(docThumb(x));
      r.appendChild(body);
      var t = el('a', 'doc-title', x.title); t.href = x.url; t.target = '_blank'; t.rel = 'noopener';
      body.appendChild(t);
      body.appendChild(el('p', 'muted doc-meta', [kindOf(x.name), sizeOf(x.size), 'shared by ' + x.by].join(' · ')));
      // On it by itself, from one of its agenda items (|C1507): marked with the item, a link to it; members only.
      if (x.fromItem) {
        var fi = el('p', 'doc-via'), fb = BODIES[x.fromItem.body], fa = el('a', null, (fb ? fb.abbr : x.fromItem.body) + ' ' + shortDay(x.fromItem.date) + ' · Item ' + x.fromItem.item);
        fa.href = itemHref({ date: x.fromItem.date, body: x.fromItem.body, key: x.fromItem.key });
        fi.appendChild(document.createTextNode('From its agenda item, ')); fi.appendChild(fa);
        body.appendChild(fi);
      }
      if (x.note) body.appendChild(el('p', 'doc-note', x.note));
      if (can && x.target) {
        var acts = el('div', 'c-acts');
        // Public on this page (|Q1155): anyone opening the case sees it; elsewhere, members only, as always.
        var pub = button(x.public ? 'Public on this page: on' : 'Public on this page: off', 'small toggle' + (x.public ? ' on' : ''), function () {
          act(pub, 'Saving…', function () { return api('docPublic', { id: c.id, doc: x.id, on: !x.public }); }, x.public ? 'Members only now.' : 'Public on this page now.').then(redraw, function () {});
        });
        pub.setAttribute('aria-pressed', x.public ? 'true' : 'false');
        acts.appendChild(pub);
        var off = button('Take off', 'small link', function () { takeOff(x.target, off); });
        acts.appendChild(off);
        body.appendChild(acts);
      } else if (x.public && !state.token) body.appendChild(el('p', 'muted doc-meta', 'Public on this page'));
      box.appendChild(r);
    });
    // Dec 27, 2026: who runs it adds a document right here, in the Library's own sheet, and it goes on this case too.
    // One that's waiting for an admin's approval says so, to them only.
    if ((c.docsWaiting || []).length) box.appendChild(el('p', 'muted docs-waiting', 'Waiting for an admin to approve: ' + c.docsWaiting.join(', ') + '. It shows here once approved.'));
    if (can) {
      var addDoc = el('div', 'row');
      addDoc.appendChild(button('Add a document', 'small', function () {
        openDocSheet({ mode: 'share', places: ['library'], caseId: c.id, caseTitle: c.title }, redraw);
      }));
      box.appendChild(addDoc);
    }
    if (c.docsHidden) {
      var p = el('p', 'muted', c.docsHidden + ' document' + (c.docsHidden === 1 ? '' : 's') + ' on this ' + noun + ' for members. ');
      var si = button('Sign in to see ' + (c.docsHidden === 1 ? 'it' : 'them'), 'small link', function () { openSignIn(); });
      p.appendChild(si);
      box.appendChild(p);
    }
    return box;
  }
  // What's on the case, by date: agenda items (with their meetings and results) and events. Its documents have their own card.
  function onCaseBox(c, can, redraw) {
    var noun = c.kind === 'Grant' ? 'grant' : 'case', box = spotted(el('section', 'card on-case'), 'case-on');
    box.appendChild(el('h2', null, 'On this ' + noun));
    if (!c.dated.length) box.appendChild(el('p', 'muted', can ? 'Nothing yet. Use ' + addLabel() + ' in an agenda item\'s ⋯ or on an event\'s page.' : 'Nothing yet.'));
    var takeOff = function (t, b) {
      if (!confirm('Take this off the ' + noun + '?')) return;
      act(b, 'Taking off…', function () { return api('untagCase', { id: c.id, target: t }); }, 'Taken off.').then(redraw, function () {});
    };
    c.dated.forEach(function (x) {
      var wrap = el('div', 'on-row'), a = el('a', 'mrow');
      if (x.kind === 'item') {
        var b = BODIES[x.body];
        a.href = itemHref({ date: x.date, body: x.body, key: x.key });
        a.appendChild(el('span', 'tag ' + (b ? b.cls : ''), b ? b.abbr : x.body));
        var t = el('span', 'mtext');
        t.appendChild(el('strong', null, shortDay(x.date) + ' · Item ' + x.item + (x.caseId ? ' · ' + x.caseId : '')));
        if (x.subject) t.appendChild(el('span', 'muted', x.subject));
        if (x.outcome) t.appendChild(el('span', 'on-result ' + resultClass(x.outcome), x.outcome + (x.vote ? ' · ' + x.vote : '')));
        a.appendChild(t);
      } else {
        a.href = '#/e/' + x.id;
        a.appendChild(el('span', 'tag ' + EV.cls, EV.abbr));
        var te = el('span', 'mtext');
        te.appendChild(el('strong', null, x.title));
        te.appendChild(el('span', 'muted', [shortDay(x.date), x.time ? clock(x.time) : '', x.place].filter(Boolean).join(' · ')));
        a.appendChild(te);
      }
      wrap.appendChild(a);
      if (can) {
        var off = button('Take off', 'small link', function () { takeOff(x.target, off); });
        if (x.auto) off.title = 'On this case by its docket number';
        wrap.appendChild(off);
      }
      box.appendChild(wrap);
    });
    return box;
  }
  // A Caseworker's view of who's subscribed (|Q1157): first name and last initial, zip code, and a count by zip code.
  function subscribersBox(c) {
    var s = c.subscribers, box = el('section', 'card subscribers');
    box.appendChild(el('h2', null, 'Subscribers'));
    box.appendChild(el('p', 'muted', s.subscribed + ' subscribed' + (s.waiting ? ' · ' + s.waiting + ' waiting to confirm' : '')));
    if (s.byZip.length) {
      var chips = el('div', 'chips');
      s.byZip.forEach(function (z) { chips.appendChild(el('span', 'place', z.zip + ': ' + z.n)); });
      box.appendChild(chips);
    }
    if (s.list.length) {
      var ul = el('ul', 'sub-list');
      s.list.forEach(function (x) { ul.appendChild(el('li', null, x.name + (x.zip ? ' · ' + x.zip : ''))); });
      box.appendChild(ul);
    }
    box.appendChild(el('p', 'hint', 'Their emails are in the community Sheet\'s Subscribers tab, for the admins.'));
    return box;
  }
  // The confirm link and the Unsubscribe link from an email: one tap, then what it did. Asked once a load: the page can be
  // drawn more than once as it opens, and a confirm link works once (Dec 30), so a second draw shows the first answer.
  var subLinkAsked = {};
  function drawSubLink(kind, tok) {
    var v = $('view');
    v.textContent = '';
    var c = el('section', 'card');
    c.appendChild(el('p', 'muted', kind === 'confirm' ? 'Confirming…' : 'Unsubscribing…'));
    v.appendChild(c);
    var asked = subLinkAsked[kind + tok] = subLinkAsked[kind + tok] || api(kind === 'confirm' ? 'confirmSub' : 'unsubscribe', { sub: tok });
    asked.then(function (d) {
      var grant = d.kind === 'Grant', noun = grant ? 'grant' : 'case';
      c.textContent = '';
      c.appendChild(el('span', 'tag ' + (grant ? GR.cls : CS.cls), grant ? GR.tag : CS.abbr));
      // A confirm link works once (Dec 30, in chat): again, it says so; after unsubscribing, it subscribes no one.
      var used = kind === 'confirm' && d.used, ok = kind === 'confirm' && !used;
      c.appendChild(el('h1', null, used ? 'This link was used already' : ok ? (d.already ? 'You\'re already subscribed' : 'You\'re subscribed') : 'You\'re unsubscribed'));
      c.appendChild(el('p', null, used ? 'You\'ve unsubscribed from ' + d.title + ' since. To get its updates again, subscribe on its page.'
        : ok ? 'You\'ll get an email each time there\'s news on ' + d.title + '.' : 'No more emails will come about ' + d.title + '.'));
      var a = el('a', 'btn small', ok ? 'Go to the ' + noun : 'Go to the ' + noun + ', to subscribe again'); a.href = '#/c/' + d.id;
      var row = el('div', 'row'); row.appendChild(a); c.appendChild(row);
    }, function (err) { failed(c, err); });
  }
  // Add to a case (|S10-P4): from an item's ⋯, an event's page or a document. Each case still followed, with Add or Take off.
  var chooser = null;
  function openCaseChooser(target, label) {
    if (!chooser) {
      chooser = el('div', 'scrim'); chooser.id = 'casechooser';
      var sh = el('div', 'sheet'), hd = el('div', 'sheet-head');
      sh.setAttribute('role', 'dialog');
      hd.appendChild(el('h2', 'cc-head', 'Add to a case'));
      var x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close';
      x.addEventListener('click', function () { chooser.hidden = true; });
      hd.appendChild(x); sh.appendChild(hd);
      sh.appendChild(el('p', 'muted cc-what'));
      sh.appendChild(el('div', 'cc-list'));
      chooser.appendChild(sh);
      chooser.addEventListener('click', function (e) { if (e.target === chooser) chooser.hidden = true; });
      document.body.appendChild(chooser);
    }
    var list = chooser.querySelector('.cc-list');
    chooser.querySelector('.cc-head').textContent = addLabel();
    chooser.querySelector('.cc-what').textContent = label;
    list.textContent = '';
    list.appendChild(el('p', 'muted', 'Loading the cases…'));
    chooser.hidden = false;
    var draw = function () {
      api('cases', { target: target }).then(function (d) {
        list.textContent = '';
        // The cases for a Caseworker, the grants for a Grant curator; both, under their names, for someone who runs both.
        var groups = [];
        // Only the ones this person runs (|Q1166 (a)): the backend marks those with on.
        var runs = function (list) { return (list || []).filter(function (c) { return 'on' in c; }); };
        if (canCase()) groups.push(['Cases', runs(d.cases), 'No cases of yours yet.']);
        if (canGrant()) groups.push(['Grants', runs(d.grants), 'No grants of yours yet.']);
        groups.forEach(function (gp) {
        if (groups.length > 1) list.appendChild(el('h3', 'cc-group', gp[0]));
        if (!gp[1].length) list.appendChild(el('p', 'muted', gp[2]));
        gp[1].forEach(function (c) {
          var r = el('div', 'cc-row');
          var ct = el('span', 'cc-title', (c.on ? '✓ ' : '') + c.title);
          if (c.auto) ct.appendChild(el('span', 'muted cc-auto', 'On it by its docket number'));   // no second copy (|C1507)
          r.appendChild(ct);
          var b = button(c.on ? 'Take off' : 'Add', 'small' + (c.on ? '' : ' primary'), function () {
            act(b, c.on ? 'Taking off…' : 'Adding…', function () { return api(c.on ? 'untagCase' : 'tagCase', { id: c.id, target: target }); }, c.on ? 'Taken off ' + c.title + '.' : 'Added to ' + c.title + '.').then(draw, function () {});
          });
          r.appendChild(b);
          list.appendChild(r);
        });
        });
        var row = el('div', 'row');
        if (canCase()) row.appendChild(button('New case', 'small', function () { chooser.hidden = true; openCaseSheet(null, 'Case'); }));
        if (canGrant()) row.appendChild(button('New grant', 'small', function () { chooser.hidden = true; openCaseSheet(null, 'Grant'); }));
        list.appendChild(row);
      }, function (err) { failed(list, err); });
    };
    draw();
  }
  // New case, or Change: a title, a few lines, and its agenda items. The Caseworker browses or searches the agenda and picks
  // items, rather than knowing docket numbers (your words, Dec 23): an item's docket number comes with it, so later items with
  // the same number join the case by themselves; one with none is put on the case as it is. A number not on any agenda yet
  // can still be added from the search box.
  var caseSheet = null, cp = { dockets: [], items: {}, body: '', list: null, kind: 'Case' };
  // A grant's sheet (round 2) adds its deadline (a date, or Open), its amount or award range, and its important dates.
  function openCaseSheet(c, kind) {
    if (!caseSheet) {
      caseSheet = el('div', 'scrim'); caseSheet.id = 'casesheet';
      var f = el('form', 'sheet wide'); f.noValidate = true;
      var hd = el('div', 'sheet-head');
      hd.appendChild(el('h2', 'cs-head'));
      var x = el('button', 'x', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.title = 'Close';
      x.addEventListener('click', function () { caseSheet.hidden = true; });
      hd.appendChild(x); f.appendChild(hd);
      var lt = el('label', null, 'Title'), ti = el('input', 'cs-title'); ti.maxLength = 120; lt.appendChild(ti); f.appendChild(lt);
      var ls = el('label', null, 'A few lines on what it is'), su = el('textarea', 'cs-summary'); su.rows = 3; su.maxLength = 1500; ls.appendChild(su); f.appendChild(ls);
      var gf = el('div', 'cs-grant');
      var ld = el('label', null, 'Deadline'), dl = el('input', 'cs-deadline'); dl.type = 'date'; ld.appendChild(dl); gf.appendChild(ld);
      var lo = el('label', 'check'), op = el('input', 'cs-open'); op.type = 'checkbox';
      op.addEventListener('change', function () { dl.disabled = op.checked; if (op.checked) dl.value = ''; });
      lo.appendChild(op); lo.appendChild(document.createTextNode(' Open: it takes applications any time')); gf.appendChild(lo);
      var la = el('label', null, 'Amount or award range (optional)'), am = el('input', 'cs-amount'); am.maxLength = 80; am.placeholder = '$5,000 to $25,000'; la.appendChild(am); gf.appendChild(la);
      gf.appendChild(el('p', 'label', 'Important dates (optional)'));
      gf.appendChild(el('div', 'cs-dates'));
      gf.appendChild(button('Add a date', 'small', function () { addDateRow({ date: '', what: '' }); }));
      gf.appendChild(el('p', 'hint', 'They show on this grant\'s page, and on the calendar when its Grants switch is on.'));
      f.appendChild(gf);
      var pick = el('div', 'places-box cs-pick');
      pick.appendChild(el('p', 'label', 'Its agenda items'));
      pick.appendChild(el('div', 'chips cs-chosen'));
      pick.appendChild(el('p', 'hint', 'Tap items below to put them on the case. An item\'s docket number comes with it: later agenda items with the same number show on the case by themselves.'));
      var bodies = el('div', 'chips cs-bodies');
      [['', 'All'], ['City Council', 'City Council'], ['Planning Commission', 'Planning Commission'], ['Board of Adjustment', 'Board of Adjustment']].forEach(function (o) {
        var bb = button(o[1], 'small toggle', function () { cp.body = o[0]; drawPick(); });
        bb.dataset.body = o[0];
        bodies.appendChild(bb);
      });
      pick.appendChild(bodies);
      var q = el('input', 'cs-q'); q.type = 'search'; q.placeholder = 'Search by words, address, item or docket number'; q.setAttribute('aria-label', 'Search the agenda'); q.autocomplete = 'off';
      q.addEventListener('input', function () { drawPick(); });
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.preventDefault(); });
      pick.appendChild(q);
      pick.appendChild(el('p', 'muted cs-count'));
      pick.appendChild(el('ul', 'results cs-results'));
      f.appendChild(pick);
      f.appendChild(el('p', 'err cs-err'));
      var row = el('div', 'row'), save = button('Save', 'primary', function () {}); save.type = 'submit';
      row.appendChild(save); row.appendChild(button('Cancel', '', function () { caseSheet.hidden = true; }));
      f.appendChild(row);
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var id = caseSheet.dataset.id || '';
        caseSheet.querySelector('.cs-err').textContent = '';
        var body = { id: id, kind: cp.kind, title: ti.value, summary: su.value, dockets: cp.dockets.join(', '), items: Object.keys(cp.items) };
        if (cp.kind === 'Grant') {
          body.deadline = op.checked ? 'Open' : dl.value; body.amount = am.value;
          body.dates = [].map.call(caseSheet.querySelectorAll('.cs-date'), function (r) { return { date: r.querySelector('input[type=date]').value, what: r.querySelector('.cs-what').value }; })
            .filter(function (x) { return x.date || x.what.trim(); });
        }
        act(save, 'Saving…', function () { return api('saveCase', body); }, id ? 'Saved.' : cp.kind === 'Grant' ? 'Grant made.' : 'Case made.').then(function (d) {
          caseSheet.hidden = true;
          if (location.hash === '#/c/' + d.id) route(); else location.hash = '#/c/' + d.id;
        }, function (err) { caseSheet.querySelector('.cs-err').textContent = err.message; });
      });
      caseSheet.appendChild(f);
      caseSheet.addEventListener('click', function (e) { if (e.target === caseSheet) caseSheet.hidden = true; });
      document.body.appendChild(caseSheet);
    }
    cp.kind = c ? c.kind || 'Case' : kind === 'Grant' ? 'Grant' : 'Case';
    var grant = cp.kind === 'Grant';
    caseSheet.dataset.id = c ? c.id : '';
    caseSheet.querySelector('.cs-head').textContent = c ? 'Change the ' + (grant ? 'grant' : 'case') : grant ? 'New grant' : 'New case';
    caseSheet.querySelector('.cs-title').value = c ? c.title : '';
    caseSheet.querySelector('.cs-summary').value = c ? c.summary : '';
    // What the few lines should say (|C1507).
    caseSheet.querySelector('.cs-summary').placeholder = grant ? 'What it funds, who can apply, and what\'s next.' : 'What\'s at stake, where, and what\'s next.';
    caseSheet.querySelector('.cs-grant').hidden = !grant;
    var dlIn = caseSheet.querySelector('.cs-deadline'), opIn = caseSheet.querySelector('.cs-open');
    opIn.checked = !!(c && c.deadline === 'Open'); dlIn.disabled = opIn.checked; dlIn.value = c && /^\d/.test(c.deadline || '') ? c.deadline : '';
    caseSheet.querySelector('.cs-amount').value = c ? c.amount || '' : '';
    caseSheet.querySelector('.cs-dates').textContent = '';
    ((c && c.dates) || []).forEach(addDateRow);
    caseSheet.querySelector('.cs-pick .label').textContent = grant ? 'Its agenda items (optional)' : 'Its agenda items';
    caseSheet.querySelector('.cs-q').value = '';
    caseSheet.querySelector('.cs-err').textContent = '';
    cp.dockets = c ? c.dockets.slice() : []; cp.items = {}; cp.body = '';
    caseSheet.hidden = false;
    drawPick();
    if (!cp.list) api('items').then(function (d) { cp.list = d.items; drawPick(); }, function (err) { caseSheet.querySelector('.cs-count').textContent = err.message; });
  }
  // One important date of a grant: its day and what it is, with × to take it off.
  function addDateRow(x) {
    var r = el('div', 'cs-date'), d = el('input'), w = el('input', 'cs-what');
    d.type = 'date'; d.value = x.date || ''; d.setAttribute('aria-label', 'The date');
    w.maxLength = 80; w.placeholder = 'What it is: Letter of intent due'; w.value = x.what || ''; w.setAttribute('aria-label', 'What it is');
    var xb = button('×', 'small link', function () { r.remove(); }); xb.setAttribute('aria-label', 'Take off this date');
    r.appendChild(d); r.appendChild(w); r.appendChild(xb);
    caseSheet.querySelector('.cs-dates').appendChild(r);
  }
  function docketOf(x) { return String(x.caseId || '').trim().toUpperCase(); }
  function pickLabel(x) { var b = BODIES[x.body]; return (b ? b.abbr : x.body) + ' ' + shortDay(x.date) + ' · Item ' + x.item; }
  function picked(x) { var d = docketOf(x); return d ? cp.dockets.indexOf(d) !== -1 : !!cp.items[x.key]; }
  function togglePick(x) {
    var d = docketOf(x);
    if (d) { if (cp.dockets.indexOf(d) === -1) cp.dockets.push(d); else cp.dockets = cp.dockets.filter(function (y) { return y !== d; }); }
    else if (cp.items[x.key]) delete cp.items[x.key]; else cp.items[x.key] = x;
    drawPick();
  }
  // The chosen items (as their docket numbers), then the agenda to pick from: the newest 40 for the body chosen, or every match.
  function drawPick() {
    var sh = caseSheet, chosen = sh.querySelector('.cs-chosen'), out = sh.querySelector('.cs-results'), count = sh.querySelector('.cs-count');
    var words = sh.querySelector('.cs-q').value.trim().toLowerCase();
    chosen.textContent = '';
    if (!cp.dockets.length && !Object.keys(cp.items).length) chosen.appendChild(el('span', 'muted', 'None yet.'));
    var chip = function (label, off) {
      var ch = el('span', 'place');
      ch.appendChild(document.createTextNode(label + ' '));
      var xb = button('×', 'small link', off); xb.setAttribute('aria-label', 'Take off ' + label);
      ch.appendChild(xb); chosen.appendChild(ch);
    };
    cp.dockets.forEach(function (d) {
      var it = (cp.list || []).filter(function (x) { return docketOf(x) === d; })[0];
      chip(d + (it && it.address ? ' · ' + it.address : ''), function () { cp.dockets = cp.dockets.filter(function (y) { return y !== d; }); drawPick(); });
    });
    Object.keys(cp.items).forEach(function (k) { chip(pickLabel(cp.items[k]), function () { delete cp.items[k]; drawPick(); }); });
    [].forEach.call(sh.querySelectorAll('.cs-bodies .btn'), function (b) { var on = b.dataset.body === cp.body; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    out.textContent = '';
    if (!cp.list) { count.textContent = 'Loading the agenda…'; return; }
    var hits = cp.list.filter(function (x) {
      if (cp.body && x.body !== cp.body) return false;
      return !words || [x.body, BODIES[x.body] ? BODIES[x.body].abbr : '', shortDay(x.date), x.date, 'item ' + x.item, x.caseId, x.subject, x.address].join(' ').toLowerCase().indexOf(words) !== -1;
    });
    var shown = words ? hits.slice(0, 60) : hits.slice(0, 40);
    count.textContent = words ? (hits.length ? hits.length + ' match' + (hits.length === 1 ? '' : 'es') + (hits.length > shown.length ? ', the newest ' + shown.length + ' shown' : '') + '.' : 'No agenda item matches.') :
      'The newest ' + shown.length + (cp.body ? ' at the ' + cp.body : '') + '. Search to find older ones.';
    shown.forEach(function (x) {
      var li = el('li'), on = picked(x);
      var b = button((on ? '✓ ' : '') + pickLabel(x) + (x.caseId ? ' · ' + x.caseId : '') + (x.subject ? ': ' + x.subject : ''), 'small link' + (on ? ' on' : ''), function () { togglePick(x); });
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      li.appendChild(b); out.appendChild(li);
    });
    // A docket number that isn't on any agenda yet: typed in the search box, and added as it is.
    var typed = sh.querySelector('.cs-q').value.trim().toUpperCase();
    if (words && !hits.length && /^[A-Z0-9][A-Z0-9-]{3,39}$/.test(typed) && /\d/.test(typed) && cp.dockets.indexOf(typed) === -1) {
      var li2 = el('li');
      li2.appendChild(button('Add ' + typed + ' as a docket number', 'small', function () { cp.dockets.push(typed); sh.querySelector('.cs-q').value = ''; drawPick(); }));
      out.appendChild(li2);
    }
  }

  /* ── A meeting: its agenda, item by item ── */
  // `focus` (from a report email's link): {item, comment}: that item's comments open, the comment shown.
  function drawMeeting(date, body, focus) {
    var v = $('view'), b = BODIES[body];
    v.textContent = '';
    state.meet = null;
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var head = el('section', 'card');
    head.appendChild(el('span', 'tag ' + (b ? b.cls : ''), body));
    head.appendChild(el('h1', null, longDay(date)));
    v.appendChild(head);
    var items = el('div', 'items');
    items.appendChild(el('p', 'muted', 'Loading the agenda…'));
    v.appendChild(items);
    api('meeting', { date: date, body: body }).then(function (d) {
      if (d.me) { state.me = d.me; drawWho(); }   // its role too, for Record result (Dec 12, 2026)
      items.textContent = '';
      if (d.entry && d.entry.time) head.appendChild(el('p', 'when', clock(d.entry.time)));
      if (d.entry && d.entry.note) head.appendChild(el('p', 'note', d.entry.note));
      head.appendChild(el('p', 'muted', d.pending ? 'The agenda isn\'t posted yet. Its items show here once it is.' :
        d.items.length + ' item' + (d.items.length === 1 ? '' : 's') + ' on the agenda.'));
      if (isAdmin()) {
        var row = el('div', 'row');
        row.appendChild(button(d.entry ? 'Change' : 'Add a time or note', 'small', function () {
          openEntry(d.entry || { kind: body, date: date, time: '', note: '' });
        }));
        head.appendChild(row);
      }
      // The meeting's own, for members (|S9-P30): in its heading, its sessions and its Meeting notes (|Q1071 (a), |C1400).
      // Unless the page was drawn again meanwhile: then this answer is for a page no longer there.
      if (d.own && items.parentNode) {
        state.meet = { date: date, body: body, setup: d.own.setup, times: d.own.times };
        meetingHead(head, d.own, date, body);
        // A part of the opening kept as a Card (the minutes, |Q1075 (a)): a card of its own before item 1, with an item's tools.
        if (!d.pending) d.own.opening.forEach(function (o) {
          if (o.kept === 'card') items.appendChild(itemCard(Object.assign({ date: date, body: body }, o)));
        });
      }
      // A report email's link opens the item's comments at the comment; the explorer's link only shows the item.
      var want = focus && focus.item ? date + '|' + body + '|' + focus.item : '', found = null;
      d.items.forEach(function (it) {
        if (it.key === want && focus.comment) { state.open[it.key] = true; state.focus = focus.comment; }
        var card = itemCard(it);
        if (it.key === want) found = card;
        items.appendChild(card);
      });
      if (want && !found) toast('That item isn\'t on this agenda now.', true);
      if (found) { found.scrollIntoView({ block: 'start' }); if (!focus.comment) found.classList.add('flash'); }
    }, function (err) { failed(items, err); });
  }
  /* ── The meeting's own (|S9-P30): settings from the Meeting setup tab, filled in by hand (|Q1062 (a)) ── */

  // Round 2 (Dec 18): in the meeting's heading, not a card of its own above the agenda (|Q1071 (a), |C1400). Its sessions' times,
  // then one line, Meeting notes, that opens to its notes about the whole meeting and, for an archivist or an admin, Add an item
  // not on the agenda. The opening (prayer, pledge, minutes, the Mayor's message) waits for our talk on it (|Q1072).
  function meetingHead(head, own, date, body) {
    var rec = canRecord(), timed = Object.keys(own.times).length, notes = own.meeting.live.length;
    if (rec || timed) {
      var ses = spotted(el('div', 'sessions'), 'session-times');
      head.appendChild(ses);
      drawSessions(ses, date, body);
    }
    // The opening (Dec 22, your |Q1073 to |Q1077): each part as the Meeting setup tab keeps it. A Line in the heading (the prayer),
    // a Card before item 1 (the minutes, drawn with the items), a Note's button in Meeting notes (the Mayor's message); Left out, nothing.
    own.opening.forEach(function (o) { if (o.kept === 'line') openingLine(head, o, date, body); });
    var starters = own.opening.filter(function (o) { return o.kept === 'note'; }).map(function (o) { return o.title; });
    if (!rec && !notes) return;
    var wrap = spotted(el('div', 'meeting-notes'), 'meeting-notes'), panel = el('div', 'meeting-panel');
    panel.hidden = true;
    var say = function () { return 'Meeting notes' + (notes ? ' (' + notes + ')' : '') + (panel.hidden ? ' ▸' : ' ▾'); };
    var tg = button('', 'small link meeting-toggle', function () {
      panel.hidden = !panel.hidden; tg.textContent = say(); tg.setAttribute('aria-expanded', String(!panel.hidden));
    });
    tg.textContent = say(); tg.setAttribute('aria-expanded', 'false');
    wrap.appendChild(tg); wrap.appendChild(panel);
    head.appendChild(wrap);
    panel.appendChild(liveBox(Object.assign({ date: date, body: body }, own.meeting), { always: true, starters: starters }).el);
    if (rec) {
      var addRow = el('div', 'add-item');
      var ab = spotted(button('Add an item not on the agenda', 'small', function () {
        addRow.textContent = '';
        var ta = el('textarea'); ta.rows = 3; ta.maxLength = 3000; ta.placeholder = 'What it is, as it was put to the meeting'; ta.setAttribute('aria-label', 'The item');
        var r = el('div', 'row');
        var go = button('Add the item', 'small primary', function () {
          act(go, 'Adding…', function () { return api('addMeetingItem', { date: date, body: body, subject: ta.value }); }, 'Added to the meeting.').then(function () {
            state.meetings = null; route();
          }, function () {});
        });
        r.appendChild(go); r.appendChild(button('Cancel', 'small', function () { addRow.textContent = ''; addRow.appendChild(ab); }));
        addRow.appendChild(ta); addRow.appendChild(r);
        ta.focus();
      }), 'add-item');
      addRow.appendChild(ab);
      panel.appendChild(addRow);
    }
  }
  // A part of the opening kept as a Line (the prayer, |Q1073 (a)): who gave it, and nothing else. An archivist taps a member's
  // button, or types a guest's name and presses Save; Change puts the buttons back. It's kept as a note on the part, the latest
  // standing; a member sees the line once it's filled in.
  function openingLine(head, o, date, body) {
    var row = spotted(el('div', 'opening-line'), 'opening-line');
    head.appendChild(row);
    var latest = function () { return (o.live || []).slice().sort(function (x, y) { return x.at - y.at; }).pop(); };
    function save(name, b) {
      act(b, 'Saving…', function () { return api('addLive', { item: o.key, text: name, at: Date.now() }); }, 'Saved.').then(function (d) { o.live = d.live; draw(false); }, function () {});
    }
    function draw(editing) {
      row.textContent = '';
      var now = latest(), rec = canRecord();
      if (!now && !rec) { row.hidden = true; return; }
      row.hidden = false;
      row.appendChild(el('strong', null, o.title + ':'));
      if (now && !editing) {
        row.appendChild(el('span', 'opening-who', now.text));
        if (rec) row.appendChild(button('Change', 'small link', function () { draw(true); }));
        return;
      }
      var list = state.meet && state.meet.setup ? state.meet.setup.speakers.filter(function (x) { return x.member; }) : [];
      var btns = el('div', 'speakers opening-members');
      list.forEach(function (x) { var b = button(x.label, 'small speaker', function () { save(x.label, b); }); if (x.note) b.title = x.note; btns.appendChild(b); });
      row.appendChild(btns);
      var guest = el('input'); guest.type = 'text'; guest.maxLength = 120; guest.placeholder = 'Or a guest\'s name'; guest.setAttribute('aria-label', 'A guest\'s name');
      var r = el('div', 'row');
      var go = button('Save', 'small primary', function () { if (guest.value.trim()) save(guest.value.trim(), go); else guest.focus(); });
      r.appendChild(guest); r.appendChild(go);
      if (now) r.appendChild(button('Cancel', 'small', function () { draw(false); }));
      row.appendChild(r);
    }
    draw(false);
  }
  // Each session on a line: its name, and when it was called to order and adjourned. An archivist taps to record now,
  // and taps a time to change it or clear it.
  function drawSessions(ses, date, body) {
    var m = state.meet, rec = canRecord();
    ses.textContent = '';
    m.setup.sessions.forEach(function (x) {
      var row = el('div', 'session'), t = m.times[x.name] || { start: 0, end: 0 };
      if (!rec && !t.start) return;   // a member sees a session once it has a time
      row.appendChild(el('strong', null, x.name));
      if (rec && x.time && !t.start) row.appendChild(el('span', 'muted', 'usually ' + x.time));
      [['start', 'Called to order'], ['end', 'Adjourned']].forEach(function (p) {
        var ms = t[p[0]];
        if (ms) {
          var said = p[1] + ' ' + liveWhen(ms, date);
          if (rec) row.appendChild(button(said, 'small link', function () { editTime(ses, row, x, p, ms, date, body); }));
          else row.appendChild(el('span', 'muted', said));
        } else if (rec && (p[0] === 'start' || t.start)) {
          var b = button(p[1], 'small', function () {
            act(b, 'Saving…', function () { return api('meetingTime', { date: date, body: body, session: x.name, which: p[0] }); }, null)
              .then(function (r) { m.times = r.times; drawSessions(ses, date, body); timesChanged(); }, function () {});
          });
          row.appendChild(b);
        }
      });
      ses.appendChild(row);
    });
  }
  function editTime(ses, row, x, p, ms, date, body) {
    var m = state.meet;
    row.textContent = '';
    row.appendChild(el('strong', null, x.name + ': ' + p[1].toLowerCase()));
    var w = whenBox(ms), r = el('div', 'row');
    var done = function (d) { m.times = d.times; drawSessions(ses, date, body); timesChanged(); };
    var save = button('Save', 'small primary', function () {
      act(save, 'Saving…', function () { return api('meetingTime', { date: date, body: body, session: x.name, which: p[0], at: w.ms() }); }, null).then(done, function () {});
    });
    var clear = button('Clear', 'small', function () {
      act(clear, 'Clearing…', function () { return api('meetingTime', { date: date, body: body, session: x.name, which: p[0], clear: true }); }, null).then(done, function () {});
    });
    r.appendChild(save); r.appendChild(clear); r.appendChild(button('Cancel', 'small', function () { drawSessions(ses, date, body); }));
    row.appendChild(w); row.appendChild(r);
  }
  // A session's time changed: every note on the page says its session again, at once (one being written is left as it is).
  function timesChanged() { document.dispatchEvent(new Event('mcew-times')); }
  // A note's session, by its time (|Q1064 (a)): the latest one called to order by then and not yet adjourned.
  // Nothing when the body has a single session, as most do.
  function sessionAt(ms) {
    var m = state.meet;
    if (!m || !m.setup || m.setup.sessions.length < 2) return '';
    var best = '', from = 0;
    m.setup.sessions.forEach(function (x) {
      var t = m.times[x.name];
      if (t && t.start && t.start <= ms + 6e4 && (!t.end || ms <= t.end + 6e4) && t.start >= from) { best = x.name; from = t.start; }
    });
    return best;
  }
  // Speakers (|Q1063 (a)): a tap puts "Label: " in the note where you're typing, on a line of its own.
  function speakerRow(ta, given, spot) {
    var list = given || (state.meet && state.meet.setup ? state.meet.setup.speakers : []);
    if (!list.length) return null;
    var row = spotted(el('div', given ? 'starters' : 'speakers'), spot || 'speakers');
    list.forEach(function (x) {
      var b = button(x.label, 'small speaker', function () {
        var at = ta.selectionStart, v = ta.value, before = v.slice(0, at);
        var add = (before && !/\n$/.test(before) ? '\n' : '') + x.label + ': ';
        ta.value = before + add + v.slice(ta.selectionEnd);
        ta.selectionStart = ta.selectionEnd = at + add.length;
        ta.focus();
      });
      if (x.note) b.title = x.note;
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });   // the note keeps its place on a computer
      row.appendChild(b);
    });
    return row;
  }
  // The 🗺️'s words, for a screen reader and a long press; a draft pin, which only an admin sees, says so on the button too.
  function mapLabel(it) {
    if (!it.mapBtn) return;
    var say = it.pin === 'Draft' ? 'Map (not public yet)' : 'Map';
    it.mapBtn.textContent = it.pin === 'Draft' ? '🗺️ not public yet' : '🗺️';
    it.mapBtn.setAttribute('aria-label', say); it.mapBtn.title = say;
  }
  function itemCard(it) {
    // The meeting's own (|S9-P30): a part of its opening, or its notes, laid out like an item, with no comments or documents.
    // Its spots aren't the agenda item's, so a guide's "item" steps still find an agenda item.
    var sp = function (e, name) { return it.own ? e : spotted(e, name); };
    var c = spotted(el('article', 'card item' + (it.own ? ' own' : '')), it.own ? 'opening' : 'item');
    c.id = 'item-' + it.key.replace(/[^A-Za-z0-9]+/g, '-');
    var top = el('div', 'item-top'), added = /^A\d+$/.test(String(it.item || ''));
    top.appendChild(el('span', 'num', it.own ? it.title : added ? 'Added' : it.item ? 'Item ' + it.item : 'Item'));
    // An item that came up at the meeting (|S9-P30, your c) says so where a case number would be.
    if (added) top.appendChild(el('span', 'case added', 'Not on the published agenda'));
    else if (it.caseId) top.appendChild(el('span', 'case', it.caseId));
    // The right of the top line, kept together (|S9-U31): the result, then 🗺️ and ⋯. On a narrow phone it moves down as one, still on the right.
    var right = el('span', 'item-right'), oc = sp(el('span', 'outcome'), 'item-result');
    right.appendChild(oc);
    top.appendChild(right);
    showOutcome(oc, it);
    c.appendChild(top);
    // In the card's corner (|S9-U31, Dec 16): 🗺️, for everyone once a pin is approved and for an admin always, right on the card
    // so nobody has to find it in a menu; then ⋯, for an archivist or an admin, with Record result and Report live (your |C1350, Dec 12).
    var recorder = canRecord() && !/^ev\|/.test(it.key);
    // A Caseworker's Add to a case (|S10-P4), in the same ⋯: on an agenda item, not on the meeting's own.
    var caser = (canCase() || canGrant()) && !it.own && !/^ev\|/.test(it.key);
    var live = Array.isArray(it.live) ? liveBox(it) : null;
    var tools = el('span', 'item-tools');
    if (!it.own && (it.pin === 'Approved' || isAdmin())) {
      it.mapBtn = spotted(button('🗺️', 'small map-btn', function () { closeMenus(); openMap(it); }), 'item-map');
      mapLabel(it);
      tools.appendChild(it.mapBtn);
    }
    if (recorder || caser) {
      // A drop-down from the ⋯ in the card's corner (your |C1372, |C1376, Dec 12), closed by a tap elsewhere or Escape.
      var anchor = el('span', 'menu-anchor'), menu = el('div', 'menu'); menu.hidden = true;
      menu.setAttribute('role', 'menu');
      var closeMenu = function () { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); };
      var rb = sp(button(it.recorded ? 'Change result' : 'Record result', 'small', function () {
        closeMenu();
        openResult(it, function (d) {
          it.outcome = d.outcome; it.vote = d.vote; it.recorded = d.recorded;
          showOutcome(oc, it);
          rb.textContent = it.recorded ? 'Change result' : 'Record result';
        });
      }), 'menu-result');
      if (recorder && !/\|meeting$/.test(it.key)) menu.appendChild(rb);   // the meeting's own notes have no result
      if (recorder && live) menu.appendChild(sp(button('Report live', 'small', function () { closeMenu(); live.compose(); }), 'menu-live'));
      if (caser) menu.appendChild(spotted(button(it.cases && it.cases.length ? anotherLabel() : addLabel(), 'small', function () {
        closeMenu(); openCaseChooser('item:' + it.key, (it.item ? 'Item ' + it.item : 'This item') + (it.caseId ? ' · ' + it.caseId : '') + (it.subject ? ': ' + it.subject : ''));
      }), 'menu-case'));
      [].forEach.call(menu.children, function (b) { b.setAttribute('role', 'menuitem'); });
      var more = spotted(button('⋯', 'small more', function () {
        var open = menu.hidden;
        closeMenus();
        menu.hidden = !open; more.setAttribute('aria-expanded', String(open));
      }), it.own ? 'opening-more' : 'item-more');
      more.setAttribute('aria-label', 'More'); more.setAttribute('aria-expanded', 'false'); more.setAttribute('aria-haspopup', 'menu');
      anchor.appendChild(more); anchor.appendChild(menu);
      tools.appendChild(anchor);
    }
    if (tools.children.length) right.appendChild(tools);
    if (it.subject) c.appendChild(el('p', 'subject', it.subject));
    var facts = [it.address, it.zoning ? 'Zoning: ' + it.zoning : '', it.representing ? 'For: ' + it.representing : '', it.presentedBy ? 'Presented by: ' + it.presentedBy : ''].filter(Boolean);
    if (facts.length) c.appendChild(el('p', 'muted facts', facts.join(' · ')));
    if (it.source && /^https?:\/\//.test(it.source)) { var s = el('a', 'src', 'Source'); s.href = it.source; s.target = '_blank'; s.rel = 'noopener'; c.appendChild(s); }
    // Reporting live (your Dec 12 answer): between the item's words and its comments and documents; members only.
    if (live) c.appendChild(live.el);
    // The cases and grants it's on (|Q1169 (a)), at the foot of its words (|C1513), each a link.
    if (it.cases && it.cases.length) c.appendChild(caseChips(it.cases, 'On '));
    if (it.own) return c;
    var end = talk(c, it.key, it.reactions, it.comments);
    // Documents (|S9-P25): for members only. Signed out, the item says nothing about them.
    if (typeof it.docs === 'number') {
      var panel = el('div', 'docs'), place = 'item:' + it.key;
      panel.hidden = true;
      var db = button(docsLabel(it.docs), 'small docs-btn', function () {
        panel.hidden = !panel.hidden;
        if (!panel.hidden) loadDocs(panel, place, function (d) { db.textContent = docsLabel(d.docs.filter(function (x) { return x.state === 'Approved'; }).length); });
      });
      db.title = 'Documents'; db.setAttribute('aria-label', 'Documents');
      end.insertBefore(db, end.firstChild);
      c.insertBefore(panel, c.querySelector('.thread'));
    }
    return c;
  }
  // Reactions and 💬 under an agenda item or an event, and its comments when open.
  function talk(c, key, reactions, count) {
    var bar = el('div', 'bar');
    var reacts = el('div', 'reacts');
    drawReacts(reacts, reactions, 'i:' + key);
    bar.appendChild(reacts);
    var thread = el('div', 'thread');
    var tb = button('💬 ' + (count ? count + ' comment' + (count === 1 ? '' : 's') : 'Comment'), 'small talk', function () {
      state.open[key] = !state.open[key];
      if (state.open[key]) loadThread(thread, key, tb); else thread.textContent = '';
    });
    var end = el('div', 'bar-end');
    end.appendChild(tb);
    bar.appendChild(end);
    c.appendChild(bar);
    c.appendChild(thread);
    if (state.open[key]) loadThread(thread, key, tb);
    return end;
  }

  /* ── Another event, on its own page (|S9-P16) ── */
  function drawEvent(id, focus) {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var c = el('section', 'card item');
    c.appendChild(el('p', 'muted', 'Loading the event…'));
    v.appendChild(c);
    api('event', { id: id }).then(function (d) {
      var e = d.event;
      c.textContent = '';
      c.id = 'item-' + e.key.replace(/[^A-Za-z0-9]+/g, '-');
      c.appendChild(el('span', 'tag ' + EV.cls, EV.abbr));
      c.appendChild(el('h1', null, e.title));
      c.appendChild(el('p', 'when', longDay(e.date) + (e.time ? ' · ' + clock(e.time) : '')));
      if (e.place) c.appendChild(el('p', 'muted', e.place));
      if (e.note) c.appendChild(el('p', 'note', e.note));
      if (e.link) { var l = el('a', 'src', 'More about it'); l.href = e.link; l.target = '_blank'; l.rel = 'noopener'; c.appendChild(l); }
      // The cases and grants it's on (|C1493), each a link; then the button says Add to another.
      var on = e.cases || [];
      if (on.length) {
        var oc = el('p', 'on-cases');
        oc.appendChild(document.createTextNode('Part of '));
        on.forEach(function (x, i) {
          if (i) oc.appendChild(document.createTextNode(i === on.length - 1 ? ' and ' : ', '));
          var a = el('a', null, (x.kind === 'Grant' ? 'the grant ' : 'the case ') + x.title); a.href = '#/c/' + x.id; oc.appendChild(a);
        });
        c.appendChild(oc);
      }
      if (isAdmin() || canCase() || canGrant()) {
        var row = el('div', 'row');
        if (isAdmin()) row.appendChild(button('Change', 'small', function () { openEntry(e); }));
        if (canCase() || canGrant()) row.appendChild(button(on.length ? anotherLabel() : addLabel(), 'small', function () { openCaseChooser('ev:' + e.id, e.title + ', ' + shortDay(e.date)); }));
        c.appendChild(row);
      }
      if (focus) { state.open[e.key] = true; state.focus = focus; }
      talk(c, e.key, e.reactions, e.comments);
    }, function (err) { failed(c, err); });
  }

  /* ── Where an item is: its map (|S9-P17) ── */
  var CITY = [32.3668, -86.3000], VIEWBOX = '-86.55,32.55,-86.05,32.20';
  var mp = { map: null, layer: null, pin: null, it: null };
  var leaflet = null;
  // Leaflet from the site's own copy; the preview, which has no files beside it, names cdnjs's (window.MCEW_LEAFLET).
  function loadLeaflet() {
    if (leaflet) return leaflet;
    var from = window.MCEW_LEAFLET || 'vendor/leaflet-1.9.4/';
    leaflet = new Promise(function (ok, no) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = from + 'leaflet.css'; document.head.appendChild(css);
      var js = document.createElement('script'); js.src = from + 'leaflet.js';
      js.onload = function () { ok(window.L); }; js.onerror = function () { leaflet = null; no(new Error('The map didn\'t load. Try again.')); };
      document.head.appendChild(js);
    });
    return leaflet;
  }
  function openMap(it) {
    var admin = isAdmin();
    mp.it = it; mp.pin = null;
    $('mp-head').textContent = (it.item ? 'Item ' + it.item : 'Item') + (it.caseId ? ' · ' + it.caseId : '');
    $('mp-words').textContent = [it.subject, it.address].filter(Boolean).join('\n');
    $('mp-admin').hidden = !admin; $('mp-acts').hidden = !admin; $('mp-suggest').hidden = true;
    $('mp-dir').hidden = true; $('mp-results').textContent = ''; $('mp-q').value = ''; $('mp-shed').hidden = true;
    $('mp-say').textContent = 'Loading the map…';
    $('mapsheet').hidden = false;
    Promise.all([api('place', { item: it.key }), loadLeaflet()]).then(function (got) {
      var d = got[0], L = got[1];
      if (!mp.map) {
        mp.map = L.map('mp-map', { zoomControl: true });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(mp.map);
        mp.map.on('click', function (e) { if (isAdmin()) placePin(e.latlng.lat, e.latlng.lng); });
      }
      if (mp.layer) mp.layer.remove();
      mp.layer = L.layerGroup().addTo(mp.map);
      mp.map.invalidateSize();
      if (d.suggestion && admin) {
        L.circleMarker([d.suggestion.lat, d.suggestion.lng], { radius: 9, color: '#6d28d9', weight: 2, dashArray: '4 3', fillOpacity: 0.15 })
          .bindTooltip('Suggested', { permanent: true, direction: 'top' }).addTo(mp.layer);
      }
      $('mp-suggest').hidden = !(admin && d.suggestion);
      $('mp-suggest').onclick = function () { placePin(d.suggestion.lat, d.suggestion.lng); };
      if (d.pin) placePin(d.pin.lat, d.pin.lng, true);
      var at = d.pin || d.suggestion;
      mp.map.setView(at ? [at.lat, at.lng] : CITY, at ? 16 : 12);
      mapSay(d.state);
      pinNote(d.pin && d.state === 'Approved');
      shedsSwitch(shedsOn);
    }, function (err) { $('mp-say').textContent = err.message; });
  }
  // The note (|M1743): small, amber, in the map's top right corner, on a map that shows an approved pin.
  // It takes no taps, so a tap there still reaches the map.
  function mapNote(map, text) {
    if (!map._mcewNote) {
      var L = window.L, c = L.control({ position: 'topright' });
      c.onAdd = function () { var d = L.DomUtil.create('div', 'map-note'); d.setAttribute('role', 'note'); return d; };
      c.addTo(map);
      map._mcewNote = c;
    }
    var box = map._mcewNote.getContainer();
    box.textContent = text || '';
    box.hidden = !text;
  }
  function pinNote(on) { if (mp.map) mapNote(mp.map, on ? 'Location may not be precise: placed from the agenda\'s address or description.' : ''); }
  // The Watersheds switch (|S9-P22): outlines and names on the item's map, off to start and kept as you leave
  // it on this phone; while it's on, the line under the map says which watershed the pin is in.
  var shedsOn = store('get', 'mcew-sheds-on') === '1';
  function shedsSwitch(on) {
    shedsOn = on;
    store('set', 'mcew-sheds-on', on ? '1' : '0');
    $('mp-sheds').classList.toggle('on', on); $('mp-sheds').setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!mp.map) return;
    if (!on) { if (mp.map._mcewSheds) mp.map._mcewSheds.off(); shedLine(); return; }
    var map = mp.map;
    window.MCEWSheds.load().then(function () {
      if (!shedsOn || mp.map !== map) return;
      window.MCEWSheds.layer(map).on();
      shedLine();
    }, function (err) { toast(err.message, true); shedsSwitch(false); });
  }
  function shedLine() {
    var box = $('mp-shed'), at = shedsOn && mp.pin && window.MCEWSheds ? mp.pin.getLatLng() : null;
    box.textContent = '';
    var f = at ? window.MCEWSheds.at(at.lat, at.lng) : null;
    box.hidden = !at;
    if (!at) return;
    if (!f) { box.textContent = 'The pin is outside the 37 watersheds on this map.'; return; }
    var a = window.MCEWSheds.about(f), go = el('a', null, 'Explore this watershed');
    box.appendChild(document.createTextNode('In the ' + f.properties.name + ' watershed, which flows into ' + a.into.name + '. '));
    go.href = '#/watersheds/' + f.properties.huc12;
    go.addEventListener('click', closeMap);
    box.appendChild(go);
  }
  $('mp-sheds').addEventListener('click', function () { shedsSwitch(!shedsOn); });
  function placePin(lat, lng, quiet) {
    var admin = isAdmin(), L = window.L;
    if (mp.pin) mp.pin.setLatLng([lat, lng]);
    else {
      mp.pin = L.marker([lat, lng], { draggable: admin, title: 'The pin' }).addTo(mp.layer);
      mp.pin.on('dragend', function () { mapSay('moved'); shedLine(); });
    }
    shedLine();
    if (!quiet) { mp.map.panTo([lat, lng]); mapSay('moved'); }
    if (!admin) {
      $('mp-apple').href = 'https://maps.apple.com/?daddr=' + lat + ',' + lng;
      $('mp-google').href = 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng;
      $('mp-dir').hidden = false;
    }
  }
  function mapSay(st) {
    var admin = isAdmin();
    $('mp-say').textContent = !admin ? 'Where this item is, as an admin placed it.' :
      st === 'moved' ? 'Moved. Save keeps it for admins; Approve makes it public.' :
      st === 'Approved' ? 'Public: everyone can see this pin.' :
      st === 'Draft' ? 'Not public yet: only admins see this pin.' :
      'No pin yet. Search, or tap the map where it is, using the item\'s words above. A suggestion is never public on its own.';
  }
  function savePin(approve, b) {
    if (!mp.pin) { toast('Put the pin on the map first.', true); return; }
    var at = mp.pin.getLatLng(), it = mp.it;
    act(b, approve ? 'Approving…' : 'Saving…', function () { return api('savePlace', { item: it.key, lat: at.lat, lng: at.lng, approve: approve }); },
      approve ? 'Approved: everyone can see it now.' : 'Saved: only admins see it.').then(function (d) {
      it.pin = d.state; mapSay(d.state); pinNote(d.state === 'Approved');
      mapLabel(it);
    }, function () {});
  }
  function closeMap() { $('mapsheet').hidden = true; }
  $('mp-save').addEventListener('click', function () { savePin(false, $('mp-save')); });
  $('mp-approve').addEventListener('click', function () { savePin(true, $('mp-approve')); });
  $('mp-close').addEventListener('click', closeMap);
  $('mapsheet').addEventListener('click', function (e) { if (e.target === $('mapsheet')) closeMap(); });
  // Searching, for an admin: OpenStreetMap's own search, inside the city (|Q1046 (a)).
  $('mp-find').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('mp-q').value.trim(), out = $('mp-results');
    if (!q) return;
    out.textContent = '';
    act($('mp-go'), 'Searching…', function () {
      return fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=us&bounded=1&viewbox=' + VIEWBOX + '&q=' + encodeURIComponent(q))
        .then(function (r) { if (!r.ok) throw new Error('The search didn\'t answer. Try again.'); return r.json(); });
    }).then(function (list) {
      if (!list.length) { out.appendChild(el('li', 'muted', 'Nothing found in Montgomery. Try other words, or tap the map.')); return; }
      list.forEach(function (x) {
        var li = el('li');
        li.appendChild(button(x.display_name, 'small link', function () { placePin(Number(x.lat), Number(x.lon)); mp.map.setView([Number(x.lat), Number(x.lon)], 17); out.textContent = ''; }));
        out.appendChild(li);
      });
    }, function () {});
  });

  /* ── Explore Montgomery Area Watersheds (|S9-P22): #/watersheds, and #/watersheds/<HUC-12> for one of them ── */
  // Where OpenStreetMap's search looks: around the 37 watersheds.
  var SHEDBOX = '-86.59,32.55,-85.85,31.83';
  var ALL_SAY = 'The 37 watersheds around Montgomery, from the U.S. Geological Survey.';
  var ex = { map: null, mark: null, pins: null, pinLayer: null, info: null };
  function drawSheds(code) {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var head = el('section', 'card');
    head.appendChild(el('h1', null, 'Montgomery Area Watersheds'));
    head.appendChild(el('p', 'muted', 'A watershed is the land that drains to one creek or river. Find a place to see which watershed it\'s in, and where its water goes, or tap the map.'));
    var g319 = el('a', 'link-319', '319 grants in our watersheds →'); g319.href = '#/319';
    head.appendChild(g319);
    var find = el('form', 'find'), q = el('input'), go = button('Search', '', function () {});
    find.noValidate = true; go.type = 'submit';
    q.placeholder = 'An address or a zip code'; q.setAttribute('aria-label', 'An address or a zip code'); q.maxLength = 120;
    find.appendChild(q); find.appendChild(go);
    head.appendChild(find);
    var results = el('ul', 'results');
    head.appendChild(results);
    var row = el('div', 'row'), here = button('Use my location', 'small', function () { locate(here); });
    row.appendChild(here);
    head.appendChild(row);
    head.appendChild(el('p', 'muted hint', 'Your location stays on your phone: it\'s used only to find your watershed on this map.'));
    v.appendChild(head);
    var mc = el('section', 'card'), box = el('div', 'map');
    box.id = 'ex-map';
    var say = el('p', 'muted', 'Loading the map…');
    ex.say = say;
    mc.appendChild(box); mc.appendChild(say);
    v.appendChild(mc);
    ex.info = el('section', 'card shed-info');
    ex.info.hidden = true;
    v.appendChild(ex.info);
    ex.pins = null; ex.pinsErr = null;
    find.addEventListener('submit', function (e) {
      e.preventDefault();
      var text = q.value.trim();
      results.textContent = '';
      if (!text || !ex.map) return;
      var by = /^\d{5}$/.test(text) ? '&postalcode=' + text : '&q=' + encodeURIComponent(text);
      act(go, 'Searching…', function () {
        return fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=us&bounded=1&viewbox=' + SHEDBOX + by)
          .then(function (r) { if (!r.ok) throw new Error('The search didn\'t answer. Try again.'); return r.json(); });
      }).then(function (list) {
        if (!list.length) { results.appendChild(el('li', 'muted', 'Nothing found around Montgomery. Try other words, or tap the map.')); return; }
        list.forEach(function (x) {
          var li = el('li');
          li.appendChild(button(x.display_name, 'small link', function () {
            holdStill(mc, function () { results.textContent = ''; pickAt(Number(x.lat), Number(x.lon), 'Found'); });
          }));
          results.appendChild(li);
        });
      }, function () {});
    });
    Promise.all([loadLeaflet(), window.MCEWSheds.load()]).then(function (got) {
      var L = got[0];
      if (!box.isConnected) return;
      if (ex.map) { try { ex.map.remove(); } catch (e) { /* its page is gone already */ } }
      ex.map = L.map(box, { zoomControl: true });
      ex.mark = null; ex.pinLayer = null;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(ex.map);
      ex.map.fitBounds(window.MCEWSheds.bounds());
      window.MCEWSheds.layer(ex.map, { fill: true }).on();
      ex.map.on('click', function (e) { pickAt(e.latlng.lat, e.latlng.lng, ''); });
      say.textContent = ALL_SAY;
      var f = code && window.MCEWSheds.byCode(code);
      if (f) pick(f, true);
      else if (code) toast('That watershed isn\'t on this map.', true);
      var map = ex.map, info = ex.info;
      api('pins').then(function (d) {
        if (ex.map !== map) return;
        ex.pins = d.pins; drawPinDots();
        if (d.pins.length) mapNote(map, 'Pins may not be precise: each was placed from the agenda\'s address or description.');
        if (!info.hidden) drawShedInfo(window.MCEWSheds.byCode(window.MCEWSheds.layer(map).picked()));
      }, function (err) {
        if (ex.map !== map) return;
        ex.pins = []; ex.pinsErr = err;
        if (!info.hidden) drawShedInfo(window.MCEWSheds.byCode(window.MCEWSheds.layer(map).picked()));
      });
    }, function (err) { say.className = 'err'; say.textContent = err.message || 'The map didn\'t load. Try again.'; });
  }
  // The agenda items with approved pins, as dots: a tap shows which, with a link to it.
  function drawPinDots() {
    if (!ex.map || !ex.pins) return;
    var L = window.L;
    if (ex.pinLayer) ex.pinLayer.remove();
    // Above the watersheds' shading, so a tap reaches a dot.
    if (!ex.map.getPane('mcewDots')) ex.map.createPane('mcewDots').style.zIndex = 420;
    ex.pinLayer = L.layerGroup().addTo(ex.map);
    ex.pins.forEach(function (p) {
      var b = BODIES[p.body] || EV, d = L.circleMarker([p.lat, p.lng], { pane: 'mcewDots', radius: 7, color: '#fff', weight: 2, fillColor: dotColour(p.body), fillOpacity: 1 });
      d.bindPopup(function () { return pinRow(p, b); }, { maxWidth: 240, autoPanPaddingTopLeft: [12, 72], autoPanPaddingBottomRight: [12, 12] });   // fits a phone's map, clear of the note in the corner
      d.addTo(ex.pinLayer);
    });
  }
  function dotColour(body) { return body === 'City Council' ? '#1d4ed8' : body === 'Planning Commission' ? '#047857' : '#b45309'; }
  function itemHref(p) { return '#/m/' + p.date + '/' + BODIES[p.body].slug + '/' + encodeURIComponent(p.key.split('|').slice(2).join('|')); }
  function pinRow(p, b) {
    var a = el('a', 'mrow');
    a.href = itemHref(p);
    a.appendChild(el('span', 'tag ' + b.cls, b.abbr));
    var t = el('span', 'mtext');
    t.appendChild(el('strong', null, (p.item ? 'Item ' + p.item : 'Item') + (p.caseId ? ' · ' + p.caseId : '')));
    t.appendChild(el('span', 'muted', shortDay(p.date) + ' · ' + p.body));
    if (p.subject) t.appendChild(el('span', 'pin-subject', p.subject.length > 140 ? p.subject.slice(0, 139) + '…' : p.subject));
    a.appendChild(t);
    return a;
  }
  // A place: a marker there, and its watershed picked; outside them all, it says so.
  function pickAt(lat, lng, label) {
    var L = window.L, f = window.MCEWSheds.at(lat, lng);
    if (label) {
      if (ex.mark) ex.mark.setLatLng([lat, lng]); else ex.mark = L.marker([lat, lng], { title: label, keyboard: false, interactive: false }).addTo(ex.map);   // a tap goes through it, to a dot or the map
    }
    if (!f) {
      window.MCEWSheds.layer(ex.map).pick('');
      ex.info.hidden = false; ex.info.textContent = '';
      ex.info.appendChild(el('p', 'muted', 'That place is outside the 37 watersheds on this map.'));
      ex.say.textContent = 'That place is outside the 37 watersheds on this map.';
      if (label) ex.map.setView([lat, lng], 12);
      return;
    }
    pick(f, !!label);
  }
  // Nothing scrolls (|C1329): the details go below the map, and the line under the map says so.
  function pick(f, fit) {
    var b = window.MCEWSheds.layer(ex.map).pick(f.properties.huc12);
    if (fit && b) ex.map.fitBounds(b, { padding: [12, 12] });
    try { history.replaceState(null, '', '#/watersheds/' + f.properties.huc12); } catch (e) { /* the address stays as it was */ }
    ex.say.textContent = f.properties.name + ': its details are below the map.';
    drawShedInfo(f);
  }
  // A change above the map (a list of results closing) leaves the map where it was on the screen (|C1329).
  function holdStill(anchor, change) {
    var top = anchor.getBoundingClientRect().top;
    change();
    var moved = anchor.getBoundingClientRect().top - top;
    if (moved) window.scrollBy(0, moved);
  }
  // What a picked watershed shows (|Q1053 (b)): its name and size, its larger watersheds, where its water goes,
  // and the agenda items pinned in it.
  function drawShedInfo(f) {
    if (!f) return;
    var p = f.properties, a = window.MCEWSheds.about(f), box = ex.info;
    box.hidden = false; box.textContent = '';
    box.appendChild(el('h2', null, p.name));
    if (p.note) box.appendChild(el('p', 'shed-note', p.note));   // where the rivers meet (|Q1057 (b))
    box.appendChild(el('p', 'muted', p.acres.toLocaleString('en-US') + ' acres · HUC-12 ' + p.huc12));
    var larger = el('p', 'flow');
    larger.appendChild(el('strong', null, 'Larger watersheds: '));
    larger.appendChild(document.createTextNode(a.larger[0] + ', then ' + a.larger[1] + '.'));
    box.appendChild(larger);
    var into = el('p', 'flow');
    into.appendChild(el('strong', null, 'Flows into: '));
    if (a.into.ours) {
      var to = el('a', null, a.into.name);
      to.href = '#/watersheds/' + a.into.code;
      to.addEventListener('click', function (e) { e.preventDefault(); pick(window.MCEWSheds.byCode(a.into.code), true); });
      into.appendChild(to);
    } else into.appendChild(document.createTextNode(a.into.name));
    into.appendChild(document.createTextNode('.'));
    box.appendChild(into);
    var on = el('p', 'flow');
    on.appendChild(el('strong', null, 'Then on to: '));
    on.appendChild(document.createTextNode(a.on.join(' → ') + ' → the Gulf.'));
    box.appendChild(on);
    if (GRANTS[p.huc12]) {   // its 319 grants (|S9-P26), with the page about them
      box.appendChild(el('h3', null, '319 grants here'));
      box.appendChild(el('p', 'flow', GRANTS[p.huc12].join(', ') + '.'));
      var more319 = el('a', null, '319 grants in our watersheds'); more319.href = '#/319';
      var line319 = el('p', 'flow'); line319.appendChild(more319); box.appendChild(line319);
    }
    box.appendChild(el('h3', null, 'Agenda items here'));
    if (!ex.pins) { box.appendChild(el('p', 'muted', 'Loading the agenda items…')); return; }
    if (ex.pinsErr) { box.appendChild(el('p', 'err', ex.pinsErr.message || 'The agenda items didn\'t load.')); return; }
    var here = ex.pins.filter(function (x) { var g = window.MCEWSheds.at(x.lat, x.lng); return g && g.properties.huc12 === p.huc12; });
    if (!here.length) box.appendChild(el('p', 'muted', 'None yet: no agenda item in this watershed has a public pin.'));
    here.forEach(function (x) { box.appendChild(pinRow(x, BODIES[x.body] || EV)); });
    if (state.token) {   // its documents, for members only (|S9-P25)
      var dbox = el('div', 'docs');
      box.appendChild(dbox);
      loadDocs(dbox, 'shed:' + p.huc12);
    }
  }
  function locate(b) {
    if (!navigator.geolocation) { toast('This browser can\'t share its location. Search an address instead.', true); return; }
    if (!ex.map) return;
    act(b, 'Finding you…', function () {
      return new Promise(function (ok, no) {
        navigator.geolocation.getCurrentPosition(function (pos) { ok(pos.coords); }, function (err) {
          no(new Error(err && err.code === 1 ? 'Location isn\'t allowed for this page. Search an address instead.' : 'Your location wasn\'t found. Try again, or search an address.'));
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
      });
    }).then(function (c) { pickAt(c.latitude, c.longitude, 'You are here'); }, function () {});
  }

  /* ── 319 grants in our watersheds (|S9-P26): a page of its own, open to anyone. The three watersheds with
     ADEM 319 grants at work, and the organizations carrying them out, named in full (your Dec 9 answers). ── */
  var GRANTS = {
    '031502010104': ['The Montgomery Zoo', 'Faulkner University'],
    '031502010105': ['Help A Brother Out Foundation'],
    '031502010310': ['Alabama State University']
  };
  var map319 = null;
  function draw319() {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The watersheds'); back.href = '#/watersheds';
    v.appendChild(back);
    var head = el('section', 'card');
    head.appendChild(el('h1', null, '319 grants in our watersheds'));
    head.appendChild(el('p', null, 'Section 319 of the federal Clean Water Act pays for work that keeps polluted runoff out of our creeks and rivers: the soil, litter, fertilizer and oil that rain washes off land and streets. In Alabama, these grants are awarded by the Alabama Department of Environmental Management (ADEM).'));
    head.appendChild(el('p', null, 'Three of the watersheds around Montgomery have 319 grants at work, carried out by four organizations. A coalition is forming around them.'));
    v.appendChild(head);
    var mc = el('section', 'card'), box = el('div', 'map map-319');
    box.id = 'map-319';
    mc.appendChild(box);
    var say = el('p', 'muted', 'Loading the map…');
    mc.appendChild(say);
    v.appendChild(mc);
    var cards = el('div');
    v.appendChild(cards);
    var foot = el('section', 'card'), mail = el('a', null, 'helpabrotherout.319@gmail.com');
    mail.href = 'mailto:helpabrotherout.319@gmail.com';
    var line = el('p', null, 'Interested? Email ');
    line.appendChild(mail); line.appendChild(document.createTextNode('.'));
    foot.appendChild(line);
    v.appendChild(foot);
    Promise.all([loadLeaflet(), window.MCEWSheds.load()]).then(function (got) {
      var L = got[0];
      if (!box.isConnected) return;
      if (map319) { try { map319.remove(); } catch (e) { /* its page is gone already */ } }
      map319 = L.map(box, { zoomControl: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map319);
      var group = L.featureGroup().addTo(map319);
      Object.keys(GRANTS).forEach(function (code) {
        var f = window.MCEWSheds.byCode(code);
        if (!f) return;
        var shape = L.geoJSON(f, { style: function () { return { color: '#047857', weight: 3, fillColor: '#047857', fillOpacity: 0.25 }; } }).addTo(group);
        shape.bindTooltip(f.properties.name, { sticky: true });
        shape.on('click', function () { location.hash = '#/watersheds/' + code; });
        var a = window.MCEWSheds.about(f), c = el('section', 'card grant');
        c.appendChild(el('h2', null, f.properties.name));
        c.appendChild(el('p', 'muted', 'Part of ' + a.larger[0] + ', in ' + a.larger[1] + '.'));
        c.appendChild(el('p', 'grant-label', '319 grants carried out by:'));
        var ul = el('ul', 'grant-list');
        GRANTS[code].forEach(function (n) { ul.appendChild(el('li', null, n)); });
        c.appendChild(ul);
        var go = el('a', null, 'See it on the watersheds map'); go.href = '#/watersheds/' + code;
        c.appendChild(go);
        cards.appendChild(c);
      });
      map319.fitBounds(group.getBounds(), { padding: [10, 10] });
      say.textContent = 'Tap one to see it on the watersheds map.';
    }, function (err) { say.className = 'err'; say.textContent = err.message || 'The map didn\'t load. Try again.'; });
  }

  /* ── Documents (|S9-P25): for members. A document shows in any number of places (agenda items, watersheds,
     the Library), and a watershed's documents show on every item pinned in it. A member shares one; an admin
     approves it, and can change where it shows at any time. ── */
  var docMeta = { items: null, sheds: null };
  // The agenda items and watershed names, for labels and for choosing places: fetched once a visit.
  function loadDocMeta() {
    var items = docMeta.items ? Promise.resolve(docMeta.items) : api('items').then(function (d) { docMeta.items = {}; d.items.forEach(function (x) { docMeta.items[x.key] = x; }); docMeta.list = d.items; return docMeta.items; });
    var sheds = docMeta.sheds ? Promise.resolve(docMeta.sheds) : window.MCEWSheds.load().then(function (d) {
      docMeta.sheds = {}; d.features.forEach(function (f) { docMeta.sheds[f.properties.huc12] = f.properties.name; }); return docMeta.sheds; });
    return Promise.all([items, sheds]);
  }
  function placeLabel(p) {
    if (p === 'library') return 'The Library';
    if (/^shed:/.test(p)) return ((docMeta.sheds || {})[p.slice(5)] || 'A watershed') + ' watershed';
    var it = (docMeta.items || {})[p.slice(5)], k = p.slice(5).split('|');
    var b = BODIES[it ? it.body : k[1]];
    return (b ? b.abbr : (k[1] || '')) + ' ' + shortDay(it ? it.date : k[0]) + ' · Item ' + (it ? it.item || it.caseId : k.slice(2).join('|'));
  }
  function docsLabel(n) { return '📄' + (n ? ' ' + n : ''); }   // short, so the item's buttons stay on one line
  function sizeOf(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
  function kindOf(name) { var m = /\.([A-Za-z0-9]+)$/.exec(name || ''); return m ? m[1].toUpperCase() : 'File'; }
  // A place's documents: loaded, listed, with Add a document under them.
  function loadDocs(box, place, after) {
    box.textContent = '';
    box.appendChild(el('p', 'muted', 'Loading the documents…'));
    Promise.all([api('docs', { place: place }), loadDocMeta()]).then(function (got) {
      drawDocs(box, place, got[0]);
      if (after) after(got[0]);
    }, function (err) { failed(box, err); });
  }
  // The documents drawer (your Dec 9 note): its own tinted box with its heading, apart from the item's own words.
  function drawDocs(box, place, d) {
    box.textContent = '';
    box.appendChild(el('h3', 'docs-head', 'Documents'));
    var list = d.docs.filter(seenAs);
    if (!list.length) box.appendChild(el('p', 'muted', 'No documents here yet.'));
    list.forEach(function (x) { box.appendChild(docRow(x, function () { loadDocs(box, place); })); });
    var row = el('div', 'row');
    row.appendChild(button('Add a document', 'small', function () { openDocSheet({ mode: 'share', places: [place] }, function () { loadDocs(box, place); }); }));
    box.appendChild(row);
  }
  // Viewing as a member, someone else's document waiting for approval isn't shown, as for a member.
  function seenAs(x) { return x.state !== 'Waiting' || x.mine || isAdmin(); }
  function docRow(x, redraw) {
    var admin = isAdmin(), r = el('div', 'doc' + (x.state === 'Waiting' ? ' waiting' : '')), body = el('div', 'doc-body');
    r.appendChild(docThumb(x));
    r.appendChild(body);
    var t = x.url ? el('a', 'doc-title', x.title) : el('span', 'doc-title', x.title);
    if (x.url) { t.href = x.url; t.target = '_blank'; t.rel = 'noopener'; }
    body.appendChild(t);
    body.appendChild(el('p', 'muted doc-meta', [kindOf(x.name), sizeOf(x.size), 'shared by ' + x.by, shortDay(new Date(x.at).toISOString().slice(0, 10))].join(' · ')));
    if (x.via) body.appendChild(el('p', 'doc-via', 'From its watershed, ' + x.via));
    var onC = (x.cases || []).filter(function (cs) { return !cs.closed; });
    if (onC.length) body.appendChild(caseChips(onC));   // the cases and grants it's on (|Q1169 (a))
    if (x.note) {
      // Two lines, then "read more…" (your Dec 9 note); a tap shows it all.
      var note = el('p', 'doc-note', x.note);
      body.appendChild(note);
      if (x.note.length > 90 || /\n/.test(x.note)) {
        note.classList.add('clamp');
        var more = el('button', 'read-more'), em = el('em', null, 'read more…');
        more.type = 'button'; more.appendChild(em);
        more.addEventListener('click', function () { note.classList.remove('clamp'); more.remove(); });
        body.appendChild(more);
      }
    }
    if (x.state === 'Waiting') body.appendChild(el('p', 'doc-wait', x.mine && !admin ? 'Waiting for an admin to approve it: only you and the admins can see it.' : 'Waiting for approval'));
    var onCase = (canCase() || canGrant()) && x.state === 'Approved';   // Add to a case, or a grant (|S10-P4)
    if (admin || (x.mine && x.state === 'Waiting') || onCase) {
      var acts = el('div', 'c-acts');
      if (onCase) acts.appendChild(button(onC.length ? anotherLabel() : addLabel(), 'small link', function () { openCaseChooser('doc:' + x.id, x.title); }));
      if (admin) acts.appendChild(button(x.state === 'Waiting' ? 'Approve…' : 'Places', 'small link', function () { openDocSheet({ mode: 'edit', doc: x }, redraw); }));
      // Remove, for an admin and for a member's own while it waits (|S0-U21: plain, formal words on buttons).
      var rm = button('Remove', 'small link', function () {
        if (!confirm(admin ? 'Remove this document from the site? Its file moves to Removed in Drive; nothing is deleted.' : 'Remove this document?')) return;
        act(rm, 'Removing…', function () { return api('removeDoc', { id: x.id }); }, admin ? 'Removed from the site.' : 'Removed.').then(redraw, function () {});
      });
      if (admin || (x.mine && x.state === 'Waiting')) acts.appendChild(rm);
      body.appendChild(acts);
    }
    return r;
  }
  // Its first page, as Google Drive draws it (your Dec 9 ask); until Drive has one, the kind of file.
  function docThumb(x) {
    var box = el('div', 'doc-thumb'), icon = function () { box.textContent = ''; box.appendChild(el('span', 'doc-kind', kindOf(x.name))); };
    if (!x.thumb) { icon(); return box; }
    var img = document.createElement('img');
    img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; img.src = x.thumb;
    img.addEventListener('error', icon);
    box.appendChild(img);
    if (x.url) box.addEventListener('click', function () { window.open(x.url, '_blank', 'noopener'); });
    return box;
  }

  // The sheet: share a document (mode share), change one (edit, an admin), or add a file put in Drive by hand (stray).
  var ds = { mode: '', doc: null, stray: null, places: [], done: null, caseId: '' };
  function openDocSheet(o, done) {
    ds.mode = o.mode; ds.doc = o.doc || null; ds.stray = o.stray || null; ds.done = done || null; ds.caseId = o.caseId || '';
    ds.places = (o.doc ? o.doc.places : o.places || []).slice();
    var share = o.mode === 'share', admin = !!(state.me && state.me.admin);   // the real role: an admin's own shows at once
    $('doc-head').textContent = share ? 'Add a document' : o.mode === 'stray' ? 'Add it from Drive' : 'The document';
    $('doc-say').textContent = share ? (o.caseId ? 'It goes on ' + o.caseTitle + ' too. ' : '') + (admin ? 'As an admin, yours shows at once.' : '') :   // a member's: the warning below says an admin reviews it (|Q1160)
      o.mode === 'stray' ? o.stray.name + ' (' + sizeOf(o.stray.size) + '), from Waiting for approval in Drive. Adding it approves it.' :
      o.doc.name + ' · ' + sizeOf(o.doc.size) + ' · shared by ' + o.doc.by + (o.doc.state === 'Waiting' ? ' · waiting for approval' : '');
    $('doc-file-row').hidden = !share; $('doc-limit').hidden = !share; $('doc-file').value = '';
    // Said plainly and loudly on every Add a document (|Q1160, your words): anyone with the link can open it, and an admin reviews it first.
    $('doc-warn').hidden = !share;
    $('doc-warn-review').hidden = admin;
    $('doc-title').value = o.doc ? o.doc.title : o.stray ? o.stray.name.replace(/\.[A-Za-z0-9]+$/, '') : '';
    $('doc-note').value = o.doc ? o.doc.note : '';
    $('doc-go').textContent = share ? 'Share' : o.mode === 'stray' ? 'Add and approve' : 'Save';
    $('doc-approve').hidden = !(o.mode === 'edit' && o.doc.state === 'Waiting');
    $('doc-remove').hidden = o.mode !== 'edit';
    $('doc-err').textContent = ''; $('doc-item-q').value = ''; $('doc-item-results').textContent = '';
    $('docsheet').hidden = false;
    loadDocMeta().then(function () {
      var sel = $('doc-shed');
      if (sel.options.length < 2) Object.keys(docMeta.sheds).sort(function (a, b) { return docMeta.sheds[a] < docMeta.sheds[b] ? -1 : 1; }).forEach(function (code) {
        var op = document.createElement('option'); op.value = code; op.textContent = docMeta.sheds[code]; sel.appendChild(op);
      });
      drawPlaces();
    }, function (err) { $('doc-err').textContent = err.message; });
    drawPlaces();
  }
  function drawPlaces() {
    var box = $('doc-places');
    box.textContent = '';
    if (!ds.places.length) box.appendChild(el('span', 'muted', 'Nowhere yet: add a place below.'));
    ds.places.forEach(function (p) {
      var chip = el('span', 'place');
      chip.appendChild(document.createTextNode(placeLabel(p) + ' '));
      var x = button('×', 'small link', function () { ds.places = ds.places.filter(function (q) { return q !== p; }); drawPlaces(); });
      x.setAttribute('aria-label', 'Take off ' + placeLabel(p));
      chip.appendChild(x);
      box.appendChild(chip);
    });
    $('doc-library').checked = ds.places.indexOf('library') !== -1;
  }
  function addPlace(p) { if (p && ds.places.indexOf(p) === -1) { ds.places.push(p); drawPlaces(); } }
  $('doc-file').addEventListener('change', function () { $('doc-err').textContent = ''; });
  $('doc-shed').addEventListener('change', function () { if (this.value) addPlace('shed:' + this.value); this.value = ''; });
  $('doc-library').addEventListener('change', function () {
    if (this.checked) addPlace('library'); else { ds.places = ds.places.filter(function (q) { return q !== 'library'; }); drawPlaces(); }
  });
  $('doc-item-q').addEventListener('input', function () {
    var q = this.value.trim().toLowerCase(), out = $('doc-item-results');
    out.textContent = '';
    if (q.length < 2 || !docMeta.list) return;
    docMeta.list.filter(function (x) { return [x.body, x.date, 'item ' + x.item, x.caseId, x.subject].join(' ').toLowerCase().indexOf(q) !== -1; }).slice(0, 8).forEach(function (x) {
      var li = el('li');
      li.appendChild(button(placeLabel('item:' + x.key) + (x.subject ? ': ' + x.subject : ''), 'small link', function () { addPlace('item:' + x.key); $('doc-item-q').value = ''; out.textContent = ''; }));
      out.appendChild(li);
    });
  });
  function closeDocSheet() { $('docsheet').hidden = true; }
  $('doc-close').addEventListener('click', closeDocSheet);
  $('doc-cancel').addEventListener('click', closeDocSheet);
  $('docsheet').addEventListener('click', function (e) { if (e.target === $('docsheet')) closeDocSheet(); });
  function docDone(msg) { return function () { closeDocSheet(); if (ds.done) ds.done(); return msg; }; }
  // The file, as text the backend can take: read on the phone, then sent with the rest.
  function readFile(f) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).replace(/^data:[^,]*,/, '')); };
      r.onerror = function () { no(new Error('That file couldn\'t be read. Try again.')); };
      r.readAsDataURL(f);
    });
  }
  $('doc-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('doc-err').textContent = '';
    var title = $('doc-title').value, note = $('doc-note').value;
    if (ds.mode === 'share') {
      var f = $('doc-file').files[0];
      if (!f) { $('doc-err').textContent = 'Choose a file first.'; return; }
      if (f.size > 20 * 1024 * 1024) { $('doc-err').textContent = 'That file is over 20 MB. For a larger file, email it, or a link to it, to helpabrotherout.319@gmail.com, and an admin will add it.'; return; }
      act($('doc-go'), 'Sharing…', function () {
        return readFile(f).then(function (data) { return api('uploadDoc', { name: f.name, type: f.type, title: title, note: note, places: ds.places, data: data, caseId: ds.caseId }); });
      }).then(function (d) {
        docDone('')();
        toast(d.doc.state === 'Approved' ? (d.onCase ? 'Shared, and on this case.' : 'Shared.') :
          d.onCase ? 'Shared. An admin will look at it first; it shows on this case once approved.' : 'Shared. An admin will look at it before others see it.');
      }, function (err) { $('doc-err').textContent = err.message; });
      return;
    }
    if (ds.mode === 'stray') {
      act($('doc-go'), 'Adding…', function () { return api('addFromDrive', { fileId: ds.stray.fileId, title: title, note: note, places: ds.places }); }, docDone('Added and approved.'))
        .then(null, function (err) { $('doc-err').textContent = err.message; });
      return;
    }
    act($('doc-go'), 'Saving…', function () { return api('placeDoc', { id: ds.doc.id, title: title, note: note, places: ds.places }); }, docDone('Saved.'))
      .then(null, function (err) { $('doc-err').textContent = err.message; });
  });
  $('doc-approve').addEventListener('click', function () {
    $('doc-err').textContent = '';
    act($('doc-approve'), 'Approving…', function () { return api('placeDoc', { id: ds.doc.id, title: $('doc-title').value, note: $('doc-note').value, places: ds.places, approve: true }); },
      docDone('Approved: members can see it now.')).then(null, function (err) { $('doc-err').textContent = err.message; });
  });
  $('doc-remove').addEventListener('click', function () {
    if (!confirm('Remove this document from the site? Its file moves to Removed in Drive; nothing is deleted.')) return;
    act($('doc-remove'), 'Removing…', function () { return api('removeDoc', { id: ds.doc.id }); }, docDone('Removed from the site.')).then(null, function (err) { $('doc-err').textContent = err.message; });
  });

  // The Library, #/documents: every document, for members; for an admin, what waits, and what's in Drive by hand.
  function drawLibrary() {
    var v = $('view');
    v.textContent = '';
    var back = el('a', 'back', '← The calendar'); back.href = '#/';
    v.appendChild(back);
    var head = el('section', 'card');
    head.appendChild(el('h1', null, 'Documents'));
    v.appendChild(head);
    if (!state.token) { head.appendChild(el('p', 'muted', 'Sign in to see the documents.')); return; }
    head.appendChild(el('p', 'muted', 'Shared by members, each shown with the agenda items, watersheds and cases it belongs to.'));
    // Add a document, at the top (|C1495).
    var addRow = el('div', 'row');
    addRow.appendChild(button('Add a document', 'small primary', function () { openDocSheet({ mode: 'share', places: ['library'] }, function () { drawLibrary(); }); }));
    head.appendChild(addRow);
    if (state.me && state.me.admin) {   // the real role: an admin can look at the site as a member does
      var sw = el('div', 'row'), vb = button(asMember ? 'Admin view' : 'View as a member', 'small toggle' + (asMember ? ' on' : ''), function () { setAsMember(!asMember); });
      vb.setAttribute('aria-pressed', asMember ? 'true' : 'false');
      sw.appendChild(vb);
      if (asMember) sw.appendChild(el('span', 'muted', 'You\'re seeing what a member sees.'));
      head.appendChild(sw);
    }
    var body = el('div');
    body.appendChild(el('p', 'muted', 'Loading the documents…'));
    v.appendChild(body);
    Promise.all([api('docs', { place: 'all' }), loadDocMeta()]).then(function (got) {
      var d = got[0], admin = isAdmin(), redraw = function () { drawLibrary(); };
      body.textContent = '';
      var waiting = d.docs.filter(function (x) { return x.state === 'Waiting' && seenAs(x); }), shown = d.docs.filter(function (x) { return x.state === 'Approved'; });
      if (admin) {
        // Waiting for approval (your Dec 9 note): what members shared, and the files put in Drive by hand, together.
        var w = el('section', 'card'), strays = d.strays || [], n = waiting.length + strays.length;
        w.appendChild(el('h2', null, 'Waiting for approval' + (n ? ' (' + n + ')' : '')));
        if (!n) w.appendChild(el('p', 'muted', 'Nothing waiting.'));
        waiting.forEach(function (x) { w.appendChild(libRow(x, redraw)); });
        // A file put in Drive by hand: laid out as the others are, with Add.
        strays.forEach(function (f) {
          var r = el('div', 'doc waiting stray'), body = el('div', 'doc-body');
          r.appendChild(docThumb({ name: f.name, thumb: '' }));
          r.appendChild(body);
          body.appendChild(el('span', 'doc-title', f.name));
          body.appendChild(el('p', 'muted doc-meta', kindOf(f.name) + ' · ' + sizeOf(f.size)));
          body.appendChild(el('p', 'doc-wait', 'Put in Drive by hand: not on the site yet'));
          var acts = el('div', 'row');
          acts.appendChild(button('Add', 'small primary', function () { openDocSheet({ mode: 'stray', stray: f, places: [] }, redraw); }));
          body.appendChild(acts);
          w.appendChild(r);
        });
        w.appendChild(el('p', 'hint over-20', 'A file over 20 MB:'));
        var steps = el('ol', 'hint steps');
        ['In Google Drive, put it in MCEW Documents › Waiting for approval.', 'Reload this page: it shows here, under Waiting for approval.', 'Press Add, give it a title and its places, and press Add and approve.']
          .forEach(function (t) { steps.appendChild(el('li', null, t)); });
        w.appendChild(steps);
        body.appendChild(w);
      } else if (waiting.length) {
        var mineBox = el('section', 'card');
        mineBox.appendChild(el('h2', null, 'Yours, waiting for approval'));
        waiting.forEach(function (x) { mineBox.appendChild(libRow(x, redraw)); });
        body.appendChild(mineBox);
      }
      var all = el('section', 'card');
      all.appendChild(el('h2', null, 'All documents'));
      // Search, sort and a filter (your Dec 9 ask), all on the phone: nothing more is fetched. The filter lists every place a
      // document is in use (|C1495): each case and grant, each watershed, each agenda item, and the Library itself.
      var tools = el('div', 'lib-tools'), q = el('input'), sort = el('select'), shed = el('select'), count = el('p', 'muted lib-count'), list = el('div');
      q.type = 'search'; q.placeholder = 'Search titles, notes, places and cases'; q.setAttribute('aria-label', 'Search the documents');
      [['new', 'Newest first'], ['old', 'Oldest first'], ['az', 'A to Z']].forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; sort.appendChild(op); });
      sort.setAttribute('aria-label', 'Sort');
      var all0 = el('option', null, 'Everywhere'); all0.value = ''; shed.appendChild(all0);
      var inUse = { cases: {}, shed: {}, item: {}, library: false };
      shown.forEach(function (x) {
        (x.cases || []).forEach(function (c) { inUse.cases[c.id] = c; });
        x.places.forEach(function (p) { if (p === 'library') inUse.library = true; else if (/^shed:/.test(p)) inUse.shed[p] = true; else if (/^item:/.test(p)) inUse.item[p] = true; });
      });
      var group = function (label, opts) {
        if (!opts.length) return;
        var g = document.createElement('optgroup'); g.label = label;
        opts.forEach(function (o) { var op = el('option', null, o[1]); op.value = o[0]; g.appendChild(op); });
        shed.appendChild(g);
      };
      if (inUse.library) group('The Library', [['library', 'The Library']]);
      group('Cases and grants', Object.keys(inUse.cases).map(function (id) { var c = inUse.cases[id]; return ['case:' + id, (c.kind === 'Grant' ? 'Grant: ' : 'Case: ') + c.title]; })
        .sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }));
      group('Watersheds', Object.keys(inUse.shed).map(function (p) { return [p, placeLabel(p)]; }).sort(function (a, b) { return a[1] < b[1] ? -1 : 1; }));
      group('Agenda items', Object.keys(inUse.item).sort().reverse().map(function (p) { return [p, placeLabel(p)]; }));
      shed.setAttribute('aria-label', 'Where it shows');
      tools.appendChild(q); tools.appendChild(sort); tools.appendChild(shed);
      all.appendChild(tools); all.appendChild(count); all.appendChild(list);
      var redrawList = function () {
        var words = q.value.trim().toLowerCase(), where = shed.value, how = sort.value;
        var hits = shown.filter(function (x) {
          if (where && (/^case:/.test(where) ? !(x.cases || []).some(function (c) { return 'case:' + c.id === where; }) : x.places.indexOf(where) === -1)) return false;
          if (!words) return true;
          return [x.title, x.note, x.name, x.by].concat(x.places.map(placeLabel), (x.cases || []).map(function (c) { return c.title; })).join(' ').toLowerCase().indexOf(words) !== -1;
        }).sort(function (a, b) { return how === 'az' ? a.title.localeCompare(b.title) : how === 'old' ? a.at - b.at : b.at - a.at; });
        list.textContent = '';
        count.textContent = !shown.length ? 'None yet.' : hits.length === shown.length ? shown.length + ' document' + (shown.length === 1 ? '' : 's') + '.' :
          hits.length + ' of ' + shown.length + ' documents.';
        hits.forEach(function (x) { list.appendChild(libRow(x, redraw)); });
      };
      q.addEventListener('input', redrawList); sort.addEventListener('change', redrawList); shed.addEventListener('change', redrawList);
      redrawList();
      body.appendChild(all);
    }, function (err) { failed(body, err); });
  }
  // In the Library, a document with where it shows.
  function libRow(x, redraw) {
    var r = docRow(x, redraw), chips = el('div', 'chips');
    x.places.forEach(function (p) { chips.appendChild(el('span', 'place', placeLabel(p))); });

    var meta = r.querySelector('.doc-meta');
    meta.parentNode.insertBefore(chips, meta.nextSibling);
    return r;
  }

  /* ── Adding to the calendar, for an admin (|S9-P16) ── */
  var entry = { id: '' };
  function openEntry(e) {
    e = e || {};
    entry.id = e.id || '';
    $('en-kind').value = e.kind || 'City Council';
    $('en-date').value = e.date || '';
    $('en-time').value = e.time || '';
    $('en-title').value = e.title || ''; $('en-place').value = e.place || ''; $('en-link').value = e.link || '';
    $('en-note').value = e.note || '';
    $('en-err').textContent = '';
    $('en-head').textContent = entry.id ? 'Change the entry' : 'Add to the calendar';
    $('en-remove').hidden = !entry.id;
    entryKind();
    $('entry').hidden = false;
    $('en-kind').focus();
  }
  function entryKind() {
    var ev = $('en-kind').value === 'Event';
    ['en-title-row', 'en-place-row', 'en-link-row'].forEach(function (r) { $(r).hidden = !ev; });
    $('en-say').textContent = ev ? 'Another event shows in its own colour and opens to its own page, where people can comment.' :
      'A meeting shows on its day before its agenda is posted. Once the agenda is in, its items show under this time and note.';
  }
  function closeEntry() { $('entry').hidden = true; }
  $('en-kind').addEventListener('change', entryKind);
  $('en-cancel').addEventListener('click', closeEntry);
  $('entry').addEventListener('click', function (e) { if (e.target === $('entry')) closeEntry(); });
  $('entry-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('en-err').textContent = '';
    var body = { id: entry.id, kind: $('en-kind').value, date: $('en-date').value, time: $('en-time').value, title: $('en-title').value,
      place: $('en-place').value, link: $('en-link').value, note: $('en-note').value };
    act($('en-save'), 'Saving…', function () { return api('saveEvent', body); }, entry.id ? 'Entry saved.' : 'Added to the calendar.').then(function (d) {
      state.meetings = d.meetings; closeEntry(); route();
    }, function (err) { $('en-err').textContent = err.message; });
  });
  $('en-remove').addEventListener('click', function () {
    if (!confirm('Remove this entry from the calendar?')) return;
    act($('en-remove'), 'Removing…', function () { return api('removeEvent', { id: entry.id }); }, 'Removed from the calendar.').then(function (d) {
      state.meetings = d.meetings; closeEntry();
      if (/^#\/e\//.test(location.hash)) location.hash = '#/'; else route();
    }, function (err) { $('en-err').textContent = err.message; });
  });
  // Every open ⋯ menu closes: on a tap outside it, on Escape, or when another opens.
  function closeMenus() {
    [].forEach.call(document.querySelectorAll('.menu:not([hidden])'), function (m) { m.hidden = true; var b = m.parentNode.querySelector('.more'); if (b) b.setAttribute('aria-expanded', 'false'); });
  }
  document.addEventListener('click', function (e) { if (!e.target.closest || !e.target.closest('.menu-anchor')) closeMenus(); });

  // The result on an item's top line: an archivist's, once recorded, or the tracker's.
  // Each kind of result its own colour, so it can't be missed (|C1512).
  function resultClass(r) {
    var t = String(r || '').toLowerCase();
    return /approv|pass|grant/.test(t) ? 'res-approved' : /den|fail|reject/.test(t) ? 'res-denied' : /withdr/.test(t) ? 'res-withdrawn' :
      /held|defer|continu|table/.test(t) ? 'res-held' : /hearing/.test(t) ? 'res-hearing' : /no action/.test(t) ? 'res-none' : 'res-other';
  }
  function showOutcome(oc, it) {
    oc.textContent = it.outcome ? it.outcome + (it.vote ? ' · ' + it.vote : '') : '';
    oc.hidden = !it.outcome;
    oc.className = oc.className.replace(/\bres-\w+/g, '').trim() + (it.outcome ? ' ' + resultClass(it.outcome) : '');
    oc.classList.toggle('recorded', !!it.recorded);
    oc.title = it.recorded && it.recorded.by ? 'Recorded by ' + it.recorded.by : '';
  }

  /* ── Reporting live (Dec 12, 2026): notes an archivist takes as the meeting happens ── */
  // Its time in Montgomery; with the day too when it wasn't written on the meeting's day.
  function liveWhen(ms, day) {
    var d = new Date(ms), tz = 'America/Chicago';
    var t = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: tz });
    return d.toLocaleDateString('en-CA', { timeZone: tz }) === day ? t : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: tz }) + ', ' + t;
  }
  // The section on an item: its notes, oldest first; for an archivist, Add a note, and Change and Remove on their own.
  // A date and time box, filled with now, or with the time given; and the time it says, in ms.
  function pad2(n) { return ('0' + n).slice(-2); }
  function whenBox(ms) {
    var d = new Date(ms || Date.now()), w = el('div', 'live-when');
    var day = el('input'); day.type = 'date'; day.value = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); day.setAttribute('aria-label', 'The day');
    var at = el('input'); at.type = 'time'; at.value = pad2(d.getHours()) + ':' + pad2(d.getMinutes()); at.setAttribute('aria-label', 'The time');
    w.appendChild(el('span', 'muted', 'At')); w.appendChild(day); w.appendChild(at);
    w.ms = function () { var t = new Date(day.value + 'T' + (at.value || '00:00')).getTime(); return isNaN(t) ? null : t; };
    w.set = function (v) { var x = new Date(v); day.value = x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate()); at.value = pad2(x.getHours()) + ':' + pad2(x.getMinutes()); };
    w.touched = false;
    day.addEventListener('input', function () { w.touched = true; }); at.addEventListener('input', function () { w.touched = true; });
    return w;
  }
  function liveBox(it, opts) {
    var box = spotted(el('section', 'live'), 'live'), composing = false, lastWhen = null;   // a time picked by hand stays for the next note
    var starters = (opts && opts.starters) || [], startWith = '';   // the Mayor's message (|Q1076 (a)): a button that starts a note
    var onTimes = function () { if (!document.contains(box)) document.removeEventListener('mcew-times', onTimes); else if (!composing) draw(); };
    document.addEventListener('mcew-times', onTimes);
    box.setAttribute('aria-label', 'Reporting live');
    function draw(focus) {
      box.textContent = '';
      var notes = it.live || [], may = canRecord();
      box.hidden = !notes.length && !(composing && may) && !(opts && opts.always && may);   // always: the meeting's own notes
      if (box.hidden) return;
      var head = el('div', 'live-head');
      head.appendChild(el('span', 'live-dot'));
      head.appendChild(el('span', null, 'Reporting live'));
      box.appendChild(head);
      notes.forEach(function (n) {
        var row = spotted(el('div', 'live-note'), 'live-note');
        var sess = sessionAt(n.at);   // its session, by its time (|Q1064 (a)): nothing typed
        row.appendChild(el('div', 'live-meta', liveWhen(n.at, it.date) + (sess ? ' · ' + sess : '') + (n.by ? ' · ' + n.by : '') + (n.edited ? ' · changed' : '')));
        var words = el('p', 'live-text', n.text);
        row.appendChild(words);
        if (n.mine && may) {
          var acts = el('div', 'c-acts');
          acts.appendChild(spotted(button('Change', 'small link', function () {
            var ta = el('textarea'); ta.maxLength = 2000; ta.rows = 3; ta.value = n.text; ta.setAttribute('aria-label', 'Change the note');
            var when = whenBox(n.at), err = el('p', 'err'), row2 = el('div', 'row');
            var save = button('Save', 'small primary', function () {
              act(save, 'Saving…', function () { return api('editLive', { id: n.id, text: ta.value, at: when.ms() }); }, 'Note saved.').then(function (d) { it.live = d.live; draw(); }, function (e) { err.textContent = e.message; });
            });
            row2.appendChild(save); row2.appendChild(button('Cancel', 'small', function () { draw(); }));
            row.replaceChild(ta, words); row.insertBefore(when, ta.nextSibling); acts.replaceWith(row2); row.appendChild(err);
            ta.focus();
          }), 'live-change'));
          var rm = spotted(button('Remove', 'small link', function () {
            if (!confirm('Remove this note?')) return;
            act(rm, 'Removing…', function () { return api('removeLive', { id: n.id }); }, 'Note removed.').then(function (d) { it.live = d.live; draw(); }, function () {});
          }), 'live-remove');
          acts.appendChild(rm);
          row.appendChild(acts);
        }
        box.appendChild(row);
      });
      if (!may) return;
      if (!composing) {
        var adds = el('div', 'row');
        adds.appendChild(spotted(button('Add a note', 'small', function () { composing = true; draw(true); }), 'live-add'));
        starters.forEach(function (label) {
          adds.appendChild(spotted(button(label, 'small', function () { composing = true; startWith = label + ': '; draw(true); }), 'note-starter'));
        });
        box.appendChild(adds);
        return;
      }
      var form = el('div', 'composer');
      var ta = el('textarea'); ta.maxLength = 2000; ta.rows = 3; ta.placeholder = 'What\'s happening at the meeting'; ta.setAttribute('aria-label', 'A note from the meeting');
      if (startWith) { ta.value = startWith; startWith = ''; }
      var when = spotted(whenBox(lastWhen), 'live-time'), err = el('p', 'err'), row = el('div', 'row');
      var post = spotted(button('Post', 'small primary', function () {
        err.textContent = '';
        var at = when.ms();
        act(post, 'Posting…', function () { return api('addLive', { item: it.key, text: ta.value, at: at }); }, 'Note posted.').then(function (d) {
          lastWhen = when.touched || lastWhen ? at : null;   // a note written after the fact: its day and time stay for the next
          it.live = d.live; draw(true);   // the box stays open for the next note
        }, function (e) { err.textContent = e.message; });
      }), 'live-post');
      row.appendChild(post);
      row.appendChild(spotted(button('Cancel', 'small', function () { composing = false; lastWhen = null; draw(); }), 'live-cancel'));
      if (starters.length) form.appendChild(speakerRow(ta, starters.map(function (l) { return { label: l }; }), 'note-starter'));
      var who = speakerRow(ta);
      if (who) form.appendChild(who);
      form.appendChild(ta); form.appendChild(when); form.appendChild(row); form.appendChild(err);
      box.appendChild(form);
      // Not while the tour opened it (|C1483): on a phone, the keyboard would come up and throw the tour off.
      if (focus && box.isConnected && !tour) { ta.focus(); ta.selectionStart = ta.selectionEnd = ta.value.length; }
    }
    draw();
    return { el: box, compose: function () { composing = true; draw(true); box.scrollIntoView({ block: 'nearest' }); } };
  }

  /* ── A meeting's result (Dec 12, 2026): picked in a few taps, during the meeting ── */
  var RESULTS = ['Approved', 'Denied', 'Held over', 'Withdrawn', 'Public hearing only', 'No action'];
  var VOTES = [['unanimous', 'Unanimous'], ['counted', 'Counted'], ['none', 'No vote']];
  var res = { it: null, done: null, result: '', vote: 'none' };
  function voteText(vote, f, ag, ab) {
    if (vote === 'unanimous') return 'unanimous';
    if (vote !== 'counted') return '';
    var out = [];
    if (f !== '') out.push(f + ' for');
    if (ag !== '') out.push(ag + ' against');
    if (ab !== '' && +ab > 0) out.push(ab + ' abstaining');
    return out.join(', ');
  }
  function drawResultChoices() {
    var rbox = $('rs-results'), vbox = $('rs-votes');
    rbox.textContent = ''; vbox.textContent = '';
    RESULTS.forEach(function (r) {
      var b = button(r, 'small toggle' + (res.result === r ? ' on' : ''), function () { res.result = r; $('rs-err').textContent = ''; drawResultChoices(); });
      b.setAttribute('aria-pressed', res.result === r ? 'true' : 'false');
      rbox.appendChild(b);
    });
    VOTES.forEach(function (v) {
      var b = button(v[1], 'small toggle' + (res.vote === v[0] ? ' on' : ''), function () { res.vote = v[0]; drawResultChoices(); });
      b.setAttribute('aria-pressed', res.vote === v[0] ? 'true' : 'false');
      vbox.appendChild(b);
    });
    $('rs-counts').hidden = res.vote !== 'counted';
    var vt = voteText(res.vote, $('rs-for').value, $('rs-against').value, $('rs-abstaining').value);
    $('rs-shows').textContent = res.result ? 'Shows as: ' + res.result + (vt ? ' · ' + vt : '') : 'Pick the result.';
  }
  function openResult(it, done) {
    var r = it.recorded || null;
    res = { it: it, done: done, result: r ? r.result : '', vote: r ? (r.unanimous ? 'unanimous' : (r.for !== '' || r.against !== '' || r.abstaining !== '' ? 'counted' : 'none')) : 'none' };
    $('rs-for').value = r && r.for !== '' ? r.for : '';
    $('rs-against').value = r && r.against !== '' ? r.against : '';
    $('rs-abstaining').value = r && r.abstaining !== '' ? r.abstaining : '';
    $('rs-item').textContent = it.own ? it.title : (it.item ? 'Item ' + it.item : 'Item') + (it.caseId ? ' · ' + it.caseId : '') + (it.subject ? ': ' + it.subject.slice(0, 120) + (it.subject.length > 120 ? '…' : '') : '');
    $('rs-head').textContent = r ? 'Change the result' : 'Record the result';
    $('rs-clear').hidden = !r;
    $('rs-err').textContent = '';
    drawResultChoices();
    $('resultsheet').hidden = false;
  }
  function closeResult() { $('resultsheet').hidden = true; }
  ['rs-for', 'rs-against', 'rs-abstaining'].forEach(function (id) { $(id).addEventListener('input', drawResultChoices); });
  $('rs-close').addEventListener('click', closeResult);
  $('resultsheet').addEventListener('click', function (e) { if (e.target === $('resultsheet')) closeResult(); });
  $('result-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('rs-err').textContent = '';
    if (!res.result) { $('rs-err').textContent = 'Pick the result.'; return; }
    var counted = res.vote === 'counted';
    var body = { item: res.it.key, result: res.result, unanimous: res.vote === 'unanimous',
      for: counted ? $('rs-for').value : '', against: counted ? $('rs-against').value : '', abstaining: counted ? $('rs-abstaining').value : '' };
    act($('rs-save'), 'Saving…', function () { return api('result', body); }, 'Result saved.').then(function (d) {
      closeResult(); res.done(d);
    }, function (err) { $('rs-err').textContent = err.message; });
  });
  $('rs-clear').addEventListener('click', function () {
    if (!confirm('Clear this result?')) return;
    act($('rs-clear'), 'Clearing…', function () { return api('result', { item: res.it.key, clear: true }); }, 'Result cleared.').then(function (d) {
      closeResult(); res.done(d);
    }, function (err) { $('rs-err').textContent = err.message; });
  });

  // A reaction shows at once (your |C1544 note, Dec 23: everywhere): its mark and count change as you tap, with no dimmed
  // screen, and it saves behind. If a save fails, it goes back as it was, with a notice. Once every tap is saved, the
  // server's count is what stays.
  function drawReacts(box, tally, target) {
    var copy = function (o) { var out = {}; REACTIONS.forEach(function (r) { var t = o && o[r] ? o[r] : { n: 0, mine: false }; out[r] = { n: t.n, mine: !!t.mine }; }); return out; };
    var saved = copy(tally), shown = copy(tally), pending = 0;
    var paint = function () {
      box.textContent = '';
      REACTIONS.forEach(function (r) {
        var t = shown[r];
        var b = button(r + (t.n ? ' ' + t.n : ''), 'small react' + (t.mine ? ' on' : ''), function () {
          if (!state.me) return openSignIn();
          t.mine = !t.mine; t.n = Math.max(0, t.n + (t.mine ? 1 : -1)); paint();
          pending++;
          api('react', { target: target, reaction: r }).then(function (d) {
            pending--;
            var fresh = target.indexOf('i:') === 0 ? d.itemReactions : reactionsOf(d.comments, target.slice(2));
            if (fresh) saved = copy(fresh);
            if (!pending) { shown = copy(saved); paint(); }
          }, function (err) {
            pending--;
            if (!pending) { shown = copy(saved); paint(); }
            toast(err.message || 'That reaction didn\'t save. Try again.', true);
          });
        });
        b.setAttribute('aria-pressed', t.mine ? 'true' : 'false');
        box.appendChild(b);
      });
    };
    paint();
  }
  // A comment's reactions, from a thread the backend sent back: the comment, or a reply under one.
  function reactionsOf(list, id) {
    var hit = null;
    (list || []).forEach(function (c) { if (c.id === id) hit = c.reactions; (c.replies || []).forEach(function (x) { if (x.id === id) hit = x.reactions; }); });
    return hit;
  }

  /* ── An item's comments ── */
  // Comments are for members (|S9-P25): signed out, the count shows, and opening it asks you to sign in.
  // The backend refuses them too, so nothing here is what keeps them private.
  function loadThread(box, key, tb) {
    if (!state.token) { drawWall(box); return; }
    box.textContent = '';
    box.appendChild(el('p', 'muted', 'Loading the comments…'));
    api('thread', { item: key }).then(function (d) {
      if (d.me && !state.me) { state.me = d.me; drawWho(); }
      drawThread(box, key, d, tb);
    }, function (err) { if (err.code === 'signed-out') drawWall(box); else failed(box, err); });
  }
  // Words only (your Dec 9 note): the Sign in at the top right is the way in, and signing in there opens them.
  function drawWall(box) {
    box.textContent = '';
    var w = el('div', 'wall');
    w.appendChild(el('p', null, 'Sign in to read the comments and join the conversation.'));
    box.appendChild(w);
  }
  function drawThread(box, key, d, tb) {
    box.textContent = '';
    var shown = d.comments.reduce(function (n, c) { return n + (c.hidden ? 0 : 1) + c.replies.filter(function (r) { return !r.hidden; }).length; }, 0);
    if (tb) tb.textContent = '💬 ' + (shown ? shown + ' comment' + (shown === 1 ? '' : 's') : 'Comment');
    if (!d.comments.length) box.appendChild(el('p', 'muted', 'No comments yet. Start the conversation.'));
    var redraw = function (t) { drawThread(box, key, t, tb); };
    var flash = null;
    d.comments.forEach(function (c) {
      var wrap = el('div', 'comment-wrap');
      wrap.appendChild(commentEl(c, key, d, redraw));
      c.replies.forEach(function (r) { var re = commentEl(r, key, d, redraw); re.classList.add('reply'); wrap.appendChild(re); });
      box.appendChild(wrap);
    });
    if (state.focus) {
      flash = box.querySelector('#c-' + state.focus);
      if (!flash) toast('That comment isn\'t here now.', true);
      state.focus = '';
    }
    if (flash) { flash.classList.add('flash'); setTimeout(function () { flash.scrollIntoView({ block: 'center' }); }, 0); }
    var form = el('div', 'composer');
    if (state.me) {
      var to = state.replyTo[key];
      if (to) {
        var rt = el('div', 'replying', 'Replying to ' + to.name + ' ');
        rt.appendChild(button('×', 'small', function () { delete state.replyTo[key]; redraw(d); }));
        form.appendChild(rt);
      }
      var ta = el('textarea'); ta.maxLength = 2000; ta.rows = 3; ta.placeholder = to ? 'Your reply' : 'Add a comment';
      ta.setAttribute('aria-label', to ? 'Your reply' : 'Add a comment');
      form.appendChild(ta);
      var err = el('p', 'err');
      var post = button(to ? 'Reply' : 'Post', 'primary', function () {
        err.textContent = '';
        act(post, to ? 'Replying…' : 'Posting…', function () { return api('comment', { item: key, text: ta.value, parent: to ? to.id : '' }); }, to ? 'Reply posted.' : 'Comment posted.')
          .then(function (t) { delete state.replyTo[key]; state.meetings = null; redraw(t); }, function (e) { err.textContent = e.message; });
      });
      form.appendChild(post); form.appendChild(err);
      if (to) setTimeout(function () { ta.focus(); }, 0);
    } else {
      form.appendChild(button('Sign in to comment', 'primary', function () { openSignIn(function () { drawWho(); loadThread(box, key, tb); }); }));
    }
    box.appendChild(form);
  }
  function commentEl(c, key, d, redraw) {
    var e = el('div', 'comment' + (c.hidden ? ' hidden-c' : ''));
    e.id = 'c-' + c.id;
    var h = el('div', 'c-head');
    h.appendChild(el('strong', null, c.name));
    if (c.runs) h.appendChild(el('span', 'runs-tag', 'Runs this ' + (d.item && d.item.kind === 'Grant' ? 'grant' : 'case')));   // |Q1177 (a)
    h.appendChild(el('span', 'muted', ' · ' + ago(c.at)));
    e.appendChild(h);
    if (c.hidden && !c.text) e.appendChild(el('p', 'muted', 'Hidden by an admin.'));
    else e.appendChild(el('p', 'c-text', c.text));
    var acts = el('div', 'c-acts'), reacts = el('div', 'reacts');
    drawReacts(reacts, c.reactions, 'c:' + c.id);
    acts.appendChild(reacts);
    if (state.me && !c.hidden) acts.appendChild(button('Reply', 'small link', function () { state.replyTo[key] = { id: c.id, name: c.name }; redraw(d); }));
    if (state.me && !c.mine) {
      var rep = button('Report', 'small link', function () {
        var why = prompt('What\'s wrong with this comment? (optional)');
        if (why === null) return;
        act(rep, 'Reporting…', function () { return api('report', { commentId: c.id, why: why }); }, function (d) {
          return d.already ? 'You reported this one already. An admin has it.' : 'Reported. An admin will look at it.';
        }).then(function () { rep.textContent = 'Reported'; rep.disabled = true; }, function () {});
      });
      acts.appendChild(rep);
    }
    if (isAdmin()) {
      var hb = button(c.hidden ? 'Show' : 'Hide', 'small link', function () {
        act(hb, c.hidden ? 'Showing…' : 'Hiding…', function () { return api('hide', { commentId: c.id, hidden: !c.hidden }); },
          c.hidden ? 'Shown again to everyone.' : 'Hidden. Only admins can see it now.').then(redraw, function () {});
      });
      acts.appendChild(hb);
    }
    e.appendChild(acts);
    return e;
  }

  /* ── Routes: #/ is the calendar; #/m/YYYY-MM-DD/body is a meeting; #/m/YYYY-MM-DD/body/item/comment
     opens that item's comments with the comment shown (a report email's link), and #/m/YYYY-MM-DD/body/item
     shows the item (the explorer's link); #/watersheds is the explorer, #/watersheds/<HUC-12> one watershed. ── */
  function route() {
    var m = /^#\/m\/(\d{4}-\d{2}-\d{2})\/([a-z-]+)(?:\/([^/]+)(?:\/(C[A-Za-z0-9]+))?)?/.exec(location.hash);
    window.scrollTo(0, 0);
    var focus = null;
    if (m && m[3]) { try { focus = { item: decodeURIComponent(m[3]), comment: m[4] || '' }; } catch (e) { focus = null; } }
    var ev = /^#\/e\/(E[A-Za-z0-9]+)(?:\/(C[A-Za-z0-9]+))?/.exec(location.hash);
    var ws = /^#\/watersheds(?:\/(\d{12}))?\/?$/.exec(location.hash);
    var gd = /^#\/guide\/([^/]+)\/?$/.exec(location.hash), guide = null;
    var cm = /^#\/c\/(K[0-9a-f]{10})(?:\/(C[A-Za-z0-9]+|subscribe))?\/?$/.exec(location.hash), sl = /^#\/s\/(confirm|stop)\/([0-9a-f]{32})\/?$/.exec(location.hash);
    if (gd) { try { guide = decodeURIComponent(gd[1]); } catch (e) { guide = null; } }
    if (cm) drawCase(cm[1], cm[2] || '');
    else if (sl) drawSubLink(sl[1], sl[2]);
    else if (guide) drawGuide(guide);
    else if (/^#\/agenda\/?$/.test(location.hash)) drawReader();
    else if (/^#\/documents\/?$/.test(location.hash)) drawLibrary();
    else if (/^#\/319\/?$/.test(location.hash)) draw319();
    else if (ws) drawSheds(ws[1] || '');
    else if (ev) drawEvent(ev[1], ev[2] || '');
    else if (m && bodyBySlug(m[2])) drawMeeting(m[1], bodyBySlug(m[2]), focus);
    else drawCalendar();
  }
  window.addEventListener('hashchange', route);
  // The preview opened from an email's link (?go=…, |S10-P4): the dev link's address is outside the page, so ask for it.
  if (preview() && google.script.url && google.script.url.getLocation) google.script.url.getLocation(function (loc) {
    var go = String(loc && loc.parameter && loc.parameter.go || '');
    if (/%2F/i.test(go)) { try { go = decodeURIComponent(go); } catch (e) { go = ''; } }   // whether or not it comes still encoded
    if (/^(c\/K[0-9a-f]{10}(\/(C[A-Za-z0-9]+|subscribe))?|s\/(confirm|stop)\/[0-9a-f]{32})$/.test(go)) location.hash = '#/' + go;
  });
  // A shared link (|Q1178 (a)): ?follow=K… opens that case's or grant's page with Subscribe open.
  var follow = /[?&]follow=(K[0-9a-f]{10})(?:&|$)/.exec(location.search);
  if (follow && !/^#\/./.test(location.hash)) {
    var to = '#/c/' + follow[1] + '/subscribe';
    if (history.replaceState) history.replaceState(null, '', location.pathname + to); else location.hash = to;
  }
  drawWho();
  // Once it's known you're an admin, the page is drawn again with an admin's buttons on it.
  // The real role: an admin's or archivist's page drawn again, unless the meeting's own answer already told it
  // (drawing it twice threw away a note box opened in between, Dec 12).
  if (state.token) api('me').then(function (d) {
    var was = state.me;
    state.me = d.me; state.guides = d.guides || []; if (!d.me) signedOut(); drawWho();
    if (d.me && (d.me.admin || d.me.archivist || d.me.caseworker || d.me.curator) && !(was && was.admin === d.me.admin && was.archivist === d.me.archivist && was.caseworker === d.me.caseworker && was.curator === d.me.curator)) route();
    else if (/^#\/guide\//.test(location.hash)) route();   // a guide opened from a link waits for this answer
    else if ($('pills')) drawPills($('pills'));          // the guides' pills, once it's known which this person reads
    autoTour();
  }, function () {});
  route();
})();

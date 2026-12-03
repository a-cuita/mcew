/* MCEW's public page: the meetings calendar, a meeting's agenda item by item, comments,
 * reactions, and signing in with an emailed code. Plain JavaScript; every bit of text
 * that came from a person is set with textContent, never as HTML. */
(function () {
  'use strict';
  var BODIES = { 'City Council': { abbr: 'CC', cls: 'cc', slug: 'city-council' }, 'Planning Commission': { abbr: 'PC', cls: 'pc', slug: 'planning-commission' },
    'Board of Adjustment': { abbr: 'BOA', cls: 'boa', slug: 'board-of-adjustment' } };
  var EV = { abbr: 'EV', cls: 'ev', name: 'Other events' };   // an admin's other events (|S9-P16)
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
  function button(label, cls, go) { var b = el('button', 'btn ' + (cls || ''), label); b.type = 'button'; b.addEventListener('click', go); return b; }
  // A press that waits on the backend shows it at once (|C1294): the button says what it's doing and
  // can't be pressed twice, and a notice says when it's done, or what went wrong.
  function act(b, doing, work, done) {
    var was = b.textContent;
    b.disabled = true; b.classList.add('busy'); if (doing) b.textContent = doing;
    return work().then(function (d) {
      b.classList.remove('busy'); b.disabled = false; b.textContent = was;
      if (done) toast(typeof done === 'function' ? done(d) : done);
      return d;
    }, function (err) {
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
  function hrefOf(x) { return x.body === 'Event' ? '#/e/' + x.id : '#/m/' + x.date + '/' + BODIES[x.body].slug; }
  function look(x) { return x.body === 'Event' ? EV : BODIES[x.body]; }

  /* ── The backend ── */
  function api(action, body) {
    if (!window.MCEW_API) return Promise.reject(Object.assign(new Error('not-connected'), { code: 'not-connected' }));
    var req = Object.assign({ action: action, token: state.token }, body || {});
    return fetch(window.MCEW_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(req) })
      .then(function (r) { return r.json(); })
      .then(function (j) {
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
  function drawWho() {
    var w = $('who');
    w.textContent = '';
    if (state.me) {
      w.appendChild(el('span', 'me', state.me.name + (state.me.admin ? ' · admin' : '')));
      if (state.me.admin) w.appendChild(button('Invite', 'small', openInvite));
      w.appendChild(button('Sign out', 'small', function () { api('signOut').catch(function () {}); signedOut(); route(); toast('Signed out.'); }));
    } else {
      w.appendChild(button('Sign in', 'small primary', openSignIn));
    }
  }
  function signedOut() { state.token = ''; state.me = null; store('del', 'mcew-token'); drawWho(); }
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
    var done = function () { go.disabled = false; };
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
      state.token = d.token; state.me = d.me; store('set', 'mcew-token', d.token);
      closeSignIn(); drawWho();
      if (si.after) si.after(); else route();
    }, function (err) { $('si-err').textContent = err.message; }).then(done);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!$('signin').hidden) closeSignIn();
    if (!$('invite').hidden) closeInvite();
    if (!$('entry').hidden) closeEntry();
    if (!$('mapsheet').hidden) closeMap();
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
  function drawCalendar() {
    var v = $('view');
    v.textContent = '';
    var intro = el('section', 'card intro');
    intro.appendChild(el('h1', null, 'The City\'s meetings, item by item'));
    intro.appendChild(el('p', 'muted', 'Open a meeting to see its agenda, each item on its own, and talk about the items with your neighbours.'));
    var legend = el('div', 'legend');
    Object.keys(BODIES).forEach(function (b) { var s = el('span', 'tag ' + BODIES[b].cls, b); legend.appendChild(s); });
    legend.appendChild(el('span', 'tag ' + EV.cls, EV.name));
    intro.appendChild(legend);
    if (state.me && state.me.admin) {
      var add = el('div', 'row');
      add.appendChild(button('Add to the calendar', 'small', function () { openEntry(null); }));
      intro.appendChild(add);
    }
    v.appendChild(intro);
    var cal = el('section', 'card'), list = el('section', 'card');
    v.appendChild(cal); v.appendChild(list);
    cal.appendChild(el('p', 'muted', 'Loading the meetings…'));
    var got = state.meetings ? Promise.resolve(state.meetings) : api('meetings').then(function (d) { state.meetings = d.meetings; return d.meetings; });
    got.then(function (ms) {
      if (!state.month) {
        var t = new Date();
        state.month = new Date(t.getFullYear(), t.getMonth(), 1);
      }
      drawMonth(cal, ms);
      drawComing(list, ms);
    }, function (err) { failed(cal, err); list.remove(); });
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
        var says = x.body === 'Event' ? x.title + (x.time ? ', ' + clock(x.time) : '') :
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
    a.appendChild(el('span', 'tag ' + b.cls, b.abbr));
    var t = el('span', 'mtext');
    t.appendChild(el('strong', null, x.body === 'Event' ? x.title : x.body));
    var bits = [shortDay(x.date)];
    if (x.time) bits.push(clock(x.time));
    if (x.body === 'Event') { if (x.place) bits.push(x.place); }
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
    if (!next.length) box.appendChild(el('p', 'muted', 'No meetings on the calendar yet.'));
    next.forEach(function (x) { box.appendChild(meetingRow(x)); });
    if (past.length) {
      box.appendChild(el('h3', null, 'Recently'));
      past.forEach(function (x) { box.appendChild(meetingRow(x)); });
    }
  }

  /* ── A meeting: its agenda, item by item ── */
  // `focus` (from a report email's link): {item, comment}: that item's comments open, the comment shown.
  function drawMeeting(date, body, focus) {
    var v = $('view'), b = BODIES[body];
    v.textContent = '';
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
      items.textContent = '';
      if (d.entry && d.entry.time) head.appendChild(el('p', 'when', clock(d.entry.time)));
      if (d.entry && d.entry.note) head.appendChild(el('p', 'note', d.entry.note));
      head.appendChild(el('p', 'muted', d.pending ? 'The agenda isn\'t posted yet. Its items show here once it is.' :
        d.items.length + ' item' + (d.items.length === 1 ? '' : 's') + ' on the agenda.'));
      if (state.me && state.me.admin) {
        var row = el('div', 'row');
        row.appendChild(button(d.entry ? 'Change' : 'Add a time or note', 'small', function () {
          openEntry(d.entry || { kind: body, date: date, time: '', note: '' });
        }));
        head.appendChild(row);
      }
      var want = focus && focus.item ? date + '|' + body + '|' + focus.item : '', found = null;
      d.items.forEach(function (it) {
        if (it.key === want) { state.open[it.key] = true; state.focus = focus.comment || ''; }
        var card = itemCard(it);
        if (it.key === want) found = card;
        items.appendChild(card);
      });
      if (want && !found) toast('That item isn\'t on this agenda now.', true);
      if (found) found.scrollIntoView({ block: 'start' });
    }, function (err) { failed(items, err); });
  }
  function itemCard(it) {
    var c = el('article', 'card item');
    c.id = 'item-' + it.key.replace(/[^A-Za-z0-9]+/g, '-');
    var top = el('div', 'item-top');
    top.appendChild(el('span', 'num', it.item ? 'Item ' + it.item : 'Item'));
    if (it.caseId) top.appendChild(el('span', 'case', it.caseId));
    if (it.outcome) top.appendChild(el('span', 'outcome', it.outcome + (it.vote ? ' · ' + it.vote : '')));
    c.appendChild(top);
    // ⋯, with Map in it (|S9-P17): for everyone once a pin is approved; for an admin, always. Nothing up front.
    if (it.pin === 'Approved' || (state.me && state.me.admin)) {
      var menu = el('div', 'menu'); menu.hidden = true;
      it.mapBtn = button(it.pin === 'Draft' ? 'Map (not public yet)' : 'Map', 'small', function () { menu.hidden = true; openMap(it); });
      menu.appendChild(it.mapBtn);
      var more = button('⋯', 'small more', function () { menu.hidden = !menu.hidden; more.setAttribute('aria-expanded', String(!menu.hidden)); });
      more.setAttribute('aria-label', 'More'); more.setAttribute('aria-expanded', 'false');
      top.appendChild(more);
      c.appendChild(menu);
    }
    if (it.subject) c.appendChild(el('p', 'subject', it.subject));
    var facts = [it.address, it.zoning ? 'Zoning: ' + it.zoning : '', it.representing ? 'For: ' + it.representing : '', it.presentedBy ? 'Presented by: ' + it.presentedBy : ''].filter(Boolean);
    if (facts.length) c.appendChild(el('p', 'muted facts', facts.join(' · ')));
    if (it.source && /^https?:\/\//.test(it.source)) { var s = el('a', 'src', 'Source'); s.href = it.source; s.target = '_blank'; s.rel = 'noopener'; c.appendChild(s); }
    talk(c, it.key, it.reactions, it.comments);
    return c;
  }
  // Reactions and 💬 under an agenda item or an event, and its comments when open.
  function talk(c, key, reactions, count) {
    var bar = el('div', 'bar');
    var reacts = el('div', 'reacts');
    drawReacts(reacts, reactions, 'i:' + key, function (t) { drawReacts(reacts, t.itemReactions, 'i:' + key, null); });
    bar.appendChild(reacts);
    var thread = el('div', 'thread');
    var tb = button('💬 ' + (count ? count + ' comment' + (count === 1 ? '' : 's') : 'Comment'), 'small talk', function () {
      state.open[key] = !state.open[key];
      if (state.open[key]) loadThread(thread, key, tb); else thread.textContent = '';
    });
    bar.appendChild(tb);
    c.appendChild(bar);
    c.appendChild(thread);
    if (state.open[key]) loadThread(thread, key, tb);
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
      if (state.me && state.me.admin) { var row = el('div', 'row'); row.appendChild(button('Change', 'small', function () { openEntry(e); })); c.appendChild(row); }
      if (focus) { state.open[e.key] = true; state.focus = focus; }
      talk(c, e.key, e.reactions, e.comments);
    }, function (err) { failed(c, err); });
  }

  /* ── Where an item is: its map (|S9-P17) ── */
  var CITY = [32.3668, -86.3000], VIEWBOX = '-86.55,32.55,-86.05,32.20';
  var mp = { map: null, layer: null, pin: null, it: null };
  var leaflet = null;
  function loadLeaflet() {
    if (leaflet) return leaflet;
    leaflet = new Promise(function (ok, no) {
      var css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'vendor/leaflet-1.9.4/leaflet.css'; document.head.appendChild(css);
      var js = document.createElement('script'); js.src = 'vendor/leaflet-1.9.4/leaflet.js';
      js.onload = function () { ok(window.L); }; js.onerror = function () { leaflet = null; no(new Error('The map didn\'t load. Try again.')); };
      document.head.appendChild(js);
    });
    return leaflet;
  }
  function openMap(it) {
    var admin = !!(state.me && state.me.admin);
    mp.it = it; mp.pin = null;
    $('mp-head').textContent = (it.item ? 'Item ' + it.item : 'Item') + (it.caseId ? ' · ' + it.caseId : '');
    $('mp-words').textContent = [it.subject, it.address].filter(Boolean).join('\n');
    $('mp-admin').hidden = !admin; $('mp-save').hidden = !admin; $('mp-approve').hidden = !admin; $('mp-suggest').hidden = true;
    $('mp-dir').hidden = true; $('mp-results').textContent = ''; $('mp-q').value = '';
    $('mp-say').textContent = 'Loading the map…';
    $('mapsheet').hidden = false;
    Promise.all([api('place', { item: it.key }), loadLeaflet()]).then(function (got) {
      var d = got[0], L = got[1];
      if (!mp.map) {
        mp.map = L.map('mp-map', { zoomControl: true });
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(mp.map);
        mp.map.on('click', function (e) { if (state.me && state.me.admin) placePin(e.latlng.lat, e.latlng.lng); });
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
    }, function (err) { $('mp-say').textContent = err.message; });
  }
  function placePin(lat, lng, quiet) {
    var admin = !!(state.me && state.me.admin), L = window.L;
    if (mp.pin) mp.pin.setLatLng([lat, lng]);
    else {
      mp.pin = L.marker([lat, lng], { draggable: admin, title: 'The pin' }).addTo(mp.layer);
      mp.pin.on('dragend', function () { mapSay('moved'); });
    }
    if (!quiet) { mp.map.panTo([lat, lng]); mapSay('moved'); }
    if (!admin) {
      $('mp-apple').href = 'https://maps.apple.com/?daddr=' + lat + ',' + lng;
      $('mp-google').href = 'https://www.google.com/maps/dir/?api=1&destination=' + lat + ',' + lng;
      $('mp-dir').hidden = false;
    }
  }
  function mapSay(st) {
    var admin = !!(state.me && state.me.admin);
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
      it.pin = d.state; mapSay(d.state);
      if (it.mapBtn) it.mapBtn.textContent = d.state === 'Draft' ? 'Map (not public yet)' : 'Map';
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
  function drawReacts(box, tally, target, after) {
    box.textContent = '';
    REACTIONS.forEach(function (r) {
      var t = tally && tally[r] ? tally[r] : { n: 0, mine: false };
      var b = button(r + (t.n ? ' ' + t.n : ''), 'small react' + (t.mine ? ' on' : ''), function () {
        if (!state.me) return openSignIn();
        act(b, null, function () { return api('react', { target: target, reaction: r }); }).then(function (d) {
          if (target.indexOf('i:') === 0) drawReacts(box, d.itemReactions, target, after);
          else if (after) after(d);
        }, function () {});
      });
      b.setAttribute('aria-pressed', t.mine ? 'true' : 'false');
      box.appendChild(b);
    });
  }

  /* ── An item's comments ── */
  function loadThread(box, key, tb) {
    box.textContent = '';
    box.appendChild(el('p', 'muted', 'Loading the comments…'));
    api('thread', { item: key }).then(function (d) { drawThread(box, key, d, tb); }, function (err) { failed(box, err); });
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
    h.appendChild(el('span', 'muted', ' · ' + ago(c.at)));
    e.appendChild(h);
    if (c.hidden && !c.text) e.appendChild(el('p', 'muted', 'Hidden by an admin.'));
    else e.appendChild(el('p', 'c-text', c.text));
    var acts = el('div', 'c-acts'), reacts = el('div', 'reacts');
    drawReacts(reacts, c.reactions, 'c:' + c.id, redraw);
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
    if (state.me && state.me.admin) {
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
     opens that item's comments with the comment shown (a report email's link). ── */
  function route() {
    var m = /^#\/m\/(\d{4}-\d{2}-\d{2})\/([a-z-]+)(?:\/([^/]+)(?:\/(C[A-Za-z0-9]+))?)?/.exec(location.hash);
    window.scrollTo(0, 0);
    var focus = null;
    if (m && m[3]) { try { focus = { item: decodeURIComponent(m[3]), comment: m[4] || '' }; } catch (e) { focus = null; } }
    var ev = /^#\/e\/(E[A-Za-z0-9]+)(?:\/(C[A-Za-z0-9]+))?/.exec(location.hash);
    if (ev) drawEvent(ev[1], ev[2] || '');
    else if (m && bodyBySlug(m[2])) drawMeeting(m[1], bodyBySlug(m[2]), focus);
    else drawCalendar();
  }
  window.addEventListener('hashchange', route);
  drawWho();
  // Once it's known you're an admin, the page is drawn again with an admin's buttons on it.
  if (state.token) api('me').then(function (d) { state.me = d.me; if (!d.me) signedOut(); drawWho(); if (d.me && d.me.admin) route(); }, function () {});
  route();
})();

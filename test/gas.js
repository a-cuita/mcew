// A small stand-in for Apps Script, enough for the backend: Sheets in memory, properties, mail,
// the cache, locks, digests and dates. load() runs the backend's files in it and returns the context.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

function sheet(name) {
  const sh = { name, data: [], frozen: 0 };
  const put = (r, c, v) => { while (sh.data.length <= r) sh.data.push([]); const row = sh.data[r]; while (row.length <= c) row.push(''); row[c] = v; };
  const lastRow = () => { let n = sh.data.length; while (n && !sh.data[n - 1].some(v => v !== '' && v != null)) n--; return n; };
  const lastCol = () => Math.max(0, ...sh.data.map(r => r.length));
  const range = (r, c, nr = 1, nc = 1) => {
    const rg = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => { const v = (sh.data[r - 1 + i] || [])[c - 1 + j]; return v == null ? '' : v; })),
      getValue: () => { const v = (sh.data[r - 1] || [])[c - 1]; return v == null ? '' : v; },
      setValues: vals => { vals.forEach((row, i) => row.forEach((v, j) => put(r - 1 + i, c - 1 + j, v))); return rg; },
      setValue: v => { put(r - 1, c - 1, v); return rg; }
    };
    return rg;
  };
  Object.assign(sh, {
    getName: () => name, getRange: range, getLastRow: lastRow,
    getDataRange: () => range(1, 1, Math.max(1, lastRow()), Math.max(1, lastCol())),
    appendRow: row => { const at = lastRow(); row.forEach((v, j) => put(at, j, v)); return sh; },
    deleteRow: r => { sh.data.splice(r - 1, 1); return sh; },
    setFrozenRows: n => { sh.frozen = n; return sh; }
  });
  return sh;
}
function book(id, name) {
  const b = { id, name, sheets: {} };
  Object.assign(b, {
    getId: () => id, getUrl: () => 'https://docs.example.org/' + id, getSheetByName: n => b.sheets[n] || null,
    insertSheet: n => (b.sheets[n] = sheet(n))
  });
  return b;
}

function load({ now = Date.now(), local = {} } = {}) {
  let clock = now;
  const books = {}, props = {}, cache = {}, mail = [];
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { super(...(a.length ? a : [clock])); }
    static now() { return clock; }
  }
  const ctx = {
    console, JSON, Math, Object, Array, String, Number, Boolean, RegExp, Error, parseFloat, parseInt, isNaN,
    Date: FakeDate,
    LOCAL: local,
    SpreadsheetApp: {
      openById: id => { if (!books[id]) throw new Error('No Sheet ' + id); return books[id]; },
      create: name => { const id = 'S' + (Object.keys(books).length + 1); return (books[id] = book(id, name)); }
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: k => (cache[k] && cache[k].until > clock ? cache[k].v : null), put: (k, v, s) => { cache[k] = { v, until: clock + s * 1000 }; }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    // Gmail's API, as the backend sends through it: the raw message read back into from, to, subject and body.
    Gmail: { Users: { Messages: { send: (msg, who) => {
      const mime = Buffer.from(msg.raw, 'base64url').toString('utf8'), [head, ...rest] = mime.split('\r\n\r\n');
      const h = n => ((head.split('\r\n').find(l => l.startsWith(n + ': ')) || '').slice(n.length + 2));
      const word = v => v.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (m, x) => Buffer.from(x, 'base64').toString('utf8'));
      // A two-part email (plain and formatted, |S10-P4): body is its plain words, html its formatted one.
      const cut = (/boundary="([^"]+)"/.exec(h('Content-Type')) || [])[1];
      if (cut) {
        const parts = rest.join('\r\n\r\n').split('--' + cut).map(p => p.replace(/^\r\n/, '')).filter(p => p && !p.startsWith('--'));
        const dec = p => { const [ph, ...pb] = p.split('\r\n\r\n'); return { type: (/Content-Type: ([^;\r]+)/.exec(ph) || [])[1], text: Buffer.from(pb.join('').replace(/\s+/g, ''), 'base64').toString('utf8') }; };
        const got = parts.map(dec), plain = got.find(x => x.type === 'text/plain'), html = got.find(x => x.type === 'text/html');
        mail.push({ who, raw: mime, from: word(h('From')), to: h('To'), subject: word(h('Subject')), body: plain ? plain.text : '', html: html ? html.text : '' });
        return;
      }
      mail.push({ who, raw: mime, from: word(h('From')), to: h('To'), subject: word(h('Subject')), body: Buffer.from(rest.join('').replace(/\s+/g, ''), 'base64').toString('utf8') });
    } } } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this; } }) },
    // DriveApp, for documents (|S9-P25): folders and files in memory, each file in one folder, with its sharing.
    DriveApp: (() => {
      const files = {}, folders = {}; let n = 0;
      const iter = list => { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; };
      const folder = (id, name) => {
        const f = { id, name, getId: () => id, getName: () => name,
          getFoldersByName: nm => iter(Object.values(folders).filter(x => x.parent === id && x.name === nm)),
          createFolder: nm => { const k = folder('F' + (++n), nm); k.parent = id; return k; },
          createFile: blob => { const fid = 'X' + (++n); const file = { id: fid, name: blob.getName(), type: blob.getContentType(), bytes: blob.getBytes(), parent: id, sharing: 'PRIVATE', created: new Date(clock),
              getId: () => fid, getName: () => file.name, getMimeType: () => file.type, getSize: () => file.bytes.length, getDateCreated: () => file.created,
              moveTo: to => { file.parent = to.getId(); return file; }, setSharing: (a, p) => { file.sharing = a + '/' + p; return file; } };
            files[fid] = file; return file; },
          getFiles: () => iter(Object.values(files).filter(x => x.parent === id)) };
        folders[id] = f; return f;
      };
      return { __files: files, __folders: folders, __folder: folder, Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', PRIVATE: 'PRIVATE' }, Permission: { VIEW: 'VIEW', NONE: 'NONE' },
        getFolderById: id => { if (!folders[id]) throw new Error('No folder ' + id); return folders[id]; },
        getFileById: id => { if (!files[id]) throw new Error('No file ' + id); return files[id]; } };
    })(),
    // HtmlService, for the preview (|S9-P22): a file of the backend's folder, or an error as Apps Script gives.
    HtmlService: { createHtmlOutputFromFile: n => {
      const f = path.join(__dirname, '..', 'backend', n + '.html');
      if (!fs.existsSync(f)) throw new Error('No HTML file named ' + n + ' was found.');
      const page = { html: fs.readFileSync(f, 'utf8'), title: '', meta: {} };
      page.setTitle = t => { page.title = t; return page; };
      page.addMetaTag = (k, v) => { page.meta[k] = v; return page; };
      return page;
    } },
    // Apps Script's geocoder: answers from the test's own table (ctx.__places), or ZERO_RESULTS.
    Maps: { newGeocoder: () => { const gc = { bounds: null, setBounds: (...b) => { gc.bounds = b; return gc; },
      geocode: a => { ctx.__geocoded.push(a); const hit = Object.keys(ctx.__places).find(k => a.startsWith(k));
        return hit ? { status: 'OK', results: [{ geometry: { location: ctx.__places[hit] }, formatted_address: a }] } : { status: 'ZERO_RESULTS', results: [] }; } }; return gc; } },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...crypto.createHash('sha256').update(String(s), 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => crypto.randomUUID(),
      base64Encode: (t) => Buffer.from(String(t), 'utf8').toString('base64'),
      base64Decode: (t) => [...Buffer.from(String(t), 'base64')].map(b => (b > 127 ? b - 256 : b)),
      newBlob: (bytes, type, name) => ({ getBytes: () => bytes, getContentType: () => type, getName: () => name }),
      base64EncodeWebSafe: (t) => Buffer.from(String(t), 'utf8').toString('base64url'),
      formatDate: (d, tz, fmt) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
          .formatToParts(d).map(x => [x.type, x.value]));
        return fmt.replace('yyyy', p.year).replace('MM', p.month).replace('dd', p.day).replace('HH', p.hour).replace('mm', p.minute);
      }
    }
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'backend');
  fs.readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'Local.js' && f !== 'Local.example.js').sort()
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f }));
  // The test's own handles.
  ctx.__books = books; ctx.__props = props; ctx.__mail = mail; ctx.__places = {}; ctx.__geocoded = [];
  ctx.__clock = ms => { clock = ms; };
  ctx.__tracker = (id, rows) => { const b = (books[id] = book(id, 'tracker')); const sh = b.insertSheet('Master Docket Tracker'); sh.data = rows.map(r => r.slice()); return b; };
  ctx.__api = (action, body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(Object.assign({ action }, body || {})) } }).s);
  return ctx;
}
module.exports = { load };

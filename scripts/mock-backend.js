#!/usr/bin/env node
/* Local stand-in for the Google Sheet, for testing sync without a Google account.

   It loads the real backend/Code.gs and runs its doGet / doPost against an in-memory
   fake spreadsheet, so the reducer and the sheet read/write code are the ones that ship.
   It does not prove Google's own behaviour (auth, redirects, latency, quotas).

     node scripts/mock-backend.js            → http://localhost:5181
     open http://localhost:5180/?backend=http://localhost:5181#/admin

   Extras:  /__down?on=1 (and on=0) fakes an outage,  /__dump shows the tabs,  /__reset clears them,
            /__code serves backend/Code.gs,  /__edit?r=5&c=5&v=TRUE types into the Line-up tab like a person would. */
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const gs = fs.readFileSync(path.join(root, 'backend/Code.gs'), 'utf8');
const js = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

// The reducer exists in both files. They must not drift.
const reducer = (src) => {
  const m = src.match(/\/\/ <reducer>[^\n]*\n([\s\S]*?)\/\/ <\/reducer>/);
  return m ? m[1].split('\n').map((l) => l.trim()).filter(Boolean).join('\n') : null;
};
if (!reducer(gs) || reducer(gs) !== reducer(js)) {
  console.error('The reducer in app.js and backend/Code.gs differ. Make them identical.');
  process.exit(1);
}

/* ── a just-enough fake of the Apps Script services ───────── */

const lit = (v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v);   // Sheets drops a leading apostrophe
class FakeSheet {
  constructor(name) { this.name = name; this.rows = []; }
  getLastRow() {
    let n = this.rows.length;
    while (n > 0 && !(this.rows[n - 1] || []).some((c) => c !== '' && c != null)) n -= 1;
    return n;
  }
  getRange(r, c, nr = 1, nc = 1) {
    const s = this;
    const range = {
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => {
        const v = (s.rows[r - 1 + i] || [])[c - 1 + j];
        return v == null ? '' : v;
      })),
      setValues(v) {
        if (v.length !== nr || v.some((row) => row.length !== nc)) throw new Error('setValues: size mismatch');
        v.forEach((row, i) => { const t = (s.rows[r - 1 + i] = s.rows[r - 1 + i] || []); row.forEach((x, j) => { t[c - 1 + j] = lit(x); }); });
        return proxy;
      },
      clearContent() { for (let i = 0; i < nr; i++) { const t = s.rows[r - 1 + i]; if (t) for (let j = 0; j < nc; j++) t[c - 1 + j] = ''; } return proxy; },
    };
    range.getDisplayValues = () => range.getValues().map((row) => row.map(String));
    range.getDisplayValue = () => String(range.getValues()[0][0]);
    range.setValue = (v) => { const t = (s.rows[r - 1] = s.rows[r - 1] || []); t[c - 1] = lit(v); return proxy; };
    range.insertCheckboxes = () => { for (let i = 0; i < nr; i++) { const t = (s.rows[r - 1 + i] = s.rows[r - 1 + i] || []); for (let j = 0; j < nc; j++) t[c - 1 + j] = false; } return proxy; };
    Object.assign(range, { getSheet: () => s, getRow: () => r, getColumn: () => c, getNumRows: () => nr, getNumColumns: () => nc });
    // number formats, fonts, colours: accepted and ignored
    const proxy = new Proxy(range, { get: (t, k) => (k in t ? t[k] : () => proxy) });
    return proxy;
  }
  clearContents() { this.rows = []; }
  getName() { return this.name; }
  getParent() { return ss; }
  getMaxRows() { return 1000; }
  getMaxColumns() { return 26; }
  setFrozenRows() {}
  setColumnWidth() {}
  clearFormats() {}
  hideColumns() {}
}
const tabs = new Map();
const props = new Map();
const ss = {
  getSheetByName: (n) => tabs.get(n) || null,
  insertSheet: (n) => { const s = new FakeSheet(n); tabs.set(n, s); return s; },
  getSpreadsheetTimeZone: () => 'America/Los_Angeles',
};
const sandbox = {
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ss,
    newDataValidation: () => { const b = new Proxy({}, { get: (_, k) => (k === 'build' ? () => ({}) : () => b) }); return b; },
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v) }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (content) => ({ content, setMimeType() { return this; } }) },
  Utilities: { formatDate: (d) => d.toLocaleTimeString('en-US'), getUuid: () => require('crypto').randomUUID() },
};
vm.createContext(sandbox);
vm.runInContext(gs, sandbox);
const seedSongs = () => {                       // the real sheet has the catalogue on a "For export" tab
  const t = ss.insertSheet('For export');
  t.rows = JSON.parse(fs.readFileSync(path.join(root, 'data/songs.json'), 'utf8')).map((x) => [x.artist, x.title]);
};
seedSongs();
sandbox.setup();

/* ── server ───────────────────────────────────────────────── */

let down = false;
const PORT = Number(process.env.PORT) || 5181;
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body, null, 1));
  };
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    return res.end();
  }
  if (url.pathname === '/__code') return send(200, fs.readFileSync(path.join(root, 'backend/Code.gs'), 'utf8'), 'text/plain; charset=utf-8');
  if (url.pathname === '/__edit') {            // pretend someone typed in a cell: /__edit?r=5&c=5&v=TRUE
    const q = url.searchParams;
    const sheet = tabs.get(q.get('tab') || 'Line-up');
    const range = sheet.getRange(Number(q.get('r')), Number(q.get('c')));
    const v = q.get('v');
    range.setValue(v === 'TRUE' ? true : v === 'FALSE' ? false : v);
    sandbox.onEdit({ range, value: v });
    return send(200, { edited: true });
  }
  if (url.pathname === '/__down') { down = url.searchParams.get('on') === '1'; return send(200, { down }); }
  if (url.pathname === '/__reset') { tabs.clear(); props.clear(); seedSongs(); sandbox.setup(); return send(200, { reset: true }); }
  if (url.pathname === '/__dump') return send(200, Object.fromEntries([...tabs].map(([n, s]) => [n, s.rows.slice(0, s.getLastRow())])));
  if (down) return send(503, { ok: false, error: 'mock outage' });
  if (req.method === 'GET') return send(200, sandbox.doGet({ parameter: Object.fromEntries(url.searchParams) }).content);
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => send(200, sandbox.doPost({ postData: { contents: body } }).content));
    return undefined;
  }
  return send(405, { ok: false });
}).listen(PORT, '127.0.0.1', () => console.log(`mock sheet backend on http://localhost:${PORT}`));

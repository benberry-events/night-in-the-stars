/**
 * A Night in the Stars — Google Sheets backend for the karaoke line-up.
 *
 * Paste this whole file into the Apps Script editor of the line-up spreadsheet
 * (Extensions → Apps Script), run `setup` once, then deploy it as a web app.
 * Full steps: backend/SETUP.md.
 *
 * Tabs it keeps:
 *   Line-up  human-readable. Now singing, up next, finished. Rewritten after every change.
 *            If the app dies, run the night from this tab by hand.
 *   data     machine tab. One row per performer with a stable id. The app reads and writes this.
 *   log      every change with its id, so a request retried after a Wi-Fi blip is never applied twice.
 */

var TAB_LINEUP = 'Line-up';
var TAB_DATA = 'data';
var TAB_LOG = 'log';
var HEADERS = ['id', 'status', 'order', 'name', 'artist', 'title', 'addedAt'];

/** Run once from the editor after pasting. Creates the tabs. Safe to run again. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTabs_(ss);
  writeLineup_(ss, readState_(ss));
}

/** Every iPad polls this for the current line-up. */
function doGet() {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureTabs_(ss);
    return json_(snapshot_(readState_(ss)));
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/** Changes arrive here as { ops: [...] }. One at a time, so two hosts editing at once queue up instead of overwriting. */
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var ops = (JSON.parse(e.postData.contents) || {}).ops || [];
    lock.waitLock(25000);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureTabs_(ss);
    var state = readState_(ss);
    var seen = seenOps_(ss);
    var applied = [];
    ops.forEach(function (op) {
      if (!op || !op.opId || seen[op.opId]) return;
      applyOp(state, op);
      seen[op.opId] = true;
      applied.push(op);
    });
    if (applied.length) {
      writeState_(ss, state);
      writeLineup_(ss, state);
      logOps_(ss, applied);
      bumpRev_();
    }
    return json_(snapshot_(state));
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

// <reducer> — keep identical in app.js and backend/Code.gs (scripts/mock-backend.js checks)
function applyOp(state, op) {
  const q = state.queue;
  const find = (id) => q.findIndex((e) => e.id === id);
  const has = (list, id) => (list || []).some((e) => e.id === id);
  const known = (id) => (state.now && state.now.id === id) || find(id) >= 0 || has(state.done, id) || has(state.removed, id);
  const clean = (e) => ({ id: String(e.id), name: String(e.name || '').trim().slice(0, 40), artist: String(e.artist || ''), title: String(e.title || ''), addedAt: e.addedAt || '' });
  const insertBefore = (entry, beforeId) => { const at = beforeId ? find(beforeId) : -1; if (at < 0) q.push(entry); else q.splice(at, 0, entry); };
  state.removed = state.removed || [];
  let i;
  switch (op.type) {
    case 'add':
      if (op.entry && op.entry.id && clean(op.entry).name && !known(String(op.entry.id))) q.push(clean(op.entry));
      break;
    case 'move':
      i = find(op.id);
      if (i >= 0 && op.beforeId !== op.id) insertBefore(q.splice(i, 1)[0], op.beforeId);
      break;
    case 'rename': {
      const name = String(op.name || '').trim().slice(0, 40);
      if (!name) break;
      if (state.now && state.now.id === op.id) state.now.name = name;
      else if ((i = find(op.id)) >= 0) q[i].name = name;
      break;
    }
    case 'remove':
      if (state.now && state.now.id === op.id) { state.removed.push(state.now); state.now = null; }
      else if ((i = find(op.id)) >= 0) state.removed.push(q.splice(i, 1)[0]);
      break;
    case 'restore': {          // undo of a remove
      if (!op.entry || !op.entry.id) break;
      const id = String(op.entry.id);
      const at = state.removed.findIndex((e) => e.id === id);
      const entry = at >= 0 ? state.removed.splice(at, 1)[0] : known(id) ? null : clean(op.entry);
      if (!entry) break;
      if (op.status === 'now' && !state.now) state.now = entry;
      else if (op.status === 'now') q.unshift(entry);
      else insertBefore(entry, op.beforeId);
      break;
    }
    case 'finish':
      if (state.now && state.now.id === op.id) { state.done.push(state.now); state.now = q.shift() || null; }
      break;
    case 'start':
      i = find(op.id);
      if (!state.now && i >= 0) state.now = q.splice(i, 1)[0];
      break;
    case 'back':
      if (state.now && state.now.id === op.id) { q.unshift(state.now); state.now = null; }
      break;
    case 'reset':             // clear the night: nobody on stage or waiting, every song available again
      if (state.now) state.removed.push(state.now);
      state.removed.push(...q, ...state.done);
      state.now = null; q.length = 0; state.done.length = 0;
      break;
  }
  return state;
}
// </reducer>

/* ── sheet reading and writing ─────────────────────────────── */

function ensureTabs_(ss) {
  var lineup = ss.getSheetByName(TAB_LINEUP) || ss.insertSheet(TAB_LINEUP, 0);
  var data = ss.getSheetByName(TAB_DATA) || ss.insertSheet(TAB_DATA);
  var log = ss.getSheetByName(TAB_LOG) || ss.insertSheet(TAB_LOG);
  if (data.getLastRow() < 1) { data.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]); data.setFrozenRows(1); }
  if (log.getLastRow() < 1) { log.getRange(1, 1, 1, 4).setValues([['time', 'opId', 'type', 'change']]); log.setFrozenRows(1); }
  return lineup;
}

function readState_(ss) {
  var sh = ss.getSheetByName(TAB_DATA);
  var state = { now: null, queue: [], done: [], removed: [] };
  var last = sh.getLastRow();
  if (last < 2) return state;
  sh.getRange(2, 1, last - 1, HEADERS.length).getValues()
    .filter(function (r) { return String(r[0]) !== ''; })
    .sort(function (a, b) { return Number(a[2]) - Number(b[2]); })
    .forEach(function (r) {
      var added = r[6] instanceof Date ? r[6].toISOString() : String(r[6] || '');
      var e = { id: String(r[0]), name: String(r[3]), artist: String(r[4]), title: String(r[5]), addedAt: added };
      var status = String(r[1]);
      if (status === 'now' && !state.now) state.now = e;
      else if (status === 'now' || status === 'queue') state.queue.push(e);
      else if (status === 'done') state.done.push(e);
      else state.removed.push(e);
    });
  return state;
}

function writeState_(ss, state) {
  var sh = ss.getSheetByName(TAB_DATA);
  var rows = [];
  function add(e, status) {
    rows.push([text_(e.id), status, String(rows.length), text_(e.name), text_(e.artist), text_(e.title), text_(e.addedAt || '')]);
  }
  if (state.now) add(state.now, 'now');
  state.queue.forEach(function (e) { add(e, 'queue'); });
  state.done.forEach(function (e) { add(e, 'done'); });
  state.removed.forEach(function (e) { add(e, 'removed'); });
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, HEADERS.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, HEADERS.length).setNumberFormat('@').setValues(rows);
}

function writeLineup_(ss, state) {
  var sh = ss.getSheetByName(TAB_LINEUP);
  var blank = ['', '', '', ''];
  var rows = [['A Night in the Stars — Line-up', '', '', 'Updated ' + stamp_(ss)], blank, ['NOW SINGING', 'Singer', 'Artist', 'Song']];
  rows.push(state.now ? ['', state.now.name, state.now.artist, state.now.title] : ['', '(nobody on stage)', '', '']);
  rows.push(blank, ['UP NEXT', 'Singer', 'Artist', 'Song']);
  state.queue.forEach(function (e, i) { rows.push([String(i + 1), e.name, e.artist, e.title]); });
  if (!state.queue.length) rows.push(['', '(nobody waiting)', '', '']);
  rows.push(blank, ['FINISHED', 'Singer', 'Artist', 'Song']);
  state.done.forEach(function (e, i) { rows.push([String(i + 1), e.name, e.artist, e.title]); });
  sh.clearContents();
  sh.getRange(1, 1, rows.length, 4).setNumberFormat('@')
    .setValues(rows.map(function (r) { return r.map(text_); }));
}

function seenOps_(ss) {
  var sh = ss.getSheetByName(TAB_LOG);
  var seen = {};
  var last = sh.getLastRow();
  if (last < 2) return seen;
  var from = Math.max(2, last - 1999);
  sh.getRange(from, 2, last - from + 1, 1).getValues().forEach(function (r) { seen[String(r[0])] = true; });
  return seen;
}

function logOps_(ss, ops) {
  var sh = ss.getSheetByName(TAB_LOG);
  var rows = ops.map(function (op) { return [new Date().toISOString(), text_(op.opId), text_(op.type), text_(JSON.stringify(op))]; });
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 4).setNumberFormat('@').setValues(rows);
}

/* ── small helpers ─────────────────────────────────────────── */

// A name like "=SUM(A1)" must land in the sheet as text, never as a formula.
function text_(v) {
  var s = String(v == null ? '' : v);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}

function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('rev') || 0); }
function bumpRev_() { PropertiesService.getScriptProperties().setProperty('rev', String(rev_() + 1)); }

function snapshot_(state) {
  return { ok: true, rev: rev_(), now: state.now, queue: state.queue, done: state.done };
}

function stamp_(ss) {
  return Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'h:mm:ss a');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

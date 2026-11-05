/**
 * A Night in the Stars — Google Sheets backend for the karaoke line-up.
 *
 * Paste this whole file into the Apps Script editor of the line-up spreadsheet
 * (Extensions → Apps Script), run `setup` once, then deploy it as a web app.
 * Full steps: backend/SETUP.md.
 *
 * Tabs it keeps:
 *   Line-up  the backup. Now singing, up next, finished, and the songs nobody has taken yet.
 *            Rewritten after every change. If the app dies, run the night from this tab by hand.
 *   data     machine tab. One row per performer with a stable id. The app reads and writes this.
 *   log      every change with its id, so a request retried after a Wi-Fi blip is never applied twice.
 */

var TAB_LINEUP = 'Line-up';
var TAB_DATA = 'data';
var TAB_LOG = 'log';
var TAB_SONGS = 'For export';   // the song catalogue, if the sheet has it: artist in column A, song in column B
var HEADERS = ['id', 'status', 'order', 'name', 'artist', 'title', 'addedAt'];
var LINEUP_COLS = 11;
var LINEUP_FORMAT = '2';        // bump to re-apply the Line-up tab's formatting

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

// The backup tab. Three blocks side by side, so every heading stays in the same cell however long the lists get:
//   A–D  now singing, then up next        F–H  finished        J–K  songs still available
function writeLineup_(ss, state) {
  var sh = ss.getSheetByName(TAB_LINEUP);
  var grid = [];
  function put(r, c, v) {
    while (grid.length < r) { var row = []; for (var k = 0; k < LINEUP_COLS; k++) row.push(''); grid.push(row); }
    grid[r - 1][c - 1] = v == null ? '' : String(v);
  }
  put(1, 1, 'A NIGHT IN THE STARS · KARAOKE LINE-UP');
  put(2, 1, 'Updated ' + stamp_(ss) + '. If the app stops working, run the night from this tab: type new sign-ups under UP NEXT, and move each singer to FINISHED when they are done.');

  put(4, 1, 'NOW SINGING'); put(4, 2, 'Singer'); put(4, 3, 'Artist'); put(4, 4, 'Song');
  if (state.now) { put(5, 2, state.now.name); put(5, 3, state.now.artist); put(5, 4, state.now.title); }
  else put(5, 2, '(nobody on stage)');

  put(7, 1, 'UP NEXT'); put(7, 2, 'Singer'); put(7, 3, 'Artist'); put(7, 4, 'Song');
  state.queue.forEach(function (e, i) { put(8 + i, 1, i + 1); put(8 + i, 2, e.name); put(8 + i, 3, e.artist); put(8 + i, 4, e.title); });
  if (!state.queue.length) put(8, 2, '(nobody waiting)');

  put(4, 6, 'FINISHED'); put(4, 7, 'Artist'); put(4, 8, 'Song');
  state.done.forEach(function (e, i) { put(5 + i, 6, e.name); put(5 + i, 7, e.artist); put(5 + i, 8, e.title); });

  var left = availableSongs_(ss, state);
  if (left) {
    put(4, 10, 'SONGS STILL AVAILABLE (' + left.length + ')'); put(4, 11, 'Song');
    left.forEach(function (song, i) { put(5 + i, 10, song[0]); put(5 + i, 11, song[1]); });
  }

  sh.clearContents();
  sh.getRange(1, 1, grid.length, LINEUP_COLS).setNumberFormat('@')
    .setValues(grid.map(function (r) { return r.map(text_); }));
  formatLineup_(sh);
}

// Songs from the catalogue tab that nobody has sung, is singing, or is waiting to sing. null if there is no catalogue tab.
function availableSongs_(ss, state) {
  var sh = ss.getSheetByName(TAB_SONGS);
  if (!sh) return null;
  var last = sh.getLastRow();
  if (last < 1) return [];
  var taken = {};
  function key(artist, title) { return fold_(artist) + '|' + fold_(title); }
  [state.now].concat(state.queue, state.done).forEach(function (e) { if (e) taken[key(e.artist, e.title)] = true; });
  return sh.getRange(1, 1, last, 2).getDisplayValues()
    .map(function (r) { return [String(r[0]).trim(), String(r[1]).trim()]; })
    .filter(function (r) { return r[0] && r[1] && !taken[key(r[0], r[1])]; })
    .sort(function (a, b) { return fold_(a[0]).localeCompare(fold_(b[0])) || fold_(a[1]).localeCompare(fold_(b[1])); });
}

function fold_(s) {
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// Column widths and heading styles. Applied once, since the headings never move.
function formatLineup_(sh) {
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('lineupFormat') === LINEUP_FORMAT) return;
    [110, 170, 200, 270, 24, 170, 200, 250, 24, 230, 290].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    sh.getRange(1, 1, 1, LINEUP_COLS).setFontSize(14).setFontWeight('bold');
    sh.getRange(2, 1, 1, LINEUP_COLS).setFontStyle('italic').setFontColor('#5f6368');
    [[4, 1, 4], [7, 1, 4], [4, 6, 3], [4, 10, 2]].forEach(function (h) {
      sh.getRange(h[0], h[1], 1, h[2]).setFontWeight('bold').setFontColor('#ffffff').setBackground('#1b2a4a');
    });
    sh.getRange(5, 2, 1, 3).setFontWeight('bold').setFontSize(12).setBackground('#f3e6d6');
    sh.setFrozenRows(2);
    props.setProperty('lineupFormat', LINEUP_FORMAT);
  } catch (err) {
    // Formatting is cosmetic. Never let it block a sign-up.
  }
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

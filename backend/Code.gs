/** @OnlyCurrentDoc  This script may only touch the spreadsheet it lives in. */

/**
 * A Night in the Stars — Google Sheets backend for the karaoke line-up.
 *
 * Paste this whole file into the Apps Script editor of the line-up spreadsheet
 * (Extensions → Apps Script), run `setup` once, then deploy it as a web app.
 * Full steps: backend/SETUP.md.
 *
 * Tabs it keeps:
 *   Line-up  the backup control panel. If the app dies, run the night from this tab: tick a box to finish
 *            a singer, start the next one, move someone up or remove them, and add a singer with a name
 *            and a song from a dropdown. Changes made here go through the same rules as the app, so the
 *            app shows them too. Rewritten after every change.
 *   data     machine tab. One row per performer with a stable id. The app reads and writes this.
 *   log      every change with its id, so a request retried after a Wi-Fi blip is never applied twice.
 */

var TAB_LINEUP = 'Line-up';
var TAB_DATA = 'data';
var TAB_LOG = 'log';
var TAB_SONGS = 'For export';   // the song catalogue, if the sheet has it: artist in column A, song in column B
var HEADERS = ['id', 'status', 'order', 'name', 'artist', 'title', 'addedAt'];
// Where things sit on the Line-up tab. Headings never move, so they are styled once.
var LINEUP_COLS = 14;
var LINEUP_FORMAT = '4';        // bump to re-apply the tab's formatting
var ROW_NOW = 5;                // the singer on stage
var ROW_ADD = 8;                // the yellow "add a singer" row
var ROW_QUEUE = 11;             // first row of UP NEXT
var COL_ACT = 5;                // tick boxes: Finished / Start next, Add, Move up
var COL_ACT2 = 6;               // tick box: Remove
var COL_PICK = 14;              // hidden helper column feeding the song dropdown
var PICK_SEP = ' \u2013 ';      // "Artist – Song"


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
  try {
    var ops = (JSON.parse(e.postData.contents) || {}).ops || [];
    return json_(snapshot_(applyOps_(SpreadsheetApp.getActiveSpreadsheet(), ops)));
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/** Applies changes under a lock and rewrites the tabs. Used by the app (doPost) and by the sheet itself (onEdit). */
function applyOps_(ss, ops, clearInputs) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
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
      writeLineup_(ss, state, clearInputs);
      logOps_(ss, applied);
      bumpRev_();
    }
    return state;
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/**
 * Runs whenever someone edits the sheet by hand. On the Line-up tab it turns a tick or a typed name into
 * the same change the app would make, so the sheet works as a second set of controls.
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;
    var sh = e.range.getSheet();
    if (sh.getName() !== TAB_LINEUP || e.range.getNumRows() !== 1 || e.range.getNumColumns() !== 1) return;
    var r = e.range.getRow();
    var c = e.range.getColumn();
    var ticked = String(e.value).toUpperCase() === 'TRUE';
    var ss = sh.getParent();
    var state = readState_(ss);
    var op = null;

    if (r === ROW_NOW && c === COL_ACT && ticked) {
      if (state.now) op = { type: 'finish', id: state.now.id };
      else if (state.queue.length) op = { type: 'start', id: state.queue[0].id };
    } else if (r === ROW_ADD && c === COL_ACT && ticked) {
      var typed = sh.getRange(ROW_ADD, 2, 1, 2).getDisplayValues()[0];
      var name = String(typed[0]).trim();
      var pick = String(typed[1]).trim();
      var song = null;
      (availableSongs_(ss, state) || []).forEach(function (x) { if (!song && x[0] + PICK_SEP + x[1] === pick) song = x; });
      if (!name || !song) {
        e.range.setValue(false);
        sh.getRange(ROW_ADD, 4).setValue('← type a name and pick a song first');
        return;
      }
      op = { type: 'add', entry: { id: 'sheet-' + Utilities.getUuid(), name: name, artist: song[0], title: song[1], addedAt: new Date().toISOString() } };
    } else if (r >= ROW_QUEUE && (c === COL_ACT || c === COL_ACT2) && ticked) {
      var i = r - ROW_QUEUE;
      var entry = state.queue[i];
      // Only act if the row still shows the singer we think it does (the app may have changed the list meanwhile).
      if (entry && String(sh.getRange(r, 2).getDisplayValue()).trim() === entry.name) {
        if (c === COL_ACT2) op = { type: 'remove', id: entry.id };
        else if (i > 0) op = { type: 'move', id: entry.id, beforeId: state.queue[i - 1].id };
      }
    } else if (r >= ROW_QUEUE && c === 2 && e.value && state.queue[r - ROW_QUEUE]) {
      op = { type: 'rename', id: state.queue[r - ROW_QUEUE].id, name: String(e.value) };   // retyped a singer's name
    }

    if (op) { op.opId = 'sheet-' + Utilities.getUuid(); applyOps_(ss, [op], op.type === 'add'); }
    else if (ticked) writeLineup_(ss, state);     // a tick that does nothing: put the tab back as it was
  } catch (err) {
    console.error('onEdit: ' + (err && err.stack ? err.stack : err));   // shows under Executions; the sheet is left as it is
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
    case 'unfinish': {        // undo of a finish: back on stage; whoever came up after them returns to the front
      const at = state.done.findIndex((e) => e.id === op.id);
      if (at < 0) break;
      if (state.now) q.unshift(state.now);
      state.now = state.done.splice(at, 1)[0];
      break;
    }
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

// The backup control panel. Blocks sit side by side so every heading stays in the same cell however long the lists get:
//   A–F  now singing, add a singer, up next (with tick boxes)     H–J  finished     L–M  songs still available
function writeLineup_(ss, state, clearInputs) {
  var sh = ss.getSheetByName(TAB_LINEUP);
  formatLineup_(sh);
  // Keep whatever is half-typed in the yellow cells, unless this write is the add that just used it.
  var typed = clearInputs ? ['', ''] : sh.getRange(ROW_ADD, 2, 1, 2).getDisplayValues()[0];
  var grid = [];
  function put(r, c, v) {
    while (grid.length < r) { var row = []; for (var k = 0; k < LINEUP_COLS; k++) row.push(''); grid.push(row); }
    grid[r - 1][c - 1] = v == null ? '' : String(v);
  }
  var n = state.queue.length;

  put(1, 1, 'A NIGHT IN THE STARS · KARAOKE BACKUP');
  put(2, 1, 'Updated ' + stamp_(ss) + '. If the app stops working, run the night from here: tick a box to act, and use the yellow cells to add a singer. Changes made here show up in the app too.');

  put(4, 1, 'NOW SINGING'); put(4, 2, 'Singer'); put(4, 3, 'Artist'); put(4, 4, 'Song');
  put(4, COL_ACT, state.now ? 'Finished' : 'Start next');
  if (state.now) { put(ROW_NOW, 2, state.now.name); put(ROW_NOW, 3, state.now.artist); put(ROW_NOW, 4, state.now.title); }
  else put(ROW_NOW, 2, n ? '(nobody on stage — tick to start ' + state.queue[0].name + ')' : '(nobody on stage)');

  put(7, 1, 'ADD A SINGER'); put(7, 2, 'Singer name'); put(7, 3, 'Song (pick from the list)'); put(7, COL_ACT, 'Add');
  put(ROW_ADD, 2, typed[0]); put(ROW_ADD, 3, typed[1]);

  put(10, 1, 'UP NEXT'); put(10, 2, 'Singer'); put(10, 3, 'Artist'); put(10, 4, 'Song'); put(10, COL_ACT, 'Move up'); put(10, COL_ACT2, 'Remove');
  state.queue.forEach(function (e, i) { put(ROW_QUEUE + i, 1, i + 1); put(ROW_QUEUE + i, 2, e.name); put(ROW_QUEUE + i, 3, e.artist); put(ROW_QUEUE + i, 4, e.title); });
  if (!n) put(ROW_QUEUE, 2, '(nobody waiting)');

  put(4, 8, 'FINISHED'); put(4, 9, 'Artist'); put(4, 10, 'Song');
  state.done.forEach(function (e, i) { put(5 + i, 8, e.name); put(5 + i, 9, e.artist); put(5 + i, 10, e.title); });

  var left = availableSongs_(ss, state);
  if (left) {
    put(4, 12, 'SONGS STILL AVAILABLE (' + left.length + ')'); put(4, 13, 'Song');
    left.forEach(function (song, i) { put(5 + i, 12, song[0]); put(5 + i, 13, song[1]); put(5 + i, COL_PICK, song[0] + PICK_SEP + song[1]); });
  }

  sh.clearContents();
  sh.getRange(1, 1, grid.length, LINEUP_COLS).setValues(grid.map(function (r) { return r.map(text_); }));

  // Tick boxes only where there is something to act on.
  sh.getRange(4, COL_ACT, sh.getMaxRows() - 3, 2).clearDataValidations();
  if (state.now || n) sh.getRange(ROW_NOW, COL_ACT).insertCheckboxes();
  sh.getRange(ROW_ADD, COL_ACT).insertCheckboxes();
  if (n > 1) sh.getRange(ROW_QUEUE + 1, COL_ACT, n - 1, 1).insertCheckboxes();
  if (n) sh.getRange(ROW_QUEUE, COL_ACT2, n, 1).insertCheckboxes();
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

// Column widths, heading styles, the yellow input cells and the song dropdown. Applied once per LINEUP_FORMAT.
function formatLineup_(sh) {
  try {
    var props = PropertiesService.getScriptProperties();
    if (props.getProperty('lineupFormat') === LINEUP_FORMAT) return;
    var rows = sh.getMaxRows();
    sh.clearFormats();
    sh.getRange(1, 1, rows, sh.getMaxColumns()).clearDataValidations();
    [120, 200, 240, 260, 96, 80, 24, 170, 190, 230, 24, 220, 280, 60].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    // Everything except the tick-box columns is plain text, so "867-5309" stays a song and not a number.
    sh.getRange(1, 1, rows, 4).setNumberFormat('@');
    sh.getRange(1, 8, rows, 3).setNumberFormat('@');
    sh.getRange(1, 12, rows, 3).setNumberFormat('@');
    sh.getRange(1, COL_ACT, rows, 2).setNumberFormat('General');   // a tick in a text cell becomes the word TRUE
    sh.getRange(1, 1, 1, LINEUP_COLS).setFontSize(14).setFontWeight('bold');
    sh.getRange(2, 1, 1, LINEUP_COLS).setFontStyle('italic').setFontColor('#5f6368');
    [[4, 1, 5], [7, 1, 5], [10, 1, 6], [4, 8, 3], [4, 12, 2]].forEach(function (h) {
      sh.getRange(h[0], h[1], 1, h[2]).setFontWeight('bold').setFontColor('#ffffff').setBackground('#1b2a4a');
    });
    sh.getRange(ROW_NOW, 2, 1, 3).setFontWeight('bold').setFontSize(12).setBackground('#f3e6d6');
    sh.getRange(ROW_ADD, 2, 1, 2).setBackground('#fff4c2');
    sh.getRange(4, COL_ACT, rows - 3, 2).setHorizontalAlignment('center');
    sh.getRange(ROW_ADD, 3).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInRange(sh.getRange(5, COL_PICK, 500, 1), true).setAllowInvalid(false).build());
    sh.hideColumns(COL_PICK);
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

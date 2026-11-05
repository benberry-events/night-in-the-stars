/* A Night in the Stars — karaoke line-up.
   One page, three routes:
     #/display       the celestial screen guests see
     #/admin         host view, "Up Next"
     #/admin/songs   host view, "Available Songs"
   State lives in localStorage, so the display and admin stay in sync across tabs on one device. */
(() => {
  'use strict';

  const STORE_KEY = 'night-in-the-stars.v1';
  const MINUTES_PER_SONG = 4;   // display estimate: row n (1-based) waits about 4n + 1 minutes
  const FITS_ON_SCREEN = 5;     // rows the display holds before the line-up starts scrolling

  const $app = document.getElementById('app');
  const SONGS = (window.SONGS || []).map((s, i) => ({ id: 's' + i, artist: s.artist, title: s.title }));

  /* ── helpers ─────────────────────────────────────────────── */

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const sortKey = (s) => fold(s).replace(/^the\s+/, '').replace(/^[^a-z0-9]+/, '');
  const letterOf = (s) => { const c = sortKey(s).charAt(0).toUpperCase(); return c >= 'A' && c <= 'Z' ? c : '#'; };
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

  const ICON = {
    grip: '<svg width="6" height="6" viewBox="0 0 6 6" aria-hidden="true"><path d="M0 1h5.5M0 5h5.5" stroke="currentColor" stroke-width="1" fill="none"/></svg>',
    up: '<svg width="12" height="7" viewBox="0 0 12 7" aria-hidden="true"><path d="M1 6l5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg width="12" height="7" viewBox="0 0 12 7" aria-hidden="true"><path d="M1 1l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    dots: '<svg width="15" height="3" viewBox="0 0 15 3" aria-hidden="true"><circle cx="1.5" cy="1.5" r="1.5" fill="currentColor"/><circle cx="7.5" cy="1.5" r="1.5" fill="currentColor"/><circle cx="13.5" cy="1.5" r="1.5" fill="currentColor"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="6" cy="6" r="5.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5l5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    arrow: '<svg class="go" width="16" height="13" viewBox="0 0 16 13" aria-hidden="true"><path fill="#ddc0a1" d="M9.394 13c-.327 0-.593-.101-.798-.303-.206-.202-.309-.456-.309-.763 0-.16.029-.306.085-.439.064-.139.149-.254.256-.345l1.606-1.609L13.628 6.5l-3.394-3.031-1.606-1.609a1.06 1.06 0 0 1-.256-.345 1.13 1.13 0 0 1-.085-.449c0-.3.103-.55.309-.752C8.801.105 9.067 0 9.394 0c.298 0 .567.115.808.345l5.436 5.329c.241.23.362.505.362.826 0 .327-.121.603-.362.826l-5.436 5.329c-.241.23-.51.345-.808.345ZM1.17 7.629c-.355 0-.638-.105-.851-.314C.106 7.106 0 6.834 0 6.5c0-.327.106-.596.319-.805.213-.209.497-.313.851-.313h9.436l3.17.199c.291.021.525.111.702.271.185.16.277.376.277.648 0 .279-.092.498-.277.658-.177.16-.411.251-.702.272l-3.17.199H1.17Z"/></svg>',
  };

  /* ── state ───────────────────────────────────────────────── */

  const blank = () => ({ now: null, queue: [], done: [] });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && Array.isArray(s.queue)) return { now: s.now || null, queue: s.queue, done: Array.isArray(s.done) ? s.done : [] };
    } catch (_) { /* fall through to a blank night */ }
    return blank();
  }
  let state = load();
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (_) { /* private mode: keep going in memory */ }
  }
  function commit() { persist(); render(); }

  // ?demo fills an empty night with the line-up from the Figma file. It never overwrites a real one.
  if (/[?&]demo\b/.test(location.search) && !state.now && !state.queue.length) {
    const e = (name, artist, title) => ({ id: uid(), name, artist, title });
    state = {
      now: e('Ben Berry', 'Taylor Swift', 'Shake It Up'),
      queue: [
        e('Jessica H.', 'Lady Gaga', 'Mary on a Cross'),
        e('Logie', 'Bon Jovi', 'Livin’ on a Prayer'),
        e('Stephi!!!', 'Sufjan Stevens', 'The Black Hawk War'),
        e('Amanda L.', 'Glass Animals', 'Agnes'),
        e('Logie', 'Sabrina Carpenter', 'Espresso'),
      ],
      done: [],
    };
    persist();
  }

  // Things that should not survive a reload.
  const ui = { query: '', sort: 'artist', menu: null, selected: null, modal: null, toast: null, fresh: null };
  let toastTimer = 0;

  /* ── routing ─────────────────────────────────────────────── */

  function route() {
    const h = location.hash.replace(/^#/, '');
    if (h.startsWith('/display')) return 'display';
    if (h.startsWith('/admin/songs')) return 'songs';
    return 'admin';
  }

  /* ── display ─────────────────────────────────────────────── */

  function displayView() {
    const { now, queue } = state;
    const long = queue.length > FITS_ON_SCREEN;
    const rows = queue.map((q, i) => `
      <li class="lineup-row">
        <div class="who">
          <span class="name trim">${esc(q.name)}</span>
          ${i > 0 ? `<span class="est trim">est ${(i + 1) * MINUTES_PER_SONG + 1} mins</span>` : ''}
        </div>
        <span class="song trim">${esc(q.artist)} - ${esc(q.title)}</span>
      </li>`).join('');
    return `
      <main class="display">
        <div class="stage">
          <img class="corner-stars top" src="assets/corner-stars.svg" width="941" height="43" alt="">
          <a class="to-admin" href="#/admin" aria-label="Open the host view"></a>
          <div class="content${long ? ' is-long' : ''}">
            <section class="now-card" aria-label="Now singing">
              <img class="rays left" src="assets/rays-left.png" alt="">
              <img class="rays right" src="assets/rays-right.png" alt="">
              <h1 class="now-name trim">${esc(now ? now.name : 'Karaoke')}</h1>
              <p class="now-song trim">${now ? `${esc(now.title)} - ${esc(now.artist)}` : 'A Night in the Stars'}</p>
            </section>
            ${queue.length ? `<h2 class="coming-up">COMING UP NEXT</h2><ol class="lineup">${rows}</ol>` : ''}
          </div>
          <img class="bottom-fade" src="assets/bottom-fade.png" width="849" height="161" alt="">
          <img class="corner-stars bottom" src="assets/corner-stars.svg" width="941" height="43" alt="">
        </div>
      </main>`;
  }

  // The display is drawn at 976 × 1366 (the Figma frame) and scaled to whatever screen it lands on.
  function fitDisplay() {
    const stage = $app.querySelector('.stage');
    if (!stage) return;
    const s = Math.min(innerWidth / 976, innerHeight / 1366);
    stage.style.setProperty('--s', s);
    stage.style.setProperty('--sx', (innerWidth - 976 * s) / 2 + 'px');
    stage.style.setProperty('--sy', (innerHeight - 1366 * s) / 2 + 'px');
    const name = stage.querySelector('.now-name');
    if (name) {            // long names shrink to stay between the rays
      let size = 42;
      name.style.fontSize = size + 'px';
      while (name.scrollWidth > 560 && size > 22) { size -= 1; name.style.fontSize = size + 'px'; }
    }
  }

  let wakeLock = null;
  async function keepAwake(on) {
    try {
      if (on && !wakeLock && 'wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    } catch (_) { /* not allowed right now; the screen may dim */ }
  }

  /* ── admin ───────────────────────────────────────────────── */

  const tune = (e) => `${esc(e.artist)} – ${esc(e.title)}`;

  function adminView(r) {
    return `
      <div class="admin">
        <header class="topbar">
          <nav class="crumbs" aria-label="Breadcrumb">
            <a href="#/display" title="Open the guest display">A Night in the Stars</a>
            <span class="sep">›</span>
            <span class="here">Live Karaoke Admin</span>
          </nav>
        </header>
        <div class="wrap">
          <nav class="segmented" aria-label="Views">
            <a class="seg${r === 'admin' ? ' is-on' : ''}" href="#/admin"><span class="trim">Up Next</span></a>
            <a class="seg${r === 'songs' ? ' is-on' : ''}" href="#/admin/songs"><span class="trim">Available Songs</span></a>
          </nav>
          ${r === 'songs' ? songsView() : upNextView()}
        </div>
      </div>`;
  }

  function menuView(i, n) {
    return `
      <div class="menu${n > 3 && i >= n - 2 && i > 2 ? '' : ''}" role="menu">
        <div class="menu-group">
          <button class="menu-item" role="menuitem" data-act="top" ${i === 0 ? 'disabled' : ''}>Move to top <kbd>⇧↑</kbd></button>
          <button class="menu-item" role="menuitem" data-act="up" ${i === 0 ? 'disabled' : ''}>Move up <kbd>↑</kbd></button>
          <button class="menu-item" role="menuitem" data-act="down" ${i === n - 1 ? 'disabled' : ''}>Move down <kbd>↓</kbd></button>
        </div>
        <div class="menu-group">
          <button class="menu-item" role="menuitem" data-act="rename">Rename singer… <kbd>R</kbd></button>
        </div>
        <div class="menu-group">
          <button class="menu-item is-danger" role="menuitem" data-act="remove">Remove from line-up <kbd>⌫</kbd></button>
        </div>
      </div>`;
  }

  function upNextView() {
    const { now, queue } = state;
    const n = queue.length;
    const nowRow = now ? `
        <span class="grip">${ICON.grip}</span>
        <span class="singer">${esc(now.name)}</span>
        <span class="tune">${esc(now.title)} – ${esc(now.artist)}</span>
        <span class="spacer"></span>
        <button class="icon-btn" data-act="now-menu" aria-label="More for ${esc(now.name)}" aria-expanded="${ui.menu === 'now'}">${ICON.down}</button>
        <button class="btn-ghost" data-act="finish"><span class="trim">Mark finished</span></button>
        ${ui.menu === 'now' ? `
          <div class="menu" role="menu" style="right:${155}px">
            <div class="menu-group">
              <button class="menu-item" role="menuitem" data-act="now-back">Back to the line-up</button>
              <button class="menu-item" role="menuitem" data-act="now-rename">Rename singer…</button>
            </div>
            <div class="menu-group">
              <button class="menu-item is-danger" role="menuitem" data-act="now-remove">Remove from line-up</button>
            </div>
          </div>` : ''}` : `
        <span class="grip">${ICON.grip}</span>
        <span class="idle">Nobody on stage</span>
        <span class="spacer"></span>
        ${n ? `<button class="btn-ghost" data-act="start"><span class="trim">Start ${esc(queue[0].name)}</span></button>` : ''}`;

    const rows = queue.map((q, i) => `
      <li class="q-row${ui.selected === q.id ? ' is-selected' : ''}${ui.fresh === q.id ? ' is-new' : ''}" data-id="${q.id}">
        <span class="grip" data-grip aria-hidden="true">${ICON.grip}</span>
        <span class="idx">${i + 1}</span>
        <span class="singer">${esc(q.name)}</span>
        <span class="tune">${tune(q)}</span>
        <span class="spacer"></span>
        <button class="icon-btn" data-act="up" aria-label="Move ${esc(q.name)} up" ${i === 0 ? 'disabled' : ''}>${ICON.up}</button>
        <button class="icon-btn" data-act="down" aria-label="Move ${esc(q.name)} down" ${i === n - 1 ? 'disabled' : ''}>${ICON.down}</button>
        <button class="icon-btn dots" data-act="menu" aria-label="More for ${esc(q.name)}" aria-haspopup="menu" aria-expanded="${ui.menu === q.id}">${ICON.dots}</button>
        ${ui.menu === q.id ? menuView(i, n) : ''}
      </li>`).join('');

    return `
      <h2 class="h h-first">Currently Performing <span class="live-dot${now ? '' : ' is-off'}"></span></h2>
      <div class="now-row">${nowRow}</div>
      <h2 class="h h-next">Up next <span class="badge">${n}</span></h2>
      ${n ? `<ol class="queue">${rows}</ol>`
          : `<p class="empty queue">No one in the line-up yet. <a href="#/admin/songs">Add a performer</a></p>`}`;
  }

  /* ── songs ───────────────────────────────────────────────── */

  function groupedSongs() {
    const q = fold(ui.query.trim());
    const by = ui.sort === 'song' ? 'title' : 'artist';
    const other = by === 'title' ? 'artist' : 'title';
    const list = SONGS
      .filter((s) => !q || fold(s.artist).includes(q) || fold(s.title).includes(q))
      .sort((a, b) => sortKey(a[by]).localeCompare(sortKey(b[by])) || sortKey(a[other]).localeCompare(sortKey(b[other])));
    const groups = new Map();
    for (const s of list) {
      const L = letterOf(s[by]);
      if (!groups.has(L)) groups.set(L, []);
      groups.get(L).push(s);
    }
    return { groups, by, other, count: list.length };
  }

  function songListView() {
    const { groups, by, other, count } = groupedSongs();
    if (!count) return `<p class="empty">No songs match “${esc(ui.query.trim())}”.</p>`;
    let html = '';
    for (const [L, songs] of groups) {
      html += `<h3 class="letter" id="letter-${L === '#' ? 'num' : L}">${L}</h3><div class="group">`;
      html += songs.map((s) => `
        <button class="song-row${ui.modal && ui.modal.songId === s.id ? ' is-picked' : ''}" data-act="pick" data-song="${s.id}">
          <span class="t">${esc(s[by])}</span><span class="s">${esc(s[other])}</span>${ICON.arrow}
        </button>`).join('');
      html += '</div>';
    }
    return html;
  }

  function indexView() {
    const { groups } = groupedSongs();
    const letters = (groups.has('#') ? ['#'] : []).concat('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''));
    return letters.map((L) => `<button data-act="jump" data-letter="${L}" ${groups.has(L) ? '' : 'disabled'}>${L}</button>`).join('');
  }

  function songsView() {
    return `
      <h2 class="h h-songs">Add a performer</h2>
      <div class="search-row">
        <label class="search">${ICON.search}
          <input id="search" type="search" placeholder="Search songs or artists" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(ui.query)}">
        </label>
        <button class="pill${ui.sort === 'artist' ? ' is-on' : ''}" data-act="sort" data-sort="artist"><span class="trim">By Artist</span></button>
        <button class="pill${ui.sort === 'song' ? ' is-on' : ''}" data-act="sort" data-sort="song"><span class="trim">By Song</span></button>
      </div>
      <div class="songs">
        <div class="song-list" id="song-list">${songListView()}</div>
        <nav class="index" id="index" aria-label="Jump to letter">${indexView()}</nav>
      </div>`;
  }

  /* ── modal + toast ───────────────────────────────────────── */

  function modalView() {
    const m = ui.modal;
    if (!m) return '';
    const renaming = m.mode === 'rename';
    return `
      <div class="scrim" data-act="close-modal">
        <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-sheet>
          <h2 id="sheet-title">${renaming ? 'Rename singer' : 'Add to “Up Next” List'}</h2>
          <span class="label label-song">Song</span>
          <div class="song-card"><span class="t">${esc(m.title)}</span><span class="s">by ${esc(m.artist)}</span></div>
          <label class="label label-name" for="performer">Performer</label>
          <input class="field" id="performer" name="performer" type="text" placeholder="Who’s singing?" maxlength="40"
                 autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" value="${esc(m.name || '')}">
          <p class="helper">This is how they’ll appear on the Up Next list.</p>
          <button class="btn-primary" type="submit" ${(m.name || '').trim() ? '' : 'disabled'}><span class="trim">Confirm</span></button>
        </form>
      </div>`;
  }

  function toastView() {
    if (!ui.toast) return '';
    return `<div class="toast" role="status">${esc(ui.toast.text)}${ui.toast.undo ? '<button data-act="undo">Undo</button>' : ''}</div>`;
  }
  function toast(text, undo) {
    clearTimeout(toastTimer);
    ui.toast = { text, undo: undo || null };
    toastTimer = setTimeout(() => { ui.toast = null; render(); }, 5000);
  }

  /* ── render ──────────────────────────────────────────────── */

  function render() {
    const r = route();
    const field = document.getElementById('performer');
    if (field && ui.modal) ui.modal.name = field.value;          // keep what is being typed
    const hadFocus = document.activeElement && document.activeElement.id;

    document.body.dataset.route = r;
    $app.innerHTML = (r === 'display' ? displayView() : adminView(r)) + modalView() + toastView();

    if (r === 'display') fitDisplay();
    keepAwake(r === 'display');

    if (ui.modal) {
      const f = document.getElementById('performer');
      if (f && (ui.modal.focus || hadFocus === 'performer')) {
        f.focus(); const end = f.value.length; f.setSelectionRange(ui.modal.select ? 0 : end, end);
        ui.modal.focus = ui.modal.select = false;
      }
    } else if (hadFocus === 'search') {
      const s = document.getElementById('search');
      if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
    }
    ui.fresh = null;
  }

  /* ── actions ─────────────────────────────────────────────── */

  const indexOf = (id) => state.queue.findIndex((q) => q.id === id);
  function move(id, to) {
    const from = indexOf(id);
    if (from < 0) return;
    to = clamp(to, 0, state.queue.length - 1);
    ui.menu = null;
    if (to !== from) { const [e] = state.queue.splice(from, 1); state.queue.splice(to, 0, e); }
    commit();
  }
  function remove(id) {
    const i = indexOf(id);
    if (i < 0) return;
    const snapshot = JSON.stringify(state);
    const [e] = state.queue.splice(i, 1);
    ui.menu = null; ui.selected = null;
    toast(`Removed ${e.name}`, snapshot);
    commit();
  }
  function openRename(entry, isNow) {
    ui.menu = null;
    ui.modal = { mode: 'rename', entryId: entry.id, isNow: !!isNow, artist: entry.artist, title: entry.title, name: entry.name, focus: true, select: true };
    render();
  }
  function confirmModal() {
    const m = ui.modal;
    const field = document.getElementById('performer');
    const name = (field ? field.value : m.name || '').trim().replace(/\s+/g, ' ');
    if (!name) { if (field) field.focus(); return; }
    if (m.mode === 'rename') {
      const e = m.isNow ? state.now : state.queue[indexOf(m.entryId)];
      if (e) e.name = name;
      ui.modal = null;
      commit();
      return;
    }
    const entry = { id: uid(), name, artist: m.artist, title: m.title };
    state.queue.push(entry);
    ui.modal = null; ui.query = ''; ui.fresh = entry.id;
    persist();
    if (route() === 'admin') render(); else location.hash = '#/admin';   // show them their spot
  }

  const ACTIONS = {
    finish() {
      if (!state.now) return;
      state.done.push(state.now);
      state.now = state.queue.shift() || null;
      ui.menu = null; ui.selected = null;
      commit();
    },
    start() { if (!state.now && state.queue.length) { state.now = state.queue.shift(); commit(); } },
    'now-menu'() { ui.menu = ui.menu === 'now' ? null : 'now'; render(); },
    'now-back'() { if (state.now) { state.queue.unshift(state.now); state.now = null; } ui.menu = null; commit(); },
    'now-rename'() { if (state.now) openRename(state.now, true); },
    'now-remove'() {
      if (!state.now) return;
      const snapshot = JSON.stringify(state);
      toast(`Removed ${state.now.name}`, snapshot);
      state.now = null; ui.menu = null;
      commit();
    },
    up(id) { move(id, indexOf(id) - 1); },
    down(id) { move(id, indexOf(id) + 1); },
    top(id) { move(id, 0); },
    menu(id) { ui.menu = ui.menu === id ? null : id; ui.selected = id; render(); },
    rename(id) { const e = state.queue[indexOf(id)]; if (e) openRename(e, false); },
    remove(id) { remove(id); },
    sort(_, el) { ui.sort = el.dataset.sort; render(); },
    pick(_, el) {
      const s = SONGS.find((x) => x.id === el.dataset.song);
      if (!s) return;
      ui.modal = { mode: 'add', songId: s.id, artist: s.artist, title: s.title, name: '', focus: true };
      render();
    },
    jump(_, el) {
      const t = document.getElementById('letter-' + (el.dataset.letter === '#' ? 'num' : el.dataset.letter));
      if (t) t.scrollIntoView({ block: 'start' });
    },
    'close-modal'(_, el, ev) { if (ev.target === el) { ui.modal = null; render(); } },   // only a tap on the scrim itself
    undo() {
      if (ui.toast && ui.toast.undo) { state = JSON.parse(ui.toast.undo); ui.toast = null; clearTimeout(toastTimer); commit(); }
    },
  };

  /* ── events ──────────────────────────────────────────────── */

  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    const row = ev.target.closest('.q-row');
    if (el && ACTIONS[el.dataset.act]) {
      if (el.disabled) return;
      ACTIONS[el.dataset.act](row ? row.dataset.id : null, el, ev);
      return;
    }
    if (ev.target.closest('[data-sheet]')) return;
    if (ui.menu) { ui.menu = null; render(); return; }
    if (row && !ev.target.closest('[data-grip]')) {             // tap a row to select it for the keyboard
      ui.selected = ui.selected === row.dataset.id ? null : row.dataset.id;
      render();
    } else if (ui.selected && !ev.target.closest('.menu')) { ui.selected = null; render(); }
  });

  document.addEventListener('submit', (ev) => { ev.preventDefault(); if (ui.modal) confirmModal(); });

  document.addEventListener('input', (ev) => {
    if (ev.target.id === 'search') {                             // redraw only the list, so typing keeps focus
      ui.query = ev.target.value;
      document.getElementById('song-list').innerHTML = songListView();
      document.getElementById('index').innerHTML = indexView();
    } else if (ev.target.id === 'performer' && ui.modal) {
      ui.modal.name = ev.target.value;
      const b = document.querySelector('.btn-primary');
      if (b) b.disabled = !ev.target.value.trim();
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (ui.modal) { ui.modal = null; render(); }
      else if (ui.menu || ui.selected) { ui.menu = null; ui.selected = null; render(); }
      return;
    }
    if (ui.modal || route() !== 'admin' || !ui.selected) return;
    if (/^(INPUT|TEXTAREA)$/.test(ev.target.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    const id = ui.selected;
    const k = ev.key;
    if (k === 'ArrowUp') { ev.preventDefault(); ev.shiftKey ? ACTIONS.top(id) : ACTIONS.up(id); }
    else if (k === 'ArrowDown') { ev.preventDefault(); ACTIONS.down(id); }
    else if (k === 'r' || k === 'R') { ev.preventDefault(); ACTIONS.rename(id); }
    else if (k === 'Backspace' || k === 'Delete') { ev.preventDefault(); ACTIONS.remove(id); }
  });

  // Drag a row by its grip to reorder.
  document.addEventListener('pointerdown', (ev) => {
    const grip = ev.target.closest('[data-grip]');
    if (!grip || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    const row = grip.closest('.q-row');
    const rows = [...row.parentElement.children];
    const from = rows.indexOf(row);
    const H = row.offsetHeight;
    const y0 = ev.clientY;
    let to = from;
    ev.preventDefault();
    ui.menu = null;
    row.classList.add('is-dragging');
    rows.forEach((r) => { if (r !== row) r.classList.add('is-shifting'); });

    const onMove = (e) => {
      const dy = clamp(e.clientY - y0, -from * H, (rows.length - 1 - from) * H);
      row.style.transform = `translateY(${dy}px)`;
      to = clamp(from + Math.round(dy / H), 0, rows.length - 1);
      rows.forEach((r, i) => {
        if (r === row) return;
        const shift = from < to && i > from && i <= to ? -H : from > to && i < from && i >= to ? H : 0;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      move(row.dataset.id, to);
    };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);
  });

  // Slide a finger down the A–Z strip to scrub through the list.
  document.addEventListener('pointermove', (ev) => {
    if (!ev.buttons && ev.pointerType === 'mouse') return;
    const strip = ev.target.closest && ev.target.closest('#index');
    if (!strip) return;
    const b = document.elementFromPoint(ev.clientX, ev.clientY);
    if (b && b.dataset && b.dataset.act === 'jump' && !b.disabled) ACTIONS.jump(null, b);
  });

  addEventListener('hashchange', () => { ui.menu = null; ui.modal = null; ui.selected = null; scrollTo(0, 0); render(); });
  addEventListener('storage', (ev) => { if (ev.key === STORE_KEY) { state = load(); render(); } });
  addEventListener('resize', () => { if (route() === 'display') fitDisplay(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepAwake(route() === 'display'); });
  if (window.visualViewport) {                                   // keep the sheet clear of the on-screen keyboard
    const vv = () => document.documentElement.style.setProperty('--vvh', visualViewport.height + 'px');
    visualViewport.addEventListener('resize', vv); vv();
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (route() === 'display') fitDisplay(); });

  if (!location.hash) history.replaceState(null, '', location.pathname + location.search + '#/admin');
  render();
})();

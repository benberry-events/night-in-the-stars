/* A Night in the Stars — karaoke line-up.
   One page, three routes:
     #/display       the celestial screen guests see
     #/admin         host view, "Up Next"
     #/admin/songs   host view, "Available Songs"
   The line-up is shared through a Google Sheet when config.js has its URL (see backend/SETUP.md).
   Without one it lives in localStorage on this device only. */
(() => {
  'use strict';

  const STORE_KEY = 'night-in-the-stars.v1';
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
    clear: '<svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true"><path d="M1 1l6 6M7 1L1 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"/></svg>',
    arrow: '<svg class="go" width="16" height="13" viewBox="0 0 16 13" aria-hidden="true"><path fill="#ddc0a1" d="M9.394 13c-.327 0-.593-.101-.798-.303-.206-.202-.309-.456-.309-.763 0-.16.029-.306.085-.439.064-.139.149-.254.256-.345l1.606-1.609L13.628 6.5l-3.394-3.031-1.606-1.609a1.06 1.06 0 0 1-.256-.345 1.13 1.13 0 0 1-.085-.449c0-.3.103-.55.309-.752C8.801.105 9.067 0 9.394 0c.298 0 .567.115.808.345l5.436 5.329c.241.23.362.505.362.826 0 .327-.121.603-.362.826l-5.436 5.329c-.241.23-.51.345-.808.345ZM1.17 7.629c-.355 0-.638-.105-.851-.314C.106 7.106 0 6.834 0 6.5c0-.327.106-.596.319-.805.213-.209.497-.313.851-.313h9.436l3.17.199c.291.021.525.111.702.271.185.16.277.376.277.648 0 .279-.092.498-.277.658-.177.16-.411.251-.702.272l-3.17.199H1.17Z"/></svg>',
  };

  /* ── state ───────────────────────────────────────────────── */

  // With a Google Sheet URL in config.js, the sheet is the source of truth and every iPad polls it.
  // Without one, the line-up lives on this device only.
  const CONFIG = Object.assign({ sheetUrl: '', pollSeconds: 10 }, window.KARAOKE_CONFIG || {});
  const devBackend = new URLSearchParams(location.search).get('backend') || '';     // local testing only
  const API = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(devBackend) ? devBackend : String(CONFIG.sheetUrl || '').trim();
  const REMOTE = !!API;
  const SHEET_VIEW = /^https:\/\/docs\.google\.com\//.test(String(CONFIG.sheetViewUrl || '')) ? String(CONFIG.sheetViewUrl) : '';
  const OUTBOX_KEY = 'night-in-the-stars.outbox.v1';

  const blank = () => ({ now: null, queue: [], done: [], removed: [] });
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE_KEY));
      if (s && Array.isArray(s.queue)) return { now: s.now || null, queue: s.queue, done: Array.isArray(s.done) ? s.done : [], removed: [] };
    } catch (_) { /* fall through to a blank night */ }
    return blank();
  }
  let state = load();     // in shared mode this is the last line-up this iPad saw, so it still draws offline
  function persist() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ now: state.now, queue: state.queue, done: state.done })); } catch (_) { /* private mode: keep going in memory */ }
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

  /* ── sync ────────────────────────────────────────────────── */

  // Changes made on this iPad that the sheet has not confirmed yet.
  // Saved to disk, so a Wi-Fi blip or a reload cannot lose a sign-up.
  let outbox = [];
  if (REMOTE) {
    try { const o = JSON.parse(localStorage.getItem(OUTBOX_KEY)); if (Array.isArray(o)) outbox = o; } catch (_) { /* start empty */ }
  }
  function persistOutbox() { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox)); } catch (_) { /* memory only */ } }

  const net = { status: REMOTE ? 'connecting' : 'local', rev: -1, flushing: false, polling: false, fails: 0, timer: 0 };
  const SYNC_TEXT = { local: 'This iPad only', connecting: 'Connecting…', synced: 'Synced', saving: 'Saving…', offline: 'Offline' };
  const syncLabel = () => (net.status === 'offline' && outbox.length ? `Offline · ${outbox.length} waiting` : SYNC_TEXT[net.status]);
  function setNet(status) {
    net.status = status;
    const el = document.querySelector('.sync');
    if (el) { el.dataset.status = status; el.querySelector('.sync-text').textContent = syncLabel(); }
  }

  // Every change goes through here: apply it on screen now, then send it to the sheet.
  function dispatch(op, quiet) {
    op.opId = uid();
    applyOp(state, op);
    persist();
    if (REMOTE) { outbox.push(op); persistOutbox(); flush(); }
    if (!quiet) render();
  }

  async function call(body) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 20000);
    try {
      // text/plain keeps this a "simple" request; Apps Script cannot answer a CORS preflight.
      const res = body
        ? await fetch(API, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctl.signal })
        : await fetch(API + (API.includes('?') ? '&' : '?') + 't=' + Date.now(), { redirect: 'follow', signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response');
      return data;
    } finally { clearTimeout(t); }
  }

  // Take the sheet's line-up, then lay any still-unconfirmed local changes back on top.
  function adopt(server) {
    if (typeof server.rev === 'number') {
      // An older answer can arrive after a newer one; skip it. Two in a row means the sheet itself was reset.
      if (server.rev < net.rev && (net.stale = (net.stale || 0) + 1) < 2) return;
      net.stale = 0;
      net.rev = server.rev;
    }
    const next = { now: server.now || null, queue: server.queue || [], done: server.done || [], removed: [] };
    outbox.forEach((op) => applyOp(next, op));
    const before = JSON.stringify([state.now, state.queue]);
    state = next;
    persist();
    if (JSON.stringify([state.now, state.queue]) !== before && !ui.dragging) render();
  }

  async function flush() {
    if (!REMOTE || net.flushing || !outbox.length) return;
    net.flushing = true;
    clearTimeout(net.timer);
    setNet('saving');
    const sending = outbox.slice();
    let ok = false;
    try {
      const server = await call({ ops: sending });
      const sent = new Set(sending.map((o) => o.opId));
      outbox = outbox.filter((o) => !sent.has(o.opId));
      persistOutbox();
      net.fails = 0;
      ok = true;
      adopt(server);
    } catch (_) {
      net.fails += 1;                                                    // retry: 2s, 4s, 8s … capped at 30s
      net.timer = setTimeout(flush, Math.min(30000, 2000 * Math.pow(2, net.fails - 1)));
    }
    net.flushing = false;
    setNet(ok ? (outbox.length ? 'saving' : 'synced') : 'offline');
    if (ok && outbox.length) flush();
  }

  async function poll() {
    if (!REMOTE || document.hidden || net.polling) return;
    if (outbox.length) { flush(); return; }
    net.polling = true;
    try {
      adopt(await call());
      if (!outbox.length && !net.flushing) setNet('synced');
    } catch (_) {
      if (!net.flushing) setNet('offline');
    }
    net.polling = false;
  }

  // ?demo fills an empty night with the line-up from the Figma file. Local mode only, and it never overwrites a real one.
  if (!REMOTE && /[?&]demo\b/.test(location.search) && !state.now && !state.queue.length) {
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
  const ui = { query: '', sort: 'artist', menu: null, selected: null, modal: null, toast: null, fresh: null, dragging: false };
  let toastTimer = 0;

  /* ── routing ─────────────────────────────────────────────── */

  function route() {
    const h = location.hash.replace(/^#/, '');
    if (h.startsWith('/display')) return 'display';
    if (h.startsWith('/admin/songs')) return 'songs';
    return 'admin';
  }

  /* ── display ─────────────────────────────────────────────── */

  // Wide screens (the 16:9 big screen) get the widescreen layout, taken from the event poster. Tall ones (iPad, phone) keep the Figma one.
  const isWide = () => innerWidth / innerHeight > 1.2;

  function displayView() {
    const { now, queue } = state;
    const wide = isWide();
    const long = queue.length > FITS_ON_SCREEN;
    const seen = shown.rows || new Set(queue.map((q) => q.id));      // first paint: nothing animates in
    const swap = shown.now !== undefined && shown.now !== (now ? now.id : null);
    const rows = (wide ? queue.slice(0, FITS_ON_SCREEN) : queue).map((q) => `
      <li class="lineup-row${seen.has(q.id) ? '' : ' is-entering'}" data-flip data-id="${q.id}">
        <div class="who">
          <span class="name trim">${esc(q.name)}</span>
        </div>
        <span class="song trim">${esc(q.artist)} - ${esc(q.title)}</span>
      </li>`).join('');
    if (wide) {
      const more = queue.length - FITS_ON_SCREEN;
      return `
      <main class="display is-wide">
        <a class="to-admin" href="#/admin" aria-label="Open the host view"></a>
        <div class="stage">
          ${posterFrame(queue.length > 0)}
          <section class="poster-now${queue.length ? '' : ' is-solo'}${swap ? ' is-swap' : ''}" aria-label="Now singing">
            ${now ? '<p class="poster-label">NOW SINGING</p>' : ''}
            <h1 class="poster-name trim">${esc(now ? now.name : 'Karaoke')}</h1>
            ${now ? `<p class="poster-song">${esc(now.title)}</p><p class="poster-song">${esc(now.artist)}</p>` : '<p class="poster-song">A Night in the Stars</p>'}
          </section>
          ${queue.length ? `<section class="poster-next" aria-label="Coming up next"><div class="poster-next-in">
            <h2 class="poster-label">COMING UP NEXT</h2><ol class="lineup">${rows}</ol>
            ${more > 0 ? `<p class="poster-more">+ ${more} MORE</p>` : ''}
          </div></section>` : ''}
        </div>
      </main>`;
    }
    return `
      <main class="display">
        <i class="corner-star tl"></i><i class="corner-star tr"></i><i class="corner-star bl"></i><i class="corner-star br"></i>
        <a class="to-admin" href="#/admin" aria-label="Open the host view"></a>
        <div class="stage">
          <div class="content${long ? ' is-long' : ''}">
            <section class="now-card${swap ? ' is-swap' : ''}" aria-label="Now singing">
              <img class="rays left" src="assets/rays-left.svg" alt="">
              <img class="rays right" src="assets/rays-right.svg" alt="">
              <h1 class="now-name trim">${esc(now ? now.name : 'Karaoke')}</h1>
              <p class="now-song trim">${now ? `${esc(now.title)} - ${esc(now.artist)}` : 'A Night in the Stars'}</p>
            </section>
            ${queue.length ? `<h2 class="coming-up">COMING UP NEXT</h2><ol class="lineup">${rows}</ol>` : ''}
          </div>
          <div class="bottom-fade"></div>
        </div>
      </main>`;
  }

  // The poster's gold frame, its four-pointed stars and two sunbursts, drawn at 1920 × 1080.
  // The card's rays are the corner of this sunburst at 1/2.5 size, so it uses the same numbers × 2.5.
  function posterFrame(split) {
    const m = 44, R = 1920 - m, B = 1080 - m, X = 960, cx = split ? (m + X) / 2 : 960, k = 0.62;
    const star = (x, y, size) => { const f = size / 43; return `<path d="M25.25 17.5L21.5 0L17.5 17.5L0 21.5L17.5 25L21.5 43L25.25 25L42.5 21.5L25.25 17.5Z" fill="#c2ab92" transform="translate(${x - 21.25 * f} ${y - 21.5 * f}) scale(${f})"/>`; };
    const burst = (cy, up) => {
      let d = '';
      for (let a = 5; a <= 175; a += 5) {
        const t = a * Math.PI / 180, L = (a % 10 === 0 ? 456 : 302) * k, r0 = 88 * k, dir = up ? -1 : 1;
        d += `M${(cx + r0 * Math.cos(t)).toFixed(1)} ${(cy + dir * r0 * Math.sin(t)).toFixed(1)}L${(cx + L * Math.cos(t)).toFixed(1)} ${(cy + dir * L * Math.sin(t)).toFixed(1)}`;
      }
      const arc = (r) => `M${cx + r} ${cy}A${r} ${r} 0 0 ${up ? 0 : 1} ${cx - r} ${cy}`;
      return `<path d="${d}" stroke="${up ? '#c9ad8d' : 'url(#burst)'}" stroke-width="1.2" fill="none"/><path d="${arc(88 * k)}" stroke="#c2a98d" stroke-width="1.4" fill="none"/><path d="${arc(60 * k)}" stroke="#5d6c86" stroke-opacity=".7" stroke-width="1.2" fill="none"/>`;
    };
    const lines = [[m + 36, m, R - 36, m], [m + 36, B, R - 36, B], [m, m + 36, m, 510], [m, 570, m, B - 36], [R, m + 36, R, 510], [R, 570, R, B - 36]]
      .concat(split ? [[X, m, X, 510], [X, 570, X, B]] : [])
      .map(([a, b, c, d]) => `M${a} ${b}L${c} ${d}`).join('');
    return `<svg class="poster-frame" viewBox="0 0 1920 1080" width="1920" height="1080" aria-hidden="true">
      <defs><radialGradient id="burst" gradientUnits="userSpaceOnUse" cx="${cx}" cy="${m}" r="290"><stop offset="0" stop-color="#e3d2bd"/><stop offset=".6" stop-color="#c9ad8d"/><stop offset="1" stop-color="#b59a7c"/></radialGradient></defs>
      <path d="${lines}" stroke="#bfa587" stroke-width="1.5" fill="none"/>${burst(m, false)}${burst(B, true)}
      ${star(m, m, 56)}${star(R, m, 56)}${star(m, B, 56)}${star(R, B, 56)}${star(m, 540, 36)}${star(R, 540, 36)}${split ? star(X, 540, 36) : ''}</svg>`;
  }

  // The display is drawn at a fixed frame — 976 × 1366 (the Figma frame) or 1920 × 1080 (widescreen) — and scaled to whatever screen it lands on.
  function fitDisplay() {
    const stage = $app.querySelector('.stage');
    if (!stage) return;
    const screen = stage.parentElement;                 // the stars read --s too, but pin to the real screen corners
    const wide = screen.classList.contains('is-wide');
    const [fw, fh] = wide ? [1920, 1080] : [976, 1366];
    const s = Math.min(innerWidth / fw, innerHeight / fh);
    screen.style.setProperty('--s', s);
    screen.style.setProperty('--sx', (innerWidth - fw * s) / 2 + 'px');
    screen.style.setProperty('--sy', (innerHeight - fh * s) / 2 + 'px');
    const name = stage.querySelector(wide ? '.poster-name' : '.now-name');
    if (name) {            // long names shrink: between the rays in the card, or within the poster panel
      const [start, max, min] = wide ? [88, 780, 40] : [42, 560, 22];
      let size = start;
      name.style.fontSize = size + 'px';
      while (name.scrollWidth > max && size > min) { size -= 1; name.style.fontSize = size + 'px'; }
    }
    if (window.Sky) Sky.paint(screen, { wide, s });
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
          <div class="topbar-in">
            <div class="title">
              <h1 class="here">Live Karaoke Admin</h1>
              <span class="sync" data-status="${net.status}" role="status"><i></i><span class="sync-text">${syncLabel()}</span></span>
            </div>
            <span class="spacer"></span>
            <a class="btn-ghost top" href="#/display"><span class="trim">Guest Screen</span></a>
            ${SHEET_VIEW ? `<a class="btn-ghost top" href="${esc(SHEET_VIEW)}" target="_blank" rel="noopener"><span class="trim">Google Sheet</span></a>` : ''}
            <button class="btn-ghost top" data-act="ask-reset"><span class="trim">Reset Lists</span></button>
          </div>
        </header>
        <div class="wrap">
          <nav class="segmented${shown.route && shown.route !== r && shown.route !== 'display' ? ' is-sliding' : ''}" data-on="${r}" aria-label="Views">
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
      <li class="q-row${ui.selected === q.id ? ' is-selected' : ''}${ui.fresh === q.id ? ' is-new' : ''}" data-flip data-id="${q.id}">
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
      <div class="h h-first"><h2>Currently Performing</h2> <span class="live-dot${now ? '' : ' is-off'}"></span>
        <button class="chip" data-act="undo" ${undoStack.length ? '' : 'disabled'} title="${undoStack.length ? 'Undo: ' + esc(undoStack[undoStack.length - 1].label) : 'Nothing to undo'}"><span class="trim">Undo</span></button>
      </div>
      <div class="now-row">${nowRow}</div>
      <div class="h h-next"><h2>Up next</h2> <span class="badge" aria-label="${n} waiting">${n}</span>
        <a class="chip" href="#/admin/songs"><span class="trim">+ Add performer</span></a>
      </div>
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

  // House rule: one go per song. A song counts as taken once it has been sung, is being sung, or is already in
  // the line-up. Taken songs look disabled; tapping one warns first, then allows it as "Perform again".
  // Removing a performer who has not sung yet frees their song again.
  const TAKEN_NOTICE = {
    'Sung': 'This song has already been performed',
    'On stage': 'This song is being performed right now',
    'In line-up': 'This song is already in the line-up',
  };
  const songKey = (e) => fold(e.artist) + '|' + fold(e.title);
  function takenSongs() {
    const taken = new Map();
    state.queue.forEach((e) => taken.set(songKey(e), 'In line-up'));
    state.done.forEach((e) => taken.set(songKey(e), 'Sung'));
    if (state.now) taken.set(songKey(state.now), 'On stage');
    return taken;
  }

  function songListView() {
    const { groups, by, other, count } = groupedSongs();
    const taken = takenSongs();
    if (!count) return `<p class="empty">No songs match “${esc(ui.query.trim())}”.</p>`;
    let html = '';
    for (const [L, songs] of groups) {
      html += `<h3 class="letter" id="letter-${L === '#' ? 'num' : L}">${L}</h3><div class="group">`;
      html += songs.map((s) => {
        const why = taken.get(songKey(s));
        return why ? `
        <button class="song-row is-taken" data-act="pick" data-song="${s.id}" aria-label="${esc(s.title)} by ${esc(s.artist)}, ${why.toLowerCase()}">
          <span class="t">${esc(s[by])}</span><span class="s">${esc(s[other])}</span>
        </button>` : `
        <button class="song-row${ui.modal && ui.modal.songId === s.id ? ' is-picked' : ''}" data-act="pick" data-song="${s.id}">
          <span class="t">${esc(s[by])}</span><span class="s">${esc(s[other])}</span>${ICON.arrow}
        </button>`;
      }).join('');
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
          <button class="search-clear" type="button" data-act="clear-search" aria-label="Clear search" ${ui.query ? '' : 'hidden'}>${ICON.clear}</button>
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
    let sheet;
    if (m.mode === 'confirm-reset') {
      sheet = `
        <div class="sheet sheet-notice" role="alertdialog" aria-modal="true" aria-labelledby="sheet-title" data-sheet>
          <h2 id="sheet-title">Reset the lists?</h2>
          <p class="helper">This clears who’s on stage, the line-up and the performed songs${REMOTE ? ', on every iPad' : ''}. Every song becomes available again.</p>
          <button class="btn-primary is-danger" type="button" data-act="reset"><span class="trim">Reset Lists</span></button>
        </div>`;
    } else if (m.mode === 'notice') {
      sheet = `
        <div class="sheet sheet-notice" role="alertdialog" aria-modal="true" aria-labelledby="sheet-title" data-sheet>
          <h2 id="sheet-title">${esc(TAKEN_NOTICE[m.why] || TAKEN_NOTICE.Sung)}</h2>
          <button class="btn-primary" type="button" data-act="understand"><span class="trim">I understand</span></button>
        </div>`;
    } else {
      const title = m.mode === 'rename' ? 'Rename singer' : m.again ? 'Perform again' : 'Add to “Up Next” List';
      sheet = `
        <form class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" data-sheet>
          <h2 id="sheet-title">${title}</h2>
          <span class="label label-song">Song</span>
          <div class="song-card"><span class="t">${esc(m.title)}</span><span class="s">by ${esc(m.artist)}</span></div>
          <label class="label label-name" for="performer">Performer</label>
          <input class="field" id="performer" name="performer" type="text" placeholder="Who’s singing?" maxlength="40"
                 autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" value="${esc(m.name || '')}">
          <p class="helper">This is how they’ll appear on the Up Next list.</p>
          <button class="btn-primary" type="submit" ${(m.name || '').trim() ? '' : 'disabled'}><span class="trim">Confirm</span></button>
        </form>`;
    }
    // Every modal gets a plain "Close" underneath it.
    return `
      <div class="scrim" data-act="close-modal">
        <div class="modal-stack">${sheet}
          <button class="modal-close" type="button" data-act="cancel-modal">Close</button>
        </div>
      </div>`;
  }

  function toastView() {
    if (!ui.toast) return '';
    return `<div class="toast" role="status">${esc(ui.toast.text)}${ui.toast.undo ? '<button data-act="undo">Undo</button>' : ''}</div>`;
  }
  function toast(text, undo) {
    clearTimeout(toastTimer);
    ui.toast = { text, undo: !!undo };
    toastTimer = setTimeout(() => { ui.toast = null; render(); }, 5000);
  }

  /* ── render ──────────────────────────────────────────────── */

  // What the last paint showed, so the next one can move things from where they were.
  const shown = { route: null, rows: null, now: undefined };
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  function render() {
    const r = route();
    const field = document.getElementById('performer');
    if (field && ui.modal) ui.modal.name = field.value;          // keep what is being typed
    const hadFocus = document.activeElement && document.activeElement.id;

    const sameView = shown.route === r;
    const was = new Map();
    if (sameView) document.querySelectorAll('[data-flip]').forEach((el) => was.set(el.dataset.id, el.getBoundingClientRect().top));
    if (!sameView) { shown.rows = null; shown.now = undefined; }

    document.body.dataset.route = r;
    $app.innerHTML = (r === 'display' ? displayView() : adminView(r)) + modalView() + toastView();

    if (r === 'display') fitDisplay();
    keepAwake(r === 'display');

    // Rows glide from their old place to their new one.
    document.querySelectorAll('[data-flip]').forEach((el) => {
      const old = was.get(el.dataset.id);
      if (old == null) return;
      const box = el.getBoundingClientRect();
      const scale = el.offsetHeight ? box.height / el.offsetHeight : 1;
      const dy = (old - box.top) / (scale || 1);
      if (Math.abs(dy) >= 1 && !calm.matches) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    });
    shown.route = r;
    shown.rows = new Set(state.queue.map((q) => q.id));
    shown.now = state.now ? state.now.id : null;

    if (ui.modal && ui.modal.mode !== 'add' && ui.modal.mode !== 'rename') {
      ui.modal.focus = false;                    // nothing to type here, so no focus ring on the button
    } else if (ui.modal) {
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
    spy();
  }

  // Light up the letter of the section at the top of the song list.
  function spy() {
    const strip = document.getElementById('index');
    if (!strip) return;
    let current = null;
    document.querySelectorAll('.letter').forEach((h) => { if (h.getBoundingClientRect().top <= 120) current = h.textContent; });
    if (!current) { const first = document.querySelector('.letter'); current = first && first.textContent; }
    strip.querySelectorAll('button').forEach((b) => b.classList.toggle('is-current', b.dataset.letter === current));
  }

  /* ── actions ─────────────────────────────────────────────── */

  const indexOf = (id) => state.queue.findIndex((q) => q.id === id);

  // Undo: each change made on this iPad remembers the change that reverses it. The Undo button plays back the latest.
  const undoStack = [];
  function remember(label, op) { undoStack.push({ label, op }); if (undoStack.length > 30) undoStack.shift(); }

  function move(id, to) {
    const from = indexOf(id);
    ui.menu = null;
    to = clamp(to, 0, state.queue.length - 1);
    if (from < 0 || to === from) { render(); return; }
    const entry = state.queue[from];
    const wasBefore = state.queue[from + 1];
    const rest = state.queue.filter((q) => q.id !== id);
    remember(`Moved ${entry.name} back`, { type: 'move', id, beforeId: wasBefore ? wasBefore.id : null });
    dispatch({ type: 'move', id, beforeId: rest[to] ? rest[to].id : null });
  }
  function remove(id) {
    const i = indexOf(id);
    if (i < 0) return;
    const entry = state.queue[i];
    const next = state.queue[i + 1];
    ui.menu = null; ui.selected = null;
    remember(`Put ${entry.name} back`, { type: 'restore', entry: { ...entry }, status: 'queue', beforeId: next ? next.id : null });
    toast(`Removed ${entry.name}`, true);
    dispatch({ type: 'remove', id });
  }
  function openRename(entry) {
    ui.menu = null;
    ui.modal = { mode: 'rename', entryId: entry.id, artist: entry.artist, title: entry.title, name: entry.name, focus: true, select: true };
    render();
  }
  function confirmModal() {
    const m = ui.modal;
    const field = document.getElementById('performer');
    const name = (field ? field.value : m.name || '').trim().replace(/\s+/g, ' ');
    if (!name) { if (field) field.focus(); return; }
    ui.modal = null;
    if (m.mode === 'rename') {
      const was = state.now && state.now.id === m.entryId ? state.now : state.queue[indexOf(m.entryId)];
      if (was && was.name !== name) remember(`Renamed back to ${was.name}`, { type: 'rename', id: m.entryId, name: was.name });
      dispatch({ type: 'rename', id: m.entryId, name });
      return;
    }
    const why = takenSongs().get(songKey(m));
    if (why && !m.again) {                       // another iPad took it while this sheet was open: warn, keep the name
      ui.modal = { mode: 'notice', why, songId: m.songId, artist: m.artist, title: m.title, name, focus: true };
      render();
      return;
    }
    const entry = { id: uid(), name, artist: m.artist, title: m.title, addedAt: new Date().toISOString() };
    ui.query = ''; ui.fresh = entry.id;
    remember(`Took ${entry.name} off the line-up`, { type: 'remove', id: entry.id });
    dispatch({ type: 'add', entry }, true);
    if (route() === 'admin') render(); else location.hash = '#/admin';   // show them their spot
  }

  const ACTIONS = {
    finish() {
      if (!state.now) return;
      ui.menu = null; ui.selected = null;
      remember(`Put ${state.now.name} back on stage`, { type: 'unfinish', id: state.now.id });
      dispatch({ type: 'finish', id: state.now.id });
    },
    start() {
      if (state.now || !state.queue.length) return;
      const first = state.queue[0];
      remember(`Put ${first.name} back in the line-up`, { type: 'back', id: first.id });
      dispatch({ type: 'start', id: first.id });
    },
    'now-menu'() { ui.menu = ui.menu === 'now' ? null : 'now'; render(); },
    'now-back'() {
      ui.menu = null;
      if (!state.now) { render(); return; }
      remember(`Put ${state.now.name} back on stage`, { type: 'start', id: state.now.id });
      dispatch({ type: 'back', id: state.now.id });
    },
    'now-rename'() { if (state.now) openRename(state.now); },
    'now-remove'() {
      if (!state.now) return;
      const entry = state.now;
      ui.menu = null;
      remember(`Put ${entry.name} back on stage`, { type: 'restore', entry: { ...entry }, status: 'now' });
      toast(`Removed ${entry.name}`, true);
      dispatch({ type: 'remove', id: entry.id });
    },
    up(id) { move(id, indexOf(id) - 1); },
    down(id) { move(id, indexOf(id) + 1); },
    top(id) { move(id, 0); },
    menu(id) { ui.menu = ui.menu === id ? null : id; ui.selected = id; render(); },
    rename(id) { const e = state.queue[indexOf(id)]; if (e) openRename(e); },
    remove(id) { remove(id); },
    sort(_, el) { ui.sort = el.dataset.sort; render(); },
    'clear-search'() { ui.query = ''; render(); const f = document.getElementById('search'); if (f) f.focus(); },
    pick(_, el) {
      const s = SONGS.find((x) => x.id === el.dataset.song);
      if (!s) return;
      const why = takenSongs().get(songKey(s));
      if (why) { ui.modal = { mode: 'notice', why, songId: s.id, artist: s.artist, title: s.title, name: '', focus: true }; render(); return; }
      ui.modal = { mode: 'add', songId: s.id, artist: s.artist, title: s.title, name: '', focus: true };
      render();
    },
    jump(_, el) {
      const t = document.getElementById('letter-' + (el.dataset.letter === '#' ? 'num' : el.dataset.letter));
      if (t) t.scrollIntoView({ block: 'start' });
    },
    'ask-reset'() { ui.menu = null; ui.modal = { mode: 'confirm-reset', focus: true }; render(); },
    'cancel-modal'() { ui.modal = null; render(); },
    reset() {
      ui.modal = null; ui.menu = null; ui.selected = null;
      undoStack.length = 0;                      // a reset is not undoable from here; the sheet keeps the record
      toast('Lists reset');
      dispatch({ type: 'reset' });
    },
    understand() {
      const m = ui.modal;
      if (!m || m.mode !== 'notice') return;
      ui.modal = { mode: 'add', again: true, songId: m.songId, artist: m.artist, title: m.title, name: m.name || '', focus: true };
      render();
    },
    'close-modal'(_, el, ev) { if (ev.target === el || ev.target.classList.contains('modal-stack')) { ui.modal = null; render(); } },   // a tap outside the sheet
    undo() {
      const last = undoStack.pop();
      if (!last) return;
      ui.menu = null; ui.selected = null;
      toast(last.label);
      dispatch(last.op);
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
      const x = document.querySelector('.search-clear'); if (x) x.hidden = !ui.query;
      spy();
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
    ui.dragging = true;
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
      ui.dragging = false;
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
  addEventListener('resize', () => {                // a screen that turns from tall to wide (or back) changes layout
    if (route() !== 'display') return;
    const d = $app.querySelector('.display');
    if (d && d.classList.contains('is-wide') !== isWide()) render(); else fitDisplay();
  });
  let spyQueued = false;
  addEventListener('scroll', () => { if (!spyQueued) { spyQueued = true; requestAnimationFrame(() => { spyQueued = false; spy(); }); } }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { keepAwake(route() === 'display'); poll(); } });
  if (window.visualViewport) {                                   // keep the sheet clear of the on-screen keyboard
    const vv = () => document.documentElement.style.setProperty('--vvh', visualViewport.height + 'px');
    visualViewport.addEventListener('resize', vv); vv();
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (route() === 'display') fitDisplay(); });

  if (!location.hash) history.replaceState(null, '', location.pathname + location.search + '#/admin');
  render();

  if (REMOTE) {
    setInterval(poll, Math.max(5, Number(CONFIG.pollSeconds) || 10) * 1000);
    addEventListener('online', poll);
    poll();
    window.karaoke = { syncNow: poll };     // handy from the console
  }
})();

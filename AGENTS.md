<!-- last reviewed: 2026-11-04 -->
# night-in-the-stars

Karaoke line-up app for Ben Barry's event "A Night in the Stars". Runs on one iPad (portrait).

- **Design source:** Figma "For Benny", section "Final" — https://www.figma.com/design/zIHacw8YxHKbJY9tLblSZi/For-Benny?node-id=81-3656
- **Stack:** static HTML/CSS/JS, no build step, no dependencies. Fonts from Google Fonts (Inter, Marcellus).
- **Run:** `python3 -m http.server 5180` then http://localhost:5180 (add `?demo` to seed the Figma line-up on an empty night, local mode only).
- **Routes:** `#/display` guest screen (celestial), `#/admin` Up Next, `#/admin/songs` Available Songs.
- **State:** `{ now, queue, done }`. Two modes, chosen by `config.js`:
  - `sheetUrl` set → shared across iPads through a Google Sheet (Apps Script web app, `backend/Code.gs`). Each iPad polls every `pollSeconds`, applies its own changes at once, and keeps unconfirmed changes in a persisted outbox (`night-in-the-stars.outbox.v1`). Steph's call, 2026-11-04: multiple iPads, Sheets doubles as the manual backup, 15–30 s lag is fine.
  - `sheetUrl` empty → this device only, `localStorage` key `night-in-the-stars.v1`.
  - Never clear either key without exporting first; on event night they hold live sign-ups.
- **Reducer:** `applyOp` exists in both `app.js` and `backend/Code.gs` and must stay identical. `node scripts/mock-backend.js` refuses to start if they differ, and is the way to test sync locally (`?backend=http://localhost:5181`).
- **Not done yet:** the sheet and Apps Script deployment (Steph's Google account, steps in `backend/SETUP.md`), hosting the app where every iPad can reach it, and an optional host PIN (undecided).
- **Songs:** edit `data/songs.csv` (artist,title), then `python3 scripts/build-songs.py` regenerates `data/songs.js`.
- **Display** is drawn at the Figma frame size (976 × 1366) and scaled to fit; admin is fluid up to 976 wide.
- Button labels are cap-height trimmed (`.trim`) and centred, per Steph's rule.

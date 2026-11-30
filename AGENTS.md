<!-- last reviewed: 2026-11-29 -->
# night-in-the-stars

Karaoke line-up app for Ben Berry's event "A Night in the Stars". Runs on iPads (portrait).

- **Owner:** Ben Berry (GitHub `benberry-events`), handed over 2026-11-29. Designed and built with Steph, who stays on the repo as a collaborator.
- **Design source:** Figma "For Benny", section "Final" — https://www.figma.com/design/zIHacw8YxHKbJY9tLblSZi/For-Benny?node-id=81-3656 (Steph's file; opens for people it is shared with)
- **Stack:** static HTML/CSS/JS, no build step, no dependencies. Fonts from Google Fonts (Inter, Marcellus).
- **Run:** `python3 -m http.server 5180` then http://localhost:5180 (add `?demo` to seed the Figma line-up on an empty night, local mode only).
- **Routes:** `#/display` guest screen (celestial), `#/admin` Up Next, `#/admin/songs` Available Songs.
- **State:** `{ now, queue, done }`. Two modes, chosen by `config.js`:
  - `sheetUrl` set → shared across iPads through a Google Sheet (Apps Script web app, `backend/Code.gs`). Each iPad polls every `pollSeconds`, applies its own changes at once, and keeps unconfirmed changes in a persisted outbox (`night-in-the-stars.outbox.v1`). Steph's call, 2026-11-04: multiple iPads, Sheets doubles as the manual backup, 15–30 s lag is fine.
  - `sheetUrl` empty → this device only, `localStorage` key `night-in-the-stars.v1`.
  - Never clear either key without exporting first; on event night they hold live sign-ups.
- **Reducer:** `applyOp` exists in both `app.js` and `backend/Code.gs` and must stay identical. `node scripts/mock-backend.js` refuses to start if they differ, and is the way to test sync locally (`?backend=http://localhost:5181`).
- **Live site:** https://benberry-events.github.io/night-in-the-stars/ — GitHub Pages, served from `main` at the repo root. The repo and the site are both public (Ben chose to keep the repo public on 2026-11-29, so the web app URL in `config.js` is visible), and every push to `main` redeploys it. The old address, https://sxzdsn.github.io/night-in-the-stars/, does not redirect.
- **Sheet:** lives in Ben's Google account (sheet "Copy of Benny - Tool Test", Apps Script project "Night in the Stars Karaoke"), copied on 2026-11-29 from the one Steph set up on 2026-11-04. Web app access: Anyone. Its URL is in `config.js`. Steph's old deployment is to be archived. Changing `backend/Code.gs` means pasting it into Ben's project again and deploying a new version (steps in `backend/SETUP.md`).
- **House rule:** one go per song. A song looks disabled in Available Songs once it is in the line-up, on stage, or sung (`takenSongs` in `app.js`). Tapping one shows a warning ("This song has already been performed" / "I understand"), then the usual sign-up sheet titled "Perform again". Removing someone who has not sung frees the song. App-side only; the sheet script accepts repeats.
- **Host top bar:** Guest Screen (opens `#/display`), Google Sheet (`sheetViewUrl` in `config.js`, hidden when empty), Reset Lists (confirm dialog, then a `reset` op that moves everyone to `removed` and frees every song). Every modal has a white "Close" under it.
- **Sheet as backup controls:** the *Line-up* tab is a control panel. `onEdit` in `backend/Code.gs` turns ticks and typed cells into the same ops the app sends (`applyOps_` is shared with `doPost`). The file starts with `@OnlyCurrentDoc`; without it Google asks for wider access. `onEdit` runs the saved script, the web app runs the deployed version, so save and deploy together. Check the current version under Deploy → Manage deployments.
- **Header-row actions:** Undo (Currently Performing row) and + Add performer (Up next row) use `.chip`, the same style as the count badge.
- **Undo:** the Undo chip reverses this device's own last change (add, remove, move, rename, start, finish, back). Each action pushes its inverse op onto `undoStack` in `app.js`; it is in memory only and a reset clears it. Undoing a finish uses the `unfinish` op, which the deployed script must know about.
- **Label centring:** `.trim` centres on cap height. Only the Inter ghost buttons get a 0.06em lift; the system-font labels (tabs, pills, gold buttons) read high with it.
- **Not done yet:** an optional host PIN (undecided).
- **Songs:** edit `data/songs.csv` (artist,title), then `python3 scripts/build-songs.py` regenerates `data/songs.js`.
- **Display** is drawn at a fixed frame and scaled to fit; admin is fluid up to 976 wide. Tall screens (iPad, phone) use the Figma frame (976 × 1366). Wide screens (width/height > 1.2, e.g. the 16:9 big screen at the event, ~10 ft, 1920×1080) use a 1920 × 1080 layout taken from the event poster: gold frame and stars, a sunburst top and bottom, the singer set like the poster title (Jost for the small text), the next 5 singers on the right, "+ N MORE" past that. Ben chose this on 2026-11-30 (Option 2 of the big-screen review).
- **Sky:** `sky.js` draws the starry background with WebGL from `assets/sky-map.png` (starfield.png averaged into 16×16 blocks: colour on top, grain strength below) plus the measured star list, toned a little darker at Ben's request. It also makes the crops behind the card and the rows (`--sky-card`, `--sky-row`). Without WebGL, `<html>` gets `.sky-img` and the CSS falls back to `starfield.png`. The card rays are `assets/rays-*.svg`; they are the corner of the poster sunburst at 1/2.5 size, and `posterFrame()` in `app.js` draws the full one with the same numbers.
- Button labels are cap-height trimmed (`.trim`) and centred. This is a design rule from Steph; keep it on new buttons.

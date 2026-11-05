<!-- last reviewed: 2026-11-04 -->
# night-in-the-stars

Karaoke line-up app for Ben Barry's event "A Night in the Stars". Runs on one iPad (portrait).

- **Design source:** Figma "For Benny", section "Final" — https://www.figma.com/design/zIHacw8YxHKbJY9tLblSZi/For-Benny?node-id=81-3656
- **Stack:** static HTML/CSS/JS, no build step, no dependencies. Fonts from Google Fonts (Inter, Marcellus).
- **Run:** `python3 -m http.server 5180` then http://localhost:5180 (add `?demo` to seed the Figma line-up on an empty night).
- **Routes:** `#/display` guest screen (celestial), `#/admin` Up Next, `#/admin/songs` Available Songs.
- **State:** `localStorage` key `night-in-the-stars.v1` → `{ now, queue, done }`. Never clear it without exporting first; on event night it is the live line-up.
- **Songs:** edit `data/songs.csv` (artist,title), then `python3 scripts/build-songs.py` regenerates `data/songs.js`.
- **Display** is drawn at the Figma frame size (976 × 1366) and scaled to fit; admin is fluid up to 976 wide.
- Button labels are cap-height trimmed (`.trim`) and centred, per Steph's rule.

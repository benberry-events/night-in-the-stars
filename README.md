# A Night in the Stars — karaoke line-up

Sign-up and line-up app for the karaoke night. Static files, with an optional Google Sheet behind it for several iPads.

```bash
python3 -m http.server 5180
```

Then open http://localhost:5180

| Screen | URL |
| --- | --- |
| Host: Up Next | `/#/admin` |
| Host: Available Songs | `/#/admin/songs` |
| Guest display | `/#/display` |

- Add `?demo` to the URL to load the sample line-up from the Figma file (only when the line-up is empty).
- From the host view, the "A Night in the Stars" breadcrumb opens the guest display. On the display, the top-left star goes back.
- **Several iPads:** follow [backend/SETUP.md](backend/SETUP.md) to share one line-up through a Google Sheet. The sheet is also the backup if the app fails.
- **One device:** leave `config.js` empty. The line-up is saved in that browser, so a reload keeps it.
- Song list: edit `data/songs.csv`, then run `python3 scripts/build-songs.py`.

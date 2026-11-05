# A Night in the Stars — karaoke line-up

Sign-up and line-up app for the karaoke night. Static files on GitHub Pages, with a Google Sheet behind it so every iPad shares one line-up.

## Links

### The app

| What | Link |
| --- | --- |
| Host view: Up Next | https://sxzdsn.github.io/night-in-the-stars/#/admin |
| Host view: Available Songs | https://sxzdsn.github.io/night-in-the-stars/#/admin/songs |
| Guest display | https://sxzdsn.github.io/night-in-the-stars/#/display |

### Behind it

| What | Link | Who can open it |
| --- | --- | --- |
| Google Sheet (line-up, backup tab, log) | https://docs.google.com/spreadsheets/d/1v1ZDqdqxtJUs87gJQVXxkqqg2MqrIjo4-RQ7MM2jiBM/edit | People the sheet is shared with |
| Apps Script project "Night in the Stars Karaoke" | https://script.google.com/home/projects/1ij-ac0G-pXOFiM1E8K0jD5rGrJV695AG2kP_61V18aGGR-5Zaz7tdF-3/edit | The sheet's owner |
| Web app URL the iPads talk to | https://script.google.com/macros/s/AKfycbzdPyL1FQs1GO2daTDTPjY5DEnJHuy2kapXVt3K2w06DZ3lglxoo4_LRPAwyUyaEHM/exec | Anyone with the link. It can change the line-up, so don't pass it around. |
| Figma design, "Final" section | https://www.figma.com/design/zIHacw8YxHKbJY9tLblSZi/For-Benny?node-id=81-3656 | People the file is shared with |
| GitHub repo | https://github.com/sxzdsn/night-in-the-stars | Private |

## On the night

- Open the **host view** on the host iPads and the **guest display** on the screen guests watch. They stay in sync within about 10 to 15 seconds.
- The top bar on the host view has **Guest Screen**, **View Google Sheet** and **Reset Lists**. On the guest display, the top-left star goes back to the host view.
- A dot beside the title shows the connection. "Offline · 2 waiting" means sign-ups are saved on that iPad and will send when Wi-Fi returns.
- **If the app fails,** open the Google Sheet and run the night from its **Line-up** tab: now singing, up next, finished, and the songs still available.
- **Reset Lists** clears who's on stage, the line-up and the performed songs on every iPad. The sheet keeps a record in its *data* and *log* tabs.

## Working on it

```bash
python3 -m http.server 5180
```

Then open http://localhost:5180

- Every push to `main` redeploys the live site in about a minute.
- **Changing the Google script:** edit [backend/Code.gs](backend/Code.gs), paste it into the Apps Script project, then Deploy → Manage deployments → edit → New version. Steps in [backend/SETUP.md](backend/SETUP.md).
- **Testing sync without touching the real sheet:** run `node scripts/mock-backend.js`, then open http://localhost:5180/?backend=http://localhost:5181#/admin
- **One device, no sheet:** empty `sheetUrl` in [config.js](config.js). The line-up is then saved in that browser only, and `?demo` loads the sample line-up from the Figma file.
- **Song list:** edit `data/songs.csv`, then run `python3 scripts/build-songs.py`. The sheet's backup tab reads its own copy from the "For export" tab.

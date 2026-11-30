# Sharing the line-up through Google Sheets

One Google Sheet holds the night. Every iPad reads it every 10 seconds and sends its changes to it.
If the app ever fails, open the sheet's **Line-up** tab and run the night from there.

These steps happen in your own Google account. About five minutes.

## 1. Make the sheet

1. Go to https://sheets.new and name the sheet, for example "A Night in the Stars — Karaoke".
2. In the menu choose **Extensions → Apps Script**. A code editor opens in a new tab.
3. Delete everything in the editor. Paste in the whole of [`Code.gs`](Code.gs). Press save.

## 2. Run setup once

1. In the editor toolbar, pick **setup** in the function dropdown and press **Run**.
2. Google asks for permission. Choose your account. On the "Google hasn't verified this app" screen choose **Advanced**, then **Go to (project name)**, then **Allow**. The script is yours and only touches this one sheet.
3. Back in the sheet you should now see three tabs: **Line-up**, **data**, **log**.

## 3. Deploy it

1. In the editor choose **Deploy → New deployment**.
2. Press the gear next to "Select type" and choose **Web app**.
3. Set **Execute as** to *Me* and **Who has access** to *Anyone*.
4. Press **Deploy** and copy the **Web app URL**. It ends in `/exec`.

## 4. Point the app at it

Open [`config.js`](../config.js) and paste the URL:

```js
window.KARAOKE_CONFIG = {
  sheetUrl: 'https://script.google.com/macros/s/…/exec',
  pollSeconds: 10,
};
```

Reload the app. The top right of the host view should say **Synced**. Add a test performer and watch it appear in the sheet's Line-up tab.

## Taking over an existing sheet

Use this instead of steps 1 to 4 when someone else's sheet is already set up and it should move to your account.

1. The current owner shares the sheet with you.
2. Open it and choose **File → Make a copy**. The copy brings the script and every tab with it, including *For export*.
3. In your copy, choose **Extensions → Apps Script**, then run **setup** once and allow it, as in step 2. It only adds missing tabs and redraws *Line-up*, so your copied data is safe.
4. Deploy it as in step 3. This gives you a new web app URL of your own.
5. In [`config.js`](../config.js), set `sheetUrl` to your new web app URL and `sheetViewUrl` to your copy's address. Push, and check that the host view says **Synced**.
6. The previous owner archives their old deployment (**Deploy → Manage deployments → Archive**) so its URL stops accepting changes.

## Good to know

- **The tabs.** *Line-up* is the backup control panel (see below). *data* is what the app reads and writes, one row per performer. *log* records every change. Leave *data* and *log* alone while the app is in use.
- **Running the night from the sheet.** On the *Line-up* tab, tick a box to act: **Finished** (or **Start next**) beside the singer on stage, **Move up** and **Remove** beside each waiting singer. To add someone, type a name in the yellow cell, pick a song from the dropdown, and tick **Add**. Retyping a waiting singer's name renames them. Each tick takes a few seconds, then the tab redraws. These go through the same rules as the app, so the app and the other iPads show them too. Anything else typed on the tab is overwritten at the next change.
- **Songs in the dropdown** come from the *For export* tab (artist in column A, song in column B), minus anything already sung, on stage or waiting. A repeat can only be added from the app.
- **Who can use it.** Only people with edit access to the sheet. Share it with whoever will host.
- **Offline.** An iPad that loses Wi-Fi shows "Offline · 2 waiting", keeps the sign-ups, and sends them when it reconnects. Nothing is entered twice.
- **Who can write.** Anyone who has the web app URL can change the line-up. Treat the URL like a password.
- **Starting fresh.** Before the event, delete every row below the header in *data* and *log*, then reload the iPads.
- **Changing the script later.** Paste the new code, then **Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy**. The URL stays the same.
- **Empty `sheetUrl`.** The app falls back to one device only, with the line-up saved in that browser.

## Trying sync without a Google account

```bash
node scripts/mock-backend.js
```

Then open http://localhost:5180/?backend=http://localhost:5181#/admin. This runs the real `Code.gs` against a pretend spreadsheet in memory.

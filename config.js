// Where the line-up lives.
//
// sheetUrl     The Apps Script web app URL from backend/SETUP.md (it ends in /exec).
//              With it set, every iPad shares one line-up through the Google Sheet.
//              Leave it empty and the line-up stays on this device only.
// sheetViewUrl The spreadsheet itself, for the "View Google Sheet" button. Only people you have shared the
//              sheet with can open it. Leave empty to hide the button.
// pollSeconds  How often each iPad checks the sheet for changes made on the others.
window.KARAOKE_CONFIG = {
  sheetUrl: 'https://script.google.com/macros/s/AKfycbwvNdUAinAxy8ULs3fQJTmV6w7pnWE4_awlFztwBobKZ_R0qUF88Wef6pER3QnZpB1F/exec',
  sheetViewUrl: 'https://docs.google.com/spreadsheets/d/17PfjV4T8_8QFK3MwlBuqCrv6zi4iA-9ip2nfG8grEO4/edit',
  pollSeconds: 10,
};

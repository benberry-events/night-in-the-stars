// Where the line-up lives.
//
// sheetUrl     The Apps Script web app URL from backend/SETUP.md (it ends in /exec).
//              With it set, every iPad shares one line-up through the Google Sheet.
//              Leave it empty and the line-up stays on this device only.
// pollSeconds  How often each iPad checks the sheet for changes made on the others.
window.KARAOKE_CONFIG = {
  sheetUrl: 'https://script.google.com/macros/s/AKfycbzdPyL1FQs1GO2daTDTPjY5DEnJHuy2kapXVt3K2w06DZ3lglxoo4_LRPAwyUyaEHM/exec',
  pollSeconds: 10,
};

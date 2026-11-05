// Where the line-up lives.
//
// sheetUrl     The Apps Script web app URL from backend/SETUP.md (it ends in /exec).
//              With it set, every iPad shares one line-up through the Google Sheet.
//              Leave it empty and the line-up stays on this device only.
// sheetViewUrl The spreadsheet itself, for the "View Google Sheet" button. Only people you have shared the
//              sheet with can open it. Leave empty to hide the button.
// pollSeconds  How often each iPad checks the sheet for changes made on the others.
window.KARAOKE_CONFIG = {
  sheetUrl: 'https://script.google.com/macros/s/AKfycbzdPyL1FQs1GO2daTDTPjY5DEnJHuy2kapXVt3K2w06DZ3lglxoo4_LRPAwyUyaEHM/exec',
  sheetViewUrl: 'https://docs.google.com/spreadsheets/d/1v1ZDqdqxtJUs87gJQVXxkqqg2MqrIjo4-RQ7MM2jiBM/edit',
  pollSeconds: 10,
};

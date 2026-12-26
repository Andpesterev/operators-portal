/**
 * Training module — one-time setup and checks. Run these by hand from the Apps Script editor.
 *
 *   training_setup()      — adds the Training_* sheets with headers and 3 demo lessons to the main spreadsheet.
 *                           Safe to run again: existing sheets and rows are never removed or moved.
 *   training_checkSetup() — checks Script Properties, the Training_* sheets, Operators columns and the bot token; prints a report.
 *   training_selfTest()   — builds the course for a fake test user without Telegram and prints it.
 *   training_clearCache() — (in Training_Config.gs) run after editing the Lessons sheet.
 */

function training_setup() {
  const ss = training_getSS_();

  Object.keys(TRAINING_HEADERS).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      const headers = TRAINING_HEADERS[name];
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sheet.setFrozenRows(1);
    } else {
      // Sheet already has data: only add missing headers at the end, never move existing columns.
      const current = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
      TRAINING_HEADERS[name].forEach(function (h) {
        if (training_col_(current, h) === -1) {
          sheet.getRange(1, current.length + 1).setValue(h).setFontWeight('bold');
          current.push(h);
        }
      });
    }
  });

  const lessons = ss.getSheetByName(TRAINING_SHEETS.LESSONS);
  if (lessons.getLastRow() === 1) {
    lessons.getRange(2, 1, 3, TRAINING_HEADERS.Training_Lessons.length).setValues([
      ['DEMO-1', 'Welcome', 1, 1, 'About the company', 'external', 'https://www.google.com', 5, true, 'confirm', 'button', 'published', 'Demo lesson. Replace or delete it.', 'General'],
      ['DEMO-2', 'Welcome', 1, 2, 'Rules and schedule', 'text', '', 3, true, 'confirm', 'button', 'published', 'Demo text lesson: the text of the lesson goes in this Description column.', 'General'],
      ['DEMO-3', 'Tools', 2, 1, 'Working with the CRM', 'external', 'https://www.google.com', 10, true, 'confirm', 'button', 'published', 'Opens after the Welcome module is finished.', 'General']
    ]);
  }

  training_clearCache();
  Logger.log('Training sheets ready in: ' + ss.getName());
  return ss.getUrl();
}

function training_checkSetup() {
  const report = [];
  const ok = function (m) { report.push('OK   ' + m); };
  const bad = function (m) { report.push('FAIL ' + m); };

  try {
    const ss = training_getSS_();
    ok('Spreadsheet: ' + ss.getName());
    Object.keys(TRAINING_HEADERS).forEach(function (name) {
      const sh = ss.getSheetByName(name);
      if (!sh) { bad('Missing sheet ' + name); return; }
      const headers = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0];
      const missing = TRAINING_HEADERS[name].filter(function (h) { return training_col_(headers, h) === -1; });
      if (missing.length) bad(name + ': missing columns ' + missing.join(', ')); else ok('Sheet ' + name);
    });
  } catch (e) { bad(e.message); }

  try {
    const op = training_getSS_().getSheetByName('Operators');
    if (!op) bad('Spreadsheet has no Operators sheet');
    else {
      const headers = op.getRange(1, 1, 1, op.getLastColumn()).getValues()[0];
      ['ID', 'ФИО', 'Telegram', 'roleType', 'Status'].forEach(function (h) {
        if (training_col_(headers, h) === -1) bad('Operators: column not found: ' + h); else ok('Operators.' + h);
      });
    }
  } catch (e) { bad(e.message); }

  try {
    const token = training_prop_('TELEGRAM_BOT_TOKEN');
    if (!token) bad('TELEGRAM_BOT_TOKEN is not set');
    else {
      const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/getMe', { muteHttpExceptions: true });
      const json = JSON.parse(res.getContentText());
      if (json.ok) ok('Bot token belongs to @' + json.result.username); else bad('Bot token rejected by Telegram');
    }
  } catch (e) { bad('Bot check: ' + e.message); }

  Logger.log(report.join('\n'));
  return report;
}

function training_selfTest() {
  portal_setSystemActor_();
  const fakeUser = { tgId: 'selftest', name: 'Self test', role: 'admin', source: 'test', operatorId: '' };
  const res = training_dispatch_('training_getMyCourse', {}, fakeUser);
  Logger.log(JSON.stringify(res, null, 2));
  const dash = training_getDashboard();
  Logger.log(JSON.stringify(dash.summary, null, 2));
  Logger.log('Dashboard people: ' + dash.people.length + ', lessons: ' + dash.lessons.length);
}

/**
 * Training module — configuration and sheet helpers.
 * All functions use the training_ prefix so they never clash with the main project.
 *
 * Lives in the main Apps Script project and uses the main spreadsheet.
 * Script Properties used (already exist in the project, nothing new is required):
 *   SPREADSHEET_ID       — the main spreadsheet (same as getSS() in Config.gs)
 *   TELEGRAM_BOT_TOKEN   — the bot token (needed to verify Telegram initData)
 *   TRAINING_INITDATA_MAX_AGE_HOURS — optional, default 168 (7 days)
 *   TRAINING_QUIZ_MAX_ATTEMPTS      — optional, default 2 (attempts per lesson quiz before the manager unlocks more)
 *   TRAINING_QUIZ_PASS_PERCENT      — optional, default 80
 * All training sheets have the Training_ prefix so they never clash with existing sheets.
 */

const TRAINING_SHEETS = {
  LESSONS: 'Training_Lessons',
  QUIZ: 'Training_Quiz',
  PROGRESS: 'Training_Progress',
  QUIZ_RESULTS: 'Training_QuizResults',
  ASSIGNMENTS: 'Training_Assignments'
};

const TRAINING_HEADERS = {
  Training_Lessons: ['LessonId', 'Module', 'ModuleOrder', 'LessonOrder', 'Title', 'Type', 'Url',
            'DurationMin', 'Required', 'Check', 'CompleteRule', 'Status', 'Description', 'Course'],
  Training_Quiz: ['QuestionId', 'LessonId', 'Question', 'A', 'B', 'C', 'D', 'Correct', 'Explanation'],
  Training_Progress: ['TgId', 'Username', 'PersonName', 'LessonId', 'OpenedAt', 'Percent', 'CompletedAt', 'Method', 'UpdatedAt'],
  Training_QuizResults: ['ResultId', 'TgId', 'Scope', 'ScopeId', 'Score', 'Attempt', 'CreatedAt',
            'PersonName', 'Passed', 'Wrong'],
  Training_Assignments: ['OperatorId', 'OperatorName', 'Course', 'AssignedAt']
};

const TRAINING_DEFAULT_COURSE = 'General';

const TRAINING_CACHE_KEY_LESSONS = 'training_lessons_v1';

function training_prop_(name) {
  const v = PropertiesService.getScriptProperties().getProperty(name);
  return v ? String(v).trim() : '';
}

/** The main spreadsheet, opened once per request. Same source as getSS() in Config.gs. */
function training_getSS_() {
  if (!training_getSS_._ss) {
    const id = training_prop_('SPREADSHEET_ID');
    if (!id) throw new Error('SPREADSHEET_ID is not set in Script Properties.');
    training_getSS_._ss = SpreadsheetApp.openById(id);
  }
  return training_getSS_._ss;
}

/** Reads a whole sheet once and returns {headers, rows:[{header:value}], sheet}. */
function training_readSheet_(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet not found: ' + sheetName + '. Run training_setup() in the Apps Script editor.');
  const values = sheet.getDataRange().getValues();
  if (!values.length) return { sheet: sheet, headers: [], rows: [] };
  const headers = values[0].map(function (h) { return String(h).trim(); });
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const obj = { _row: i + 1 };
    let empty = true;
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      obj[headers[c]] = values[i][c];
      if (values[i][c] !== '' && values[i][c] !== null) empty = false;
    }
    if (!empty) rows.push(obj);
  }
  return { sheet: sheet, headers: headers, rows: rows };
}

/** Index of a header (case-insensitive), -1 if missing. */
function training_col_(headers, name) {
  const target = String(name).trim().toLowerCase();
  for (let i = 0; i < headers.length; i++) {
    if (String(headers[i]).trim().toLowerCase() === target) return i;
  }
  return -1;
}

/** Builds a row array in the sheet's own header order from an object. */
function training_rowFromObject_(headers, obj) {
  return headers.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; });
}

function training_bool_(v, defaultValue) {
  if (v === true || v === false) return v;
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  if (!s) return defaultValue;
  return ['true', 'yes', 'да', '1', 'y'].indexOf(s) > -1;
}

function training_now_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function training_clearCache() {
  CacheService.getScriptCache().remove(TRAINING_CACHE_KEY_LESSONS);
}

/** Sheets turn "yyyy-MM-dd HH:mm:ss" strings into Date values; this brings them back to one sortable text form. */
function training_ts_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  return String(v || '').trim();
}

function training_quizMaxAttempts_() { return Number(training_prop_('TRAINING_QUIZ_MAX_ATTEMPTS')) || 2; }
function training_quizPassPercent_() { return Number(training_prop_('TRAINING_QUIZ_PASS_PERCENT')) || 80; }

/** Throws a clear message when a sheet lacks a column added in a later version. */
function training_requireColumns_(data, names) {
  const missing = names.filter(function (n) { return training_col_(data.headers, n) === -1; });
  if (missing.length) {
    throw new Error('Sheet ' + data.sheet.getName() + ' has no column ' + missing.join(', ') + '. Run training_setup() in the Apps Script editor.');
  }
}

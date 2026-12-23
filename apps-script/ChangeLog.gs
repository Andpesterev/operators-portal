/**
 * ChangeLog.gs — журнал изменений оператора.
 *
 * Лист "Change_Log" (создаётся сам при первой записи). Строки только добавляются:
 *   LogID | CreatedAt | OperatorID | OperatorName | Category | Field | Date | OldValue | NewValue | ChangedBy | Comment
 *   Category  — rate / hours / timeoff / profile.
 *   Date      — день, к которому относится изменение (часы, отгул) или дата начала ставки.
 *   ChangedBy — имя вошедшего в портал (PortalAuth.gs), Manager для кнопок бота, Operator для mini app.
 *
 * Пишут сюда: saveOperator, saveOperatorRate, deleteOperatorRate (Operators), saveMonthLogs (MonthLogs),
 * saveRateType (RateTypes), createTimeOffRequest, cancelTimeOffRequest, finalizeTimeOffRequest (TimeOff).
 * Ошибка журнала никогда не мешает самому сохранению: она только попадает в журнал выполнения.
 * Правки прямо в Google Таблице журнал не видит.
 * Читают журнал карточка оператора (getOperatorHistory) и отчёт на вкладке SetUp (getChangeLogReport).
 */

const CHANGE_LOG_SHEET_ = 'Change_Log';
const CHANGE_LOG_HEADER_ = ['LogID', 'CreatedAt', 'OperatorID', 'OperatorName', 'Category', 'Field', 'Date',
  'OldValue', 'NewValue', 'ChangedBy', 'Comment'];
const CHANGE_LOG_MAX_ITEMS_ = 200;
const CHANGE_LOG_REPORT_MAX_ITEMS_ = 1000;

/** Поля профиля: ключ из формы, колонка в Operators (с 0), название. Порядок колонок — как в saveOperator. */
const CHANGE_LOG_PROFILE_FIELDS_ = [
  { key: 'name', col: 1, label: 'Full name' },
  { key: 'email', col: 3, label: 'Email' },
  { key: 'emailWork', col: 4, label: 'Work email' },
  { key: 'phone', col: 5, label: 'Phone' },
  { key: 'whatsapp', col: 6, label: 'WhatsApp' },
  { key: 'telegram', col: 7, label: 'Telegram' },
  { key: 'emergency', col: 8, label: 'Emergency contact' },
  { key: 'address', col: 9, label: 'Address' },
  { key: 'country', col: 10, label: 'Country' },
  { key: 'accountNo', col: 11, label: 'Bank details' },
  { key: 'company', col: 12, label: 'Company' },
  { key: 'invoiceFrom', col: 20, label: 'Invoice from', def: 'Individuals' },
  { key: 'roleType', col: 21, label: 'Access role', def: 'operator' }
];

// ---------- Запись ----------

/**
 * Добавляет записи. entry: {operatorId, operatorName?, category, field, date?, oldValue?, newValue?, by?, comment?}
 * insideLock = true, если вызывающий код уже держит script lock.
 */
function changeLog_append_(entries, insideLock) {
  if (!entries || !entries.length) return;
  try {
    const now = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
    const names = entries.some(function (e) { return !e.operatorName; }) ? changeLog_operatorNames_() : {};
    const rows = entries.map(function (e) {
      const opId = String(e.operatorId || '').trim();
      return [
        'CH-' + Utilities.getUuid().slice(0, 8), now, opId, e.operatorName || names[opId] || '',
        e.category, e.field, e.date || '', e.oldValue, e.newValue, e.by || portal_actorName_(), e.comment || ''
      ].map(changeLog_cellText_);
    });

    const lock = insideLock ? null : LockService.getScriptLock();
    if (lock) lock.waitLock(15000);
    try {
      const sheet = changeLog_sheet_();
      const start = sheet.getLastRow() + 1;
      const missing = start + rows.length - 1 - sheet.getMaxRows();
      if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
      // Текстовый формат: таблица не превращает даты, «+34…» и числа во что-то своё.
      sheet.getRange(start, 1, rows.length, CHANGE_LOG_HEADER_.length).setNumberFormat('@').setValues(rows);
      SpreadsheetApp.flush();
    } finally {
      if (lock) lock.releaseLock();
    }
  } catch (err) {
    console.error('Change_Log: запись не добавлена: ' + err.message);
  }
}

function changeLog_sheet_() {
  const ss = getSS();
  let sheet = ss.getSheetByName(CHANGE_LOG_SHEET_);
  if (!sheet) {
    sheet = ss.insertSheet(CHANGE_LOG_SHEET_);
    sheet.appendRow(CHANGE_LOG_HEADER_);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** Выполняет подготовку записей так, чтобы её ошибка не сорвала сохранение. */
function changeLog_safe_(fn) {
  try {
    return fn();
  } catch (err) {
    console.error('Change_Log: ' + err.message);
    return null;
  }
}

function changeLog_cellText_(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return s.charAt(0) === '=' ? ' ' + s : s; // не даём тексту стать формулой
}

function changeLog_operatorNames_() {
  const map = {};
  const sheet = getSS().getSheetByName('Operators');
  if (!sheet) return map;
  sheet.getDataRange().getValues().slice(1).forEach(function (r) {
    const id = String(r[0] || '').trim();
    if (id) map[id] = String(r[1] || '').trim();
  });
  return map;
}

// ---------- Профиль ----------

/** oldRow и newRow — строки Operators в порядке колонок saveOperator; oldRow = null для нового оператора. */
function changeLog_profile_(operatorId, oldRow, newRow, oldLanguages, newLanguages) {
  changeLog_append_(changeLog_safe_(function () {
    const name = String(newRow[1] || '').trim();
    if (!oldRow) {
      return [{ operatorId: operatorId, operatorName: name, category: 'profile', field: 'Profile', newValue: 'Created' }];
    }
    const entries = [];
    const add = function (field, before, after) {
      if (before === after) return;
      entries.push({
        operatorId: operatorId, operatorName: name, category: 'profile', field: field,
        oldValue: before, newValue: after
      });
    };
    CHANGE_LOG_PROFILE_FIELDS_.forEach(function (f) {
      add(f.label, changeLog_profileText_(oldRow[f.col], f), changeLog_profileText_(newRow[f.col], f));
    });
    if (newLanguages !== undefined) {
      add('Languages', normalizeLanguages_(oldLanguages).join(', '), normalizeLanguages_(newLanguages).join(', '));
    }
    return entries;
  }));
}

function changeLog_profileText_(v, field) {
  let s = String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (s.indexOf("'+") === 0) s = s.slice(1); // апостроф, который добавляет safeText
  if (field.def && (!s || s === '-' || s.toLowerCase() === 'undefined')) s = field.def;
  if (field.key === 'roleType') s = s.toLowerCase();
  return s;
}

// ---------- Ставки ----------

/** Ставка, действующая на дату: «1200 $/month · Coordinator». Пусто, если ставки ещё нет. */
function changeLog_rateOn_(rates, dateStr) {
  if (!rates || !rates.length) return '';
  const info = getRateForDate(rates, dateStr);
  return info.kind === 'none' ? '' : changeLog_rateText_(info.amount, info.type);
}

function changeLog_rateText_(amount, type) {
  return Number(amount || 0) + ' $/month · ' + type;
}

/** ratesBefore — ставки оператора до сохранения; saved: {rateId, startDate, rateAmount, rateType}. */
function changeLog_rateSaved_(operatorId, ratesBefore, saved) {
  changeLog_append_(changeLog_safe_(function () {
    const existing = ratesBefore.filter(function (r) { return r.rateId === saved.rateId; })[0];
    const before = existing
      ? changeLog_rateText_(existing.rateAmount, existing.rateType)
      : changeLog_rateOn_(ratesBefore, saved.startDate);
    const after = changeLog_rateText_(saved.rateAmount, saved.rateType);
    const moved = existing && existing.startDate !== saved.startDate;
    if (existing && before === after && !moved) return [];
    return [{
      operatorId: operatorId, category: 'rate', field: 'Rate', date: saved.startDate,
      oldValue: before, newValue: after,
      comment: moved ? 'Start date changed from ' + existing.startDate : ''
    }];
  }));
}

function changeLog_rateDeleted_(rate, ratesAfter) {
  changeLog_append_(changeLog_safe_(function () {
    return [{
      operatorId: rate.operatorId, category: 'rate', field: 'Rate', date: rate.startDate,
      oldValue: changeLog_rateText_(rate.rateAmount, rate.rateType),
      newValue: changeLog_rateOn_(ratesAfter, rate.startDate),
      comment: 'Rate record deleted'
    }];
  }));
}

/** Переименование должности в справочнике: по одной записи на каждого затронутого оператора. */
function changeLog_rateTypeRenamed_(operatorIds, fromName, toName) {
  changeLog_append_(operatorIds.map(function (id) {
    return { operatorId: id, category: 'rate', field: 'Position name', oldValue: fromName, newValue: toName };
  }), true);
}

// ---------- Часы ----------

/** Часы по умолчанию, если дня нет в Work_Logs: будни 8, выходные 0 (как в портале и mini app). */
function changeLog_defaultHours_(dateStr) {
  const p = dateStr.split('-').map(Number);
  const dow = new Date(p[0], p[1] - 1, p[2]).getDay();
  return dow === 0 || dow === 6 ? 0 : 8;
}

/** {дата: часы} оператора из строк Work_Logs. При повторе даты действует последняя строка, как в расчёте. */
function changeLog_hoursByDate_(workLogRows, operatorId) {
  const map = {};
  for (let i = 1; i < workLogRows.length; i++) {
    if (String(workLogRows[i][1] || '').trim() !== String(operatorId).trim()) continue;
    map[formatDateCell(workLogRows[i][3])] = Number(workLogRows[i][4] || 0);
  }
  return map;
}

/** before, after: {дата: часы}; onlyDates — какие дни сравнивать. notes: {дата: комментарий}. */
function changeLog_hours_(operatorId, before, after, onlyDates, notes) {
  changeLog_append_(changeLog_safe_(function () {
    return onlyDates.slice().sort().map(function (d) {
      const was = before[d] !== undefined ? before[d] : changeLog_defaultHours_(d);
      const now = after[d] !== undefined ? after[d] : changeLog_defaultHours_(d);
      if (was === now) return null;
      return {
        operatorId: operatorId, category: 'hours', field: 'Hours', date: d,
        oldValue: was, newValue: now, comment: (notes && notes[d]) || ''
      };
    }).filter(Boolean);
  }));
}

// ---------- Отгулы ----------

/** days: [{date, hours, note}]; hours в запросе = сколько часов человек отработает в этот день. */
function changeLog_timeOff_(operatorId, days, oldStatus, newStatus, by) {
  changeLog_append_(changeLog_safe_(function () {
    return days.map(function (d) {
      return {
        operatorId: operatorId, category: 'timeoff', field: 'Time off', date: d.date,
        oldValue: oldStatus, newValue: newStatus, by: by, comment: d.note || ''
      };
    });
  }));
}

// ---------- Чтение для портала ----------

/** История одного оператора для его карточки, свежие сверху. */
function getOperatorHistory(operatorId) {
  portal_guard_();
  const id = String(operatorId || '').trim();
  return changeLog_read_(function (opId) { return opId === id; }, CHANGE_LOG_MAX_ITEMS_).items;
}

/** Все изменения за период, даты yyyy-MM-dd включительно: {items, truncated}. */
function getChangeLogReport(from, to) {
  portal_guard_();
  const isDate = /^\d{4}-\d{2}-\d{2}$/;
  if (!isDate.test(from) || !isDate.test(to)) throw new Error('Укажите обе даты.');
  if (from > to) throw new Error('Дата «С» позже даты «По».');
  return changeLog_read_(function (opId, day) { return day >= from && day <= to; }, CHANGE_LOG_REPORT_MAX_ITEMS_);
}

/**
 * Записи, для которых match(operatorId, день изменения) = true, свежие сверху.
 * Одинаковое изменение нескольких дней сразу = одна запись с датами.
 */
function changeLog_read_(match, maxItems) {
  const sheet = getSS().getSheetByName(CHANGE_LOG_SHEET_);
  if (!sheet) return { items: [], truncated: false };
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(function (h) { return String(h).trim(); });
  const col = {};
  CHANGE_LOG_HEADER_.forEach(function (h) {
    const i = headers.indexOf(h);
    if (i === -1) throw new Error('Change_Log: column ' + h + ' is missing.');
    col[h] = i;
  });

  const items = [];
  const byKey = {};
  let truncated = false;
  for (let i = data.length - 1; i >= 1; i--) {
    const r = data[i];
    const operatorId = String(r[col.OperatorID] || '').trim();
    const createdAt = history_text_(r[col.CreatedAt], 'yyyy-MM-dd HH:mm:ss');
    if (!match(operatorId, createdAt.slice(0, 10))) continue;

    const item = {
      at: createdAt.slice(0, 16),
      operatorName: String(r[col.OperatorName]).trim() || operatorId,
      category: String(r[col.Category]),
      field: String(r[col.Field]),
      dates: [],
      oldValue: String(r[col.OldValue]).trim(),
      newValue: String(r[col.NewValue]).trim(),
      by: String(r[col.ChangedBy]),
      comment: String(r[col.Comment])
    };
    const date = history_text_(r[col.Date], 'yyyy-MM-dd');
    const key = JSON.stringify([createdAt, operatorId, item]);
    if (byKey[key]) {
      if (date) byKey[key].dates.unshift(date);
      continue;
    }
    if (items.length >= maxItems) { truncated = true; break; }
    if (date) item.dates.push(date);
    byKey[key] = item;
    items.push(item);
  }
  return { items: items, truncated: truncated };
}

function history_text_(v, format) {
  return v instanceof Date ? Utilities.formatDate(v, Session.getScriptTimeZone(), format) : String(v || '').trim();
}

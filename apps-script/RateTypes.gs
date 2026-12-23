/**
 * RateTypes.gs — справочник типов ставок (должностей).
 *
 * Лист "Rate_Types": Name | Kind | Active | Order
 *   Name   — как тип пишется в Operator_Rates.RateType (например, "Coordinator").
 *   Kind   — что тип значит для логики портала:
 *              working    — рабочий контракт (любая должность: Coordinator и т.д.)
 *              training   — тренинг (метка «Тр» в календаре)
 *              terminated — увольнение (оператор становится неактивным)
 *   Active — TRUE/FALSE: показывать ли тип в списке при добавлении ставки.
 *   Order  — порядок в списке.
 *
 * Вся логика «кто активен», «кто на тренинге» и т.п. смотрит на Kind, а не на название,
 * поэтому должности можно добавлять и переименовывать, ничего не ломая.
 * Для типа, которого нет в справочнике, Kind угадывается по названию (как работало раньше).
 */

const RATE_TYPES_SHEET_ = 'Rate_Types';
const RATE_KINDS_ = ['working', 'training', 'terminated'];
const RATE_TYPES_HEADER_ = ['Name', 'Kind', 'Active', 'Order'];

let rateTypesCache_ = null;

/** Угадывает Kind по названию — то же правило, что было зашито в код до справочника. */
function guessRateKind_(name) {
  const t = String(name || '').trim().toLowerCase();
  if (t === 'terminated') return 'terminated';
  if (t.indexOf('training') > -1 || t.indexOf('тренинг') > -1) return 'training';
  return 'working';
}

function normalizeRateKind_(kind, name) {
  const k = String(kind || '').trim().toLowerCase();
  return RATE_KINDS_.indexOf(k) > -1 ? k : guessRateKind_(name);
}

function parseActiveFlag_(v) {
  if (v === true || v === false) return v;
  const s = String(v === undefined || v === null ? '' : v).trim().toLowerCase();
  if (s === '') return true;
  return !(s === 'false' || s === '0' || s === 'no' || s === 'нет');
}

/** Читает справочник. Если листа нет — возвращает [] (логика работает по угадыванию). */
function readRateTypes_() {
  if (rateTypesCache_) return rateTypesCache_;
  const list = [];
  try {
    const sheet = getSS().getSheetByName(RATE_TYPES_SHEET_);
    if (sheet) {
      const data = sheet.getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        const name = String(data[i][0] || '').trim();
        if (!name) continue;
        list.push({
          name: name,
          kind: normalizeRateKind_(data[i][1], name),
          active: parseActiveFlag_(data[i][2]),
          order: Number(data[i][3]) || (i * 10),
          row: i + 1
        });
      }
    }
  } catch (e) {
    Logger.log('readRateTypes_: ' + e.message);
  }
  list.sort((a, b) => a.order - b.order);
  rateTypesCache_ = list;
  return list;
}

function findRateType_(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  return readRateTypes_().find(t => t.name.toLowerCase() === key) || null;
}

/** Kind для названия типа: из справочника, иначе угадывание. */
function getRateKind_(name) {
  const t = findRateType_(name);
  return t ? t.kind : guessRateKind_(name);
}

/** Тип по умолчанию для пустой ячейки RateType: первая активная рабочая должность. */
function getDefaultWorkingRateType_() {
  const list = readRateTypes_();
  const t = list.find(x => x.kind === 'working' && x.active) || list.find(x => x.kind === 'working');
  return t ? t.name : 'Рабочий контракт';
}

/** Создаёт лист Rate_Types и заполняет его типами, которые уже есть в Operator_Rates. */
function ensureRateTypesSheet_() {
  const ss = getSS();
  let sheet = ss.getSheetByName(RATE_TYPES_SHEET_);
  if (sheet) return sheet;

  sheet = ss.insertSheet(RATE_TYPES_SHEET_);
  sheet.appendRow(RATE_TYPES_HEADER_);
  sheet.setFrozenRows(1);

  const seen = {};
  const rows = [];
  const add = (name) => {
    const n = String(name || '').trim();
    if (!n || seen[n.toLowerCase()]) return;
    seen[n.toLowerCase()] = true;
    const kind = guessRateKind_(n);
    const order = kind === 'training' ? 10 : kind === 'terminated' ? 90 : 20 + rows.length;
    rows.push([n, kind, true, order]);
  };

  // Сначала стандартные три типа из формы, потом всё, что встречается в данных.
  add('Тренинг');
  add('Рабочий контракт');
  add('Terminated');
  const ratesSheet = ss.getSheetByName('Operator_Rates');
  if (ratesSheet) {
    const data = ratesSheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) add(data[i][4]);
  }
  if (rows.length) sheet.getRange(2, 1, rows.length, 4).setValues(rows);
  rateTypesCache_ = null;
  return sheet;
}

/** Сколько строк Operator_Rates использует каждый тип (ключ — название в нижнем регистре). */
function countRateTypeUsage_() {
  const counts = {};
  let empty = 0;
  const sheet = getSS().getSheetByName('Operator_Rates');
  if (!sheet) return { counts: counts, names: {}, empty: 0 };
  const names = {};
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (!String(data[i][0] || '').trim() && !String(data[i][1] || '').trim()) continue;
    const n = String(data[i][4] || '').trim();
    if (!n) { empty++; continue; }
    const k = n.toLowerCase();
    counts[k] = (counts[k] || 0) + 1;
    if (!names[k]) names[k] = n;
  }
  return { counts: counts, names: names, empty: empty };
}

/**
 * Для портала: список типов с числом записей в Operator_Rates,
 * плюс типы, которые встречаются в данных, но отсутствуют в справочнике.
 */
function getRateTypes() {
  portal_guard_();
  ensureRateTypesSheet_();
  rateTypesCache_ = null;
  const list = readRateTypes_();
  const usage = countRateTypeUsage_();
  const known = {};
  const types = list.map(t => {
    known[t.name.toLowerCase()] = true;
    return { name: t.name, kind: t.kind, active: t.active, order: t.order, usage: usage.counts[t.name.toLowerCase()] || 0 };
  });
  const unknown = Object.keys(usage.counts)
    .filter(k => !known[k])
    .map(k => ({ name: usage.names[k], kind: guessRateKind_(usage.names[k]), usage: usage.counts[k] }));
  return { types: types, unknown: unknown, emptyTypeRows: usage.empty, defaultWorking: getDefaultWorkingRateType_() };
}

/**
 * Добавляет или изменяет тип.
 * payload: { oldName?, name, kind, active, order? }
 * При переименовании все строки Operator_Rates со старым названием получают новое.
 */
function saveRateType(payload) {
  portal_guard_();
  try {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const sheet = ensureRateTypesSheet_();
      rateTypesCache_ = null;
      const name = String((payload && payload.name) || '').trim();
      const oldName = String((payload && payload.oldName) || '').trim();
      const kind = String((payload && payload.kind) || '').trim().toLowerCase();
      const active = payload && payload.active !== undefined ? parseActiveFlag_(payload.active) : true;

      if (!name) return { success: false, error: 'Укажите название.' };
      if (name.toLowerCase() === 'не оформлен') return { success: false, error: 'Название «Не оформлен» зарезервировано.' };
      if (RATE_KINDS_.indexOf(kind) === -1) return { success: false, error: 'Неизвестный вид: ' + kind };

      const existing = oldName ? findRateType_(oldName) : null;
      const clash = findRateType_(name);
      if (clash && (!existing || clash.row !== existing.row)) {
        return { success: false, error: 'Тип «' + clash.name + '» уже есть в списке.' };
      }

      let renamedRows = 0;
      if (existing) {
        const order = payload.order !== undefined && payload.order !== '' ? Number(payload.order) : existing.order;
        sheet.getRange(existing.row, 1, 1, 4).setValues([[name, kind, active, order]]);
        if (existing.name !== name) renamedRows = renameRateTypeInRates_(existing.name, name);
      } else {
        // Новый тип (или тип из данных, которого не было в справочнике).
        const list = readRateTypes_();
        const maxOrder = list.reduce((m, t) => Math.max(m, t.order), 0);
        const order = payload.order !== undefined && payload.order !== '' ? Number(payload.order) : maxOrder + 10;
        sheet.appendRow([name, kind, active, order]);
        if (oldName && oldName !== name) renamedRows = renameRateTypeInRates_(oldName, name);
      }
      rateTypesCache_ = null;
      return { success: true, renamedRows: renamedRows };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/** Заменяет название типа во всех строках Operator_Rates. Возвращает число изменённых строк. */
function renameRateTypeInRates_(fromName, toName) {
  const sheet = getSS().getSheetByName('Operator_Rates');
  if (!sheet) return 0;
  const last = sheet.getLastRow();
  if (last < 2) return 0;
  const range = sheet.getRange(2, 5, last - 1, 1);
  const values = range.getValues();
  const key = String(fromName || '').trim().toLowerCase();
  const opIds = sheet.getRange(2, 2, last - 1, 1).getValues();
  const affected = {};
  let changed = 0;
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || '').trim().toLowerCase() === key) {
      values[i][0] = toName;
      const opId = String(opIds[i][0] || '').trim();
      if (opId) affected[opId] = true;
      changed++;
    }
  }
  if (changed) {
    range.setValues(values);
    changeLog_rateTypeRenamed_(Object.keys(affected), fromName, toName);
  }
  return changed;
}

/** Удаляет тип из справочника, только если он нигде не используется. */
function deleteRateType(name) {
  portal_guard_();
  try {
    const t = findRateType_(name);
    if (!t) return { success: false, error: 'Тип не найден.' };
    const usage = countRateTypeUsage_().counts[t.name.toLowerCase()] || 0;
    if (usage > 0) return { success: false, error: 'Тип используется в ' + usage + ' записях ставок. Его можно только скрыть.' };
    getSS().getSheetByName(RATE_TYPES_SHEET_).deleteRow(t.row);
    rateTypesCache_ = null;
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

/** Запустить из редактора: показывает в журнале, сколько записей у каждого типа. */
function rateTypes_report() {
  portal_setSystemActor_();
  const r = getRateTypes();
  r.types.forEach(t => Logger.log(t.name + ' [' + t.kind + (t.active ? '' : ', скрыт') + ']: ' + t.usage));
  r.unknown.forEach(t => Logger.log('НЕТ В СПРАВОЧНИКЕ: ' + t.name + ': ' + t.usage));
  Logger.log('Пустой RateType: ' + r.emptyTypeRows);
}

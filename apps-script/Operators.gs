function getCompanies() {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Companies');
    if (!sheet) {
      sheet = ss.insertSheet('Companies');
      sheet.appendRow(['CompanyID', 'CompanyName', 'Details', 'Type', 'ValsRate']);
      return [];
    }
    const data = sheet.getDataRange().getValues();
    if (!data || data.length <= 1) return [];
    
    let headers = data[0].map(h => String(h).trim().toLowerCase());
    data.shift();

    let colIndex = (name) => headers.indexOf(name.toLowerCase());
    let idxId = colIndex('companyid') > -1 ? colIndex('companyid') : (colIndex('id') > -1 ? colIndex('id') : 0);
    let idxName = colIndex('companyname') > -1 ? colIndex('companyname') : (colIndex('name') > -1 ? colIndex('name') : 1);
    let idxDetails = colIndex('details') > -1 ? colIndex('details') : 2;
    let idxType = colIndex('type') > -1 ? colIndex('type') : 3;
    let idxValsRate = colIndex('valsrate') > -1 ? colIndex('valsrate') : 4;

    return data.map(r => {
      let id = String(r[idxId] || '').trim();
      if (!id) return null;
      return {
        id: id,
        name: idxName > -1 ? String(r[idxName] || '') : '',
        details: idxDetails > -1 ? String(r[idxDetails] || '') : '',
        type: idxType > -1 ? String(r[idxType] || 'Invoice To').trim() : 'Invoice To',
        valsRate: idxValsRate > -1 ? Number(r[idxValsRate] || 0) : 0
      };
    }).filter(c => c !== null);
  } catch(e) {
    return [];
  }
}

function addCompany(compData) {
  portal_guard_();
  const ss = getSS();
  let sheet = ss.getSheetByName('Companies');
  if (!sheet) {
    sheet = ss.insertSheet('Companies');
    sheet.appendRow(['CompanyID', 'CompanyName', 'Details', 'Type', 'ValsRate']);
  }
  
  const id = compData.id ? String(compData.id).trim() : 'C-' + new Date().getTime().toString().slice(-4);
  const data = sheet.getDataRange().getValues();
  let foundRow = -1;

  if (data && data.length > 1) {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === id) {
        foundRow = i + 1;
        break;
      }
    }
  }

  const rowValues = [
    id, 
    compData.name || '', 
    compData.details || '', 
    compData.type || 'Invoice To', 
    Number(compData.valsRate || 0)
  ];

  if (foundRow > -1) {
    sheet.getRange(foundRow, 1, 1, 5).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }
  return true;
}

function getOperatorRates(operatorId) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Rates');
    if (!sheet) {
      sheet = ss.insertSheet('Operator_Rates');
      sheet.appendRow(['RateID', 'OperatorID', 'StartDate', 'RateAmount', 'RateType']);
      return [];
    }
    const data = sheet.getDataRange().getValues();
    if (!data || data.length <= 1) return [];
    data.shift();
    
    const defaultType = getDefaultWorkingRateType_();
    let rates = data.map(r => {
      let rawDate = r[2];
      let formattedDate = '';
      if (rawDate instanceof Date) {
        let y = rawDate.getFullYear();
        let m = String(rawDate.getMonth() + 1).padStart(2, '0');
        let d = String(rawDate.getDate()).padStart(2, '0');
        formattedDate = `${y}-${m}-${d}`;
      } else {
        let str = String(rawDate).trim();
        let parsed = new Date(str);
        if (!isNaN(parsed.getTime())) {
          let y = parsed.getFullYear();
          let m = String(parsed.getMonth() + 1).padStart(2, '0');
          let d = String(parsed.getDate()).padStart(2, '0');
          formattedDate = `${y}-${m}-${d}`;
        } else {
          formattedDate = str.substring(0, 10);
        }
      }
      const rateType = String(r[4] || '').trim() || defaultType;
      return {
        rateId: String(r[0] || '').trim(),
        operatorId: String(r[1] || '').trim(),
        startDate: formattedDate,
        rateAmount: Number(r[3] || 0),
        rateType: rateType,
        rateKind: getRateKind_(rateType)
      };
    });

    if (operatorId) {
      const targetOpId = String(operatorId).trim();
      rates = rates.filter(rt => rt.operatorId === targetOpId);
    }
    rates.sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
    return rates;
  } catch (e) {
    return [];
  }
}

function saveOperatorRate(rateData) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Rates');
    if (!sheet) {
      sheet = ss.insertSheet('Operator_Rates');
      sheet.appendRow(['RateID', 'OperatorID', 'StartDate', 'RateAmount', 'RateType']);
    }
    const rateId = rateData.rateId ? String(rateData.rateId).trim() : 'R-' + new Date().getTime().toString().slice(-5);
    const operatorId = String(rateData.operatorId || '').trim();
    const startDate = String(rateData.startDate || '').trim();
    
    // Исправлено: разрешаем нулевую сумму (для Terminated)
    const rawAmount = rateData.rateAmount;
    const rateAmount = (rawAmount !== undefined && rawAmount !== '' && !isNaN(rawAmount)) ? Number(rawAmount) : NaN;
    
    const rateType = String(rateData.rateType || '').trim() || getDefaultWorkingRateType_();

    if (!operatorId || !startDate || isNaN(rateAmount)) {
      return { success: false, error: "Заполните дату, сумму и выберите оператора." };
    }

    const data = sheet.getDataRange().getValues();
    let foundRow = -1;
    if (data && data.length > 1) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === rateId) {
          foundRow = i + 1;
          break;
        }
      }
    }
    const rowValues = [rateId, operatorId, startDate, rateAmount, rateType];
    const ratesBefore = getOperatorRates(operatorId);
    if (foundRow > -1) {
      sheet.getRange(foundRow, 1, 1, 5).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }
    changeLog_rateSaved_(operatorId, ratesBefore, { rateId: rateId, startDate: startDate, rateAmount: rateAmount, rateType: rateType });
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function deleteOperatorRate(rateId) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Rates');
    if (!sheet) return false;
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(rateId).trim()) {
        const ratesBefore = getOperatorRates(data[i][1]);
        sheet.deleteRow(i + 1);
        const deleted = ratesBefore.find(r => r.rateId === String(rateId).trim());
        if (deleted) changeLog_rateDeleted_(deleted, ratesBefore.filter(r => r !== deleted));
        return true;
      }
    }
    return false;
  } catch (e) {
    return false;
  }
}

function getRateForDate(operatorRates, dateStr) {
  if (!operatorRates || operatorRates.length === 0) return { amount: 0, type: getDefaultWorkingRateType_(), kind: 'working' };
  let sorted = [...operatorRates].sort((a, b) => new Date(a.startDate) - new Date(b.startDate));
  if (dateStr < sorted[0].startDate) {
    return { amount: 0, type: 'Не оформлен', kind: 'none' };
  }
  let activeRate = sorted[0];
  for (let r of sorted) {
    if (r.startDate <= dateStr) {
      activeRate = r;
    } else {
      break;
    }
  }
  return { amount: activeRate.rateAmount, type: activeRate.rateType, kind: activeRate.rateKind || getRateKind_(activeRate.rateType) };
}

function getOperators() {
  portal_guard_();
  const ss = getSS();
  let sheet = ss.getSheetByName('Operators');
  if (!sheet) throw new Error("Лист Operators не найден!");
  
  const data = sheet.getDataRange().getValues();
  if (!data || data.length <= 1) return [];
  
  let headers = data[0].map(h => String(h).trim().toLowerCase());
  data.shift();
  
  let findCol = (keywords) => {
    for (let kw of keywords) {
      for (let i = 0; i < headers.length; i++) {
        if (headers[i].includes(kw)) return i;
      }
    }
    return -1;
  };

  let idxId = headers.indexOf('id') > -1 ? headers.indexOf('id') : 0;
  let idxName = findCol(['фио', 'name', 'operator', 'имя']);
  let idxEmail = findCol(['email', 'почта']);
  let idxEmailWork = findCol(['emailwork', 'work email', 'рабочая почта', 'почта раб']); 
  let idxPhone = findCol(['phone', 'тел', 'телефон']);
  let idxWa = findCol(['whatsapp', 'wa']);
  let idxTg = findCol(['telegram', 'tg']);
  let idxCountry = findCol(['country', 'страна']);
  let idxEmergency = findCol(['emergency', 'экстренный']);
  let idxAddress = findCol(['address', 'адрес']);
  let idxAccount = findCol(['account', 'iban', 'счет']);
  let idxCompany = findCol(['invoice to', 'company', 'компания']);
  let idxInvoiceFrom = findCol(['invoice from', 'invoicefrom']);
  let idxStatus = findCol(['status', 'статус']);
  let idxRoleType = findCol(['role', 'roletype', 'тип', 'роль']);
  let idxLanguages = findLanguagesCol_(headers);

  let allRates = getOperatorRates();
  const todayStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");

  return data.map(r => {
    let opId = String(r[idxId] || '').trim();
    if (!opId) return null;

    let opRates = allRates.filter(rt => rt.operatorId === opId);
    let currentRateInfo = getRateForDate(opRates, todayStr);
    let statusVal = idxStatus > -1 && r[idxStatus] !== undefined ? String(r[idxStatus]).trim() : 'Active';

    let invFromVal = (idxInvoiceFrom > -1 && r[idxInvoiceFrom] !== undefined) ? String(r[idxInvoiceFrom]).trim() : '';
    if (!invFromVal || invFromVal === '-' || invFromVal.toLowerCase() === 'undefined') invFromVal = 'Individuals';

    return {
      id: opId,
      name: idxName > -1 ? String(r[idxName] || '') : 'Без имени',
      email: idxEmail > -1 ? String(r[idxEmail] || '') : '',
      emailWork: idxEmailWork > -1 ? String(r[idxEmailWork] || '') : '', 
      phone: idxPhone > -1 ? String(r[idxPhone] || '') : '',
      whatsapp: idxWa > -1 ? String(r[idxWa] || '') : '',
      telegram: idxTg > -1 ? String(r[idxTg] || '') : '',
      country: idxCountry > -1 ? String(r[idxCountry] || '') : '',
      emergency: idxEmergency > -1 ? String(r[idxEmergency] || '') : '',
      address: idxAddress > -1 ? String(r[idxAddress] || '') : '',
      accountNo: idxAccount > -1 ? String(r[idxAccount] || '') : '',
      company: idxCompany > -1 ? String(r[idxCompany] || '') : '',
      roleType: idxRoleType > -1 && r[idxRoleType] !== undefined && String(r[idxRoleType]).trim() !== '' ? String(r[idxRoleType]).trim() : 'operator',
      invoiceFrom: invFromVal,
      status: statusVal,
      rate: currentRateInfo.amount,
      rateType: currentRateInfo.type,
      rateKind: currentRateInfo.kind,
      ratesHistory: opRates,
      languages: idxLanguages > -1 ? normalizeLanguages_(r[idxLanguages]) : []
    };
  }).filter(o => o !== null); // Убираем жесткий фильтр по колонке Status, отдаем всех в allOperators, а фильтрацию делаем в JS на фронтенде
}

function saveOperator(opData) {
  portal_guard_();
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("Operators");
  if (!sheet) {
    sheet = ss.insertSheet("Operators");
    sheet.appendRow(["ID", "Name", "Phone", "Whatsapp", "Telegram", "Email", "Country", "Address", "Emergency", "AccountNo", "Company", "InvoiceFrom", "RoleType"]);
  }

  let data = sheet.getDataRange().getValues();
  let opId = opData.id ? String(opData.id).trim() : "";
  let targetRow = -1;

  if (opId) {
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === opId) {
        targetRow = i + 1;
        break;
      }
    }
  }

  if (!opId || targetRow === -1) {
    opId = "OP-" + Math.floor(100000 + Math.random() * 900000);
  }

  // Функция для безопасной записи телефонов и текста со знаком "+" (предотвращает #ERROR! в Google Sheets)
  function safeText(val) {
    if (val === null || val === undefined) return "";
    let str = String(val).trim();
    // Если строка начинается с "+", добавляем апостроф, чтобы таблица не считала это формулой
    if (str.startsWith("+")) {
      return "'" + str;
    }
    return str;
  }

  // Собираем значения строго по порядку колонок в таблице (A, B, C, ... V)
  let rowValues = [
    opId,                               // A: ID
    opData.name || "",                  // B: ФИО
    "",                                 // C: Контакты (если используется)
    opData.email || "",                 // D: Email
    opData.emailWork || "",             // E: EmailWork
    safeText(opData.phone),             // F: Phone (+34...)
    safeText(opData.whatsapp),          // G: Whatsapp
    safeText(opData.telegram),          // H: Telegram
    safeText(opData.emergency),         // I: EmergencyContact (+34...)
    opData.address || "",               // J: Address
    opData.country || "",               // K: Country
    opData.accountNo || "",             // L: AccountNo
    opData.company || "",               // M: Company
    "", "", "", "", "", "", "",         // N-T: Пустые для промежуточных колонок (HireDate, Resume, Rate и т.д.)
    opData.invoiceFrom || "Individuals",// U: InvoiceFrom
    opData.roleType || "operator"       // V: roleType (Manager / Operator)
  ];

  // Прежние значения для журнала изменений (Change_Log)
  let oldRow = targetRow !== -1 ? data[targetRow - 1] : null;
  let oldLangIdx = findLanguagesCol_(data[0]);
  let oldLanguages = oldRow && oldLangIdx > -1 ? oldRow[oldLangIdx] : '';

  if (targetRow !== -1) {
    sheet.getRange(targetRow, 1, 1, rowValues.length).setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
  }

  // Языки: отдельный столбец Languages (после roleType). Пишем только его ячейку,
  // и только если форма прислала поле languages, чтобы другие вызовы его не стирали.
  if (opData.languages !== undefined) {
    let rowNum = targetRow !== -1 ? targetRow : sheet.getLastRow();
    let langCol = getOrCreateLanguagesCol_(sheet, rowValues.length);
    sheet.getRange(rowNum, langCol).setValue(normalizeLanguages_(opData.languages).join(', '));
  }

  changeLog_profile_(opId, oldRow, rowValues, oldLanguages, opData.languages);

  return { success: true, id: opId };
}

// ---------- Языки операторов (RU, ES, EN) ----------
// В ячейке хранится текст через запятую в постоянном порядке: "RU, ES, EN".

const OPERATOR_LANGUAGES = ['RU', 'ES', 'EN'];

function normalizeLanguages_(val) {
  let parts = Array.isArray(val) ? val : String(val === null || val === undefined ? '' : val).split(/[,;\/\s]+/);
  let found = {};
  parts.forEach(p => {
    let t = String(p || '').trim().toLowerCase();
    if (!t) return;
    if (t === 'ru' || t.indexOf('rus') === 0 || t.indexOf('рус') === 0) found.RU = true;
    else if (t === 'es' || t.indexOf('esp') === 0 || t.indexOf('spa') === 0 || t.indexOf('исп') === 0) found.ES = true;
    else if (t === 'en' || t.indexOf('eng') === 0 || t.indexOf('анг') === 0) found.EN = true;
  });
  return OPERATOR_LANGUAGES.filter(code => found[code]);
}

function findLanguagesCol_(lowerHeaders) {
  for (let i = 0; i < lowerHeaders.length; i++) {
    let h = String(lowerHeaders[i] || '').trim().toLowerCase();
    if (h === 'languages' || h === 'language' || h === 'языки') return i;
  }
  return -1;
}

// Номер столбца Languages (с 1). Если столбца нет, создаёт его в конце листа.
function getOrCreateLanguagesCol_(sheet, minCols) {
  let lastCol = sheet.getLastColumn();
  let headers = sheet.getRange(1, 1, 1, Math.max(lastCol, 1)).getValues()[0]
    .map(h => String(h).trim().toLowerCase());
  let idx = findLanguagesCol_(headers);
  if (idx > -1) return idx + 1;
  let newCol = Math.max(lastCol, minCols || 0) + 1;
  sheet.getRange(1, newCol).setValue('Languages');
  return newCol;
}
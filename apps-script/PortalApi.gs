function findOperatorByTelegram(tgId, tgUsername) {
  const operators = getOperators() || [];

  if (tgId) {
    for (let i = 0; i < operators.length; i++) {
      const op = operators[i];
      const cleanTg = String(op.telegram || '').replace(/^@/, '').trim().toLowerCase();
      if (cleanTg && cleanTg === String(tgId).trim().toLowerCase()) {
        return op;
      }
    }
  }

  if (tgUsername) {
    const cleanUser = String(tgUsername || '').replace(/^@/, '').trim().toLowerCase();
    for (let i = 0; i < operators.length; i++) {
      const op = operators[i];
      const cleanTg = String(op.telegram || '').replace(/^@/, '').trim().toLowerCase();
      if (cleanTg && cleanTg === cleanUser) {
        return op;
      }
    }
  }

  return null;
}

function findOperatorById_(operatorId) {
  const targetId = String(operatorId || '').trim();
  if (!targetId) return null;

  const operators = (typeof getOperators === 'function') ? (getOperators() || []) : [];
  for (let i = 0; i < operators.length; i++) {
    if (String(operators[i].id || '').trim() === targetId) {
      return operators[i];
    }
  }

  const ss = getSS();
  const sheet = ss.getSheetByName('Operators');
  if (!sheet) return null;
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[0] || '').trim() === targetId) {
      return {
        id: String(row[0] || '').trim(),
        name: String(row[1] || '').trim(),
        status: String(row[2] || '').trim(),
        country: String(row[3] || '').trim(),
        company: String(row[4] || '').trim(),
        invoiceFrom: String(row[5] || '').trim(),
        email: String(row[6] || '').trim(),
        telegram: String(row[7] || '').trim(),
        emailWork: String(row[8] || '').trim(),
        rate: row[9],
        rateType: row[10]
      };
    }
  }
  return null;
}

function resolveOperatorFromParams_(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const paramOpId = params.operatorId ? String(params.operatorId).trim() : '';
  if (paramOpId) {
    const byId = findOperatorById_(paramOpId);
    if (byId) return byId;
  }
  const tgId = params.tgId ? String(params.tgId).trim() : '';
  const tgUsername = params.tgUsername ? String(params.tgUsername).trim() : '';
  return findOperatorByTelegram(tgId, tgUsername);
}

function sanitizeOperatorProfile(op) {
  return {
    id: op.id || '',
    name: op.name || 'No name',
    roleType: op.roleType || op.role || '',
    email: op.email || '',
    emailWork: op.emailWork || '',
    phone: op.phone || '',
    whatsapp: op.whatsapp || '',
    telegram: op.telegram || '',
    country: op.country || '',
    company: op.company || '',
    invoiceFrom: op.invoiceFrom || 'Individuals',
    status: op.status || 'Active',
    rate: op.rate !== undefined ? op.rate : '',
    rateType: op.rateType || ''
  };
}

function getOperatorRequestsForMonth_(ss, operatorId, monthStr) {
  const sheet = ss.getSheetByName('TimeOff_Requests');
  if (!sheet) return [];

  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  const result = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const reqId = String(row[0] || '').trim();
    const opId = String(row[1] || '').trim();
    if (opId !== String(operatorId).trim()) continue;

    const rawDate = row[3];
    let dateStr = '';
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      dateStr = Utilities.formatDate(rawDate, Session.getScriptTimeZone(), 'yyyy-MM-dd');
    } else {
      dateStr = String(rawDate || '').trim().slice(0, 10);
    }

    if (!dateStr.startsWith(monthStr)) continue;

    result.push({
      requestId: reqId,
      date: dateStr,
      hours: Number(row[4] || 0),
      comment: String(row[5] || '').trim(),
      status: String(row[6] || '').trim(),
      decision: String(row[7] || '').trim()
    });
  }
  return result;
}

function buildOperatorCalendar(operator, targetMonth) {
  const ss = getSS();
  const sheet = ss.getSheetByName('Work_Logs');
  const opId = String(operator.id || '').trim();
  const logsByDate = {};

  if (sheet) {
    const data = sheet.getDataRange().getValues();
    if (data && data.length > 1) {
      data.shift();
      data.forEach(r => {
        const rOpId = String(r[1] || '').trim();
        const rMonth = normalizeMonth(r[2]);
        if (rOpId === opId && rMonth === targetMonth) {
          let rawDate = r[3];
          let dateStr = '';
          if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
            const y = rawDate.getFullYear();
            const mn = String(rawDate.getMonth() + 1).padStart(2, '0');
            const d = String(rawDate.getDate()).padStart(2, '0');
            dateStr = `${y}-${mn}-${d}`;
          } else {
            const s = String(rawDate || '').trim();
            dateStr = s.length >= 10 && s.includes('-') ? s.substring(0, 10) : s;
          }
          logsByDate[dateStr] = {
            hours: Number(r[4] || 0),
            note: String(r[5] || '')
          };
        }
      });
    }
  }

  const parts = targetMonth.split('-');
  const year = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const daysInMonth = new Date(year, m, 0).getDate();
  const workingDays = getWorkingDaysCountInMonth(targetMonth);
  const normHours = workingDays * 8;

  const days = [];
  let loggedHoursTotal = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dayStr = String(day).padStart(2, '0');
    const dateStr = `${targetMonth}-${dayStr}`;
    const dObj = new Date(year, m - 1, day);
    const isWeekend = (dObj.getDay() === 0 || dObj.getDay() === 6);

    let hours = isWeekend ? 0 : 8;
    let note = '';

    if (logsByDate[dateStr] !== undefined) {
      hours = Number(logsByDate[dateStr].hours || 0);
      note = logsByDate[dateStr].note || '';
    }

    loggedHoursTotal += hours;

    let rateType = 'Working contract';
    if (typeof getRateForDate === 'function' && operator.ratesHistory) {
      const rateInfo = getRateForDate(operator.ratesHistory, dateStr);
      if (rateInfo && rateInfo.type) rateType = rateInfo.type;
    }

    days.push({
      date: dateStr,
      day: day,
      isWeekend: isWeekend,
      hours: hours,
      note: note,
      isTraining: String(rateType).toLowerCase().includes('training') || String(rateType).toLowerCase().includes('тренинг')
    });
  }

  return {
    month: targetMonth,
    normHours: normHours,
    loggedHours: loggedHoursTotal,
    days: days,
    requests: getOperatorRequestsForMonth_(ss, opId, targetMonth)
  };
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
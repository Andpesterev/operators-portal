function getAppData(month) {
  portal_guard_();
  try {
    const targetMonth = normalizeMonth(month || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM"));
    let operators = getOperators() || [];
    let defaultWorkingDays = getWorkingDaysCountInMonth(targetMonth);
    let totalNormHours = defaultWorkingDays * 8;

    const ss = getSS();
    
    // 1. Получаем информацию о выпущенных инвойсах (замороженных периодах)
    let issuedMapInfo = getIssuedInvoicesMap(targetMonth);
    let lockedOperators = issuedMapInfo.lockedOperators || {};
    let lockedCompanies = issuedMapInfo.lockedCompanies || {};

    // 2. Получаем справочник компаний для сопоставления ValsRate
    let companiesList = getCompanies();
    let companiesMap = {};
    if (companiesList && Array.isArray(companiesList)) {
      companiesList.forEach(c => {
        if (c && c.name) {
          companiesMap[String(c.name).trim().toLowerCase()] = Number(c.valsRate || 0);
        }
      });
    }

    let sheet = ss.getSheetByName('Work_Logs');
    let logsMapByOp = {};

    if (sheet) {
      let data = sheet.getDataRange().getValues();
      if (data && data.length > 1) {
        data.shift();
        data.forEach(r => {
          let rOpId = String(r[1] || '').trim();
          let rMonth = normalizeMonth(r[2]);
          let hours = Number(r[4]);

          if (rMonth === targetMonth && !isNaN(hours)) {
            if (!logsMapByOp[rOpId]) logsMapByOp[rOpId] = {};
            let rawDate = r[3];
            let dateStr = '';
            if (rawDate instanceof Date) {
              let y = rawDate.getFullYear();
              let mn = String(rawDate.getMonth() + 1).padStart(2, '0');
              let d = String(rawDate.getDate()).padStart(2, '0');
              dateStr = `${y}-${mn}-${d}`;
            } else {
              let str = String(rawDate).trim();
              dateStr = str.length >= 10 && str.includes('-') ? str.substring(0, 10) : str;
            }
            logsMapByOp[rOpId][dateStr] = hours;
          }
        });
      }
    }

    let allFilesMap = {};
    let filesSheet = ss.getSheetByName('Operator_Files');
    if (filesSheet) {
      let fData = filesSheet.getDataRange().getValues();
      if (fData && fData.length > 1) {
        fData.shift();
        fData.forEach(r => {
          let fOpId = String(r[1] || '').trim();
          if (!allFilesMap[fOpId]) allFilesMap[fOpId] = [];
          allFilesMap[fOpId].push({
            fileId: String(r[0] || ''),
            fileName: String(r[2] || ''),
            fileType: String(r[3] || 'Other'),
            fileUrl: String(r[4] || ''),
            uploadDate: String(r[5] || '')
          });
        });
      }
    }

    let parts = targetMonth.split('-');
    let year = parseInt(parts[0]);
    let m = parseInt(parts[1]);
    let daysInMonth = new Date(year, m, 0).getDate();
    let monthEnd = targetMonth + "-" + String(daysInMonth).padStart(2, '0');

    operators.forEach(op => {
      let opId = String(op.id).trim();
      
      // Инвойс и заморозка периода
      let opLockInfo = lockedOperators[opId] || { isIssued: false, paymentDate: '', payoutId: '' };
      op.isIssued = opLockInfo.isIssued;
      op.paymentDate = opLockInfo.paymentDate;
      op.payoutId = opLockInfo.payoutId;

      // Менеджерская комиссия (ValsRate) на основе компании (Invoice To)
      let compKey = String(op.company || '').trim().toLowerCase();
      let valsRate = companiesMap[compKey] !== undefined ? companiesMap[compKey] : 0;
      op.valsRate = valsRate;

      let opLogs = logsMapByOp[opId] || {};
      let loggedHoursTotal = 0;
      let estPayout = 0;
      let companyHours = 0; // часы, которые оплачивает компания
      let breakdownMap = {};

      for (let day = 1; day <= daysInMonth; day++) {
        let dayFormatted = String(day).padStart(2, '0');
        let dateStr = `${targetMonth}-${dayFormatted}`;
        let dObj = new Date(year, m - 1, day);
        let isWeekend = (dObj.getDay() === 0 || dObj.getDay() === 6);

        let hoursForDay = isWeekend ? 0 : 8;
        if (opLogs[dateStr] !== undefined) {
          hoursForDay = Number(opLogs[dateStr]);
        }
        loggedHoursTotal += hoursForDay;

        let rateInfo = getRateForDate(op.ratesHistory, dateStr);
        let dayRate = defaultWorkingDays > 0 ? (rateInfo.amount / defaultWorkingDays / 8) : 0;
        let daySum = hoursForDay * dayRate;
        estPayout += daySum;
        // Дни до оформления и после увольнения компании не выставляются; тренинг входит.
        let dayKind = rateInfo.kind || getRateKind_(rateInfo.type);
        if (op.ratesHistory && op.ratesHistory.length && dayKind !== 'terminated' && dayKind !== 'none') {
          companyHours += hoursForDay;
        }

        let groupKey = `${rateInfo.type}_${rateInfo.amount}`;
        if (!breakdownMap[groupKey]) {
          breakdownMap[groupKey] = {
            rateType: rateInfo.type,
            rateKind: rateInfo.kind || getRateKind_(rateInfo.type),
            rateAmount: rateInfo.amount,
            hours: 0,
            payout: 0
          };
        }
        breakdownMap[groupKey].hours += hoursForDay;
        breakdownMap[groupKey].payout += daySum;
      }

      op.normHours = totalNormHours;
      op.loggedHours = loggedHoursTotal;
      op.estimatedPayout = Math.round(estPayout * 100) / 100;
      op.files = allFilesMap[opId] || [];

      op.rateBreakdown = Object.values(breakdownMap).map(b => ({
        rateType: b.rateType,
        rateKind: b.rateKind,
        rateAmount: b.rateAmount,
        hours: b.hours,
        payout: Math.round(b.payout * 100) / 100
      }));

      // Счёт компании: ставка компании пропорционально отработанным часам, как заработок оператора
      op.companyHours = companyHours;
      op.companyAmount = totalNormHours > 0 ? Math.round(valsRate * companyHours / totalNormHours * 100) / 100 : 0;

      // Комиссия менеджера: счёт компании минус заработок оператора
      let managerCommission = Math.max(0, op.companyAmount - op.estimatedPayout);
      op.managerCommission = Math.round(managerCommission * 100) / 100;
    });

    function toIsoDateStr(val) {
      if (!val) return '';
      if (val instanceof Date && !isNaN(val.getTime())) {
        let y = val.getFullYear();
        let mn = String(val.getMonth() + 1).padStart(2, '0');
        let d = String(val.getDate()).padStart(2, '0');
        return `${y}-${mn}-${d}`;
      }
      let s = String(val).trim();
      let match = s.match(/^(\d{4}-\d{2}-\d{2})/);
      return match ? match[1] : s.substring(0, 10);
    }

    // Отфильтрованный список только для формы Учет:
    // если на конец выбранного месяца последняя ставка Terminated, оставляем оператора
    // только в месяце начала Terminated; со следующих месяцев он скрывается.
    let activeOperatorsForLog = operators.filter(op => {
      if (!op.ratesHistory || op.ratesHistory.length === 0) return false;

      let normalizedRates = op.ratesHistory
        .map(r => ({
          rateType: String(r.rateType || '').trim(),
          rateKind: r.rateKind || getRateKind_(r.rateType),
          rateAmount: Number(r.rateAmount || 0),
          startDate: toIsoDateStr(r.startDate)
        }))
        .filter(r => r.startDate !== '')
        .sort((a, b) => a.startDate.localeCompare(b.startDate));

      if (normalizedRates.length === 0) return false;

      let rateAtMonthEnd = null;
      for (let r of normalizedRates) {
        if (r.startDate <= monthEnd) {
          rateAtMonthEnd = r;
        } else {
          break;
        }
      }

      if (!rateAtMonthEnd) return false;

      let typeLower = rateAtMonthEnd.rateType.toLowerCase();
      if (typeLower === 'не оформлен') return false;

      if (rateAtMonthEnd.rateKind === 'terminated') {
        let termMonth = normalizeMonth(rateAtMonthEnd.startDate);
        return termMonth === targetMonth;
      }

      return normalizedRates.some(r => {
        let t = r.rateType.toLowerCase();
        return r.startDate <= monthEnd && t !== 'не оформлен' && r.rateKind !== 'terminated';
      });
    });

    return { 
      operators: activeOperatorsForLog, // Для вкладки "Учет" — только действующие
      allOperators: operators,          // Для вкладки "Команда" — все операторы вообще
      defaultWorkingDays: defaultWorkingDays, 
      totalNormHours: totalNormHours,
      lockedCompanies: lockedCompanies 
    };
  } catch (err) {
    Logger.log("Error in getAppData: " + err.message);
    return { operators: [], allOperators: [], defaultWorkingDays: 22, totalNormHours: 176 };
  }
}

function getOperatorMonthLogs(operatorId, month) {
  portal_guard_();
  try {
    const targetMonth = normalizeMonth(month);
    const ss = getSS();
    let sheet = ss.getSheetByName('Work_Logs');
    let logs = {};
    if (!sheet) return logs;
    
    let data = sheet.getDataRange().getValues();
    if (data && data.length > 1) {
      data.shift();
      data.forEach(r => {
        let rOpId = String(r[1] || '').trim();
        let rMonth = normalizeMonth(r[2]);
        if (rOpId === String(operatorId).trim() && rMonth === targetMonth) {
          let rawDate = r[3];
          let dateStr = '';
          if (rawDate instanceof Date) {
            let y = rawDate.getFullYear();
            let mn = String(rawDate.getMonth() + 1).padStart(2, '0');
            let d = String(rawDate.getDate()).padStart(2, '0');
            dateStr = `${y}-${mn}-${d}`;
          } else {
            let str = String(rawDate).trim();
            dateStr = str.length >= 10 && str.includes('-') ? str.substring(0, 10) : str;
          }
          logs[dateStr] = {
            hours: Number(r[4] || 0),
            note: String(r[5] || '')
          };
        }
      });
    }
    return logs;
  } catch(e) {
    return {};
  }
}

function saveMonthLogs(operatorId, month, logsMap) {
  portal_guard_();
  try {
    const targetMonth = normalizeMonth(month);
    const ss = getSS();
    let sheet = ss.getSheetByName('Work_Logs');
    if (!sheet) {
      sheet = ss.insertSheet('Work_Logs');
      sheet.appendRow(['LogID', 'OperatorID', 'Month', 'Date', 'Hours', 'Note']);
    }
    
    let data = sheet.getDataRange().getValues();
    let rowsToDelete = [];
    let hoursBefore = changeLog_safe_(() => changeLog_hoursByDate_(data, operatorId));
    
    if (data && data.length > 1) {
      for (let i = data.length - 1; i >= 1; i--) {
        let rOpId = String(data[i][1]).trim();
        let rMonth = normalizeMonth(data[i][2]);
        if (rOpId === String(operatorId).trim() && rMonth === targetMonth) {
          rowsToDelete.push(i + 1);
        }
      }
    }
    
    rowsToDelete.forEach(rowNum => sheet.deleteRow(rowNum));
    
    let newRows = [];
    for (let dateStr in logsMap) {
      let entry = logsMap[dateStr];
      let logId = 'L-' + new Date().getTime().toString().slice(-5) + '-' + Math.floor(Math.random()*1000);
      newRows.push([logId, String(operatorId).trim(), targetMonth, dateStr, Number(entry.hours || 0), String(entry.note || '')]);
    }
    
    if (newRows.length > 0) {
      sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
    }

    // Журнал изменений: только дни этого месяца, где часы стали другими
    if (hoursBefore) {
      let hoursAfter = {}, notes = {}, dates = {};
      newRows.forEach(r => { hoursAfter[r[3]] = r[4]; notes[r[3]] = r[5]; dates[r[3]] = true; });
      Object.keys(hoursBefore).forEach(d => { if (d.indexOf(targetMonth) === 0) dates[d] = true; });
      changeLog_hours_(operatorId, hoursBefore, hoursAfter, Object.keys(dates), notes);
    }
    return true;
  } catch(e) {
    throw new Error(e.message);
  }
}

function getOperatorFiles(operatorId) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Files');
    if (!sheet) return [];
    let data = sheet.getDataRange().getValues();
    if (!data || data.length <= 1) return [];
    data.shift();
    
    let files = [];
    let targetOpId = String(operatorId).trim();
    data.forEach(r => {
      if (String(r[1]).trim() === targetOpId) {
        files.push({
          fileId: String(r[0] || ''),
          fileName: String(r[2] || ''),
          fileType: String(r[3] || 'Other'),
          fileUrl: String(r[4] || ''),
          uploadDate: String(r[5] || '')
        });
      }
    });
    return files;
  } catch(e) {
    return [];
  }
}

function uploadOperatorDocument(payload) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Files');
    if (!sheet) {
      sheet = ss.insertSheet('Operator_Files');
      sheet.appendRow(['FileID', 'OperatorID', 'FileName', 'FileType', 'FileUrl', 'UploadDate']);
    }
    
    let operatorId = String(payload.operatorId).trim();
    let fileType = String(payload.fileType || 'Other');
    let fileName = String(payload.fileName || 'Document');
    let mimeType = String(payload.mimeType || 'application/octet-stream');
    let base64Data = payload.base64Data;
    let forceOverwrite = payload.forceOverwrite || false;
    
    let data = sheet.getDataRange().getValues();
    if (!forceOverwrite && data && data.length > 1) {
      for (let i = 1; i < data.length; i++) {
        if (String(data[i][1]).trim() === operatorId && String(data[i][2]).trim() === fileName) {
          return { success: false, duplicate: true };
        }
      }
    }
    
    let folder;
    let folders = DriveApp.getFoldersByName('Operator_Files_Storage');
    if (folders.hasNext()) {
      folder = folders.next();
    } else {
      folder = DriveApp.createFolder('Operator_Files_Storage');
    }
    
    let blob = Utilities.newBlob(Utilities.base64Decode(base64Data), mimeType, fileName);
    let file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    
    let fileUrl = file.getUrl();
    let fileId = 'F-' + new Date().getTime().toString().slice(-6);
    let uploadDate = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
    
    if (forceOverwrite && data && data.length > 1) {
      for (let i = data.length - 1; i >= 1; i--) {
        if (String(data[i][1]).trim() === operatorId && String(data[i][2]).trim() === fileName) {
          sheet.deleteRow(i + 1);
        }
      }
    }
    
    sheet.appendRow([fileId, operatorId, fileName, fileType, fileUrl, uploadDate]);
    return { success: true };
  } catch(e) {
    return { success: false, error: e.message };
  }
}

function deleteDocument(fileId) {
  portal_guard_();
  try {
    const ss = getSS();
    let sheet = ss.getSheetByName('Operator_Files');
    if (!sheet) return false;
    
    let targetId = String(fileId || '').trim();
    let data = sheet.getDataRange().getValues();
    
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === targetId) {
        sheet.deleteRow(i + 1);
        return true;
      }
    }
    return false;
  } catch(e) {
    Logger.log("Error deleting document: " + e.message);
    return false;
  }
}

function calculateMonthlyPayouts(month, workingDays) { return true; }
function getPayouts() { return []; }
/**
 * Удаление инвойса и связанных позиций из таблицы PayoutItems
 */
function deletePayoutInvoice(payoutId) {
  portal_guard_();
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  
  // 1. Удаляем шапку инвойса из листа Payouts
  let payoutsSheet = ss.getSheetByName("Payouts");
  if (payoutsSheet) {
    let data = payoutsSheet.getDataRange().getValues();
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][0]).trim() === String(payoutId).trim()) {
        payoutsSheet.deleteRow(i + 1);
        break;
      }
    }
  }
  
  // 2. Удаляем все связанные позиции из вашего листа PayoutItems (ищет PayoutID во 2-й колонке, индекс 1)
  let itemsSheet = ss.getSheetByName("PayoutItems");
  if (itemsSheet) {
    let data = itemsSheet.getDataRange().getValues();
    // Удаляем снизу вверх, чтобы не смещались индексы при удалении нескольких строк
    for (let i = data.length - 1; i >= 1; i--) {
      if (String(data[i][1]).trim() === String(payoutId).trim()) {
        itemsSheet.deleteRow(i + 1);
      }
    }
  }
  
  return { success: true };
}
/**
 * Выпуск инвойса для оператора
 */
/**
 * Выпуск инвойса для оператора или менеджера
 */
/**
 * Выпуск инвойса для оператора или менеджера
 */
/**
 * Выпуск инвойса для оператора или менеджера
 */
function issueInvoice(payload) {
  portal_guard_();
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  
  let payoutsSheet = ss.getSheetByName("Payouts");
  if (!payoutsSheet) {
    payoutsSheet = ss.insertSheet("Payouts");
    payoutsSheet.appendRow(["PayoutID", "PayeeName", "Month", "PaymentDate", "TotalAmount", "Timestamp", "FileID", "FileUrl"]);
  } else {
    let headers = payoutsSheet.getRange(1, 1, 1, payoutsSheet.getLastColumn()).getValues()[0];
    if (!headers.includes("FileID")) {
      payoutsSheet.getRange(1, 6).setValue("FileID");
      payoutsSheet.getRange(1, 7).setValue("FileUrl");
    }
  }
  
  let itemsSheet = ss.getSheetByName("PayoutItems");
  if (!itemsSheet) {
    itemsSheet = ss.insertSheet("PayoutItems");
    itemsSheet.appendRow(["ItemID", "PayoutID", "ItemType", "OperatorID", "OperatorName", "Month", "Amount", "Details", "Timestamp"]);
  }
  
  let datePart = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd");
  let randomPart = Math.floor(100000 + Math.random() * 900000);
  let payoutId = "INV-" + datePart + "-" + randomPart;
  
  let timestamp = new Date();
  let invoiceDateStr = Utilities.formatDate(timestamp, Session.getScriptTimeZone(), "yyyy-MM-dd");
  let totalAmount = 0;
  
  let payeeAddress = payload.address || "";
  let payeeBank = payload.accountNo || "";
  let payeeCountry = payload.country || "";
  let payeeName = payload.payeeName || "";
  let realOperatorName = payload.operatorName || payeeName;
  let companyName = payload.companyName || payeeName;
  let companyDetails = "";

  // Определяем тип инвойса (менеджер или оператор)
  let isManager = (payload.type === 'manager') || (payload.roleType === 'manager');
  let defaultItemType = isManager ? "Manager Commission" : "Operator Payout";

  let itemsToInsert = (payload.items && Array.isArray(payload.items)) ? payload.items : [];

  // Если это менеджер и список items пустой, подтягиваем операторов и берем ПОЛНЫЙ Vals Rate компании за каждого
  if (isManager && itemsToInsert.length === 0 && payeeName && payload.month) {
    try {
      let appData = getAppData(payload.month);
      let comps = getCompanies() || [];
      
      let compRatesMap = {};
      comps.forEach(c => {
        if (c && c.name) {
          compRatesMap[String(c.name).trim().toLowerCase()] = Number(c.valsRate || 0);
        }
      });

      let targetCompName = String(payeeName).trim().toLowerCase();
      let compValsRate = compRatesMap[targetCompName] || 0;

      let sourceOps = (appData && appData.allOperators) ? appData.allOperators : (appData.operators || []);
      sourceOps.forEach(op => {
        let opComp = String(op.company || '').trim().toLowerCase();
        if (opComp === targetCompName) {
          itemsToInsert.push({
            operatorId: op.id || "",
            operatorName: op.name || "Operator",
            amount: compValsRate, // Полный Vals Rate компании за оператора
            itemType: "Manager Commission"
          });
        }
      });
    } catch (e) {
      Logger.log("Error auto-fetching manager items: " + e.message);
    }
  }

  // Подтягиваем детали компании из справочника
  try {
    let comps = getCompanies() || [];
    let targetCompLower = String(companyName).trim().toLowerCase();
    comps.forEach(c => {
      let cName = c && (c.name || c.CompanyName || "");
      if (cName && String(cName).trim().toLowerCase() === targetCompLower) {
        companyDetails = c.details || c.CompanyDetails || c.description || "";
      }
    });
  } catch (e) {
    Logger.log("Could not fetch company details: " + e.message);
  }

  // Если это обычный оператор, подтягиваем его персональные данные из таба Operators
  if (!isManager && itemsToInsert.length > 0) {
    try {
      let opId = itemsToInsert[0].operatorId || payload.id;
      if (opId) {
        let opsSheet = ss.getSheetByName("Operators");
        if (opsSheet) {
          let opData = opsSheet.getDataRange().getValues();
          for (let i = 1; i < opData.length; i++) {
            if (String(opData[i][0]).trim() === String(opId).trim()) {
              realOperatorName = opData[i][1] || realOperatorName; 
              payeeAddress = opData[i][9] || payeeAddress;       
              payeeCountry = opData[i][10] || payeeCountry;       
              payeeBank = opData[i][11] || payeeBank;             
              break;
            }
          }
        }
      }
    } catch (e) {
      Logger.log("Could not fetch extra operator details: " + e.message);
    }
  }

  if (itemsToInsert.length === 0) {
    return { success: false, error: "Нет позиций для инвойса " + payeeName };
  }
  
  let detailsLines = [];
  itemsToInsert.forEach(item => {
    let amt = Number(item.amount || 0);
    totalAmount += amt;
    let itemId = "ITM-" + Math.floor(100000 + Math.random() * 900000);
    let itemType = item.itemType || defaultItemType;
    let opNameForItem = item.operatorName || "Operator";
    
    let detailLine = "";
    if (isManager) {
      // Формат для менеджера: "Имя оператора - Сумма $"
      detailLine = `${opNameForItem} - ${amt} $`;
    } else {
      let rawDetails = item.details || realOperatorName || "services";
      let cleanDetails = String(rawDetails)
        .replace(/^fee for\s*/i, '')
        .replace(/^consultancy fee for\s*/i, '');
      detailLine = "Consultancy fee for " + cleanDetails;
    }

    detailsLines.push(detailLine);
    
    itemsSheet.appendRow([
      itemId, 
      payoutId, 
      itemType, 
      item.operatorId || payload.id || "", 
      opNameForItem, 
      payload.month || "", 
      amt, 
      detailLine, 
      timestamp
    ]);
  });

  let formattedDetails = detailsLines.join("\n");

  let fileId = "";
  let fileUrl = "";
  try {
const props = PropertiesService.getScriptProperties();
    const operatorTemplateId = (props.getProperty('OPERATOR_INVOICE_TEMPLATE_ID') || '').trim();
    const managerTemplateId = (props.getProperty('MANAGER_INVOICE_TEMPLATE_ID') || '').trim();
    const templateId = isManager ? managerTemplateId : operatorTemplateId;

    if (templateId) {
      let templateFile = DriveApp.getFileById(templateId);
      let copyName = `Инвойс_${payoutId}_${payload.month || ''}`;
      let copiedFile = templateFile.makeCopy(copyName);
      fileId = copiedFile.getId();
      fileUrl = copiedFile.getUrl();

      let doc = DocumentApp.openById(fileId);
      let body = doc.getBody();

      body.replaceText('{{invoiceNumber}}', payoutId);
      body.replaceText('{{invoiceDate}}', invoiceDateStr);
      body.replaceText('{{month}}', payload.month || '');
      body.replaceText('{{address}}', payeeAddress);
      body.replaceText('{{Country}}', payeeCountry);
      body.replaceText('{{bankDetails}}', payeeBank);
      body.replaceText('{{details}}', formattedDetails);
      body.replaceText('{{CompanyName}}', companyName);
      body.replaceText('{{CompanyDetails}}', companyDetails);
      body.replaceText('{{operatorName}}', realOperatorName);

      if (isManager) {
        body.replaceText('{{managerName}}', companyName);
        body.replaceText('{{totalCommission}}', totalAmount || '0');
      }
      
      body.replaceText('{{amount}}', totalAmount || '0');
      
      if (!isManager) {
        let totalHours = itemsToInsert.reduce((sum, item) => sum + (Number(item.hours) || 0), 0);
        body.replaceText('{{hours}}', totalHours);
      }
      
      doc.saveAndClose();
    }
  } catch (err) {
    Logger.log("Ошибка генерации файла инвойса: " + err.message);
  }

  payoutsSheet.appendRow([
    payoutId,
    payeeName,
    payload.month || "",
    "",
    totalAmount,
    timestamp,
    fileId,
    fileUrl
  ]);
  
  return { success: true, payoutId: payoutId };
}
/**
 * Обновление даты оплаты инвойса
 */
function updatePaymentDate(payoutId, newDate) {
  portal_guard_();
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName("Payouts") || ss.getSheetByName("Invoices") || ss.getSheetByName("Выплаты");
    if (!sheet) return { success: false, error: "Лист выплат не найден" };

    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      // Ищем payoutId в первой колонке (индекс 0)
      if (String(data[i][0]).trim() === String(payoutId).trim()) {
        // PaymentDate находится строго в 4-й колонке (колонка D, индекс 4)
        sheet.getRange(i + 1, 4).setValue(newDate);
        return { success: true };
      }
    }
    return { success: false, error: "Инвойс " + payoutId + " не найден для обновления даты" };
  } catch (err) {
    return { success: false, error: err.message };
  }
}
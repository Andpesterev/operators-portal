function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || '').trim();
  const tgId = String(params.tgId || '').trim();
  const tgUsername = String(params.tgUsername || '').replace(/^@/, '').trim().toLowerCase();
  const paramOpId = (e && e.parameter && e.parameter.operatorId)
    ? String(e.parameter.operatorId).trim()
    : '';
  const ticketId = String(params.ticketId || params.id || '').trim();

  if (action === 'getTicket' && ticketId) {
    try {
      const item = (typeof getTicketById === 'function') ? getTicketById(ticketId) : null;
      return jsonResponse({ item: item || null });
    } catch (err) {
      return jsonResponse({ item: null, error: err.message });
    }
  }

  let operator = null;
  if (paramOpId && typeof findOperatorById_ === 'function') {
    operator = findOperatorById_(paramOpId);
  }
  if (!operator) {
    operator = findOperatorByTelegram(tgId, tgUsername);
  }

  if (operator) {
    try {
      const month = normalizeMonth(
        params.month || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM')
      );

      const calendar = buildOperatorCalendar(operator, month);
      const earnings = calculateOperatorMonthEarnings_(operator, month, calendar);
      const opId = String(operator.id || '').trim();
      const feed = (typeof getTicketsAndNewsForOperator === 'function')
        ? getTicketsAndNewsForOperator(opId)
        : { tickets: [], news: [] };

      return jsonResponse({
        authorized: true,
        operator: sanitizeOperatorProfile(operator),
        calendar: calendar,
        earnings: earnings,
        tickets: feed.tickets || [],
        news: feed.news || []
      });
    } catch (err) {
      return jsonResponse({
        authorized: false,
        error: err.message
      });
    }
  }

  if (tgId || tgUsername) {
    return jsonResponse({
      authorized: false,
      tgId: tgId,
      error: 'User not found in operators list'
    });
  }

  const expectedPass = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '';
  const providedPass = String(params.pass || params.key || '').trim();

  if (expectedPass && providedPass !== expectedPass) {
    return HtmlService.createHtmlOutput(`
      <!DOCTYPE html>
      <html lang="ru">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Вход для менеджера</title>
        <style>
          body { font-family: Arial, sans-serif; background: #f4f6f8; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; }
          .box { background: #fff; padding: 24px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.08); width: 340px; }
          input { width: 100%; padding: 10px; margin: 10px 0; border: 1px solid #ccc; border-radius: 6px; box-sizing: border-box; }
          button { width: 100%; padding: 10px; background: #4A52F6; color: #fff; border: none; border-radius: 6px; font-weight: bold; cursor: pointer; }
          .err { color: #c62828; font-size: 12px; margin-top: 8px; }
          .link-box { margin-top: 12px; padding: 10px; background: #f0f4ff; border-radius: 6px; font-size: 12px; word-break: break-all; display: none; }
          .link-box a { color: #4A52F6; font-weight: bold; }
        </style>
      </head>
      <body>
        <div class="box">
          <h3 style="margin-top:0;">Доступ менеджера</h3>
          <form id="loginForm" onsubmit="return handleLogin(event)">
            <input type="password" id="p" placeholder="Введите пароль" required />
            <button type="submit">Войти</button>
          </form>
          <div class="err" id="err">${providedPass ? 'Неверный пароль' : ''}</div>
          <div class="link-box" id="linkBox"></div>
        </div>
        <script>
          function handleLogin(e) {
            e.preventDefault();
            const val = document.getElementById('p').value.trim();
            if (!val) return false;

            const currentHref = window.location.href || '';
            const isUserCodePanel = currentHref.includes('googleusercontent.com') || currentHref.includes('userCodeAppPanel');

            if (!isUserCodePanel && currentHref.includes('script.google.com')) {
              const u = new URL(currentHref);
              u.searchParams.set('pass', val);
              window.location.href = u.toString();
              return false;
            }

            const box = document.getElementById('linkBox');
            box.style.display = 'block';
            box.innerHTML = 'Из-за ограничений фрейма Apps Script откройте вашу ссылку с паролем:<br><br><code>?pass=' + encodeURIComponent(val) + '</code>';
            return false;
          }
        </script>
      </body>
      </html>
    `).setTitle('Доступ менеджера').setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  const template = HtmlService.createTemplateFromFile('Index');
  template.initialTicketId = ticketId;
  try {
    template.operators = getOperators();
    template.companies = getCompanies();
    template.currentMonth = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM");
  } catch (err) {
    template.operators = [];
    template.companies = [];
    template.currentMonth = new Date().toISOString().slice(0, 7);
  }
  return template.evaluate()
    .setTitle('Учет Операторов и Выплат')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Рассчитывает текущий заработок оператора за выбранный месяц (YYYY-MM)
 * по той же логике ставок и рабочих дней, что и getAppData().
 */
function calculateOperatorMonthEarnings_(operator, targetMonth, calendarObj) {
  const opId = String((operator && operator.id) || '').trim();
  const normMonth = normalizeMonth(targetMonth);
  const workingDays = getWorkingDaysCountInMonth(normMonth);
  const normHours = workingDays * 8;

  let ratesHistory = Array.isArray(operator && operator.ratesHistory) ? operator.ratesHistory : [];
  if (!ratesHistory.length && opId && typeof getOperatorRates === 'function') {
    ratesHistory = getOperatorRates(opId) || [];
  }

  let cal = calendarObj;
  if (!cal || cal.month !== normMonth || !Array.isArray(cal.days)) {
    cal = buildOperatorCalendar(operator, normMonth);
  }

  let estPayout = 0;
  let loggedHoursTotal = 0;
  const breakdownMap = {};

  (cal.days || []).forEach(d => {
    const hoursForDay = Number(d.hours || 0);
    const dateStr = String(d.date || '');
    loggedHoursTotal += hoursForDay;

    let rateInfo = { amount: 0, type: getDefaultWorkingRateType_(), kind: 'working' };
    if (typeof getRateForDate === 'function') {
      rateInfo = getRateForDate(ratesHistory, dateStr);
    }

    const rateAmount = Number((rateInfo && rateInfo.amount) || 0);
    const rateType = String((rateInfo && rateInfo.type) || getDefaultWorkingRateType_()).trim();
    const rateKind = (rateInfo && rateInfo.kind) || getRateKind_(rateType);
    const dayRate = workingDays > 0 ? (rateAmount / workingDays / 8) : 0;
    const daySum = hoursForDay * dayRate;
    estPayout += daySum;

    const groupKey = `${rateType}_${rateAmount}`;
    if (!breakdownMap[groupKey]) {
      breakdownMap[groupKey] = {
        rateType: rateType,
        rateKind: rateKind,
        rateAmount: rateAmount,
        hours: 0,
        payout: 0
      };
    }
    breakdownMap[groupKey].hours += hoursForDay;
    breakdownMap[groupKey].payout += daySum;
  });

  let lockInfo = { isIssued: false, paymentDate: '', payoutId: '' };
  if (typeof getIssuedInvoicesMap === 'function') {
    const issuedMap = getIssuedInvoicesMap(normMonth);
    if (issuedMap && issuedMap.lockedOperators && issuedMap.lockedOperators[opId]) {
      lockInfo = issuedMap.lockedOperators[opId];
    }
  }

  return {
    month: normMonth,
    loggedHours: loggedHoursTotal,
    normHours: normHours,
    estimatedPayout: Math.round(estPayout * 100) / 100,
    rateBreakdown: Object.values(breakdownMap).map(b => ({
      rateType: b.rateType,
      rateKind: b.rateKind,
      rateAmount: b.rateAmount,
      hours: b.hours,
      payout: Math.round(b.payout * 100) / 100
    })),
    isIssued: Boolean(lockInfo.isIssued),
    paymentDate: lockInfo.paymentDate || '',
    payoutId: lockInfo.payoutId || ''
  };
}

/**
 * Глобальный метод для получения карты инвойсов
 */
function getIssuedInvoicesMap(month) {
  const lockedOperators = {};
  const lockedCompanies = {};
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const payoutsSheet = ss.getSheetByName("Payouts") || ss.getSheetByName("Invoices") || ss.getSheetByName("Выплаты");
    const itemsSheet = ss.getSheetByName("PayoutItems") || ss.getSheetByName("Items");

    if (!payoutsSheet) return { lockedOperators: lockedOperators, lockedCompanies: lockedCompanies };

    const payoutInfo = {};
    const payoutsData = payoutsSheet.getDataRange().getValues();
    for (let i = 1; i < payoutsData.length; i++) {
      let row = payoutsData[i];
      let payoutId = String(row[0] || '').trim();
      let payeeName = String(row[1] || '').trim();
      let rawMonth = row[2];
      let paymentDate = row[3] || '';
      let fileUrl = row[7] || row[6] || '';

      let payoutMonth = '';
      if (rawMonth instanceof Date) {
        payoutMonth = Utilities.formatDate(rawMonth, Session.getScriptTimeZone(), "yyyy-MM");
      } else {
        payoutMonth = String(rawMonth || '').trim().slice(0, 7);
      }

      if (payoutId) {
        payoutInfo[payoutId] = {
          payoutId: payoutId,
          payeeName: payeeName,
          month: payoutMonth,
          paymentDate: paymentDate ? Utilities.formatDate(new Date(paymentDate), Session.getScriptTimeZone(), "yyyy-MM-dd") : '',
          fileUrl: fileUrl
        };
      }
    }

    if (itemsSheet) {
      const itemsData = itemsSheet.getDataRange().getValues();
      for (let i = 1; i < itemsData.length; i++) {
        let payoutId = String(itemsData[i][1] || '').trim();
        let itemType = String(itemsData[i][2] || '').trim();
        let operatorId = String(itemsData[i][3] || '').trim();

        let rawMonth = itemsData[i][5];
        let itemMonth = '';

        if (rawMonth instanceof Date) {
          itemMonth = Utilities.formatDate(rawMonth, Session.getScriptTimeZone(), "yyyy-MM");
        } else {
          itemMonth = String(rawMonth || '').trim().slice(0, 7);
        }

        if (payoutInfo[payoutId] && (!month || itemMonth === month)) {
          let pInfo = payoutInfo[payoutId];
          if (itemType === "Manager Commission") {
            let compKey = pInfo.payeeName.toLowerCase();
            lockedCompanies[compKey] = {
              isIssued: true,
              payoutId: payoutId,
              paymentDate: pInfo.paymentDate,
              fileUrl: pInfo.fileUrl
            };
          } else {
            if (operatorId) {
              lockedOperators[operatorId] = {
                isIssued: true,
                payoutId: payoutId,
                paymentDate: pInfo.paymentDate
              };
            }
          }
        }
      }
    }
  } catch (err) {
    console.error("Error in getIssuedInvoicesMap:", err.message);
  }

  return { lockedOperators: lockedOperators, lockedCompanies: lockedCompanies };
}

/**
 * Создает, обновляет или возвращает существующий URL инвойса для оператора или менеджера.
 * Если дата выплаты (paymentDate) пустая — документ обновляется актуальными данными.
 * Если дата выплаты зафиксирована — возвращается ссылка на уже существующий файл.
 */
function getOrCreateInvoiceUrl(payload) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName('Payouts');
    if (!sheet) throw new Error("Лист Payouts не найден");

    const props = PropertiesService.getScriptProperties();
    const operatorTemplateId = (props.getProperty('OPERATOR_INVOICE_TEMPLATE_ID') || '').trim();
    const managerTemplateId = (props.getProperty('MANAGER_INVOICE_TEMPLATE_ID') || '').trim();
    const templateId = payload.type === 'manager' ? managerTemplateId : operatorTemplateId;

    if (!templateId) {
      throw new Error('Template ID is not set in Script Properties');
    }
    const payoutId = payload.payoutId;

    let targetRow = -1;
    let existingFileId = '';
    let existingFileUrl = '';
    let invoiceDateStr = '';
    let totalAmount = 0;
    let payeeName = '';

    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === String(payoutId).trim()) {
        targetRow = i + 1;
        payeeName = data[i][1] || '';
        totalAmount = Number(data[i][4]) || 0;
        invoiceDateStr = Utilities.formatDate(new Date(data[i][5]), Session.getScriptTimeZone(), "yyyy-MM-dd");
        existingFileId = data[i][6] || '';
        existingFileUrl = data[i][7] || '';
        break;
      }
    }

    if (payload.paymentDate && payload.paymentDate.trim() !== '' && existingFileUrl) {
      return { success: true, url: existingFileUrl };
    }

    let companyDetails = "";
    try {
      let comps = getCompanies() || [];
      let targetCompLower = String(payeeName).trim().toLowerCase();
      comps.forEach(c => {
        let cName = c && (c.name || c.CompanyName || "");
        if (cName && String(cName).trim().toLowerCase() === targetCompLower) {
          companyDetails = c.details || c.CompanyDetails || c.description || "";
        }
      });
    } catch (e) {
      Logger.log("Could not fetch company details: " + e.message);
    }

    let detailsLines = [];
    let itemsSheet = ss.getSheetByName("PayoutItems");
    if (itemsSheet) {
      let itemsData = itemsSheet.getDataRange().getValues();
      for (let j = 1; j < itemsData.length; j++) {
        if (String(itemsData[j][1]).trim() === String(payoutId).trim()) {
          let det = itemsData[j][7] || itemsData[j][4] || "";
          detailsLines.push(det);
        }
      }
    }
    let formattedDetails = detailsLines.join("\n");

    let targetFile;
    if (existingFileId) {
      try {
        targetFile = DriveApp.getFileById(existingFileId);
      } catch (e) {
        targetFile = null;
      }
    }

    if (!targetFile) {
      const templateFile = DriveApp.getFileById(templateId);
      const copyName = `Инвойс_${payoutId}_${payload.month || ''}`;
      targetFile = templateFile.makeCopy(copyName);
      existingFileId = targetFile.getId();
      existingFileUrl = targetFile.getUrl();

      if (targetRow !== -1) {
        sheet.getRange(targetRow, 7).setValue(existingFileId);
        sheet.getRange(targetRow, 8).setValue(existingFileUrl);
      }
    }

    const doc = DocumentApp.openById(existingFileId);
    const body = doc.getBody();

    body.replaceText('{{invoiceNumber}}', payoutId);
    body.replaceText('{{invoiceDate}}', invoiceDateStr || new Date().toISOString().slice(0, 10));
    body.replaceText('{{month}}', payload.month || '');
    body.replaceText('{{address}}', payload.address || '');
    body.replaceText('{{Country}}', payload.country || '');
    body.replaceText('{{bankDetails}}', payload.accountNo || '');
    body.replaceText('{{details}}', formattedDetails);
    body.replaceText('{{CompanyName}}', payeeName);
    body.replaceText('{{CompanyDetails}}', companyDetails);
    body.replaceText('{{operatorName}}', payload.operatorName || payload.payeeName || payeeName);

    if (payload.type === 'manager') {
      body.replaceText('{{managerName}}', payeeName);
      body.replaceText('{{totalCommission}}', payload.amount || totalAmount || '0');
      body.replaceText('{{amount}}', payload.amount || totalAmount || '0');
    } else {
      body.replaceText('{{amount}}', payload.amount || totalAmount || '0');
    }

    doc.saveAndClose();

    return { success: true, url: existingFileUrl };

  } catch (error) {
    return { success: false, error: error.message };
  }
}

function getTicketsAndNewsSheet_() {
  const ss = getSS();
  return ss.getSheetByName('Tickets_News')
    || ss.getSheetByName('TicketsAndNews')
    || ss.getSheetByName('Tickets')
    || ss.getSheetByName('Тикеты')
    || null;
}

function parseRowItem_(row, headers) {
  const map = {};
  headers.forEach((h, idx) => {
    map[String(h || '').trim()] = row[idx];
  });

  const id = String(map.id || map.ID || map.ticketId || map.itemId || '').trim();
  if (!id) return null;

  let messages = [];
  const rawMessages = map.messages || map.thread || '';
  if (typeof rawMessages === 'string' && rawMessages.trim()) {
    try {
      const parsed = JSON.parse(rawMessages);
      if (Array.isArray(parsed)) messages = parsed;
    } catch (e) {
      messages = [];
    }
  } else if (Array.isArray(rawMessages)) {
    messages = rawMessages;
  }

  const rawType = String(map.type || map.Type || (id.indexOf('NWS-') === 0 ? 'news' : 'ticket')).trim().toLowerCase();
  const type = rawType === 'news' ? 'news' : 'ticket';
  const status = String(map.status || map.Status || 'open').trim().toLowerCase() === 'closed' ? 'closed' : 'open';
  const body = String(map.body || map.Body || map.text || map.question || '').trim();

  if (!messages.length && body) {
    messages.push({
      senderRole: map.authorRole || (type === 'news' ? 'manager' : 'operator'),
      senderName: map.authorName || map.AuthorName || map.operatorName || map.OperatorName || (type === 'news' ? 'Manager' : 'Operator'),
      text: body,
      createdAt: map.createdAt || map.CreatedAt ? String(map.createdAt || map.CreatedAt) : ''
    });
  }

  return {
    id: id,
    groupId: String(map.groupId || map.GroupId || '').trim(),
    type: type,
    title: String(map.title || map.Title || map.subject || id).trim(),
    body: body,
    status: status,
    operatorId: String(map.operatorId || map.OperatorId || '').trim(),
    operatorName: String(map.operatorName || map.OperatorName || '').trim(),
    authorName: String(map.authorName || map.AuthorName || 'Manager').trim(),
    createdAt: map.createdAt || map.CreatedAt ? String(map.createdAt || map.CreatedAt) : '',
    updatedAt: map.updatedAt || map.UpdatedAt ? String(map.updatedAt || map.UpdatedAt) : (map.createdAt || map.CreatedAt ? String(map.createdAt || map.CreatedAt) : ''),
    messages: messages
  };
}

function getOperatorTicketsAndNews_Fallback_(operatorId) {
  const sheet = getTicketsAndNewsSheet_();
  if (!sheet) return { tickets: [], news: [] };

  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return { tickets: [], news: [] };

  const headers = data[0];
  const targetOpId = String(operatorId || '').trim();
  const tickets = [];
  const news = [];

  for (let i = 1; i < data.length; i++) {
    const item = parseRowItem_(data[i], headers);
    if (!item) continue;
    if (targetOpId && item.operatorId && item.operatorId !== targetOpId) continue;

    if (item.type === 'news') {
      news.push(item);
    } else {
      tickets.push(item);
    }
  }

  return { tickets: tickets, news: news };
}

function findTicketOrNewsById_Fallback_(itemId) {
  const targetId = String(itemId || '').trim();
  if (!targetId) return null;

  const sheet = getTicketsAndNewsSheet_();
  if (!sheet) return null;

  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;

  const headers = data[0];
  for (let i = 1; i < data.length; i++) {
    const item = parseRowItem_(data[i], headers);
    if (item && item.id === targetId) {
      return item;
    }
  }
  return null;
}
const TIMEOFF_SHEET_NAME = 'TimeOff_Requests';
const WORK_LOGS_SHEET_NAME = 'Work_Logs';
const OPERATORS_SHEET_NAME = 'Operators';


function doPost(e) {
  portal_setSystemActor_(); // mini app и бот проверяются ниже, вход в портал им не нужен
  try {
    const rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '';
    if (!rawBody) {
      return jsonResponse({ ok: false, error: 'Empty body' });
    }

    const data = JSON.parse(rawBody);

    // 1. Telegram Bot API Webhook (Tickets/News callbacks & replies first, then Time-Off)
    if (data.update_id !== undefined || data.callback_query || data.message) {
      if (typeof handleTicketsTelegramUpdate === 'function' && handleTicketsTelegramUpdate(data)) {
        return jsonResponse({ ok: true });
      }
      handleTelegramWebhook(data);
      return jsonResponse({ ok: true });
    }

    // 2. Time-Off actions from Mini App
    if (data.action === 'submitTimeOffRequest') {
      return jsonResponse(createTimeOffRequest(data));
    }

    if (data.action === 'cancelTimeOffRequest') {
      return jsonResponse(cancelTimeOffRequest(data));
    }

    // 3. Tickets & News actions from Mini App
    if (data.action === 'createTicket') {
      return jsonResponse(createOperatorTicket(data));
    }

    if (data.action === 'replyTicketOrNews') {
      return jsonResponse(replyToTicketOrNews(data));
    }

    if (data.action === 'closeTicketOrNews') {
      return jsonResponse(closeTicketOrNews(data));
    }

    // Training module
    if (String(data.action || '').indexOf('training_') === 0) {
      return jsonResponse(training_handleRequest(data));
    }

    // Info section (documents from Google Drive)
    if (String(data.action || '').indexOf('info_') === 0) {
      return jsonResponse(info_handleRequest(data));
    }

    return jsonResponse({ ok: false, error: 'Unknown action' });
  } catch (err) {
    Logger.log('doPost error: ' + err.message);
    return jsonResponse({ ok: false, error: err.message });
  }
}

function createTimeOffRequest(payload) {
  portal_guard_();
  const ss = getSS();
  const sheet = ss.getSheetByName(TIMEOFF_SHEET_NAME);
  if (!sheet) {
    throw new Error('Sheet ' + TIMEOFF_SHEET_NAME + ' not found');
  }

  const tgId = String(payload.tgId || '').trim();
  const tgUsername = String(payload.tgUsername || '').replace(/^@/, '').trim().toLowerCase();
  const days = Array.isArray(payload.days) ? payload.days : [];
  const commonNote = String(payload.comment || '').trim();

  if (days.length === 0) {
    throw new Error('No dates selected');
  }

  const operator = typeof findOperatorByTelegram === 'function'
    ? findOperatorByTelegram(tgId, tgUsername)
    : findOperatorByTelegramFallback(tgId, tgUsername);

  if (!operator) {
    throw new Error('Operator not found');
  }

  const requestId = 'REQ-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '-' + Math.floor(100 + Math.random() * 900);
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const opId = String(operator.id || '').trim();
  const opName = String(operator.name || 'Operator').trim();
  const opTgId = String(operator.telegram || tgId || '').trim();

  const sortedDays = [...days]
    .map(d => ({
      date: String(d.date || '').trim(),
      hours: Number(d.hours !== undefined ? d.hours : 0),
      note: String(d.note !== undefined && d.note !== '' ? d.note : commonNote).trim()
    }))
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  if (sortedDays.length === 0) {
    throw new Error('Invalid date format');
  }

  sortedDays.forEach(item => {
    const monthStr = item.date.slice(0, 7);
    sheet.appendRow([
      requestId,
      opId,
      monthStr,
      item.date,
      item.hours,
      item.note,
      'New',
      'Pending',
      '',
      nowStr,
      '',
      opTgId,
      '',
      ''
    ]);
  });

  changeLog_timeOff_(opId, sortedDays, '', 'Pending', 'Operator');

  const sentInfo = notifyManagerAboutRequest(requestId, opName, opId, sortedDays, commonNote);
  if (sentInfo && sentInfo.chatId && sentInfo.messageId) {
    const lastRow = sheet.getLastRow();
    const startRow = lastRow - sortedDays.length + 1;
    for (let r = Math.max(2, startRow); r <= lastRow; r++) {
      sheet.getRange(r, 13).setValue(String(sentInfo.chatId));
      sheet.getRange(r, 14).setValue(String(sentInfo.messageId));
    }
  }

  return {
    success: true,
    requestId: requestId,
    count: sortedDays.length
  };
}

function cancelTimeOffRequest(payload) {
  portal_guard_();
  const ss = getSS();
  const sheet = ss.getSheetByName(TIMEOFF_SHEET_NAME);
  if (!sheet) {
    throw new Error('Sheet ' + TIMEOFF_SHEET_NAME + ' not found');
  }

  const tgId = String(payload.tgId || '').trim();
  const tgUsername = String(payload.tgUsername || '').replace(/^@/, '').trim().toLowerCase();
  const requestId = String(payload.requestId || '').trim();

  if (!requestId) {
    throw new Error('Request ID is required');
  }

  const operator = typeof findOperatorByTelegram === 'function'
    ? findOperatorByTelegram(tgId, tgUsername)
    : findOperatorByTelegramFallback(tgId, tgUsername);

  if (!operator) {
    throw new Error('Operator not found');
  }

  const currentMonth = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const data = sheet.getDataRange().getValues();
  const matchingRows = [];
  const cancelledDates = [];
  const cancelledDays = [];
  let mgrChatId = '';
  let mgrMsgId = '';

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (String(row[0] || '').trim() !== requestId) continue;

    if (String(row[1] || '').trim() !== String(operator.id || '').trim()) {
      throw new Error('Access denied');
    }

    const decision = String(row[7] || '').trim();
    if (decision !== 'Pending') {
      throw new Error('Only pending requests can be cancelled');
    }

    const dateStr = formatDateCell(row[3]);
    if (!dateStr.startsWith(currentMonth)) {
      throw new Error('Cancellation is allowed only within the current month');
    }

    matchingRows.push(i + 1);
    cancelledDates.push(`${dateStr} (${Number(row[4] || 0)}h)`);
    cancelledDays.push({ date: dateStr, note: String(row[5] || '').trim() });
    if (!mgrChatId && row[12]) mgrChatId = String(row[12]).trim();
    if (!mgrMsgId && row[13]) mgrMsgId = String(row[13]).trim();
  }

  if (!matchingRows.length) {
    throw new Error('Pending request not found');
  }

  matchingRows.forEach(rowIdx => {
    sheet.getRange(rowIdx, 7).setValue('Cancelled');
    sheet.getRange(rowIdx, 8).setValue('Cancelled');
    sheet.getRange(rowIdx, 11).setValue(nowStr);
  });
  changeLog_timeOff_(operator.id, cancelledDays, 'Pending', 'Cancelled', 'Operator');

  if (mgrChatId && mgrMsgId) {
    const updatedText =
      `🚫 Time-Off Request Cancelled\n\n` +
      `Operator: ${operator.name} (ID: ${operator.id})\n` +
      `Request: ${requestId}\n` +
      `Dates:\n${cancelledDates.join('\n')}`;

    editTelegramMessageText(mgrChatId, Number(mgrMsgId), updatedText, { inline_keyboard: [] });
  }

  return {
    success: true,
    requestId: requestId
  };
}

function notifyManagerAboutRequest(requestId, opName, opId, daysList, commonNote) {
  portal_guard_();
  const manager = findManagerOperator();
  if (!manager || !manager.telegram) {
    Logger.log('Manager with Telegram ID not found');
    return null;
  }

  const managerChatId = String(manager.telegram).trim();
  const baseUrl = getWebAppUrl();
  const sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
  const calendarUrl = `${baseUrl}${sep}operatorId=${encodeURIComponent(opId)}`;
  const datesText = daysList.map(d => `${d.date} (${d.hours}h)${d.note ? ' — ' + d.note : ''}`).join('\n');

  let text = `Operator ${opName} requested holidays\n\nID: ${opId}\nRequest: ${requestId}\nDates:\n${datesText}`;
  if (commonNote) {
    text += `\nComment: ${commonNote}`;
  }

  const replyMarkup = {
    inline_keyboard: [
      [
        {
          text: '📅 Open Calendar',
          web_app: { url: calendarUrl }
        }
      ],
      [
        {
          text: '✅ Approve',
          callback_data: `approve:${requestId}`
        },
        {
          text: '❌ Decline',
          callback_data: `decline:${requestId}`
        }
      ]
    ]
  };

  const res = sendTelegramMessage(managerChatId, text, replyMarkup);
  if (res && res.ok && res.result) {
    return {
      chatId: managerChatId,
      messageId: res.result.message_id
    };
  }
  return null;
}

function handleTelegramWebhook(update) {
  portal_guard_();
  if (!update.callback_query) return;

  const cq = update.callback_query;
  const chatId = String(cq.message && cq.message.chat ? cq.message.chat.id : '');
  const messageId = cq.message ? cq.message.message_id : null;
  const dataStr = String(cq.data || '');

  answerCallbackQuery(cq.id, 'Done');

  const parts = dataStr.split(':');
  const action = parts[0];
  const requestId = parts.slice(1).join(':');
  if (!requestId) return;

  if (action === 'approve' || action === 'decline') {
    const decision = action === 'approve' ? 'Approved' : 'Declined';
    finalizeTimeOffRequest(requestId, decision, '');
    if (chatId && messageId) {
      editTelegramMessageText(
        chatId,
        messageId,
        (cq.message.text || '') + `\n\n📌 Decision: ${decision} (Completed)`,
        { inline_keyboard: [] }
      );
    }
  }
}

function finalizeTimeOffRequest(requestId, decision, managerComment) {
  portal_guard_();
  const ss = getSS();
  const reqSheet = ss.getSheetByName(TIMEOFF_SHEET_NAME);
  if (!reqSheet) {
    throw new Error('Sheet ' + TIMEOFF_SHEET_NAME + ' not found');
  }

  const workLogsSheet = ss.getSheetByName(WORK_LOGS_SHEET_NAME);
  const data = reqSheet.getDataRange().getValues();
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

  let operatorTgId = '';
  const matchedRows = [];

  for (let i = 1; i < data.length; i++) {
    const rowReqId = String(data[i][0] || '').trim();
    if (rowReqId === String(requestId).trim()) {
      matchedRows.push({
        rowIndex: i + 1,
        operatorId: String(data[i][1] || '').trim(),
        month: formatMonthCell(data[i][2], data[i][3]),
        date: formatDateCell(data[i][3]),
        hours: Number(data[i][4] || 0),
        note: String(data[i][5] || '').trim(),
        status: String(data[i][6] || '').trim(),
        tgId: String(data[i][11] || '').trim()
      });
      if (!operatorTgId && data[i][11]) {
        operatorTgId = String(data[i][11]).trim();
      }
    }
  }

  if (matchedRows.length === 0) {
    throw new Error('Request ' + requestId + ' not found');
  }

  const alreadyFinalized = matchedRows.every(r =>
    r.status === 'Completed' || r.status === 'Завершено' || r.status === 'Cancelled'
  );
  if (alreadyFinalized) {
    return;
  }

  const requestedDatesList = [];
  const requestOperatorId = matchedRows[0].operatorId;
  const hoursBefore = decision === 'Approved' && workLogsSheet
    ? changeLog_safe_(() => changeLog_hoursByDate_(workLogsSheet.getDataRange().getValues(), requestOperatorId))
    : null;

  matchedRows.forEach(item => {
    requestedDatesList.push(`${item.date} (${item.hours}h)`);

    if (decision === 'Approved' && workLogsSheet) {
      const logId = 'L-' + Math.floor(10000 + Math.random() * 90000) + '-' + Math.floor(100 + Math.random() * 900);
      workLogsSheet.appendRow([
        logId,
        item.operatorId,
        item.month,
        item.date,
        item.hours,
        item.note
      ]);
    }

    reqSheet.getRange(item.rowIndex, 7).setValue('Completed');
    reqSheet.getRange(item.rowIndex, 8).setValue(decision);
    reqSheet.getRange(item.rowIndex, 9).setValue(managerComment || '');
    reqSheet.getRange(item.rowIndex, 11).setValue(nowStr);
  });

  changeLog_timeOff_(requestOperatorId, matchedRows, 'Pending', decision, 'Manager');
  if (hoursBefore) {
    const hoursAfter = {};
    const notes = {};
    matchedRows.forEach(item => { hoursAfter[item.date] = item.hours; notes[item.date] = 'Time off approved'; });
    changeLog_hours_(requestOperatorId, hoursBefore, hoursAfter, Object.keys(hoursAfter), notes);
  }

  if (operatorTgId) {
    const statusText = decision === 'Approved'
      ? 'Your time-off request was approved'
      : 'Your time-off request was declined';
    const opMsg = `${statusText}:\n${requestedDatesList.join('\n')}`;
    sendTelegramMessage(operatorTgId, opMsg);
  }
}

function findManagerOperator() {
  portal_guard_();
  const ss = getSS();
  const sheet = ss.getSheetByName(OPERATORS_SHEET_NAME);
  if (!sheet) return null;

  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;

  const headers = data[0].map(h => String(h || '').trim());
  const idIdx = headers.indexOf('ID');
  const nameIdx = headers.indexOf('Name');
  const tgIdx = headers.indexOf('Telegram');
  const roleIdx = headers.indexOf('roleType');

  for (let i = 1; i < data.length; i++) {
    const roleVal = roleIdx >= 0 ? String(data[i][roleIdx] || '').trim().toLowerCase() : '';
    if (roleVal === 'manager') {
      return {
        id: idIdx >= 0 ? String(data[i][idIdx] || '').trim() : '',
        name: nameIdx >= 0 ? String(data[i][nameIdx] || '').trim() : 'Manager',
        telegram: tgIdx >= 0 ? String(data[i][tgIdx] || '').trim() : ''
      };
    }
  }
  return null;
}

function findOperatorByTelegramFallback(tgId, tgUsername) {
  portal_guard_();
  const ss = getSS();
  const sheet = ss.getSheetByName(OPERATORS_SHEET_NAME);
  if (!sheet) return null;

  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return null;

  const headers = data[0].map(h => String(h || '').trim());
  const idIdx = headers.indexOf('ID');
  const nameIdx = headers.indexOf('Name');
  const tgIdx = headers.indexOf('Telegram');

  for (let i = 1; i < data.length; i++) {
    const rawTg = tgIdx >= 0 ? String(data[i][tgIdx] || '').trim() : '';
    const cleanTg = rawTg.replace(/^@/, '').toLowerCase();
    if ((tgId && rawTg === tgId) || (tgUsername && cleanTg === tgUsername)) {
      return {
        id: idIdx >= 0 ? String(data[i][idIdx] || '').trim() : '',
        name: nameIdx >= 0 ? String(data[i][nameIdx] || '').trim() : '',
        telegram: rawTg
      };
    }
  }
  return null;
}

function getWebAppUrl() {
  portal_guard_();
  const propUrl = PropertiesService.getScriptProperties().getProperty('WEB_APP_URL');
  const url = propUrl ? String(propUrl).trim() : '';
  if (!url) {
    throw new Error('WEB_APP_URL is not set in Script Properties');
  }
  return url;
}

function getBotToken() {
  portal_guard_();
  const token = PropertiesService.getScriptProperties().getProperty('TELEGRAM_BOT_TOKEN');
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not set in Script Properties');
  return token.trim();
}

function sendTelegramMessage(chatId, text, replyMarkup) {
  portal_guard_();
  const token = getBotToken();
  const payload = {
    chat_id: chatId,
    text: text
  };
  if (replyMarkup) {
    payload.reply_markup = replyMarkup;
  }

  const res = UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  try {
    return JSON.parse(res.getContentText());
  } catch (e) {
    return null;
  }
}

function answerCallbackQuery(callbackQueryId, text) {
  portal_guard_();
  const token = getBotToken();
  UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      callback_query_id: callbackQueryId,
      text: text || ''
    }),
    muteHttpExceptions: true
  });
}

function editTelegramMessageText(chatId, messageId, newText, replyMarkup) {
  portal_guard_();
  const token = getBotToken();
  const payload = {
    chat_id: chatId,
    message_id: messageId,
    text: newText
  };
  if (replyMarkup !== undefined) {
    payload.reply_markup = replyMarkup;
  }

  UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
}

function formatDateCell(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(val || '').trim().slice(0, 10);
}

function formatMonthCell(monthVal, dateVal) {
  if (monthVal instanceof Date) {
    return Utilities.formatDate(monthVal, Session.getScriptTimeZone(), 'yyyy-MM');
  }
  const mStr = String(monthVal || '').trim().slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(mStr)) return mStr;
  return formatDateCell(dateVal).slice(0, 7);
}
const TICKETS_NEWS_SHEET = 'Tickets_News';
const TICKET_MESSAGES_SHEET = 'Ticket_Messages';

function ensureTicketsSheets_() {
  const ss = getSS();

  let tnSheet = ss.getSheetByName(TICKETS_NEWS_SHEET);
  if (!tnSheet) {
    tnSheet = ss.insertSheet(TICKETS_NEWS_SHEET);
    tnSheet.appendRow([
      'ID', 'GroupId', 'Type', 'CreatedAt', 'AuthorId', 'AuthorName',
      'OperatorId', 'OperatorName', 'Title', 'Body', 'Status',
      'LastActor', 'UpdatedAt', 'TgChatId', 'TgMessageId'
    ]);
    tnSheet.setFrozenRows(1);
  }

  let msgSheet = ss.getSheetByName(TICKET_MESSAGES_SHEET);
  if (!msgSheet) {
    msgSheet = ss.insertSheet(TICKET_MESSAGES_SHEET);
    msgSheet.appendRow([
      'MessageId', 'ItemId', 'Type', 'SenderRole',
      'SenderId', 'SenderName', 'Text', 'CreatedAt'
    ]);
    msgSheet.setFrozenRows(1);
  }

  return { ss, tnSheet, msgSheet };
}

/**
 * Checks whether an operator is active based on Rates sheet:
 * - Must have at least 1 rate entry in Rates
 * - Must NOT have any rate entry whose type has kind "terminated" (see RateTypes.gs)
 */
function isOperatorActiveByRates_(op, ratesByOperatorId) {
  if (!op) return false;
  const role = String(op.roleType || '').trim().toLowerCase();
  if (role === 'manager') return false;

  const status = String(op.status || '').trim().toLowerCase();
  if (status === 'inactive') return false;

  const opId = String(op.id || '').trim();
  const rates = Array.isArray(op.ratesHistory)
    ? op.ratesHistory
    : (ratesByOperatorId && ratesByOperatorId[opId] ? ratesByOperatorId[opId] : []);

  if (!rates || rates.length === 0) return false;

  const hasTerminated = rates.some(r => {
    const kind = (r && (r.rateKind || r.kind)) || getRateKind_(r && (r.rateType || r.type));
    return kind === 'terminated';
  });

  return !hasTerminated;
}

function getRatesMapByOperator_() {
  const map = {};
  try {
    const ss = getSS();
    const sheet = ss.getSheetByName('Rates');
    if (!sheet) return map;
    const data = sheet.getDataRange().getValues();
    if (data.length < 2) return map;

    const headers = data[0].map(h => String(h || '').trim().toLowerCase());
    let opIdx = headers.findIndex(h => h.includes('operator'));
    let typeIdx = headers.findIndex(h => h.includes('type') || h.includes('тип'));
    if (opIdx === -1) opIdx = 1;
    if (typeIdx === -1) typeIdx = 2;

    for (let i = 1; i < data.length; i++) {
      const r = data[i];
      const opId = String(r[opIdx] || '').trim();
      if (!opId) continue;
      if (!map[opId]) map[opId] = [];
      map[opId].push({
        rateType: String(r[typeIdx] || '').trim()
      });
    }
  } catch (e) {
    // Fallback if Rates sheet is unavailable
  }
  return map;
}

function buildTicketCardText_(itemId, opName, opId, title, body, status, fromLabel) {
  const statusLabel = String(status || 'open').toLowerCase() === 'closed' ? 'Closed' : 'Open';
  const sourceLine = fromLabel ? `<b>From:</b> ${escapeHtml_(fromLabel)}\n` : `<b>Operator:</b> ${escapeHtml_(opName)} (ID: ${escapeHtml_(opId)})\n`;
  return (
    `🎫 <b>Ticket</b> · <b>Status: ${statusLabel}</b>\n` +
    `${sourceLine}` +
    `<b>ID:</b> <code>${escapeHtml_(itemId)}</code>\n` +
    `<b>Subject:</b> ${escapeHtml_(title)}\n\n` +
    `${formatBodyWithLinks_(body)}`
  );
}

function buildTicketActionKeyboard_(itemId, status) {
  if (String(status || 'open').toLowerCase() === 'closed') {
    return { inline_keyboard: [] };
  }
  const baseUrl = getWebAppUrl();
  const sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
  const ticketUrl = `${baseUrl}${sep}ticketId=${encodeURIComponent(itemId)}`;
  return {
    inline_keyboard: [
      [
        {
          text: '🎫 Open Ticket',
          web_app: { url: ticketUrl }
        }
      ]
    ]
  };
}

function buildNewsActionKeyboard_(itemId, status) {
  if (String(status || 'open').toLowerCase() === 'closed') {
    return { inline_keyboard: [] };
  }
  const baseUrl = getWebAppUrl();
  const sep = baseUrl.indexOf('?') === -1 ? '?' : '&';
  const newsUrl = `${baseUrl}${sep}ticketId=${encodeURIComponent(itemId)}`;
  return {
    inline_keyboard: [
      [
        {
          text: '📢 Open News',
          web_app: { url: newsUrl }
        }
      ]
    ]
  };
}

function buildTicketStatusMessageText_(params) {
  const itemId = params.itemId;
  const opName = params.opName;
  const opId = params.opId;
  const title = params.title;
  const senderName = params.senderName;
  const text = params.text;
  const statusLabel = params.closeAfter ? 'Closed' : 'Open';
  const header = params.senderRole === 'operator'
    ? `💬 <b>Operator Reply on Ticket</b> · <b>Status: ${statusLabel}</b>`
    : `💬 <b>Reply on Ticket</b> · <b>Status: ${statusLabel}</b>`;

  const opLine = params.senderRole === 'operator'
    ? `<b>Operator:</b> ${escapeHtml_(opName || senderName)} (ID: ${escapeHtml_(opId)})\n`
    : '';

  return (
    `${header}\n` +
    `${opLine}` +
    `<b>ID:</b> <code>${escapeHtml_(itemId)}</code>\n` +
    `<b>Subject:</b> ${escapeHtml_(title)}\n\n` +
    `<b>${escapeHtml_(senderName)}:</b>\n${formatBodyWithLinks_(text)}`
  );
}

function buildNewsReplyMessageText_(params) {
  const itemId = params.itemId;
  const opName = params.opName;
  const opId = params.opId;
  const title = params.title;
  const senderName = params.senderName;
  const text = params.text;
  const statusLabel = params.closeAfter ? 'Confirmed' : 'Open';

  const header = params.senderRole === 'operator'
    ? `💬 <b>Operator Comment on News</b> · <b>Status: ${statusLabel}</b>`
    : `💬 <b>Manager Reply on Announcement</b> · <b>Status: ${statusLabel}</b>`;

  const opLine = params.senderRole === 'operator'
    ? `<b>Operator:</b> ${escapeHtml_(opName || senderName)} (ID: ${escapeHtml_(opId)})\n`
    : '';

  return (
    `${header}\n` +
    `${opLine}` +
    `<b>ID:</b> <code>${escapeHtml_(itemId)}</code>\n` +
    `<b>Announcement:</b> ${escapeHtml_(title)}\n\n` +
    `<b>${escapeHtml_(senderName)}:</b>\n${formatBodyWithLinks_(text)}`
  );
}

/**
 * 1. Operator creates a new Ticket ("Ask a Question")
 * payload: { tgId, tgUsername, title, body }
 */
function createOperatorTicket(payload) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();

  const tgId = String(payload.tgId || '').trim();
  const tgUsername = String(payload.tgUsername || '').replace(/^@/, '').trim().toLowerCase();
  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();

  if (!title || !body) {
    throw new Error('Subject and question text are required');
  }

  const operator = typeof findOperatorByTelegram === 'function'
    ? findOperatorByTelegram(tgId, tgUsername)
    : findOperatorByTelegramFallback(tgId, tgUsername);

  if (!operator) {
    throw new Error('Operator not found');
  }

  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const itemId = 'TKT-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '-' + Math.floor(100 + Math.random() * 900);
  const msgId = 'MSG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);

  const opId = String(operator.id || '').trim();
  const opName = String(operator.name || 'Operator').trim();

  tnSheet.appendRow([
    itemId,
    itemId,
    'ticket',
    nowStr,
    opId,
    opName,
    opId,
    opName,
    title,
    body,
    'open',
    'operator',
    nowStr,
    '',
    ''
  ]);

  msgSheet.appendRow([
    msgId,
    itemId,
    'ticket',
    'operator',
    opId,
    opName,
    body,
    nowStr
  ]);

  const manager = findManagerOperator();
  if (manager && manager.telegram) {
    const managerChatId = String(manager.telegram).replace(/^@/, '').trim();
    const text = buildTicketCardText_(itemId, opName, opId, title, body, 'open', '');
    const replyMarkup = buildTicketActionKeyboard_(itemId, 'open');

    const res = sendTelegramMessageHtml_(managerChatId, text, replyMarkup);
    if (res && res.ok && res.result) {
      const lastRow = tnSheet.getLastRow();
      tnSheet.getRange(lastRow, 14).setValue(managerChatId);
      tnSheet.getRange(lastRow, 15).setValue(String(res.result.message_id));
    }
  }

  return { success: true, itemId: itemId };
}

/**
 * 1b. Manager creates a Ticket addressed to a specific operator
 * payload: { operatorId, title, body, authorName? }
 */
function createManagerTicket(payload) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();

  const targetOpId = String(payload.operatorId || '').trim();
  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();

  if (!targetOpId) {
    throw new Error('Select target operator');
  }
  if (!title || !body) {
    throw new Error('Subject and message text are required');
  }

  const allOps = (typeof getOperators === 'function') ? (getOperators() || []) : [];
  const operator = allOps.find(o => String(o.id || '').trim() === targetOpId)
    || ((typeof findOperatorById_ === 'function') ? findOperatorById_(targetOpId) : null);

  if (!operator) {
    throw new Error('Operator not found: ' + targetOpId);
  }

  const manager = (typeof findManagerOperator === 'function') ? findManagerOperator() : null;
  const authorId = manager ? String(manager.id || 'MGR') : 'MGR';
  const authorName = String(payload.authorName || (manager && manager.name) || 'Manager').trim();

  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const itemId = 'TKT-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '-' + Math.floor(100 + Math.random() * 900);
  const msgId = 'MSG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);

  const opId = String(operator.id || '').trim();
  const opName = String(operator.name || 'Operator').trim();
  const opChatId = String(operator.telegram || '').replace(/^@/, '').trim();

  tnSheet.appendRow([
    itemId,
    itemId,
    'ticket',
    nowStr,
    authorId,
    authorName,
    opId,
    opName,
    title,
    body,
    'open',
    'manager',
    nowStr,
    '',
    ''
  ]);

  msgSheet.appendRow([
    msgId,
    itemId,
    'ticket',
    'manager',
    authorId,
    authorName,
    body,
    nowStr
  ]);

  if (/^\d+$/.test(opChatId)) {
    const text = buildTicketCardText_(itemId, opName, opId, title, body, 'open', authorName);
    const res = sendTelegramMessageHtml_(opChatId, text, buildTicketActionKeyboard_(itemId, 'open'));
    if (res && res.ok && res.result) {
      const lastRow = tnSheet.getLastRow();
      tnSheet.getRange(lastRow, 14).setValue(opChatId);
      tnSheet.getRange(lastRow, 15).setValue(String(res.result.message_id));
    }
  }

  return { success: true, itemId: itemId };
}

/**
 * 2. Manager publishes News to selected active operators (or 'ALL')
 * Only active operators (present in Rates and no Terminated rate) receive News.
 */
function publishManagerNews(payload) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();

  const title = String(payload.title || '').trim();
  const body = String(payload.body || '').trim();
  const rawTargets = Array.isArray(payload.operatorIds) ? payload.operatorIds : [];

  if (!title || !body) {
    throw new Error('Title and message text are required');
  }
  if (!rawTargets.length) {
    throw new Error('Select at least one operator');
  }

  const manager = findManagerOperator();
  const authorId = manager ? String(manager.id || 'MGR') : 'MGR';
  const authorName = String(payload.authorName || (manager && manager.name) || 'Manager').trim();

  const allOperators = (typeof getOperators === 'function') ? (getOperators() || []) : [];
  const ratesMap = getRatesMapByOperator_();
  const isAll = rawTargets.map(x => String(x).trim().toUpperCase()).includes('ALL');

  const recipients = allOperators.filter(op => {
    if (!isOperatorActiveByRates_(op, ratesMap)) return false;
    if (isAll) return true;
    return rawTargets.map(x => String(x).trim()).includes(String(op.id || '').trim());
  });

  if (!recipients.length) {
    throw new Error('No active operators matched selection');
  }

  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
  const groupId = 'NWS-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss');

  let sentCount = 0;

  recipients.forEach((op, idx) => {
    const itemId = `${groupId}-${String(idx + 1).padStart(2, '0')}`;
    const opId = String(op.id || '').trim();
    const opName = String(op.name || 'Operator').trim();
    const opChatId = String(op.telegram || '').replace(/^@/, '').trim();

    tnSheet.appendRow([
      itemId,
      groupId,
      'news',
      nowStr,
      authorId,
      authorName,
      opId,
      opName,
      title,
      body,
      'open',
      'manager',
      nowStr,
      '',
      ''
    ]);

    const msgId = 'MSG-' + Date.now() + '-' + idx + '-' + Math.floor(100 + Math.random() * 900);
    msgSheet.appendRow([
      msgId,
      itemId,
      'news',
      'manager',
      authorId,
      authorName,
      body,
      nowStr
    ]);

    if (/^\d+$/.test(opChatId)) {
      const text =
        `📢 <b>Announcement: ${escapeHtml_(title)}</b> · <b>Status: Open</b>\n\n` +
        `${formatBodyWithLinks_(body)}`;

      const res = sendTelegramMessageHtml_(opChatId, text, buildNewsActionKeyboard_(itemId, 'open'));
      if (res && res.ok && res.result) {
        const lastRow = tnSheet.getLastRow();
        tnSheet.getRange(lastRow, 14).setValue(opChatId);
        tnSheet.getRange(lastRow, 15).setValue(String(res.result.message_id));
      }
      sentCount++;
    }
  });

  return {
    success: true,
    groupId: groupId,
    recipientsCount: recipients.length,
    telegramSentCount: sentCount
  };
}

/**
 * 3. Adds a reply/comment to either a Ticket or a News item, optionally closing it.
 * - Sends Telegram notifications both for Tickets AND for personal News comments/replies.
 * - Keeps a single active Telegram notification per item by replacing the previous one when applicable.
 */
function replyToTicketOrNews(payload) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();

  const itemId = String(payload.itemId || '').trim();
  const senderRole = String(payload.senderRole || '').trim().toLowerCase();
  const text = String(payload.text || '').trim();
  const closeAfter = Boolean(payload.closeAfter);

  if (!itemId || !text) {
    throw new Error('Item ID and reply text are required');
  }

  const data = tnSheet.getDataRange().getValues();
  let rowIndex = -1;
  let itemRow = null;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === itemId) {
      rowIndex = i + 1;
      itemRow = data[i];
      break;
    }
  }

  if (rowIndex === -1) {
    throw new Error('Ticket or News item not found: ' + itemId);
  }

  const type = String(itemRow[2] || 'ticket').trim().toLowerCase();
  const opId = String(itemRow[6] || '').trim();
  const opName = String(itemRow[7] || '').trim();
  const title = String(itemRow[8] || '').trim();
  const body = String(itemRow[9] || '').trim();
  const prevTgChatId = String(itemRow[13] || '').trim();
  const prevTgMessageId = String(itemRow[14] || '').trim();
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

  const senderId = String(payload.senderId || (senderRole === 'operator' ? opId : 'MGR')).trim();
  const senderName = String(payload.senderName || (senderRole === 'operator' ? opName : 'Manager')).trim();

  const msgId = 'MSG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
  msgSheet.appendRow([
    msgId,
    itemId,
    type,
    senderRole,
    senderId,
    senderName,
    text,
    nowStr
  ]);

  const newStatus = closeAfter ? 'closed' : 'open';
  tnSheet.getRange(rowIndex, 11).setValue(newStatus);
  tnSheet.getRange(rowIndex, 12).setValue(senderRole);
  tnSheet.getRange(rowIndex, 13).setValue(nowStr);

  const manager = (typeof findManagerOperator === 'function') ? findManagerOperator() : null;
  const managerChatId = (manager && manager.telegram)
    ? String(manager.telegram).replace(/^@/, '').trim()
    : '';

  const allOps = (typeof getOperators === 'function') ? (getOperators() || []) : [];
  const targetOp = allOps.find(o => String(o.id || '').trim() === opId);
  const opChatId = targetOp ? String(targetOp.telegram || '').replace(/^@/, '').trim() : '';

  let recipientChatId = '';
  if (senderRole === 'manager') {
    if (/^\d+$/.test(opChatId) && opChatId !== managerChatId) {
      recipientChatId = opChatId;
    }
  } else if (senderRole === 'operator') {
    if (/^\d+$/.test(managerChatId)) {
      recipientChatId = managerChatId;
    }
  }

  if (type === 'ticket') {
    if (recipientChatId) {
      if (prevTgChatId && prevTgMessageId) {
        deleteTelegramMessageSafe_(prevTgChatId, prevTgMessageId);
      }

      const notifyText = buildTicketStatusMessageText_({
        itemId: itemId,
        opName: opName,
        opId: opId,
        title: title,
        senderRole: senderRole,
        senderName: senderName,
        text: text,
        closeAfter: closeAfter
      });

      const notifyKeyboard = closeAfter
        ? { inline_keyboard: [] }
        : buildTicketActionKeyboard_(itemId, 'open');

      const sent = sendTelegramMessageHtml_(recipientChatId, notifyText, notifyKeyboard);
      if (sent && sent.ok && sent.result) {
        tnSheet.getRange(rowIndex, 14).setValue(String(recipientChatId));
        tnSheet.getRange(rowIndex, 15).setValue(String(sent.result.message_id));
      }
    } else if (closeAfter && prevTgChatId && prevTgMessageId) {
      const updatedCard = buildTicketCardText_(itemId, opName, opId, title, body, 'closed', '');
      editTelegramMessageHtml_(prevTgChatId, Number(prevTgMessageId), updatedCard, { inline_keyboard: [] });
    }
  } else if (type === 'news') {
    if (closeAfter && prevTgChatId && prevTgMessageId) {
      deleteTelegramMessageSafe_(prevTgChatId, prevTgMessageId);
      tnSheet.getRange(rowIndex, 15).setValue('');
    }

    if (recipientChatId && !closeAfter) {
      // If previous message in Sheets belonged to the same chat (e.g. initial announcement or prior reply), replace it cleanly
      if (prevTgChatId && prevTgMessageId && prevTgChatId === recipientChatId) {
        deleteTelegramMessageSafe_(prevTgChatId, prevTgMessageId);
      }

      const newsNotifyText = buildNewsReplyMessageText_({
        itemId: itemId,
        opName: opName,
        opId: opId,
        title: title,
        senderRole: senderRole,
        senderName: senderName,
        text: text,
        closeAfter: false
      });

      const sent = sendTelegramMessageHtml_(
        recipientChatId,
        newsNotifyText,
        buildNewsActionKeyboard_(itemId, 'open')
      );
      if (sent && sent.ok && sent.result && senderRole === 'manager') {
        tnSheet.getRange(rowIndex, 14).setValue(String(recipientChatId));
        tnSheet.getRange(rowIndex, 15).setValue(String(sent.result.message_id));
      }
    }
  }

  return { success: true, itemId: itemId, status: newStatus };
}

/**
 * 4. Closes a Ticket or confirms/closes a News item.
 */
function closeTicketOrNews(payload) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();

  const itemId = String(payload.itemId || '').trim();
  const actorRole = String(payload.actorRole || 'operator').trim().toLowerCase();
  const extraText = String(payload.text || '').trim();

  if (!itemId) {
    throw new Error('Item ID is required');
  }

  const data = tnSheet.getDataRange().getValues();
  let rowIndex = -1;
  let itemRow = null;

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0] || '').trim() === itemId) {
      rowIndex = i + 1;
      itemRow = data[i];
      break;
    }
  }

  if (rowIndex === -1) {
    throw new Error('Item not found: ' + itemId);
  }

  const type = String(itemRow[2] || 'ticket').trim().toLowerCase();
  const opId = String(itemRow[6] || '').trim();
  const opName = String(itemRow[7] || '').trim();
  const title = String(itemRow[8] || '').trim();
  const body = String(itemRow[9] || '').trim();
  const tgChatId = String(itemRow[13] || '').trim();
  const tgMessageId = String(itemRow[14] || '').trim();
  const nowStr = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');

  if (extraText) {
    const actorId = String(payload.actorId || (actorRole === 'operator' ? opId : 'MGR')).trim();
    const actorName = String(payload.actorName || (actorRole === 'operator' ? opName : 'Manager')).trim();
    const msgId = 'MSG-' + Date.now() + '-' + Math.floor(100 + Math.random() * 900);
    msgSheet.appendRow([
      msgId,
      itemId,
      type,
      actorRole,
      actorId,
      actorName,
      extraText,
      nowStr
    ]);
  }

  tnSheet.getRange(rowIndex, 11).setValue('closed');
  tnSheet.getRange(rowIndex, 12).setValue(actorRole);
  tnSheet.getRange(rowIndex, 13).setValue(nowStr);

  if (tgChatId && tgMessageId) {
    if (type === 'news') {
      deleteTelegramMessageSafe_(tgChatId, tgMessageId);
      tnSheet.getRange(rowIndex, 15).setValue('');
    } else {
      const updatedCard = buildTicketCardText_(itemId, opName, opId, title, body, 'closed', '');
      editTelegramMessageHtml_(tgChatId, Number(tgMessageId), updatedCard, { inline_keyboard: [] });
    }
  }

  return { success: true, itemId: itemId, status: 'closed' };
}

/**
 * 5. Returns single Ticket or News item with full message thread.
 * For News items, also attaches groupRecipients (confirmed / pending + comments per recipient).
 */
function getTicketById(itemId) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();
  const targetId = String(itemId || '').trim();
  if (!targetId) return null;

  const messagesByItem = getAllMessagesGrouped_(msgSheet);
  const data = tnSheet.getDataRange().getValues();
  const allMapped = [];

  for (let i = 1; i < data.length; i++) {
    const mapped = mapTicketNewsRow_(data[i], messagesByItem);
    if (mapped.id) allMapped.push(mapped);
  }

  const targetItem = allMapped.find(it => it.id === targetId) || null;
  if (!targetItem) return null;

  if (targetItem.type === 'news') {
    const gKey = targetItem.groupId || targetItem.id;
    const groupRows = allMapped.filter(it => it.type === 'news' && ((it.groupId || it.id) === gKey));
    targetItem.groupRecipients = groupRows.map(r => ({
      itemId: r.id,
      operatorId: r.operatorId,
      operatorName: r.operatorName,
      status: r.status,
      updatedAt: r.updatedAt,
      messages: r.messages || []
    }));
  }

  return targetItem;
}

/**
 * 6. Returns Tickets and News for a specific operator (for Mini App)
 */
function getTicketsAndNewsForOperator(operatorId) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();
  const targetOpId = String(operatorId || '').trim();
  if (!targetOpId) return { tickets: [], news: [] };

  const rows = tnSheet.getDataRange().getValues().slice(1)
    .filter(r => String(r[6] || '').trim() === targetOpId);
  if (!rows.length) return { tickets: [], news: [] };

  // Сообщения разбираем только для записей этого оператора, а не для всей таблицы
  const ownIds = {};
  rows.forEach(r => { ownIds[String(r[0] || '').trim()] = true; });
  const messagesByItem = getAllMessagesGrouped_(msgSheet, ownIds);
  const tickets = [];
  const news = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const item = mapTicketNewsRow_(r, messagesByItem);
    if (item.type === 'news') {
      news.push(item);
    } else {
      tickets.push(item);
    }
  }

  tickets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  news.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { tickets, news };
}

/**
 * 7. Returns all Tickets and News for Manager Dashboard
 */
function getManagerTicketsDashboard(filters) {
  portal_guard_();
  const { tnSheet, msgSheet } = ensureTicketsSheets_();
  const opts = filters || {};
  const statusFilter = String(opts.status || 'all').trim().toLowerCase();
  const opFilter = String(opts.operatorId || '').trim();

  const messagesByItem = getAllMessagesGrouped_(msgSheet);
  const data = tnSheet.getDataRange().getValues();
  const tickets = [];
  const news = [];

  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    const item = mapTicketNewsRow_(r, messagesByItem);

    if (opFilter && item.operatorId !== opFilter) continue;

    if (item.type === 'news') {
      news.push(item);
    } else {
      if (statusFilter !== 'all' && item.status !== statusFilter) continue;
      tickets.push(item);
    }
  }

  tickets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  news.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  return { tickets, news };
}

/**
 * 8. Handles Telegram callback queries cleanly without spamming chat messages.
 */
function handleTicketsTelegramUpdate(update) {
  portal_guard_();
  if (update.callback_query) {
    const cq = update.callback_query;
    const dataStr = String(cq.data || '');
    if (dataStr.startsWith('tk_') || dataStr.startsWith('nw_')) {
      answerCallbackQuery(cq.id, 'Open ticket in portal');
      return true;
    }
  }
  return false;
}

/* ================= Internal Helpers ================= */

/** onlyIds (необязательно): объект { itemId: true }, чьи сообщения нужны. */
function getAllMessagesGrouped_(msgSheet, onlyIds) {
  const map = {};
  const data = msgSheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    const itemId = String(r[1] || '').trim();
    if (!itemId || (onlyIds && !onlyIds[itemId])) continue;
    if (!map[itemId]) map[itemId] = [];
    map[itemId].push({
      messageId: String(r[0] || '').trim(),
      itemId: itemId,
      type: String(r[2] || '').trim(),
      senderRole: String(r[3] || '').trim(),
      senderId: String(r[4] || '').trim(),
      senderName: String(r[5] || '').trim(),
      text: String(r[6] || '').trim(),
      createdAt: formatDateTimeCell_(r[7])
    });
  }
  return map;
}

function mapTicketNewsRow_(r, messagesByItem) {
  const id = String(r[0] || '').trim();
  return {
    id: id,
    groupId: String(r[1] || '').trim(),
    type: String(r[2] || 'ticket').trim().toLowerCase(),
    createdAt: formatDateTimeCell_(r[3]),
    authorId: String(r[4] || '').trim(),
    authorName: String(r[5] || '').trim(),
    operatorId: String(r[6] || '').trim(),
    operatorName: String(r[7] || '').trim(),
    title: String(r[8] || '').trim(),
    body: String(r[9] || '').trim(),
    status: String(r[10] || 'open').trim().toLowerCase(),
    lastActor: String(r[11] || '').trim().toLowerCase(),
    updatedAt: formatDateTimeCell_(r[12] || r[3]),
    messages: messagesByItem[id] || []
  };
}

let ticketsTz_ = '';

function formatDateTimeCell_(val) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    if (!ticketsTz_) ticketsTz_ = Session.getScriptTimeZone();
    return Utilities.formatDate(val, ticketsTz_, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val || '').trim();
}

function escapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>');
}

function formatBodyWithLinks_(rawText) {
  const escaped = escapeHtml_(rawText);
  return escaped.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>');
}

function sendTelegramMessageHtml_(chatId, htmlText, replyMarkup) {
  const token = getBotToken();
  const payload = {
    chat_id: String(chatId),
    text: htmlText,
    parse_mode: 'HTML',
    disable_web_page_preview: false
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

function editTelegramMessageHtml_(chatId, messageId, htmlText, replyMarkup) {
  const token = getBotToken();
  const payload = {
    chat_id: String(chatId),
    message_id: Number(messageId),
    text: htmlText,
    parse_mode: 'HTML',
    disable_web_page_preview: false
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

function deleteTelegramMessageSafe_(chatId, messageId) {
  if (!chatId || !messageId) return;
  try {
    const token = getBotToken();
    UrlFetchApp.fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: String(chatId),
        message_id: Number(messageId)
      }),
      muteHttpExceptions: true
    });
  } catch (e) {
    // Ignore if already deleted or older than Telegram's deletion limit
  }
}
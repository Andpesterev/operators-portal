/**
 * MiniApp.gs — запросы Telegram mini app (cloudflare/index.html).
 *
 * Кто спрашивает, сервер определяет сам по подписи Telegram (initData): проверяет её токеном бота
 * (training_verifyInitData_ в Training_Auth.gs) и находит человека в листе Operators по столбцу Telegram.
 * ID, имя и роль, которые прислала страница, не используются. Оператор работает только со своими данными,
 * человек с roleType "manager" может открыть календарь и тикет любого оператора.
 *
 * Действия из doPost (TimeOff.gs), всегда с полем initData:
 *   app_getData {month, operatorId?}, app_getTicket {ticketId},
 *   submitTimeOffRequest, cancelTimeOffRequest, createTicket, replyTicketOrNews, closeTicketOrNews.
 */

function miniApp_actions_() {
  return {
    app_getData: miniApp_getData_,
    app_getTicket: miniApp_getTicket_,
    submitTimeOffRequest: function (viewer, body) { return createTimeOffRequest(miniApp_asViewer_(viewer, body)); },
    cancelTimeOffRequest: function (viewer, body) { return cancelTimeOffRequest(miniApp_asViewer_(viewer, body)); },
    createTicket: function (viewer, body) { return createOperatorTicket(miniApp_asViewer_(viewer, body)); },
    replyTicketOrNews: miniApp_reply_,
    closeTicketOrNews: miniApp_close_
  };
}

function miniApp_isAction_(action) {
  return Object.prototype.hasOwnProperty.call(miniApp_actions_(), String(action || ''));
}

function miniApp_handleRequest_(body) {
  try {
    const viewer = miniApp_viewer_(body.initData);
    return miniApp_actions_()[body.action](viewer, body);
  } catch (err) {
    return { ok: false, authorized: false, error: err.message };
  }
}

/** Человек, который открыл mini app: {tg, operator, isManager}. Без верной подписи бросает ошибку. */
function miniApp_viewer_(initData) {
  const tg = training_verifyInitData_(initData);
  const operator = findOperatorByTelegram(tg.tgId, tg.username);
  if (!operator || !String(operator.id || '').trim()) throw new Error('User not found in operators list');
  return {
    tg: tg,
    operator: operator,
    isManager: String(operator.roleType || '').trim().toLowerCase() === 'manager'
  };
}

/** Копия запроса, в которой Telegram взят из подписи, а не со страницы. */
function miniApp_asViewer_(viewer, body) {
  return Object.assign({}, body, { tgId: viewer.tg.tgId, tgUsername: viewer.tg.username });
}

function miniApp_getData_(viewer, body) {
  const requestedId = String(body.operatorId || '').trim();
  let operator = viewer.operator;
  if (viewer.isManager && requestedId && requestedId !== String(operator.id).trim()) {
    operator = findOperatorById_(requestedId);
    if (!operator) throw new Error('Operator not found: ' + requestedId);
  }

  const month = normalizeMonth(
    body.month || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM')
  );
  const calendar = buildOperatorCalendar(operator, month);
  const earnings = calculateOperatorMonthEarnings_(operator, month, calendar);
  const feed = getTicketsAndNewsForOperator(String(operator.id || '').trim());

  return {
    authorized: true,
    viewer: {
      id: String(viewer.operator.id).trim(),
      name: viewer.operator.name || '',
      roleType: viewer.isManager ? 'manager' : 'operator'
    },
    operator: sanitizeOperatorProfile(operator),
    calendar: calendar,
    earnings: earnings,
    tickets: feed.tickets || [],
    news: feed.news || []
  };
}

function miniApp_getTicket_(viewer, body) {
  const item = miniApp_requireItem_(viewer, body.ticketId);
  // Список остальных получателей новости и их ответы нужны только менеджеру.
  if (!viewer.isManager) delete item.groupRecipients;
  return { item: item };
}

function miniApp_reply_(viewer, body) {
  miniApp_requireItem_(viewer, body.itemId);
  return replyToTicketOrNews({
    itemId: body.itemId,
    text: body.text,
    closeAfter: body.closeAfter,
    senderRole: viewer.isManager ? 'manager' : 'operator',
    senderId: viewer.operator.id,
    senderName: viewer.operator.name
  });
}

function miniApp_close_(viewer, body) {
  miniApp_requireItem_(viewer, body.itemId);
  return closeTicketOrNews({
    itemId: body.itemId,
    text: body.text,
    actorRole: viewer.isManager ? 'manager' : 'operator',
    actorId: viewer.operator.id,
    actorName: viewer.operator.name
  });
}

/** Тикет или новость, если этому человеку их можно видеть. Чужой номер отвечает так же, как несуществующий. */
function miniApp_requireItem_(viewer, itemId) {
  const item = getTicketById(itemId);
  const own = item && String(item.operatorId || '').trim() === String(viewer.operator.id).trim();
  if (!item || !(own || viewer.isManager)) throw new Error('Ticket not found');
  return item;
}

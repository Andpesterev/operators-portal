/**
 * BotWebhook.gs — команды бота (кнопки «Approve», «Decline» и др.) принимаются только от Telegram.
 *
 * Telegram присылает их на адрес рабочего портала (/exec @209). К адресу добавлен секрет ?hook=…, который знают
 * только Telegram и Script Property BOT_WEBHOOK_SECRET. Заголовок secret_token из Bot API не подходит:
 * Apps Script не показывает скрипту заголовки запроса. Без верного секрета команда отклоняется.
 * Вторая проверка: одобрить или отклонить отгул может только человек с roleType "manager".
 *
 * Включается один раз функцией botWebhook_install из редактора, ДО выпуска версии с этой проверкой:
 * прошлая версия лишний параметр в адресе не замечает, поэтому кнопки работают без перерыва.
 * Удалите BOT_WEBHOOK_SECRET — и бот перестанет принимать команды до повторного botWebhook_install.
 */

const BOT_WEBHOOK_SECRET_PROP_ = 'BOT_WEBHOOK_SECRET';
const BOT_WEBHOOK_LAST_PROP_ = 'BOT_WEBHOOK_LAST_OK';

/** Пришёл ли запрос по адресу с верным секретом. Нет секрета в настройках — отказ. */
function botWebhook_isFromTelegram_(e) {
  const props = PropertiesService.getScriptProperties();
  const secret = String(props.getProperty(BOT_WEBHOOK_SECRET_PROP_) || '');
  const given = String((e && e.parameter && e.parameter.hook) || '');
  if (!secret || !given || portal_hmac_('hook', given) !== portal_hmac_('hook', secret)) return false;
  props.setProperty(BOT_WEBHOOK_LAST_PROP_, new Date().toISOString());
  return true;
}

/** Нажал ли кнопку менеджер. from приходит от Telegram, подделать его при верном секрете нельзя. */
function botWebhook_isManager_(from) {
  const operator = from && from.id ? findOperatorByTelegram(String(from.id), String(from.username || '')) : null;
  return Boolean(operator) && String(operator.roleType || '').trim().toLowerCase() === 'manager';
}

/** Запустить вручную в редакторе. Повторный запуск безопасен: секрет и адрес остаются теми же. */
function botWebhook_install() {
  portal_setSystemActor_();
  const current = botWebhook_api_('getWebhookInfo', {}).result || {};
  const base = String(current.url || '').split('?')[0];
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(base)) throw new Error('Неожиданный адрес webhook, ничего не изменено.');

  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty(BOT_WEBHOOK_SECRET_PROP_);
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty(BOT_WEBHOOK_SECRET_PROP_, secret);
  }
  const url = base + '?hook=' + secret;
  if (current.url !== url) {
    // allowed_updates не передаём: Telegram оставит прежние. Очередь сообщений тоже сохраняется.
    const payload = { url: url };
    if (current.max_connections) payload.max_connections = current.max_connections;
    const res = botWebhook_api_('setWebhook', payload);
    if (!res.ok) throw new Error('Telegram не принял адрес: ' + res.description);
  }
  botWebhook_status();
}

/** Запустить вручную в редакторе: состояние webhook. Секрет в журнал не выводится, ничего не меняется. */
function botWebhook_status() {
  portal_setSystemActor_();
  const props = PropertiesService.getScriptProperties();
  const info = botWebhook_api_('getWebhookInfo', {}).result || {};
  const secret = props.getProperty(BOT_WEBHOOK_SECRET_PROP_);
  Logger.log(JSON.stringify({
    address: String(info.url || '').split('?')[0],
    protectedBySecret: Boolean(secret) && String(info.url || '').split('?hook=')[1] === secret,
    lastAccepted: props.getProperty(BOT_WEBHOOK_LAST_PROP_) || 'ещё не было',
    pending: info.pending_update_count,
    lastError: info.last_error_message || '',
    lastErrorAt: info.last_error_date ? new Date(info.last_error_date * 1000).toISOString() : '',
    allowedUpdates: info.allowed_updates || 'по умолчанию'
  }, null, 2));
}

function botWebhook_api_(method, payload) {
  const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + getBotToken() + '/' + method, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  return JSON.parse(res.getContentText());
}

/**
 * PortalAuth.gs — личные входы в менеджерский портал.
 *
 * Лист "Portal_Users" (создаётся при выдаче первого входа):
 *   Login | Name | OperatorID | Active | PasswordHash | Salt | CreatedAt | LastLoginAt | Access
 *   Access — ALL (полный доступ) или разделы через запятую: accounting, team, companies, tickets, training, changelog.
 * Пароль создаёт портал и показывает один раз; в таблице лежит только его отпечаток (HMAC с секретом
 * из Script Property PORTAL_SESSION_SECRET, который создаётся сам). Главный вход: логин admin и пароль
 * ADMIN_PASSWORD, ссылка ?pass=… продолжает работать.
 *
 * Как защищены функции: google.script.run позволяет вызвать любую функцию без «_» в конце прямо со страницы
 * входа. Поэтому браузер вызывает только portal_login и portal_call, а рабочие функции начинаются с
 * portal_guard_() и без проверенного входа не выполняются. Новую функцию для портала нужно начать с
 * portal_guard_() и добавить в portal_actions_().
 */

const PORTAL_USERS_SHEET_ = 'Portal_Users';
const PORTAL_USERS_HEADER_ = ['Login', 'Name', 'OperatorID', 'Active', 'PasswordHash', 'Salt', 'CreatedAt', 'LastLoginAt', 'Access'];
const PORTAL_SECTIONS_ = ['accounting', 'team', 'companies', 'tickets', 'training', 'changelog'];
const PORTAL_ADMIN_LOGIN_ = 'admin';
const PORTAL_SESSION_HOURS_ = 12;
const PORTAL_MAX_FAILS_ = 20;
const PORTAL_FAILS_WINDOW_SECONDS_ = 600;

/** Кто выполняет текущий запрос. Живёт только в пределах одного запуска скрипта. */
let portalActor_ = null;

function portal_guard_() {
  if (!portalActor_) throw new Error('AUTH_REQUIRED');
}

/** Для входов, которые проверяются иначе: mini app, бот, запуск из редактора. */
function portal_setSystemActor_() {
  portalActor_ = { login: '', name: 'Manager', admin: false, sections: [] };
}

function portal_actorName_() {
  return portalActor_ ? portalActor_.name : 'Manager';
}

// ---------- Точки входа из браузера ----------

function portal_login(login, password) {
  const user = portal_checkPassword_(login, password);
  if (!user) return { ok: false, error: 'Неверный логин или пароль.' };
  return { ok: true, token: portal_makeToken_(user), user: portal_publicUser_(user) };
}

/** Кто вошёл по этому токену; null, если сессия закончилась. */
function portal_session(token) {
  const user = portal_userFromToken_(token);
  return user ? portal_publicUser_(user) : null;
}

/** Единственный способ вызвать функцию портала из браузера. */
function portal_call(token, name, args) {
  const user = portal_userFromToken_(token);
  if (!user) throw new Error('AUTH_REQUIRED');
  const actions = portal_actions_();
  if (!Object.prototype.hasOwnProperty.call(actions, name)) throw new Error('Неизвестное действие: ' + name);
  const action = actions[name];
  portalActor_ = user;
  if (action.section === 'admin') portal_requireAdmin_();
  else if (action.section !== 'any' && !portal_can_(action.section)) throw new Error('У вас нет доступа к этому разделу.');
  return action.fn.apply(null, Array.isArray(args) ? args : []);
}

/** Имя функции → раздел, который её открывает. 'any' — любой вошедший, 'admin' — только администратор. */
function portal_actions_() {
  const all = {};
  const add = function (section, fns) {
    Object.keys(fns).forEach(function (n) { all[n] = { fn: fns[n], section: section }; });
  };
  add('any', {
    getAppData: portal_getAppData_, getCompanies: portal_getCompanies_, getRateTypes: getRateTypes, portal_getGuide: portal_getGuide
  });
  add('accounting', {
    getOperatorMonthLogs: getOperatorMonthLogs, saveMonthLogs: saveMonthLogs,
    issueInvoice: issueInvoice, getOrCreateInvoiceUrl: getOrCreateInvoiceUrl,
    updatePaymentDate: updatePaymentDate, deletePayoutInvoice: deletePayoutInvoice
  });
  add('team', {
    saveOperator: saveOperator, getOperatorHistory: getOperatorHistory,
    getOperatorRates: getOperatorRates, saveOperatorRate: saveOperatorRate, deleteOperatorRate: deleteOperatorRate,
    getOperatorFiles: getOperatorFiles, uploadOperatorDocument: uploadOperatorDocument, deleteDocument: deleteDocument
  });
  add('companies', { addCompany: addCompany, saveRateType: saveRateType });
  add('tickets', {
    getManagerTicketsDashboard: getManagerTicketsDashboard, getTicketById: getTicketById,
    createManagerTicket: createManagerTicket, publishManagerNews: publishManagerNews,
    replyToTicketOrNews: replyToTicketOrNews, closeTicketOrNews: closeTicketOrNews
  });
  add('training', {
    training_getDashboard: training_getDashboard, training_admin_listLessons: training_admin_listLessons,
    training_admin_saveLesson: training_admin_saveLesson, training_admin_getAccess: training_admin_getAccess,
    training_admin_setAccessBulk: training_admin_setAccessBulk, training_admin_unlockQuiz: training_admin_unlockQuiz
  });
  add('changelog', { getChangeLogReport: getChangeLogReport });
  add('admin', {
    portal_listUsers: portal_listUsers, portal_createUser: portal_createUser, portal_setAccess: portal_setAccess,
    portal_resetPassword: portal_resetPassword, portal_setUserActive: portal_setUserActive
  });
  return all;
}

// ---------- Данные по разделам ----------

function portal_can_(section) {
  return !!portalActor_ && (portalActor_.admin || portalActor_.sections.indexOf(section) > -1);
}

/** getAppData нужен всем вкладкам, поэтому лишние для человека поля убираются здесь, на сервере. */
function portal_getAppData_(month) {
  const data = getAppData(month);
  const accounting = portal_can_('accounting');
  const team = portal_can_('team');
  if (accounting && team) return data;

  let keep = ['id', 'name', 'roleType', 'status', 'invoiceFrom', 'languages'];
  if (team || accounting) {
    keep = keep.concat(['company', 'country', 'address', 'accountNo', 'rate', 'rateType', 'rateKind', 'ratesHistory']);
  }
  if (team) keep = keep.concat(['email', 'emailWork', 'phone', 'whatsapp', 'telegram', 'emergency', 'files', 'isIssued']);
  if (accounting) {
    keep = keep.concat(['normHours', 'loggedHours', 'estimatedPayout', 'rateBreakdown', 'valsRate', 'companyHours', 'companyAmount', 'managerCommission',
      'isIssued', 'paymentDate', 'payoutId']);
  }
  const strip = function (op) {
    const out = {};
    keep.forEach(function (k) { if (op[k] !== undefined) out[k] = op[k]; });
    // Без сумм: по типам ставок страница определяет, кто активен.
    if (!out.ratesHistory) {
      out.ratesHistory = (op.ratesHistory || []).map(function (r) {
        return { startDate: r.startDate, rateType: r.rateType, rateKind: r.rateKind };
      });
    }
    return out;
  };
  data.allOperators = (data.allOperators || []).map(strip);
  data.operators = accounting ? (data.operators || []).map(strip) : [];
  if (!accounting) data.lockedCompanies = {};
  return data;
}

function portal_getCompanies_() {
  const details = portal_can_('companies');
  const rates = details || portal_can_('accounting');
  return getCompanies().map(function (c) {
    return { id: c.id, name: c.name, type: c.type, details: details ? c.details : '', valsRate: rates ? c.valsRate : 0 };
  });
}

function portal_getGuide() {
  portal_guard_();
  return HtmlService.createHtmlOutputFromFile('ManagerGuide').getContent();
}

// ---------- Управление входами (только admin) ----------

function portal_requireAdmin_() {
  portal_guard_();
  if (!portalActor_.admin) throw new Error('Это может делать только администратор.');
}

function portal_listUsers() {
  portal_requireAdmin_();
  return portal_readUsers_().map(function (u) {
    return { login: u.login, name: u.name, operatorId: u.operatorId, active: u.active, sections: u.sections, lastLoginAt: u.lastLoginAt };
  });
}

/** Создаёт вход для оператора. Возвращает пароль — это единственный раз, когда его видно. */
function portal_createUser(operatorId, login, sections) {
  portal_requireAdmin_();
  const access = portal_accessText_(sections);
  const l = portal_normLogin_(login);
  if (!/^[a-z0-9._-]{3,32}$/.test(l)) throw new Error('Логин: от 3 до 32 символов, латинские буквы, цифры, точка, дефис.');
  const op = findOperatorById_(operatorId);
  if (!op) throw new Error('Выберите оператора.');
  return portal_withLock_(function () {
    const users = portal_readUsers_();
    if (l === PORTAL_ADMIN_LOGIN_ || users.some(function (u) { return u.login === l; })) throw new Error('Логин «' + l + '» уже занят.');
    const own = users.filter(function (u) { return u.operatorId === op.id; })[0];
    if (own) throw new Error('У этого оператора уже есть вход: ' + own.login);
    const cred = portal_newPassword_();
    let sheet = getSS().getSheetByName(PORTAL_USERS_SHEET_);
    if (!sheet) {
      sheet = getSS().insertSheet(PORTAL_USERS_SHEET_);
      sheet.appendRow(PORTAL_USERS_HEADER_);
      sheet.setFrozenRows(1);
    }
    const row = sheet.getLastRow() + 1;
    if (row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    sheet.getRange(row, 1, 1, PORTAL_USERS_HEADER_.length).setNumberFormat('@')
      .setValues([[l, op.name, op.id, 'TRUE', cred.hash, cred.salt, portal_now_(), '', access]]);
    return { login: l, password: cred.password };
  });
}

/** Новый пароль. Все открытые сессии этого человека сразу перестают работать. */
function portal_resetPassword(login) {
  portal_requireAdmin_();
  return portal_withLock_(function () {
    const u = portal_findUser_(login);
    const cred = portal_newPassword_();
    getSS().getSheetByName(PORTAL_USERS_SHEET_).getRange(u.row, 5, 1, 2).setNumberFormat('@').setValues([[cred.hash, cred.salt]]);
    return { login: u.login, password: cred.password };
  });
}

function portal_setUserActive(login, active) {
  portal_requireAdmin_();
  return portal_withLock_(function () {
    const u = portal_findUser_(login);
    getSS().getSheetByName(PORTAL_USERS_SHEET_).getRange(u.row, 4).setNumberFormat('@').setValue(active ? 'TRUE' : 'FALSE');
    return true;
  });
}

/** sections: список разделов; все = полный доступ. Действует сразу, входить заново не нужно. */
function portal_setAccess(login, sections) {
  portal_requireAdmin_();
  const access = portal_accessText_(sections);
  return portal_withLock_(function () {
    const u = portal_findUser_(login);
    getSS().getSheetByName(PORTAL_USERS_SHEET_).getRange(u.row, 9).setNumberFormat('@').setValue(access);
    return true;
  });
}

function portal_accessText_(sections) {
  const list = PORTAL_SECTIONS_.filter(function (s) { return Array.isArray(sections) && sections.indexOf(s) > -1; });
  if (!list.length) throw new Error('Выберите полный доступ или хотя бы один раздел.');
  return list.length === PORTAL_SECTIONS_.length ? 'ALL' : list.join(', ');
}

function portal_parseAccess_(text) {
  const parts = String(text || '').toLowerCase().split(',').map(function (s) { return s.trim(); });
  return parts.indexOf('all') > -1 ? PORTAL_SECTIONS_.slice() : PORTAL_SECTIONS_.filter(function (s) { return parts.indexOf(s) > -1; });
}

function portal_findUser_(login) {
  const l = portal_normLogin_(login);
  const u = portal_readUsers_().filter(function (x) { return x.login === l; })[0];
  if (!u) throw new Error('Вход не найден: ' + l);
  return u;
}

function portal_withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const res = fn();
    SpreadsheetApp.flush();
    return res;
  } finally {
    lock.releaseLock();
  }
}

// ---------- Проверка пароля и сессии ----------

function portal_normLogin_(login) {
  return String(login || '').trim().toLowerCase();
}

function portal_now_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss');
}

function portal_publicUser_(user) {
  return { login: user.login, name: user.name, admin: user.admin, sections: user.sections };
}

/** Порядок столбцов фиксирован: см. PORTAL_USERS_HEADER_. */
function portal_readUsers_() {
  const sheet = getSS().getSheetByName(PORTAL_USERS_SHEET_);
  if (!sheet) return [];
  return sheet.getDataRange().getValues().map(function (r, i) {
    return {
      row: i + 1, login: portal_normLogin_(r[0]), name: String(r[1] || '').trim(), operatorId: String(r[2] || '').trim(),
      active: String(r[3]).trim().toUpperCase() === 'TRUE', hash: String(r[4] || ''), salt: String(r[5] || ''),
      lastLoginAt: r[7] instanceof Date ? Utilities.formatDate(r[7], Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm:ss') : String(r[7] || ''),
      sections: portal_parseAccess_(r[8]), admin: false
    };
  }).slice(1).filter(function (u) { return u.login; });
}

/** Действующий пользователь с полем secret, от которого зависит сессия, или null. */
function portal_activeUser_(login) {
  if (login === PORTAL_ADMIN_LOGIN_) {
    const pass = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '';
    return pass ? { login: login, name: 'Admin', admin: true, sections: PORTAL_SECTIONS_.slice(), secret: pass } : null;
  }
  const u = portal_readUsers_().filter(function (x) { return x.login === login; })[0];
  if (!u || !u.active || !u.hash) return null;
  u.secret = u.hash;
  return u;
}

function portal_checkPassword_(login, password) {
  const l = portal_normLogin_(login);
  const cache = CacheService.getScriptCache();
  const failKey = 'portal_fail_' + l.slice(0, 40);
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= PORTAL_MAX_FAILS_) throw new Error('Слишком много попыток. Подождите 10 минут.');

  const user = portal_activeUser_(l);
  const given = String(password || '').trim();
  const ok = !!user && !!given && (user.admin
    ? portal_hmac_('admin', given) === portal_hmac_('admin', user.secret.trim())
    : portal_hmac_(user.salt, given) === user.hash);
  if (!ok) {
    cache.put(failKey, String(fails + 1), PORTAL_FAILS_WINDOW_SECONDS_);
    Utilities.sleep(1000);
    return null;
  }
  if (!user.admin) getSS().getSheetByName(PORTAL_USERS_SHEET_).getRange(user.row, 8).setNumberFormat('@').setValue(portal_now_());
  return user;
}

/** Токен: логин|срок|отпечаток пароля + подпись. Смена пароля или отключение входа сразу его гасит. */
function portal_makeToken_(user) {
  const body = [user.login, Date.now() + PORTAL_SESSION_HOURS_ * 3600 * 1000, portal_hmac_('session', user.secret).slice(0, 16)].join('|');
  return body + '|' + portal_hmac_('token', body);
}

function portal_userFromToken_(token) {
  const p = String(token || '').split('|');
  if (p.length !== 4) return null;
  if (portal_hmac_('token', p.slice(0, 3).join('|')) !== p[3]) return null;
  if (!(Number(p[1]) > Date.now())) return null;
  const user = portal_activeUser_(p[0]);
  return user && portal_hmac_('session', user.secret).slice(0, 16) === p[2] ? user : null;
}

function portal_newPassword_() {
  // 12 символов без похожих друг на друга (0/o, 1/l/i): 31^12, перебором не подобрать.
  const abc = '23456789abcdefghjkmnpqrstuvwxyz';
  let s = '';
  while (s.length < 12) {
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid()).forEach(function (b) {
      const v = b & 255;
      if (v < 248 && s.length < 12) s += abc.charAt(v % 31);
    });
  }
  const password = s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  const salt = Utilities.getUuid();
  return { password: password, salt: salt, hash: portal_hmac_(salt, password) };
}

function portal_hmac_(purpose, text) {
  return Utilities.computeHmacSha256Signature(purpose + ':' + text, portal_secret_(), Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

let portalSecretCache_ = '';

function portal_secret_() {
  if (portalSecretCache_) return portalSecretCache_;
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty('PORTAL_SESSION_SECRET');
  if (!s) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      s = props.getProperty('PORTAL_SESSION_SECRET');
      if (!s) {
        s = Utilities.getUuid() + Utilities.getUuid();
        props.setProperty('PORTAL_SESSION_SECRET', s);
      }
    } finally {
      lock.releaseLock();
    }
  }
  portalSecretCache_ = s;
  return s;
}

// Проверка доступа mini app: node tools/test-miniapp-access.mjs
// Запускает настоящий код apps-script/*.gs на поддельной таблице с вымышленными людьми. В сеть не ходит.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BOT_TOKEN = '123:TEST';

/** initData так, как его подписывает Telegram. */
export function sign(user, { token = BOT_TOKEN, ageHours = 0 } = {}) {
  const f = { auth_date: String(Math.floor(Date.now() / 1000 - ageHours * 3600)), query_id: 'q1', user: JSON.stringify(user) };
  const text = Object.keys(f).sort().map(k => `${k}=${f[k]}`).join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  return new URLSearchParams({ ...f, hash: crypto.createHmac('sha256', key).update(text).digest('hex') }).toString();
}

function makeSheet(name, rows) {
  const at = (r, c) => { while (rows.length < r) rows.push([]); while (rows[r - 1].length < c) rows[r - 1].push(''); };
  return {
    rows, getName: () => name, getLastRow: () => rows.length, getLastColumn: () => Math.max(...rows.map(r => r.length)),
    getMaxRows: () => 1000, setFrozenRows() {}, appendRow: r => rows.push([...r]),
    getDataRange: () => ({ getValues: () => rows.map(r => [...r]) }),
    getRange(r, c, h = 1, w = 1) {
      const range = {
        getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (rows[r - 1 + i] || [])[c - 1 + j] ?? '')),
        getValue: () => (rows[r - 1] || [])[c - 1] ?? '',
        setValue(v) { at(r, c); rows[r - 1][c - 1] = v; return range; },
        setValues(vs) { vs.forEach((row, i) => row.forEach((v, j) => { at(r + i, c + j); rows[r - 1 + i][c - 1 + j] = v; })); return range; },
        setNumberFormat: () => range
      };
      return range;
    }
  };
}

export function makeServer() {
  const month = new Date().toISOString().slice(0, 7);
  const sheets = {
    Operators: [['ID', 'ФИО', 'Email', 'Telegram', 'Status', 'roleType'],
      ['1', 'Anna Test', 'anna@example.com', '1001', 'Active', 'operator'],
      ['2', 'Boris Test', 'boris@example.com', '@boris_t', 'Active', 'operator'],
      ['9', 'Maria Boss', 'maria@example.com', '9009', 'Active', 'manager']],
    Operator_Rates: [['RateID', 'OperatorID', 'StartDate', 'RateAmount', 'RateType'],
      ['R1', '1', '2026-01-01', 1000, 'Coordinator'], ['R2', '2', '2026-01-01', 2000, 'Coordinator']],
    Rate_Types: [['Name', 'Kind', 'Active', 'Order'], ['Coordinator', 'working', 'TRUE', 1]],
    Work_Logs: [['LogID', 'OperatorID', 'Month', 'Date', 'Hours', 'Note']],
    TimeOff_Requests: [['RequestID', 'OperatorID', 'Month', 'Date', 'Hours', 'Note', 'Status', 'Decision', 'ManagerComment', 'CreatedAt', 'ResolvedAt', 'OperatorTgId', 'chat_id', 'message_id'],
      ['REQ-B', '2', month, `${month}-15`, 0, '', 'New', 'Pending', '', '', '', '', '', '']],
    Tickets_News: [['ID', 'GroupId', 'Type', 'CreatedAt', 'AuthorId', 'AuthorName', 'OperatorId', 'OperatorName', 'Title', 'Body', 'Status', 'LastActor', 'UpdatedAt', 'TgChatId', 'TgMessageId'],
      ['TKT-A', 'TKT-A', 'ticket', '2026-12-01', '1', 'Anna Test', '1', 'Anna Test', 'Anna ticket', 'a', 'open', 'operator', '2026-12-01', '', ''],
      ['TKT-B', 'TKT-B', 'ticket', '2026-12-01', '2', 'Boris Test', '2', 'Boris Test', 'Boris ticket', 'secret-b', 'open', 'operator', '2026-12-01', '', ''],
      ['NWS-1-01', 'NWS-1', 'news', '2026-12-01', '9', 'Maria Boss', '1', 'Anna Test', 'News', 'n', 'open', 'manager', '2026-12-01', '', ''],
      ['NWS-1-02', 'NWS-1', 'news', '2026-12-01', '9', 'Maria Boss', '2', 'Boris Test', 'News', 'n', 'open', 'manager', '2026-12-01', '', '']],
    Ticket_Messages: [['MessageId', 'ItemId', 'Type', 'SenderRole', 'SenderId', 'SenderName', 'Text', 'CreatedAt']],
    Companies: [['CompanyID', 'CompanyName', 'Details', 'Type', 'ValsRate']],
    Payouts: [['PayoutID']], PayoutItems: [['ItemID']]
  };
  const tables = Object.fromEntries(Object.entries(sheets).map(([n, r]) => [n, makeSheet(n, r)]));
  const ss = { getSheetByName: n => tables[n] || null, insertSheet: n => (tables[n] = makeSheet(n, [])), getSheets: () => Object.values(tables) };
  const bytes = v => typeof v === 'string' ? Buffer.from(v) : Buffer.from(v.map(b => b & 255));
  const cache = new Map();
  const props = { SPREADSHEET_ID: 'x', TELEGRAM_BOT_TOKEN: BOT_TOKEN, WEB_APP_URL: 'https://app.example', ADMIN_PASSWORD: 'p' };
  const telegram = [];
  const webhook = { url: 'https://script.google.com/macros/s/PROD/exec', max_connections: 40, pending_update_count: 0 };
  const page = { setTitle: () => page, addMetaTag: () => page, setXFrameOptionsMode: () => page, portalPage: true };
  const ctx = vm.createContext({
    console, Logger: { log() {} },
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty(k, v) { props[k] = v; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    Session: { getScriptTimeZone: () => 'UTC' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
    HtmlService: { XFrameOptionsMode: {}, createTemplateFromFile: () => ({ evaluate: () => page }) },
    UrlFetchApp: { fetch(url, o) { const body = JSON.parse(o.payload);
      if (url.endsWith('/getWebhookInfo')) return { getContentText: () => JSON.stringify({ ok: true, result: webhook }) };
      if (url.endsWith('/setWebhook')) { Object.assign(webhook, body); return { getContentText: () => '{"ok":true}' }; }
      telegram.push({ ...body, url }); return { getContentText: () => '{"ok":true,"result":{"message_id":5}}' }; } },
    Utilities: {
      Charset: { UTF_8: 'utf8' }, getUuid: () => crypto.randomUUID(), sleep() {},
      newBlob: t => ({ getBytes: () => [...Buffer.from(t)] }),
      computeHmacSha256Signature: (v, k) => [...crypto.createHmac('sha256', bytes(k)).update(bytes(v)).digest()].map(b => b > 127 ? b - 256 : b),
      formatDate(d, _tz, f) {
        const iso = new Date(d).toISOString();
        return f.replace('yyyy', iso.slice(0, 4)).replace('MM', iso.slice(5, 7)).replace('dd', iso.slice(8, 10))
          .replace('HH', iso.slice(11, 13)).replace('mm', iso.slice(14, 16)).replace('ss', iso.slice(17, 19));
      }
    }
  });
  const dir = path.join(root, 'apps-script');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.gs'));
  vm.runInContext(files.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n;\n'), ctx);
  return {
    month, sheets, telegram, props, webhook,
    run: name => vm.runInContext(`${name}()`, ctx),
    call(name, ...args) { ctx.__a = args; return vm.runInContext(`${name}(...__a)`, ctx); },
    post(body, parameter = {}) { ctx.__e = { parameter, postData: { contents: JSON.stringify(body) } }; return JSON.parse(vm.runInContext('doPost(__e)', ctx).text); },
    get(parameter) { ctx.__e = { parameter }; const r = vm.runInContext('doGet(__e)', ctx); return r.portalPage ? 'PORTAL_PAGE' : JSON.parse(r.text); }
  };
}

function run() {
  const anna = sign({ id: 1001, first_name: 'Anna' });
  const boris = sign({ id: 2002, first_name: 'Boris', username: 'Boris_T' });
  const boss = sign({ id: 9009, first_name: 'Maria' });
  const stranger = sign({ id: 5555, first_name: 'X', username: 'nobody' });
  const actions = ['app_getData', 'app_getTicket', 'submitTimeOffRequest', 'cancelTimeOffRequest', 'createTicket', 'replyTicketOrNews', 'closeTicketOrNews'];
  let n = 0;
  const test = (name, fn) => { fn(makeServer()); n++; console.log('ok  ' + name); };

  test('GET больше не отдаёт данные', s => {
    for (const p of [{ tgId: '1001' }, { operatorId: '1' }, { tgUsername: 'boris_t' }, { action: 'getTicket', ticketId: 'TKT-A' }]) {
      const r = s.get(p);
      assert.equal(r.authorized, false); assert.equal(r.item, null); assert.equal(r.operator, undefined);
    }
    assert.equal(s.get({}), 'PORTAL_PAGE');
    assert.equal(s.get({ ticketId: 'TKT-A' }), 'PORTAL_PAGE');
  });
  test('без верной подписи отказ во всех действиях, таблица не меняется', s => {
    const tampered = anna.replace('1001', '2002');
    const bad = { нет: undefined, пусто: '', чужойТокен: sign({ id: 1001 }, { token: '9:EVIL' }), подмена: tampered, старая: sign({ id: 1001 }, { ageHours: 200 }), посторонний: stranger };
    const before = JSON.stringify(s.sheets);
    for (const initData of Object.values(bad)) for (const action of actions) {
      const r = s.post({ action, initData, tgId: '1001', operatorId: '1', ticketId: 'TKT-A', itemId: 'TKT-A', requestId: 'REQ-B', title: 't', body: 'b', text: 't', days: [{ date: `${s.month}-10`, hours: 0 }] });
      assert.equal(r.ok, false); assert.ok(r.error); assert.equal(r.operator, undefined); assert.equal(r.item, undefined);
    }
    assert.equal(JSON.stringify(s.sheets), before); assert.equal(s.telegram.length, 0);
  });
  test('оператор видит только себя, даже с чужим operatorId и tgId', s => {
    const r = s.post({ action: 'app_getData', initData: anna, operatorId: '2', tgId: '9009', month: s.month });
    assert.equal(r.authorized, true); assert.equal(r.operator.id, '1'); assert.equal(r.viewer.roleType, 'operator');
    assert.deepEqual(r.tickets.map(t => t.id), ['TKT-A']); assert.deepEqual(r.news.map(t => t.id), ['NWS-1-01']);
    assert.ok(!JSON.stringify(r).includes('Boris'));
  });
  test('вход по @username из подписи', s => assert.equal(s.post({ action: 'app_getData', initData: boris }).operator.id, '2'));
  test('чужой тикет нельзя открыть, ответить, закрыть', s => {
    const before = JSON.stringify(s.sheets);
    for (const b of [{ action: 'app_getTicket', ticketId: 'TKT-B' }, { action: 'replyTicketOrNews', itemId: 'TKT-B', text: 'x', senderRole: 'manager' }, { action: 'closeTicketOrNews', itemId: 'TKT-B', actorRole: 'manager' }]) {
      const r = s.post({ initData: anna, ...b });
      assert.equal(r.error, 'Ticket not found'); assert.ok(!JSON.stringify(r).includes('secret-b'));
    }
    assert.equal(JSON.stringify(s.sheets), before);
  });
  test('новость: оператор не видит других получателей, менеджер видит', s => {
    assert.equal(s.post({ action: 'app_getTicket', initData: anna, ticketId: 'NWS-1-01' }).item.groupRecipients, undefined);
    assert.equal(s.post({ action: 'app_getTicket', initData: boss, ticketId: 'NWS-1-01' }).item.groupRecipients.length, 2);
  });
  test('ответ пишется от имени того, кто в подписи', s => {
    assert.equal(s.post({ action: 'replyTicketOrNews', initData: anna, itemId: 'TKT-A', text: 'hi', senderRole: 'manager', senderId: '9', senderName: 'Maria Boss' }).success, true);
    assert.deepEqual(s.sheets.Ticket_Messages.at(-1).slice(3, 7), ['operator', '1', 'Anna Test', 'hi']);
    assert.equal(s.post({ action: 'replyTicketOrNews', initData: boss, itemId: 'TKT-A', text: 'yo', closeAfter: true }).status, 'closed');
    assert.deepEqual(s.sheets.Ticket_Messages.at(-1).slice(3, 7), ['manager', '9', 'Maria Boss', 'yo']);
    assert.equal(s.post({ action: 'closeTicketOrNews', initData: boris, itemId: 'TKT-B' }).status, 'closed');
  });
  test('тикет и отгул создаются на себя, чужую заявку не отменить', s => {
    assert.equal(s.post({ action: 'createTicket', initData: anna, tgId: '9009', operatorId: '2', title: 't', body: 'b' }).success, true);
    assert.equal(s.sheets.Tickets_News.at(-1)[6], '1');
    const r = s.post({ action: 'submitTimeOffRequest', initData: anna, tgId: '9009', tgUsername: 'boris_t', days: [{ date: `${s.month}-10`, hours: 0 }] });
    assert.equal(r.success, true); assert.equal(s.sheets.TimeOff_Requests.at(-1)[1], '1');
    assert.equal(s.post({ action: 'cancelTimeOffRequest', initData: anna, requestId: 'REQ-B' }).error, 'Access denied');
    assert.equal(s.post({ action: 'cancelTimeOffRequest', initData: anna, requestId: r.requestId }).success, true);
  });
  test('менеджер открывает календарь оператора по кнопке из бота', s => {
    const r = s.post({ action: 'app_getData', initData: boss, operatorId: '2' });
    assert.equal(r.operator.id, '2'); assert.equal(r.viewer.id, '9'); assert.equal(r.viewer.roleType, 'manager');
  });
  const press = (action, from) => ({ update_id: 1, callback_query: { id: 'c', from, data: `${action}:REQ-B`, message: { message_id: 3, chat: { id: 9009 }, text: 'x' } } });
  test('команда бота без верного секрета отклоняется', s => {
    const before = JSON.stringify(s.sheets);
    assert.equal(s.post(press('approve', { id: 9009 })).error, 'Forbidden'); // секрета ещё нет в настройках
    s.run('botWebhook_install');
    for (const p of [{}, { hook: '' }, { hook: 'guess' }, { hook: s.props.BOT_WEBHOOK_SECRET.slice(1) }]) {
      for (const body of [press('approve', { id: 9009 }), { message: { text: 'hi' } }]) assert.equal(s.post(body, p).error, 'Forbidden');
    }
    assert.equal(JSON.stringify(s.sheets), before); assert.equal(s.telegram.length, 0);
  });
  test('с секретом отгул одобряет только менеджер', s => {
    s.run('botWebhook_install');
    const hook = new URL(s.webhook.url).searchParams.get('hook');
    assert.ok(hook.length >= 64); assert.equal(s.webhook.max_connections, 40);
    for (const from of [undefined, { id: 1001 }, { id: 5555, username: 'nobody' }]) {
      s.post(press('approve', from), { hook });
      assert.equal(s.sheets.TimeOff_Requests[1][7], 'Pending');
    }
    assert.equal(s.post(press('approve', { id: 9009 }), { hook }).ok, true);
    assert.equal(s.sheets.TimeOff_Requests[1][7], 'Approved');
  });
  test('повторная установка не меняет секрет', s => {
    s.run('botWebhook_install'); const url = s.webhook.url;
    s.run('botWebhook_install'); assert.equal(s.webhook.url, url);
  });
  console.log(`\nПройдено: ${n}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) run();

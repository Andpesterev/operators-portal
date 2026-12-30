// Проверка счетов компаниям: node tools/test-company-invoice.mjs
// Настоящий код apps-script/*.gs и функции из Index.html на поддельной таблице с вымышленными людьми. В сеть не ходит.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { makeServer } from './test-miniapp-access.mjs';

const MONTH = '2026-12'; // 23 рабочих дня = 184 часа
const s = makeServer();
const fill = (name, rows) => s.sheets[name].splice(0, Infinity, ...rows);
fill('Operators', [['ID', 'ФИО', 'Email', 'Telegram', 'Company', 'Status', 'roleType'],
  ['1', 'Уволен 16-го', '', '', 'Acme', 'Active', 'operator'],
  ['2', 'Полный месяц', '', '', 'Acme', 'Active', 'operator'],
  ['3', 'Пришёл 16-го', '', '', 'Acme', 'Active', 'operator'],
  ['4', 'Без компании', '', '', '', 'Active', 'operator'],
  ['5', 'Уволен раньше', '', '', 'Acme', 'Active', 'operator'],
  ['6', 'День отгула', '', '', 'Acme', 'Active', 'operator']]);
fill('Operator_Rates', [['RateID', 'OperatorID', 'StartDate', 'RateAmount', 'RateType'],
  ['a', '1', '2026-11-01', 1000, 'Тренинг'], ['b', '1', '2026-12-22', 0, 'Terminated'],
  ['c', '2', '2026-01-01', 1500, 'Coordinator'], ['d', '3', '2026-12-16', 1500, 'Coordinator'],
  ['e', '4', '2026-01-01', 1500, 'Coordinator'],
  ['f', '5', '2026-01-01', 1500, 'Coordinator'], ['g', '5', '2026-10-01', 0, 'Terminated'],
  ['h', '6', '2026-01-01', 1500, 'Coordinator']]);
fill('Rate_Types', [['Name', 'Kind', 'Active', 'Order'], ['Coordinator', 'working', 'TRUE', 1],
  ['Тренинг', 'training', 'TRUE', 2], ['Terminated', 'terminated', 'TRUE', 3]]);
fill('Companies', [['CompanyID', 'CompanyName', 'Details', 'Type', 'ValsRate'], ['C1', 'Acme', '', 'Invoice To', 2500]]);
fill('Work_Logs', [['LogID', 'OperatorID', 'Month', 'Date', 'Hours', 'Note'], ['L1', '6', MONTH, '2026-12-10', 0, 'отгул']]);
s.run('portal_setSystemActor_');

const data = s.call('getAppData', MONTH);
const op = id => data.operators.find(o => o.id === id);
const sums = id => [op(id).companyHours, op(id).companyAmount, op(id).managerCommission];

assert.deepEqual(sums('1'), [120, 1630.43, 978.26]); // пример Андрея: 652.17 оператору
assert.equal(op('1').estimatedPayout, 652.17);
assert.deepEqual(sums('2'), [184, 2500, 1000]);
assert.deepEqual(sums('3'), [96, 1304.35, 521.74]);
assert.deepEqual(sums('6'), [176, 2391.3, 956.52]);
assert.equal(op('5'), undefined);
console.log('ok  суммы по операторам');

// Экран
const html = fs.readFileSync(new URL('../apps-script/Index.html', import.meta.url), 'utf8');
const fn = name => { const i = html.indexOf(`    function ${name}(`); assert.ok(i > -1, name); return html.slice(i, html.indexOf('\n    }\n', i) + 6); };
const els = { managerInvoicesCard: { style: {} }, managerInvoicesContainer: {} };
let sent;
const chain = { withSuccessHandler: () => chain, withFailureHandler: () => chain, issueInvoice: p => { sent = p; } };
const ui = vm.createContext({ document: { getElementById: id => els[id] }, window: {}, managerInvoicesState: {}, currentEditingMonth: MONTH,
  currentOperators: data.operators, portalRun: () => chain });
vm.runInContext(['companyInvoiceLine_', 'renderManagerInvoicesSection', 'issueManagerInvoice'].map(fn).join('\n'), ui);
ui.op1 = op('1');
const line = vm.runInContext('companyInvoiceLine_("Acme", op1)', ui);
assert.ok(line.includes('1630.43$') && line.includes('+978.26$'), line);
vm.runInContext('renderManagerInvoicesSection(currentOperators); issueManagerInvoice("Acme")', ui);
const TOTAL = 7826.08, COMMISSION = 3456.52;
assert.ok(els.managerInvoicesContainer.innerHTML.includes(`>${TOTAL} $`), els.managerInvoicesContainer.innerHTML);
assert.ok(els.managerInvoicesContainer.innerHTML.includes(`>${COMMISSION} $`), els.managerInvoicesContainer.innerHTML);
console.log('ok  экран');

// Выпущенный инвойс совпадает с экраном: и с позициями со страницы, и когда их собирает сервер
fill('Payouts', [['PayoutID', 'PayeeName', 'Month', 'PaymentDate', 'TotalAmount', 'FileID', 'FileUrl', 'x']]);
for (const payload of [sent, { ...sent, items: [] }]) {
  assert.equal(s.call('issueInvoice', JSON.parse(JSON.stringify(payload))).success, true);
  assert.equal(s.sheets.Payouts.at(-1)[4], TOTAL);
  assert.deepEqual(s.sheets.PayoutItems.slice(-4).map(r => r[6]), [1630.43, 2500, 1304.35, 2391.3]);
}
assert.equal(s.sheets.PayoutItems.length, 9);
console.log('ok  инвойс');

const SS_ID = '';
const INVOICE_TEMPLATE_ID = 'УКАЖИТЕ_ЗДЕСЬ_ID_ШАБЛОНА_GOOGLE_DOC';

let ssCache_ = null;

/** Основная таблица. Открывается один раз за запуск: повторный openById заметно тормозит mini app. */
function getSS() {
  if (ssCache_) return ssCache_;
  const props = PropertiesService.getScriptProperties();
  const id = (props.getProperty('SPREADSHEET_ID') || SS_ID || '').trim();
  ssCache_ = SpreadsheetApp.openById(id);
  return ssCache_;
}

function normalizeMonth(monthStr) {
  if (!monthStr) return '';
  monthStr = String(monthStr).trim();
  if (/^\d{4}-\d{2}$/.test(monthStr)) return monthStr;
  try {
    let d = new Date(monthStr);
    if (!isNaN(d.getTime())) {
      let y = d.getFullYear();
      let m = String(d.getMonth() + 1).padStart(2, '0');
      return `${y}-${m}`;
    }
  } catch (e) {}
  return monthStr;
}

function getWorkingDaysCountInMonth(monthStr) {
  const norm = normalizeMonth(monthStr);
  if (!norm) return 22;
  let parts = norm.split('-');
  let year = parseInt(parts[0], 10);
  let month = parseInt(parts[1], 10);
  let count = 0;
  let daysInMonth = new Date(year, month, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    let d = new Date(year, month - 1, day);
    let dayOfWeek = d.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) count++;
  }
  return count;
}
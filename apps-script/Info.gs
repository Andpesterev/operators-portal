/**
 * Раздел «ℹ️ Info» в mini app: список документов (PDF и др.) из папки Google Drive.
 *
 * Менеджер просто кладёт файлы в папку. Порядок — по числу в начале имени
 * («01 Контакты.pdf», «02 Больницы.pdf»), число и расширение в списке не показываются.
 * Подпапка первого уровня = группа в списке (её имя тоже можно начинать с номера).
 *
 * Список отдаётся только человеку из листа Operators, которого сервер узнал по
 * подписи Telegram (та же проверка, что у обучения: training_verifyInitData_).
 * Сами файлы открываются по ссылке Drive, поэтому у них должен быть доступ
 * «Все, у кого есть ссылка — просмотр».
 *
 * Папка: Script Property INFO_FOLDER_ID, если задана, иначе INFO_DEFAULT_FOLDER_ID ниже.
 * Действие из doPost (TimeOff.gs): {action: 'info_list', initData}.
 */

const INFO_DEFAULT_FOLDER_ID = '1FNu3xd6ne7SDNkKEQKfACWZ91NXYpdI6';
const INFO_CACHE_KEY = 'info_docs_v1';
const INFO_CACHE_SECONDS = 600;

function info_handleRequest(body) {
  try {
    const tg = training_verifyInitData_(body && body.initData);
    training_resolveUser_(tg); // бросит ошибку, если человека нет в Operators или он неактивен
    const action = String((body && body.action) || '');
    if (action === 'info_list') return { ok: true, groups: info_listDocs_() };
    return { ok: false, error: 'Unknown action' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function info_folderId_() {
  const prop = (PropertiesService.getScriptProperties().getProperty('INFO_FOLDER_ID') || '').trim();
  return prop || INFO_DEFAULT_FOLDER_ID;
}

/** [{title, docs: [{title, url, type, updated}]}], первая группа — файлы из корня папки (title ''). */
function info_listDocs_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(INFO_CACHE_KEY);
  if (cached) return JSON.parse(cached);

  const root = DriveApp.getFolderById(info_folderId_());
  const groups = [{ title: '', order: -1, docs: info_filesOf_(root) }];

  const sub = root.getFolders();
  while (sub.hasNext()) {
    const f = sub.next();
    const parsed = info_parseName_(f.getName(), false);
    groups.push({ title: parsed.title, order: parsed.order, docs: info_filesOf_(f) });
  }

  const result = groups
    .filter(function (g) { return g.docs.length; })
    .sort(function (a, b) { return a.order - b.order || a.title.localeCompare(b.title); })
    .map(function (g) { return { title: g.title, docs: g.docs }; });

  try { cache.put(INFO_CACHE_KEY, JSON.stringify(result), INFO_CACHE_SECONDS); } catch (e) { /* слишком большой список — без кэша */ }
  return result;
}

function info_filesOf_(folder) {
  const list = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const file = it.next();
    if (file.isTrashed()) continue;
    const parsed = info_parseName_(file.getName(), true);
    list.push({
      title: parsed.title,
      order: parsed.order,
      url: 'https://drive.google.com/file/d/' + file.getId() + '/view',
      type: info_typeOf_(file.getMimeType()),
      updated: Utilities.formatDate(file.getLastUpdated(), Session.getScriptTimeZone(), 'yyyy-MM-dd')
    });
  }
  list.sort(function (a, b) { return a.order - b.order || a.title.localeCompare(b.title); });
  return list.map(function (d) { return { title: d.title, url: d.url, type: d.type, updated: d.updated }; });
}

/** «01 Контакты.pdf» → {order: 1, title: 'Контакты'}; без номера order = 9999. */
function info_parseName_(name, stripExt) {
  let s = String(name || '').trim();
  if (stripExt) s = s.replace(/\.[A-Za-z0-9]{2,5}$/, '');
  const m = s.match(/^(\d+)[\s._)\-]+(.*)$/);
  return m ? { order: Number(m[1]), title: m[2].trim() || s } : { order: 9999, title: s };
}

function info_typeOf_(mime) {
  if (mime === MimeType.PDF) return 'pdf';
  if (/image\//.test(mime)) return 'image';
  if (mime === MimeType.GOOGLE_DOCS) return 'doc';
  if (mime === MimeType.GOOGLE_SHEETS) return 'sheet';
  return 'file';
}

/** Запустить вручную в редакторе, чтобы сразу показать новые файлы (иначе обновится сам за 10 минут). */
function info_clearCache() {
  CacheService.getScriptCache().remove(INFO_CACHE_KEY);
  Logger.log(JSON.stringify(info_listDocs_(), null, 2));
}

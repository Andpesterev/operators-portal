/**
 * Training module — lesson management for the manager portal (tab "Обучение").
 * Called from TrainingDashboard.html via google.script.run, the same way the portal calls getOperators() etc.
 *
 *   training_admin_listLessons()      — all lessons, drafts included, plus the list of modules
 *   training_admin_saveLesson(lesson) — adds a new lesson (empty id) or updates an existing one by LessonId
 *   training_admin_getAccess()        — operators, courses and who is assigned to which course
 *   training_admin_setAccess(operatorId, course, on) — assign / unassign a course
 *   training_admin_unlockQuiz(tgId, lessonId, name)  — give a person new quiz attempts
 *
 * Writes only to the Training_Lessons sheet, by header names. Lessons are never deleted here:
 * set Status = draft to hide a lesson.
 */

const TRAINING_LESSON_TYPES = ['video', 'audio', 'text', 'pdf', 'external'];
const TRAINING_LESSON_CHECKS = ['confirm', 'quiz'];
const TRAINING_LESSON_STATUSES = ['draft', 'published'];

function training_admin_listLessons() {
  portal_guard_();
  const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.LESSONS);
  const lessons = data.rows
    .filter(function (r) { return String(r.LessonId || '').trim(); })
    .map(function (r) {
      return {
        id: String(r.LessonId).trim(),
        course: String(r.Course || '').trim() || TRAINING_DEFAULT_COURSE,
        module: String(r.Module || '').trim(),
        moduleOrder: Number(r.ModuleOrder) || 0,
        order: Number(r.LessonOrder) || 0,
        title: String(r.Title || '').trim(),
        type: String(r.Type || 'external').trim().toLowerCase(),
        url: String(r.Url || '').trim(),
        durationMin: Number(r.DurationMin) || 0,
        required: training_bool_(r.Required, true),
        check: String(r.Check || 'confirm').trim().toLowerCase(),
        status: String(r.Status || 'draft').trim().toLowerCase(),
        description: String(r.Description || '')
      };
    })
    .sort(function (a, b) { return a.course.localeCompare(b.course) || (a.moduleOrder - b.moduleOrder) || (a.order - b.order); });

  const courses = [];
  lessons.forEach(function (l) { if (courses.indexOf(l.course) === -1) courses.push(l.course); });

  const modules = [];
  const seen = {};
  lessons.forEach(function (l) {
    if (l.module && !seen[l.module]) {
      seen[l.module] = true;
      modules.push({ name: l.module, course: l.course, order: l.moduleOrder, lessons: 0 });
    }
    if (l.module) modules.filter(function (m) { return m.name === l.module; })[0].lessons++;
  });

  return { lessons: lessons, modules: modules, courses: courses };
}

function training_admin_saveLesson(input) {
  portal_guard_();
  const l = input || {};
  const title = String(l.title || '').trim();
  const module = String(l.module || '').trim();
  const course = String(l.course || '').trim() || TRAINING_DEFAULT_COURSE;
  const url = String(l.url || '').trim();
  const type = String(l.type || '').trim().toLowerCase();
  const check = String(l.check || 'confirm').trim().toLowerCase();
  const status = String(l.status || 'draft').trim().toLowerCase();

  if (!title) throw new Error('Укажите название урока.');
  if (!module) throw new Error('Укажите модуль.');
  if (TRAINING_LESSON_TYPES.indexOf(type) === -1) throw new Error('Неизвестный тип урока: ' + type);
  if (TRAINING_LESSON_CHECKS.indexOf(check) === -1) throw new Error('Неизвестный вид проверки: ' + check);
  if (TRAINING_LESSON_STATUSES.indexOf(status) === -1) throw new Error('Неизвестный статус: ' + status);
  if (url && !/^https:\/\//i.test(url)) throw new Error('Ссылка должна начинаться с https://');
  if (!url && type !== 'text') throw new Error('Для этого типа урока нужна ссылка на материал.');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.LESSONS);
    training_requireColumns_(data, ['Course']);
    const headers = data.headers;
    let id = String(l.id || '').trim();
    let existing = null;
    if (id) {
      existing = data.rows.filter(function (r) { return String(r.LessonId).trim() === id; })[0] || null;
      if (!existing) throw new Error('Урок ' + id + ' не найден. Обновите список.');
    } else {
      id = training_admin_newId_(data.rows);
    }

    const obj = Object.assign({}, existing || {}, {
      LessonId: id,
      Course: course,
      Module: module,
      ModuleOrder: Number(l.moduleOrder) || 1,
      LessonOrder: Number(l.order) || 1,
      Title: title,
      Type: type,
      Url: url,
      DurationMin: Number(l.durationMin) || '',
      Required: l.required === false ? false : true,
      Check: check,
      CompleteRule: (existing && existing.CompleteRule) || 'button',
      Status: status,
      Description: String(l.description || '')
    });

    const row = training_rowFromObject_(headers, obj);
    if (existing) {
      data.sheet.getRange(existing._row, 1, 1, headers.length).setValues([row]);
    } else {
      data.sheet.appendRow(row);
    }

    training_clearCache();
    return { ok: true, id: id };
  } finally {
    lock.releaseLock();
  }
}

/** Next free id like L-001, L-002 … (keeps existing ids such as DEMO-1 untouched). */
function training_admin_newId_(rows) {
  let max = 0;
  rows.forEach(function (r) {
    const m = /^L-(\d+)$/.exec(String(r.LessonId || '').trim());
    if (m) max = Math.max(max, Number(m[1]));
  });
  return 'L-' + String(max + 1).padStart(3, '0');
}

/* ------------------------------------------------------------------ access to courses */

function training_admin_getAccess() {
  portal_guard_();
  const lessonsData = training_readSheet_(training_getSS_(), TRAINING_SHEETS.LESSONS);
  const courses = [];
  lessonsData.rows.forEach(function (r) {
    if (!String(r.LessonId || '').trim()) return;
    const c = String(r.Course || '').trim() || TRAINING_DEFAULT_COURSE;
    if (courses.indexOf(c) === -1) courses.push(c);
  });
  courses.sort();

  const map = training_getAssignmentsMap_();
  const operators = training_readOperators_()
    .filter(function (o) { return o.role === 'operator'; })
    .map(function (o) {
      return { id: o.operatorId, name: o.name || o.operatorId, active: o.active, hasTelegram: !!o.hasTelegram,
        courses: Object.keys(map[o.operatorId] || {}) };
    })
    .filter(function (o) { return o.id && (o.active || o.courses.length); })
    .sort(function (a, b) { return a.name.localeCompare(b.name); });

  return { courses: courses, operators: operators };
}

function training_admin_setAccess(operatorId, course, on) {
  portal_guard_();
  operatorId = String(operatorId || '').trim();
  course = String(course || '').trim();
  if (!operatorId || !course) throw new Error('operatorId and course are required');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.ASSIGNMENTS);
    const matches = data.rows.filter(function (r) {
      return String(r.OperatorId).trim() === operatorId && String(r.Course).trim() === course;
    });
    if (on && !matches.length) {
      const op = training_readOperators_().filter(function (o) { return o.operatorId === operatorId; })[0];
      data.sheet.appendRow(training_rowFromObject_(data.headers, {
        OperatorId: operatorId, OperatorName: op ? op.name : '', Course: course, AssignedAt: training_now_()
      }));
    }
    if (!on && matches.length) {
      // Delete from the bottom so row numbers stay valid. Progress and quiz results are kept.
      matches.map(function (r) { return r._row; }).sort(function (a, b) { return b - a; })
        .forEach(function (row) { data.sheet.deleteRow(row); });
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

/**
 * Assigns (on = true) or removes (on = false) several courses for several operators in one call.
 * Rows are added in one batch; removal deletes rows from the bottom. Progress and quiz results are kept.
 */
function training_admin_setAccessBulk(operatorIds, courses, on) {
  portal_guard_();
  const ids = (operatorIds || []).map(function (x) { return String(x || '').trim(); }).filter(String);
  const list = (courses || []).map(function (x) { return String(x || '').trim(); }).filter(String);
  if (!ids.length || !list.length) throw new Error('Выберите людей и курс');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.ASSIGNMENTS);
    const has = {};
    data.rows.forEach(function (r) {
      const key = String(r.OperatorId).trim() + '|' + String(r.Course).trim();
      (has[key] = has[key] || []).push(r._row);
    });
    let added = 0, removed = 0;
    if (on) {
      const names = {};
      training_readOperators_().forEach(function (o) { names[o.operatorId] = o.name; });
      const now = training_now_();
      const newRows = [];
      ids.forEach(function (id) {
        list.forEach(function (c) {
          if (has[id + '|' + c]) return;
          has[id + '|' + c] = [0];
          newRows.push(training_rowFromObject_(data.headers, { OperatorId: id, OperatorName: names[id] || '', Course: c, AssignedAt: now }));
        });
      });
      if (newRows.length) {
        data.sheet.getRange(data.sheet.getLastRow() + 1, 1, newRows.length, data.headers.length).setValues(newRows);
        added = newRows.length;
      }
    } else {
      const rows = [];
      ids.forEach(function (id) {
        list.forEach(function (c) { (has[id + '|' + c] || []).forEach(function (r) { if (r) rows.push(r); }); });
      });
      rows.sort(function (a, b) { return b - a; }).forEach(function (r) { data.sheet.deleteRow(r); });
      removed = rows.length;
    }
    return { ok: true, added: added, removed: removed };
  } finally {
    lock.releaseLock();
  }
}

/** Adds an "unlock" row to Training_QuizResults: attempts are counted again from zero after it. */
function training_admin_unlockQuiz(tgId, lessonId, personName) {
  portal_guard_();
  tgId = String(tgId || '').trim();
  lessonId = String(lessonId || '').trim();
  if (!tgId || !lessonId) throw new Error('tgId and lessonId are required');
  const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.QUIZ_RESULTS);
  data.sheet.appendRow(training_rowFromObject_(data.headers, {
    ResultId: 'UNLOCK-' + new Date().getTime(), TgId: tgId, PersonName: String(personName || ''),
    Scope: 'unlock', ScopeId: lessonId, Score: '', Attempt: '', Passed: '', Wrong: '', CreatedAt: training_now_()
  }));
  return { ok: true };
}

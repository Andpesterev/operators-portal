/**
 * Training module — API for the Telegram page (training.html).
 *
 * Entry point: training_handleRequest(body) where body = {action, initData, ...}.
 * It is called from the existing doPost (TimeOff.gs) through a one-line patch, see README.
 * Actions:
 *   training_getMyCourse                         — my courses, modules, lessons and progress
 *   training_openLesson     {lessonId}           — mark lesson as opened
 *   training_completeLesson {lessonId}           — "I have studied it" (lessons without a quiz)
 *   training_getQuiz        {lessonId}           — quiz questions, shuffled, WITHOUT correct answers
 *   training_submitQuiz     {lessonId, answers}  — answers = {questionId: 'A'|'B'|'C'|'D'}; the server grades
 *
 * Courses: every lesson has a Course (empty = "General"). An operator sees only the courses assigned
 * to them in Training_Assignments. Managers and admins see every course (to preview it).
 * Inside a course, modules open one after another.
 */

function training_handleRequest(body) {
  try {
    const tg = training_verifyInitData_(body && body.initData);
    const user = training_resolveUser_(tg);
    return training_dispatch_(String(body.action || ''), body, user);
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/** Separated from auth so training_selfTest() can call it from the editor without Telegram. */
function training_dispatch_(action, body, user) {
  switch (action) {
    case 'training_getMyCourse':
      return { ok: true, me: training_publicUser_(user), course: training_buildCourse_(user) };
    case 'training_openLesson':
      return training_markLesson_(user, String(body.lessonId || ''), 'open');
    case 'training_completeLesson':
      return training_markLesson_(user, String(body.lessonId || ''), 'button');
    case 'training_getQuiz':
      return training_getQuiz_(user, String(body.lessonId || ''));
    case 'training_submitQuiz':
      return training_submitQuiz_(user, String(body.lessonId || ''), body.answers || {});
    default:
      return { ok: false, error: 'Unknown training action: ' + action };
  }
}

function training_publicUser_(user) {
  return { name: user.name, role: user.role };
}

/* ------------------------------------------------------------------ lessons & courses */

/** Published lessons, cached for 5 minutes. Saving a lesson in the portal clears the cache. */
function training_getLessons_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(TRAINING_CACHE_KEY_LESSONS);
  if (cached) return JSON.parse(cached);

  const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.LESSONS);
  const quizCount = training_quizCountByLesson_();
  const lessons = data.rows
    .filter(function (r) { return String(r.LessonId || '').trim() && String(r.Status || '').trim().toLowerCase() === 'published'; })
    .map(function (r) {
      const url = String(r.Url || '').trim();
      const id = String(r.LessonId).trim();
      let check = String(r.Check || 'confirm').trim().toLowerCase();
      if (check === 'quiz' && !quizCount[id]) check = 'confirm'; // quiz lesson without questions: close with the button
      return {
        id: id,
        course: String(r.Course || '').trim() || TRAINING_DEFAULT_COURSE,
        module: String(r.Module || 'General').trim(),
        moduleOrder: Number(r.ModuleOrder) || 0,
        order: Number(r.LessonOrder) || 0,
        title: String(r.Title || '').trim(),
        type: String(r.Type || 'external').trim().toLowerCase(),
        url: /^https:\/\//i.test(url) ? url : '',
        durationMin: Number(r.DurationMin) || 0,
        required: training_bool_(r.Required, true),
        check: check,
        questions: quizCount[id] || 0,
        description: String(r.Description || '').trim()
      };
    })
    .sort(function (a, b) { return (a.moduleOrder - b.moduleOrder) || (a.order - b.order); });

  try { cache.put(TRAINING_CACHE_KEY_LESSONS, JSON.stringify(lessons), 300); } catch (e) { /* too big for cache: fine */ }
  return lessons;
}

function training_quizCountByLesson_() {
  const map = {};
  if (!training_getSS_().getSheetByName(TRAINING_SHEETS.QUIZ)) return map;
  training_readSheet_(training_getSS_(), TRAINING_SHEETS.QUIZ).rows.forEach(function (r) {
    const id = String(r.LessonId || '').trim();
    if (id && String(r.Question || '').trim()) map[id] = (map[id] || 0) + 1;
  });
  return map;
}

/** {operatorId: {courseName: true}} from Training_Assignments. */
function training_getAssignmentsMap_() {
  const map = {};
  if (!training_getSS_().getSheetByName(TRAINING_SHEETS.ASSIGNMENTS)) return map;
  training_readSheet_(training_getSS_(), TRAINING_SHEETS.ASSIGNMENTS).rows.forEach(function (r) {
    const op = String(r.OperatorId || '').trim();
    const course = String(r.Course || '').trim();
    if (!op || !course) return;
    (map[op] = map[op] || {})[course] = true;
  });
  return map;
}

/** Progress rows of one person keyed by LessonId. */
function training_getProgressMap_(tgId, progressData) {
  const data = progressData || training_readSheet_(training_getSS_(), TRAINING_SHEETS.PROGRESS);
  const map = {};
  data.rows.forEach(function (r) {
    if (String(r.TgId).trim() === String(tgId)) map[String(r.LessonId).trim()] = r;
  });
  return map;
}

/**
 * person = {tgId, operatorId, role}. ctx (optional, used by the dashboard) = {progressData, assignments, onlyCourse}.
 * Returns {courses:[{name, modules, total, done, completed}], total, done}.
 */
function training_buildCourse_(person, ctx) {
  ctx = ctx || {};
  const lessons = training_getLessons_();
  const progress = training_getProgressMap_(person.tgId || '__none__', ctx.progressData);
  const assignments = ctx.assignments || training_getAssignmentsMap_();
  const seesAll = person.role === 'manager' || person.role === 'admin';
  const mine = assignments[person.operatorId] || {};

  const courses = [];
  const byCourse = {};
  lessons.forEach(function (l) {
    if (ctx.onlyCourse && l.course !== ctx.onlyCourse) return;
    if (!ctx.onlyCourse && !seesAll && !mine[l.course]) return;

    let c = byCourse[l.course];
    if (!c) { c = byCourse[l.course] = { name: l.course, modules: [], _m: {} }; courses.push(c); }
    let m = c._m[l.module];
    if (!m) { m = c._m[l.module] = { name: l.module, order: l.moduleOrder, lessons: [] }; c.modules.push(m); }

    const p = progress[l.id];
    m.lessons.push({
      id: l.id, title: l.title, type: l.type, url: l.url, durationMin: l.durationMin,
      required: l.required, check: l.check, questions: l.questions, description: l.description,
      score: p && p.Method === 'quiz' ? Number(p.Percent) || 0 : null,
      status: p && p.CompletedAt ? 'done' : (p && p.OpenedAt ? 'opened' : 'new')
    });
  });

  let total = 0, done = 0;
  courses.forEach(function (c) {
    delete c._m;
    // A module opens when every required lesson of all earlier modules of the same course is done.
    let previousDone = true;
    c.total = 0; c.done = 0;
    c.modules.forEach(function (m) {
      m.locked = !previousDone;
      const req = m.lessons.filter(function (l) { return l.required; });
      m.total = req.length;
      m.done = req.filter(function (l) { return l.status === 'done'; }).length;
      m.completed = m.done === m.total;
      c.total += m.total; c.done += m.done;
      if (m.locked) m.lessons.forEach(function (l) { l.url = ''; });
      previousDone = previousDone && m.completed;
    });
    c.completed = c.total > 0 && c.done === c.total;
    total += c.total; done += c.done;
  });

  return { courses: courses, total: total, done: done };
}

function training_findLessonForUser_(user, lessonId) {
  const course = training_buildCourse_(user);
  for (let k = 0; k < course.courses.length; k++) {
    const c = course.courses[k];
    for (let i = 0; i < c.modules.length; i++) {
      const m = c.modules[i];
      for (let j = 0; j < m.lessons.length; j++) {
        if (m.lessons[j].id === lessonId) return { course: c, module: m, lesson: m.lessons[j] };
      }
    }
  }
  return null;
}

/** mode: 'open' | 'button'. */
function training_markLesson_(user, lessonId, mode) {
  if (!lessonId) return { ok: false, error: 'lessonId is required' };
  const found = training_findLessonForUser_(user, lessonId);
  if (!found) return { ok: false, error: 'Lesson not found or not assigned to you.' };
  if (found.module.locked) return { ok: false, error: 'This module is locked. Finish the previous one first.' };
  if (mode === 'button' && found.lesson.check === 'quiz') return { ok: false, error: 'Pass the quiz to complete this lesson.' };

  training_writeProgress_(user, lessonId, mode);
  return { ok: true, course: training_buildCourse_(user) };
}

/** mode: 'open' | 'button' | {quiz: score}. One row per person + lesson in Training_Progress. */
function training_writeProgress_(user, lessonId, mode) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const data = training_readSheet_(training_getSS_(), TRAINING_SHEETS.PROGRESS);
    const headers = data.headers;
    const now = training_now_();
    let existing = null;
    for (let i = 0; i < data.rows.length; i++) {
      const r = data.rows[i];
      if (String(r.TgId).trim() === user.tgId && String(r.LessonId).trim() === lessonId) { existing = r; break; }
    }

    const obj = existing ? Object.assign({}, existing) : {
      TgId: user.tgId, Username: user.username, PersonName: user.name, LessonId: lessonId,
      OpenedAt: '', Percent: '', CompletedAt: '', Method: '', UpdatedAt: ''
    };
    if (!obj.OpenedAt) obj.OpenedAt = now;
    if (mode === 'button' && !obj.CompletedAt) {
      obj.CompletedAt = now; obj.Percent = 100; obj.Method = 'button';
    }
    if (mode && mode.quiz !== undefined && !obj.CompletedAt) {
      obj.CompletedAt = now; obj.Percent = mode.quiz; obj.Method = 'quiz';
    }
    obj.PersonName = user.name;
    obj.Username = user.username;
    obj.UpdatedAt = now;

    const row = training_rowFromObject_(headers, obj);
    if (existing) data.sheet.getRange(existing._row, 1, 1, headers.length).setValues([row]);
    else data.sheet.appendRow(row);
  } finally {
    lock.releaseLock();
  }
}

/* ------------------------------------------------------------------ quiz */

function training_getQuestions_(lessonId) {
  return training_readSheet_(training_getSS_(), TRAINING_SHEETS.QUIZ).rows
    .filter(function (r) { return String(r.LessonId || '').trim() === lessonId && String(r.Question || '').trim(); })
    .map(function (r, i) {
      return {
        id: String(r.QuestionId || '').trim() || (lessonId + '-' + (i + 1)),
        question: String(r.Question).trim(),
        options: ['A', 'B', 'C', 'D']
          .map(function (k) { return { key: k, text: String(r[k] === undefined ? '' : r[k]).trim() }; })
          .filter(function (o) { return o.text; }),
        correct: String(r.Correct || '').trim().toUpperCase(),
        explanation: String(r.Explanation || '').trim()
      };
    });
}

/** Attempts of one person on one lesson quiz since the last manager unlock (a row with Scope "unlock"). */
function training_quizAttempts_(tgId, lessonId, resultsData) {
  const rows = (resultsData || training_readSheet_(training_getSS_(), TRAINING_SHEETS.QUIZ_RESULTS)).rows
    .filter(function (r) { return String(r.TgId).trim() === String(tgId) && String(r.ScopeId).trim() === lessonId; });
  let used = 0, best = null, total = 0;
  rows.forEach(function (r) {
    const scope = String(r.Scope || '').trim();
    if (scope === 'unlock') { used = 0; return; }
    if (scope !== 'lesson') return;
    used++; total++;
    const s = Number(r.Score) || 0;
    if (best === null || s > best) best = s;
  });
  return { used: used, best: best, total: total };
}

function training_shuffle_(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function training_checkQuizAccess_(user, lessonId) {
  const found = training_findLessonForUser_(user, lessonId);
  if (!found) throw new Error('Lesson not found or not assigned to you.');
  if (found.module.locked) throw new Error('This module is locked. Finish the previous one first.');
  if (found.lesson.check !== 'quiz') throw new Error('This lesson has no quiz.');
  return found;
}

function training_getQuiz_(user, lessonId) {
  try {
    const found = training_checkQuizAccess_(user, lessonId);
    const att = training_quizAttempts_(user.tgId, lessonId);
    const max = training_quizMaxAttempts_();
    const base = {
      ok: true, lessonId: lessonId, title: found.lesson.title,
      passPercent: training_quizPassPercent_(), maxAttempts: max,
      attemptsUsed: att.used, attemptsLeft: Math.max(0, max - att.used),
      passed: found.lesson.status === 'done', bestScore: att.best
    };
    if (base.passed || base.attemptsLeft === 0) return Object.assign(base, { questions: [] });

    const questions = training_shuffle_(training_getQuestions_(lessonId)).map(function (q) {
      return { id: q.id, question: q.question, options: training_shuffle_(q.options) }; // no correct answer here
    });
    return Object.assign(base, { questions: questions });
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function training_submitQuiz_(user, lessonId, answers) {
  try {
    const found = training_checkQuizAccess_(user, lessonId);
    if (found.lesson.status === 'done') return { ok: false, error: 'You have already passed this quiz.' };

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    let result;
    try {
      const resultsData = training_readSheet_(training_getSS_(), TRAINING_SHEETS.QUIZ_RESULTS);
      training_requireColumns_(resultsData, ['PersonName', 'Passed', 'Wrong']);
      const att = training_quizAttempts_(user.tgId, lessonId, resultsData);
      const max = training_quizMaxAttempts_();
      if (att.used >= max) return { ok: false, error: 'No attempts left. Ask your manager to unlock the quiz.' };

      const questions = training_getQuestions_(lessonId);
      if (!questions.length) return { ok: false, error: 'This quiz has no questions yet.' };

      const wrong = [];
      const details = questions.map(function (q) {
        const given = String(answers[q.id] || '').trim().toUpperCase();
        const correct = given !== '' && given === q.correct;
        if (!correct) wrong.push(q.id);
        return { id: q.id, question: q.question, correct: correct, explanation: q.explanation };
      });
      const score = Math.round((questions.length - wrong.length) * 100 / questions.length);
      const passed = score >= training_quizPassPercent_();
      const attempt = att.used + 1;

      resultsData.sheet.appendRow(training_rowFromObject_(resultsData.headers, {
        ResultId: 'QR-' + new Date().getTime() + '-' + Math.floor(Math.random() * 1000),
        TgId: user.tgId, PersonName: user.name, Scope: 'lesson', ScopeId: lessonId,
        Score: score, Passed: passed, Attempt: att.total + 1, Wrong: wrong.join(','), CreatedAt: training_now_()
      }));

      result = {
        ok: true, score: score, passed: passed, passPercent: training_quizPassPercent_(),
        attempt: attempt, attemptsLeft: passed ? 0 : Math.max(0, max - attempt), details: details
      };
    } finally {
      lock.releaseLock();
    }

    training_writeProgress_(user, lessonId, result.passed ? { quiz: result.score } : 'open');
    result.course = training_buildCourse_(user);
    return result;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

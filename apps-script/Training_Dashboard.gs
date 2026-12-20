/**
 * Training module — manager dashboard data for the manager portal (Index.html → tab "Обучение").
 * Called from TrainingDashboard.html via google.script.run.training_getDashboard().
 *
 * The manager portal is already behind ADMIN_PASSWORD in doGet; this function follows the same model
 * as the existing portal functions (getOperators, getCompanies, …) that the portal calls the same way.
 *
 * Rows = assignments from Training_Assignments (one row per operator + course).
 * Nobody appears in the dashboard until a manager assigns them a course in the "Доступ к курсам" block.
 */

function training_getDashboard() {
  const ss = training_getSS_();
  const progressData = training_readSheet_(ss, TRAINING_SHEETS.PROGRESS);
  const resultsData = training_readSheet_(ss, TRAINING_SHEETS.QUIZ_RESULTS);
  const assignmentsData = training_readSheet_(ss, TRAINING_SHEETS.ASSIGNMENTS);
  const assignments = training_getAssignmentsMap_();
  const lessons = training_getLessons_();
  const operators = training_readOperators_();
  const maxAttempts = training_quizMaxAttempts_();

  // Last activity and numeric Telegram ID per person, from Progress (it stores both TgId and Username).
  const lastByTg = {};
  const tgByUsername = {};
  progressData.rows.forEach(function (r) {
    const id = String(r.TgId || '').trim();
    if (!id) return;
    const upd = training_ts_(r.UpdatedAt);
    if (!lastByTg[id] || upd > lastByTg[id]) lastByTg[id] = upd;
    const u = String(r.Username || '').trim().toLowerCase();
    if (u) tgByUsername[u] = id;
  });

  const opById = {};
  operators.forEach(function (o) { opById[o.operatorId] = o; });

  const nowMs = Date.now();
  const rows = [];
  assignmentsData.rows.forEach(function (a) {
    const opId = String(a.OperatorId || '').trim();
    const courseName = String(a.Course || '').trim();
    if (!opId || !courseName) return;
    const op = opById[opId];
    const tgId = op ? (op.tgId || tgByUsername[op.username] || '') : '';

    const built = training_buildCourse_({ tgId: tgId, operatorId: opId, role: 'operator' },
      { progressData: progressData, assignments: assignments, onlyCourse: courseName });
    const c = built.courses[0] || { modules: [], total: 0, done: 0, completed: false };
    const current = c.modules.filter(function (m) { return !m.locked && !m.completed; })[0];

    const lockedQuizzes = [];
    c.modules.forEach(function (m) {
      m.lessons.forEach(function (l) {
        if (l.check !== 'quiz' || l.status === 'done' || !tgId) return;
        const att = training_quizAttempts_(tgId, l.id, resultsData);
        if (att.used >= maxAttempts) lockedQuizzes.push({ lessonId: l.id, title: l.title, best: att.best });
      });
    });

    const last = tgId ? (lastByTg[tgId] || '') : '';
    const lastMs = last ? new Date(last.replace(' ', 'T')).getTime() : 0;
    rows.push({
      operatorId: opId,
      tgId: tgId,
      name: op ? op.name : (String(a.OperatorName || '') || opId),
      inactive: !op || !op.active,
      noTelegram: !tgId && !(op && op.username),
      course: courseName,
      done: c.done,
      total: c.total,
      percent: c.total ? Math.round(c.done * 100 / c.total) : 0,
      currentModule: c.completed ? 'Завершено' : (current ? current.name : ''),
      lastActivity: last,
      idleDays: lastMs ? Math.floor((nowMs - lastMs) / 86400000) : null,
      lockedQuizzes: lockedQuizzes,
      state: c.completed ? 'finished' : (last ? 'in_progress' : 'not_started')
    });
  });
  rows.sort(function (a, b) { return a.course.localeCompare(b.course) || a.percent - b.percent || a.name.localeCompare(b.name); });

  // Per lesson: opened / completed, and quiz attempts / average score / passed.
  const stats = {};
  lessons.forEach(function (l) {
    stats[l.id] = { id: l.id, course: l.course, module: l.module, title: l.title, check: l.check,
      opened: 0, completed: 0, attempts: 0, scoreSum: 0, passed: 0 };
  });
  progressData.rows.forEach(function (r) {
    const st = stats[String(r.LessonId || '').trim()];
    if (!st) return;
    if (r.OpenedAt) st.opened++;
    if (r.CompletedAt) st.completed++;
  });
  const wrongCount = {};
  resultsData.rows.forEach(function (r) {
    if (String(r.Scope || '').trim() !== 'lesson') return;
    const st = stats[String(r.ScopeId || '').trim()];
    if (st) {
      st.attempts++;
      st.scoreSum += Number(r.Score) || 0;
      if (training_bool_(r.Passed, false)) st.passed++;
    }
    String(r.Wrong || '').split(',').forEach(function (q) {
      q = q.trim();
      if (q) wrongCount[q] = (wrongCount[q] || 0) + 1;
    });
  });
  const lessonRows = lessons.map(function (l) {
    const st = stats[l.id];
    return {
      id: st.id, course: st.course, module: st.module, title: st.title, check: st.check,
      opened: st.opened, completed: st.completed, attempts: st.attempts,
      avgScore: st.attempts ? Math.round(st.scoreSum / st.attempts) : null, passed: st.passed
    };
  });

  // Questions answered wrong most often.
  const qText = {};
  training_readSheet_(ss, TRAINING_SHEETS.QUIZ).rows.forEach(function (r) {
    qText[String(r.QuestionId || '').trim()] = { lessonId: String(r.LessonId || '').trim(), text: String(r.Question || '') };
  });
  const hardQuestions = Object.keys(wrongCount)
    .map(function (id) { return { id: id, wrong: wrongCount[id], lessonId: qText[id] ? qText[id].lessonId : '', text: qText[id] ? qText[id].text : id }; })
    .sort(function (a, b) { return b.wrong - a.wrong; })
    .slice(0, 8);

  return {
    generatedAt: training_now_(),
    maxAttempts: maxAttempts,
    passPercent: training_quizPassPercent_(),
    summary: {
      people: rows.length,
      finished: rows.filter(function (r) { return r.state === 'finished'; }).length,
      inProgress: rows.filter(function (r) { return r.state === 'in_progress'; }).length,
      notStarted: rows.filter(function (r) { return r.state === 'not_started'; }).length,
      lessons: lessons.length
    },
    people: rows,
    lessons: lessonRows,
    hardQuestions: hardQuestions
  };
}

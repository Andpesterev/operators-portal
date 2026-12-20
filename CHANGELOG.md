# CHANGELOG

Формат: дата · модуль · что изменено · кто · версия развёртывания. Свежие записи сверху.
Каждая запись перечисляет файлы, которые нужно заменить целиком. Готовые файлы лежат в этой же папке (`apps-script/`, `cloudflare/`).

---

### 2026-12-20 · портал · языки операторов · Claude · версия: HEAD (проверка через /dev)
- Новый столбец **`Languages`** в листе `Operators`, последним после `roleType` (W). Значение `RU, ES, EN` через запятую, всегда в этом порядке. Столбец создаётся сам при первом сохранении оператора.
- Форма оператора: три галочки Русский / Испанский / Английский.
- Вкладки «Учет» и «Команда»: цветные метки RU / ES / EN рядом с именем, фильтр-кнопки RU / ES / EN над списком (несколько сразу = у оператора должны быть все выбранные языки). Счётчики и суммы на «Учете» считаются по отфильтрованным.
- `saveOperator` по-прежнему пишет колонки A–V (старая особенность: C и N–T перезаписываются пустыми, не исправлялась). Языки пишутся отдельной ячейкой и только если их прислала форма, поэтому столбец W не затирается.
- Файлы: `apps-script/Operators.gs` (новый в репозитории, это ваш `Operators` + функции языков), `apps-script/Index.html`.

### 2026-12-20 · training · ВЫПУСК в рабочее @209 · версия 213 · Claude (с «да» Андрея, 19:35)
- Apps Script: новая версия из HEAD (курсы, тесты, «Доступ к курсам» с мультиселектом). На неё переключены рабочее **@209** и тестовое **@211**. Версия **213** (было: @209 на 209, @211 на 212). Проверено перед выпуском: вне обучения 213 совпадает с 209. Cloudflare: версия a0d9afc7-5489-4ebd-8a68-f811f9bdf652.
- Cloudflare: в `index.html` и `training.html` адрес API обучения заменён на рабочий @209 (`…AKfycbycxV1B…`).
- Откат: @209 обратно на версию 209 («Управление развёртываниями → Изменить»), Cloudflare — `wrangler rollback`.
- Файлы: `cloudflare/index.html`, `cloudflare/training.html`.

### 2026-12-20 · training · новый блок «Доступ к курсам» · Claude · версия: HEAD (проверка через /dev)
- В списке теперь все операторы из листа Operators, у которых есть ID. Раньше показывались только те, у кого заполнен Telegram. Кто без Telegram, помечен «нет Telegram»: курс ему назначить можно, но открыть обучение он сможет только после заполнения Telegram.
- Вместо таблицы с галочками: выбор людей галочками (поиск по имени, «Выбрать всех в списке», «показать неактивных»), выбор курса или «Все курсы», кнопки «Назначить» и «Снять». Сохраняется одним запросом (новая функция `training_admin_setAccessBulk`).
- Исправлено: «Средний балл» показывал `undefined%` у уроков без попыток, теперь «—».
- Файлы: `Training_Auth.gs`, `Training_Admin.gs`, `TrainingDashboard.html`.
- Mini app: кнопка «📚 Training» на главной показывается только тем, у кого есть хотя бы один курс (менеджеру всегда). Проверка идёт в тот же адрес, что и training.html (пока тестовое @211; при выпуске поменять в обоих файлах). Файл: `cloudflare/index.html`, выкладывается вместе с `training.html`.

### 2026-12-20 · training · курсы и тесты выложены в ТЕСТ · Claude (с разрешения Андрея)
- Apps Script: через clasp залиты только Training-файлы (`Training_Config`, `Training_Api`, `Training_Dashboard`, `Training_Admin`, `Training_Setup`, `TrainingDashboard.html`; `Training_Auth` не менялся). Создана **версия 212** «Training: courses and quizzes», на неё переключено только тестовое **@211**. Рабочее **@209 осталось на 209**. Бэкап до изменений: `operators_portal/backups/apps-script-20261220-102743`.
- Андрей запустил `training_setup` и `training_checkSetup`.
- Cloudflare (воркер operator-portal-app, версия `65f7accd-a60c-4f26-a744-b53556d0bbf7`): новый `training.html` (смотрит на тестовое @211), `index.html` залит без изменений. Тестовая страница: https://operator-portal-app.andpesterev.workers.dev/training. Откат: Cloudflare → Workers → operator-portal-app → Deployments или `wrangler rollback`.
- Выпуск: переключить @209 на 212 и поменять адрес API в `training.html` на @209 — только после «да» Андрея.

### 2026-12-20 · инфраструктура · Claude (с разрешения Андрея)
- На Mac настроены `clasp` 3.4 (Apps Script) и `wrangler` 4 (Cloudflare): папка `Documents/Personal Work/Val_Operators/operators_portal`, код проекта скачан в `apps-script/`.
- Включён Google Apps Script API.
- Заархивированы 163 старых развёртывания. Остались: **@209 «MiniApp with passwd»** (`…AKfycbycxV1B…`, рабочее: mini app, webhook бота, портал менеджера), **@211 «MiniAppWithTraining»** (`…AKfycbyh0Rnu…`, тестовое) и HEAD. Версий 167, старые теперь можно удалять вручную в «Истории проекта» (не трогать 209 и 211).
- Правило выпуска: новых развёртываний не создаём. Тест — «Изменить» у @211, выпуск — «Изменить» у @209 на ту же версию. Портал проверяем через `/dev`.

### 2026-12-19 · порядок работы · Claude
- Начиная с этой записи, каждое изменение отдаётся **целыми файлами** для замены, а не вставками. Каждое изменение записывается сюда.
- Собраны целые версии файлов, куда раньше нужны были вставки: `TimeOff.gs`, `Index.html` (портал), `index.html` (mini app). За основу взяты файлы, присланные 18.12, плюс вставки ниже. Других изменений в них нет.

### 2026-12-19 · training · курсы с назначением и тесты · Claude · версия: 212 (тест @211)
- Уроки сгруппированы в **курсы**: новый столбец `Course` в `Training_Lessons`, пустой курс = `General`.
- Новый лист `Training_Assignments` (OperatorId, OperatorName, Course, AssignedAt). Оператор видит в Telegram только назначенные курсы, менеджер видит все.
- В портале появился блок «Доступ к курсам» с галочками «оператор × курс». Дэшборд показывает только назначенных людей.
- **Тесты.** Вопросы из `Training_Quiz` перемешиваются, правильные ответы проверяет сервер. Урок засчитывается при 80%, даётся 2 попытки (Script Properties `TRAINING_QUIZ_PASS_PERCENT`, `TRAINING_QUIZ_MAX_ATTEMPTS`). Разблокировка из дэшборда: кнопка «Дать попытки».
- В `Training_QuizResults` добавлены столбцы `PersonName`, `Passed`, `Wrong`.
- В дэшборде появились средний балл и число попыток по урокам, блок «Сложные вопросы», в форме урока — поле «Курс».
- Файлы: `Training_Config.gs`, `Training_Api.gs`, `Training_Dashboard.gs`, `Training_Admin.gs`, `Training_Setup.gs`, `TrainingDashboard.html`, `training.html`. После замены один раз запустить `training_setup`.

### 2026-12-19 · training · контент Case Coordinator · Claude
- PDF «Case Coordinator Training» (28 стр.) разбит на 6 уроков CC-1…CC-6 в двух модулях, к ним 26 вопросов.
- Файлы импорта: `../content/case_coordinator_lessons.csv`, `../content/case_coordinator_quiz.csv`, проверочный список `../content/case_coordinator_review.md`. Андрей импортировал их в таблицу.

### 2026-12-19 · training · форма уроков в портале · Claude
- Блок «Управление уроками» во вкладке «Обучение»: добавление и правка уроков, статус черновик/опубликован. Удаления нет, урок скрывается переводом в черновик.
- Файлы: новый `Training_Admin.gs`, `TrainingDashboard.html`.

### 2026-12-19 · training · установка · Андрей
- Установлено в рабочий проект, страница обучения в Telegram работает через **тестовое** развёртывание.
- Cloudflare Worker `operator-portal-app` отдаёт статические файлы: `index.html` и `training.html` загружаются вместе, одной папкой.

### 2026-12-18 · training · версия 1: листы, страница обучения, дэшборд · Claude
- Новые листы в основной таблице: `Training_Lessons`, `Training_Quiz`, `Training_Progress`, `Training_QuizResults` (создаёт `training_setup`).
- Страница `training.html` для Telegram: модули по порядку, отметки «открыл / изучил». Вход проверяется по подписи Telegram (initData, HMAC), человек ищется в Operators по столбцу Telegram.
- Вкладка «🎓 Обучение» в менеджерском портале: сводка, таблица сотрудников, статистика по урокам.
- Вставки в существующие файлы (теперь они уже в целых файлах в этой папке):
  - `TimeOff.gs` → `doPost`: запросы с `action`, начинающимся на `training_`, передаются в `training_handleRequest` (4 строки перед `Unknown action`).
  - `Index.html` портала: 5-я вкладка «🎓 Обучение» и подключение `TrainingDashboard` перед `</body>`.
  - `index.html` mini app: ссылка «📚 Training» под вкладками.
- Новые функции с префиксом `training_`, существующие функции не менялись.
- Файлы: `Training_Config.gs`, `Training_Auth.gs`, `Training_Api.gs`, `Training_Dashboard.gs`, `Training_Setup.gs`, `TrainingDashboard.html`, `training.html`.

### 2026-12-18 · исходное состояние
- Apps Script: Codigo, Config, MonthLogs, Operators, Payouts, PortalApi, Tickets, TimeOff (.gs) + Index.html портала. Mini app `index.html` на Cloudflare.
- Найденные, но **не исправленные** по решению Андрея баги: см. разбор кода (saveOperator стирает часть колонок Operators, mini app не проверяет initData, escapeHtml ничего не экранирует, сдвиг колонок в Payouts).

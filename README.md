# Operators Portal — модуль обучения

Описание модуля обучения: как он устроен, какие файлы куда загружать, какие листы использует. Что и когда менялось, смотрите в [CHANGELOG.md](CHANGELOG.md).

## Как устроено

- **Обучаемый** открывает в Telegram mini app ссылку «📚 Training», и открывается страница `training.html`. На ней назначенные ему курсы, модули по порядку и уроки. Урок закрывается кнопкой «I have studied it» или тестом. Человек определяется по подписи Telegram и столбцу Telegram в листе Operators.
- **Менеджер** работает во вкладке «🎓 Обучение» менеджерского портала. Там сводка и таблица сотрудников, доступ к курсам (галочки), статистика уроков и тестов, сложные вопросы, добавление и правка уроков.
- Всё работает в том же проекте Apps Script и в той же Google Таблице. Нужны Script Properties `SPREADSHEET_ID` и `TELEGRAM_BOT_TOKEN`, они уже есть.

## Файлы в этой папке и куда их загружать

Каждый файл загружается **целиком**, заменяя старый. Имена в Apps Script указаны без расширения там, где редактор его не показывает.

| Файл | Куда | Новый или изменённый |
|---|---|---|
| `apps-script/Training_Config.gs` | Apps Script, скрипт `Training_Config` | новый (модуль обучения) |
| `apps-script/Training_Auth.gs` | Apps Script, `Training_Auth` | новый |
| `apps-script/Training_Api.gs` | Apps Script, `Training_Api` | новый |
| `apps-script/Training_Dashboard.gs` | Apps Script, `Training_Dashboard` | новый |
| `apps-script/Training_Admin.gs` | Apps Script, `Training_Admin` | новый |
| `apps-script/Training_Setup.gs` | Apps Script, `Training_Setup` | новый |
| `apps-script/TrainingDashboard.html` | Apps Script, HTML-файл `TrainingDashboard` | новый |
| `apps-script/TimeOff.gs` | Apps Script, `TimeOff` | ваш файл + 4 строки для обучения в `doPost` |
| `apps-script/Index.html` | Apps Script, HTML-файл `Index` | ваш файл + вкладка «Обучение» и подключение `TrainingDashboard` + языки операторов |
| `apps-script/Operators.gs` | Apps Script, `Operators` | ваш файл + языки операторов (столбец `Languages`) |
| `cloudflare/index.html` | Cloudflare, вместе с `training.html` | ваш mini app + ссылка «📚 Training» |
| `cloudflare/training.html` | Cloudflare, вместе с `index.html` | новый |

Остальные файлы проекта (Codigo, Config, MonthLogs, Payouts, PortalApi, Tickets) не меняются.

## Языки операторов

- В листе `Operators` столбец **`Languages`** стоит последним, после `roleType` (столбец W). Значение: коды через запятую в постоянном порядке, `RU, ES, EN`. Можно править руками, портал понимает и `ru, en`, и слова «Русский, English».
- Если столбца нет, его создаёт первое сохранение оператора в портале. `saveOperator` пишет только колонки A–V, а `Languages` обновляет отдельно и только из формы оператора.
- В форме оператора три галочки: Русский, Испанский, Английский.
- На вкладках «Учет» и «Команда» рядом с именем цветные метки: RU синяя, ES оранжевая, EN фиолетовая, «— яз.», если языки не указаны.
- Над списками кнопки-фильтры RU, ES, EN. Можно нажать несколько: остаются операторы, у которых есть все выбранные языки (ES + EN = говорят на обоих, все три = трёхъязычные). Фильтр общий для обеих вкладок, счётчики «Всего / Выпущено / Оплачено» и суммы считаются по видимым.

`TimeOff.gs`, `Index.html` и mini app `index.html` собраны из версий, которые вы прислали 18.12. Если вы правили их после этого не только вставками для обучения, пришлите текущие версии, и я пересоберу.

## Установка или обновление

1. **Копия на всякий случай:** запомните номер текущей версии в «Управление развёртываниями».
2. В Apps Script замените содержимое файлов из `apps-script/`. Если какого-то ещё нет, создайте его («+» → Скрипт или HTML, имя без расширения).
3. Выберите функцию `training_setup` → «Выполнить». Она ничего не удаляет, только создаёт недостающие листы и столбцы. Затем запустите `training_checkSetup`: все строки журнала должны начинаться с `OK`.
4. **Проверка портала:** откройте `/dev?pass=ВАШ_ПАРОЛЬ` в браузере, вкладка «🎓 Обучение».
5. **Проверка Telegram:** «Управление развёртываниями» → тестовое развёртывание → изменить → «Новая версия». `training.html` смотрит на тестовый адрес. Загрузите на Cloudflare оба файла из `cloudflare/` **одной папкой** («New deployment» → перетащить папку): каждая загрузка заменяет весь сайт.
6. **Выпуск:** когда всё работает, обновите **рабочее** развёртывание до новой версии. В `training.html` замените `TRAINING_API_URL` на рабочий адрес `/exec` (тот же, что `API_URL` в `index.html`) и снова загрузите оба файла.
7. Допишите номер версии в верхнюю запись CHANGELOG.

Служебные функции, которые запускаются вручную в редакторе:
- `training_setup` — создаёт или дополняет листы `Training_*`;
- `training_checkSetup` — проверяет настройки, листы, столбцы Operators и токен бота, ничего не меняет;
- `training_selfTest` — собирает курс и дэшборд без Telegram, ничего не записывает;
- `training_clearCache` — сразу показывает правки, сделанные прямо в листе уроков (форма в портале делает это сама).

## Листы в Google Таблице

| Лист | Строка = | Столбцы |
|---|---|---|
| Training_Lessons | урок | LessonId, Module, ModuleOrder, LessonOrder, Title, Type, Url, DurationMin, Required, Check, CompleteRule, Status, Description, Course |
| Training_Quiz | вопрос | QuestionId, LessonId, Question, A, B, C, D, Correct, Explanation |
| Training_Progress | человек + урок | TgId, Username, PersonName, LessonId, OpenedAt, Percent, CompletedAt, Method, UpdatedAt |
| Training_QuizResults | попытка теста или разблокировка | ResultId, TgId, Scope, ScopeId, Score, Attempt, CreatedAt, PersonName, Passed, Wrong |
| Training_Assignments | назначение курса | OperatorId, OperatorName, Course, AssignedAt |

Столбцы читаются по заголовкам, поэтому порядок не важен. Переименовывать заголовки нельзя.

## Правила

- **Курс** — группа модулей. Модули внутри курса открываются по очереди. Оператор видит только назначенные ему курсы, менеджер (roleType manager) видит все.
- **Урок** с проверкой «Тест» и вопросами в `Training_Quiz` закрывается только сданным тестом. Без вопросов он закрывается кнопкой «Изучил».
- **Тест:** вопросы и варианты перемешиваются, правильные ответы на телефон не передаются. Проходной балл 80%, 2 попытки. Значения меняются через Script Properties `TRAINING_QUIZ_PASS_PERCENT` и `TRAINING_QUIZ_MAX_ATTEMPTS`. «Дать попытки» в дэшборде добавляет строку `unlock`, и после неё попытки считаются заново.
- **Доступ к странице** есть у всех из Operators, у кого заполнен Telegram (ID или @username) и Status не `Inactive`.
- Все функции модуля начинаются с `training_`, листы — с `Training_`, чтобы не пересекаться с остальным кодом.
- Тест в Telegram нельзя проверить через `/dev`, потому что там нет входа в Google. Для этого служит отдельное тестовое развёртывание.

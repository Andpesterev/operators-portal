# Operators Portal

Менеджерский портал (Google Apps Script + Google Таблица) и Telegram mini app (Cloudflare Workers) для учёта операторов: часы, ставки и должности, инвойсы, тикеты и новости, обучение. Что и когда менялось, смотрите в [CHANGELOG.md](CHANGELOG.md).

## Выкладка и развёртывания

- `apps-script/` — полный код проекта Apps Script (все `.gs` и `.html`, плюс `appsscript.json`). `cloudflare/` — файлы mini app.
- На Маке Андрея папка `Documents/Personal Work/Val_Operators/operators_portal`: `apps-script/*.js` — живая копия для `clasp` (те же файлы, расширение `.js`), `wrangler` — для Cloudflare. Перед каждой заливкой делается бэкап в `backups/apps-script-ДАТА`.
- Развёртывания: **@209 «MiniApp with passwd»** — рабочее (портал, mini app, webhook бота); **@211 «MiniAppWithTraining»** — тестовое. @209/@211 — это названия развёртываний, номер версии у них свой (с 30.12 обе на версии **220**).
- Тестовый mini app: отдельный воркер `operator-portal-app-test`, те же файлы с адресом @211. В Telegram его открывает только кнопка нашего бота. Данные пишет в настоящую таблицу.
- Порядок: `clasp push` в HEAD → проверка портала через `/dev` → после «да» Андрея одна новая версия и переключение @209 и @211 на неё. Новых развёртываний не создаём, версии экономим (лимит 200). Откат — переключить обратно на прошлую версию.
- Каждое изменение записывается в CHANGELOG с перечнем файлов.

## Инструкции для менеджера и операторов

- Текст правится в Claude Docs (ссылки в `docs/README.md`), копия для сборки — `docs/manager-guide.md`, `docs/operator-guide.md`, скриншоты в `docs/img/`.
- Страницы собираются командой `node tools/build-docs.mjs`: `cloudflare/help.html` (инструкция оператора, открывается из раздела «ℹ️ Info» в mini app) и `apps-script/ManagerGuide.html` (вкладка «❓ Помощь» в портале, за паролем). Собранные файлы руками не правим.
- Каждый выпуск, который меняет то, что видят люди, обновляет инструкцию, пересобирает страницы и упоминает это в CHANGELOG.
- Раздел «ℹ️ Info» в mini app (`cloudflare/info.html`): инструкция + документы из папки Google Drive «Operators Info» (`apps-script/Info.gs`, папка в `INFO_DEFAULT_FOLDER_ID` или Script Property `INFO_FOLDER_ID`). Менеджер просто кладёт файлы в папку; порядок — номер в начале имени, подпапка = группа; доступ к файлам «все, у кого есть ссылка».
- Cloudflare: `info.html`, `help.html` и папку `help-img/` загружать вместе с `index.html` и `training.html`.

## Должности / типы ставок

- Должность оператора задаётся типом ставки (`Operator_Rates.RateType`). Перевод на другую должность — новая ставка с новым типом и датой начала. Зарплата считается по дням: каждый день по ставке, действующей в этот день, поэтому в месяц перевода до даты идёт старая ставка, с даты новая.
- Справочник — лист **`Rate_Types`**: `Name | Kind | Active | Order`. Создаётся сам при первом открытии портала из уже используемых типов. `Kind`: `working` — рабочая должность (Coordinator и др.), `training` — тренинг (метка «Тр» в календаре), `terminated` — увольнение. `Active = FALSE` скрывает тип из списка при добавлении ставки.
- Логика портала смотрит на `Kind`, а не на название: оператор **активен**, если у него есть ставки и нет ставки вида `terminated` (и Status не `Inactive`, roleType не `manager`); на «Учете» уволенный виден только в месяц увольнения; новости уходят только активным. Для типа вне справочника вид угадывается по названию (`Terminated`, `тренинг`/`training`).
- Управление — вкладка «SetUp», блок «Должности / типы ставок»: добавить, переименовать (название меняется во всех строках `Operator_Rates`, перед этим показывается число строк), скрыть. Удалить можно только тип без записей. Код: `RateTypes.gs`.
- Фильтр «Должность»: на «Учете» — тип на конец выбранного месяца, на «Команде» — тип на сегодня.
- `roleType` в Operators (manager / operator) — это доступ, а не должность.

## Счета компаниям и комиссия менеджера

- Счёт компании за оператора = `Companies.ValsRate` × отработанные часы / норма месяца (рабочие дни × 8). Тот же принцип, что у заработка оператора. Дни вида `training` входят по полной ставке компании, дни до первой ставки и дни `terminated` не входят.
- Комиссия менеджера = счёт компании − заработок оператора, но не меньше 0. Total to invoice = сумма счетов по операторам компании.
- Считает сервер: `getAppData` в `MonthLogs.gs` (`companyHours`, `companyAmount`, `managerCommission`). Страница и `issueInvoice` в `Payouts.gs` берут готовые суммы, заново ставку не умножают.
- В менеджерский инвойс входят операторы с этой компанией в «Invoice To» и суммой больше 0. Фильтры «Учёта» меняют суммы только на экране, на инвойс не влияют.
- Уже выпущенный инвойс не пересчитывается, а суммы на экране за прошлые месяцы считаются по текущему правилу и текущей ставке компании.
- Проверка: `node tools/test-company-invoice.mjs` (вымышленные данные, без сети).

## Личные входы в портал

- Вход по логину и паролю, сессия 12 часов. Главный вход: `admin` + `ADMIN_PASSWORD` (или ссылка `?pass=`). Только он выдаёт входы: вкладка «SetUp», блок «🔑 Доступ в портал».
- Лист **`Portal_Users`** создаётся сам. Пароля в нём нет, только отпечаток. `Access`: `ALL` или разделы через запятую (`accounting, team, companies, tickets, training, changelog`). Смена доступа, пароля или отключение действуют сразу.
- Кто видит что: «Учет» и «Команда» включают ставки, адреса и банковские реквизиты операторов (они нужны для инвойсов и карточки). Реквизиты компаний видны только с «Компаниями». В остальных разделах операторы приходят без сумм и личных данных.
- Код: `PortalAuth.gs` (сервер), `PortalLogin.html` (окно входа и блок доступа). Браузер вызывает сервер только через `portalRun()` → `portal_call`.
- **Новая функция для портала:** первая строка `portal_guard_();`, затем добавить её в нужный раздел `portal_actions_()`. Функцию без `_` в конце и без `portal_guard_()` может вызвать любой, кто открыл страницу входа.
- Script Property `PORTAL_SESSION_SECRET` создаётся сама. Если её удалить, все личные пароли придётся выдать заново.

## Доступ в mini app

- Все запросы mini app идут через `doPost` с полем `initData` (подпись Telegram). `MiniApp.gs` проверяет подпись и находит человека по столбцу Telegram в `Operators` (числовой ID или @username). `doGet` данных операторов не отдаёт.
- Оператор работает только со своими данными, `roleType` = `manager` видит любого оператора. ID, имени и роли, присланным страницей, верить нельзя.
- **Новое действие mini app:** добавить в `miniApp_actions_()`, человека брать из `viewer`.
- Подпись действует 7 дней (Script Property `TRAINING_INITDATA_MAX_AGE_HOURS`), потом mini app нужно открыть заново.
- Проверка: `node tools/test-miniapp-access.mjs` (вымышленные данные, без сети).

## Команды бота (webhook)

- Telegram присылает нажатия кнопок на `/exec?hook=СЕКРЕТ` рабочего @209. `BotWebhook.gs` сверяет секрет со Script Property `BOT_WEBHOOK_SECRET`; без него отказ. Отгул одобряет только `roleType` = `manager`.
- Запускаются вручную в редакторе: `botWebhook_install` (создать секрет и обновить адрес, повторять безопасно) и `botWebhook_status` (когда принята последняя команда, ошибки; секрет не показывает).
- Если сменить webhook вручную без `?hook=` или удалить `BOT_WEBHOOK_SECRET`, кнопки бота перестанут работать до нового запуска `botWebhook_install`.

## История изменений (Change_Log)

- Лист **`Change_Log`** создаётся сам при первой записи, строки только добавляются. Видна в карточке оператора, блок «История изменений», и целиком в отчёте «Change Log Report» на вкладке «SetUp» (период, по умолчанию последние 7 дней, не больше 1000 записей). Отчёт показывает и ставки, и реквизиты, поэтому это отдельный раздел доступа `changelog`. Код: `ChangeLog.gs`.
- Записываются ставки, часы, отгулы, поля карточки оператора. Правки прямо в таблице в журнал не попадают.
- `ChangedBy` — имя вошедшего в портал (`Admin` для главного входа), `Manager` для кнопок бота, `Operator` для запросов из mini app.

## Модуль обучения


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
| `apps-script/Operators.gs` | Apps Script, `Operators` | ваш файл + языки операторов (столбец `Languages`) + вид ставки |
| `apps-script/RateTypes.gs` | Apps Script, `RateTypes` | новый (справочник должностей / типов ставок) |
| `apps-script/MonthLogs.gs`, `Código.gs`, `PortalApi.gs`, `Tickets.gs` | Apps Script | ваши файлы + проверки по виду ставки вместо названия |
| `apps-script/Config.gs`, `Payouts.gs`, `appsscript.json` | Apps Script | без изменений, для полноты |
| `cloudflare/index.html` | Cloudflare, вместе с `training.html` | ваш mini app + ссылка «📚 Training» |
| `cloudflare/training.html` | Cloudflare, вместе с `index.html` | новый |
| `cloudflare/info.html` | Cloudflare, вместе с `index.html` | новый (раздел «ℹ️ Info») |
| `apps-script/ChangeLog.gs` | Apps Script, `ChangeLog` | новый (история изменений оператора) |
| `apps-script/PortalAuth.gs` | Apps Script, `PortalAuth` | новый (личные входы и разделы) |
| `apps-script/PortalLogin.html` | Apps Script, HTML-файл `PortalLogin` | новый (окно входа, блок «Доступ в портал») |
| `apps-script/MiniApp.gs` | Apps Script, `MiniApp` | новый (запросы mini app, проверка подписи Telegram) |
| `apps-script/BotWebhook.gs` | Apps Script, `BotWebhook` | новый (проверка команд бота) |
| `apps-script/Info.gs` | Apps Script, `Info` | новый (список документов для «ℹ️ Info») |
| `cloudflare/help.html` | Cloudflare, вместе с `index.html` | новый (инструкция оператора, собирается из `docs/`) |
| `apps-script/ManagerGuide.html` | Apps Script, HTML-файл `ManagerGuide` | новый (инструкция менеджера, собирается из `docs/`) |

В репозитории лежит полный код проекта: файлы можно заливать все разом (`clasp push`).

## Языки операторов

- В листе `Operators` столбец **`Languages`** стоит последним, после `roleType` (столбец W). Значение: коды через запятую в постоянном порядке, `RU, ES, EN`. Можно править руками, портал понимает и `ru, en`, и слова «Русский, English».
- Если столбца нет, его создаёт первое сохранение оператора в портале. `saveOperator` пишет только колонки A–V, а `Languages` обновляет отдельно и только из формы оператора.
- В форме оператора три галочки: Русский, Испанский, Английский.
- На вкладках «Учет» и «Команда» рядом с именем цветные метки: RU синяя, ES оранжевая, EN фиолетовая, «— яз.», если языки не указаны.
- Над списками кнопки-фильтры RU, ES, EN. Можно нажать несколько: остаются операторы, у которых есть все выбранные языки (ES + EN = говорят на обоих, все три = трёхъязычные). Фильтр общий для обеих вкладок, счётчики «Всего / Выпущено / Оплачено» и суммы считаются по видимым.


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
| Rate_Types | тип ставки / должность | Name, Kind, Active, Order |
| Change_Log | одно изменение | LogID, CreatedAt, OperatorID, OperatorName, Category, Field, Date, OldValue, NewValue, ChangedBy, Comment |
| Portal_Users | вход в портал | Login, Name, OperatorID, Active, PasswordHash, Salt, CreatedAt, LastLoginAt, Access |

Столбцы читаются по заголовкам, поэтому порядок не важен. Переименовывать заголовки нельзя.

## Правила

- **Курс** — группа модулей. Модули внутри курса открываются по очереди. Оператор видит только назначенные ему курсы, менеджер (roleType manager) видит все.
- **Урок** с проверкой «Тест» и вопросами в `Training_Quiz` закрывается только сданным тестом. Без вопросов он закрывается кнопкой «Изучил».
- **Тест:** вопросы и варианты перемешиваются, правильные ответы на телефон не передаются. Проходной балл 80%, 2 попытки. Значения меняются через Script Properties `TRAINING_QUIZ_PASS_PERCENT` и `TRAINING_QUIZ_MAX_ATTEMPTS`. «Дать попытки» в дэшборде добавляет строку `unlock`, и после неё попытки считаются заново.
- **Доступ к курсам** назначает менеджер в блоке «Доступ к курсам» (лист `Training_Assignments`). Назначить можно любому оператору с ID; открыть обучение он сможет, когда заполнен Telegram (ID или @username) и Status не `Inactive`. Кнопка «📚 Training» в mini app видна только тем, у кого есть хотя бы один курс (менеджеру всегда).
- Все функции модуля начинаются с `training_`, листы — с `Training_`, чтобы не пересекаться с остальным кодом.
- Тест в Telegram нельзя проверить через `/dev`, потому что там нет входа в Google. Для этого служит отдельное тестовое развёртывание.

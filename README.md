# labs.hub

**labs.hub** — это лаборатория для объединения экспериментов и инструментов из репозиториев GitHub в одной среде. Проект сочетает типизированный node-граф, редактор 3D/материалов, каталог источников и игровой просмотр процедурного мира. Ядро написано так, чтобы графовые значения были ограничены контрактами, сериализуемы и проверяемы; внешние репозитории обнаруживаются как источники и демонстрации, а не исполняются автоматически.

> **Текущий статус:** приложение и offline-режим работают без БД; для сетевой синхронизации репозиториев, pins и серверных сохранений нужна SQLite/libSQL. PR и его проверки не являются частью локального запуска.

## Содержание

- [Возможности](#возможности)
- [Требования и установка](#требования-и-установка)
- [Запуск и режимы хранения](#запуск-и-режимы-хранения)
- [Настройки окружения](#настройки-окружения)
- [Интерфейс и основные сценарии](#интерфейс-и-основные-сценарии)
- [Node-граф и контракты](#node-граф-и-контракты)
- [Табличные данные и CSV](#табличные-данные-и-csv)
- [Сериализация проектов и значений](#сериализация-проектов-и-значений)
- [Источники и синхронизация GitHub](#источники-и-синхронизация-github)
- [Экспорт геометрии](#экспорт-геометрии)
- [Архитектура репозитория](#архитектура-репозитория)
- [Проверки и разработка](#проверки-и-разработка)
- [Безопасность и известные ограничения](#безопасность-и-известные-ограничения)
- [Документация](#документация)

## Возможности

- Типизированные узлы и порты для scalar, boolean, string, Vector3, color, bounded lists, JSON, таблиц, текстур, материалов, мешей, объектов, FX, terrain, world и scene.
- Процедурная генерация материалов/текстур, деталей и миров; предпросмотр 3D, изображений и игрового мира.
- Графовый редактор с undo/redo, copy/paste/duplicate, группами, панелями и сохраняемыми workspace-layouts.
- CSV import/export в ограниченный типизированный `table/1` с обычными узлами табличной обработки.
- Обнаружение репозиториев организации GitHub, просмотр их capabilities и demo iframe; офлайн snapshot для использования без базы.
- Сериализация проектов `lab.project/1` и переносимых значений с проверкой схемы.
- Экспорт `mesh/1` и `scene/1` в binary STL и OBJ.

## Требования и установка

Нужны Node.js и npm (см. версию движка в `package.json`). Установка зависимостей:

```bash
npm ci
```

Для обычной разработки запустите dev-сервер:

```bash
npm run dev
```

Откройте адрес, указанный Next.js в терминале (обычно `http://localhost:3000`). Интерфейс, kernel, локальный каталог материалов и встроенный snapshot доступны без GitHub-токена и без БД.

Production-проверка/запуск:

```bash
npm run build
npm start
```

`npm start` запускает production build; перед ним необходимо выполнить `npm run build`.

### Быстрый старт без базы

```bash
npm ci
npm run dev
```

В этом режиме:

- приложение использует встроенный read-only snapshot источников;
- проекты и layout сохраняются в браузерном localStorage;
- live sync, pins и серверное сохранение проектов недоступны;
- API сообщает статус offline, но сам редактор остаётся доступен.

### Локальная SQLite

Задайте URL до запуска процесса, например:

```bash
DATABASE_URL=file:./.data/labs-hub.sqlite npm run dev
```

Для production используйте ту же переменную перед `npm start`. Файл `.data/labs-hub.sqlite` создаётся по требованию и игнорируется Git. Это включает SQLite-backed sync, pins и серверные сохранения проектов/workspaces. В проекте не выполняется автоматическая миграция существующих данных из PostgreSQL: перед переключением отдельно экспортируйте данные, которые нужно сохранить.

### Hosted libSQL / Turso

Используйте URL `libsql://...` и задайте `DATABASE_AUTH_TOKEN` через окружение/секреты деплоя. Не помещайте токен в репозиторий, README, URL публичного запроса или клиентский код. Подключение к базе выполняется серверными модулями; браузер обращается к собственным относительным `/api/...` маршрутам.

## Настройки окружения

Все переменные необязательны; без DB/GitHub token сохраняется offline-режим.

| Переменная | Назначение |
|---|---|
| `DATABASE_URL` | `file:` URL для локальной SQLite или `libsql://` для hosted libSQL; включает серверные данные и live sync. |
| `DATABASE_AUTH_TOKEN` | Секрет авторизации hosted libSQL/Turso; локальному `file:` режиму обычно не нужен. |
| `GITHUB_TOKEN` | Необязательный серверный токен GitHub API; повышает стандартную квоту unauthenticated API (обычно 60 req/h) до authenticated limit (обычно 5,000 req/h). |
| `LAB_GITHUB_OWNER` | Владелец/организация для слежения; по умолчанию `Ulyanique`. |
| `LAB_SYNC_INTERVAL_MIN` | Период фоновой синхронизации в минутах; default `180`, значение `0` отключает периодический запуск. |
| `CRON_SECRET` | Если задан, внешний `POST /api/sync` должен прислать `Authorization: Bearer <secret>`. Не использовать этот секрет в браузере. |
| `TEST_DATABASE_URL` | Только для opt-in SQLite integration test синхронизации. |

Образец переменных хранится в `.env.example`. Не коммитьте реальные `.env` файлы и секреты.

## Интерфейс и основные сценарии

### Workspaces и панели

Верхняя полоса переключает готовые workspace (Lab, World, Play, Textures, Hub) и пользовательские layouts. Workspace запоминает расположение панелей; `⌘K` открывает командную палитру, в том числе команду сохранения текущего layout. Заголовок панели содержит переключатель типа панели, split/maximize и закрытие; двойной клик по заголовку максимизирует/восстанавливает панель. Панели можно перетаскивать и переставлять в dock.

### Работа с графом

- Добавить узел через `Space`, двойной клик по полотну или Palette; поиск в Palette фильтрует каталог.
- Перетащить выходной порт на совместимый вход. Порты соединяются только при допустимой совместимости типов контрактов.
- Перетащить порт в пустую область — добавить узел и сразу связать подходящий порт, если такая связь доступна.
- Выбрать узел, чтобы показать соответствующий результат в Inspector/3D/Image/других панелях.
- `Ctrl+Z` / `Ctrl+Shift+Z` — undo/redo; `Ctrl+C`, `Ctrl+V`, `Ctrl+D` — copy/paste/duplicate; `Ctrl+A` — select all; `Delete` — удалить выбранное. Drag-маркировка `Shift` выделяет рамкой, несколько выделенных узлов можно перемещать вместе.
- Колесо мыши масштабирует граф; нижняя панель содержит zoom/fit и счётчики.
- Выбранные узлы можно преобразовать в reusable group node; граница группы получает типизированные порты.

### Просмотр и игра

3D preview показывает узлы, которые возвращают поддерживаемые пространственные контракты (mesh, material, object, scene, FX, terrain/world); Image показывает материал/текстурные карты. В workspace Play можно менять `World` node и видеть обновление игрового окружения. Управление в игре: WASD — движение, Shift — ускорение, Space — прыжок, F — режим полёта, T — время суток, R — возрождение.

## Node-граф и контракты

У каждого порта есть явный тип. Тип определяет допустимые связи, цвет порта и сериализацию; неизвестный тип или невалидное значение не должны проходить как произвольный blob. Подробная спецификация — [`docs/CONTRACTS.md`](docs/CONTRACTS.md) и JSON Schema в `schemas/`.

| Тип значения | Контракт | Смысл и ограничения |
|---|---|---|
| `number` | `scalar/1` | Числовое скалярное значение; вычислительные узлы проверяют конечность результата. |
| `boolean`, `string` | `boolean/1`, `string/1` | Примитивы с отдельными портами и узлами. |
| `vector3` | `vector3/1` | Тройка конечных чисел `[x, y, z]`. |
| `numberList` | `number-list/1` | До 2,048 конечных чисел. |
| `stringList` | `string-list/1` | До 2,048 строк и 256 KiB UTF-8 суммарного текста. |
| `json` | `json/1` | JSON primitives/arrays/records; max depth 32, 2,048 entries, 256 KiB; нет циклов, class instances и unsafe keys. |
| `table` | `table/1` | Rectangular typed columns; до 128 колонок, 10,000 строк и 1 MiB учтённых данных. |
| `color` | `color/1` | sRGB `#RRGGBB`; смешивание цветов выполняется в linear light. |
| `tex` | `texture/1` | Ограниченная RGBA Float32 текстура; данные сериализуются отдельным бинарным блоком. |
| `material` | `material/1` | Цвет/параметры материала и необязательные texture maps. |
| `mesh`, `object`, `scene` | `mesh/1`, `object/1`, `scene/1` | Геометрия — mm, Y-up, начало у центра основания; object задаёт позицию/поворот/масштаб; scene объединяет объекты и окружение. |
| `fx`, `terrain`, `world` | `fx/1`, `terrain/1`, `world/1` | Частицы, детерминированная функция высоты и world-конфигурация для игровой панели. |

### Каталог узлов

Каталог постоянно расширяется; ниже перечислены семейства и примеры, а не гарантия каждого узла для любого входа:

- **Math / Vector:** арифметика, unary math, сравнения/range; make/split, add/subtract/scale, dot/cross, normalize/length для Vector3.
- **Boolean / Text / Conversion:** логические операции и выборы; строки без исполнения кода; явные преобразования number/boolean/string/vector с fail-closed parsing.
- **Color:** normalize/invert/grayscale/mix и компоненты sRGB цвета.
- **Lists / JSON:** генерация/парсинг, concat, get/slice, sort/unique и агрегаты; bounded JSON parse/stringify/object/get/merge/keys/array/select.
- **Table:** CSV parse/export, row/column count, имена/значения строки и столбца, выбор столбцов, добавление строк, rename, slice, фильтрация equality/range, числовое преобразование, удаление дубликатов строк и сортировка.
- **Texture / Material / Mesh / Scene / World:** существующие procedural builders, детали, материалы, FX, terrain и композиция scene/world.

Каждый узел определён `NodeDef` (id/type, title/category, typed inputs/outputs, params и `run`). Kernel evaluator запускает вычисление, разрешая upstream-соединения, применяя defaults и выдавая значения по выходным портам. Бизнес-логика узлов не должна зависеть от React/DOM/БД.

## Табличные данные и CSV

### Структура `table/1`

Таблица хранится column-oriented, то есть значения каждого столбца — отдельный массив:

```json
{
  "rowCount": 2,
  "columns": [
    { "name": "sku", "type": "string", "values": ["A-12", "B-07"] },
    { "name": "price", "type": "number", "values": [12.5, 8] },
    { "name": "active", "type": "boolean", "values": [true, false] }
  ]
}
```

`rowCount` задаёт общую длину каждого массива. Набор колонок должен быть rectangular: для всех columns длина `values` точно равна `rowCount`. Имена непустые, уникальные и ограничены по длине; тип колонки фиксирован как `string`, `number` или `boolean`, а каждое значение должно совпасть с типом. Числа обязаны быть конечными. Validator копирует валидационные данные, проверяет массивы/поля и применяет пределы на размер, число строк и колонок; portable codec и JSON Schema используют тот же контракт `table/1`.

**Лимиты:** максимум 128 колонок, 10,000 data rows, 1 MiB учтённых значений и имён колонок. CSV input/output также ограничен 1 MiB; отдельная CSV cell ограничена 64 KiB. Лимиты защищают граф, переносимый JSON и браузер от случайно гигантских значений. Это таблицы малого/среднего размера для graph workflows, не замена SQL-базе или аналитическому движку.

### CSV импорт

Узел **Parse CSV Table** принимает текст и необязательный delimiter (по умолчанию запятая). Delimiter должен быть одним символом и не может быть кавычкой, CR или LF. Парсер обрабатывает кавычки, удвоенные `""`, delimiters и newline внутри quoted field, CRLF/LF, и отклоняет незакрытые кавычки, символы после закрытия quote, дубликаты/пустые заголовки и строки другой длины. Первая строка является header; значения заголовков trim-ятся.

Для каждой колонки тип автоматически выводится только когда все data cells однозначны:

1. Если есть data rows, все ячейки непустые и `Number(cell)` конечен — колонка становится `number`.
2. Иначе, если все значения после trim равны `true` или `false` без учёта регистра — колонка становится `boolean`.
3. Во всех остальных случаях (включая пустые ячейки и пустую колонку) — `string`.

Иными словами, в CSV нет отдельного `null`/missing type и автоматический inference может трактовать коды вроде `0012` как число. Если это важный идентификатор, представьте его как текст с нечисловым значением или создайте таблицу с явной string-колонкой в другом источнике. Header-only CSV даёт 0 строк с заданными колонками; пустой текст — пустая таблица.

### CSV экспорт и операции

Узел **Table to CSV** выводит header и строки в CRLF. Значения с delimiter, кавычками или newline заключаются в кавычки, внутренние кавычки удваиваются. Типы не записываются в CSV, поэтому при повторном импорте inference снова выполняется автоматически; для точного round-trip типов используйте portable `table/1` envelope, а не CSV.

Другие узлы:

- `Table Row Count`, `Table Column Count`, `Table Column Names`;
- `Table Row` (JSON object) и `Table Column` (список значений для выбранного имени);
- `Append Table Rows` — только одинаковые имена, порядок и типы колонок; итог снова проверяется limits;
- `Select Table Columns` — перечислить имена string-list; отсутствующие/повторные имена отклоняются;
- `Rename Table Column` — новое имя должно быть безопасным и уникальным;
- `Slice Table Rows` — start/end как целые индексы, с поведением `Array.slice`;
- `Filter Table Rows` — точное равенство с совпадающим типом значения;
- `Filter Table Numeric Range` — включительный числовой диапазон;
- `Transform Numeric Column` — add/subtract/multiply/divide на конечный operand; деление на ноль запрещено;
- `Sort Table Rows` — стабильная сортировка выбранного значения по возрастанию/убыванию; остальные колонки перемещаются согласованно.

## Сериализация проектов и значений

`lab.project/1` — формат проекта (несколько graphs, entry graph, group definitions, pins и presentation metadata). Legacy graph-only saves мигрируются при импорте. `src/kernel/project.ts` проверяет ссылки и дублирующиеся IDs. Это отдельный формат от `lab.values/1`, который переносит значение конкретного порта.

Portable codec (`src/kernel/portable.ts`) создаёт самодокументируемые envelopes с contract id и валидирует при serialize/deserialize. Для текстовых/числовых и табличных значений payload JSON bounded; texture/mesh данные кодируются little-endian binary blocks (`f32le`/`u32le`) с проверкой размеров, измерений и индексов. Схемы находятся в `schemas/lab.project.schema.json` и `schemas/lab.values.schema.json`. Portable export не является установщиком модулей и не даёт права выполнять чужой код.

## Источники и синхронизация GitHub

Источники — каталоги репозиториев GitHub, а не автоматическая загрузка исполняемых node-плагинов. Синхронизация получает репозитории выбранного владельца, сравнивает fingerprint metadata (`pushed_at`, size, description) и углублённо читает только новые/изменённые репозитории: contract manifest и метаданные вроде package/Cargo/README. Анализатор выводит стек/теги, lineage, предоставленные capabilities и прозрачную score breakdown. Declared `lab.contract.json` помогает обнаружению, но это декларация, не security approval.

При доступной DB sync может работать при запуске, периодически, вручную из Sources/Palette или через cron. `POST /api/sync?wait=0` возвращает id задачи для асинхронного режима; status можно запросить через `GET /api/sync?id=...`. Offline режим использует bundled snapshot read-only. Mutation routes проверяют same-origin, request size и/или Bearer secret согласно endpoint; webhook GitHub закрыт по умолчанию и требует секретной настройки. Не направляйте браузерные запросы прямо на localhost/внешнюю БД: UI использует свои `/api` маршруты.

В Sources можно закрепить предпочтительного provider, если pins поддержаны текущим backend; автоматический champion вычисляется по score, а не считается conformance-certified. Реальные upstream данные могут устаревать до следующего sync; offline snapshot — фиксированная копия, не live API.

## Экспорт геометрии

Из Inspector можно скачать результат `mesh/1` или `scene/1`:

- **Binary STL** — треугольные грани, нормали по граням, units mm; типично для 3D-печати/CAD.
- **OBJ** — vertices/normals/faces и группы объектов; трансформы `object/1` применяются к сцене.

Конвертация — pure kernel (`src/kernel/export.ts`), без DOM/скачивания. Blob и browser download находятся в `src/lib`. glTF/GLB оптимизация доступна как отдельный browser action там, где подключена соответствующая UI-цепочка; проверьте фактический доступный пункт в Inspector. Экспортные файлы не меняют исходный граф.

## Архитектура репозитория

Слои и направление зависимостей: **UI → store → kernel/lib**. Kernel остаётся максимально чистым; UI не должен владеть доменной логикой, API route служит тонким адаптером.

| Путь | Ответственность |
|---|---|
| `src/kernel` | Типы/контракты, node registry/evaluator, pure value/table/JSON validators, project/portable codecs, геометрия, texture/material/terrain/FX и exporters. |
| `src/game` | Игровой runtime: чанки, игрок, props, sky и procedural world rendering. |
| `src/store` | Zustand state/actions для графа, истории, проектов и workspace layouts. |
| `src/ui` | Shell, dock, palette и панели редактора. |
| `src/lib` | GitHub/DB adapters, sync, security guards, scheduler, загрузки/экспортные browser actions. |
| `src/app/api` | HTTP routes: parse/validate request → вызвать module → вернуть response. |
| `src/db` | SQLite/libSQL schema, bootstrap и запросы. |
| `schemas` | Нормативные JSON Schema для проектов, значений и repository contract manifest. |
| `public/upstream` | Закреплённые upstream assets с provenance и лицензией. |
| `scripts` | Contract validation, smoke, visual/performance и export drills. |
| `docs` | Контракты, архитектура, review, план и exchange notes. |

## Проверки и разработка

```bash
npm run lint
npm run typecheck
npm run contracts:check
npm test
npm run check                 # lint + typecheck + unit tests
npm run build
```

Дополнительные проверки:

```bash
npm run dev                   # app нужен для API smoke/visual smoke
npm run api:smoke             # offline HTTP/API сценарии без DATABASE_URL
npm run test:visual           # Playwright Core + bundled @sparticuz/chromium
npm run perf:editor           # диагностика drag для графов 25/100/300 узлов
npm run drill:export          # браузерная проверка скачивания STL
TEST_DATABASE_URL=file:./.data/sync-tests.sqlite npm run test:integration:sync
```

`npm test` автоматически запускает `src/**/*.test.ts`. Интеграционный sync test opt-in и требует отдельный тестовый SQLite URL. Browser smoke использует bundled Chromium runtime (не системный браузер) и сохраняет скриншоты/артефакты в игнорируемый `artifacts/`.

Предложенный GitHub Actions workflow находится в `.github/workflows-updates/ci.yml`; это **handoff-файл**, а не активный workflow. По правилам репозитория пользователь вручную переносит его в `.github/workflows/ci.yml` при включении CI. Не редактируйте/не создавайте активный `.github/workflows/ci.yml` в рамках этой работы.

## Безопасность и известные ограничения

- Не храните в Git токены GitHub, `DATABASE_AUTH_TOKEN`, `CRON_SECRET`, реальные env-файлы или данные локальной БД.
- Репозитории и manifests снаружи — untrusted input: валидируются как данные; `lab.contract.json` не является разрешением на исполнение.
- Не импортируйте произвольный JS/WASM в граф без отдельного reviewed package, sandbox, version pin и conformance process.
- CSV импорт делает type inference и не сохраняет missing/null/type metadata; числа с ведущими нулями могут измениться.
- Bounded table/list/json — намеренное решение для предсказуемости, не универсальное хранилище больших данных.
- Boolean mesh операции и оценки объёма предназначены для ограниченных тестируемых случаев, не являются обещанием robustness на всех non-manifold/плохих сетках.
- Без настроенной БД serverless/local process не даёт общей серверной персистентности; localStorage привязан к браузеру/профилю.
- SQLite/libSQL подключение не автоматически мигрирует старые PostgreSQL базы.

## Документация

- [`docs/CONTRACTS.md`](docs/CONTRACTS.md) — портовые contracts, portable values, project format и contribution manifest.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — целевая архитектура интеграции модулей.
- [`ROADMAP.md`](ROADMAP.md) — приоритеты и остающиеся задачи.
- [`docs/PLAN-NEXT-2026-12.md`](docs/PLAN-NEXT-2026-12.md) — последовательность дальнейших итераций.
- [`docs/EXCHANGE-mega-lab-proto-1.md`](docs/EXCHANGE-mega-lab-proto-1.md) — что перенесено из proto-1 и почему.
- [`AGENTS.md`](AGENTS.md) — соглашения по работе с кодом, тестам, слоям и workflow.

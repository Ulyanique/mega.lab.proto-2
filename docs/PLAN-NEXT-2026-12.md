# План дальнейшей работы над `labs.hub`

Дата: 2026-12-11 · основан на состоянии ветки `arena/a4339257-mega-lab-proto-2` и сравнении с `mega.lab.proto-1` (`df4b6e4`).

## Цель ближайшего цикла

Расширение node system вести по типовым слоям, а не бесконечным списком разрозненных узлов: (1) typed scalar/math и conversion nodes, (2) базовые значения/векторы/строки и коллекции, (3) utility nodes по доменам texture/material/mesh/scene, (4) тестовый catalog/conformance и search UX. Каждый новый port type обязан одновременно получить контракт, portable round-trip, схему валидации и тесты совместимости; не допускать неявного any-port до появления безопасных правил сериализации. Первая итерация добавляет базовый набор числовых вычислений как отдельный модуль; второй слой вводит отдельный `vector3/1` contract и узлы make/split/add/subtract/scale/dot/cross/normalize/length; третий добавляет Boolean и string constants, логические операторы, текстовые операции и типизированные select nodes без eval/regex execution; четвёртый слой добавляет color constants, linear-light mixing, invert/grayscale и split/make channel nodes для sRGB hex colors; пятый — явные number/boolean/string/vector3 converters с fail-closed parsing; шестой вводит bounded `number-list/1` и безопасные операции построения, индексации, среза, sort/unique/concat и aggregate; седьмой открывает JSON data interchange через `json/1`, строгие лимиты глубины/объёма и nodes parse/stringify/object/get/merge/keys/array/select. Восьмой слой вводит `string-list/1` с UTF-8 byte/item bounds и split/join/edit/sort/unique nodes; девятый вводит `table/1`, CSV import/export, typed columns, row/column access, selection/slicing/equality filtering/sort с лимитами размера; далее — image/audio contracts и узкие adapters вместо универсального неограниченного blob.

Сделать приложение надёжнее при обычном использовании и удобнее для интеграции модулей, не распыляясь на новые крупные подсистемы. Порядок: сначала наблюдаемость и корректность API/синка, затем качество реестра и производительность редактора, затем более крупное решение по офлайн-БД и интеграциям.

## Что полезного нашёл в `mega.lab.proto-1`

| Идея / реализация в proto-1 | Ценность для proto-2 | Рекомендация |
|---|---|---|
| `POST /api/webhooks/github`: HMAC `X-Hub-Signature-256`, сравнение через `timingSafeEqual` | События push ускоряют актуализацию и снижают лишний polling | Взять после реализации асинхронного sync; webhook только ставит задачу, не выполняет долгую работу в HTTP-запросе |
| Sync-run хранит `rateRemaining`, UI показывает остаток квоты | Видно, почему синхронизация отложена/неполна; помогает не выжечь GitHub API | Взять вместе с моделью sync status |
| `?wait=0` + GET опрос состояния | Долгий синк не удерживает клиентское соединение и не зависит от лимита времени функции | Высокий приоритет: адаптировать к текущим `/api/sync` и `sync_runs` |
| `content_hash` + `last_diff` ингестированных каталогов | Показывает не просто новый push, а реальные добавления/изменения/удаления материалов | Взять для каталогов контрактов/образцов; не хешировать README или неструктурированный весь репозиторий |
| Инкрементальная ингестия каталогов, bounded pool для GitHub-запросов и fallback через Contents API | Устойчивее к raw-host/API ограничениям и ограничивает параллельную нагрузку | Перенести алгоритмические принципы, не копировать таблицы/схему соседа |
| `npm run check` как единая команда разработчика | Удобный локальный быстрый gate | Добавить как алиас lint + typecheck + unit tests (CI остаётся явным) |
| Встроенная SQLite/libSQL | Простая локальная персистентность и возможность удалённого hosted libSQL | Выбрана вместо PostgreSQL; локальный `file:` режим — по явному `DATABASE_URL`, hosted libSQL нужен для persistence в serverless deployment. PostgreSQL data migration — отдельный ручной шаг |
| Персональная модель данных и «сырые» буферы `MeshData` | В текущий контрактный граф не вписываются | Не переносить: `mesh/1`, `scene/1`, `lab.project/1` в proto-2 лучше соответствуют типизированному ядру |

Ранее уже заимствованы и проверены: экспорт STL/OBJ, Chromium export drill, единый `AGENTS.md`, правила тестирования и `.env.example` — см. `docs/EXCHANGE-mega-lab-proto-1.md`.

## Приоритетный план

### Этап 0 — закрепить текущие изменения PR (0.5 дня)

**Объём:** PR #2 открыт; в нём экспорт, защита мутаций API, заголовки безопасности, валидация сохранённых проектов, ленивые панели и оптимизации store/UI.

**Действия:**
- дождаться CI/checks PR и устранить только воспроизводимые регрессии;
- после слияния перенести этот план в дорожную карту, не дублировать его пункты;
- отдельно проверить пользовательский flow: без `DATABASE_URL` проекты сохраняются локально, реестр остаётся read-only, sync сообщает offline.

**Критерий готовности:** PR зелёный, smoke пройден, ветка не содержит случайных артефактов/изменений окружения.

### Этап 1 — API и синхронизация без таймаутов (1–2 дня)

**1.1. Зафиксировать контракт sync API**

**Статус:** `POST /api/sync?wait=0` возвращает `runId`, конкурирующий запрос в одном инстансе переиспользует текущую задачу, а `GET /api/sync?id=...` адресует конкретный запуск; UI использует bounded backoff и прекращает клиентский polling при размонтировании Palette. Offline-путь проверен API smoke. Добавлен opt-in SQLite integration test (`TEST_DATABASE_URL=file:...`, `npm run test:integration:sync`) на libSQL/SQLite: coalescing, persisted run status и GET by ID прошли против реального локального SQLite файла. Тот же integration test проверяет параллельные HTTP POST и подтверждает, что они создают только один дополнительный run.

- Описать состояния `idle | running | ok | error | offline`, идентификатор запуска и метки времени.
- `POST /api/sync`: ручной запуск; если запуск уже идёт — возвращать тот же `runId`, не начинать второй.
- Поддержать `?wait=0`: быстрый ответ с `runId`; `GET /api/sync?id=...` возвращает состояние/счётчики/ошибку.
- Сохранить поддержку cron Bearer secret и same-origin UI; GET статуса не должен запускать синхронизацию.
- Обновить UI для запуска, polling с backoff и прекращения polling после терминального статуса/unmount.

**1.2. Сделать sync наблюдаемым и ограниченным**
- В `sync_runs` сохранять rate-limit remaining/reset, число просмотренных/новых/изменённых репозиториев, время выполнения и короткую безопасную ошибку.
- Проверить singleton lock на `globalThis` для dev; продумать DB-level advisory lock, если деплой может иметь несколько инстансов.
- Перепроверить лимит concurrency и бюджет API; использовать ETag/conditional requests там, где GitHub API это поддерживает.
- Ошибки отдельных репозиториев фиксировать и продолжать цикл, если это безопасно; ошибка обязательного этапа завершает run с понятным статусом.

**Критерии:** тесты параллельного POST (один запуск), быстрого ответа, polling статусов, offline и ошибок GitHub; ни один sync не держит пользовательский HTTP запрос десятки секунд.

### Этап 2 — достоверная лента изменений реестра (1–2 дня)

**Статус:** база для diff контрактов реализована в PR #2 (`content_hash`, `last_diff`, сравнение provides, безопасный baseline); diff каталогов образцов остаётся отдельной задачей, так как proto-2 пока не ингестирует эти каталоги в БД.

- Ввести версионированный fingerprint для GitHub metadata и отдельно `content_hash` для нормализованных файлов, описанных в `lab.contract.json`/каталоге.
- Записывать `last_diff` с ограниченной схемой `{ added, removed, changed, total }`; не хранить неограниченные raw-файлы в событии.
- Не создавать событие только из-за изменения `pushed_at`, если важное содержимое не изменилось; сохранить отдельное событие об обновлении metadata при необходимости.
- Показывать `last_diff`, время последней проверки и rate limit в Sources/Hub; формировать feed с понятными типами событий.
- Учесть удалённые/переименованные файлы, ошибки чтения и пустой каталог: сбой чтения не должен интерпретироваться как удаление всего содержимого.

**Критерии:** golden tests для стабильного hash (порядок JSON-ключей), add/remove/change/no-op, недоступного raw-хоста, несовместимой схемы; миграция БД + `ensure.ts` в одном изменении.

### Этап 3 — CI и проверка серверных сценариев (0.5–1 день)

**Статус:** базовый offline API smoke (`scripts/api-smoke.mjs`) и `npm run check` добавлены в handoff workflow; сценарий проверен на локальном сервере без БД. DB-backed ветки пока требуют тестовой БД.

- В `.github/workflows-updates/ci.yml` оставить `npm ci`, lint, typecheck, contracts, unit, build; добавить запуск production-сервера и health/API smoke без БД.
- Проверить `/api/health`, `/api/store/*` offline-ответы, отказ чужого Origin, неправильный JSON/превышение тела, `/api/sync` без DB.
- Добавить минимум API-тестов через общий route/service helper; не зависеть в CI от GitHub API, DATABASE_URL, реальных секретов или system Chrome.
- Сохранить workflow только в handoff каталоге по инструкции AGENTS.md.

**Критерии:** одна команда `npm run check` локально; CI-путь полностью воспроизводим без сети после `npm ci` (visual smoke — отдельный job/этап с bundled Chromium).

### Этап 4 — прицельная оптимизация графа (2–4 дня)

**Статус:** `NodeCard` вынесен в memo-компонент. Во время drag координаты карточек и связанных рёбер обновляются напрямую в DOM максимум раз за animation frame; Zustand/React получают один `moveNodes` на pointer-up. Visual smoke проверяет drag + undo/redo. Добавлен `npm run perf:editor` для 25/100/300 узлов. После перехода на DOM preview в диагностическом прогоне style mutations на перемещаемой карточке снизились с 48 до 27; long tasks на 300 узлах — с 1 до 0. Это один headless-прогон, не полноценный бенчмарк; значения длительности включают Playwright input overhead и не являются UX-порогом.

1. Добавить профилирование редактора на графах 25/100/300 узлов: drag FPS, количество render, время `commit`, evaluate time, объём localStorage.
2. Вынести карточку узла в `memo`, передавать только стабильные props; отдельно мемоизировать слой рёбер/миниатюр.
3. Во время drag обновлять координаты через transform + `requestAnimationFrame`, фиксировать graph/history/local persistence одним действием на `pointerup`; оставить клавиатурное перемещение доступным.
4. Определить границы истории: coalesce drag в одну запись undo; избежать копирования полного графа для каждого пикселя.
5. Проверить текущий debounce `localStorage` и его pagehide flush на больших документах/браузерном reload.
6. Измерить клиентские чанки до/после lazy panels; затем отдельно решить AJV split (не ломать синхронную валидацию и project imports ради теоретической экономии).

**Критерии:** количественное сравнение в отчёте; одно перемещение узла = одна операция undo; без регрессии smoke и multi-select.

### Этап 5 — безопасность и hardening (1–2 дня)

**Статус:** PATCH источника ограничен 16 KiB, body читается потоково с hard cap, поля/status/capability/source name валидируются до обращения к БД; API smoke покрывает malformed status и oversized body.

- Ограничить размер и формат PATCH источников; строго валидировать status/pin/unpin и длины полей.
- Определить deployment-модель: если один общий публичный хаб — добавить пользовательскую auth/roles перед сохранением в общую SQLite/libSQL базу; same-origin guard сам по себе не является аутентификацией.
- Проверить CSP/headers на preview и production (включая iframe embed); поддерживать только реально нужные iframe capabilities.
- Уточнить политику SSRF/URL для Embed и будущих серверных fetch: сервер никогда не должен ходить по произвольному URL пользователя.
- Разобрать `npm audit` отдельно: текущие 4 умеренные находились в dev tree; `npm audit --omit=dev` на текущем lockfile сообщил 0 runtime уязвимостей. Обновлять точечно и прогонять build/smoke, не выполнять бездумный `audit fix --force`.

**Критерии:** тесты валидации + security checklist; задокументировано, какие API публичны и какие требуют идентичности пользователя.

### Этап 6 — webhook GitHub (после этапа 1, 1 день)

**Статус:** `POST /api/webhooks/github` добавлен: HMAC SHA-256, streaming body cap 1 MiB, фильтр push/owner, durable dedupe по delivery ID с 30-дневным retention, быстрая постановка через `after()` и общий sync singleton. Нужны реальная настройка GitHub webhook и интеграционная проверка с БД; потеря фоновой задачи после аварийного завершения инстанса всё ещё компенсируется периодическим sync.

- Добавить `POST /api/webhooks/github` только для `push` нужного owner/repo; проверить HMAC SHA-256 по сырому body через `timingSafeEqual`, проверить длину сигнатуры и лимит тела.
- Не вызывать полный sync внутри webhook; дедуплицировать delivery ID, поставить событие в очередь/отметить реестр dirty.
- Вернуть быстрый 202, запускать тот же singleton sync worker; polling scheduler оставить как страховку.
- Добавить тесты неверной подписи, пустого/слишком большого body, неподдерживаемого event и повторного delivery.

**Критерии:** webhook без секрета закрыт; подпись никогда не логируется; ручной/cron/webhook триггеры сходятся на один механизм.

### Этап 7 — архитектурные решения по расширению (отдельные RFC)

Не брать в один PR с текущим hardening:
- **SQLite/libSQL**: выбран вместо PostgreSQL; дальше оценить migration path для существующих данных, write contention для нескольких serverless инстансов и backups hosted libSQL. Локальный SQLite file — один процесс/постоянный диск.
- **glTF/GLB**: Viewport export копирует procedural DataTexture в canvas-backed textures и сохраняет base-color, normal и packed metallic/roughness maps. GLB проходит glTF Transform `dedup → weld → prune`; в одном visual-smoke запуске размер уменьшился с ~2.06 MB до ~1.21 MB, при этом embedded maps остались в GLB. Optimizer — lazy-loaded; при его ошибке экспорт продолжает скачивание исходного GLB. Размер — единичное smoke-наблюдение, не обещание общего процента сжатия.

### Краткий GitHub-разбор для labs.hub (2026-12)

- **Графы:** [Rete.js](https://github.com/retejs/rete) (MIT) и [xyflow](https://github.com/xyflow/xyflow) (MIT) сильны как UI/runtime frameworks, но не заменяют `kernel` и `lab.project/1`; использовать как interaction/UX reference, не переписывать текущий редактор без измеримого выигрыша. [LiteGraph.js](https://github.com/jagenjo/litegraph.js) (MIT) полезен для идей subgraphs/keyboard UX, но upstream активность слабее.
- **3D и glTF:** [Three.js](https://github.com/mrdoob/three.js) / [R3F](https://github.com/pmndrs/react-three-fiber) / [Drei](https://github.com/pmndrs/drei) — ecosystem references, не повод смешивать imperative `ViewEngine` с React renderer. Уже внедрены [glTF Transform](https://github.com/donmccurdy/glTF-Transform) 4.5.1 (MIT, только `core`/`functions`; lazy browser imports, локальных модификаций нет) для dedup/weld/prune; проверка GLB images и PBR maps — `scripts/visual-smoke.mjs`. [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT) остаётся кандидатом для отдельного дальнейшего mesh compression pass.
- **Terrain/material:** [ProceduralTerrains](https://github.com/ZyFou/ProceduralTerrains) (MIT) близок по Infinite Terrain, GPU biomes и export, но текущий опубликованный пакет декларирует peer `three ~0.185.1`, тогда как приложение использует Three 0.187; пока не подключать, сначала сравнить архитектуру/API и дождаться совместимого release. [Material Maker](https://github.com/RodZill4/material-maker) (MIT) — reference для procedural graph UX/operator catalog, но Godot-специфичный код не встраивать.
- **CAD:** [JSCAD](https://github.com/jscad/OpenJSCAD.org) (MIT) — возможный источник для parametric design nodes. Для первых булевых mesh-узлов использован уже имеющийся `three-bvh-csg`, без новой зависимости: `mesh.boolean` поддерживает union/subtract/intersect для закрытых треугольных тел; focused tests покрывают три операции на пересекающихся кубах и оценку объёма закрытого тела; масса результата оценивается по объёму и плотности входов. Это не обещание robustness для произвольных/не-manifold meshes; Manifold (Apache-2.0) оставить кандидатом на отдельную проверку точности и Wasm footprint. [occt-import-js](https://github.com/kovacsv/occt-import-js) LGPL-2.1 и Wasm footprint требуют отдельной проверки, а [Bldrs Share](https://github.com/bldrs-ai/Share) AGPL-3.0 не брать без отдельного лицензионного решения.
- **Docking/persistence/collaboration:** [Golden Layout](https://github.com/golden-layout/golden-layout) (MIT) — reference, не замена уже покрытому тестами dock. [libSQL](https://github.com/tursodatabase/libsql) — соответствует выбранной SQLite/libSQL модели. [Automerge](https://github.com/automerge/automerge) (MIT) отложить до реальной задачи multi-user sync. Dockview исключён: GitHub не подтвердил SPDX-лицензию.
- **Security:** [OWASP Cheat Sheet Series](https://github.com/OWASP/CheatSheetSeries) — использовать для чеклистов, [OpenSSF Scorecard](https://github.com/ossf/scorecard) — для оценки supply-chain новых upstream repos.

**Политика внедрения:** не vendor-ить целые редакторы/движки. Для каждого кандидата сначала проверить совместимость Three/Next, footprint, лицензию, контрактный адаптер и измеримый выигрыш; импортировать только узкую функцию с provenance/conformance tests.
- **Группы/проекты**: stress-tests глубоких групп, ungroup/inline, миграции схемы и явное поведение unresolved module pins.
- **SDK/conformance harness**: отдельный пакет для контрактов после стабильной версии JSON schemas и golden test suite.

## Рекомендуемая последовательность ближайших PR

1. PR #2 — дождаться checks/review.
2. PR A: async sync API + статус + UI polling + тесты (без webhook).
3. PR B: содержание каталога/hash/diff + rate-limit visibility.
4. PR C: CI API smoke и единый `npm run check`.
5. PR D: измерение и memo/drag batching — только по подтверждённому профилю.
6. SQLite/libSQL follow-up: persistence and migration policy; webhook после появления надёжной очереди/sync status.

Так мы сначала закрываем текущий эксплуатационный риск синка, а затем используем наиболее практичные идеи proto-1, не копируя его архитектуру или данные без необходимости.

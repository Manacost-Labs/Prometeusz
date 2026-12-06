# Handover P4b · hearthpulse-ui-dev · `@hearthpulse/player` (оболочка плеера)

## 1. Ветка и коммиты

- Репозиторий `D:\HeartLens-main\hearthpulse-replay`, worktree
  `C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-a574bdba-10fa0cb7aabfb3d1`, ветка `claude/web-replay-player-p4b`.
- База: `claude/web-replay-player-p3` (`git reset --keep` на 9ca1918, затем P3 `4988236` — fast-forward), затем
  `git merge main` (843f3ec, P3 принят) по сообщениям координатора.
- Коммиты:
  - `2bc791f` feat(player): replay player shell: loading, states, controls, keys, dev page
  - `02c03c8` Merge branch 'main' into claude/web-replay-player-p4b
  - `cc39ce1` fix(player): sizes before reading; no snapshots beside the game
  - `f58bb4f` fix(player): the stand-in scene reads art.alias and art.missing of the pack
  - `e0d3ae5` fix(player): the dev server serves no dot folders of the pack (.cache, .staging)
  - `b55bdf1` fix(player): P4b QA and review: scene contract of 06.12, retries, timeouts, states
  - `9d78768` fix(player): deadlines per byte, cards null, partner string; tests of the error paths
- Не запушено, не слито.

## 2. Что сделано

Пакет `packages/player` (`@hearthpulse/player`), всё новое:

| Где | Что |
|---|---|
| `package.json`, `tsconfig.json` (strict, как у hpr), `eslint.config.js` (strictTypeChecked), `vite.config.ts`, `dev/serve-folder.ts`, `playwright.config.ts` | пакет, проверки, dev-сервер: `/replay-assets/` → `HP_ASSETS_DIR` (по умолчанию `D:\HeartLens-main\hs-assets`; только GET/HEAD; выход за корень и любой сегмент с точкой в начале — `.cache`, `.staging`, `..` — 404, тест `serve-folder.test.ts`), `/fixtures/` → `packages/hpr/test/fixtures`, прокси `/api` → `https://hearthpulse.net` |
| `src/mount.ts` | контракт `mountReplayPlayer` ровно как в карточке; `seek` — индекс шага с 0 |
| `src/player/player.ts` | плеер: загрузка, состояния AC13, раскладка по ширине корня (`wide`/`compact`/`narrow`, ResizeObserver), сцена 16:9, клавиши, живая область, переключатель отметок, превью |
| `src/player/playback.ts` | воспроизведение: Play/Пауза, шаг, переход, «сначала» на последнем шаге, ×1/×2/×4, reduced motion (шаг 1000 мс ÷ скорость, без анимации), команда во время анимации прерывает её |
| `src/load/source.ts`, `src/load/pack.ts` | реплей (`text`/`url`/`site` и внутренний `file` dev-страницы, таймаут 10 с; размер до чтения: gzip > 512 КиБ, текст > 8 МиБ, JSON сайта > 16 МиБ → «слишком большой», ответ читается только до предела, `Content-Length` сверх предела не читается), пакет (`current.json` → `<build>/manifest.json`), имена карт из `cards.json` пакета; «Повторить» повторяет только сбойную часть |
| `src/ui/controls.ts`, `timeline-bar.ts`, `caption.ts`, `segments.ts`, `keys.ts`, `preview.ts`, `states.ts`, `icons.ts` | панель, таймлайн (отрезки по числу шагов, бой по итогу: победа/поражение со штриховкой/ничья/без итога пунктиром, клик, перетаскивание > 4 px, подсказка), подпись шага (порт `MatchPage.Battlegrounds` BgTitle/BgAction/BgDetail), клавиши, превью полной карты (`<img>` с CDN, только мышь, 150 мс, decode ≤ 1 с), карточки состояний, значки MDI |
| `src/i18n/{index.ts,ru.json,en.json}` | 138 ключей: 34 `Match.Bg.*` и 19 других строк приложения дословно, `Player.*` из design.md + мои (§6) |
| `src/storage.ts` | `localStorage`: только `hp-replay:speed` и `hp-replay:lang`, всё в try/catch |
| `src/scene/contract.ts`, `index.ts`, `stub.ts` | контракт «Сцена» и 2D-заглушка (подпись STUB, арт пакета, ряды, рука, выбор, простое движение актёра); переключение на P4a — одна строка в `index.ts` |
| `index.html`, `src/main.ts`, `public/ui/logo.svg` (свой) | dev-страница: шапка, «Открыть файл», RU/EN, перетаскивание файла на окно, `?src=` (только свой хост), `?id=`, `?lang=en` |
| `src/player.css` | токены `--hp-*` из design.md §Э2, раскладки, фокус (двойное кольцо), состояния, reduced motion |
| `test/*.test.ts` | vitest: `keys`, `states`, `playback`, `caption` (подписи, отрезки, тексты), `storage` |
| `e2e/shots.spec.ts`, `e2e/owner.spec.ts`, `e2e/no-game.ts` | Playwright (см. §5); страж: прогон и каждый тест не идут, пока запущен `Hearthstone.exe` |
| `THIRD-PARTY-NOTICES.md`, `docs/player.md` | уведомления; документ плеера (с фразой «Coliseum and Joust are ideas only: their code was not read») |

## 3. Общие файлы

- Корневой `package.json`: в `"scripts"` добавлены `"dev": "npm run -w @hearthpulse/player dev"` и
  `"shots": "npm run -w @hearthpulse/player shots"`; остальное не тронуто.
- Корневой `package-lock.json`: обновлён `npm install` (новый пакет `@hearthpulse/player`, `@mdi/js`,
  `@playwright/test` 1.65.1 — под уже установленный Chromium 1255, `vite` 8.4.1). Конфликт с P4a — снять `npm install`.
- `packages/scene` не трогал.

## 4. Контракты

- **`mountReplayPlayer`** — как в карточке, без изменений. Внутренний `createPlayer` (не контракт) дополнительно берёт
  `source: null` (пустое состояние dev-страницы), `{ kind: 'file', file }` (файл dev-страницы: размер проверяется до
  чтения), `pickFile` (dev: «Выбрать другой файл») и `startStep`.
- **«Сцена»** — редакция 06.12 (`src/scene/contract.ts`, тип реплея `BgReplay`): `cardAt(cssX, cssY)` с контуром в CSS
  px холста, `PackError` (плеер проверяет `instanceof`), `setReducedMotion(on)`, `SceneOptions.cards` (плеер отдаёт
  загруженный `cards.json`). Всё о сцене плеер берёт из `src/scene/index.ts`.
- Подключение P4a (после слияния в main): обе строки `src/scene/index.ts` — `from '@hearthpulse/scene'` (P4a
  экспортирует `CreateScene = typeof createScene` и `CardsJson` рядом с остальными типами), удалить `stub.ts` и
  `contract.ts`, добавить `"@hearthpulse/scene": "*"` в зависимости плеера. Тест превью в `shots.spec.ts` берёт id
  нашего героя из кадра и наводит указатель туда, где заглушка рисует героя, — после P4a поправить точку. Тест смены
  reduced motion проверяет поведение (анимация шага обрывается на снимке), а не атрибут заглушки.
- `SceneOptions.cards` (решение координатора 06.12, m15): плеер всегда передаёт поле — данные `cards.json` или `null`,
  если файл не пришёл (сцена не качает его сама и рисует без имён).

## 5. Проверка

- `npm run -w @hearthpulse/player check` на `e0d3ae5`: tsc strict 0 ошибок, ESLint 0 предупреждений, vitest **120 passed,
  0 failed, 0 skipped** (keys 29, states 39, playback 10, caption 13, storage 3, serve-folder 26).
- Мутации (руками, откачены): PageUp → `back`, у `network` убран «Повторить», reduced motion анимирует, снято правило
  «сегмент с точкой не отдаётся» — каждая роняет свои тесты (последняя — 7).
- Playwright `npm run shots` (под мьютексом `Hearthpulse.LocalCheck`, `Hearthstone.exe` не запущен, Chromium 1255):
  **19 passed, 0 failed, 0 skipped** на `e0d3ae5` (06.12, 01:15–01:24, после закрытия игры). PNG, `network.json`,
  `ac8.json`, `bomb.json`, `owner.json` — `$task\shots-P4b\`: `player-wide`, `player-end`, `focus`, `help`, `marks`,
  `reduced-motion`, `narrow`, `truncated`, `dev-empty`, `error-not-hpr`, `error-constructed`, `error-constructed-en`,
  `error-no-steps`, `error-404`, `error-network`, `error-assets`, `error-webgl`, `error-too-large`, `owner-first`,
  `owner-end`. Доска на всех — заглушка (STUB); снимки сцены и AC9 — за P4a.
- AC8 на фикстуре `battlegrounds-steps` (38 шагов): первый шаг через **242 мс**, Play ×1 до конца, ошибок консоли
  нет.
- AC8 на реальном реплее владельца (копия `20261115221100-4742115a4e0b.hpr` во временной папке, ПС, 14 ходов, 674 шага,
  `e2e/owner.spec.ts` с `HP_OWNER_REPLAY`): первый шаг через **222 мс**, Play ×1 прошёл все 674 шага за 511 с, ошибок
  консоли 0, запросы только к `localhost:5183`.
- AC13 `too-large` в браузере: gzip-«бомба» 513 692 Б (< 512 КиБ, ≈ 500 МБ нулей после распаковки), выбранная
  файлом, — карточка «Файл реплея слишком большой» через 65 мс (распаковка остановилась на 8 МиБ, `decodeHpr` P3).
- `network.json`: хосты только `localhost:5183` и `cdn.hearthpulse.net` (рендеры CDN и `/api` в тестах отвечает
  сам тест — сеть наружу не ходит).

## AC

| AC | Итог | Чем |
|---|---|---|
| AC8 | закрыт (на заглушке сцены) | `shots.spec.ts` (фикстура: 242 мс, Play ×1 до конца, 0 ошибок), `owner.spec.ts` (реплей владельца: 222 мс, 674 шага, 0 ошибок); `?id=` — через перехват `/api` |
| AC12 | закрыт | `keys.test.ts`, `playback.test.ts`; Playwright: клавиши = кнопки, таймлайн клик/перетаскивание, имена и фокус, `reducedMotion` (ни одного `data-animating=true`, отметки включены), 360×640 (`narrow.png`: доска целиком, 8 кнопок ≥ 40×40, без горизонтальной прокрутки) |
| AC13 | закрыт | `states.test.ts` (загрузчик → состояние для каждого случая, размеры до чтения); Playwright `error-not-hpr`, `error-constructed`(+`-en`), `error-no-steps`, `error-404`, `error-network` → «Повторить», `error-assets` → «Повторить», `error-webgl`, `error-too-large`, `truncated`; «нет арта» — у заглушки (событие `missing-art`), настоящая заглушка существа — P4a |
| AC15 (сеть и `localStorage`) | закрыт | `storage.test.ts`; Playwright: `localStorage` = `hp-replay:lang`, `hp-replay:speed`, cookies нет; `network.json` — хосты `localhost:5183`, `cdn.hearthpulse.net`. Состав сцены AC15 — P4a |

## 6. Отклонения и решения

- Отметки шага: переключатель в панели (кнопка `crosshairs`, `aria-pressed`), выключен по умолчанию, включён при
  `prefers-reduced-motion` (решение координатора 05.12, п. 4); на время воспроизведения плеер выключает их в сцене,
  кроме reduced motion. Новые ключи: `Player.Control.Marks` («Показывать отметки шага» / "Show step marks"),
  `Player.Control.MarksTip`. В `narrow` кнопок 8, а не 7: при 360 px — по 40 px с зазором ≈ 3 px; ниже 344 px кнопки
  сжимаются до 36 px (сетка `minmax(36px, 40px)`).
- Строка правообладателя — формулировка L-m1 (решение координатора, п. 6), en — мой перевод в духе `NOTICE.txt`
  контракта. В `wide` она в одну строку, в `narrow` — 3 строки; высота подвала берётся по факту, сцена уменьшается.
- `TOO_LARGE` (P3 4988236): своё состояние `too-large`, ключи `Player.Error.TooLarge.Title/Body` («Файл реплея слишком
  большой» / "The replay file is too large"; текст — предел 8 МБ и куда идти), глиф `file-cancel-outline`, на dev —
  «Выбрать другой файл».
- Поповер клавиш — список `ul`, а не `dl`: строки `Player.Help.*` целые («Пробел — воспроизвести или пауза»), резать
  их на термин и описание не стал.
- Пробел — play/пауза на всём документе, как в design §П2, кроме кнопок вне плеера (шапка dev-страницы), кнопок
  поповера клавиш и «×» полосы: там Пробел нажимает саму кнопку.
- Имена карт: `cards.json` пакета на языке интерфейса → `cardNames` сайта (русские, и при en) → «Неизвестная карта».
- Неверный `?src` (чужой хост) игнорируется: пустое состояние dev-страницы.
- Ключи, которые скопированы по design.md, но плеер сам не использует: `Match.Bg.Card.*`, `Match.Bg.Keyword.Venomous`,
  `Match.Bg.Choice.*`, `Match.Header.Place`, `Match.Player.Table.Partner` (для сцены/подсказок), `Player.Error.NoScript`
  (для `embed.html` P6; на dev-странице тот же текст в `<noscript>`).
- Проверка WebGL перед созданием сцены — пробным холстом (контекст сразу освобождается). При сбое сцены после старта
  («Повторить») плеер ставит новый холст: WebGL-контекст старого может быть потерян.
- `README.md` корня называет плеер «PixiJS player» — устарело после «Точь-в-точь», это файл координатора.
- Снимки AC9 и сцены — только с настоящей сценой P4a (указание координатора); снимки этого пакета — оболочка.
- Адрес арта карты оболочка не строит (превью — рендер CDN). Заглушка сцены строит `art/<alias[cardId] ?? cardId>.webp`
  и не запрашивает карты из `art.missing` (пакет P2 81a0aa4). Шрифтов в `public/fonts/` нет: цифры рисует сцена (бриф).
- **Инцидент 06.12:** моя обёртка мьютекса проверяла `Hearthstone.exe` только до ожидания мьютекса; прогон получил
  мьютекс в 0:14, после запуска игры владельцем (0:09:50), и снял один кадр (`owner-first.png`) до остановки по слову
  координатора. Кадр удалён. Исправлено: обёртка проверяет игру и после мьютекса, а `e2e/no-game.ts` (globalSetup и
  каждый тест) не даёт Playwright работать при запущенной игре.

## 7. Что не проверено

- Настоящая 3D-сцена P4a: всё проверено на заглушке; AC9–AC11, AC14 и снимки сцены — за P4a.
- `?id=` против живого сайта через прокси: в тестах `/api` отвечает Playwright (404, 503, затем фикстура).
- Safari/Firefox и касание: только Chromium; ветка без `DecompressionStream` — vitest (`no-gzip`), не в браузере.
- Экранный диктор (Narrator/NVDA) вживую не слушался: проверены роли, имена и `aria-live` в DOM.
- Сравнение с записью игры (AC25) — не мой пакет.

## 8. Доработка по QA и ревью (qa-P4b.md «вернуть», ревью «после M1»)

Коммит: `b55bdf1`. Закрыто:

| Пункт | Что сделано | Тест |
|---|---|---|
| M1 | контракт «Сцена» 06.12 в `contract.ts`/`index.ts`; `cardAt` обязателен, ответ проверяет `validSpot` (строка id по регулярке, конечный контур — `undefined` и «голый» id не проходят), место — `previewBox`; `PackError` — класс, `instanceof`; заглушка по новому контракту | `preview.test.ts` (10); e2e: `src` превью = id нашего героя в кадре, превью правее указателя |
| m2 | `cards.json` грузится один раз, идёт в `SceneOptions.cards` и в имена подписей | — (по коду; e2e AC8) |
| m7 | смена `prefers-reduced-motion` → `scene.setReducedMotion` | e2e: `emulateMedia` во время работы → холст заглушки `data-reduced-motion="true"`, отметки включены |
| Q1 = m5 | упавшая задача (реплей, пакет, `cards.json`) забывает себя; одно «Повторить» перезапрашивает всё упавшее и оставляет пришедшее | e2e: API и `current.json` 503 → одно «Повторить» → плеер, `current.json` запрошен 2 раза; сбой пакета → реплей запрошен 1 раз |
| Q2 = m1 | срок 10 с на запрос и всё тело (`fetchBody`): реплей → `network`, пакет → `assets`, `cards.json` → без имён; потолки JSON пакета (4 КиБ / 4 МиБ / 16 МиБ) | vitest: тело встало после заголовков → `network`/`assets`/нет имён; тело оборвалось → `network` |
| Q3 = m4 | любое исключение загрузки → «Непредвиденная ошибка»; чтение выбранного файла в `try` → `unknown`; отказ `show()` останавливает воспроизведение → `unknown` | vitest (`loadReplay` с нечитаемым файлом, `Playback` с отказом сцены); e2e `File.arrayBuffer` отклоняется → `unknown` |
| Q4 | `user-select: none` на таймлайне | e2e: после перетаскивания выделение пусто |
| Q5 | битый `?src` (`http://[`) → пустое состояние | e2e |
| Q6 = m9 | `aria-valuetext` на любом шаге боя с итогом добавляет подсказку отрезка («… · поражение, урон по вам N») | vitest `timelineValueText`; e2e на шаге боя |
| m3 | этап загрузки хранится в поле; карточка через 160 мс показывает текущий этап | e2e: `manifest.json` задержан 1,5 с → «Загружаем стол и карты…» |
| m6 | `webgl-lost` → своя карточка «Стол перестал отображаться» с «Повторить» (новый холст и сцена, реплей и пакет из памяти) | e2e: `webglcontextlost` на холсте → «Повторить» → плеер |
| m8 | `narrow`: колонки `2 × minmax(32, 40)`, `minmax(40, 48)`, `5 × minmax(32, 40)`, кнопки на всю колонку | e2e 320×640: 8 кнопок не пересекаются; 360×640: все ≥ 40×40 |
| m10 | `pipeline(open(file), res)`: ошибка чтения закрывает ответ, сервер жив; оборванный запрос закрывает поток | vitest на настоящем http-сервере (2) |
| m11 | `watchNoGame`: каждые 5 с проверка игры, при запуске страница закрывается (тест падает); `owner.spec` ждёт конца кусками по 5 с со стражем | — (страж; прогон при закрытой игре) |
| m12 | `TooLarge.Body` называет оба предела (512 КБ сжатого, 8 МБ текста); `AssetsDev` — «Пакет ассетов не прочитался из /replay-assets/…» | — (тексты) |
| m13 | gzip без `DecompressionStream` → своя карточка «Браузер не открывает сжатые реплеи» | vitest (`DecompressionStream` удалён) |
| README | «PixiJS player» → «the player around the board: loading, states, controls, keyboard and the dev page» | — |
| Пробелы QA | чужой `?src` не запрашивается (по хосту запросов); повтор → без анимации (`1:true`, `2` без анимации); `aria-live` off/polite с фразой; ровно 512 КиБ gzip и 8 МиБ текста допускаются; сбой пакета не перезапрашивает реплей | vitest и e2e |
| Ниты ревью | имена — только собственные строки таблиц (`toString`, нестроковые `cardNames` → «Неизвестная карта»); `hp-replay:speed` пишется только при смене; проверка хостов — в `afterAll`; `Player.Control.Marks` — «Отметки шага» | vitest |
| Координатор 06.12 | dev-сервер отдаёт `/scene-data/` из `HP_SCENE_DIR` (умолчание — как у `packages/scene`), с тем же правилом точечных папок | e2e |

Новые ключи (ru/en): `Player.Error.NoGzip.*`, `Player.Error.WebGlLost.*`; изменены `Player.Error.TooLarge.Body`,
`Player.Error.AssetsDev`, `Player.Control.Marks`. Не сделано: оптический сдвиг глифа `play`, слежение за сменой
`devicePixelRatio`, ↑/↓ на слайдере (QA: «мелочь, без возврата»), путь по умолчанию `HP_ASSETS_DIR` для CI (P6).

Проверка на `b55bdf1`: tsc strict 0, ESLint 0, vitest **142 passed, 0 failed, 0 skipped** (keys 29, states 45, playback 11, caption 15, preview 11, serve-folder 28, storage 3); Playwright **28 passed, 0 failed, 0 skipped** (06.12, 02:2x, игра закрыта, под мьютексом, страж `watchNoGame`), PNG и json в `$task\shots-P4b\` (добавились `narrow-320`, `error-webgl-lost`, `error-unknown`); реплей владельца (копия, 674 шага) — первый шаг 141 мс, Play ×1 за 510 с, 0 ошибок, запросы только к `localhost:5183`.

## 9. Мелочи после приёмки (повторные QA и ревью на `b55bdf1`)

Коммит: `9d78768`.

| Пункт | Что сделано | Тест |
|---|---|---|
| m14 | срок: 10 с до заголовков и 10 с без единого байта тела (таймер сдвигается на каждом куске), для реплея, API и пакета | vitest: 8 кусков с паузой 10 мс при сроке 40 мс → `ok`; вставшее тело → `network`/`assets` (как было); порча (таймер не сдвигается) → красный |
| m15 | `SceneOptions.cards?: CardsJson \| null` (тип как у P4a); плеер всегда передаёт поле: данные или `null`, если `cards.json` не пришёл | e2e: `cards.json` 503 → плеер на шаге 1, запрос `cards.json` один |
| m16 | рецепт подключения в `docs/player.md` и §4 (P4a экспортирует `CreateScene`); тест смены reduced motion проверяет поведение: шаг «Конец игры» (1 с) обрывается на снимке за < 0,7 с, отметки включаются; заглушка, как P4a, обрывает анимацию в `setReducedMotion(true)`, атрибут `data-reduced-motion` убран | e2e |
| R1 | тесты: исключение при первой раскладке стола (`ready()` → `resize`) → `unknown`; шаг, который сцена не может показать, → `unknown` и «Обновить страницу» | e2e (2) |
| R2 | при отказе `show` `Playback` сначала зовёт `onError`, уведомление в сломанную сцену не глотает ошибку; вызовы сцены вне `show` (`resize`, `setMarks`, `setReducedMotion`) — через `safely` → `unknown`; `dispose` сломанной сцены не мешает показать ошибку | vitest: `show` отклоняется, `onChange` бросает → `onError` ровно один раз; порча порядка → красный |
| R3 | тесты потолков JSON пакета: `current.json` ровно 4 КиБ — да, +1 — `assets`; `manifest.json` 4 МиБ — да, +1 — `assets`; `cards.json` 16 МиБ — да, +1 — без имён | vitest |
| R4 | `cards.json` запрашивается сразу после манифеста, пока читается реплей; `docs/player.md` так и пишет | — (по коду; e2e AC8) |
| Координатор | `SceneOptions.strings: { partner }` из нового ключа `Player.Scene.Partner` (ru «Напарник», en «Partner») | — (по коду) |
| R5 | ru: `WebGlLost.Body` — «Браузер сбросил графику — так бывает после спящего режима или смены видеокарты…»; `AssetsDev` — «Не удалось прочитать пакет ассетов из /replay-assets/…»; en `WebGlLost.Body` — с тире | — |

Проверка на `9d78768`: tsc strict 0, ESLint 0, vitest **145 passed, 0 failed, 0 skipped** (keys 29, states 47, playback 12, caption 15, preview 11, serve-folder 28, storage 3); Playwright `shots.spec.ts` **30 passed, 0 failed, 0 skipped** (06.12, игра закрыта, под мьютексом). `owner.spec.ts` в этом заходе не гонялся: путь загрузки реплея проверен фикстурой AC8 (Play ×1 до конца, 0 ошибок).

## 10. Подключение настоящей сцены (P4a в main)

Коммиты: `293dbc3` слияние `main` 650c054 (P2 + P4a; в индексе только сторона `main`), `4e4a119` feat(player): the real
3D scene of @hearthpulse/scene, `d66df89` слияние `main` 9ff698f (без конфликтов), `647dee8` docs(player): the board is
@hearthpulse/scene. Не запушено, не слито.

- `src/scene/index.ts` — `createScene`, `PackError` и типы из `@hearthpulse/scene`; `stub.ts` и `contract.ts` удалены;
  `"@hearthpulse/scene": "*"` в зависимостях плеера. `Error('webgl-unavailable')` сцены → состояние `webgl`. Правило M5:
  после отказа `createScene` холст тот же, после `dispose()` — новый (так и было).
- **Общий файл:** `packages/scene/package.json` — одна строка, `playwright-core` 1.52.0 → 1.65.1 (решение координатора
  «выровняй»): в воркспейсе один Playwright (`npm ls playwright-core` — только 1.65.1; сцена и так запускает Chromium
  1255 этой версии). Vite остаётся двумя версиями (сцена 8.3.8, плеер 8.4.1) — не трогал.
- e2e: снимки AC9 настоящей сцены в моменты design.md §П1 (`tavern`, `buy-mid`, `play-mid`, `combat-start`,
  `attack-mid`, `deaths-mid`, `combat-end`; рендеры карт — настоящий CDN, ошибок консоли 0). Тесты R1 на заглушке
  (сломанный 2D-холст) с настоящей сценой не воспроизвести: она строит снимок шага синхронно и рисует в своём цикле
  кадров. Вместо них — «сцена сломалась после старта (её resize бросает)» → «Непредвиденная ошибка»; ошибки страницы в
  этом тесте ожидаемы (тот же сломанный `gl.viewport` бьёт и в цикл кадров сцены до её закрытия). Отказ `show` и
  бросающее уведомление по-прежнему держит vitest `Playback`.
- Проверка: `npm run check` всего воркспейса — hpr 113, player 145, scene 132, все зелёные (tsc, ESLint 0). Playwright
  (06.12, игра закрыта, под мьютексом, страж `watchNoGame`): `shots.spec.ts` **30 passed**; `owner.spec.ts` в общем
  прогоне — **упал по сроку первого шага: 3,36 с** (тест шёл первым, холодный dev-сервер и кэш файлов, `owner-cold.json`),
  при этом 674 шага ×1 за 613 с, ошибок 0; отдельный повтор — **passed: первый шаг 1,21 с**, 674 шага ×1 за 618 с, ошибок
  0, хосты `localhost:5183` и `cdn.hearthpulse.net` (`owner.json`). Фикстура AC8 в том же прогоне — первый шаг через 0,73 с,
  Play ×1 до конца, ошибок 0 (`ac8.json`). Рисование — SwiftShader (headless Chromium без GPU), в обычном браузере с GPU быстрее; на
  холодном старте запас по AC8 малый — замер на ПК владельца в обычном Chrome не делал.
- `network.json`: хосты только `localhost:5183` и `cdn.hearthpulse.net` (246 адресов).

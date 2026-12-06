# Handover P2c — рендеры карт в пакете ассетов (раздел `renders`)

Роль hearthpulse-core-dev, репозиторий hearthpulse-replay, worktree
`C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-29f89867-595057a60a298999`, ветка `claude/web-replay-player-p2c`
поверх `main` a75b9a3. Не запушено, не слито.

Разделы 1–7 — первый заход (7a9e5bb); второй заход по QA и ревью — раздел 8, его числа заменяют прежние.

## 1. Коммиты

- `f87d4f2` feat(pipeline): card renders from HearthstoneJSON in the pack
- `7a9e5bb` feat(scene,player): card renders from the pack, the CDN as fallback

22 файла, +1054 / −85. Файлов рендеров и ассетов в git нет (`check_no_assets` OK).

## 2. Что сделано и где

**Конвейер** (`pipeline/hp_assets/renders/`):
- `__init__.py` — логика. Карты: все из `cards.json` пакета с типом из `TYPES` (MINION обычные и золотые, SPELL,
  BATTLEGROUND_SPELL, HERO, HERO_POWER, BATTLEGROUND_TRINKET, BATTLEGROUND_QUEST_REWARD, BATTLEGROUND_ANOMALY,
  BATTLEGROUND_HERO_BUDDY) — 4984 карты. Для каждой карты и локали (ru → ruRU, en → enUS) берётся первая папка HSJSON,
  где карта есть: `bgs/<version>/<locale>/512x/<id>.png`, затем `render/…`. Версия: сборка `cardsSource`, если HSJSON
  отдаёт по ней рендеры (проба трёх магазинных существ), иначе `latest`. Не больше 8 запросов одновременно, по 3
  попытки (`cards.fetch_bytes`); 404 запоминается на неделю; запрос, упавший после попыток, попадает в `missing` и
  повторяется в следующий раз (в следующую папку не проваливается); больше 2 % упавших — `RenderError`, пакет не
  трогается. Оригиналы — `.cache/renders/<version|latest-<build>>/<kind>/<locale>/<id>.png`, кэш другой версии
  удаляется. Кодирование — потоки (`--jobs`, по умолчанию 4; Pillow отпускает GIL, 4 потока ×3,8).
- `build.py` — отдельная команда `python -m hp_assets.renders.build --out <hs-assets> [--build …]`: staging (жёсткие
  ссылки живого пакета) → рендеры → манифест → verify → `swap_in`, под мьютексом `Hearthpulse.LocalCheck`. Клиент не
  читает, стража игры нет.
- `hp_assets/build.py` — тот же шаг в полной сборке (после `art`), раздел `renders` в манифесте после `art`,
  `RenderError` → код 1, строка итога с числом рендеров.
- `hp_assets/verify.py` — `check_renders`: шаблон, локали, форма `source` и версия, `kinds`, для каждого языка ровно
  файл или запись `missing` на каждую карту нужных типов и ничего лишнего, `count`, `byKind`, формат WEBP и размер
  каждого файла (`size` / `sizes`). Пакет без раздела проходит (плеер тогда берёт CDN).

**Сцена** (`packages/scene`): `pack.ts` читает раздел (`PackInfo.renders`), `renderUrls(pack, id, lang)` = [файл
пакета на языке интерфейса, CDN `thumb.webp`] (только CDN, если карта в `missing` или раздела нет);
`isCardPicture` — квадратный ответ CDN (голый арт) считается неудачной загрузкой. `assets.ts`: `CardTextures.render`
идёт по цепочке — неудача файла пакета → перерисовка → следующий кадр просит CDN (без заглушки между ними); неудача
CDN → именная заглушка §Э1. `scene.ts`: `textureUrls`/`aheadUrls` получили `lang`, предзагрузка берёт первый адрес
цепочки; `loadCard` отбрасывает квадрат с CDN.

**Плеер** (`packages/player`): превью при наведении — `previewSources` (файл пакета, затем CDN `full.webp`), общий
бюджет 1 с на оба, квадрат с CDN не показывается, высота — по пропорциям самой картинки (512×776 у пакета).

**Документы**: `docs/assets.md` (таблица, пример манифеста, раздел `renders`, шаг 4 сборки), `docs/scene.md`,
`docs/player.md`, `pipeline/README.md`.

## 3. Правки общих файлов (вне новых)

- `pipeline/hp_assets/build.py` — импорт, одна строка вызова в `build_stage`, ключ `renders` в манифесте, `RenderError`
  в `main`, строка итога.
- `pipeline/hp_assets/verify.py` — `RENDER_SOURCE`, функция `check_renders`, её вызов и два поля итога.
- `pipeline/tests/test_manifest.py` — фейк отдаёт рендер BG19_010 из `bgs`, ожидание раздела `renders`, 10 новых
  случаев поломки манифеста, лишний файл в `renders/`.
- `packages/scene/src/{pack,assets,scene,index}.ts`, тесты `assets/pack/textures.test.ts`.
- `packages/player/src/{player/player.ts,scene/index.ts,ui/preview.ts}`, `test/preview.test.ts`, `e2e/shots.spec.ts`
  (ожидание `src` превью: файл пакета, если карта не в `missing.ru`, иначе CDN).

## 4. Контракты

- «Пакет ассетов» дополнен разделом `renders` (источник правды — `docs/assets.md`):
  `{pattern: "renders/{lang}/{cardId}.webp", locales: {ru: "ruRU", en: "enUS"}, version, source:
  "hsjson:{kind}/<version>/{locale}/512x/{cardId}", kinds: ["bgs", "render"], types, encoding, size: [512, 776],
  sizes?: {lang: {id: [w, h]}}, count: {ru, en}, missing: {ru: [...], en: [...]}, byKind: {lang: {render: [...]}}}`.
- `@hearthpulse/scene` экспортирует `packRenders`, `renderFile`, `isCardPicture`, тип `PackRenders`;
  `textureUrls(state, pack, goldenOf, lang)` и `aheadUrls(…, lang)` — новый параметр `lang`. Контракт «Сцена»
  (`createScene`) не менялся: язык уже был в `SceneOptions.lang`.
- `HoverPreview` получает функцию источников вместо `cardImageBase`; `mountReplayPlayer`/`cardImageBase` не менялись.
- P8 (сайт): папку `/replay-assets/<build>/renders/` раздавать как остальной пакет (`immutable`), +498 МБ.

## 5. Проверки

На HEAD 7a9e5bb, Windows 11, Python 3.13.12, Node 24.19.0:

| Проверка | Результат (база a75b9a3) |
|---|---|
| `uv run --project pipeline pytest` | 224 passed, 2 skipped (было 196/0/2; +28: `test_renders.py` 18, `test_manifest.py` +10) |
| `uv run --project pipeline ruff check` | All checks passed |
| `python -I pipeline/check_no_assets.py` | OK |
| `npm run check` | hpr 113/0, player 148/0 (было 145), scene 136/0 (было 132); tsc strict и eslint без замечаний |
| `python -m hp_assets.verify …\37.2.0.258741` | OK |

**Настоящий раздел** в `D:\HeartLens-main\hs-assets\37.2.0.258741` (staging → verify → swap, current.json не менялся):

| | ru | en |
|---|---|---|
| файлов | 3775 (bgs 2728, render 1047) | 3770 (bgs 2704, render 1066) |
| пропусков (`missing`) | 1209 | 1214 |
| вес | 251,8 МБ (в среднем 68,3 КБ) | 246,5 МБ (66,9 КБ) |

- Версия `latest`: HSJSON не отдаёт рендеры по номеру сборки (`render/258741/…` и `bgs/258741/…` — 404).
- Покрытие (ru): обычные существа 1409/1413 (магазинные 1368/1369), заклинания ПС 229/229, аксессуары 420/420,
  награды 73/73, аномалии 112/112, силы героя 174/174, герои 531/817, SPELL 302/370, приятель 0/1, **золотые
  существа 525/1375** (у `bgs` золотых нет, у `render` — только старые).
- Размер: 512×776; 512×774 у 2 (ru) / 3 (en) файлов — в `sizes`.
- Пакет: 609,5 → 1108 МБ. Кэш оригиналов: 4,3 ГБ на D: (обе папки, обе локали).
- Время: первый прогон (только `render`) 403 с, второй (`bgs`, `render` из кэша) 354 с, повторный — 11 с, 0
  изменённых файлов, запросов к HSJSON — только 3 пробы версии.

**Замер формата** (36 рендеров 512×776 RGBA, ru и en; `shots-P2c\format-text-2x.png` — текст карты ×2: оригинал |
q90 | q95):

| Вариант | Средний вес | Кодирование | PSNR мин / ср. (по непрозрачным) |
|---|---|---|---|
| PNG HSJSON | 439 КБ | — | — |
| WebP lossless, method 4 | 268 КБ | 562 мс | без потерь |
| WebP lossless, method 6 | 264 КБ | 4060 мс | без потерь |
| WebP q95, method 4 | 86,6 КБ | 68 мс | 35,7 / 37,4 дБ |
| **WebP q90, method 4** (выбран) | **61,6 КБ** | **67 мс** | 34,8 / 36,3 дБ |
| WebP q90, method 6 | 60,1 КБ | 1232 мс | 34,8 / 36,2 дБ |
| WebP q85 / q80, method 6 | 46,5 / 38,6 КБ | ~1200 мс | 32,9 / 31,8 мин |

Альфа во всех lossy — без потерь (`alpha_quality=100`, макс. ошибка 0). При ×2 текст q90 не отличим от оригинала.
Lossless дал бы ≈2 ГБ на раздел против 0,5 ГБ, при показе карта всё равно уменьшается (рука ~150–250 px, превью
180–300 px по ширине).

**Снимки** (`shots-P2c\`, копия реплея владельца 20261115221100-4742115a4e0b.hpr во временной папке, удалена;
браузер — под `run-locked.ps1`, Hearthstone.exe закрыт):

| Пара | Что видно |
|---|---|
| `before/after-hand-and-bob-spell.png` (шаг 88) | рука из трёх карт и заклинание в ряду Боба: голые арты с белыми полями → карты ПС с текстом и звёздами таверны |
| `before/after-discover.png` (шаг 80) | Discover: два голых арта из трёх → три карты |
| `before/after-hand-golden.png` (шаг 133) | золотая `BG34_637_Gt` (рендера нет нигде): голый арт → заглушка §Э1 с именем; остальные карты руки → рендеры |
| `before/after-hover-preview.png` (шаг 88) | превью: CDN `full.webp` → `renders/ru/BG35_912.webp` пакета |
| `before/after-play-40ms.png`, `-120ms.png` (шаг 13) | карта в руке: «Fortify» с CDN (англ.) → «Укрепление» из пакета |

«До» для руки, Discover, золотой и превью снят на коде ветки с ответом 404 на `/renders/` (до добавления проверки
квадрата — это путь main: CDN `thumb.webp`/`full.webp`); «до» для розыгрыша — на dev-сервере координатора (5173,
main a75b9a3, тот же пакет). Сеть «после»: рендеров из пакета 16, запросов к CDN 4 (карты из `missing`). Ошибок
страницы 0. Скрипт снимков — `shots-P2c\p2c-shots.ts` (не в git).

## 6. Отклонения и открытое

- **Источник: `bgs` первым, `render` вторым** (решение координатора называло `render/latest`). Причина, проверено
  06.12: `render/` — карта режима «Стандарт» (кристалл маны вместо звёзд таверны) и без свежих карт ПС: первый прогон
  только по `render` дал 2073 из 4984, без `BG36_345` (Подозрительный надзиратель со скриншота владельца), `BG35_951`,
  `BG28_800`, `BG36_240`; `bgs/` — карта ПС как в игре (звёзды таверны) и со свежими картами. Образцы:
  `shots-P2c\hsjson-bgs-BG36_345.png`, `hsjson-render-BG21_013.png`. Источник тот же (art.hearthstonejson.com).
- **Золотые**: у `bgs` их нет; `render/<id>_G` есть только для старых карт и выглядит как обычная карта «Стандарта»
  (простая рамка, кристалл маны 0) с золотыми текстом и статами (`hsjson-render-golden-BG27_013_G.png`). 850 золотых
  без рендера идут на CDN; там для новых карт голый арт → теперь заглушка §Э1. Вопрос к координатору/следующему
  пакету: показывать ли для таких золотых рендер обычной карты пакета (верная рамка ПС, но обычные статы и текст).
- **Голый арт CDN распознаётся по форме**: квадрат (360×360 `thumb`, 512×512 `full`), карта — вертикальная (360×497,
  360×546, 404×558, 512×776). Заголовок `X-Card-Image-Source: fallback` есть, но без `Access-Control-Expose-Headers`
  страница его не прочтёт.
- **Модуль — пакет `hp_assets/renders/` (`__init__.py` + `build.py`)**, а не `renders.py`: команда
  `python -m hp_assets.renders.build` требует пакета.
- **Пропорции**: рендер 512×776 (0,660) и квад карты сцены 360×546 (0,659) совпадают — сцена не растягивает,
  раскладку не трогал. Превью плеера считало 404×558 — теперь берёт пропорции картинки.
- **Повторная загрузка пропуска**: через неделю `bgs` спрашивается снова и для карт, взятых из `render` (могли
  появиться в `bgs`).
- Запросы `latest` в кэше привязаны к сборке клиента (`latest-37.2.0.258741`): после патча раздел скачивается заново
  (~4 ГБ), кэш прежней сборки удаляется.

## 7. Не проверено

- Полный e2e плеера (`npm run shots`, Playwright 5183) не запускался: изменено ожидание `src` в тесте превью — его
  прогон за QA. Снимки P2c сняты своим скриптом.
- Кадр полёта карты из руки в слот не пойман на PNG (снимок WebGL приходит позже 350 мс полёта); летящий объект —
  тот же `hand` с той же цепочкой источников.
- Полная сборка `python -m hp_assets.build` на клиенте не запускалась (шаг рендеров в ней покрыт синтетическими
  тестами `test_manifest.py`); настоящий раздел собран отдельной командой.
- Safari / Firefox, раздача 498 МБ с сайта (P8).

## 8. Второй заход (по `qa-P2c.md` и ревью `HPReplay-claude-web-replay-player-p2c.md`)

Коммиты поверх 7a9e5bb, не запушено, не слито:
- `80bb054` fix(pipeline): renders step guarded, heroes from the CDN, CDN placeholders listed
- `6c62448` fix(scene,player): CDN placeholders get the stand-in, renders decoded at 360 px

| Пункт | Что сделано | Тест |
|---|---|---|
| M1 | `renders.build`: `ClosedGuard`, код 2 до мьютекса, после ожидания и перед `swap_in`; страж передаётся в шаг (между языками и перед опросом CDN); фраза «so the game may run» убрана | `test_the_command_stops_with_code_2_while_the_game_or_battle_net_runs` (×2), `test_the_game_starting_during_the_renders_stops_them_and_keeps_the_pack` |
| Q1 | пакет (`current.json`/`--build`, имя папки, `manifest.json`) проверяется до мьютекса; тесты команды подменяют мьютекс и `running_processes` | `test_the_command_without_a_pack_builds_nothing_and_never_waits_for_the_mutex` (мьютекс-заглушка падает, если в него вошли) |
| Q2 | герои — без HSJSON (сразу в `missing` → CDN, рамка ПС); `render` не берётся для карты без стоимости и текста в данных HSJSON. Силы героя, аксессуары, аномалии, награды — все из `bgs` (вид ПС), беды нет. Рендеры героев из пакета удалены | `test_heroes_and_blank_cards_are_never_taken_from_the_constructed_renders`, `kinds_of` |
| Q3 | сборка читает миниатюру CDN (GET, ≤ 2 МБ) для карт без рендера раз в сутки; `renders.cdnPlaceholder` — то, что CDN не рисует картой: `placeholder`, квадратный голый арт, сгенерированная карта с белым окном арта (доля белого в окне 0,66–0,77 против 0,00). `fallback`-рамки героев 330×429 — карты. Сцена и превью таким картам сразу дают заглушку §Э1 / ничего, без запроса | `test_what_counts_as_a_card_on_the_cdn` (6), `test_the_cdn_answer_is_read_from_its_header_and_its_picture`, `test_the_cdn_is_asked_once_a_day_and_its_last_answer_stands_offline`; vitest `renderUrls`/`previewSources` |
| Q4 = m5 | `isCardPicture(url, w, h, cdnBase)`: сцена — своя база CDN, превью — настроенный `cardImageBase` | vitest: `/api/card-image/` 512×512 → не карта |
| Q5 + m7 | обёртка `refusingBareArt` (загрузчик сцены) — тест через `TextureCache` и `CardTextures`; `firstPicture` (превью) — 5 тестов: пакет, отказ → CDN, квадрат, общий срок, смена карты; порог 2 % — 1/67 проходит, 2/67 останавливает; e2e: заглушка CDN — вертикальный PNG 2×3, новый тест «карта без рендера: вертикальный ответ CDN показан, квадрат — нет» | см. слева |
| Q6 + m6 | `pipeline/THIRD-PARTY-NOTICES.md`, `packages/player/THIRD-PARTY-NOTICES.md` — рендеры HSJSON в пакете; `docs/scene.md`, `docs/player.md` — квадрат с CDN = отказ, `cdnPlaceholder`, 360 px | — |
| m1 | сбой запроса: берётся оригинал более поздней папки с диска, иначе остаётся файл пакета; в `missing` — только если нет ни того, ни другого | `test_a_failed_request_takes_a_later_folders_original_or_keeps_the_packs_file` |
| m2 | проба версии и ответы CDN — раз в сутки, без сети действует последний ответ; сетевые ошибки пробы не роняют сборку; кэш другой версии удаляется только после удачного прогона; фраза в docs исправлена | `test_offline_with_a_warm_cache_the_section_is_the_same`, `test_latest_is_used_when_the_build_has_no_renders_and_the_answer_is_kept_a_day`, `test_the_render_cache_of_another_build_is_removed_only_after_a_good_run` |
| m3 | `fetch_bytes(limit=)` (4 МБ на рендер, читается не больше), размер 512×776 ± 4, `CARD_ID`/`VERSION`/`BUILD` через `fullmatch` (и в verify), версия и сборка проверяются до запросов | `test_a_picture_that_is_not_a_render_stays_out_of_the_pack` (4000×6000, 64×97, не PNG), `test_a_body_over_the_limit_is_refused`, `test_fetch_bytes_stops_reading_over_its_limit`, `test_a_version_or_build_that_is_not_one_stops_before_any_request` (4) |
| m4 | пока у HSJSON нет карт сборки клиента (`cardsSource = latest`): ключ кэша `latest-<build>-<дата>`, 404 — сутки | `test_on_patch_day_the_renders_are_kept_for_the_day_only` |
| m8 | рендеры декодируются в 360 px по ширине (`createImageBitmap` `resizeWidth`, второй `ImageBitmapLoader`), портреты — как были; `byKind` убран из манифеста (счёт по папкам — в логе сборки) | `isRenderUrl` (vitest); замер ниже |

**Настоящий раздел** (пересобран `renders.build` со стражем, 663 с; verify OK):

| | ru | en |
|---|---|---|
| рендеров | 3233 (bgs 2728, render 505) | 3225 (bgs 2704, render 521) |
| без рендера (`missing`) | 1751 | 1759 |
| вес | 218,4 МБ | 212,8 МБ |

- `cdnPlaceholder`: 1077 из 1762 карт без рендера (золотые 829, герои 186, SPELL 57, существа 4, приятель 1). CDN рисует
  картой 685: герои 631 из 817 (на шаге 0 реплея владельца — все четыре), золотые 36, SPELL 17, существо 1.
- Манифест 289 КБ (было 301 КБ с `byKind`). Пакет 1053 МБ — в нём же пересобранная кем-то сцена (`scene` 735 узлов),
  не мой шаг. Кэш оригиналов 4,3 ГБ.

**Замеры m8** (реплей владельца, 674 шага):
- Видеопамять карт после показа всех шагов (`debug.cardTextureBytes`, с мип-уровнями): кэш 256 (предел), из них 98
  рендеров, 320,5 МБ. Рендеры при 360 px — ≈100 МБ; при 512×776 было бы ≈208 МБ (итого ≈428 МБ).
- Трасса ×4 (`npm run -w @hearthpulse/scene shots`, `REPLAY=/local-replays/owner.hpr`, бой — шаги 426–478, d3d11):
  без ограничения частоты 17 304 кадра, p50 0,7 / p95 1,1 / max 18,3 мс, > 50 мс — 0; при vsync 829 кадров, p95 16,8 /
  max 16,9 мс, > 50 мс — 0; новых программ шейдеров за ×4 — 0; `problems: []`. P4a было p95 16,85 мс.

**Проверки** на 6c62448: pytest 250 passed / 2 skipped (было 224/0/2), ruff чисто, `check_no_assets` OK, `npm run check`
hpr 113 / player 154 / scene 140 (было 113/148/136), verify настоящего пакета OK. Playwright (`npm run shots`, под
мьютексом, игра закрыта): первый прогон 30 passed / 1 failed / 1 skipped — упал AC8 (проигрывание фикстуры ×1 не
дошло до конца за 150 с, первым тестом холодного прогона); AC8 отдельно — passed за 35,8 с; повтор всего набора — 31
passed / 0 failed / 1 skipped (`owner.spec.ts` без `HP_OWNER_REPLAY`). Проигрывание от текстур не зависит.

**Снимки** (`shots-P2c\`, копия реплея владельца удалена): `v2-hero-choice.png` (шаг 0: четыре рамки героя ПС с CDN —
Q2), `v2-hand-and-bob-spell.png`, `v2-discover.png`, `v2-hand-golden.png` (золотая без рендера — заглушка без запроса),
`v2-hover-preview.png`, `v2-play-*`. Скрипты: `p2c-shots.ts`, `p2c-memory.ts` (не в git).

**Отклонения второго захода**
- Q3: один заголовок `X-Card-Image-Source` не годится. `fallback` у героев — нормальная рамка героя ПС (английское
  имя), у части карт — квадратный голый арт или сгенерированная карта с пустым белым окном. Поэтому сборка читает
  саму миниатюру (GET), а не только заголовок (HEAD).
- Золотые из `render` (505) остаются: у них есть текст и статы, правило «мана 0 и пустой текст» их не трогает. Вид —
  карта «Стандарта»; золотые рендеры композицией — следующий пакет (решение координатора).
- Нит ревью (`readRenders` бросает `PackError` на испорченный раздел) не трогал: verify такой манифест не пропустит.
- Снимок наведения на героя не получился (точка мимо героя) и удалён; превью героя с CDN проверяет e2e.

**Не проверено во втором заходе**: полная сборка `hp_assets.build` на клиенте (шаг покрыт `test_manifest.py`); старые
Safari (< 17) и Firefox (< 98), где рендеры декодируются без `ImageBitmap` в полном размере, и применяют ли новые
версии `resizeWidth`/`resizeQuality`; раздача с сайта (P8) и legal по рендерам HSJSON.

## 9. Третий заход (повторное ревью: M2, m9–m11)

Коммит `9389afc` fix(pipeline,player): renders kept across patch days, offline rebuilds, optional CDN base — поверх
`6c62448`, не запушено, не слито.

| Пункт | Что сделано | Тест |
|---|---|---|
| M2 | шестой параметр `HoverPreview` (`cardImageBase`) необязательный, по умолчанию `CARD_IMAGE_BASE` сцены (тот же адрес, что `DEFAULT_CARD_IMAGE_BASE` плеера; импорт из `mount.ts` дал бы цикл) | слияние с P4c — ниже |
| m9 | снова один кэш на сборку клиента (`latest-<build>`, без папки на день). У оригинала — отпечаток данных карты HSJSON (`stamps.json`: name, text, cost, attack, health, techLevel); карта спрашивается заново, только если её данные изменились, и до прихода нового файла держит прежний. Кэш без `stamps.json` принимается как есть | `test_on_patch_day_a_new_day_asks_only_the_404s_and_the_cards_whose_data_changed`, `test_a_cache_from_before_the_stamps_is_taken_as_it_is`, `test_a_changed_card_keeps_its_original_while_hearthstonejson_is_unreachable` |
| m10 | сбой запроса для уже известной карты (оригинал или 404) — не потеря и не идёт в порог 2 %: остаётся прежний ответ. `cards.json` latest без сети берётся из кэша любой давности с предупреждением; `english_cards` получает исходный `fetch`, а не обёртку с пределом 4 МБ | `test_offline_after_the_404_window_the_section_is_the_same` (pinned +8 дней, latest +2 дня), `test_offline_the_cached_latest_cards_of_any_age_stand` |
| m11 | `docs/assets.md` и `pipeline/THIRD-PARTY-NOTICES.md`: GET `thumb.webp` (≤ 2 МБ) раз в сутки, решают заголовок `placeholder`, квадрат и белое окно арта, рамки героев 330×429 — карты; в таблице `.cache` — `probe.json`, `stamps.json`, `cdn.json`. Фраза handover §8 про Safari/Firefox уточнена | — |
| нит | verify: нестроковый элемент `cdnPlaceholder` — `check.fail`, не `TypeError` | `test_verify_reports_a_broken_manifest` (+1) |

**Проверки на 9389afc**: pytest 256 passed / 2 skipped, ruff чисто, `check_no_assets` OK; `npm run check` player 154,
scene 140, hpr 113, tsc strict и ESLint без замечаний.

**Слияние с P4c** (`claude/web-replay-player-p4c` = `61887e1`): временная копия (`git worktree add --detach`, `git merge
--no-commit --no-ff`) — текстовых конфликтов нет (автослияние `preview.ts`, `scene.ts`); `npm ci` + `npm run check` на
дереве слияния: tsc и ESLint без ошибок, vitest hpr 113 / player 159 / scene 169, всё passed. Копия удалена, в свою
ветку ничего не слито.

**Настоящий пакет** после `9389afc`: `renders.build` (со стражем и мьютексом) — те же числа раздела (ru 3233 / en 3225,
без рендера 1751 / 1759, `cdnPlaceholder` 1077), 0 изменённых файлов рендеров, 0 новых оригиналов: кэш без отпечатков
принят как есть (записаны 4 `stamps.json`); verify OK.

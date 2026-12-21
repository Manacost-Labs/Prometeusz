# Ревью: hearthpulse-replay / claude/web-replay-player-p2 (на 094c78c)

Ветка `claude/web-replay-player-p2`, один коммит сверх `main` (база `fa63449`, скелет): `094c78c feat(pipeline): asset
pack from the installed client (P2)`. Смотрел только закоммиченное (`git diff main...claude/web-replay-player-p2`,
`git show 094c78c:<path>`). Карточка `TASK-2026-12-05-web-replay-player/task.md` (P2, AC5–AC7, контракт «Пакет ассетов»,
«Решения» — «Точь-в-точь», «Шрифт цифр», «Ограничения»), `handover-P2.md`, журнал координатора (строки 946, 950).

**Вердикт: после M1, M2.** Блокеров нет: ассетов клиента в git нет, файл шрифта нигде не пишется, клиент читается
только на чтение, перенос кода владельца помечен, чужого кода нет.

## Сводка изменений

- `pipeline/hp_assets/` (Python 3.13, uv, `UnityPy==1.25.4`): `client` (путь, сборка, Unity, страж процессов, мьютекс),
  `census` (индекс 157 975 объектов, кандидаты, контактные листы), `extract`/`mesh`/`mask` (поиск объекта, проекция
  сетки, маска портрета), `model` (GLB + JSON материалов + узлы префабов), `art`/`cards` (портреты через `CardDef`,
  HSJSON запасной, `cards.json`), `fonts` (атлас BMFont из Belwe в памяти), `manifest`/`build`/`verify`.
- `pipeline/keys.toml` (18 плоских ключей, 16 моделей, шрифт), `check_no_assets.py` (AC7), `pyproject.toml`, `uv.lock`,
  `README.md`, `THIRD-PARTY-NOTICES.md`; `docs/assets.md` (контракт пакета, соглашения координат, пересборка).
- Тесты `pipeline/tests/` — 6 файлов, 77 случаев, всё на синтетике, созданной в тесте.
- Удалены `.gitkeep` скелета (`docs/`, `pipeline/`; git показывает `docs/.gitkeep => pipeline/hp_assets/__init__.py` —
  оба пустые).

## Карточка (проход 1)

| Пункт | Итог |
|---|---|
| AC5 | выполнен: обязательные ключи, файлы, `w`/`h`, `source`, `current.json`, повтор без перезаписи (тест + handover), код 2 при запущенной игре — **только на старте** (M1). `verify` на настоящем пакете перезапустил сам: `OK` |
| AC6 | выполнен с согласованным отклонением: арт из клиента 512×512 без потерь («Точь-в-точь»), HSJSON — запасной; текст AC6 по-прежнему говорит «256×256» — правка карточки (журнал, п. 1). Поля `cards.json`, пары обычная/золотая, «нет в HSJSON — нет в пакете» — тесты `test_cards.py` |
| AC7 | выполнен по букве списка; пробелы стража — M2, m7 |
| Владение файлами | сверх списка: `fonts.py`, `model.py`, `test_images.py`, `test_model.py` — следуют из «Шрифт цифр» и «Точь-в-точь», раскрыто в handover. `model.py` (экспорт актёров существа/героя) пересекается с целью P2b, которой принадлежит только `hp_assets/scene/**` — P2b понадобятся общие правки `model.py`, `build.py`, `manifest.py`, `verify.py` (журнал, п. 2) |
| Контракт «Пакет ассетов» | расширен: `models`, `art.size` 512 + `sizes`/`sources`/`fallback`, схема `fonts.numbers`; новые необязательные ключи все из списка карточки. Описано в `docs/assets.md`, в карточку не перенесено (журнал, п. 2) |
| Набор глифов | `0123456789+-,./kMB` — решение координатора (7) от 05.12 |
| `.gitignore` | не тронут, нужные строки уже есть |
| Коммит | без `Co-Authored-By` и атрибуции |

## Проблемы

### Blocker

Нет.

### Major

**M1 — страж «игра закрыта» срабатывает только до ожидания мьютекса.**
`pipeline/hp_assets/build.py:187-193`, то же `pipeline/hp_assets/census.py:272-278`. `running_processes()`
проверяется один раз, затем `hs.machine_lock()` ждёт `Hearthpulse.LocalCheck` без срока (`client.py:139`, `INFINITE`),
и ни после захвата, ни во время самой сборки (~4,5 мин) проверка не повторяется. В handover сборка ждала мьютекс
минуты за чужим `dotnet build` — ровно это окно.
Воспроизведение (скрипт на коде ветки, scratchpad): `running_processes` отдаёт `[]`, подменённый `machine_lock` во время
«ожидания» запускает игру (`["Hearthstone.exe"]`) → `build.main` возвращает **0** и вызывает `build()` при запущенной игре.
Почему важно: условие legal и «Ограничений» — «конвейер ассетов — никогда при запущенном `Hearthstone.exe`» (клиент
может патчиться: пакет соберётся из частично обновлённых бандлов под старым номером сборки; общий ПК занят игрой);
`pipeline/README.md:15` и `docs/assets.md:88` обещают «exit with code 2 and touch nothing».
Исправление: общий `hs.ensure_closed()`; вызывать сразу после захвата мьютекса (код 2, ничего не писать) и между
фазами `build()` (images → models → fonts → cards → art; в `client_art` — между бандлами с остановкой пула); то же
в `census.main`.
Тест: `test_build_guard.py` — `machine_lock` подменён контекстом, который «запускает» игру; ожидается код 2, `build`
не вызван, `out` не создан; для `census` — то же.

**M2 — `check_no_assets.py` пропускает собственные форматы пакета этой же ветки.**
`pipeline/check_no_assets.py:16-19`. Список = буква AC7, но не ловит `models/*.glb` (сетки клиента — основной путь
«Точь-в-точь»), `.gltf`/`.bin` (P2b пишет glTF сцены), `fonts/numbers.fnt`, архив публикации P7
`replay-assets-<build>.tar.gz`, а также `.dds .tga .bmp .gif .tif .psd .exr .avif .ktx .zip .7z`, Unity
`.assets .resource .bundle`, звук `.bnk .wem .fsb` (волна 3).
Воспроизведение: временный git-репозиторий, в индексе `models/Card_InPlay_Ally_mesh.2c1f0a11.glb`, `scene/tavern.gltf`,
`scene/tavern.bin`, `fonts/numbers.fnt`, `dist/replay-assets-37.2.0.258741.tar.gz`, `art.zip`, `tex/GenFX.dds`,
`tex/a.tga` → `python -I pipeline/check_no_assets.py --repo <tmp>` печатает `OK: no client asset types in the git index`,
код 0. При этом `docs/assets.md:5-6` обещает «fails on any image, model, sound, font or bundle file».
Почему M: страж — условие legal L-B5 («ассеты не в git»), а ближайшие пакеты (P2b — glTF сцены и смоук-тест, P4 —
`packages/player/public`, загрузка GLB) работают именно с этими типами.
Исправление: дополнить `BANNED`, составные суффиксы (`.tar.gz`, `.tgz`) проверять по `name.lower().endswith(...)`;
`.gz` целиком не запрещать (gzip-фикстура `.hpr` P3 — по имени `.hpr`). Синтетические GLB в тестах P2b — генерировать
в тесте, не коммитить. Поправить строку `docs/assets.md`.
Тест: новые пути в параметризации `test_a_client_asset_type_fails_with_its_path`. Текст AC7 — в журнал (п. 3).

### Minor

**m1 — HearthstoneJSON `latest` не привязан к сборке клиента.** `pipeline/hp_assets/cards.py:12`, `cards.py:42-54`
(кэш 24 ч), `build.py:156-158`. Пакет помечен `37.2.0.258741`, а список карт и `cards.json` — из того, что сейчас
`latest`, и версия HSJSON нигде не записана. В день патча `latest` может уже описывать другую сборку (новые карты → арт
из HSJSON, статы не те, что в реплеях этой сборки); через сутки «повторная сборка той же сборки» перепишет `cards.json`
и арт — AC5 «ничего не переписывает» держится только внутри 24-часового кэша.
Исправление: `https://api.hearthstonejson.com/v1/<номер сборки, 258741>/<locale>/cards.json`, при 404 — `latest`
с предупреждением; фактическую версию — в манифест (новое поле, правка контракта) и кэш по сборке, а не по времени.
Наличие 258741 на HSJSON не проверял (сеть не трогал). Тест: `fetch` получает URL с номером сборки, при 404 — `latest`.

**m2 — пакет обновляется на месте без атомарности на уровне пакета.** `build.py:151`, `96-98`, `119`, `139` удаляют
файлы прежнего прогона в живом `<build>/` (на него уже смотрит `current.json`) до записи нового `manifest.json`
(`build.py:173`); `write_current` (`build.py:174`, `manifest.py:132-133`) переключает `current.json` без проверки
пакета. Отдельные файлы пишутся атомарно (`.part` + `replace`, `manifest.py:68-76`) — это в порядке.
Воспроизведение: собранный пакет; переименовать ключ в `keys.toml`; сборка падает на HSJSON (сеть недоступна —
`fetch_bytes` бросает после 3 попыток, `build.py:156`) → старый `manifest.json` ссылается на удалённый
`ui/<старый ключ>.webp`, `verify` падает, плеер по `current.json` получает 404.
Исправление: все `remove_unlisted` — после `write_manifest`; `write_current` — только после `verify(root)` без
проблем. Тест: в `test_manifest.py` второй прогон с бросающим `fetch` после переименования ключа — старый пакет
проходит `verify`.

**m3 — вес арта: 36 % — побайтные дубли, часть плееру не нужна.** `art.py:31-37`, `art.py:74-75`, `build.py:160`.
Замер по пакету (`cards.json` × `art-sources.json` × размеры файлов):

| Что | Файлов | МБ | Нужно плееру ПС |
|---|---|---|---|
| MINION обычные | 1431 | 249,3 | да |
| MINION золотые (`TB_BaconUps_*`, `*_G`) | 1343 | 232,9 | портрет тот же, что у обычного — ссылкой |
| HERO: образы `*_SKIN_*` / прочие | 681 / 145 | 138,7 / 32,7 | да (в реплее id образа) |
| BATTLEGROUND_TRINKET, QUEST_REWARD, ANOMALY | 420 / 73 / 112 | 81,4 / 13,7 / 21,9 | да (панель героя, лобби) |
| HERO_POWER | 174 | 31,8 | да |
| BATTLEGROUND_SPELL / SPELL | 229 / 326 | 43,5 / 61,1 | ряд Боба — да; рука и выбор по AC9 — рендеры CDN |
| ENCHANTMENT | 152 | 27,6 | **нет**: рекордер их не пишет (`BattlegroundsReplayRecorder.Board.cs:27` в Hearthpulse) |
| GAME_MODE_BUTTON (кнопки таверны, 256×256) | 10 | 0,6 | пригодятся для `button.*` |

Итого 5096 файлов 935 МБ, среднее 188 КБ; уникальных портретов 3175, **побайтные дубли — 338 МБ**. Для волны 1
(localhost) не мешает; для волны 2 (P7: tar на сайт, `immutable`, загрузка в браузере ~190 КБ на портрет) — ~1 ГБ.
Исправление, дёшево до P4: (а) файл на уникальный портрет и псевдоним в манифесте (или плеер берёт `cards.json.normal`
для золотых) — −338 МБ; (б) без арта `ENCHANTMENT` — −28 МБ; (в) решение координатора о WebP с потерями (q≈90) для
арта — исходные портреты в клиенте хранятся сжатыми для GPU, без потерь сохраняется их распакованный вид; формат
исходников не проверял (`cardtexture_*` не в индексе), нужен замер. Меняет контракт — журнал, п. 4.

**m4 — запасные картинки из чужой рабочей копии по жёсткому пути.** `build.py:47` (`WIKI_DIR =
D:\Hearthpulse\Hearthpulse Companion\src\Hearthpulse.App\Assets\BgKeywords`), `build.py:74-76`. Два обязательных ключа
(`minion.attack`, `minion.health`) зависят от того, что лежит в рабочей копии Hearthpulse в момент сборки; параметра
нет, `source: wiki:attack.png` не говорит, какая версия. Исправление: `--wiki-dir` (по умолчанию из окружения) и
`wiki_sha256` в `keys.toml` с проверкой — смена картинки в Hearthpulse не меняет пакет молча. Тест: wiki-ключ с чужим
sha256 → ошибка.

**m5 — неточности в `pipeline/THIRD-PARTY-NOTICES.md`.** Строка 9: `fmod_toolkit` указан как MIT, но пакет кладёт
нативную `fmod_toolkit/libfmod/Windows/x64/fmod.dll` (FMOD Engine, Firelight Technologies, проприетарная лицензия — вне
«MIT/Apache/OFL» «Ограничений»; проверено в `.venv` по `uv.lock`). Конвейер её не загружает и не распространяет — сейчас
это неточность, для звука волны 3 — вопрос legal. Строки 25-29 («Game data») не называют картинки вики (`wiki:attack.png`,
`wiki:health.png` из Hearthpulse `BgKeywords`, риск принят владельцем 03.12), которые лежат в пакете. Исправление: две
строки.

**m6 — `verify` не ловит лишние файлы в пакете.** `verify.py:104-150` не сверяет содержимое `<build>/` с манифестом и
не ищет шрифтовые файлы; `check_models` (`verify.py:75-101`) и шрифты (`verify.py:138-141`) не проверяют `source` по
контракту. Сейчас пакет чистый (5246 файлов, все упомянуты в манифесте, материалах или `art-sources.json`; расширения
`.webp .glb .json .fnt .png` — проверил), но P7 пакует `<build>/` целиком: брошенный `.part`, ручная копия `Belwe.ttf`
или старый файл пройдут `verify` и уйдут на сайт. Исправление: «все файлы минус упомянутые» → `FAIL unlisted file …`;
`.ttf/.otf/.woff*` в пакете — отдельная ошибка (условие L-B2); `source_allowed` для сеток, материалов, текстур и шрифта.
Тест: лишний файл и `fonts/Belwe.ttf` в пакете → код 1.

**m7 — исключение для шрифтов пропускает Belwe.** `check_no_assets.py:30-41`: любой `.ttf/.otf/.woff*` в
`packages/player/public/fonts/` проходит, если рядом есть `OFL.txt`; `packages/player/public/fonts/Belwe.ttf` в том же
временном репозитории (M2) прошёл с кодом 0. Это буква AC7, но Belwe — именно тот файл, который по L-B2 не должен
попасть никуда. Исправление: разрешать только шрифты, перечисленные с sha256 в
`packages/player/public/fonts/FONTS.sha256` (или в `THIRD-PARTY-NOTICES.md` плеера), либо читать лицензию OFL из
таблицы `name` TTF/OTF. Тест: `Belwe.ttf` рядом с `OFL.txt` → код 1. Уточнение AC7 — журнал, п. 3.

**m8 — сетки ищутся без семейства бандлов.** `build.py:53`, `build.py:62` (`find_object(client, spec.mesh_bundle, "",
...)`), а `keys.toml:92` записывает хэшированный `initial_base_global-c9f52d29-mesh-2.unity3d` (`hero.frame`). При этом
`extract.py:3-4` обещает «a patch that renames bundle hashes does not lose the key». После патча со сменой хэша сборка
встанет на `ObjectNotFound`, хотя у текстур семейство есть. Исправление: `mesh_family` в `keys.toml` и передача в
`find_object`. Тест: фейковый клиент, бандл семейства переименован → объект найден.

**m9 — основной путь арта без тестов.** `art.py:45-108` (`carddef_portraits`, `client_art`, `export_bundle`) не
покрыт: `test_manifest.py:90` и `test_cards.py` идут без клиента, а через этот путь прошли 5072 из 5096 портретов.
Непроверенное поведение: (1) портрет, названный в `CardDef`, но не найденный ни в одном `cardtexture_*`, никогда не
попадает в `known` → `todo` не пуст → каждая пересборка снова открывает все портретные бандлы (2,4 ГБ, `art.py:89-93`);
(2) если имя текстуры есть в двух бандлах, два процесса пишут один `art/<card>.webp.part` (`manifest.py:73`) — на
Windows `PermissionError` или «победил последний», и `known` может назвать не тот бандл, из которого файл
(`cardtexture_*` нет в индексе — на настоящем клиенте не проверял). Исправление: помнить «не найдено» в
`portraits-<build>.json`; воркеры возвращают байты, пишет главный процесс, побеждает первый бандл по порядку. Тест:
фейковый клиент (как `Fake` в `test_model.py`) — пересборка открывает только нужные бандлы, отсутствующий портрет не
вызывает пересканирования, дубль имени даёт один и тот же бандл.

### Nit (не считаются)

- `ruff format --check`: 12 файлов переформатировались бы (карточка требует только `ruff check` — он чистый).
- `client.py:62-66` — ключ реестра не закрывается (`with winreg.OpenKey(...)`).
- `build.py:104-107` — при отсутствии шрифта голый `StopIteration` вместо понятной ошибки.
- `fonts.py:53` — при высоте ровно степени двойки атлас удваивается; `1 << (n - 1).bit_length()`.
- `census.py:140-141` — «43 duplicated»: в индексе 81 пара (тип, path id) с дублями (Shader 37, Material 18, Texture2D 15,
  Mesh 10, Sprite 1). Ни один экспортированный объект на них не попадает — проверил по path id в именах файлов.
- `model.py:195-203` — `Prefab` заново читает typetree всех MeshFilter/Renderer бандла на каждую модель (9 моделей из
  одного `…-prefab-4`).
- `client.py:139` — `WaitForSingleObject(INFINITE)` не прерывается Ctrl+C; ждать кусками по 1 с.
- `.cache` по умолчанию внутри `HP_ASSETS_DIR` (`build.py:193`), а dev-сервер P4 отдаёт `HP_ASSETS_DIR` как
  `/replay-assets/` — `/replay-assets/.cache/…` будет доступен локально; `docs/assets.md:24` пишет «never published».
- `cards.py:31` — `http.client.RemoteDisconnected`/`ConnectionResetError` при чтении ответа не повторяются.
- Страж процессов не знает `Agent.exe` (Blizzard Update Agent, патчит именно он); имя общее — решать координатору.
- `mask.py:3` ссылается на `compose.mjs`/`frameAperture`; реализация ближе к `portrait_mask` из `scripts/compose.py`
  того же репозитория — можно назвать оба.

## Размеры пакета (вопрос брифа)

952 МБ: арт 935 МБ (по файлам; `du` — 947 МБ), модели 644 КБ, материалы 141 КБ, текстуры 1,9 МБ, `ui` 857 КБ, шрифт
28 КБ, `cards.json` 1,4 МБ, манифест 120 КБ; `.cache` 41 МБ вне `<build>/`. Всё, кроме арта, — копейки и нужно. В арте
лишние побайтные дубли золотых (338 МБ) и `ENCHANTMENT` (27,6 МБ); остальное плееру нужно, вопрос только в сжатии (m3).
Индекс: 157 975 строк, 18 МБ CSV, строится один раз на сборку (4,5–5 мин по handover), загрузка `read_index` +
`ObjectIndex` — 2,7 с, пик 97 МБ (замерил); половина строк — корни префабов (79 738).

## Лицензии

- Код владельца: `client.py` (extract-hs `find_game_dir`, `detect_unity_version`), `extract.py` (buildbgframe
  `find_bundle_object`), `mesh.py` (buildbgframe `render_mesh_wind`), `mask.py` (buildbgframe, маска портрета) — шапки
  есть, сверил с копиями исходников в `research-3d/owner-src/`: перенесено то, что указано. `SOURCES`/`sources.json`
  buildbgframe (спрайты Joust) не перенесены; `joust` в диффе только в notices и в тесте как запрещённый `source`.
- Чужой код: характерные имена (`m_PortraitTexturePath`, `cardtexture_`, `carddef_`, `Belwe_Outline`,
  `Card_InPlay_Ally`, `frameAperture`, `globalgamemanagers`, `BloodSplat`, `WindCurl`) в `reference/repos` (HDT, firestone,
  ideas/*) — 0 совпадений. Coliseum и Joust локально нет; README и notices фиксируют «код не читался».
- Шрифт: `numbers_font` читает `m_FontData` в `BytesIO`, Pillow держит его в памяти; в пакете, `.cache` и коде записи
  шрифта нет (проверил файлы пакета и кэша). Атлас — растровые глифы (L-B2 принят владельцем в этом виде).
- Зависимости: UnityPy, Pillow (MIT-CMU), numpy/lz4 (BSD), brotli, archspec (Apache-2.0 OR MIT) — допустимо;
  FMOD внутри `fmod_toolkit` — m5. Конвейер не поставляется.
- Вне P2, для координатора: `research-3d/out/cache/Belwe_Outline.ttf` и `BelweNumbers.ttf` (от R3D) лежат в папке
  задачи — карточка это допускает («в кэше вне git»), но их нельзя публиковать; удалить после P2b.

## Скрытая информация (и память)

Н/п: конвейер не трогает данных игрока и реплеев. Сеть — только HearthstoneJSON (`api`, `art`), User-Agent общий
`hearthpulse-replay-assets/0.1`. Открытый вопрос для P7/legal (не находка P2): правило «только карты из HSJSON» в
«Решениях» обосновано как «чтобы пакет не публиковал невышедшее», но HSJSON строится из данных клиента и «вышедшие» не
гарантирует (не проверял) — журнал, п. 6.

## Дизайн и паритет

| Поле | Значение |
|---|---|
| Target | `claude/web-replay-player-p2` |
| Base | `main` на `fa63449` (merge base) |
| Head | `claude/web-replay-player-p2` на `094c78c` |
| Commits | 1 закоммиченный, 0 незакоммиченных файлов |
| Files in scope | 0 UI-файлов из 27 изменённых |
| Left out | `pipeline/**`, `docs/assets.md`: интерфейса нет |
| Surfaces expanded | нет |

UI-замечаний в этом изменении нет. Рендер бриф не просил.

## Известно

В новом репозитории нет журнала решений интерфейса; пунктов из него нет.

## Тесты

77 случаев: AC5 — `test_manifest.py` (ключи, `w`/`h`, WebP без потерь, повтор без перезаписи по байтам и `mtime_ns`,
`verify` на 11 поломках, `current.json`), `test_build_guard.py` (код 2 для `build` и `census`, `tasklist`,
`.product.db`, `globalgamemanagers`); AC6 — `test_cards.py` (фильтр ПС, поля, пары по `battlegroundsPremiumDbfId`,
кэш суток, неделя памяти о пропусках, небезопасный id); AC7 — `test_check_no_assets.py` (временный репо, staged,
неотслеживаемые, шрифты с `OFL.txt`, подпапка, `-I`); плюс маска, вырезка, проекция, атлас, GLB, материалы, префаб.
Фикстуры — только синтетика, созданная в тесте. Не покрыто: повторная проверка стража после мьютекса (M1), новые
расширения (M2), путь арта из клиента (m9), обрыв сборки (m2), лишние файлы в `verify` (m6). Тест мьютекса убран
(handover) — проверен вручную.

## Незакоммиченное в worktree

`C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-925ac5de-5778a206b29384fa` на `094c78c`: чисто; только
игнорируемые `.venv`, `__pycache__`, `.pytest_cache`, `.ruff_cache`.

## Сборка и тесты

- Голова `094c78c`, копия через `git archive` в scratchpad, `uv 0.12.3 --offline --frozen` (зависимости по `uv.lock`).
- `ruff check pipeline` — All checks passed. `ruff format --check` — 12 файлов (не требуется карточкой).
- `pytest` — **77 passed, 0 failed, 0 skipped** (10,6 с) — совпадает с handover.
- `python -m hp_assets.verify D:\Hearthpulse\hs-assets\37.2.0.258741` (код ветки) — `images 18, models 16, art 5096,
  artFallback 24, artMissing 1117, cards 6213, fonts 1, 940.4 MB` / `OK`; аудит файлов пакета — 5246 из 5246 упомянуты.
- `git ls-tree` ветки — ни одного файла запрещённых типов.
- `Hearthstone.exe` во время проверок не запущен.
- Не запускал: настоящую сборку и пересборку (читает 2,7 + 2,4 ГБ клиента — цифры времени и «изменено 0» только из
  handover); Linux/macOS (конвейер только для Windows; платформенные места в тестах подменяются); загрузку GLB в
  three.js (P2b/P4).

## В журнал решений

Нового репозитория журнал `ui-decisions.md` не касается; предлагаю строки для карточки и журнала координатора:

1. AC6: «256×256» → «в исходном размере портрета клиента (512×512), исключения — `art.sizes`; HSJSON `art/512x` —
   запасной, `art.fallback`, `art.sources`» (решение «Точь-в-точь», 05.12).
2. Контракт «Пакет ассетов»: разделы `models` и `fonts.numbers` по `docs/assets.md`; P2 владеет `fonts.py`, `model.py`;
   P2b — общие правки `model.py`, `build.py`, `manifest.py`, `verify.py`.
3. AC7: расширенный список (M2: `.glb .gltf .bin .fnt .dds .tga .bmp .gif .tif .psd .exr .avif .ktx .assets .resource
   .bundle .bnk .wem .fsb .zip .7z .tar.gz .tgz`); шрифты в `public/fonts/` — только по списку sha256 (m7).
4. Вес арта (m3): псевдонимы золотых и без `ENCHANTMENT` — сразу; WebP с потерями для арта — решение до P7, по замеру.
5. HSJSON — по номеру сборки клиента, версия в манифесте (m1).
6. Открыто до P7/legal: фильтр «есть в HSJSON» не гарантирует «только вышедшие» карты.
7. Корневой `README.md` скелета: «the PixiJS player» → three.js (курс «Точь-в-точь»).
8. `research-3d/out/cache/*.ttf` (Belwe, R3D) — не публиковать, удалить после P2b.

Счёт: Blocker 0, Major 2 (M1, M2), Minor 9 (m1–m9).

---

## Повторное ревью (81a0aa4)

Диапазон `094c78c..81a0aa4`: `e56ce30 fix(pipeline): P2 QA and review findings` и `81a0aa4 fix(pipeline): submesh
baseVertex in meshes; models keep their keys`, 25 файлов, +1231/−424. Смотрел только закоммиченное (`git diff`,
`git show <sha>:<path>`). Кроме того читал handover-P2 §4–§7, журнал координатора (строки 1005–1007), решение «главный
раздел для актёров — `scene` (P2b), `models` без новых ключей» и ревью P2b (M1, M2) — для слияния.
**Клиент не читал и конвейер не запускал:** `Hearthstone.exe` и `Battle.net.exe` были запущены (`tasklist`). Из
файлов вне git читал только пакет `hs-assets\37.2.0.258741` (`verify`).

**Вердикт: можно сливать.** Блокеров нет, M1 и M2 закрыты, новых Major нет. P2 сливается в `main` первым: с `main`
(`843f3ec`, P3) конфликтов нет. P2b после этого — только перебазированием на `81a0aa4` с пунктами M1/M2 его ревью (см.
«Слияние с P2b»). m10 и m12 исправляются дёшево; m10 желательно закрыть до того, как CLI сцены P2b возьмёт себе
`stage_from`/`swap_in`.

### Статус прошлых находок

| ID | Статус | Как закрыто, что осталось |
|---|---|---|
| M1 | закрыт | `ClosedGuard` (`client.py:130-142`): принудительно после мьютекса (`build.py:290`, `census.main`), не чаще раза в 5 с между ключами (`build.py:118-119`), моделями (`:136`), файлами индекса (`census.build_index`), портретными бандлами (`art.py:95-109`); принудительно перед подменой (`build.py:198`). `ClientRunning` → заготовка удаляется, код 2. Тесты: `test_the_game_starting_during_the_mutex_wait_stops_the_pipeline` (build, census), `test_the_game_starting_mid_build_stops_it_and_keeps_the_live_pack`. В handover есть живая проверка: код 2 после 47 мин ожидания, изменено 0 файлов. Оставшиеся мелкие пробелы — в Nit |
| M2 | закрыт | `BANNED` + `BANNED_ENDINGS` (`.tar.gz`, `.tar`), тест +20 путей. Новый список прогнал по `ls-tree` всех шести веток (`main`, p2, p2b, p3, p4a, p4b): 0 совпадений, чужим веткам он не мешает |
| m1 | закрыт | `/v1/258741/…`, кэш по номеру сборки, `latest` — запасной, `cardsSource` в манифесте. В самом запасном пути новый дефект — m11 |
| m2 | закрыт | заготовка `.<build>.staging` → `verify(stage)` → подмена → `current.json` последним (`build.py:189-204`). Тесты: `test_a_failed_build_leaves_the_live_pack…`, `test_a_pack_that_fails_verify_is_not_swapped_in`. У самой подмены новые режимы отказа — m10 |
| m3 | закрыт | один файл на портрет + `art.alias`, без `ENCHANTMENT`: 952 → 600 МБ. По настоящему пакету: 3160 файлов на 4944 карты, 1784 псевдонима (1173 — золотая на свою обычную, 611 — общий портрет у разных карт), цепочек нет, висячих целей нет. Решение о WebP с потерями остаётся за координатором (журнал, п. 4) |
| m4 | закрыт | `--wiki-dir`/`HP_WIKI_DIR`, `wiki_sha256` в `keys.toml`, `sourceSha256` в манифесте, тест. Проверка срабатывает поздно — m12 |
| m5 | закрыт | FMOD и картинки вики названы в NOTICES |
| m6 | закрыт | `check_unlisted`, любые файлы шрифтов, `CLIENT_SOURCE` для сеток, материалов, текстур и шрифта. Тест — лишний файл и `fonts/Belwe.ttf`. Как это отражается на P2b — в разделе «Слияние с P2b» |
| m7 | закрыт | шрифт проходит, только если рядом `OFL.txt` и он есть в `FONTS.sha256` с хэшем из индекса git; имя с `belwe` не проходит никогда; 4 теста |
| m8 | закрыт | `mesh_family` у всех mesh-ключей `keys.toml`, `find_object` идёт через `client.bundles`, тест |
| m9 | закрыт | `tests/test_art.py`: 6 случаев на `FakeClient` (пропавший портрет не пересканирует бандлы, пропавший файл открывает только свой бандл, первый бандл побеждает, страж между бандлами) |
| baseVertex (P2b) | закрыт | `model.py:94-97`. Прочитал исходник UnityPy 1.25.4 той версии, что в `uv.lock` (`helpers/MeshHelper.py:637-695`): `get_triangles` берёт `m_IndexBuffer` как есть, без `baseVertex`. Значит, сдвиг не прибавится дважды. Плоские картинки (`mesh_sprite`) идут через тот же `read_mesh`, поэтому исправлены и они. Индексы `uint32`, переполнения нет. Тест: `test_each_submesh_starts_at_its_base_vertex`. Пакет на диске ещё собран без исправления (handover §5), так что снимки P4a по нему могут показывать битые подсетки |
| Nit прошлого раунда | 8 закрыто, 3 открыто | закрыто: ключ реестра, `StopIteration`, высота атласа, `RemoteDisconnected`, `mask.py`, «81 дубль», `Prefab` один раз на бандл, Ctrl+C. Открыто: `ruff format` (теперь 15 файлов); `Agent.exe` (координатор решил не добавлять); `.cache` внутри `HP_ASSETS_DIR` (записано в docs; P4a точечные папки фильтрует, P4b — нет, см. «Потребители») |

### Решение координатора по `models`

Списки ключей трёх коммитов: в `81a0aa4` `models` — те же 16 ключей, что в `094c78c`. Сняты добавленные в `e56ce30`
`minion.attack/health.golden`, `.silver` и `hero.portrait`, а `docs/assets.md` и `keys.toml` (`why`) отсылают к `scene`
P2b. Ключ `minion.frame.golden` остался прежним, сменилось его содержимое: теперь он берётся из золотого актёра
`Card_Play_Ally_Premium`. Это укладывается в «без новых ключей». Плоские картинки (с `e56ce30`): сняты необязательные
`hero.armor`, `minion.deathrattle`, `bob.portrait`, добавлен `board.combat`. Контракт это допускает; кого это задевает —
в «Потребители».

### Новые проблемы

#### Blocker

Нет.

#### Major

Нет.

#### Minor

**m10 — `swap_in` не переживает открытый файл и не откатывается.**
`pipeline/hp_assets/build.py:262-270` (`swap_in`); `:195` (`stage_from` вне `try`); `:202-203`; `main` (`:293-298`)
ловит только `ClientRunning`, `ClientError` и `BuildError`.
Воспроизведение (scratch, код `81a0aa4`, Windows 11, NTFS, `swap_probe.py`):
1. Открыт файл живого пакета: Python `open` или Node `fs.openSync` — так открывает файлы `createReadStream`
   dev-серверов P4a/P4b. Тогда `live.rename(old)` → `PermissionError [WinError 5]`. Живой пакет цел, заготовка
   остаётся на диске, `main` печатает трассировку с кодом 1. Происходит это в самом конце, после всей сборки и
   ожидания мьютекса.
2. Открыт файл заготовки (например, Defender или индексатор проверяет только что записанный файл). `live.rename(old)`
   проходит, `stage.rename(live)` — `PermissionError`. Каталога `<build>/` больше нет, `current.json` указывает в
   пустоту, плеер получает 404 на всё. `.<build>.old` на место не возвращается. Следующий запуск строит заготовку от
   несуществующего live, то есть с нуля: портретные бандлы снова открываются все. `.old` удаляется только после этого.
3. По коду: `rmtree(old)` после подмены падает, если файл старого пакета ещё читается. Исключение вылетает до
   `write_current`: для новой сборки `current.json` остаётся на старой, а пользователь видит трассировку, хотя пакет
   уже подменён.

Почему m: данные не теряются (`.old` лежит на диске), окно узкое, волна 1 локальная. Но m2 просили именно «при сбое
живой пакет не трогается», а случай 2 это нарушает. К тому же P2b (M2 его ревью) собирается взять ту же пару функций
для CLI сцены.
Исправление:
- `rename` повторять с паузой (5 × 0,5 с) при `PermissionError`.
- Если вторая замена не удалась — `old.rename(live)`, затем исключение.
- В начале `build()`: если `live` нет, а `.old` есть, вернуть его на место.
- `rmtree(old, ignore_errors=True)` делать после `write_current`.
- `stage_from` перенести внутрь `try`.
- В `main` — `except OSError` с понятным сообщением («закройте dev-сервер и браузер, читающие пакет») и кодом 1.

Тест:
- `Path.rename` подменён так, что второй вызов бросает исключение → `<build>/` побайтно прежний, `.old` нет;
- первый вызов бросает → код 1 без трассировки;
- осиротевший `.old` без live восстанавливается.

**m11 — в день патча русские имена берутся из `latest` любой давности.**
`pipeline/hp_assets/cards.py:46-48`, `build.py:217-218`. Если enUS ушёл на `latest`, ruRU вызывается с
`version="latest"`. Тогда «закреплённый» путь `cards.latest.ruRU.json` совпадает с файлом суточного кэша `latest`, и
`pinned.is_file()` возвращает его, не глядя на возраст. Воспроизведение (scratch, `latest_probe.py`): лежит
`cards.latest.ruRU.json` 30-дневной давности, у HSJSON нет данных сборки. Итог: enUS свежий (`/v1/latest/enUS/`
запрошен), ruRU 30-дневный, к ruRU не ушло ни одного запроса. Новые карты получают в `name.ru` английское имя
(`build_cards` подставляет `name`), и `verify` это пропускает. Исправление: при `version == "latest"` сразу идти в
ветку `latest` с проверкой возраста; обоим языкам — одна версия. Тест: устаревший `cards.latest.ruRU.json` и нет
данных сборки → запрошен `/v1/latest/ruRU/cards.json`.

**m12 — `--wiki-dir` проверяется поздно, а неверный путь даёт трассировку.**
`pipeline/hp_assets/build.py:91-100`, `:114-120`, `:279-292`. Без параметра сборка сначала ждёт мьютекс (в handover
ожидание доходило до 47 мин). Затем читает из клиента `board.tavern`, `board.combat`, `minion.frame`,
`minion.frame.golden` и только на `minion.attack` останавливается с `BuildError`. При неверном пути `read_bytes`
бросает `FileNotFoundError`; `main` её не ловит, итог — трассировка и код 1. Теперь параметр обязателен (handover
§4), так что команда AC5 из карточки упрётся именно в это. Исправление: в `main` до `open_client` и мьютекса пройти
wiki-ключи `keys.toml` — каталог задан, файлы на месте, sha256 совпадает; иначе сообщение и код 1. Тест: `main` без
`--wiki-dir` → код 1, `machine_lock` не вызывался.

**m13 — содержимое `<build>/` меняется, а контракт кэширует его навсегда.**
Карточка (строки 427, 890) ставит `/replay-assets/<build>/…` на `immutable`. Но пакет одной сборки клиента
пересобирается при каждой правке конвейера, и URL при этом не меняются:
- GLB названы `имя.pathid.glb` (`model.py:259-261`, `:330`): после `81a0aa4` под теми же именами окажутся другие
  треугольники;
- `manifest.json` лежит под тем же `<build>/`;
- файлы арта переименовываются, когда меняются группы `alias`.

После публикации P7 браузер, закэшировавший первую версию, будет видеть старые манифест и GLB (до года) или получать
404 на новые имена. В волне 1 вреда нет: P4a отдаёт `no-cache`, P4b — `max-age=3600`.
Исправление — решение карточки до P7, на выбор:
- каталог `<build>-<ревизия>` (например, 8 знаков sha256 манифеста), а в `current.json` — `{"build", "pack"}`;
- `manifest.json` с `no-cache`, а у файлов хэш содержимого в имени.

Тест: изменённые байты GLB меняют путь, по которому его берёт плеер.

#### Nit (не считаются)

- `art.py:60-73`: `carddef_portraits` обходит все `carddef_*` без `guard()`. `census.py:308-312`: `report()` открывает
  бандлы моделей тоже без него. Итог страхует `guard(force=True)` перед подменой, но само чтение — нет.
- `model.py:94-97`: после сдвига нет проверки `max(index) < m_VertexCount`. Это дешёвая защита от двойного сдвига при
  обновлении UnityPy; в `scene/verify.py` у P2b такая проверка есть.
- У `BG23_HERO_201pt_SKIN_A_G` нет арта, хотя у её `normal` есть портрет из HSJSON. Золотую карту без своего портрета
  можно отправлять через `alias` на `cards.json.normal` (1 карта).
- `census.load_index` хранит кэш `index-<build>.csv` без привязки к `FAMILIES`. После добавления `cardasset_*` старый
  кэш той же сборки молча не знает `Card_Play_Ally_Premium` (ревью P2b видит то же с другой стороны). Решение —
  хэш `FAMILIES` + `INDEXED_TYPES` в имени файла.
- `check_no_assets.py` не ловит JSON, производный от клиента (`manifest.json`, `materials/*.json`, `scene/*.json`):
  по расширению его не отличить. Ловить можно по папкам `materials/`, `scene/` или по содержимому (`"client":`).
- `ruff format --check`: 15 файлов.

### Слияние с P2b

- `git merge-tree --write-tree 81a0aa4 × 94e3d59` (пишет только объекты в `.git`): конфликты в `build.py` (3 куска)
  и `verify.py` (3 куска), остальные файлы сливаются сами. `main × 81a0aa4` — без конфликтов.
- Пробное разрешение в scratch: взята структура P2, в `build_stage` добавлено
  `scene = collect_scene(client, stage, cache, jobs)`, в `verify` P2 — вызов `check_scene`. Результат pytest:
  - сбор останавливается на 3 ошибках: `from fakes import FakeClient` подхватывает `tests/scene/fakes.py`;
  - без `tests/scene` — 94 passed, 24 errors: фикстура `pack` падает с `BuildError` «unlisted file in the pack:
    scene/…».

  Всё это — M1 ревью P2b, теперь подтверждённое прогоном. Со стороны P2 менять ничего не нужно.
- Ловушка автослияния: `"scene": scene` попадает в словарь манифеста `build_stage`, а присваивание
  `scene = …` осталось в конфликтном куске старого `build()`. Если взять сторону P2, имя останется неопределённым
  (поймают `ruff` F821 и тесты).
- `baseVertex` прибавляется в двух местах — `model.read_mesh` и `scene/export.unity_mesh`. Дважды он не
  прибавится (сцена не вызывает `read_mesh`), но реализация должна быть одна (M1 P2b).
- После слияния `docs/assets.md` сам себе противоречит: «`current.json` пишется только после verify, заготовка» —
  против «`python -m hp_assets.scene.build` заменяет только этот раздел» на месте. Снимается вместе с M2 P2b; m10
  касается и его.
- Ревью P2b называло базой для перебазирования `e56ce30`, теперь это `81a0aa4`. `81a0aa4` новых конфликтов не
  добавляет: `model.py` и `keys.toml` P2b не трогает, `docs/assets.md` сливается сам.

### Потребители: P4a, P4b

- `art.alias`. P4a его читает (`packages/scene/src/pack.ts:46-47`, `artUrl` `:88-91`, тест `textures.test.ts:107`).
  Заглушка P4b (`packages/player/src/scene/stub.ts:56`, `:151`) строит `art/{cardId}.webp` без псевдонима, поэтому на
  нынешнем пакете 1784 карты (в основном золотые) у неё «missing-art». Заглушку заменит P4a, так что это вопрос P4b,
  не P2. При этом `art.pattern` сменил смысл без смены `schema`: потребитель, не знающий `alias`, получит 404 вместо
  ошибки — в карточку (журнал, п. 10).
- `current.json`: P4b (`load/pack.ts`) читает `current.json`, затем `<build>/manifest.json` — с подменой каталога
  совместимо.
- Точечные папки: `docs/assets.md:29-31` запрещает dev-серверу их отдавать. P4a фильтрует (`vite.config.ts:28-29`),
  P4b — нет (`packages/player/vite.config.ts:36-38`): локально доступны `/replay-assets/.cache/…` и
  `/replay-assets/.37.2.0.258741.staging/…`. Находка для P4b.
- Снятые ключи моделей. P4a `kit.ts:301` собирает `minionGolden` из `minion.attack.golden` и `minion.health.golden`.
  После пересборки по `81a0aa4` этих ключей не будет, и шаблон тихо возьмётся из R3D (`kit.ts:324`, `:363-364`); в
  режиме раздела золотой актёр приходит из `scene` (`section.ts:236`). У P4a это мёртвый код — убрать. Нынешние
  снимки P4a сняты с пакета `e56ce30`, где ключи ещё есть.
- `hero.armor` снят в `e56ce30`: P4a (`actors.ts:325`) рисует броню без значка. Это штатный путь, но дизайнеру и P4a
  стоит знать.

### Лицензии, скрытая информация, клиент в git

- Чужого кода не добавилось. Новые характерные имена (`PremiumMaterialSwitcher`, `Bacon_HeroFrame_Default`,
  `NCE_GameplayArea`, `m_PortraitTexturePath`, `baseVertex`) в `reference/repos` встречаются 0 раз. NOTICES дополнены
  (m5).
- Скрытая информация: н/п — данных игрока и реплеев конвейер не касается.
- Клиент в git: в ветке на `81a0aa4` 33 файла; `numstat` от `fa63449` не показывает ни одного бинарного; запрещённых
  типов нет ни в одной из шести веток. Самый крупный файл — `uv.lock`, 104 КБ. Коммиты без `Co-Authored-By` и без
  атрибуции. Worktree P2 чист (только игнорируемые `.venv` и кэши).

### Дизайн и паритет

0 UI-файлов из 25 изменённых (`pipeline/**`, `docs/assets.md`). UI-замечаний в этом изменении нет, рендер бриф не
просил.

### Тесты и сборка

- Голова `81a0aa4`: копия через `git archive` в scratch, `uv 0.12.3 --offline --frozen`.
- `pytest` — **118 passed, 0 failed, 0 skipped** (17,4 с), совпадает с handover. Прогон шёл при запущенных
  `Hearthstone.exe` и `Battle.net.exe`: тесты от настоящего `tasklist` не зависят.
- `ruff check` — All checks passed. `ruff format --check` — 15 файлов (карточка этого не требует).
- `verify` кодом `81a0aa4` на настоящем пакете (собран `e56ce30`): `images 16, models 21, artFiles 3160, artCards
  4944, artFallback 14, artMissing 53, cards 6213, fonts 1, 600.0 MB` / `OK`. 21 модель — потому что пакет по
  `81a0aa4` ещё не пересобран (handover §5).
- В scratch: подмена при открытых файлах (m10), `load_locale` для ruRU (m11), пробное слияние с P2b.
- Не запускал (игра открыта): сборку и перепись на клиенте, проверку «повтор ничего не переписывает» на настоящем
  клиенте по новому коду, загрузку GLB в three.js после исправления `baseVertex`. Linux и macOS не проверял (конвейер
  только для Windows).

### В журнал решений (дополнение)

9. AC5 — команда с `--wiki-dir <Hearthpulse>\src\Hearthpulse.App\Assets\BgKeywords` (или `HP_WIKI_DIR`). AC7 —
   список из handover-P2 §4; пункт 3 прошлого раунда заменяется на «шрифты плеера — только из `FONTS.sha256` рядом с
   `OFL.txt`, Belwe — никогда».
10. Контракт «Пакет ассетов»:
    - `art.alias` (картинка = `art/<alias[id] ?? id>.webp`), `art.cards`, `excludedTypes`/`excluded`, `cardsSource`,
      `images.*.sourceSha256`, `.<build>.staging`;
    - `models` — 16 ключей, актёры целиком — раздел `scene` (координатор, 06.12);
    - сняты необязательные `hero.armor`, `minion.deathrattle`, `bob.portrait`; добавлен `board.combat`.
11. Ревизия пакета против `immutable` для `<build>/` (m13) — решить до P7.
12. Порядок: P2 → `main`; P2b — перебазирование на `81a0aa4` с M1/M2 своего ревью; m10 — до того, как CLI сцены
    возьмёт `swap_in`.
13. P4b: не отдавать точечные папки пакета; в заглушке применять `art.alias` (или снять заглушку вместе с
    подключением P4a). P4a: убрать `PACK_PARTS.minionGolden` на снятых ключах.

Счёт после повторного ревью: Blocker 0, Major 0 (M1, M2 закрыты), Minor 4 новых (m10–m13); m1–m9 закрыты.

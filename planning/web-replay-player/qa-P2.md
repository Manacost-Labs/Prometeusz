# QA: TASK-2026-12-05-web-replay-player / P2 (094c78c)

Итог: **вернуть разработчику**

Механика AC5–AC7 работает, и это подтверждено вплоть до повторной сборки на настоящем клиенте. Возврат из-за двух
обязательных ключей: для них выбран не тот объект клиента. `board.tavern` взят из слоя доски боя, `hero.frame` — от
героя Стандарта, а не Полей сражений. Это расходится с `research-3d.md` и с курсом «Точь-в-точь». Ещё два пробела:
страж не ловит `.glb`, а проверка процессов игры стоит до ожидания мьютекса.

Сборка: .NET не затронут; `uv run --project pipeline ruff check` — 0 замечаний; `python -I pipeline/check_no_assets.py` — OK
(код 0) · Тесты: `uv run --project pipeline pytest` — 77 passed / 0 failed / 0 skipped на 094c78c (Presentation: н/п,
репозиторий не Hearthpulse). `python -m hp_assets.verify D:\HeartLens-main\hs-assets\37.2.0.258741` — `OK` (images 18,
models 16, art 5096, artFallback 24, artMissing 1117, cards 6213, fonts 1, 940.4 MB).

Worktree `C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-925ac5de-5778a206b29384fa`, ветка
`claude/web-replay-player-p2`. `git status --short` пуст, `main..HEAD` = один коммит 094c78c, без атрибуции.

| AC / пункт | Статус | Доказательство |
|---|---|---|
| AC5 — манифест, обязательные ключи, файл, `w`/`h`, `sha256` | подтверждён | `verify.py:23-37, 119-124`; тесты `test_the_pack_holds_every_required_key_with_a_matching_file` и 11 случаев `test_verify_reports_a_broken_manifest`; `verify` на настоящем пакете — OK |
| AC5 — `source` у каждого ключа: объект клиента или разрешённый запасной | подтверждён (форма) | `manifest.py:51-61, 86-89` (`wiki:` только для рамки, кристаллов, провокации и щита); `test_sources_follow_the_contract`. На пакете 16 ключей — `<bundle>:<object>` / `mesh:` / `derived:`, 2 — `wiki:` (`minion.attack`, `minion.health`, разрешено «Решениями»). Выбор объекта для двух ключей неверен — Q1, Q2 |
| AC5 — `current.json` = `{"build":"37.2.0.258741"}` | подтверждён | файл прочитан; `manifest.py:132`; `test_verify_requires_current_json_to_point_at_the_pack` |
| AC5 — повторный запуск ничего не переписывает | подтверждён | синтетика: `test_a_rebuild_rewrites_nothing` (байты и `mtime_ns`, `created` сохраняется — `manifest.py:121-129`). **Настоящий клиент**: копия `hs-assets` с сохранёнными временами, `python -m hp_assets.build --game D:\Hearthstone --out <копия>` (игра и Battle.net закрыты; сборка ждала мьютекс `Hearthpulse.LocalCheck` за чужим `testhost`, всего 499 с). Снимки до и после: 5276 файлов, добавлено 0, удалено 0, содержимое изменено 0, перезаписано с теми же байтами 0; `verify` копии — OK. Копия удалена |
| AC5 — код 2 и сообщение при запущенной игре | подтверждён (на старте) | `build.py:187-189`, `census.py:272-274`; `test_a_running_client_stops_the_pipeline_with_code_2` (×2 модуля ×2 процесса: код 2, имя процесса в stderr, клиент не открыт, `out` не создан); `test_tasklist_output_is_matched_without_case`. Если игра запустится, пока сборка ждёт мьютекс, проверки уже не будет — Q4 |
| AC6 — `cards.json`: поля, фильтр ПС, только карты HSJSON | подтверждён | на пакете: 6213 карт = ровно набор по фильтру AC (`set == BATTLEGROUNDS` или `BG`/`BGS_`/`TB_Bacon`) из кэша enUS; у всех 10 полей, `name` = {ru, en}; ru-имена в UTF-8, ни одно не подменено английским; тесты `test_cards.py` (фильтр, поля, ruRU-only карта не попадает) |
| AC6 — пара обычная/золотая | подтверждён | на пакете: 0 расхождений в обе стороны (`golden` → `normal` и обратно), 0 ссылок за пределы пакета; `test_golden_and_normal_pair_through_the_premium_dbf_id`. `normal` берётся из `battlegroundsNormalDbfId` (`cards.py:77`), а не обращением `battlegroundsPremiumDbfId`; на данных 05.12 расхождений это не даёт |
| AC6 — арт и пропуски | подтверждён (принятое отклонение 512) | 5096 файлов + 1117 в `art.missing` = все 6213 карт. Каждый пропуск действительно спрошен у HSJSON и получил 404: `.cache/art512/missing.json` = 1117 = `art.missing`. 24 запасных = 24 jpg в кэше = `art.fallback`. Все 5096 WebP без потерь (VP8L), 512×512, у 10 кнопок и задания 256×256 — в `art.sizes`. Источники сходятся с R3D: `BGS_004` → `BG34-106_M`, `TB_BaconShopBob` → `HS16-349`, `TB_BaconShop_HP_001` → `HS17-132`, кнопка обновления → `Bacon_Button_ReRoll`. Портреты просмотрены глазами: прямые, не зеркальные |
| AC7 — страж ассетов | подтверждён (список AC) | `check_no_assets.py`; `test_check_no_assets.py` — 14 случаев на временном git-репо (чистый индекс, 9 расширений, staged, неотслеживаемые, шрифты с `OFL.txt` и без, подпапка, запуск с `-I`); на ветке код 0; `git ls-files` — 31 текстовый файл, бинарных в диффе нет. `.glb` не ловится — Q3 |
| Контракт, раздел `models` (16 ключей) | подтверждён, кроме `hero.frame` | своим скриптом прочитаны все 49 GLB: заголовок и чанки, границы аксессоров, индексы < числа вершин, примитивов = `submeshes`, материалов glTF = материалов узла; обход граней согласован с нормалями (на 46 из 49 файлов 100 %; 448/464 и 527/528 — у двух фрагментов перерождения, 38/39 — у яда). `Card_InPlay_Ally_mesh` — 2 подсетки (портрет 0, рамка 1 = `m_portraitMatIdx`/`m_portraitFrameMatIdx` в R3D). Актёры совпадают с R3D: `Card_Play_Ally`, `_Taunt`, `_DivineShield` (обычный щит `DivineShield_card1/2/3Glow_mesh` на месте; 5 пропусков — встроенный Quad у Торет), `_Reborn`, `_Poisonous_Quick`, `_Venomous_Quick`, `_WindFury_Idle` (`WindCurl3_mesh`), `_Stealth`, `_DeathRattle_Idle`, `Card_Play_HeroPower`, `_DamageSplat`. Материалы JSON: `GenFX_Gem_Attack_Gem` (`Hero/Diffuse/DiffuseAlphaMaskScroller`, `_ScrollingTex` = `GenFX_clouds03`), портрет (`Unlit_Desaturate_2Texture2uv`, `_SecondTex` = `BannerAtlas`, `_MainTex` — белая заглушка, которую заполняют в рантайме), золото (`UnlitTextureReflection`) — шейдеры и параметры как в разделе 6 R3D. `hero.frame` — от другого актёра (Q2) |
| «Шрифт цифр» — атлас | подтверждён | `fonts/numbers.png` 512×128 + `numbers.fnt` (BMFont, 18 символов `0123456789+-,./kMB`); непрозрачные пиксели — белый (255,255,255) и обводка (14,18,13); просмотрено глазами — Belwe; `yoffset`/`base` дают общую линию шрифта; `source: resources.assets:Belwe_Outline` (того же размера 54 324 Б, что и копия в `essential_base_global-content-0` из R3D) |
| «Шрифт цифр» — файл шрифта нигде не записан | подтверждён | в `hs-assets` (пакет и `.cache`) нет ни `.ttf/.otf/.woff*/.ttc`, ни байтов таблицы `glyf`; `Belwe` встречается только именем в `.fnt`, `manifest.json` и CSV-индексе. Шрифт читается в `BytesIO` (`build.py:102-108`); повторная сборка не добавила ни одного файла |
| «Ограничения»: ничего из клиента в git, мьютекс, чужой код | подтверждён | `check_no_assets` и `ls-files` (выше). Мьютекс — `client.py:118-147`, в деле: «Waiting for the current Hearthpulse.LocalCheck holder…». Происхождение кода указано в шапках модулей и в `THIRD-PARTY-NOTICES.md`; спрайты Joust не используются |
| «Решения» — выбор объектов ключей интерфейса (перепись → выбор) | не подтверждён | `board.tavern` и `hero.frame` — Q1, Q2 |

## Отклонения из handover: ломают ли P2b/P4

- **Плоские кристаллы из вики** (`wiki:attack.png`, `wiki:health.png`): разрешены «Решениями». Объёмный кристалл из
  клиента лежит в `models` с материалом и прокруткой. Не ломает. P4 должен рисовать кристаллы из `models`, иначе AC25
  («каждая текстура сцены — из клиента») не пройдёт.
- **Золотая рамка подменой материала из `keys.toml`**: материал тот же, что у `PremiumMaterialSwitcher` в R3D —
  `GenFX_Card_InPlay_AllyFrameGold`, `Custom/Card/UnlitTextureReflection`. Для P4 годится. Недостаточно для «точь-в-точь»:
  - переключатель меняет и кристаллы на `Gem_Attack_Gem _Silver` / `Gem_Health_Gem_Silver`. Оба есть в индексе
    (`essential_base_global-material-0`), но в пакете их нет;
  - `_ReflTex`/`_SpecTex` золотого материала — `{empty: true}`, а значения шейдера по умолчанию в JSON не записаны;
  - фраза «отдельного золотого префаба нет» (`docs/assets.md:61`, handover, `keys.toml:165`) неверна. В R3D есть
    `Card_Play_Ally_Premium` (`cardasset_base_global-2ebe64b8-prefab-0`), но семейство `cardasset_*` не входит в
    `census.FAMILIES`, поэтому перепись его не видела.

  Передать в P2b: читать `PremiumMaterialSwitcher`, а не задавать подмену вручную.
- **Расширенный контракт** (`models`, `art.size` 512 + `art.sizes`/`sources`/`fallback`, поля `fonts.numbers`): ничего не
  ломает, но контракт «Пакет ассетов» в карточке надо поправить. P4 обязан читать `art.sizes` (10 карт 256×256). Актёров
  экспортируют и `models` P2, и будущий `scene` P2b: P2b должен решить, какой раздел главный, и переиспользовать
  `model.py` (`GlbWriter`, JSON материалов), а не писать второй экспорт.
- **Лишние файлы** (`fonts.py`, `model.py`, `test_images.py`, `test_model.py`) лежат внутри `pipeline/` и не пересекаются с
  `hp_assets/scene/**` (P2b) и `flipbook`/`publish` (P7). Не ломает.
- **Размер 952 МБ**: из них 947 МБ — арт, причём только 3180 уникальных портретов на 5072 клиентских файла. Около трети
  байтов — дубли золотых. Для волны 1 это не важно, для публикации (P7) нужна дедупликация.
- **Необязательные плоские ключи** `hero.armor` (`Armor_D_Light`) и `minion.deathrattle` целиком непрозрачны (альфа 255 по
  всей картинке). Как 2D-слой они нарисуют квадрат, а режима смешивания в манифесте нет. P4 стоит брать их из `models`.
  `bob.portrait` = `brassRing_bob_alpha` — текстура интерфейса. Боб на столе по R3D — это `Card_Play_Guide` +
  `Bacon_BartenderFrame_Default` + портрет `TB_BaconShopBob` (`HS16-349`; в `art/` он есть).

## Пограничные случаи

- Игра или Battle.net запущены — код 2 на старте (тест есть). Запущены во время ожидания мьютекса — не обработано (Q4).
- Нет клиента, `globalgamemanagers` или сборки в `.product.db` — `ClientError` (тесты есть). В `main` она не
  перехватывается: вместо одной строки пользователь видит трассировку. Мелочь.
- HSJSON недоступен: `cards.json` кэшируется на 24 ч, промахи арта — на 7 дней. Без кэша `fetch_bytes` делает 3 попытки
  и падает уже после работы с клиентом; пакет остаётся прежним (запись атомарная), `manifest.json` не пишется.
- Патч клиента: новая сборка пишется в новый каталог `<build>`; если объект ключа переехал, сборка останавливается с
  `ObjectNotFound`, порядок действий описан в `docs/assets.md`.
- Карты нет в ruRU — английское имя (тест есть). Карта есть в клиенте, но не в HSJSON — в пакет не попадает
  (`build_art` идёт только по `cards`).
- Пустая история, смена режима, переподключение, оба UI — н/п: это конвейер без интерфейса.
- Приватность и аналитика — н/п: о игроке ничего не хранится и не отправляется. Запросы уходят только к HSJSON (id карт,
  User-Agent без данных владельца).

## Вернуть разработчику

- **Q1 — `pipeline/keys.toml:7-12` (`board.tavern`)**: выбран `Default_C_GameplayArea_Texture` — розовый камень, второй
  слой (`_MainTex2`) поля боя `Default_C_Material_PlaySurface` (`Hero/Diffuse/DiffuseBlend2`). Поле таверны по R3D (§1.1–1.2)
  — `Default_1T_Board`, материал `NCE_GameplayArea`, текстура `NCE_GameplayArea` 1024×512
  (`initial_base_global-bd9c2bdf-texture-0.unity3d`, есть в индексе). Это деревянные доски на `research-3d\tavern.png`.
  Регулярка `look` (`keys.toml:8`) не находит ни `NCE_*`, ни `Default_T_*`, поэтому перепись не показала кандидата.
  - Как проверить: `research-3d\out\scenes\tavern\scene.json` — материал `m2` = `NCE_GameplayArea` → `t2`; в
    `scenes\combat\scene.json` `m1` — `_MainTex` = `NCE_GameplayArea`, `_MainTex2` = `Default_C_GameplayArea_Texture`.
  - После правки `ui/board.tavern.webp` — доски, как на `tavern.png`. Розовый камень можно оставить как `board.combat`
    или убрать.
- **Q2 — `pipeline/keys.toml:89-99` и `211-213` (`hero.frame`, плоский и модель)**: взят герой Стандарта — `Card_Play_Hero`,
  `Hero_Frame` + `GenFX_HeroFrame`, золотая стрельчатая арка. В ПС по R3D (§3) героя рисует `Card_Play_Bacon_Hero`
  (`initial_base_global-2ebe64b8-prefab-2`), а рамку даёт `m_defaultFrame` = `Bacon_HeroFrame_Default`
  (`initial_base_global-ab01ba93-prefab-0`) с материалом `BaconHeroFrame_Hero` и текстурой `BaconGenFX_HeroFrame_Hero`
  (`initial_base_global-8411aad9-texture-2`): каменная полукруглая арка с фиолетовой каймой. Префабы и материал есть в
  индексе `.cache\index-37.2.0.258741.csv`.
  - Как проверить: рядом `ui/hero.frame.webp` и `research-3d\out\scenes\combat\tex\t26.png` — разная форма и цвет; узел
    `models.hero.frame` — `Card_Play_Hero/RootObject/Mesh`.
  - После правки `prefab` модели = `Card_Play_Bacon_Hero` (+ рамка `Bacon_HeroFrame_Default`), источник плоской картинки
    — `BaconGenFX_HeroFrame_Hero`.
- **Q3 — `pipeline/check_no_assets.py:16-19`**: в `BANNED` нет `.glb` (и `.gltf`/`.bin`) — а это формат клиентских сеток,
  который пишет сам P2. `docs/assets.md:5` обещает, что страж ловит «any image, model…». Список AC7 выполнен буквально,
  но сетка клиента пройдёт в git незамеченной (L-B5).
  - Свидетель: на временном репо `git add models/Card_InPlay_Ally_mesh.c4b026c9.glb` → код 0.
  - Самый маленький тест: добавить `"models/Card_InPlay_Ally_mesh.glb"` в параметры
    `test_a_client_asset_type_fails_with_its_path` (сейчас — Candidate survivor / No coverage). Координатору стоит
    дописать `.glb` в список AC7.
- **Q4 — `pipeline/hp_assets/build.py:187-193` (и `census.py:272-278`)**: процессы игры проверяются до
  `hs.machine_lock()`, а ожидание мьютекса длится минуты (в этом QA — около 7 мин за чужим `testhost`). Если владелец
  откроет игру или Battle.net за это время, конвейер прочтёт клиент при запущенной игре. Это против «Решения» — «Версия
  пакета» (код 2) и условия legal «конвейер только при закрытых игре и Battle.net».
  - Как проверить: тестом. `monkeypatch` `hs.machine_lock` на контекст, который при входе переключает
    `running_processes` на `["Hearthstone.exe"]`; ждём код 2, `out` не создан.
  - Исправление: повторить `running_processes()` сразу после захвата мьютекса.
- **Q5 — пробелы тестов** (`hearthpulse-test-gaps`, только чтение; вердикт **Mixed**). Страж, манифест, `verify`,
  `check_no_assets`, `cards` и GLB-запись защищены хорошо, а два главных пути «Точь-в-точь» проверены только живой
  сборкой.

  | Риск | Публичный исход | Изменение | Итог | Самый маленький тест |
  |---|---|---|---|---|
  | 2 | `art-sources.json`: id карты → портрет через `CardDef` (`art.py:45-108`, основной путь AC6) | убрать фильтр `card in card_ids` или испортить `portrait_name` → чужие карты или не тот портрет | No coverage (все тесты идут с `client_art=False`, `test_manifest.py:90`) | фейковый клиент: `bundles()`/`load()` отдают GameObject + MonoBehaviour с `read_typetree()` (`m_PortraitTexturePath`); проверить соответствие и отсев не-ПС; отдельно — что повтор с `portraits-<build>.json` и файлами на месте не открывает ни одного бандла |
  | 2 | `models.minion.frame.golden` — материалы по `spec.materials` (`model.py:344-345`); `{empty}`/`{missing}` слоты; `skipped`; `anchors`; имена `.m<n>` | игнорировать `spec.materials` → золотая модель = обычной, набор тестов зелёный | No coverage (`ModelExporter.model/material/texture/mesh` не вызываются в тестах; `test_manifest.py:52-64` пишет записи вручную) | фейковый `ObjectIndex` (строки `Row`) + объекты с `read_typetree()` для Transform/GameObject/MeshFilter/MeshRenderer/Material, `read_mesh` подменён на `MeshData`; проверить материал подсетки 1 и запись `skipped` |
  | 3 | `verify` не проверяет `source` у сеток, материалов и текстур `models` (`verify.py:75-101`); для `art` пропускает `derived:`/`mesh:` | `source: "https://…"` у материала → `verify` OK | Candidate survivor (unverified) | ещё один случай в `test_verify_reports_a_broken_manifest`: источник материала модели = URL → код 1 |
- **Q6 — `docs/assets.md:61`, `keys.toml:165`, handover §6**: исправить «отдельного золотого префаба нет» (см.
  `Card_Play_Ally_Premium` выше) и явно передать в P2b серебряные кристаллы золотого существа. Текстовая правка, на
  приёмку P2 не влияет.

## Не проверено

- Загрузка GLB в three.js и вид материалов в браузере. Проверена только структура GLB своим скриптом; шейдеры и
  раскладка — работа P2b/P4.
- Пиксельное равенство портретов и текстур с объектами клиента: проверено, что формат без потерь (VP8L 5096/5096),
  размеры и источники; побайтной сверки с Texture2D клиента не было.
- `ruff format --check` показывает 12 файлов, которые переформатировал бы форматтер. Карточка требует только
  `ruff check`, поэтому не замечание.
- Вне P2, для координатора: R3D оставило `research-3d\out\cache\Belwe_Outline.ttf` и `BelweNumbers.ttf` в папке задачи.
  Она не в git и не раздаётся, но по L-B2 файл шрифта лучше не хранить вне кэша конвейера.
- Мои временные файлы (скрипты проверки, снимки, PNG) — в scratchpad сессии QA. Копия пакета для повторной сборки
  удалена; настоящий `D:\HeartLens-main\hs-assets` не изменялся (снимок до проверки совпадает с копией, а сборка шла
  только в копию).

## Повторная проверка (81a0aa4, 06.12)

Итог: **принято**. Q1–Q6 закрыты, AC5–AC7 подтверждены кодом и тестами на 81a0aa4. Новых блокеров нет. Q7–Q9 ниже
приёмку не блокируют: это дешёвые правки, их стоит сделать до слияния, если сессия P2 ещё открыта. Условие карточки
«`verify` настоящего пакета зелёный» для 81a0aa4 выполнится только после пересборки, когда закроется игра (список в
конце раздела).

Сборка: .NET не затронут; `uv run --project pipeline ruff check` — All checks passed; `python -I pipeline/check_no_assets.py` —
OK (код 0) · Тесты: `uv run --project pipeline pytest` — **118 passed / 0 failed / 0 skipped** на 81a0aa4 (`test_art` 6,
`test_build_guard` 13, `test_cards` 16, `test_check_no_assets` 30, `test_images` 12, `test_manifest` 32, `test_model` 9;
было 77). `python -m hp_assets.verify D:\HeartLens-main\hs-assets\37.2.0.258741` (код verify в e56ce30 и 81a0aa4 одинаковый) на
пакете, собранном по e56ce30, — **OK**: images 16, models 21, artFiles 3160, artCards 4944, artFallback 14, artMissing 53,
cards 6213, fonts 1, 600.0 MB.

Как проверялось: worktree тот же, `git status --short` пуст, `main..HEAD` = 094c78c, e56ce30, 81a0aa4; строк атрибуции в
коммитах нет. Во время проверки работали `Hearthstone.exe` и `Battle.net.exe` (видно в `tasklist`). Поэтому клиент не
открывался и конвейер не запускался. Читались только ветка, пакет `hs-assets`, индекс переписи и `research-3d\out`.

| Пункт | Статус | Доказательство |
|---|---|---|
| Q1 `board.tavern` | подтверждён | `keys.toml:8-13` → `initial_base_global-bd9c2bdf-texture-0.unity3d:NCE_GameplayArea`. `ui/board.tavern.webp` 1024×512 попиксельно совпадает (RGBA) с `research-3d\out\scenes\tavern\tex\t2.png` — это текстура `t2` материала `m2` = `NCE_GameplayArea` в сцене таверны R3D. path id `-7119377300969816392` одинаковый в R3D и в индексе переписи. На вид — деревянные доски. Розовый камень вынесен в необязательный `board.combat` (`keys.toml:15-20`) |
| Q2 `hero.frame` | подтверждён | Плоская картинка: `keys.toml:108-121`, `mesh:…Hero_Mesh_Frame+BaconGenFX_HeroFrame_Hero`, вырез по `Hero_Mesh_Portrait`. На вид — каменная стрельчатая арка с фиолетовой каймой, та же текстура, что `research-3d\out\scenes\combat\tex\t26.png`. Модель: `keys.toml:219-222`; в пакете `prefab` = `initial_base_global-ab01ba93-prefab-0.unity3d:Bacon_HeroFrame_Default`, узел `GenFX_Portrait_Hero`, сетка `Hero_Mesh_Frame`, материал `BaconHeroFrame_Hero` (path id `-2272337975053828659` = `m24` R3D), `_MainTex` = `BaconGenFX_HeroFrame_Hero`. Актёр `Card_Play_Bacon_Hero` отдан P2b: в пакете e56ce30 он лежит как `hero.portrait`, в 81a0aa4 ключ убран |
| Q3 страж git | подтверждён | `check_no_assets.py:19-34`: `.glb .gltf .bin .fnt .dds .tga .zip .tgz .7z` и др. в `BANNED`, `.tar.gz`/`.tar` ловятся по окончанию, одиночный `.gz` (`.hpr`) разрешён. Шрифты — `:54-84`: только в `packages/player/public/fonts/` без подпапок, при `OFL.txt` и `FONTS.sha256` в индексе, хэш строки сверяется с `git show :<путь>`, имя с `belwe` — никогда. Тесты: `test_check_no_assets.py:42-53` (20 путей, в т. ч. все перечисленные в задании), `:79-105` (шрифт без `OFL.txt`, без `FONTS.sha256`, с другим хэшем, Belwe), `:108-120` (`.hpr`/`.hpr.gz` проходят; картинки и подпапки в каталоге шрифтов — нет). Пробел — Q9 |
| Q4 страж игры | подтверждён по коду, тестом — частично | Код: `build.py:284-292` — принудительная проверка до `open_client` и сразу после `machine_lock()`; `census.py:277-283` — так же. Во время работы проверка идёт через `ClosedGuard` (`client.py:130-142`, не чаще раза в 5 с): `build.py:119` (между ключами), `:136` (между моделями), `:132` → `census.py:118` (индекс), `:221` (перед артом), `art.py:99/106` (между бандлами портретов), `census.py:306`, а перед подменой — принудительно (`build.py:198`). Тест «после мьютекса»: `test_build_guard.py:67-86` [build, census]. Если убрать проверку после мьютекса, вызовется `build`/`census`, и тест станет красным (Likely killed). Тест «посреди сборки»: `test_manifest.py:245-258` — исключение на первом вызове стража оставляет живой пакет и `current.json` байт в байт, заготовка удалена. Но этот тест не закрепляет проверки внутри шагов (Q8), а чтение `carddef_*` (`art.py:63-72`) идёт вообще без стража |
| Q5 тесты | подтверждён | (`hearthpulse-test-gaps`, только чтение.) **CardDef**: `test_art.py:40-43` — убрать фильтр `card in card_ids` → в ответе окажется `CORE_CS2_029`; связь MonoBehaviour → GameObject или `portrait_name` испорчены → другой словарь (Likely killed). `:46-81`: один файл на портрет и псевдоним, «первый бандл побеждает» (зелёный пиксель вместо красного), «не найдено» запоминается и повтор открывает только `carddef`, потерянный файл переоткрывает только свой бандл. **ModelExporter**: `test_model.py:180-218` — узлы по шаблону, `skipped`, `anchors`, порядок материалов, имена материалов в GLB, слоты `file`/`empty`/`missing`, имя шейдера, ошибка при пустом выборе. **Золотой материал**: `:206-213` — если игнорировать `spec.materials`, материал 1 и имена в GLB не совпадут, а без суффикса `.m<n>` файл сетки совпадёт с обычным (Likely killed). Сейчас `keys.toml` берёт золото из своего префаба, а не подменой: если его сломать, сборка упадёт громко (`LookupError` в `index.named`), молча не пройдёт. **baseVertex**: `:237-243` — без сдвига индексы второй подсетки будут `(0,1,2)` вместо `(3,4,5)`. **verify**: источник материала модели и шрифта проверяется (`verify.py:105`, `:179`; случаи `test_manifest.py:157-159`) |
| Q6 золотой префаб | подтверждён | `census.py:32` — `cardasset_*.unity3d` в `FAMILIES`. В индексе переписи (413 файлов `cardasset_*`) есть `cardasset_base_global-2ebe64b8-prefab-0.unity3d:Card_Play_Ally_Premium`, а в пакете он `prefab` у `models.minion.frame.golden`. Материал `GenFX_Card_InPlay_AllyFrame_Premium InPlay` (`Custom/Card/UnlitTextureReflection`), `_MainTex` = `GenFX_Card_Inhand_Premium`, `_ReflTex` = `GenFX_clouds7` — больше не `{empty}`. Плоская `minion.frame.golden` — золотая рамка с листьями. Текст исправлен: `docs/assets.md:72-75`, `keys.toml:39-54, 168-173`; золотые и серебряные кристаллы отданы P2b |
| Дедупликация арта (`art.alias`) | подтверждён | На пакете 3160 файлов, 1784 псевдонима, 4944 карты с артом. Все псевдонимы указывают на существующий файл и ни один не перекрывает файл (`verify.py:67-68`). 1195 псевдонимов — пары обычная/золотая из `cards.json`, 589 — скины и жетоны с тем же портретом из `CardDef`. 1780 псевдонимов ведут на файлы клиента, 4 — на HSJSON. Размер 952 → 600 МБ. Остались 3 пары побайтно одинаковых файлов под разными именами текстур (`BG34_405`/`_G`, `BG34_Anomaly_804`/`BG34_BlackMarket_Skip`, `BG34_Giant_801`/`_G`): дедупликация идёт по имени текстуры, а не по содержимому. Это не дефект (около 1 МБ). Тесты: `test_art.py:46-53`, `test_cards.py:143-148` |
| Чары без арта | подтверждён | В `cards.json` 1216 `ENCHANTMENT` = `art.excluded`; ни одна из них не попала в файлы, псевдонимы или `missing`. 4944 + 53 + 1216 = 6213. `verify.py:74-78` проверяет обе стороны: чары без арта не числятся пропущенными, арт для них — ошибка. Тест `test_cards.py:151-158` (HSJSON даже не спрашивается). Довод «рекордер их не пишет» верен: Hearthpulse `ReplayRecorder.Table.cs:120`, `BattlegroundsReplayRecorder.Board.cs:27`. Те же 53 пропуска, что в первой сдаче (1117 − 1064 чары) |
| Версия HSJSON в манифесте | подтверждён, с замечанием | В пакете `cardsSource: "hsjson:258741"`, кэш — `.cache\hsjson\cards.258741.{enUS,ruRU}.json`. Код: `build.py:216-218, 233`, `cards.py:42-58`. Тесты: `test_cards.py:77-100` (сборка клиента кэшируется навсегда; `latest` — запасной путь для enUS). ruRU в запасном режиме не обновляется — Q7 |
| AC5 | подтверждён (на 81a0aa4 — синтетика и verify пакета e56ce30) | Атомарная сборка: заготовка из жёстких ссылок, затем `verify`, подмена каталога и `current.json` последним (`build.py:189-270`). `write_if_changed` пишет через `.part` + `replace`, поэтому ссылка рвётся и живой файл не меняется (`manifest.py:65-73`). Тесты `test_manifest.py:122-127` (повтор не переписывает), `:220-243` (сбой и провал verify не трогают живой пакет), `:245-258`; `test_build_guard.py`. Команда AC5 без `--wiki-dir`/`HP_WIKI_DIR` теперь выходит с кодом 1 — нужна правка текста AC (координатору) |
| AC6 | подтверждён с отклонением (принятым) | 512×512 из клиента; файл — `art/<alias[id] ?? id>.webp`; `ENCHANTMENT` не попадают ни в арт, ни в `missing`. Текст AC6 и контракт в карточке нужно обновить (координатору) |
| AC7 | подтверждён (список расширен) | см. Q3 |

### Пограничные случаи (дополнение)

- Игра запущена до старта, во время ожидания мьютекса или посреди сборки: код 2, живой пакет не тронут (тесты есть).
  Исключение — чтение всех `carddef_*` (`art.py:63-72`): оно идёт без стража, и игра, открытая в этот момент,
  обнаружится только у первого бандла портретов.
- Подмена каталога на Windows (`build.py:262-270`). Если файл живого пакета открыт (dev-сервер), первый `rename` упадёт
  с трассировкой: живой пакет цел, заготовка останется до следующей сборки. Если упадёт второй `rename`, `<build>` не
  будет до следующей сборки (`.old` останется). Риск низкий, без теста.
- Без `--wiki-dir` сборка выходит с кодом 1 уже после чтения четырёх объектов клиента: проверка папки вики не вынесена
  в начало. Мелочь.
- В `.cache\hsjson` остались `cards.enUS.json` / `cards.ruRU.json` от 094c78c. Код их не читает, файлы можно удалить.

### Вернуть разработчику (приёмку не блокирует)

- **Q7 — `pipeline/hp_assets/cards.py:46-58` и `build.py:218`: ruRU в запасном режиме `latest` не обновляется.** Если у
  HSJSON нет данных сборки, enUS берёт `latest`, и `build.py:218` передаёт версию `"latest"` в ruRU. Тогда
  `pinned` = `cards.latest.ruRU.json` — тот же файл, что `latest`, и ветка `pinned.is_file()` возвращает его без проверки
  24 ч, навсегда.
  - Свидетель: проба на модуле во временной папке. День 1: сборки 258741 в HSJSON нет → enUS и ruRU берут `latest`.
    Оба файла состарены на 2 дня. День 3: сборки 258800 тоже нет → запросы только `…/v1/258800/enUS/…` и
    `…/v1/latest/enUS/…`; ruRU не запрашивается и остаётся двухдневным. В итоге новые карты получают английское
    `name.ru` (`cards.py:81`, `or name`), а enUS и ruRU расходятся по дате.
  - Второй случай: у HSJSON есть enUS сборки, но нет ruRU. ruRU уходит в `latest`, а `cardsSource` всё равно
    называет сборку (`build.py:218` отбрасывает версию ruRU).
  - Самый маленький тест в `test_cards.py`: `load_locale(tmp, "ruRU", "latest", fetch)`, файл состарен больше чем на
    24 ч → второй вызов снова спрашивает `latest`. Ещё один: `fetch` отдаёт `None` только для ruRU сборки → `cardsSource`
    показывает запасной путь.
- **Q8 — страж внутри шагов закреплён тестами не полностью** (вердикт по стражу — Mixed; после мьютекса и «хотя бы
  одна проверка до подмены» защищены).

  | Риск | Публичный исход | Изменение | Итог | Самый маленький тест |
  |---|---|---|---|---|
  | 2 | Игра запущена, пока читаются картинки, модели или индекс → чтение клиента останавливается до следующего объекта | убрать `guard()` в `build.py:119` / `:136` или `census.py:118` | Candidate survivor (unverified): `test_manifest.py:245-258` подменяет `collect_images`/`collect_models` и краснеет, только если стражей нет совсем (срабатывают `:221` или `:198`) | настоящий `collect_images` на `FakeClient` (`tests/fakes.py`) со стражем, который бросает `ClientRunning` на 2-м вызове → `client.opened` обрывается после первого ключа |
  | 2 | Портреты в пуле процессов (по умолчанию `--jobs 4`): страж между бандлами | убрать `guard()` в `art.py:106` | No coverage (тесты только с `jobs=1`, `art.py:97-101`) | `monkeypatch` `art.ProcessPoolExecutor` на заглушку с `map` в этом же процессе, `art.export_bundle` — на чтение из `FakeClient`; число вызовов стража = число бандлов |
  | 2 | Чтение `carddef_*` | стража нет в коде (`art.py:63-72`) | пробел кода, не теста | `guard()` на каждый бандл `carddef_*` + тест по образцу `test_the_guard_runs_between_portrait_bundles` |
- **Q9 — `pipeline/check_no_assets.py:56`: шрифт и `FONTS.sha256` без `OFL.txt`.** Код требует оба файла, но тест
  добавляет `OFL.txt` раньше списка, поэтому если убрать условие `OFL.txt not in paths`, набор останется зелёным.
  Candidate survivor (unverified), риск 3: условие самого AC7. Самый маленький тест: шрифт и `FONTS.sha256` с верным
  хэшем, без `OFL.txt` → код 1.

### Координатору (не разработчику)

- Текст карточки: команда AC5 — с `--wiki-dir` или `HP_WIKI_DIR`. В AC6 — `art.alias`, `excludedTypes` (чары не в
  `missing`). В AC7 — расширенный список и `FONTS.sha256`: P4 кладёт его рядом со своим шрифтом OFL, иначе страж
  красный. Контракт «Пакет ассетов» — по `docs/assets.md` ветки (`art.alias`/`cards`/`excluded`, `cardsSource`,
  `sourceSha256`, `board.combat`, снятые `hero.armor`/`minion.deathrattle`/`bob.portrait`, 16 моделей).
- P4a/P4b обязаны читать `art.alias`. Без него у 1784 карт (почти все золотые) вместо портрета будет заглушка.
- Слияние с P2b: `verify` падает на любом файле, которого манифест не называет (`verify.py:127-135`). Файлы раздела
  `scene` должны попасть в проверку, иначе после слияния сборка остановится на verify.

### Осталось проверить после закрытия игры и Battle.net

1. Пересборка по 81a0aa4 (`HP_WIKI_DIR` = `…\src\Hearthpulse.App\Assets\BgKeywords`, под мьютексом). Ожидаемо:
   - models 16 вместо 21: уходят `minion.attack.golden`, `minion.health.golden`, `minion.attack.silver`,
     `minion.health.silver`, `hero.portrait` и только их файлы в `models/`, `materials/`, `textures/`;
   - `verify` OK, `current.json` не меняется.
   
   Три GLB с несколькими подсетками в нынешнем пакете (`Card_InPlay_Ally_mesh`, `Card_InPlay_Ally_Portrait_Premium_mesh`,
   `HeroPowerV2`) используют все вершины, индексы подсеток идут подряд. Похоже, у них `baseVertex` = 0, тогда эти GLB
   и `ui/*.webp` должны остаться байт в байт. Если какой-то изменится — посмотреть его глазами. Вывод `verify` и
   итоговые числа записать в handover.
2. Сразу вторая сборка. Снимок (путь, размер, `mtime_ns`, sha256) всех файлов `hs-assets\37.2.0.258741` и
   `current.json` до и после должен дать 0 изменений, `created` в манифесте прежний. Сравнивать файлы, а не время
   каталога: `swap_in` заменяет каталог жёсткими ссылками.
3. Обновить `census-P2.md` и контактные листы: они от 05.12 21:55, в них ещё старый выбор (`board.tavern`, `hero.frame`,
   нет `cardasset_*`).
4. По желанию — живая проверка кода 2 посреди сборки (на мьютексе её уже видел разработчик).

### Не проверено (дополнение)

- Сверка с клиентом побайтно: для `board.tavern` — только с выгрузкой R3D (совпадает). Остальное — по именам, path id и
  на вид.
- GLB в three.js — по-прежнему работа P2b/P4.
- `ruff format --check`: 15 файлов переформатировались бы. Карточка этого не требует.
- Временные файлы проверки (PNG ключей, проба `load_locale`) лежат в scratchpad сессии QA. Пакет `hs-assets` не
  изменялся.

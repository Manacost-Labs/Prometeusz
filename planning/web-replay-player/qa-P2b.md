# QA: TASK-2026-12-05-web-replay-player / P2b (94e3d59)

Итог: **вернуть разработчику**

Раздел `scene` собран добротно. Всё, что перечислено в §7 `research-3d.md`, на месте. Числа совпадают с R3D до 6-го знака.
`check_scene` на выгрузке P2b нашёл 0 проблем, в git нет ни одного файла клиента, правки файлов P2 минимальны и описаны.

Возврат — из-за данных, которые плеер P4a не сможет прочитать или прочитает неверно:

- 78 параметров FSM у яда, ядовитости и перерождения не раскодированы. Среди них `SetVisibility.visible` и `Wait.time`
  состояния появления. `verify` это пропускает.
- У трёх клипов, где есть только события, `length` = 0 вместо 0.533 / 1.167 с.
- В бою нет запасной рамки таблицы лидеров из `BaconBoard`, хотя у скина боя `m_HasOwnLeaderboardFrame` = 0.
- Не экспортированы часть клипов и спеллов из §3–§4 R3D.
- Страж «игра запущена» в `scene.build` не покрыт тестом.

Сборка: .NET не затронут (репозиторий hearthpulse-replay). `uv run --project pipeline ruff check` — All checks passed.
`python -I pipeline/check_no_assets.py` — OK, код 0.

Тесты: `uv run --project pipeline pytest` на 94e3d59 — **102 passed / 0 failed / 0 skipped**: 77 тестов P2 и 25 тестов P2b
(clips 3, export 8, fsm 3, layout 5, verify 6). Presentation — н/п.

`check_scene` кодом HEAD на выгрузке P2b прошёл без проблем
(`C:\Users\zulut\AppData\Local\Temp\claude\a02317f62962dffe\a67b3a1c-72b6-4ea0-b3b0-f1ea3d98fd39\scratchpad\pack1`). Сводка:
`sceneNodes 233, sceneMeshes 103, sceneMaterials 91, sceneTextures 90, clips 55, emptyClips 3, fsms 10` — как в handover.

Worktree `C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-286379b9-97d6045e4454c7d8`, ветка
`claude/web-replay-player-p2b`:

- `git status --short` пуст;
- `main..HEAD` = `094c78c` (P2) + `a183cc9`, `88f6aad`, `94e3d59`;
- строк атрибуции в коммитах нет;
- в трёх коммитах 25 файлов, все текстовые: бинарных 0 по `git log --numstat`, встроенных данных и длинных строк нет.

Клиент в этом QA не читался: идёт игра владельца. Браузер тоже не запускался.

| Пункт | Статус | Доказательство |
|---|---|---|
| «Готово»: `verify` проверяет раздел `scene` | подтверждён, с пробелами (Q1, Q5) | `hp_assets/verify.py:138-139` → `scene/verify.py:116-181`. 6 случаев в `test_scene_verify.py`: sha256, индексы за пределами вершин, висячие id мешей, клипов и FSM, чужой `source`, камера и зоны, встроенный Quad, пустые клипы. На выгрузке — 0 проблем. Не ловит нераскодированные параметры FSM и текстуры с `error` |
| «Готово»: смоук three.js на синтетике | не подтверждён | Смоук есть только ручной, на настоящем пакете (`tests/scene/smoke/shot.mjs`). pytest проверяет формат, а не загрузку в three.js (Q6) |
| «Готово»: ручная проверка на настоящем пакете с PNG | подтверждён по PNG, без перезапуска | На `shots-P2b/tavern.png` и `combat.png` с `research-3d/tavern.png`/`combat.png` совпадают раскладка, Боб, кнопки, ряды, герой, сила героя, щиты провокации и божественный. `smoke/view.js:232-235` сверяет матрицы иерархии с экспортом |
| «Готово»: входы AC25 для P4 | подтверждён, кроме Q2 и Q3 | Камера, зоны, слоты, кости, тайминги атаки — таблица чисел ниже |
| §7: доски таверны и боя | подтверждён, кроме Q3 | `boards.tavern` = `Default_1T_Board`: 25 узлов, 23 видимых (у R3D — 23 видимых меша). Поле `NCE_GameplayArea` (`…Split Mask`), `Default_T_Frame_Material`, `TableTop-DAL`, рамка лидеров. `boards.combat` = `Default_C_Board` (`DiffuseBlend2`) + `Bacon_Wrapper/Bacon/TableTop`: в префабе он выключен, включён через `include_inactive`. 23 узла, 17 видимых |
| §7: `minion` и `minion.premium` с `PremiumMaterialSwitcher` | подтверждён | `minion` (`Card_Play_Ally`, 47 узлов), `premium` — ровно `m_PremiumMaterials` переключателей: рамка → `GenFX_Card_InPlay_AllyFrameGold`, кристаллы → `Gem_Attack_Gem _Silver` / `Gem_Health_Gem_Silver`, дракон → `…Dragon _Gold` (`export.py:436-445`, `test_premium_switcher_lists_the_golden_material_or_applies_it`). `minion.premium` (`Card_Play_Ally_Premium`, `cardasset_base_global-2ebe64b8-prefab-0`, 19 узлов): рамка `…AllyFrame_Premium InPlay` (`UnlitTextureReflection`), серебряные кристаллы уже применены. Портрет: `Actor.m_portraitMesh` = `RootObject/Card_InPlay_Ally/Mesh`, `m_portraitMatIdx` 0, `m_portraitFrameMatIdx` 1 — как в R3D §3 |
| §7: герой, Боб, кнопка, сила героя, рамки | подтверждён | `hero` — `Card_Play_Bacon_Hero`, `Spotlight` 2 / 13.3 / 62° в `lights`. `hero.frame` — `Bacon_HeroFrame_Default` / `BaconHeroFrame_Hero`. `bob` — `Card_Play_Guide`, портрет — материал 1. `bob.frame` — `Bacon_BartenderFrame_Default`. У обеих рамок `attach`: `*/Mesh`, (0, 0.1, 0), «code … client 37.2». `button` — `Card_Play_GameModeButton`. `hero.power` — `Card_Play_HeroPower`. Числа `UberText`: размер 65, CharacterSize 6.5, поле 0.45×0.35 (у героя 0.5×0.35), обводка 2.5, BoldSize 1.08; шрифт — ссылкой на `Belwe_Outline`, без файла |
| §7: спеллы ключевых слов | подтверждён для 12 спеллов; часть таблицы §3 не экспортирована (Q4) | Экспортированы taunt, taunt.premium, divine.shield, reborn, poisonous, venomous, windfury, stealth, frozen, deathrattle, damage и attack (у attack нет мешей). В `spellTable` 170 строк. Трансформ корня спелла сохраняется (`scene/build.py:159-160`) |
| §7: раскладка с пометкой версии клиента | подтверждён | `layout.json`: `camera`, `light`, 44 зоны (все дочерние узлы `ZoneMgr`, ПК-значения `TransformOverride`), 10 костей, `attack` обоих контроллеров. `code.source` = «code of the client 37.2.0.258741…» (`layout.py:20-59`, `test_code_constants_name_the_client_build`). Константы руки и таблицы лидеров, переход в слот 1 с `easeOutExpo`, сдвиг рамки (0, 0.1, 0), 1.2 / 1.0 / 0.5 у атаки равны R3D §2 и §4. Мелочь: нет «×2 скорости спелла атаки» из R3D §4 |
| §7: клипы с касательными и `weightedMode` | формат подтверждён; длительность и состав — Q2, Q4 | `clips.py:36-50`: у всех 2697 ключей есть `in`/`out`/`wm`, у ключей с весами — ещё `win`/`wout`. На 37.2 все `wm` = 0. Бесконечные наклоны записаны строками, события — со временем. 3 теста в `test_scene_clips.py` |
| §7: FSM | подтверждён для taunt, taunt.premium, divine.shield, stealth, windfury, frozen, deathrattle; **заглушка** для poisonous, venomous, reborn (Q1) | `fsm.json`: 10 FSM, `easeTypes` из 33 значений (16 = `easeOutExpo`, 21 = `linear`, 30 = `easeOutElastic`) |
| Решение «`scene` — главный раздел для актёров» | подтверждён | `docs/assets.md:94-100`, handover §2. Переиспользует `model.material_properties/trs_matrix/vectors/safe_name`, `manifest.write_if_changed/sha256_hex/remove_unlisted/write_manifest` и `art.art_webp` (`export.py:21-22`, `scene/build.py:20-23`). Второго экспорта нет |
| Правки файлов P2 минимальны и описаны | подтверждён | Дифф `094c78c..HEAD` по чужим файлам: в `hp_assets/build.py` — импорт, `collect_scene` (4 строки), 2 строки в `build()` и докстрока; в `hp_assets/verify.py` — импорт, 2 строки и сводка; в `tests/test_manifest.py` — импорт и один `monkeypatch`; в `pyproject.toml`/`uv.lock` — `typetreegeneratorapi==0.0.10`; в `THIRD-PARTY-NOTICES.md` — 2 пункта; в `docs/assets.md` — новый раздел, таблица P2 не тронута. Всё перечислено в handover §3 |
| Ни одного файла клиента в git | подтверждён | `check_no_assets` OK, бинарных файлов в истории ветки нет. Кэш CAB лежит в `<out>/.cache/cabs-<build>.json` (`unity.py:79-87`), сцена — в `hs-assets`, оба вне репозитория. Сетки сцены — `.bin`; страж AC7 их пока не ловит. Это Q3 из QA P2 (M2 ревью), его закрывает доработка P2 |
| Код 2 при запущенной игре (`scene.build`) | подтверждён чтением кода, тестом не покрыт (Q5) | Проверки в `scene/build.py:254-256` (до мьютекса) и `264-267` (после захвата). По handover, в 0:10 сборка вышла с кодом 2 после захвата мьютекса |

## Числа: research-3d.md против выгрузки P2b

| Что | R3D | Выгрузка | |
|---|---|---|---|
| Позиция камеры | (−7.7953, 19.5975, −5.9654) | (−7.795346, 19.597504, −5.965445) | совпадает |
| Поворот камеры | (0.68708, 0, 0, 0.72658), наклон 86.799° | (0.687079, 0, 0, 0.726583), 86.7986° | совпадает |
| FOV / near / far / gateFit | 34.87045° / 1 / 30 / 2 | 34.870445 (`fovDefault` 34.870449) / 1 / 30 / 2; `fovZoomed` 25, наклон `zoomCurve` 3.113 | совпадает |
| Свет | (48.25, −120.3, 15.9), 0.3, тени 0.635 | кватернион даёт те же углы (ZXY, расхождение 1e-6); 0.3; 0.634791 | совпадает |
| Эмбиент / цвет тени | (0.8015, 0.6781, 0.6070) / (0.235, 0.181, 0.098, 0.451) | (0.801471, 0.678054, 0.606996) / (0.235, 0.18135, 0.098, 0.45098) | совпадает |
| `Zone_Friendly_Play` | локально (0.17, 0.3, −0.9588), 0.92; мир (−7.83, −0.0476, −5.4588); коллайдер 12×1×2; 7 слотов | то же; мировая ширина коллайдера 11.04 | совпадает |
| Ширина слота | 12 × 0.92 / 7 = **1.577143** | `slotWidth` 1.577143 у всех четырёх `ZonePlay` | совпадает |
| Прочие зоны §1.3 | Opposing_Play, оба героя, сила героя и Additional, рука (4.8, `m_heroWidthInHand` 1.9), кнопки 1–5, аксессуары 1/2/4, напарник, награда, аномалия | совпадают до 4-го знака | совпадает |
| Кости | лидеры (−15.15, 0.8, −1.3) ×1.51; EndTurnButton (−1.0536, 0.2402, −4.3594); золото (−4.46, 0.3256, −9.9729); FriendlyChoice ×1.3; BGTrinketFriendlyChoice ×1.1 | то же | совпадает |
| Атака | `m_AllyInfo` 0.12 с, ease 21; `m_HeroInfo` 0.12 / 0.3 / 0.88 (16) / 0.3; staging 1.0; offset −0.25 | то же у обоих контроллеров | совпадает |
| Клипы с кривыми | ReadyAttack 0.25, FinishAttack 0.30, IMPACT_Hit 0.483, Spawn 0.483, Spawn_Med 0.367, SpawnFast 0.233, SpawnReverse 0.9, Death 0.333, Wiggle 0.417, HeroAttack_Birth_Friendly 1.667, _Opponent 1.5, HeroAttack_Attack_* 1.5, Idle 1.4 | то же (0.483333…) | совпадает |
| Клипы только с событиями | DEATH_AnimEvents 0.533 (OnSpellFinished 0.5167), Actor_Summon_In 1.167, Freindly_BIRTH_AnimEvents 0.533 | `length` **0.0**; события 0.516667 / 0.533333, 1.166667, 0.533333 | **расходится (Q2)** |
| Клипы §4, которых нет в выгрузке | SummonMinionGlowFadeIn/Out 0.683 / 0.35, GameStart_HeroSocketIn_player 1.533 | — | **нет (Q4)** |
| Щит провокации | `SetScale` 0.1 → `iTweenScaleTo` 0.9776 за 0.4 с, ease 30; `iTweenFadeTo` 0.01 с | State 6: `SetScale` x/y/z 0.1 → `iTweenScaleTo` `vectorScale` **0.977574** за **0.4** с, `easeType` **30** (`easeOutElastic`); `iTweenFadeToAction` `m_Alpha` 1 за 0.01 с | совпадает |
| Божественный щит | появление (1,1,1) за 0.5 с ease 30, цвет 0.3 linear, затем 1.0 easeOutQuad; разрушение 0.6 easeInQuad и цвет 0.6; Idle ждёт 0.6 | то же: State 1, Death, Idle State | совпадает |

## Пограничные случаи

- **Игра или Battle.net запущены.** `scene/build.py:254-267` возвращает код 2 и до мьютекса, и после его захвата. Обработано,
  но без теста (Q5).
- **Нет `manifest.json` пакета.** Код 1 и сообщение (`scene/build.py:259-262`). Обработано, без теста.
- **Новый патч клиента.** Если имя из `scene.toml` пропало, сборка падает с `LookupError` и подсказкой (`find_root`,
  `bones_json`, `extra_clips`). На синтетике не проверено.
- **Текстура, которую UnityPy не раскодирует.** Пишется запись `error`, слот материала уходит в `missingTex`, а `verify`
  говорит OK. Потеря текстуры тихая (Q5). На 37.2 таких 0.
- **Сборка упала посередине.** Файлы `scene/` уже переписаны, манифест остался старым. `verify` покажет несовпадение sha256,
  повторный запуск чинит. Атомарности нет, как у P2 до доработки.
- **Полная пересборка веткой P2 (`094c78c`)** перезаписывает манифест без `scene`. Это описано в handover §6 и уйдёт после
  слияния P2 и P2b.
- **Пустые клипы клиента** (`AllyInPlay_Frozen`, `Hero_FadeIn/Out`) учитываются в `emptyClips`, ошибкой не считаются.
  Тест есть.
- **Встроенный меш `unity default resources:Quad`** принимается (`scene/verify.py:20,37`). Тест есть.
- **Не применимо:** режимы Constructed / Arena, переподключение, пустая история, ru/en, оба UI, агентные имена,
  приватность, аналитика. Это конвейер без интерфейса; о игроке он ничего не читает и не отправляет, сетевых запросов
  у экспорта сцены нет.

## Вернуть разработчику

**Q1 — `pipeline/hp_assets/scene/fsm.py:27-43, 127-137`: параметры `Fsm*` с `paramByteDataSize` = 0 не раскодированы.**

На выгрузке 78 из 1531 параметров записаны вместо значения так: `{"type": "FsmBool", "error": "unpack_from requires a
buffer … actual buffer size is 0"}`. По спеллам: poisonous 12/34, venomous 24/71, reborn 42/124.

Среди потерянных — ровно то, что §7 велит отдать плееру:

- `BirthState: SetVisibility.visible` и `toggle` у яда и ядовитости. Рендереры этих спеллов в шаблоне выключены, так что без
  этого флага плеер не узнает, что показывать.
- `Wait.time`.
- `SetScale` и `SetPosition` (vector, x, y, z) у перерождения.
- `iTweenShakePosition` и `SetMaterialColor.color` у ядовитости.

Значения не лежат в `byteData`. По-видимому, они в типизированных списках `actionData` (`fsmBoolParams`, `fsmFloatParams`,
`fsmVector3Params`, `fsmIntParams`, `fsmColorParams`, как в PlayMaker 1.9), а `LISTS` их не знает. Handover об этом
молчит. `verify` проверяет только ключи FSM (`scene/verify.py:165-169`) и ошибку пропускает.

- Как проверить:
  - в `fsm.json` выгрузки найти `spell:poisonous|Card_Play_Ally_Poisonous_Quick` → `BirthState` → `SetVisibility.visible`;
  - после правки по всем FSM должно быть 0 параметров с `error`;
  - причину подтвердить на клиенте после закрытия игры: typetree `actionData` у `Card_Play_Ally_Poisonous_Quick`.
- Самые маленькие тесты:
  - в `test_scene_fsm.py`: параметр `FsmBool` с `paramByteDataSize` 0 и значением в `fsmBoolParams[paramDataPos]` →
    `visible: True`;
  - в `test_scene_verify.py`: параметр FSM с `error` → проблема в `check_scene` или хотя бы счётчик в сводке.

**Q2 — `pipeline/hp_assets/scene/clips.py:79, 83` и `docs/assets.md:223`: `length` клипа без кривых равен 0.**

`length` считается как время последнего ключа кривых, поэтому у клипов только с событиями он равен 0.0. Так экспортированы:

- `AllyAttack_Freindly_BIRTH_AnimEvents` — конец подготовки к атаке, у R3D 0.533 с;
- `AllyAttack_DEATH_AnimEvents` — у R3D 0.533 с;
- `Actor_Summon_In` — у R3D 1.167 с.

События при этом на месте. Но плеер, который возьмёт длительность состояния спелла из `length`, закончит BIRTH сразу.
Утверждение handover «всё совпадает» сверяло только клипы с кривыми.

- Исправление — одно из двух:
  - `length` = max(последний ключ, последнее событие), как считает R3D;
  - явная строка в контракте: «у клипа без кривых длительность — время последнего события».
- Тест: в `test_scene_clips.py` клип без кривых с событием `OnStateFinished` в 0.5333 → `length` 0.5333.

**Q3 — `pipeline/hp_assets/scene/scene.toml:32-37` (`boards.combat`): в бою нет рамки таблицы лидеров.**

Из `Bacon_Wrapper` берётся только `TableTop`. Но в выгрузке у скина боя `BaconBoardSkinBehaviour.m_HasOwnLeaderboardFrame` =
0, а узел `Bacon_Wrapper/Bacon/Bacon_Leaderboard_Frame` в префабе активен.

P2b включил стол по правилу `m_HasOwnTableTop = 0`. По тому же правилу в бою должна стоять запасная рамка таблицы лидеров
из `BaconBoard`. У таверны рамка своя (`m_HasOwnLeaderboardFrame` = 1). На `shots-P2b/combat.png` слева пусто — как и у
R3D, где рамку исключили вручную, — а на `tavern.png` рамка есть. Для кадров боя AC25 это заметное отличие.

- Исправление: `only = ["TableTop", "Bacon_Leaderboard_Frame"]` (вместе с тенью) или узел с `visible` по правилу скина.
  Окончательно решит видео AC25.
- Как проверить:
  - в `boards.combat.nodes` есть видимый узел `Bacon_Wrapper/Bacon/Bacon_Leaderboard_Frame`;
  - смоук `combat` показывает рамку слева.

**Q4 — `scene.toml:76-131` (спеллы и `[clips]`): часть R3D §3/§4 не экспортирована и не перечислена в handover §6 «Не
экспортировано».**

- Клипы `AllyInPlay_SummonMinionGlowFadeIn` / `FadeOut` (0.683 / 0.35 с, свечение призыва) и
  `GameStart_HeroSocketIn_player` (1.533 с). Докстрока `extra_clips` обещает «socket-in» (`scene/build.py:184`), но в
  `names` его нет.
- Спеллы гибели и призыва `Card_Play_Ally_Death`, `_DeathSplat`, `_SummonIn`, `_SummonIn_Premium`, `_Spawn_Minion` — они
  нужны AC11 (гибель → призыв).
- Атака соперника `_Opponent_Attack` и `_WindFury_Burst`.
- Исправление — одно из двух:
  - дописать их в `scene.toml` (имена уже есть в `spellTable`);
  - явно записать как отложенные в handover и в `docs/assets.md:248` «Not exported».

**Q5 — пробелы тестов.** Проверено чтением по `hearthpulse-test-gaps`, ничего не запускалось. Вердикт **Mixed**: формат по
частям защищён хорошо (ключи клипов, байты FSM, математика зон и камеры, обход префаба, пул, `verify`), а сборка раздела и
страж «игра запущена» проверены только живым прогоном.

| Риск | Публичный исход | Изменение | Итог | Самый маленький тест |
|---|---|---|---|---|
| 1 | При запущенной игре или Battle.net `python -m hp_assets.scene.build` выходит с кодом 2: клиент не открыт, ничего не записано. Так же, если игра запустилась во время ожидания мьютекса (`scene/build.py:254-267`) | убрать любую из двух проверок | No coverage: `test_build_guard.py` параметризован только `build` и `census` | добавить `hp_assets.scene.build` в `module` теста `test_a_running_client_stops_the_pipeline_with_code_2`. Второй тест: `machine_lock` → контекст, который при входе переключает `running_processes` на `["Hearthstone.exe"]`; `open_client` → фейк с `build`. Ждём код 2 и неизменный `manifest.json` |
| 1 | `scene.build.main` заменяет в `manifest.json` только `scene`, остальные разделы целы; без манифеста — код 1 (`scene/build.py:258-270`) | `write_manifest(root, {"scene": section})` — манифест теряет `images`, `models`, `art` | No coverage | временная папка с `manifest.json` (images, art), `build_scene` подменён секцией из `scene_pack`, `machine_lock` → `nullcontext`. После `main` — те же разделы + новый `scene`, код 0 |
| 2 | `verify` молчит о текстуре с `error`, о слотах `missingTex` и о параметрах FSM с `error` (`scene/verify.py:130-137, 165-169`) | на новом патче UnityPy не раскодирует формат — текстуры пропадают из сцены, а `verify` OK. На 37.2 уже 78 параметров FSM (Q1) | No coverage | `check_scene` с текстурой `{"error": …}`, на которую ссылается материал → проблема или счётчик в сводке |
| 3 | `merged()` сдвигает `parent` и `t` у второй части доски боя (`scene/build.py:61-73`) | `shift = 0` — `TableTop` повиснет на трансформах `Default_C_Board`, а `verify` пройдёт (`parent < index`) | Candidate survivor (unverified) | два `Instance`: у корня второй части `parent` = −1, у её ребёнка — `len(a.transforms)`, `t` узла сдвинут |
| 3 | `only` и `include_inactive` у части доски (`export.py:326-328`): стол боя видим | не учитывать `include_inactive` — стол боя станет невидимым, `verify` OK | Candidate survivor (unverified) | `walk(Part(..., only=("TauntSpot",), include_inactive=("TauntSpot",)))` → узел `TauntSpot` видим, `Mesh` не собран |

**Q6 — мелочи контракта и пункта «Готово».**

- `docs/assets.md:235`, `fsm.py:67`: `{"var": "", "value": …}` — это «None» в PlayMaker (UseVariable без имени). На
  выгрузке таких параметров 82, например `iTweenScaleTo.speed` = `{var: "", value: 0.0}`. Если плеер прочтёт это как
  скорость 0, анимация сломается. Нужно либо описать это в контракте, либо выдавать `{"none": true}`.
- `docs/assets.md:183`: «`emptyTex` … the card portrait `_MainTex`» неверно. У портретов `_MainTex` не пуст: там заглушка
  `GenFX_white32x32` / `GenFX_Gray_32x32`, а `emptyTex` у портретов на выгрузке нет. Правильный путь к портрету
  (`Actor.m_portraitMesh` / `m_portraitMatIdx`) уже описан ниже, фразу надо поправить.
- Пункт «Готово» в карточке требует смоук three.js на синтетике, а его нет — есть только ручной на настоящем пакете. Нужно
  либо прогнать `shot.mjs` на выходе `scene_pack`, либо координатору снять этот пункт.
- Для координатора, не ошибка P2b: в «Решениях» карточки написано «экспорт сцены в glTF», а P2b пишет JSON + `.bin` в
  формате `view.js`. R3D §7 разрешал «GLB или этот JSON». Карточку стоит поправить.

## Не проверено — что сделать после закрытия игры

1. **Запись сцены в настоящий пакет.** Сейчас её нет: в `D:\HeartLens-main\hs-assets\37.2.0.258741\manifest.json` нет
   раздела `scene`, папки `scene/` тоже нет (проверено). При закрытых Hearthstone и Battle.net выполнить:
   - `uv run --project pipeline python -m hp_assets.scene.build --game D:\Hearthstone --out D:\HeartLens-main\hs-assets`;
   - затем `uv run --project pipeline python -m hp_assets.verify D:\HeartLens-main\hs-assets\37.2.0.258741`.

   Ожидаемо: счётчики 233 / 103 / 91 / 90 / 55 / 3 / 10 и одна чужая проблема P2 (`cards with neither art nor a missing
   entry`), которая уйдёт со слиянием доработки P2.
2. **Выгрузка в scratch собрана тем же кодом, что в коммите.** Её файлы датированы 22:56–23:45, а коммит `a183cc9` — 23:56.
   После п. 1 sha256 файлов `scene.json` / `layout.json` / `clips.json` / `fsm.json` должны совпасть с её манифестом:
   `92472a6f…`, `5b78d69d…`, `480131b0…`, `39d0e70a…`.
3. **Повторный запуск п. 1 ничего не переписывает**: те же sha256 и времена файлов `scene/` (AC5 для раздела).
4. **Q1 на клиенте**: подтвердить причину по typetree `actionData`; после правки — 0 параметров FSM с `error`.
5. **Смоук `shot.mjs` tavern / combat на настоящем пакете** после п. 1 и после Q3 (рамка лидеров в бою). Браузер в этом QA
   не запускался.
6. **Полная сборка `python -m hp_assets.build` после слияния доработки P2**: раздел `scene` пишется вместе с остальными, а
   страж AC7 ловит `.bin`.
7. **Вне P2b** остаются: AC25 по видео; анимация (клипы и FSM не проиграны — это интерпретатор P4a); Mecanim, частицы и
   Timeline; скины досок, кроме скина по умолчанию.
8. **Полный `verify` ветки на текущем пакете не запускал**, чтобы не хешировать ~950 МБ арта, пока владелец играет.
   Раздела `scene` в пакете нет — это видно по манифесту.
9. **Временные скрипты QA** лежат в
   `C:\Users\zulut\AppData\Local\Temp\claude\24e06f68ed2d0267\fef6eca8-66b1-4cd9-b5db-28c978e23d45\scratchpad\qa\`.
   Клиент, `hs-assets` и worktree не изменялись.

## Повторная проверка (2843dad, 06.12 02:20)

Итог: **принято на синтетике.** Q1–Q6 закрыты, у каждого есть тест. Перед слиянием в `main` нужен прогон на настоящем
клиенте (ниже, «Осталось на клиенте»). Если `hp_assets.build` или `verify` выйдут не с кодом 0, пакет вернуть: после
слияния полная сборка пакета зависит от экспорта сцены и от `verify`, который стал строже.

Сборка: .NET не затронут. `uv run --project pipeline ruff check`: All checks passed. `python -I pipeline/check_no_assets.py`:
OK, код 0.

Тесты: `uv run --project pipeline pytest` на 2843dad — **190 passed / 0 failed / 2 skipped**. Пропущены два смоука, им
нужен `HP_SMOKE_NODE_MODULES`. Из 190: 133 тесты `main` и 57 тестов `tests/scene`; всего в `tests/scene` 59 тестов
(в handover «57» — это без смоуков). С `HP_SMOKE_NODE_MODULES=…\research-3d\render\node_modules` под мьютексом
`Hearthpulse.LocalCheck` (ждал чужого держателя) и при закрытом Hearthstone `test_scene_smoke.py` — 3 passed.
Presentation — н/п.

Ветка и worktree:

- `git status --short` пуст;
- `main..HEAD` = `4de311d`, `c71b2e7`, `ef45284`, `5231a92`, `4dc1506`, `2843dad`;
- merge-base = `main` `e97c20e`, слияние будет перемоткой. `git merge-tree --write-tree main HEAD` без конфликтов;
- 29 файлов, бинарных 0, атрибуции нет, `TODO`/заглушек в диффе нет.

Обстановка: Hearthstone не запущен, Battle.net запущен (8 процессов). Клиент не читался. Вместо него — сырые typetree
клиента 37.2 из `research-3d\out\prefabs\*.json` (R3D, 05.12), индекс переписи P2
`hs-assets\.cache\index-37.2.0.258741.csv` и `research-3d\out\prefab_index.csv`; всё только чтением.

| Пункт | Статус | Доказательство |
|---|---|---|
| Q1: параметры FSM из типизированных списков | подтверждён | `fsm.py:33-39` (`TYPED_LISTS`), `:155-156` (при `paramByteDataSize` 0 значение берётся из `fsm*Params[paramDataPos]`), `:93-102`. Тест `test_fsm_values_kept_in_the_typed_lists_decode`. **Проверено на данных клиента без клиента**: декодер ветки прогнан по сырым FSM из дампов R3D. Яд — 34/34 параметра без `error` (было 12 с ошибкой): `BirthState SetVisibility` `visible` true, `toggle` false; `Wait.time` 0.2. Перерождение — 124/124 (было 42): `Wait` 0.4 / 0.5 / 3.0; `SetScale` 0.855529 при `vector` = `{none}`. Ядовитость: в дампе обрезаны длинные списки, видны 18 параметров из типизированных списков — все 18 раскодированы (`iTweenShakePosition` (0.03, 0, 0.03) за 0.3 с, `SetMaterialColor.color`). Во всех необрезанных FSM досок 958 параметров и 0 ошибок |
| Q1: нераскодированный параметр — проблема `verify` | подтверждён | `scene/verify.py:164-170`, вызов `:232`. Тест `test_an_fsm_parameter_that_did_not_decode_fails` сверяет текст проблемы целиком. Ошибки текстур и `missingTex` — тоже проблемы (`:53-55`, `:99-100`), тест `test_textures_that_did_not_decode_and_missing_slots_fail` |
| Q2: `length` = последний ключ или событие | подтверждён | `clips.py:98-102`, `docs/assets.md:252-253`. Тест `test_an_events_only_clip_lasts_until_its_last_event` проверяет оба направления: только события → 0.5333; событие после последнего ключа удлиняет клип. Мерило верное: у всех легаси-клипов в дампе R3D `m_StopTime` = 1.0 (заглушка), поэтому длину даёт только последний ключ или событие |
| Q3: рамка лидеров в бою | подтверждён на синтетике | `scene.toml:32-37`; `export.py:331-335` и `:393` (`visible = shown and (enabled or switched_on)`). В дампе `Bacon_Wrapper` 37.2 у `Bacon_Leaderboard_Frame` объект активен, рендерер выключен; у `…_shadow` наоборот. По `only` (точное совпадение имени) `_Frame_Teammate` и `_Frame_glow` не попадают. Тесты: `test_switched_on_nodes_show_even_with_the_renderer_off_and_only_keeps_their_subtree`, `test_a_board_of_two_parts_keeps_each_parts_hierarchy`. Тень рамки в бою — отклонение из handover §7, его проверит AC25 |
| Q4: спеллы гибели, призыва, атаки соперника, второго удара неистовства ветра; `clips.named` | подтверждён | `scene.toml:122-150` (7 спеллов), `:152-160` (16 имён), `scene/build.py:170-184`, `:218`. Все 7 префабов есть строками `Prefab` в индексе переписи P2 для 37.2. Все 16 клипов есть по одному разу в `essential_base_global-prefab-0.unity3d` (`prefab_index.csv` R3D). Значит, `MissingObject` на 37.2 не ожидается. Тесты: `test_the_scene_passes_verify_and_clips_are_told_apart` (`named` → длина 1.533) и `test_the_guard_runs_between_prefabs_and_a_missing_name_stops_the_build` |
| Q5: код 2 до мьютекса, после него и во время сборки | подтверждён, с замечанием Q7 | `scene/build.py:294, 297, 272`. Тест `test_a_running_game_stops_with_code_2_and_keeps_the_live_pack` (3 случая) проверяет код 2, сообщение и побайтно неизменный `hs-assets` |
| Q5: остальные разделы манифеста сохраняются | подтверждён | `with_scene` (`scene/build.py:238-247`). Тест `test_the_scene_goes_into_the_manifest_after_models_and_the_rest_stays` проверяет порядок ключей, равенство остальных разделов и то, что повторный запуск не меняет время файлов. Отдельно в scratch прогнана CLI сцены на полном синтетическом пакете (фикстура `pack` из `test_manifest.py`) с настоящим `verify`, без фейка: код 0, `verify` OK, повторный запуск ничего не переписал, `.staging` и `.old` не остались |
| Q5: `merged()` | подтверждён | Тест `test_a_board_of_two_parts_keeps_each_parts_hierarchy`. Если сдвиг убрать у `parent` или у `t`, `transforms[table.t]` или его родитель указывают в первую часть — тест падает (проверено чтением) |
| Q5: повторная сборка | подтверждён | `test_a_rebuild_rewrites_nothing` для `build_scene` (байты и `mtime_ns`) и второй запуск CLI в тесте выше |
| Q5: `verify` молчит об ошибках | подтверждён | см. Q1 |
| Q6: `{var: ""}` → `{none: true}` | подтверждён | `fsm.py:73-78`, через `variable()` для байтов и для списков. Тест `test_a_variable_flag_without_a_name_is_none_not_a_value`; `docs/assets.md:267-268` |
| Q6: фраза про `emptyTex` | подтверждён | `docs/assets.md:205-209` |
| Q6: смоук three.js на синтетике | подтверждён | `test_scene_smoke.py`: 3 passed (под мьютексом). Вручную на `synthetic_pack.py`: tavern и combat — код 0, `errors []`, `gl 0`. Тот же пакет без текстуры доски — код 1: `HTTP 404 …/Plain_tex….webp`, `texture Plain_tex.000003ea`. PNG: `…\scratchpad\qa2\smoke\{tavern,combat}.png` |
| Ревью M1: слияние с `main` чистое, без двух `fakes` | подтверждён | Модуль `fakes` один: `tests/fakes.py`. Сцена — в `tests/scene/scene_fakes.py`. Полный pytest зелёный на дереве, равном результату слияния |
| Ревью M2: `scene.build` через staging, `verify`, `swap_in` с откатом | подтверждён | `scene/build.py:250-278`: `stage_from` (жёсткие ссылки) → `build_scene(stage)` → `with_scene` → `verify(stage, current=False)` → `guard(force=True)` → `swap_in`. При любом исключении staging удаляется. Восстановление после прерванной замены — `:260-261`. Жёсткие ссылки безопасны: все записи идут через `write_if_changed` (временный файл + `replace`, `manifest.py:65-73`), живой файл на месте не меняется. Откат `swap_in` и `PackBusy` (это подкласс `BuildError`, код 1) покрыты тестами P2 (`test_manifest.py:277-311`). Тесты сцены: `test_a_missing_name_or_a_failing_verify_exits_1_and_keeps_the_live_pack`, `test_no_pack_exits_1` |
| «Готово»: ручная проверка на настоящем пакете с PNG | не подтверждён | Клиент не читался: открыт Battle.net. PNG первого захода — от прежнего кода |

Пробелы тестов (`hearthpulse-test-gaps`, только чтение, ничего не мутировалось).

Вердикт **Strong**. Защищены:

- оба пути FSM: байты и типизированные списки, а также «None»;
- длина клипа в обе стороны;
- сдвиг частей доски — и `parent`, и `t`;
- `include_inactive` при выключенном рендерере;
- код 2 и неизменный пакет во всех трёх точках;
- проваленный `verify`, нет пакета, нет имени;
- порядок и сохранность разделов манифеста;
- повторная сборка на обоих уровнях.

Два точечных пробела — Q7 и Q8 ниже.

### Вернуть разработчику (не блокирует, можно одним коммитом до слияния)

**Q7 — `tests/scene/test_scene_build.py:146-160`: тест стража не различает проверки до и после мьютекса.**

Тест сверяет только код 2 и неизменный пакет. Эти три случая проходят и с одной проверкой перед заменой
(`scene/build.py:272`):

- `ClosedGuard` пропускает нефорсированный `guard()`, если с прошлой проверки прошло меньше 5 с (`client.py:138-142`);
- если убрать `:297`, в случае «after the lock» CLI вызовет `build_scene` при запущенной игре, то есть прочтёт клиент.
  Тест останется зелёным: код 2 даст `:272`, staging удалится;
- если убрать `:294`, в случае «before the lock» CLI откроет клиент и встанет в очередь мьютекса, прежде чем выйти с
  кодом 2.

Это Candidate survivor (unverified), риск 3: правило «клиент читается только при закрытых игре и Battle.net» (условие
legal). Код сейчас верный. Аналогичные тесты P2 проверяют именно это: `opened == []` и `called == []`
(`test_build_guard.py:33, 94`).

Самый маленький тест: `Machine` записывает вызовы `open_client`, входы в замок и вызовы `build_scene`. Для «before the
lock» — `opened == []` и замок не взят. Для «after the lock» — `build_scene` не вызывался.

**Q8 — `pipeline/hp_assets/scene/fsm.py:100-101`: `bool(value)` для `FsmBool` из типизированного списка тестом не
закреплён.**

В Python `1 == True`, поэтому `test_fsm_values_kept_in_the_typed_lists_decode` (`:136`) остаётся зелёным и без
`bool()`. При этом `fsm.json` получит `"visible": 1` вместо `true`, а в клиенте эти значения хранятся как 0/1. Плеер
P4a со сравнением `=== true` сломается. Это Candidate survivor (unverified), риск 3.

Тест: `assert visibility["params"]["visible"] is True and visibility["params"]["toggle"] is False` (или сравнить
`json.dumps(params)`).

**Q9 (мелочь) — `pipeline/hp_assets/build.py:337-342`: `main` полной сборки не ловит `MissingObject` из
`collect_scene`.**

Если имя из `scene.toml` пропадёт после патча, полная сборка закончится трассировкой (код 1 — по умолчанию Python), а
не сообщением, как у CLI сцены. Живой пакет цел, staging удаляется. Так же в CLI сцены уходят непредусмотренные
`ValueError`/`LookupError` (`unity.py:57`, `:176`).

`docs/assets.md:320-321` («exit 1 and its name») формально верно. Исправить одним из двух способов:

- ловить `MissingObject` в `build.main`;
- наследовать `MissingObject` от `BuildError`.

### Осталось на клиенте (после закрытия Hearthstone и Battle.net; при открытом Battle.net конвейер честно выйдет с кодом 2)

Порядок — как в `…\a67b3a1c-…\scratchpad\after_close.sh` из handover. Сначала полная сборка: живой пакет
`hs-assets\37.2.0.258741` собран старым P2 (`created` 2026-12-05T22:12:29Z), раздела `scene` в нём нет. После слияния
`verify` такого пакета даст «scene section is missing», а CLI сцены его не примет, пока пакет не пересобран.

1. Полная сборка с `--wiki-dir` должна выйти с кодом 0, затем `python -m hp_assets.verify …\37.2.0.258741` — 0 проблем.
   Особо проверить:
   - 0 параметров FSM с `error`, включая FSM 7 новых спеллов — их в дампах R3D нет, они не проверены нигде;
   - нет клипов `unsupported`. В первом заходе среди 55 клипов не было ни сжатых, ни Mecanim.
2. Значения Q1 в `fsm.json`:
   - `spell:poisonous|…` `BirthState` `SetVisibility.visible` = `true`, `toggle` = `false`, `Wait.time` 0.2;
   - перерождение: `Wait` 0.4 / 0.5 / 3.0;
   - ядовитость: `iTweenShakePosition.vector` (0.03, 0, 0.03), `time` 0.3.

   Это ожидаемые числа из дампа R3D.
3. Q2 в `clips.json`: `AllyAttack_Freindly_BIRTH_AnimEvents` и `AllyAttack_DEATH_AnimEvents` 0.533333, `Actor_Summon_In`
   1.166667, `AllyInPlay_SummonMinionGlowFadeIn/Out` 0.683 / 0.35, `GameStart_HeroSocketIn_player` 1.533. В `named` —
   все 16 имён.
4. Q3: в `boards.combat.nodes` есть `Bacon_Wrapper/Bacon/Bacon_Leaderboard_Frame` (`visible` true, `enabled` false) и его
   `_shadow`, но нет `_Teammate` и `_glow`. Смоук `combat` показывает рамку слева.
5. Дважды `python -m hp_assets.scene.build`: второй запуск не меняет ни sha256, ни времена файлов `scene/` и манифеста
   (AC5 для раздела, теперь через staging на жёстких ссылках).
6. Сырые typetree трёх пустых клипов (`empty_clips.py`, m3).
7. Смоук `shot.mjs` tavern/combat на настоящем пакете в `$task\shots-P2b\`. Запускать под мьютексом и при закрытом
   Hearthstone; сравнить с PNG первого захода и с `research-3d\{tavern,combat}.png`.
8. Вне P2b, как и раньше:
   - AC25 по видео — какой золотой префаб и тень рамки в бою;
   - проигрывание клипов и FSM — интерпретатор P4a;
   - лицензии внутри `TypeTreeGeneratorAPI.dll` (m9) — к legal до раздачи.

Не проверено в этой проверке:

- настоящий клиент и `hs-assets` — не открывались, полный `verify` живого пакета не запускался;
- Q7 и Q8 выведены чтением, без мутаций;
- `test_scene_unity.py` и `test_scene_layout.py` (ревью m5, m7, m10) прочитаны только по счёту: они зелёные.

Временные скрипты QA:
`C:\Users\zulut\AppData\Local\Temp\claude\24e06f68ed2d0267\fef6eca8-66b1-4cd9-b5db-28c978e23d45\scratchpad\qa2\`.
Там `fsm_r3d.py`, `smoke_locked.py`, `smoke_manual.py`, `guard_count.py`, `clitest\test_qa_scene_cli.py`. Worktree,
клиент и `hs-assets` не менялись.

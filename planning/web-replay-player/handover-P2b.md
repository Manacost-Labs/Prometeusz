# Handover P2b — 3D-сцена Полей сражений в пакете ассетов (раздел `scene`)

Роль hearthpulse-core-dev, репозиторий hearthpulse-replay. Ветка `claude/web-replay-player-p2b`, worktree
`C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-286379b9-97d6045e4454c7d8`. Второй заход (QA `qa-P2b.md`,
ревью `HPReplay-claude-web-replay-player-p2b.md`) перенёс ветку на `main` = `e97c20e` (P3 + принятый P2 `c9eb6a5`);
**третий** — мелочи повторных проверок (Q7–Q9, m11–m13, хвост m10) одним коммитом `4b67e32`. Не запушено, не слито.

## 1. Коммиты (поверх `main` e97c20e)

| SHA | Что |
|---|---|
| `4de311d` | feat(pipeline): Battlegrounds 3D scene in the asset pack (P2b) |
| `c71b2e7` | fix(pipeline): scene verify accepts built-in client resources and empty clips |
| `ef45284` | docs(assets): empty client clips and built-in meshes in the scene section |
| `5231a92` | fix(pipeline): scene on the reworked P2, QA and review findings (P2b) |
| `4dc1506` | fix(pipeline): scene command swaps the pack the way the merged P2 build does |
| `2843dad` | refactor(pipeline): scene comments match the second round (texture errors fail verify) |
| `4b67e32` | fix(pipeline): P2b second-check items (QA Q7-Q9, review m11-m13) |
| `2eb191d` | fix(pipeline): curves without keys are client data, counted by verify |
| `55ed249` | fix(pipeline): smoke viewer follows art.alias of the merged P2 |

## 2. Что сделано и где

`pipeline/hp_assets/scene/` (владею):

| Файл | Что |
|---|---|
| `unity.py` | чтение клиента: окружение UnityPy с резолвером CAB → бандл (заголовки UnityFS, `.cache/cabs-<build>.json`), генератор typetree MonoBehaviour из `Hearthstone_Data\Managed` (не загрузившиеся сборки — в лог; без `Assembly-CSharp`/`PlayMaker` — `TypesUnavailable`, код 1), чтение меша через `model.read_mesh` P2 |
| `export.py` | обход префаба в пространстве Unity: `transforms`, узлы-рендереры, `visible`/`enabled` (включённое кодом — `include_inactive`, в т.ч. выключенный рендерер), `PremiumMaterialSwitcher`, поведения с полями, Animation/Animator/частицы/свет/камеры/коллайдеры; общий пул мешей (`.bin`), материалов, текстур (WebP без потерь) и клипов (id по объекту) |
| `layout.py` | камера, свет, зоны `ZoneMgr` с ПК-значениями `TransformOverride`, кости, поля `AttackSpellController_*`, правила кода клиента с `code.build` и `code.recheck` для другой сборки |
| `clips.py` | легаси-клипы с касательными и весами; `length` = максимум из последнего ключа и последнего события; сжатые и Mecanim-кривые → `unsupported` |
| `fsm.py` | PlayMaker: состояния, переходы, параметры из `byteData` и из типизированных списков (`fsmBoolParams`, `fsmFloatParams`…), «None» PlayMaker → `{none: true}`, клипы → `{clip: id}`, `easeTypes` |
| `build.py` | `build_scene` (страж между префабами) и CLI `python -m hp_assets.scene.build`: страж до и после мьютекса, staging-копия пакета, `verify` всего пакета, `swap_in` P2 с откатом; коды 2/1 |
| `verify.py` | `check_scene(check, section, build)`: регистрирует файлы для `check_unlisted`, только клиентские источники, ошибки текстур/`missingTex`/FSM/`unsupported` — проблемы, ссылки актёров и спеллов на FSM, `animations.default`, `attach` |
| `scene.toml` | что экспортировать (дополнено: рамка лидеров в бою, 8 спеллов гибели/призыва/атаки, 16 именованных клипов) |

`pipeline/tests/scene/`: `scene_fakes.py` (синтетический клиент целиком: доска из двух частей, раскладка, камера, свет,
актёр, спелл с `SpellState`), тесты `test_scene_{clips,fsm,export,layout,verify,build,unity,smoke}.py` — 57 тестов
(2 смоука пропускаются без Node); `smoke/{view.html,view.js,shot.mjs,synthetic_pack.py}`.
`docs/assets.md` — раздел `scene` переписан под второй заход (+ подраздел `verify`, пункт 4 в «Building and rebuilding»).

## 3. Правки файлов P2 (после слияния P2 — общих)

| Файл | Правка |
|---|---|
| `pipeline/pyproject.toml`, `pipeline/uv.lock` | `typetreegeneratorapi==0.0.10`, `lz4>=4.4` (m9: импортируется напрямую) |
| `pipeline/hp_assets/build.py` | импорт `build_scene`; `collect_scene(client, root, cache, jobs, guard)`; в `build_stage` — `scene = collect_scene(...)` после моделей, `"scene": scene` после `"models"` |
| `pipeline/hp_assets/verify.py` | импорт `check_scene`; `scene = check_scene(check, manifest.get("scene"), build)` перед `check_unlisted`; сводка `**scene` |
| `pipeline/tests/test_manifest.py` | `from scene.scene_fakes import scene_pack`; в фикстуре `pack` — `monkeypatch` `collect_scene` синтетической сценой |
| `pipeline/THIRD-PARTY-NOTICES.md` | строки TypeTreeGeneratorAPI, lz4, three/playwright-core; подраздел «Inside TypeTreeGeneratorAPI 0.0.10»; пункт о скриптах R3D |
| `docs/assets.md` | раздел `## scene (the 3D scene)`; пункт 4 в «Building and rebuilding after a patch» |

## 4. Закрыто во втором заходе

| Находка | Что сделано | Тест |
|---|---|---|
| Ревью M1 (перенос на P2) | ребейз на `main`; `check_scene` пишет в `check.listed` (`check_unlisted` видит `scene/`); полная сборка пишет сцену в staging; один модуль `fakes` (сцена — `scene_fakes`); меш — `model.read_mesh`; `Card_Play_Ally_Premium` находится по индексу (семейство `cardasset_*` в переписи P2) и по подсказке `bundle` | `test_a_consistent_scene_passes_and_lists_every_file`; `test_manifest.py` (полная сборка + `verify` с `check_unlisted`) |
| Ревью M2 (CLI сцены) | `ClosedGuard` до/после мьютекса и между префабами, staging + `verify` всего пакета + `swap_in(stage, live, old)` P2 с восстановлением; коды 2 и 1 без трассировки | `test_a_running_game_stops_with_code_2_and_keeps_the_live_pack` (до замка, после, во время сборки), `test_a_missing_name_or_a_failing_verify_exits_1_and_keeps_the_live_pack`, `test_no_pack_exits_1`, `test_the_scene_goes_into_the_manifest_after_models_and_the_rest_stays` |
| QA Q1 (78 параметров FSM) | значения `Fsm*` с `paramByteDataSize` 0 — из `fsmBoolParams`/`fsmFloatParams`/`fsmVector3Params`/`fsmColorParams`/… по `paramDataPos`; параметр с `error` — проблема `verify` | `test_fsm_values_kept_in_the_typed_lists_decode`, `test_an_fsm_parameter_that_did_not_decode_fails` |
| QA Q2 (длина клипа) | `length` = max(последний ключ, последнее событие) | `test_an_events_only_clip_lasts_until_its_last_event` |
| QA Q3 (рамка лидеров в бою) | `Bacon_Leaderboard_Frame` (+ тень) из `BaconBoard` в `boards.combat`: объект активен, рендерер выключен — включает код при `m_HasOwnLeaderboardFrame = 0`; `include_inactive` теперь включает и рендерер | `test_switched_on_nodes_show_even_with_the_renderer_off_and_only_keeps_their_subtree`, `test_a_board_of_two_parts_keeps_each_parts_hierarchy` |
| QA Q4 + ревью m8 | спеллы `death`, `death.splat`, `summon`, `summon.premium`, `spawn`, `attack.opponent`, `windfury.burst`; клипы `AllyInPlay_SummonMinionGlowFadeIn/Out`, `GameStart_HeroSocketIn_player`, `HeroAttack_*_Opponent`, `HeroAttack_Idle_Friendly`, `Actor_Summon_In`, `…BIRTH/DEATH_AnimEvents` — в `clips.named` | `test_the_scene_passes_verify_and_clips_are_told_apart` (именованный клип), реальная сборка — раздел 5 |
| QA Q5 + ревью m5 | тесты сборки целиком на синтетике: `merged` со сдвигом, `only`/`include_inactive`, повторная сборка без перезаписи, страж, отсутствующее имя; `Pool.unique`; `bundle_cabs` (LZ4, флаг 0x80, без сжатия); `mesh_arrays` | `test_scene_build.py`, `test_scene_unity.py`, `test_scene_export.py` |
| QA Q6 | `{var: ""}` → `{none: true}`; фраза про `emptyTex` у портрета исправлена (там заглушка `GenFX_white32x32`); смоук на синтетике есть (m6) | `test_a_variable_flag_without_a_name_is_none_not_a_value` |
| m1 | источники сцены — только `CLIENT_SOURCE` P2 и встроенные ресурсы движка | `test_only_client_objects_are_scene_sources` (hsjson/derived/wiki/mesh) |
| m2 | клипы — по id объекта `<имя>.<path id>`; `animations`, `SpellState`, FSM ссылаются по id; `clips.named` | `test_clips_of_the_same_name_stay_apart`, `test_clips_a_behaviour_refers_to_are_collected_by_id` |
| m3 | `unsupported` (сжатые/Mecanim) — проблема; пустые клипы — списком имён в сводке; поля описаны | `test_curves_this_export_cannot_read_mark_the_clip_unsupported`, `test_empty_client_clips_are_listed_unsupported_and_keyless_curves_fail` |
| m4 | FSM актёров, `default`, `attach`, текстуры с `error`, `missingTex` — проблемы; `nodesWithFewerMaterials` в сводке | `test_dangling_ids_are_reported`, `test_textures_that_did_not_decode_and_missing_slots_fail`, `test_a_frame_attaches_to_a_known_actor_node` |
| m6 | смоук на синтетическом пакете (`synthetic_pack.py`, pytest при `HP_SMOKE_NODE_MODULES`); `shot.mjs`: код 1 при ошибке страницы/запроса/консоли/WebGL/матрицы, путь PNG обязателен, Chromium ищется | `test_a_synthetic_scene_renders_without_errors` (прогнан локально: 2 passed); битый пакет → код 1 за секунды |
| m7 | `code.build`; другая сборка клиента → `code.recheck`, предупреждение в логе, `layoutCodeRecheck True` | `test_the_scene_passes_verify_and_clips_are_told_apart`, `test_layout_needs_the_camera_and_the_play_zones_and_flags_code_of_another_build` |
| m9 | NOTICE: что вшито в `TypeTreeGeneratorAPI.dll` (по строкам DLL) с лицензиями; `AssetRipper.SerializationLogic` и три библиотеки SamboyCoding — «не подтверждено», на проверку legal; lz4 и playwright-core объявлены | — |
| m10 | не загрузившиеся сборки — в лог; без `Assembly-CSharp.dll`/`PlayMaker.dll` — код 1 | `test_scene_unity.py` (2 теста) |

### Третий заход (`4b67e32`)

| Находка | Что сделано | Тест |
|---|---|---|
| QA Q7 | тест стража CLI записывает вызовы `open_client`, вход в мьютекс и `build_scene`: игра до мьютекса — ничего не открыто; запущена во время ожидания — ничего не прочитано; во время сборки — код 2 перед заменой | `test_a_running_game_stops_with_code_2_and_keeps_the_live_pack` (3 случая); мутации «без проверки до мьютекса» и «без проверки после» — по одному падению |
| QA Q8 | `FsmBool` из типизированного списка — `true`/`false`, закреплено `is True`/`is False` | `test_fsm_values_kept_in_the_typed_lists_decode` |
| QA Q9 | полная сборка ловит `MissingObject`: сообщение и код 1 без трассировки; промах по объекту бандла — `MissingObject`, неизвестное сжатие UnityFS — `ClientError` | `test_the_full_build_reports_a_missing_scene_name_without_a_traceback` |
| m11 | смоук-сервер слушает только `127.0.0.1` и отдаёт файлы только внутри своих корней (проверка через `relative`, не `startsWith`) | синтетический смоук: 3 passed |
| m12 | `MeshData.uv_channels` (номер канала Unity у каждого набора `uvs`); меш только с UV1 пишется как `uv1`; glTF P2 не меняется (`TEXCOORD_0`, как требует glTF) | `test_a_mesh_with_only_uv1_writes_uv1_not_uv0`, `test_model.py::test_a_mesh_with_only_uv1_keeps_its_channel_number` |
| m13 | индекс CAB строится под стражем (каждые 200 бандлов), кэш пишется только после последней проверки; ссылка, по которой не пройти, попадает в `scene.json` `unresolved`, и `verify` падает с советом удалить `cabs-<build>.json` | `test_a_game_started_while_indexing_leaves_no_cab_cache`, `test_references_that_were_not_followed_fail` |
| хвост m10 | нет `Assembly-CSharp.dll`/`PlayMaker.dll` в `Managed` — понятная ошибка, код 1 | `test_without_the_game_assembly_file_the_scene_stops_with_a_clear_error` |
| нит «два пути импорта фейков» | `pythonpath = ["tests", "tests/scene"]` в `[tool.pytest.ini_options]`; `test_manifest.py` — `from scene_fakes import`; набор проходит и в `--import-mode=importlib` | 196 passed в обоих режимах |

Правки файлов P2 в третьем заходе: `model.py` (поле `MeshData.uv_channels`, его заполняет `read_mesh`), `build.py`
(`MissingObject` в `except` у `main`), `tests/test_model.py` (+1 тест), `tests/test_manifest.py` (импорт),
`pyproject.toml` (`pythonpath`).

## 5. Проверки

- `uv run --project pipeline pytest` на `4b67e32`: **196 passed, 0 failed, 2 skipped** (то же с `--import-mode=importlib`;
  пропущены 2 смоука без `HP_SMOKE_NODE_MODULES`). С `HP_SMOKE_NODE_MODULES=…\research-3d\render\node_modules`: смоук на
  синтетике tavern/combat — 3 passed. Windows 11, Python 3.13.
- `uv run --project pipeline ruff check`: All checks passed. `python -I pipeline/check_no_assets.py`: OK (после `git add`).
- **Настоящий клиент, 06.12 10:36–10:52** (Hearthstone и Battle.net закрыты, под мьютексом; сценарий
  `C:\Users\zulut\AppData\Local\Temp\claude\a02317f62962dffe\a67b3a1c-72b6-4ea0-b3b0-f1ea3d98fd39\scratchpad\after_close.sh`
  с `check_real.py`, `empty_clips.py`, `smoke_locked.py` рядом). Ветка на `55ed249`.
  - Первый прогон (на `4b67e32`): полная сборка вышла с кодом 1, живой пакет не тронут — `verify` staging нашёл две
    кривые без ключей (`ENDTURN_NO_MORE_PLAYS`: поворот; `FX_WindFuryCurlsBurst` нового `windfury.burst`:
    `_MainTex.scale.x`). Это данные клиента; правило «кривая без ключей — ошибка» было моим → `2eb191d`: экспорт как
    есть, `verify` считает их (`curvesWithoutKeys`).
  - Полная сборка `hp_assets.build --wiki-dir …`: код 0, 109 с. `verify`: **OK** — images 16, models 16, artFiles 3160,
    artCards 4944, cards 6213, fonts 1, **sceneNodes 242, sceneMeshes 105, sceneMaterials 93, sceneTextures 90,
    clips 82, emptyClips 3, curvesWithoutKeys 2, fsms 16**, nodesWithFewerMaterials 0, layoutCodeRecheck False;
    пакет 609,5 МБ, `scene/` 11 МБ; `unresolved` пуст.
  - `hp_assets.scene.build` дважды: код 0 (18 и 19 с); второй не изменил ни времена, ни sha256 у 200 файлов (`scene/`
    и `manifest.json`); `verify` после — OK. sha256 (16 знаков): manifest `fc2c3c1044f6c026`, scene `00be07d30b7f9215`,
    layout `9c5b1378aaaf71e0`, clips `be7e7b974cda2d1a`, fsm `ee5deeef46e43dc8`.
  - Ожидаемые значения QA: параметров FSM с `error` — **0** из всех 16 FSM; новые спеллы: windfury.burst 5 узлов/45
    параметров, death 0/94, death.splat 1/1, summon 0/38, summon.premium 0/37, spawn 1/27, attack.opponent без FSM.
    Яд: `BirthState` `SetVisibility` visible `true`, toggle `false`; `Wait.time` 0.2 — в `ActionState`. Перерождение
    `Wait` 0.4/0.5/3.0. Ядовитость `iTweenShakePosition` vector (0.03, 0, 0.03), time 0.3. Клипы: BIRTH/DEATH_AnimEvents
    0.533333, `Actor_Summon_In` 1.166667, SummonMinionGlowFadeIn/Out 0.683333/0.35, `GameStart_HeroSocketIn_player`
    1.533333; в `named` 16 имён; `unsupported` нет. Бой: `Bacon_Leaderboard_Frame` visible `true`, enabled `false`, тень
    visible; `_Teammate` и `_glow` не экспортированы.
  - Сырые typetree `AllyInPlay_Frozen`, `Hero_FadeIn`, `Hero_FadeOut`: legacy, не сжатые, 0 кривых всех видов, 0
    событий, 0 привязок, muscle-данных нет — пусты и в клиенте.
  - Смоук `shot.mjs` на пакете: первый — код 1 (два 404: просмотрщик не учитывал `art.alias` P2 — `TB_BaconUps_079` →
    `BGS_004`) → `55ed249`; затем tavern и combat — код 0, 0 ошибок, 0 ошибок WebGL; таверна 62 узла/38 мешей/40
    текстур, бой 49/31/35. PNG: `$task\shots-P2b\tavern.png`, `combat.png`; в бою слева рамка лидеров `BaconBoard`.

## 6. Контракт для P4a (что поменялось во втором заходе)

Полностью — `docs/assets.md`, раздел `scene`. К первому заходу:

- `clips.json` = `{"named": {имя: id}, "clips": {id: {name, source, length, …}}}`; `animations[].clips`/`default`,
  поля `SpellState` и параметры FSM ссылаются на клипы как `{clip: id}` / id.
- Параметр FSM `{none: true}` — «не задан» (например `iTweenScaleTo.speed`), не значение.
- `boards.combat` — две части, у каждой свой корень (`parent` −1); рамка лидеров `BaconBoard` видима.
- Новые спеллы: `windfury.burst`, `death`, `death.splat`, `summon`, `summon.premium`, `spawn`, `attack.opponent`.
- `layout.code.build` (и `recheck` для другой сборки клиента).

## 7. Отклонения и открытое

- **Золотое существо**: клиент берёт `Card_Play_Ally_Premium` (орнаментная рамка), R3D — переключатель на обычном
  префабе. Экспортированы оба; какой в ПС — решит видео AC25.
- **Тень рамки лидеров в бою** включена вместе с рамкой (у рамки таверны тень видима); проверит AC25.
- **Видимость, которую ставит код**, оставлена данным префаба (атака героя видна в шаблоне, щит уровня/дракон/цена
  выключены); баннеры фракций Наёмников скрыты.
- **`nodesWithFewerMaterials`** — счётчик, не проблема: Unity не рисует подсетки без материала, это законные данные.
- **Лицензии внутри `TypeTreeGeneratorAPI.dll`**: `AssetRipper.SerializationLogic`, Disarm, WasmDisassembler,
  StableNameDotNet — не подтверждены (AssetRipper-приложение — GPL-3.0). Конвейер локальный, колесо не в git; до
  любой раздачи — legal.
- **Не экспортировано**: частицы, Mecanim, Timeline, шейдеры (воссоздаются по имени), меш-текст UberText, тени-проекторы,
  звук; перечислены в `particles`/`animators`.

## 8. Не проверено

- AC25: видео нет; сверено с числами и рендером R3D.
- Анимация не проиграна (интерпретатор клипов и FSM — P4a).
- Скины досок, кроме скина по умолчанию.

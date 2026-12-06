# Handover P2d — актёры сцены и позы Animator (волна 1б, конвейер)

Роль hearthpulse-core-dev, репозиторий hearthpulse-replay. Ветка `claude/web-replay-player-p2d` (переименована из
`t3/web-replay-scene-pipeline-p2d`), worktree `C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-fa83ba16-b3c4610ea43b6fe9`,
от `main` `a75b9a3`. **Не запушено, не слито.**

## 1. Коммиты

| SHA | Что |
|---|---|
| `1abeba8` | feat(pipeline): scene actors and Animator states for the fidelity wave (P2d) |
| `50f5be7` | fix(pipeline): the hero choice banner leaves out the Constructed anomaly branch |

## 2. Что сделано и где

Все правки — в моей зоне: `pipeline/hp_assets/scene/**`, `pipeline/tests/scene/**`, раздел `scene` в `docs/assets.md`.
Общие `pipeline/hp_assets/{build,verify,manifest}.py` **не тронуты**.

| Файл | Что |
|---|---|
| `scene/mecanim.py` (новый) | K1: раскодирование Mecanim. Блоки клипа streamed (кубические сегменты → ключи Эрмита, точно; ступенька → `"Infinity"`), dense (линейно), constant; привязки `genericBindings` → путь по CRC-32 относительно аниматора, `m_IsActive`/`m_Enabled`, свойства материала по младшим 28 битам CRC-32 (старший полубайт: 8 float, 4–7 цвет r/g/b/a, 0–3 вектор x/y/z/w — 37.2: `_Intensity`, `_TintColor`, `_MainTex_ST`); кривые частиц — в `particleCurves`. Контроллер: параметры, слои, состояния (клип, скорость, цикл), переходы с условиями, состояние по умолчанию. Поза конца клипа состояния; Эйлер → кватернион в порядке Unity (Z, X, Y) |
| `scene/export.py` | Animator → `instance.controllers` (раскодирует сборка); `Pool.mecanim_clip` (клип, общий для нескольких аниматоров, раскодируется по хешам всех их иерархий), `Pool.entry`; ссылка поля на компонент префаба (MeshRenderer, Actor) → `{node}` узла; новые классы с полями (`PlayerLeaderboardMainCardActor`, `HeroChoiceActor`, `PlayerLeaderboardSoloTeam`, `PlayerLeaderboardCard`, `SpriteSheetImage`, `ManaCrystal`, `Notification`, `BaconTwoScoop`, `Banner`, `GemObject`) |
| `scene/build.py` | раскодирование аниматоров после обхода префаба (не для префабов раскладки), позы состояний в конце сборки (`pose_states`), `retexture` (текстура по имени из индекса, заменяемая должна быть у материалов актёра), FSM досок в `fsm.json` (`board:<name>`) |
| `scene/verify.py` | проверки аниматоров (контроллер раскодирован, клип состояния есть, переход ведёт в состояние, `default` — состояние, узлы позы есть в экземпляре), Mecanim-клипов (`error`, `unbound` — проблема), `retexture`; в сводке `animators`, `animatorStates`, `statePoses`, `mecanimClips` |
| `scene/scene.toml` | 14 актёров и 4 спелла (раздел 3), кость `MyManaRack` |
| `tests/scene/test_scene_mecanim.py` (новый) | 14 тестов декодера и контроллера |
| `tests/scene/{scene_fakes,test_scene_build,test_scene_export,test_scene_verify,test_scene_smoke}.py` | синтетический угол с аниматором, streamed-клипом и FSM; перетекстуровка; 8 новых сценариев verify; смоук `herochoice`/`place` |
| `tests/scene/smoke/{view.js,shot.mjs}` | позы аниматоров (`{p, r, s, active}`), перетекстуровка, рука, заклинание Боба, флажки уровня, щит уровня, монеты, плитки лидеров, режимы `herochoice` и `place` |
| `docs/assets.md` | раздел `scene`: актёры P2d («Actors in practice»), подраздел «Animators (Mecanim)», Mecanim-клипы в «clips.json», verify, смоук |

## 3. Что выгружено (37.2.0.258741)

**K2 — актёры** (`scene.json` → `actors` / `spells`):

| Ключ | Префаб | Примечание |
|---|---|---|
| `hand.minion` | `Card_Hand_Ally` | `retexture` `Card_Inhand_Minion_Warlock` → `Card_Inhand_Generic` (`CardColorSwitcher.minionCardTextures[0]`, нейтральная); камень маны скрыт — его место занимает `spells.hand.tier` |
| `hand.minion.premium` | `Card_Hand_Ally_Premium` | золотая рамка свою текстуру несёт |
| `hand.spell` | `Card_Hand_Ability` | `retexture` → `Card_Inhand_Ability_Bacon` (`battlegroundsSpellCardTextures`); цена — `spells.hand.coin` |
| `hand.hero` | `Card_Hand_Hero` | `retexture` `Card_Inhand_Hero_Druid` → `Card_Inhand_Hero_Neutral` |
| `bob.spell` | `Card_Play_Bacon_Spell` | жетон заклинания в ряду Боба (круглый портрет, монета цены, `TierShield`); лёд — `spells.bob.spell.frozen` (`Card_Play_Bacon_Ability_Frozen`) |
| `leaderboard.tile` | `PlayerLeaderboardTeamSolo` | плитка столбца лидеров: рамка `History_Tile_Full`, полоса здоровья `XPBar`, броня, места `Bacon_Rank1..4` (1 — корона), череп, мечи, цвета рамки в `PlayerLeaderboardSoloTeam` |
| `leaderboard.hero` | `Bacon_Leaderboard_Hero` | карта героя, которую плитка выдвигает при наведении |
| `leaderboard.icon` | `Bacon_Leaderboard_Icon` | квад на атласе `BaconLeaderboardIcons` (4×4, ячейка 256 px; нижний ряд — золото/серебро/бронза места и корона) |
| `tier.badge` | `BaconTechLevelRibbon` | щит со звёздами `Stars/Lv1..7` + баннер «Tavern Tier» (выкл.) |
| `gold.coin` | `Resource_Coin` | одна монета (`ManaCrystalMgr.m_ManaCrystalAssetTable[1]`); ряд — `bones.ManaCrystalMgr` в `bones.MyManaRack` |
| `hero.choice` + `.frame` | `Card_Choice_Hero` + `Bacon_HeroFrame_Default` | аниматор `Hero_Spawn_Lineup`: позы `Hero_Spawn_Lineup_01..07` — 7 мест ряда героев |
| `hero.choice.banner` | `Mulligan_Banner_Choose` | `BannerBacon` включён, `BannerMulligan` скрыт (видео 0:02 — фиолетовый баннер ПС) |
| `place.screen` | `BaconTwoScoop` | `Placement_1st`/`_Win`/`_Lost` × `Singles`/`Duos`, у каждого аниматор (intro → idle); герой в `HeroBone` |
| спеллы `hand.coin`, `hand.tier`, `hero.damage` | `Card_Hand_Ability_CoinManaGem_BaconSpell`, `Card_Hand_Ally_TechLevelManaGem`, `Card_Play_BG_Hero_DamageSplat` | монета цены, флажок уровня карты в руке, сплат урона героя ПС |

Флажки уровня над предметами Боба (S7) уже были в `actors.minion` (`TierShield/Root/Stars/Lv1..7`, 30 узлов, скрыты;
`Actor.m_tierShieldObject`/`m_tierStarsObject`) — теперь и у `bob.spell`.

**K1 — позы Animator**: раскодированы **все** аниматоры выгруженных экземпляров — 26 аниматоров, 181 состояние, у 142 есть поза, 95 Mecanim-клипов; непривязанных кривых 0 (кривые частиц — отдельным списком). Главное:

- `boards.combat`, `Corners/{BL,BR,TL,TR}_Corner`: состояния `Bacon_*_Shop_Entry` (по умолчанию, без клипа),
  `Bacon_*_FlipToCombat`, `Bacon_*_FlipToShop`; триггеры `COMBAT`, `SHOP`. Поза конца `FlipToCombat`: угол повёрнут на
  ±180° по X (`r` (∓1, 0, 0, 0)), `*_CombatPhase` active, `*_ShopPhase` inactive — ветки боя встают над столом
  (смоук `combat.png`). Клип 1 с: подъём до y 2,57, поворот 0,23–0,77 с, переключение веток ≈ 0,43–0,58 с, посадка.
- `boards.tavern`, `Bacon_Leaderboard_Frame_glow`: одно циклическое состояние, клип 1,917 с: `m_Enabled` рендерера,
  `material._Intensity`, `material._FxIntensity`.
- Также: выбор героя (52 состояния), экран итога (6 аниматоров мест + 2 текстов рейтинга), свечение плитки лидеров,
  монета цены/флажок уровня, перерождение, щит Торета.

## 4. Формат для сцены (P4d)

Полностью — `docs/assets.md`, раздел `scene` («Actors in practice», «Animators (Mecanim)», «clips.json and fsm.json»).

- `instance.animators[]` = `{path, controller, enabled, parameters[{name, type, default}], layers[{name, weight,
  blending, default, anyState[Transition], states[{name, clip, speed, loop, writeDefaults, transitions[Transition],
  pose?}]}]}`; Transition = `{to, conditions[{param, mode, threshold}], duration, fixedDuration, offset, exitTime,
  interruption}`.
- `pose` (только у нециклических состояний): `{<путь узла экземпляра>: {p, r, s, euler, active, enabled, material}}` —
  наложить поверх `transforms[].p/r/s` и флагов `active`; что клип не трогает — из префаба.
- **Углы стола в бою**: для каждого аниматора `Corners/*_Corner` взять `pose` состояния, чьё имя кончается на
  `_FlipToCombat`, — это заменяет временный поворот P4c (S1). Переход в бой/таверну — проиграть кривые клипа этого
  состояния (`clips.json`, тот же Эрмит, что у легаси-клипов). `TL_CombatPhase/Root` масштаб y 0,1 аниматор не трогает
  (см. раздел 7).
- Mecanim-клип в `clips.json`: `legacy` false, `mecanim` true, `loop`; кривые `{path (относительно аниматора), prop,
  classId?, attr?, keys}`; `attr` — `m_IsActive`, `m_Enabled`, `material.<имя>[.<r|g|b|a|x|y|z|w>]`.
- `actors.<key>.retexture` = `[{tex, replaces, from}]`: во всех материалах актёра слот с текстурой `replaces` → `tex`.
- FSM досок: `boards.tavern.fsm` (9), `boards.combat.fsm` (13) — ключи `fsm.json` `board:<name>|<путь>`.
- Поля поведений, ссылавшиеся на компонент префаба, теперь `{node}` (было `{ref: "<bundle>:<имя>"}`), например
  `PlayerLeaderboardCard.m_portraitMesh`. Ссылки на узлы (GameObject) не изменились.

## 5. Проверки

- `uv run --project pipeline pytest` (ветка, `50f5be7`): **230 passed, 0 failed** (со смоуком на синтетике; без `HP_SMOKE_NODE_MODULES` — 226 passed, 4 skipped); до правок было 196 passed, 2 skipped — +34 теста. Смоук на синтетике
  (`HP_SMOKE_NODE_MODULES=…\research-3d\render\node_modules`): tavern, combat, herochoice, place — 4 passed.
- `uv run --project pipeline ruff check`: All checks passed. `python -I pipeline/check_no_assets.py`: OK.
- Объединённое дерево (моя ветка + `claude/web-replay-player-p2c` `7a9e5bb`, `merge --no-commit`, временный worktree,
  без коммитов): 253 passed, 4 skipped, 1 deselected — снят тест P2c `test_the_command_without_a_pack_builds_nothing`:
  он вызывает настоящий `renders.build.main`, тот ждёт реальный мьютекс `Hearthpulse.LocalCheck` (его держал чужой
  `dotnet test`), и тест висит; это тест P2c, не мой.
- **Настоящий клиент** (Hearthstone и Battle.net закрыты; страж до и после мьютекса и между префабами — код P2/P2b;
  чтение под мьютексом). Разведка: `explore.py`, `anim_probe.py` (scratchpad). Черновая сборка сцены в копию пакета
  (`$task\p2d-scratch\pack`, жёсткие ссылки, после работы удалена): 36–51 с; `verify` — 0 проблем сцены.
- **Живой пакет**: 06.12 13:31–13:33, `python -m hp_assets.scene.build --out D:\HeartLens-main\hs-assets` из временного объединённого дерева (моя ветка `50f5be7` + P2c `7a9e5bb`, `merge --no-commit`, worktree удалён): ожидание мьютекса, затем staging → `verify` всего пакета (вместе с `renders` P2c) → `swap_in`; код 0, 88 с. Повторный `hp_assets.verify` живого пакета: **OK** — sceneNodes 735, sceneMeshes 230, sceneMaterials 205, sceneTextures 179, clips 207 (emptyClips `AllyInHand_Burn`, `AllyInPlay_Frozen`, `Hero_FadeIn`, `Hero_FadeOut`), curvesWithoutKeys 3, fsms 62, **animators 26, animatorStates 181, statePoses 142, mecanimClips 95**, nodesWithFewerMaterials 2, layoutCodeRecheck False; пакет 1120,6 МБ, `scene/` 24 МБ (было 11). sha256 (16 знаков): manifest `b0b367d476c77f03`, scene `09c412ad08978ac2`, clips `7f31743e9288563d`. Пакет был до этого пересобран P2c (12:50, раздел `renders`), поэтому `verify` моей ветки отдельно на нём падает на «unlisted renders/…» — это ожидаемо до слияния P2c
- Смоук на настоящем пакете (`shot.mjs`, 1600×900): tavern, combat, herochoice, place — код 0, 0 ошибок страницы/запросов/матриц, 0 ошибок WebGL; таверна 249 узлов/73 меша/61 текстура, бой 103/43/44, выбор героя 44/30/23, итог 35/34/18. PNG — `shots-P2d\{tavern,combat,herochoice,place}.png`.

## 6. Отклонения

- **Плитка лидеров** — это `PlayerLeaderboardTeamSolo` (в нём рамка, полоса здоровья, места, череп, корона, мечи);
  `Bacon_Leaderboard_Hero` из брифа — карта героя, которую плитка выдвигает (и герой выбора в старом варианте);
  выгружены оба (`leaderboard.tile`, `leaderboard.hero`).
- **Баннер выбора героя** — `BannerBacon`, а не `BannerMulligan` (Constructed); варианты Алгалона, Холмса,
  «подозреваемого» и `BannerHearthstoneAnomaly` исключены.
- **K1 шире брифа**: раскодированы все аниматоры экспортируемых префабов, не только углы и свечение — формат один.
- **Ссылки на компоненты → `{node}`** — улучшение данных P2b (поля, указывавшие на MeshRenderer/Actor, раньше были
  `{ref}`); тесты P2b не задеты.
- **Рама руки героя**: префаб `Card_Hand_Hero` несёт друидскую рамку (`Card_Inhand_Hero_Druid`), а не варлока.
- `EndTurnButton`/`TurnTimer` (список K2 в gaps.md) не выгружены: в ПС их нет на экране, в брифе их нет.

## 7. Не проверено / открыто

- **Места, которые ставит код** (данных нет): веер руки (смоук — догадка), шаг столбца лидеров, шаг монет, где висит
  щит уровня у Боба (смоук: на 2 ед. левее центра Боба, по замеру видео B3), какие `Hero_Spawn_Lineup_0N` берёт код
  для 4 героев и куда двигает их потом (в видео герои ниже и шире, чем ряд появления; смоук берёт 01/03/05/07).
- **Атлас иконок**: порядок `spriteIndex` → ячейка — код (в префабе сохранена верхняя левая ячейка); построчно сверху
  слева — не подтверждено.
- **Полубайт 0–7 у свойств материала** (цвет/вектор): имена свойств подтверждены хешем, компонент (r/g/b/a, x/y/z/w) —
  по разумному соответствию, не сверен с игрой. Float (8) подтверждён на `_Intensity` свечения рамки.
- **`TL_CombatPhase/Root` масштаб y 0,1** аниматор угла не анимирует; вероятно, его выставляет FSM угла (FSM досок
  теперь в `fsm.json`, не разбирал).
- **Смоук-просмотрщик** (не плеер): монеты тёмные (формула `DiffuseAlphaMaskScroller` смоука умножает на `_tint`
  монеты ≈ 0,08), портрет заклинания Боба белый (`Unlit_Desaturate_2Texture2uv` смоука); UV в данных в порядке
  (uv0 0,13–0,97). Шейдеры — P4.
- AC25 по видео для новых актёров не мерил (это S3–S6/S10 P4d).
- Если P2c пересоберёт живой пакет своей веткой без моей, раздел `scene` вернётся к P2b; после слияния обеих веток в
  `main` полная сборка даёт оба раздела.

---

## Второй заход (QA `qa-P2d.md` «вернуть», ревью `HPReplay-claude-web-replay-player-p2d.md` «после M1»)

### Коммиты

| SHA | Что |
|---|---|
| `16d7081` | fix(pipeline): board FSMs name their nodes; poses of reversed and shared clips |
| `5692c8e` | fix(pipeline): hero choice from the Battlegrounds hero card, hand cards without rarity |
| `12f4b59` | docs(assets): hero choice, poses, corners of the combat board, the frame glow |
| `52a174a` | test(pipeline): the smoke closes the hero choice armor with its ArmorShield clip |

### Закрыто

| Находка | Что сделано | Тест / проверка |
|---|---|---|
| Ревью M1 | `boards()` снимает FSM с каждой части до `merged()` (ссылки идут по path id своей части) → `{node}` вместо `"<bundle>:<имя>"`. `verify`: параметр FSM, который называет узел своего владельца меткой (бандл владельца + имя его узла), — проблема. Из «37 меток» ревью узлами были 25, остальные 12 — законные внешние ссылки (`FX_NCE_Click`, звуки `CornerFlipTo_*`), правило их не трогает (прогон правила по JSON живого пакета до правки: ровно 25, все у досок) | `test_board_fsms_name_the_nodes_of_their_part` (FSM угла с `ActivateGameObject` на `BL_CombatPhase` → `{"node": "Combat_Corners/BL_Corner/BL_CombatPhase"}`), `test_an_fsm_naming_a_node_of_its_owner_by_label_fails` (метка своего узла — проблема; метка чужого бандла и чужого имени — нет). Живой пакет после пересборки: у FSM досок 25 ссылок `{node}` (`SetScale` у `TL_CombatPhase/Root` → `{"node": "Default_C_Board/Corners/TL_Corner/TL_CombatPhase/Root"}`), 12 законных внешних меток |
| QA Q1 | Клиент (закрыт, под мьютексом): `MulliganManager` префаба героя не называет; `Bacon_Leaderboard_Hero` несёт `mulligan hero banner` (`m_mulliganBanner`), виджет `Button_Framed_Bacon_Reroll` (z −1,76), `MulliganButton`, рамку `Bacon_HeroFrame_Default`. `hero.choice` = `Bacon_Leaderboard_Hero`; `leaderboard.hero` убран (тот же префаб). Выгружены: броня `spells.hero.armor` (`Hero_Armor`, `ArmorSpell`, щит + `ArmorText`), Reroll `hero.choice.reroll` (`Button_Framed_Bacon_Reroll` из `initial_base_global-eeeb9963-prefab-0`) с жетоном `hero.choice.reroll.token` (`BattlegroundsToken`), оба через `attach` как их `WidgetInstance`; Confirm `hero.choice.confirm` (`MulliganManager/ConfirmButton`). `Card_Choice_Hero` из сцены убран. Документация: аниматор карты — ряд соперников (`Hero_Spawn_Lineup_01..07`) и полёт в колонку лидеров (`Hero_FlyIn_Lineup_0N`, x ≈ −14,1, масштаб 0), места четырёх героев и Confirm — код | смоук `herochoice.png` против `pairs\p01` (раздел ниже) |
| QA Q2 | `RarityGemFrame` (с `RarityGem`) скрыт у `hand.minion`, `hand.minion.premium`, `hand.hero`, `RarityFrame_mesh` — у `hand.spell`; в docs: редкость показывает код по `m_rarityFrameMesh`/`m_rarityGemMesh`, у карт ПС её нет | смоук `tavern.png`: на картах руки нет оранжевых камней |
| QA Q3 | `layout.code.leaderboard.tilePrefab` = `PlayerLeaderboardTeamSolo`, добавлен `tileActor` = `leaderboard.tile` | `layout.json` живого пакета: `tilePrefab` `PlayerLeaderboardTeamSolo`, `tileActor` `leaderboard.tile` |
| QA Q4, ревью m1, m2 | тесты: dense на двух кривых (раскладка по кадрам); поза с `enabled` рендерера, `material._Intensity` и `components` чужого компонента; клип, общий для двух аниматоров разной глубины (`OnlyA` под одним, `OnlyB` под другим — `unbound` нет, поза каждого — только его поддерево); циклическое состояние с клипом — без позы | `test_dense_samples_are_stored_frame_by_frame_for_several_curves`, `test_the_pose_keeps_renderer_flags_materials_and_other_components_apart`, `test_a_clip_two_animators_share_binds_under_each_and_poses_stay_in_their_subtree` |
| Ревью m3 | `speed < 0` → поза в момент 0; поза пропускается при `state.loop` или `clip.loop`; `m_Enabled` → `enabled` только у рендереров (23, 137, 212, 96, 120, 199), у прочих классов → `components {"<classId>": {"m_Enabled": v}}` | тот же тест общего клипа (состояние `Pulse_Back`, speed −1), тест позы с `components` |
| Ревью m5 | `retexture`: кандидаты отсортированы, два одноимённых → `MissingObject` (код 1) | — (в 37.2 одноимённых нет; ветка — одна строка) |
| QA Q5, ревью m4 | docs: кривая не под играющим аниматором не применяется, у состояния без своих кривых позы нет (Торет: 8 состояний); свечение рамки лидеров — разовая вспышка, аниматор и рендерер выключены в префабе, включает код, когда — открыто | — |
| Вопрос сцене (`TL_CombatPhase/Root`) | По `fsm.json`: FSM `board:combat|…/TL_CombatPhase/Root` — `PlatformEventAction`: `PC` → пустое `Null`, `Mobile` → `SetScale y 0,1`; `TransformOverride` на досках нет. На ПК остаётся масштаб префаба y 0,1 — выпрямлять до 1 (S1 P4c) не надо. В docs описано, как сцене ставить углы по позам `*_FlipToCombat` (`p`, `r`, `active`; свой `s` не трогать) | — |

Ревью m6 (лишняя загрузка сеток в `packages/scene`) — не P2d, за P4d.

### Проверки второго захода

- `uv run --project pipeline pytest` на `5692c8e`: **230 passed, 4 skipped** (смоук без `HP_SMOKE_NODE_MODULES`); тестов
  сцены 96 (было 82). С `HP_SMOKE_NODE_MODULES`: **234 passed** (на `52a174a`). `ruff`: чисто; `check_no_assets`: OK.
- Живой пакет: 06.12, `python -m hp_assets.scene.build` из временного дерева (P2d `5692c8e` + P2c `7a9e5bb`, `merge --no-commit`, удалено): ожидание мьютекса (держали `renders.build` P2c и чужой `dotnet test`), staging → `verify` → `swap_in`, код 0, 463 с вместе с ожиданием. Повторный `hp_assets.verify`: **OK** — sceneNodes 751, sceneMeshes 245, sceneMaterials 217, sceneTextures 188, clips 210, fsms 64, animators 26, animatorStates 129 (было 181: два 52-состоянных актёра `Card_Choice_Hero` и `Bacon_Leaderboard_Hero` стали одним), statePoses 90, mecanimClips 95; renders ru 3233 / en 3225 (раздел P2c, его пересобрал P2c между моими сборками); пакет 1055,1 МБ, `scene/` 25 МБ. sha256 (16 знаков): manifest `af0d436019783b1f`, scene `0ba0b8c484cc1d0e`, fsm `449a8e14a832a1e3`. Обе сборки идут через staging живого пакета под мьютексом, поэтому разделы `scene` и `renders` сохранились оба.
- Смоук на живом пакете: tavern, combat, herochoice, place — код 0, ошибок 0, WebGL 0 (таверна 241 узел, бой 103, выбор героя 83, итог 35). `shots-P2d\herochoice.png` и сверка `shots-P2d\herochoice-vs-p01.png` (слева кадр 0:02, справа смоук): прямой ряд из четырёх героев на месте видео (центры заданы по кадру — места ставит код), фиолетовые ленты имени, серые щиты брони у портрета, Reroll под каждым, Confirm под серединой, баннер сверху. Отличия: нет текстов (UberText), нет затемнения фона (постэффект кода), баннер выше (его место — код), жетон Reroll тёмный и рамка героя не золотистая (шейдеры смоука; какую рамку берёт код — `Bacon_HeroFrame_Default` или варианты — не проверено). `tavern.png`: на картах руки камней редкости нет.

### Открыто после второго захода

- Где код ставит четырёх героев, Confirm и баннер; какую рамку получает герой выбора (в видео рамка золотистая).
- `components` в позе и `speed < 0` в 37.2 не встречаются: закреплены синтетикой.
- Ревью m6 (`packages/scene` грузит сетки всех актёров) — P4d.

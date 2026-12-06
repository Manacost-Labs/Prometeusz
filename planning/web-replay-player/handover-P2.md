# Handover P2 — конвейер ассетов (hearthpulse-core-dev, 05.12, после доработки)

## 1. Ветка и коммиты

- Ветка `claude/web-replay-player-p2` репозитория `D:\HeartLens-main\hearthpulse-replay`; worktree выдан T3:
  `C:\Users\zulut\.t3\worktrees\hearthpulse-replay\t3-925ac5de-5778a206b29384fa`. База — `fa63449` (скелет).
- `094c78c feat(pipeline): asset pack from the installed client (P2)`
- `e56ce30 fix(pipeline): P2 QA and review findings`
- `81a0aa4 fix(pipeline): submesh baseVertex in meshes; models keep their keys`
- `c9eb6a5 fix(pipeline): P2 second-round QA and review items`
- Не запушено, не слито.

## 2. Что сделано

`pipeline/` (Python 3.13, uv, `UnityPy==1.25.4`, Pillow 13, numpy; pytest, ruff):

| Модуль | Что |
|---|---|
| `client` | путь к игре, версия Unity, продукт и сборка из `.product.db`; страж `Hearthstone.exe`/`Battle.net.exe` (`ClientRunning`, код 2) и `ClosedGuard` — перепроверка после мьютекса и между шагами (не чаще раза в 5 с); мьютекс `Hearthpulse.LocalCheck` (ожидание порциями по 1 с, Ctrl+C работает); бандлы только на чтение |
| `census` | индекс объектов (Texture2D, Sprite, Mesh, Font, Material, Shader, корни префабов) по 2512 файлам, теперь с `cardasset_*`; `ObjectIndex`; кандидаты, контактные листы, отчёт |
| `model` | GLB из Unity-сетки, JSON материала, дерево префаба (`Prefab(objects).nodes(root)`, бандл разбирается один раз), экспорт моделей |
| `extract`, `mesh`, `mask` | спецификации `keys.toml` (`family`/`mesh_family` для смены хэшей), поиск объекта, вырезка; рендер сетки по подсеткам (`submesh`, `cover_submesh`, `cover`); маска портрета |
| `art`, `cards` | портреты через `CardDef` → `cardtexture_*`, один файл на портрет (`art.alias`), без арта `ENCHANTMENT`, «не найдено» запоминается, пишет главный процесс (первый бандл побеждает); HSJSON — запасной, одинаковые оригиналы — один файл; `cards.json` из HSJSON сборки клиента (`/v1/258741/…`), `latest` — только запасной |
| `fonts` | атлас BMFont `0123456789+-,./kMB` из Belwe в памяти |
| `manifest`, `build`, `verify` | контракт; сборка в `.<build>.staging` (жёсткие ссылки на живые файлы) → verify → подмена каталога → `current.json`; verify с проверкой источников, лишних файлов и шрифтов |
| `check_no_assets.py` | страж индекса git |

Перепись: `$task\census-P2.md`, `$task\census-P2\*.png`, `$task\census-P2\index-37.2.0.258741.csv` (200 868 объектов,
23 МБ; имена и path id, не файлы клиента). Всё вне git.

## 3. Общие файлы

- Удалены `docs/.gitkeep` и `pipeline/.gitkeep` скелета. `.gitignore` не трогал.
- Сверх списка карточки: `hp_assets/fonts.py`, `hp_assets/model.py`, тесты `test_images.py`, `test_model.py`,
  `test_art.py`, `tests/fakes.py`.

## 4. Контракт «Пакет ассетов» — что изменилось (нужна правка карточки)

Схема `1`. Относительно первой сдачи:

- **`art`**: `"alias": {cardId: fileCardId}` — картинка карты = `art/<alias[id] ?? id>.webp` (один файл на портрет);
  `"count"` — число файлов, `"cards"` — число карт с артом; `"excludedTypes": ["ENCHANTMENT"]`, `"excluded"` —
  сколько карт этих типов (арт им не кладётся: рекордер их не пишет); `art-sources.json` — по файлам.
- **`cardsSource`** (новое): `"hsjson:258741"` — данные HSJSON той же сборки, что клиент; `"hsjson:latest"` — запасной
  в день патча.
- **`images`**: у `wiki:` — `"sourceSha256"` исходного файла. `board.combat` (новый необязательный). Сняты
  `hero.armor`, `minion.deathrattle` (целиком непрозрачные) и `bob.portrait` (текстура интерфейса, не Боб на столе).
- **`models`** — те же 16 ключей (решение координатора 06.12: целые актёры — раздел `scene` P2b). Исправлены источники:
  `minion.frame.golden` — из золотого актёра `Card_Play_Ally_Premium`, `hero.frame` — `Bacon_HeroFrame_Default`.
  **Передаётся в P2b**: кристаллы золотого актёра (`Gem_Attack_Gem_Premium`, `Gem_Health_Gem_Premium`), серебряные
  кристаллы `PremiumMaterialSwitcher` (`Gem_Attack_Gem _Silver`, `Gem_Health_Gem_Silver`), актёр героя
  `Card_Play_Bacon_Hero` и крепление к нему рамки.
- **Сетки**: индексы подсетки теперь со сдвигом `baseVertex` (UnityPy его не прибавляет; дефект нашёл P2b).
- **Страж AC7** (уточнение текста AC для журнала): кроме списка AC — `.glb .gltf .bin .fnt .dds .tga .gif .bmp .tif
  .tiff .psd .exr .avif .ktx .ttc .bnk .wem .fsb .assets .resource .bundle .zip .7z .tgz .tar .tar.gz`; `.gz` сам по себе
  разрешён (`.hpr`). Шрифты плеера в `packages/player/public/fonts/` проходят только рядом с `OFL.txt` и с записью
  `<sha256>  <имя>` в `FONTS.sha256` (хэш сверяется с индексом git); имя с `belwe` — никогда. P4 должен положить
  `FONTS.sha256` вместе со своим шрифтом.
- Сборка теперь: `--wiki-dir <Hearthpulse>\src\Hearthpulse.App\Assets\BgKeywords` или `HP_WIKI_DIR` (без него сборка
  останавливается с подсказкой — команда AC5 буквально без параметра не пройдёт).

## 5. Проверки

- `uv run --project pipeline pytest` — **133 passed** (0 failed, 0 skipped) на `c9eb6a5`; было 77 → 118.
- `uv run --project pipeline ruff check` — All checks passed. `python -I pipeline/check_no_assets.py` — OK.
- Индекс переписи пересобран с `cardasset_*`: 2512 файлов, 16 мин (из них ~9 мин ожидания мьютекса).
- Сборка на настоящем клиенте по `e56ce30` (игра и Battle.net закрыты, под мьютексом): `Pack ...\37.2.0.258741:
  16 images, 21 models, art 3160 files for 4944 cards (14 from HearthstoneJSON, missing 53), cards hsjson:258741,
  2193 s` — из них ожидание мьютекса за чужими проверками ~30 мин. Заготовка не осталась, `current.json` не переписан.
- **Пакет на диске ещё не пересобран по `81a0aa4`**: в нём 5 моделей, которые этот коммит убрал
  (`minion.attack/health.golden`, `.silver`, `hero.portrait`), а GLB сеток с ненулевым `baseVertex` собраны без
  сдвига. Пересборка — после закрытия игры (владелец запустил Hearthstone в 0:09; координатор велел ждать); отчёт
  переписи `census-P2.md` с разделом моделей тоже обновится тогда (перепись открывает клиент).
- `python -m hp_assets.verify D:\HeartLens-main\hs-assets\37.2.0.258741`:
  ```
  images 16, models 21, artFiles 3160, artCards 4944, artFallback 14, artMissing 53, cards 6213, fonts 1, 600.0 MB
  OK
  ```
- Повторная сборка на настоящем клиенте дождалась мьютекса (47 мин), увидела запущенные `Hearthstone.exe`,
  `Battle.net.exe` и вышла с кодом 2: «Hearthstone.exe, Battle.net.exe is running…»; в пакете изменено 0 файлов
  (снимок размеров и `mtime_ns` 3325 файлов до и после) — живая проверка M1. Повтор «ничего не переписывает» на
  настоящем клиенте по новому коду не проверен (игра открыта); на синтетике — `test_a_rebuild_rewrites_nothing`.
- **Размер пакета: было 952 МБ (арт 947 МБ, 5096 файлов) → стало 609 МБ (арт 603 МБ, 3160 файлов)**; модели 760 КБ,
  материалы 186 КБ, текстуры 2,3 МБ, ui 904 КБ, шрифт 28 КБ.
- Глазами: `board.tavern` — деревянные доски, `hero.frame` — каменная арка с фиолетовой каймой, `minion.frame.golden`
  — золотая рамка с листьями (подсетка 1 сетки `Card_InPlay_Ally_Portrait_Premium_mesh`, вырез по подсетке 0).

### Ключ → source (плоские картинки)

| Ключ | Обяз. | Размер | source |
|---|---|---|---|
| `board.tavern` | да | 1024×512 | `initial_base_global-bd9c2bdf-texture-0.unity3d:NCE_GameplayArea` |
| `minion.frame` | да | 400×500 | `mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh+GenFX_Card_InPlay_AllyFrame` (подсетка 1, вырез по 0) |
| `minion.frame.golden` | да | 400×500 | `mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_Portrait_Premium_mesh+GenFX_Card_Inhand_Premium` (подсетка 1, вырез по 0) |
| `minion.mask` | да | 400×500 | `derived:minion.frame` |
| `minion.attack` | да | 102×109 | `wiki:attack.png` (`sourceSha256` 65b7957d…) |
| `minion.health` | да | 89×133 | `wiki:health.png` (`sourceSha256` 472f729c…) |
| `minion.taunt` | да | 348×465 | `mesh:essential_base_global-mesh-0.unity3d:TauntShield_mesh+GenFX_ally_taunt_d` |
| `minion.shield` | да | 512×512 | `initial_base_global-8411aad9-texture-26.unity3d:DivineShield_Bubble2` |
| `hero.frame` | да | 372×424 | `mesh:initial_base_global-50c8f3bf-mesh-0.unity3d:Hero_Mesh_Frame+BaconGenFX_HeroFrame_Hero` (вырез по `Hero_Mesh_Portrait`) |
| `fx.damage` | да | 512×512 | `essential_base_global-texture-1.unity3d:BloodSplatA` |
| `board.combat` | нет | 1024×512 | `initial_bgs_global-9f496f52-texture-0.unity3d:Default_C_GameplayArea_Texture` (только второй слой боя) |
| `minion.taunt.golden` | нет | 348×465 | `mesh:…:TauntShield_mesh+GenFX_ally_taunt_gold` |
| `minion.poison`, `.venom`, `.reborn` | нет | 256×256 | `initial_base_global-8411aad9-texture-{13,20,26}.unity3d:{Poisonous,Venomous,RebornMinionGlow}` |
| `gold.coin` | нет | 128×128 | `essential_base_global-texture-0.unity3d:GoldCoin` |

### Ключ → модель (`models`; в пакете по `e56ce30` — 21, по `81a0aa4` — 16)

| Ключ | Префаб | Узлов | Сетка | Материалы | Пропущено |
|---|---|---|---|---|---|
| `minion.frame` | `essential_base_global-prefab-0:Card_Play_Ally` | 1 | `Card_InPlay_Ally_mesh` | `…AllyPortrait InPlay`, `GenFX_Card_InPlay_AllyFrame InPlay` | 0 |
| `minion.frame.golden` | `cardasset_base_global-2ebe64b8-prefab-0:Card_Play_Ally_Premium` | 1 | `Card_InPlay_Ally_Portrait_Premium_mesh` | `…AllyPortrait InPlay`, `GenFX_Card_InPlay_AllyFrame_Premium InPlay` | 0 |
| `minion.attack` / `.health` | `Card_Play_Ally` | 1 / 1 | `polySurface6` / `mesh_Gem_Health` | `GenFX_Gem_Attack_Gem` / `GenFX_Gem_Health_Gem` | 0 |
| `minion.taunt` / `.taunt.golden` | `Card_Play_Ally_Taunt` / `_Taunt_Premium` | 2 / 2 | `TauntShield_mesh`, `TauntShieldGleam_mesh` | `…tauntshield` / `…tauntshield_Golden`, `…gleam` | 0 |
| `minion.shield` | `Card_Play_Ally_DivineShield` | 8 | `SpellPowerQuad_mesh`, `Toreth_DivineShieldShell_Minion` | `FX_DivineSheildCard1`… | 5 (встроенный Quad) |
| `minion.reborn` | `Card_Play_Ally_Reborn` | 38 | `WeldSparkQuad`, `mesh_RebornFragment_*` | `FX_Reborn_EdgeGlow`… | 0 |
| `minion.poison` / `.venom` | `_Poisonous_Quick` / `_Venomous_Quick` | 1 / 1 | `Poisonous_mesh` / `Venomous_mesh` | `Poisonous` / `Venomous` | 0 |
| `minion.windfury` | `_WindFury_Idle` | 2 | `WindCurl3_mesh` | `FX_Wind1` | 0 |
| `minion.stealth` | `_Stealth` | 2 | `Stealth_Glass_mesh` | `FX_StealthDome`, `FX_StealthDomeShadow` | 0 |
| `minion.deathrattle` | `_DeathRattle_Idle` | 1 | `DeathRattleSkull_mesh` | `GenFX_Deathrattle_Skull` | 0 |
| `hero.frame` | `initial_base_global-ab01ba93-prefab-0:Bacon_HeroFrame_Default` | 1 | `Hero_Mesh_Frame` | `BaconHeroFrame_Hero` | 0 |
| `hero.power.frame` | `Card_Play_HeroPower` | 1 | `HeroPowerV2` | `Card_HeroPower_Frame`… | 1 (`Gem_Mana`) |
| `fx.damage` | `Card_Play_Ally_DamageSplat` | 7 | `WeldSparkQuad` | `BloodSplatYellow`… | 0 |

### Арт

- Карт ПС 6213; из них `ENCHANTMENT` — 1216 (арт не кладётся). Арт есть у **4944** карт в **3160** файлах
  (1784 карты — псевдонимы, в основном золотые на портрет обычной).
- Из HearthstoneJSON (клиент портрета не даёт) — **14 файлов**: `BG20_HERO_201, BG21_HERO_020, BG23_HERO_201pt_SKIN_A,
  BG28_503, BG34_520, BG34_694, BG35_Anomaly_007, BG37_887, BGS_Treasures_000, BG_BT_703t, BG_DAL_575, BG_TB_006,
  TB_BaconShop_HERO_93_Buddy, TB_BaconUps_034` (+ их пары с тем же изображением — псевдонимами).
- **Без арта 53**: SPELL 44, MINION 5 (`BG23_HERO_201pt_SKIN_A_G`, `BGMinionAbilityTest`, `BGMinionAbilityTestCost`,
  `TB_BaconShop_HP_022t_SKIN_C`, `…_SKIN_C_G`), MOVE_MINION_HOVER_TARGET 3, BATTLEGROUND_HERO_BUDDY 1.
- Размер 512×512, у 4 файлов 256×256 (кнопки и задание) — в `art.sizes`.

### AC

- **AC5 — закрыт**: тесты `test_manifest.py`, `test_build_guard.py` (в т. ч. игра, запущенная во время ожидания
  мьютекса и посреди сборки) + `verify` на настоящем пакете. Команда AC5 теперь требует `--wiki-dir`/`HP_WIKI_DIR`.
- **AC6 — закрыт с отклонением** (арт из клиента 512, один файл на портрет, без чар): `test_cards.py`, `test_art.py`.
- **AC7 — закрыт**, список расширен (см. §4): `test_check_no_assets.py`.

## 6. Доработка по QA и ревью

| Замечание | Что сделано | Тест |
|---|---|---|
| QA Q1 | `board.tavern` = `NCE_GameplayArea`; Default_C — `board.combat`; `look` находит `NCE_*`, `Default_[CT]_*`, `*GameplayArea*` | вид проверен на пакете |
| QA Q2 | `hero.frame` (картинка и модель) — `Bacon_HeroFrame_Default`; `hero.portrait` — `Card_Play_Bacon_Hero` | вид проверен на пакете |
| QA Q3, M2, m7 | страж: форматы пакета, составные суффиксы, шрифты только из `FONTS.sha256` с совпадающим хэшем, Belwe — никогда | `test_check_no_assets.py` (+20 путей, 4 случая шрифтов, `.hpr`) |
| QA Q4, M1 | `ClosedGuard`: после мьютекса (принудительно), между ключами, моделями, перед артом, между бандлами портретов и индекса, перед подменой; `census.main` так же; живой пакет не трогается | `test_the_game_starting_during_the_mutex_wait_stops_the_pipeline` (build, census), `test_the_game_starting_mid_build…`, частота перепроверок |
| QA Q5, m9 | путь `CardDef` → портрет на фейках; `ModelExporter` (узлы, пропуски, якоря, слоты, золотой материал); «не найдено» не пересканирует; первый бандл побеждает, пишет главный процесс | `test_art.py` (6), `test_model.py` (+4) |
| QA Q6 | `Card_Play_Ally_Premium` найден (семейство `cardasset_*` добавлено в перепись), золотая рамка — из него; его кристаллы и серебряные кристаллы `PremiumMaterialSwitcher` переданы P2b (решение по `scene`); текст в `docs/assets.md`, `keys.toml` исправлен | вид проверен на пакете |
| m1 | HSJSON сборки клиента, кэш навсегда; `latest` — запасной; `cardsSource` в манифесте | `test_cards_come_from_the_client_build…`, `test_latest_is_the_fallback…` |
| m2 | заготовка → verify → подмена; `current.json` последним; при сбое заготовка удаляется | `test_a_failed_build_leaves_the_live_pack…`, `test_a_pack_that_fails_verify_is_not_swapped_in` |
| m3 | один файл на портрет + `art.alias`; без `ENCHANTMENT`; 952 → 609 МБ | `test_cards_with_the_same_picture_share_one_file`, `test_enchantments_get_no_art` |
| m4 | `--wiki-dir`/`HP_WIKI_DIR`, `wiki_sha256` в `keys.toml`, `sourceSha256` в манифесте | `test_a_wiki_image_must_be_the_pinned_version` |
| m5 | NOTICES: FMOD (`fmod.dll`, проприетарная, не загружается), картинки вики | — |
| m6 | verify: источники моделей/материалов/текстур/шрифта, лишние файлы, любые файлы шрифтов | `test_verify_reports_files_the_manifest_does_not_name`, 3 новых случая `broken_manifest` |
| m8 | `mesh_family` в `keys.toml`, поиск через список бандлов клиента | `test_an_object_is_found_in_its_family_after_a_patch…` |
| P2b: `baseVertex` | `read_mesh` прибавляет `baseVertex` подсетки к её индексам | `test_each_submesh_starts_at_its_base_vertex` |
| мелочи | ключ реестра закрывается; понятная ошибка при отсутствии шрифта; высота атласа без удвоения; повтор при оборванном соединении; число дублей path id в комментарии (81); `mask.py` ссылается на оба файла buildbgframe | — |

Не сделано из мелочей: `Agent.exe` в страже (решение координатора); `.cache` остаётся внутри `HP_ASSETS_DIR` —
в `docs/assets.md` записано, что dev-сервер не должен отдавать каталоги с точкой (это P4).

## 7. Отклонения и что не проверено

- Плоские кристаллы — `wiki:` (разрешённый запасной), теперь закреплены sha256; объёмные — в `models`.
- Не проверено: загрузка GLB в three.js и шейдеры в браузере; раскладка актёров и рамки героя на столе (P2b);
  значения шейдеров по умолчанию (в JSON только сохранённые материалом).
- Ревью и QA доработки ещё не было.

## 8. Второй заход (повторные QA и ревью, `c9eb6a5`)

| Замечание | Что сделано | Тест |
|---|---|---|
| QA Q7, ревью m11 | обе локали HSJSON — из одной версии: сборка клиента, когда у HSJSON есть обе; иначе `latest` для обеих с проверкой возраста 24 ч; как только сборка появилась — берётся она; `cardsSource` = `hsjson:latest`, если хоть одна локаль не из сборки | `test_one_locale_missing_for_the_build_makes_both_latest`, `test_an_old_latest_is_fetched_again_for_every_locale`, `test_the_build_replaces_latest_once_hearthstonejson_has_it` |
| ревью m10 | переименование при `PermissionError` повторяется (5 × 0,5 с), затем подмена откатывается (живой пакет и `current.json` прежние), исключение `PackBusy` → одна строка «Close the dev server…», код 1; `stage_from` внутри `try`; осиротевший `.<build>.old` без живого возвращается при следующей сборке; `.old` удаляется после `current.json` | `test_a_failed_second_rename_puts_the_live_pack_back`, `test_an_open_file_in_the_live_pack_stops_the_swap_and_keeps_the_pack` (настоящий открытый файл, Windows), `test_a_pack_left_as_old…`, `test_a_busy_pack_ends_the_build_with_a_message_not_a_traceback` |
| ревью m12 | `--wiki-dir`/`HP_WIKI_DIR`, наличие файлов и sha256 проверяются в `main` первыми — до стража, мьютекса и клиента; нет файла — понятная ошибка, а не трассировка | `test_a_missing_wiki_folder_stops_the_build_before_the_mutex_and_the_client`, `test_a_wiki_folder_without_the_pinned_files…` |
| QA Q8 | страж и перед каждым бандлом `carddef_*`; тесты стража внутри картинок, моделей, индекса и пути пула процессов портретов (`jobs>1`, пул подменён) | 6 тестов в `test_build_guard.py`, `test_art.py` |
| QA Q9 | шрифт и `FONTS.sha256` без `OFL.txt` → код 1 | `test_a_listed_font_without_its_ofl_fails` |
| ревью m13 | не трогал (решение координатора — P7) | — |

Пакет на диске по-прежнему собран по `e56ce30`: игра открыта, пересборка по `c9eb6a5` (модели по `81a0aa4`,
`baseVertex`) — после её закрытия.

# R3D — 3D-сцена Полей сражений из клиента: что есть и можно ли «точь-в-точь»

Исследование к пакетам P2b и P4 (`task.md` → «Решения» → «Точь-в-точь», AC25). Клиент `D:\Hearthstone`, сборка 37.2.0.258741,
Unity 6000.3.25f1. Дата: 2026-12-05. Клиент читался только на чтение при закрытых Hearthstone.exe и Battle.net; тяжёлые
проходы — под мьютексом `Hearthpulse.LocalCheck` (`research-3d\scripts\run_locked.ps1`). В git ничего не попало: папка
задачи вне репозиториев, `hearthpulse-replay` не трогался.

## Итог

**Да, сцену можно рисовать из данных клиента.** Нашлось всё, что просили:

- **префабы доски** ПС и скин по умолчанию для таверны и боя;
- **игровая камера** — точные числа;
- **зоны и слоты** — данные плюс формула из кода;
- **актёры**: существо, золотое, герой, Боб, кнопки таверны, сила героя;
- **ключевые слова** — спеллы с FSM;
- **клипы анимаций** с кривыми и событиями;
- **тайминги атаки** — в данных;
- **путь** id карты → портрет;
- **шейдеры**: DXBC дизассемблируется, их математика повторена в three.js.

Доказательство — три кадра, отрисованные three.js (Chromium через Playwright) из мешей, материалов и текстур клиента
с камерой `BoardCameras`:

| Файл | Что на нём |
|---|---|
| `research-3d\tavern.png` (1600×900), `tavern_2x.png` (3200×1800) | Таверна: стол скина по умолчанию, Боб, кнопки улучшения/обновления/заморозки, ряд Боба из 3 существ (у одного провокация, у другого божественный щит), наш ряд (обычное и золотое существо), герой со здоровьем, сила героя |
| `research-3d\minions_closeup.png` | Крупно: рамки (серебряная и золотая), кристаллы атаки и здоровья с цифрами, щит провокации, свечение щита |
| `research-3d\combat.png` | Бой: скин `Default_C_Board`, герой соперника, два ряда, золотое существо в позе подготовки к атаке (по клипу `AllyInPlay_ReadyAttack`) |
| `research-3d\tavern_board_only.png` | Только стол таверны |

Раскладка на рендере совпадает с проекцией зон из данных до пикселя: наш ряд при n=2 — x≈740/855, y≈493
(`out\zones_px.json`). На глаз картинка — узнаваемый стол ПС; расхождения перечислены в разделе 8. До «100 %» не хватает
среды исполнения эффектов: частицы, Mecanim, действия PlayMaker, UberText, проектор теней, точечные источники света.
Это работа P2b/P4 и следующих волн, а не нехватка данных.

## 0. Как читался клиент (повторяемо)

- **UnityPy 1.25.4 и `TypeTreeGeneratorAPI` 0.0.10** (pip, MIT) — своё окружение
  `…\scratchpad\venv` (`uv venv` + `uv pip install UnityPy==1.25.4 numpy pillow TypeTreeGeneratorAPI`).
  - Генерация typetree **работает**: `TypeTreeGenerator("6000.3.25f1")` грузит все DLL из
    `Hearthstone_Data\Managed`, затем `env.typetree_generator = gen`.
  - После этого любой `MonoBehaviour` читается целиком: BaconBoard, ZonePlay, Actor, UberText, SpellState,
    PlayMakerFSM, CardDef, AttackSpellController, DBF.
  - Из бандлов typetree MonoBehaviour вырезаны, поэтому без генератора MonoBehaviour не прочитать.
- **Ссылки между бандлами** идут через `externals` (CAB). Индекс CAB → бандл, `out\cab_index.json`, 8264 записи, строится
  за секунды чтением только заголовка UnityFS (`scripts\cab_index.py`). Резолвер в `scripts\hs.py` догружает нужный
  бандл, `Hearthstone_Data\*.assets` и `Resources\unity default resources`. Идея — из extract-hs (`hsserver.py`).
- **Ссылки на ассеты** по GUID (`Имя.prefab:guid`) разрешаются по цепочке:
  1. `asset_manifest.unity3d` → MonoBehaviour `base_assets_catalog`: 404 514 записей `guid → bundleId → m_bundleNames`.
  2. `AssetBundle.m_Container` бандла: ключ = guid → `path_id`.
  - Кэш каталога — `out\catalog.json` (`scripts\catalog.py`, `scripts\guid_obj.py`).
- **Индекс префабов** (guid, имя, path_id) по семействам `initial_bgs_*`, `initial_base_*-prefab`, `essential_*prefab`,
  `cardasset_bgs_*`: 1137 бандлов за 65 с под мьютексом, `out\prefab_index.csv`.
- **Код игры читался** только ради метаданных типов и числовых констант (разрешение владельца).
  - Декомпиляция `ilspycmd` (MIT) лежала во временной папке сессии; после отчёта удалена. В задачу код не скопирован, ниже
    формулы описаны словами и числами.
  - Шейдеры: DXBC из `Shader.compressedBlob` (LZ4) дизассемблирован системной `d3dcompiler_47.dll`
    (`scripts\dxbc_dump.py`). Тексты дизассемблера тоже были временными и удалены.
- **Coliseum, Joust, Firestone, HDT** не открывались.

## 1. Доска ПС и зоны

### 1.1 Какие префабы грузит игра (DBF + код `Gameplay.LoadBoard`)

| Что | Источник | Бандл | Объект (path_id) |
|---|---|---|---|
| Доска ПС | DBF `BOARD` id 71 «Bacon» → `Bacon.prefab:f0ad3240285000147aad87da407baf7c` | `initial_base_qualityhigh_global-9f496f52-prefab-0.unity3d` | GameObject `Bacon` (2797907299756091884), компонент `BaconBoard` |
| То же содержимое (обёртка) | — | `initial_bgs_global-9f496f52-prefab-0.unity3d` | `Bacon_Wrapper` (-6261413193288841211) → `Bacon`; отличие — `TableTop` выключен |
| Скин таверны по умолчанию | DBF `BATTLEGROUNDS_BOARD_SKIN` id 1, `m_fullTavernBoardPrefab` = `Default_1T_Board.prefab:3e3de375694b2504cb99031806d0d068` | `initial_bgs_global-9f496f52-prefab-0.unity3d` | `Default_1T_Board` (-3496705772547697963), компонент `BaconBoardTavernSkinBehaviour` |
| Скин боя по умолчанию | id 1, `m_fullBoardPrefab` = `Default_C_Board.prefab:d740e996c46436b479bca461f595e973` | тот же | `Default_C_Board` (-2072325624814036807) |
| Зоны и кости (общие со Стандартом) | `BoardStandardGame` | `essential_base_global-prefab-0.unity3d` | `BoardStandardGame` (3522157582846055403) |
| Камеры | код `Gameplay.OnBoardLoaded` → `BoardCameras.prefab:b4f3a6717904ff34985655c86149f06c` | `essential_base_qualityhigh_global-content-0.unity3d` | `BoardCameras` (905065024333615416) |

Остальные скины (22 записи в `BATTLEGROUNDS_BOARD_SKIN`) устроены так же: `<Имя>_Board`/`_1C` — бой, `_1T` — таверна;
у большинства таверна — тот же `Default_1T_Board`. Есть `_Phone`-варианты; для веба 16:9 нужны ПК-версии.

### 1.2 Скины: что в них рисуется

- **`Default_1T_Board`** (таверна): 23 видимых меша, 11 материалов, 9 текстур. Состав:
  - `Board_BRM/PlaymatAndFrame/BoardShopPhase/STW_PlaySurfaceShop/PlaySurface1..8` — игровое поле из 8 частей, материал
    `NCE_GameplayArea`, текстура `NCE_GameplayArea` 1024×512;
  - `Board_Frame_Shop/Frame` — рамка: `Default_T_Frame_Material`, текстура `Default_T_Frame_Recruit_Texture` 1024²;
  - `HeroTrayShop`, `EnemyTrayShop` — лотки героев, `Default_T_HeroTrays_Texture`;
  - `HeroBackPlate_player/opponent`;
  - `Corners/{TL,TR,BL,BR}_Corner/*_ShopPhase/NCE_GroundCorners_*_mesh` — `Default_T_GroundCorners_Texture`;
  - `Bacon_Leaderboard_Frame` с тенью — `Default_T_Leaderboard_Frame_Texture`;
  - `TableTop` — материал `TableTop-DAL`, текстура `DAL_Table`;
  - `Anomaly_DeckCover`.
- **Поля скина** (`BaconBoardTavernSkinBehaviour`):
  - `m_AmbientColor` = (0.8015, 0.6781, 0.6070);
  - `m_DefaultLightingEnabled` = 1, `m_HasOwnLeaderboardFrame` = 1, `m_HasOwnTableTop` = 0;
  - переходы эмбиента: задержка 0.5 с, длительность 0.25 с (таверна и бой).
- **`Default_C_Board`** (бой): поле и рамка на шейдере `Hero/Diffuse/DiffuseBlend2`, свои лотки и углы `Default_C_Material_{TL,TR,BL,BR}`.
  Своего стола нет: его даёт `BaconBoard`.
- **`BaconBoard`** (корень доски):
  - `Directional light Main`: поворот (48.25, −120.3, 15.9), интенсивность 0.3, белый, мягкие тени силой 0.635;
  - `m_AmbientColor` такой же, как у скина;
  - `m_ShadowColor` (0.235, 0.181, 0.098, 0.451);
  - `Bones/HeroSpawnLineUp01..07`;
  - `DragPlane` — коллайдер;
  - `WoodPanels` — 4 плоскости под доской;
  - `Bacon_Leaderboard_Frame` — запасная рамка для скинов без своей.

### 1.3 Зоны (`BoardStandardGame/ZoneMgr`, мировые координаты Unity)

`ZoneMgr` стоит в (−8, −0.3476, −4.5); ниже — его дочерние узлы. Для каждой зоны есть `TransformOverride`
(`m_screenCategory` [4 = ПК, 1 = телефон]); в таблице — значения ПК. Пиксели посчитаны для 1600×900
(`scripts\project_zones.py` → `out\zones_px.json`).

| Зона | Компонент, поля | Локально (x, y, z), масштаб | Мир | Пиксель 1600×900 |
|---|---|---|---|---|
| `Zone_Friendly_Play` — наш стол | `ZonePlay` m_MaxSlots=7, m_BigCardCenterOffset=2.5; BoxCollider 12×1×2 | (0.17, 0.3, −0.9588), 0.92 | (−7.83, −0.0476, −5.4588) | (797, 493) |
| `Zone_Opposing_Play` — ряд Боба в таверне, стол соперника в бою | то же | (0.17, 0.3, 1.1628), 0.92 | (−7.83, −0.0476, −3.3372) | (797, 339) |
| `Zone_Second_Shop_Play`, `Zone_Teammate_Second_Shop_Play` | `ZonePlay` (второй ряд магазина / напарник) | как у соперника | | |
| `Zone_Friendly_Hero` | `ZoneHero` | (0.2274, 0.3532, −3.554), 1.134 | (−7.7726, 0.0056, −8.054) | (802, 684) |
| `Zone_Opposing_Hero` — Боб в таверне, соперник в бою | `ZoneHero` | (0.2487, 0.3876, 3.5745), 1.15 | (−7.7513, 0.04, −0.9255) | (803, 165) |
| `Zone_Friendly_HeroPower` (+ дочерние `BG_QuestReward_HeroPower`, `BG_Trinket3_Heropower`) | `ZoneHeroPower` index 0 | (2.2134, 0.5801, −3.5902), 1 | (−5.787, 0.233, −8.090) | (950, 689) |
| `Zone_Friendly_HeroPower_Additional` (вторая сила, `BG_Trinket4`) | index 1 | (2.828, 0.5996, −3.188), 0.7 | | |
| `Zone_Friendly_Hand` | `ZoneHand` (поля: `m_enlargedHand*`, `m_SelectCardScale` 1.5, `m_heroWidthInHand` 1.9) BoxCollider 4.8×1×1 | (−0.1491, 3.2192, −5.2137), 1 | (−8.149, 2.872, −9.714) | (769, 856) |
| `Zone_Friendly_GameModeButton1` — кнопка в слоте 1 (заморозка) | `ZoneGameModeButton` m_ButtonSlot=1 | (3.35, 0.9, 3.63), (0.67, 0.71, 0.67) | (−4.65, 0.552, −0.87) | (1034, 151) |
| `…GameModeButton2` (обновление) | слот 2 | (2.1408, 0.6, 3.4), (0.8, 0.71, 0.8) | (−5.859, 0.252, −1.1) | (942, 174) |
| `…GameModeButton3` (улучшение таверны) | слот 3 | (−1.68, 0.6, 3.4), (0.8, 0.71, 0.8) | (−9.68, 0.252, −1.1) | (662, 174) |
| `…GameModeButton4`, `…5_DarkGifts` | слоты 4, 5 (режимные кнопки) | (−5.68, 0.589, −2.85); (5.865, 5.04, 1.38) 0.47 | | |
| Аксессуары `Zone_Friendly_BG_Trinket1/2`, `…Trinket4_QuestReward` | `ZoneBattlegroundTrinket` slot 1/2/4 | (−1.35, 0.5, −4.12), (−2.22, 0.5, −3.33), 0.7 | | (684, 728), (620, 669) |
| `Zone_Friendly_BG_Hero_Buddy`, `…BG_QuestReward`, `…BG_Anomaly` | свои Zone-классы | (−1.8, 0.66, −3.57) / (−1.8, 0.45, −3.59) / (7.55, 0.66, 0.97) | | |

Прочее в `BoardStandardGame`:

- `PlayerLeaderboardManager` — таблица лидеров: мир (−15.15, 0.8, −1.3), масштаб 1.51, пиксель (246, 178).
- `EndTurnButton` — кость (−1.0536, 0.2402, −4.3594), пиксель (1298, 411). Это гнездо справа: кнопка хода / «готов».
- `ManaCounter_Friendly` — золото: (−4.46, 0.3256, −9.9729), пиксель (1051, 833); `ManaCounter_FriendlyGoldSack`.
- `ManaCrystalMgr`, `AnomalyMedallion`, кости выбора: `FriendlyChoice` (−7.8, 3.65, −4.95) ×1.3, `BGTrinketFriendlyChoice`
  ×1.1, `ChoiceBanner` и др. — в `out\prefabs\BoardStandardGame.txt`.

Какая кнопка в каком слоте, приходит из лога: тег `GAME_MODE_BUTTON_SLOT` у сущности кнопки. На рендере стоят
слоты 3/2/1 = улучшение/обновление/заморозка — это совпадает с привычной раскладкой игры [улучшение][Боб][обновить][заморозить].

## 2. Камера и раскладка

**Камера — данные** (префаб `BoardCameras`, узел `Main Camera`):

| Параметр | Значение |
|---|---|
| Позиция | (−7.7953, 19.5975, −5.9654) |
| Поворот | кватернион (0.68708, 0, 0, 0.72658) = наклон по X на 86.799° |
| Вертикальный FOV | 34.87045° |
| near / far | 1 / 30 |
| Прочее | `m_GateFitMode` 2, не физическая камера |
| Компонент `BoardCameras` | `m_FieldOfViewDefault` 34.87045, `m_FieldOfViewZoomed` 25, `m_ZoomCurve` — 2 ключа (0→0, наклон 3.113; 1→1, наклон 0) |

Под пропорции экрана камеру не подстраивает ни этот префаб, ни классы `BoardCameras`/`MainCamera`/`CameraManager`:
FOV вертикальный и фиксированный, при 16:9 видно ровно то, что на `tavern.png`. Плееру стоит держать сцену 16:9
с полями, а не растягивать FOV. Телефонного префаба `BoardCameras_phone` на ПК в каталоге нет.

**Слоты стола — код** (`ZonePlay.GetSlotWidth`, `GetCardPosition`), константы:

- ширина слота = мировая ширина `BoxCollider` зоны / `m_MaxSlots` = 12 × 0.92 / 7 = **1.577143**;
- центр карты i из n: x = центр.x − n·w/2 + w/2 + i·w; y и z — центр коллайдера;
- масштаб карты = `localScale` зоны (0.92), поворот = поворот зоны;
- переход в слот — iTween `MoveTo`/`ScaleTo`/`RotateTo`, `m_transitionTime` = 1 с; easing не задан, значит iTween по
  умолчанию — `easeOutExpo` (`iTween.Defaults`: time 1, delay 0, easeType easeOutExpo из `Blizzard.T5.iTween.dll`);
- шаг слота на экране 115.0 px, ширина существа 101.1 px (1600×900);
- пиксели x для n = 1…7 — в `out\zones_px.json`; при n = 7: 452, 567, 682, 797, 913, 1028, 1143;
- `PHONE_WIDTH_MODIFIERS` и `PlayZoneSizeOverride` (режимы с другим числом слотов) — тоже код; в ПС по умолчанию не
  действуют, но `MAX_SLOTS_PER_PLAYER_OVERRIDE` из лога может менять масштаб ряда (`ZonePlay`, ветка с `m_defaultScale`).

**Рука — код** (`ZoneHand`): `HAND_SCALE` 0.62 (y 0.125), соперник 0.682, `ANGLE_OF_CARDS` 40°, `DEFAULT_ANIMATE_TIME` 0.35 с,
наклон z 352.5° слева / 3° справа, `MOUSE_OVER_SCALE` 1.5, `DRIFT_AMOUNT` 0.08. Дуга по z считается через квадрат отступа
от середины, делённый на 6·n.

**Таблица лидеров — код** (`PlayerLeaderboardManager`): масштаб плитки на ПК 1.75; отступы −1.5 и −3.4 (ПК); сдвиг
0.15/0.2/−0.08. Плитка — префаб `Bacon_Leaderboard_Hero` (`initial_base_global-2ebe64b8-prefab-0`, −7521820897711779088).

**Тоже код:**

- рамка героя ставится в узел `Mesh` портрета с локальным сдвигом (0, 0.1, 0) (`CustomHeroFrameBehaviour`);
- спеллы ключевых слов крепятся к корню актёра с сохранением локального трансформа префаба (`SpellTable`/`Actor.LoadSpell`).

## 3. Актёры

| Актёр | Префаб (бандл, path_id) | Ключевые узлы и материалы |
|---|---|---|
| Существо на столе | `Card_Play_Ally` (`essential_base_global-prefab-0`, 7379369862269225637), guid 23b7de16184fa8042bf6b734e7ca4d60 | `RootObject/Card_InPlay_Ally/Mesh`: материал 0 — портрет `GenFX_Card_InPlay-AllyPortrait InPlay` (`Custom/Card/Unlit_Desaturate_2Texture2uv`, `_MainTex` ← портрет CardDef, `_SecondTex` = `GenFX_Card_InHand_BannerAtlas` по UV2, `_SecondTint` (0.5…, 0.5), `_BlendIntensity` 2); материал 1 — рамка `GenFX_Card_InPlay_AllyFrame InPlay` (`Custom/Card/UnlitTexture`, текстура `GenFX_Card_InPlay_AllyFrame` 512²). `AttackObject/Gem_Attack` (`GenFX_Gem_Attack_Gem`, `GenFX_Gem_Attack_D` 128² + прокрутка `GenFX_clouds03`) и `AttackUberText`; `HealthObject/Gem_Health` (`GenFX_Gem_Health_D`) и `HealthUberText`. `Unique_Ally_Dragon` (+ тень) — дракон легендарки. `TierShield/Root/Stars/Lv1..7` + `Bacon_TechLevel_Shield` — щит уровня таверны (включает код). `BaconGemObject` — цена. `ProjectedShadow`: размер 1.9, контактная тень. Поля `Actor`: `m_portraitMatIdx` 0, `m_portraitFrameMatIdx` 1, `m_spellTablePrefab` = `Card_Play_Ally_SpellTable.prefab:81be4c58…` |
| Золотое существо | тот же `Card_Play_Ally` + `PremiumMaterialSwitcher` | рамка → `GenFX_Card_InPlay_AllyFrameGold` (`Custom/Card/UnlitTextureReflection`); кристаллы → `Gem_Attack_Gem _Silver`, `Gem_Health_Gem_Silver`; дракон → `GenFX_Unique_Ally_Dragon _Gold` (все из `essential_base_global-material-0`). Есть и отдельный `Card_Play_Ally_Premium` (`cardasset_base_global-2ebe64b8-prefab-0`, guid 99bd268e…) — `ActorNames` выбирает его при premium; содержимое не разбиралось, на рендере золото сделано переключателем (совпадает с игрой на глаз) |
| Числа | `UberText` у `AttackUberText`/`HealthUberText` | шрифт `Belwe_Outline` (`essential_base_global-content-0`, 4766376857981636630), FontSize 65, CharacterSize 6.5, рамка 0.45×0.35, обводка 2.5 чёрная, текст белый, `m_BoldSize` 1.08, сглаживание; в ПС размеры переопределены `m_AttackNumberOverrideSizes` (Max 5.5 / Min 1.0). Цвет «бафф зелёный / урон красный» — код |
| Герой ПС | `Card_Play_Bacon_Hero` (`initial_base_global-2ebe64b8-prefab-2`, 6686153973307068778), guid 227eb40f… | `RootObject/Mesh` (портрет `GenFX_Card_Hero-HeroPortrait`, мат. 0), `Mesh/Shadow` (`GenFX_CardShadow_Hero`, `Effects/FX_Transparent_ColorAsAlpha`), `Gem_Health`/`Gem_Attack` + UberText, **`Spotlight`** (точечный прожектор: интенсивность 2, дальность 13.3, угол 62°), `Graveyard_Cracks` (Flipbook при смерти). Рамка `m_defaultFrame` = `Bacon_HeroFrame_Default` (`initial_base_global-ab01ba93-prefab-0`, −2300695327666441094; меш `GenFX_Portrait_Hero`, материал `BaconHeroFrame_Hero`); варианты `_Epic`, `_Legendary`, а также `CardDef.m_FrameMeshOverride` |
| Боб | `Card_Play_Guide` (`initial_base_global-2ebe64b8-prefab-2`, −4566164553216504178), guid 6cf6c56b…; тип героя `BATTLEGROUNDS_GUIDE` | портрет — материал 1; рамка `Bacon_BartenderFrame_Default` (8237650115712113305, материал `BaconHeroFrame_Bartender`). Карта Боба `TB_BaconShopBob` → портрет `HS16-349` (`cardtexture_base_global-17e09d12-texture-1`, −4224783332576433824); скины `TB_BaconShopBob_SKIN_*` |
| Кнопки таверны | `Card_Play_GameModeButton` (`initial_base_global-2ebe64b8-prefab-2`, 6719997259200779890) | рамка `Bacon_Recruit_ButtonFrame` (`Hero/Unlit/Unlit_Texture`), портрет `Card_InPlay-ButtonBacon` (`Custom/Card/Unlit_Portrait`, мат. 1), `Gem_Mana` + `CostUberText`. Карты: `TB_BaconShop_8p_Reroll_Button` → `Bacon_Button_ReRoll`, `TB_BaconShopLockAll_Button` → `Bacon_Button_Freeze`, `TB_BaconShopTechUp02..07_Button` → `Bacon_Button_TechLevelUp` (все в `cardtexture_base_global-48ae08f3-texture-7`) |
| Сила героя | `Card_Play_HeroPower` (`essential_base_global-prefab-0`, −8408782285185036916) | рамка `Card_HeroPower_Frame` (`Custom/Card/Diffuse`), портрет `Card_HeroPower_InPlayPortraitV2 InPlay` (`Custom/Card/Unlit_Portrait`, мат. 1), `Gem_Mana` + `CostUberText`; пример `TB_BaconShop_HP_001` → `HS17-132` |

**Ключевые слова** — спеллы из `Card_Play_Ally_SpellTable` (170 строк: SpellType → префаб, список в
`out\prefabs\spelltable_ally.json`):

| Ключевое слово | Префаб | Что внутри |
|---|---|---|
| Провокация | `Card_Play_Ally_Taunt` (`essential_base_global-prefab-0`, 4450909134831995449) | `Taunt_Shield_mesh` (`GenFX_Taunt_Shield-mat_tauntshield`, `Custom/Card/UnlitTexture`), блик `Taunt_Shield_Gleam_mesh`, осколки смерти `TauntShield_mesh0..11` + клип «Take 001» |
| Провокация, золото | `Card_Play_Ally_Taunt_Premium` | то же устройство; есть варианты `_Stealth`, `_Instant`, `_Diamond` |
| Божественный щит | `Card_Play_Ally_DivineShield` (`initial_base_global-2ebe64b8-prefab-4`, −6661923911319116128) | `RegularDivineShield_Root/DivineShield_card{1,2,3Glow}_mesh` — шейдеры `Hero/Unlit/Unlit_TransparentColor`, `Hero/AddMultiply/AddMultiplyFXScrolling`, `Hero/Additive/Additive`; частицы `FX_DivineShards`, `FX_Pop`; вариант Торет (`TorethDivineShieldRoot`, Animator `EDRFX_Toreth_DivineShield_AnimRoot`, PlayableDirector) |
| Перерождение | `Card_Play_Ally_Reborn` (`initial_base_global-2ebe64b8-prefab-4`, 8235731981478087976) | `mesh_EdgeGlow`, фрагменты `mesh_Fragment_*`, Animator `FX_Reborn` (`initial_base_global-1fbc9c0f-prefab-14`); есть `_CustomSpawn`, `_CustomDeath` |
| Яд | `Card_Play_Ally_Poisonous_Quick` (`initial_base_global-2ebe64b8-prefab-4`, −3961777906686724556) | `PoisonousModel` + частицы |
| Ядовитость (venom) | `Card_Play_Ally_Venomous_Quick` (`initial_base_global-2ebe64b8-prefab-5`, −2245380741598201273) | `VenomousModel` |
| Неистовство ветра | `Card_Play_Ally_WindFury_Idle` (`initial_base_global-2ebe64b8-prefab-5`, −2865523332542642704) | `WindCurl3`, `WindCurl3b` — меш `WindCurl3_mesh`; клипы `FX_WindFuryCurlsIdle`/`…Idle2`; срабатывание — `Card_Play_Ally_WindFury_Burst` |
| Прочие | `Card_Play_Ally_Frozen`, `_Stealth`, `_DeathRattle_Idle`, `_Avenge`, `_Rally`, `_Enrage`, `_Immune`, `_Zzz` | — |
| Урон и смерть | `Card_Play_Ally_DamageSplat`, `_Death`, `_DeathSplat` | — |
| Появление | `_SummonIn`, `_SummonIn_Premium`, `_Spawn_Minion` | — |
| Атака | `_Friendly_Attack`, `_Opponent_Attack` | — |

В префабе спелл лежит в «нулевой» позе: щит провокации в масштабе 0.1, корень божественного щита — в 0, рендереры
выключены. Позу задаёт FSM PlayMaker, её числа читаются (раздел 4).

## 4. Анимации: что в данных, что в коде

**Легаси-клипы** (`AnimationClip`, `m_Legacy` = 1, 60 к/с) лежат в `essential_base_global-prefab-0`; разбор — в
`out\anim\essential_ally.json` (`scripts\anim_info.py`). В них полные кривые позиции, поворота, масштаба и свойств
материалов, а также события. Длительность ниже — время последнего ключа:

| Клип | Длительность | Что делает |
|---|---|---|
| `AllyInPlay_ReadyAttack` | 0.25 с | подъём y +0.3007, масштаб ×1.14, лёгкий наклон |
| `AllyInPlay_FinishAttack` | 0.30 с | спуск с y 1.264 → 0, масштаб 1.24 → 1, покачивание |
| `AllyAttack_IMPACT_Hit` | 0.483 с | отдача цели: y до 0.36, масштаб ×1.15, поворот |
| `AllyInPlaySpawn` | 0.483 с | падение с y 3.2 на стол |
| `AllyInPlaySpawn_Med` / `Fast` | 0.367 / 0.233 с | — |
| `AllyInPlaySpawnReverse` | 0.9 с | — |
| `AllyInPlay_Death` | 0.333 с | `_Transistion` 0→1, `_Color` 0.99→0.82, тинт кристаллов к чёрному |
| `AllyAttack_DEATH_AnimEvents` | 0.533 с | OnSpellFinished 0.5167 |
| `AllyInPlay_Wiggle` | 0.417 с | событие 0.75 |
| `AllyInPlay_SummonMinionGlowFadeIn` / `FadeOut` | 0.683 / 0.35 с | — |
| `Actor_Summon_In` | 1.167 с | OnSpellStateFinished |
| `AllyAttack_Freindly_BIRTH_AnimEvents` | 0.533 с | OnStateFinished: конец подготовки к атаке |
| `HeroAttack_Birth_Friendly` / `Opponent` | 1.667 / 1.5 с | — |
| `HeroAttack_Attack_Friendly` / `Opponent` | 1.5 с | — |
| `HeroAttack_Idle_Friendly` | 1.4 с | — |
| `GameStart_HeroSocketIn_player` | 1.533 с (30 к/с) | — |

**Тайминги атаки — данные**, а не код. Префабы:

- `AttackSpellController_Battlegrounds_Minion` (`essential_base_global-prefab-0`, 4883322673505196498);
- `AttackSpellController_Battlegrounds_Hero` (`initial_bgs_global-7d7ed54d-prefab-0`, 1772630574282944312);
- выбор между ними — код `TB_BaconShop`.

| Параметр | Значение |
|---|---|
| `m_AllyInfo.m_MoveToTargetDuration` | 0.12 с, easing 21 = `linear` |
| `m_HeroInfo` | к цели 0.12 с linear; разворот к цели 0.3 с linear; возврат 0.88 с, easing 16 = `easeOutExpo`; разворот назад 0.3 с linear |
| `m_ImpactStagingPoint` | 1.0 |
| `m_SourceImpactOffset` | −0.25 |
| Удар существа ПС | `FX_Ally_Attack_Impact_Battlegrounds_PREFAB.prefab:c5edc82f…` |
| Спелл атаки | `Card_Play_Ally_Friendly_Attack` (5094353006593598466), класс `ActorAttackSpell` |

Состояния спелла атаки (`SpellState`):

- BIRTH — клип `AllyInPlay_ReadyAttack` на актёре + `…BIRTH_AnimEvents` (конец на 0.533 с);
- ACTION — сам выпад (код ниже) + частицы пыли и камней;
- CANCEL / DEATH — `AllyInPlay_FinishAttack`.

Код (`AttackSpellController`) задаёт порядок и геометрию:

- точка удара — доля пути к цели с учётом `m_ImpactStagingPoint` и `m_SourceImpactOffset`;
- ожидание неистовства ветра `WINDFURY_REMINDER_WAIT_SEC` = 1.2 с;
- запасной таймер состояния `ATTACK_STATE_FALLBACK_SEC` = 1 с;
- `PROPOSED_ATTACK_IMPACT_POINT_SCALAR` = 0.5;
- в одной ветке спеллу задаётся скорость анимации 2×.

**FSM PlayMaker — данные, раскодированы.** Параметры действий лежат в `actionData.byteData`: значение, затем флаг
«переменная» и имя переменной. Типы: 15 — FsmFloat, 28 — FsmVector3, 17 — FsmBool, 7 — enum. Скрипт —
`scripts\fsm_dump.py`. Примеры:

- **Провокация, появление** (State 6): `SetScale` 0.1 → `iTweenScaleTo` (0.9776, 0.9776, 0.9776) за 0.4 с, easing 30 =
  `easeOutElastic`; `iTweenFadeTo` α 1 за 0.01 с; подсветка 0.8 с. Отсюда масштаб щита в покое — 0.9776; так он и
  нарисован.
- **Божественный щит**: появление — `iTweenScaleTo` (1, 1, 1) за 0.5 с `easeOutElastic`, цвет 0.3 с linear, затем 1.0 с
  `easeOutQuad`; разрушение — `iTweenScaleTo` 0.6 с `easeInQuad` + цвет 0.6 с; Idle State ждёт 0.6 с.

**Mecanim** — Animator с контроллерами, клипы в виде muscle clip; читаются UnityPy, но их надо раскодировать
(streamed/dense/constant). Используют: Торет-щит, перерождение, `Bacon_Leaderboard_Frame_glow`, часть эффектов скинов.

**Только в коде:**

- раскладка слотов, руки и таблицы лидеров (раздел 2);
- переходы между зонами — iTween, 1 с, `easeOutExpo`;
- выбор спелла по тегам сущности (TAUNT, DIVINE_SHIELD, REBORN, POISONOUS, VENOMOUS, WINDFURY…);
- переключение премиум-материалов;
- показ щита уровня;
- цвет цифр;
- тряска стола (`MinionShake`, события `ShakeAllMinionsRandomLarge`);
- проектор теней;
- смена эмбиента таверна ↔ бой (числа 0.5/0.25 — данные, логика — код);
- последовательность хода боя.

## 5. id карты → портрет

Цепочка проверена на `BGS_004`, `TB_BaconUps_079`, `BG34_110/_G/_140/_142`, `TB_BaconShop_HERO_01`, `TB_BaconShopBob`,
кнопках и силе героя (`scripts\carddef.py <cardId>`):

1. `asset_manifest.unity3d` → MonoBehaviour `cards_map`: 36 785 пар `cardId → "<Имя>.prefab:<guid>"`.
2. `base_assets_catalog`: guid → бандл `carddef_base_global-*-prefab-*`; `m_Container[guid]` → GameObject `<cardId>`.
3. MonoBehaviour `CardDef`: `m_PortraitTexturePath` = `"<Текстура>.tif:<guid>"` → каталог → `cardtexture_base_global-*-texture-*`
   → Texture2D.
   - Пример: `BGS_004` → `BG34-106_M` (512×512, `cardtexture_base_global-48ae08f3-texture-19`, 8501171142098989531).
4. Прочие поля `CardDef`: `m_GoldenPortraitMaterialPath` и `m_GoldenUberShaderAnimationPath` (анимированное золото в
   `portpremium_*`), `m_EnchantmentPortraitPath`, `m_HistoryTile*`, `m_LeaderboardTileFullPortraitPath`,
   `m_FrameMeshOverride` (своя рамка героя), `m_Custom*SpellPath` (свои призыв/смерть/появление).

Золото в ПС:

- 1286 карт `*_G` и часть `TB_BaconUps_*` имеют свой CardDef;
- у проверенных (`TB_BaconUps_079`, `BG34_110_G`) портрет **тот же**, что у обычной карты, и золотого
  материала нет — «золото» на столе ПС = золотая рамка и серебряные кристаллы;
- у кнопки `TB_BaconShopTechUp02` есть `m_GoldenUberShaderAnimationPath` (`LOOT_333_PremiumCard`) — анимированные
  золотые портреты в клиенте существуют, но к существам ПС, по проверенным картам, не привязаны.

## 6. Шейдеры: что делают и как повторить в three.js

Все шейдеры — URP, только DX11 (platform 4), без текста HLSL. Формулы ниже сняты с дизассемблированного DXBC;
L — освещение, `amb` — эмбиент, `light` — цвет основного света × интенсивность.

Главный вывод про освещение: HS не «полностью неосвещённый».

- **Доска (`Hero/Diffuse/*`)** — ламбертова: tex × (light × N·L + Σ точечные/прожекторы + amb). Эмбиент берётся из SH L0
  с явным переводом linear→sRGB; по сути это `m_AmbientColor` доски.
- **Карты (`Custom/Card/*`, кристаллы)** — без N·L: L = mix(цвет вершины, amb + light, `_LightingBlend`); у материалов
  `_LightingBlend` = 1.
- В таверне это даёт L ≈ (1.10, 0.98, 0.91): рамки и кристаллы слегка теплеют, а портрет за счёт
  min(c, (c + 0.15)·L) остаётся равен текстуре.
- Конвейер — гамма: в three.js `outputColorSpace = Linear`, у текстур `NoColorSpace`. Ось Z в корне зеркалится:
  Unity левосторонняя.

| Шейдер | Где | Формула пикселя | Смешивание |
|---|---|---|---|
| `Hero/Diffuse/Diffuse` | поле, рамка, лотки, рамка лидеров | tex·(light·sat(N·L) + Σпрож. + amb) | непрозрачный, ZTest LEqual, Cull Back |
| `Hero/Diffuse/DiffuseColor` | углы, `Anomalies_Atlas_Mat` | то же · `_Color` | непрозрачный |
| `Hero/Diffuse/Diffuse Render Late Split` | `TableTop-DAL` | lerp(`_TopTex`, `_BotTex`, sat((z + `_MiddleValue` + `_BlendWidthValue`)/(2·bw))) · L | непрозрачный |
| `… Split Mask` | `NCE_GameplayArea` | lerp(base, `_EnemyTex`, `_EnemyMaskTex`.x), затем lerp к `_FriendlyTex` по `_FriendlyMaskTex`.y; L; маски по умолчанию чёрные | непрозрачный |
| `Hero/Diffuse/DiffuseBlend2` | бой: поле и рамка | не разобран; нарисован как Diffuse по `_MainTex` | — |
| `Hero/Multiply/Multiply` | тени рамок | out = tex.rgb + цветВершины·`_Color`·(1 + `_LightingBlend`·(amb + light − 1)) | DstColor · Zero (умножение), ZWrite off |
| `Custom/Card/UnlitTexture` | рамка существа, щит провокации, рамки героев | tex·L | непрозрачный, Cull Off |
| `Custom/Card/UnlitTextureReflection` | золотая рамка | sat(tex + 0.5·`_SpecTex`·`_ReflTex`(uv = 2·0.07·(мир.xz − uv.x·0.3·N.xz) + t·`_ReflectionRotation`)·`_ReflectionIntensity`)·L | непрозрачный |
| `Custom/Card/Unlit_Desaturate_2Texture2uv` | портрет существа и героя | c = lerp(tex, tex·s2, s2.a), s2 = `_SecondTex`(uv2)·`_SecondTint`·`_BlendIntensity`; обесцвечивание (лум. 0.3/0.59/0.11) по `_Desaturate`, к `_AvgLum` по `_Contrast`; min(c, (c + 0.15)·L·`_Color`)·`_Intensity`. Смерть и «устал» анимируют эти параметры | непрозрачный |
| `Custom/Card/Unlit_Portrait` | портреты кнопок и силы героя | как выше, без обесцвечивания | непрозрачный |
| `Custom/Card/Diffuse` | рамка силы героя | ламбертова, как `Hero/Diffuse` | непрозрачный |
| `Hero/Diffuse/DiffuseAlphaMaskScroller` | кристаллы атаки и здоровья | (tex.rgb + scroll.r·`_TintColor`·tex.a·1.5·`_Intensity`)·`_tint`·L·`_Color`; UV прокрутки = uv·scale + время·(`_XSpeed`, `_YSpeed`) | непрозрачный |
| `Hero/Unlit/Unlit_Texture` | рамка кнопки | tex·L | непрозрачный |
| `Hero/Unlit/Unlit_TransparentColor` | божественный щит | tex·`_Color` | SrcAlpha · OneMinusSrcAlpha |
| `Hero/AddMultiply/AddMultiplyFXScrolling` | божественный щит | база·`_Color`·прокручиваемая FX-текстура·`_Intensity` (точное значение cb для альфы — допущение) + проход GlowTransparent | One · OneMinusSrcAlpha, затем One · One |
| `Hero/Additive/Additive` | свечение щита | tex·`_TintColor`·2 (допущение) | аддитивное |
| `Effects/FX_Transparent_ColorAsAlpha` | тень героя | rgb = tex·`_Color`·`_Intensity`; α = лум.(tex)·`_AlphaIntensity`·`_Intensity` | One · OneMinusSrcAlpha |

Порядок отрисовки — очереди Unity: 2000 непрозрачные, 3000 прозрачные, `SetRenderQue` у частей поля; Z-тест
LEqual. Выборка с mip-bias (`sample_b`) — для точности пикселей стоит повторить и его. Своих шейдеров P4 нужно около
15–20 семейств на стол и актёров; эффекты ключевых слов и скинов добавят ещё. Полную опись шейдеров по всем
ключам пакета даст P2b: его экспорт уже пишет имя шейдера каждого материала.

## 7. Что брать в P2b и P4

- **Рабочий прототип экспорта** — `research-3d\scripts\scene_export.py` + `make_tavern_spec.py`/`make_combat_spec.py`.
  - Вход: префабы с переопределениями (корень, родитель + локальный сдвиг, портрет, премиум, масштаб/видимость из FSM,
    исключения, подписи UberText).
  - Выход: `scene.json` (узлы с мировыми матрицами Unity, материалы с шейдером, текстурами по слотам, `_ST`,
    float/color и очередью; подписи) + `mesh\*.bin` (позиции, нормали, uv0/uv1, цвета, индексы подмешей) + `tex\*.png`.
  - Таверна: 60 узлов, 37 мешей, 46 материалов, 42 текстуры, 5.9 МБ PNG без сжатия; бой — 5.1 МБ.
  - P2b переносит это в `pipeline/hp_assets/scene/` и пишет GLB или этот JSON: шейдеры свои, поэтому glTF-материалы
    почти ничего не дают — материал лучше хранить как «имя шейдера + параметры».
- **Просмотрщик** — `research-3d\render\view.js` (three.js 0.171.0): шейдеры из раздела 6, зеркалирование Z, камера из
  кватерниона Unity, подписи. Это стартовая точка для `packages/player/src/scene/view/*` в P4.
- **Экспортировать актёров шаблонами один раз**: `Card_Play_Ally`, `Card_Play_Bacon_Hero`, `Card_Play_Guide`,
  `Card_Play_GameModeButton`, `Card_Play_HeroPower`, рамки, спеллы из таблицы; портреты — отдельными текстурами по
  CardDef. Ставит их плеер: слоты по формуле `ZonePlay`, зоны — из `layout`.
- **Клипы** — экспортировать ключи с касательными: `inSlope`/`outSlope`/`weightedMode`. В `out\anim` сейчас только
  время и значение, этого мало для эрмитовой интерполяции Unity. Нужны клипы существа, героя и атаки (раздел 4) +
  легаси-клипы спеллов.
- **FSM** — экспортировать параметры действий по состояниям (Birth/Idle/Death) для спеллов ключевых слов: длительности,
  easing, целевые масштабы, видимость. Плееру понадобятся только используемые типы действий: `SetScale`, `iTweenScaleTo`,
  `iTweenFadeTo`, `SetVisibility`, `EaseColor`, `AnimationPlaythrough`, `Wait`…
- **Слой раскладки** (JSON): камера; зоны (мировая позиция, масштаб, размер коллайдера, `m_MaxSlots`); кости выбора;
  константы руки и таблицы лидеров из кода (раздел 2) — константами в `layout.ts` с пометкой «код клиента 37.2».
- **Для AC25** опорные пиксели готовы (`out\zones_px.json`); они пересчитываются при смене размера окна.

## 8. Чем рендер отличается от игры (честно)

1. **Свет.** Эмбиент и основной свет — константы из `BaconBoard` (0.80, 0.68, 0.61) + 0.3 по направлению света.
   Перевод SH и гамма-конвейер — допущение; его надо сверить пиксель в пиксель со снимком игры. Прожекторы героев
   (`Spotlight`, интенсивность 2, дальность 13.3, 62°) и прочие точечные источники **не нарисованы** — в игре стол под
   героями заметно светлее.
2. **Тени.** Проектор теней под существами (`ProjectedShadow`, код) отсутствует — в игре под каждым существом мягкое
   пятно. Тени от направленного света (shadow map, сила 0.635) не рисуются. Нарисована только сеточная тень героя.
3. **Эффекты во времени заморожены на t = 0:** блеск кристаллов, отражение золотой рамки, прокрутка FX божественного
   щита. Анимированные части спеллов (блик щита провокации, кольца свечения) выключены. **Частицы не рисуются вовсе**
   (искры, пыль, мотыльки щита, туман углов).
4. **Цифры** — холст с `Belwe_Outline` и обводкой; кегль, толщина обводки и положение подобраны на глаз. Настоящий
   `UberText` строит меш текста со своей обводкой. Шрифт извлечён в `research-3d\out\cache\` только для этого кадра
   и не раздаётся.
5. **Не хватает элементов стола** (их создаёт код по данным игры):
   - 8 плиток таблицы лидеров (рамка пустая);
   - монеты золота (`ManaCrystalMgr`), уровень таверны;
   - кнопка хода / «готов» и таймер (чёрное гнездо справа);
   - карты в руке;
   - щиты уровня на существах Боба (`TierShield`).
6. **Шейдеры-допущения:** `Hero/Diffuse/DiffuseBlend2` (бой — нарисован без второй текстуры),
   `Hero/AddMultiply/AddMultiplyFXScrolling` и `Hero/Additive/Additive` (часть констант угадана). На `combat.png` в
   правом нижнем углу тёмное пятно — объект угла в позе префаба; не разбирался.
7. **Поза спеллов** выставлена вручную по раскодированным значениям FSM (щит 0.9776, щит-корень 1.0); Mecanim-варианты
   (Торет, перерождение) не вычислялись.
8. **Сглаживание и фильтрация:** MSAA Chromium/SwiftShader вместо MSAA Unity; mip-bias и анизотропия — приблизительно.
9. **Сравнения с записью игры ещё нет** (AC25 открыт): нет видео/скриншота настоящей игры. Сравнение выше — по памяти о
   том, как выглядит ПС: раскладка, Боб сверху, кнопки по бокам, наш ряд ниже ряда Боба, сила героя справа от героя,
   рамка лидеров слева совпадают; цвета и тепло картинки — правдоподобны, но не измерены.

**До «точь-в-точь» не хватает** (это объём работ, а не отсутствие данных):

- **среда частиц** по сериализованным модулям `ParticleSystem` — самый большой кусок;
- **раскодирование Mecanim-клипов**;
- **интерпретатор используемых действий PlayMaker**;
- **полный набор шейдеров** эффектов;
- **меш-текст UberText**;
- **проектор теней** и **точечный свет** героев;
- **Timeline** (`PlayableDirector`) у части эффектов;
- **полноэкранные эффекты камеры** (`FullScreenEffects`, `ScreenEffectsRender` на `Main Camera`: затемнение и размытие
  при выборе) — не разбирались;
- **запись настоящей игры** для калибровки (AC25).

Мерило AC25 (центры ≤ 1 % ширины, размеры ≤ 2 %, длительности ±10 %) по раскладке и таймингам достижимо уже на этих
данных. Пиксельное совпадение эффектов — нет, пока нет частиц и FSM.

## 9. Файлы

- Отчёт: `D:\HeartLens-main\reference\tasks\TASK-2026-12-05-web-replay-player\research-3d.md`.
- Картинки: `research-3d\tavern.png`, `tavern_2x.png`, `combat.png`, `minions_closeup.png`, `tavern_board_only.png`.
- Скрипты (`research-3d\scripts\`):

  | Скрипт | Что делает |
  |---|---|
  | `hs.py` | загрузка, резолвер, генератор typetree |
  | `cab_index.py` | индекс CAB → бандл |
  | `prefab_index.py` | индекс префабов (под мьютексом) |
  | `catalog.py`, `guid_obj.py` | guid → бандл → объект |
  | `prefab_tree.py` | дерево префаба с полями компонентов |
  | `carddef.py` | id карты → портрет |
  | `scene_export.py`, `make_tavern_spec.py`, `make_combat_spec.py` | экспорт сцены |
  | `shader_info.py`, `dxbc_dump.py` | свойства и пассы шейдеров, дизассемблер |
  | `anim_info.py` | клипы |
  | `fsm_dump.py` | параметры PlayMaker |
  | `project_zones.py` | пиксели зон |
  | `run_locked.ps1` | запуск под мьютексом с проверкой процессов игры |

- Рендер: `research-3d\render\` — `view.html`, `view.js`, `shot.mjs`; `npm install` ставит three 0.171.0 и
  playwright-core 1.52.0, Chromium берётся из `%LOCALAPPDATA%\ms-playwright\chromium-1255`. Запуск:
  `node shot.mjs tavern_full out\x.png [w h]`.
- Данные (`research-3d\out\`): `cab_index.json`, `catalog.json`, `prefab_index.csv`, `prefabs\*.json|txt` (деревья и поля),
  `shaders\*.json` (свойства и пассы), `anim\essential_ally.json`, `zones_px.json`, `scenes\{tavern,tavern_full,combat,minion}\`
  (выгрузка клиента), `cache\` (шрифт). Всё это — файлы клиента или производные от них: только в папке задачи, не в git.
- Повтор с нуля:
  1. `run_locked.ps1 python -I scripts\cab_index.py D:\Hearthstone\Data\Win out\cab_index.json`;
  2. `python -I scripts\catalog.py <guid>` — создаёт `out\catalog.json`;
  3. `python scripts\make_tavern_spec.py` и `python -I scripts\scene_export.py out\scenes\tavern_full_spec.json out\scenes\tavern_full`;
  4. `node render\shot.mjs tavern_full out\tavern.png`.

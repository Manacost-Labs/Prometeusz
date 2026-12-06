# Источники эффектов в клиенте 37.2.0.258741 для «точь-в-точь»

Дата: 2026-12-06. Только чтение: `.cache/index-37.2.0.258741.csv`, `cabs-*.json`, пакет `37.2.0.258741/scene/*`,
`research-3d/out/*` (prefab_index.csv, дампы префабов). Клиент `D:\Hearthstone` не открывался, поэтому **состав
невыгруженных префабов (сколько в них ParticleSystem) не подтверждён**: для них известны имя, бандл, path_id и число
прямых детей корня (`children=N` из индекса).

**Обозначения.**
- Бандлы без `.unity3d`: `ess0` = `essential_base_global-prefab-0`; `ib2ebe-N` = `initial_base_global-2ebe64b8-prefab-N`;
  `ib6419-N` = `initial_base_global-64194cb9-prefab-N`; `bgs6419-0` = `initial_bgs_global-64194cb9-prefab-0`;
  `bgs9f49-N` = `initial_bgs_global-9f496f52-prefab-N`; `bgsbc0e-N` = `initial_bgs_global-bc0e3c3d-prefab-N`.
- `pid` — path_id корневого GameObject префаба (`research-3d/out/prefab_index.csv`); `T:` — path_id корневого Transform
  (строка `Prefab` в `index-*.csv`, когда GameObject не известен). У Mesh/Material/Texture2D — path_id из индекса.
- «Выгружено»: **scene** — меши, материалы, клипы, FSM есть в пакете; **ps** — только путь в `particles`;
  **anim** — только имя контроллера в `animators`; **нет** — в пакете ничего.
- Работа: **PS** — экспорт модулей `ParticleSystem` + `ParticleSystemRenderer` и среда частиц в плеере; **Mecanim** —
  AnimatorController + раскодирование клипов; **+scene** — добавить префаб в `scene.toml` (экспортёр уже умеет);
  **код** — логика только в коде клиента. Размер: S ≤ дня, M — несколько дней, L — неделя и больше.

## 1. Атака существа

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Подъём, выпад, отдача, возврат | клипы `AllyInPlay_ReadyAttack` 0.25 с, `AllyAttack_IMPACT_Hit` 0.483 с, `AllyInPlay_FinishAttack` 0.3 с; `SpellState` BIRTH/ACTION/CANCEL/DEATH спелла атаки; тайминги `AttackSpellController_Battlegrounds_Minion` | scene + layout.attack | — | — |
| Удар в точке контакта | Prefab `FX_Ally_Attack_Impact_Battlegrounds_PREFAB`, bgs6419-0, pid -2455945495305353538 (guid c5edc82f…, 4 детей). По урону (`m_ImpactDefHandles`): 0–4 `…_Small_PREFAB` pid 3780797244368086943; 5–19 обычный; 20–29 `…_Large_PREFAB` pid 6406393087406598494; 30+ `…_Mega_PREFAB` pid -7122226416333530494 | таблица — да (layout.attack); префабы — нет | +scene, PS; состав не подтверждён | M |
| Пыль, камни, шлейф выпада | `Card_Play_Ally_Friendly_Attack`, ess0, pid 5094353006593598466: PS `FX_Dust1_new`, `FX_RockKickup1_new`, `FXContainer/FX_motionTrail_new` (компоненты `PlayNewParticles`, у пыли `ParticlePlaybackSpeed`). Запуск — события клипов `AllyAttack_FXDust1`, `AllyAttack_FXRock1`, `AllyAttack_Freindly_DEATH`, `AllyAttack_DEATH_FXDust1` (только события, без кривых). Соперник — `Card_Play_Ally_Opponent_Attack`, ess0, pid 4759000929444642449, те же 3 PS | ps (3 + 3) | PS + поля `PlayNewParticles`, вызов по событию клипа | M |

## 2. Сплат урона

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| **Жёлтая звезда** | `Card_Play_Ally_DamageSplat`, ess0, pid 295502034053675877, узел `BloodSplat_mesh` (меш `WeldSparkQuad`, масштаб 14.49), материал `BloodSplatYellow` (`Hero/Unlit/Unlit_TransparentColor`), текстура `BloodSplatA` 512², `essential_base_global-texture-1`, -3106733905257944791 | scene | анимация — код `DamageSplatSpell` (FSM и клипа нет) | S |
| **Красная капля** | тот же префаб, узел `BloodSplatB_mesh`, материал `BloodSplatB`, текстура `BloodSplatB`, `essential_base_global-texture-2`, 6932883035573441133 | scene | какой узел включать — код `DamageSplatSpell`, не подтверждено. На видео (231.9–232.6 с) по герою — жёлтая звезда | S |
| Варианты | `BloodSplatCrit_mesh` (`BloodSplatC`, красно-жёлтая звезда), `PoisonSplat_mesh` + `Skull_mesh` (`BloodSplatP`, `SkullA`), `BloodSplatResilient_mesh` (`BloodSplatR`), `HealSplat_mesh` (`HealSplatA`) | scene | — | — |
| Цифра | `DamageText` (`UberText`: `Belwe_Outline`, кегль 70, CharacterSize 7.79, обводка 3.09, чёрная) | scene (поля) | меш-текст UberText | M |
| Урон герою ПС | `Card_Play_BG_Hero_DamageSplat`, ib2ebe-4, pid -2806887341878128967, 6 детей; общий `Card_Play_Hero_DamageSplat`, ess0, pid -6173526402183834210. Материалы-кандидаты `BloodSplatPlayer` 7180599845625599265 и `BloodSplatRed` 4715263579434242831 (`initial_base_global-75c96a85-material-5`) | нет | +scene; состав не подтверждён | S |

## 3. Смерть существа

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Потемнение и дрожь | FSM `Card_Play_Ally_Death`, состояние `Birth Animate`: `AnimationPlaythroughAction` → клип `AllyInPlay_Death` 0.333 с (`_Color`, `_Fade` портрета и кристаллов), `iTweenShakePosition` (0.1, 0, 0.1) 0.5 с | scene (клип + fsm) | — | — |
| Материал портрета при смерти | FSM `Birth State`: `SetMaterial` → `essential_base_global-material-0:GenFX_Card_InPlay-AllyPortrait_Death`, затем `SetMaterialTexture _MainTex` = портрет | только ссылка в fsm.json, материала в пуле нет | выгрузить материалы, на которые ссылается FSM | S |
| Обломки рамки, пыль, газ | `Card_Play_Ally_Death`, ess0, pid 5210564580019615545, 11 PS под `GameObjectContainer/FX_Debris_Generic1`: сам `FX_Debris_Generic1`, `FX_Debris_frame1` и `FX_Debris_frame2` (+ `FX_SubEmitDustFrm` у каждого), `FX_Debris_Generic2` (+ `FX_SubEmitDustFrm`), `FX_GasRelease1`, `FX_RockEmitter` (+ `SubEmitter`), `FX_SubEmitDust`. `PremiumMaterialSwitcher` ×4 (золотые обломки). Запуск — `ParticlePlayAction` с детьми; `FX_CollisionPlaneLocation1` уезжает `iTweenMoveTo` (0, −1, 0) за 1.5 с | ps (11) | PS: **sub-emitters, коллизия с плоскостью, меш-частицы** | L |
| Череп смерти | `Card_Play_Ally_DeathSplat`, ess0, pid -2098825116117120534: `DeathSplat_mesh`, материал `DeathSplatSkull` ← `SkullA` | scene | — | S |
| Смерть без трупа | `Card_Play_Ally_Death_Corpseless`, ess0, pid 7391538921529585014 | нет | используется ли в ПС — не подтверждено | — |

## 4. Божественный щит

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Щит в покое и появление | `Card_Play_Ally_DivineShield`, ib2ebe-4, pid -6661923911319116128: `RegularDivineShield_Root/DivineShield_card{1,2,3Glow}_mesh`; FSM `State 1`: `iTweenScaleTo` 1 за 0.5 с (`easeOutElastic`), `EaseColor` | scene + fsm | шейдеры `AddMultiplyFXScrolling`/`Additive` (P4) | — |
| Лопание | FSM `State 3`: `SetVisibility` ×3, `ParticlePlayAction` `FX_DivineShards` с детьми (→ `FX_DivineShards/FX_Pop`), `Wait`; `Death`: `iTweenScaleTo` 0.6 с (`easeInQuad`) + `EaseColor` | fsm — да; 2 PS — ps | PS (2) | M |
| Вариант Торета | `TorethDivineShieldRoot`: 18 PS (`PS_Flare`, `PS_Motes`, `PS_Backer`, `PS_Smoke`, `PS_Shards_Burst`, `PS_Shards_Consistent`, `PS_Flare_Break`…); Animator `EDRFX_Toreth_DivineShield_AnimRoot` ×2 и `…_Cracks_AnimRoot` (состояния `Toreth_DivineShield_Start`, `…_Damaged`, `…_Damaged2`, `…_Death`, `CracksStart_1Damage`…) | ps + anim | Mecanim + PS; только при Торете | L |

## 5. Ключевые слова

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Предсмертный хрип, idle | `Card_Play_Ally_DeathRattle_Idle`, ib2ebe-4, pid 4070505922543641971: `DeathRattleSkull` (меш `DeathRattleSkull_mesh`, `GenFX_Deathrattle_Skull`, `Hero/Unlit/Unlit_TextureColor`); FSM `Birth State` → `SetVisibility` | scene + fsm | — | — |
| Срабатывание хрипа | `Card_Play_Ally_DeathRattle_Death` (SpellType 35), ib2ebe-4, pid -7585169734477367138 | нет | +scene; состав не подтверждён | S–M |
| Срабатывание (общее) | `Card_Play_Ally_Trigger_Quick` (типы 4, 142, 198), ess0, pid -8467600914462350733 | нет | +scene | S–M |
| Перерождение | `Card_Play_Ally_Reborn`, ib2ebe-4, pid 8235731981478087976: два контейнера (`GameObjectContainer`, `… (1)`), меши `mesh_EdgeGlow`, `mesh_Fragment_*`. Движение — Animator `FX_Reborn` (префаб `FX_Reborn`, `initial_base_global-1fbc9c0f-prefab-14`, pid -5003199022151362846), состояния `Reborn_Idle`, `Reborn_Birth`, `Reborn_Death`; PS `Shatter/FX_Birth_Motes`, `Shatter/FX_Death_Motes` в каждом контейнере | scene (меши) + fsm + anim + ps (4) | **Mecanim** (без него эффект не играет), PS 2 | M–L |
| Яд (Poisonous) | `Card_Play_Ally_Poisonous_Quick`, ib2ebe-4, pid -3961777906686724556: `PoisonousModel` (`DiffuseAlphaMaskScroller` + `Bubbles`); `ActionState`: PS `FX_StarBurst`, `Wait` 0.2 | scene + fsm + ps (1) | PS 1 | S |
| Ядовитость (Venomous) | `Card_Play_Ally_Venomous_Quick`, ib2ebe-5, pid -2245380741598201273: `VenomousModel`; `ActionState`: `iTweenShakePosition` + `CreateObject` → `FX_PoisonBottle_Break` (`initial_base_global-41caf0cf-prefab-6`, pid -268491214271449940) | scene + fsm; разбитая бутылка — нет | выгрузить префаб по ссылке `CreateObject`; PS в нём не подтверждены | M |
| Неистовство ветра, idle | `Card_Play_Ally_WindFury_Idle`, ib2ebe-5, pid -2865523332542642704: `WindCurl3`, `WindCurl3b`; клипы `FX_WindFuryCurlsIdle` 2.6 с, `…Idle2` 3.0 с (`_UScroll`, `_Color`, тайлинг) | scene + clips | — | — |
| Неистовство ветра, всплеск | `Card_Play_Ally_WindFury_Burst`, ib2ebe-5, pid -3943543702449272638: клип `FX_WindFuryCurlsBurst` 1.667 с + PS `WindCurlsRoot/FX_Motes1` | scene + ps (1) | PS 1 | S |
| Провокация | `Card_Play_Ally_Taunt`, ess0, pid 4450909134831995449 (+ `_Premium`): щит; разрушение — `Taunt_Shield_Death2` (12 осколков, клип `Take_001` 1.5 с); PS `FX_SparkBurst`, `FX_GlintFlare` | scene + fsm + ps (2 + 2) | PS 2 | S |
| Маскировка | `Card_Play_Ally_Stealth`, ib2ebe-4, pid -3407822148486129470: `Stealth` (`Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll`), `Stealth_InnerShadow` (`Hero/Multiply/Multiply_AlphaFade`); FSM: `Idle` → `SetMaterialFloat _Seed`, `Fade` → `iTweenFadeTo` 0.5 с | scene + fsm | 2 шейдера (P4) | S |
| Заморозка существа | `Card_Play_Ally_Frozen`, ess0, pid 8559689017633789100: `Frozen_mesh` (`GenFX_Frozen-mat_frozenq`, `Custom/Card/UnlitTextureTint` ← `GenFX_AllyInPlayFrozen_D`), `Frozen_Frost` (`FrozenFrost_D`), `InPlay_AllyInnerDisk`; PS `FX_Mist_new` (idle), `FX_Shatter` + `FX_Mist_burst` (таяние, состояние `Death`) | scene + fsm + ps (3) | PS 3; лёд без частиц уже рисуется | S–M |

## 6. Призыв и появление

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Падение на стол | `Card_Play_Ally_SummonIn`, ess0, pid -7134822941844890496: FSM `BIRTH` → клип `AllyInPlaySpawn` 0.483 с + PS `FX_EdgeMotes`; затем PS `FX_Dust1_new`, `FX_EdgeLandMotes`, `Wait` 2.0 | scene + clip + fsm, ps (3) | PS 3 | M |
| То же, золотое | `Card_Play_Ally_SummonIn_Premium`, ib2ebe-4, pid -5675678249532278539: PS `FX_EdgeMotes`, `FX_EdgeLandMotes`, `FX_Dust` | ps (3) | PS 3 (те же модули) | S |
| Свечение призванного | `Card_Play_Ally_Spawn_Minion`, ess0, pid -7906393475875793379: `SummonMinion_quad` (`GenFX_AllyInPlay_SummonGlow_Lrg`, `Hero/Additive/Additive`); клипы `…GlowFadeIn` 0.683 с, `…GlowFadeOut` 0.35 с | scene + clips | — | — |
| `Actor_Summon_In` | клип 1.167 с, только событие `OnSpellStateFinished` | clips | — | — |
| Призыв у соперника и Боба | `Card_Play_Ally_SummonIn_Opponent` (типы 42, 68–72, 190–192), ess0, pid -5504954194274176513; `Card_Play_Ally_Spawn_Minion_Opponent`, ib2ebe-4, pid 510435917143766593 | нет | +scene | S |
| FX портрета актёра | `Card_Play_Ally/CardStateMgr/PortraitTransformFX`: PS `FX_EdgeMotes`, `FX_Evaporate` (то же в `_Premium`) | ps (2 + 2) | PS | S |

## 7. Золотое существо

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Рамка с отражением | `Card_Play_Ally_Premium` (`cardasset_base_global-2ebe64b8-prefab-0`, T: -4510831523721694292), материал `GenFX_Card_InPlay_AllyFrame_Premium InPlay` (`Custom/Card/UnlitTextureReflection`: `_MainTex` = `GenFX_Card_Inhand_Premium`, `_SpecTex` = `…_Spec`, `_ReflTex` = `GenFX_clouds7`) | scene (`actors["minion.premium"]`) | время в шейдере (P4) | S |
| Блики | `RootObject/Glints/FX_Glint1`, `FX_Glint2` (`WeldSparkQuad`, `FX_FlareGold3` ← `Flare_Gold3`, `Additive`); клип `AllyInPlay_GlintIdle` 2.167 с; компонент `RandomPlayAnimation` | scene + clip; поля `RandomPlayAnimation` — нет | выгрузить поля (паузы между бликами — код) | S |
| Анимированные золотые портреты | `CardDef.m_GoldenUberShaderAnimationPath` → бандлы `portpremium_base_global-*` (459 в `cabs-*.json`; в `index-*.csv` их нет) | нет | у проверенных карт ПС такого материала нет (R3D §5); не подтверждено | L или не нужно |

## 8. Герой: атака, урон в конце боя, смерть

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Выпад героя | клипы `HeroAttack_Birth/Attack/Idle/Cancel_Friendly` и `_Opponent` (1.4–1.667 с); `AttackSpellController_Battlegrounds_Hero`, `initial_bgs_global-7d7ed54d-prefab-0`, pid 1772630574282944312 | scene + layout.attack | — | — |
| Импакт героя по урону | 0–4 `ReuseFX_Ally_Attack_Impact_Small_PREFAB`, ess0, pid 1757102634564734575; 5–14 `FX_Ally_Attack_Impact_PREFAB`, ess0, pid 3869678115142901301; 15–24 `…_Large_PREFAB`, ib6419-1, pid 8924408865758708385; 25+ `…_Mega_PREFAB`, ess0, pid -2461700359182560630 | таблица — да; префабы — нет | +scene, PS | M |
| **Большой взрыв по герою в конце боя** | «Удар» (финишер) ПС: по умолчанию `BGFinisher_Default_Spell`, bgsbc0e-0, pid -5560212936049320916, и `BGFinisher_Default_Opponent_Spell`, pid -9050457489589646984. Косметика: ~36 семейств (`AstralComet`, `EternalNight`, `FireFestival`, `LokholarIce`, `Onyxia`, `ZapBoom`, `Scholomance`, `MurderMystery`, `SunkenCity`, `NobleGarden`, `MusicFestival`, `CATAFX_Cataclysm`, `BGSFX_WarWithin`…), в каждом Small/Large/Warmup/Missile/Impact/Superspell. Ещё `Bacon_EndRound_BuffHeroAttack_Impact_Variable`, ib6419-0, pid -4680992964629498254, и `BGSFX_*_EndRound_HeroImpact`. Выбор финишера — DBF и код (не подтверждено) | нет | +scene, PS, возможно Timeline | L |
| Урон герою | см. п. 2 (`Card_Play_BG_Hero_DamageSplat`) | нет | — | S |
| Трещины при смерти | `Card_Play_Bacon_Hero/RootObject/Mesh/Graveyard_Cracks`: меш `DungeonCrawl_Boss_Cracks`, материал `GenFX_AdventureDungeonCrawl_Graveyard_Boss_Cracks` (`Hero/AddMultiply/AddMultiply`), текстура 1024², `essential_base_global-texture-2`, -7572327449320247573; компонент `Flipbook`. Клип `AllyDefeat_Desat` обесцвечивает портрет и включает трещины | scene (узел скрыт), clip; поля `Flipbook` — нет | добавить `Flipbook` в классы с полями; листание — код | S |
| Взрыв при смерти героя | `Card_Play_Hero_EndGame_Lose_Impact`, ess0, pid -4258097398665201225 (10 детей); `Card_Play_Hero_EndGame_Lose`, ib2ebe-5, pid 4055922337529320979; победа `Card_Play_Hero_EndGame_Win`, ess0, pid -3015818167491483900; кратеры `EndGameCraterOpponent_mesh`, `EndGameCraterPlayer_mesh` (`essential_base_global-mesh-0`) | нет | +scene, PS (не подтверждено) | L |
| «Арка/дверь» на месте героя | ниша героя в скине доски: в `Default_C_Board` — `HeroTray` (материал `Default_T_HeroTray_Material`) и `Board_BRM/Default_Enemy_Tray/EnemyTrayCombat`; у косметических досок свои (`MagicalGuardian_HeroTray`/`_EnemyTray`, `NomiKitchen_1_HeroTray`, `NomisKitchen_EnemyTray`, `Murloc_1C_Prefab_HeroTray`…). На видео дверь видна в нижнем гнезде, пока герой в выпаде (231.9–232.1 с). Для гнезда побеждённого соперника не подтверждено | scene (только Default) | скины (п. 15) | — |

## 9. Переход таверна ↔ бой

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Смена доски и эмбиента | `BaconBoard`; `BaconBoardTavernSkinBehaviour` и `BaconBoardSkinBehaviour`: `m_AmbientColor`, задержка 0.5 с, длительность 0.25 с | scene (поля) | логика — код | S |
| Переворот углов | `Corners/{TL,TR,BL,BR}_Corner` с ветками `*_ShopPhase` и `*_CombatPhase`. Animator-контроллеры `BL_Corner`, `BR_Corner`, `TL_Corner`, `TR_Corner` (боевая доска); `PlayMakerFSM` на углах: 9 у таверны, 13 у боя (ещё `MusicAmbTransition`, `Sound Effects`, `Default_Enemy_Tray`); `TextureTweenController` ×2. Звуки `CornerFlipTo_Combat`, `CornerFlipTo_Recruit` (`initial_bgs_global-e70f171c-prefab-0`) | меши — scene; аниматоры — anim; FSM досок — нет (в fsm.json только спеллы) | Mecanim + FSM досок в fsm.json | M |
| Баннер «Recruit» / «Combat» | кандидат `BaconTurnIndicator` (`initial_bgs_global-c8d4f97c-prefab-0`, pid -8929658044556492006); `TurnStartManager` (ess0) — код. Не подтверждено | нет | +scene, текст | M |
| Затемнение, дым | `ScreenTransition_Smoke` и `_SmokeSwirls`, bgs9f49-4, pid -1684481974797932904 (используются ли по умолчанию — не подтверждено); `FullScreenEffects`/`ScreenEffectsRender` на `BoardCameras/Main Camera` не разбирались | нет | код + постэффект | M |

## 10. Таблица лидеров, тир, золото, кнопка хода

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Плитка игрока | `Bacon_Leaderboard_Hero`, ib2ebe-0, pid -7521820897711779088 (8 детей). Полоса здоровья и иконки внутри — не подтверждено | нет | +scene; раскладка — код (R3D §2) | M |
| Иконки (тир, тройки) | атлас `BaconLeaderboardIcons` 1024², `essential_base_global-texture-0`, -4698079205673369714 (материал `Bacon_LeaderboardIcons`); `Bacon_Leaderboard_Icon`, ess0, pid -4703086663509119528; `Bacon_Leaderboard_ShieldIcon` 256²; `Bacon_Leaderboard_DamageCap_FX`, ib6419-0, pid -8625757929046087785 | нет | только текстура + префаб | S |
| Свечение рамки | `Default_1T_Board/Bacon_Leaderboard_Frame_glow`: Animator `Bacon_Leaderboard_Frame_glow`, меш на 4 вершины (`initial_base_global-9f496f52-mesh-0`) | меш — scene; аниматор — anim | Mecanim (или простая альфа) | S |
| Звёзды тира на существах магазина | `Card_Play_Ally/TierShield/Root`: `Bacon_TechLevel_Shield` (+ тень), `Stars/Lv1..7/Bacon_TechLevel_Star (1..28)`; материал `Bacon_TechLevelBanner` (`Custom/Card/Diffuse` ← `Bacon_TechLevel_Banner` 512²) | scene (скрыто) | включение по тегу тира — код | S |
| Тир таверны у Боба и героя | кандидаты `BaconTechLevelRibbon` (`initial_base_global-c8d4f97c-prefab-0`, pid -6965196841369319397), `ShopTierNamePlate` (`initial_base_global-453b3c1b-prefab-0`, pid -5415363691913991448); меш `Bacon_TechLevel_Banner_mesh`, материалы `Bacon_TechLevelBanner_Unlit`… (`…-9f496f52-mesh-1` и `-material-3`). Не подтверждено | нет | +scene | M |
| Золото | `BoardStandardGame/ManaCounter_Friendly` (`UberText` «n/m») + `ManaCrystalMgr`: монеты создаёт код, ссылки на префаб в его полях не прочитаны. Кандидаты: меш `Coin_Mana_mesh` (`essential_base_global-mesh-0`), материал `Gem_Mana_Coin`, текстура `Coin_Mana` 128², префабы `Resource_Coin` (ess0, pid 4826148994514955125) и `Coin` (ess0). `HeldGold_VFX` → `Card_Play_Ally_Enchantment_Positive`: 4 PS (`FX_GlowStar`, `FX_SparkBlowOut`, `FX_SparkSuckin`, `FX_PosMotes1_new`) | кости — layout; монеты — нет | прочитать поля `ManaCrystalMgr`, +scene | M |
| Кнопка хода, таймер | `EndTurnButton`, ess0, pid -7841752709053336988; `TurnTimer` (фитиль, 10 детей), ess0, pid -7775139079732154233; `FX_EndTurn_Up/Down/Flip` (ess0) | клипы `ENDTURN_*` (15 шт.) уже в clips.json; префабы — нет | +scene | S–M |

## 11. Карты в руке

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Существо в руке | `Card_Hand_Ally`, ess0, pid -2189759849338270441 (6 детей); золотое `Card_Hand_Ally_Premium`, ib2ebe-0, pid 4663523423711175706. Материалы `GenFX_Card_InHand_Ally_v3-*` (`Card_InHand_Ally_mat`, `CardHandBanners_mat`, `RarityGems_mat`, `Card_InPlay_AllyPortrait`), `essential_base_global-material-0`; меши `Card_InHand_Ally_*` (`essential_base_global-mesh-0`); тир — `Card_Hand_Ally_TechLevelManaGem` (ib2ebe-0) | нет | +scene; имя и описание — UberText | M–L |
| Заклинание ПС в руке | `Card_Hand_Ability`, ess0, pid -2690728072414629242; цена в монетах `Card_Hand_Ability_CoinManaGem_BaconSpell` (`cardasset_base_global-2ebe64b8-prefab-0`, T: -6885275428456887061) | нет | то же | M |

## 12. Действия в таверне

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Покупка | `Bacon_Purchase_AE_CoinThrow`, ib6419-0, pid 546546744671688546; полёт в руку — iTween (код) | нет | +scene, PS | M |
| Продажа | `Bacon_Sell_AE_CoinThrow`, ib6419-0, pid -4687096754214821441; `Bacon_Sell_Impact_MinionAnim`, pid 7005815719842226974 | нет | +scene, PS | M |
| Обновление (уход и приход) | `Card_Play_Ally_SummonOut` (типы 1, 96), ib2ebe-4, pid 5215033694409960020; приход — `SummonIn_Opponent` (п. 6) | нет | +scene | M |
| Улучшение таверны | по имени не найдено; вероятно `CardDef` кнопки `TB_BaconShopTechUp0x_Button` (`m_Custom*SpellPath`) — не подтверждено | нет | читать CardDef | ? |
| Заморозка | лёд на каждом существе — `Card_Play_Ally_Frozen` (п. 5); волна по стороне Боба — `Bacon_FreezeMinions_AE_OpponentSide`, ib6419-0, pid 4274193340844328509; заклинания ПС в магазине — `Card_Play_Bacon_Ability_Frozen`, ib2ebe-2, pid -7116927887438199348 (меш на 2187 вершин) | лёд — scene; прочее — нет | +scene, PS | M |
| Тройка → золотое | `Bacon_TripleMerge_CustomSpawn`, ib6419-0, pid 7145529393105768362; `Bacon_TripleMerge_Impact_MergeMinion`, pid 6230948353614269241; метки `Card_Play_Ally_Bacon_LastofaTriple` (SpellType 158), ib2ebe-4, pid -41331606680581957, `…_Bacon_Pair` (235), `Card_Hand_Ally_Bacon_LastofaTriple`, ib2ebe-0, pid 4517883991810023105; стрелка `Bacon_TripleUpgradeArrow` 64² | нет | +scene, PS | M |
| Раскрытие (Discover) | `ChoiceCardMgr` (ess0, код); кость `ChoiceBanner` (layout.bones); `ReuseFX_Choice_Discover_FX` (ess0, T: -3982275682115515524); карты — `Card_Hand_*` | кость — да; прочее — нет | +scene, текст баннера | M |

## 13. Выбор героя, итог, серая доска

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Выбор героя | `MulliganManager`, ess0, pid 4199758367119658103; баннер `Mulligan_Banner_Choose`, ess0, pid -9185784758078504462; карта `Card_Choice_Hero` (ib2ebe-0, T: 3175783108162416986); `BaconHeroMulliganBestPlaceVisual` (`initial_bgs_global-7d7ed54d-prefab-0`, pid 8816684090973949761) | нет | отдельная сцена | L |
| Экран места («1st Place», рейтинг) | `BaconTwoScoop` (`initial_bgs_global-2ebe64b8-prefab-0`, pid -7709755284293517857, 6 детей); `Bacon_VictoryFrame_1` (+ `_mask`) 1024², `initial_base_global-8411aad9-texture-2`; звуки `BGSPopup_Victory_1`, `_234`, `BGSPopup_Defeat_5678` | нет | +scene, текст | L |
| Серая доска | портрет героя — клип `AllyDefeat_Desat` (есть); весь экран (конец игры, выбор цели) — `FullScreenEffects` на `Main Camera`, не подтверждено | частично | код + постэффект | M |

## 14. Свет и тени

| Элемент | Источник в клиенте | Выгружено | Работа | Разм. |
|---|---|---|---|---|
| Тени под существами | компонент `ProjectedShadow` (существо, герой, кнопки; размер 1.9 по R3D); текстуры `ProjectedShadowEdgeAlpha` 64² (`resources.assets`, 66) и `ProjectedShadowRamp` 128×1 (`resources.assets`, 41) | класс есть, полей нет; текстур нет | поля + 2 текстуры + проектор (код) | S–M |
| Прожектор героя | `Card_Play_Bacon_Hero/RootObject/Spotlight`: spot, интенсивность 2, дальность 13.3, угол 62°, `enabled=false` (включает код) | scene (`lights`) | учесть свет в шейдерах `Hero/Diffuse` | S |
| Основной свет | `BaconBoard/Directional light Main` | layout.light | — | — |

## 15. Скины досок

- **Как выбирается.** DBF `BATTLEGROUNDS_BOARD_SKIN` (22 записи, R3D §1.1): `m_fullBoardPrefab` — бой,
  `m_fullTavernBoardPrefab` — таверна. Скин выбирает код по косметике игроков. Чей скин в бою и какой тег лога его
  несёт — не подтверждено. Финишеры выбираются так же, через свой DBF (не подтверждено).
- **В клиенте** (ПК-префабы, `initial_bgs_global-9f496f52-prefab-0..4`):
  - 22 боевые: `Default_C_Board`, `10thAnnie_Board`, `CorgleCup_1C`, `CosmicStudy_1_Board`, `ETCWorldTour_Board`,
    `EternalNight_1_Board 1`, `FireFestival_1C_Board`, `HCHallowsEnd_Board`, `HallowsEnd_1C`, `IceForge_1C`,
    `LunarFireFestival_1C`, `MagicalGuardians_1_Board`, `Mecha_1_Board`, `Murloc_1C_Board`, `NomisKitchen_1_Board`,
    `SandyShores_1_Board`, `Scholomance_Board`, `ShipwreckCove_1_Board`, `SilvermoonScourge_1_Board`,
    `ThreeKingdoms_1_Board`, `Tournament_1_Board`, `Wonders_1C_Board`;
  - 8 таверн: `Default_1T_Board`, `CorgleCup_1T`, `FireFestival_1T_Board`, `HallowsEnd_1T`, `IceForge_1T`,
    `Murloc_1T_Board`, `NomisKitchen_TavernBoard_1`, `Wonders_1T_Board`;
  - телефонные варианты — в `…-64f8d97b-prefab-0`.
- **У скинов** свои углы (`*_TL/TR/BL/BR`), ниши героев и частицы (`FX_Clouds`, `FX_Smoke`, `FireFestival_FX_Embers`,
  `CherryPetals_FX_1`, `FX_Winterspring_Snow`…).
- **В пакете** только `Default_1T_Board` и `Default_C_Board`. На видео бой идёт на косметической доске.
- **Работа:** добавить скины в `scene.toml` (экспортёр общий) — S на каждый; объём текстур, их PS и Mecanim — L в сумме.

## Итог по частицам

- В `scene.json` записано 60 путей `ParticleSystem` в 14 экземплярах.
  - По пп. 1–7 без повторов и без Торета — **31 уникальная PS**: атака 3, смерть 11, щит 2, перерождение 2 (×2
    контейнера), яд 1, всплеск ветра 1, заморозка 3, призыв 3 + 3 (золотой), провокация 2.
  - Кроме них: Торет 18, FX портрета актёра 2 + 2, дубликаты у соперника и золота 7.
- `HeldGold_VFX` даёт ещё 4 PS (дамп `BoardStandardGame`).
- Около 30 префабов эффектов не выгружены, число PS в них не подтверждено:
  - импакты ×8;
  - финишеры;
  - `EndGame_Lose_Impact`, `DeathRattle_Death`, `Trigger_Quick`, `FX_PoisonBottle_Break`;
  - покупка, продажа, тройка, заморозка магазина, `SummonOut`, `SummonIn_Opponent`.
- **Без частиц уже играются** (клипы и FSM в пакете):
  - выпад, отдача и возврат существа; выпад героя;
  - падение при призыве и свечение призванного;
  - потемнение и дрожь при смерти (без материала смерти и обломков);
  - сплат урона (анимация — код);
  - череп хрипа и череп смерти;
  - неистовство idle и всплеск (без искр);
  - появление провокации и разлёт её 12 осколков;
  - появление и сжатие щита (без осколков);
  - маскировка;
  - модели яда и ядовитости;
  - лёд заморозки (без тумана);
  - блики золотой рамки;
  - обесцвечивание героя при смерти;
  - клипы кнопки хода — когда будет выгружен префаб.
- **Нужен Mecanim:** перерождение, щит Торета, свечение рамки лидеров, перевороты углов доски.

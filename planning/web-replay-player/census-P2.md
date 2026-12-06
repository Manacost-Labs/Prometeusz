# Перепись P2: объекты клиента для ключей пакета (37.2.0.258741)

Клиент `D:\Hearthstone`, продукт `hs_beta`, сборка `37.2.0.258741`, Unity `6000.3.25f1`. Прочитано файлов: 2089 (семейства: `initial_bgs_global-*-texture-*.unity3d`, `initial_bgs_global-*-mesh-*.unity3d`, `initial_bgs_global-*-material-*.unity3d`, `initial_bgs_global-*-prefab-*.unity3d`, `initial_base_global-*-texture-*.unity3d`, `initial_base_global-*-mesh-*.unity3d`, `initial_base_global-*-material-*.unity3d`, `initial_base_global-*-prefab-*.unity3d`, `essential_base_global-*.unity3d`, `*-shader-*.unity3d`, `resources.assets`). Кандидаты — объекты, чьё имя подходит под `look` ключа в `pipeline/keys.toml`; контактный лист — `census-P2/<ключ>.png` (номер на листе = номер строки). Выбор и причина — `object` и `why` ключа.

Объектов в индексе: Font 9, Material 38094, Mesh 20822, Prefab 79738, Shader 1829, Sprite 975, Texture2D 16508.

## Модели (`[models.*]`)

Узлы префабов: сетка → glTF, материалы по подсеткам → JSON, их текстуры без изменений.

| Ключ | Префаб | Узлы | Почему |
|---|---|---|---|
| `minion.frame` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally` | `RootObject/Card_InPlay_Ally/Mesh` | the in-play minion actor; submesh 0 is the portrait disk, 1 the frame |
| `minion.frame.golden` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally` | `RootObject/Card_InPlay_Ally/Mesh` | no golden actor prefab: the client swaps the frame material at runtime (material GenFX_Card_InPlay_AllyFrameGold) |
| `minion.attack` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally` | `RootObject/AttackObject/Gem_Attack` | — |
| `minion.health` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally` | `RootObject/HealthObject/Gem_Health` | — |
| `minion.taunt` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally_Taunt` | `*/Taunt_Shield_mesh`, `*/Taunt_Shield_Gleam_mesh` | — |
| `minion.taunt.golden` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_Taunt_Premium` | `*/Taunt_Shield_mesh`, `*/Taunt_Shield_Gleam_mesh` | — |
| `minion.shield` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_DivineShield` | `*` | — |
| `minion.reborn` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_Reborn` | `*` | — |
| `minion.poison` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_Poisonous_Quick` | `*` | — |
| `minion.venom` | `initial_base_global-2ebe64b8-prefab-5.unity3d:Card_Play_Ally_Venomous_Quick` | `*` | — |
| `minion.windfury` | `initial_base_global-2ebe64b8-prefab-5.unity3d:Card_Play_Ally_WindFury_Idle` | `*` | — |
| `minion.stealth` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_Stealth` | `*` | — |
| `minion.deathrattle` | `initial_base_global-2ebe64b8-prefab-4.unity3d:Card_Play_Ally_DeathRattle_Idle` | `*` | — |
| `hero.frame` | `essential_base_global-prefab-0.unity3d:Card_Play_Hero` | `*/Mesh`, `Mesh` | — |
| `hero.power.frame` | `essential_base_global-prefab-0.unity3d:Card_Play_HeroPower` | `*/Mesh`, `Mesh`, `*/Gem_Mana`, `Gem_Mana` | — |
| `fx.damage` | `essential_base_global-prefab-0.unity3d:Card_Play_Ally_DamageSplat` | `*` | — |

## Плоские картинки (`[keys.*]`)

### `board.tavern`

Выбран: `initial_bgs_global-9f496f52-texture-0.unity3d:Default_C_GameplayArea_Texture` — the default Battlegrounds board (Default_C set: gameplay area, frame, hero trays, corners); the play surface

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-8411aad9-texture-26.unity3d` | `BaconBoardFrame3d` | Texture2D | 1024×1024 |
| 2 | `initial_base_global-8411aad9-texture-26.unity3d` | `BaconBoardIHighlight` | Texture2D | 512×512 |
| 3 | `initial_base_global-8411aad9-texture-26.unity3d` | `BaconBoardIHighlightNew` | Texture2D | 512×512 |
| 4 | `initial_base_global-8411aad9-texture-26.unity3d` | `BaconBoardInnerShadow` | Texture2D | 1024×1024 |
| 5 | `initial_base_global-8411aad9-texture-26.unity3d` | `BaconBoardSkinShadow` | Texture2D | 512×512 |
| 6 | `initial_base_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_Details_Initial` | Texture2D | 1024×512 |
| 7 | `initial_base_global-9f496f52-texture-3.unity3d` | `Default_C_Texture_CollectionMini` | Texture2D | 512×512 |
| 8 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Frame_Texture` | Texture2D | 1024×1024 |
| 9 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_GameplayArea_Texture` | Texture2D | 1024×512 |
| 10 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_HeroTrays_Texture` | Texture2D | 512×512 |
| 11 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_BL` | Texture2D | 512×512 |
| 12 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_BR` | Texture2D | 512×512 |
| 13 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_Details` | Texture2D | 1024×512 |
| 14 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_TL` | Texture2D | 512×512 |
| 15 | `initial_bgs_global-9f496f52-texture-0.unity3d` | `Default_C_Texture_TR` | Texture2D | 512×512 |
| 16 | `initial_bgs_global-9f496f52-texture-2.unity3d` | `Default_C_Frame_Texture_Murloc` | Texture2D | 1024×1024 |
| 17 | `initial_bgs_global-9f496f52-texture-3.unity3d` | `Bacon_ThreeKingdoms_GameplayArea` | Texture2D | 1024×512 |

### `minion.frame`

Выбран: `mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh+GenFX_Card_InPlay_AllyFrame` — Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh renders this atlas on Card_InPlay_Ally_mesh (material GenFX_Card_InPlay_AllyFrame InPlay); what lies under the portrait plane is cut out

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-texture-2.unity3d` | `GenFX_Card_InPlay_AllyFrame` | Texture2D | 512×512 |
| 2 | `initial_base_global-41caf0cf-texture-0.unity3d` | `GenFX_Card_Inplay_D` | Texture2D | 512×512 |
| 3 | `initial_base_global-41caf0cf-texture-6.unity3d` | `Merc_Caster_Card_InPlay_AllyFrame` | Texture2D | 1024×1024 |
| 4 | `initial_base_global-41caf0cf-texture-6.unity3d` | `Merc_Fighter_Card_InPlay_AllyFrame` | Texture2D | 1024×1024 |
| 5 | `initial_base_global-41caf0cf-texture-6.unity3d` | `Merc_Tank_Card_InPlay_AllyFrame` | Texture2D | 1024×1024 |
| 6 | `initial_base_global-9f363830-texture-0.unity3d` | `Card_InPlay_AllyFrame_Gold_HotGlow` | Texture2D | 512×512 |
| 7 | `initial_base_global-e4a983b7-texture-0.unity3d` | `Card_InPlay_AllyFrame_Frozen` | Texture2D | 128×128 |

### `minion.frame.golden`

Выбран: `mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh+GenFX_Card_InPlay_AllyFrame_Gold` — the same mesh with material GenFX_Card_InPlay_AllyFrameGold (its _MainTex), on the same canvas as minion.frame

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-texture-2.unity3d` | `GenFX_Card_InPlay_AllyFrame_Gold` | Texture2D | 512×512 |
| 2 | `initial_base_global-41caf0cf-texture-0.unity3d` | `GenFX_Card_Inplay_Diamond` | Texture2D | 512×512 |
| 3 | `initial_base_global-41caf0cf-texture-6.unity3d` | `Merc_Fighter_Card_InPlay_AllyFrame_Golden` | Texture2D | 1024×1024 |
| 4 | `initial_base_global-8411aad9-texture-4.unity3d` | `Card_InPlay_Location_Premium` | Texture2D | 1024×1024 |
| 5 | `initial_base_global-8411aad9-texture-4.unity3d` | `Card_Inplay_Weapon_SheatheDome_Premium` | Texture2D | 256×256 |
| 6 | `initial_base_global-9f363830-texture-0.unity3d` | `Card_InPlay_AllyFrame_Gold_HotGlow` | Texture2D | 512×512 |

### `minion.mask`

Выбран: `derived:minion.frame`

Ключ без поиска по имени.

### `minion.attack`

Выбран: `wiki:attack.png` — the client gem is 3D (polySurface6 + GenFX_Gem_Attack_Gem, scrolling shader; see models.minion.attack); its flat Gem_Attack_D_Fake is DXT1 without alpha

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `Circle_AttackGem_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-5c47a539-texture-0.unity3d` | `Gem_Attack_D_Fake` | Texture2D | 128×128 |
| 3 | `initial_base_global-8411aad9-texture-10.unity3d` | `Gem_Attack_Premium` | Texture2D | 256×256 |
| 4 | `initial_base_global-910a3655-mesh-0.unity3d` | `Card_InHand_Ally_Diamond_AttackGem_mesh` | Mesh | 0×0 |
| 5 | `initial_base_global-910a3655-mesh-0.unity3d` | `Gem_Attack_Mesh` | Mesh | 0×0 |
| 6 | `initial_base_global-910a3655-mesh-0.unity3d` | `Gem_Attack_Signature25_Mesh` | Mesh | 0×0 |
| 7 | `initial_base_global-9f363830-texture-0.unity3d` | `Gem_Attack_D_HotGlow` | Texture2D | 128×128 |
| 8 | `initial_base_global-fc120c38-prefab-0.unity3d` | `UI_CardNerfGlow_AttackGem_mesh` | Mesh | 0×0 |

### `minion.health`

Выбран: `wiki:health.png` — as minion.attack: mesh_Gem_Health + GenFX_Gem_Health_Gem in models; Gem_Health_D_Fake has no alpha

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `HealthGemEdgeGlow_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `Card_InPlay_Ally_Diamond_HealthGem_Mesh` | Mesh | 0×0 |
| 3 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `Circle_HealthGem_mesh` | Mesh | 0×0 |
| 4 | `initial_base_global-5c47a539-texture-0.unity3d` | `Gem_Health_D_Fake` | Texture2D | 128×128 |
| 5 | `initial_base_global-8411aad9-texture-10.unity3d` | `Gem_Health_Premium` | Texture2D | 256×256 |
| 6 | `initial_base_global-8411aad9-texture-10.unity3d` | `Gem_Health_Rim` | Texture2D | 256×256 |
| 7 | `initial_base_global-8411aad9-texture-11.unity3d` | `Lettuce_HealthGem` | Texture2D | 1024×1024 |
| 8 | `initial_base_global-910a3655-mesh-0.unity3d` | `Card_InHand_Ally_Diamond_HealthGem_mesh` | Mesh | 0×0 |
| 9 | `initial_base_global-910a3655-mesh-0.unity3d` | `Gem_Health_Mesh` | Mesh | 0×0 |
| 10 | `initial_base_global-910a3655-mesh-0.unity3d` | `Gem_Health_Signature25_Mesh` | Mesh | 0×0 |
| 11 | `initial_base_global-9f363830-texture-0.unity3d` | `Gem_Health_D_HotGlow` | Texture2D | 128×128 |
| 12 | `initial_base_global-fc120c38-prefab-0.unity3d` | `UI_CardNerfGlow_HealthGem_mesh` | Mesh | 0×0 |

### `minion.taunt`

Выбран: `mesh:essential_base_global-mesh-0.unity3d:TauntShield_mesh+GenFX_ally_taunt_d` — Card_Play_Ally_Taunt/GameObjectContainer/Taunt_Shield_mesh: TauntShield_mesh with material GenFX_Taunt_Shield-mat_tauntshield

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-mesh-0.unity3d` | `TauntShieldGleam_mesh` | Mesh | 0×0 |
| 2 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh` | Mesh | 0×0 |
| 3 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh0` | Mesh | 0×0 |
| 4 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh1` | Mesh | 0×0 |
| 5 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh10` | Mesh | 0×0 |
| 6 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh11` | Mesh | 0×0 |
| 7 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh2` | Mesh | 0×0 |
| 8 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh3` | Mesh | 0×0 |
| 9 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh4` | Mesh | 0×0 |
| 10 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh5` | Mesh | 0×0 |
| 11 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh6` | Mesh | 0×0 |
| 12 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh7` | Mesh | 0×0 |
| 13 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh8` | Mesh | 0×0 |
| 14 | `essential_base_global-mesh-0.unity3d` | `TauntShield_mesh9` | Mesh | 0×0 |
| 15 | `essential_base_global-texture-0.unity3d` | `ally_taunt_GleamSpec` | Texture2D | 512×512 |
| 16 | `essential_base_global-texture-2.unity3d` | `GenFX_ally_taunt_d` | Texture2D | 256×256 |
| 17 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `MercTaunt_mesh` | Mesh | 0×0 |
| 18 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_Crushed_mesh` | Mesh | 0×0 |
| 19 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh0` | Mesh | 0×0 |
| 20 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh1` | Mesh | 0×0 |
| 21 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh10` | Mesh | 0×0 |
| 22 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh11` | Mesh | 0×0 |
| 23 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh2` | Mesh | 0×0 |
| 24 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh3` | Mesh | 0×0 |
| 25 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh4` | Mesh | 0×0 |
| 26 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh5` | Mesh | 0×0 |
| 27 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh6` | Mesh | 0×0 |
| 28 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh7` | Mesh | 0×0 |
| 29 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh8` | Mesh | 0×0 |
| 30 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `TauntShield_mesh9` | Mesh | 0×0 |
| 31 | `initial_base_global-41caf0cf-texture-0.unity3d` | `GenFX_ally_taunt_glow` | Texture2D | 256×256 |
| 32 | `initial_base_global-41caf0cf-texture-0.unity3d` | `GenFX_ally_taunt_gold` | Texture2D | 256×256 |
| 33 | `initial_base_global-41caf0cf-texture-6.unity3d` | `Taunt_Signature25_Gleam` | Texture2D | 256×256 |
| 34 | `initial_base_global-5c47a539-texture-0.unity3d` | `ally_taunt_glow_circle` | Texture2D | 256×256 |
| 35 | `initial_base_global-8411aad9-texture-20.unity3d` | `TauntShield_Glow1` | Texture2D | 128×16 |
| 36 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_1` | Mesh | 0×0 |
| 37 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_10` | Mesh | 0×0 |
| 38 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_11` | Mesh | 0×0 |
| 39 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_12` | Mesh | 0×0 |
| 40 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_13` | Mesh | 0×0 |
| 41 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_14` | Mesh | 0×0 |
| 42 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_15` | Mesh | 0×0 |
| 43 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_16` | Mesh | 0×0 |
| 44 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_17` | Mesh | 0×0 |
| 45 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_18` | Mesh | 0×0 |
| 46 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_19` | Mesh | 0×0 |
| 47 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_2` | Mesh | 0×0 |
| 48 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_3` | Mesh | 0×0 |
| 49 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_4` | Mesh | 0×0 |
| 50 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_5` | Mesh | 0×0 |
| 51 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_6` | Mesh | 0×0 |
| 52 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_7` | Mesh | 0×0 |
| 53 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_8` | Mesh | 0×0 |
| 54 | `initial_base_global-910a3655-mesh-0.unity3d` | `Broken_Taunt_Mesh_Sep_9` | Mesh | 0×0 |
| 55 | `initial_base_global-910a3655-mesh-0.unity3d` | `Signature_EvergreenTauntGleam_Mesh` | Mesh | 0×0 |
| 56 | `initial_base_global-910a3655-mesh-0.unity3d` | `Signature_EvergreenTaunt_Mesh` | Mesh | 0×0 |
| 57 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_10_Mesh` | Mesh | 0×0 |
| 58 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_11_Mesh` | Mesh | 0×0 |
| 59 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_12_Mesh` | Mesh | 0×0 |
| 60 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_13_Mesh` | Mesh | 0×0 |
| 61 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_14_Mesh` | Mesh | 0×0 |
| 62 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_15_Mesh` | Mesh | 0×0 |
| 63 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_1_Mesh` | Mesh | 0×0 |
| 64 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_2_Mesh` | Mesh | 0×0 |
| 65 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_3_Mesh` | Mesh | 0×0 |
| 66 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_4_Mesh` | Mesh | 0×0 |
| 67 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_5_Mesh` | Mesh | 0×0 |
| 68 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_6_Mesh` | Mesh | 0×0 |
| 69 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_7_Mesh` | Mesh | 0×0 |
| 70 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_8_Mesh` | Mesh | 0×0 |
| 71 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Debris_9_Mesh` | Mesh | 0×0 |
| 72 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Gleam_Mesh` | Mesh | 0×0 |
| 73 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature25_Shield_Mesh` | Mesh | 0×0 |
| 74 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed1` | Mesh | 0×0 |
| 75 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed10` | Mesh | 0×0 |
| 76 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed11` | Mesh | 0×0 |
| 77 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed12` | Mesh | 0×0 |
| 78 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed13` | Mesh | 0×0 |
| 79 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed14` | Mesh | 0×0 |
| 80 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed15` | Mesh | 0×0 |
| 81 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed16` | Mesh | 0×0 |
| 82 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed17` | Mesh | 0×0 |
| 83 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed18` | Mesh | 0×0 |
| 84 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed2` | Mesh | 0×0 |
| 85 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed3` | Mesh | 0×0 |
| 86 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed4` | Mesh | 0×0 |
| 87 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed5` | Mesh | 0×0 |
| 88 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed6` | Mesh | 0×0 |
| 89 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed7` | Mesh | 0×0 |
| 90 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed8` | Mesh | 0×0 |
| 91 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Destoyed9` | Mesh | 0×0 |
| 92 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Gleam_Mesh` | Mesh | 0×0 |
| 93 | `initial_base_global-910a3655-mesh-0.unity3d` | `Taunt_Signature26_Shield_Mesh` | Mesh | 0×0 |
| 94 | `initial_base_global-d86d31be-mesh-0.unity3d` | `TauntSheildGlow1_mesh` | Mesh | 0×0 |

### `minion.taunt.golden`

Выбран: `mesh:essential_base_global-mesh-0.unity3d:TauntShield_mesh+GenFX_ally_taunt_gold` — Card_Play_Ally_Taunt_Premium uses the same mesh with the gold shield texture

Ключ без поиска по имени.

### `minion.shield`

Выбран: `initial_base_global-8411aad9-texture-26.unity3d:DivineShield_Bubble2` — the golden bubble with its own alpha; Card_Play_Ally_DivineShield animates several quads and shells (models.minion.shield)

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DivineShield_Bubble1_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-8411aad9-texture-26.unity3d` | `DamageShield_Bubble2Minion` | Texture2D | 512×512 |
| 3 | `initial_base_global-8411aad9-texture-26.unity3d` | `DamageShield_GlowMinion` | Texture2D | 256×256 |
| 4 | `initial_base_global-8411aad9-texture-26.unity3d` | `DivineShield_Bubble2` | Texture2D | 512×512 |
| 5 | `initial_base_global-8411aad9-texture-26.unity3d` | `DivineShield_Bubble2Pop` | Texture2D | 256×256 |
| 6 | `initial_base_global-8411aad9-texture-26.unity3d` | `DivineShield_Glow` | Texture2D | 128×128 |
| 7 | `initial_base_global-8411aad9-texture-26.unity3d` | `DivineShield_Mask1` | Texture2D | 512×512 |
| 8 | `initial_base_global-8411aad9-texture-36.unity3d` | `DamageShield_Bubble2Minion2` | Texture2D | 512×512 |
| 9 | `initial_base_global-8411aad9-texture-36.unity3d` | `DamageShield_GlowMinion2` | Texture2D | 256×256 |
| 10 | `initial_base_global-8411aad9-texture-7.unity3d` | `DamageShield_Bubble2` | Texture2D | 512×512 |
| 11 | `initial_base_global-8411aad9-texture-7.unity3d` | `DamageShield_Glow` | Texture2D | 128×128 |
| 12 | `initial_base_global-8411aad9-texture-7.unity3d` | `DamageShield_Mask1` | Texture2D | 512×512 |
| 13 | `initial_base_global-8411aad9-texture-7.unity3d` | `DivineShield_Bubble` | Texture2D | 512×512 |
| 14 | `initial_base_global-a9057597-texture-0.unity3d` | `DivineShield_Bubble3` | Texture2D | 512×512 |

### `hero.frame`

Выбран: `mesh:initial_base_global-c9f52d29-mesh-2.unity3d:Hero_Frame+GenFX_HeroFrame` — material HeroFrame (_MainTex GenFX_HeroFrame) of Card_Play_Hero; Hero_Frame is the rim alone, so the portrait opening stays clear

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-mesh-0.unity3d` | `HeroFrameEmitter2` | Mesh | 0×0 |
| 2 | `essential_base_global-mesh-0.unity3d` | `HeroFrameEmitter_Equal` | Mesh | 0×0 |
| 3 | `essential_base_global-texture-0.unity3d` | `Board_HeroTray` | Texture2D | 512×512 |
| 4 | `essential_base_global-texture-2.unity3d` | `GenFX_HeroFrame` | Texture2D | 512×512 |
| 5 | `essential_base_global-texture-3.unity3d` | `HeroFrame_Golden` | Texture2D | 512×512 |
| 6 | `initial_base_global-06d41e57-texture-0.unity3d` | `HeroFrame_Putricide_Phase3` | Texture2D | 512×512 |
| 7 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `HeroFrame_Debris1` | Mesh | 0×0 |
| 8 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `HeroFrameEmitter3` | Mesh | 0×0 |
| 9 | `initial_base_global-41caf0cf-mesh-1.unity3d` | `HeroFrame_mesh` | Mesh | 0×0 |
| 10 | `initial_base_global-41caf0cf-texture-2.unity3d` | `GenFX_HeroFrame_Generic` | Texture2D | 512×512 |
| 11 | `initial_base_global-41caf0cf-texture-6.unity3d` | `HeroFrame_Signature` | Texture2D | 1024×1024 |
| 12 | `initial_base_global-4bbced1c-texture-0.unity3d` | `HeroFrame_CreateDeck_Wild_Echo` | Texture2D | 512×512 |
| 13 | `initial_base_global-8411aad9-texture-2.unity3d` | `BaconGenFX_HeroFrame_Bartender` | Texture2D | 512×512 |
| 14 | `initial_base_global-8411aad9-texture-2.unity3d` | `BaconGenFX_HeroFrame_Hero` | Texture2D | 512×512 |
| 15 | `initial_base_global-8411aad9-texture-2.unity3d` | `BaconGenFX_HeroFrame_Hero_Epic` | Texture2D | 1024×1024 |
| 16 | `initial_base_global-8411aad9-texture-5.unity3d` | `HeroFrame_Nefarius` | Texture2D | 512×512 |
| 17 | `initial_base_global-8411aad9-texture-5.unity3d` | `HeroFrame_Putricide_Phase2` | Texture2D | 512×512 |
| 18 | `initial_base_global-8411aad9-texture-5.unity3d` | `HeroFrame_Silver` | Texture2D | 512×512 |
| 19 | `initial_base_global-910a3655-mesh-0.unity3d` | `HeroFrame_mesh` | Mesh | 0×0 |
| 20 | `initial_base_global-c9f52d29-mesh-2.unity3d` | `HeroFrameEmitter_Top` | Mesh | 0×0 |
| 21 | `initial_base_global-c9f52d29-mesh-2.unity3d` | `Hero_Frame` | Mesh | 0×0 |
| 22 | `initial_base_global-c9f52d29-mesh-7.unity3d` | `HeroFrame` | Mesh | 0×0 |
| 23 | `initial_base_global-c9f52d29-texture-17.unity3d` | `HeroFrameCreep` | Texture2D | 512×256 |
| 24 | `initial_base_global-fbce338b-texture-0.unity3d` | `Board_HeroTray` | Texture2D | 512×512 |
| 25 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_CenterLeft` | Mesh | 0×0 |
| 26 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_CenterRight` | Mesh | 0×0 |
| 27 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_CenterTop` | Mesh | 0×0 |
| 28 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_FX_Left` | Mesh | 0×0 |
| 29 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_FX_Right` | Mesh | 0×0 |
| 30 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_Left` | Mesh | 0×0 |
| 31 | `initial_bgs_global-9f496f52-mesh-0.unity3d` | `HeroFrame_Right` | Mesh | 0×0 |
| 32 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `HeroFrame` | Mesh | 0×0 |
| 33 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `HeroFramePrototype_1` | Mesh | 0×0 |
| 34 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `HeroFramePrototype_2` | Mesh | 0×0 |
| 35 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `HeroFramePrototype_3` | Mesh | 0×0 |
| 36 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `HeroFramePrototype_4` | Mesh | 0×0 |
| 37 | `initial_bgs_global-9f496f52-texture-3.unity3d` | `HeroFramePrototype_Texture` | Texture2D | 1024×1024 |

### `fx.damage`

Выбран: `essential_base_global-texture-1.unity3d:BloodSplatA` — Card_Play_Ally_DamageSplat/BloodSplat_mesh, the default damage splat, uses material BloodSplatYellow = BloodSplatA

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-texture-1.unity3d` | `BloodSplatA` | Texture2D | 512×512 |
| 2 | `essential_base_global-texture-1.unity3d` | `BloodSplatC` | Texture2D | 512×512 |
| 3 | `essential_base_global-texture-1.unity3d` | `BloodSplatP` | Texture2D | 512×512 |
| 4 | `essential_base_global-texture-2.unity3d` | `BloodSplatB` | Texture2D | 512×512 |
| 5 | `essential_base_global-texture-3.unity3d` | `BloodSplatArmor` | Texture2D | 512×512 |
| 6 | `essential_base_global-texture-3.unity3d` | `BloodSplatR` | Texture2D | 512×512 |
| 7 | `initial_base_global-8411aad9-texture-21.unity3d` | `BloodSplatD` | Texture2D | 512×512 |

### `minion.poison`

Выбран: `initial_base_global-8411aad9-texture-13.unity3d:Poisonous`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-45e37529-mesh-0.unity3d` | `Poisonous_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-8411aad9-texture-13.unity3d` | `Poisonous` | Texture2D | 256×256 |

### `minion.venom`

Выбран: `initial_base_global-8411aad9-texture-20.unity3d:Venomous`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-45e37529-mesh-0.unity3d` | `Venomous_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-8411aad9-texture-20.unity3d` | `Venomous` | Texture2D | 256×256 |

### `minion.reborn`

Выбран: `initial_base_global-8411aad9-texture-26.unity3d:RebornMinionGlow`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_01` | Mesh | 0×0 |
| 2 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_02` | Mesh | 0×0 |
| 3 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_03` | Mesh | 0×0 |
| 4 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_04` | Mesh | 0×0 |
| 5 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_05` | Mesh | 0×0 |
| 6 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_06` | Mesh | 0×0 |
| 7 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_07` | Mesh | 0×0 |
| 8 | `initial_base_global-1483ae2c-mesh-0.unity3d` | `mesh_RebornFragment_08` | Mesh | 0×0 |
| 9 | `initial_base_global-8411aad9-texture-26.unity3d` | `RebornMinionGlow` | Texture2D | 256×256 |
| 10 | `initial_base_global-8411aad9-texture-26.unity3d` | `RebornMinionGlow_Underlay` | Texture2D | 256×256 |
| 11 | `initial_base_global-8411aad9-texture-7.unity3d` | `Card_Play_Ally_Reborn_Shadow_Legendary` | Texture2D | 256×256 |

### `minion.deathrattle`

Выбран: `initial_base_global-41caf0cf-texture-1.unity3d:GenFX_Deathrattle_Skull`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DeathRattleSkull_mesh` | Mesh | 0×0 |
| 2 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail1` | Mesh | 0×0 |
| 3 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail2` | Mesh | 0×0 |
| 4 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail3` | Mesh | 0×0 |
| 5 | `initial_base_global-41caf0cf-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail4` | Mesh | 0×0 |
| 6 | `initial_base_global-41caf0cf-texture-1.unity3d` | `GenFX_Deathrattle_RedSkull` | Texture2D | 256×256 |
| 7 | `initial_base_global-41caf0cf-texture-1.unity3d` | `GenFX_Deathrattle_Skull` | Texture2D | 256×256 |
| 8 | `initial_base_global-41caf0cf-texture-6.unity3d` | `GenFX_Hero_Deathrattle_Echo` | Texture2D | 128×128 |
| 9 | `initial_base_global-41caf0cf-texture-6.unity3d` | `GenFX_Hero_Deathrattle_Glow` | Texture2D | 128×128 |
| 10 | `initial_base_global-5c47a539-texture-0.unity3d` | `Alar_Deathrattle_AshPileGround` | Texture2D | 256×256 |
| 11 | `initial_base_global-5c47a539-texture-0.unity3d` | `Alar_Deathrattle_LingeringFlame_Areas` | Texture2D | 64×64 |
| 12 | `initial_base_global-6eb8705c-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail1` | Mesh | 0×0 |
| 13 | `initial_base_global-6eb8705c-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail2` | Mesh | 0×0 |
| 14 | `initial_base_global-6eb8705c-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail3` | Mesh | 0×0 |
| 15 | `initial_base_global-6eb8705c-mesh-0.unity3d` | `DragonriderTalritha_Deathrattle_Trail4` | Mesh | 0×0 |

### `hero.armor`

Выбран: `initial_base_global-8411aad9-texture-10.unity3d:Armor_D_Light`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-texture-1.unity3d` | `Armor_D` | Texture2D | 256×256 |
| 2 | `initial_base_global-8411aad9-texture-10.unity3d` | `Armor_D_Light` | Texture2D | 512×512 |
| 3 | `initial_base_global-8411aad9-texture-7.unity3d` | `ArmorGlow1` | Texture2D | 256×256 |

### `bob.portrait`

Выбран: `essential_base_global-texture-0.unity3d:brassRing_bob_alpha`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-texture-0.unity3d` | `brassRing_bob_alpha` | Texture2D | 512×512 |
| 2 | `initial_base_global-8411aad9-texture-2.unity3d` | `BaconGenFX_HeroFrame_Bartender` | Texture2D | 512×512 |
| 3 | `initial_base_global-cc93fc01-mesh-0.unity3d` | `RUC_BGBartenderPortrait_Choose` | Mesh | 0×0 |
| 4 | `initial_base_global-cc93fc01-mesh-0.unity3d` | `RUC_BGBartenderPortrait_Random` | Mesh | 0×0 |
| 5 | `initial_bgs_global-c05a2d0e-texture-0.unity3d` | `MG_Hero_Tuxedo_Bob_final` | Sprite | 275×275 |
| 6 | `initial_bgs_global-c05a2d0e-texture-0.unity3d` | `MG_Hero_Tuxedo_Bob_final` | Texture2D | 275×275 |

### `gold.coin`

Выбран: `essential_base_global-texture-0.unity3d:GoldCoin`

| # | Бандл | Объект | Тип | Размер |
|---|---|---|---|---|
| 1 | `essential_base_global-mesh-0.unity3d` | `CoinGlint` | Mesh | 0×0 |
| 2 | `essential_base_global-mesh-0.unity3d` | `Coin_Mana_mesh` | Mesh | 0×0 |
| 3 | `essential_base_global-mesh-0.unity3d` | `Coin_Mana_mesh` | Mesh | 0×0 |
| 4 | `essential_base_global-texture-0.unity3d` | `CoinB_D` | Texture2D | 512×256 |
| 5 | `essential_base_global-texture-0.unity3d` | `CoinB_N` | Texture2D | 512×256 |
| 6 | `essential_base_global-texture-0.unity3d` | `CoinB_S` | Texture2D | 128×64 |
| 7 | `essential_base_global-texture-0.unity3d` | `GoldCoin` | Texture2D | 128×128 |
| 8 | `essential_base_global-texture-1.unity3d` | `Coin_Mana` | Texture2D | 128×128 |
| 9 | `essential_base_global-texture-1.unity3d` | `coinGlowRing_boot` | Texture2D | 256×256 |
| 10 | `essential_base_global-texture-2.unity3d` | `Coin_Glow_Proposed` | Texture2D | 256×256 |
| 11 | `initial_base_global-c410346c-mesh-0.unity3d` | `CoinGlow_Mesh` | Mesh | 0×0 |
| 12 | `initial_base_global-c9f52d29-mesh-0.unity3d` | `CoinFace` | Mesh | 0×0 |
| 13 | `initial_base_global-c9f52d29-mesh-1.unity3d` | `Coin_Flames_Mesh_01` | Mesh | 0×0 |
| 14 | `initial_base_global-c9f52d29-texture-15.unity3d` | `CoinGlow` | Texture2D | 256×256 |
| 15 | `initial_base_global-f53ac095-mesh-0.unity3d` | `Gold_Coin_mesh` | Mesh | 0×0 |
| 16 | `initial_bgs_global-8411aad9-texture-0.unity3d` | `BaconStoreCoin` | Texture2D | 256×256 |
| 17 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `Coin` | Mesh | 0×0 |
| 18 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `Coin1` | Mesh | 0×0 |
| 19 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `Coin2` | Mesh | 0×0 |
| 20 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `Coin3` | Mesh | 0×0 |
| 21 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `Coin4` | Mesh | 0×0 |
| 22 | `initial_bgs_global-9f496f52-mesh-1.unity3d` | `CoinCounter` | Mesh | 0×0 |

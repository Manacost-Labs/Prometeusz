# Звук: клиент Hearthstone и наш плеер

Проверено 22 декабря 2026, пакет графики `37.2.2.260747`, ветка `t3/client-sound-cues`. Сессия 7 из
[fidelity.md](fidelity.md), строки 76 и 77. На слух с игрой не сравнивалось: записи со звуком нет, а на этом Mac звук
выключен. Сравнивались данные клиента (`fsm.json`, `clips.json`, `scene.json`, `finishers/*.json`), `sounds.json` пакета
и то, что планирует код. Код звука: `packages/scene/src/sound/`.

## Как читать таблицы

- **Время** у клиента: секунды от начала его эффекта. У нас: миллисекунды от начала шага при ×1.
- **Громкость** (гр.): множитель клипа, как в `sounds.json`. **Тон**: скорость воспроизведения, 1 = как записан.
- Статус: **да** — совпадает с данными; **исправлено** — исправлено в этой ветке; **нет клипа** — звука нет в пакете;
  **допущение** — данных не хватает, выбрано нами.
- `эффект+N`: через N мс после начала эффекта сцены, как он нарисован.

## Обычная партия

| Событие | Клиент по данным | У нас | Статус |
|---|---|---|---|
| Смена хода: кнопка | клипы `ENDTURN_YOUR_TURN_sound` и `ENDTURN_WAITING_sound` дают `PlaySound` на 0 с, то есть кнопка звучит в обе стороны | `std.turn.end` (`FX_EndTurnFlip`, гр. 0,7) на 325 мс, когда кнопка у нас меняется, на ходу любой стороны | **исправлено**: звучал в конце партии. Что в обоих клипах именно `FX_EndTurnFlip` — допущение |
| Начало нашего хода | `ALERT_YourTurn_0v2`, гр. 1 | `std.turn.start` на 0 | да |
| Мана наполняется | `m_SoundOnRefreshPath` = `mana_crystal_refresh` | `std.mana` на 325 мс, вместе с кристаллами | **исправлено**: звучала на 0 |
| Мана тратится, новый кристалл, временный | `mana_crystal_expend`, `mana_crystal_add`, `TEMP_Mana_Spent_01`, все гр. 1 | тишина | нет клипа |
| Конец партии | экраны победы и поражения (ниже) | переворота кнопки больше нет | **исправлено** |
| Карта в руку | `FX_MinionSummon_Cast`, гр. 1; у заклинания и оружия звука в FSM нет | `std.hand.summon(.hero/.location)` с эффектом | да |
| Карта из руки | `FX_MinionSummon_Cast`, гр. 1 | `std.hand.out(.weapon/.location/.hero)` на 0 | да |
| Призыв существа | `FX_MinionSummon_Drop`, гр. 0,75, тон 0,9–1,1, на 0,983 с (соперник и золотое 0,913) | в момент касания стола: призыв эффект+483, своя карта из руки эффект+500 (соперник и золотое на 30–35 мс раньше) | **исправлено**: опаздывал на 0,5 с, часто терялся со сменой шага |
| Голос карты при розыгрыше | `CardDef.m_PlayEffectDef` | с первым эффектом призыва карты, иначе на 0 | нет клипа: голосов карт Стандарта в пакете нет. Момент — допущение |
| Замах существа | `FX_Minion_AttackLaunch`, гр. 1, на 0 с `AllyAttack_*_BIRTH` | `attack`, `attack.opponent` на 0 | да |
| Замах героя | `Hero_Attack_Generic_Start_01`, гр. 1 | `hero.attack` на 0 | да |
| Удар существа по силе | 0–4 и 5–19 `FX_Minion_AttackImpact`, 20–29 `…ImpactMid`, 30+ `…ImpactLarge`, тон 0,9–1,1 | `impact.small`, `impact`, `.large`, `.mega` в момент удара | да |
| Удар героя по силе | 0–4 и 5–14 `FX_Minion_AttackImpact`, 15–24 `Mid`, 25+ `Large` | `hero.impact.*` в момент удара | да |
| Число урона по герою | `SFX_BloodSplatHealth`, гр. 1; по броне `SFX_BloodSplatArmor`, 0,08 с | тишина | нет клипа |
| Броня | `Shared_Armor_Equip_1`, `_Damage_1`, `_Destroyed_1`, гр. 0,8 | тишина | нет клипа |
| Божественный щит разбит | в состоянии `Death` звука нет; `DivineShield_Upgrade_Destroy_Sound` играет `RecoverDivineShield`, гр. 0,8 | тот же клип, гр. 1, эффект+600, когда летят осколки | **исправлено** время (было за 0,6 с до осколков). Сам клип — замена, допущение |
| Божественный щит получен | `spell_DivineShield_target_1`, гр. 1 | тишина | нет клипа |
| Смерть существа | один из `Minion_Death_01…06`, гр. 1, тон 0,9–1,1, на 0 | `death` с эффектом, плюс голос смерти карты | да (голоса Стандарта: нет клипа) |
| Оружие появляется | `hero_weapon_draw`, гр. 0,8, на 0,683 с | `std.weapon.summon(.opponent)`, эффект+683 | да |
| Оружие ломается | `Weapon_Destruction_01`, гр. 1 | `std.weapon.death` с эффектом | да |
| Оружие прячется и достаётся | звук самого префаба, гр. 0,6 | тишина | нет клипа, имя не выгружено |
| Секрет сработал | баннер: `window_alt_expand` гр. 0,4 и `window_alt_shrink` гр. 0,2 на 2,0 с; значок: `FX_Secret_Trigger` гр. 0,7 | баннер — на 0 и 2,0 с | баннер да; значок — нет клипа |
| Секрет положен | звук самого префаба | тишина | нет клипа, имя не выгружено |
| Задание | прогресс `LegendaryQuest_Progress` гр. 0,75; готово: `Quest_Complete_Jingle` 1, `quest_complete_pop_up` 1, `tavern_crowd…positive_5` 0,4; взято: `LegendaryQuest_Start` | `std.quest.trigger`, `std.quest.complete` | да; взятое — нет клипа |
| Локация | `LocationToken_Play_Sound` гр. 0,45 на 0; `LocationToken_Drop_sound` гр. 0,9 на 0,983 с (соперник 0,913); смерть `LocationToken_Destroyed_sound` | то же, с эффектом | да |
| Двери локации | `LocationToken_DoorsClose_sound`, `…OpenHalf…`, `…OpenFull…`, гр. 1 | тишина | нет клипа |
| Сила героя использована | `hero_power_icon_flip_off`, гр. 0,75 | `hero.power` на 0 | да |
| Усталость | карта `Fatigue_card_draw` гр. 1; дым `Fatigue_DismissPoof_01…03` гр. 0,75; удар по герою на 1,0 с: `ReaperStrike` 0,9, `SmokeDamage` 0,8, `blade_shing` 0,9 | дым и удар с эффектами | да; сама карта — нет клипа |
| Муллиган | кнопка: `floating_button_appears` и `floating_button_press`, гр. 0,5 | тишина | нет клипа |
| Немота, маскировка, кража жизни, пробуждение, лёд разбит | `silence_target_1` 1, `stealth_on` 0,6, `Card_Play_Ally_Lifesteal_Sound` 1, `Card_Play_Ally_Dormant_Shatter` 0,7, `SFX_Shatter` 1 (герой 0,7) | тишина | нет клипа |
| Герой погиб | `hero_portrait_crack_1` гр. 0,8, `hero_portrait_explode_1` гр. 0,9 на 0,5 с | `hero.death` | да |
| Герой соперника погиб, мы победили | то же и `victory_fireworks` гр. 0,5 на 2,167 с | `std.hero.win` | да |
| Экран победы и поражения | `victory_screen_start` и петля `fireworks sound loop`; `defeat_screen_start` и петля `thunder sound loop`; уход `banner_shrink` гр. 0,4 | тишина | нет клипа |

## Поля сражений

| Событие | Клиент по данным | У нас | Статус |
|---|---|---|---|
| Начало хода | `CornerFlipTo_Recruit` гр. 1 на 0, `Recruit_Popup` гр. 1 на 0,7 с | `turn.start` | **исправлено**: второй звук пропадал, если следующий шаг начинался раньше 0,7 с |
| Начало боя | `CornerFlipTo_Combat` гр. 1 на 0, `Combat_Popup` гр. 1 на 0,85 с | `combat.start` | **исправлено**: то же |
| Покупка | `SFX_Coin` гр. 0,9; через 0,35 с `mana_crystal_refresh` гр. 0,8 **тон 1,2** и `CoinBag_Underlay_Play_2` гр. 0,45 **тон 1,3** | `coins.buy` | **исправлен** тон (был 1). `SFX_Coin` в пакете стоит как `Coin_Missile_Sound` |
| Продажа | `GadgetzanAuctioneer_card_spawn_coins_No_Delay` гр. 0,75 **тон 1,1**; монеты гр. 1 | `sell`, `coins.sell` на 0 | **исправлен** тон |
| Обновление таверны | `Minion_Summon_Minion_01` гр. 0,6 на 0,3 с, `Minion_Drop_Basic_1…5` гр. 0,45 на 1,1 с | один раз на обновление: на 0 и на 270 мс, когда ряд лёг | **исправлено**: ряд ложится за 270 мс, а стук был на 1100 |
| Заморозка | `Mage_FrostNovaCast_New`, гр. 1 | `freeze` на 0 | да |
| Улучшение таверны | звук префаба `BaconTechLevelRibbon` (состояние 5), гр. 1 | тишина | нет клипа, имя не выгружено |
| Тройка | `BG_StarMissile_1` гр. 0,4 **тон 0,9** на 0,35 с; золотая: `Treasure_Cards_Appear` гр. 0,48 и `add_card_to_hand_1…3` гр. 0,35 | `triple.merge`, `triple.spawn` | **исправлен** тон |
| Раскопка | у баннера выбора четыре клипа, у кнопки `floating_button_*` | тишина | нет клипа |
| Существо куплено, сыграно, призвано | как в обычной партии | сыгранное: касание на 550 мс; призыв: эффект+483 | **исправлено** |
| Триггер | один из `Trigger_Effect_Cast_01…03`, гр. 1 | `trigger` на 0 | да |
| Яд | `Trigger_Effect_Cast_01…03`; токсичность `Poison_Bottle_Break_Sound` гр. 1 | `poisonous` в момент удара | да; токсичность — нет клипа |
| Возрождение | `reborn_activate`, гр. 0,6, на 0,4 с | `reborn`, эффект+400 | да |
| Провокация, неистовство ветра | `taunt_shield_up` 1 и `taunt_shout` 0,9 на 0,6 с; `Shaman_Windfury_Impact` 0,5 | `taunt`, `windfury.burst` | да; снятая провокация `taunt_shield_break` — нет клипа |
| Бафф, предсмертный хрип | звука в FSM нет | тишина | да |
| Конец боя: звёзды | `BG_StarBurst_1…3` гр. 0,8 на 0; `spell_Holy_projectile` гр. 0,55 на 1,9 с; `BG_StarImpact` гр. 0,75 на 2,4 с | `end.round.hero`: 0, 950 и 1450 мс, как летят звёзды | **исправлено**: полёт и вспышка звучали на 0,95 с позже картинки |
| Конец боя: бросок героя | как атака героя | `hero.attack` за 270 мс до удара; с финишером не звучит | **исправлено**: замаха не было слышно |
| Финишер | `…_Cast_Sound` на 0,01 с и `…_Impact_Sound` (ниже) | тишина, удар по силе остаётся | нет клипа |
| Божество | появление `Card_Play_Hero_Trigger_Begin_Sound`, срабатывание `…_Aura_Sound`, гр. 0,9; уход `…_Death_Sound` | `hero.deity.action` | да; уход — нет клипа |
| Выбор героя, соперник | `BG_OppsToLeft`, `BG_HeroDescend`, `BG_HeroSocket`, `BG_OppsFanOut` (2,5 с), гр. 1 | тишина | нет клипа |
| Место 1–8 | общий `Expand_Up` гр. 1 и петля `golden glow sound loop`; 1-е место и победа `Placement_1st`, `Placement_Win` (`Audio/Sound1…3`), поражение `Placement_Lost` (`Audio/Sound1`); уход `banner_shrink` 0,4 | тишина | нет клипа |
| Музыка таверны и боя | плейлисты 236 и 237 | тишина | нет в пакете |

## Эффекты, которых сцена ещё не вызывает (строка 77)

Звук ищется по имени эффекта. Как только сцена начнёт выдавать эффект с этим именем, он зазвучит сам, отдельной
правки в `sound/` не нужно.

| Эффект | Звук | Когда |
|---|---|---|
| `button.summon` | `new_hero_power_flip_on`, гр. 0,75 | с эффектом; несколько кнопок сразу — один раз |
| `hand.summon.tier`, `hand.summon.out.tier` | `FX_MinionSummon_Cast`, гр. 1 | с эффектом |
| `refresh.in` | `Minion_Summon_Minion_01` гр. 0,6 и `Minion_Drop_Basic` гр. 0,45 | 0 и 270 мс. Если он есть в шаге, общий `refresh` не звучит |
| `summon.out` | `Minion_Summon_Minion_02` и `FX_MinionSummon03_CardActivated_05`, гр. 1 | с эффектом |
| `hero.spawn`, `hero.spawn.opponent` | `Minion_Summon_Minion_01`, гр. 1 | с эффектом; оба героя сразу — один раз |
| `hero.deity.birth` | `Card_Play_Hero_Trigger_Begin_Sound`, гр. 0,9 | с эффектом |
| `finisher.<имя>` | появится с клипами: `Cast` и `Impact` с `delay` из таблицы ниже | с эффектом |

`refresh.in` на ряд с задержкой между картами больше 40 мс прозвучит на каждую карту, но не больше трёх сразу. Чтобы ряд
звучал один раз, эффекты ряда должны начинаться вместе.

## Наложение, скорость, перемотка

- **Что ограничивает клиент.** В данных есть только пределы отдельных действий, один экземпляр за время: локация 0,1 с
  (смерть 0,2), знак божества 0,2, улучшенный щит 0,2, золотая карта тройки 0,3. Они перенесены в `LIMIT_S`. Общих
  пределов клиента (`SoundConfig`) в пакете нет.
- **Наши пределы (допущение).** Один и тот же звук в пределах 40 мс играет один раз; одинаковых сразу не больше 3, всего
  не больше 16. При переполнении затихает самый старый; раньше выбрасывался новый.
- **Лимитер.** Общий, порог −2 дБ. Одиночный тихий звук он не меняет. Нужен и без боя: у клипов смерти и удара пик
  выше единицы (до 1,2).
- **Скорость.** ×2 и ×4 сближают звуки, тон не меняют.
- **Смена шага.** Начатое событие доигрывает и свой поздний звук; событие, до которого шаг не дошёл, не звучит.
- **Пауза** даёт текущему шагу доиграть вместе с его звуком. **Перемотка** и выключение звука гасят всё за 60 мс.

Проверка без звука: пять партий из `packages/hpr/test/fixtures` при ×1, ×2 и ×4 прогнаны через микшер на условных часах
и сведены в `OfflineAudioContext` (Chromium).

| | До лимитера | После |
|---|---|---|
| Наибольший пик | 2,84 | 0,96 |
| Отсчётов выше 1 | от 16 до 11 637 на партию | 0 |
| Звуков после перемотки | — | 0 |

Обрыв и выключение звука проверены на синусе в Chromium, WebKit и Firefox: скачок между соседними отсчётами такой же, как
у самой волны (0,0039). Отдельно на живом `AudioContext` в Chromium: после перемотки, выключения и закрытия сцены не
остаётся ни одного звука.

## Что выгрузить в пакет

Имена точные, из данных клиента. Где имени нет, указан префаб.

**Финишеры** (`Cast` везде на 0,01 с):

| Клипы | `Impact`, с |
|---|---|
| `BGSFX_VioletHold_Large_Cast_Sound`, `BGSFX_VioletHold_Large_Impact_Sound` | 1,727 |
| `BGSFX_VioletHold_Small_Cast_Sound`, `BGSFX_VioletHold_Small_Impact_Sound` | 1,243 (соперник 1,293) |
| `CATAFX_Cataclysm_Large_Cast_Sound`, `CATAFX_Cataclysm_Large_Impact_Sound` | 1,260 |
| `CATAFX_Cataclysm_Small_Cast_Sound`, `CATAFX_Cataclysm_Small_Impact_Sound` | 0,877 |
| `BGStrike_Silvermoon_Epic_Cast_Sound`, `BGStrike_Silvermoon_Epic_Impact_Sound` | 1,027 |
| `BGStrike_Silvermoon_Rare_Cast_Sound`, `BGStrike_Silvermoon_Rare_Impact_Sound` | 1,177 (соперник 1,193) |

Ключ события — имя эффекта сцены (`finisher.<имя файла>`), `delay` — время из таблицы.

**Обе игры:** `SFX_BloodSplatHealth`, `SFX_BloodSplatArmor`, `SFX_BloodSplatCorpses`, `Shared_Armor_Equip_1`,
`Shared_Armor_Damage_1`, `Shared_Armor_Destroyed_1`, `spell_DivineShield_target_1`, `DivineShield_Upgrade_Sound`,
`DivineShield_Upgrade_GetHit_Sound`, `taunt_shield_break`, `SFX_Shatter`, `stealth_on`, `silence_target_1`,
`Card_Play_Ally_Lifesteal_Sound`, `Card_Play_Ally_Dormant_Shatter`, `Poison_Bottle_Break_Sound`,
`floating_button_appears`, `floating_button_press`, `floating_button_mouseover`, `banner_shrink`.

**Обычная партия:** `mana_crystal_add`, `mana_crystal_expend`, `TEMP_Mana_Spent_01`, `ManaTempSpawn`, `FX_Secret_Trigger`,
`Card_Play_Secret_Wanderer_Sound`, `LocationToken_DoorsClose_sound`, `LocationToken_DoorsOpenHalf_sound`,
`LocationToken_DoorsOpenFull_sound`, `LegendaryQuest_Start`, `Sigil_Icon_Base_Cast`, `Sigil_Icon_Base_Trigger`,
`Fatigue_card_draw`, `victory_screen_start`, `fireworks sound loop`, `defeat_screen_start`, `thunder sound loop`; голоса
карт Стандарта (сборка пакета с `--cards all`, сейчас `bg`).

**Поля:** `BG_OppsToLeft`, `BG_HeroDescend`, `BG_OppsFanOut`, `BG_HeroSocket`, `Card_Play_Hero_Trigger_Death_Sound`,
`Expand_Up`, `golden glow sound loop`, звуки `Placement_1st` и `Placement_Win` (`Audio/Sound1…3`), `Placement_Lost`
(`Audio/Sound1`); баннер выбора: `CS2_062_Warlock_Hellfire_Cast` (гр. 0,25), `BARFX_RankedSpell_Upgrade_Impact_Fel_Warlock_Sound`
(0,7), `DMFFX_DeckofChaos_Deck_Impact_Sound` (0,55, тон 1,167), `FX_Warlock_E_SuckIn` (0,65, тон 1,417).

**Нужны имена, в данных только ссылка на сам префаб:** `BaconTechLevelRibbon` (улучшение таверны), `EndTurnButton` и
`ButtonMesh` (подтвердить `FX_EndTurnFlip`), `Card_Play_Weapon_Sheathe` и `Card_Play_Weapon_Unsheathe`,
`Card_Play_Secret_*`, `Card_Play_Ally_BattleCry`, `Card_Play_Ally_Enrage`, четыре `FX_Ally_Attack_Impact_Battlegrounds_*`
(звуки удара существ на Полях сейчас взяты из общих префабов), плейлисты 236 и 237, общий `SoundConfig`.

## Правки в чужих файлах

Не сделаны: файлы вне этой задачи.

1. **`pipeline/hp_assets/sounds/reader.py`, `sounds_of_action`.** У `AudioPlayClipAction` не читается `m_Pitch`, поэтому в
   пакете нет тона покупки, продажи и тройки. Нужно умножать тон звука на `m_Pitch`. Пока тон задан в `sound/plan.ts`
   (`PITCH`); тон из пакета важнее.
2. **`packages/scene/src/scene.ts`, `cuesOf`.** Передать звуку часы эффекта и настоящий поворот кнопки:

   ```ts
   // импорт: добавить STD_KEYS к './constructed/standard.ts'
   const turn = STD_KEYS.endTurn;
   return stepCues({
     // …как сейчас…
     ...(turn in tl.next.objects ? { flips: tl.prev.objects[turn]?.used !== tl.next.objects[turn]?.used } : {}),
     fx: list.map((e) => ({ effect: e.effect, start: e.start, key: e.key, cardId: e.cardId ?? cardOf(e.key), warp: e.warp })),
   });
   ```

   Без неё остаются две неточности. Если партию начинает соперник, на его первом ходу слышен лишний переворот: кнопка
   уже «Ход противника». Существо, ставшее золотым на столе, стучит на 483 мс вместо 300.
3. **`docs/scene.md`, раздел Sound** описывает прежнее поведение: `End` → `std.turn.end`, 16 звуков с отбросом новых.

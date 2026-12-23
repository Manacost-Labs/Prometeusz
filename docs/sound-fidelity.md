# Звук: клиент Hearthstone и наш плеер

Проверено 22 декабря 2026, пакет графики `37.2.2.260747` со звуками (183 события, 12 002 клипа), ветка
`t3/client-sound-cues-2`. Сессия 7 из [fidelity.md](fidelity.md), строки 76 и 77. На слух с игрой не сравнивалось: записи
со звуком нет, звук при проверке не включался. Сравнивались данные клиента (`fsm.json`, `clips.json`, `scene.json`, `finishers/*.json`), `sounds.json` пакета
и то, что планирует код. Код звука: `packages/scene/src/sound/`; `table.ts` озвучивает то, что делает сам стол, в момент
начала дорожки, которая это рисует.

## Как читать таблицы

- **Время** у клиента: секунды от начала его эффекта. У нас: миллисекунды от начала шага при ×1.
- **Громкость** (гр.): множитель клипа, как в `sounds.json`. **Тон**: скорость воспроизведения, 1 = как записан.
- Статус: **да** — совпадает с данными; **исправлено** — исправлено в первой ветке звука; **подключено** — клип появился в
  пакете и подключён; **тишина** — клип в пакете есть, но звучать не может, причина рядом; **допущение** — данных не
  хватает, выбрано нами.
- `эффект+N`: через N мс после начала эффекта сцены, как он нарисован.

## Обычная партия

| Событие | Клиент по данным | У нас | Статус |
|---|---|---|---|
| Смена хода: кнопка | клипы `ENDTURN_YOUR_TURN_sound` и `ENDTURN_WAITING_sound` дают `PlaySound` на 0 с, то есть кнопка звучит в обе стороны | `std.turn.end` (`FX_EndTurnFlip`, гр. 0,7), когда кнопка начинает переворот: на 0, на ходу любой стороны | **исправлено**: звучал в конце партии, потом на 325 мс, хотя кнопка уже переворачивалась с 0. Что в обоих клипах именно `FX_EndTurnFlip` — допущение |
| Начало нашего хода | `ALERT_YourTurn_0v2`, гр. 1 | `std.turn.start` на 0 | да |
| Мана наполняется | `m_SoundOnRefreshPath` = `mana_crystal_refresh` | `std.mana`, когда кристаллы начинают наполняться: на 0 нашего хода и там, где их вернула карта | **исправлено**: на 325 мс кристаллы уже наполнялись. Много кристаллов сразу — один звук |
| Мана тратится, новый кристалл, временный | `mana_crystal_expend`, `mana_crystal_add`, `TEMP_Mana_Spent_01`, все гр. 1 | `std.mana.spend`, `std.mana.temp.spend` с началом гашения кристалла; `std.mana.add`, `std.mana.temp.add` с эффектом нового кристалла. Только наши: у соперника на столе число | **подключено** |
| Конец партии | экраны победы и поражения (ниже) | переворота кнопки больше нет | **исправлено** |
| Карта в руку | `FX_MinionSummon_Cast`, гр. 1; у заклинания и оружия звука в FSM нет | `std.hand.summon(.hero/.location)` с эффектом | да |
| Карта из руки | `FX_MinionSummon_Cast`, гр. 1 | `std.hand.out(.weapon/.location/.hero)` на 0 | да |
| Призыв существа | `FX_MinionSummon_Drop`, гр. 0,75, тон 0,9–1,1, на 0,983 с (соперник и золотое 0,913) | в момент касания стола: призыв эффект+483, своя карта из руки эффект+500 (соперник и золотое на 30–35 мс раньше) | **исправлено**: опаздывал на 0,5 с, часто терялся со сменой шага |
| Голос карты при розыгрыше | `CardDef.m_PlayEffectDef` | с первым эффектом призыва карты, иначе на 0; русский, если его нет — английский | **подключено**. Момент — допущение |
| Замах существа | `FX_Minion_AttackLaunch`, гр. 1, на 0 с `AllyAttack_*_BIRTH` | `attack`, `attack.opponent` на 0 | да |
| Замах героя | `Hero_Attack_Generic_Start_01`, гр. 1 | `hero.attack` на 0 | да |
| Удар существа по силе | 0–4 и 5–19 `FX_Minion_AttackImpact`, 20–29 `…ImpactMid`, 30+ `…ImpactLarge`, тон 0,9–1,1 | `impact.small`, `impact`, `.large`, `.mega` в момент удара | да |
| Удар героя по силе | 0–4 и 5–14 `FX_Minion_AttackImpact`, 15–24 `Mid`, 25+ `Large` | `hero.impact.*` в момент удара | да |
| Число урона по герою | `SFX_BloodSplatHealth`, гр. 1; по броне `SFX_BloodSplatArmor`, 0,08 с | тишина | **тишина**: в `spell:std.hero.damage` звук есть у вариантов «цена здоровьем, бронёй, трупами», у обычного (0) его нет, а вариант ставит код клиента. Чем оплачена карта, файл партии не говорит. `hero.hit.corpses` — пустой клип |
| Броня | `Shared_Armor_Equip_1`, `_Damage_1`, `_Destroyed_1`, гр. 0,8 | первая броня `hero.armor.gain`, убыло `hero.armor.hit`, кончилась `hero.armor.break` на +300 мс (сначала щит дрожит); обе игры | **подключено** |
| Божественный щит разбит | в состоянии `Death` звука нет; `DivineShield_Upgrade_Destroy_Sound` играет `RecoverDivineShield`, гр. 0,8 | тот же клип, гр. 1, эффект+600, когда летят осколки | **исправлено** время (было за 0,6 с до осколков). Сам клип — замена, допущение |
| Божественный щит получен | `spell_DivineShield_target_1`, гр. 1 | `divine.shield.gain`, начало появления щита +600 мс, как в FSM; обе игры. `divine.shield.upgrade(.hit)` — усиленный щит (Торет), в файле его не отличить | **подключено**; усиленный — тишина |
| Смерть существа | один из `Minion_Death_01…06`, гр. 1, тон 0,9–1,1, на 0 | `death` с эффектом, плюс голос смерти карты | да, голоса **подключены** |
| Оружие появляется | `hero_weapon_draw`, гр. 0,8, на 0,683 с | `std.weapon.summon(.opponent)`, эффект+683 | да |
| Оружие ломается | `Weapon_Destruction_01`, гр. 1 | `std.weapon.death` с эффектом | да |
| Оружие прячется и достаётся | звук самого префаба, гр. 0,6 | `std.weapon.sheathe` с началом створок, `std.weapon.unsheathe` на +200 мс | **подключено** |
| Секрет сработал | баннер: `window_alt_expand` гр. 0,4 и `window_alt_shrink` гр. 0,2 на 2,0 с; значок: `FX_Secret_Trigger` гр. 0,7 | баннер — на 0 и 2,0 с; значок `std.secret.trigger` (у бродяги свой) вместе с баннером | да; значок **подключён** |
| Секрет положен | звук самого префаба | `std.secret.play.<класс>` с началом его рождения; наш и соперника | **подключено** |
| Задание | прогресс `LegendaryQuest_Progress` гр. 0,75; готово: `Quest_Complete_Jingle` 1, `quest_complete_pop_up` 1, `tavern_crowd…positive_5` 0,4; взято: `LegendaryQuest_Start` | `std.quest.trigger`, `std.quest.complete`; взято — `std.quest.start`, когда значок появляется | да; взятое **подключено** |
| Локация | `LocationToken_Play_Sound` гр. 0,45 на 0; `LocationToken_Drop_sound` гр. 0,9 на 0,983 с (соперник 0,913); смерть `LocationToken_Destroyed_sound` | то же, с эффектом | да |
| Двери локации | `LocationToken_DoorsClose_sound`, `…OpenHalf…`, `…OpenFull…`, гр. 1 | `std.location.close` с началом закрытия, `.half` — приоткрывание, `.open` — когда створки проходят середину | **подключено** |
| Сила героя использована | `hero_power_icon_flip_off`, гр. 0,75 | `hero.power` на 0 | да |
| Усталость | карта `Fatigue_card_draw` гр. 1; дым `Fatigue_DismissPoof_01…03` гр. 0,75; удар по герою на 1,0 с: `ReaperStrike` 0,9, `SmokeDamage` 0,8, `blade_shing` 0,9 | карта `std.fatigue.card`, когда она появляется (каждая из нескольких); дым и удар с эффектами | да; карта **подключена** |
| Муллиган | кнопка: `floating_button_appears` и `floating_button_press`, гр. 0,5 | тишина | **тишина**: кнопка подтверждения не нарисована. Монета второго игрока: `mulligan.coin.card`, когда её карта появляется |
| Немота, маскировка, кража жизни, пробуждение, лёд разбит | `silence_target_1` 1, `stealth_on` 0,6, `Card_Play_Ally_Lifesteal_Sound` 1, `Card_Play_Ally_Dormant_Shatter` 0,7, `SFX_Shatter` 1 (герой 0,7) | `std.silence`, `stealth.gain`, `std.dormant.break` с началом своей анимации; лёд — `frozen.break` с эффектом, у героя `std.hero.frozen.break`; кража жизни `std.lifesteal` со звездой своего значка, у заклинания и героя (звезды нет) — с числом лечения; только если файл назвал срабатывание | **подключено**; у заклинания момент — допущение |
| Герой погиб | `hero_portrait_crack_1` гр. 0,8, `hero_portrait_explode_1` гр. 0,9 на 0,5 с | `hero.death` | да |
| Герой соперника погиб, мы победили | то же и `victory_fireworks` гр. 0,5 на 2,167 с | `std.hero.win` | да |
| Экран победы и поражения | `victory_screen_start` и петля `fireworks sound loop`; `defeat_screen_start` и петля `thunder sound loop`; уход `banner_shrink` гр. 0,4 | `std.victory.screen`, `std.defeat.screen`, когда экран появляется; петля один раз: фейерверк на +6 с, гром на +1 с. Уход экрана не рисуется | **подключено**; один проход петли — допущение: конец партии остаётся на экране сколько угодно |
| Боевой клич | `Battlecry_1`, гр. 0,8, в состоянии Action | `std.battlecry`, когда свечение под существом гаснет; обе игры | **подключено** |
| Исступление, снятая провокация | `enrage` гр. 1; `taunt_shield_break` гр. 1 | `std.enrage`; `taunt.break` с началом раскола щита | **подключено** |
| Печать | `Sigil_Icon_Base_Cast`; `Sigil_Icon_Base_Trigger` через 0,5 с | `std.sigil.play`, когда значок появляется; `std.sigil.trigger`, когда уходит, +500 мс | **подключено** |
| Канат | кнопка раскрывается и фитиль разматывается, гр. 1; фитиль петлёй 0,4; музыка 0,7; в конце взрыв и переворот, гр. 1 | `turn.timer.*`, раздел «Канат» | **подключено**; сам канат не нарисован |
| Раскопка: кнопка «Скрыть» | `floating_button_appears`, `floating_button_press` на 0,2 с, гр. 0,5 | `button.appear` с кнопкой, `button.press`, когда она уходит, +200 мс; обе игры | **подключено** |
| Клики по столу | `std.board.lightbugs`: грифон, колокол, двери | тишина | **тишина**: это щелчки мышью игрока, в файле их нет |

## Поля сражений

| Событие | Клиент по данным | У нас | Статус |
|---|---|---|---|
| Начало хода | `CornerFlipTo_Recruit` гр. 1 на 0, `Recruit_Popup` гр. 1 на 0,7 с | `turn.start` | **исправлено**: второй звук пропадал, если следующий шаг начинался раньше 0,7 с |
| Начало боя | `CornerFlipTo_Combat` гр. 1 на 0, `Combat_Popup` гр. 1 на 0,85 с | `combat.start` | **исправлено**: то же |
| Покупка | `SFX_Coin` гр. 0,9; через 0,35 с `mana_crystal_refresh` гр. 0,8 **тон 1,2** и `CoinBag_Underlay_Play_2` гр. 0,45 **тон 1,3** | `coins.buy` | **исправлен** тон (был 1). `SFX_Coin` в пакете стоит как `Coin_Missile_Sound` |
| Продажа | `GadgetzanAuctioneer_card_spawn_coins_No_Delay` гр. 0,75 **тон 1,1**; монеты гр. 1 | `sell`, `coins.sell` на 0 | **исправлен** тон |
| Обновление таверны | `Minion_Summon_Minion_01` гр. 0,6 на 0,3 с, `Minion_Drop_Basic_1…5` гр. 0,45 на 1,1 с | один раз на обновление: на 0 и на 270 мс, когда ряд лёг | **исправлено**: ряд ложится за 270 мс, а стук был на 1100 |
| Заморозка | `Mage_FrostNovaCast_New`, гр. 1 | `freeze` на 0 | да |
| Улучшение таверны | звук префаба `BaconTechLevelRibbon` (состояние 5), гр. 1 | `tavern.upgrade`, когда звенит значок уровня | **подключено**. Клиент играет его после удара значка (до 3,2 с): у нас с начала — допущение |
| Тройка | `BG_StarMissile_1` гр. 0,4 **тон 0,9** на 0,35 с; золотая: `Treasure_Cards_Appear` гр. 0,48 и `add_card_to_hand_1…3` гр. 0,35 | `triple.merge`, `triple.spawn` | **исправлен** тон |
| Раскопка | у баннера выбора четыре клипа, у кнопки `floating_button_*` | кнопка «Скрыть» — как в обычной партии | кнопка **подключена**; четыре клипа `hero.choice.banner` — **тишина**: они у медальонов баннера (задание, аксессуар, аномалия), а их показ не нарисован |
| Существо куплено, сыграно, призвано | как в обычной партии | сыгранное: касание на 550 мс; призыв: эффект+483 | **исправлено** |
| Триггер | один из `Trigger_Effect_Cast_01…03`, гр. 1 | `trigger` на 0 | да |
| Яд | `Trigger_Effect_Cast_01…03`; токсичность `Poison_Bottle_Break_Sound` гр. 1 | `poisonous` в момент удара; `venomous` вместе с разбитой бутылкой | да; токсичность **подключена** |
| Возрождение | `reborn_activate`, гр. 0,6, на 0,4 с | `reborn`, эффект+400 | да |
| Провокация, неистовство ветра | `taunt_shield_up` 1 и `taunt_shout` 0,9 на 0,6 с; `Shaman_Windfury_Impact` 0,5 | `taunt`, `windfury.burst`; снятая — `taunt.break` | да; снятая **подключена** |
| Бафф, предсмертный хрип | звука в FSM нет | тишина | да |
| Конец боя: звёзды | `BG_StarBurst_1…3` гр. 0,8 на 0; `spell_Holy_projectile` гр. 0,55 на 1,9 с; `BG_StarImpact` гр. 0,75 на 2,4 с | `end.round.hero`: 0, 950 и 1450 мс, как летят звёзды | **исправлено**: полёт и вспышка звучали на 0,95 с позже картинки |
| Конец боя: бросок героя | как атака героя | `hero.attack` за 270 мс до удара; с финишером не звучит | **исправлено**: замаха не было слышно |
| Финишер | `…_Cast_Sound` на 0,01 с и `…_Impact_Sound` (ниже) | `finisher.<имя>` с эффектом: `Cast` на 0,01 с, `Impact` по таблице ниже | **подключено** |
| Божество | появление `Card_Play_Hero_Trigger_Begin_Sound`, срабатывание `…_Aura_Sound`, гр. 0,9; уход `…_Death_Sound` | `hero.deity.action` | да; уход — **тишина**: знак исчезает со столом, его осколки не нарисованы |
| Выбор героя, соперник | `BG_OppsToLeft`, `BG_HeroDescend`, `BG_HeroSocket`, `BG_OppsFanOut` (2,5 с), гр. 1 | `button.confirm.press` с уходом кнопки; `hero.choice.socket` на 0, герой падает в гнездо на 1,3 с | гнездо **подключено** (в клиенте за 1,5 с до падения, у нас шаг короче на 0,2 с); соперники, спуск и веер — **тишина**: не нарисованы. Перебросы героев идут в первом шаге, он не проигрывается |
| Место 1–8 | общий `Expand_Up` гр. 1 и петля `golden glow sound loop`; 1-е место и победа `Placement_1st`, `Placement_Win` (`Audio/Sound1…3`), поражение `Placement_Lost` (`Audio/Sound1`); уход `banner_shrink` 0,4 | `place.screen`, `place.screen.loop` на +500 мс (один проход), `place.first` или `place.win`, когда появляется рамка | **подключено**; у поражения клип пустой; уход экрана не рисуется |
| Канат | `turn.timer.*.bg`: тихий фитиль, тик каждую секунду | тишина | **тишина**: в файле партии Полей нет часов хода |
| Дуэт: карта от напарника | `floating_button_appears` тон 1,5, `Treasure_Cards_Appear` тон 0,92 на 0,12 с | `duo.hand.arrive`, когда карта вылетает к нам | **подключено**; отправка — **подключено**: сам портал (`duo.portal.green`) и `duo.hand.enter` с началом полёта карты (`Card_Hand_Ally_PortalEnter`: `Treasure_Cards_Appear` гр. 0,6 тон 1,18 на 0,06 с, `floating_button_appears` гр. 0,2 тон 1,42 на 0,2 с); в пакете без события его не слышно |
| Музыка таверны и боя | плейлисты 236 и 237 | тишина | **тишина**: музыки в плеере не было, по умолчанию не включаем. Переключателя пока нет, раздел «Музыка» |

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
| `rally`, `avenge`, `rush`, `charge`, `magnetic.play` | `Trigger_Effect_Cast`, `Card_Play_Ally_Avenge_Sound`, `Rush_Summon`, `Charge_Summon`, `magnetic_play` | с эффектом |
| `summon.medium`, `summon.large` | `FX_MinionSummonMedium_Drop` на 0,883 с, `FX_MinionSummonLarge_Drop` на 2,5 с | с эффектом |
| `std.hand.full`, `std.secret.locked`, `std.weapon.poisonous`, `.lifesteal`, `.spellburst`, `.trigger`, `std.location.trigger`, `std.hero.power.trigger`, `std.inspire` | сгоревшая карта, запертый секрет, срабатывания оружия, места, силы героя, Воодушевления | с эффектом |
| `duo.portal.*` | `BG_HeroSocket` гр. 0,45, `button_highlight_burst` гр. 0,2 | **подключено**: один раз, с `duo.portal.green` (звуки у всего префаба, `duo.portal.vacuum` молчит) |

`refresh.in` на ряд с задержкой между картами больше 40 мс прозвучит на каждую карту, но не больше трёх сразу. Чтобы ряд
звучал один раз, эффекты ряда должны начинаться вместе.

## Наложение, скорость, перемотка

- **Что ограничивает клиент.** В данных есть только пределы отдельных действий, один экземпляр за время: локация 0,1 с
  (смерть 0,2), знак божества 0,2, улучшенный щит 0,2, золотая карта тройки 0,3. Они перенесены в `LIMIT_S`. Общие
  пределы клиента (`SoundConfig`) — `limits` пакета, 155 групп: клип не начинается, пока столько клипов его группы ещё
  звучат в пределах своей доли длины (0,2 — первая пятая, 1 — весь клип).
- **Наши пределы (допущение).** Один и тот же звук в пределах 40 мс играет один раз; одинаковых сразу не больше 3, всего
  не больше 16. При переполнении затихает самый старый; раньше выбрасывался новый.
- **Лимитер.** Общий, порог −2 дБ. Одиночный тихий звук он не меняет. Нужен и без боя: у клипов смерти и удара пик
  выше единицы (до 1,2).
- **Тон** берётся только из пакета, таблицы в коде больше нет: применяется один раз.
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

## Канат

Файл партии (`rope`, [hpr.md](hpr.md)) говорит, в каком шаге канат загорелся и что каждый следующий шаг начат под ним. Он
загорается между действиями, поэтому `turn.timer.start` звучит, когда шаг доигран (за 150 мс до его конца). С этого же
момента идут фитиль (`turn.timer.fuse.loop`, петля) и музыка (`turn.timer.stinger`, 24 с, один раз).

- Нарисованный канат загорается и гаснет в те же моменты: правило одно (`constructed/rope.ts`).
- Ход с лимитом не больше 20 с начинается под канатом: звук загорания в начале шага.
- Фитиль держится, пока следующие шаги играют подряд и канат горит. Первый шаг без каната его гасит.
- Если перемотать в середину и нажать «Играть», звучит фитиль, но не музыка: её начало прошло.
- Время вышло (`elapsed` не меньше `limit`): в начале смены хода, вместе с дымом у кнопки, звучит `turn.timer.end`.
- Пауза, последний шаг, скрытая вкладка: звук гаснет сам через 0,25 с после конца шага. Перемотка и выключение — сразу.
- Партия идёт быстрее настоящей, поэтому 20 секунд каната у нас короче, и музыка обычно обрывается сменой хода.

## Музыка

`music.tavern`, `music.combat` и их `.ambience` в пакете есть, плеер их не играет. Для музыки нужен отдельный переключатель
(громкость общая, запись часто смотрят на ×2) и решение, что делать на паузе. Вес: 170–500 КБ на дорожку, 294 КБ фон.

## Загрузка

Клипы грузятся по мере нужды: этого шага и следующего. Две настоящие партии, русские голоса, весь просмотр подряд при ×1:

| Партия | Было | Стало |
|---|---|---|
| Стандарт, 84 шага, 2 мин 18 с | 67–70 запросов, 0,95–0,99 МБ | 89–90 запросов, 1,25–1,26 МБ |
| Поля, 525 шагов, 9 мин 31 с | 202 запроса, 2,47–2,48 МБ | 211–213 запросов, 2,57–2,60 МБ |

Разброс — от случайного выбора клипов. Пакет в обоих замерах один, поэтому голоса Стандарта есть и в «было». Канат добавил
бы не больше 6 запросов и 0,18 МБ. Отдельно один раз грузится `sounds.json`: 0,76 МБ в brotli (6,1 МБ без сжатия). Финишеры в
замер Полей не вошли.

## Что выгрузить в пакет

Списки ниже закрыты пакетом с 183 событиями и оставлены как справка об именах. Открыто только: звуки удара
`FX_Ally_Attack_Impact_Battlegrounds_*` и подтверждение, что кнопка хода звучит именно `FX_EndTurnFlip`.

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

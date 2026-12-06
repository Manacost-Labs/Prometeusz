# QA: TASK-2026-12-05-web-replay-player / P1 (0c25bab)

Итог: вернуть разработчику. AC1 по тексту подтверждён целиком, и все пункты поручения координатора выполнены. Пакет
возвращается из-за пробелов в контракте «Кадры JSON» как в сверке (Q1, Q2): девять правил свёртки кадра не сверяются ни
одной из трёх игр, поэтому AC2 (P3) не заметит, если TS-порт ошибётся в этих правилах. Исправление сводится к правке
`StepsGame()` и перезаписи фикстур с `HEARTHPULSE_GOLDEN_UPDATE=1`. Сделать это дешевле всего сейчас, пока P3 ещё не
скопировал фикстуры и не записал SHA.

Сборка: я не пересобирал. Тесты шли на Debug-выходе разработчика: `Hearthpulse.Tests.dll` собран в 21:14:31, исходники
тестов изменены в 21:13, дерево совпадает с HEAD, `git status --short` пуст. 0 ошибок и 0 предупреждений в строгом режиме
взяты из handover, сам я это не проверял.
Тесты: фильтр карточки `FullyQualifiedName~BgFramesGolden|FullyQualifiedName~GoldenReplay` через очередь
`Hearthpulse.LocalCheck` — 9 passed / 0 failed / 0 skipped (`GoldenReplayTests` — 4, `BgFramesGoldenTests` — 3 + 2).
Режим обновления на копии — 9 / 0 / 0. Полный набор (6892 / 0 / 6 по handover) не повторял, так велено в поручении.
Presentation: н/п, Presentation не тронут.
Скрипты скиллов: `test_file_size.test_files_over_the_limit_are_listed_in_the_adr` так же падает на чистом `main`
dbf0c083. Причина та же: `src/Hearthpulse.UI/Controls/CardPreview.cs` (740 строк) и
`src/Hearthpulse.App/Controls/CardPreview.cs` (690) не внесены в ADR 0008. Эти файлы изменены коммитами 2d4530fc и
50654bc4. Диф P1 не трогает ни их, ни `docs/adr/0008-file-size.md`. Это не дефект P1.

Коммит под проверкой: `0c25babe test(replay): golden frames JSON for the web player, a Battlegrounds game with every kind
of step`. Он единственный в `main..HEAD`, `src/` не тронут.

| AC | Статус | Доказательство |
|---|---|---|
| AC1. `<name>.web.hpr` = golden `.hpr`, где `@STARTED@` заменён на `2026-11-05T12:30:00Z` | подтверждён | `BgFramesGoldenTests.cs:33-46`: `Same` сравнивает побайтно (`GoldenReplayTests.cs:96-116`), прогон 3/3. Отдельно проверил на Python: для всех трёх игр `web == hpr.replace(...)`, ровно одна подстановка, LF, первая строка `HPR4`/`HPR5`/`HPR4`. |
| AC1. Кадры из `BattlegroundsMatchReplay.Parse` сериализуются по контракту байт в байт с `<name>.frames.json` | подтверждён | Опции `BgFramesGoldenTests.cs:17-23` совпадают с карточкой (строки 669-675) символ в символ, плюс `"\n"` на `:45`. Файлы проверил скриптом. Ни одного `null`. Ключи кадра, карты, лидера и выбора совпадают с контрактом и идут в порядке System.Text.Json. `actor`/`target`/`choice`/`result`/`choice.sourceCardId` при отсутствии значения опускаются, оба случая есть в файлах (у `C HERO` нет `sourceCardId`, у `C DISCOVER` есть). `side` — строка, `P` есть в `duos-partner` (9 карт). `phase`/`kind` — имена enum, `result` — `WIN`/`LOSS`. Карты отсортированы по `side`, `zone`, `position`, `id`, лидеры по `slot`. `index` идёт подряд, `dead` есть. Файлы в LF, без BOM, кончаются на `]\n`. В трёх файлах встречаются все 18 значений `StepKind` и все четыре стороны. |
| AC1. В `battlegrounds-steps` есть все виды шагов ПС | подтверждён | Кадры `battlegrounds-steps.frames.json` (38): выбор героя — 0 (`C HERO -` + `c`); BUY — 4, 15, 28, 30; SELL — 34; PLAY с целью — 29 (`M PLAY 22 14`); POWER с целью — 17 (`M POWER 2 10`); USE — 33 (`M USE 14 10`); REFRESH — 14; FREEZE и снятие — 2 и 3 (`FROZEN 1` → `0` у всех B); UPGRADE — 35; MOVE — 18 (`movedFrom` 2); TRIGGER в таверне — 6 и 19; Discover с выбором — 32 (`C DISCOVER BG33_101 …`, `c BG29_611`); F — 7 и 20; ATTACK с потерей щита и уроном — 8 (`V 7 DIVINE_SHIELD 0`, `V 3 DAMAGE 2`), урон обеим картам — 9, 22, 23; DEATHS со смертью и призывом — 10 (`Y 3`, `Y 8`, `E 9 O PLAY 2 BG28_603t`); TRIGGER в бою с бафом — 21 (`V 18 ATK 2`); `f LOSS 3 0` и `f WIN 0 3` — 12 и 26; строк `L` 7; `R 3` → кадр 37 `End`, `place` 3. Каждый вид проверяется по кадрам в `The_steps_game_has_every_kind_of_battlegrounds_step` (`BgFramesGoldenTests.cs:49-80`), так что перезапись не потеряет вид молча. |
| AC1. С `HEARTHPULSE_GOLDEN_UPDATE=1` переписываются оба файла | подтверждён | По коду: `Folder()` (`GoldenReplayTests.cs:64`) в этом режиме отдаёт папку исходников, `Same()` пишет файл до сравнения (`:100-103`), `BgFramesGoldenTests.cs:37-45` записывает игру сам и пишет `.web.hpr` и `.frames.json`. Проверил запуском. Скопировал bin и фикстуры из `git archive HEAD` во временную папку вне worktree. У `steps` удалил `.log`, `.web.hpr` и `.frames.json`, у `5th` испортил `.frames.json`, у `duos` испортил `.web.hpr`. Прогон с `UPDATE=1` прошёл 9/9, после него все 18 файлов байт в байт равны закоммиченным. В том числе `.log` игры `steps` воспроизводится из `StepsGame()`, то есть он не правлен руками. Worktree не тронут. |
| AC1. Синтетика без реальных логов и имён | подтверждён | `.log` порождается кодом (см. строку выше). Имена — заглушки набора `Me#1234` и `Rival#4321`, как в прежних golden-логах. `GameAccountId` взят из общего `Setup` (`lo=11`). Путей и реальных строк лога нет. В `.hpr`, `.web.hpr` и `.frames.json` имён нет. |
| AC1. Защита от P5: бой только из блоков верхнего уровня, без `TriggerKeyword` | подтверждён | `BgFramesGoldenTests.cs:87-110`: проверяет отсутствие `TriggerKeyword=` (`:92`) и вложенных блоков в бою (`:100`), прогон зелёный. По правилам «Формат 6» (карточка, 837-842) строка `b` пишется только для вложенных блоков и для `M TRIGGER` с ключевым словом. Значит, файл останется `HPR4`. |

Документация: `docs/match-replay.md:223-228`, один пункт в «Model», как требует карточка.

## Отклонения из handover: что они значат для P3 и P4

1. **`Fight()` не взят.** Это верно: `BattlegroundsReplayTests.cs:656-658` вкладывает удар героя в `TRIGGER 46`, а такой
   блок стал бы лучом P5. Следствие для P4: в `steps` оба удара героя записаны отдельными шагами `M ATTACK` герой→герой
   до `f`, и в `CombatEnd` нет строки `V <hero> DAMAGE`. Реальная форма (удар вложен, урон героя идёт после `f` и попадает
   в изменения следующего `T`) есть в первом бою `battlegrounds-5th` (`f WIN 0 5`, `V 7 DAMAGE 5`). Хореография
   `CombatEnd` (AC11) должна выдержать обе формы и не проигрывать удар дважды. Это не ломает.
2. **Призыв прямо в `DEATHS`.** В HPR4 вложенный хрип и так растворяется в шаге (карточка, таблица, строка «Хрипы»),
   поэтому строки `M DEATHS - / Y / Y / E` получаются те же. Для P3 и P4 это не меняет ничего.
3. **Новый id у купленного заклинания.** Это поведение рекордера, `src/` не тронут.
   `BattlegroundsReplayRecorder.Board.cs:137-146` вместе с `TableTypes` (`BattlegroundsReplayRecorder.cs:50-53`, без
   заклинаний) скрывает заклинание в `PLAY` под нашим контролем. После `CONTROLLER` карта уходит (`X 19`) и возвращается
   с `ZONE HAND` уже новой (`E 22 L HAND`). Порядок тегов сверил по реальному логу 05.12 (только чтение):
   `CONTROLLER` → `ZONE_POSITION 0` → `ZONE HAND` → `ZONE_POSITION 1`. В реальном логе покупку заклинания делает
   `TB_BaconShop_DragBuy_Spell`, а рекордер обрабатывает его так же, как `DragBuy` (`BattlegroundsReplayRecorder.Steps.cs:222`),
   так что `.hpr` выходит тем же. Для P3: `actor` шага Buy — новая карта (кадр 28: id 22, `HAND`), он берётся из `_last`
   после `X`. Для P4: полёт «из ряда Боба в руку» у заклинания надо связывать с ушедшей B-картой по `cardId`, а у существ
   id не меняется (кадры 4 и 15). В фикстуре есть обе формы, это полезно и ничего не ломает.
4. **`"result":"Win"` за 3-е место.** Это есть только в `summary` заголовка (правило приложения «топ-4»). Кадры несут
   `place` 3 из `R 3`, а P3 и P4 берут место из кадра или из `placement`. Не ломает. Попутно нашёл нереалистичность: в
   лобби два героя на 3-м месте (слоты 1 и 6), а 1-го места нет (`GoldenReplayTests.cs:161`, `:282`). Сортировка лидеров
   по месту в P4 получит ничью. Это не блокирует, но стоит исправить вместе с Q1.

## Пробелы контракта «Кадры JSON» (hearthpulse-test-gaps, только чтение)

Вердикт: Mixed. Защищено: все 18 видов шага, стороны `L/B/O/P`, наличие и отсутствие необязательных ключей, оба
порядка сортировки, `golden`, `taunt`, `divineShield`, `windfury`, `frozen`, `damaged`, `dying`, отрицательное здоровье,
`dead` лидера, `movedFrom`, `taken`/`dealt`/`place`. Не защищено: 6 из 15 тегов карты, которые пишет рекордер
(`BattlegroundsReplayRecorder.cs:33-38`), броня, `TEMP_RESOURCES` и `seconds`. Ни в одном кадре трёх игр они не
отличаются от умолчания. Мутации я не исполнял.

| Риск | Публичный исход | Изменение | Результат | Наименьший тест |
|---|---|---|---|---|
| 2 | `card.venomous` = POISONOUS ∨ VENOMOUS, `card.poisonous` (`BattlegroundsMatchReplay.cs:388-389`) | TS берёт только `VENOMOUS` | Candidate survivor (unverified): ни у одной показанной карты нет этих тегов, `parity.test.ts` останется зелёным | в `StepsGame()` одному показанному существу дать `POISONOUS=1`, другому `VENOMOUS=1` |
| 2 | `card.windfury` = WINDFURY ∨ MEGA_WINDFURY, `card.megaWindfury` (`:390-391`) | TS не учитывает `MEGA_WINDFURY` | Candidate survivor (unverified) | показанному существу дать `MEGA_WINDFURY=1` |
| 2 | `card.reborn`, `card.stealth` (`:387`, `:392`) | TS читает не тот тег или всегда пишет `false` | Candidate survivor (unverified): `REBORN=1` есть только у невыбранного варианта Discover (`GoldenReplayTests.cs:269`), в кадры он не попадает | дать `REBORN=1` и `STEALTH=1` показанным существам |
| 2 | `card.armor` героя (`:383`) и `leaderboard[].armor` (6-е поле строки `L`) | TS всегда пишет 0 или читает не тот столбец `L` | Candidate survivor (unverified): броня 0 во всех кадрах, хотя у героев ПС она почти всегда есть | дать нашему герою `ARMOR=5`, он попадёт в `E` и `L` |
| 2 | `gold` = RESOURCES + TEMP_RESOURCES − RESOURCES_USED (`:291`) | TS не учитывает `TEMP_RESOURCES` | Candidate survivor (unverified): `TEMP_RESOURCES` нет ни в одной игре | `Player("TEMP_RESOURCES", 1)` в одном ходу |
| 3 | `seconds`: у `T`/`F` берётся из строки, у `M`/`C`/`R`/`f` — от последнего закрытого кадра, поэтому первый `M` после `T` получает seconds кадра до `T` (`:162`, `:167`, `:254`) | TS ставит всем шагам хода seconds из `T`/`F` или всегда 0 | Candidate survivor (unverified): все строки трёх логов помечены 12:30:00, `seconds` = 0 во всех кадрах | для `battlegrounds-steps` писать в логе разное время, например ход 2 и бой позже |
| 4 | `result` `TIE`; `choice.kind` `TRINKET`/`QUEST`; `c` после других строк (`Pick`, `:257-273`) | — | No coverage в сверке. Значения проходят как есть, риск низкий | по желанию |

## Пограничные случаи

- Дуо (`P`): есть, 9 карт в `duos-partner`. BG и Дуо есть; Constructed для кадров н/п (`Parse` → null, это AC3 у P3);
  Арена н/п.
- Обрезанный файл (`truncated`) и переподключение посреди игры (`_joinedCombat` рекордера): в сверке их нет. AC1 их не
  требует, обрезанный файл — это AC3 у P3.
- Что P4 должен рисовать (есть в фикстурах): отрицательное здоровье в кадрах атаки (−1, −3); в кадре 10 гибнущая
  карта 8 и призванная 9 стоят в одном слоте `O PLAY 2`; у купленного заклинания новый id (см. п. 3 выше).
- Нет данных, API офлайн, игра не запущена, пустая история, ru/en UI: н/п. Это тестовые фикстуры без сети и без данных
  приложения (`TestDataFolder`), интерфейс приложения не меняется.
- UI в обоих видах, Loc-ключи, имена для агента (agent-ready): н/п, в дифе только тесты, фикстуры и один абзац docs.
  Аналитика и приватность: н/п. Синтетичность имён проверена выше.

## Вернуть разработчику

- Q1 — `tests/Hearthpulse.Tests/GoldenReplayTests.cs:143-284` (`StepsGame()`), ослабляет AC2.
  - Что не так: поля кадра `reborn`, `venomous`, `poisonous`, `megaWindfury`, `stealth`, `armor` (у карты героя и у
    лидера) и вклад `TEMP_RESOURCES` в `gold` ни в одном кадре трёх игр не отличаются от умолчания. Поэтому сверка не
    держит правила `BattlegroundsMatchReplay.cs:291` и `:383-392`, а это значки и броня, которые P4 рисует почти на
    каждом существе и герое.
  - Что сделать: показанным картам `steps` дать `REBORN=1`, `POISONOUS=1` и `VENOMOUS=1` (разным картам),
    `MEGA_WINDFURY=1`, `STEALTH=1`. Нашему герою дать `ARMOR`, чтобы броня была видна и в `L`. В одном ходу выставить
    `TEMP_RESOURCES`. Заодно развести места в лобби (сейчас два третьих места). Затем перезаписать файлы с `UPDATE=1`.
    Виды шагов и защита от P5 при этом не затрагиваются.
  - Как проверить: в `The_steps_game_has_every_kind_of_battlegrounds_step` добавить по утверждению на каждое поле,
    например `Assert.Contains(frames, f => f.Cards.Any(c => c.Reborn))`, `… c.Poisonous`, `… c is { Venomous: true,
    Poisonous: false }`, `… c.MegaWindfury`, `… c.Stealth`, `… c.Armor > 0`, `f.Leaderboard.Any(l => l.Armor > 0)`,
    `f.Gold > f.MaxGold` (`TEMP_RESOURCES` в начале хода, пока `RESOURCES_USED` = 0). Тогда следующая перезапись
    не потеряет их молча.
- Q2 — `tests/Hearthpulse.Tests/GoldenReplayTests.cs:67-77` (`Log()` пишет каждую строку с меткой `12:30:00`), ослабляет
  AC2.
  - Что не так: `seconds` равен 0 во всех кадрах трёх игр. Правило «у `M`/`C`/`R`/`f` seconds берутся от последнего
    закрытого кадра» (`BattlegroundsMatchReplay.cs:254`) в сверку не входит.
  - Что сделать: только для `battlegrounds-steps` брать время строки из тела, например ход 2 и бой — на минуту и больше
    позже. Логи `constructed-win`, `battlegrounds-5th` и `duos-partner` от этого не меняются.
  - Как проверить: в `battlegrounds-steps.frames.json` есть кадры с `seconds` > 0, и первый шаг `M` после `T` (кроме
    первого хода) несёт seconds, отличные от seconds своего `T`.

## Не проверено

- Сборку в строгом режиме и полный набор (6892 / 0 / 6) не повторял: на общем ПК шли чужие проверки, и так велено в
  поручении. Эти числа взяты из handover.
- Linux CI не запускал. По чтению кода: `Path.Combine`, без Windows API, дата игры переводится из локального времени в UTC.
- `Hearthpulse.Presentation.Tests` — н/п.
- TS-сторону (AC2) не проверял, она вне пакета.
- Модель «наше существо бьётся само, а погибшее возвращается новой сущностью» перенята из прежних фикстур `main`. С
  реальным логом её не сверял.
- Реалистичность id карт (например, `BG36_345` как карта с USE) не сверял. Для сверки кадров id значения не имеют.

## Повторная проверка (24688087)

Итог: принято. Q1, Q2 и F1 закрыты. Прежние golden-файлы не изменились. Страница матча `seconds` не читает.

Коммиты под проверкой (`main..HEAD`): `0c25babe`, `24688087`. `git status --short` пуст. Из `src/` изменён только
`src/Hearthpulse.Core/Replay/BattlegroundsMatchReplay.cs`.
Сборка: я не пересобирал. Debug-выход worktree новее всех исходников Core и тестов: `Hearthpulse.Core.dll` от 21:55:26,
`Hearthpulse.Tests.dll` от 22:01:20, исходников новее dll нет. Все 15 golden-файлов в `bin` байт в байт равны HEAD.
Строгую сборку 0/0, полный набор 6894 / 0 / 6 и Presentation `Match|ViewModelContract` 53/53 я взял из handover и не
повторял, как сказано в поручении.
Тесты: фильтр `FullyQualifiedName~BgFramesGolden|FullyQualifiedName~GoldenReplay|FullyQualifiedName~BattlegroundsReplayTests`,
`--no-build`, через мьютекс `Hearthpulse.LocalCheck` (ждал окончания чужой сборки Desktop Release) — **37 passed /
0 failed / 0 skipped**. По TRX: `BattlegroundsReplayTests` 27 (с новым тестом F1), `BgFramesGoldenTests` 3 + 3,
`GoldenReplayTests` 4 (`battlegrounds-5th`, `battlegrounds-steps`, `constructed-win`, `duos-partner`).

Строки `.web.hpr` ниже — строки `battlegrounds-steps.web.hpr`, кадры — из `battlegrounds-steps.frames.json` (сверял скриптом).

| Пункт | Статус | Доказательство |
|---|---|---|
| Q1 `reborn` | закрыт | `BG25_001 … REBORN=1` (`.web.hpr:131`, `:148`), в кадрах 31–37 `reborn: true`. Тест: `BgFramesGoldenTests.cs:90` |
| Q1 `venomous` / `poisonous` | закрыт | `BG31_803` только с `POISONOUS=1` (`:38`) даёт в кадрах 7–10 `poisonous: true, venomous: true`. `BGS_131` только с `VENOMOUS=1` (`:39`) даёт в кадрах 7–12 `venomous: true, poisonous: false`. Порт, который берёт `venomous` только из `VENOMOUS` или пишет `poisonous` как P∨V, с файлом разойдётся. Тест: два утверждения в `The_steps_game_sets_every_field_of_a_frame` (`:85`) |
| Q1 `megaWindfury` | закрыт | `BG32_236` с `MEGA_WINDFURY=1` без `WINDFURY` (`:37`) даёт в кадрах 7–12 `windfury: true, megaWindfury: true`. Противоположный случай: `BGS_119` у Боба в кадре 13 (`windfury: true, megaWindfury: false`). Тест: оба утверждения |
| Q1 `stealth` | закрыт | `BGS_131` с `STEALTH=1`, кадры 7–12. Тест: утверждение `c.Stealth` |
| Q1 `armor` (карта героя и `L`) | закрыт | Карта героя `ARMOR=10` (`:5`), затем `V 1 ARMOR 4` (`:51`): броня > 0 во всех 38 кадрах и меняется. В строке `L` шестой столбец 10, затем 4 (`:7`, `:52`). Остальные столбцы строки (место 1, здоровье 30, уровень 0) отличаются от брони, поэтому чтение не того столбца заметно. Тест: утверждения для героя и для `Leaderboard` с `Local` |
| Q1 `TEMP_RESOURCES` | закрыт | `V L TEMP_RESOURCES 1` (`:113`), в кадре 27 `gold` 6 при `maxGold` 5. Тест: `BgFramesGoldenTests.cs:99` |
| m2, места в лобби | закрыт | В конце места 3 / 1 / 2 (`:150-152`). Тест: `BgFramesGoldenTests.cs:80` |
| Q2 `seconds` | закрыт | Строки `T`/`F`: 14, 60, 72, 140, 154. В кадрах встречаются значения 0, 14, 60, 72, 140, 154. Каждый шаг несёт seconds последней строки `T`/`F` (скрипт по 38 кадрам — 0 расхождений), значения не убывают. Мой прежний критерий («первый `M` после `T` несёт seconds не как у `T`») описывал старое правило, F1 его отменил. Тест: `BgFramesGoldenTests.cs:101-105` |
| F1 | закрыт | `BattlegroundsMatchReplay.cs:138`, `:165`, `:171`: `_seconds` выставляют только `T` и `F`. Шаги `f`, `M`, `C`, `R` (`:177`, `:187`, `:204`, `:211`) берут это значение. Свойство `Seconds`, которое брало время последнего закрытого кадра, удалено. До первой `T` — 0 (`:132`). Тест `BattlegroundsReplayTests.cs:591` (`A_step_takes_the_time_of_its_tavern_or_combat_so_time_never_goes_back`) проходит `C HERO`, `T`, 3×`M`, `F`, `M ATTACK`, `M DEATHS`, `f`, `T`, `M REFRESH`, `C DISCOVER`, `M PLAY`, `R` и ждёт `[0,10,10,10,10,40,40,40,40,70,70,70,70,70]`. Трассировка по старому правилу даёт чередование 0, 10, 0, 10, …, так что на старом коде тест падает (вывод по чтению, не исполнял). Правило описано в docs: `docs/match-replay.md:222` |
| Прежние golden | не изменились | `git diff 0c25babe 24688087 -- tests/…/Fixtures/` затрагивает только пять файлов `battlegrounds-steps.*`. У `battlegrounds-5th` и `duos-partner` `.web.hpr` и `.frames.json` те же, а их `.log`/`.hpr`/`.import.hpr`, как и у `constructed-win`, против `main` не тронуты. В обеих играх ПС строки `T`/`F` несут 0, поэтому новое правило даёт те же нули. Побайтовые тесты зелёные |
| Страница матча не зависит от `seconds` | подтверждено | `BgReplayFrame` в `src/` читают только `MatchPage.Battlegrounds.cs` и `GameStatsRecord.cs`. В `MatchPage.Battlegrounds.cs` это `BattlegroundsStep` (`:25-62`), метки (`:64-67`) и отрезки таймлайна (`:72-112`): они берут `Index`, `Turn`, `Phase`, `Kind`, `Cards`, `Leaderboard`, `Gold`, `Tier`, `Result`, `Taken`, `Dealt`, `Place`, `Choice`. В `GameStatsRecord.cs:454-475` читаются только `Kind`, `Turn`, `Actor.CardId`. В `src/Hearthpulse.Presentation`, `.App` и `.UI` нет ни одного `.Seconds`, кроме `TimeSpan`. В `tools/Hearthpulse.Bench/Sim/ReplayFights.cs` тоже нет. Время шага в `MatchPage.Step.cs:217` — это `ReplayTurn.Seconds` Constructed, к ПС оно не относится. Других тестов на секунды кадров ПС нет (поиск по тестам) |

Пробелы контракта `seconds` (hearthpulse-test-gaps, только чтение). Вердикт: Strong. Каждая ветка правила (`T`, `F`, `M`,
`C`, `R`, `f`, «до первой `T`») сверяется точным значением в тесте F1 и побайтово в `battlegrounds-steps.frames.json`.
Значения `T` и `F` в фикстуре везде разные, так что порт, который ставит шагам боя время `T`, берёт время из сводки
(220) или пишет 0, с файлом разойдётся. Без утверждения остаётся одна ветка: повреждённая строка `T 3 x` оставляет
прежнее время, как и старый код. Риск 4, возвращать не за что.

Вернуть разработчику: нет.

Не проверено:
- Строгая сборка, полный набор и Presentation 53/53 — числа из handover, я их не повторял.
- Старое правило в виде мутации не исполнял: QA только читает. То, что тест F1 на нём падает, — вывод из ручной трассировки.
- Наблюдение handover вне P1 не сверял: рекордер пишет `T`/`F` со временем предыдущей строки лога
  (`BattlegroundsReplayRecorder.Board.cs:280`, `LastActivity`). На сверку кадров это не влияет, потому что кадры строятся из `.hpr`.
- Для P3, не дефект P1: скопировать фикстуры заново с SHA `24688087` и перенести в TS-порт новое правило seconds.

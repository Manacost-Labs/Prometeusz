# handover P1 — эталонные кадры JSON и игра battlegrounds-steps

## 1. Ветка и коммиты

- Ветка `claude/web-replay-player-p1`, worktree `C:\Users\zulut\.t3\worktrees\HeartLens-main\t3-0ef2be85-62db5ccf253a537e`
  (выдан координатором вместо `D:\HeartLens-main\wt-web-replay-player-p1` из карточки), база `main` dbf0c083.
- `0c25babea0f3e7efebeab818a98c6a25515cb728` — test(replay): golden frames JSON for the web player, a Battlegrounds
  game with every kind of step.
- `24688087db13d46b05072bc6683549081570b369` — fix(replay): a Battlegrounds step takes the time of its tavern or
  combat; the steps game sets every frame field (доработка, раздел 7). **Этот SHA P3 записывает в
  `packages/hpr/test/fixtures/README.md`** и копирует фикстуры заново: изменились пять файлов `battlegrounds-steps.*`.
- Не запушено, не слито.

## 2. Что сделано

Только тесты, фикстуры и абзац документации; `src/` не тронут, интерфейс приложения не меняется.

- `tests/Hearthpulse.Tests/BgFramesGoldenTests.cs` (новый):
  - `A_golden_battlegrounds_replay_gives_its_frames_json_byte_for_byte` (theory: `battlegrounds-5th`, `duos-partner`,
    `battlegrounds-steps`) — `<name>.web.hpr` = golden `.hpr` с `@STARTED@` → `2026-11-05T12:30:00Z`, байт в байт;
    `BattlegroundsMatchReplay.Parse(web).Frames` → JSON по контракту «Кадры JSON» (опции ровно как в карточке) + `"\n"`,
    байт в байт с `<name>.frames.json`. С `HEARTHPULSE_GOLDEN_UPDATE=1` оба файла переписываются.
  - `The_steps_game_has_every_kind_of_battlegrounds_step` — в записанной `battlegrounds-steps` есть каждый вид шага AC1
    (см. ниже), проверка по кадрам, а не по тексту.
  - `The_steps_game_fights_only_in_top_level_blocks_without_a_trigger_keyword` — в логе игры нет `TriggerKeyword=` и
    нет вложенных блоков между `BOARD_VISUAL_STATE 2` и `1`: лучи формата 6 (P5) этот файл не изменят.
- `tests/Hearthpulse.Tests/GoldenReplayTests.cs`: игра `battlegrounds-steps` в `Games` и `Bodies` (`StepsGame()`,
  собрана из `Setup`, `Entity`, `Tag`, `Game`, `Player`, `Start`, `End`, `Offer`, `Chosen` из
  `BattlegroundsReplayTests` + свой `BuyFromBob(offer, used)`); запись, замена даты и побайтовое сравнение вынесены в
  `internal static` `Folder()`, `Log()`, `Record()`, `Golden()`, `Same()` (поведение прежних трёх игр то же — их
  `.hpr`/`.import.hpr` не изменились). Оба тестовых класса — в одной коллекции xunit `GoldenFiles`, чтобы режим
  обновления не писал `.log`, пока другой класс его читает.
- `tests/Hearthpulse.Tests/Fixtures/Replay/Golden/` (новые): `battlegrounds-steps.{log,hpr,import.hpr}`,
  `{battlegrounds-5th,duos-partner,battlegrounds-steps}.{web.hpr,frames.json}`. Все с LF (`.gitattributes`: `-text`).
  Получены прогоном `check.ps1` с `HEARTHPULSE_GOLDEN_UPDATE=1`.

Шаги `battlegrounds-steps` (HPR4, 38 кадров, 148 событий): выбор героя `C HERO` + `c`; FREEZE и снятие заморозки;
BUY (существо и два заклинания); PLAY без цели и `M PLAY 22 14` (заклинание BG28_897 на существо); `M POWER 2 10`
(TB_BaconShop_HP_001 на существо); `M USE 14 10` (BG36_345); REFRESH; UPGRADE; `M MOVE` (MovedFrom 2); SELL; TRIGGER в
таверне (BG26_146 в конце хода, дважды); `C DISCOVER BG33_101 …` + `c`; F ×2; ATTACK с потерей щита (`V 7 DIVINE_SHIELD 0`)
и уроном; DEATHS со смертью двух и призывом (`E 9 O PLAY 2 BG28_603t`); TRIGGER в бою с бафом (BG26_805 начало боя,
`V 18 ATK 2`); удары героя верхним блоком; `f LOSS 3 0`, `f WIN 0 3`; строки `L` (три слота, урон, уровень, место);
сдача в таверне → `R 3`.

## 3. Общие файлы

- `docs/match-replay.md`, раздел «Model (`Core/Replay`)» — один пункт после `BattlegroundsMatchReplay`: `*.frames.json` —
  контракт сверки веб-плеера, как получаются `.web.hpr`/`.frames.json`, `HEARTHPULSE_GOLDEN_UPDATE=1`.
- Больше ничего вне своих файлов.

## 4. Контракты

- «Кадры JSON» реализован как в карточке, без изменений. Проверено на файлах: ключи кадра `index, turn, phase, kind,
  seconds, actor?, target?, cards, leaderboard, choice?, gold, maxGold, tier, result?, taken, dealt, place, movedFrom`;
  `null` нигде не пишется (отсутствующие `actor`/`target`/`choice`/`result`/`choice.sourceCardId` — без ключа; у
  `C HERO` нет `sourceCardId`); `side` — строка `"L"/"B"/"O"/"P"` (`P` есть в `duos-partner`); enum — имена
  (`"Start"`, `"Shop"`, `"CombatEnd"` …); у лидера есть вычисляемое `dead`; файл кончается на `]\n`.
- Для P3: `seconds` во всех трёх играх — 0 (все строки логов в 12:30:00).
- Для P5: `battlegrounds-steps` не должна меняться от формата 6 (тест выше это стережёт).

## 5. Проверка

- `powershell -File tools/dev/check.ps1` на дереве коммита `0c25babe` (Debug, Windows 11, net10.0):
  - сборка `tests/Hearthpulse.Tests` — 0 ошибок, 0 предупреждений (строгий режим, анализаторы);
  - `Hearthpulse.Tests` целиком (новые фикстуры выбирают весь набор), `Category!=Timing`: **6892 пройдено, 0 упало,
    6 пропущено, всего 6898**; среди них `BgFramesGoldenTests` (3 + 2) и `GoldenReplayTests` (4);
  - отдельно до этого, фильтр `FullyQualifiedName~BgFramesGoldenTests|FullyQualifiedName~GoldenReplayTests`: 9 из 9
    (тот же прогон в режиме обновления писал фикстуры; повторный обычный прогон сравнил их побайтно);
  - скрипты скиллов: 88 из 89, падает `test_file_size.test_files_over_the_limit_are_listed_in_the_adr` —
    `src/Hearthpulse.UI/Controls/CardPreview.cs` (740 строк) и `src/Hearthpulse.App/Controls/CardPreview.cs` (690) не
    внесены в `docs/adr/0008-file-size.md`. **Уже на `main`** (коммиты 2d4530fc, 50654bc4 card-preview), P1 эти файлы не
    трогает — нужно решение координатора отдельно от P1.
- AC1 проверяют: `BgFramesGoldenTests.A_golden_battlegrounds_replay_gives_its_frames_json_byte_for_byte` (×3),
  `BgFramesGoldenTests.The_steps_game_has_every_kind_of_battlegrounds_step`,
  `GoldenReplayTests.A_kept_log_records_its_golden_replay_byte_for_byte` (`battlegrounds-steps` и прежние три) —
  фильтр карточки `--filter "FullyQualifiedName~BgFramesGolden|FullyQualifiedName~GoldenReplay"`.
- Реальные логи: только чтение, ничего не скопировано. Сверены формы строк: выбор героя и уход заглушки в блоке
  игрока — `Fixtures/BattlegroundsGame/power.log.gz` (строки ~664–740 после фильтра `GameState.`); порядок тегов
  покупки заклинания (CONTROLLER → ZONE_POSITION 0 → ZONE HAND → ZONE_POSITION 1) —
  `D:\Hearthstone\Logs\Hearthstone_2026_12_05_13_38_07\Power.log`, строка 8919. Id карт — из локального кэша
  HearthstoneJSON ruRU (текущий пул 1–2 уровня).

## 6. Отклонения и что не проверено

- `Fight()` из `BattlegroundsReplayTests` не использован: в нём удар героя вложен в блок зачарования (вложенный блок
  боя — будущий луч P5), что противоречит требованию «все блоки боя — верхнего уровня». Бои `battlegrounds-steps`
  написаны теми же помощниками, удары героев — верхним блоком (как второй бой `battlegrounds-5th`); `CombatSetup()`
  тоже не взят (он привязан к id `Setup` и создаёт наше существо прямо на столе).
- Призыв в DEATHS (жук BG28_603t) стоит прямо в блоке смертей, а не во вложенном TRIGGER хрипа, как в реальных логах —
  иначе это был бы луч формата 6.
- Купленное заклинание получает новый replay id (`X 19` … `E 22 L HAND`): так рекордер пишет реальный порядок тегов
  покупки (сверено с логом 05.12), не дефект фикстуры — P3/P4 должны это учитывать.
- Сдача (`PLAYSTATE CONCEDED`) в таверне вместо гибели: в итоге у игры `"result":"Win"` в сводке (3-е место = топ-4).
- Не проверено: Linux CI (новые тесты без Windows-API, пути через `Path.Combine`); набор
  `Hearthpulse.Presentation.Tests` не запускался (Presentation не тронут); сам TS-парсер (P3, AC2) — вне пакета.
- Проход `hearthpulse-unslop` сделан (сокращены doc-комментарии >3 строк и пересказы шагов игры); повторяющихся по
  трём и более файлам шаблонов не найдено.

## 7. Доработка (24688087): QA Q1/Q2, ревью m1/m2, F1 от P3

Разделы 1–6 описывают первый коммит; ниже — что изменилось.

- **F1 (правка Core, разрешена координатором).** `src/Hearthpulse.Core/Replay/BattlegroundsMatchReplay.cs`: шаг брал
  `seconds` у последнего закрытого кадра до закрытия открытого, отсюда чередование (`TurnStart 74, Buy 73, Buy 74,
  Play 73`). Теперь каждый шаг берёт время строки `T`/`F`, после которой стоит (до первой — 0); время не убывает.
  Правило — одна фраза в `docs/match-replay.md`, пункт `BattlegroundsMatchReplay`. Тест
  `BattlegroundsReplayTests.A_step_takes_the_time_of_its_tavern_or_combat_so_time_never_goes_back` (на старом коде
  падает: даёт чередование). `BgReplayFrame.Seconds` в приложении не читает никто (поиск по `src/`: только сам
  `BattlegroundsMatchReplay`), страница матча и таймлайн его не используют. **P3: порт повторял старое правило ради
  паритета — его надо заменить на это.** `battlegrounds-5th` и `duos-partner` от правки не изменились (у них всё время 0).
- **Q2 = m1 (seconds).** Строки `battlegrounds-steps.log` несут своё время (12:30:00–12:33:40, помощник `At` в
  `StepsGame()`); `Log()` оставляет такие строки как есть, три прежних лога не тронуты. Секунды кадров: 0, 14, 60, 72,
  140, 154 — у `T`/`F` и у всех шагов после них. Наблюдение вне пакета: `T`/`F` получают время **предыдущей** строки
  лога (`PowerParser` обновляет `LastActivity` после разбора строки), поэтому `T 1 14`, а не 20; на реальных логах
  разница — доли секунды.
- **Q1 = m1 (поля).** Показанным картам: `REBORN` (BG25_001 из Discover, разыгран), `POISONOUS` (BG31_803 соперника),
  `VENOMOUS` + `STEALTH` (BGS_131 соперника, переживает бой), `MEGA_WINDFURY` без `WINDFURY` (BG32_236 соперника) — у
  соперника это бафы, печатных таких карт 1-го уровня нет; нашему герою `ARMOR=10` (карта и строка `L`), удар героя
  соперника на 6 снимает только броню (`V 1 ARMOR 4`, `f LOSS 6 0`); `TEMP_RESOURCES 1` в начале хода 3 (кадр 27: gold
  6 при maxGold 5). Заклинания покупаются кнопкой `TB_BaconShop_DragBuy_Spell` и в руке становятся `SPELL`
  (вложенный `TRIGGER` зачарования игрока, строка `value=SPELL DEF CHANGE` — как в логе 05.12): `E 23 L HAND 1
  BG28_897 SPELL`.
- **m2.** Места в конце: мы 3-е, слот 4 — 1-е, слот 6 — 2-е.
- **Мелочи ревью.** NRE в `BgFramesGoldenTests` (`Before(...)!`) заменён на шаблон `is { } was`; в docs назван путь
  копии плеера (`hearthpulse-replay/packages/hpr/test/fixtures/`, коммит Hearthpulse в её `README.md`).
- **m3 не трогал** (новый id у купленного заклинания — правка рекордера, уходит в P5).
- Новый тест `BgFramesGoldenTests.The_steps_game_sets_every_field_of_a_frame`: по утверждению на каждое поле выше,
  `gold > maxGold`, места 1/2/3, секунды неубывающие, у шагов кроме `TurnStart`/`CombatStart` — как у кадра перед ними,
  больше трёх разных значений.

Проверка доработки (Windows 11, Debug, дерево коммита 24688087):
- перезапись фикстур: сборка `Hearthpulse.Tests` 0/0, фильтр
  `BgFramesGoldenTests|GoldenReplayTests|BattlegroundsReplayTests` с `HEARTHPULSE_GOLDEN_UPDATE=1` — 37/37;
- `check.ps1`: сборка 0 ошибок / 0 предупреждений; `Hearthpulse.Tests` целиком — **6894 пройдено, 0 упало,
  6 пропущено, всего 6900** (было 6898: +2 новых теста); скрипты скиллов — то же прежнее падение `test_file_size`
  (`CardPreview.cs`, есть на `main`);
- `Hearthpulse.Presentation.Tests` (сборка App + UI 0 предупреждений), фильтр `Match|ViewModelContract` — **53/53**
  (страница матча, экспорт шага, таблица на месте, загрузка XAML, контракты VM).
- AC1 проверяют те же тесты, что в разделе 5, плюс `The_steps_game_sets_every_field_of_a_frame`.

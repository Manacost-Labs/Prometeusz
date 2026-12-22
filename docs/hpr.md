# `@hearthpulse/hpr`: reading `.hpr` files

`packages/hpr` turns a Hearthpulse replay file into the steps of a Battlegrounds game: one frame per step (every card
shown after it, gold, tier, leaderboard, choice, combat result) and the changes that lead to it. TypeScript, no
runtime dependencies; the player imports the source (`exports` points at `src/index.ts`). A consumer's `tsc` checks
these files with its own options: they import with `.ts` extensions, so it needs `allowImportingTsExtensions` (with
`noEmit`) and `moduleResolution: "bundler"`; Vite and Vitest take them as they are.

The file format is Hearthpulse's: `docs/match-replay.md` in the Hearthpulse repository ("File format 4", format 5 for
Duos). The folding is a port of `BattlegroundsMatchReplay` (`src/Hearthpulse.Core/Replay/`), kept equal to it by the
fixtures of `parity.test.ts` (below).

## API

```ts
import { decodeHpr, parseHpr } from '@hearthpulse/hpr';

const text = await decodeHpr(new Uint8Array(await file.arrayBuffer()));
const result = parseHpr(text);
if (result.ok) play(result.replay.steps); else show(result.error);
```

- `decodeHpr(bytes)`: gzip when the bytes start with `1f 8b` (how Hearthpulse stores `.hpr`; `DecompressionStream`),
  else UTF-8. A gzip stream that does not inflate gives `''`, which `parseHpr` reports as `NOT_A_REPLAY`. It feeds
  the inflater 4 KiB at a time (Chromium inflates a whole input chunk before the first read) and stops once the text
  is past 8 MiB, so a gzip bomb costs no more (`parseHpr`: `TOO_LARGE`). The bytes themselves are the caller's: check
  the size of a file or a response before reading it (the site takes at most 512 KiB of gzip).
- `parseHpr(text)`: `{ ok: true, replay }` or `{ ok: false, error }`. Types: `src/types.ts` (contract
  "`@hearthpulse/hpr`" of `TASK-2026-12-05-web-replay-player`).

| Input | Result |
|---|---|
| a text over 8 MiB, or over 100 003 lines (trailing empty lines left out), or a ceiling of "Limits" met before the first step | `TOO_LARGE` |
| `HPR4` or `HPR5` Battlegrounds file with steps | `ok`; `replay.version` 4 or 5; `truncated` from the header or a ceiling ("Limits") |
| `HPR2`/`HPR3` Battlegrounds file, or one whose events give no step | `NO_STEPS` |
| a file of another kind (`"kind":"constructed"`, or none: Hearthpulse reads that as Constructed) | `NOT_BATTLEGROUNDS` (`parseReplay` reads it: "Constructed" below) |
| `HPR1`, `HPR6` and any other `HPR<n>` | `UNSUPPORTED_FORMAT` (`HPR6` is read from P6 on) |
| anything else: no `HPR` line, a header that is not a JSON object or is over 64 KiB, an empty text | `NOT_A_REPLAY` |

The checks go in that order: size, format line, header, kind, steps; the text is split into lines only after them.
`replay.header` holds the fields of its type only (`kind`, `events`, `truncated`, `summary`); the summary keeps all of
its own. Typed in it: `mode`, `heroCardId`, `placement` and `tribes`, the lobby's minion types of a Battlegrounds game
(`BEAST`, `DEMON`, …, empty when the app did not read them; null as no types), in the file's order: a reader that
needs one (the scene's picture key) sorts them itself (ordinal). One of another shape makes the file no replay.
Also typed: the lobby's Deity, `deityDbfId` (the game entity's `BACON_GLOBAL_OLD_GOD_DBID`) and `deityCardId` (its
card id when the app's card data knew it), written by Hearthpulse from P1b on and absent in older files and in a lobby
without a Deity. Unlike the fields above, a Deity field of another form (a dbf id that is no integer of 1 to
2^31 - 1, a card id outside `[A-Za-z0-9_]{1,64}`) is left out and the file reads: the app added them without a new
format version. So is `deitySigils` (a boolean, else left out): `true` in a file whose events carry the Deity's sigil
when the game shows one (Hearthpulse since 2026-12-09, with the Battlegrounds events), so that no sigil line there
means no medallion; absent in an older file, which cannot tell. `minionSleep` (a boolean, else left out) is the same
for a Constructed file: `true` when its events carry the tags of a minion's sleep (`CnCard.asleep` below).
`liveText` (a boolean, else left out) likewise: `true` when the events carry the player's `CURRENT_SPELLPOWER`,
`SPELLPOWER_DOUBLE`, `HEALING_DOUBLE`, `SPELL_HEALING_DOUBLE` and a hand card's `TAG_SCRIPT_DATA_NUM_1` / `_2`. Only
then does `CnPlayer.spell` hold `{ power, double, healDouble }` (else null: the scene sums the Spell Damage of the
side's minions from card data) and a hand card `script1` / `script2` (a card's progress, the `{0}` of its text).
`playDetails` (a boolean, else left out) likewise: `true` when the events carry a face-up secret's `EXHAUSTED` and
`SECRET_LOCKED` and a location's `LOCATION_ACTION_COOLDOWN` (a tag an `E` line leaves out is 0). They are read from the
changes (`show` and `tag`), no field of `CnCard`: the scene's `constructed/locks.ts`. A card back never has them.
It also says that `P n t` and `U n t` name what was aimed at and that the events carry both players' `FATIGUE`
(`V L|O FATIGUE v`, the damage of the player's last draw from an empty deck). A play's `frame.target` keeps the card it
was when aimed at (`cardId`, `type`: a minion the step turned into another names itself there), its stats are those
after the step, as an attack's. A `-` or a card back gives no `target`.
`clientFields` (a boolean, else left out) likewise, in a file of either kind: `true` when the events carry what the
client draws beside the cards. Constructed: the corpse counters, which card triggered and the rope ("What the client
draws" below); Battlegrounds: the tavern's prices ("The tavern's prices"). Without it a missing counter, trigger, rope or
price says nothing about the game.

Also typed, for the end screen (Hearthpulse, since 2026-12-21): `arena`, an Arena run's score before and after the game
(`winsBefore`, `lossesBefore`, `winsAfter`, `lossesAfter`: 0-12 wins, 0-5 losses, at most one more in all, the rule of the
app's import), and `partnerHeroCardId`, the Duos partner's hero (a card id). A value of another form is left out, not the
file.

Battlegrounds finishers (Hearthpulse since 2026-12-21): `finisherId`, our own favorite, and `finishers`, `{turn, id}` for
each combat a hero's strike ended, ours or the opponent's. `finishersOf(replay)` gives them as turn -> id, leaves broken
entries out and is empty for an older file; `finisherId` never stands in for a missing entry (`docs/finishers.md`).

## Constructed (P4r)

```ts
import { parseReplay } from '@hearthpulse/hpr';

const result = parseReplay(text);   // either kind
if (result.ok && result.replay.kind === 'constructed') playConstructed(result.replay.steps);
```

`parseReplay(text)` reads a replay of either kind: a Battlegrounds file exactly as `parseHpr` (with `kind:
'battlegrounds'` added), a Constructed one (`"kind":"constructed"`, or none) of format 2, 3 or 4 into `CnReplay`
(`kind: 'constructed'`, its `steps` of `CnFrame` and `CnChange`). `parseHpr` is unchanged: it still refuses Constructed
(`NOT_BATTLEGROUNDS`, AC3). A Constructed file whose events give no card is `NO_STEPS`; `HPR5` Constructed is
`UNSUPPORTED_FORMAT` (format 5 is Duos only).

The fold (`src/constructed.ts`) follows Hearthpulse's `MatchReplay.ParseSeen` (`src/Hearthpulse.Core/Replay/
MatchReplay.cs`): **only what the player saw during the game.** Only the header's number of event lines is read and
every `N`/`K` line is dropped: the post-game part (what the log revealed after the game) never reaches a frame. The
opponent's hand and secrets are card backs (`cardId` and `type` ''); a deck is a number.

| Line | Step |
|---|---|
| `T turn side secs` | `TurnStart` of `side` (the pre-mulligan `T 1` only sets the turn: the first turn starts at `MAIN_READY`) |
| `S BEGIN_MULLIGAN` | `Mulligan` (stage `choose`): our offer as we chose it |
| `V L MULLIGAN_STATE DEALING` | `Mulligan` (stage `deal`): the new cards come in |
| `S MAIN_READY` (before the mulligan is done) | `TurnStart` of the side to act |
| `B`, then `P`/`U` | `Play`, `HeroPower` (a `HERO_POWER` card used), `Use` (a location) |
| `P`/`U` without `B` | the same, a step of its own |
| `A a d` | `Attack` |
| `C kind source opts` (not `MULLIGAN`) | `Choice` (ours only); `c card` adds the pick |
| `R result` | `End` (`WON`, `LOST`, `TIED`, `CONCEDED`) |

Frames (`CnFrame`): `turn` (the game's TURN), `playerTurn` ((turn + 1) / 2, 0 in the mulligan), `active`, `mulligan`,
`by` (who acted), `seconds` (of the `T` line), `actor` / `target`, `cards` (both sides' heroes, hero powers, weapons,
minions, locations, hands and secrets), `players.L/O` (`deck`, `mana` = RESOURCES + TEMP_RESOURCES, `used`, `locked`,
`owed`), `choice`, `offer` (the mulligan: our offered, replaced and received replay ids; the Coin left out) and
`result`. A card that goes from play to the graveyard in a step (a minion, weapon, location or hero) **stays in that
frame** with `dying: true`, its zone `PLAY` and the tags it died with (the game resets them in the graveyard), and is
gone from the next one: the scene shows the hit before the death. `CnCard` is a `BgCard` (its keywords and stats) with
`cost`, `lifesteal`, `dormant`, `immune`, `silenced`, `deathrattle`, `origin` (a card back's way into the hand) and
`entered` (its player turn). A weapon's `health` is its durability left.

`asleep` is a minion in play that cannot attack yet, with the client's Zzz over it: the rule of the client's
`EntityBase.IsAsleep` (37.2), from the tags the app writes for a minion in play since 2026-12-17 (`NUM_TURNS_IN_PLAY`,
`NUM_ATTACKS_THIS_TURN`, `CHARGE`, `NON_KEYWORD_CHARGE`, `RUSH`, `UNTOUCHABLE`, `ACTIVATABLE_MINION`,
`SHOW_SLEEP_ZZZ_OVERRIDE`). `SHOW_SLEEP_ZZZ_OVERRIDE` makes it asleep; else it is asleep only in its
first turn in play (`NUM_TURNS_IN_PLAY` 0: the game adds 1 to it at every turn's start, and sets it to 0 for a minion
that comes back into play), without an attack this turn, without `CHARGE`, `NON_KEYWORD_CHARGE` or `RUSH`, not dormant
(`UNTOUCHABLE`) and not a minion one activates (`ACTIVATABLE_MINION`). The client's `AUTO_ATTACK` is card data no line
carries: such a minion counts as asleep. A dying minion is never asleep. The fold reads it only from a file whose
summary says `minionSleep: true` (the app writes it with those tags; a value of another form is left out, as a Deity
field): an older file has none of the tags, so nothing in it is asleep. `questProgress` / `questTotal`
(`QUEST_PROGRESS` / `QUEST_PROGRESS_TOTAL`, 0 when not written) are a quest's progress, as the game counts it.

Changes (`CnChange`) follow the rule of the Battlegrounds ones: the lines applied after frame `i − 1` and up to frame
`i`, in file order: `show`, `leave` (`X`), `die`, `gone` (a spell resolved, a card burned), `move`, `tag`, `player`
(`V L`/`V O`), `deck` (`D`), `trigger` (`t`) and `rope` (`r`). The invariant `constructed.test.ts` checks on every step of every file (the synthetic
game and the owner's 31 games with `HP_OWNER_REPLAYS`): the frame before plus the step's changes is the frame.

### What the client draws

From a file whose summary says `clientFields: true` (Hearthpulse since 2026-12-22):

| Field | From | Absent (with the mark) |
|---|---|---|
| `CnPlayer.corpses` | `V L\|O CORPSES n`: the corpses left to spend; 0 is a counter that shows 0 | the client shows no counter for this player (`-1`, or no line) |
| change `trigger` `{id, side, cardId, keyword}` | `t n KEYWORD` | no card the player saw triggered |
| `CnFrame.rope` `{elapsed, limit}`, change `rope` | `r elapsed limit`, seconds of the turn | the rope was not burning, or the turn has no limit |

- **`trigger`** stands where the card's effect begins: the changes after it, up to the next one, are mostly what it did
  (the end of an effect is not in the file). `keyword` is the log's (`TRIGGER_VISUAL`, `DEATHRATTLE`, `SECRET`, `LIFESTEAL`,
  …). `cardId` and `side` are the card's at that moment. An opponent's secret triggers as the card it is revealed as,
  under a new id that no frame holds. A card back never triggers: the app writes none and the fold skips one.
- **`rope`**: the client lights it `ROPE_SECONDS` (20) before the turn's limit; `ropeBurns({elapsed, limit})` is that
  rule. The first `rope` change of a turn is the moment it lit, then one comes ahead of each step taken under it and one at
  the turn's end. `CnFrame.rope` is the state as the step began; a rope that lit during the step is in its changes. One
  with `ropeBurns` false puts it out: an away player's first move gives the full time back. The moment it lit is
  worked out from the turn's start and limit (the log has no message for the rope); it was not compared with a recording
  of the screen.

`fixtures/synthetic-constructed.hpr` is ours (`test/constructed-game.ts`): no game of a player, no file of the client.

## Frames

`replay.steps[i].frame` is what `BattlegroundsMatchReplay.Parse(text).Frames[i]` gives, serialized by the contract
"Кадры JSON": the same fields; `actor`, `target`, `choice`, `result` and `choice.sourceCardId` have no key when
absent; cards ordered by side, zone (ordinal), position, id; leaderboard by slot. Each frame owns its objects (no
object is shared between two frames).

What a step is and what its frame holds (Hearthpulse's rules, unchanged): a step line (`T`, `F`, `f`, `M`, `C`,
`R`) closes the step before it with the table as it is then. The hero choice (`C` before anything else) is the first
step; a `c` pick goes to the open choice, else to the last choice already closed. `f` closes its combat at once: its
frame shows the boards as the fight left them. A card that died (`Y`) is in its step's frame with `dying: true` and
gone from the next, except one that died after `f` (the hero's attack): no frame shows it (see "Changes").

`seconds` comes from the `T` and `F` lines only: a step has the time of the `T` or `F` line it follows, 0 before the
first one.

## Changes

`replay.steps[i].changes` are the event lines applied after frame `i - 1` was taken and up to frame `i`, in file
order. So the clean-up after `f` (hero damage, the opponent's cards leaving) opens the next step, not the combat's end.

| Line | Change |
|---|---|
| `E n side zone pos card type TAG=v…` | `show`: the card is shown; its `tags` replace the ones it had (a card shown again keeps a `dying` mark) |
| `X n` | `leave` |
| `Y n` | `die` |
| `Z n pos` | `move` |
| `V n TAG v` | `tag` |
| `V L TAG v` | `player` (gold: `RESOURCES`, `RESOURCES_USED`, `TEMP_RESOURCES`; `PLAYER_TECH_LEVEL`; the buttons' `REFRESH_COST`, `UPGRADE_COST`, `FREEZE_COST`) |
| `L slot side hero place health armor tier` | `leader` |
| `H slot card left price lock` | `heroSlot` (`slot` 1-16, `left` and `price` 0-99, `locked` for `lock` 1): a slot of our hero choice (P1b; only in a lobby with hero rerolls or a locked hero). All of them come before the `C HERO`, so they are changes of the hero choice's step: every slot as offered, then the slots a reroll changed (the token's number is global, so a reroll rewrites every slot), then the ones at the pick. No frame changes: the frames stay those of Hearthpulse's folder, which skips the line |

Step lines and `c` are no changes. A line about a card that is not shown (`X`, `Y`, `Z`, `V n`) changes nothing and
is no change.

One change is no line of the file: after `f` no step is open, so a card that dies there (in real games the hero
killed by the attack after the fight: `V n DAMAGE`, `Y n`) is dropped at the next step line without a frame showing
it. Its `die` is then followed by a `leave` of the same card, where that step line stands (before the lines after it:
the next tavern's offer, or the game's end for our own hero). Every real game of the owner has one.

So: applying the changes of each step to the state after the frame before it, then dropping the `dying` cards after
each frame, gives every frame's cards (every field), gold, tier and leaderboard. `changes.test.ts` checks that on
every fixture, a long generated game and both heroes killed after the fight; it held on all seven real games of the
owner (copies, not in git).

## The Deity's sigil

Hearthpulse writes the Deity's sigil from P1c on (docs/match-replay.md "The Deity's sigil"): `E n L|O SECRET 0
BG_OldGod SPELL BACON_DEITY_SIGIL=1 …`, its tags as `V n TAG v`, `X n` when it goes. The fold keeps it a card of the
frames, as the C# folder does (side, `SECRET`, card id, type; `BgCard` has no field for its tags). `sigilsOf(steps)`
reads its state per step from the changes:

```ts
import { sigilsOf, type BgSigil } from '@hearthpulse/hpr';
const sigils: BgSigil[][] = sigilsOf(replay.steps); // [i]: the sigils shown after step i, ours first
```

- **Which card.** A `show` of side `L` or `O`, zone `SECRET`, with `BACON_DEITY_SIGIL` 1. The same id shown again as
  anything else is no sigil any more; `leave` and `die` take it away. The opponent's goes at the latest with the
  next `TurnStart` (their table's cards leave by then): one the file never removes does not stay on as the next
  opponent's.
- **Fields.** `deityDbfId` (`BACON_EVOLUTION_CARD_ID`), `progress` / `total` (`QUEST_PROGRESS` /
  `QUEST_PROGRESS_TOTAL`), `attack` / `health` (`TAG_SCRIPT_DATA_NUM_2` / `_3`), 0 when not written. They are the raw
  tag values, as any tag (a value that does not read is 0).
- **`exhausted`** (the medallion dark: the Deity awoke). It turns on when `EXHAUSTED` becomes 1 in a step of a combat
  (its frame's phase `Combat`; the opponent's `E` line in a combat counts too) and off when it becomes 0. A 1 in a
  tavern step is the game's flip at every tavern's `MAIN_READY`, undone at `MAIN_START_TRIGGERS` (the file shows a
  `V n EXHAUSTED 0` every turn, or 1 then 0 with a Discover between): it is left out.
- A step that changes no sigil shares the list of the step before it (no copy per step). A file without sigil lines
  (an app before P1c, a lobby whose Deity has none: 5 of 15 games in P1c's logs) gives empty lists.

## The tavern's prices

A file whose summary says `clientFields: true` carries the coins of the tavern. No frame field holds them (the frames
stay those of Hearthpulse's folder); `pricesOf(steps)` reads them per step from the changes:

```ts
import { pricesOf, type BgPrices } from '@hearthpulse/hpr';
const prices: BgPrices[] = pricesOf(replay.steps); // [i]: the prices shown after step i
```

- **`refresh`, `upgrade`, `freeze`**: the buttons' gold (`V L REFRESH_COST n` and the others); null before the file says it
  and when there is no such button (`-1`: the upgrade at the last tier). A combat keeps the last ones: the scene hides
  the buttons there.
- **`cards`**: by replay id, the number on the coin of a tavern spell in Bob's offer and of our hero power (`COST` of its
  `E` line, then `V n COST m`). No entry means no coin: a passive hero power, or a price that is not gold.
- **Minions have none.** The log gives no price of a minion, so the file has none: 3 is the game's usual one, and the
  effects that change it are not told.
- A step that changes no price shares the object of the step before it. An older file gives nulls and empty maps.

## Damaged lines

A line that does not read is skipped whole, and the rest of the file still reads, as in Hearthpulse. Numbers read as
.NET's `int.Parse` (`NumberStyles.Integer`, invariant): white space around, an optional sign, ASCII digits, within
Int32; a tag value that does not read is 0 (`int.TryParse`).

Two differences from the C# folder, on lines outside the grammar only (no file Hearthpulse writes has them):

- C# applies a damaged line up to the token that fails: `T x 0` or `F 3` switches the phase before the turn fails to
  read, `R x` ends the game's phase, `E` of a card already shown changes its side and zone before a bad position. Here
  such a line changes nothing.
- A side other than `L B O P`, a combat result other than `WIN LOSS TIE` and a choice kind other than
  `HERO DISCOVER TRINKET QUEST` make the line damaged (C# keeps the raw value), so a frame never holds a value
  outside its type.

## Limits

As the site's (`server/modules/replayShares/sanitize.ts`): at most 8 MiB of text (`TOO_LARGE`), 100 000 event lines
plus the format line, the header and the G line (`TOO_LARGE`), and 512 characters an event line (a longer one is
skipped as damaged); a header line over 64 KiB is no replay, as Hearthpulse's `ReplayStore` reads it. Within those a file the site's grammar allows could still show thousands of cards at once, and
every frame copies them; so the fold stops, and the replay is `truncated`, at more than 128 cards shown at once, 16
leaderboard rows or 500 000 cards and rows over all frames together (`limits` in `fold.ts`); met before the first
frame, that is `TOO_LARGE`. A choice of more than 16
options is a damaged line, and a choice keeps at most 16 picks. A step keeps at most 16 x 18 `H` lines (the offer, 16
rewrites of every slot, the pick; review P4k m1): the rest are skipped as damaged (P1b writes at most 24). The owner's real games show at most 33 cards at once,
8 rows and under 20 000 cards and rows over a game.

## Tests and checks

`npm run -w @hearthpulse/hpr check`: `tsc` (strict), ESLint (`strictTypeChecked`, no warnings), vitest.

- `parity.test.ts` (AC2): the frames of the three Hearthpulse fixtures deep-equal their `.frames.json`.
  `test/fixtures/README.md` names the Hearthpulse commit they come from and how to refresh them.
- `formats.test.ts` (AC3): every row of the table above, gzip, CRLF, the event count, damaged lines, the limits and
  files built to break them (a gzip bomb, too many cards, rows, picks).
- `changes.test.ts` (AC4): the changes of the fixture's steps and the rebuild of every frame from them.
- `hero-choice.test.ts`: `H` lines (the example of Hearthpulse's docs, damaged ones, none) and the Deity's fields
  (as written, absent, of another form).
- `client-fields.test.ts`: the corpses, triggers, the rope and the tavern's prices: read, absent in an older file, damaged.
- `parse.bench.ts` (AC14): `npm run -w @hearthpulse/hpr bench` parses a generated game of 3000+ steps and prints the
  median; the test fails above 150 ms. Not part of `check`.

`test/gen-long.ts` writes that game: `node packages/hpr/test/gen-long.ts [fixture.web.hpr] [steps] > long.web.hpr`
(the fixture's first round again and again under new ids, on a late game's full table).

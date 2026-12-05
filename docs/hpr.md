# `@hearthpulse/hpr`: reading `.hpr` files

`packages/hpr` turns a Hearthpulse replay file into the steps of a Battlegrounds game: one frame per step (every card
shown after it, gold, tier, leaderboard, choice, combat result) and the changes that lead to it. TypeScript, no
runtime dependencies; the player imports the source (`exports` points at `src/index.ts`).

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
  else UTF-8. A gzip stream that does not inflate gives `''`, which `parseHpr` reports as `NOT_A_REPLAY`.
- `parseHpr(text)`: `{ ok: true, replay }` or `{ ok: false, error }`. Types: `src/types.ts` (contract
  "`@hearthpulse/hpr`" of `TASK-2026-12-05-web-replay-player`).

| Input | Result |
|---|---|
| `HPR4` or `HPR5` Battlegrounds file with steps | `ok`; `replay.version` 4 or 5; `truncated` from the header |
| `HPR2`/`HPR3` Battlegrounds file, or one whose events give no step | `NO_STEPS` |
| a file of another kind (`"kind":"constructed"`, or none: Hearthpulse reads that as Constructed) | `NOT_BATTLEGROUNDS` |
| `HPR1`, `HPR6` and any other `HPR<n>` | `UNSUPPORTED_FORMAT` (`HPR6` is read from P6 on) |
| anything else: no `HPR` line, a header that is not a JSON object, an empty text | `NOT_A_REPLAY` |

The checks go in that order: format line, header, kind, steps.

## Frames

`replay.steps[i].frame` is what `BattlegroundsMatchReplay.Parse(text).Frames[i]` gives, serialized by the contract
"Кадры JSON": the same fields; `actor`, `target`, `choice`, `result` and `choice.sourceCardId` have no key when
absent; cards ordered by side, zone (ordinal), position, id; leaderboard by slot. Each frame owns its objects (no
object is shared between two frames).

What a step is and what its frame holds (Hearthpulse's rules, unchanged): a step line (`T`, `F`, `f`, `M`, `C`,
`R`) closes the step before it with the table as it is then. The hero choice (`C` before anything else) is the first
step; a `c` pick goes to the open choice, else to the last choice already closed. `f` closes its combat at once: its
frame shows the boards as the fight left them. A card that died (`Y`) is in its step's frame with `dying: true` and
gone from the next.

`seconds` is exact only on `TurnStart` and `CombatStart` (their line carries it). Any other step takes the `seconds`
of the last frame taken when its line was read, which is the frame two before it, so the values alternate (a real
game: `TurnStart 74, Buy 73, Buy 74, Play 73`). That is the C# folder's behaviour, kept for parity; a player should
time a step by the `TurnStart`/`CombatStart` of its stretch.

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
| `V L TAG v` | `player` (gold: `RESOURCES`, `RESOURCES_USED`, `TEMP_RESOURCES`; `PLAYER_TECH_LEVEL`) |
| `L slot side hero place health armor tier` | `leader` |

Step lines and `c` are no changes. A line about a card that is not shown (`X`, `Y`, `Z`, `V n`) changes nothing and
is no change. Applying the changes of each step to the state after the frame before it (and dropping the `dying`
cards after each frame) gives every frame's cards, gold, tier and leaderboard: `changes.test.ts` checks that on every
fixture and on a long generated game.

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

## Tests and checks

`npm run -w @hearthpulse/hpr check`: `tsc` (strict), ESLint (`strictTypeChecked`, no warnings), vitest.

- `parity.test.ts` (AC2): the frames of the three Hearthpulse fixtures deep-equal their `.frames.json`.
  `test/fixtures/README.md` names the Hearthpulse commit they come from and how to refresh them.
- `formats.test.ts` (AC3): every row of the table above, gzip, CRLF, the event count, damaged lines.
- `changes.test.ts` (AC4): the changes of the fixture's steps and the rebuild of every frame from them.
- `parse.bench.ts` (AC14): `npm run -w @hearthpulse/hpr bench` parses a generated game of 3000+ steps and prints the
  median; the test fails above 150 ms. Not part of `check`.

`test/gen-long.ts` writes that game: `node packages/hpr/test/gen-long.ts [fixture.web.hpr] [steps] > long.web.hpr`
(the fixture's first round again and again under new ids, on a late game's full table).

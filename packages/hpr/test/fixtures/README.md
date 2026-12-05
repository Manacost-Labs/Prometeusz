# Fixtures

Copied byte for byte from Hearthpulse (`tests/Hearthpulse.Tests/Fixtures/Replay/Golden/`), never edited by hand.

| File | What |
|---|---|
| `<name>.web.hpr` | the golden `<name>.hpr` with `@STARTED@` replaced by `2026-11-05T12:30:00Z` |
| `<name>.frames.json` | `BattlegroundsMatchReplay.Parse(<name>.web.hpr).Frames`, written by `BgFramesGoldenTests` (contract "Кадры JSON") |

Games: `battlegrounds-5th`, `duos-partner` (format 5, our partner's minions in combat), `battlegrounds-steps` (every
kind of Battlegrounds step).

Hearthpulse commit: `0c25babea0f3e7efebeab818a98c6a25515cb728` (branch `claude/web-replay-player-p1`, 2026-12-05).

To refresh, for each file:

```
git -C <Hearthpulse> show <sha>:tests/Hearthpulse.Tests/Fixtures/Replay/Golden/<file> > <file>
```

then put the new SHA here. `parity.test.ts` fails when the frames of this package and of Hearthpulse part.

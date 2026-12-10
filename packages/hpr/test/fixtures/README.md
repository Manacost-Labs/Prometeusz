# Fixtures

Copied byte for byte from Hearthpulse (`tests/Hearthpulse.Tests/Fixtures/Replay/Golden/`), never edited by hand.

| File | What |
|---|---|
| `<name>.web.hpr` | the golden `<name>.hpr` with `@STARTED@` replaced by `2026-11-05T12:30:00Z` |
| `<name>.frames.json` | `BattlegroundsMatchReplay.Parse(<name>.web.hpr).Frames`, written by `BgFramesGoldenTests` (contract "Кадры JSON") |

Games: `battlegrounds-5th`, `duos-partner` (format 5, our partner's minions in combat), `battlegrounds-steps` (every
kind of Battlegrounds step).

Hearthpulse commit: `24688087db13d46b05072bc6683549081570b369` (branch `claude/web-replay-player-p1`, 2026-12-05).

To refresh, for each file:

```
git -C <Hearthpulse> show <sha>:tests/Hearthpulse.Tests/Fixtures/Replay/Golden/<file> > <file>
```

then put the new SHA here. `parity.test.ts` fails when the frames of this package and of Hearthpulse part.

Constructed (P4r): `constructed-win.web.hpr` is the golden `constructed-win.hpr` of Hearthpulse commit `c90b0d73` with
`@STARTED@` replaced as above. Hearthpulse writes no frames JSON for Constructed games: `constructed.test.ts` checks
the fold by its own cases (the rules of `MatchReplay.ParseSeen`).

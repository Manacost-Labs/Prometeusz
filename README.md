# Hearthpulse Replay

Web player for Hearthpulse replays (`.hpr`): a Battlegrounds game played back in the browser on the game's own
textures, with recruit and combat animations. It is the player behind `hearthpulse.net/replay/<id>`; the Hearthpulse
desktop app keeps its step-by-step match page.

| Folder | What |
|---|---|
| `packages/hpr` | `@hearthpulse/hpr`: reads `.hpr` files (text or gzip) into frames and changes, TypeScript, no runtime dependencies |
| `packages/player` | `@hearthpulse/player`: the player around the board: loading, states, controls, keyboard and the dev page |
| `pipeline` | Python asset pipeline: reads the installed Hearthstone client and builds the asset pack |
| `docs` | formats, asset pack, player |

## Client assets are never committed

The asset pack is built on the owner's PC from the installed game and lives outside git (`HP_ASSETS_DIR`, by default
`D:\HeartLens-main\hs-assets`). No file taken from the game client goes into this repository, its CI artifacts or its
test fixtures; `pipeline/check_no_assets.py` guards the index.

## Clean room

Coliseum (Zero-to-Heroes) and Joust (HearthSim) were looked at as ideas only; none of their code, sprites or constants
was read or copied.

Hearthstone (c) Blizzard Entertainment, Inc. This project is not affiliated with or endorsed by Blizzard.

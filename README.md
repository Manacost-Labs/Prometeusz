# Hearthpulse Replay

Web player for Hearthpulse replays (`.hpr`): Battlegrounds (with Duos), Standard, Wild and Arena games played back in
the browser as a 3D board built from the game's own textures and models, with recruit, combat and play animations.
The same page runs in the browser and inside the Hearthpulse desktop app (its "3D replay" window, served by the app's
local server).

| Folder | What |
|---|---|
| `packages/hpr` | `@hearthpulse/hpr`: reads `.hpr` files (text or gzip) into frames and changes, TypeScript, no runtime dependencies |
| `packages/scene` | `@hearthpulse/scene`: the three.js board, cards, heroes, effects and animations |
| `packages/player` | `@hearthpulse/player`: the player around the board: loading, states, controls, keyboard and the dev page |
| `pipeline` | Python asset pipeline: reads the installed Hearthstone client and builds the asset pack |
| `docs` | formats (`hpr.md`), asset pack (`assets.md`), scene (`scene.md`), player (`player.md`) |

## Quick start

Node 22 and an asset pack (below) are needed.

```
npm ci
npm run dev        # the dev page; open a .hpr file in it
npm run check      # types, lint and tests of every package
npm run build -w @hearthpulse/player   # packages/player/dist: the page the app ships
```

The pack is built from your own installed Hearthstone client (Hearthstone and Battle.net closed):

```
uv run --project pipeline python -m hp_assets.build --game "<Hearthstone folder>" --out "<pack folder>" [--wiki-dir <folder>]
```

`HP_ASSETS_DIR` points the dev page and the tests at the pack.

## Client assets are never committed

The asset pack is built on the owner's PC from the installed game and lives outside git (`HP_ASSETS_DIR`, by default
`D:\HeartLens-main\hs-assets`). No file taken from the game client goes into this repository, its CI artifacts or its
test fixtures; `pipeline/check_no_assets.py` guards the index.

## Clean room

Coliseum (Zero-to-Heroes) and Joust (HearthSim) were looked at as ideas only; none of their code, sprites or constants
was read or copied.

## License

The code of this repository is under [CC BY-NC-SA 4.0](LICENSE) (Creative Commons Attribution-NonCommercial-ShareAlike
4.0 International):

- **Allowed:** to copy, change and share the code, crediting Manacost-Labs / Hearthpulse and linking the license.
- **Not allowed:** any commercial use (selling it, a paid product or service, ads or paid features built on it).
- **Share alike:** a changed version may be shared only under this same license, so it cannot become closed code.

For a commercial license, ask Manacost-Labs. Bundled third-party parts keep their own licenses (see each
`THIRD-PARTY-NOTICES.md`: three.js is MIT, the fonts are OFL). No Hearthstone file is part of this repository or
licensed by it.

Hearthstone (c) Blizzard Entertainment, Inc. This project is not affiliated with or endorsed by Blizzard.

# Asset pack

The player draws the game with the installed client's own meshes, materials, textures and portraits. The pipeline in
`pipeline/` (`hp_assets`) builds them into a pack on the owner's PC. Nothing from the client goes into git:
`python -I pipeline/check_no_assets.py` fails on any image, model, sound, font or bundle file in the index outside the
player's own `public/ui/*.svg` and OFL fonts.

## Where it lives

`HP_ASSETS_DIR` (default `D:\HeartLens-main\hs-assets`):

| Path | What |
|---|---|
| `current.json` | `{"build": "<build>"}`: the pack the player loads |
| `<build>/manifest.json` | the contract below |
| `<build>/models/*.glb` | client meshes, one glTF binary per mesh and material set |
| `<build>/materials/*.json` | Unity materials: shader name, textures per slot, floats, ints, colours, keywords |
| `<build>/textures/*.webp` | the textures those materials use, lossless, alpha and hidden colour kept (`exact`) |
| `<build>/ui/<key>.webp` | flat images: the 2D layers and the 3D fallbacks |
| `<build>/art/<cardId>.webp` | card portraits, lossless, at the source's size (512x512) |
| `<build>/art-sources.json` | card id -> where its portrait came from |
| `<build>/cards.json` | Battlegrounds card data (HearthstoneJSON enUS + ruRU) |
| `<build>/fonts/numbers.{png,fnt}` | the stat digits as a BMFont atlas |
| `.cache/` | the object index, HearthstoneJSON downloads, portrait locations; never published |

`<build>` is the client build from `.product.db` (`37.2.0.258741` on 2026-12-05).

## manifest.json (schema 1)

```json
{
  "schema": 1,
  "client": { "product": "hs_beta", "build": "37.2.0.258741", "unity": "6000.3.25f1" },
  "created": "2026-12-05T21:40:00Z",
  "images": { "minion.frame": { "file": "ui/minion.frame.webp", "w": 400, "h": 500, "sha256": "…",
                                "source": "mesh:essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh+GenFX_Card_InPlay_AllyFrame" } },
  "models": { "minion.frame": { "prefab": "essential_base_global-prefab-0.unity3d:Card_Play_Ally",
                                "nodes": [ { "path": "Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh", "matrix": [16 numbers],
                                             "active": true, "enabled": true,
                                             "mesh": { "file": "models/….glb", "sha256": "…", "source": "…", "submeshes": 2 },
                                             "materials": [ { "file": "materials/….json", "sha256": "…", "source": "…" } ] } ],
                                "anchors": [ { "path": "Card_Play_Ally/RootObject/AttackObject/AttackUberText", "matrix": [16 numbers] } ] } },
  "flipbooks": {},
  "art": { "pattern": "art/{cardId}.webp", "size": 512, "count": 0, "missing": [], "sources": "art-sources.json",
           "fallback": [] },
  "cards": "cards.json",
  "fonts": { "numbers": { "file": "fonts/numbers.fnt", "sha256": "…", "glyphs": "0123456789+-,./kMB", "lineHeight": 0,
                          "page": { "file": "fonts/numbers.png", "w": 512, "h": 128, "sha256": "…" },
                          "source": "resources.assets:Belwe_Outline" } }
}
```

- `images`: the required keys `board.tavern`, `minion.frame`, `minion.frame.golden`, `minion.mask`, `minion.attack`,
  `minion.health`, `minion.taunt`, `minion.shield`, `hero.frame`, `fx.damage` (verify fails without them) and optional
  ones (`manifest.OPTIONAL_KEYS`). `source` is `<bundle>:<object>`, `mesh:<mesh bundle>:<mesh>+<texture>` (an
  orthographic render), `derived:<key>` (the portrait mask from the frame's opening) or `wiki:<file>`, allowed only
  for the frame, crystals, taunt and shield (card decision on the fallback).
- `models`: the "точь-в-точь" path. Each key names prefab nodes; a node gives its mesh, the material of each submesh
  in order, its active and renderer flags as stored in the prefab (keyword effects ship disabled; the game's
  animations switch them on), and its matrix relative to the prefab root. `anchors` are nodes without a mesh whose
  position matters (the stat text). A golden frame has no prefab of its own: the client swaps the frame material at
  runtime, and the model says which (`keys.toml`, `materials`).
- `art.size` is the common size; `art.sizes` lists cards whose portrait differs. `art.fallback` lists cards whose
  portrait came from HearthstoneJSON (`hsjson:art/512x/<id>` in `art-sources.json`), every other card's from the
  client (`<cardtexture bundle>:<texture>`). `art.missing`: Battlegrounds cards with no portrait in either.
- `cards.json`: `{ "<cardId>": { "dbfId", "name": {"ru", "en"}, "type", "techLevel", "attack", "health", "mechanics",
  "races", "golden", "normal" } }` for every card HearthstoneJSON lists with `set == "BATTLEGROUNDS"` or an id starting
  with `BG`, `BGS_`, `TB_Bacon`; `golden`/`normal` pair cards through `battlegroundsPremiumDbfId`.

### Model conventions

glTF is right-handed with the texture origin at the top left; Unity is left-handed with it at the bottom left. The
export negates X (positions, normals, tangents; tangent handedness flips), reverses each triangle's winding and stores
`v` as `1 - v`, as UnityPy's OBJ export does. Node matrices get the same mirror (`S·M·S`, `S = diag(-1, 1, 1)`),
column-major as in glTF. Each glTF primitive is one submesh; its material index points to the material of the same
position in the node's `materials`, and the glTF material is named after the Unity material. Material JSON keeps every
saved property; a texture slot is `{file, w, h, sha256, source, scale, offset}`, `{empty: true}` when Unity stores
none (filled at runtime, e.g. the card portrait) or `{missing: <path id>}` when the texture is outside the indexed
bundle families. Shader names are Unity's (`Hero/…`); the player maps them to its own shaders.

### Digits atlas

The glyphs `0123456789+-,./kMB` are rasterised from the client's Belwe in memory: white with a dark outline, as on
the crystals; the player tints buffed and damaged values. The font file is never written to disk, the pack or git.

## Building and rebuilding after a patch

1. Close Hearthstone and Battle.net. With either running, `build` and `census` exit with code 2 and touch nothing.
2. `uv run --project pipeline python -m hp_assets.build --game D:\Hearthstone --out D:\HeartLens-main\hs-assets`.
   It waits for the `Hearthpulse.LocalCheck` mutex if another heavy job runs. The first build of a client build
   indexes about 2.7 GB of bundles (several minutes) and reads 2.4 GB of portrait bundles; a second run of the same
   build rewrites nothing.
3. `uv run --project pipeline python -m hp_assets.verify D:\HeartLens-main\hs-assets\<build>` must print `OK`.
4. If a key's object moved or was renamed, the build stops with `ObjectNotFound`: run
   `python -m hp_assets.census --out <folder> --report <folder>.md`, look at the contact sheets and update
   `pipeline/keys.toml`.

The pipeline opens client files read-only and only in the families it names (`census.FAMILIES`, `carddef_*`,
`cardtexture_*`, the bundles in `keys.toml`).

## Clean room

The pipeline adapts the owner's own code (Manacost-Labs/extract-hs, Zulut30/buildbgframe; see
`pipeline/THIRD-PARTY-NOTICES.md`). The Joust sprites that buildbgframe downloads are not used; no code of Coliseum,
Joust, Firestone or HDT was read.

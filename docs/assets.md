# Asset pack

The player draws the game with the installed client's own meshes, materials, textures and portraits. The pipeline in
`pipeline/` (`hp_assets`) builds them into a pack on the owner's PC. Nothing from the client goes into git:
`python -I pipeline/check_no_assets.py` fails on any image, texture, model or scene (`.glb`, `.gltf`, `.bin`), bitmap
font (`.fnt`), font, sound, Unity file or pack archive (`.zip`, `.tar.gz`) in the index. The one exception is the
player's own OFL fonts in `packages/player/public/fonts/`: next to `OFL.txt` and listed with their sha256 in
`FONTS.sha256` there (`<sha256>  <file name>` per line). Belwe never passes.

## Where it lives

`HP_ASSETS_DIR` (default `D:\HeartLens-main\hs-assets`):

| Path | What |
|---|---|
| `current.json` | `{"build": "<build>"}`: the pack the player loads; written only after the pack passed verify |
| `<build>/manifest.json` | the contract below |
| `<build>/models/*.glb` | client meshes, one glTF binary per mesh and material set |
| `<build>/materials/*.json` | Unity materials: shader name, textures per slot, floats, ints, colours, keywords |
| `<build>/textures/*.webp` | the textures those materials use, lossless, alpha and hidden colour kept (`exact`) |
| `<build>/ui/<key>.webp` | flat images: the 2D layers and the 3D fallbacks |
| `<build>/art/<cardId>.webp` | card portraits, one file per distinct picture, lossless, at the source's size (512x512) |
| `<build>/art-sources.json` | art file -> where its picture came from |
| `<build>/cards.json` | Battlegrounds card data (HearthstoneJSON enUS + ruRU of the client's build) |
| `<build>/fonts/numbers.{png,fnt}` | the stat digits as a BMFont atlas |
| `.<build>.staging/` | a build in progress; it replaces `<build>/` only after verify |
| `.cache/` | the object index, HearthstoneJSON downloads, portrait locations; never published |

`<build>` is the client build from `.product.db` (`37.2.0.258741` on 2026-12-05). The pack holds nothing else: verify
fails on any file the manifest does not name and on any font file. A dev server that serves `HP_ASSETS_DIR` must not
serve the dot folders.

## manifest.json (schema 1)

```json
{
  "schema": 1,
  "client": { "product": "hs_beta", "build": "37.2.0.258741", "unity": "6000.3.25f1" },
  "created": "2026-12-05T21:40:00Z",
  "images": { "minion.attack": { "file": "ui/minion.attack.webp", "w": 102, "h": 109, "sha256": "…",
                                 "source": "wiki:attack.png", "sourceSha256": "…" } },
  "models": { "minion.frame": { "prefab": "essential_base_global-prefab-0.unity3d:Card_Play_Ally",
                                "nodes": [ { "path": "Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh", "matrix": [16 numbers],
                                             "active": true, "enabled": true,
                                             "mesh": { "file": "models/….glb", "sha256": "…", "source": "…", "submeshes": 2 },
                                             "materials": [ { "file": "materials/….json", "sha256": "…", "source": "…" } ] } ],
                                "anchors": [ { "path": "Card_Play_Ally/RootObject/AttackObject/AttackUberText", "matrix": [16 numbers] } ],
                                "skipped": [ { "path": "…", "mesh": "<path id>" } ] } },
  "flipbooks": {},
  "art": { "pattern": "art/{cardId}.webp", "alias": { "BG19_010_G": "BG19_010" }, "size": 512, "sizes": { "…": [256, 256] },
           "count": 0, "cards": 0, "missing": [], "excludedTypes": ["ENCHANTMENT"], "excluded": 0,
           "sources": "art-sources.json", "fallback": [] },
  "cards": "cards.json",
  "cardsSource": "hsjson:258741",
  "fonts": { "numbers": { "file": "fonts/numbers.fnt", "sha256": "…", "glyphs": "0123456789+-,./kMB", "lineHeight": 0,
                          "page": { "file": "fonts/numbers.png", "w": 512, "h": 128, "sha256": "…" },
                          "source": "resources.assets:Belwe_Outline" } }
}
```

- `images`: the required keys `board.tavern`, `minion.frame`, `minion.frame.golden`, `minion.mask`, `minion.attack`,
  `minion.health`, `minion.taunt`, `minion.shield`, `hero.frame`, `fx.damage` (verify fails without them) and optional
  ones (`manifest.OPTIONAL_KEYS`). `source` is `<bundle>:<object>`, `mesh:<mesh bundle>:<mesh>+<texture>` (an
  orthographic render), `derived:<key>` (the portrait mask from the frame's opening) or `wiki:<file>`, allowed only
  for the frame, crystals, taunt and shield (card decision on the fallback); a `wiki:` image carries the sha256 of the
  file it was read from.
- `models`: single parts of the actors, kept as they are; whole actors, their layout and the table are the `scene`
  section of P2b (coordinator, 06.12). Each key names prefab nodes; a node gives its mesh, the material of each
  submesh in order, its active and renderer flags as stored in the prefab (keyword effects ship disabled; the game's
  animations switch them on), and its matrix relative to the prefab root. `anchors` are nodes without a mesh whose
  position matters (the stat text). `skipped` lists nodes whose mesh lies outside the indexed bundles (Unity's
  built-in Quad). The golden minion is its own actor, `Card_Play_Ally_Premium` (`cardasset_*`), whose frame is
  `minion.frame.golden`; its gems (`Gem_*_Gem_Premium`) and the silver gems `PremiumMaterialSwitcher` puts on the
  normal actor are P2b's. `hero.frame` is the Battlegrounds hero's default frame `Bacon_HeroFrame_Default`, attached
  to `Card_Play_Bacon_Hero` at runtime.
- `art`: a card's picture is `art/<alias[cardId] ?? cardId>.webp`. `count` is the number of files, `cards` the number
  of cards that have one; `size` is the common size and `sizes` lists files that differ. `fallback` lists files from
  HearthstoneJSON (`hsjson:art/512x/<id>` in `art-sources.json`), every other file comes from the client
  (`<cardtexture bundle>:<texture>`). `missing`: cards with no picture anywhere. Card types in `excludedTypes` get no
  art: the replay recorder never writes enchantments.
- `cards.json`: `{ "<cardId>": { "dbfId", "name": {"ru", "en"}, "type", "techLevel", "attack", "health", "mechanics",
  "races", "golden", "normal" } }` for every card HearthstoneJSON lists with `set == "BATTLEGROUNDS"` or an id starting
  with `BG`, `BGS_`, `TB_Bacon`; `golden`/`normal` pair cards through `battlegroundsPremiumDbfId`. Both locales come
  from one HearthstoneJSON version, named by `cardsSource`: the client's build number once HearthstoneJSON has both
  locales of it, else `latest` for both (on a patch day; refetched when older than a day and replaced by the build's
  data as soon as HearthstoneJSON publishes it).

### Model conventions

glTF is right-handed with the texture origin at the top left; Unity is left-handed with it at the bottom left. The
export negates X (positions, normals, tangents; tangent handedness flips), reverses each triangle's winding and stores
`v` as `1 - v`, as UnityPy's OBJ export does. Node matrices get the same mirror (`S·M·S`, `S = diag(-1, 1, 1)`),
column-major as in glTF. Each glTF primitive is one submesh; its material index points to the material of the same
position in the node's `materials`, and the glTF material is named after the Unity material. Material JSON keeps every
saved property; a texture slot is `{file, w, h, sha256, source, scale, offset}`, `{empty: true}` when Unity stores
none (filled at runtime, e.g. the card portrait) or `{missing: <path id>}` when the texture is outside the indexed
bundle families. Shader defaults are not in the JSON (only what the material saves). Shader names are Unity's
(`Hero/…`, `Custom/Card/…`); the player maps them to its own shaders.

### Digits atlas

The glyphs `0123456789+-,./kMB` are rasterised from the client's Belwe in memory: white with a dark outline, as on
the crystals; the player tints buffed and damaged values. The font file is never written to disk, the pack or git.

## Building and rebuilding after a patch

1. Close Hearthstone and Battle.net. With either running, `build` and `census` exit with code 2 and touch nothing.
   They check again after waiting for the mutex and every few seconds while reading the client; a game started
   mid-build also ends it with code 2, and the live pack stays as it was.
2. `uv run --project pipeline python -m hp_assets.build --game D:\Hearthstone --out D:\HeartLens-main\hs-assets
   --wiki-dir D:\HeartLens-main\HeartLens-main\src\Hearthpulse.App\Assets\BgKeywords` (or set `HP_WIKI_DIR`; the
   folder and the pinned files are checked first, before the mutex wait). It waits for the `Hearthpulse.LocalCheck`
   mutex if another heavy job runs. The first build of a client build indexes about 2.8 GB of bundles and reads
   2.4 GB of portrait bundles; a second run of the same build rewrites nothing.
3. The build verifies the new pack before it replaces the live one; `python -m hp_assets.verify
   D:\HeartLens-main\hs-assets\<build>` checks it again. Windows cannot move a folder while a file in it is open: if a
   dev server or a browser holds one, the swap is retried for a few seconds, then undone (the live pack and
   `current.json` stay as they were) and the build ends with code 1 and a message; a pack left half way by an
   interrupted swap is put back by the next build.
4. If a key's object moved or was renamed, the build stops with `ObjectNotFound` (bundle hashes alone may change: the
   family glob finds the object again): run `python -m hp_assets.census --out <folder> --report <folder>.md`, look at
   the contact sheets and update `pipeline/keys.toml`. A changed wiki image stops the build until its `wiki_sha256` is
   updated on purpose.

The pipeline opens client files read-only and only in the families it names (`census.FAMILIES`, `carddef_*`,
`cardtexture_*`, the bundles in `keys.toml`).

## Clean room

The pipeline adapts the owner's own code (Manacost-Labs/extract-hs, Zulut30/buildbgframe; see
`pipeline/THIRD-PARTY-NOTICES.md`). The Joust sprites that buildbgframe downloads are not used; no code of Coliseum,
Joust, Firestone or HDT was read.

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
| `<build>/renders/<lang>/<cardId>.webp` | whole cards (frame, text, stats) for the hand, the choice, Bob's spells and the hover preview, `ru` and `en`, from HearthstoneJSON |
| `<build>/cards.json` | Battlegrounds card data (HearthstoneJSON enUS + ruRU of the client's build) |
| `<build>/fonts/numbers.{png,fnt}` | the stat digits as a BMFont atlas |
| `.<build>.staging/` | a build in progress; it replaces `<build>/` only after verify |
| `.cache/` | the object index, HearthstoneJSON downloads (`renders/<version>/<kind>/<locale>/` the render originals with `stamps.json` and `missing.json`, `renders/<version>/cdn.json` the CDN's answers, `renders/probe.json` the version probe), portrait locations; never published |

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
  "renders": { "pattern": "renders/{lang}/{cardId}.webp", "locales": { "ru": "ruRU", "en": "enUS" }, "version": "latest",
               "source": "hsjson:{kind}/latest/{locale}/512x/{cardId}", "kinds": ["bgs", "render"], "types": ["MINION", "…"],
               "encoding": { "format": "webp", "quality": 90, "method": 4, "alphaQuality": 100 }, "size": [512, 776],
               "sizes": { "ru": { "…": [512, 774] } }, "count": { "ru": 0, "en": 0 }, "missing": { "ru": [], "en": [] },
               "cdnPlaceholder": ["BG24_Quest_Bob"] },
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
- `renders` (P2c): the whole card as the game shows it in the hand, so the player does not take the site's CDN, which
  answers some cards with their bare art. A card's render is `renders/<lang>/<cardId>.webp` (`lang` is the player's
  interface language, `locales` the HearthstoneJSON locale behind it), for the cards of `cards.json` whose type is in
  `types` (minions normal and golden, tavern spells, heroes, hero powers, trinkets, quest rewards, anomalies,
  buddies). The picture is HearthstoneJSON's render (512x776 RGBA) from the first of its folders (`kinds`) that has
  the card: `bgs/<version>/<locale>/512x/<cardId>.png`, the card as Battlegrounds shows it (the tavern tier banner,
  no mana cost; also the newest cards), then `render/…`, the card as Constructed shows it (golden minions with their
  golden text and stats but a plain frame and a mana gem, old cards; `bgs` has none of these). Heroes are never taken
  (`render` has them as a blank card with no cost and no text; the CDN draws the Battlegrounds hero frame), nor is a
  card whose Constructed render is blank (no cost and no text in HearthstoneJSON's data): `bgs` or the CDN. `version`
  is the build `cardsSource` names when HearthstoneJSON serves renders of it (a few shop minions are asked, once a
  day), else `latest` (on 2026-12-06 it has no per-build renders). `missing` per language lists the cards without a
  render; the player asks the CDN for those, except the cards of `cdnPlaceholder`, which it does not draw as a card:
  the build reads the CDN's `thumb.webp` of each card without a render once a day (a GET, at most 2 MB), and a
  `X-Card-Image-Source: placeholder` header, a square picture (the bare art) or a white art window (a generated card
  without art) is not a card; its generated Battlegrounds hero frames (330x429) are. The player shows the stand-in
  for those at once. Lossy WebP at quality 90, alpha lossless: 62 KB a card
  against 268 KB lossless, the card text unchanged at 2x zoom (handover-P2c). Verify checks the pattern, the source
  form, a file or a `missing` entry for every such card and nothing else, `cdnPlaceholder` among the missing ones, and
  each file's size (`size`, or `sizes` per language, within 4 px of 512x776).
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

## scene (the 3D scene)

The Battlegrounds board as the client draws it: both default board skins, the actors as templates, the game camera,
zones and bones, animation clips and the PlayMaker FSMs of the keyword spells. Built by `hp_assets/scene`
(`hp_assets.build` writes it with the rest of the pack; `python -m hp_assets.scene.build` rebuilds only this section
the same way: a staging copy, `verify`, then the swap); what is exported is listed in
`pipeline/hp_assets/scene/scene.toml`. The numbers behind it are in `research-3d.md` of the task (R3D).

**`scene` is the main section for actors and boards; `models` is not.** The 3D player reads `scene` only. `models`
(P2) stays as it is, glTF fragments per 2D key with an X-mirrored space, for tools and the flat fallbacks; no new keys
go there. Why: an actor needs its whole hierarchy (clip curves and FSM actions address nodes by path), the same
coordinate space as the camera and the zones, and the materials its `PremiumMaterialSwitcher` puts in place; a
fragment per key has none of that. The scene exporter reuses `model.read_mesh`, `model.material_properties`,
`model.trs_matrix` and `model.safe_name`, so a mesh and a material read the same in both sections.

Reading: MonoBehaviour typetrees are stripped from the bundles, so the exporter generates them from the client's
`Hearthstone_Data\Managed` assemblies (TypeTreeGeneratorAPI, type metadata only, in memory); an assembly that does not
load is logged, and without `Assembly-CSharp.dll` or `PlayMaker.dll` the build stops (exit 1). A reference to another
bundle names its CAB; `.cache/cabs-<build>.json` maps each CAB to its bundle (headers of `Data\Win`, seconds to a
minute, written only after a last check that the game stayed closed). A reference that cannot be followed is listed
in `scene.json` `unresolved` and fails `verify`: delete `cabs-<build>.json` and build again.
A scene build reads about 40 bundles and takes 15-30 s under the `Hearthpulse.LocalCheck` mutex.

| Path | What |
|---|---|
| `<build>/scene/scene.json` | boards, actors, spells and the pools of meshes, materials and textures they share |
| `<build>/scene/layout.json` | camera, light, zones, bones, attack timings and the layout rules of the client's code |
| `<build>/scene/clips.json` | legacy AnimationClips with Hermite keys |
| `<build>/scene/fsm.json` | PlayMaker FSMs of actors and spells: states, transitions, decoded action parameters |
| `<build>/scene/mesh/<id>.bin` | one mesh: float32 vertex channels, then a uint32 index array per submesh |
| `<build>/scene/tex/<id>.webp` | the textures of scene materials, lossless, as in `textures/` |

Manifest entry (after `models`):

```json
"scene": { "file": "scene/scene.json", "sha256": "…",
           "layout": { "file": "scene/layout.json", "sha256": "…" },
           "clips": { "file": "scene/clips.json", "sha256": "…" },
           "fsm": { "file": "scene/fsm.json", "sha256": "…" },
           "counts": { "nodes": 0, "meshes": 0, "materials": 0, "textures": 0, "clips": 0, "fsms": 0 } }
```

### Space and the prototype viewer

Everything stays in **Unity space**: left-handed, Y up, metres of the client, UV origin at the bottom left, matrices
column-major (`THREE.Matrix4.fromArray`). The player mirrors Z once at the scene root (`root.scale.z = -1`) and builds
the camera from `layout.camera.pos`/`quat` mirrored the same way, as `research-3d/render/view.js` does. Images are
stored top-left, so textures load with `flipY = true`. The format is the one `view.js` reads, with these changes:

| `view.js` (R3D `out/scenes/<name>/scene.json`) | `scene` section |
|---|---|
| one file per scene, `nodes` in world space | `boards.tavern`/`boards.combat` keep world-space nodes; `actors`/`spells` are templates relative to the actor root |
| ids `g0`, `m0`, `t0` | stable ids `<object name>.<path id low 32 bits, hex>` (`model.safe_name`); suffix `.1`… on a clash |
| `mesh/<id>.bin` next to `scene.json` | the same layout, path in `mesh.file` (`scene/mesh/<id>.bin`) |
| `tex/<id>.png` | `tex.file` (`scene/tex/<id>.webp`, lossless WebP) |
| render nodes only, prefab-default visibility applied by the exporter | every renderer with `visible`/`enabled`; `transforms` keep the hierarchy |
| `camera` in the scene | `scene.camera` = `layout.camera` (same fields) |
| `labels` with text | no text: `behaviours` of class `UberText` give box, font size, outline; digits come from `fonts.numbers` |

`view.js` loads a board after two edits: texture URL `${pack}/${t.file}` instead of `${base}/tex/${t.id}.png`, and
`nodes` from `boards.<name>.nodes` with `visible` respected. `pipeline/tests/scene/smoke/view.js` is that viewer
extended to place actors and spells (below).

### scene.json

```json
{ "version": 1, "space": "unity", "camera": { … },
  "boards": { "tavern": Instance, "combat": Instance },
  "actors": { "minion", "minion.premium", "hero", "hero.frame", "bob", "bob.frame", "button", "hero.power": Instance },
  "spells": { "taunt", "taunt.premium", "divine.shield", "reborn", "poisonous", "venomous", "windfury",
              "windfury.burst", "stealth", "frozen", "deathrattle", "damage", "death", "death.splat", "summon",
              "summon.premium", "spawn", "attack", "attack.opponent": Instance + { "tag", "fsm": [keys of fsm.json] } },
  "spellTable": [ { "type": 0, "prefab": "Card_Play_Ally_Taunt" } ],
  "meshes": [ Mesh ], "materials": [ Material ], "textures": [ Texture ] }
```

- **Instance**: `prefab`, `source` (`<bundle>:<root>`), `why`, and
  - `transforms`: every GameObject in walk order: `path`, `parent` (index, -1 for a prefab root), local `p` (x, y, z),
    `r` (quaternion x, y, z, w), `s`, `active` (the GameObject's own flag in the prefab), `layer`. Clip curves and FSM
    node references resolve through `path`. Actors are templates: their root's own `p`/`r`/`s` are not applied (the
    player puts the root in a slot). Boards and spells keep it: a spell goes under the actor root with its prefab's
    root transform (`Actor.LoadSpell`, code), so its `m` is relative to the actor root. A board of two prefabs (the
    combat board and BaconBoard's parts) has two roots.
  - `nodes`: renderers: `path`, `t` (transform index), `mesh` (id), `mats` (material id per submesh, null when the
    slot is empty), `m` (16 numbers: the node relative to the instance root; for boards, world), `sort`, `skinned`,
    `enabled` (renderer flag in the prefab) and `visible` = active in the hierarchy, renderer enabled or switched on
    by the code (`include_inactive` in `scene.toml`: BaconBoard's table top and leaderboard frame in combat), and not
    under a node the code hides (`hidden`). Keyword-spell renderers ship disabled; their FSM shows them. `premium`:
    material ids a `PremiumMaterialSwitcher` on the node swaps in for a golden card (null = keep).
  - `behaviours`: `{path, class}` of every MonoBehaviour; `fields` for the classes the player needs (`Actor`,
    `UberText`, `PremiumMaterialSwitcher`, `Spell`, `SpellState`, every `Zone*`, `TransformOverride`, skins,
    `*SpellController`): numbers rounded, references to nodes as `{node: path}`, to clips as `{clip: id}`, to other
    objects as `{ref: "<bundle>:<name>"}`; lists cut at 64 items and nesting at depth 4 (`"…"`).
  - `animations` (legacy `Animation` components: `path`, `clips` and `default` as clip ids, `playAutomatically`,
    `wrap`), `animators` (Mecanim: controller name only, not exported), `particles` (paths of ParticleSystems, not
    exported), `lights`, `cameras`, `colliders` (`BoxCollider` centre and size).
  - actors with a frame: `attach` = `{actor, node, offset, from}`: the frame instance goes under the matching node of
    that actor with this local offset (`CustomHeroFrameBehaviour`, code).
- **Mesh**: `id`, `name`, `vcount`, channels `pos` (3), `nrm` (3), `uv0` (2), `uv1` (2), `col` (4) as
  `[byteOffset, components]` of float32 data, `sub` = `[[byteOffset, indexCount]]` of uint32 triangle lists (base
  vertex already added), `file`, `sha256`, `source` (a client bundle, or the engine's built-in `unity default
  resources` for its Quad). A missing channel is absent; `uv1` keeps its number when the mesh has no `uv0`.
- **Material**: `id`, `name`, `shader` (Unity name), `queue` (custom render queue, -1 = the shader's), `keywords`,
  `tex` = `{slot: {tex: id, scale, offset}}`, `emptyTex` (slots Unity leaves empty), `missingTex` (slots whose
  texture could not be read: `verify` fails), `floats`, `ints`, `colors` (`[r, g, b, a]`), `source`. A card portrait
  slot is not empty: it holds a placeholder (`GenFX_white32x32`, `GenFX_Gray_32x32`) that the player replaces with
  `art/<cardId>.webp` (see "Portrait" below).
- **Texture**: `id`, `name`, `w`, `h`, `fmt` (client format), `wrap` `[u, v]` (0 repeat, 1 clamp), `filter`,
  `aniso`, `mipBias`, `mips`, `file`, `sha256`, `source`; `error` instead of `file` when the format cannot be decoded
  (`verify` fails).

Actors in practice:

- **Portrait**: `behaviours` → `Actor.fields.m_portraitMesh.node` and `m_portraitMatIdx` name the node and material
  slot; its `_MainTex` is `art/<cardId>.webp` (minion: `RootObject/Card_InPlay_Ally/Mesh`, material 0).
- **Golden minion**: `actors["minion.premium"]` (`Card_Play_Ally_Premium`, the prefab the client picks for a premium
  card) with its switcher's materials applied: its own gold frame material and the silver gems. `actors.minion`
  lists the switcher's swap in `premium` for a player that keeps one template. Which of the two frames Battlegrounds
  shows is for the AC25 recording to settle.
- **Stats**: `UberText` fields of `AttackUberText`/`HealthUberText`/`CostUberText` (box 0.45 x 0.35, font size 65,
  character size 6.5, outline 2.5 black).
- **Spells**: `nodes[].m` is relative to the actor root, so the player multiplies the actor's slot matrix by it.
  The prefab's pose is the "nothing yet" one (shield scale 0.1, renderers off); the FSM's birth state takes the spell
  to its idle pose (`smoke/view.js` → `spellPose`).

### layout.json

- `camera`: `pos`, `quat` (world, from `BoardCameras/Main Camera`), vertical `fov`, `near`, `far`, `gateFit`,
  `fovDefault`, `fovZoomed`, `zoomCurve`. The client does not adapt the camera to the aspect: keep 16:9 with bars.
- `light`: the board's directional light: `quat`, `direction` (where the light travels), `color`, `intensity`
  (`BaconBoard.m_DirectionalLightIntensity`), `shadowStrength`, `ambient` and `shadowColor` (`BaconBoard`). Each
  board skin also has its own `m_AmbientColor` in its `behaviours`.
- `zones`: every child of `BoardStandardGame/ZoneMgr` by name, PC values of its `TransformOverride` applied: `local`,
  `world` (`p`, `r`, `s`), `m`, `class` (`ZonePlay`, `ZoneHero`, `ZoneGameModeButton`...), `fields` (`m_MaxSlots`,
  `m_ButtonSlot`, `m_Side`...), `collider` (`center`, `size`, `worldCenter`, `worldSize`) and, for `ZonePlay`,
  `slotWidth` = collider world width / `m_MaxSlots` (1.577143 in 37.2).
- `bones`: other places by name (`PlayerLeaderboardManager`, `EndTurnButton`, `ManaCounter_Friendly`, choice bones...).
- `attack`: `AttackSpellController_Battlegrounds_Minion`/`_Hero` fields (`m_AllyInfo`, `m_HeroInfo`: durations and
  iTween ease types, `m_ImpactStagingPoint`, `m_SourceImpactOffset`).
- `code`: rules the client keeps in code, read from client `build` (37.2.0.258741): slot placement, the 1 s
  `easeOutExpo` zone transition, the hand fan, leaderboard tiles, the hero frame offset, attack constants. They are
  restated from R3D. A pack of another client build gets `code.recheck` = that build, the build log warns and
  `verify` reports `layoutCodeRecheck True`: recheck the rules against the patched client and update `layout.py`.

### clips.json and fsm.json

- `clips`: `{id: Clip}` for every clip an exported `Animation` component lists, a behaviour (`SpellState`) or an FSM
  action references, or `scene.toml` names. Ids are per object, `<name>.<path id>`: FBX clips are all called
  `Take 001`. `named` maps the names `scene.toml` lists to their ids. Clip: `name`, `source` (`<bundle>:<clip>`),
  `length` (s: the last key or the last event, whichever is later; an events-only clip such as
  `AllyAttack_Freindly_BIRTH_AnimEvents` lasts until its last event), `rate`, `wrap`, `legacy`, `events` (`t`, `fn`,
  `data`, `f`, `i`), `curves`: `path` (relative to the GameObject with the `Animation`), `prop` (`position`,
  `rotation`, `euler`, `scale`, `float` with `attr` such as `material._Color.a`), `pre`/`post` wrap modes, `order`
  (euler order) and `keys` = `{t, v, in, out, wm, win, wout}` (value, slopes, `weightedMode`, weights; per
  component). Unity evaluates a segment as a cubic Hermite from `out` of the first key and `in` of the next, or a
  weighted Bézier when `wm` says so. An infinite slope (stepped) is the string `"Infinity"`/`"-Infinity"`.
  `pptrCurves` lists sprite/material swap curves (not exported). `unsupported` names curves the export cannot read
  (compressed rotations, Mecanim muscle data): `verify` fails on it. A clip with no curves and no events is empty in
  the client (37.2: `AllyInPlay_Frozen`, `Hero_FadeIn`, `Hero_FadeOut`); `verify` lists them (`emptyClips`). A curve
  can have no keys, as the client stores it (37.2: one in `ENDTURN_NO_MORE_PLAYS`, one in `FX_WindFuryCurlsBurst`): it
  gives no value, the player skips it; `verify` counts them (`curvesWithoutKeys`).
- `fsms`: `{"<owner>|<node path>": FSM}`, owner `actor:<key>` or `spell:<key>`. FSM: `name`, `start`, `events`, `global`
  (event → state), `states` (`name`, `transitions`, `actions`: `action` (PlayMaker type, short name), `enabled`,
  `params`), `variables` (defaults). Parameters are decoded by PlayMaker type, from the byte blob or the typed lists
  (`fsmBoolParams`, `fsmFloatParams`...): numbers, booleans as `true`/`false`, vectors, colours, events, enums
  (`easeType` indexes `easeTypes`, the iTween order), owner (`"owner"`), node references (`{node: path}`), clips
  (`{clip: id}`), variables (`{var, value}`). `{none: true}` is PlayMaker's "None": an optional parameter left unset
  (the variable flag without a name, e.g. `iTweenScaleTo.speed`); it is not a value. Other types keep `{type, raw}`; a
  parameter that does not decode is `{type, error}` and `verify` fails.

### verify

`hp_assets.verify` checks the section with the rest of the pack: every scene file is listed (the pack's "unlisted file"
rule covers `scene/`) and its sha256 matches; textures decode to their `w` x `h`; each mesh binary fits its layout and
its indices stay below `vcount`; every id a node, material, animation, FSM key or `attach` names exists; no reference
was left unresolved; sources are client objects only (`<bundle>:<name>` or the engine's built-in resources, never
`hsjson:`, `derived:`, `wiki:`, `mesh:`); a texture with `error`, a material with `missingTex`, an FSM parameter with
`error` or an `unsupported` clip fail. The summary adds `sceneNodes`, `sceneMeshes`, `sceneMaterials`, `sceneTextures`,
`clips`, `emptyClips`, `curvesWithoutKeys`, `fsms`, `nodesWithFewerMaterials` (renderers with fewer materials than
submeshes; Unity leaves those submeshes undrawn) and `layoutCodeRecheck`.

### Smoke render

`pipeline/tests/scene/smoke/` draws a board from a pack with three.js in headless Chromium: the board, Bob or the
opposing hero, our hero, buttons, the hero power and five minions (one golden, two with keyword spells) placed by
`layout.json`; what a pack lacks is left out. Its server listens on 127.0.0.1 only and serves files under its three
roots only (the pack holds client files). It fails (exit 1) on a page error, a failed request, a console error, a
WebGL error or a node whose hierarchy does not give its exported matrix. It needs Node, `three@0.171.0`,
`playwright-core` and Playwright's Chromium (`PLAYWRIGHT_CHROMIUM` or the newest `%LOCALAPPDATA%\ms-playwright`):

```
node pipeline/tests/scene/smoke/shot.mjs D:\HeartLens-main\hs-assets\<build> <node_modules> tavern <out.png>
uv run --project pipeline python pipeline/tests/scene/smoke/synthetic_pack.py <empty folder>   # a synthetic pack
```

`pytest` runs it on the synthetic pack when `HP_SMOKE_NODE_MODULES` names the `node_modules` folder
(`tests/scene/test_scene_smoke.py`), and skips it otherwise.

### Not exported

Particle systems, Mecanim (Animator) clips, Timeline, shaders (the player recreates them by name, R3D section 6),
UberText meshes, projected shadows, sound. They are listed (`particles`, `animators`) so the player can say what it
does not draw.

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
4. The card renders are one step of the build. `uv run --project pipeline python -m hp_assets.renders.build --out
   D:\HeartLens-main\hs-assets` rebuilds only them in the pack `current.json` names (`--build` for another), the same
   way: staging, verify, swap. It reads no client file but, like every step, runs only with the game and Battle.net
   closed (exit 2, also when one starts meanwhile) and holds the `Hearthpulse.LocalCheck` mutex; a missing pack is
   reported before the mutex is waited for. At most 8 requests go out at once, each retried three times, a body over
   4 MB or a picture not 512x776 (±4) is refused. Originals stay in `.cache/renders/<version>/<kind>/<locale>/`
   (`latest-<build>` for `latest`, so a patch fetches them again), each with a digest of the card's HearthstoneJSON
   data it was fetched for (`stamps.json`: name, text, cost, stats). Within a build a card is asked again only when
   that data changed (on patch day `latest` moves while the build stays) and keeps its original until a new one comes;
   a 404 is asked again after a week (a day while HearthstoneJSON has no cards of the client's build, patch day,
   `missing.json`). A request that fails for a card already known (an original or a 404) changes nothing: the last
   answer stands. A failed request for a new card takes the original a later folder already has on disk, else the
   pack keeps the file it had, else the card is missing and asked again next time; more than 2 % of the cards left
   without a render that way stop the step and keep the pack. The version probe (`renders/probe.json`) and the CDN's
   answers (`cdn.json`) are kept a day; offline the last ones stand, and `latest` cards.json older than a day is used
   with a warning, so a rebuild with a warm cache works without the network. The cache of another version is removed
   at the end of a good step. A rebuild asks HearthstoneJSON only for what the cache lacks, has forgotten or holds for
   other data, and rewrites nothing that did not change. A change of `renders.ENCODING` encodes every file again.
5. After a client patch read the build log for `layout.code comes from client …` (or `layoutCodeRecheck True` in
   `verify`): the layout rules from the client's code may have changed (`hp_assets/scene/layout.py`). A prefab or clip
   of `hp_assets/scene/scene.toml` that is gone stops the build with exit 1 and its name.
6. If a key's object moved or was renamed, the build stops with `ObjectNotFound` (bundle hashes alone may change: the
   family glob finds the object again): run `python -m hp_assets.census --out <folder> --report <folder>.md`, look at
   the contact sheets and update `pipeline/keys.toml`. A changed wiki image stops the build until its `wiki_sha256` is
   updated on purpose.

The pipeline opens client files read-only and only in the families it names (`census.FAMILIES`, `carddef_*`,
`cardtexture_*`, the bundles in `keys.toml`). The renders step reads none.

## Clean room

The pipeline adapts the owner's own code (Manacost-Labs/extract-hs, Zulut30/buildbgframe; see
`pipeline/THIRD-PARTY-NOTICES.md`). The Joust sprites that buildbgframe downloads are not used; no code of Coliseum,
Joust, Firestone or HDT was read.

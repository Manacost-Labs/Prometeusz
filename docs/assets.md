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

The Battlegrounds board as the client draws it: both default board skins, the actors as templates (minions, heroes,
Bob, buttons, hand cards, Bob's tavern spell, leaderboard tiles, the tier badge, gold coins, the hero choice and the end
screen), the game camera, zones and bones, animation clips, the PlayMaker FSMs of boards, actors and spells, and the
Animator (Mecanim) state machines with the pose each state ends in. Built by `hp_assets/scene`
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
A scene build reads about 60 bundles and takes 30-50 s under the `Hearthpulse.LocalCheck` mutex.

| Path | What |
|---|---|
| `<build>/scene/scene.json` | boards, actors, spells and the pools of meshes, materials and textures they share |
| `<build>/scene/layout.json` | camera, light, zones, bones, attack timings and the layout rules of the client's code |
| `<build>/scene/clips.json` | AnimationClips with Hermite keys: legacy ones and decoded Mecanim ones |
| `<build>/scene/fsm.json` | PlayMaker FSMs of boards, actors, spells and effects: states, transitions, decoded action parameters |
| `<build>/scene/particles.json` | particle effects: systems, their materials' blend state, FSM timelines ("Particles" below) |
| `<build>/scene/mesh/<id>.bin` | one mesh: float32 vertex channels, then a uint32 index array per submesh |
| `<build>/scene/tex/<id>.webp` | the textures of scene materials, lossless, as in `textures/`; particle textures lossy (q90) |

Manifest entry (after `models`):

```json
"scene": { "file": "scene/scene.json", "sha256": "…",
           "layout": { "file": "scene/layout.json", "sha256": "…" },
           "clips": { "file": "scene/clips.json", "sha256": "…" },
           "fsm": { "file": "scene/fsm.json", "sha256": "…" },
           "particles": { "file": "scene/particles.json", "sha256": "…" },
           "counts": { "nodes": 0, "meshes": 0, "materials": 0, "textures": 0, "clips": 0, "fsms": 0, "effects": 0,
                       "particleSystems": 0 } }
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
  "boards": { "tavern", "combat": Instance + { "fsm": [keys of fsm.json] } },
  "actors": { "minion", "minion.premium", "hero", "hero.frame", "bob", "bob.frame", "button", "hero.power",
              "hand.minion", "hand.minion.premium", "hand.spell", "hand.hero", "bob.spell", "leaderboard.tile",
              "leaderboard.icon", "tier.badge", "gold.coin", "hero.choice", "hero.choice.frame", "hero.choice.reroll",
              "hero.choice.reroll.token", "hero.choice.confirm", "hero.choice.banner",
              "place.screen": Instance + { "fsm", "retexture"?, "attach"? } },
  "spells": { "taunt", "taunt.premium", "divine.shield", "reborn", "poisonous", "venomous", "windfury",
              "windfury.burst", "stealth", "frozen", "deathrattle", "damage", "death", "death.splat", "summon",
              "summon.premium", "spawn", "attack", "attack.opponent", "hand.coin", "hand.tier", "bob.spell.frozen",
              "hero.armor", "hero.damage": Instance + { "tag", "fsm": [keys of fsm.json] } },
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
    objects as `{ref: "<bundle>:<name>"}`; a reference to a component of the prefab (a MeshRenderer, an Actor) is
    the node of its GameObject; lists cut at 64 items and nesting at depth 4 (`"…"`).
  - `animations` (legacy `Animation` components: `path`, `clips` and `default` as clip ids, `playAutomatically`,
    `wrap`), `animators` (Mecanim state machines, below), `particles` (`{path}` of each ParticleSystem, with
    `{effect, system}` when `particles.json` exports that system: an effect of the same prefab),
    `lights`, `cameras`, `colliders` (`BoxCollider` centre and size).
  - `retexture` (actors): `[{tex, replaces, from}]`, texture ids of the pool: the game's code puts `tex` where a
    material of the actor has `replaces` (`CardColorSwitcher`: the prefabs carry a Warlock card frame, a Battlegrounds
    minion is neutral, a tavern spell has `Card_Inhand_Ability_Bacon`). Swap the texture in every material of that
    actor whose slot holds `replaces`. Two pool textures of the `replaces` name stop the build.
  - actors with a frame or a nested widget: `attach` = `{actor, node, offset, from}`: the instance goes under the
    matching node of
    that actor with this local offset (`CustomHeroFrameBehaviour`, code).
- **Mesh**: `id`, `name`, `vcount`, channels `pos` (3), `nrm` (3), `uv0` (2), `uv1` (2), `col` (4) as
  `[byteOffset, components]` of float32 data, `sub` = `[[byteOffset, indexCount]]` of uint32 triangle lists (base
  vertex already added), `file`, `sha256`, `source` (a client bundle, or the engine's built-in `unity default
  resources` for its Quad). A missing channel is absent; `uv1` keeps its number when the mesh has no `uv0`.
- **Material**: `id`, `name`, `shader` (Unity name), `queue` (custom render queue, -1 = the shader's), `keywords`,
  `tex` = `{slot: {tex: id, scale, offset}}`, `emptyTex` (slots Unity leaves empty), `missingTex` (slots whose
  texture could not be read: `verify` fails), `floats`, `ints`, `colors` (`[r, g, b, a]`), `source`. A non-finite
  float or colour component is the string `"Infinity"`, `"-Infinity"` or `"NaN"` (JSON has none; 37.2:
  `GenFX_RedSplat1` `_CameraFadeParams`): read numbers of a material through a type check. A card portrait
  slot is not empty: it holds a placeholder (`GenFX_white32x32`, `GenFX_Gray_32x32`) that the player replaces with
  `art/<cardId>.webp` (see "Portrait" below).
- **Texture**: `id`, `name`, `w`, `h`, `fmt` (client format), `wrap` `[u, v]` (0 repeat, 1 clamp), `filter`,
  `aniso`, `mipBias`, `mips`, `file`, `sha256`, `source`; `error` instead of `file` when the format cannot be decoded
  (`verify` fails); `quality` (90) when the file is lossy WebP: the main texture of a particle material
  ("Particles").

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
- **Hand cards** (`hand.minion`, `hand.minion.premium`, `hand.spell`, `hand.hero`): portrait from `Actor.m_portraitMesh`
  / `m_portraitMatIdx` as on the board; `retexture` gives the neutral (Battlegrounds) frame. Name, text and race are
  `UberText` (`NameUberText`, `PowersUberText`, `RaceUberText`): no mesh text, the player writes them. In
  Battlegrounds the mana gem is replaced (hidden here): a minion card carries `spells.hand.tier` (tier flag,
  `Shield/Root/Stars/Lv1..7`, switch one level on), a tavern spell `spells.hand.coin` (coin cost, number in
  `CostUberText`). The highlight, the DK rune banner and the race plates (`RacePlate_mesh` for one tribe,
  `Multi_RacePlate_mesh` for two) are hidden until the code shows them. So is the rarity gem with its socket
  (`Actor.m_rarityFrameMesh`, `m_rarityGemMesh`): the code shows it by rarity, and Battlegrounds cards have none (video
  9:23). The hand fan is code (`layout.code.hand`).
- **Bob's tavern spell** (`bob.spell`, `Card_Play_Bacon_Spell`): the token in Bob's row; frozen: `spells.bob.spell.frozen`.
  The tier flag over Bob's items is `TierShield` (`Actor.m_tierShieldObject`, `m_tierStarsObject`): off in the
  prefabs of `bob.spell` and `minion`, switch it and `Stars/Lv<tier>` on for Bob's row.
- **Leaderboard** (`leaderboard.tile`, `PlayerLeaderboardTeamSolo`): one player's tile; `PlayerLeaderboardSoloTeam`
  fields name its parts: `m_HealthBar` (`XPBar`), `m_ArmorBar`, `m_IconFirst..Fourth` (`Bacon_Rank1..4`, Rank1 the
  crown), `m_IconSkull` (dead), `m_IconSwords` (next opponent), border colours `m_enemyBorderColor` /
  `m_selfBorderColor` / `m_deadColor`; all off in the prefab. The portrait is material 1 of
  `HistoryTile_Player/PlayerCard 1/RootObject/Mesh` (`PlayerLeaderboardCard.m_portraitMesh`). `SpawnFX/Glow_plane`
  has an Animator (`Bacon_TilePlayer_Spawn_glow`). The column (tile scale 1.75, spacing) is code
  (`layout.code.leaderboard`, `tilePrefab` / `tileActor`) from `bones.PlayerLeaderboardManager`. The hero card a tile
  pops out is `actors.hero.choice` (`PlayerLeaderboardMainCardActor`). `leaderboard.icon`: a quad on the `BaconLeaderboardIcons` atlas, a 4 x 4
  grid of 256-px cells (bottom row: gold, silver, bronze place circle, crown); the material's `_MainTex` scale is
  0.25 and its offset picks the cell (the prefab's is the top-left one); `SpriteSheetImage.spriteIndex` is the cell
  the code shows (the index to cell order is code: row-major from the top left is not confirmed).
- **Tier badge** (`tier.badge`, `BaconTechLevelRibbon`): shield with stars, `Root/Shield/root/Stars/Lv1..7` (Lv7 on in
  the prefab; the code switches the tier's level on), and the "Tavern Tier" banner (`Root/Banner`, off). The video shows
  it left of Bob (gaps.md B3); where the code hangs it is not in the data.
- **Gold** (`gold.coin`, `Resource_Coin`): one coin (`ManaCrystalMgr.m_ManaCrystalAssetTable[1]`); the row starts at
  `bones.ManaCrystalMgr`, inside `bones.MyManaRack` (the coins' box); the step between coins is code.
- **Hero choice** (video 0:01-0:09): each offered hero is `hero.choice` (`Bacon_Leaderboard_Hero`,
  `PlayerLeaderboardMainCardActor`; MulliganManager names no prefab for it, the code picks this one: it carries the
  choice's name ribbon and the Reroll widget) with `hero.choice.frame` attached like the hero's frame. The code
  switches on `RootObject/Mesh/mulligan hero banner` (`m_mulliganBanner`, the purple name ribbon; the name is
  `PlayerNameUberText`), puts the armor `spells.hero.armor` (`Hero_Armor`: shield with `ArmorText`, meshes on by its
  FSM) at `m_armorSpellBone`, and hides the attack and health gems. Under the card, `RootObject/Button_Framed_Bacon_Reroll`
  holds the Reroll button `hero.choice.reroll` (z −1.76 in the card) with its token `hero.choice.reroll.token`; both
  attach as their `WidgetInstance`s place them. `hero.choice.confirm` is MulliganManager's Confirm button
  (`ConfirmButton`, parked at x 1000 in the prefab), `hero.choice.banner` the banner (`Mulligan_Banner_Choose`:
  `BannerBacon` switched on, the Constructed `BannerMulligan` hidden; headline and caption are UberText; the season
  medallion the code picks). Where the four heroes and Confirm stand is code (the video: a straight row, centres 460 /
  796 / 1140 / 1484 x 460 of 1920 x 1080, Confirm under the middle). The card's Animator is the start-of-game lineup,
  not the choice: `Hero_Spawn_Lineup_01..07` end with the card root at the seven places of the opponents' row (world
  position and Euler Y), `Hero_FlyIn_Lineup_01..07` fly each into the leaderboard column (x ≈ −14.1, scale 0).
- **End screen** (`place.screen`, `BaconTwoScoop`): `TwoScoop/Root/Placement_1st` (1st), `Placement_Win` (2nd-4th),
  `Placement_Lost` (5th-8th), each with `Singles` and `Duos`; the code switches one on. Each has an Animator: the intro
  state (`Bacon_Single_Victory1_Intro`...) ends in the pose of the frame, swords, wings and crown; the idle state
  loops. The hero goes to `TwoScoop/Root/HeroBone` (`BaconTwoScoop.m_heroBone`); `VictoryBanner` ("1st Place") and the
  rating texts are UberText switched on by the code.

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
- `bones`: other places by name (`PlayerLeaderboardManager`, `EndTurnButton`, `ManaCounter_Friendly`, choice bones,
  `MyManaRack`: the box our gold coins stand in...).
- `attack`: `AttackSpellController_Battlegrounds_Minion`/`_Hero` fields (`m_AllyInfo`, `m_HeroInfo`: durations and
  iTween ease types, `m_ImpactStagingPoint`, `m_SourceImpactOffset`).
- `code`: rules the client keeps in code, read from client `build` (37.2.0.258741): slot placement, the 1 s
  `easeOutExpo` zone transition, the hand fan, leaderboard tiles, the hero frame offset, attack constants. They are
  restated from R3D. A pack of another client build gets `code.recheck` = that build, the build log warns and
  `verify` reports `layoutCodeRecheck True`: recheck the rules against the patched client and update `layout.py`.

### Animators (Mecanim)

Each entry of an instance's `animators` is one Animator component, its controller decoded (the player does not run an
Animator; it reads states, poses and clips):

```json
{ "path": "Default_C_Board/Corners/BL_Corner", "controller": "BL_Corner", "enabled": true,
  "parameters": [ { "name": "COMBAT", "type": "trigger", "default": false } ],
  "layers": [ { "name": "Base Layer", "weight": 0.0, "blending": "override", "default": "Bacon_BL_Shop_Entry",
    "anyState": [ Transition ],
    "states": [ { "name": "Bacon_BL_FlipToCombat", "clip": "<clip id>", "speed": 1.0, "loop": false,
                  "writeDefaults": true, "transitions": [ Transition ],
                  "pose": { "Default_C_Board/Corners/BL_Corner": { "p": [-3, -0.07, -1.97], "euler": [-180, 0, 0],
                                                                  "r": [-1, 0, 0, 0] },
                            "Default_C_Board/Corners/BL_Corner/BL_CombatPhase": { "active": true },
                            "Default_C_Board/Corners/BL_Corner/BL_ShopPhase": { "active": false } } } ] } ] }
```

- `parameters`: `type` float, int, bool or trigger (Unity `AnimatorControllerParameterType`), `default`.
- A state: `clip` (id in clips.json; `clips` when a blend tree mixes several, `clip` is then null), `speed`
  (`speedParam` when a parameter scales it), `loop`, `writeDefaults`. A state without a clip with `writeDefaults`
  writes the prefab's values: the prefab pose.
- Transition: `to` (state name; null with `selector` for a state machine entry or exit), `conditions` (`param`, `mode`
  if / ifNot / greater / less / equals / notEqual, `threshold`), `duration` (seconds when `fixedDuration`, else a share
  of the source state), `offset`, `exitTime` (null when the transition does not wait for it), `interruption`.
  `layers[].weight` is the serialized default weight; Unity runs the first layer at weight 1 whatever it says.
- `pose`: what the state's clip sets where it ends (at the clip's end; at its start when `speed` < 0), by node path of
  the instance: `p`, `r` (quaternion x, y, z, w), `s`, `euler` (degrees; `r` is computed from it in Unity's order: Z,
  then X, then Y), `active` (GameObject), `enabled` (a renderer's `m_Enabled`), `material`
  (`{"_Intensity": 1.0, "_TintColor.a": 0.5}`) and `components` (`{"<classId>": {"m_Enabled": 0}}` for other
  components). Apply it over the instance's own `p`/`r`/`s` and active flags; what a clip does not animate keeps the
  prefab's value. No pose when the state or its clip loops (no end), and a curve whose path is not under the
  playing Animator does not apply, as in Unity: a clip shared by Animators of different depths poses each one's
  subtree only, and a state whose curves all lie elsewhere has no pose (37.2: 8 states of Toreth's shield). A
  `speedParam` can turn a state backwards at run time; the pose follows the stored `speed` only.

How the scene uses them:

- **Combat board corners** (`boards.combat`, `Corners/{BL,BR,TL,TR}_Corner`): the prefab pose leaves the
  `*_CombatPhase` branches upside down under the table. In combat the board stands in the pose of each corner's
  `Bacon_*_FlipToCombat` state (the corner turned 180° about X, the combat branch on, the shop branch off); the
  transition into combat plays that clip (1 s: up to y 2.57, turn, down). `Bacon_*_FlipToShop` flips back. The
  parameters `COMBAT` / `SHOP` are triggers the corner's FSM fires (`board:combat|…/*_Corner`: states `COMBAT` and
  `SHOP` reset one trigger and set the other).
  To stand the combat board: for each `animators[]` entry under `Corners/`, take the state whose name ends in
  `_FlipToCombat` and set, for every path of its `pose`, the transform's `p` and `r` and the GameObject's `active`
  (`*_CombatPhase` on, `*_ShopPhase` off); keep the node's own `s`. This replaces P4c's temporary turn (it matches
  P4c's 180° to 0.03°). Do not straighten `TL_CombatPhase/Root`: its y scale 0.1 is the prefab's and stays on PC
  (its FSM `board:combat|…/TL_CombatPhase/Root` goes to the empty state `Null` on `PC`; only `Mobile` sets y 0.1,
  and no TransformOverride changes it).
- **Leaderboard frame glow** (`boards.tavern`, `Bacon_Leaderboard_Frame_glow`): the Animator and the renderer are
  off in the prefab; the code switches them on. Each play of the state `Leaderboard_Frame_glow` is one flash:
  1.917 s, the renderer on at 0.033 s, `_Intensity` 0 → 1 → 0 and `_FxIntensity` 0 → 4.69 → 0 (`loop` is set on the
  clip). When the code flashes it is not in the data (open for the video), not a constant glow.
- The others (hero choice lineup, end screen, leaderboard tile spawn glow, reborn, Toreth's shield, the coin gem of a
  tavern spell) are the same form.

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
  (compressed rotations; a Mecanim clip only an FSM or a component other than an Animator refers to): `verify` fails
  on it.
- Mecanim clips (`legacy` false, `mecanim` true, `loop`): the muscle clip's streamed (cubic, keys where a curve changes),
  dense (sampled, linear) and constant blocks are decoded into the same `keys`: a cubic segment is exact as Hermite
  keys, a flat segment followed by a jump is stepped (`"Infinity"`). `length` = stop - start time. Curve `path` is
  relative to the Animator's GameObject (`""` for itself), found by the CRC-32 Unity stores; `prop` `position`,
  `rotation`, `scale`, `euler` (degrees, order Z X Y) or `float` with `classId` (1 GameObject, 23 MeshRenderer...)
  and `attr`: `m_IsActive`, `m_Enabled`, `material.<property>` (float), `material.<property>.<r|g|b|a>` (colour),
  `material.<property>.<x|y|z|w>` (vector, `_MainTex_ST`). A clip shared by several Animators is named against all of
  their hierarchies. `particleCurves` lists curves on particle systems (not exported); `unbound` (a hash no node or
  property has) and `error` (blocks that do not match the bindings) fail `verify`. In 37.2 every block is streamed or
  constant, and every curve outside particles binds. A clip with no curves and no events is empty in
  the client (37.2: `AllyInPlay_Frozen`, `Hero_FadeIn`, `Hero_FadeOut`); `verify` lists them (`emptyClips`). A curve
  can have no keys, as the client stores it (37.2: one in `ENDTURN_NO_MORE_PLAYS`, one in `FX_WindFuryCurlsBurst`): it
  gives no value, the player skips it; `verify` counts them (`curvesWithoutKeys`).
- `fsms`: `{"<owner>|<node path>": FSM}`, owner `board:<name>`, `actor:<key>` or `spell:<key>`. FSM: `name`, `start`, `events`, `global`
  (event → state), `states` (`name`, `transitions`, `actions`: `action` (PlayMaker type, short name), `enabled`,
  `params`), `variables` (defaults). Parameters are decoded by PlayMaker type, from the byte blob or the typed lists
  (`fsmBoolParams`, `fsmFloatParams`...): numbers, booleans as `true`/`false`, vectors, colours, events, enums
  (`easeType` indexes `easeTypes`, the iTween order), owner (`"owner"`), references to the owner's own nodes
  (`{node: path}`; for a board of several prefabs each part's FSMs resolve in that part), other objects
  (`"<bundle>:<name>"`: FX prefabs, sounds), clips
  (`{clip: id}`), variables (`{var, value}`). `{none: true}` is PlayMaker's "None": an optional parameter left unset
  (the variable flag without a name, e.g. `iTweenScaleTo.speed`); it is not a value. Other types keep `{type, raw}`; a
  parameter that does not decode is `{type, error}` and `verify` fails.

### verify

`hp_assets.verify` checks the section with the rest of the pack: every scene file is listed (the pack's "unlisted file"
rule covers `scene/`) and its sha256 matches; textures decode to their `w` x `h`; each mesh binary fits its layout and
its indices stay below `vcount`; every id a node, material, animation, FSM key or `attach` names exists; no reference
was left unresolved; sources are client objects only (`<bundle>:<name>` or the engine's built-in resources, never
`hsjson:`, `derived:`, `wiki:`, `mesh:`); a texture with `error`, a material with `missingTex`, an FSM parameter with
`error` or an `unsupported` clip fail. Animators: a controller that did not decode, a state's clip missing from
clips.json, a transition to an unknown state, a default state that is not one, a pose naming a node outside the
instance, a Mecanim clip with `error` or `unbound` fail; a `retexture` must name a pool texture with a file and a
texture the actor's materials use; an FSM parameter that names a node of its own owner by a `"<bundle>:<name>"` label
(a reference that did not resolve to `{node}`) fails. The summary adds `sceneNodes`, `sceneMeshes`, `sceneMaterials`, `sceneTextures`,
`clips`, `emptyClips`, `curvesWithoutKeys`, `fsms`, `animators`, `animatorStates`, `statePoses`, `mecanimClips`,
`nodesWithFewerMaterials` (renderers with fewer materials than submeshes; Unity leaves those submeshes undrawn) and
`layoutCodeRecheck`. Particle checks and their summary keys: "Particles", verify.

### Smoke render

`pipeline/tests/scene/smoke/` draws a board from a pack with three.js in headless Chromium: the board, Bob or the
opposing hero, our hero, buttons, the hero power and five minions (one golden, two with keyword spells) placed by
`layout.json`; the tavern adds the hand, Bob's tavern spell, the tier flags over Bob's row, the tier badge, gold coins
and the leaderboard, the combat board stands its corners in the FlipToCombat poses, `herochoice` and `place` draw the
hero choice and the end screen. Where only the game's code places a thing (hand fan, leaderboard step, coin step,
badge, which lineup states) the viewer guesses; what a pack lacks is left out. Its server listens on 127.0.0.1 only and serves files under its three
roots only (the pack holds client files). It fails (exit 1) on a page error, a failed request, a console error, a
WebGL error or a node whose hierarchy does not give its exported matrix. It needs Node, `three@0.171.0`,
`playwright-core` and Playwright's Chromium (`PLAYWRIGHT_CHROMIUM` or the newest `%LOCALAPPDATA%\ms-playwright`):

```
node pipeline/tests/scene/smoke/shot.mjs D:\HeartLens-main\hs-assets\<build> <node_modules> tavern|combat|herochoice|place <out.png>
uv run --project pipeline python pipeline/tests/scene/smoke/synthetic_pack.py <empty folder>   # a synthetic pack
```

`pytest` runs it on the synthetic pack when `HP_SMOKE_NODE_MODULES` names the `node_modules` folder
(`tests/scene/test_scene_smoke.py`), and skips it otherwise.

### Particles (particles.json)

The particle effects of `[effects]` in `scene.toml` (33 in 37.2): attack impacts on minions and heroes by damage,
death, deathrattle, the divine shield breaking, the end-of-round stars to the hero, the attack lunge, summons, trigger,
buff, freeze, frozen, coins, triples, reborn, poison, windfury, taunt, a hero knocked out. Built by
`hp_assets/scene/particles.py` with the rest of the scene; the numbers and choices are R5 (`research-particles.md` of
the task) and the prototype runtime that reads this form is `particles/proto/ps.js` there. Only asset data is read:
the typetrees of `ParticleSystem`, `ParticleSystemRenderer` and `TrailRenderer`, material properties, and the
serialized ShaderLab state of each particle shader (`Shader.m_ParsedForm`: Blend, ZWrite, ZTest, Cull, property
names; no shader program). Space is the scene's: Unity, left-handed, Y up; every position is relative to the effect
root, which the player places (an impact at the target, a death on the minion) like an actor root. The file is compact
JSON (37.2: 0.67 MB, 49 KB gzip).

```text
particles.json = { version: 1, sceneVersion, space: "unity", effects: { "<key>": Effect } }
Effect = { prefab, source, why, root (path of the prefab root), fsm: [keys of fsm.json], drivenBy (node of the FSM),
           play (the state t = 0 is), ops: [Op], states: [[state, t]], fsmEnd, waits, setup?: [setup op],
           stopEvent?, stopOps?: [Op], stopStates?, tail?, hold?, finish?,
           variants?: { name: { ops, states, end, waits, length, span, tail?, systems: [Run] } },
           runLength, length, span, transforms, systems: [System], materials: [ParticleMaterial], trailRenderers?,
           nodes?, animations?, behaviours?, lights? }
Run    = { playAt, end, stopAt?, hideAt?, playOn?, stopOn?, stopFrom?, visible, xf?, planes? } (a system in a variant,
           by index: what differs from the default run; xf and planes only when its pose differs)
Op     = { t, op: play | stop | show | active | move | moveBy | scale | position | rotate | anim, node | var, state,
           children? (play, stop, show, active), visible? (show), value? (active), to? ([x, y, z] with null = keep,
           {node} or {var, value}), space? (0 world, 1 local), time?, ease? (index into fsm.json easeTypes), name? (anim) }
System = { path, t (transform index), xf: {p, q, s} (relative to the effect root), space (0 local | 1 world | 2 custom),
           customSpace?, scaling (0 hierarchy | 1 local | 2 shape), seed (null = random per play),
           playAt, stopAt, hideAt?, playOn?, stopOn?, stopFrom?, subOnly?, inheritColor?, end, ignored?, scripts?,
           main: { duration, loop, prewarm, playOnAwake, simSpeed, stopAction, emitterVelocity, delay, lifetime, speed,
                   size: [x, y, z], size3, rot: [x, y, z] (radians), rot3, flip, color, gravity, max },
           emission: { rate, rateOverDistance?, bursts: [{ t, count, cycles, interval, p }] } | null,
           shape: { type, radius, radiusMode, radiusSpread, thick, arc, arcMode, arcSpread, arcSpeed, angle, length,
                    donut, boxThickness, pos, rot (Euler degrees, Z X Y), scale, randDir, sphDir, randPos, align,
                    mesh?, meshNode?, placement?, normalOffset?, meshColors?, meshMaterial? } | null,
           modules: [names of the modules on],
           colol?, sizeol? {x, y, z, sep}, rotol? {x, y, z, sep}, vol? {x, y, z, world, radial, orbital, offset, speedMod},
           force? {x, y, z, world, perFrame}, limit? {mag, dampen, drag, sep, world, dragBySize, dragByVelocity, x?, y?, z?},
           uv? {tx, ty, anim, row, rowMode, frame, start, cycles, mode, timeMode, fps, flipU, flipV},
           noise? {strength, strengthY, strengthZ, sep, freq, scroll, damping, octaves, octaveMul, octaveScale, quality,
                   position, rotation, size},
           collision? {type, mode, planes: [{ path, t, p, n, y, move?, dy?, delay?, dt? }], dampen, bounce, lifetimeLoss,
                       minKill, maxKill, radiusScale, quality},
           subs? [{ sys (index in systems), type (0 birth, 1 collision, 2 death, 3 trigger, 4 manual), props, p }],
           trails? {mode, ratio, lifetime, minVertexDistance, textureMode, ribbons, world, dieWithParticles,
                    sizeAffectsWidth, sizeAffectsLifetime, inheritColor, colorOverLifetime, width, colorOverTrail},
           inherit? {mode, curve}, rotBySpeed?, sizeBySpeed?, colBySpeed?, lifeBySpeed?,
           render: { mode (0 billboard, 1 stretched, 2 horizontal, 3 vertical, 4 mesh, 5 none), mat, trailMat (indices
                     into materials, -1 none), enabled, visible, lengthScale, velocityScale, cameraVelocityScale,
                     sortMode, fudge, order, layer, align, minSize, maxSize, normal, pivot, flip, allowRoll,
                     mesh?, meshes?, meshWeights? } }
ParticleMaterial = { id (scene.json material), name, shader, keywords, queue, colorProp, tint, mul, mulFrom
           (intensity | tintColor | none), tex (scene.json texture id or null), texST [sx, sy, ox, oy], src, dst, srcA,
           dstA (Unity blend factor names), op, zWrite, zTest, cull, vertexColor, shaderDefaults? }
           (state: null when the shader has no parsed form)
MinMaxCurve    = { m: 0 const | 1 curve | 2 two curves | 3 two consts, s: scalar, n: minScalar, c?: max keys, d?: min keys }
                 keys [[t, v, in, out]] (+ wm, win, wout for a weighted key), t normalized 0..1, clamped outside;
                 an infinite slope (stepped) is "Infinity" / "-Infinity"
MinMaxGradient = { m: 0 color | 1 gradient | 2 two colors | 3 two gradients | 4 random color, a, b: [r, g, b, a],
                   ga?, gb?: { c: [[t, r, g, b]], a: [[t, a]], f: 1 fixed | 0 blend } }
```

- **Time.** `t = 0` is the moment the game starts the effect: the FSM entry `play` (a state, or a global event such as
  `Birth`, `Death`, `Action`: what the game sends the spell), else the FSM's `Birth`, else its start state. An effect
  without an FSM (the impacts: their `Spell` and `SpellState` play every system through `PlayNewParticles` at frame
  0) plays every system at 0. `ops` are the FSM's actions on nodes of the prefab with their times: a state lasts its
  `Wait` (a `RandomWaitAction` its `m_MaxTime`), else its longest tween or ease, else the clip an
  `AnimationPlaythroughAction` plays, taken from the `Animation` of the node it plays on (for the actor,
  `{var: "Actor"}`, the clip `scene.toml` names); a sound's length is not known and counts 0. The chain follows
  FINISHED, or the event `branch` in `scene.toml` names for a state that tests the card; it stops at a state that waits
  for the game (`waits`) or has nowhere to go. `setup` lists the ops of states that ran before t = 0 (no time: they
  ran to their end); their end values are in `transforms`, the pose at t = 0 (the divine shield: root scale 0 in the
  prefab, 1 after its birth states; container 0.92).
- **Pose.** A system's `xf` and its collision planes are its pose at its `playAt`: `transforms` plus the run's
  `scale` and local `move`/`position` ops that ended by then, at their end values (the shield's `Death` tweens the
  container back to 1 over 0.6 s, so the shards play at 1, as R5 drew them). A tween still running when a system starts
  is not in the pose (none in 37.2).
- **Per system**, from the ops: `playAt` (first `play` that reaches it while its node is active, or when it first
  becomes active if `playOnAwake`), `stopAt` (first `stop` after that: emission stops, particles live out), `hideAt`
  (a `show` false after it: what it draws disappears), `playOn` / `stopOn` = `{event, t}` from the stop timeline
  (`stop` in `scene.toml`: `stopEvent`, `stopOps`): the scene runs them when the effect's tag goes (a frozen minion
  thaws, a buff ends). `null` playAt: the system does not play in this run (another branch, another variant, or a sub
  emitter: `subOnly`, born where its parent's particles are born or die, `inheritColor` when it takes their colour).
  `end` is when its last particle can die (a stopped one: the stop plus a lifetime at its speed); `runLength` is the
  latest `end` of the default run, `length` the latest of every run (variants too), `tail` the same after the stop
  event. `span` is how long the effect's other parts live, meshes, clips and trail renderers: the latest of `length`
  and the FSM's end plus the longest trail `time`; keep the effect until `span`, its particles end by `length`. A
  looping system has a stop (`stopAt`, `hideAt`, `stopOn`), or the effect is `finish` (`stopAt` = the run's end,
  `stopFrom: "end"`, when the run ends at a state with nowhere to go: the spell is done; end of round, capped) or
  `hold`: the scene stops it (the triple's arrow, the crater smoke of a knocked-out hero).
- **Simulation speed.** `main.simSpeed` scales the system's clock (the impacts run at 1.5, R5's prototype ran them at
  1): every duration, delay and lifetime divides by it. `scripts.ParticlePlaybackSpeed` repeats the same value in
  37.2.
- **Variants.** `end.round.hero` runs one of several branches: one star per `Tier 01..07` (the FSM's events; which tag
  it tests is code), friendly or opponent hero, capped damage bounce; `triple.merge` in hand. Each variant holds its
  run's ops and every system's timing in it (`systems`, by index), with its own `length`, `span` and `tail`.
- **Moving nodes.** `move` ops carry nodes over time: a collision plane (`collision.planes[].move`, and `dy`, `delay`,
  `dt` as `ps.js` reads them: the death's plane drops to local (0, -1, 0) over 1.5 s after 1.5 s), the end-of-round
  stars to `{var: "HeroPosition"}` (the game's code sets it; `value` is the FSM default). `anim` ops play clips by name
  (`animations` of the effect, or `{var: "Actor"}`: the minion's own clip).
- **Drawing.** A playing system is drawn when `render.visible`: a renderer, not mode 5, a material, and no `show`
  false before it plays. `render.enabled` is the prefab's flag: the deathrattle smoke, the summon motes and the death
  debris ship disabled and show in the video, so a played system's renderer is drawn regardless (R5; the code that
  switches them on is not read). Colour = texture x `tint` x `mul` x vertex colour (when `vertexColor`), blended with
  `src`/`dst` in gamma space (R5 matched the video that way). `colorProp` is the property the shader declares
  (`_BaseColor` for URP particles, legacy `_TintColor`, else `_Color`: `Hero/Particle/Particle Additive` takes
  `_Color`, the shield shards are yellow by it); `mul` (`mulFrom`) is the material's `_Intensity` where the shader has
  one, x2 for a legacy `_TintColor` on a blended shader, else 1 (an opaque `Hero/Diffuse/Diffuse` rubble is x1; by
  R5's match to the video; the shader programs were not read). Blend factors that the shader reads from material
  properties (`Particles_Transparent` `_RgbSrcBlend`/`_RgbDstBlend`, `FX/CommonFX` and URP `_SrcBlend`/`_DstBlend`)
  are resolved to the material's values, or to the property's default in the shader when the material lacks it
  (`shaderDefaults` names those; none in 37.2). The main texture is `_MainTex`, URP `_BaseMap`; it is lossy WebP q90
  (`quality` on the texture), ramps and second textures (`_LookupTex`, `_AddTex`) stay lossless.
  Textures and meshes are pool entries of `scene.json` (`scene/tex`, `scene/mesh`): mesh particles (`render.mesh`,
  death debris on the card shader `Custom/Card/SelfIlluminDiffuse`, lit in the game) and mesh emitters
  (`shape.mesh`, `meshNode` for a renderer the shape follows).
- **Trails.** `trails` is the TrailModule of a system (`render.trailMat`); `trailRenderers` are TrailRenderer
  components (the end-of-round star meshes), with `width` keys x `widthMultiplier`, `color` gradient, `time`.
- **Effects and spells.** A spell of `scene.json` whose prefab is also an effect lists its systems in `particles` as
  `{path, effect, system}`.
- **verify** (with the scene): the file and its sha256; every effect's nodes, clips and FSM keys exist; each system
  that plays and is drawn, in the default run and in every variant, has a material with a texture and a known blend
  state; particle and emitter meshes are in the pool; sub-emitters and collision planes resolve; a looping system that
  plays in a run has a stop there, or its effect `finish`es or `hold`s; `length`, `runLength`, `span`, `tail` and
  `end` of every run are finite. Summary: `effects`, `particleSystems`, `particleTextures`, `particleTextureBytes`,
  `particleMeshes` (meshes of particles and emitters), `particlesBytes`.

Not exported or not confirmed: Toreth's shield, finishers, the gods' and other cards' effects, the tavern upgrade (its
prefab is not found); noise is the data of Unity's own noise, which is not reproduced exactly (R5); the URP lit
`Particles/Simple Lit` rays of the impacts (`FX_wavedirectoinal1_new`, `_BaseMap` `GenFX_RaysDirectional_1`) are in
the data, R5 did not draw them (it found no texture then) and the video shows no dark rays: check against the video
before drawing them lit; `ExternalForces`, `Trigger`, `Lights`, `CustomData` modules (none on in 37.2) are listed in
`ignored`.

### Not exported

Timeline, shaders (the player recreates them by name, R3D section 6), UberText meshes, projected shadows, sound, and
particle systems outside `[effects]` (Mecanim curves on particles are listed in `particleCurves`).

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

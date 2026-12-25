# Asset pack

The player draws the game with the installed client's own meshes, materials, textures and portraits. The pipeline in
`pipeline/` (`hp_assets`) builds them into a pack on the owner's PC. Nothing from the client goes into git:
`python -I pipeline/check_no_assets.py` fails on any image, texture, model or scene (`.glb`, `.gltf`, `.bin`), bitmap
font (`.fnt`), font, sound, Unity file or pack archive (`.zip`, `.tar.gz`) in the index. The one exception is the
player's own OFL fonts in `packages/player/public/fonts/`: next to `OFL.txt` and listed with their sha256 in
`FONTS.sha256` there (`<sha256>  <file name>` per line). Belwe never passes.

## Where it lives

`HP_ASSETS_DIR` (default `D:\Hearthpulse\hs-assets`):

| Path | What |
|---|---|
| `current.json` | `{"build": "<build>"}`: the pack the player loads; written only after the pack passed verify |
| `<build>/manifest.json` | the contract below |
| `<build>/models/*.glb` | client meshes, one glTF binary per mesh and material set |
| `<build>/materials/*.json` | Unity materials: shader name, textures per slot, floats, ints, colours, keywords |
| `<build>/textures/*.webp` | the textures those materials use, lossless, alpha and hidden colour kept (`exact`) |
| `<build>/ui/<key>.webp` | flat images: the 2D layers and the 3D fallbacks |
| `<build>/art/<cardId>.webp` | card portraits, one file per distinct picture, lossy WebP q85 (`art.encoding`), at the source's size (512x512) |
| `<build>/signature/<cardId>.webp` | the pictures of the signature cards, one file per distinct picture, lossy WebP q85, 512x512 ("Signature cards") |
| `<build>/art-sources.json` | art file -> where its picture came from |
| `<build>/renders/<lang>/<cardId>.webp` | whole cards (frame, text, stats) for the hand, the choice, Bob's spells and the hover preview, `ru` and `en`, from HearthstoneJSON |
| `<build>/text/<lang>/<key>.webp` | whole strings drawn with the client's font for the scene's text (hero names, hero choice and end screen texts, armor and health numbers), `ru` and `en` |
| `<build>/cards.json` | Battlegrounds card data (HearthstoneJSON enUS + ruRU of the client's build) |
| `<build>/standard/cards.json`, `standard/text.<lang>.json` | the standard game's cards (Standard, Wild, Arena) and their text (P2l, "The standard game" below); their art is in `art/` |
| `<build>/**/*.json.br`, `*.json.gz`, `<build>/scene/mesh/*.bin.br`, `*.bin.gz`, `<build>/scene/meshes.*.bin.br`, `.gz` | every JSON and scene mesh (and the meshes file) of the pack again as Brotli (quality 11) and gzip (level 9), for a host's `brotli_static`/`gzip_static` (`precompressed`); the player's dev server serves them as such too |
| `<build>/fonts/numbers.{png,fnt}`, `numbers.<lang>.{png,fnt}` | the stat digits as a BMFont atlas; a language whose client draws them in another font has its own (ruRU: Benguiat) |
| `<build>/standard/words/<lang>/<cardId>.webp` | each standard hand card's name and text drawn whole in the client's fonts, as grey masks (P2w, "Card words" below) |
| `.<build>.staging/` | a build in progress; it replaces `<build>/` only after verify |
| `.cache/` | the object index, HearthstoneJSON downloads (`renders/<version>/<kind>/<locale>/` the render originals with `stamps.json` and `missing.json`, `renders/<version>/cdn.json` the CDN's answers, `renders/probe.json` the version probe), portrait locations by GUID (`portraits-<build>.json`), `carddefs-<build>.json` (the CardDef fields the art and the tile portraits read, with their GUIDs, once per client build); never published |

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
  "art": { "pattern": "art/{cardId}.webp", "encoding": { "format": "webp", "quality": 85, "method": 6, "alphaQuality": 100,
                                                    "exact": true },
           "alias": { "BG19_010_G": "BG19_010" }, "size": 512, "sizes": { "…": [256, 256] },
           "count": 0, "cards": 0, "missing": [], "excludedTypes": ["ENCHANTMENT"], "excluded": 0,
           "sources": "art-sources.json", "fallback": [] },
  "renders": { "pattern": "renders/{lang}/{cardId}.webp", "locales": { "ru": "ruRU", "en": "enUS" }, "version": "latest",
               "source": "hsjson:{kind}/latest/{locale}/512x/{cardId}", "kinds": ["bgs", "render"], "types": ["MINION", "…"],
               "encoding": { "format": "webp", "quality": 85, "method": 4, "alphaQuality": 100 }, "size": [512, 776],
               "sizes": { "ru": { "…": [512, 774] } }, "count": { "ru": 0, "en": 0 }, "missing": { "ru": [], "en": [] },
               "cdnPlaceholder": ["BG24_Quest_Bob"],
               "api": { "base": "https://api.hs-manacost.ru/v1/renders/", "size": 512, "cards": ["BG24_Quest_Bob"] },
               "composed": { "source": "composed:hand.minion.premium", "fit": { "ppu": 208.358, "x0": -1.22483,
                                                                              "top": 1.85869 },
                             "cards": ["TB_BaconUps_079"] } },
  "text": { "pattern": "text/{lang}/{key}.webp", "locales": { "ru": "ruRU", "en": "enUS" },
            "encoding": { "format": "webp", "lossless": true, "quality": 80, "method": 2 }, "emScale": 0.001,
            "outlineEm": 0.032,
            "styles": { "heroName": { "uberText": { "section": "actors", "key": "hero.choice",
                                                    "path": "Bacon_Leaderboard_Hero/RootObject/NameUberText" },
                                      "font": { "en": "essential_base_global-content-0.unity3d:Belwe_Outline",
                                                "ru": "essential_base_ruru-content-0.unity3d:BNT85_Outline" },
                                      "px": 64, "em": { "en": 0.1892, "ru": 0.1892 },
                                      "box": { "en": [1.6, 0.5], "ru": [1.6, 0.5] }, "wrap": true, "fit": true,
                                      "lineHeight": { "en": 1.215, "ru": 1.264 }, "align": 1, "anchor": 1,
                                      "fill": [1, 1, 1, 1], "outline": [0, 0, 0, 1], "outlineWidth": 0.096,
                                      "shadow": null, "plane": "xy", "renderOn": null } },
            "strings": { "heroName.BG20_HERO_100": {
                           "style": "heroName", "source": "cards.json:BG20_HERO_100",
                           "en": { "text": "Rokara", "lines": ["Rokara"], "file": "text/en/heroName.BG20_HERO_100.webp",
                                   "w": 262, "h": 92, "sha256": "…", "pad": 8, "baseline": 69, "size": [0.775, 0.272],
                                   "block": [0.733, 0.23] },
                           "ru": { "…": "…" } } },
            "count": { "ru": 0, "en": 0 }, "missingGlyphs": { "ru": {}, "en": {} } },
  "cards": "cards.json",
  "cardsSource": "hsjson:258741",
  "cardsData": { "source": "manacost", "api": "https://api.hs-manacost.ru/v1", "cards": 12788, "unknown": 349,
                 "changed": 0 },
  "cardFields": ["armor", "battlegroundsHero"],
  "fonts": { "numbers": { "file": "fonts/numbers.fnt", "sha256": "…", "glyphs": "0123456789+-,./kMB?", "lineHeight": 0,
                          "page": { "file": "fonts/numbers.png", "w": 512, "h": 128, "sha256": "…" },
                          "source": "resources.assets:Belwe_Outline" } },
  "precompressed": { "files": ["*.json", "scene/mesh/*.bin", "scene/meshes.*.bin"], "suffixes": [".br", ".gz"] }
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
  (`<cardtexture bundle>:<texture>`): the texture the card's CardDef names in `m_PortraitTexturePath`
  (`<name>.<ext>:<guid>`), found by that GUID in the bundle's container (`AssetBundle.m_Container`), not by its name:
  37.2 holds two textures under each of 14 portrait names, 11 of them in one bundle (QA P2h Q1). The label names the
  object found, which can differ from the CardDef's name (37.2: three hero CardDefs name `<name>_HP`, their GUID's
  texture is `<name>_H`, the one their tile material shows). A GUID no `cardtexture_*` bundle holds is looked for in
  the `portpremium_*` bundles (37.2: one hero skin). Files of the same bytes are one file, named after the first of
  their cards (37.2: 47 golden cards name a texture of their own with their normal card's pixels). `missing`: cards with no picture anywhere. Card types in `excludedTypes` get no
  art: the replay recorder never writes enchantments. `encoding` (P2h): lossy WebP q85, method 6, alpha lossless and
  the colour under transparent pixels kept (`exact`; an opaque portrait has no alpha plane): 39 KB a portrait against
  194 KB lossless, the size kept at 512x512 for 4K (R6 finding 1, coordinator 07.12; the pairs in the task's
  `shots-P2h`). A build over a pack whose `art.encoding`
  differs (a pack built before P2h names none) writes every file again; verify fails a file of the other kind.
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
  for those at once. Lossy WebP at quality 85, alpha lossless: 54 KB a card against 491 KB of the PNG original (q90:
  68 KB), the card text and gems not told apart from the original at 2x and 4x (P2c chose q90, P2h's pairs q85). Verify checks the pattern, the source
  form, a file or a `missing` entry for every such card and nothing else, `cdnPlaceholder` among the missing ones, and
  each file's size (and `api`, below) (`size`, or `sizes` per language, within 4 px of 512x776).
  **Golden minions** (P2f) are not taken from HearthstoneJSON (its `bgs` has none; its `render` draws old ones as a
  Constructed card, often with old text): they are composed, `composed` = `{source, fit, cards}`. Each is drawn from
  the pack's own scene as the game's camera sees the golden hand card `actors["hand.minion.premium"]` (frame, portrait
  ring and ornaments, name banner, description plate, the race plate of one or of two tribes, gems), with the tier
  flag `spells["hand.tier"]` (`Stars/Lv<tier>`) and the card's portrait (`art/`) in its oval, and its `UberText`s
  written with the client's fonts of the language (`text`'s fonts: Belwe, or Benguiat in ruRU; FranklinGothic for
  the description): the name rendered to a texture on the banner's curved strip `Card_InHand_Ally_CurvedText` (as the
  game's `RenderToTexture` does), the golden card's HearthstoneJSON text in the description (white, `<b>` bold,
  `<i>` italic, `[x]` at the start the card's own line breaks, scaled to fit above the race plate), read as the card
  in the hand shows it (QA P2f Q1): `|4(one,few,many)` takes the form of the number before it (ruRU 1 / 2–4 / else,
  11–14 many; enUS 1 / else), a counter `{N}` the game fills during play goes with its parentheses, an `[x]` later in
  the text and its padding of non-breaking spaces goes, `$` and `#` go, `[d]` is a soft hyphen (a `-` where the line
  breaks there, else nothing; a card with its own breaks breaks a line too wide only there, BG20_201_G ru `приме-`;
  QA P2f Q7). Of a text that changes in play HearthstoneJSON keeps every variant, split by the game's `@` or in
  Battlegrounds by a number before the text starts again (BG35_801_G `…<i>(4 left!)</i>4Once you buy…`): the first
  is drawn (QA P2f Q8). The race names (client strings
  `GLOBAL_RACE_*`) on their plate, the golden attack and health on the gems at character size 5.5 (the in-play
  minion's Battlegrounds override; the hand card says 6.5, the video's golden card shows 0.83 of it). The two race
  plates of the golden actor carry a material whose texture does not fit their UVs; they are drawn with the golden
  plates of the name banner's atlas (one tribe) and of `Multitribe_HSBG_Nameplates` (two), as the video shows
  (2:56). `fit` places the card in HearthstoneJSON's 512x776 frame (`ppu`, `x0`, `top`: the normal hand card's body
  fitted on the `bgs` render of one pinned minion, `renders.FIT_CARD` = `BGS_004`; without that render the pack's
  earlier `fit` stands, without either no golden card is composed: review P2f m4), so a composed card stands where a
  downloaded one does. A golden minion without art in
  the pack is not composed: missing, as before. Verify checks `source` (`composed:hand.minion.premium`), that the
  composed cards are golden minions and that each has its file in both languages.
- `cards.json`: `{ "<cardId>": { "dbfId", "name": {"ru", "en"}, "type", "techLevel", "attack", "health", "mechanics",
  "races", "golden", "normal", "parent", "rarity" } }` for every card HearthstoneJSON lists with `set == "BATTLEGROUNDS"` or an id
  starting with `BG`, `BGS_`, `TB_Bacon`; `golden`/`normal` pair cards through `battlegroundsPremiumDbfId`; `parent`
  is a hero skin's hero (`battlegroundsSkinParentId`; null otherwise; a pack built before P2f has no field);
  `rarity` is HearthstoneJSON's (`FREE`, `COMMON`, `RARE`, `EPIC`, `LEGENDARY` or null; P2g: a hero skin's frame
  follows it, `scene/portraits.json` `frame`; a pack built before P2g has no field); `elite` (true, else no field) is
  the ELITE tag: the dragon round the frame. A Battlegrounds minion has no `rarity`, in the client's `CARD_TAG` table
  neither (2732 of 2788), so `elite` is the only sign of a legendary one: 450 minions, 9 spells and 61 heroes, the same
  in HearthstoneJSON and in the client. P2h, on hero cards only:
  `battlegroundsHero` (true) marks a playable hero (HearthstoneJSON's field); `armor` is the starting armor of a
  playable hero and of each skin of one, which the hero choice shows on the shield (video 0:02) and the replay does
  not carry: the card's own HearthstoneJSON `armor`, else its ARMOR tag (292) in the client's `CARD_TAG` table
  (`dbf.unity3d`), else (a skin) its hero's, else 0 for `cards.NO_ARMOR` (HearthstoneJSON leaves a 0 out and the
  client has no tag: Patchwerk) and its skins; any other card gets no `armor` and fails verify. 37.2: 734 of 817
  hero cards (125 heroes, 609 skins); the client's tag agrees with HearthstoneJSON on all 124 heroes that have one.
  Four skins carry an armor of their own that differs from their hero's (`BG30_HERO_304_SKIN_A/B/C` 10 against
  Marin's 12, `BG31_HERO_003_SKIN_A` 10 against Nobundo's 15); which one the game shows is not checked. Verify
  fails a playable hero or skin without a whole `armor` from 0, and an `armor` of 0 outside `NO_ARMOR` (review P2h
  m1). The manifest's `cardFields` (P2i) says the pack carries both fields: verify then wants playable heroes among
  the hero cards, also when HearthstoneJSON renamed `battlegroundsHero`; a cards.json without the marker and either
  field is taken as built before P2h. The verify summary says `heroArmor` (playable heroes with armor / all). Both
  locales come
  from one HearthstoneJSON version, named by `cardsSource`: the client's build number once HearthstoneJSON has both
  locales of it, else `latest` for both (on a patch day; refetched when older than a day and replaced by the build's
  data as soon as HearthstoneJSON publishes it).
- `cardsData`: where the names, texts and stats of `cards.json` and `standard/` come from. The build reads the
  Manacost API (`https://api.hs-manacost.ru/v1/cards`, every page of 200 cards with `include=sources`, kept a day in
  `.cache/manacost/catalog.json`) and lays it over HearthstoneJSON's lists of the client's build
  (`hp_assets.manacost.overlay`): the name (a leading `[x]` and spaces cut), the text with its markup (`$6`, `#3`,
  `{0}`, taken from the API's HearthstoneJSON source record, never from its display text, which has `$6` as `6`), the
  cost, attack, health, armor and durability (a spell gets no stat it had none of: the API gives Spellstones armor and
  health), the tavern tier and the golden/normal pair. Cards of the API the build's lists lack are left out
  (`unknown`: cards of old builds the API keeps); cards and fields the API has not (enchantments, the skin parent)
  stay HearthstoneJSON's. `changed` counts the cards whose values the API changed. When the API cannot be read the
  build goes on with HearthstoneJSON's data and says so: `{"source": "hsjson", "error": "…"}`.
  `renders.api` lists the cards of `renders.missing` the API has a 512 px render of (`/renders/<id>/normal_512.webp`,
  a golden card's `golden_512.webp`); the player asks the API for those before the CDN and never for another card
  (no request for a 404). The API's renders are in Russian. Verify checks `base` and that every card is missing.
- `precompressed` (P2h; P2i adds the meshes): fnmatch patterns of the files that have a `.br` and a `.gz` beside them
  (`*` crosses folders). Every step writes them after its manifest; a copy that already unpacks to its file is kept,
  one without its file goes. Verify unpacks every copy to its file's very bytes and wants both copies of each file the
  manifest's own patterns name (a pack of P2h names `"*.json"` only). A JSON edited by hand needs the step again.
  The player's dev server (`packages/player/dev/serve-folder.ts`) sends a copy the request accepts with
  `Content-Encoding` and `Vary: Accept-Encoding`, as nginx with `brotli_static on; gzip_static on;` does.
- `cardFields` (P2i): the optional hero fields cards.json carries (`armor`, `battlegroundsHero`), "cards.json" below.
- `text` (P2f): pictures of whole strings for the scene's `UberText` nodes, below.
- `standard` (P2l): the standard game's cards, their text and what of the art is theirs ("The standard game" below).
  `art` covers the cards of both modes.

### Text pictures (`text`)

The client draws its text with `UberText` (a text mesh of its own); the scene exports only the fields
(`behaviours`), no text. `text` holds each string the replay needs as a picture drawn with the font the client uses
for that `UberText` in that language, with its colour and outline: one lossless WebP (alpha) per string and language,
`text/<lang>/<key>.webp`. It is not a font: the font file is never written, cached or published (legal report L-B2),
and there is no atlas of the font's glyphs, only the strings below.

| Key | Text (per language) | Style: the `UberText` it is drawn for |
|---|---|---|
| `heroName.<cardId>` | the card's name from `cards.json` (`name.ru` / `name.en`), for every `HERO` card without a `parent` (a hero, not a skin: 145 in 37.2). The choice's ribbon of a skin shows its hero's name (video 0:02: `TB_BaconShop_HERO_93_SKIN_D` reads "N'Zoth"): draw `heroName.<parent>` | `heroName`: `hero.choice` `…/RootObject/NameUberText` (the name on the purple ribbon) |
| `heroChoice.title` | client string `GAMEPLAY_BACON_MULLIGAN_CHOOSE_HERO_BANNER` ("Choose a Hero", «Выберите героя») | `bannerHeadline`: `hero.choice.banner` `…/BannerBacon/Banner/HeadlineText` |
| `heroChoice.reroll` | `GLUE_BACON_REROLL` ("Reroll", «Заменить») | `rerollButton`: `hero.choice.reroll` `…/ButtonFramed/Button/ButtonText` |
| `heroChoice.confirm` | `GLOBAL_CONFIRM` ("Confirm", «ОК») | `confirmButton`: `hero.choice.confirm` `MulliganManager/ConfirmButton/BlueButtonContainer/Button_text` |
| `heroChoice.minionTypes.<RACES>` | the lobby's minion types (owner: minion types, not tribes; P2i): `<RACES>` is 5 of the 11 Battlegrounds types by their race names (`ABERRATION`, `BEAST`, `DEMON`, `DRAGON`, `ELEMENTAL`, `MECHANICAL`, `MURLOC`, `NAGA`, `PIRATE`, `QUILBOAR`, `UNDEAD`) in ordinal order (the scene's `minionTypesKey` sorts the same way), as the replay's `summary.tribes` names them, joined by commas; 462 a language. The text as the client builds its mulligan detail text: each type's plural name (GameStrings `GLOBAL_RACE_<RACE>_BATTLEGROUNDS`; `BEAST` is `GLOBAL_RACE_PET_…`, `QUILBOAR` `GLOBAL_RACE_QUILBOARS_…`), the names in ordinal order of the language, joined by ", ", a line break before a name once the line holds more than 20 characters (40 for more than five types; a line of exactly 20 does not break: the client tests `> 20`, read again in P2j): "Aberrations, Demons, / Elementals, Quilboar, / Undead" (0:02) | `bannerCaption`: `hero.choice.banner` `…/BannerBacon/Banner/CaptionText` |
| `place.1` … `place.8` | `GAMEPLAY_END_OF_GAME_PLACE_<n>` ("1st Place!!!" … "8th Place", «1-е место!!!» …) | `placeBanner`: `place.screen` `…/TwoScoop/Root/VictoryBanner/VictoryText` |
| `armor.0` … `armor.99` | the number | `armor`: `spells.hero.armor` `Hero_Armor/Armor/ArmorText` |
| `health.0` … `health.99` | the number | `health`: `hero` `Card_Play_Bacon_Hero/RootObject/HealthObject/HealthUberText` |
| `phase.recruit`, `phase.combat` | `GAMEPLAY_BACON_SHOP_PHASE_NAME`, `GAMEPLAY_BACON_COMBAT_PHASE_NAME` ("Recruit" / «Вербовка», "Combat" / «Бой») | `phaseRecruit`: `phase.banner` `…/Shop/RecruitCurvedText/Recruit_bottom_text` (rendered onto a curved strip, `renderOn`); `phaseCombat`: `…/Combat/Combat_text` |
| `choice.title` | `GAMEPLAY_CHOOSE_ONE` ("Choose One", «Выберите одно») | `choiceHeadline`: `choice.banner` `Mulligan_Banner_Choose/BannerMulligan/HeadlineText` |
| `choice.hide`, `choice.show` | `GLOBAL_HIDE`, `GLOBAL_SHOW` ("Hide" / «Скрыть», "Show" / «Показать») | `hideButton`: `choice.hide` `MulliganButton/Button_FloatyButton/UberText` |
| `endTurn.recruit`, `endTurn.combat` | `GAMEPLAY_BACON_SHOP_END_TURN_BUTTON_TEXT`, `GAMEPLAY_BACON_COMBAT_END_TURN_BUTTON_TEXT` | `endTurnButton`: `end.turn.button` `…/ButtonMesh/MyTurnText` |
| `endTurn.end`, `endTurn.enemy`, `turn.yours.*`, `secret.*`, `victory`, `defeat`, `fatigue.*`, `mulligan.*` | the standard game's (P2l): `GAMEPLAY_END_TURN`, `GAMEPLAY_ENEMY_TURN`, `GAMEPLAY_YOUR_TURN`, `GAMEPLAY_SECRET_BANNER_TITLE`, `GAMEPLAY_END_OF_GAME_VICTORY` / `_DEFEAT`, `GAMEPLAY_FATIGUE_TITLE`, `GAMEPLAY_FATIGUE_TEXT` (1-30), `GAMEPLAY_MULLIGAN_STARTING_HAND` / `_SUBTITLE` | "The standard game" below |

Client strings come from `Strings/<locale>/*.txt` of the installed client (tab-separated `TAG`, `TEXT`); `source` is
`strings:<TAG>`, `cards.json:<cardId>` or `number`.

- **Font.** The `UberText`'s `m_Font` (`Belwe_Outline` for all of these) unless the language's bundle
  `essential_base_<locale>-content-0.unity3d` has a `FontDefinition` of that name: then its font and modifiers. In
  37.2 ruRU has one (`Belwe_Outline` → `BNT85_Outline`, BenguiatBoldITC, all modifiers 1.0), enUS none (Belwe Bd BT).
  So the Russian client draws even its digits in Benguiat, not in the Belwe of `fonts.numbers`. A character the font
  lacks comes from its Unity fallback fonts (`m_FallbackFonts`, e.g. BlizzardGlobal); a character none of them has is
  left out and listed in `missingGlyphs` (`{lang: {character: [keys]}}`). `styles.<style>.font` names the font per
  language (`<bundle>:<Font>`).
- **Size.** One em is `em` = `m_FontSize` × `m_CharacterSize` × `emScale` (× the `FontDefinition`'s
  `m_FontSizeModifier` and `m_CharacterSizeModifier`) in the `UberText` node's local units, the units of its box
  (`m_Width` × `m_Height` = `box`); both per language (`{ru, en}`): a language's `m_LocaleAdjustments` and
  `FontDefinition` change them for it alone (QA P2f Q6). `emScale` 0.001 is measured, not read from the client's code: with it the hero names
  wrap where the video wraps them (0:02: "Death Speaker" fits the ribbon's box, "George the Fallen" does not) and the
  name's em is 24 px at 1080p. Lines are `lineHeight` em apart (the font's `m_LineSpacing` / `m_FontSize`, × the
  `UberText`'s `m_LineSpacing`). With `wrap` (`m_WordWrap`) words go to the next line where a line would be wider than
  the box; with `fit` (`m_ResizeToFit`) a block wider or taller than the box is scaled down to fit it.
- **Look.** `fill` = `m_TextColor`, `outline` = `m_OutlineColor` drawn `outlineWidth` em wide (`m_OutlineSize` ×
  `outlineEm`; 0.032 measured on the video's "Choose a Hero" and names) when `m_Outline` is on; a style the video
  outlines thinner says so in `outlineFit` (`{scale, why}`, `outlineWidth` already multiplied): `armor` × 0.53 and
  `health` × 0.55, measured on the video (QA P2g Q4, R2): outline / stroke of the "1" of the hero choice's "12"
  (0:03) 0.332 by the width between half levels and 0.337 by the area of the dip, against 0.62-0.63 of the raster at
  `outlineEm` (6.55 px of outline on a 10.4 px stem; QA reads the hero choice at about 0.44 and accepts 0.53 for the
  tavern's armor); the "0" of our health "30" (20.5 s) 0.51 by its right stroke on free background and 0.59 by its
  whole outline (its left side runs into the "3"'s outline), `shadow` =
  `{color, offset: [x, y], blur}` in em when `m_Shadow` is on (`m_ShadowOffset` × `outlineEm` down, `m_ShadowBlur`
  × `outlineEm`). Numbers are drawn white as the client's are; the player tints them (damaged health red) by multiplying
  the colour, which keeps the black outline. A field the code sets at run time is taken from the video where the
  prefab says otherwise, and the style says so in `overrides` (`{fields, why}`): `hideButton` (the prefab keeps the
  text clear, alpha 0; the video's Hide is white) and `endTurnButton` (the prefab's END TURN is black without an
  outline; the video's Combat plate is white with a black outline).
- **The picture.** `px` pixels per em (64, or 96 for the larger banner texts: at least twice the size the game
  shows at 1080p). It holds the text block, lines of the widest line's advance by `lines` × `lineHeight` em, with `pad`
  pixels on every side for the outline and shadow, so its centre is the block's centre. `lines` is the text as
  wrapped, `baseline` the first line's baseline in pixels from the top, `w` × `h` the picture's size.
- **Placing it.** `size` = [w, h] of the picture in the node's local units after `fit`; `block` the text inside it
  (no `pad`), never larger than `box` when `fit` is on (verify). Draw it as a quad of `size` centred on the node's
  origin (every style here has `align` 1, centre, and `anchor` 1, middle), lying in the plane `plane` names, in the
  node's local axes with its scale: `xy` — right along local +X, up along local +Y (the card, banner and end screen
  texts, the end turn button's, Hide `UberText` and the phase sign's: their XY plane lies on the board, for the last
  two through the prefab root, `MulliganButton` and `BaconTurnIndicator`, turned 90° about X); `xz` — right along
  local +X, up along local +Z, facing up out of the board (Reroll `ButtonText`, Confirm `Button_text`: their XY plane
  stands up, while the video shows them flat; P4e draws them so). `plane` is worked out from the node's transform
  with its prefab root's rotation and scale: `xz` where its local Y points out of the board. A style with `renderOn`
  is the client's `RenderToTexture`: the text is rendered into a texture of its `box` (the picture centred at `size`
  in it, box edges = texture edges) that the strip node `renderOn` names carries through its UVs (0..1), curved as the
  strip is (`phaseRecruit` on `Recruit_bottom_mesh`, as the golden card's name on `Card_InHand_Ally_CurvedText`).
- **Fields that reach under a neighbour.** `fit` keeps a text inside its `UberText`'s box, and the box is the
  client's, not the free space: Reroll's `ButtonText` box spans x −0.28…0.46 of the button, the token's coin (its
  texture is clear outside 0.09–0.91 of the quad) ends at x −0.22. "Reroll" is fitted by height (`block` 0.45 wide)
  and stays clear; «Заменить» is fitted by width and fills the box (0.74), its first letter 0.06 under the coin's rim.
  The coin lies above the text (y 0.29 against 0.146): draw the token over the text, as the client's depth does; no
  ru client frame was at hand to check what the game shows there.
- **verify**: the pattern and locales, every key above of the styles the section draws present in both languages (a
  `heroName` for every `HERO` card of `cards.json` without a `parent` and nothing else), each file listed with its
  sha256 and `w` x `h`, a fitted `block` inside its language's `box`, every style naming an `UberText` of the scene
  (`uberText`: `section` `actors` or `spells`, `key`, node `path`), fonts as client objects (`<bundle>:<Font>`), and
  no other file under `text/`; a style of the code the section does not draw must be in its `pending`, and the live
  pack's own check (`python -m hp_assets.verify`) fails on a pending one (review P2f m7). The summary adds `text`
  (strings per language), `textMissingGlyphs` and `textPending` (the styles waiting for `text.build`).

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

The glyphs `0123456789+-,./kMB?` are rasterised from the client's Belwe in memory: white with a dark outline, as on
the crystals; the player tints buffed and damaged values. The font file is never written to disk, the pack or git.
A language whose client draws the stats in another font gets its own atlas, `fonts."numbers.<lang>"` with `"lang"`
(ruRU: Benguiat, `BNT85_Outline`); the player takes it for that language and `numbers` for the others.

`outline` of each of them is the same digits with the outline apart: `fonts/numbers.outline.fnt` + `.png` (and
`numbers.ru.outline.*`), on the same base line and with the same advances, each glyph's box wider by `spread` (9 px) on every
side. In the page red is the fill (0–1) and green is 1 on the glyph and falls to 0 at `spread` px from its edge: an outline of
`w` px of the 64 px em is where green is above `1 - w / spread`; it takes any colour. `w` = `m_OutlineSize` × 0.032 × 64
(the stats' 2.2–4.0 are 4.5–8.2 px). Read it as numbers, not as sRGB.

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
A scene build reads about 60 bundles under the `Hearthpulse.LocalCheck` mutex: about 100 s for 37.2 (P2g, measured:
99 s). The tile portraits take the CardDefs the art step read (`.cache/carddefs-<build>.json`, review P2g m5): a full
build reads the `carddef_*` bundles once; a scene step alone reads them only when the cache lacks them (2 s warm,
about 40 s from a cold disk).

| Path | What |
|---|---|
| `<build>/scene/scene.json` | boards, actors, spells and the pools of meshes, materials and textures they share |
| `<build>/scene/layout.json` | camera, light, zones, bones, attack timings and the layout rules of the client's code |
| `<build>/scene/clips.json` | AnimationClips with Hermite keys: legacy ones and decoded Mecanim ones |
| `<build>/scene/fsm.json` | PlayMaker FSMs of boards, actors, spells and effects: states, transitions, decoded action parameters |
| `<build>/scene/finishers/` | the finishers: `index.json` and one file per effect (docs/finishers.md) |
| `<build>/scene/particles.json` | particle effects: systems, their materials' blend state, FSM timelines ("Particles" below) |
| `<build>/scene/portraits.json` | how each hero's art sits in its leaderboard tile ("Leaderboard" below, P2g) |
| `<build>/scene/shaders.json` | the shaders of the pool's materials: properties, tags, pass state; formulas of the programs read ("Shader programs" below, P2j) |
| `<build>/scene/mesh/<id>.bin` | one mesh: float32 vertex channels, then a uint32 index array per submesh |
| `<build>/scene/meshes.<sha8>.bin` | every mesh of `scene.json` back to back, `scene.meshPack` (P5: one request instead of about 200 on a replay's first step; 3.6 MB, 1.2 MB as Brotli). The single files stay for a player without it. `python -I -m hp_assets.scene.meshpack <pack>/<build>` adds it to a built pack |
| `<build>/scene/tex/<id>.webp` | the textures of scene materials: pictures lossy WebP q90 (`quality`), data slots lossless ("Texture" below) |

`scene.meshPack`: `{ "file": "scene/meshes.<sha8>.bin", "sha256", "index": { "<mesh file>": [offset, length] } }`.
Verify wants every mesh file of `scene.json` in the index, at its place, byte for byte.

Manifest entry (after `models`):

```json
"scene": { "file": "scene/scene.json", "sha256": "…",
           "layout": { "file": "scene/layout.json", "sha256": "…" },
           "clips": { "file": "scene/clips.json", "sha256": "…" },
           "fsm": { "file": "scene/fsm.json", "sha256": "…" },
           "particles": { "file": "scene/particles.json", "sha256": "…" },
           "portraits": { "file": "scene/portraits.json", "sha256": "…" },
           "shaders": { "file": "scene/shaders.json", "sha256": "…" },
           "history": { "file": "scene/history.json", "sha256": "…" },
           "signature": { "file": "scene/signature.json", "sha256": "…" },
           "clipFiles": { "file": "scene/clips/index.json", "sha256": "…" },
           "counts": { "nodes": 0, "meshes": 0, "materials": 0, "textures": 0, "clips": 0, "fsms": 0, "effects": 0,
                       "particleSystems": 0, "portraits": 0, "shaders": 0, "shaderFormulas": 0 } }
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
| `tex/<id>.png` | `tex.file` (`scene/tex/<id>.webp`, WebP: lossy for pictures, lossless for data) |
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
  "actors": { "minion", "minion.premium", "hero", "hero.frame", "hero.frame.epic", "hero.frame.legendary", "hero.deity", "bob",
              "bob.frame", "button", "hero.power",
              "hand.minion", "hand.minion.premium", "hand.spell", "hand.hero", "bob.spell", "leaderboard.tile",
              "leaderboard.icon", "tier.badge", "gold.coin", "hero.choice", "hero.choice.frame",
              "hero.choice.frame.epic", "hero.choice.frame.legendary", "hero.choice.reroll",
              "hero.choice.reroll.token", "hero.choice.confirm", "hero.choice.banner", "choice.banner", "choice.hide",
              "phase.banner", "end.turn.button",
              "place.screen": Instance + { "fsm", "retexture"?, "attach"? } },
  "spells": { "taunt", "taunt.premium", "divine.shield", "reborn", "poisonous", "venomous", "windfury",
              "windfury.burst", "stealth", "frozen", "deathrattle", "damage", "death", "death.splat", "summon",
              "summon.premium", "spawn", "attack", "attack.opponent", "hand.coin", "hand.tier", "bob.spell.frozen",
              "hero.armor", "hero.damage": Instance + { "tag", "fsm": [keys of fsm.json] } },
  "spellTable": [ { "type": 0, "prefab": "Card_Play_Ally_Taunt" } ],
  "meshes": [ Mesh ], "materials": [ Material ], "textures": [ Texture ] }
```

P2l adds the standard game: `boards.standard`, actors and spells `std.*`, and `spellTables`, `cardFrames`,
`rarityGems`, `cardBack` ("The standard game" below).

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
    `*SpellController`, `VisualController`, `MulliganButton`, `NormalButton`, `EndTurnButton`, `ActorState`): numbers
    rounded, references to nodes as `{node: path}`, to clips as `{clip: id}`, a `HighlightState`'s materials as
    `{material: id}` (pool materials, verify checks them; `export.MATERIAL_REFERENCES`), to other objects as
    `{ref: "<bundle>:<name>"}`; a reference to a component of the prefab (a MeshRenderer, an Actor) is the node of its
    GameObject; lists cut at 64 items and nesting at depth 4 (`VisualController` 8: states, actions, targets) (`"…"`).
  - `animations` (legacy `Animation` components: `path`, `clips` and `default` as clip ids, `playAutomatically`,
    `wrap`), `animators` (Mecanim state machines, below), `particles` (`{path}` of each ParticleSystem, with
    `{effect, system}` when `particles.json` exports that system: an effect of the same prefab),
    `lights`, `cameras`, `colliders` (`BoxCollider` centre and size).
  - `retexture` (actors): `[{tex, replaces, from}]`, texture ids of the pool: the game's code puts `tex` where a
    material of the actor has `replaces` (`CardColorSwitcher`: the prefabs carry a Warlock card frame, a Battlegrounds
    minion is neutral, a tavern spell has `Card_Inhand_Ability_Bacon`). Swap the texture in every material of that
    actor whose slot holds `replaces`. Two pool textures of the `replaces` name stop the build.
  - actors with a frame or a nested widget: `attach` = `{actor, node, offset, from}`: the instance goes under the
    matching node of that actor with this local offset (`CustomHeroFrameBehaviour`, code).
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
  (`verify` fails); `quality` (90) when the file is lossy WebP. Lossy (P2h, R6 finding 7): a texture in a picture slot
  of a material (`export.COLOR_SLOTS`: `_MainTex`, `_MainTex2`, `_SecondTex`, `_BaseMap`, `_BotTex`, `_TopTex`,
  `_ReflTex`, `_Diffuse`, `_Layer1_Tex`), a texture the code swaps in (`retexture`) in place of a lossy one and a
  tile portrait's own texture; particle textures the same way (`particles.particle_webp`, review P2h m3);
  alpha lossless, the colour under transparent pixels kept (`exact`): where alpha is a mask, not transparency, the
  shader and the golden cards show that colour (without it P2h's first build drew the anomaly frame flat grey and the
  golden cards' stat gems washed out: 26 textures of 37.2; `exact` costs 2 %). Lossless: every other slot, which a
  shader reads as numbers (`_MaskTex`, `_LookupTex`, `_NoiseTex`, `_SpecTex`, `_FxTex`, `_AddTex`,
  `_Layer1_FlowTex`, …), and the colour slots a shader reads as data (`export.DATA_IN_COLOR_SLOTS`, review P2h m2:
  `Custom/Selection/Highlight` `_MainTex`, the outline's mask; `Custom/BaconLeaderboardArmor` `_MainTex`, the armor
  bar's ramp; `FX/CommonFX` `_SecondTex`, noise); a port of a shader that reads a colour slot as numbers adds its row
  there. A `retexture` in place of a lossless texture is lossless; a texture any material reads as data stays lossless
  whichever material came first. Verify holds the same rules and a `quality` from 85 (`manifest.QUALITY_FLOOR`: the
  portraits', the renders' and the scene's numbers, QA P2h Q3). 37.2:
  18.0 of the 18.7 MB of lossless textures are pictures, 5.2 MB at q90 (4.0 MB at q85). q90 rather than q85: the table's 1024 px texture spans the screen at 4K (about x3.75), and the particles'
  main textures were q90 already, so one quality holds for the pool. The client's pictures are DXT1/DXT5: the WebP
  is of the decoded picture, which is what the game shows.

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
  `HistoryTile_Player/PlayerCard 1/RootObject/Mesh` (`PlayerLeaderboardCard.m_portraitMesh`). **The hero's framing
  in the tile** (P2g) is not the prefab's material (`Hero/Unlit/Unlit_Texture` on a template texture, which the code
  replaces) but the material the hero's CardDef names, `m_LeaderboardTileFullPortraitPath` (729 of the 817 hero cards
  and skins of 37.2), else `m_HistoryTileFullPortraitPath` (59): shader `Custom/HistoryTilePortrait` on the hero's
  portrait with its own scale and offset. 29 hero cards name neither (QA P2g Q5): 21 of Bob's skins, 4 playable
  skins (`BG20_HERO_100_SKIN_C`, `BG22_HERO_001_SKIN_B`, `BG23_HERO_201_SKIN_A`, `BG34_HERO_004_SKIN_B`), 3 of
  Aranna's tokens and `TB_BaconShop_HERO_PH`: their CardDef carries the portrait only. For them the pack takes the
  hero's tile (`parent`) only when it draws the card's own art (a skin that shares its hero's portrait), else the
  card's own art at the mesh's UVs (`default`, no framing: the hero's framing is cut for another picture, and the
  hero's art would show another hero, QA P2g R1; this is how the scene drew every tile before); the client's own rule
  is code, not read. `scene/portraits.json` holds them:

  ```text
  portraits.json = { version: 1, sceneVersion, shader: "Custom/HistoryTilePortrait", cards: { "<cardId>": Tile } }
  Tile = { from (leaderboard | historyTile: the CardDef field; parent: the hero's tile, `parent` its id, for a card
                 whose art is its hero's; default: the card's own art, no framing), material?, source? (<bundle>:<material>), shader?,
           texture? (its _MainTex's name; null: the material names none, 6 in 37.2, and the tile shows the card's
           own art), textureSource? (<bundle>:<texture> the material points at),
           art (a card id whose art/ file is that very texture: draw art/<cardId> by the art alias)
           | tex (a scene.json texture id: the tile shows a texture the pack's art of the card is not: another
             texture than the portrait, e.g. TB_BaconShop_HERO_35's HS7-053_D, or one of the same name in another
             bundle than the art step took, QA P2g), st [sx, sy, ox, oy] (`_MainTex` scale and offset),
           scale (`_Scale`), offset [x, y] (`_OffsetX`, `_OffsetY`), color (`_Color`),
           frame (default | epic | legendary: the hero frame actor the card wears, `hero.frame*` and
             `hero.choice.frame*`, by its `cards.json` rarity: EPIC epic, LEGENDARY legendary, else default) }
  ```

  The shader (DXBC, 37.2): uv' = ((uv + offset) × scale) × st.xy + st.zw on the tile mesh's portrait UVs
  (submesh 1 of `History_Tile_Full_mesh`, u 0.284-0.695, v 0.230-0.680), colour = texture × vertex colour × `color`,
  unlit. For example N'Zoth (`HS21-104A_Leaderboard_Portrait`): st (1.648, 1.648, −0.260, −0.376), so the tile
  shows u 0.207-0.885, v 0.003-0.745 of the portrait: the head. Video 9:08 and 9:23: the four live tiles (1st-4th)
  match the framing of `TB_BaconShop_HERO_93_SKIN_D`, `BG21_HERO_020_SKIN_G`, `BG36_HERO_101` and `BG22_HERO_201`
  by this formula, the same heroes at both times (the art at the mesh's own UVs, as the scene drew it, matches none
  of them consistently). Which field the code takes first is not read: the leaderboard one is the tile's by its
  name. `art` is chosen by the material's exact texture (its bundle and name against `art-sources.json`), not by
  the name alone: two bundles hold textures of one name and the art step takes one of them (QA P2g); so the full
  build runs the scene step after the art step. A card in `art.fallback` (its art from HearthstoneJSON, not the
  client) is framed for the client's texture. verify: each card read without error, finite numbers, a known `from`
  and `frame`, exactly one of `art` and `tex`, `tex` with a file; with `cards.json` and `art-sources.json` in the
  pack, every hero card with art (a file or an alias) has an entry, an `art` card has art, a `parent` or `default`
  entry draws the card's own art when it has one, for a card framed by its own material its art is the material's
  texture (else: build the scene again after the art), and `cards.json` has `rarity`. The frames need the
  `cards.json` of a build since P2g: the scene step alone (`python -m hp_assets.scene.build`) on a pack whose
  `cards.json` has no `rarity` stops with exit 1 and says so (review P2g m7): build the whole pack.
  `SpawnFX/Glow_plane`
  has an Animator (`Bacon_TilePlayer_Spawn_glow`). The column (tile scale 1.75, spacing) is code
  (`layout.code.leaderboard`, `tilePrefab` / `tileActor`) from `bones.PlayerLeaderboardManager`. The hero card a tile
  pops out is `actors.hero.choice` (`PlayerLeaderboardMainCardActor`). `leaderboard.icon`: a quad on the `BaconLeaderboardIcons` atlas, a 4 x 4
  grid of 256-px cells (bottom row: gold, silver, bronze place circle, crown); the material's `_MainTex` scale is
  0.25 and its offset picks the cell (the prefab's is the top-left one); `SpriteSheetImage.spriteIndex` is the cell
  the code shows (the index to cell order is code: row-major from the top left is not confirmed). **The crown's
  flame** is no particle system and no prefab of its own (P2g): it is layer 1 of the crown's material
  `Bacon_VictoryFrame1` (`Bacon_Rank1`, shader `Uber/UberCardBack`, keyword `_LAYER1_FLOWMAP`), all of it in
  `scene.json`: `_Layer1_Tex` `GenFX_Flames_Grey` tinted `_Layer1_Color` (1, 0.27, 0, 1, orange), its UV moved by
  the flow map `_Layer1_FlowTex` (`_Layer1_FlowScale` (0.94, 1.93, 0.5, 0.5), `_Layer1_FlowTranslate` (0, 0, 1.66,
  0.12): a scroll), drawn where `_MaskTex` (`Bacon_VictoryFrame_1_mask`) has the channel `_Layer1_Mask` (1, 0, 0, 0:
  red), blended by `_Layer1_Blend` (0.41, 0.41, 0, 0). The shader's pixel program (DXBC, 37.2, the variant without
  flow maps) blends each layer the same way: c = layer texture × colour × colour.a; with blend (x, y, z, w): lerp to
  c by sat(c.a × w) when w > 0, then + base × c × y, + c × x, an overlay mix by z; the result replaces the base by
  min(mask · `_LayerN_Mask`, 1) × texture alpha; three layers in turn, then × vertex colour. For the crown that is
  base + 0.41 × c + 0.41 × base × c on the mask's red. Which constant slot holds which property is read from the
  program's structure, not from names (none in the bundle), and the flow map's UV formula (vertex program) is not
  written out here: check the flame against the video (0:32.5, the top tile) before relying on it.
- **Tier badge** (`tier.badge`, `BaconTechLevelRibbon`): shield with stars, `Root/Shield/root/Stars/Lv1..7` (Lv7 on in
  the prefab; the code switches the tier's level on), and the "Tavern Tier" banner (`Root/Banner`, off). The video shows
  it left of Bob (gaps.md B3); where the code hangs it is not in the data. **The tavern upgrade** (video 21.6-23.0 and
  167.4-168.3) is this badge's FSM (`fsm.json` `actor:tier.badge|BaconTechLevelRibbon`), not a CardDef spell: the
  `TB_BaconShopTechUp0N_Button` CardDefs name none (P2g). Its global event `Action` (State 2) punches
  `Root/Banner/CounterText` by 1.25 over 2 s (`iTweenPunchScale`) and `Root` by local z 0.1 over 1 s
  (`iTweenPunchPosition`), sets `CounterText/Glow` alpha 1 and fades it to 0 in 0.7 s (ease 4), switches `Stars` off
  and on, then `IntSwitch` on the FSM variable `TechLevel` (the new tier, set by the code) sends `Stars1..7`: that
  state switches `Stars/Lv<n>` on and goes to State 3, which punches `Root/Shield/root` by -35° about local Y over
  3.2 s after 0.05 s; State 5 interpolates the counter colour over 0.7 s (`CountColor`, from (1, 1, 0.79, 0.46) to
  (0.34, 0.2, 0.15, 1)). `Birth` (State 7) shows the shield turned 180° about Y. The button's own change (the old
  upgrade button flips away, a large golden flash at its slot 21.9-22.4, the next tier's button at 22.8) is the
  button card being replaced (`Card_Play_GameModeButton_SpellTable`: summon in / death spells of the hero power
  family, below in "Tavern actions").
- **Gold** (`gold.coin`, `Resource_Coin`): one coin (`ManaCrystalMgr.m_ManaCrystalAssetTable[1]`); the row starts at
  `bones.ManaCrystalMgr`, inside `bones.MyManaRack` (the coins' box); the step between coins is code.
- **The hero's attack gem** (gaps.md G23, P2g): `actors.hero` carries it, nothing to add:
  `RootObject/AttackObject/Gem_Attack` (material `GenFX_Gem_Attack_Gem`, visible in the prefab) with
  `AttackUberText` (digits from `fonts.numbers`), at local (−0.65, 0.195, −0.72) of the hero card, the mirror of the
  health gem (`Actor.m_attackObject`). Its `GemObject` has `startingScale` 0 and `jiggleAmount` 1.5: the code grows it
  from 0 while the hero has attack (video 20.0 s: the green 3 during the hero's strike) and hides it at 0.
- **Hero choice** (video 0:01-0:09): each offered hero is `hero.choice` (`Bacon_Leaderboard_Hero`,
  `PlayerLeaderboardMainCardActor`; MulliganManager names no prefab for it, the code picks this one: it carries the
  choice's name ribbon and the Reroll widget) with `hero.choice.frame` attached like the hero's frame
  (`hero.choice.frame.epic` / `.legendary` and `hero.frame.epic` / `.legendary` attach the same way: the client's
  three Battlegrounds hero frames; the Epic one, `Rarity_Frames_epic` with `BaconGenFX_HeroFrame_Hero_Epic`, is the
  purple band with the gold edge, the Default's texture has a silver edge). The frame follows the hero card's rarity
  (QA P2g Q1, video 0:02): the EPIC skins N'Zoth `TB_BaconShop_HERO_93_SKIN_D`, Mutanus `BG20_HERO_301_SKIN_G` and
  George `TB_BaconShop_HERO_15_SKIN_G` wear Epic's gold edge, the FREE `BG20_HERO_103` (Blackthorn) the Default's
  silver one, and our N'Zoth in the tavern (20.5 s) gold. `scene/portraits.json` `frame` names it per hero card:
  EPIC epic, LEGENDARY legendary (by name; none in the video), else default (RARE is not in the video: not
  confirmed). The rule is the video's; what the code reads is not. The code
  switches on `RootObject/Mesh/mulligan hero banner` (`m_mulliganBanner`, the purple name ribbon), puts the armor
  `spells.hero.armor` (`Hero_Armor`: shield with `ArmorText`, meshes on by its FSM) by the card, and hides the attack
  and health gems. The name on the ribbon wraps as `RootObject/NameUberText` wraps (a 1.6 x 0.5 box: the video's
  two-line names, `text` `heroName.<cardId>`); `PlayerNameUberText` (one line, the one active in the prefab) is not
  it; which node the code fills is not in the data. Under the card, `RootObject/Button_Framed_Bacon_Reroll`
  holds the Reroll button `hero.choice.reroll` (z −1.76 in the card) with its token `hero.choice.reroll.token`; both
  attach as their `WidgetInstance`s place them. `hero.choice.confirm` is MulliganManager's Confirm button
  (`ConfirmButton`, parked at x 1000 in the prefab; its text is `text` `heroChoice.confirm`). Its look is two states of
  the `VisualController` on `ConfirmButton/BlueButtonContainer` (`behaviours`, QA P2d Q6): `Active` sets
  `Button_mesh`'s material to `Button_Floaty2` (blue), switches on `Button_mesh/Echo`, `Button_mesh/Glow` and
  `FX_FloatyMotes` and makes the button clickable; `Inactive` sets `ButtonFloaty_Desaturate` (grey; in the pool through
  `hero.choice`'s `MulliganButton/…/GameObjectContainerDisabled`), switches the three off and makes it unclickable.
  Both keep the text white. An action's `m_actionType` 0 switches its node on, 1 off, 2 sets `m_targetPath` (the
  material is named in `m_valueAsset` as `<material>.mat:<guid>`). Before a hero is picked the video shows `Inactive`
  (0:03, grey, no glow); the prefab's own visibility is `Active`'s. `hero.choice.banner` the banner (`Mulligan_Banner_Choose`:
  `BannerBacon` switched on, the Constructed `BannerMulligan` hidden; headline and caption are UberText; the season
  medallion the code picks). Where the four heroes, Confirm and the banner stand is code, not data (QA P2d Q7). The
  video gives them at 1920 x 1080: the heroes in a straight row, centres 460 / 796 / 1140 / 1484 x 460, Confirm under
  the middle (≈ 960, 852), the banner's medallion centre ≈ (710, 160) and its spike's tip ≈ x 1240. The banner by
  its prefab root alone stands ≈ 80 px lower and ≈ 12 % smaller than that. The armor: the smoke puts `Hero_Armor`
  by its own root relative to the card root, which is `ArmorSpellBone` (`m_armorSpellBone`) scaled by 1.110 in
  position and scale; that matches the video within 5 px for the first hero. A `TransformOverride` on
  `ArmorSpellBone` is not exported, so the exact attach rule (the bone, its override, the spell's root) is a guess
  the video bears out, not data. The card's Animator is the start-of-game lineup,
  not the choice: `Hero_Spawn_Lineup_01..07` end with the card root at the seven places of the opponents' row (world
  position and Euler Y), `Hero_FlyIn_Lineup_01..07` fly each into the leaderboard column (x ≈ −14.1; scale 0, 0.206
  for `_07`).
- **Phase banner** (`phase.banner`, `BaconTurnIndicator` of `initial_bgs_global-c8d4f97c-prefab-0`; no field of
  `TurnStartManager` names it, the code picks it; its look matches the video):
  `RootObject/Shop` is the Recruit sign (tavern sign, beer, coins, the purple ribbon; `YourTurnIndicatorRays` behind)
  and `RootObject/Combat` the Combat sign; both are on in the prefab, its FSM (`actor:phase.banner|BaconTurnIndicator`)
  shows one. The Recruit name is rendered onto the curved strip `RecruitCurvedText/Recruit_bottom_mesh`
  (`text` `phase.recruit`, `renderOn`), the Combat name is flat (`phase.combat`). The video shows the Recruit sign at
  the start of a tavern turn in the middle of the board (0:09, ≈ (950, 500) of 1920 x 1080, then it shrinks away) and
  no sign at the start of combat. Place: the prefab root's own transform in world space (`transforms[0]`, x −7.72,
  y 4.58, z −4.93, turned 90° about X) matches the video's sign (QA P2f Q5). `Recruit_Popup` and `Combat_Popup`, which `fsm.json` names
  (`initial_base_global-e70f171c-prefab-0`), are sound prefabs (no children, beside `CornerFlipTo_*` and
  `Card_Drop_*`), not banners.
- **End turn button** (`end.turn.button`, `EndTurnButton`): the plate right of the board; in combat it is the grey
  stone plate reading Combat (video 0:14; `text` `endTurn.combat`, `endTurn.recruit`). `ActorStateMgr` states
  (`ActorState`, `m_StateType`) play its clips; the button's place is `bones.EndTurnButton`.
- **Discover** (video 2:54): the banner `choice.banner` is `ChoiceCardMgr.m_ChoiceData.m_BannerPrefab`, the same
  `Mulligan_Banner_Choose` as the hero choice but its Constructed `BannerMulligan` (the beige banner; `BannerBacon`
  left out), headline `text` `choice.title`, no caption in the video; the Hide / Show button `choice.hide` is
  `m_ButtonPrefab` (`MulliganButton`, `NormalButton`): `GameObjectContainer` (blue, the video's Hide) and
  `GameObjectContainerDisabled` (grey) are both on in the prefab, the code keeps one; text `choice.hide` /
  `choice.show`. The banner stands at `bones.ChoiceBanner` (world x −7.76, y 4.37, z −1.8) with the prefab root's
  rotation and scale (1.75); so placed it matches the video's banner at 2:54 (QA P2f Q5). The Hide button's place is
  code; the video: ≈ (565, 812) of 1920 x 1080.
- **End screen** (`place.screen`, `BaconTwoScoop`): `TwoScoop/Root/Placement_1st` (1st), `Placement_Win` (2nd-4th),
  `Placement_Lost` (5th-8th), each with `Singles` and `Duos`; the code switches one on. Each has an Animator: the intro
  state (`Bacon_Single_Victory1_Intro`...) ends in the pose of the frame, swords, wings and crown; the idle state
  loops. The hero goes to `TwoScoop/Root/HeroBone` (`BaconTwoScoop.m_heroBone`); `VictoryBanner` ("1st Place") and the
  rating texts are UberText switched on by the code.
- **Outline of a state** (P2i, handover P4h): an actor's `HighlightState` behaviour (`*/CardStateMgr/Highlight`)
  lists `m_HighlightStates` = `[{m_StateType, m_Material: {material: id} | null, m_Offset}]`, the client's actor
  states (`ActorStateType`, a code enum whose names are not read). The minion on the board: 2 and 28
  `GenFX_HighlightWhite`, 3 `GenFX_HighlightRed`, 4-6 and 50 `HighlightGreenInPlay`, 7 its mouse-over, 10
  `HighlightYellow`, 26/27 orange, 38/39 purple, 43/44 rush green, 45/46 movable, 51/52 Titan blue, and **47
  `HighlightAutoAttackingInPlay`**: by its name the auto-attacking minion of Battlegrounds combat, the red ragged
  glow of the video (842-880 s). All are `Custom/Selection/Highlight`: `_MainTex` the mask the outline is cut by
  (the code renders the card's silhouette there, `HighlightRender` on `Highlight_Card_Plane`), `_FlareTex` the lines
  that make the edge ragged, the colour and intensity in `colors`/`floats`. The plane stands at
  `Highlight_Card_Plane` of the actor (`m_RenderQueueOffset` 3000 in the behaviour). Which state the code sets when
  is code: 47 for the attacker is the name's reading, not a read rule. The program and the silhouette, step by step
  (P2j; P2i's summary here left out the last two steps, the card cut out of the glow): "Shader programs" below.
- **Deity sigil** (`hero.deity`, `Card_Play_Hero_Deity_Sigil`, P2i): the stone medallion over a hero (`Sigil_Deity`:
  an eye with tentacles; video 20.5 s and 34-190 s over ours, 858 s in combat, 880.6 s over the opponent's). It is
  the actor of an entity with `BACON_DEITY_SIGIL` (tag 4922), an objective in its player's secret zone: the client's
  code picks this prefab for such an entity and lays it out as a secret, the first card at the zone's own place
  (`layout.zones.Zone_Friendly_Secret` (-7.786, 0.528, -6.946), `Zone_Opposing_Secret` (-7.754, 0.528, -0.071)) plus
  the hero frame's secret zone offset (`CustomHeroFrameBehaviour`, code, not read). An actor template: the scene puts
  its root at that place. `Deity_Medallion` (the disc: `Card_HeroPower_HeroClass` rim and `Card_InPlay_Sigil_Deity_mat`,
  and its shadow) is exported visible, without its Animator (`animate = false`: it plays the hero trigger's
  controller, whose clips move only nodes of `Card_Play_Hero_Trigger`); its FSM's `Spawn` state shows it in the
  client, with the `FX_StarBurst` and `RootShadowVFX` systems (since P2k the effects `hero.deity.action` and
  `hero.deity.birth`, below) and the progress text `ProgressText` ("0/3", off). The picture is the prefab's own (no
  portrait slot): one sigil for every deity; which Old God the lobby has is the game entity's
  `BACON_GLOBAL_OLD_GOD_DBID` (4902), the banner's medallion. A replay needs the sigil entity (or that tag) to show it.
- **The medallion's systems** (P2k; the client's code 37.2 read for the rules, the owner's `Power.log` of a C'Thun
  lobby for which blocks come when). The actor's root is a `BaconTriggerProgressSpell` (a Spell; its fields are in
  `behaviours` since P2k) and the game drives its FSM by spell states:
  - **ACTION** — `effects."hero.deity.action"` (`play` `Action`, `only` `FX_StarBurst`): the yellow flash. Every
    trigger block of the sigil with keyword OBJECTIVE (the one that raises `QUEST_PROGRESS`; the last also sets
    `EXHAUSTED` 1: the awakening) goes to the client's objective spell controller, which sends ACTION at the start of
    the block. `Starburst` plays `FX_StarBurst` (a horizontal billboard, `Hero/Additive/Additive`, tint (0.83, 0.73,
    0.11): 0.5 s of emission, lifetime 0.8 s, `end` 1.3 s); `ShowText` scales `ProgressText` 0 → 1 in 0.4 s
    (easeType 30); `HideText` is a **sequence** state (`fsm.json` `sequence`): it holds the text 0.75 s, shrinks it to
    0 in 0.2 s (easeType 1), waits 0.2 s and switches it off at 1.55 s. So the client holds "2/3" 1.35 s (P4l's open
    question). Both the flash of the awakening (video 156.9-157.7, 869.0) and the glow under "2/3" (199.3-199.9) are
    this one system: each is an OBJECTIVE trigger. The text: with `m_UseQuestProgressTags` the code writes
    `QUEST_PROGRESS + 1` / `QUEST_PROGRESS_TOTAL` as the block starts, before the block raises the tag: the new value.
  - **BIRTH** — `effects."hero.deity.birth"` (`play` `Birth`, `only` `RootShadowVFX`): the medallion appearing. The
    code sends BIRTH when the sigil comes into the secret zone (the opponent's in each combat). `Spawn` switches
    `Card_InPlay_Trigger` off for 0.5 s, `Activate` switches it and `Deity_Medallion` on and plays `RootShadowVFX`
    with its children, one burst each: `FX_Glow` (violet soft glow), `FX_Minion_Glow`, `FX_Fel_Mote` (violet motes on
    a circle), `FX_Nightmare_Motes` (dark violet to red-orange, `AddMultiplyDistortion`); `FX_Token_Glow` does not play
    (no op reaches it). Nothing loops; the last ends at 2.6 s.
  - **DEATH** (`Shatter`): the root Animator's `Shatter` state (not exported: `animate = false`, above), the trigger
    node off at 0.5 s; no system.
  - **EXHAUSTED** 1 / 0 (the dark side and back, P4l): the code only plays the actor's `HeroPower_Used` /
    `HeroPower_Restore` clip (as for a hero power); no spell state, no system, no clip event.
  - **Not found: the red ring with pink shards when the medallion turns back** (video 164.2-165.6 in combat, 858.0,
    865.5). Looked for in: the sigil prefab (its systems are the two effects above; `RootShadowVFX` is the nearest
    in colour, red-orange motes, but it plays on BIRTH, not on the restore), the restore's code path (clip only), the
    clips' events (none), the secret spell table `Card_Play_Secret_SpellTable` (Haunted, Locked, Timewarp only), the
    sub-spells the server sends at the sigil in the owner's log (only `BaconFX_ReuseFX_Shadow_BuffImpact_SigilSize_Super`
    → `BaconFX_Warlock_Shadow_Buff_Impact_SigilSize`, violet-black rays and purple flames when a minion buffs the
    deity) and the deity prefabs by name (`BaconFX_<God>_OverrrideSpawn`: the deity minion coming in). The video's
    deity is N'Zoth ("Deathrattle: Return to sleep"): the ring most likely comes with the deity minion's deathrattle
    as a server sub-spell (a prefab named in the power log, not in a .hpr file); the owner's log is a C'Thun lobby
    without one.
- **Hero backplates in combat** (P2i): `boards.combat` carries `Bacon_Wrapper/Bacon/Board_BRM/HeroBackPlate_player`
  (`HeroBackplateA`, white marble) and `HeroBackPlate_opponent` (`HeroBackplateB`, orange marble), hidden
  (`visible: false`): the prefab keeps them off and nothing switches them on (no field of `BaconBoard` or the board
  skin, no FSM or clip of the pack, no line of the client's code names them), and `Default_C_Board` has no plates of
  its own, so the client's default combat board shows none. The video's board skin shows the orange plate in a
  knocked-out opponent's socket (880.2-881.2 s): a scene that follows the video shows `HeroBackPlate_opponent` there.
- **The heroes not chosen leave** (`effects.hero.choice.out`, `Card_Play_Hero_Death`, P2i; video 7.85-8.2 s: white
  flat shards and cyan streaks where the three other cards stood, after they faded at 7.6-7.75). After Confirm the
  client's code starts the DEATH spell (type 5) of each hero choice actor it does not keep; `Bacon_Leaderboard_Hero`
  takes its spells from `Card_Play_Bacon_Hero_SpellTable`, whose DEATH is this prefab: the hero frame's debris
  (`FX_SubFrameHeroDebris`: opaque mesh shards, its main texture slot empty in the client, so `white: true`), gold and
  red glass shards and the `HeroTrace` sparks, 6 systems, 4 s, none looping. Play it at each card that leaves.
- **The banner's violet haze** (`effects."hero.choice.banner.motes"`, P2k; video 0:02-7.8): `Banner.SetBaconBannerText`
  (the client's code, called by the mulligan for Battlegrounds) switches the banner's `m_bannerBaconAnomaly`
  (`BannerBacon`) on and `m_bannerDefault` (`BannerMulligan`) off. Under `BannerBacon/Banner` the systems
  `FX_Anomaly_FloatyMotes` (light motes, `Particle Additive + 1`, violet to blue) with its children
  `FX_Anomaly_GasyMotes1` (additive smoke, violet) and `FX_Anomaly_GasyMotes2` (blended smoke, violet, alpha 0.6)
  play on awake and loop (5 s cycles, 40/50/60 a second): they start when the banner shows, nothing in an FSM plays
  them. The effect has no FSM: `include_inactive` `BannerBacon` gives its `setup` the code's `active` op, all three
  play at 0, and `hold`: the scene stops them when the banner goes (Confirm). Place it like `hero.choice.banner`.
- **Not found: the portrait's white-blue glow when a hero is rerolled** (video 3.37-4.6: the fourth portrait turns
  to light and the new hero comes out of it). Looked for in the client's code: the Reroll button
  (`BaconRerollButton`, `PlayerLeaderboardMainCardActor`: the release asks the server for a new hero, no spell), the
  mulligan (`MulliganManager`: `RequestHeroReroll`, `ReplaceMulliganHero` only for a Duos teammate's board; its
  spells are the socket-in and the DEATH of the heroes not kept; `tagConditionalVFXPrefabs` only swap the banner),
  the tag changes (`BACON_NUM_MULLIGAN_REFRESH_USED`, `BACON_LOCKED_MULLIGAN_HERO`: the button only), the change of
  an entity's card (`Entity` reloads the CardDef, updates the actor and restarts its state spells; a spell only for a
  minion in play or a tier gem), the hero's spawn spells (`FRIENDLY_SPAWN_HERO` only for a hero entering the hero
  zone), `Card_Play_Bacon_Hero_SpellTable` (no reroll row) and the hero choice FSMs. In the data: no prefab named for
  a reroll or a hero swap in Battlegrounds (only `BaconFX_HeroSwap_DemonHunter`/`_QueenAzshara`, two heroes' powers).
  The glow most likely comes from the server with the new hero (a sub-spell or a spell of the new entity); no log
  with a reroll was at hand (the owner's log of 09.12 has none).
- A particle material whose main texture slot the client leaves empty says `white: true` (`tex` null): Unity samples
  its white texture, the colour is the tint alone; verify takes it as drawn.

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

### Shader programs (P2j)

`scene/shaders.json` gives the scene what it needs to repeat the client's shaders in WebGL. The shader of every pool
material has an entry built from `Shader.m_ParsedForm` (asset data). The shaders that `pipeline/hp_assets/scene/shaders.toml`
lists also carry a **formula**: what their DX11 programs compute, read once from the 37.2 programs and written in our
notation.

Sources and rules:

- The programs were disassembled in a temporary folder (system `d3dcompiler_47`), then deleted. Neither they nor any
  game code is in the repository or the pack.
- A formula is published only next to the SHA-256 of the DXBC programs it was read from.
- If a client ships other programs, the entry gets `stale` instead of `formula`, the build logs it, and the scene
  keeps its own reading until someone reads the programs again.

```json
shaders.json = { version: 1,
  clock: { name: "_ShaderTime", perSecond: 0.05, wrap: 65535, off: 1 },
  silhouette: { size: 256, plane, camera, sizes, steps: [ Step ] },
  read: [ "<name>" ], stale: [ "<name>" ], unused: [ "<name>" ], missing: [ "<name>" ],
  shaders: { "<name>": {
    source: "<bundle>:<name>",
    properties: [ { name, type: color|vector|float|range|texture|int, default, range?, dim? } ],
    tags: { "QUEUE": "Transparent", "Highlight": "true", … },      // the first subshader's
    passes: [ { name, lightMode, blend: { src, dst, srcA, dstA, op, opA }, colorMask, zWrite, zTest, cull } ],
    drawn: 0,                                // the pass URP draws: the first that draws colour
    code?: "why the client's code uses it",  // shaders no material names (the silhouette's)
    programs?: { vertex: "<sha256>", fragment: "<sha256>" },
    formula?: { used, keywords, vertex: [ "<line>" ], fragment: [ "<line>" ], notes: [ "<line>" ] },
    stale?: { why, read: { vertex, fragment } } } } }
```

Fields:

- **Blend.** Factors are Unity's names (`One`, `OneMinusSrcAlpha`, …). A state that reads a material property is
  `{prop, else}`; `colorMask` is the RGBA bits (15 = all).
- **`read`, `stale`.** The shaders with and without a current formula.
- **`unused`.** Formulas whose shader no material and no code step names.
- **`missing`.** Code shaders the object index lacks.

The notation is the one in `shaders.toml`:

| Term | Meaning |
|---|---|
| `tex(S, uv)` | samples slot S; the client adds `_GlobalMipBias` |
| `S_ST` | the slot's `scale.xy`, `offset.xy` |
| `uv0`, `uv1`, `vc` | mesh UV channels and vertex colour |
| `ambient` | the light probe's SH L0 colour, linear→sRGB |
| `light` | the main light's colour |
| `time` | `clock`: the client's ShaderTime service gives seconds / 20 |
| `out` | the fragment colour, before the pass's blend |

**Read in 37.2:**

- **`Hero/AddMultiply/AddMultiply`** — the frost ring, `GenFX_ShockwaveFrostNova`.
  - Formula: k = vc · 2·`_Intensity`, rgb lit by `_LightingBlend`.
    - out.rgb = saturate(t.rgb · `_Color`.rgb · k.rgb);
    - out.a = saturate(t.a · (`_Color`.a − t.a) · k.a).
  - Blend: One, OneMinusSrcAlpha.
  - Why the ring was paler and shorter than the game:
    - `_Intensity` counts twice;
    - the clip's `_Intensity` (1 → 0 in 0.5 s) is this very number, not a fade of the result;
    - the saturate keeps the bright texels at full blue while it falls.
- **`Hero/Additive/AdditivePower`** — a knocked-out hero's cracks, `FX_HeroCracks`.
  - Formula: out = (t · `_power`·`_Intensity` − `_Strength`) · 2·`_Color`.
    - No vertex colour, no saturate.
    - The 8-bit frame clamps out to [0, 1] before the blend SrcAlpha, One.
  - `_Strength` is a threshold. The clip `HeroCrackQuad_FadeIn` lowers it from 15.88 to 0 in 0.483 s, so the cracks
    grow from their brightest lines.
  - With k = 17.18 and 2·`_Color` = (0.059, 0.166, 1.255), the brightest texels clamp to white (the white core). The
    rest stays blue.
- **`Custom/Selection/Highlight`** — an outline. Let m = 1.2·`_Intensity`·mask.
  - Flare: f = `_FlareTex`.r at
    - u: `_TexCoordTwoWeight`'s mix of uv0 and uv1, × `_UflareScale`, + 0.05·T;
    - v: m·`_VflareScale` + `_VflareSpeed`·T, where T = time + `_Seed`.
  - Strength: x = `_FlareIntensity` · 2m(m + f·vc.r).
  - Colour: out.rgb = `_ColorIntensity` · (`_HiColor` · x² + `_Color` · (1 − x)).
  - Alpha: out.a = x · (1 + `_ColorAlphaWeight` · (vc.r − 1)).
  - Then out ·= `_Colorize`; blend SrcAlpha, OneMinusSrcAlpha.
  - The flare's v is the mask's own value, so its lines run outward from the card.
  - With time in seconds / 20, `_VflareSpeed` 4 moves them 0.2 a second.
- **Freeze's wipe**:
  - `Hero/Particle/Particle Additive + 1`: out = tex · vc · `_Color` · `_ColorMul`; the main texture's `_ST` is not
    applied.
  - `Hero/Particle/Particle Additive`: out = tex(`_ST`) · vc · 2·`_Color`.
  - Both blend SrcAlpha, One. Their second, glow pass is not drawn: URP draws the first of untagged passes.
  - `Custom/UnlitColor`: out = `_Color`; ZTest Always, ZWrite On.
- **The silhouette's shaders** (`code`):
  - `Custom/Unlit/Color/DarkGrey|Grey|LightGrey|White`: 0.25 / 0.5 / 0.75 / 1, ZTest Always.
  - `HighlightMultiSample`: four diagonal taps at ±`_MainTex_TexelSize` · `_BlurOffsets`, averaged.
  - `HighlightMultiSampleBlend`: that average, max with `_BlendTex`.
  - `HighlightMaskBlend`: saturate(1.2 · (blur(`_MainTex`) − blur(`_BlendTex`))).

**The silhouette** (`silhouette`, from HighlightRender's numbers). The outline's `_MainTex` is an R8 texture:

- **Size.** 256 px on the plane's longer side. The plane's bounds are taken with the actor's root at identity
  rotation and unit scale.
- **Camera.** The view is the inverse of TRS(plane position, plane rotation · Euler(90, 180, 0), (1, 1, −1)). Every
  step uses the same square orthographic projection, whatever the target's aspect.
- **Steps.** Ten steps, each into a cleared target at a share of the size:
  1. The enabled renderers of the actor's root whose shader has the `Highlight` tag (the `tags` above) are drawn
     dark grey, then grey (0.3 size; half height −0.2 and −0.25 × render size).
  2. Blurred together by max (blur 1.25).
  3. Light grey at 0.5 (−0.01), blurred in.
  4. Light grey at full size (+0.05), blurred in (blur 1).
  5. Blurred again (1.5).
  6. The white card at 0.92 size (half height +0.1 × clip size).
  7. Mask-blended (0.8): the white card is subtracted from the glow, so the mask holds the halo outside the card
     only.
- **Sizes.** Render and clip sizes are the HighlightRender's `m_SilouetteRenderSize` and `m_SilouetteClipSize`. The
  behaviour is exported since P2j; its `m_RootTransform` is a node path. When it is null (37.2: the golden minion),
  the client takes the plane's grandparent (`CardStateMgr`), or that node's parent when it has an `ActorStateMgr`:
  the actor's root.

**Freeze's wipe** (`effects.freeze`, a `RenderToTexture` behaviour on `Root/RenderTexture`, exported since P2j):

- The client draws `m_ObjectToRender` (`Root/Offscreen`) offscreen with its own orthographic camera:
  - centred on the behaviour's node plus `m_CameraOffset`, looking down;
  - the texture's top is +Z;
  - `m_Width` × `m_Height` = 13.96 × 7.33 world units;
  - near/far = `m_NearClip`/`m_FarClip` = −0.54 / 1.84;
  - the objects keep their offsets from the node.
- The target is 8-bit (`m_RenderTextureFormat` 0 = ARGB32, no HDR):
  - `m_Resolution` (350) on the longer side, 350 × 183 here;
  - cleared to `m_ClearColor` (0, 0, 0, 1) every frame.
- With `m_RenderMaterial` 0 (Custom), `m_RenderToObject` (`PlaySurface_FullUV_Alpha_FriendlySide`) keeps its own
  material (`GenFX_FrostAE_FrostNovaRender`):
  - its `_MainTex` becomes the texture (`m_ShaderTextureName` empty);
  - its render queue becomes 3000 + `m_RenderQueue`;
  - `m_Material` is not used.
- In the texture:
  - the ring (`Ring_mesh`, Particle Additive + 1 at `_ColorMul` 2) saturates to white;
  - the frost ground (`FrostGround_mesh`, shown at 0 s) covers the view;
  - the black disc (`WipeMask_mesh`) grows with the ring by `FX_FrostNovaWipeRoot`. It is opaque (drawn before the
    transparent queue), ZTest Always, ZWrite On, and stands 0.06 above the ground. By that data (not compared with
    the recording) it hides the frost inside it.
- The play surface adds the texture (Particle Additive + 1, `_Color` × 2). From 0.68 s the FSM sets its `_Color`
  every frame from `RenderPlaneAlpha`. The ring through it is the white band over Bob's row (61.27–61.7 s).
- What `RenderPlaneAlpha` does after 0.683 s (P2k; `particles.json` `effects.freeze`, all FSM data): `Action 3`
  holds the variable at its default (0.396, 0.561, 0.882, 0.502) for 2 s, then an `EaseColor` takes it to
  (0, 0, 0, 0.502) in 1 s (easeType 4, easeOutCubic): the op `{t: 2.683, op: "color", var: "RenderPlaneAlpha",
  from, to, time: 1, ease: 4}` (no curve: the ease formula). Alpha stays 0.502; with the additive blend black is
  nothing, so the surface fades out over 2.68–3.68 s. `State 2` waits 1.7 s and `DeathState` hides the surface at
  5.383 s. Between 0.683 and 2.683 s the surface shows the texture × that blue: the wipe's black disc has covered the
  frost in it by then (by the data; the video has no frost on the table after 61.7 s).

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

`clips.json` holds every clip and stays for the tools and players that read it. The same clips are also split
(review P4e m6: 3.1 MB parsed for four clips): one file holds the clips of one Animator's states, one the rest of an
instance's clips (legacy `Animation`s, behaviours, its FSMs). The effects of particles.json are instances of the group
`effects` (`"effects.<key>"`: the clips its nodes and its `effect:<key>|` FSMs play; the end-of-round stars,
`HeroExplode`, `FX_FrostNova*`). Read the file's name from `scene/clips/index.json`
(named by the manifest's `scene.clipFiles`), never build it: `index.json` = `{version, instances: {"<group>.<key>":
{file, sha256, clips}}, animators: {"<group>.<key>|<animator path>": {file, sha256, clips}}}` (the names come out
as `<group>.<key>_<animator path>.json` with `@`, `/`, spaces and brackets as `_`, for example
`scene/clips/boards.combat_Default_C_Board_Corners_BL_Corner.json`). A file is `{version, clips: {id: Clip}}`, each
clip as in clips.json. The combat board's corners: `animators["boards.combat|Default_C_Board/Corners/BL_Corner"]` and
the three others. Verify checks each file's sha256, that it holds the clips its index lists and that they equal
clips.json's, and that every Animator, instance and effect that plays clips has its entry with all of them (review
P2f m6, K3a m10); the summary adds `clipFiles`.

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
  constant, and every curve outside particles binds but ten of
  the gryphon's `Screech 1`, whose nodes were renamed (`verify.RENAMED`). A clip with no curves and no events is empty in
  the client (37.2: `AllyInPlay_Frozen`, `Hero_FadeIn`, `Hero_FadeOut`); `verify` lists them (`emptyClips`). A curve
  can have no keys, as the client stores it (37.2: one in `ENDTURN_NO_MORE_PLAYS`, one in `FX_WindFuryCurlsBurst`): it
  gives no value, the player skips it; `verify` counts them (`curvesWithoutKeys`).
- `fsms`: `{"<owner>|<node path>": FSM}`, owner `board:<name>`, `actor:<key>` or `spell:<key>`. FSM: `name`, `start`, `events`, `global`
  (event → state), `states` (`name`, `transitions`, `actions`: `action` (PlayMaker type, short name), `enabled`,
  `params`; `sequence: true` when PlayMaker runs the state's actions one after another, P2k), `variables` (defaults). Parameters are decoded by PlayMaker type, from the byte blob or the typed lists
  (`fsmBoolParams`, `fsmFloatParams`...): numbers, booleans as `true`/`false`, vectors, colours, events, enums
  (`easeType` indexes `easeTypes`, the iTween order), owner (`"owner"`), references to the owner's own nodes
  (`{node: path}`; for a board of several prefabs each part's FSMs resolve in that part), other objects
  (`"<bundle>:<name>"`: FX prefabs, sounds), clips
  (`{clip: id}`), variables (`{var, value}`). `{none: true}` is PlayMaker's "None": an optional parameter left unset
  (the variable flag without a name, e.g. `iTweenScaleTo.speed`); it is not a value. Other types keep `{type, raw}`; a
  parameter that does not decode is `{type, error}` and `verify` fails.

### verify

`hp_assets.verify` checks the section with the rest of the pack: every scene file is listed (the pack's "unlisted file"
rule covers `scene/`) and its sha256 matches; textures decode to their `w` x `h`, are lossy WebP exactly when they
carry `quality`, that `quality` is from 85, and a texture in a data slot (`export.data_slot`: outside `COLOR_SLOTS`, or
a (shader, slot) of `DATA_IN_COLOR_SLOTS`) is lossless (P2h, P2i); a `retexture` in place of a lossless texture is
lossless; each mesh binary fits its layout and its indices stay below `vcount` (its `.br`/`.gz` with the pack's
copies); every id a node, material, animation, FSM key, `attach` or a behaviour's `{material}` names exists; no reference
was left unresolved; sources are client objects only (`<bundle>:<name>` or the engine's built-in resources, never
`hsjson:`, `derived:`, `wiki:`, `mesh:`); a texture with `error`, a material with `missingTex`, an FSM parameter with
`error` or an `unsupported` clip fail. Animators: a controller that did not decode, a state's clip missing from
clips.json, a transition to an unknown state, a default state that is not one, a pose naming a node outside the
instance, a Mecanim clip with `error` or `unbound` fail; a `retexture` must name a pool texture with a file and a
texture the actor's materials use; an FSM parameter with an `error` fails, among them a reference to a GameObject or
component of the owner's own prefab outside the exported paths, which the build marks (it knows the object's type
and hierarchy; a sound or a material of the same bundle named like a node stays a label, review P2d m7);
`layout.code.leaderboard.tileActor` must name the actor whose `prefab` is `tilePrefab` (QA P2d Q8). The summary adds `sceneNodes`, `sceneMeshes`, `sceneMaterials`, `sceneTextures`,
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
node pipeline/tests/scene/smoke/shot.mjs D:\Hearthpulse\hs-assets\<build> <node_modules> tavern|combat|herochoice|place <out.png>
uv run --project pipeline python pipeline/tests/scene/smoke/synthetic_pack.py <empty folder>   # a synthetic pack
```

`pytest` runs it on the synthetic pack when `HP_SMOKE_NODE_MODULES` names the `node_modules` folder
(`tests/scene/test_scene_smoke.py`), and skips it otherwise.

### Particles (particles.json)

The particle effects of `[effects]` in `scene.toml` (46 in 37.2): attack impacts on minions and heroes by damage,
death, deathrattle, the divine shield breaking, the end-of-round stars to the hero, the attack lunge, summons, trigger,
buff, freeze, frozen, coins, triples, reborn, poison, windfury, taunt, a hero knocked out; and the tavern's own
animations (P2g): a minion leaving the board, the refresh's old and new row, a card coming into and leaving the hand,
the hero spawning in, with the spells the tavern actions cast (`supers`, "Tavern actions" below); the Deity
medallion's flash and appearance and the hero choice banner's haze (P2k, "scene.json" above). Built by
`hp_assets/scene/particles.py` with the rest of the scene; the numbers and choices are R5 (`research-particles.md` of
the task) and the prototype runtime that reads this form is `particles/proto/ps.js` there. Only asset data is read:
the typetrees of `ParticleSystem`, `ParticleSystemRenderer` and `TrailRenderer`, material properties, and the
serialized ShaderLab state of each particle shader (`Shader.m_ParsedForm`: Blend, ZWrite, ZTest, Cull, property
names; no shader program). Space is the scene's: Unity, left-handed, Y up; every position is relative to the effect
root, which the player places (an impact at the target, a death on the minion) like an actor root. The file is compact
JSON (37.2: 0.67 MB, 49 KB gzip).

```text
particles.json = { version: 1, sceneVersion, space: "unity", effects: { "<key>": Effect },
                   supers: { "<key>": Super } ("Tavern actions" below) }
Effect = { prefab, source, why, root (path of the prefab root), fsm: [keys of fsm.json], drivenBy (node of the FSM),
           play (the state t = 0 is), ops: [Op], states: [[state, t]], fsmEnd, waits, setup?: [setup op],
           stopEvent?, stopOps?: [Op], stopStates?, tail?, hold?, finish?,
           variants?: { name: { ops, states, end, waits, length, span, tail?, systems: [Run] } },
           runLength, length, span, transforms, systems: [System], materials: [ParticleMaterial], trailRenderers?,
           nodes?, animations?, behaviours?, lights? }
Run    = { playAt, end, stopAt?, hideAt?, playOn?, stopOn?, stopFrom?, visible, xf?, planes? } (a system in a variant,
           by index: its whole timing in that run; a missing field is none there and is not taken from the default
           run (no stopAt: nothing stops it in this run); only xf and planes are kept when the pose is the same:
           missing = the system's)
Op     = { t, op: play | stop | show | active | move | moveBy | scale | position | rotate | anim | addClip |
           material | float | color, node | var, state, children? (play, stop, show, active), visible? (show),
           by? ("code": a setup op the game's code does, not the FSM: an effect's include_inactive node),
           actor? (show: the client's ActorSetVisibility*, the card with what is on it), value? (active: on or off;
           material: a number, a colour [r, g, b, a] or {var, value}), to? ([x, y, z] with null = keep, {node} or
           {var, value}: a scale whose x, y and z read one FSM variable is {var, value}, uniform), everyFrame? (the
           op follows its variable every frame), space? (0 world, 1 local), time?, ease? (index into fsm.json
           easeTypes), name? and clip? (anim: the clip's name and its id when the node's own clips, a named clip or
           an earlier addClip give it: the clip is in the effect's file of scene/clips/; a clip found only by its
           name elsewhere in the pool, FBX `Take 001`, gives the state its length and no id; addClip: the name the
           clip gets on the target and its id), prop? and index? (material: the property, `_Intensity` or
           `_Color`, of material `index` of the node), keys? (float, AnimateFloat: [[t, v, in, out]] of the curve the
           variable `var` follows from the op's t, Hermite like a clip's keys), time?, speed?, calculation?,
           ignoreCurveOffset? (float, AnimateFloatV2: the curve stretched over `time` seconds, ÷ `speed`; how its
           value meets the variable's, PlayMaker's Calculation enum by number; its delay is in the op's t),
           from?, to?, time?, ease? (float, EaseFloat: from -> to over time with an iTween ease; its delay is in
           the op's t; color, EaseColor (P2k): the same for a colour variable, [r, g, b, a] each, `reverse` when
           set; ColorInterpolate and FloatInterpolate: the same ops with ease 21, linear, one for each step between
           two values. A `material` op whose `value` has the same `var` shows where the colour goes) }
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
  `Wait` (a `RandomWaitAction` its `m_MaxTime`), else its longest tween, ease or float curve (`AnimateFloat` until
  its last key, `AnimateFloatV2` its delay + its `time` (else its last key) / its `speed`, `EaseFloat` its delay +
  time; P2g), else the clip an `AnimationPlaythroughAction` or a `PlayAnimation` plays,
  taken from the `Animation` of the node it plays on (for the actor, `{var: "Actor"}`, the clip `scene.toml` names,
  or the one an `AddAnimationClip` gave it under that name); a sound's length is not known and counts 0. PlayMaker
  finishes a state when every action has: since P2g the float curves and `PlayAnimation` hold their state too, which
  moved two effects of K3a: `taunt` ends at 2.0 s (was 1.0; its systems keep their times) and `hero.death` enters
  State 3 at 0.5 s and State 4 at 2.17 s (was 0 and 0) and ends at 3.47 s (was 1.3): its explosion plays at 0.5 s. The chain follows
  FINISHED, or the event `branch` in `scene.toml` names for a state that tests the card; it stops at a state that waits
  for the game (`waits`), at one without transitions, or back at a state it ran (an idle loop). `setup` lists the ops of states that ran before t = 0 (no time: they
  ran to their end); their end values are in `transforms`, the pose at t = 0 (the divine shield: root scale 0 in the
  prefab, 1 after its birth states; container 0.92). An effect's `include_inactive` (P2k) names nodes off in the
  prefab that the game's code switches on before t = 0: each gives `setup` a first op `{op: "active", node, value:
  true, children: false, by: "code"}` (the hero choice banner's `BannerBacon`), so they are on in `transforms` and
  their systems play on awake. An effect's `code` names nodes the game's code plays as the effect starts, not its FSM:
  each gives every run a first op `{t: 0, op: "play", node, children: true, by: "code"}` (`std.quest.trigger`:
  `QuestController` plays `FX_Quest_Trigger` with each progress; its systems are not on awake).
- **Sequence states** (P2k): a state with `sequence` in fsm.json (PlayMaker's `isSequence`) runs its enabled actions
  one after another: each op's `t` adds the lengths of the actions before it (a Wait its time, a tween or ease its
  delay + time, a float curve or clip as above, anything else 0) and the state lasts their sum; a `Wait` with a
  `finishEvent` leaves the state where it ends. 37.2's one in an exported FSM is the Deity sigil's `HideText`. Other
  states run their actions at once, as above.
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
  `stopFrom: "end"`, when the run ends at a state without transitions: the spell is done; end of round, capped; not
  when the run waits for the game or comes back to a state it ran, the FSM goes on there) or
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
- **The actor.** Spells work on the card they are cast for: ops with `var` `Actor` (or `RootObject`, the actor's
  `RootObject`; `Highlight_Card_Plane`, its highlight) are that card. `show` with `actor: true` is the client's
  `ActorSetVisibility*` (the card with everything on it, `children`), `move`/`rotate`/`position` move it (`to` a
  vector, or `{var: "CenterPoint", value}`: the FSM's default stands for a point the code may set), `anim` plays one of
  its clips (`clip` is the id: the minion's `AllyInPlaySpawnReverse`, the hand card's `AllyInHandDeathFast`, or a
  clip the FSM gave it first by `addClip` `{name, clip}`: the refresh's `Bacon_MinionSwap_SpawnIn*` as `SpawnAnim`).
  `material` ops set a material value of a node (`{prop, index, value}`: `_Intensity` of the triple's glow, `value`
  `{var}` with `everyFrame` when a `float` op drives that variable: `{var, keys}` is an AnimateFloat curve from the op's
  `t`, `{var, from, to, time, ease}` an EaseFloat). The sold coin's scale is such a variable (`scale` `to` `{var:
  "CoinScale"}`, `everyFrame`): 0.4 → 1 → 0.4 over 0.29 s while it flies, not the variable's default 0.
- **What turns a node every frame** (P2k). Not the FSM: a `RotateOverTime` behaviour (in the effect's `behaviours`,
  fields kept). The bought and the sold coin (`coins.buy`, `coins.sell`): `Coin_mesh` rests at 102° about Z (the
  flat `BeardoCoin_mesh` on its edge) and carries `RotateOverTime` {`RotateSpeedX` 600, `RotateSpeedY` 100,
  `RotateSpeedZ` 100, `RandomStartX/Y/Z` 1}. The client's rule (code 37.2, in our words): when the node starts, for
  each axis whose `RandomStart*` is set, turn it once by a whole random number of degrees from 0 to 359, about its
  own −X, then +Y, then +Z, in that order; then every frame turn it, in its own axes, about −X by `RotateSpeedX`·dt,
  about +Y by `RotateSpeedY`·dt and about +Z by `RotateSpeedZ`·dt (degrees, in that order). So the coin tumbles
  fast about its own X (600°/s: 210° in its 0.35 s flight) and shows its face part of the time: round in the video.
  The random start differs per coin. Since P2k every exported `RotateOverTime` keeps its fields (scene.json too).

#### Tavern actions (P2g)

The tavern's buttons and drags are cards whose CardDef names a spell in `m_SubSpellEffectDefs` (the refresh also in
`m_PlayEffectDef`): a `SuperSpell`, or an `OverrideCustomSpawnSpell` for the cards it brings in. `particles.json`
`supers` (from `[supers]` of `scene.toml`) is each one read:

```text
supers = { "<key>": { prefab, source, class (SuperSpell | OverrideCustomSpawnSpell), cards: [card ids], why,
           start?, missile?, impact?, friendlyArea?, opponentArea?: Part, startDelay?: [min, max],
           customSpawn?: { prefab, effect } } }
Part   = { enabled, prefab (null: the part spawns nothing), effect (the key in `effects` that exports it),
           location? (the client's SpellLocation enum by number; its names are code), parentToLocation?,
           useSuperSpellLocation?, deathAfterAllMissiles?, spawnDelay?, gameDelay?, pathDuration?, centerHeight?:
           [min, max] seconds or units, ease? (iTween easeTypes index), targetHeightOffset? }
```

`impact` spawns on each target card, the area effects once on that side, `customSpawn` runs for each card the action
brings in; `gameDelay` holds the game's next step, `spawnDelay` the prefab. verify fails a part whose prefab is not
an exported effect. What each step of the replay plays, by the client's data (37.2):

| Step (HPR) | Super / spell | Effects (particles.json) | On the actor | Video |
|---|---|---|---|---|
| `Sell` | `supers.sell` (`TB_BaconShop_DragSell`) | `sell` on the minion (Death: the actor hidden at once, the coin burst `fx_coins` at its place, 1 s); `coins.sell` (Action: a coin mesh from world (−7.8, 0.5, −0.9) to (−7.8, 0.5, −8.1) in 0.3 s, linear, scale 0.4 → 1 → 0.4, tumbling by its `RotateOverTime` (P2k, above); no particle system plays: the FSM starts none) | hidden at t 0 (no flight to Bob: the drag is the player's hand, not an animation) | 34.9-35.4 (coins) |
| `Buy` | `supers.buy` (`TB_BaconShop_DragBuy`, `_Spell`) | `coins.buy` (the coin to (−7.8, 0.5, −0.9), tumbling by `RotateOverTime`, burst at 0.35 s); impact 0.25 s later without a prefab; the card leaving Bob's row: `summon.out` (spell table type 96, not confirmed for the buy), coming into the hand: `hand.summon.tier` | `summon.out`: clip `AllyInPlaySpawnReverse` at 0.4 s, hidden at 1.9 s; `hand.summon.tier`: shown, moved to its slot in 0.05 s | 34.06-34.4 (blue swirl on the minion, the card to the hand) |
| `Freeze` | `supers.freeze` (`TB_BaconShopLockAll_Button`) | `freeze` on both sides (area), impact game delay 0.5 s; each minion: `frozen` (the FROZEN tag's spell: mist) and Bob's tavern spell `spells.bob.spell.frozen` | the ice is the spell's mesh (`spells.frozen`), not a clip: `AllyInPlay_Frozen` is empty in 37.2 | 60.9-61.5 |
| `Refresh` | `supers.refresh.out`, `supers.refresh.in` (`TB_BaconShop_8p_Reroll_Button`) | `refresh.out` on each old minion (Death); `refresh.in` on each new one (Action, variants `2`, `3`: one of three clips at random, the default run is `1`; dust at 0.8 s) | old: clip `Bacon_MinionSwap_SpawnOut` (0.25 s: up 2.0 by 0.167 s, a turn about z) with a 0.3 s blend, hidden at 0.25 s (PlayAnimation holds the state until its clip ends); new: hidden, clip `Bacon_MinionSwap_SpawnIn` / `_01` / `_02`, shown | 659.383 -> 659.400 (10:59.4): the old row is gone in one frame, no lift (QA P2g Q3): the scene hides it at t 0 by the video, the data are the client's; the new grow from 659.43 |
| triple (`Buy` / `Play` that makes one) | `supers.triple.merge`, `supers.triple.spawn` | `triple.merge` (Death, variant `hand` for cards in the hand) on each copy; `triple.spawn` (Birth) on the golden card | each copy: moved to `CenterPoint` (world (−7.92, 4, −4.44)) in 0.3 s, turned to 0 in 0.2 s, glow `_Intensity` curves, hidden at 0.35 s (Goldenize); the golden card: hidden, set at `CenterPoint`, shown and moved to its slot in 0.35 s with the ScryLines | 168.7-169.5 (the golden card played, the Triple Reward) |
| `Upgrade` | none: the tier badge's FSM | `tier.badge` FSM `Action` (above) | the button card replaced (summon in / death spells of `Card_Play_GameModeButton_SpellTable`) | 21.6-23.0, 167.4-168.3 |
| game start | — | `hero.spawn` / `hero.spawn.opponent` (spell table 134 / 135: a glow quad while the actor is hidden) | clip `GameStart_HeroSocketIn_player` / `_opponent` (1.53 s, `clips.json` `named`): the hero from the middle into its socket | 7.6-9.0 (the card to the middle 7.8, a white-blue burst 7.9-8.2, the board at 9.0) |
| hero power used | the hero power's own CardDef spell (`BG20_HERO_301p` → `BaconFX_MutanusTheDevourer_Impact_Super`; per hero, not exported) | — | the hero power actor's clips `HeroPower_Used` (0.53 s) / `HeroPower_Restore` (in `actors.hero.power`) | not in the video (N'Zoth's power is passive) |

Not found in the data: the white-blue burst at the game start (no CardDef of the hero names a socket-in spell;
`BG_HeroSocket` and `BG_HeroDescend` are sounds), the large golden flash of the upgrade if it is not the button's
summon-in spell, which card's CardDef names the triple's supers (none of those read), and what picks the hero frame.
- **verify** (with the scene): the file and its sha256; every effect's nodes, clips and FSM keys exist; each system
  that plays and is drawn, in the default run and in every variant, has a material with a texture and a known blend
  state; particle and emitter meshes are in the pool; sub-emitters and collision planes resolve; a looping system that
  plays in a run has a stop there, or its effect `finish`es or `hold`s; `length`, `runLength`, `span`, `tail` and
  `end` of every run are finite; every prefab a `supers` part spawns is an exported effect. Summary: `effects`,
  `supers`, `particleSystems`, `particleTextures`, `particleTextureBytes`,
  `particleMeshes` (meshes of particles and emitters), `particlesBytes`.

Not exported or not confirmed: Toreth's shield, most finishers (docs/finishers.md), the gods' and other cards' effects, the hero powers'
own spells (one per hero power); noise is the data of Unity's own noise, which is not reproduced exactly (R5); the URP lit
`Particles/Simple Lit` rays of the impacts (`FX_wavedirectoinal1_new`, `_BaseMap` `GenFX_RaysDirectional_1`) are in
the data, R5 did not draw them (it found no texture then) and the video shows no dark rays: check against the video
before drawing them lit; `ExternalForces`, `Trigger`, `Lights`, `CustomData` modules (none on in 37.2) are listed in
`ignored`.

### The data of the fidelity list

What `docs/fidelity.md` ("Что выгрузить конвейером") asked the pipeline for, on top of the rest. Every key is new and
none of the old ones changed: a player without them draws as before, and the scene takes a pack without them. `spells`
are the meshes of a spell, the `effects` entry of the same name its particle systems (a badge of particles only has
just the effect). Sizes are the new textures and meshes, before compression.

| Asked | Keys | MB |
|---|---|---|
| Badges and marks of a minion: 4 the trigger's bolt, 212 Avenge, 298 Rally, 242 a Titan's gems, 131–133 magnetic, 235 a pair (table and hand), 80/81 taunt with stealth | `spells`: `trigger`, `avenge`, `rally`, `titan.pips`, `magnetic.left`, `magnetic.linked.left`, `magnetic.linked.right`, `pair`, `hand.pair`, `taunt.stealth`, `taunt.premium.stealth` | 1.2 with the rows below |
| Their particles, and 75 aura, 84 charge, 124 rush, 241 Titan, 288 Dark Gift, 268 a magnetic minion joining, 158 the hand's last card of a triple | `effects`: `aura`, `charge`, `rush`, `titan`, `titan.pips`, `titan.pips.used`, `dark.gift`, `magnetic.left`, `magnetic.linked.left`, `magnetic.linked.right`, `magnetic.play`, `avenge` (variant `trigger`), `rally`, `hand.triple.last`, `taunt.stealth`, `taunt.premium.stealth` | |
| A hero's marks: 8 taunt, 11 stealth, 15 spell damage, 32 windfury, 47 elusive | `spells`: `std.hero.taunt`, `std.hero.stealth`, `std.hero.windfury`, `std.hero.elusive`; `effects`: `std.hero.taunt`, `std.hero.spellpower` | |
| A weapon's marks: 13 immune, 34 deathrattle, 76 poisonous, 116 lifesteal, 160 spellburst | `spells`: `std.weapon.immune`, `std.weapon.deathrattle`, `std.weapon.poisonous`, `std.weapon.lifesteal`, `std.weapon.spellburst`; `effects`: the last three | |
| A locked secret (228) | `spells` and `effects` `std.secret.locked`; variants `hunter`, `paladin`, `rogue`, the default is the Mage's | |
| Legendary minions and spells of Battlegrounds (5, 115) | `cards.json` `elite` | 0.01 |
| A medium or large minion coming in: 24, 25, premium 54, 55 | `effects`: `summon.medium`, `summon.large`, `summon.medium.premium`, `summon.large.premium`; `clips.named.AllyInPlaySpawn_Med` (0.367 s, the fall of all four) | 0.37 with the rows below |
| A spell leaving the hand (1; 161 in Battlegrounds), a card burnt (60), a card drawn into a full hand (77) | `effects`: `std.hand.out.spell`; `std.hand.burn`, `.spell`, `.weapon`, `.location`; `std.hand.full`, `.spell`, `.weapon` (a location has the minion's) | |
| The grey dissolve of a dying minion | `scene.json` `namedMaterials."death.portrait"`: the material `effects.death` puts on the portrait, with the card's picture in it | |
| Attack impacts of the standard game | `layout.json` `attack.AttackSpellController`: damage 0–2 `hero.impact.small`, 3–5 `hero.impact`, 6–7 `hero.impact.large`, 8+ `hero.impact.mega` | 0 |
| Camera shake | the `CameraShaker` entry in `behaviours` of an effect (`impact*`, `hero.impact*`, `summon.medium`, `summon.large`...): `m_Amount` (units, xyz) times `m_IntensityCurve` over its time. `StartShake` starts it: a clip event (`AllyAttack_WorldImpact_AnimEvents`) or the FSM's `InvokeMethod` with its `delay` | 0 |
| Minion shake (`ShakeAllMinions...`, `ShakeMinionsAction`) | `spells."minion.shake"`: its controller's state `Minion Shake Blend Tree` has `blend`: `params` (`posx`, `posy`) and `clips` with each clip's place `at`: the direction by its axis, the strength by its length (0.1 small, 0.5 medium, 1 large) | 0.03 |
| Shader formulas (66, 88, 89, 113) | `shaders.json` `formula` of `Hero/Additive/Additive`, `Hero/Additive/AdditiveFresnelScroll`, `Hero/Self-Illumin_Diffuse`, `Custom/Card/UnlitTextureDualClass`, `Custom/Card/Unlit_2Texture2uv`, `Hero/Unlit/Unlit_2Texture2uv`, `Hero/FX_Wind_Diffuse`, `Hero/Particle/Particles_Transparent_ColorAsAlpha`, `Effects/FX_Transparent_ColorAsAlpha`, `FX/CommonFX` (the pass `drawn` of the two card frame shaders is now the coloured one, 1) | 0.02 |
| The reflection on the golden frames, the effects' smoke, a Death Knight's runes | `shaders.json` `formula` of `Hero/Diffuse/DiffuseReflection`, `Custom/Card/UnlitTextureReflection`, `Hero/Particle/Particles_Transparent`, `Hero/Unlit/Unlit_Transparent_Desaturate` | 0.01 |
| Spell damage of a minion (57), the fireflies over the Stormwind table (114) | `effects."std.spellpower"`, `effects."std.board.lightbugs"` (its places are the board's: root `STW`) | 0.01 |
| The gryphon in its nest (80), the flag and the sign that bend (79) | `boards.standard`: `animators` has the gryphon's controller (`Tail` loops, `Idle`, `Look`, `Clean`, `Screech`, `Snap`; the node is still `visible: false`). A skinned node has `bones` (indices of `transforms`), its mesh in `meshes` has `skin`: `bind` (a matrix per bone, column-major), `joints` and `weights` (four per vertex). A vertex is the sum of weight × the bone's matrix in the board × `bind` × the vertex; the node's own `m` is not used. The flag's loop is `STW_FlagIdleWind`, the sign's `STW_InnSignIdleSwing1` | 0.26 |
| Digits with an outline of any width and colour (111) | `fonts.numbers.outline`, `fonts."numbers.ru".outline` ("Digits atlas") | 0.1 |
| The Duos portal in the place of the deck (34) | `spells."duo.portal"` (its FSM has every state; `HealthObject`, `ArmorObject`, `CoinRoot`, the hourglasses are off until the code needs them); `effects`: `duo.portal` (at rest), `.blue`, `.green`, `.red`, `.vacuum` (stops with `stopOps`), `.swap`, `.grow`, `.shrink` | 0.93 with the rows below |
| A card and the portal: 250 can be passed, 253 goes in, 258 a card of the teammate comes out; a card or a minion sent by a spell; the teammate's board in view | `duo.hand.flow`, `duo.hand.arrive`, `duo.hand.warp`, `duo.minion.warp`, `duo.vignette` in `spells` and `effects`; `duo.hand.enter` in `spells` (an FSM alone: it moves the card to the portal at scale 0) and in `sounds.json` (the same event: the two sounds of that move) | |
| The leaderboard by teams (36) | `actors."leaderboard.team"`: `PlayerCard 1` and `2`, `TopTileBone`, `BottomTileBone`, one `XPBar` and `ArmorBar`; `PlayerLeaderboardDuosTeam` has the border colours | |
| The teammate's marks (123): 243 a ping, 245 a pair, 244 the last of a triple | `spells`: `duo.ping`, `.hero`, `.power`, `.hand`, `duo.pair`, `duo.pair.hand`; `effects`: `duo.triple`, `duo.triple.hand`. A ping is drawn by `sprites` of the instance: `sprite` (an id of `scene.json` `sprites`: `tex`, `rect` the quad round the node in its units, `uv` from the bottom left; null: the picture of the ping's kind goes there), `color`, `flip`, `sort`. `namedSprites`: `ping.bubble`, `.check`, `.exclamation`, `.question`, `.warp`, `.x` | |
| The coin of the mulligan (74) | `spells."mulligan.coin"`: `CoinSpawn1_edit`, `MulliganCoinDrop1_Edit` and `Drop2` (6 s, with their glow), `MulliganCoinDropGo2Card`, `Coin2Card`; `effects."mulligan.coin.card"` | |
| The rope at the end of a turn (78) | `spells."turn.timer"`, `effects."turn.timer"` (the sparks), `effects."turn.timer.end"` (the time is out); "The rope" below | 0.14 |
| The leaderboard's particles: the glow of the next opponent's tile, the motes of a tile appearing | `effects`: `leaderboard.tile.next`, `leaderboard.tile.motes`; Duos `leaderboard.team.next`, `leaderboard.team.motes` | 0.004 with the row below |
| A frozen hero's mist and shatter | `effects."std.hero.frozen"` (`stop`: `Death`, as `frozen` of a minion); the ice is `spells."std.hero.frozen"` | |
| The light lines of a hero card being played (`ScryColor`), the glow of an opponent's, the rays of a triple, the colours of the Duos portal | ops `color` and `float` of `std.hand.out.hero`, `std.hidden.out.hero`, `triple.merge`, `duo.portal*` | 0 |
| "Secret!" on a secret's banner | text `secret.bottom`, `secret.middle`, `secret.top` | 0.04 |
| Formulas of the rope (2), the Fatigue card's smoke, the gems and the dying minion's portrait | `shaders.json` `formula` of `Hero/MaskUV2PanUV1Alpha`, `Obsolete/Pegasus/DiffuseMaskUV2PanAlpha`, `Custom/FX/FX_SneakySmoke`, `Hero/Diffuse/DiffuseAlphaMaskScroller`, `Custom/Card/UnlitDesat` | 0.01 |
| Formulas of the glow round a reborn minion and its inner shards, the stealth's mist, the comets of immunity, the rings of silence, the leaderboard's health and armor bars | `shaders.json` `formula` of `Hero/AddMultiply/AddMultiplyFXRotation`, `Hero/Additive/AdditiveFresnelScrollInverse`, `Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll`, `Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision`, `Hero/Particle/Particle Additive Rotate UV`, `Custom/FX/FX_XPBar`, `Custom/BaconLeaderboardArmor` | 0.01 |
| The badges of the standard table that flash: Inspire, a weapon's, a location's and a hero power's trigger, Lifesteal | `spells` and `effects` `std.inspire`, `std.weapon.trigger`, `std.location.trigger`, `std.hero.power.trigger`; `effects."std.lifesteal"` (the badge was there): `ActionState` shows the badge and fires FX_StarBurst | 0.01 with the two rows below |
| A Demon Hunter's sigil coming and going off | `effects."std.sigil"` (smoke at 0.467 s), `effects."std.sigil.trigger"` (burst at 0.5 s, `FX_Smoke` at 0.833 s as the icon hides). The clips `Card_InPlay_Sigil_Spawn` and `Card_InPlay_Sigil_Shatter` are in `actors."std.sigil"` `animators`; its FSM plays them at 0 s and 0.5 s | |
| The coin of a hero power that costs coins | `spells."std.hero.power.coin"` (`Card_Play_HeroPower_CoinManaGem`) | |
| Places for a PC (7, 11 of the export list) | `transforms[].pc` {`p`, `r`, `s`} where a `TransformOverride` has another place for a PC than the prefab was saved with (`std.weapon`: `AttackObject`, `HealthObject`; ...). `p`, `r`, `s` stay as saved | 0 |

What stands while the tag holds and what only flashes is in the FSMs: the bolt of `trigger` and `avenge`, `RallyModel`,
the weapon's badges, the gems, `aura`, `titan`, `dark.gift`, `rush`'s motes and the magnetic lightning stand; `charge`,
`trigger`'s, `rally`'s and the weapon badges' FX_StarBurst flash once.

How long the clip `CardBurnUpFire` on `BurnCardQuad` goes in `std.hand.burn*` is the client's code (`CardBurn`): the effect has
no FSM, its entry in `behaviours` names the clip and the quad.

**The flash of a new tile** (`SpawnFX/Glow_plane`, clip `Bacon_TilePlayer_Spawn_glow`, 1.9 s) is an even turquoise
over the whole tile: the texture is filled, `_Color` × `_ColorMul` stays above 1 for about 1.5 s. In the solo game the
client plays it only for a tile hidden and then shown while the mulligan lasts (`PlayerLeaderboardTeam.SetRevealed`:
the FSM's `Unrevealed` hides the tile and turns its Animator on, `Reveal` shows it): the renderer and the Animator are
off in the prefab, so a tile that comes later, or stands when a replay opens, has no flash. The tile of a Duos team has
its Animator on (`animators[].enabled`): it flashes once whenever it is made. The motes (`leaderboard.*.motes`) are
started by `Unrevealed` too, on a tile that state has just hidden, and do not play by themselves: by the data the
client may well never show them.

**The rope** (`spells."turn.timer"`, the prefab `TurnTimer`, placed at `bones.TurnTimerBone`). The numbers are in its
behaviour `TurnTimer`; the motion after the first second is the client's code, not a clip.

- It appears when the turn has `m_RopeCapSeconds` (20) seconds left or fewer. The FSM's `Birth`
  shows the prefab at 0.01 s, the coil rolls out (`TurnTimer_SpiralUnwrap`, 0.717 s), the clip `TurnTimer_Wick_mat`
  (speed 2) writes `m_FuseXamountAnimation`: for the first second that value is the `_Xamount` of the wick (the node
  `joint1`) and of its shadow (`TurnTimer_ShadowQuad`). At 0.88 s `effects."turn.timer"` starts the sparks.
- Then both go evenly **by time** over the seconds left: the node `Sparks` from `SparksStartBone` to
  `SparksFinishBone`, `_Xamount` from `m_FuseMatValStart` (0.42) to `m_FuseMatValFinish` (-1.5). A player that opens the
  turn in the middle takes the place `finish + (start - finish) * left / whole`.
- The time is out: `Death`, `effects."turn.timer.end"`: the sparks stop, wick and shadow hide, the smoke `AfterSmoke`
  at the button, the camera shakes 0.6 for 0.7 s (action `MainCameraShakerAction` of the FSM).
- The turn was ended before: `Cancel`: the sparks stop, coil, wick and shadow hide, the fuse's sound fades in 0.4 s.
- Battlegrounds: the same rope without the smoke and the shake (`PlayTimeoutFx` is false), quieter, with a tick each
  second (sounds `turn.timer.*.bg`, `turn.timer.tick.bg`); `CountdownText` is its button's countdown, red
  (`m_CountdownTextColorRope`) in the last 20 s.

Not in the client's data: `Card_HeroWeapon_InPlay_Destruction` (the `Animation` of `Card_Play_Weapon_Death` names clips
that are null references: the game does not move the pieces either), and the rule that picks a medium or a large minion.

### Not exported

Timeline, shaders (the player recreates them by name, R3D section 6), UberText meshes, projected shadows, and
particle systems outside `[effects]` (Mecanim curves on particles are listed in `particleCurves`).

## The standard game (P2l)

The standard game (Standard, Wild, Arena: one table, one set of actors) shares the pack with Battlegrounds: the same
manifest, `art/`, scene pools and `text/`. What it adds, and where the player (P4r) finds it:

| Where | What |
|---|---|
| `manifest.standard` | the section below: the standard cards' files, counts and source |
| `standard/cards.json` | data of every card a standard game can show (names ru/en, type, class, cost, stats, rarity, set, art file) |
| `standard/text.<lang>.json` | their card text, `ru` and `en`, HearthstoneJSON's markup kept |
| `art/<file>.webp` | their portraits, in the common folder: `art.alias` and `art.missing` cover both modes |
| `scene/scene.json` | `boards.standard`; actors and spells `std.*`; `spellTables`, `cardFrames`, `rarityGems`, `cardBack` |
| `scene/layout.json` | bones of the standard table (big card, mulligan, fatigue card, weapon sockets, opponent's mana) |
| `scene/particles.json` | effects `std.*` |
| `text/<lang>/` | the standard UI's strings (end turn, Your Turn, mulligan, victory, defeat, Fatigue) |

Everything a Battlegrounds game uses stays as it was; the standard keys are new ones (`std.*`) or shared ones
(minions, hero power, keyword spells, damage, death, summon, attack, impacts, the end turn button, the choice
banner, Confirm, armor and health numbers).

### manifest.standard and standard/

```json
"standard": { "cards": { "file": "standard/cards.json", "sha256": "…", "count": 16753 },
              "text": { "ru": { "file": "standard/text.ru.json", "sha256": "…", "count": 14344 },
                        "en": { "file": "standard/text.en.json", "sha256": "…", "count": 14344 } },
              "source": "hsjson:258741", "types": ["MINION", "SPELL", "WEAPON", "HERO", "HERO_POWER", "LOCATION"],
              "excludedSets": ["LETTUCE", "BATTLEGROUNDS", "TB", "MISSIONS", "TUTORIAL", "CREDITS",
                               "TAVERNS_OF_TIME", "PET"],
              "sets": ["ALTERAC_VALLEY", "…"], "art": { "cards": 15908, "missing": 845 }, "board": "standard" }
```

- **Which cards.** Every HearthstoneJSON card (the version `cardsSource` names) of a type in `types` whose set is
  not in `excludedSets` and that is not a Battlegrounds card (`cards.is_battlegrounds`): every collectible card of
  every set (Wild and Arena reach back to the first) and every card those create (tokens, generated spells, hero
  powers, heroes a card turns the player into, hero skins). Enchantments never: the replay recorder does not write
  them. 37.2: 16 753 cards (7 463 minions, 5 087 spells, 1 880 heroes, 1 776 hero powers, 446 weapons, 101 locations;
  8 341 collectible) of 50 sets; 15 908 with art (11 052 files beside Battlegrounds' 3 162: 437 MB, 39.5 KB a file;
  82 from HearthstoneJSON), 845 without; text for 14 344.
- **`standard/cards.json`**: `{ "<cardId>": { "dbfId", "name": {"ru", "en"}, "type", "cost"?, "attack"?,
  "health"?, "durability"? (weapons; a location's is `health`), "armor"?, "rarity"? (`FREE`, `COMMON`, `RARE`,
  `EPIC`, `LEGENDARY`), "set"?, "cardClass"?, "classes"? (a multi-class card's, two or more), "mechanics"?,
  "races"?, "spellSchool"?, "collectible"?, "elite"? (legendary minion: the dragon), "techLevel"?, "art" } }`. A
  field is left out when HearthstoneJSON has none (0 stays: a 0-cost card has `"cost": 0`). `art` is the file in
  `art/` without `.webp` (`art.alias` already applied), `null` for a card without a picture.
- **`standard/text.<lang>.json`**: `{ "<cardId>": "<text>" }` for the cards with text, as HearthstoneJSON has it:
  `<b>`, `<i>`, `[x]`, `$N` (spell damage), `#N` (healing), `@` (the game's variants), `\n`. The player renders it as
  the golden cards' composer does (above, `renders.composed`).
- **Art.** The art step takes the Battlegrounds cards and these together: client portraits through CardDef,
  HearthstoneJSON for the cards the client has none for. A file shared by a Battlegrounds card and a standard card
  keeps the Battlegrounds card's name (`art.client_art(first=…)`), so the Battlegrounds files did not move. The
  player loads a card's portrait when the replay shows the card.
- **Whole-card renders** of standard cards are not in the pack: the hand and the big card are drawn from the
  scene's hand card actors with the portrait, the data and the text above, or taken from the site's CDN
  (`cdn.hearthpulse.net/api/card-image/<id>/{thumb,full}.webp`, ru; the decision of the card for the hand cards).
- verify: the files and their sha256, each card's type, names and `dbfId`, its `art` against `art.alias` /
  `art.missing` and the file; the text files name only cards of `standard/cards.json`. The art check covers the
  cards of both modes. The summary adds `standardCards` and `standardArt`.

### Card words (`standard.words`, P2w)

```json
"words": { "pattern": "standard/words/{lang}/{cardId}.webp", "unit": 220, "version": 1, "count": { "ru": 14977, "en": 14977 },
           "layout": { "ru": { "MINION": { "name": { "shape": [0, 0, 418, 66], "fill": [0, 66, 418, 66], "box": [1.9, 0.3],
                                                    "colour": [1, 1, 1, 1], "outline": [0.0392, 0.0304, 0.0215, 1] },
                                           "text": { "shape": [0, 132, 429, 191], "box": [1.95, 0.87], "colour": [0.1176, 0.0912, 0.0646, 1] },
                                           "size": [429, 323] }, "…": {} }, "en": {} } }
```

- **What.** For each card of a hand type (minion, spell, weapon, location, hero) and language, its name and text as
  the client writes them on the hand card (`std.hand.<type>`'s `NameUberText` and `PowersUberText`: font, size,
  outline, box), laid out as the golden cards' composer does, at `unit` texels a local unit of the `UberText`. Only
  whole words are written (L-B2): no font, no glyph atlas.
- **Masks, not colours.** A picture is three grey masks stacked (lossy WebP keeps grey at full resolution, colour at
  half): the name's glyphs with their outline (`name.shape`), the share of them that is fill (`name.fill`), the text
  (`text.shape`); rectangles in texels from the top left. The player paints them with `colour` and `outline`.
- **Where.** The name goes on the banner's curved strip (`…/NameBanner_mesh/…_CurvedText`, the mesh the client
  renders the name onto; its UVs span the name's box), flat on its `UberText` for the weapon, which has none; the
  text on a plane of its box at `PowersUberText`. A text the game changes (spell damage, a counter) is drawn by the
  player as before.
- **Build.** `python -m hp_assets.words --out …` (game closed, staging, verify, swap) or a step of the full build;
  pictures whose fonts, style, name and text are unchanged are not drawn again (`.cache/words/<lang>.json`). 37.2:
  29 954 pictures, 441 MB (~15 KB each), ~9 minutes on 32 cores.
- verify: the pattern, each language's layout, and as many pictures as `count` says.

### The standard table in scene.json

| Key | Client | Use |
|---|---|---|
| `boards.standard` | `STW` (`initial_base_qualityhigh_global-4059ef3d-prefab-0`) + `BoardStandardGame` (`DeckStates`, `WeaponSocketMgr`, `ManaCrystalMgr`, the mana counters, the DK's corpse counters, `Fatigue_DeckGlow`) | the table. The replay does not say which board a game had (Power.log neither: the server's `GameSetup` board is not logged), so `BOARD` 1, Stormwind; the census of P2l lists the other 35. The decks: `DeckStates/Deck_Full/75/50/25/Friendly_Deck_1` (`ZoneDeck.m_Thickness*`, the code shows one by the count) wear the card back's material (`CardBackDeckDisplay`, code). `ManaCrystalMgr`'s fields name the crystal of each mode (`m_ManaCrystalAssetTable`), the temporary crystal's material and the overloaded one's red texture (pool ids) |
| `actors."std.hero"` | `Card_Play_Hero` | the hero in play: portrait `Actor.m_portraitMesh`, attack gem (shown while it has attack), health gem; armor `spells.hero.armor`; damage `spells."std.hero.damage"`; frozen `spells."std.hero.frozen"` |
| `actors."hero.power"` | `Card_Play_HeroPower` | shared with Battlegrounds |
| `actors."std.weapon"`, `."std.weapon.premium"` | `Card_Play_Weapon(_Premium)` | `Zone_*_Weapon`: attack `Wep_Swords`, durability `Wep_SheildBroken`; sheath doors (`spells."std.weapon.sheathe"` / `unsheathe`) |
| `actors."std.location"`, `."std.location.premium"` | `Card_Play_Location(_Premium)` | a location in a `Zone_*_Play` slot; its doors open/closed by cooldown (code) |
| `actors."std.secret.<class>"` | `Card_Play_Secret_Mage/Hunter/Paladin/Rogue/Wanderer` | a secret round the portrait (`Zone_*_Secret`): mesh off until its FSM's Birth; Wanderer for every other class |
| `actors."std.quest"`, `."std.questline"`, `."std.sigil"` | `Card_Play_Quest`, `Card_Play_Questline`, `Card_Play_Sigil_DemonHunter` | quest (progress `x/y` on its UberText), questline, Demon Hunter sigil |
| `actors."std.mana"`, `."std.mana.lock"` | `Resource`, `Resource_Lock` | one mana crystal (row from `bones.ManaCrystalMgr`, at most `maxManaCrystalToDisplay` 10; the step is code); spent: dimmed (code); temporary: `ManaCrystalMgr` `m_tempManaCrystalMaterial`; overloaded: `redCrystalTexture` under a lock |
| `actors."std.card.hidden"` | `Card_Hidden` | a card back in the opponent's hand: `Actor.m_cardMesh` takes `cardBack`'s material |
| `actors."std.hand.minion|spell|weapon|location|hero"` (+ `.premium`) | `Card_Hand_Ally/Ability/Weapon/Location/Hero(_Premium)` | hand cards with the mana gem; frame by class (`cardFrame`, below), rarity gem (`rarityGems`), the legendary dragon (`m_eliteObject`, code), race plate, DK rune banner and the highlight (`CardStateMgr`) hidden until the code shows them |
| `actors."std.fatigue"` | `Card_Hand_Fatigue` | the Fatigue card at `bones.FatigueCardBone` (texts `fatigue.title`, `fatigue.text.<n>`) |
| `actors."std.turn"` | `TurnIndicator` | "Your Turn" (texts `turn.yours.bottom/middle/top`, three layers, the TurnStartManager prefab) |
| `actors."std.mulligan.x"` | `Mulligan_X_Mark` | the X over a card sent back |
| `actors."choice.banner"`, `."hero.choice.confirm"` | `Mulligan_Banner_Choose` (`BannerMulligan`), `MulliganManager/ConfirmButton` | the mulligan's banner (texts `mulligan.title`, `mulligan.subtitle`) and Confirm (`heroChoice.confirm`); the cards stand at `bones.StartingHandZone`, the Coin at `MulliganCoinPosition` (code) |
| `actors."std.victory"`, `."std.defeat"` | `VictoryTwoScoop`, `DefeatTwoScoop` | the end screens (texts `victory`, `defeat`); the hero goes to the screen's `HeroBone` |
| `actors."end.turn.button"` | `EndTurnButton` | shared: `MyTurnText` (`endTurn.end`, the prefab's black END TURN) and `WaitingText` (`endTurn.enemy`) |
| `spells."std.*"` | `Card_Play_Ally_SpellPower/Immune/Silence/Enrage/Dormant/Zzz/Lifesteal_Quick/Frenzy/Spellburst/Untargetable/BattleCry` | keyword spells of standard minions (`tag`), as the Battlegrounds ones |

- **`cardFrames`**: `{source, field: {kind: CardColorSwitcher list}, kinds: {minion|spell|hero|weapon|location:
  {classes: {NEUTRAL, DEATHKNIGHT, DEMONHUNTER, DRUID, HUNTER, MAGE, PALADIN, PRIEST, ROGUE, SHAMAN, WARLOCK,
  WARRIOR: texture id}, dualClass: {…}}}}`: the frame texture `CardColorSwitcher` gives a hand card by its type and
  HearthstoneJSON `cardClass`. A hand card actor's `cardFrame` = `{kind, replaces}`: `replaces` is the texture its
  prefab carries (one class's, Warlock in 37.2); swap it in every material of the actor for the card's class
  texture, as `retexture` does. The lists hold the textures by reference (`<name>.tif:<guid>`): each is found by
  its bundle container's GUID, as a portrait is (37.2: `Card_Inhand_Minion_DK.tif` is the object
  `Card_Inhand_Minion_DeathKnight`). A card of exactly two
  classes wears both of its `dualClass` pictures: the client takes the bits of the tag MULTIPLE_CLASSES from the lowest,
  that is by `TAG_CLASS` (Death Knight, Druid, Hunter, Mage, Paladin, Priest, Rogue, Shaman, Warlock, Warrior, Demon
  Hunter); the first is `_MainTex`, the left half, the second `_SecondTex`. `classes` of `standard/cards.json` is in
  that order; the tag CLASS (`cardClass`) is not asked once there are two. HearthstoneJSON's renders show some pairs the
  other way round (Voodoo Totem, Bitter End), they do not follow this client's code.
- **`rarityGems`**: `{COMMON, RARE, EPIC, LEGENDARY: material id}` for the rarity gem (`Actor.m_rarityGemMesh`):
  the four share the atlas `GenFX_RarityGems` and pick its cell by their `_MainTex` offset (0,0 / 0.5,0 / 0,0.5 /
  0.5,0.5; shader `Hero/Diffuse/DiffuseAlphaMaskScroller`); a
  `FREE` card shows none (the code hides `m_rarityFrameMesh`, a location shows `m_rarityNoGemMesh`).
- **`cardBack`**: `{prefab, source, why, fields}` of the default card back (`Card_Back_Default`, CARD_BACK 0: the
  replay does not record which back a player used): `fields.m_CardBackMaterial` = `{material: id}`,
  `m_CardBackTexture` = `{texture: id}` (pool ids: `export.MATERIAL_REFERENCES`, `TEXTURE_REFERENCES`). The hand
  card meshes carry the card back as their second material (`Actor.m_cardBackMatIdx` 1).
- **`spellTables`**: `{key: [{type, prefab}]}` of the standard actors' spell tables (`hand.minion`, `hand.spell`,
  `hand.weapon`, `hand.location`, `hand.hero`, `hidden`, `fatigue`, `hero`, `hero.power`, `weapon`, `location`,
  `secret`), as `spellTable` is for the minion: which prefab plays a spell type (summon in/out, death, damage) on
  that actor; the SpellType names are code.
- **Effects** (`particles.json`): `std.hand.summon[.spell|.weapon|.location|.hero]`, `std.hidden.summon` (a card
  into the hand), `std.hand.out[.weapon|.location|.hero]`, `std.hidden.out[.weapon|.hero]` (a card played from the
  hand), `std.weapon.summon[.opponent]`, `std.weapon.death` (variant `legendary`), `std.location.summon[.opponent]`,
  `std.location.death`, `std.secret.banner.<class>` (a secret revealed: `SecretSpellController.m_BannerDefs` by the
  hero's class), `std.hero.win` (the loser's is `hero.death`), `std.fatigue.death`, `std.hero.fatigue`,
  `std.mana.spawn`, `std.zzz` (`Card_Play_Ally_Zzz`: a minion asleep, `FX_Zzz` looping, `hold`: the scene stops it;
  since 2026-12-17, a pack built before has none). Damage, healing (`spells.damage` holds `HealSplat_mesh`), death, summon, attack and impacts are
  the shared ones. A card's own play effect (its CardDef's spells) is per card and not exported; the big card of a
  play is code (`bones.BigCardPosition`).
- **Text** (`text/<lang>/`): `endTurn.end`, `endTurn.enemy`, `turn.yours.bottom|middle|top`,
  `secret.bottom|middle|top` ("Secret!" on `std.secret.banner.<class>`: the nodes `Root/UberText/Bottom`, `Middle` and
  `Top` of the effect; a style's `uberText.section` may be `effects`, in particles.json), `victory`, `defeat`,
  `fatigue.title`, `fatigue.text.1` … `fatigue.text.30` (`GAMEPLAY_FATIGUE_TEXT` with its `{0}`: `source`
  `strings:<TAG>|<value>`), `mulligan.title`, `mulligan.subtitle`; the hero's health and armor are the shared
  `health.<n>` / `armor.<n>`, minion stats and costs the digits atlas.
- **The history column**: the section below.
- **The smoke render** draws the standard table (`standard`), the hand cards close up (`stdcards`) and the end
  screens (`stdvictory`, `stddefeat`): `node pipeline/tests/scene/smoke/shot.mjs <pack> <node_modules> standard
  <out.png>`.

### The history column

The tiles of the cards played at the left of the table. Actors `std.history.card` (a whole tile), `std.history.attack`
(a half one with a sword) and `std.history.trigger` (a half one with a lightning); `boards.standard` has the node
`BoardStandardGame/HistoryManager` with its two colliders and its behaviour, whose fields are the pictures of a tile
without a card's; `layout.bones.HistoryManager` is its world place; `layout.code.history` holds the numbers below;
`scene/history.json` the crop of each card. New files: 14 textures and meshes (60 KB) and `history.json` (1.1 MB, 184 KB
as Brotli). A pack built before has none of it.

**What a tile is.** `RootObject/Mesh` has two materials: 0 the frame, 1 the portrait.

| Event | Tile | Portrait |
|---|---|---|
| a card played, a hero power, a tradeable card traded, a card forged | whole | the card's |
| an attack of a minion or a hero | attack | the attacker's |
| a trigger; a secret going off | trigger | the card's |
| a fatigue draw | whole | `m_FatigueTexture` |
| cards burnt by a full hand | whole | `m_BurnedCardsTexture` |

- **Side.** The frame's `_Color` is (0.6509, 0.6705, 0.9843) for ours, (0.7137, 0.2, 0.1333) for the opponent's, times
  the board's `m_HistoryTileColor` (white on Stormwind). A fatigue or a burnt card tile is ours when the first card it
  touched is. The frame's mesh and picture are the same for every type and side.
- **A hidden card.** The opponent's secret shows `m_mageSecretTexture`, `m_hunterSecretTexture`,
  `m_paladinSecretTexture`, `m_rogueSecretTexture` by its class, `m_wandererSecretTexture` for a Dark Wanderer's, the
  Mage's for any other class; a card forged, shattered or prepared out of sight `m_forgeCardsTexture`,
  `m_shatterCardsTexture`, `m_prepareCardsTexture`. Any other hidden card has no tile. These pictures use the prefab's
  own portrait material (`default` in `history.json`).
- **The portrait** of a card: `Custom/HistoryTilePortrait`, unlit: colour = texture(uv') × vertex colour. `uv'` is the
  mesh's uv0 × (a, b) + (c, d), of the card's art:

  ```text
  history.json = { version: 1, sceneVersion, shader, default: Crops, cards: { "<cardId>": Crops },
                   art: { "<cardId>": "<cardId whose art/ file the crop is cut for, when it is not the card's>" },
                   signature: { "<cardId>": Crops of the signature portrait } }
  Crops = [a, b, c, d of the whole tile, a, b, c, d of the half one]
  ```

  A card not listed takes `default` with its own art: 1551 of 16753 have no material in their CardDef, 364 one cut for
  a picture the pack does not have. A golden card uses the same crop. A tile of a transformed card (a shifting card, a
  Corrupt one) comes twice: what it was, then what it is.

**Where the tiles stand** (world units, scale 1.1). The newest is on top, centred at (−15.05, 0.1719, −2.5809); the
column is 4.62 long (3.96 with an anomaly's medallion over it, its top 0.6727 lower). Going down from d = 0: a whole tile
stands at z = top − d, a half one at z = top − d + half its length; then d grows by the tile's length (0.5422 whole,
0.2750 half) and 0.15. The oldest tiles go at once, with no motion, while all lengths and the gaps between them are
over the column's: so at most 6 whole tiles or 11 half ones (5 with the medallion).

**Motion.** A new tile starts 20 units to the left of the top place, off the screen; it and every other tile move to
their new places together: position only, 1 s, easeOutExpo, each from where it is. No sound, no particles, no fade.
A tile comes when its block has ended (after the damage and the deaths of that play), the next one after it.

**What a replay cannot tell.** A play, an attack, a hero power, a fatigue and a burnt card are events of the log. For a
trigger the server says whether it belongs in the history (`ShowInHistory` of the block), and the client's log does not
write it: `BLOCK_START` has only `TriggerKeyword`. A secret always has a tile; a trigger with a keyword the player shows
(Deathrattle, a "whenever" bolt) mostly has one; an enchantment never. The rest is a guess.

**Not exported**: what the pointer over a tile opens (the card enlarged with the cards it touched, `History_Arrow` and
`History_Swords` between them, `history_event_mouseover`).

### Signature cards

Fidelity 26, client 37.2.2.260747. A signature card has its own full-height picture, its own frame and, but for the
oldest look, a text that goes away by itself. In the recording it is `premium: 3` of the entity (the PREMIUM tag: 1
golden, 2 diamond, 3 signature; `packages/hpr/src/types.ts`): no other field is needed.

`scene/signature.json` (listed as `scene.signature` of the manifest, optional) and the pictures `signature/<cardId>.webp`:

```text
{ version: 1, sceneVersion, pattern: "signature/{cardId}.webp", size: [512, 512],
  sizes: { "<cardId>": [w, h] of a picture of another size }, count: pictures,
  frames: { "<frame>": { hand: actor key, play?: actor key, shader, shadow: texture id, tint?, blend? } },
  cards: { "<cardId>": { frame, art?: "<cardId whose picture it is>", st?: [sx, sy, ox, oy], shadow?: null } } }
```

What a card does not name is its frame's; `st` is [1, 1, 0, 0] without one, `shadow: null` a picture without a shadow.

| Frame | Cards | Actor in the hand | Actor in play |
| --- | --- | --- | --- |
| 9 | 431 minions, the usual look | `std.hand.minion.signature` | `std.minion.signature` |
| 2 | 72 minions | `std.hand.minion.signature.26` | `std.minion.signature.26` |
| 1 | 21 minions, the oldest look | `std.hand.minion.signature.25` | `std.minion.signature.25` |
| 10 | 96 spells | `std.hand.spell.signature` | (none) |
| 12 | 16 weapons | `std.hand.weapon.signature` | `std.weapon.signature` |
| 13 | 6 locations | `std.hand.location.signature` | `std.location.signature` |
| 11 | 4 heroes | `std.hand.hero.signature` | `std.hero.signature` |
| 14 | 1 hero (Deathwing) | `std.hand.hero.signature.deathwing` | `std.hero.signature` |

The frame is the client's (`CARD.m_signatureFrameId` and the table `SIGNATURE_FRAME` of its card database). 647 standard
cards draw 588 pictures (a Core card and its first printing share one). 34 cards have a picture and no frame, 25 of them
hero skins: the client shows them golden, and so does a premium 3 card the file does not list.

**The picture** goes on the node `Actor.m_portraitMesh`, material `m_portraitMatIdx` (0; 1 for `std.weapon.signature` and
`std.hero.signature`), and on its child `Portrait_Mesh_BG` where there is one:
colour = texture(uv0 × st.xy + st.zw) × shadow(uv1), for the shader `Uber/UberGoldenCard`. Frame 1 is
`Custom/Card/Unlit_Portrait` with `tint` (`_SecondTint`) and `blend` (`_BlendIntensity`): its formula is in `shaders.json`.
The prefabs wear a stand-in picture until the code gives them the card's. A history tile of a signature card draws the
same picture, cut by `signature` of `history.json`.

**The frame** is material 0 of `RootObject/Mesh` in the hand, material `m_portraitFrameMatIdx` (1) of the portrait's mesh
in play: `Uber/UberCardBack`, an atlas with three moving layers of shine. Material 1 in the hand is the card's back,
material 2 (`m_premiumRibbon`) the class colour: `layout.json` `code.signature` has the colours by class (they are the
golden cards' as well, locations have their own) and how two classes share it. One of the four gems under
`RarityGem_Frame_Mesh` is on, by the rarity. No race plate but on frame 1: the race is a line of text over the card's
bottom edge. `spellTables` has the actors' own tables, `spells` the taunt shields (`taunt.signature`, `.25`, `.26`, each
with `.stealth`); every other keyword spell of the pack that a signature minion's table names is the usual one. That table
has no row for the quick poison (233), the Rally (298), the Titan's pips (242) and the golden summon (53): whether the
client then plays nothing or another table's spell was not found out. The pieces of a broken `taunt.signature` move by a clip in
Mecanim form on a legacy Animation component (`mecanim` in `clips.json`): Unity says it does not play such a clip there, so
whether the pieces fly in the client is to be seen on a video.

**The texts** are the actor's UberText behaviours (`m_nameTextMesh`, `m_powersTextMesh`, `m_raceTextMesh`, `m_multiRaceTextMesh`,
`m_costTextMesh`, `m_attackTextMesh`, `m_healthTextMesh`, `m_armorTextMesh`): Belwe with an outline for the name and the
numbers, white Franklin Gothic with a black outline for the text (the plain card's is dark and has none).

**The text comes and goes** (every frame but 1), by the FSM on `RootObject` of the hand's actor (`fsm.json`), whose events are
`Text_On` and `Text_Off` at once, `Text_Transition_On` and `Text_Transition_Off` in motion, and `..._NoPower` of the
first and the last two for a minion without text. Away, the name lies at the card's bottom edge (z −1.063), the
gradient under it is flat (`TextGradient` scale z 0.025), and the line, the text and the race are clear. To hide: they
fade in 0.1 s, the text sinks 0.18, and from 0.05 s the name slides down and the gradient folds in 0.15 s. To show: the
name slides up to z −0.240 in 0.15 s with the gradient, and the text and the line fade in over 0.15 s. By the client's
default setting ("dynamic") a card at rest in the player's own hand has no text; under the pointer it has it for 4 s and
then the text goes; an enlarged card (a card just played) opens with it and loses it after 4 s; in the mulligan it stays.
The recording holds neither the setting nor the pointer.

**Not exported**: the moving layers of the pictures (up to five a card: smoke, sparks, glints, pushed by flow maps), read as
`_Layer1_Tex` to `_Layer5_Tex` and `_MaskTex` of each card's own material, about 1750 textures and 15 to 20 MB more, with a
clock of their own (`UberShaderAnimation`). The pictures stand still. The diamond cards (premium 2: 3D scenes) are not
exported either.

## Sounds

An optional section: a pack without it plays silently, and `hp_assets.build` does not make it (a rebuild keeps
the live pack's section while its `sounds.json` is there). A separate step adds it
to a built pack (the scene must be in it, `scene/particles.json`):

```
uv run --project pipeline python -m hp_assets.sounds.build --out D:\Hearthpulse\hs-assets [--build 37.2.2.260747]
    [--cards bg|standard|all|none] [--cache <dir>] [--game D:\Hearthstone]
```

Like every step it runs with Hearthstone and Battle.net closed (exit 2), takes the `Hearthpulse.LocalCheck` mutex
(exit 3), works in `<out>/.<build>.staging/` (hard links of the live pack), runs verify and swaps in; exit 1 without a
pack or when verify fails. `--cards`: `bg` (default) the voices of the pack's `cards.json`, `standard` also the
Constructed cards of the sets in sounds.toml's `standard_sets` (this year's Standard; a rotation is an edit of that
list), `all` every Constructed card, `none` only the board's sounds. `--cache` defaults to `<out>/.cache` (`cardsounds-<build>.json`: the CardDefs'
sound paths, about 1 min to read once). A full run takes about 4 min.

### What the client has and what is read

The client's audio is about 1170 bundles (about 6 GB): AudioClips (FSB5 Vorbis inside, UnityPy decodes them to WAV),
the `SoundDef` behaviours that name them (by catalog GUID, with weights, volume and pitch), and the voice lines of
`enus` and `ruru` (the `ruru` catalog maps the same GUIDs, `baseGuid`, to its own clips). The step reads
(`hp_assets/sounds/reader.py`):

- **effects**: every effect of `scene/particles.json` whose source is a prefab: the PlayMaker actions of its FSMs that
  play audio (`AudioPlayAction`, `AudioPlayClipAction`, `AudioPlayRandomClipAction`, `AudioPlaythroughAction`,
  `AudioLoadAndPlayAction`: the clip, the asset path or the SoundDef they name), each at the
  time of its state on the effect's timeline (the driving FSM's states as particles.json has them, another FSM's
  from its start). An `AudioPlayClipAction` has a pitch of its own (`m_Pitch`), which multiplies the SoundDef's;
- **finishers**: the cues of the track `SoundTimelineTrack` in `scene/finishers/<name>.json` (their FSMs play no
  audio), each at its time: the event `finisher.<name>`;
- **playlists**: `[playlists]` of sounds.toml names the client's MusicConfig playlists: the event is one sound with
  every track of the playlist, `<event>.ambience` the background under it (`music.tavern`, `music.combat`);
- **`pipeline/hp_assets/sounds/sounds.toml`**: sources for events whose sound the game plays from code or no effect's FSM
  names (the attack's lunge and impacts, the divine shield's break, a sale's coins, the recruit and combat banners,
  the refresh, Your Turn, the end-turn flip, the mana crystals, the hero power, the places of a match, the secrets,
  the buttons). A source is `{bundle, prefab, node?}` (the SoundDefs of a prefab's hierarchy), `{scene, node?}` (the
  same for the prefab of a scene.json entry), `{scene, state, fsm?}` (what a state of its FSM plays), `{effect}`
  (another event's sounds as resolved so far) or `{card, kind?}`, with `delay` (s), `volume` and `pitch` (times the
  sound's own); a name the client lacks fails the step;
- **cards**: each CardDef's `m_PlayEffectDef`, `m_AttackEffectDef` and `m_DeathEffectDef` `m_SoundSpellPaths` (the
  voice and its underlay), per language (`en` the base catalog, `ru` the `ruru` one).

Each clip becomes one file, Ogg Opus, mono (the channels' mean), 48 kHz (resampled linearly if the clip is not),
libsndfile's compression level 0.85 (VBR, about 30 to 45 kbps). Opus decodes in Chrome, Edge, Firefox and WebKit
27; a browser that cannot decode Ogg Opus (older Safari) skips the clips in silence.

### Files

| Where | What |
|---|---|
| `sounds/<name>.<hash8>.ogg` | one clip; `<hash8>` of its bundle and path id (two clips of one name stay two files) |
| `sounds.json` | which sound plays for what (below) |
| `manifest.sounds` | `{file, sha256, encoding, count, bytes, events, cards: {lang: count}}` |

`sounds.json`:

```
{"version": 1, "encoding": {"codec": "opus", "container": "ogg", "channels": 1, "rate": 48000, "level": 0.85},
 "clips":  {"<id>": {"file": "sounds/<id>.ogg", "sha256": "…", "bytes": 5123, "seconds": 0.84,
                     "source": "<bundle>:<clip name>"}},
 "events": {"<event>": [<sound>, …]},
 "cards":  {"en": {"<cardId>": {"play": [<sound>, …], "attack": […], "death": […]}}, "ru": {…}},
 "limits": [{"limit": 1, "clips": {"<clip id>": 0.1}}]}
```

A sound is `{clips, weights?, volume, pitch?, delay?}`: one clip picked by `weights` (equal without them), at
`volume`, a playback rate picked in `pitch` [low, high], `delay` s after the event. Every sound of an event plays
(the impact and its debris, the banner and its flip). An event is an effect key of `particles.json` (`death`,
`summon`, `impact.large`, `std.weapon.summon`, …) or a board event of sounds.toml (`attack`, `attack.opponent`,
`hero.attack`, `turn.start`, `combat.start`, `refresh`, `hero.power`, `std.turn.start`, `std.turn.end`, `std.mana`).
Every clip's `source` names the client bundle and clip it came from.

`limits` are the client's playback limits (SoundConfig): a sound is not started while `limit` clips of its group are
playing. The number of a clip is a share of its length (0 to 1), not seconds: a playing clip counts until it has
played that share (0.2: its first fifth, 1: all of it).

verify checks the section when it is there: sounds.json's sha256, every clip inside `sounds/` as `.ogg` with its
sha256 and a source, every clip a sound names listed, and `count`. A clip UnityPy cannot decode is left out (its
sound keeps its other clips or goes).

A clip the pack already has (same source and encoding, sha256 as listed) keeps its file: a new encoding of the same
clip has other bytes. The scenario's own clips of a `ScenarioSpecificSoundDef` are not read, the default ones are: the
crowd's cheer 0.1 s after a middle, large and mega hit (a SpellState's delay is part of `delay`).

Events of sounds.toml by place: hits `hero.hit.*`, `hero.armor.*`, `divine.shield.*`, `taunt.break`, `frozen.break`;
Standard `std.mana.*`, `std.secret.*`, `std.location.*`, `std.sigil.*`, `std.victory.*`, `std.defeat.*`, `std.weapon.*`;
Battlegrounds `hero.choice.*`, `place.*`, `tavern.upgrade`; buttons `button.*`; the rope `turn.timer.start`,
`.fuse.loop`, `.stinger`, `.end`, and with `.bg` at Battlegrounds' volumes (`.start`, `.fuse.loop`, `.tick`,
`.tick.last`). Not in the client (empty SoundDefs): `Placement_1st` and `Placement_Win` Sound1 and Sound3,
`Placement_Lost` Sound1; the corpses' hit is `NullSilence`.

Build 37.2.2.260747 (`--cards standard`): 12002 clips, 168.8 MB, 188 events, the voices of 4083 of 8174 cards in each of
`en` and `ru`. Before the voices of Standard: 6048 clips, 78.7 MB; `all` would add about 460 MB (an estimate).

## Building and rebuilding after a patch

1. Close Hearthstone and Battle.net. With either running, `build` and `census` exit with code 2 and touch nothing.
   They check again after waiting for the mutex and every few seconds while reading the client; a game started
   mid-build also ends it with code 2, and the live pack stays as it was.
2. `uv run --project pipeline python -m hp_assets.build --game D:\Hearthstone --out D:\Hearthpulse\hs-assets
   --wiki-dir "D:\Hearthpulse\Hearthpulse Companion\src\Hearthpulse.App\Assets\BgKeywords"` (or set `HP_WIKI_DIR`; the
   folder and the pinned files are checked first, before the mutex wait). It waits for the `Hearthpulse.LocalCheck`
   mutex if another heavy job runs: a thread of its own waits without a timeout (since P2g; a wait cut into
   one-second slices lost its turn to whole waiters, QA P2g: 19 and 43 minutes), Ctrl+C still stops it; nested on
   the thread that holds it, it does not wait again (review P2g m6). **`build`, `census` and every `*.build` step
   take the mutex themselves: run them without a wrapper.** A script that holds it (`run-locked.ps1`, a wrapper of
   your own) is another process, so the step would wait for itself (the coordinator's P2i build waited 2 h). Since
   P2j (review P2i m3) a step whose parent process holds the mutex stops at once with exit code 3 and names it (the
   owner from `NtQueryMutant`, the parents from a process snapshot); a wait names its holder (process id and name)
   and is told again every 5 minutes; `--lock-timeout <minutes>` gives up after that long (exit code 3). `pytest`
   takes no mutex. The first build of a client build indexes about 2.8 GB of bundles and reads
   2.4 GB of portrait bundles; a second run of the same build rewrites nothing.
3. The build verifies the new pack before it replaces the live one; `python -m hp_assets.verify
   D:\Hearthpulse\hs-assets\<build>` checks it again. Windows cannot move a folder while a file in it is open: if a
   dev server or a browser holds one, the swap is retried for a few seconds, then undone (the live pack and
   `current.json` stay as they were) and the build ends with code 1 and a message; a pack left half way by an
   interrupted swap is put back by the next build.
4. The card renders are one step of the build. `uv run --project pipeline python -m hp_assets.renders.build --out
   D:\Hearthpulse\hs-assets` rebuilds only them in the pack `current.json` names (`--build` for another), the same
   way: staging, verify, swap. Like every step it runs only with the game and Battle.net closed (exit 2, also when
   one starts meanwhile) and holds the `Hearthpulse.LocalCheck` mutex; a missing pack is reported before the mutex is
   waited for. Of the client it reads, only when `cards.json` has golden minions, what the golden cards' text needs
   (`--game`, the text step's sources): `Strings/<locale>`, the two font bundles, the CAB index of `Data/Win`
   (`.cache/cabs-<build>.json`, built once) and the managed assemblies for the `FontDefinition` typetrees. At most 8 requests go out at once, each retried three times, a body over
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
   A golden card is drawn again unless both what it is drawn from and its file are the ones of the last draw
   (`.cache/renders/composed-<build>.json`: `{lang: {card: [digest, sha256 of the file]}}`; the digest covers
   `renders.golden.COMPOSE_VERSION`, the text constants, the three instances it is drawn from with their meshes,
   materials and textures, the fit, each font their `UberText`s name with its faces' bytes and the language's
   `FontDefinition` modifiers (size, line, outline; review P2f m8), the card's name, text, client race names, tier,
   stats and portrait). A build that drew a card and then failed (verify, the game, a busy swap) left the live pack's older
   file, whose sha256 differs, so the next build draws it again (review P2f M1). The first draw of all golden cards
   takes about 1 s a card and language.
5. The text pictures are the step after the renders. `uv run --project pipeline python -m hp_assets.text.build --out
   D:\Hearthpulse\hs-assets` rebuilds only them in the pack of the installed client's build, the same way (staging,
   verify, swap, exit 2 while the game or Battle.net runs, the mutex). It reads the client's `Strings/<locale>/*.txt`,
   the font bundles `essential_base_global-content-0` and `essential_base_<locale>-content-0` and the managed
   assemblies (for the `FontDefinition` fields), and the pack's own `scene/scene.json` and `cards.json`. A client string
   that is gone stops it with exit 1 and its name. A string is drawn in about 10 ms (lossless WebP, method 2), the
   whole section in under a minute; a rebuild rewrites nothing.
   The steps on their own and a new actor (review P2f m3): a style of `hp_assets/text` `STYLES` whose `UberText` the
   pack's scene does not have yet is left out by `text.build` and listed in `text.pending` (the log says so); the
   verify of a step reports it as `textPending`, not as a failure. So `scene.build` and `text.build` work in either
   order: after a change that adds an actor and its texts, run both (or the full build). A style neither drawn nor
   pending fails verify, and so does a pending one in `python -m hp_assets.verify` of the live pack (review P2f m7).
   The full build stops on a missing `UberText` (exit 1): its scene is new, so the node is really gone.
6. After a client patch read the build log for `layout.code comes from client …` (or `layoutCodeRecheck True` in
   `verify`): the layout rules from the client's code may have changed (`hp_assets/scene/layout.py`). A prefab or clip
   of `hp_assets/scene/scene.toml` that is gone stops the build with exit 1 and its name.
7. If a key's object moved or was renamed, the build stops with `ObjectNotFound` (bundle hashes alone may change: the
   family glob finds the object again): run `python -m hp_assets.census --out <folder> --report <folder>.md`, look at
   the contact sheets and update `pipeline/keys.toml`. A changed wiki image stops the build until its `wiki_sha256` is
   updated on purpose.

The pipeline opens client files read-only and only in the families it names (`census.FAMILIES`, `carddef_*`,
`cardtexture_*`, the bundles in `keys.toml`, the two font bundles and `Strings/` of the text step and the golden
cards).

## Clean room

The pipeline adapts the owner's own code (Manacost-Labs/extract-hs, Zulut30/buildbgframe; see
`pipeline/THIRD-PARTY-NOTICES.md`). The Joust sprites that buildbgframe downloads are not used; no code of Coliseum,
Joust, Firestone or HDT was read.

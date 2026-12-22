# Screens and the phase change (`src/screens/`)

What the game shows over the table, and the phase change around it: the hero choice of the first step, the offered
cards of a Discover (trinket, quest) with its banner and Hide, the end screen of the last step, the tables' corners
turning over, the end turn plate and the Recruit sign. Package P4e of
TASK-2026-12-05-web-replay-player. Reference: the owner's recording (`reference-video`, YouTube FaviTdnn5qE,
1920x1080, 60 fps), only for comparison; the pairs "game | player" are in the task's `shots-P4e/`.

| File | What |
|---|---|
| `objects.ts` | the screens' objects of a step's snapshot (`screenObjects`), their keys and roles, shader probes |
| `choreo.ts` | their tracks in the step's timeline (`choreoScreens`) |
| `timings.ts` | the times, each with its frames of the recording |
| `layout.ts` | places by the recording: pixels of 1920x1080 turned into world points under the game camera |
| `kit.ts` | the parts cut out of the pack's `scene` section (`SCREEN_ACTORS`, `SCREEN_SPELLS`); the corners' rigs, the files of their clips and their loading |
| `actors.ts` | the actors (`ScreenActor` for kind `screen`, `ChoiceActor` for kind `choice`) |
| `materials.ts` | shader families only the screens use (transparent unlit, desaturated Confirm, end frames) |
| `clips.ts` | sampling the client's clips (`clips.json`): Hermite keys, stepped tangents, Unity Euler angles |
| `text.ts` | pictures of strings drawn with the client's font (P2f, docs/assets.md "Text pictures") and their style's box |

## What is drawn

- **Hero choice** (`Choice` step with a `HERO` choice): the table darkened (0:02); each offered hero is
  `hero.choice` (`Bacon_Leaderboard_Hero`) with its frame, the purple name ribbon and the name, the armor shield, Reroll
  with its token and the number at its `CostText` (the armor's picture of it: the free reroll's green 0, P4i; with the
  file's `H` lines the price, white after a reroll, a slot without rerolls left with an empty plate, a reroll turning
  the slot into another hero and a locked hero's grey plate with the padlock in its ribbon's place: P4k, docs/scene.md
  "Rerolls and locked heroes"); the banner `Mulligan_Banner_Choose` (`BannerBacon`, the Timewarp and
  Deity medallions of the recording) with "Choose a Hero" and, under it, the lobby's minion types (the header's
  `summary.tribes`: the picture `minionTypesKey`, its keys upper-cased and sorted ordinal, at `CaptionText`, none while
  the pack lacks it); Confirm grey (`ButtonFloaty_Desaturate`) until the pick, blue
  after it. Places: heroes 966 ± 344 px at y 460, the banner's medallion at (710, 160), Confirm at (963, 852). The name
  on a skin's ribbon is its hero's (0:02: "N'Zoth"): the skin's `parent` in the pack's cards.json (P2f), else the id
  without `_SKIN_*` (wrong for 23 skins of 37.2); the word on Reroll fills its
  `UberText` box, which reaches under the token's coin: a word that would reach under it shrinks into the room right of
  it ("Заменить"; P4i). Every hero's armor from the start in the client's font (0:02: 12, 20, 15, 18; the hero the file
  shows its own, the others cards.json's `armor`, P2h; nothing while its picture loads; the pack's digits only for a
  pack without it; no shield at 0 or unknown). Nothing of the pick before it: at the pick the glow, the
  empty Reroll plates (0:06.4) and the blue Confirm. The stream's statistics overlay (tier, pick rate) is not the game's.
- **The Deity's medallion** (`screen:deity:L|O`, P4k): `hero.deity` at the secret zones, over our hero from the first
  turn and over the combat opponent's in a combat: by the file's sigils where it has them (P4l: dark turned over by
  `HeroPower_Used` / `HeroPower_Restore`, its progress popping up as "2/3"), else when the header has the lobby's Deity
  (`deityDbfId`; docs/scene.md).
- **After the pick** (the next step): the other heroes break up (`hero.choice.out` from 0.25 s: 7.85 s, P4k), the other heroes, the banner and Confirm go within 0.15 s (7.6-7.7 s), the
  picked hero comes down onto our hero's place while the table lights up.
- **Discover** (`Choice` step with `DISCOVER`, `TRINKET`, `QUEST`): the card renders in a row, centres 565 / 955 /
  1345 at y 512, each card 285 px wide (2:50.6), all with the green line of a card to pick; they show within 2 frames
  and grow (169.80 -> 169.93); at the pick the others stop glowing and what the pick gives (the hand card, the trinket
  in its socket) arrives. No darkening of the table (the recording has none). In the next step the others vanish
  within a frame, the picked card stays 0.27 s and is in the hand 0.1 s later (175.50 -> 175.9). The banner
  "Choose One" (`choice.banner`: `Mulligan_Banner_Choose` with the Constructed `BannerMulligan`, at the board's bone
  `ChoiceBanner`) shows with the cards; Hide (`choice.hide`: `MulliganButton`, its blue `GameObjectContainer`, at
  (565, 812)) a moment later (its word with the cards, the button 169.85 -> 170.0); both vanish with the others. The
  player's Hide / Show presses (175.15) are not in the file.
- **Recruit sign** (`phase.banner`: `BaconTurnIndicator/RootObject/Shop` at its prefab's root, (969, 518)): at the
  first tavern turn, the one the hero choice leaves into, it pops up as its FSM's `Popup` tweens it (scale 0 -> 1 in
  0.33 s, linear), whole as the table lights up (8.967), stays 0.3 s and shrinks away towards our row in 0.22 s (a
  fifth of its size and its words 12 px lower at 9.50, gone at 9.517; the FSM's `Hide` would take 0.33 s). Its strip
  is drawn, clear, from the first frame, so the shader warm-up links its program.
  Its name is the text picture `phase.recruit` drawn on the curved strip `Recruit_bottom_mesh` (the client's
  `RenderToTexture`: the picture centred in the style's box, which the strip's UVs span). The recording shows the sign
  there and once more after the last combat (14:41.3-14:43.0), which no step of the file stands for; never a Combat
  sign (the whole recording, scanned at 4 frames per second).
- **End turn plate** (`end.turn.button`: `EndTurnButton` at the board's bone `EndTurnButton`, (1557, 494)): its grey
  face up, where `ENDTURN_WAITING` ends (turned over about X, down 0.33), as the recording shows it in both phases;
  "Combat" (`endTurn.combat`, on `WaitingText`) in a combat from the middle of the table's turn (194.5 -> 195.2), no
  word in the tavern: the game shows the turn's timer there (0:10, 7:23.5), which the file does not hold.
- **End screen** (`End` step with a place): `BaconTwoScoop` by place (1st: the crown frame; the other winners, 2nd-4th
  or in Duos 2nd; the rest) at the pose its intro state ends in, our hero (the leaderboard's local row, named by the
  key: no card preview here) in `HeroBone`, "1st Place!!!" on the frame's stone; the table goes grey within 0.13 s,
  the frame grows in, then swords, wings and crown one after another (883.67-884.87). The rating is not in the file:
  its tray stays empty.
- **Corners of the tables** (both tables have them in the same place): one rig per corner draws both faces in every
  step, the combat face (`*_CombatPhase`) up in combat, the tavern face (`*_ShopPhase/NCE_GroundCorners_*`) else; the
  still tables leave them out. When the table turns, the combat table's Animators play `*_FlipToCombat` (1 s: the
  corner rises to y 2.57, turns 180° about X, the combat face comes on at 0.433 s and the tavern face goes at 0.517 s,
  it lands; it runs on into the combat's next step, lane `tail`) or `*_FlipToShop` (1-1.267 s, back; it lengthens the
  `TurnStart`); until the middle of the table's turn the corners stand as the step before left them. While a corner is
  up in the air, the tavern face lies in its place 0.02 lower, so the frame's cut-out under it never shows the room
  behind the table (QA Q8, the coordinator's decision: the recording's boards are skins whose corners do not lift).
  Why the tavern face: the tavern table's corner FSM hides its own corner on COMBAT and shows it again
  1.483 s after SHOP, when the combat table's corner has turned back (fsm.json `board:tavern|…/Corners/*_Corner`).
  The clips come from the Animators' own files when the pack's clip index lists them (`scene.clipFiles` →
  `scene/clips/index.json`, `animators["boards.combat|<Animator path>"]`), else from `clips.json`, fetched after the
  scene starts; until they arrive, or if they fail (`missing-art` with `clips:`),
  the corners stand in the pose their state ends in.

- **Hero card under the cursor** (`screen:preview`, P4f; not part of any step's scene: `previewObject` builds it from
  the hero pointed at and `view.draw` draws it over the state): `hero.choice` (`Bacon_Leaderboard_Hero`, the card a
  leaderboard tile pops out, docs/assets.md) with its frame, the name ribbon with the hero's name (the game's strip
  carries the player's name, 9:54: the file has none), its health gem (`HealthObject`, the choice hides it) over the
  frame's corner with `health.<n>`, the armor shield with `armor.<n>` while there is armor. No card without the actor.
  Placed by the recording (`PREVIEW`): tile 4 at (315, 485), the card's arch 245 px wide over x 435-680.

## Points of attachment in the scene's shared files

| File | Line |
|---|---|
| `model.ts` | `ObjKind` `'screen'` |
| `hit.ts` | `FOOTPRINT.screen` (an offered hero's portrait) |
| `snapshot.ts` | `screenObjects(frame, blank, put, ctx.duos === true)` in place of the old choice block; `...screenProbes(blank, at)`; `FrameContext.duos` (the header's mode, from `frameContexts`) |
| `choreo.ts` | `choreoScreens(b, step)` after the step's own action; the old `case 'Choice'` removed |
| `render/actors.ts` | `ActorContext.actor`, `.text` and `.heroOf`; `createActor` asks `ctx.actor` first |
| `render/view.ts` | the darkening under offered cards removed (the recording shows none; screens darken their own) |
| `render/kit.ts` | `Kit.screens`; `TemplateName` `'screens'`; `disposeKit` frees its geometry |
| `render/needs.ts` | `templatesOf` of a `screen` object: `['screens']` |
| `render/section.ts` | `ensure(['screens'])` builds `kit.screens = screenKit(...)`; both still tables without the corners the rigs draw |
| `render/view.ts` | `draw(…, over)`: the hero card under the cursor drawn over the state |
| `scene.ts` | `previewHero` and `previewObject` (the card of the hero pointed at); `ctx.actor: screenActor`, `ctx.text` from `textPicture` (kept per key), `ctx.heroOf` (`skinHero`: a skin's `parent` in cards.json), the corners' clips loaded |

## Not from the data

- Places of the screens on the table are the recording's (the client's code places them).
- The glow of a hero or card to pick is ours (the client draws a silhouette effect); its colour is
  `GenFX_HighlightGreen`'s.
- A word faces the camera at its node: laid flat where its node stands up (the button words, as the recording shows
  them). The styles' `plane` (P2f) agrees for every string but 37.2's `hideButton` (`xz`, though its node lies flat), so
  the node's transform decides.
- The Recruit sign's rays (`YourTurn_glow`) are faint beside the recording's glow in a pack without the formula of
  `AddMultiplyFXRotation`; with it they are brighter (not measured against the recording). The blur
  and vignette its FSM asks for (`BlurVignetteAction`) are not drawn.
- The corners' turn on the default tables: the recording plays every combat on board skins, so the clips are not
  checked against it; the tavern face is the FSM's reading above.
- Timings of the end screen's 2nd-8th frames and of a trinket or quest choice: the 1st place's and the Discover's
  (не сверено).

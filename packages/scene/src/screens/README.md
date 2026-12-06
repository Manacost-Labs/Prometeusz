# Screens and the phase change (`src/screens/`)

What the game shows over the table, and the tables' corners turning over: the hero choice of the first step, the
offered cards of a Discover (trinket, quest), the end screen of the last step. Package P4e of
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
| `text.ts` | pictures of strings drawn with the client's font (P2f, docs/assets.md "Text pictures") |

## What is drawn

- **Hero choice** (`Choice` step with a `HERO` choice): the table darkened (0:02); each offered hero is
  `hero.choice` (`Bacon_Leaderboard_Hero`) with its frame, the purple name ribbon and the name, the armor shield, Reroll
  with its token (no price: the file has none); the banner `Mulligan_Banner_Choose` (`BannerBacon`, the Timewarp and
  Deity medallions of the recording) with "Choose a Hero"; Confirm grey (`ButtonFloaty_Desaturate`) until the pick, blue
  after it. Places: heroes 966 ± 344 px at y 460, the banner's medallion at (710, 160), Confirm at (963, 852). The name
  on a skin's ribbon is its hero's (`heroName.<id without _SKIN_*>`, 0:02: "N'Zoth"); the word on Reroll fills its
  `UberText` box, which reaches under the token's coin: the token is drawn over it, as the client's depth does.
  Only what the file holds, and nothing of the pick before it: the options; at the pick the glow, the armor's number of
  the hero the file shows (the other heroes' armor is not in the file: `armor` -1, a shield without a number), the
  empty Reroll plates (0:06.4) and the blue Confirm. The stream's statistics overlay (tier, pick rate) is not the game's.
- **After the pick** (the next step): the other heroes, the banner and Confirm go within 0.15 s (7.6-7.7 s), the
  picked hero comes down onto our hero's place while the table lights up.
- **Discover** (`Choice` step with `DISCOVER`, `TRINKET`, `QUEST`): the card renders in a row, centres 565 / 955 /
  1345 at y 512, each card 285 px wide (2:50.6), all with the green line of a card to pick; they show within 2 frames
  and grow (169.80 -> 169.93); at the pick the others stop glowing and what the pick gives (the hand card, the trinket
  in its socket) arrives. No darkening of the table (the recording has none). In the next step the others vanish
  within a frame, the picked card stays 0.27 s and is in the hand 0.1 s later (175.50 -> 175.9). The "Choose One"
  banner and the Hide button are not in the pack.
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
  `TurnStart`). Why the tavern face: the tavern table's corner FSM hides its own corner on COMBAT and shows it again
  1.483 s after SHOP, when the combat table's corner has turned back (fsm.json `board:tavern|…/Corners/*_Corner`).
  The clips come from the Animators' own files when the pack's clip index lists them (`scene.clipFiles` →
  `scene/clips/index.json`, `animators["boards.combat|<Animator path>"]`), else from `clips.json`, fetched after the
  scene starts; until they arrive, or if they fail (`missing-art` with `clips:`),
  the corners stand in the pose their state ends in.

## Points of attachment in the scene's shared files

| File | Line |
|---|---|
| `model.ts` | `ObjKind` `'screen'` |
| `hit.ts` | `FOOTPRINT.screen` (an offered hero's portrait) |
| `snapshot.ts` | `screenObjects(frame, blank, put, ctx.duos === true)` in place of the old choice block; `...screenProbes(blank, at)`; `FrameContext.duos` (the header's mode, from `frameContexts`) |
| `choreo.ts` | `choreoScreens(b, step)` after the step's own action; the old `case 'Choice'` removed |
| `render/actors.ts` | `ActorContext.actor` and `.text`; `createActor` asks `ctx.actor` first |
| `render/view.ts` | the darkening under offered cards removed (the recording shows none; screens darken their own) |
| `render/kit.ts` | `Kit.screens`; `TemplateName` `'screens'`; `disposeKit` frees its geometry |
| `render/needs.ts` | `templatesOf` of a `screen` object: `['screens']` |
| `render/section.ts` | `ensure(['screens'])` builds `kit.screens = screenKit(...)`; both still tables without the corners the rigs draw |
| `scene.ts` | `ctx.actor: screenActor`, `ctx.text` from `textPicture` (kept per key), the corners' clips loaded |

## Not from the data

- Places of the screens on the table are the recording's (the client's code places them).
- The glow of a hero or card to pick is ours (the client draws a silhouette effect); its colour is
  `GenFX_HighlightGreen`'s.
- A pack without the text styles' `plane` (P2f) lays a word whose node stands up flat on the table, as the recording
  shows the button words.
- The corners' turn on the default tables: the recording plays every combat on board skins, so the clips are not
  checked against it; the tavern face is the FSM's reading above.
- Timings of the end screen's 2nd-8th frames and of a trinket or quest choice: the 1st place's and the Discover's
  (не сверено).

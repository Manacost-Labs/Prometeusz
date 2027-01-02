# `@hearthpulse/scene`: the Battlegrounds table in 3D

`packages/scene` draws a replay's steps the way the game draws them: the client's own meshes, materials, textures and
camera (three.js), with each step animated on a deterministic timeline. It implements the contract "Сцена" of
`TASK-2026-12-05-web-replay-player`; the player shell (`@hearthpulse/player`) owns the page, controls and states.

## API

```ts
import { createScene } from '@hearthpulse/scene';

const scene = await createScene(canvas, {
  pack: { baseUrl: '/replay-assets/37.2.0.258741/', manifest },   // manifest.json of the asset pack
  replay,                                                          // parseHpr(text).replay
  lang: 'ru', reducedMotion: false, marks: false,
  cards,                                                           // optional: cards.json already loaded
  strings: { partner: t('Player.Scene.Partner') },                 // optional: words the scene draws
});
scene.resize(width, height, devicePixelRatio);
await scene.show(0, { animate: false, speed: 1 });
await scene.show(1, { animate: true, speed: 2 });   // resolves when the step's animation ends
```

- `createScene` rejects with `PackError` when what the scene needs cannot be read: the manifest is not an object or
  names a file outside the pack, `cards.json` does not load, is not JSON or not an object, the `scene` section (or the
  R3D export) does not load, has broken mesh bytes or no minion template or tavern board, or a texture of the tables
  and actors fails (also one that failed while the first step's art was still loading). It rejects with a plain
  `Error('webgl-unavailable')` when the browser has no WebGL or the renderer cannot be made. The player shows its error
  state. Before resolving it waits (at most 2.5 s) for the first step's portraits and every fixed texture, and compiles
  every shader program, side by side (`renderer.compileAsync`, KHR_parallel_shader_compile: the page does not wait for
  the driver program by program; a replay's open on the e2e's software GL went from ≈ 3.3 s to ≈ 1.45 s, ≈ 1.0 s on a
  GPU either way). Every exit by error frees what was made.
- **The canvas after a rejection and after `dispose()`.** A rejected `createScene` frees everything it made but keeps
  the canvas's WebGL context: the same canvas can be passed to `createScene` again ("Повторить"). `dispose()` of a
  scene that was created loses the context: the next `createScene` goes to a new canvas.
- **Deadlines of the scene's own downloads** (`src/fetch.ts`): `cards.json`, the `scene` section, its FSM and meshes,
  the R3D export, the pack's models and `numbers.fnt` each get the response headers within 10 s and never wait more
  than 10 s for the next byte; past either the download is aborted. At most 6 of them run at once, and a download's
  clock starts when it runs, so a slow but live server (HTTP/1.1, 6 connections per host) is not cut off. What a
  download past its deadline means:
  - the `scene` section, its meshes, the R3D export, `cards.json`: `createScene` rejects with `PackError`;
  - the section's FSM: the keyword spells show all their renderers (no idle pose);
  - the pack's models (keyword spells while the pack has no `scene` section): those spells are not drawn;
  - `numbers.fnt`, or the atlas picture not there within 20 s: the canvas atlas, as a missing atlas does.
- **The meshes as one file** (`scene.meshPack`, `useMeshPack` in `src/fetch.ts`): with it in the manifest a mesh is a
  slice of the one file. On HTTPS the player starts the advertised gzip copy alongside the scene description when
  the browser can decode and verify it. It bounds inflation by the indexed size and checks the SHA-256 of the original.
  A missing or invalid copy falls back to the original binary once. The embedded HTTP server can serve its local
  binary directly. A failed or short binary sends its meshes to their own requests. The page keeps the loaded pack
  for the next replay. On a 50 Mbit link with 40 ms of latency the first picture came 1.2 s
  (Battlegrounds, 3.9 to 2.6 s) and 2.1 s (Constructed, 5.8 to 3.7 s) sooner.
- When the HTTPS proxy interrupts a scene, state machine or portrait JSON response, the player tries the
  advertised static gzip copy before falling back to the kit's regular read. It checks the uncompressed length
  against the 32 MiB ceiling and checks the content against the section hash. Local packs use the normal read.
- While reduced motion is enabled, idle loading skips textures used only by particles. Turning motion back on
  starts those requests, and an animated step can still wait for its textures. A texture shared with the board or
  a card remains available in either mode.
- Required and optional: only the manifest, `cards.json`, the tables and their textures are required. A required
  texture failing after `createScene` resolved emits `pack-error` (one that failed before anyone subscribed goes to the
  first subscriber); an optional picture (the pack's `images`: the gold
  coin, the armor icon, the damage splat image) failing is silent and the scene goes on without it; a card portrait or
  render failing gives the stand-in and `missing-art`, never an error.
- `show(i, { animate })`: a running animation is first brought to its end; `animate: false` (or `reducedMotion`)
  shows `snapshot(i)` at once; `animate: true` plays the timeline of step `i` from the snapshot of step `i - 1`.
- **Portrait**: `resize(width, height, dpr, visible)` with `visible` below 1 lets a canvas taller than 16:9 cut the
  frame's sides off, down to that share of its width in the middle (`fit` in `src/render/view.ts`: the viewport is wider
  than the canvas, its x negative, so hits, outlines and marks need nothing of their own). The player passes 0.78. What
  the game places past it closes in (`SceneSteps.setVisible`): a Discover of five cards stands closer together
  (`discoverAt`), a card passed in Duos flies to the partner's badge at 93 % of the canvas (`src/duos.ts`). The rest of
  the table lies inside 0.78 as it is (`test/portrait.test.ts`: every step of the fixtures, still and moving).
- `durationOf(i)`: milliseconds at x1 (the speed divides it).
- `cardAt(cssX, cssY)`: `{ cardId, left, top, width, height, hero }` — the card under a point of the canvas and its outline
  in CSS px of the canvas, for the full-card preview beside the object (design.md §П5): minions, heroes, hero powers,
  Bob, hand, choice, tavern spells, trinkets, leaderboard heroes (not the tavern buttons); the golden card's id for a
  golden minion; null outside the 16:9 frame or on an empty spot. The outline is each object's footprint on the table
  (`src/hit.ts`, sizes from the client meshes) through the game camera; the object nearest the camera wins. `hero`: a
  hero card (a hero, a leaderboard tile, an offered hero of the hero choice, Bob), never a render: the pack has none
  and the CDN's is the Constructed card (P4s); the scene draws the card of a hero or a tile itself (next), of the others none.
  A Constructed hand card whose cost differs from the printed one also answers `cost` (`value`, `tone`, `type`,
  `premium`), and `statArt` a picture of the client's mana gem (`gemPicture`: the hand's mesh drawn once off the screen): the preview
  lays it with the live number over the render's gem.
- `previewHero({ x, y } | null)`: the hero card of the hero under a point of the canvas (a leaderboard tile, our hero,
  the opponent's), drawn by the scene as the game pops it out under the cursor (recording 9:54): `Bacon_Leaderboard_Hero`
  with its frame, the name ribbon (the hero's name: the game writes the player's, which the file does not hold), the
  health gem and the armor shield with their numbers in the client's font, right of the object (`PREVIEW`,
  `src/screens/layout.ts`: the arch's stone 230 px wide, 212 px from a tile's right edge as in the recording, clear of the hero power for a hero on
  the table), kept inside the frame; it follows the hero while it moves. It comes in and goes out as the player's
  other previews (120 ms, from x0.9; at once under reduced motion), once the pictures of its words have loaded (300 ms
  at most), so name and numbers come with it. Null or a point over no hero takes it away.
  True while drawn; false in a pack without the actor: a hero gets no card render from the CDN (owner's bug, P4f).
  In a Constructed game it draws the card of a minion, weapon, location or played hero that has no render in the
  interface's language (English, `constructed/preview.ts`), with its live numbers; `cardAt` then answers `hero: true`.
- `setReducedMotion(on)`: prefers-reduced-motion changed while playing. On, a running animation ends at its snapshot
  and every later step shows at once, idle effects stand still and marks appear without fading; off, steps animate
  again (`src/playback.ts`).
- `SceneOptions.cards?: CardsJson | null`: the pack's `cards.json` the player already loaded; when given, the scene
  does not fetch it again (it must be an object, else `PackError`). `null`: the player could not load it; the scene
  does not try either and draws without card data (stand-ins without names, all stats white). Absent: the scene
  fetches it itself with the player's deadlines: 10 s until the response headers (`CARDS_HEADERS_MS`) and 10 s
  without a single byte of the body (`CARDS_STALL_MS`); past either, `PackError`.
- `CreateScene = typeof createScene` and `CardsJson` are exported types for the player's point of attachment.
- `SceneOptions.strings?: { partner?: string }` (contract, accepted 06.12): the words the scene draws itself, from the
  player's i18n. Today one: `partner`, the Duos partner mark, by the player's key `Player.Scene.Partner`. Without it
  the scene uses "Напарник" / "Partner" by `lang` (`partnerWord`).
- `PackError` (`readonly name = 'PackError'`) is exported for `instanceof`.
- `show(step, { animate, speed, played? })`: `played` says the player moved on to the step by Play or the next step's
  key (true also under reduced motion, where `animate` is false); it defaults to `animate`. Only such a step plays its
  sounds (see "Sound").
- `setSound?(volume)`: the sound's volume, 0..1, 0 muted (the default: a scene starts silent). See "Sound".
- `setMarks(on)`: our step marks (design.md §П3), drawn only while no animation runs; they fade in over 120 ms (a
  targeted Constructed play draws its aim while it plays, marks on or off: "What a play was aimed at"). Rings
  follow each object's outline on screen (the footprint `cardAt` uses): the actor's in `acting`, the target's in
  `target` (dashed `acting` for a non-attack target; colours of design.md §Э4 in `src/palette.ts`); in an attack a
  sword icon over the attacker and crosshairs over
  the defender (Material Design Icons, THIRD-PARTY-NOTICES.md); the arrow from the actor to the target; damage badges.
  The partner mark of Duos is drawn whenever a partner card is on the table, marks on or off: the two-people glyph on
  every partner card and the word above the leftmost one, inside its width.
- The tavern tier as in the game (gaps.md B3, S7): Bob shows ours as `BaconTechLevelRibbon` (P2d), purple with the
  stars of the tier, left of his portrait (63 x 70 px at (882, 222) of 1920 x 1080); every minion of Bob's row and his
  tavern spell carry the flag of their tier (`TierShield`, the stars of `Lv1..7` by `TECH_LEVEL`); the opponent's
  hero shows none in combat.
- The leaderboard (P2d `PlayerLeaderboardTeamSolo`): each tile with the hero's portrait in the frame of
  `History_Tile_Full`, blue for ours and red for the others (`PlayerLeaderboardSoloTeam` colours), the health bar
  (`XPBar`, health over the hero card's health) with the armor over it (`ArmorBar`, below), the place icon of the first
  four (the crown, then the numbered circles), the skull of a dead hero, the swords of the two heroes of a combat.
  **The portrait's framing** (P4h) is `scene/portraits.json` of the pack (P2g, docs/assets.md "Leaderboard"): the
  picture its entry names (the art of `art` by the pack's alias, or the pool texture `tex`) at ((uv + offset) x scale)
  x st.xy + st.zw of the tile mesh's portrait UVs, its own material as `Custom/HistoryTilePortrait` (texture x vertex
  colour x `color`, unlit; `src/render/portraits.ts`); a hero without an entry, a `default` entry (its own art, no
  framing) or a pack without the file keeps the prefab's material, UVs and light, as before (QA P2g: video 9:08, 9:23,
  20.5 s; review P4h m5). **The armor** is the grey stone of `ArmorBar` (`Custom/BaconLeaderboardArmor`, not disassembled: drawn up to
  `_Percent` of its plane with a dark seam) over the red health from the left: `_Percent` = armor / 21 (`ARMOR_FULL`,
  fitted to the recording, the code is not read: the grey ends 11 px from the bar's left end at 5 armor (9:08, at 30
  and 27 health alike), 36 of 63 px at 12 (0:14.5, 0:20.5, 1:00), 47 of 62 px at 15 (0:14.5)); none at 0 armor or
  for a dead hero. In a combat the opponent's tile glows red and stands
  30 px further right; in the tavern the next opponent's tile stands out (the file has no next opponent: it is the hero
  of the coming combat, whom the game shows there) and the last one's glows red (recording 20.5, 32.5, 47.5, 9:08: two
  tiles; QA P4h (a)). The column's frame glows (`Bacon_Leaderboard_Frame_glow`) from the first
  combat on, as in the recording (0:13.5); there it goes out once the player points at the leaderboard (9:08), which
  the file does not say, so ours stays on.
- The next opponent's tile is ringed by `NextOpponenetFX` (`leaderboard.tile.next`, `leaderboard.team.next` of particles.json):
  the tile's FSM plays it as the tile pops out and stops it as it goes back in (`src/tile-standing.ts`, played by
  `fx/standing.ts` on the game's time, as the standard table's motes are). A pack without the effect has none.
- The leaderboard of a Duos game goes by teams when the file tells them: [duos.md](duos.md) "The leaderboard".
- The hero's frame follows its card's rarity (P4h; `portraits.json` `frame`: Default, Epic, Legendary; QA P2g Q1,
  video 0:02, 20.5 s): our hero and the opponent's (templates `hero`, `hero:epic`, `hero:legendary`), the offered heroes,
  the hero card under the cursor and our hero on the end screen (`ScreenKit.hero.frames`, `placeHeroFrames`); the
  Default frame without the data or the actor.
- The first place's flame (P4h): layer 1 of `Uber/UberCardBack` with `_LAYER1_FLOWMAP` on the leaderboard's crown and
  the end screen's first-place frame (its wings): the flame texture tinted `_Layer1_Color` and blended by
  `_Layer1_Blend` where the mask's channel is, its UV moved by the flow map in two phases (`LAYER1_GLSL`; the vertex
  program is not read: speeds by the recording, 14:46).
- An attacking minion is outlined in red from its rise to its impact (`Obj.outline`, recording 841-880, 1058-1061), as
  the client draws it (P4l; P2j's `Custom/Selection/Highlight` and silhouette): the material of its highlight state 47
  (`HighlightAutoAttackingInPlay`, the `HighlightState` table of `Card_Play_Ally`, P2i; `attackMaterial`) on the actor's
  own plane (`CardStateMgr/Highlight/Highlight_Card_Plane`, 3.007 wide, its centre 0.164 above the card's; template
  `highlight` / `highlightGolden`). Its `_MainTex` is the card's silhouette made by the client's ten steps once per
  template (`render/silhouette.ts`, on the CPU: the warm-up's probe gets the texture empty and the scene fills it in idle
  time after its first frame, `fillMasks`, or the first attacker before then; review P4l m3): the submeshes whose shader has the `Highlight` tag
  (`Card_InPlay_Ally/Mesh`) seen down the plane's normal, drawn in greys at 0.3, 0.5 and 1 of 256 px with the half
  height grown (-0.2, -0.25, -0.01, +0.05), blurred and merged by max, the white card at 0.92 shrunk by +0.1 cut out
  (`HighlightMaskBlend`), every target 8-bit. So the halo is wider below the card, away from the plane's centre. The
  program: m = 1.2 · `_Intensity` · mask, the flare `_FlareTex` at (u · `_UflareScale` + 0.05 T, m · `_VflareScale` +
  `_VflareSpeed` · T) with u the plane's uv1 (`_TexCoordTwoWeight` 1) and T = seconds / 20 + `_Seed`, x =
  `_FlareIntensity` · 2m(m + f · w) with w the plane's vertex colour, rgb = `_ColorIntensity` · (`_HiColor` · x² +
  `_Color` · (1 − x)), a = x · (1 + `_ColorAlphaWeight` (w − 1)), all · `_Colorize`, clamped by the 8-bit frame, Blend
  SrcAlpha, OneMinusSrcAlpha; then the track's strength. No constant of ours. A pack without the plane (before P2i)
  draws P4k's band around the card's oval (`outlineRing`: `_HiColor` x `_ColorIntensity` x `_Intensity` + `_Colorize`
  x 0.3, P4i's flare widths; калибровка по видео).
- Gold: `n/m` in its plaque and the coins of `Resource_Coin` in the rack from the bone `ManaCrystalMgr`, ten at most,
  30 px apart: the spent ones dull (0.44 of a bright one, recording 0/6 and 16/19).
- Trinkets stand in the client's zones (`Zone_Friendly_BG_Trinket1/2`, scale 0.7; the quest reward in its own zone) as
  the trinket medallion of the client (`Battlegrounds_InPlay_Trinket` ring, hero-power size) with the card's portrait.
  The recording has no trinket: the look is the client's medallion of the hero choice banner, not checked against a
  frame.
- A stat number wider than `GEM_FIT` (0.72) is set narrower, down to `GEM_CONDENSE` (0.85) of its width at full height,
  and only then shrinks: "145" and "1,2k" stand as tall as "12". The client's box is narrower (0.58 with our atlas's
  outline; "201" is 41 px of 1920x1080 in the recording), but there the late numbers were too small to read on a phone
  (the audit's 15). A soft dark pill (`plateMaterial`) lies under a number of three signs and more, which reaches past its
  gem over the art. Three-digit neighbours do not run together.
- Damage splats are the client's prefabs from the section, no size or place of ours (P4n; owner on P4m's
  `2-cracks.png`): a minion's `Card_Play_Ally_DamageSplat`, a hero's `Card_Play_BG_Hero_DamageSplat` (template
  `heroSplat`; a pack without it draws the minion's). The star (`BloodSplat_mesh`) is relative to the prefab root, and the
  root stands where it was saved in the actor (the minion's at (−0.077, 0.36, 0.26), the hero's at (−0.112, 0.272,
  0.05) scaled 0.877), so the star lies at the actor's centre and the splat grows about the root (recording 19.5 s: the
  small star up and left of the whole one). The number is the prefab's `UberText` (`DamageText` / `SplatText`): drawn in
  its own plane, turn and scale (stood flat and turned 14.67° in its plane, so it leans up to the right), one em of the
  font = `m_FontSize` 70 × `m_CharacterSize` 7.79 × 0.001 (the pipeline's `text.emScale`) in the node's units, centred on
  the node 0.096 above the star's centre, shrunk into `m_Width` 1 by its advance (`m_ResizeToFit`). Against the
  recording (`shots-P4n/1-damage-*.png`): the hero's star 104 × 120 px at (961, 196) against the game's 108 × 120 at
  (961, 197) (19.9 s), its number's centre 2 px off. The digits are the atlas's Belwe, the font of the node in English;
  the Russian client draws Benguiat (`FontDefinition`), and both a thinner outline than the old atlas's 5 px a 64 px em
  ("Numbers" below).
- `on('missing-art' | 'webgl-lost' | 'pack-error' | 'waiting', cb)`: a card id without art (once per card), the lost
  context, a required texture of the tables that failed; `waiting` with `start` when a step begins to wait for its
  textures and `end` when it stops (they came, `SHOW_WAIT_MS` passed or a command took over; a command on a step that
  waits too gives no second `start`). Returns the unsubscribe function.
- `dispose()` deletes every texture (cards, stand-ins, fixed, the digit atlas) and the kit's geometry one by one while
  the renderer still knows them, then the actors, the boards' materials and the renderer, and loses the WebGL
  context. Images arriving after it, or after a rejected `createScene`, are dropped: tables and cards alike never
  reach a renderer that let go.
- `replay` is `BgReplay` of `@hearthpulse/hpr` (the contract names it `Replay`).

The pure parts are exported for the player and the tests: `snapshot`, `frameContexts`, `choreograph`, `sceneAt`,
`marks`, `StepScenes`, the timing tables, `project`, `TextureCache`.

## The model

| Piece | File | What it is |
|---|---|---|
| Layout | `src/layout.ts` | camera, zones, slots, buttons, trinket zones, the coin bone from client 37.2 data (research-3d.md §1.3, §2); the hand fan, the leaderboard step, Bob's tier badge and the hero's stop from frames of the recording (gaps.md, P4d); values in neither are marked "калибровать" |
| Snapshot | `src/snapshot.ts` | `snapshot(frame, ctx)`: one `Obj` per object on the table (`src/model.ts`) |
| Choreography | `src/choreo.ts` | `choreograph(prev, step, next, ctx?)`: tracks (object, field, start, duration, from, to, easing, lane); `ctx.carry` what the step played right before left running |
| Moves | `src/moves.ts` | the client's clips and spells as rows of keys (hand to table, the attacker settling, the upgrade button's flip, a row's slide, the leaderboard's tile) and the tracks they make; `choreo.ts` says when |
| Looks | `src/looks.ts` | `lookTurns(b)`: every look that a step switches gets its `*Turn` track; `battlecry` (below, "The changes of a look") |
| Time | `src/choreo.ts` | `sceneAt(timeline, t)`: the scene at `t`; at `timeline.duration` it equals `snapshot(frame)` |
| Timings | `src/timings.ts` | the contract table with the client's own numbers where it has them |
| Marks | `src/marks.ts` | actor and target rings, arrow, damage badges |

What stands on the table (AC15): exactly the frame's cards, dying ones only during their animation; Bob's offer, Bob
and the tavern buttons only in `Shop`; the opponent's hero, power and minions only in `Combat`; our partner's cards
(Duos, side `P`) in our row with the partner flag; our hand in every phase; the choice's options while the frame has
a choice; the leaderboard by place. Derived from the steps: the hero power is "used" from a `HeroPower` step to the
next `TurnStart`; the freeze button is held while an offer is frozen; Bob shows our tier; gold is `gold/maxGold`.
Nothing the file lacks is drawn: no prices on buttons in a file without `clientFields`, no names, no timer.

On the hero choice our hero, its power and the leaderboard are not on the table (recording 0:02: the choice's screen
stands over it). The final place has no number of ours over the hero: the end screen (P4e) shows it.

A hero a combat's end knocks out (`FrameContext.knockedOut`) is not in the snapshot of that combat end, nor in the
steps after it up to the next turn of the table (our own one: the end step): the game shows its empty socket there
until the table turns (video 880.183 -> 881.15). Knocked out is read off the fight's end in the log, not the damage
(review P4h M1): the hero's health and armor are gone in the combat end's frame, or it dies right after `f` (`V
DAMAGE`, `Y` before the next step line), and it was alive when the combat started (a knocked-out player's ghost, at
0, still fights; a damage written before `f` that leaves health is no knock-out). A hero the fight kills before `f`
(the hit's `V DAMAGE` and `Y` in `M DEATHS` steps before `f`: 7 of the 13 hero deaths in the owner's games, P4i) is
knocked out by the combat end too: from the first frame that shows it dead to the combat end its snapshot holds it as
it last was alive (`FrameContext.held`), so it takes the hit and explodes as when `f` comes first. A side that did not
lose by `f`, a ghost dead at the combat's start and a hero that keeps health are never knocked out.
A hero the combat's end hits and does not knock out loses its armor and health at the blow, as in the game: the file has
their `V` lines after `f`, so the snapshot of the combat end holds the hero as they leave it (`FrameContext.held`,
`hurtAt`). It takes the first fall of each from the next step, and nothing when they are more than the combat's damage
or the file has none (then the number changes with the next step).

Stat colours: attack above the card's base is green, damaged health red (over green), the rest white; the base is
the golden card's when the card is golden (`cards.json` of the pack).

### Order inside a step (AC11)

Files of format 4/5 do not keep the order of effects inside a step, so every step plays in one fixed order: the
source's flash (0) -> the action (the attack's ready and lunge) -> the impact (damage numbers on every card whose
DAMAGE grew, popped divine shields; health changes here, a hit minion recoils) -> deaths (they vanish) -> summons landing in
their slots with neighbours closing up -> grown numbers pulsing. A link without data makes no track. The step lasts
until its last track ends plus the 150 ms pause, never less than its own table time.

### Timings

`src/timings.ts`, measured against the owner's recording in R4 (`fidelity/gaps.md` §3; frame numbers of the 60 fps
video, ±17 ms). Every number names its source: client data (`scene/clips.json`, `scene/layout.json` → `attack`, the
keyword spells' FSM), frames of the video, or the design's starting value where neither has it.

| What | ms | Source |
|---|---|---|
| Minion attack: rise x1.14 | 200 | video 0.18-0.23 s (841 -> 852); clip `AllyInPlay_ReadyAttack` 0.25 s |
| ...and x1.18 at the impact (pop 1.3) | over the throw | video x1.16-1.20 at 855-881 (QA P4c) |
| Wait, then the throw | at 533 | clip `AllyAttack_Freindly_BIRTH_AnimEvents`, `OnStateFinished` 0.533 s (video 0.55 s) |
| Throw to the target, linear | 120 | `m_AllyInfo.m_MoveToTargetDuration` 0.12 (video 0.083-0.117 s) |
| Impact | 653 | 533 + 120 (video 0.650 / 0.667 s) |
| Minion's stop | 1.68 short of the target's center | video 881: the centers 143 px apart, the frames touching |
| Attacker back in its slot | 40 | video 0.03-0.05 s (882 -> 884) |
| Attacker settles onto the table: down from 0.95 rolling to -31.5°, x1.15 -> 1 by 133 | 300 | clip `AllyInPlay_FinishAttack`, height, scale and rotation (`FINISH_ATTACK`) |
| A hit minion's recoil: bounces to y 0.36 and 0.318, grows x1.152, rocks -22.4° / -14.4° about X / Z and back | 483 | clip `AllyAttack_IMPACT_Hit` (its keys; in `Card_Play_Ally`'s animations only: none for a hero, video 1153-1172; none under a divine shield, 881-893; none for a minion the hit kills, 1061-1092, QA P4f Q1) |
| A hit minion's health gem jumps with its new number | x1.7, 133 | video 881 -> 883 -> 887, 1060 -> 1062 -> 1068 (a hero's does not, 1154) |
| Damage splat: small and whole the frame after the hit, swells to 1.32x, dips to 0.82x and settles (`VIDEO.splatPop`, калибровка по видео, P4q: the pack has no curve of its scale) | 400 | video x0.2 in 882, x0.65 in 884, x0.95 in 885, x1.32 in 888, x0.82 in 897, at its size from 906 (QA P4n §1.2) |
| ...until the next attacker rises, then shrinks away | fade 90 | video 1061 -> 1136 (1.33 s), 882 -> 1035 (2.55 s, a death and a summon between); fade 1136 -> 1141 |
| ...at most, with no attack after it | 2550 | the longest in the video (882 -> 1035) |
| "−0" on a divine shield that took the hit | at the impact | video 14.733 s |
| Divine shield: whole, then breaks | 1130 + 150 | video 881 -> 948 whole, 949 -> 958 shards (the FSM: Idle 0.6 s, destroy 0.6 s) |
| Impact to the dying vanishing | 1050 | video 1.067 / 1.05 s (881 -> 945, 1061 -> 1124) |
| The dying vanish (no darkening, no shake) | 17 | video: the portrait is gone in one frame (1123 -> 1124) |
| Hero attack: rise | 67 | video 1136 -> 1140 |
| ...from 5.46 above its way (ours), 4.92 (the opponent's) | at 0 | clips `HeroAttack_Attack_Friendly` / `_Opponent`, position y at 0 s (`CLIENT.heroHigh`, `heroHighOpponent`) |
| Hero thrown | at 150 | video 1136 -> 1145 |
| Hero throw, linear | 120 | `m_HeroInfo.m_MoveToTargetDuration` 0.12 (video 1145 -> 1153: impact at 0.28 s; ours 0.27) |
| Our hero leans back about X | 36° at the impact, upright 83 later | clip `HeroAttack_Attack_Friendly` 32.9° (0.167 s, 0 at 0.25 s); 36° gives the recording's squash, 147 px high in frame 1153 (at 32.9° ours was 160) |
| The opponent's hero leans the other way | -45.7° at the impact | clip `HeroAttack_Attack_Opponent` (rotation x -0.388 at 0.15 s; review P4c m8) |
| Hero's way back, easeOutExpo | 880 | `m_HeroInfo.m_MoveBackDuration` 0.88 (video: 95 % at 1175, 0.37 s) |
| Hero's splat after its impact | 50 | video 1154 -> 1157 |
| Hero's stop | 1.17 short of the other hero | video frame 1153 (QA P4c, 1:1 grid): the attacker's center at y ≈ 263 px, the arch at 190, the base at 337 |
| Hero's height at the impact | 1.0 above the table (`HERO_HIT_LIFT`) | video frame 1153: its arch over the other hero's portrait; the clip's own height is 0 from 0.167 s |
| Hero's impact to the turn to the tavern | 800 | video 1153 -> 1203 (0.82-0.85 s) |
| ...a hero it knocks out: hidden with its splat, the socket's orange plate and the cracks shown | 450 | video 879.733 -> 880.183 |
| ...its debris together, `Card_Play_Hero_EndGame_Lose_Impact` State 3 | 500 | video 880.233 (P4i: three frames after the portrait went) |
| ...and the table stays while the debris fly | 1420 | video 879.733 -> 881.15, the turn at 881.167 (P4h; review P2g M1) |
| A combat end with damage: on each survivor of the winner its stars, they fly to the winner's attack gem and burst there, the hero rises once the last burst has faded | survivors 65 apart, stars grown at 600, hover 350, burst 500 later; the hero rises 300 after the last burst, which shows at its gem while it is in its place (878.5 -> 878.75; `endRoundLead(n)` = 1750 + 65 per survivor past the first), without particles.json it does not wait (920 as before) | `Bacon_EndRound_BuffHeroAttack_Impact_Variable` (leave 1.9-2.14 s, burst 2.4 s); video 876.27-876.53 (one survivor's six stars, one after another), combat 1 18.58 -> 18.93 (hover); 878.1 -> 878.5 -> 879.75 is longer (not fitted) |
| ...with the finisher the replay names and the pack has (docs/finishers.md): the hero stays, the effect starts when the stars are done, `endRoundLead(n)`; the damage after it, then the same as above | 1190-2810 | `SpellFinishAction.m_Delay` of the finisher's FSM (`damageAt` in the pack) |
| ...of it the `CombatEnd` after the hero's own `Attack` step | 150 | our split of the 800 between the two steps |
| Tavern <-> combat: the table turns over | 130 | video 804 -> 812, 26560 -> 26566 |
| ...as a whole: the table after it with its objects swapped in at 17, the table before with its objects whole fading out over it until 134, linearly | 17, 117 | `VIDEO.boardSwap`, `boardFade` (P4n; QA P4l Q6): the recording's share of the next table 0.07 at +17, 0.19 +33, 0.48 +67, 0.77 +100, 0.96 +133 (13.4 s, 804 -> 813; back to the tavern 1202 -> 1210 the same slope); калибровка по видео. Until P4n the objects faded out over 65 ms before a swap at 65 and the bare table faded over 83 ms (P4d, P4e). The frames before the swap copied into a texture (`Crossfade.keep`, `view.ts`), and the last 50 ms of a step whose next step turns, or its still frame (the swap comes before the turn's first frame at x4); drawn once more into one only when no such frame was drawn; only while a step plays, and in a played `debug.seek` (the shots' pairs) |
| Combat start to the first attack | 610 | video 0.13 + 0.48 s (812 -> 841) |
| Bob hands out his row (refresh, after a combat) | 270 | video 39563 -> 39580 (0.28 s); after a combat 26566 -> 26578 |
| The old row is gone | 0 | video 659.383 -> 659.400: gone from the step's first frame (QA P2g Q3; `refresh.out`'s 0.25 s lift is the client's data, not the recording's) |
| The new row shows | at 50, 11 apart | video 39566 (3 frames after the refresh), seven offers within 4 frames |
| A new offer at first | 0.08 of its size, at the row's height, in a line from under Bob to the right 0.77 apart | video 39566: ≈ 8 px of 95; 39568: x 960 / 1030 / 1100 / 1165 / 1230 of 1920 (67.5 px, QA P4c Q4), then spreading |
| ...its size and height by `refresh.in`'s clip; its tier flag when it is down | 1.2 at 133 (held to 167), 1.0 at 250; 2 up at 133, 0.4 at 250, down at 667; the flag at 800 (`SPAWN_IN`; within the step, which lasts until the flags: QA P4h Q1) | clip `Bacon_MinionSwap_SpawnIn` (P2g `scene/clips/`); video 659.583-659.62 the row ≈ 1.3 its size, its size by 659.68, the flags at 660.237 |
| The refresh button pressed | 270 | ours: as long as the step |
| A deathrattle's summon starts after its minion vanished | 217 | video: gone in 945, the summon lands in 987 as the clip ends (so it began in 958); the next attack still rises in 1022 (the summon's hold is that much shorter) |
| Summon: at once 3.2 above the slot, hangs unseen | 250 | clip `AllyInPlaySpawn`: y 3.205 -> 3.057 (row units), z +0.50; video: nothing over the slot in 966-980 |
| ...drops leaning towards the camera and turning, showing late in the drop | 217 | the same clip: y -> 0.702 at 0.467 s; its rotation keys as Euler angles: -49.6° about X, up to 19.8° about Z at 0.4 s (`CLIENT.spawnTurn`); video: nothing over the slot until 979, faint in 980 (`VIDEO.summonShows` 350 ms into the clip), see-through in 981-986, whole as it lands in 987 |
| ...lands upright | 16 (483 in all) | the same clip, 0.483 s |
| Summon glow fades in, then out | 683 + 350 | clips `AllyInPlay_SummonMinionGlowFadeIn` / `FadeOut` on `Card_Play_Ally_Spawn_Minion` |
| The summon holds its step | 1167 | clip `Actor_Summon_In`: `OnSpellStateFinished` at 1.167 s |
| A bought card flies to the hand as its card | 250 | video 34.3 -> 34.6 s after the release (0.2-0.3 s); picked up it is its card render (34.4) |
| Neighbours close up, easeOutExpo | 1000 | `layout.json` `code.playZone.transitionTime` (`SLIDE.row`); a step waits for the first 250 of it (82 % of the way), the rest goes on into the next step of a combat or is squeezed into the end of a tavern step (`fitSlides`) |
| The hand rearranges, easeOutExpo | 350 | `code.hand.animateTime` (`SLIDE.hand`) |
| A spell of ours played: up in its glow, hidden, its rays burst (lane `cast`) | 400, hidden at 500 | `Card_Hand_Coin_SummonOut` (`std.hand.out.spell`; type 1 of the hand's spells, 161 in Battlegrounds): 6 up in its own space, easeOutQuad (`CAST`). In Battlegrounds on the way to the table's middle, in an ordinary game out of the place it was shown large in; where the client has it by then: ждёт записи |
| A minion played from the hand: up 2.86, hangs, drops as the minion | 117, to 233, lands at 716 | `effect:hand.summon.out.tier` (its rise and 0.25 s wait), `AllyInPlaySpawn` 0.483 s (`PLAY_OUT`); how the two join: допущение, needs a recording |
| The upgrade button: the old one gone at once, the new one up to 3.2 through three turns and down | 1000 | `button.death`, `button.summon`, clip `HeroPower_SuperFlip` (`SUPER_FLIP`) |
| The next opponent's tile out, the last one's in, linear | 250 | `actor:leaderboard.tile` PopOut / PopIn (`TILE_POP`) |
| A new leaderboard tile | at once | the same, Unrevealed -> Reveal |
| A sale: the minion hidden at once, the coins burst on our hero, Bob's coin down to it | 0, 300 | `supers.sell` (P2g): `sell` hides the actor at its start (no flight to Bob: the drag is the player's), `coins.sell`'s coin 0.3 s; video 189.6 the minion gone and the coin at Bob, 189.617 the burst on our hero, 189.87 the coin there |
| A triple: the copies to `CenterPoint`, gone; the golden card from there to its slot | 300 (turned upright in 200), gone at 350; 350 | `triple.merge` / `triple.spawn` (P2g data, `TRIPLE`) |
| After the hero choice: the others go, our hero at 7.8 s, in the middle until the table lights up, then into its socket | 150, 200, held to 1300, 1300 + 100 (the light), down 467 from the light | video 7.6 / 7.8 / 8.27 / 8.6-8.9 held (frames 516-534); 8.917-9.033 is an edit, a dissolve of 534 into 542 (QA P4h Q2): from the light the clip `GameStart_HeroSocketIn_player` (`CLIENT.socketIn`) and the Recruit sign's FSM |
| An attacking minion's red outline | from 0 to the impact | video 841-880 |
| A play that is no minion, freeze, move, power, trigger, choice | 300-700 | design §П1 (не измерено: the player's mouse leads them in the game) |

So an `Attack` lasts 1136 ms (+ the pause), a `Deaths` 684 (+ summons), `CombatStart` 460, `TurnStart` and `Refresh`
with Bob's row 980 and 850 + 11 per offer past the first (until its flags), a hero's `Attack` 620 and the `CombatEnd` after it 150 (a `CombatEnd` that throws the hero itself: 920;
one that knocks a hero out 620 more; the first `TurnStart` after the hero choice 1300 more, the hero's way in).

Effects that outlive their step: splats (until the next attack), breaking shields (1.28 s after the hit) and the
hero's way back (0.88 s) run past the end of the step that starts them, while the next step of the combat starts 0.63
s after the hit. Their lanes (`damage`, `shield`, `tail`, `slide`, `look`) do not lengthen the step: at its end they switch to the
snapshot (AC10 holds) and what is left goes to `Timeline.carry`. Only a step **played right on** from the one before
takes it over: `Playback` keeps the timeline that just ran to its end and builds the next step with its carry
(`StepScenes.continued`). The frame a step reaches its end in draws the last moment of its timeline (`LAST_MS` =
0.01 ms before its end, where the carried lanes still run) and resolves its `show`, so a step played right on starts
before the next frame and nothing blinks between the steps; only a frame after it with no new step draws the snapshot.
Until P4o that frame drew nothing (`holdFrame`): the picture stood two frames at every step's boundary, a visible hitch
once a step at x1 and every 150-700 ms at x4 (QA P4n). A step started from a still table (a step key, a pause, a jump, Play after a
jump) starts from the snapshot on screen (`StepScenes.timeline`), without what the step before left running. In a step
played on: the next attack takes the carried splats off as it starts, fading each from where it is (one already fading
never brightens; one whose number the steps before already took is gone at once: no "−0", review P4c m7); a field the
step moves itself drops the carried tracks from that moment, holding the carried value until then (a card hit again
shows its "−N", a shield given back is not broken by the carried break). The splat of a dying card stays after the
card is gone, as in the game. A combat end right after the hero's own `Attack` step does not throw the hero again.
`StepScenes.chained(i)` is step `i` as continuous play from the start of its combat makes it (the shots, the tests).

## Drawing

| File | What |
|---|---|
| `src/render/section.ts` | the pack's `scene` section (P2b): boards, actor templates, frames, keyword spells in their FSM idle pose |
| `src/render/kit.ts` | picks the source; until the section exists, the R3D scene export (`scene.json`, `mesh/*.bin`, `tex/*.png`) and the pack's `models` (glTF binaries mirrored back to Unity space) |
| `src/render/materials.ts` | the client's shader families in three.js (port of `research-3d/render/view.js`, formulas from the DXBC; families not disassembled are marked "допущение") |
| `src/render/first-draws.ts` | the first draw of every look on the canvas, in idle time ("First draws") |
| `src/render/actors.ts` | minion (normal/golden, gems, taunt, divine shield, reborn, poisonous, venomous, windfury, stealth, deathrattle, damage splat, summon glow, the health gem's jump), hero (its armor shield `Hero_Armor` closed as `ArmorShield` ends, template `armor`; its attack gem `AttackObject` while it has attack, template `heroAttack`: the winner's tier from a combat end's start, the damage from the stars' burst, recording 18.4 -> 19.0 s and 877.6 -> 878.5 s; the attacking hero's damage in its own Attack step; its number green), Bob with the tier badge, hero power, tavern buttons, Bob's tavern spell token (its tier flag, its ice), leaderboard tile, trinket medallion; flat card renders for the hand (and the stand-ins of the P2d actors in a pack without them) |
| `src/render/{details,rig,changes}.ts` | the keywords, the armor and the hero power as they come and go (below, "The changes of a look") |
| `src/screens/` | the hero choice, Discover (trinket, quest), the end screen and the tables' corners turning over (below, "Screens") |
| `src/render/numbers.ts` | stat digits from the pack's atlas (`fonts.numbers`, or the language's own `fonts."numbers.<lang>"`: ruRU's Benguiat), tinted; a canvas fallback without it. With the atlas that has the outline apart (`outline` of either) that one is drawn, each number in its own outline (`render/num-look.ts`, "Numbers" below) |
| `src/constructed/actors.ts` (`StdCardActor`) | a standard hand card's name and text from the pack's words pictures (`standard.words`, P2w: grey masks painted with the style's fill and outline, the name on the banner's curved strip, the text on its `PowersUberText` box), loaded and preloaded with the card textures; a canvas drawing until the picture arrives, without one, and for a text the game changed (spell damage, a counter) |
| `src/render/view.ts` | camera (Unity quaternion, Z mirrored at the root), boards, the leaderboard frame's glow, the gold coins, actor reconciliation, 16:9 letterbox, marks layer |
| `src/scene.ts` | `createScene`, the clock, the texture cache and preloading |

Full faces (`renderUrls`) depend on the interface's language, so that one screen never mixes two:

- Russian: `https://api.hs-manacost.ru/v1/renders/<id>/normal_512.webp` or the recorded golden, diamond or signature
  variant. A missing variant falls back to normal, then the pack's `renders/ru` and finally a CDN render where one exists.
- English: the pack's `renders/en` alone. The public renders are Russian only (`PUBLIC_RENDER_LANG`; checked 2026-12-22,
  a `lang` or `locale` in the query changes nothing). The pack has them for Battlegrounds. A Constructed card is drawn by
  `StdCardActor`: the client's frame, the pack's art and `standard/words/en`, which come ahead as a render does
  (`look.asArt`, `look.words`). The card under the cursor is drawn the same way (`constructed/preview.ts`). A card with
  neither gets the named stand-in, with its English name.
- A host's own `cardImageBase` is asked in either language.

`isCardPicture` rejects square remote images presented as full cards, and a CDN render
with a blank portrait is refused too (`blankPixels`: the CDN draws a card it has no art of with a white oval).

A portrait comes from the first source that gives one (`firstPortrait` in `src/manacost.ts`):

1. the pack's `art/`, the client's own texture. A reprint without a picture of its own (`CORE_RLK_506`; 11 cards of
   build 37.2) takes the art of the card it reprints (`constructedArt`, the names must match);
2. for a card the pack does not know, the portrait cut out of the CDN's render by type (`artBox`);
3. `images.art` of the card API (`/v1/cards/<id>`), looked up only now. It is a full art of any shape, up to 6 MB, so it is
   put in the square the meshes expect (`portraitBox`, 512 px);
4. the named stand-in: a bronze plate with the card's name. The same plate without a name is the slot while it loads.

WebGL needs `Access-Control-Allow-Origin`. On 2026-12-22 `api.hs-manacost.ru`, `api.kolodahearthstone.com` and
`cdn.hearthpulse.net` answered `*`; `d15f34w2p8l1cc.cloudfront.net` sent no such header, so it is not on the list of
hosts. Its pictures (`images.crop`) were a deck list's strips of 243x64 anyway, not portraits.
A private image host opts out of public API requests.

The bitmap decoder limits render width to 360 px. The shared cache holds up to 256 textures (AC14). While step `i` is shown the textures of steps `i+1..i+3` are requested, and the card renders (from a far host) of steps `i+4..i+12`. While a card's picture loads it
shows an empty slot (one texture shared by all loading cards); when it arrives the scene is drawn again, also under
reduced motion. When a hand render fails, the scene copies a local portrait into the substitute card if one
is available. A missing image otherwise shows the name or a question mark. Cards without a visible ID never
trigger a lookup. The scene sends one `missing-art` event per card ID. Generated cards and portraits are
kept in a second LRU of 64 and disposed when evicted
(`src/assets.ts`). Frames allocate nothing: `sceneAt` writes into the state of the previous frame of the same step.
Card and table images are fetched on the page and decoded as `ImageBitmap` in a worker (`src/bitmaps.ts`,
`src/decode.worker.ts`, P4g): `createImageBitmap` flips, un-premultiplies and resizes on the thread that calls it, and on
the main thread that took 1.5-14 ms a picture at CPU x4 (R6 finding 2). Without a worker, or once it fails to start
(a policy refused it), the page decodes as three's `ImageBitmapLoader` did. `ImageBitmap` only where three.js itself
uses it (not without `createImageBitmap`, not in Safari before 17 or Firefox before 98, whose `ImageBitmap` options are
not applied; `imageBitmapsWork` in `src/assets.ts`), elsewhere and for the digit atlas by TextureLoader. WebKit (Safari, every
browser of iOS, an app's web view) decodes them in `<img>` elements instead (`PictureElements`): its `createImageBitmap`
turns pictures over one after another through the GPU process, 178 of a replay in 6 s and 60 ms for one scaled to a
card's width, so that steps waited `SHOW_WAIT_MS` for their pictures; the pixels on the GPU are the same byte for byte
(61 of the pack's textures compared). First step on an M4: about 2 s before, 0.45 s after. Either way a
texture goes to the GPU when it arrives, one a frame after its draw, not in the first frame that shows it; the shots
count the shader programs linked while the x4 combat plays (none expected: "First draws" below).

Fixed textures (tables, actors, screens, particles) load by group (P4g, R6 finding 4): an object's group is its kind,
a screen object's its role (`textureGroup` in `src/render/needs.ts`), plus the combat table and the particles. A look
is drawn for the first time with its textures only named (`ActorContext.lazy`, "First draws" below). The first step waits for its own groups and the tavern table;
everything else loads right after it, in the background. A step whose groups have not all arrived waits for them
before it starts, at most `SHOW_WAIT_MS` (2.5 s, as the first step; the frame on screen stays, a later command takes
over; the wait is the `waiting` event, the player's loading card past 300 ms); past it the step goes on and a late
picture is drawn when it comes, as before P4g. Textures the probes do not name (a variant only a real object shows)
load when its actor is made, also as before. Every picture has a deadline
(`fetchBlob` in `src/fetch.ts`: `PICTURE_MS`, 30 s, to its headers and as long to its body, counted from the request:
pictures are handed to the browser at once and may wait in its queue; a line of the scene's own put the steps'
textures behind later requests); a fixed one past it is `missing-art`, not `pack-error`. `debug.load` waits for all
of them (the shots).

**First draws** (`src/render/first-draws.ts`). What a step stopped for at an effect's first show was not the link of its
program (none linked while the replays played) but the GPU's driver: it builds the pipeline of a draw (the program with
its blending, its vertex layout and the target's format and samples) when it first meets it, 20-35 ms each on an M4 in
Chromium and WebKit alike, up to 17 in one frame. A draw into another target does not serve the canvas, which is what
the old warm-up did. So each look is drawn once on the canvas itself, as a triangle of no size at the start of a frame
that then clears and draws the table: nothing of it is seen. Before the first frame only what that frame shows is
linked. The rest is found after it, in idle time and 2 ms a frame, off the scene's own meshes (the groups
`neededTemplates` collects from the replay's steps before the pack is read and those the steps draw with it, as the
column of played cards, the tables' crossfade, the effects its steps can play): a new
material needs no line anywhere. Linking takes at most 4 ms a frame (16 while a step waits) and does not wait
(`KHR_parallel_shader_compile`); 1 to 4 looks are drawn a frame, the next once the GPU has answered for the last
(`fenceSync`); those of the step shown and the three after it go first. While a step plays there is one a frame, and
none with an effect on the table (its programs are linked still). A step not played right on from another waits for its
own looks at most `PRIME_WAIT_MS` (300 ms); a later command or `dispose()` ends the wait. Each look keeps its program
for the scene's life with a material of its own without pictures. Under reduced motion, where no step plays, none of it
is done. `debug.primed()` tells when all are drawn.

One program serves an opaque material and the same one fading: three.js gives `transparent: false` with
`NormalBlending` a `#define OPAQUE` and so a second program of the same code, so opaque looks have `NoBlending` and
`seeThrough` (`src/render/materials.ts`) switches both. Flat pictures seen from both sides have `forceSinglePass`, else
three.js draws them twice, by two programs.

Frames (`src/pacer.ts`, P4g, R6 finding 3): a playing step draws every frame, and so does the second after it (the
player's dwell between steps). A still table runs its idle effects (crown flames, glows) at 30 frames a second for
`CALM_MS` (10 s) after the last step or command, then stands on its last frame and draws only what changes: the hero
card under the cursor, a resize, marks, a texture that arrived. The effects' clock stands with them, so they go on
from where they stopped. Nothing is drawn while the canvas is off screen (`IntersectionObserver`, the player on the
site's page): a playing step still runs to its end on time. In a hidden page the browser runs no frames at all: a
playing step ends when the page shows again, as before P4g. Reduced motion draws only changes, as before.

A drag along the timeline shows a still step a frame: the pictures of the steps it passes and the next steps' textures
are asked for once a still step has stood `SCRUB_REST_MS` (150 ms; until then an uncached card shows the dark slot,
`CardTextures.hold`); a single click or a played step asks at once (R6 finding 6).

MSAA: off at a device pixel ratio of 2 and above 4 Mp (`msaaFor` in `src/render/view.ts`; R6 finding 9: 4K at DPR 2
is 8.3 Mp with 4 samples). Decided once, when the scene is made, for the larger of the canvas and the screen (the
size the canvas can reach): a WebGL context keeps its antialias, and a new context means every program and texture
again.

A canvas without MSAA (a PC at a device pixel ratio of 2, or above 4 Mp) has its edges smoothed by a pass over the frame
(`Edges` in `src/render/edges.ts`, FXAA 3.11's edge search without its subpixel blur, so digits and words stay sharp).
At 3370 x 1894 on an RTX 4060 Ti MSAA took 0.8 ms a frame, the pass no more than the noise of the measurement (0.3 ms), and
it also smooths the edges of cards drawn as renders, which MSAA does not. Not on a compact GPU nor in low quality.

A phone (`fineCanvas` in `src/render/quality.ts`: denser than 2x, and 2x of its screen is under 2.1 Mp) is drawn at the
screen's own ratio, up to 3x within 2.1 Mp (393 x 283 at 3x: 1.0 Mp), and with MSAA, on a compact GPU too: at 2x the
browser stretched the picture 1.5 times, and frames, numbers and mana crystals were soft and stepped. A CPU renderer
gets no MSAA there (`probedRenderer`). Low quality draws such a board with 285 000 pixels (628 x 452 upright). A PC, the inline
page and a phone at 2x are drawn as before.

The armor shield hangs on the hero's `ArmorSpellBone`, whose `TransformOverride` has a place for a PC and one for a phone
(`armorShift` in `src/render/section.ts`, `phoneScreen`: the screen's short side is at most 500 px). On a phone it stands
higher, clear of the health drop. The Battlegrounds hero on a PC keeps the place checked against the recording.

A playable card of a standard hand (a picked or new one too: `Obj.used`) wears the client's green outline (`handOutline`):
its prefab's `HighlightState` 4 (`GenFX_HighlightGreen`) on `Highlight_Card_Plane`, with the shader and the ten silhouette
steps of an attacking minion's outline. The silhouette of a card drawn as a render is the render's own opaque pixels
(`cardPicture`), one mask of 128 px per card type, golden or not, with and without the legendary dragon; a card built of
the prefab's parts uses those. It lies just under its card, over the neighbour below in the fan. While the render loads, and
in a pack without the plane, the old drawn glow stands in. A changed cost lies on the client's `Gem_Mana`.

**The marks of a minion** (`src/minion-marks.ts`) that its card's keyword leaves on it at rest, in both games. Drawn are
those whose FSM turns them on at the birth and leaves them, and whose keyword is in the card data:

- the badge in the bolt's place (`Obj.badge`): `AVENGE` the same bolt (`spells.avenge`), `BACON_RALLY` the `RallyModel`
  (`spells.rally`), `INSPIRE` the `InspireModel` (`spells."std.inspire"`). It gives way to poison and venom as the bolt does,
  and stands instead of the bolt and the lifesteal of the same card (допущение: which wins is the client's code; the data
  speak for it: Avenge's prefab has a bolt of its own at the bolt's very place, with the glow round it, so the two are not
  shown together). The spell tables of a weapon and a hero power have no Inspire: such a power shows the bolt or nothing;
- the glow of an aura (`AURA`, `effects.aura`): one soft flash under the minion every 4 s of the game's time, for the minions
  on the table; `fx/standing.ts` plays it with the other particles that stand, none at the low quality.

A silence takes them all, the glass of a dormant minion the aura (допущение). A pack without the spells draws what it drew.
Not drawn, for the file or the FSM does not say when they stand:

| Mark | Why |
| --- | --- |
| Avenge's glow and rays (`Mesh_LightningGlow`, `FX_Rays_Loop`) | on when one more death is left: the FSM reads tags 451 and 453, which the file has no line of |
| Rush (124) | the FSM keeps `fx_motes` until its Death; what sends it (the end of the first turn, the first blow) is the client's code |
| Titan (241) and its three gems (242) | the aura stands until Death, the gems go by the abilities used; the file says neither |
| Dark Gift (288) | the motes stand, but the gift is an instance's: the card data has no word of it, the file no tag |
| Magnetic (131-133) | the lightning stands only while a magnetic card is held over the table: a hand's move the file does not have |
| Charge (84) | nothing stands: one blast as the minion comes in |

**Numbers.** The outline of a number is `m_OutlineSize` texels of the font's own raster, `m_FontSize` texels an em, so in the
em it is `m_OutlineSize` / `m_FontSize` × 1.12 (0.032 × 35, "Choose a Hero"). The law is ours, by three measures of the
recording that agree with it (docs/assets.md "Text pictures"): 2.0 at 35 is 0.064 em, the health's 2.5 at 65 is 0.043 (0.044
measured), the armor's 3.2 at 65 is 0.055 (0.054). At the atlas's 64 px an em: 2.8 px for the gems of the table (the old
atlas has 5 in its picture), 3.0 for a coin's price, 3.2 for a splat, 3.3 for a secret's "?" and the Deity's progress, 3.5
for the armor and a place of the leaderboard, 3.9 for the mana counter. The colour is `m_OutlineColor`: black, nearly black
of the gem's own hue on a hand card; the tone of a buffed or damaged number leaves it alone. A number of ours without an
`UberText` (the deck's count) has the gems' outline. A number keeps its size and place whichever atlas draws it, and the
page's panels (`statArt`) still use the old one. A pack without `outline` is drawn as before.

A number stands where its `UberText` does and only its depth is taken 0.2 above (`lift` in `src/render/numbers.ts`):
raised itself, it slid off its gem in perspective, away from the middle of the screen.

Every file the manifest, the `scene` section and the models name must resolve inside the pack's folder (no `..`,
root paths, other hosts, backslashes or encoded separators; `inPack` in `src/pack.ts`). Mesh bytes are checked
before a geometry is made (`src/render/buffers.ts`, `readGlb`): ranges inside the buffer, attribute widths, indices
inside the vertices; a broken file is a `PackError`, never a shorter mesh.

### The changes of a look

A keyword on a minion, a used hero power and a hero's armor come and go with an animation of the client's FSMs.
`src/render/details.ts` holds the templates, the lengths (`DETAIL_MS`) and the curves, `src/render/rig.ts` poses a
template's node tree by a clip, `src/render/changes.ts` draws. The look itself is the old boolean (or `armor`); how far
its change has played is a field of `Obj`, 0 to 1 in a straight line over `DETAIL_MS`, 1 at rest. The look says which
change it is: with `taunt` the shield grows, without it it breaks. The picture is a function of the two and of the
scene's clock, so a seek shows what playing shows.

`lookTurns(b)` (`src/looks.ts`) makes the tracks for either choreography: called once the step's own tracks are there, it
finds when a look's field switches in them and runs its turn 0 -> 1 from that moment. Left alone: an object new, leaving
or of another kind (a card becoming a minion), a minion or hero the step kills, a bubble a hit broke (`shield` plays its
own pop), armor that is neither the first nor the last, and a Battlegrounds step in which the table turns. The lane `look` does not lengthen the
step; what is left goes on in the next step played right on, in the tavern too (`taken`, and `chained` starts up to
`LOOK_MAX` back). A battlecry (`BATTLECRY` in the card data) glows as its minion lands and goes out at the play's impact,
or at once without a target.

| Field | Look | Coming, ms | Going, ms | What the client plays |
|---|---|---|---|---|
| `usedTurn` | `used` | 533 | 433 | `HeroPower_Used`, `HeroPower_Restore`: up 1.389 and over by 180° (the rows of `DEITY_FLIP`) |
| `tauntTurn` | `taunt` | 2000 | 1200 | 0.6 s of nothing, 0.4 s of growth, 1 s of gleam; the shards of `Taunt_Shield_Death2` |
| `shieldTurn` | `shield` | 1100 | 600 | 0.6 s of nothing, 0.5 s of growth; its death with the glow. A combat's pop stays `shield` between 0 and 1 |
| `stealthTurn` | `stealth` | at once | 500 | `Fade` |
| `rebornTurn` | `reborn` | 1733 | at once | 0.4 s, `FX_Reborn_Birth`; then `FX_Reborn_Idle` in a loop |
| `silenceTurn` | `silenced` | 500 | 500 | a fade |
| `dormantTurn` | `dormant` | 1833 | 1000 | `Card_Play_Ally_Dormant_Birth`, `_Death` |
| `burstTurn` | `spellburst`, `frenzy` | at once | 400 | the crack stays until its end |
| `armorTurn` | `armor` over 0 | 1150 | 1133 | the halves fold together, a flare, a seam; a shake, the split halves |
| `tierTurn` | Bob's `tier` | 3250 | | `actor:tier.badge`, Action: the badge pushed 0.1 along z for 1 s, its shield swung by −35° for 3.2 s after 0.05 s (`badgeAt`, `BadgeSwing`) |
| `battlecry` (0 at rest) | | 100 (`inQuad`, from 0.08) | 500 (`outQuad`) | the glow under the minion |

`tierTurn` and the hero power's way back in the Battlegrounds are started by `src/tavern-tails.ts`, not by `lookTurns`: a `TurnStart` turns the table and is left alone there.

- **A taunt in stealth** is `taunt.stealth` or `taunt.premium.stealth` of the pack (the client's spells 80, 81): the same shield at 0.294
  of its opacity, with the times of the taunt. When the stealth goes and the taunt stays, the whole shield is there at once
  (допущение). A pack without the templates shows the whole one.
- **The tier's badge** rings from the moment Bob's tier changes. The same state swells, lights and colours the number of the
  "Tavern Tier" banner (`Root/Banner/CounterText`); the prefab has the banner off and the recording does not show it, so
  that part is not drawn.
- **The tiles** are there at once and without a light. The client's light (`Bacon_TilePlayer_Spawn_glow`, 1.9 s, an even
  turquoise over the whole tile for about 1.5 s: its shader, colour and texture say so) plays only for a tile hidden and
  then shown while the hero choice lasts (`PlayerLeaderboardTeam.SetRevealed`, read from the client's code; docs/assets.md).
  Our leaderboard is not drawn during the choice and comes with the first turn; the file's `L` lines give a tile's hero, not
  that it was hidden or when it was shown. So it is never drawn.
- **A used hero power** lies face down through the combat and turns back as the table has turned to the tavern. The client
  plays `HeroPower_Restore` when the power's EXHAUSTED goes to 0, at the start of our turn; the file has no such line, so
  the moment within the turn's start is допущение.
- **Not drawn:** the particles `NextOpponenetFX` (PopOut). The pack has their nodes and no systems (`particles.json`): they
  need an export. `SpawnFX/FX_motes` belong to the tiles' light.

`elite` puts the legendary dragon round a minion's frame. A legendary tavern spell has its own round the token
(`Unique_Ability_Dragon`, template `dragonSpell`); a pack whose `cards.json` has no `elite` shows neither. Golden minions glint by the scene's clock (`glintAt`).
A stat number's em is its `UberText`'s: `STAT_EM` (65 x 6.5) and `ARMOR_EM` (65 x 7).

Not in the pack, so ours (допущение): the pause between glints (`RandomPlayAnimation`'s fields came empty; a golden
location's own are used), how `CurveFloat` and `MultiplyValue` join in the speed of the taunt's shards, and the fade of
the golden shards. The divine shield at rest keeps the thin look the owner chose, without the glow its birth ends with.
A reborn minion's rim (`AddMultiplyFXRotation`), the light under it (`Particles_Transparent_ColorAsAlpha`) and its shards
(`AdditiveFresnelScroll`, the inner ones `AdditiveFresnelScrollInverse`) are drawn by their formulas with the clip's own
`_Intensity` and `_AlphaIntensity`: in the 7 s of `FX_Reborn_Idle` the net of its shards comes from 0.25 s to 4 s (0.6, the
inner ones 0.3), the rim goes 0.4 → 0.2 → 0.4 under it, and the other 3 s have the rim alone. The idle starts where its
birth ended; a minion that came with it shares the scene's clock. The light is drawn before the rim, which
stands 0.012 above it. A pack without these formulas keeps the fitted rim and light and no shards. The golden dragon takes the golden cards' banner atlas, where its mesh is laid out: the texture its prefab lists is blank there.
The sparks of these spells are particles and not drawn here. The simple tier leaves out the gleams, glints and shards.

### Particles (K3b)

`src/fx/` draws the particle effects of the pack's `scene/particles.json` (K3a, docs/assets.md "Particles"): a runtime
ported from R5's prototype (`research-particles.md` §3) with the format's types.

| File | What |
|---|---|
| `fx/types.ts` | the file's shape (`readParticles` checks version, effects, systems) |
| `fx/curves.ts` | MinMaxCurve / MinMaxGradient as Unity evaluates them (Hermite keys, stepped keys as `"Infinity"`), prepared into typed arrays |
| `fx/emit.ts` | births: bursts and rate on the 1/60 s grid, rate over distance along a moving emitter, the emitter shapes (a mesh emitter's triangles by area), start values; scaling modes (hierarchy, the node's own scale for `local`, the shape only for `shape`); randoms from a hash of (seed, system, particle, channel) |
| `fx/simulate.ts` | motion of one particle from its birth on the grid: gravity, force, velocity over lifetime (orbit too), the speed limit (dampen per 1/30 s), drag, noise (a smooth hash noise, not Unity's curl), rotation, collisions with planes that move; a cache per particle (forward continues it, a jump back restarts it) |
| `fx/def.ts` | an effect prepared (`EffectDef`: its runs, the systems drawn, the LOD ones; `NOT_SEEN`, `SEEN_AS`) |
| `fx/instance.ts` | an instance (`EffectInstance`: every birth of a run, sub-emitters at their parents' death or along their way; a looping system with `prewarm` born one loop early, P4n) |
| `fx/world.ts` | the instanced batches (one per effect and system) and the frame's attribute writing |
| `fx/materials.ts` | one shader program for all systems (render mode, blending rule and colour rule are uniforms and blend state); colour = texture x tint x `mul` x vertex colour, the material's Unity blend factors, premultiplied and multiply shaders, add-multiply (the alpha darkens only as much as the colour is bright: допущение), card debris lit |
| `fx/track.ts` | the lane `fx` of a step and the frame's effects (`playingAt`) |
| `fx/states.ts` | what the state of the cards starts: the hand's lights, the end of ice and reborn, a windfury's second attack, the arrow over the last of a triple |
| `fx/stars.ts` | the stars of the end of round (mesh renderers of the prefab) as one-particle systems riding their path |
| `fx/index.ts` | loading (only the effects the replay can play: `neededEffects`; their meshes before the first step, textures as they arrive), the instances of the events, `draw` |
| `fx/nodes.ts` (with `node-data.ts` the file's rows, `node-ops.ts` eases and curves, `node-math.ts` quaternions and matrices) | the mesh renderers of an effect's prefab posed by its FSM's ops (P2g: show, active, move, moveBy, position, scale with `{var}` and the `float` curve driving it, rotate, anim with its clip from the effect's file of `scene/clips/`) and its `RotateOverTime` (P2k, the coins), a pure function of the effect's time and its event's seed |
| `fx/meshes.ts` | those meshes of a playing event, with the scene's materials; a portrait slot shows the card's art (`hero.death`'s debris, the coin of `coins.sell` and `coins.buy`; `MESH_EFFECTS`) |

A particle that is a mesh turns about X and Y over its lifetime as its data says and is flattened by its own node's scale
after the turn (`uStretch`; the arrow of a triple, the waves of Violet Hold). `Particles_Transparent_ColorAsAlpha` takes
its alpha from the brightness of its texture and, in a pack with its formula, counts its colour twice (`_AlphaIntensity` is 1 in every material of the particles).

The clips of an effect also move the materials of its meshes, whether the pack names a curve `material._Color.r` or
`_Color.r`. A clip's `_UScroll` is the place of the picture, not the speed the material's own number is: the uniform
`place`, as for windfury's curls at rest (`render/wind.ts`; допущение: `windfury.burst` goes from -0.31 to 2 over a
texture that does not repeat). The burst's curls (`FX_WindBurst`) and those at rest (`FX_Wind1`) are two effects.

The arrow of a triple (`triple.last`) stands over a minion of Bob's while we hold two plain copies of it on the table and
in the hand (golden ones do not count) (допущение: the client's rule is its code); it lives by the effect's own time, so a
long stay in the tavern sees it end.

The lane `fx` (`fxEvents`, once per timeline) reads its times off the step's tracks, so effects keep time with the
choreography: the impact by the attacker's attack before the step (`m_ImpactDefHandles` ranges of the attacker: a
minion's or a hero's table; which value the game tests is not read) at the defender at `tl.impact`, turned to face the
attacker (not the attack spell's dust, rocks and trail: the recording shows none as the minion rises and lunges,
838-888, 1022-1062); a divine shield's shards as the shield breaks (`impact + 1130`; the effect's shards play 0.6 s into
it); a death's debris as the portrait goes (`Card_Play_Ally_Death` 0.5 s after its birth), the deathrattle's red smoke
0.47 s before; a summon from its card's appearance, riding the card, its clock running to the dust (0.983 s) while the card lands
(never before it, and after a turn of the table over the new table); a minion played from the hand likewise; Bob's new
row none (the recording shows neither motes nor dust around it, 659.3-660.5 s and 20.0-21.6 s; QA K3b m16); a buff's
sparks with its pulse (looping motes stopped at 1.2 s);
taunt and windfury gained; a trigger's star; a purchase's coin from our hero to Bob and its burst there once the card
is in the hand (`coins.buy`, its coin a mesh as the sale's, turned by its `RotateOverTime` as it flies: a random start of
whole degrees by the event's seed, then 600°/s about its own -X, 100°/s about +Y and +Z, so it shows its face and its
edge by turns as 34.95-35.15 s; P2k; the burst 0.23 s after the card's flight, `PART.buyCoin`,
QA P4h: 2098-2102 -> 2114); a sale's coins bursting on our hero (`sell`, video 189.617); a freeze over
Bob's row with the frost nova's ring sweeping the table from the freeze button (`freeze`'s `ShockwaveRing_mesh` by its
clip, its `_Intensity` fading; 60.97-61.4) and the mist of each frozen offer; a triple coming together in the hand; at a combat end with damage
one end-of-round effect per survivor of the winner (its tier the run, the opponent's run has one; its hover cut by a
warp of the effect's clock, a pure function), the burst at the winner's attack gem, the hero's hit once the last
burst has faded (the hero's impact table by the damage) and a knocked-out hero: `hero.death`'s State 3 (the FSM's
`show` hiding the actor: 0.5 s in the P2g data, 0 before; `fxTimes`) three frames after the choreography hides the
hero, 0.5 s after the hit (its State 2's cracks over the plate until then), with the debris of the hero's frame and
portrait (meshes, `HeroExplode`, its clip 33 ms ahead of their show so they have broken apart in their first frame;
the cracks held two frames over them, `HELD`; their lit materials add the effect's `Point light` by `LightBurst`,
`POINT_SHARE` 0.64; no crater, below; P4m, калибровка по видео 880.233-880.35) and
the table held 1.42 s after the hit (review P2g M1, QA P2g Q2); a sale's coin from Bob to our hero (`coins.sell`, its
moves in the world: the effect at the origin, the coin from where its container was put in its first frame); a triple's copies flying together (`triple.merge`, riding each) and the
golden card coming out (`triple.spawn`). The event's seed is a hash of (step,
object, effect). An event may end before its effect does (`until`, ms into its step): the end of round's effects as
the winner's hero rises from its gem, so the burst's last sparks do not fall on in the empty niche (QA K3b m15).

**Snapshot rule.** A still step (pause, a step key, seeking, reduced motion) has no particles: its end stays its
snapshot. A step played right on from the one before (`Playback.fxClock`: the first step of the run played on) draws
its own events at `t − start` and the tails of the steps before at `t + their durations − start`, a pure function of
(step, t, first step of the run). A tail never crosses a turn of the table (the frame stops at the first earlier step
that ends on another board) and is followed as long as the loaded effects can live (`EffectDef.horizon`). A summon's
dust and a reborn's glow stay with their card: their tail in a later step ends once the card has moved or gone by then
(QA K3b m15: no haze left on an old slot). An effect that stands on the table (`fx/standing.ts`) and has stopped keeps the
rule too: its last particles live out only in the run of steps it stopped in, for the game's time stands with a still
step and they would stand with it.

**Budget.** At most 3000 particles a frame (`PARTICLE_BUDGET`; the rest is counted as dropped); at x4 with more than 6
effects playing the LOD leaves out the dust born of other particles and the impacts' pebbles (`LOD_INSTANCES`). The
frame allocates nothing per particle: rows of the frame lists are reused, attributes are written into the batches'
arrays (grown only when a larger set of effects plays together). Their looks have their first draws before a step plays
them ("First draws" above): no program links while a step plays. `scene.debug.fx()` gives the last frame's live particles,
instances, batches, dropped ones and its CPU time.

**Order.** Particles draw over the table and its cards and under splats, numbers and the hand (render order
3 500 000); a triple on a hand card and the end of round's burst at the gem draw over the hand (3 650 000); all under
the screens' dim (P4e, 9 000 000): every effect of particles.json is a table effect.

**Loading.** particles.json is read beside the kit; the scene waits for the effects at most `FX_WAIT_MS` (1 s) past the
kit, then plays without them; a failure or a late arrival is a `missing-art` event (`particles: …`). A step's events
and instances are made in idle time when it starts (`SceneFx.prepare`, its own and the next step's), the batches with
them; the next step's actors too (`SceneView.prepare`, P4g). A still step (a seek, a step key) does the same since P4o,
for the step Play plays next: from a seek, that step's first frame built its actors and their programs' parameters
(47 ms at CPU x4, QA P4n). Dragged along the timeline, only once it rests (`SCRUB_REST_MS`). Card and table
pictures go to the GPU one a frame after its draw (three at once made a 70 ms frame at CPU x4; idle callbacks measured
worse).

**Calibrated by the recording, or assumed.** A sphere's volume takes its radius linearly (denser at the centre): a
fit to the shield's ring, not known of Unity; cones, circles and the donut stay uniform as in R5's prototype. A legacy
`_TintColor` of `Particles_Transparent` counts x2 on top of its `_Intensity` (the purchase's coins were dark discs at
x1). The divine shield's break is drawn at 0.73 of its size (`SHIELD_FIT`): the client's
data at the actor's scale give 1.37x the recording's broken ring (87 -> 100 -> 102 px over 15.833-15.900 s); QA K3a
found the same 1.4x in R5's prototype on the same data. The cause is not found (the impact flare needs its size over
lifetime multiplier as written; without it the flare is 17 px where the recording has 100-150). Systems drawn otherwise
than their data (`SEEN_AS`, `fx/def.ts`, P4i): a knocked-out hero's sparks a fifth as many and pale yellow (880.3-881.0:
about a dozen pale dots against 50-100 orange `GenFX_ManaMotes1`); a hero's hit flash of 5-14, deadly or not
(`hero.impact`'s `FX_Flare1_new`), 1.3x its size and a frame early (`FLASH_LEAD`, `fx/track.ts`): the recording's
white core is ≈250-400 x 270-400 px for three frames from the hit's (231.95, 545.57, 879.75: 16-26 thousand white px
at its peak; P4j, QA P4i Q2). The cause is not found.

**Meshes of the effects** (`MESH_EFFECTS`, `fx/nodes.ts`): the prefab root stands at the event's place with its own
scale, as the particles' (the frost nova's root keeps the world position it was authored at); a node's clip
`_Intensity` fades its materials (`uFade`, against the clip's first key), except a program that takes the clip's float
itself (below). Not drawn: the crater.

**The programs of S6** (`render/formulas.ts`): `buildKit` reads `scene/shaders.json`, and a program is drawn by its
formula only when the pack has one (`hasFormula`); an older pack keeps the look it had.

| Shader | Where |
|---|---|
| `Hero/Self-Illumin_Diffuse` | a weapon's frame, its sword and shield of durability, the jar of poison, the debris of a hero's frame |
| `Custom/Card/Unlit_2Texture2uv`, `Hero/Unlit/Unlit_2Texture2uv` | the banners and overlays of cards in the hand (minion, spell, weapon, hero, location, quest's tray) |
| `FX/CommonFX` | a sigil's birth (`constructed/sigil.ts`), the glows of the standard table that carry it |
| `Hero/Additive/Additive` | 81 materials: the glows and cracks of a summon, a weapon's birth, rays of the places, the button's glow |
| `Hero/Additive/AdditiveFresnelScroll` | the shards of reborn, the curls of windfury |
| `Hero/Additive/AdditiveFresnelScrollInverse` | the inner shards of reborn: their rims, so the cracks between them, glow (back faces culled) |
| `Hero/AddMultiply/AddMultiplyFXRotation` | the rim of reborn, the glow of a battlecry, the rays of "Your Turn" and of the Recruit sign; the particles with it (charge, rush, a quest's flares) keep rule 7 of `fx/materials.ts`. The dome of elusive keeps its fitted look (`FITTED`): by the formula a black blot covers the portrait, the cause not found |
| `Hero/Particle/Particles_Transparent_ColorAsAlpha` | the light under the rim of reborn and the other meshes with it; the particles by rule 9 of `fx/materials.ts` |
| `Hero/FX_Wind_Diffuse` | the leaves of the standard table (`STW_ChurchLeafs`, `STW_InnLeafs`): the sway is in the vertex program, still with reduced motion |

| `Hero/Diffuse/DiffuseAlphaMaskScroller` | every gem: attack, health, mana, rarity, the crystals, the coins, a poisonous and a venomous minion's drops. `_tint` colours the glow that runs over the gem and nothing else, `_Fade` is the light of the whole (`render/gems.ts`) |
| `Hero/Unlit/Unlit_Transparent2uvScrollMaskScroll` | the mist of stealth, a signature card's haze: one mask read three times is all of its opacity |
| `Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision` | the comets of immune: the red of the picture, its colour squared, lit |
| `Hero/Particle/Particle Additive Rotate UV` | the rings of silence: `_RotSpeed` / 20 radians a second, `_InitRot` in degrees |
| `Custom/FX/FX_XPBar`, `Custom/BaconLeaderboardArmor` | a leaderboard tile's health and armor, both up to `_Percent`: the noises run over the glass left of it, the armor ends there in a round cap |
| `Custom/FX/FX_SneakySmoke` | the smoke of the Fatigue card, through its window (below) |
| `Hero/Unlit/Unlit_Transparent_Desaturate` | a Death Knight's runes as the game greys or tints them (`Rune_*_Desat`, `_Red`, `_Blue` of `m_runeAssetTable`). The scene shows a card's own runes, `m_runeMaterial` of `Hero/Unlit_Transparent`, so nothing in a replay is drawn with it yet |
| `Hero/Diffuse/DiffuseReflection` | the frame and the back of a golden hero power (`Card_HeroPower_Frame_Golden`, `Card_HeroPower_HeroClass_Golden`): the reflection in `_ReflectionColor`, lit with the picture. In an older pack they are lit as `Hero/Diffuse/Diffuse`, without `_SpecTex` and `_ReflTex` |
| `Hero/Particle/Particles_Transparent` | the glass of a dormant minion and the smoke, dust and debris of the particles (`fx/materials.ts`): `_TintColor` x 2, `_Intensity` on the colour alone, `_Alpha` on the alpha, the ambient light by `_LightingBlend` (`withPool` brings both from the pool material: a summon's and an attack's dust `GenFX_DustA`, the beer, the skull of a deathrattle). In an older pack `_Intensity` counts on both and nothing is lit |
| `Custom/Card/UnlitTextureReflection` | the golden frames of the hand and the table (minion, weapon, location), the golden dragon, the coin: the reflection moves by seconds / 5 x `_ReflectionRotation` (an older pack: a twentieth of that), an empty `_SpecTex` or `_ReflTex` is white; back faces culled |

**Back faces.** A pass of `shaders.json` says `cull`. Ours are drawn from both sides but for the shadows of `Hero/Multiply/Multiply` and
`Multiply_AlphaFade` (`cullsBack`) and the formulas marked `cull`, which have `Back`: the shadow quad of a hero power (`HeroPowerShadow`, at the prefab's height 0) is not seen once the power lies turned over. The
middle of a golden back lies 0.003 under that quad, so ours had it in the shadow: about half as bright as its texture. A plain one's lies 0.036 over it.

**The programs of P2j** (P4l; `scene/shaders.json` `formula`, docs/assets.md "Shader programs"), drawn as read:

- **The frost ring** (`Hero/AddMultiply/AddMultiply`, `GenFX_ShockwaveFrostNova`): k = vc · 2 · `_Intensity` (its colour
  lit by `_LightingBlend`), rgb = saturate(t.rgb · `_Color`.rgb · k.rgb), a = saturate(t.a · (`_Color`.a − t.a) · k.a),
  Blend One, OneMinusSrcAlpha. The clip `FX_FrostNovaShockwave1` sets `_Intensity` 1 → 0 in 0.5 s: that is the number
  of the formula (`userData.clip`, `fx/meshes.ts` `clipFloats`), not a fade of the result, so the ring is twice as
  bright and its bright texels stay full blue while it falls (QA P4i: ours half as bright, gone 70-100 ms early). The
  other add-multiply programs (`FXScrolling`, `FXRotation`...) and the particles with `AddMultiply` (the end of round's
  stars, the triple's arrow, the taunt's sparks: rule 7 of `fx/materials.ts`) keep their reading; the formula would
  double them (the 2 · `_Intensity`). P4m compared the doubling with the recording (QA P4l Q3): a minion's impact
  (`Particle Additive + 1` at `_ColorMul` 2) is already brighter and wider than 14.7 s shows at 1, so only the hero
  choice's sparks take it (`SEEN_AS`). The cracks fit the recording read in linear space (below), but one linear rule
  for every effect does not (P4n, measured against the recording, the patches kept out of the tree):
  - every additive program (particles with dst One, `Particle Additive (+ 1)`, `Hero/Additive/*`, the cracks) reading
    its texture as sRGB (t^2.2), `+ 1` at its `_ColorMul` 2 from the section: the heroes not picked lose sparks and
    stars (blue / white px in x 900-1640, y 260-740 at +200…+350: game 1 807-1 067 / 2 676-1 991, ours now 2 201-478 /
    2 147-1 106, with the rule 1 587-394 / 1 591-1 065), a hero's flash and a minion's hit stay as they are (white px at
    the peak 33.0 / 33.4 thousand), the tables' glows as they are (≤ 0.3 % of px change);
  - the outline's program with its colours read in linear space and its result encoded (the reading that gives the
    recording's R ≈ 205 on paper): red px 3 100-3 560, R p50 149-154 against the game's 4 470-4 590 and 194-195 (858-870),
    ours now 5 000-5 090 and 226-255; the truth lies between the two readings;
  - the cracks' `_Color` (0.03, 0.08, 0.63) read in linear space would leave no white core: at the brightest texel
    (t · 17.18 − 0.42 = 16.8, x 2) R reaches 0.08 and G 0.25 while B clamps, blue lines; the recording's white lines say
    the client takes that colour as it is.
  So `CRACK_DECODE` stays the cracks' own calibration and the sparks keep their x2 (`SEEN_AS`).
- **The cracks** (`Hero/Additive/AdditivePower`, `FX_HeroCracks`): out = (t · `_power` · `_Intensity` − `_Strength`) ·
  2 · `_Color`, clamped by the 8-bit frame, Blend SrcAlpha, One. The clip `HeroCrackQuad_FadeIn` lowers `_Strength`
  from 15.88 to 0 in 0.483 s: only texels with t · 17.18 above it show, so the cracks grow from their brightest lines,
  which clamp to white (the white core of 880.183-880.217). The texture is read to the power 2.2 first (t^2.2,
  `CRACK_DECODE`): a curve fitted to the recording (P4m, калибровка по видео), not a linear-space client, whose
  hypothesis did not hold (P4n, "The programs of P2j" above). So read, its haze around the lines (0.1-0.3) stays a thin
  lilac over the plate and the arch's rim a thin line, as the recording shows; read as it is it saturated into a wide
  blue glow with a blue rim (QA P4l: 5-20x the recording's blue px). The timing is the recording's from the hit's flash
  (f52783 -> cracks f52811 -> debris f52814, ours 2133 -> 2600 -> 2650 ms of 32892's step 359): QA P4l's 33 ms came
  from taking the flash's peak (f52785) for its start.
- **The frost nova's wipe** (`fx/offscreen.ts`; `freeze`'s `RenderToTexture`, exported since P2j). Each frame the
  effect plays, before the scene (`View.before`, `SceneFx.prerender`), its `Root/Offscreen` (the ring `Ring_mesh` in
  Particle Additive + 1 at `_ColorMul` 2, the frost ground, the black disc `WipeMask_mesh` in `Custom/UnlitColor`, ZTest
  Always and ZWrite On, growing with the ring by `FX_FrostNovaWipeRoot`) is drawn by its own orthographic camera (13.96
  x 7.33 around `Root/RenderTexture`, near/far -0.54/1.84, looking down, the texture's top +z) into an 8-bit 350 x 183
  target with depth, cleared black. The play surface (`PlaySurface_FullUV_Alpha_FriendlySide`, its own material
  `GenFX_FrostAE_FrostNovaRender`, Particle Additive + 1) shows it: the white band that sweeps Bob's row (recording
  60.9 + 0.3-0.95 s). The surface is drawn while the wipe's clip runs (to 0.683 s, when the ring and the disc switch
  off) and after it, where the FSM sets the surface's `_Color` every frame from `RenderPlaneAlpha`: its `EaseColor`
  (the effect's op `color`, P2k) holds the default 2 s past the clips and takes it to black in 1 s (easeOutCubic), so
  the surface goes at 2.683-3.683 s (`surfaceShare`; P4m's hold of 0.25 s and fade of 67 ms, `SURFACE_AFTER`, stays for
  a pack without the op). The recording agrees up to its turn: light px of Bob's row 18 600 at the peak +583, 9 600 held
  +717 to +933, ours 7 500-8 300 (P4m's 2 200-2 400 from +700), gone with the table's turn (+980; QA P4l "3-wipe-tail").
  A freeze the table turns right after (the last step
  of the tavern) lasts to the wipe's end, `VIDEO.freezeWipe` 1 s (the turn cut it at +549); before more of the tavern the
  tail plays on in the next steps. The particles of `Root/Offscreen/ParticleFinalWipe` (`Particle Multiply`: they eat
  the frost ground in the target) are not drawn (`NOT_SEEN`): on the table they were dark blots over Bob's row.

### Finishers

A combat that a hero's strike ends plays the finisher the replay names for that turn: `src/fx/finishers.ts` and
docs/finishers.md (which numbers, how the client picks the effect, what is left out). The effect is one of the particle
effects, `finisher.<prefab>`, from a file of its own that only a replay with that finisher downloads. Emitters fly on
the effect's clips (`EffectInstance`'s `motion`), its materials are `FX/CommonFX` (`src/render/commonfx.ts`). Without the field, with an unknown number,
an older pack or low quality the hero lunges as before.

### Past a step's tracks: shakes, coins, a table's light

What the client's effects do to the scene around them is a pure function of the played steps and the clock
(`render/moment.ts`, the same clock as the particles'), so a seek and a shot see what a play sees. A still step has none
of it. Reduced motion has none either; the economy draws no effects and so no shakes, its coins and light still change.

| What | Data (37.2.2) | Ours |
|---|---|---|
| A hero knocked out (`hero.death`, `std.hero.win`) | State 3, 0.5 s: `MainCameraShakerAction` 0.3 for 1.0 s, `ShakeMinionsAction` 0.1 within 5 | `render/shake.ts`: a new offset at 60 a second, down evenly to 0 as iTween's `ShakePosition`; the minions below |
| A finisher | `CameraShaker2Track` of its Timeline (docs/finishers.md) | the same moments, amounts and intervals; down evenly to 0, the data's curve is not in the pack |
| A blow | `AllyAttack_WorldImpact_AnimEvents*`: `StartShake` at 0.017 s of each impact's `CameraShaker` (`m_Amount`, `m_IntensityCurve` a line down to 0) | `render/shake.ts`: 0.01 for 0.15 s, 0.03 / 0.25, 0.11 / 0.3, 0.3 / 0.45 at a minion's `impact.small` … `.mega`; 0.01 / 0.15, 0.05 / 0.25, 0.22 / 0.3, 0.6 / 0.45 at `hero.impact*` |
| The minions under a large and a mega blow (`ShakeAllMinionsRandomMedium`, `…Large`), within 5 of a knock-out (`ShakeMinionsAction` 0.1) | `spells."minion.shake"`: the clips `medium*`, `large*`, `small*` in four directions, back to `Idle` from half of the clip over 0.491 of it | `render/hops.ts`: each minion hops its own way (between two clips their mix: допущение), the attacker does not (допущение: it is in the air). A pack without the clips: a shake of 0.1 in place, as long as the camera's |
| Bob's row freezing | `effect:freeze` Action 3, 0.683 s: 0.02 for 1.0 s | the same |
| Gold spent and back | `ManaGemUsed`, `ManaGem_Restore` 0.5 s, `ManaGemBirth` (shown from 1.017 s, dropping to 1.55 s) | `render/coins.ts`, between the recording's levels 1 and 0.44; the birth's comets, shards and flash are `ManaSpawn1` of `actors."gold.coin"` by `mana_spawn_edit` (`fx/coin-birth.ts`), one a new coin, all from the change of the gold |
| The light after a turn of the table | `BaconBoard*SkinBehaviour`: delay 0.5 s, 0.25 s over | `turnedAmbient`, from the turn (допущение); seen on skins only |
| Windfury's curls | `FX_WindFuryCurlsIdle` 2.6 s, `…Idle2` 3.0 s: `_UScroll`, `_Color`, `_MainTex.scale.y` | `render/wind.ts`: `_UScroll` a place, not a speed (its texture is clamped) |

Only the picture of the table shakes: hit testing, the marks and the player's own layer stay where the table rests.
Not done: the knock-outs' `SetTimeScale` (down to 0.1 for about 0.2 s). Its curves run in the time they slow, and our
times of the same moments come from the recording, slowed already; how the two meet needs a recording of a knock-out.
Nor do the data settle it for Constructed: `AnimateFloatV2` has a `time` of 0.8 over keys that end at 0.2, and the
explosion's slow second lasts about 3 s if that stretches the curve, 0.75 s if it does not.

### P4h: by the recording, not the data

Where the recording and the client's data part, the scene follows the recording (the brief's rule):

- `hero.death`'s crater (`EndGame_CraterPlayer`, a brown blast) is not drawn: the knocked-out opponent's socket shows
  BaconBoard's orange back plate (`HeroBackPlate_opponent`, `HeroBackplateB`; 880.2-881.15). The combat table has it
  switched off in its prefab (no renderer in the pack), so the combat draws the tavern's plates, as a decal: their top
  stands above the hero zone's point where the cracks and debris start (P4i). A plate shows only in the socket of the
  hero knocked out, from its crater until the table turns (`SceneState.crater`, `plateShown`); a living hero's empty
  socket, as it flies out to hit, stays dark (QA P4i Q1). Its debris are drawn with their clip; a mesh whose clip did not load is not
  drawn (its rest pose is the whole hero; review P4h M2).
- `hero.spawn` / `hero.spawn.opponent` are not played: their data hide the actor 0.68 s behind a glow, the recording
  shows the hero card from 7.8 on. The white-blue sparks of 7.9-8.2 have no source in the pack.
- The hero's way in after the pick is the recording's up to the light (the picked card's place 7.8, the middle
  8.27-8.6, held there to 8.9): `GameStart_HeroSocketIn_player`'s offsets are of a parent the pack does not place; only
  its fall and turn are used, from the light on. The recording is cut there (8.917-9.033 dissolve frame 534 into 542;
  QA P4h Q2), so the light, the fall and the Recruit sign follow the client's data, the sign never over the dark.
- Refresh: the old row is hidden at once (`refresh.out` lifts it 0.25 s); the new row comes from under Bob as measured
  (`fromBob`: the client's missile from the button is not seen), its size and height by `refresh.in`'s clip
  `Bacon_MinionSwap_SpawnIn` and its tier flags at the spell's `Action Impact` (0.8 s), as the recording has them (QA on
  hs-assets-next), with the clip's wobble (`SPAWN_IN_TURN`: one of its three variants per offer by the card's id, where
  the FSM draws at random; P4i); not the dust at 0.8 s (none in 659.3-660.5).
- `hero.death`'s dust wave, rubble, glowing debris and the smoke left on the crater are not drawn (`NOT_SEEN`,
  `fx/world.ts`): 880.25-881.15 shows the debris, the flare and a few sparks only. A hero's hit of 5-14 draws no big
  soft orange motes falling under the socket (`hero.impact`'s `FX_Sparks2_new`, 2 s): the table is clean there from
  +300 in the recording (231.95, 545.57, 879.75); they were QA P4i's "yellow haze" (+100..+765; P4k).
- A deathrattle's death draws its pink-red smoke without the skull of its data (`deathrattle`'s `FX_Skull`, `NOT_SEEN`;
  recording 15.6-16.8 shows none, QA P4k: ours a big white skull for 1.6 s; калибровка по видео).
- The table turns as a whole (`TurnStart`, `CombatStart`; P4n): the objects of the table before stand whole until the
  swap (+17) and fade with it over the next, whose objects (Bob and the buttons, the opponent and its medallion) stand
  whole from the swap: Bob over the leaving opponent (QA P4l Q6), never a fade of Bob over his socket's orange plate (QA
  P4k).
- A purchase's coin bursts at Bob 0.2 s after the card is in the hand (`PART.buyCoin` 197: калибровка по видео, 2100
  -> 2112; P4i's 230 was 33 ms late, QA P4i; P4k).
- The `material` op (the triple's glow `_Intensity`) is not drawn: its glow is the particles of `triple.merge/spawn`.
- A triple's copies are matched by cards.json (the normal card whose `golden` the hand card is), else by `<id>_G`.

### Where the tables come from

The pack's `scene` section (P2b, docs/assets.md "scene") is the source when the manifest has it (`scene.file`,
`scene.fsm.file`; `src/render/section.ts`): boards in world space; actor templates without their root's own
transform (`minion`, `minion.premium` for golden cards, `hero` and `bob` with their frames attached under `*/Mesh`,
`hero.power`, `button`); keyword spells (`taunt`, `taunt.premium`, `divine.shield`, `reborn`, `poisonous`,
`venomous`, `windfury`, `stealth`, `frozen`, `deathrattle`, `damage`) under the actor root with their prefab
root, in the idle pose their FSM's birth state tweens to (the scale of `iTweenScaleTo`, the nodes `SetVisibility`
shows; a spell whose FSM has no such state shows all its renderers). The portrait slot is `Actor.m_portraitMesh` /
`m_portraitMatIdx`. The pack's `models` are not used then.

Only what the replay draws is built (review P2d m6): `neededTemplates(replay)` names the templates its frames need (the
table set, the golden frame and keyword spells only when a card has them, Bob's spell token with a spell in his row,
trinkets...), and `sectionKit` downloads only the meshes those templates use (a first pass of each build with a
stand-in geometry names them). `kit.ensure(names)` builds more later the same way. The template `screens` is the
screens' actors and the tables' corner rigs (`kit.screens`, screens/): every `screen` object asks for it, and the
corners are in every step, so a replay always has it.
With 37.2: 58-67 meshes, 0.60-0.79 MB at the start for the fixtures and the R4 replays, where every actor and spell
was 245 meshes, 1.83 MB. A node an Animator pose switches on (`active`) shows by its renderer flag; one it switches off
hides with what lies under it.

The combat table stands in its combat pose (gaps.md B8): the prefab keeps the corners of `Default_C_Board` in their
tavern pose with the combat half (`*_CombatPhase`) turned over under the table, where the game's controllers
`BL/BR/TL/TR_Corner` turn each corner over on the way into combat. When the section has the corners' `animators` (P2d,
docs/assets.md "Animators"), the corners of both tables are drawn by the corner rigs of `src/screens/` (below,
"Screens"), which turn them by their clips and stand in the pose their states end in (`p`, `r` and `active` of each
node; its own `s` stays); the still tables leave them out. Without them the scene turns every
`*_C_Board/Corners/*_Corner` 180° about X and leaves the rest as the prefab has it (`combatPose`): the scale y 0.1 of
`TL_CombatPhase/Root` stays, the PC client keeps it (P2d QA: the board's FSM changes it on phones only). The tier flag
of `Card_Play_Ally` (`TierShield`, hidden in the prefab, shown by the code) becomes the template `tierShield` around
the shield's center, over Bob's minions; Bob's own tier is `tierBadge` (`BaconTechLevelRibbon` without its banner,
around its shield), the flag standing in for it in a pack without it.

The hand stays the pack's card renders (P2c: name, text and tier mark are in the render; the client's hand card has
them as UberText, not as data). A minion in the hand whose attack or health is above its base (`attackTone` /
`healthTone` not `plain`: a buff before it is played) gets the pack's gem (`ui/minion.attack`, `ui/minion.health`)
with the live number over the render's printed one (`RENDER_GEMS`, px of the 512 x 776 render: the gem pictures cover
the printed gems, sword and spike included, the number on the printed number's place and as tall; a golden card's
frame has its own, smaller and further in; fitted by eye on four renders, 17.12); a stat as printed keeps the
render's. The full-card preview of a minion on the table, in the hand or offered (`CardSpot.stats`, `statArt`) gets the
same over its render, on a canvas laid on the `<img>`: only a render of that shape (the pack's; the CDN's and the
Manacost API's have their gems elsewhere), and never in a Constructed game. The cards lie in the fan of the recording: four cards at x 710-1127 px, 120 px wide, the inner tops
at 935 px and the outer ones 17 px lower, tilted ±12° (outer) and ±4°; up to seven cards that fan's width and tilt.
From eight cards on the recording's fan is wider and rounder (6:04, 8:36, 13:56): centers over ≈ 455 px, the outer
cards tilted ±27° and ≈ 44 px lower, up to the gold plaque (the cards' tier marks within 8 px of 13:56's). In every
fan the cards' tops lean away from the middle, the left ones' to the left (9:05). A golden
card without a render of its own (P2f) is the dark stand-in with its name, in the footprint of a render (no taller
than the cards beside it). Bob's tavern spell is the 3D token (125 x 160 px at (1165, 391) as the recording's
(1167, 390)), without its price: the file has none.

Until the pack has that section, the boards and templates come from the R3D export at `/scene-data/` of the same
host (`tavern_full/`, `tavern_full_spec.json`, `combat/`, `combat_spec.json`; the golden minion there is
`Card_Play_Ally` with the switcher's gold frame and silver gems), the keyword spells from the pack's `models`. The dev server of this package serves `/scene-data/` from `HP_SCENE_DIR`; the
player's dev server has to do the same until the section is in the pack. Nothing of it is in git. That path is for
development only: it has no combat pose of the corners (the board as the prefab has it) and no tier flags (Bob's tier
is a dark disc with the number, Bob's minions carry no flag).

## Screens

`src/screens/` (README there) draws what the game shows over the table, by frames of the owner's recording and the
client's data:

- **Hero choice** (`Choice` step, `HERO`): the offered heroes (`hero.choice`) with their ribbons and names, the armor
  shield with its number from the start (the hero the file shows its own, the others cards.json's `armor`, P2h; none at
  0 or unknown: no empty shield), Reroll with its token until the pick, the number on the token at its `CostText` (the
  armor's picture of it: the free reroll's 0 green, a price after a reroll white, recording 0:02 and 3.75), its word
  kept right of the token ("Заменить" shrinks into the room; P4i), the banner with the lobby's minion types under its title (the
  header's `summary.tribes`; the banner is no card: its `words` hold the picture's key, `cardAt` finds nothing there),
  Confirm grey until the pick and blue after it, the table darkened; after the pick the others go and the picked hero
  comes down onto ours. The heroes not picked break up where they stood (`hero.choice.out`, P2i: the DEATH spell of the
  choice's actors, the frame's debris, glass shards and sparks) 0.25 s into the step after the choice, as the
  recording's flakes and sparks show from 7.85 s (калибровка по видео); drawn over the dark (`ORDER_OVER_DIM`), as
  they are bright over the dark table there. The recording shows white flakes, white stars and blue sparks, no gold or red glass (7.85-8.0: 0 yellow
  and 0 orange px; QA P4k Q5): the glass shards (`FX_Debris_Glass1/2`) are not drawn (`NOT_SEEN`) and the stars
  (`FX_Sparks1`) are white (`SEEN_AS`, not their material's yellow `_Color`; калибровка по видео). Both sparks at their
  program's `_ColorMul` 2 (`SEEN_AS` `mul`; P4m): the blue sparks show as 7.9-8.2 has them. Not for every system of
  `Particle Additive + 1`: a minion's impact is already brighter and wider than the recording's at 1 (14.7: 882-889),
  2 only widens it (P4m, the general check of QA P4l Q3). Fewer white flakes than the recording's stay: the frame's
  debris (`FX_Debris_frame1/2`, `Hero/Self-Illumin_Diffuse`), not a program of the formula.
- **The banner's purple haze** (P2k `hero.choice.banner.motes`: `BannerBacon`'s `FX_Anomaly_FloatyMotes` and its smoke,
  looping, the smoke prewarmed): from the banner's coming in, at its place and size (the root's own 1.75 in the effect),
  over the dark (`ORDER_OVER_DIM`), stopped and gone with the banner after Confirm (`until`: the choice's step plus
  `SCREEN_MS.heroOut`; the recording 0:02-7.6, gone at 7.7 with the banner). Ours is fainter round the banner's top than
  the recording's.
- **Rerolls and locked heroes** (the file's `H` lines, Hearthpulse P1b; P4k): `heroRerolls` reads the step's lines
  into the slots as offered, before each reroll and at the pick (the `C HERO`'s options; lines that end on other heroes,
  or miss a slot of the offer, are left out: the step is drawn as without them). Each offered hero's object carries its
  token's number (`attack`), its rerolls left (`health`: 0, the plate empty), its lock (`rank` 1) and its slot before
  each reroll (`history`, whose heroes load with the step's textures). In the step the heroes show as offered; the
  k-th reroll is pressed at `rerollAt(k)` (0.5 s, then every 0.9 s: ours), the rerolled slot's plate empties 0.333 s
  later when its rerolls are used and at 0.483 s it turns into the new hero with its armor while every token shows
  the new number (калибровка по видео: press 3.267, plate 3.600, swap 3.750); the pick comes 0.6 s after the last swap
  (`heroPickAt`), at 1 s as before without rerolls. The blue-white glow over the rerolled portrait (3.383-4.6) is a
  spell the pack does not hold: not drawn. A hero offered locked shows the grey plate with the padlock in its ribbon's
  place (`Locked hero bg new`: the ribbon's mesh, place and shader; which node the client switches on is not read, and
  no recording shows a locked choice: не сверено); its token follows its line as any other's (the log keeps `left` for
  locked slots too). Without `H` lines: every token's green 0, no lock, as before. Lines that describe no choice of the game draw it
  as without them too (`heroRerolls`, review P4k m1): a reroll that does not lower its slot's rerolls left, more than 16
  rerolls (`MAX_REROLLS`), more lines than the offer, 16 rewrites of every slot and the pick.
- **The Deity's medallion** (P4k; the header's `deityDbfId`, Hearthpulse P1b): `hero.deity` (`Card_Play_Hero_Deity_Sigil`,
  P2i; `Deity_Medallion` on, as its FSM's `Spawn` switches it) at the client's secret zones (`SECRET_ZONE`), over our
  hero from the first turn on and over the combat opponent's in a combat, never over Bob and not on the hero choice
  (the banner draws its own, as before). The recording shows it there the whole game (scanned every 6 s: ours from 9.3 s,
  the opponent's in every combat, 858 s, still at 880.6 s over the exploded hero's socket); the zones project within 5
  px of it (961, 725 / 964, 112 against 958, 720 / 960, 118: the hero frame's own offset of the zone is not read). One
  sigil for every Deity: the prefab's own texture (`Sigil_Deity`), no portrait slot (P2i), so the Deity's id only says
  there is one. Ours fades in 300-400 ms after the table lights up (9.2 -> 9.3; калибровка по видео). Its spawn (cut
  out of the recording) is not drawn.
- **The medallion by the Deity's sigil** (P4l; Hearthpulse P1c, `sigilsOf` of `@hearthpulse/hpr`, docs/hpr.md). A file
  with sigil lines draws the medallions only where they are: ours from its `E` line (turn 1) on, the opponent's in the
  combat it is revealed in (an opponent without one has none: P1c found sigils in 10 of 15 lobbies with a Deity, and the
  header's Deity alone would draw them all); it goes with its `X` (with the opponent's table, as its hero: review P4k m2,
  never over Bob as the table turns back). Our sigil is a secret of ours: no trinket. A file whose header says it writes
  the sigil (`deitySigils`, P4m; review P4l m1) goes by its sigil lines even when it has none: no medallion then (a
  lobby whose Deity shows none). An older file without sigil lines (before P1c, no `deitySigils`) draws by
  `deityDbfId` as above, always light, with no number.
  - **Dark** (`used`): the Deity awoke in this combat (`exhausted`: `EXHAUSTED` 1 in a combat step; the tavern's 1 -> 0
    of every turn is left out, docs/hpr.md). The medallion turns over to its dark face by the root's clip
    `HeroPower_Used` and back by `HeroPower_Restore` as the sigil resets (`DEITY_FLIP`, clips.json: rotation and height;
    dark it lies turned over about Z and 0.145 higher). The recording: "3/3", over at 156.7, dark 157.8-164.3 and back
    as the combat ends (164.3; the tavern's reset); in the last combat over and back three times (853.5, 858.0, 862.5,
    865.5, 869.0). The flip starts with the step that brings the change (the sigil's own block is no step) and runs on
    into the next one (lane `tail`).
  - **Progress** (`attack` / `health`: `QUEST_PROGRESS` / `QUEST_PROGRESS_TOTAL`, 0-99): as it rises the medallion shows
    "2/3" at `ProgressText` in the pack's digits (Belwe with its black outline, the client's `Belwe_Outline`) as the
    sigil's FSM does it at each trigger (P2k, particles.json `effects."hero.deity.action"`, `SCREEN_MS.deityProgress`):
    `ShowText` grows it from nothing in 0.4 s by easeOutElastic (1.36x at 50 ms), `HideText` (a sequence, fsm.json
    `sequence`) holds it to 1.15 s, shrinks it to nothing by 1.35 s (easeOutQuad) and switches it off at 1.55 s. The FSM
    starts 17 ms ahead of the step that shows the change (калибровка по видео: the recording's first frame has it at 0.48,
    198.87, the FSM at 17 ms 0.53; 1.35x at +33..+50 against the FSM's 1.36 and 1.29; at +1234 the recording shows none,
    the FSM a quarter of its size; "2/3" 42 x 27 px). In the object's `splat`
    (shown) and `hurt` (its size less 1), 0 in every snapshot; on into the next step (lane `tail`); not faded by the next
    attack as a damage splat is. Hidden while the medallion faces down. The flip's clips run 33 ms ahead of the step's
    start (`DEITY_FLIP.lead`: on its edge at +100..+133, dark at +167 as 156.6-157.9; P4m).
  - **Its triggers' flash** (P2k `hero.deity.action`): each trigger (the progress rising; the last one, as the Deity
    wakes) plays the FSM's `Starburst`, `FX_StarBurst` under the number from the FSM's start, at the medallion: 0.5 s of
    emission, each flash at its brightest half way through its 0.8 s, gone by 1.3 s. The recording: the yellow burst as it
    wakes (156.9-157.7, 869.0) and the corona round "2/3" from +433, brightest +733..+833, gone by +1033 (199.3-199.9).
    Ours keeps those times. It is drawn at 0.7 of its size (`STARBURST_FIT`, калибровка по видео, P4q): the client's
    data gave a corona ≈40 px past the rim and +125 brightness at it, the recording ≈20 px and +77 (QA P4n §3.1); the
    cause is not found (as `SHIELD_FIT`). As the Deity wakes the emitter goes over with the medallion (`flipMotion`, by
    the data): `FX_StarBurst` is a child of the sigil's root 0.22 under the medallion, and `HeroPower_Used` turns that
    root over about Z and lifts it, so the flash swings out to the side (+167) and burns over the dark face (+433..+933),
    as the recording shows (QA P4n §3.2); a rise of the progress keeps it under the medallion.
  - **Its spawn** (P2k `hero.deity.birth`: `RootShadowVFX`, the purple glow and motes of `Spawn` -> `Activate`) is not
    played: the recording shows nothing of it where the medallion comes (ours as the table lights up, 8.9-9.3 s; the
    opponent's with its hero as each combat starts, 13.45-14.3 s): the client plays it before, in the dark or the shop.
  - Not drawn, for want of data: the red ring and pink shards as it turns back (164.2-165.6, 858.0, 865.5): a spell of
    the server's (P2k: in no prefab of the sigil; `Power.log` of a game with N'Zoth dying in a combat would name it).
- **The minion types' picture** (contract with the pipeline, review P4i m4): `heroChoice.minionTypes.<KEYS>`, `<KEYS>`
  the file's keys upper-cased, once each, sorted ordinal (`ABERRATION,DEMON,ELEMENTAL,QUILBOAR,UNDEAD`), joined by
  commas, whatever order the file has (`minionTypesKey`). Drawn at the banner's `CaptionText`; no keys, a key that is
  not capitals and `_`, or a pack without the picture (37.2's has none; P2i): no line.
- **After the pick.** What a choice gives (a new hero power, room in the hand, damage, a summon, Bob's row held back at a
  turn's start) starts at the pick (`SCREEN_MS.discoverPick`; Constructed `CHOICE_PICK`), never while the cards still
  come in: `test/choices.test.ts`.
- **Discover, trinket, quest** (`Choice` step): the card renders in a row with the green line of a card to pick, the
  banner "Choose One" (`choice.banner`, at the board's bone `ChoiceBanner`) and Hide (`choice.hide`); at the pick what
  it gives (hand card, trinket) arrives; in the next step the others, the banner and Hide vanish within a frame and the
  picked card stays 0.27 s, then goes into its hand card in 0.1 s. Each card keeps its picture's proportions (Manacost's
  renders are 512 x 691 and 512 x 705, the pack's 512 x 776). The green line is made of the picked picture's own alpha
  (`render/halo.ts`): its outline grown by 0.17 of a unit, so it goes round the card evenly whatever its size and place in
  the picture. It is made once, when the card is picked.
- **Recruit sign** (`phase.banner`, `BaconTurnIndicator`): at the first tavern turn, the one the hero choice leaves
  into, it pops up from the light as its FSM tweens it (0.33 s), stays 0.3 s and shrinks away towards our row in 0.22 s (a fifth of
  its size, 12 px lower, then gone); hidden in every snapshot. The
  recording shows it there and after the last combat only (no step of the file stands for that one), never a Combat
  sign.
- **End turn plate** (`end.turn.button`, at the bone `EndTurnButton`): its grey face up (the end of `ENDTURN_WAITING`),
  "Combat" in a combat, from the middle of the table's turn; no word in the tavern, where the game shows the turn's
  timer, which the file does not hold.
- **End screen** (`End` step with a place): `BaconTwoScoop` by place (Duos: top 2 win) with our hero and the place's
  words, piece after piece over the table going out of focus. In Duos the frame holds two heroes: ours and the partner's of the
  header (`partnerHeroCardId`, `FrameContext.partnerHero`, the frame object's `look`), else the partner glyph
  ([duos.md](duos.md) "The end of the game").
- **Behind the end screen** (`render/behind.ts`; Battlegrounds, Duos, Constructed): the table goes out of focus and loses
  its colour, the end screen's own parts stay sharp. In the client this is a full-screen effect that its code starts; the
  pack has no number of it (the screens' components come without fields, their FSMs hold only sounds and the first scale;
  the one `BlurVignetteAction` with numbers, 0.1 s and vignette 0.3, is the Recruit sign's). So the look (`BEHIND`) is
  measured on the client's screenshots of the wiki ([Battlegrounds](https://hearthstone.wiki.gg/wiki/File:Battlegrounds_Victory.png),
  [Standard](https://hearthstone.wiki.gg/wiki/File:Play_mode_victory.jpg)) against our frame of the same table: colours go
  0.88 of the way to their brightness, the blur is a Gaussian of 0.0045 of the frame's height (≈ 5 px of 1080), the
  brightness stays, to the corners. The time is the recording's 130 ms, in Constructed the screen's own fade (допущение).
  `SceneView.drawEnd` draws the table without the end screen, copies it, blurs a copy 360 px high once and, while nothing
  moves, only shows that picture under the end screen's parts: the table and its idle effects stand still. A step that
  plays, a picture that arrives, a card under the cursor or another size takes it again. Low quality keeps the colour part
  only (`test/behind.test.ts`). An actor says what it is by `over` (drawn sharp) and `behind` (how far).
- **The dark behind the hero choice and the mulligan** (`Veil`): the client turns the table's light down to a dim blue, no
  blur. Not in the pack either: `DIM_LIGHT` multiplies the table by 0.15, 0.2, 0.31, measured on
  [a hero choice](https://hearthstone.wiki.gg/wiki/File:Battlegrounds_-_Choose_a_Hero_armor.jpg) and
  [a mulligan](https://hearthstone.wiki.gg/wiki/File:Mountain_Giant_during_the_mulligan.jpg) of the client (within 6 of 255
  on the mat, the frame and the pads; only the mulligan's curtains come out darker, 14 for 30). Black at 0.74, as before, was too light and too brown.
- **Corners of the tables**: drawn by one rig per corner in every step, the combat face up in combat. When the table
  turns (at the middle of the table's turn; until then the corners stand as the step before left them), the combat
  table's Animators play `*_FlipToCombat` (into a combat; it plays on into the next combat step) or
  `*_FlipToShop` (back; it lengthens the `TurnStart`) from the Animators' own clip files (`scene/clips/index.json`; else
  `clips.json`), fetched after the scene starts; until the clips
  arrive the corners stand in the pose their state ends in. The tavern face is `*_ShopPhase/NCE_GroundCorners_*`, as
  the tavern table's corner FSM shows (it hides its own corner on COMBAT and shows it 1.483 s after SHOP).
- Words are the pack's text pictures (P2f, docs/assets.md "Text pictures"), facing the camera at their node (laid flat
  where the node stands up); the Recruit sign's name is drawn on its curved strip (`renderOn`).
- A pack without the screens' actors shows the offered heroes as card renders without the darkening, banner and Confirm.

| Step | Screens' time, ms | Source |
|---|---|---|
| hero choice: in / pick | 400 / at 1000 | recording 0:00.2-0:00.6; the moment of the pick is ours |
| after the pick: the others go / the picked hero comes down | 150 / 100 + 300 | 7.6-7.7 s; shortened (the game shows our hero alone in the dark for 1.3 s) |
| Discover: in, grow / pick | 70, 130 / at 550 | 169.80-169.93 s |
| Discover: the others vanish / the picked one stays, flies | 17 / 270, 100 | 175.50-175.9 s |
| end: grey / frame / swords, wings, crown | 130 / 200 + 330 / 650, 900, 1050 (+200) | 883.67-884.87 s |
| corners into a combat / back | 1000 / 1267 | clips `*_FlipToCombat` / `*_FlipToShop` (the bottom right one 1.267 s) |
| Recruit sign: pops up from the light / stays / goes | 330 / 300 / 220 | its FSM (`iTweenScaleTo` 0.33 s, linear); after the recording's edit 9.283-9.50 s, gone at 9.517 (QA P4h Q2: not over the dark) |
| Discover: the banner / Hide | with the cards (70) / 50 + 150 | 169.80 / 169.85-170.0 s |

## The Constructed table (P4r)

`createScene` takes a replay of either kind (`SceneOptions.replay: AnyReplay`, `parseReplay` of `@hearthpulse/hpr`).
A Constructed one is drawn by `src/constructed/` on the same renderer, actors and tracks; the Battlegrounds code paths
are untouched (`sceneSteps(replay)` picks `StepScenes` or `ConstructedScenes`, both `SceneSteps` for `Playback`).

| Piece | File | What it is |
|---|---|---|
| Layout | `constructed/layout.ts` | what only Constructed has: the opponent's hand along the top, the decks at the right edge, weapons left of the heroes, secrets in the client's `ZoneSecret`, the card being played large left of the middle, the mulligan's row, the opponent's mana; set in pixels of 1920 x 1080 and put on the table by `unproject` (калибровать until a recording of the Constructed client) |
| Snapshot | `constructed/snapshot.ts` | `snapshotConstructed(frame, ctx)`: both heroes, hero powers (used since their side's turn started), weapons, rows (minions and locations), secrets (ours face up, theirs card backs), our hand (the mulligan's row while the frame is the mulligan; the Coin joins after it), the opponent's card backs, the decks with their number, our mana on the table's counter (`gold/maxGold`: available / RESOURCES + TEMP_RESOURCES), theirs at the top right, a Discover's cards with banner and Hide (the Battlegrounds Discover screen), the card being played (alpha 0 at rest), the combat table's corners and end turn plate. On the end the losing hero's socket shows its back plate (`crater`) |
| Choreography | `constructed/choreo.ts` | `choreographConstructed(prev, step, next)`: our card from the hand to its place (a minion, weapon, location, secret, hero) or, for a spell and any opponent's card face up, the card shown large (in 180 ms, held 650, out 200; our spell instead rises in its glow and bursts, `CAST`) while the effect lands; hero power and location flash; the minion's and the hero's attack of Battlegrounds (`attack()`); damage numbers at the impact (the hit's own splat, gone within the step), popped shields, deaths (`deaths.ts`), summons dropping in (`summons()`), drawn cards from the deck to the hand, the mulligan's marks and new cards, the row to the hand after it. Every track ends on the next snapshot; what the client lets run while the player goes on (lanes `tail`, `look`) goes to `Timeline.carry`, and the next step played right on takes it over without getting longer. Files: `times.ts` the times, `moves.ts` cards in and out, `deaths.ts` what leaves the table |
| Steps | `constructed/steps.ts` | `ConstructedScenes`: contexts, snapshots, timelines and durations of the steps, cached as `StepScenes` |
| Pack | `constructed/looks.ts` | the one place a Constructed replay meets the pack (below) |

What stands on the table is exactly the frame's cards (a card dying in the step only during its animation); the
opponent's hand and secrets have no card id (AC15's rule for the opponent's hidden cards). The table is the
Battlegrounds **combat** table (`board: 'combat'`), its corners turned to combat, the end turn plate without a word
(with P2l's pack the standard table of P4t below draws all of it): until P2l brings the Constructed board, end turn button, mana crystals, deck, card backs, weapon, secret and end screen,
the existing actors stand in — heroes (`hero`), hero powers, minions (a location as a minion), the Discover screen,
splats — and two flat stand-ins of `FlatActor`: `weapon` (round portrait, attack and durability) and `counter` (a
number on a dark disc: a deck, the opponent's mana). No particles for Constructed yet (`fetchParticles` is not called).

**The pack and the CDN (`constructed/looks.ts`).** The pack of P2k has no Constructed card. A card its `cards.json`
does not know is never asked of the pack (no 404 in the console): its render (hand, mulligan, Discover, the card being
played) comes from the CDN as for any card the pack lacks; its portrait (a minion, a hero, a weapon, a hero power, a
secret) is cut out of the CDN's render (`#art:<type>` on the URL: the square around the portrait by the card's frame,
measured on renders of 360 x 497; a square CDN picture is the bare art, taken whole), 256 px. A card back is the pack's
`card.back` image once it has one, else the scene's own (purple, gold rim). When P2l's pack knows a card (art and text
on request), its art comes from the pack. P2l's contract (docs/assets.md "The standard game" on its branch):
`manifest.standard.cards.file` = `standard/cards.json`, each card's `art` the file of its portrait in the common `art/`;
the player loads it and passes it as `SceneOptions.standardCards`: a card with `art` is drawn with the pack's portrait,
its stats colour the numbers (`standardBook`); renders stay the CDN's (P2l: not in the pack). Without the section (P2k)
nothing changes. A pack without it plays as above.

**What a play was aimed at (`constructed/aim.ts`).** `P n t` and `U n t` name the target (docs/hpr.md, `playDetails`). A
played card, a hero power or a location with one draws, while its step plays and with the step marks off too, a red
arrow to the target with the ring and crosshairs of an attack's marks (`Timeline.aim`, `Playback.overlay`; in and out
over 120 ms), gone at the impact. It starts at the card itself when it stands on the table (a minion's battlecry, a hero
power, a location), else at the hero who played it (a spell); a spell at its own caster has the ring alone. The colour is
the client's; the arrow's shape is our marks' (the client's `TargetReticle` is not in the pack), and so is its time
(калибровать): a spell's from the step's start to its impact; a hero power's and a location's 600 ms (`CN_MS.aim`; 350
to the impact without a target); a battlecry's 600 ms after its card has landed, so its hit no longer comes with the
landing. `-`, a card back or an unknown id has no arrow and the old timing. On a still step nothing of it is left; the
step marks then name the same source and target. A spell with an accent of ours (`play-effects.ts`) shows it where the
target stood at the impact; without a target in the middle of the board. The caption's "→ target" keeps the card aimed
at when the step turned it into another. Not done: a second target of one card, the arrow's growth from its source.

The cards under the cursor: a Constructed hero is a card like any other (`cardAt` gives `hero: false`;
`previewHero` draws nothing), the player shows its render. In English there is no render, and the scene draws the card
itself; a hero power and a starting hero have no hand card in the client's data, so they get none.

Tests: `test/constructed.test.ts` (the table, hidden information, the mulligan, plays, Discover, deaths, the end, and
`sceneAt(timeline, duration)` = `snapshot` on every step of the synthetic game and, with `HP_OWNER_REPLAYS`, of the
owner's games: 31 games, 0 differences on 10.12).

## The standard table (P4t)

Its light is its own `Board`'s (`boardLight`, `boardAmbient` of `render/lighting.ts`): `m_AmbientColor` (0.801, 0.849,
0.961), `m_DirectionalLightIntensity` 0.275, `m_ShadowColor` (0.098, 0.098, 0.235, 0.45) at the light's 0.635. Minions,
heroes, weapons, locations and hero powers (`ProjectedShadow` on their prefabs) cast the Battlegrounds tables' soft
shadows, at the height of their sockets. The cards of a hand do not, as there: the pack has no fields of their
`ProjectedShadow`. No shadows in low quality and on compact GPUs (`auto`); the light is the same everywhere.

With P2l's pack (`manifest.standard.board`, docs/assets.md "The standard game (P2l)") and its `standard/cards.json`
passed as `SceneOptions.standardCards`, a Constructed replay is drawn on the standard game's own table and actors; a
pack without them (P2k) keeps everything of P4r above. The switch is one value: `stdLook(standard)` when the manifest
names the board and the cards came, and the kit then has `std:board` (a scene section without the board falls back);
`ConstructedScenes(replay, cards, std)` gives every step's context `std`, and `snapshotConstructed` hands it to
`snapshotStandard` (`constructed/standard.ts`).

| Piece | File | What it is |
|---|---|---|
| Templates | `constructed/recipes.ts` | `std:*` (`render/kit.ts` `StdTemplate`) cut out of the scene section as the Battlegrounds ones: `boards.standard` without what the code switches (decks, corpse counters) and `WeaponSocketMgr` (below), the gryphon only with its clip ("The living table"), each deck's `DeckStates` relative to its zone wearing the card back, the hero and its attack gem, the hero power with its cost, weapon, location, secrets by class, quest, sigil, crystal and lock, the hidden card with the card back, the hand cards of every type (+ golden), Fatigue, Your Turn and the mulligan's banner laid on the table as their words are, the X, the victory and defeat screens where their prefab stands, the end turn button's one mesh with its two faces and the green outline, an empty deck's glow. Only a Constructed replay on the standard table asks for them (`neededTemplates(replay, std)`, `stdTemplatesOf`); neither Battlegrounds table is fetched then |
| Places | `constructed/layout.ts` `STD` | the zones and bones of `BoardStandardGame` in the pack's `layout.json`: weapons `Zone_*_Weapon`, decks `Zone_*_Deck`, the opponent's hand `Zone_Opposing_Hand` with `code.hand.opponentScale`, our hand `Zone_Friendly_Hand` with `code.hand.scale` (the fan by `angleOfCards` and `arc`), the big card `BigCardPosition`, the crystals `ManaCrystalMgr`, the counters `ManaCounter_*`, the end turn button `EndTurnButton`, Fatigue `FatigueCardBone`, the banner `ChoiceBanner`; the camera is the client's as for Battlegrounds (`BoardCameras`). Marked калибровка (the client's code, no recording of the standard game): the fans' widths, the secrets' arc round the portrait (32° apart on the circle through the zone), the crystals' step (the recording's coins of the same rack, 0.33), the mulligan's row (by the client's screen: below; the hand card is 1.92 wide at scale 1 by its render), Your Turn's size (its words ≈ 430 px), the deck's thickness thresholds (26 / 19 / 10 / 2 / 1) and the place of its count |
| Snapshot | `constructed/standard.ts` | `snapshotStandard`: board `standard`, no gold. Heroes, hero powers (a used one `roll` 180 and `lift` `DEITY_FLIP.lift`, as `HeroPower_Used` leaves it: at its place a golden one's back is under the table; its cost in `look`), weapons (`used`: sheathed outside its side's turn), minions and locations (`location`), secrets (`secret`, `look` its template: the card's class, the hero's for a card back; `QUEST`/`SIGIL` mechanics their own; a quest's progress in `attack` / `health`), decks (`deck`, its count in `attack`), our hand (`look` = `type|class|rarity|cost|elite`, `used` = playable in our turn), the mulligan's row with the banner and an X over each card sent back, the opponent's card backs, a Discover as hand cards, the card shown large at `BigCardPosition`, each side's mana (`mana`, ours at the first crystal, the opponent's at `ManaCounter_Opposing`: available, this turn's crystals, locked, owed, `look` the temporary ones), the end turn button (`used`: their turn; `rank` 1: nothing left to do, green), Your Turn on our turn's start and the Fatigue card (unseen at rest), the end screen with our hero as last seen (no screen for a tie) |
| Actors | `constructed/actors.ts` | `stdActor` (through `ActorContext.actor`, before the screens'): the hero, hero power (its mana gem and cost only on the face up), weapon (golden), location, secret, deck (one thickness by the count, the count over it), mana (our rack shows up to ten crystals, spent ones dim, temporary ones purple, locked ones red and next turn's locks beside the row; the opponent has the number alone: the client's `ManaCrystalMgr` is one row on our side, the board has no other rack, and `TooltipZones/EnemyManaRack` is as wide as the counter), full rendered hand and choice cards with live stat overlays and, for a changed cost, the client's `ManaGem` of the hand template with the live number, green below the card's own cost and red above (`constructed/cost-gem.ts`: the printed gem's place by the render's height, the card's type and finish), a card back for hidden cards, the local class frame and text as a fallback, the screens (`cnScreen`) with the pack's word pictures |
| Animation | `constructed/choreo.ts` | the P4r choreography as it is; on the standard table also Your Turn and the Fatigue card in, held, out within their `TurnStart` (220 / 900 / 260 ms and 250 / 1000 ms, then gone in its smoke: калибровка), a drawn card from the deck object where it stands; the events of an ordinary game by the client's FSMs and clips (docs/fidelity.md, session 4): **our card played** rises 2.86 over its place in 0.25 s in the lines of `std.hand.out`, is hidden at 0.8 s (a hero 0.85) and drops as a summon, a location too; a weapon's spell has no clip that moves it, so its card stays at the hand's height over its place (over the old weapon, if there is one) and it comes out of its glow (whole at 0.683 s, the weapon at 1.683 s, over the next step); **the opponent's back** goes up in its red glow in 0.4 s, gone at 0.5 s as the large card shows; **our spell** comes in 0.18 s to where the large card lies and is that card from there on; **into our hand** the card is there at 0.8 s, raised, and comes down in 0.5 s (a created spell or weapon shows at 1.167 s), the opponent's goes up in its glow and lies down after 2.9 s; **a death** takes the picture to the client's grey and the gems down in 0.333 s (`render/dying.ts`: `Custom/Card/UnlitDesat` by `AllyInPlay_Death`; the frame and a location, whose meshes the clip does not reach, stay as they are), trembles and is hidden at 0.5 s, a weapon's waits 0.5 s first; **the hero power** flips by `HeroPower_Used` / `_Restore` (`DEITY_FLIP`), another one comes by `HeroPower_SuperFlip`; **the start**: both heroes fall into their sockets by 0.467 s (`Playback.opening`: Play from the first step plays it). The row takes 1 s and the hand 0.35 s (`SLIDE`), in place by the step's end. **One card is one card**: its id, numbers and look (`Obj.look`) change together, and what rests unseen (the large card, Fatigue) has this step's from its start. **Room**: a card that kills one of its own row stands beside it until it is gone (`constructed/rows.ts`), our other secrets move before a new one lands, cards of one draw leave the deck 0.15 s apart, a choice's cards go before the next large ones come. **A secret** goes off after what sets it off is seen (`Played.seen`): the opponent's spell once its large card is whole (0.68 s), a minion as it lands, our own card at 0.18 s, an attack at 0, a hero power and a location once they have lit (0.35 s, their arrow stays at 0); its banner, its sound and the arrow of the opponent's card start there, and what the card does lands no sooner than `Secret_ShakeTime` 0.5 s later (`secretShake`; an aimed card by its arrow, 0.6 s; ждёт записи: how long the client's code holds the effect). **The counter** has a new crystal at once, the rack when its birth is over (`Obj.summon` of the rack: how many still come) |
| The large card coming and going | `render/overlays.ts` `Crossfade.layered`, `view.ts` | one picture: while its alpha is between 0 and 1 the table is drawn without it and copied, drawn again with the card whole, and the copy lies over it at 1 - alpha. The client's shaders of a card's face write over what is under them (`Blend One Zero`), so no layer of it shows through another. The scene is drawn twice for these 0.38 s of a step. Not on the low quality, which keeps no copy of a frame, nor in the frame of a board's turn, which needs it |
| Effects | `constructed/fx.ts` | `cnFxEvents` bound with `SceneFx.bindEvents`: an attack's impact by the standard game's own thresholds (`cnImpactOf`: 0–2, 3–5, 6–7, 8+ `hero.impact.small`, plain, `.large`, `.mega`, minions and heroes alike; layout.json `attack.AttackSpellController`), divine shields, a minion's death and deathrattle, a weapon's, location's and hero's death, summons and our minion landing, a location coming, our cards out of the hand by type and the opponent's card back (`std.hand.out*`, `std.hidden.out*`), cards into a hand as they arrive (`std.hand.summon*`, `std.hidden.summon`), a secret revealed (`std.secret.banner.<class>`, with "Secret!" of the pack's `text.strings` `secret.*` on its band: `fx/secret-words.ts`, three pictures on the prefab's `UberText` nodes; none in a pack without them), each new crystal (`std.mana.spawn`: its birth from the comets, the rack's crystal taking over at 1.55 s, a temporary one at 1.017 s), a healing's green "+n" (`fx/heal.ts`, by the healing `HealFold` reads off the file), a buff's sparks and star, a taunt, windfury, ice and rebirth as they come and break, a weapon's glow, a minion's Zzz while it sleeps (`std.zzz`); `cnNeededEffects` the download set. The effects whose meshes are drawn here alone: `CN_MESH_EFFECTS` (`fx/constructed.ts`); an effect on a card out of or into a hand rides on it (`meshMotion`). A card's own play effect is not in the pack |

**The table's own parts** (audit 7, 2026-12-22):

- `WeaponSocketMgr` is not drawn. Its `PlaySurface_WepNone` / `WepBoth` are whole play surfaces with the same picture as
  the board's own `STW_PlaySurfaceProjected` (which is on in the prefab), laid over it. All of its renderers are off in the
  prefab, its sockets have no material and `WepFriendly` / `WepOpposing` no mesh, so the client cannot show them on this
  board: a leftover of the first boards. Until then the scene drew one of the two by the weapons in play: dark slits
  where the two surfaces cross round the end turn button, and a broken arc by a hero without a weapon.
- The hay round the tower (`Hay_Mesh`, `Hero/Diffuse/Diffuse_Cutout`) is cut by its alpha at the material's `_Cutoff`
  (0.634), blended One / OneMinusSrcAlpha with depth written (`shaders.json`; the program is not in the pack: допущение).
  Drawn opaque it was the "black holes" of the nest; the tower under it is whole.
- The mulligan stands over a veil (`screens/actors.ts` `Veil`, that of the Battlegrounds hero choice: "Behind the end
  screen" above), part of the banner's actor, so it comes and goes with it. It lies at `STD.veil`, 4.7: over the board's
  tallest part (`Church_mesh`, 4.5). So the mulligan's cards stand at 5.0, and its banner too, moved along the camera's
  ray through its bone `ChoiceBanner` (`raised`), which leaves its picture where it was.
- The mulligan's row (`STD.mulligan`) is measured on the client's screen: 257 px of 1920 from card to card, cards 215 px
  wide, their centres at 510 of 1080 (`StartingHandZone`, 10 wide, some 3 over the table). Its last X stays left of the
  end turn button's word.
- The end turn button's words (`buttonWord`) lie on their face, in the middle of what the camera sees of it, at most 0.84
  of its width. The prefab's node hangs over the face, which our view from the left moves right, and its box is 0.91 of
  the face (0.97 for ENEMY TURN), which every word fills. They are drawn with the table, under the veil.

The player passes `standard/text.<lang>.json` as `SceneOptions.standardText`; `ReplayScene.endScreen` says that the
last step draws the victory or defeat screen (the player then leaves its result card out).

An Arena game's end also shows the run's score, from the header's `summary.arena` (`winsBefore`, `lossesBefore`,
`winsAfter`, `lossesAfter`): «Победы 5 → 6 | Поражения 1», the count the game changed as before → after, green for a win
and red for a loss. It is the player's plate under the scene's sign (`.hp-run`, `packages/player/src/ui/run-score.ts`),
not a part of the scene: the pack has no picture of these words. It is sized by the frame's height with a least size for a
phone, appears once the step stands, and the step's spoken text says the same. A tie has it under the result card. A file
without the field shows the screen as before. How the client itself shows the score after an Arena game is not checked
against a recording (не сверено).

Done since (P4t fidelity):

| Item | Where | Source | Timing |
|---|---|---|---|
| Golden hero power | pipeline `scene.toml` `std.hero.power.premium` (prefab `Card_Play_HeroPower_Premium`), `std:heroPower:premium`, `premiumOr` in `StdPowerActor` | the client's prefab, PREMIUM of the replay | none: stepped with the snapshot; the plain actor while the pack has no premium one (needs a pack rebuild). The Battlegrounds draw the same prefab for a power with PREMIUM (`heroPowerGolden` in `render/section.ts`, `HeroPowerActor`), a second power too: the client picks the prefab by the card's type and PREMIUM (pipeline `scene.toml`), and the plain one is shared by both games. No game of ours has a golden power in the Battlegrounds (не сверено) |
| Golden location | `std:location:premium`, `StdLocationActor`; `locationFrame` in `constructed/recipes.ts` gives the frame (`Location_InPlay/Mesh`, its second material) the filigree's `Card_Location_InPlay_Premium_Mat`: the prefab lists the golden minion's `GenFX_Card_InPlay_AllyFrameGold` there, whose oval frame does not lie under this mesh's UVs (black and yellow blotches until 2026-12-22), while the location's gold atlas has the frame where they are | the client's prefab, PREMIUM; the frame's material by its UVs, what the client's code puts there was not read | stepped |
| Location doors by cooldown | `constructed/locks.ts` `LockFold` in a file whose summary has `playDetails`: `LOCATION_ACTION_COOLDOWN` 1 on the location's `E` and `V` lines (one an `E` leaves out is 0), folded in the file's order; an older file keeps the rule of `constructedContexts` (`Use`d until its side's next `TurnStart`). Either way `CnContext.cooling` → `Obj.used` and `Obj.sheath` (1 shut, 0 open), its track in `constructed/choreo.ts`: shutting at the use's impact, opening at the start of the step the tag clears in; in the turn of its side it still rests (`Locks.ajar`: used the turn before) the doors go ajar (`sheath` 0.802, `AJAR`) with the turn's start and sway there. `StdLocationActor` takes both pairs of doors, hidden in the prefab (no door was drawn before 2026-12-21), turns each about its pivot (`Location_InPlay/S*_Door*_Pivot`), switches it by `m_Enabled`, with the ajar doors' shadow and the doorway's glow. Ready is the end of the opening clip: no door left (a playable location shows its picture whole). The clips' file (`actors.std.location`, 1 MB) is loaded only for a replay with a location in play; until it is there, the shut pair or none | the client's `Location_OpenToClose`; `Location_ClosedToAjar` then `Location_AjarToOpen` | shutting 833 ms, ajar 350 ms, opening 1417 ms (the clips' lengths), linear in clip time; `Location_AjarIdle` is a loop of 6 s on the scene's clock, blended in over 0.25 s (допущение) |
| DK rune costs (the rune banner) | pipeline `standard.py` `runeCost` (empty runes dropped) in `standard/cards.json`; `scene/export.py` keeps the fields of `CardRuneBanner`, `RuneSlotVisual` and `Rune` (its `m_runeAssetTable` materials pooled, `MATERIAL_REFERENCES`); the hand recipe (`constructed/recipes.ts`) takes everything under `RuneBanner/` but the tutorial glow and the hover highlights, and `runeSlots` reads each rune node's slot set (`RuneSlotVisual.m_deckRuneSlots`: one, two or three), place and material by rune type (1 blood, 2 frost, 3 unholy); `StdCardActor` shows the banner, its shadow and the one slot set as large as the card's runes (`handMark`, `runeList`: blood, frost, unholy order, one rune a type), each rune in its type's `m_runeMaterial` (`runeMat`). On every hand template (minion, spell, weapon, location, hero, golden too), so the mulligan, Discover and the big card show it | the client's prefab (`RuneBanner`, its meshes and materials), HearthstoneJSON's `runeCost` | stepped (a hand card's look) |
| Race plate (one race, two) | pipeline `words.py` (`VERSION` 2): a minion's words picture adds a strip under the text: the race's words in `RacePlate_mesh/RaceUberText`'s style, or two races a line each in `Multi_RacePlate_mesh/Multi_RaceUberText`'s, glyphs with their outline then their fill, as the name; the names are the client's `GLOBAL_RACE_*` (`Strings/<locale>`, BEAST → `GLOBAL_RACE_PET`); the layout's `race` / `multiRace` rectangles and `text.raced`. The text of a minion with a race is laid out in the top `1 − m_UnderwearHeight` of its box (the UberText's underwear, cut as the golden cards' are). The scene: the hand recipe shows `RacePlate_mesh` and `Multi_RacePlate_mesh` (`HAND_SHOWN`), the anchors `RaceUberText` / `MultiRaceUberText` (`HAND_MARKS`); `StdCardActor` keeps the plate of the card's number of races (`handMark`, `ActorContext.cardMarks` from `standard/cards.json` `races`), puts the words on the plate's UberText plane (`setRace`) and the text on the top share of its box (`textShare`) | the client's prefab (plates, UberText styles and fonts), the client's strings, HearthstoneJSON's `races` | stepped; the words with the picture (none until it arrives) |
| CN-3 weapon summon | `fx.ts`: `std.weapon.summon` / `.opponent` as a weapon first shows | the pack's particles | at the weapon's first track (0 without one) |
| Weapon sheath doors | `Obj.sheath` (0 open, 1 closed; the snapshot's by `used`), its track in `constructed/choreo.ts` with `used` switched at once; `doorPoseInto` in `StdWeaponActor` turns each `Sheathe_meshes/WeaponSheatheDoor*_mesh` about its pivot (its saved matrix, then the clip's turn: euler over the baked quaternion, `m_Enabled` hides it); the clips arrive by `loadInstanceClips` (`clips/index.json` `instances["actors.std.weapon"]`, `ActorContext.clip`), until then the doors stand in their end poses. Their material's shader `Obsolete/Pegasus/DiffuseMaskUV2World` (`MASK_UV2_WORLD`): `_Diffuse` by the mesh's UV (the stone turns with the door), `_Mask`'s alpha (a white circle) by the door's position at rest: `planarUv` fits the mesh's second UV set as a plane over its x, z, the actor feeds it as `maskM` with the turn so the circle stays put and clips the turning doors to the socket (read from the mesh's data, the shader not disassembled) | the client's `HeroWeapon_Sheathe` / `HeroWeapon_UnSheathe` clips on `Sheathe_meshes` | closing 700 ms, opening 333 ms (the clips' lengths), linear in clip time from the step's start |
| Secret's birth | `Obj.summon` on a secret (the share of the birth left; 0 at rest), its track in `constructed/choreo.ts` (ours as its card lands, the opponent's at the play, seen at once; not again once by the hero); `secretBirthInto` in `StdSecretActor` moves the meshes under `Card_InPlay_Secret` (anchor `SecretNode`) by the clip's change about that node: its pose at the time over its last, N · Δ · N⁻¹; the clip arrives with `actors.std.secret.wanderer`'s (`Secret_SpawnIn` is one clip for every class), until then the secret stands at rest | the client's `Secret_SpawnIn` on `Card_InPlay_Secret` (the FSM's Birth) | 550 ms (the clip's length), linear in clip time; checked frame by frame on an owner game (a flat secret turns in and grows to its place) |
| Secret's sheath | `Obj.sheath` on a secret (1 on, 0 off), `Obj.used` the way it goes. A face-up secret of a file with `playDetails`: `EXHAUSTED` 1 is in the sheath (`LockFold`, `CnContext.sheathed`); while `SECRET_LOCKED` is 1 the sheath stays as it is and no clip plays (the FSM's `Sheathed` and `UnSheathed` go to `LockState`), and the lock stands over it ("The living table"). A card back (no tag of it in the file) and an older file: on in its side's turn. That `EXHAUSTED` is what sends the FSM Idle and Death is read from logs (it turns 1 as the owner's turn starts and 0 at its `MAIN_CLEANUP`, with the older rule), not from the client's code; that an unlocked secret follows it again at once is an assumption. Its track in `constructed/choreo.ts` with the weapon's (0.5 s on, 0.333 s off): at the start of a `TurnStart`, in any other step after everything else (the 0 comes before the next turn's line, so in the turn's last step); `secretSheathInto` in `StdSecretActor`: the node's hop by `Secret_SheathOn`/`Off` and `Card_InPlay_Secret_Sheath` by their `m_IsActive`. The wanderer has none. | the client's clips and FSM; the tags | 500 / 333 ms |
| Secret's birth flash and rune (C5) | `StdSecretActor` `showBirth`: `FX_Flash_Quad` by `Armor_Spawn_flash` while the secret is born (`Obj.summon`), then `FX_Rune_Quad` by `Secret_Runes` (`Secret_Runes_Hunter` for the hunter, paladin and rogue) by `Obj.hurt`, the share of the rune left; each quad's scale, turn and colours are the clip's. Without the clip the drawn stand-in of `play-effects.ts`. The hunter's, paladin's and rogue's runes show nothing: their material's `_Color` is black and the clip drives `_TintColor`, which `Hero/AddMultiply/AddMultiply` neither has among its properties nor reads (`shaders.json`: `_Color`, `_MainTex`, `_Intensity`, `_LightingBlend`), so by the client's data they add no light in the game either; the mage's clip and material have `_Color`. Rechecked 2026-12-22, not seen on a recording | the client's prefab, clips and FSM (Birth: State 1, then State 2) | the flash 500 ms from the birth's start, the rune 917 ms from its end; the step lasts it out |
| Sigil's birth | `constructed/sigil.ts` `SigilBirth`: the meshes under `Card_InPlay_Sigil_Spawn` by the clip of that name (1.25 s, `Obj.summon`, lane `tail`: it does not hold the step); the token stands from 0.5 s (the waits of Birth 1 and 2). Only with the formula of `FX/CommonFX`. Not drawn: the smoke `FX_Smoke` (particles) and the shatter `Card_InPlay_Sigil_Shatter` as it goes | the client's prefab, FSM and clip | plays its clip |
| Secret's "?" | no texture: the `UberText` `Card_InPlay_Secret/SecretText` of the mage, hunter, paladin and rogue prefabs (`m_Text` "?", 65 × 5.7, white, black outline), off in the prefab until its FSM's Birth `State 2` switches it on. The secret recipe gives it as `Template.label` (`uberLabel`), `StdSecretActor` draws it there with the digits atlas's glyph once the birth has ended; it goes with the node's hop and stays over the sheath: the prefab stands it at 0.533, just above the lid's top (0.530), and neither the FSM nor the clips put it out. The atlas of the pack 37.2.2.260747 has no `?`: until a pack is built with it (below) the token stays empty. The wanderer's prefab, quests and sigils have no such text | the client's prefab and FSM | stepped at the birth's end |
| Statuses (P2l) | `Obj.immune`, `Obj.silenced`, `Obj.dormant` on a minion from its card, `Obj.frozen` on a hero; `MinionActor` shows the pack's `std.immune` (bubble), `std.silence` (its two half rings of runes: `Hero/Particle/Particle Additive Rotate UV`, its picture turned at `_RotSpeed` 6 x seconds / 20, added by the texture's alpha, the vertex colour that fades their ends and `_Color`'s alpha, 0 in the material and 0.5 by the FSM's Birth, `spellPose`; the shader fell to the opaque default, two pink bands over the attack, docs/visual-audit.md 8; its 0.5 s fade in and out is not drawn), `std.dormant` (its glass, `Hero/Particle/Particles_Transparent` drawn as the particles' alpha rule in `render/materials.ts`, see-through, not the opaque black disc it was; the gleams, cracks and shatter of its birth and death skipped) as overlays; `StdHeroActor` shows `std.hero.frozen` (shell) while frozen, at the size `Regular Frame` of its FSM sets (container 1, the prefab's own is 1.29). In Constructed the mist of a frozen minion or hero is a standing effect (`constructed/standing.ts` `frozenMist`): from the moment it freezes to the moment the ice breaks into the shards of the effect's Death, the same after a seek. A hero's immune draws the hero's own bubble (`std.hero.immune`, below), not `Card_Play_Ally_Immune` (a minion's size). Seen: silence on an owner game; dormant (BT_009, HearthSim's hslog test log 54613) and the frozen hero (its `toki` log) on real games converted by the app's `LogBackfill`; immune only on the probes. |
| Stealth | `Obj.stealth`; `MinionActor` shows the pack's `stealth` in both modes: the fog `FX_StealthDome` and the dark rim `FX_StealthDomeShadow`. The fog's picture has no alpha: its opacity is `_MaskTex`'s still G (the dome: 0.42 over the middle, 0.8 and more at the frame) x the moving R (clouds) x `_MaskModIntensity` 1.6, its colour x the moving B (wisps) x `_ModIntensity` 2 in a pack without the shader's formula (`render/materials.ts`, допущение from its properties); by the formula (`render/formulas.ts`) both noises are in the opacity and the colour is the picture's own. It was one channel over a floor of 0.6, a grey disc over the picture (docs/visual-audit.md 4). In economy quality the clouds and wisps stand at their means. Its birth has no fade in the client's FSM; the 0.5 s fade of its end is not drawn. |
| Divine shield at rest | `Obj.shield`; `MinionActor` shows `divine.shield`: the veil `FX_DivineSheildCard1` and the sparks `FX_DivineSheildCard2`. By the owner's choice, not the client's data (docs/visual-audit.md 22): the client's numbers hid the picture, so `SHIELD` (`render/materials.ts`) takes the veil's alpha and the sparks' colour times themselves over 0.86, their value at the shield's edge: the edge is unchanged, the middle about half as strong. In economy quality the sparks are dimmed by the mean of the cloud texture it does not read (they were three times as bright there). The break (`divine.shield.pop`, `SHIELD_FIT`, by the recording) is as it was. |
| The bolt of a card that triggers | `Obj.trigger` on a minion of both games from its card's `TRIGGER_VISUAL` (lost with a silence, as the skull is); `spells.trigger`, whose FSM shows `TriggerModel` at its birth and leaves it on. A weapon, a location and a hero power of the standard table have the same bolt by their own spells (`std.weapon.trigger`, `std.location.trigger`, `std.hero.power.trigger`; a used power turns over with it). One badge at the place of a minion: poisonous, venomous, its keyword's own (Avenge, Rally, Inspire: "The marks of a minion"), the bolt, lifesteal (допущение: the order is the client's code). A pack without the spell draws none |
| Lifesteal (P2l) | `Obj.lifesteal` on a minion from its card; `MinionActor` shows the pack's `std.lifesteal` (the heart under it, the poison drip's place: the badges of the row above win). Seen on owner games. |
| Elusive, enrage (P2l) | `Obj.elusive`, `Obj.enraged` on a minion: the replay has no tags for them, so the card's own mechanic (`ELUSIVE`; `ENRAGED` while damaged), none when silenced; a granted elusive is missed. `MinionActor` shows `std.elusive` (`Card_Play_Ally_Untargetable`, its sheen; no motes in the simple tier, which made them a white dome; the hero's `std.hero.elusive` is not drawn) and `std.enrage` (its red). Seen: elusive on an owner game (Valeera, TIME_850t1); enrage only forced on a board. |
| Zzz (asleep) | `Obj.asleep` on a minion from `CnCard.asleep` (the client's `EntityBase.IsAsleep`, docs/hpr.md; only in a file whose summary says `minionSleep`); `fx.ts` plays the pack's `std.zzz` (pipeline `scene.toml` `effects."std.zzz"`, prefab `Card_Play_Ally_Zzz`: its Birth plays `FX_Zzz`, a looping particle system; the prefab has no mesh, so `spells.std.zzz` draws nothing) at the minion while it sleeps: from its landing (ours from the hand at `CN_MS.flight`, a summon at its drop, else its last move's end) to the step's end (`stopAt`), then again in each later step while it sleeps; the step it wakes in (the turn change, where the client's `Player.OnTurnChanged` wipes the Zzz, or a Charge or Rush given) has none and what was emitted lives out. Needs a pack rebuilt with `std.zzz` in `particles.json` (an older pack draws nothing). As every particle effect, only while steps play: a still step (pause, step by button, seeking, reduced motion) shows no Zzz. `AUTO_ATTACK` minions (card data, not in the file) are shown asleep. | the client's `Card_Play_Ally_Zzz` | the effect's own clock, held to the step's end |
| Weapon destroyed (row 40) | `std.weapon.death` draws its twelve pieces (`fx/constructed.ts` `pieces`) from 1.0 s, where the prefab has them: the clip that would move them is a null reference in the client. iTween's `FadeTo` takes the alpha of their `_Color` to 0, evenly over 1.0 s (written as a clip, `CN_CLIPS`). A legendary weapon's dragon pieces are not drawn: the pack has no clip of their Animator's `Destroy` | the client's FSM | 1.0 s to the pieces, 1.0 s to fade |
| Quest progress | `CnCard.questProgress` / `questTotal` (`QUEST_PROGRESS` / `QUEST_PROGRESS_TOTAL`) into a quest's `attack` / `health`; `constructed/choreo.ts` pops it when the progress grows (`CN_MS.questProgress`: `splat` on, `hurt` −1 → 0 out-quad over 250 ms, held 1000 ms, 0 → −1 in-cubic over 500 ms, `splat` off; the step lasts it out); `QuestProgress` in `StdSecretActor` draws "x/y" in the pack's digits (Belwe with its outline) at the quest template's `Quest_Progress_Text` (anchor `QuestProgress`), flat on the table, one em `m_FontSize` 40 × `m_CharacterSize` 9.15 × `UBER_EM` at the scaled-up size 1.2 under its parent; the target value at once, as `UpdateProgressText`. No pipeline export: the text's place is in `actors.std.quest` already. | `Card_Play_Quest`'s FSM: Action → ScaleUp (`iTweenScaleTo` 1.2, 0.25 s, easeOutQuad), `QuestController.m_ProgressUpdateDelay` 1 s, then ScaleDown (to 0, 0.5 s, easeInCubic) | 250 + 1000 + 500 ms from the step's change |
| Quest bursts | pipeline `scene.toml` `effects."std.quest.trigger"` (`Card_Play_Quest`, only `FX_Quest_Trigger`: `QuestController` plays it by code with each progress, the FSM does not, so its systems start on awake) and `effects."std.quest.complete"` (Death, only `FX_Quest_Complete`, with its jingle and pop-up sounds); `fx.ts` plays the trigger as the progress pops and the completion as it reaches the total, or as the quest leaves its zone not yet complete (the reward taken in the same step) | the client's prefab and FSM | the pop's start (the step's impact, else half the turn's start) |
| Hero knocked out (C4) | `constructed/choreo.ts` `knockOut`: a dying hero is not dissolved; it is hidden (`alpha`, lane `crater`) at the spell's State 3 (`CN_MS.heroExplode` 500 ms after `deathAfter`), the step lasts to the spell's end (`heroExploded` 3467 ms, Lose_Impact's length); `fx.ts` plays `std.hero.win` (`Card_Play_Hero_EndGame_Win`: crack, debris with the portrait, fireworks, flare, the opponent's crater) on the opponent's hero when we win, `hero.death` (Lose_Impact) on ours or on both for a tie (the client's tie spell is not in the pack), with the portrait (`cardId`) on the debris (`MESH_EFFECTS`). A concession leaves the loser's hero in play in the file: `snapshotStandard` drops the loser's hero (both for a tie) from the End step, its timeline knocks it out at 0 and the end screen comes in after it. Reduced motion and seeking land on the End still: the hero gone, the screen shown. | the client's spells' FSMs (State 3 hides `RootObject` at 0.5 s) | 0.5 s to the hide, 3.467 s to the end |
| Fatigue (C1, C4) | `constructed/choreo.ts`: each `V L\|O FATIGUE v` of the step is a failed draw with its own card and damage `v`, at a turn's start or in a card's play; several in one step come one after another (1450 ms apart, `CN_MS.fatigueNext`), armor taken first, the step's other damage a number of its own before them (`fatigue.ts` tells them apart by the order of the lines); only the last card goes in smoke, which would hide the next one's number (the client's look of several in a row was not seen). In a file whose summary has no `playDetails` the damage is inferred as before, from the hero's loss at the start of a turn with an empty deck (`legacyFatigue`). On a `TurnStart` that brings the Fatigue card the card comes in (250 ms), holds (1000 ms) and goes at once at `FATIGUE_HIT` (1250 ms) in the pack's `std.fatigue.death` (`Card_Play_Fatigue_Death`: its smoke, the actor hidden at 0); the hero's damage (splat, health, a death) lands then, not at the turn's triggers; `std.hero.fatigue` (its smoke poofs at 1 s) starts on the hero `CN_MS.fatigueStrike` before it. Which of the two spells the client starts first is in its code (`FatigueSpellController`), not checked: калибровка. The death's smoke (`SneakySmokeStart`, `SneakySmokeBurst`) is not drawn as its data says (white additive puffs over the board): the client draws it into a render texture shown in a 6.58 × 5.96 window plane at the card, through `Custom/FX/FX_SneakySmoke` (`_Color` 0.176, 0.157, 0.176). `fx/world.ts` `SEEN_AS` gives those systems that colour and shader, and `fx/materials.ts` draws it as rule 8: the dark colour, covering as the puff would light (`1 - exp(-light)`, so that piled puffs keep a soft edge), shaded by the puff's own picture from 0.35 of the colour in its folds to 2.3 in its billows (`SMOKE`, by eye). All of rule 8 is допущение until the program's formula is in the pack | the client's prefabs | the hit at 1250 ms |
| Hero's immune bubble (C4) | pipeline `scene.toml` `spells."std.hero.immune"` (`Card_Play_Hero_Immune`, the hero's spell table type 13); `heroImmune` template; `StdHeroActor` shows it while `Obj.immune` (`CnCard.immune`, tag IMMUNE). Needs a pack rebuilt with it (an older pack draws nothing on the hero). Its comets (`Obj_Comet*`, shader `Obsolete/Pegasus/DiffuseMaskUVPanUnlit_LowPrecision`) drew as an opaque black arch (no case in `render/materials.ts`); they draw now as alpha: `_Diffuse` panned by `_X/YSpeedDiffuse`, masked by `_Mask` (tiled `_ErodeTile`, panned by `_X/YSpeed`) × `_Brightness` in a pack without the program's formula, by the formula (`render/formulas.ts`) in a pack with it; the minion's bubble shares it. Seen on an owner game (`0cb94198e573`, steps 83–85, the opponent's hero) | the client's prefab | stepped |

Not done (P4t), and the data each needs:

- A secret's own `FX_SparkleGlow_new` (put out while it is locked), the sheath's sparks (`FX_SheathSpark`) and the birth's
  `FX_Sparkles_new` are not in the pack (no `std.secret.wanderer`… in `particles.json`), so none of them is drawn.
- A location's dust and blue motes (`Door_Close_Dust_FX`, `FX_Blue_Motes`) are not in the pack; the durability gem's
  spin and the token's rocking in the same clips are not played.
- The particles of the objects' changes (below): `FX_ManaSpent1`, the lock's sparks and mist, the empty deck's embers and
  smoke, its `Point light` and the flare's `_power`.
- The tags' states are checked on a synthetic game only (`packages/scene/test/locks-game.ts`): no saved game has a
  location, a locked secret or `EXHAUSTED` in its file.
- The quest's progress (drawn since 2026-12-17, above, with its bursts): the last step's pop (the x/y) is not shown
  when the quest leaves in that step (its completion burst is). A file before 2026-12-17 has no progress: nothing
  pops. No owner game has a quest: the bursts are checked on the synthetic game only. The trigger burst plays (69
  particles live at its start) but is hardly seen: it sits at the quest's foot under the medallion, smaller and half as
  bright as the completion's (`FlareCross1` at alpha 0.5 against `Shockwave19` at 1); no client recording to size it by.
- Fatigue's death smoke: hidden 3 s after it bursts as the client's window plane is (`FATIGUE_SMOKE`). In a pack with the
  formula of `Custom/FX/FX_SneakySmoke` it is drawn as the client draws it (`fx/offscreen.ts` `windowed`): its three
  systems go into a 256 × 231 texture alone, by a camera 6.58 × 5.96 over the hero, and the plane `SmokeRenderPlane`
  shows the texture's red: thin smoke in `_Color`, thick in `_SecondColor`. The soul spiral multiplies the puffs there. In
  an older pack the puffs lie straight on the table, drift past the window, and `SneakySmokeStart2` (`Particle
  Multiply`) is not drawn (`NOT_SEEN`): it blackened the table itself. The smoke hides the numbers it passes over (`COVERS`,
  `LAYER.cover` of `render/order.ts`); the hero's damage and the hand stay over it (допущение: the plane's height over
  the numbers is not read).
- The knocked-out hero: `hero.death`'s crater (`EndGame_CraterPlayer`) is not drawn (`NOT_DRAWN`, the Battlegrounds
  calibration; the rig is shared), and Lose_Impact also hides the hero power, which stays. A tie plays `hero.death` on
  both heroes: the client's tie spell is not in the pack. A hero killed in the same step the game ends without a
  dying flag (a file that moves it to the graveyard without the `dying` mark) is dropped without its spell.
- A hero's death by Fatigue: the synthetic file needs the hero's move to the graveyard to mark it dying (the parser
  sets `dying` from that move); a file that ends the game on the damage alone knocks the hero out in the End step.
- The race plate and the rune banner (done above) differ from the client in: the underwear, which the client applies by
  narrowing only the lines that reach the plate (the box is cut by its height here, so a long text on a minion with a
  race shrinks a little more); the rune states the game switches by the deck (empty, ghosted, red, highlighted) and the
  tutorial glow (always the plain rune here); the order of two races on the multi-race plate (HearthstoneJSON's `races`
  order; the client's `Actor` code was not read). A pack built before these (no `Rune` fields, words `VERSION` 1) shows
  no rune slots and no race words (the plates and the banner still show).
- The halves of a card of two classes stand in the order of `classes`: the client takes them off the bits of
  MULTIPLE_CLASSES, lowest first (37.2.2), not by the CLASS tag. HearthstoneJSON's renders have some the other way round
  (Voodoo Totem, Bitter End); no picture of the game was at hand to compare.
- The curved name banner: the name UberText's `renderOn` curve mesh of the hand prefab (not exported; the name still lies
  flat).
- The hand cards' hover lift (left out by choice) and the card's own spells.

### Two classes and the table's bent meshes

A hand card of two classes (`StdCardInfo.cardClass` `MAGE+HUNTER`) wears both `dualClass` pictures of its kind
(`frameSwap`): the left of `_MiddleValue` its own class's (`cardClass`), the right the other's, by the exported formula of
`Custom/Card/UnlitTextureDualClass` (`render/materials.ts` `DUAL_CLASS`: unlit, a card of one class too). Three classes
and more are neutral.

The tavern's sign and the flag (`constructed/live-board.ts`) loop `STW_InnSignIdleSwing1` (4.5 s) and `STW_FlagIdleWind`
(5.083 s) by the game's time ("The living table"), their vertices bent by the bones of the pack (`nodes[].bones`, `meshes[].skin`). A pack
without the bones shows neither moving: the flag stands still, and the sign's mesh is out of the picture, for the place
of a skinned mesh is in its bones' bind matrices, not in its node.

### Signature cards

A card of `premium` 3 that `scene/signature.json` lists (docs/assets.md "Signature cards") has its own frame, its own picture
over the whole card and a text that goes away. A Constructed replay of the standard table only; a pack without
`scene.signature` keeps everything as it was, and a premium 3 card the pack does not list is golden
(`snapshotStandard` writes premium 1), as in the client.

| Part | Where | What |
| --- | --- | --- |
| The list | `constructed/signature.ts` | `readSignature`: a card's actors, picture, `st`, shader and shadow; `signatureOf(ctx, o, 'hand' or 'play')`: what `o` is drawn as, null for the usual look |
| Loading | `constructed/signature-scene.ts` | apart from the kit's own files: the list only for a replay with such a card (`signatureIds`), then `kit.ensure` of the actors of the listed ones, their pictures with the cards' other textures (the step shown and the next three), the shields' clips last; the warm-up draws one card of each frame without asking for its picture. A list that does not load is a `missing-art` event, and the cards look as in a pack without one |
| Templates | `constructed/signature-recipes.ts` | `sig:<actor>` of the 14 actors, `sig:<taunt>` and `sig:<taunt>:fx` of the six shields; a material of theirs is marked `signature` and drawn by its own formula (`render/signature-formulas.ts`), the other cards keep the looks they were fitted to |
| The card's face | `constructed/signature-card.ts` | in our hand, the mulligan, the played card shown large (the opponent's too) and the preview: the class's colour (two classes a half each, a location's own table), the gem of the rarity (`gemTint`; the oldest frame's one gem takes its place in the texture and its light from the plain gems), the numbers at the size of each anchor, name, race and text from the words' pictures, white |
| The text | `constructed/signature-text.ts` | `Text_On`, `Text_Off` and `Text_On_NoPower` of the actor's FSM say where name, line, text and gradient stand; `textShareAt(ms)` is `Text_Transition_Off` (200 ms) |
| On the table | `render/actors.ts`, `constructed/actors.ts` | minion, weapon, location and hero in their own frames; the minion's attack outline by its own plane and silhouette |
| Taunt | `render/changes.ts` `MinionDetails` | the frame's own shield, another one while the minion is stealthed; the times of the plain one, its gleam moves by `_ScrollY`, its pieces by the clips of `taunt.signature.25` and `.26` |

The replay holds neither the client's setting nor the pointer, so the text goes by the client's default: a card at rest in
our hand has none; under the pointer it has it for 4 s (`TEXT_DELAY`), then it goes; it is gone at once when the pointer
leaves. The mulligan, the card shown large (it stands less than 4 s) and the preview of a card in play keep it. Without
motion a hovered card keeps its text. `Obj.text` (the milliseconds into its going away) is the pointer's alone
(`constructed/hover.ts`): the steps and their tracks never set it. The oldest frame's text stays always.

The card is the prefab's size in our hand (`code.hand.scale`) and in the preview. In the mulligan, a Discover and shown
large it is as wide as the ready renders beside it (`faceScale`, `BESIDE_RENDERS` 0.825); in a language without renders
the cards beside it are prefabs too, and it keeps its size. Its green outline is by the silhouette of its own parts: the
client's ready one (`m_StaticSilouetteTexture`) is named in the prefab, its picture is not in the pack.

Not established, so left as on the other cards: the quick poison's, the Rally's and the Titan's badges and the golden
summon (a signature minion's table has no row for them); whether the pieces of a broken `taunt.signature` fly (its clip is in
Mecanim form on a legacy component: here they fade where they are). Ours: the race's line is written in the plate's Belwe,
not the frame's Franklin Gothic (the pack has the race names only so); a spell's school is not written (its names are not
in the pack); a name is on one line; the last line of a long text is cut in the pack's own words' picture, as on the plain cards. Not in the pack: the moving layers of the pictures, the diamond cards.

### The objects' own changes

`constructed/objects.ts` `objectChanges` rewrites, before the step is settled, how four objects of the standard table go
from one look to the next: the choreography says when, the client's clip how. Every track ends on the step's snapshot and the
clips are sampled by the scene's time, so seeking gives the frame playing gives.

| Object | When | Clip and length |
| --- | --- | --- |
| End turn button (`constructed/button.ts`) | our turn over, our turn, nothing left to do | one mesh turned about its own axis: `ENDTURN_PRESSED` 117 ms and `ENDTURN_WAITING` 583 ms, back `ENDTURN_YOUR_TURN` 500 ms; green (`Obj.rank` 1) the lower half of its texture and `GreenHighlightPlane`, rising over `ENDTURN_NO_MORE_PLAYS` 1000 ms, from the moment the hand's outlines change; what is left of the flare goes on over the next step. The clip moves `Highlight_Plane`, which today's prefab does not have: its shape is laid on the green plane's own `_Intensity` 1 (допущение) |
| Crystals (`constructed/rack.ts` `StdManaActor`) | at 0 ms of a card played or a power used, else with the step's own mana track | `ManaGemUsed` and `ManaGem_Restore` 0.5 s. The old rack is packed in `Obj.rank` while `usedTurn` runs. `_Fade` darkens the whole gem, `_tint` colours the running glow only: the scroller's formula says so (`render/gems.ts`; a pack without it draws the same light through its older program) |
| Overload locks (the same) | the same | `ManaLock_Close` 0.667 s with `ManaEcho_Out`, `ManaLock_Open` 0.333 s and its fade 0.4 s; an owed lock (red) waits at the prefab's place below the crystal. The rack is read by `rackAt`: the turn's counts change together, and with a new crystal on its way the lock shuts once, on the new last crystal when it lies there (1.55 s, going on over the next step) |
| Location's doors | the use's impact, the turn's start, the cooldown's end | the table above |
| Empty deck | its last card drawn, a failed draw | `Fatigue_DeckSlotGlow` 1.083 s, the loop `Fatigue_DeckSlotIdle`, `Fatigue_DeckSlotFlareUp` 0.5 s |

"Nothing left to do" (`constructed/idle.ts`) is counted from the table, for the file has no options of the game: no card
the mana pays for with a place on the board, no trade or forge, no power, attack or location. A spell without a target or
a card's own condition is not known, so the button may stay yellow where the client's is green (допущение).

Tests: `test/constructed-objects.test.ts` — the objects over a step and the clips' lengths, "nothing left to do", the
legendary's dragon, the PC's places. `test/standard-table.test.ts` — the board's own parts, the hay's cutout, the opponent's mana, the screens' veil, the
mulligan's row and the button's words. `test/standard.test.ts` — the board, heroes, hero powers, decks, mana, the end turn button; card backs without
ids and a secret's class; the mulligan's banner and X; Your Turn on our turn only; a hand card's look and glow; a used
hero power turned over; the end screen; `sceneAt(timeline, duration)` = snapshot on every step of the synthetic game
and, with `HP_OWNER_REPLAYS` (and `HP_ASSETS_DIR` for P2l's cards), of the owner's games with their effects; the
templates asked for; the deck's thickness; the card text's runs; the effects of the synthetic game; the premium or plain
template of a golden piece; a location's doors and its cooldown; the weapon summon effect. `test/hero-fx.test.ts` — a
hero knocked out (won, conceded either way, by Fatigue), Fatigue's card and strike, a quest's bursts, the hero's immune
bubble. `test/targets.test.ts` — the aim of a spell, a hero power, a location and both sides' battlecries, none without
a target, playing against seeking. `test/fatigue.test.ts` — Fatigue by its tag: several draws in a step, both players,
armor, other damage, a death; files with and without `playDetails`.

### The client's own fields

A file whose summary has `clientFields` (docs/hpr.md) says what the client draws beside the cards. Without the mark none
of this is built, and the picture is the one of an older file.

| What | Where | Rule |
| --- | --- | --- |
| Corpse counter | `constructed/corpses.ts` | `CnPlayer.corpses` on `CorpseCounter_Friendly`/`_Opposing`; no value, no counter. Spent at the step's first impact, gained at its first death, two changes at least 400 ms apart (допущение); `GenFX_CorpseCounter_Increase`/`_Decrease` 3 s run on over the next steps |
| Star of a trigger | `constructed/triggers.ts` | a `trigger` change of a minion: the effect `trigger` (`poisonous`, `std.lifesteal`, `std.inspire` their own) 0.2 s ahead of what it does; of a weapon: `std.weapon.trigger`, `.poisonous`, `.lifesteal`, `.spellburst`; of a hero power `std.hero.power.trigger`, of a location `std.location.trigger`, whose FSM waits 0.8 s; no other keyword of these three. The FSMs' Action states show the badge, play `FX_StarBurst` and wait. A keyword the client shows otherwise has none (`OWN`), an Avenge's and a Rally's particles are not in the pack, nor is a hero power's lifesteal (`Card_Play_HeroPower_Lifesteal_Quick`). The star of a power that lies used is under it. The badge lies 0.05 over its star and its shader writes depth (`Hero/Unlit/Unlit_TextureColor`), so the star shines behind the bolt and the heart (`overItsStar`); a minion's own bolt, common with Battlegrounds, is still under its star. Triggers with no blow between them shine together, a chain takes three waves at most (допущение). The star stands by its prefab root (`EffectDef.placeOn`, "The living table") |
| Prices of the tavern | `render/price.ts`, `Obj.price` | `pricesOf` per step: `Gem_Mana` and `CostUberText` of the buttons, `CostObject` of a tavern spell, our hero power (the button's coin: the pack lacks `Card_Play_HeroPower_CoinManaGem`; hidden with the number on its back). -1: no coin. An upgrade button without a price is not there. A phone moves the spell's coin by its `TransformOverride` |
| Rope | `constructed/rope.ts` | "The rope" below |

### The rope

The last 20 s of a turn (`TurnTimer` of the pack, docs/assets.md "The rope"), on the standard table. A file without `rope`
or a pack without `spells."turn.timer"` gives the older picture. Battlegrounds has none: its file has no clock of a turn.

| What | Where | Rule |
| --- | --- | --- |
| When | `constructed/rope.ts` `Ropes` | the sound's rule too (`ropeLights`, `ropeLit`): it lights 150 ms before the end of the step it lit in, where `turn.timer.start` sounds, or with a turn no longer than 20 s; it goes as the first step without it starts. Its age is the game's time (`MatchClock`), so it runs over any number of steps, and a moment has one picture, sought or played |
| How much is burnt | `ropeKeys`, `Ropes.burnt` | 0 at 20 s before the limit, 1 at the limit; it burns evenly between the file's marks. A `rope` change stands as far into the step as the share of the other changes ahead of it (допущение). A turn's 20 s last as long as its steps play |
| The coil, the wick, the shadow | `constructed/rope-view.ts` | the clips of the Birth: `TurnTimer_SpiralUnwrap` at 1, `TurnTimer_edit` (the joints; `Bend`) and `TurnTimer_Wick_mat` at 2; the last key takes the coil away. Then `_Xamount` 0.42 → -1.5 by the share burnt; in the first 0.75 s the lesser of the clip's and that (допущение: the client's change of hands at 1 s is 0.37 → 0.42) |
| The sparks | `fx/rope.ts` | `effects."turn.timer"`, one play a rope, from 0.88 s; their node goes from `SparksStartBone` to `SparksFinishBone` by the share burnt. What is in the air as the rope goes lives out |
| The time is out | `constructed/fx.ts`, `render/shake.ts` | the turn's last clock is at the limit: with the next `TurnStart` the wick is gone, `turn.timer.end` smokes at the button, the camera shakes 0.6 for 0.7 s. Ended before (`Cancel`): it is gone at once, no smoke, no shake |
| Reduced motion, low quality | `scene.ts` | reduced: the rope lies rolled out, burnt as far as the step leaves it, no sparks, smoke or shake. Low quality: it moves, without the particles and the shake. It asks for no frame of its own |

Tests: `test/client-fields.test.ts` "the rope" (when, over steps, backwards, still), `test/rope.test.ts` (the picture, the
sparks by the pack, the smoke), `test/sound-table.test.ts`, `test/formulas.test.ts`, `test/shake.test.ts`.

### The living table

What of the standard table never stands still, and the badges of a hero, a weapon and a secret. A pack without the data
(`std.board.lightbugs`, the clips of `STW_Gryphon_Animated`, `meshes[].skin`, the templates below) gives the older picture.

| What | Where | Rule |
| --- | --- | --- |
| Its time | `living.ts` `MatchClock` | the game's: the lengths of the steps before, plus the time into this one; a still step stands at its end. So a moment has one picture however it was come to, backwards as forwards, and the motion stands while the player is paused |
| Its cost | `render/view.ts`, `living.ts` `Spare` | it asks for no frame of its own: `Pacer` alone wakes the table. None of it with reduced motion or on the low quality. `Spare` puts it out for good when 90 frames of the steps that play took over 25 ms each on average (40 a second), before the player offers the low quality at 20 |
| The flag, the sign | `constructed/live-board.ts` | `STW_FlagIdleWind` (5.08 s) and `STW_InnSignIdleSwing1` (4.5 s) loop on the bones; the mesh is bent by them (`Bend`: the bind matrices, joints and weights of the pack) |
| The gryphon | `constructed/gryphon.ts`, `live-board.ts` | `STW_Gryphon_Idle`: `Look 1`, `Clean 1` or `Tail 1` with the FSM's wait after each, drawn by a hash of the act's number. The three are as likely (допущение: the pack keeps one weight of `SendRandomEvent`) |
| The fireflies, a hero's and a minion's motes, the ring of the next opponent's tile | `fx/standing.ts`, `constructed/standing.ts`, `tile-standing.ts` | emitters that repeat a period of 30 s of the game's time. `std.board.lightbugs` always; `std.hero.spellpower` while CURRENT_SPELLPOWER of a side is more than its cards in play give (допущение; only in a file with `liveText`); `std.spellpower` on a minion whose card has spell damage (`spellDamage` of the pack), not silenced nor dormant: one an enchantment gives has no line in the file |
| A hero's Taunt | `constructed/badges.ts` `HeroBadges` | `Card_Play_Hero_Taunt`: the armor from 5, 5, 5 to 4.5, 1, 4.5 in 0.7 s (easeOutElastic); it goes in 0.4 s with `_Intensity` 0 → 1 and the sparks `std.hero.taunt`. `Particle_AddMultiply_Cull` has no formula in the pack: drawn as the particles' add-multiply (допущение) |
| A hero's Stealth, Windfury | the same | the spell's meshes; the second curl comes 0.2 s after the first, both fade in 0.5 s |
| A weapon's badges | `WeaponBadges` | Deathrattle, Poisonous, the bolt, Lifesteal, Immune by the weapon's spell table (34, 76, 4, 116, 13). Poison hides the bolt, either hides the lifesteal, the skull stands with any, as on a minion (допущение); on a sheathed weapon they stay, partly under its doors |
| A locked secret | `SecretLock` | `Card_Play_Secret_Locked` while SECRET_LOCKED of a face-up secret is 1 (a file with `playDetails`): the doors with the glow of the class (mage, hunter, paladin, rogue), the "?" hidden, the sparks `std.secret.locked` as it shuts. The clips that move the doors are not in the pack: they stand in the saved pose, 0.48 over the token (допущение: at the saved height they are inside it) |
| Where an effect hangs | `fx/def.ts` `ON_ACTOR`, `placeOn` | the star of a trigger, the poison's and the sparks of a hero's taunt stand by the saved offset of their prefab's root, turned and sized with the actor. The roots of `taunt`, `buff` and `poison.bottle` are off zero as well and stay at the actor's centre; the other offsets are places on the table |

### The column of played cards

The history at the left of the standard table, made of the pack's data (docs/assets.md "The history column"). Without
`scene.history` in the manifest, or with any number of it missing, there is none and the picture is the older one.

| What | Where | Rule |
| --- | --- | --- |
| Its tiles | `constructed/history.ts` `historyEvents` | a pure function of the replay, made once: what each step adds. A play, a hero power, a trade, a forge: a whole tile; an attack: a half one with the sword; a trigger, a secret going off: a half one with the lightning; fatigue and burnt cards: their own pictures |
| A hidden card | the same | the opponent's secret is `secret:<class>` with no card id, also when a later line names it: its card shows on the tile of its going off alone. No other hidden card has a tile |
| Which triggers | the same | допущение: the replay has no `ShowInHistory`. SECRET, DEATHRATTLE, TRIGGER_VISUAL, SPELLBURST, FRENZY, INSPIRE, AVENGE, RALLY have a tile, any other keyword none |
| Told by signs | the same | допущение: a burnt card (the deck lost more than came while the hand is full), a trade and a forge (the card and the mana spent). In a file without `clientFields` a secret of the opponent's that nothing names has no tile |
| What stands | `History.column(i)` | the column after step `i`, the oldest tiles pushed out by the length. A seek takes it as it is, nothing flies |
| Its way in | `historyTimeline` | laid over the finished timeline of the step: when its block is over (`blockEnd`: blows, deaths, draws; not the fading numbers) all new tiles of the step come from the left and the old ones move down in 1 s, easeOutExpo. What is left at the step's end goes on in the next one (`carry`); the step is no longer for it |
| Its places | `constructed/history-data.ts` | `layout.code.history`, the bone `HistoryManager`, the colliders of the tiles; no number is written in the code |
| Its look | `constructed/history-actor.ts`, `history-look.ts` | the frame in the side's colour, the card's art cut by its crop (`history.json`), the pictures of the client for the rest |
| Its cost | | three draw calls a tile at the most: 183 against 160 a frame with eight tiles (1280×720 at two pixels a point); no difference in the time of a frame above the noise. Loaded for it: `history.json`, the pictures of the tiles, the art of their cards |
| A narrow frame | `History.scene` | the column is shown when all of it is in the frame; cut by its left edge it is left out whole, so nothing of it covers the table |
| Under the pointer | `hit.ts` | a tile is a spot like any card: the player's own preview shows its card; a tile without a card shows none |

## Sound

The scene plays the game's sounds (docs/assets.md "Sounds") on the same events and timeline as the visuals, through
WebAudio, when the pack has a `sounds` section and the player turns the volume up (`setSound`). A pack without the
section, a browser without WebAudio, a clip that does not load or decode: silence, nothing else changes. The code is
`src/sound/`: `cues.ts` (which sounds a step plays, pure), `table.ts` (what the table itself does in it, pure), `plan.ts` (sounds.json, the clip picked, times at the
speed, pure), `mixer.ts` (`SceneSound`: the gate, scheduling, the cache; `webAudioOut`: the AudioContext).

**What plays** (`stepCues`), each at its time in the step (ms at ×1, the same `start` the particles use):

- every effect of the step (`fxEvents` for Battlegrounds, `cnFxEvents` for Constructed) plays its event's sounds at its
  start: summons, deaths, impacts and hero impacts, divine shield pops, reborn, freeze, taunt, windfury, poisonous,
  triggers, the tavern's buy, sell and triple, the hero's death, the standard table's hand, weapon, location, secret
  and fatigue effects;
- a death (`death`, `std.weapon.death`, `std.location.death`) also plays the card's own death sound;
- a `Play` plays the card's play sound (its voice) as it lands (its first summon effect), else at the step's start;
- an `Attack` plays the lunge (`attack`, `attack.opponent` for the opponent's or Bob's, `hero.attack` for a hero) and
  the card's attack sound at the step's start; the impact comes with its effect;
- by the step's kind: Battlegrounds `TurnStart` → `turn.start` (the recruit banner), `CombatStart` → `combat.start`,
  `Refresh` → `refresh`, `HeroPower` → `hero.power`; Constructed `HeroPower` → `hero.power`;
- what the table does (`tableCues`), at the start of the track that draws it: the end-turn button turning over, our
  crystals, a look gained or lost (taunt, divine shield, stealth, silence, …), a battlecry, a hero's armor, the doors of a
  weapon and a location, secrets, quests and sigils, the tier badge, the choices' buttons, the end screens;
- the rope of a Constructed turn, held over the steps it burns through (`Cue.hold`): the mixer keeps it while each next step
  names it and gives it an end 0.25 s past its step, so a pause or the last step leaves nothing burning;
- the same sound twice within 40 ms plays once (a row of frozen minions).

A card's sound is looked up in the player's language, then `en`. An event without sounds in the pack (the buff, the
deathrattle, every new one in an older pack) is skipped. The music of the pack is not played.

**When it plays** (`SoundGate`, `SceneSound.shown`): only a step played right on from the step shown before it
(`played` and step = previous + 1). A seek, a jump (turn, segment, the list of turns, Home/End), a drag on the timeline
or a step back plays nothing and fades out what still sounds (60 ms): no burst of sounds. A step played on drops the
previous step's clips not yet started, lets the started ones ring. Times are divided by the speed and each clip's
playback rate is its pitch (the speed does not change the pitch). Reduced motion does not mute: its steps are
`played`, only not animated.

**Loading**: nothing of the sound is fetched until the volume first goes above 0; then `sounds.json` once, and a
clip when a step first needs it, the next step's clips ahead of it. Decoded clips are kept (the last 256 used). A
clip that arrives more than 150 ms after its time is dropped (it would sound out of step); the client's own limits of the pack (`limits`) keep a clip
from starting, then at most 3 of one clip and 16 in all sound at once, the oldest fades first, and a limiter closes the mix (docs/sound-fidelity.md, by event).
Nothing waits for sound: `show` resolves as before and the first paint never waits on it. The AudioContext is made at
the first `setSound` above 0 (the player calls it from a click or a key: a page's audio needs a gesture) and resumed
on later calls; while it is suspended no cue is scheduled.

## Dev page and shots

```
npm run -w @hearthpulse/scene dev        # http://localhost:5174/dev.html
```

`HP_ASSETS_DIR` (default `D:\Hearthpulse\hs-assets`) and `HP_SCENE_DIR` (default the R3D export in the task
folder) point at files outside git; `HP_REPLAY_DIR`, when set, serves a folder of replay copies at `/local-replays/`
(copies in a temporary folder, never the app's replays folder). Query: `src` (replay URL, default `/fixtures/battlegrounds-steps.web.hpr`),
`step`, `t` (ms into the step), `marks=1`, `reduced=1`, `lang=en`, `w`/`h`/`dpr`, `shot=1`.

Shots and the x4 frame trace, under the shared-PC mutex and never with Hearthstone running:

```
npm run -w @hearthpulse/scene shots
```

The script goes through `scripts/run-locked.ts`: on Windows that is `run-locked.ps1` (mutex `Hearthpulse.LocalCheck`;
it waits while Hearthstone.exe runs and checks again once it holds the mutex), elsewhere the command runs at once. On a
Mac the shots draw on Metal with Playwright's own Chromium (`scripts/machine.ts`). The script refuses to start without it (exit 2). It checks the game itself as
well: every 5 s while it runs (also inside the texture waits and the x4 combat), and before it starts, before each
browser, page, snapshot and the trace. When the game appears it closes the browser and the server, removes the files
of this run and exits with 3. The dev server never serves dot folders (`.cache`) or anything outside its folders,
whatever the spelling of the separator (`dev/serve.ts`).

The particle effects have their own run (`scripts/fx-shots.ts <jobs.json>`, through `scripts/run-locked.ts` the same
way): frames of chosen steps at chosen moments with the particles as played on (`debug.seek(i, t, played, true)`:
`find` an effect's n-th event and take moments from its start, a `series` of moments, a `clip` of the frame), the list
of every step's effects, and the frame times of a combat at x4 with the particles' numbers (live, CPU p95 and max,
programs linked while it plays), optionally with the CPU slowed down through DevTools (`trace.throttle`). The list
and `find` take Constructed replays too (`debug.fxEvents` reads `cnFxEvents` there), and the dev page passes a
Constructed replay the pack's standard cards and text, as the player does.

The shots also check the canvas after a rejection: with every table texture answering 404 the dev page's
`createScene` rejects with `PackError`, then `window.__retry()` creates the scene again on the same canvas with the
textures back; `report.json` → `retry` holds both outcomes, `retry.png` the second scene.

`SHOTS_DIR` (default `packages/scene/shots/`, git-ignored) gets `tavern`, `buy-mid`, `play-mid`, `combat-start`,
`attack-mid`, `deaths-mid`, `combat-end` (design.md §П1 moments), `hero-choice`, `discover`, `marks`, plus
`network.json` (hosts asked), `report.json` (steps, times, frame statistics), `positions.json` (every object's
center in the 1600x900 frame of each shot: the player's column of the AC25 table) and `trace-x4.json` (Chrome trace
of the x4 combat at an unlimited frame rate; the same combat is then measured again at vsync).
`GL=swiftshader` renders in software; `REPLAY` picks another replay URL.

## Checks

`npm run -w @hearthpulse/scene check`: `tsc` (strict), ESLint (`strictTypeChecked`, no warnings), vitest:

- `test/choreo.test.ts` (AC10, AC11, AC25): every kind without consequences lasts its table time; at the end of every
  step of the three fixtures the scene equals the snapshot (positions within 0.5 px of 1600x900), played from a still
  table and played on from the start of each combat; the wave-1 order on a synthetic combat and on every fixture step;
  buy, play and refresh tracks; the numbers of the recording (rise, throw, impact, stops, return, splat, "−0", shield,
  death after the impact, board turn, Bob's row under him, the hero's rise, lean and single hit); carried splats in
  the next step of a combat and not in the tavern; a card hit again keeps its "−N"; a shield given back stays; no
  jump of the hero between its attack and the combat end.
- `test/playback.test.ts` (review M2, QA Q1, Q3): a step started from a still table starts from the snapshot; played
  right on, it takes over the splats and the breaking shield; the finished step's snapshot is held one frame.
- `test/scene.test.ts` (AC15): the table holds exactly the frame's cards by the rules above; dying cards; Duos;
  the layout projects where the R3D render put the zones.
- `test/contract.test.ts`: `cardAt` (`objectAt`) finds each object at its center, nothing on empty table, a card
  above another wins, a fading card is not picked; `setReducedMotion`; `cards` given or fetched; `PackError` for a bad
  manifest, a `cards.json` that does not load or parse, a scene that does not load, a scene without a minion.
- `test/assets.test.ts`: the shared loading slot, the redraw when a texture arrives (QA Q1), required textures fatal
  and optional ones silent (Q2), named stand-ins bounded and disposed (Q7).
- `test/render.test.ts`: a minion turning golden keeps exactly two numbers (M4); "2,9k" fits the gem (Q3); no tier on
  either hero, Bob's tier shield with the stars of the tier, the flags of Bob's minions (B3, S7); "−0" and the splat of
  a card that is gone; the opponent's tile ring (Q4); the partner word and glyphs on a recording 2D context (Q5); attack marks
  with the sword, the crosshairs and rings along the outline.
- `test/pack.test.ts`: paths out of the pack refused; mesh ranges and indices checked.
- `test/serve.test.ts`: the dev server answers 404 for `%5C.cache%5Cx` and other ways out.
- `test/fetch.test.ts`: the deadlines of the scene's own downloads (no headers, a stalled body and its message, the
  byte cap), at most 6 at once against a slow server.
- `test/create.test.ts`: `createScene` failure paths through `createSceneWith` with a stand-in view and images: a
  failing table texture rejects with `PackError` without losing the context, the same canvas then works, `dispose()`
  loses it; a failing warm-up likewise; late card pictures of the rejected scene never reach the renderer; a
  `pack-error` before anyone listened reaches the first subscriber.
- `test/create.test.ts` (also): the frame loop holds the finished step's snapshot one frame (QA P4c risk 2); a square
  picture from the CDN gives `missing-art` and never reaches the GPU (QA P2c R2).
- `test/render.test.ts` (also): the leaderboard tile's frame colours, health bar, place icons, skull, swords; Bob's
  spell token with its tier flag and ice; the tier badge; the trinket's portrait slot.
- `test/choreo.test.ts` (also): the summon by `AllyInPlaySpawn` and `Actor_Summon_In`; carried splats fading from
  where they are (m7); the new row's compact start; the attacker's x1.18 at the impact; both heroes' leans (m8); the
  frame glow from the first combat; a bought card flying as its card.
- P4f: `test/choreo.test.ts` — a hit minion's recoil by `AllyAttack_IMPACT_Hit` (none under a divine shield, none for a
  hero), a splat small and growing past its size, the health gems jumping, the summon unseen while it hangs and turning
  by its clip, a deathrattle's summon 0.217 s after the vanish with the step's end kept, the winner's attack gem (tier,
  then the damage from the burst) and the attacking hero's; `test/render.test.ts` — the hero's shield and attack gem,
  the gem's jump; `test/screens.test.ts` — the hero card (`preview`) and where it stands; `test/create.test.ts` — the
  scene's `previewHero` (none without the actor), one picture to the GPU a frame, a pack without particles.json not
  waiting for the stars, a particles.json that never comes holding the first step 1 s at most; `test/fx.test.ts` —
  the second queue on a synthetic game, a triple at a turn's start over the tavern, Bob's row without particles, the
  end of round's effects ending as the hero rises, a summon's tail ending with its card moved or gone.
- `test/fx.test.ts` (K3b): curves and gradients against the dump's keys (the shield shards' size and limit curve,
  their two alpha gradients, stepped keys, every MinMaxCurve mode); bursts and rate on the grid, a volume's linear
  radius, a mesh emitter's triangles; determinism: direct = frame by frame = random steps = seeking back on an effect
  with every module, a death sub-emitter, a moving plane and a faster clock; no particle at the end of an effect, a
  loop stopped by the game's event; the lane on the three fixtures (impact on the defender at the impact by the
  damage table, debris as the portrait goes, shards as the shield breaks, summons landing, distinct seeds, every
  effect among the loaded ones); tails carried from the first step played on, none from a still step, none over
  another board, rows reused; the budget and the LOD systems. With the pack's particles.json at hand (`HP_ASSETS_DIR`):
  every effect and run of the client ends with no particle; impact, shield, death and deathrattle direct = frame by
  frame on the real data.
- `test/events.test.ts`: the kept `pack-error` (first subscriber only, after a microtask, not after `clear()`).
- P4h: `test/portraits.test.ts` — `portraits.json` read (version, one picture, a parent's numbers), the shader's UVs
  (N'Zoth's u 0.207-0.885, v 0.003-0.745), the manifest's file, a tile framed by it or as before, the armor bar's share,
  the hero frames by rarity, the flame layer; `test/knockout.test.ts` — the knocked-out hero out of the snapshot, hidden
  at its crater, the table held 1.42 s, the three real orders of lines (review P4h M1), `hero.death` placed by State 3
  of either data (with the pack's particles.json: particles before the step's end, none before the crater; its dust,
  rubble, glowing debris and smoke not drawn); `test/effect-meshes.test.ts` — the clip index, the debris only with
  their clip, no crater, hidden in a still step, freed, the purchase's coin; `test/nodes.test.ts` — the ops of the
  effect meshes (show with children, a clip from its op's time, the sold coin's move and scale by `CoinScale`, a coin
  from where its container was put; the pack's crater and debris); `test/actions.test.ts` — the attacker's outline,
  the sale (its burst on our hero), the triple; `test/choreo.test.ts` — Bob's new row by `refresh.in`'s clip, its
  flags at 800 ms within the step and the next step starting from its end; `test/screens.test.ts` — the hero held in
  the middle until the light, down by its clip from it, the Recruit sign not before the light, the offered heroes'
  frames; `test/scene.test.ts` — the leaderboard: in the tavern the last opponent outlined, the next one out; the
  knock-out tests also: the opponent by `f WIN`, our hero at 0 in the combat end's own frame (QA P4h Q3).
- `test/kit.test.ts`: a pack model read back into Unity space (X, `v`, winding, node matrices); broken GLBs refused,
  negative offsets too.
- `test/section.test.ts`: a synthetic `scene` section: files in the pack, roots, portrait slot, frame attach, spell
  pose from the FSM; the combat table's corners turned over (B8), the Animator pose keeping each node's scale and
  showing a branch it switches on; the tier flag cut out of `Card_Play_Ally`; only the meshes of the built templates
  downloaded, `ensure` adding one later (m6).
- `test/textures.test.ts` (AC14): at most 256 textures, the least recently used evicted and disposed, one load per
  URL, the next three steps preloaded (card renders of twelve), portraits and renders from the pack, the CDN only for renders the pack lacks.
- `test/assets.test.ts`: the render chain pack → CDN → named stand-in, without a stand-in shown between the two loads.

Licences of what the package uses: `packages/scene/THIRD-PARTY-NOTICES.md`. Coliseum, Joust, Firestone and HDT were
not read; their code and sprites are not used.

`node packages/scene/scripts/replay-audit.ts <folder>` (with `HP_ASSETS_DIR`) goes through every step of every `.hpr` of
a folder without a browser: exceptions, numbers that are not finite, an animation that does not end on its still scene,
two cards in one place, cards drawn without being in the frame or left out of it, health, attack and armor against the
file's own tags, ids the pack does not know, steps that show nothing or take over 8 s. It prints a file's date, a step and
card ids, never a player's name. 85 games take half a minute.

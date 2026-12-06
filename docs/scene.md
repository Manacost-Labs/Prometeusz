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
  every shader program. Every exit by error frees what was made.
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
- Required and optional: only the manifest, `cards.json`, the tables and their textures are required. A required
  texture failing after `createScene` resolved emits `pack-error` (one that failed before anyone subscribed goes to the
  first subscriber); an optional picture (the pack's `images`: the gold
  coin, the armor icon, the damage splat image) failing is silent and the scene goes on without it; a card portrait or
  render failing gives the stand-in and `missing-art`, never an error.
- `show(i, { animate })`: a running animation is first brought to its end; `animate: false` (or `reducedMotion`)
  shows `snapshot(i)` at once; `animate: true` plays the timeline of step `i` from the snapshot of step `i - 1`.
- `durationOf(i)`: milliseconds at x1 (the speed divides it).
- `cardAt(cssX, cssY)`: `{ cardId, left, top, width, height }` — the card under a point of the canvas and its outline
  in CSS px of the canvas, for the full-card preview beside the object (design.md §П5): minions, heroes, hero powers,
  Bob, hand, choice, tavern spells, trinkets, leaderboard heroes (not the tavern buttons); the golden card's id for a
  golden minion; null outside the 16:9 frame or on an empty spot. The outline is each object's footprint on the table
  (`src/hit.ts`, sizes from the client meshes) through the game camera; the object nearest the camera wins.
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
- `setMarks(on)`: our step marks (design.md §П3), drawn only while no animation runs; they fade in over 120 ms. Rings
  follow each object's outline on screen (the footprint `cardAt` uses): the actor's in `acting`, the target's in
  `target` (dashed `acting` for a non-attack target; colours of design.md §Э4 in `src/palette.ts`); in an attack a
  sword icon over the attacker and crosshairs over
  the defender (Material Design Icons, THIRD-PARTY-NOTICES.md); the arrow from the actor to the target; damage badges.
  The partner mark of Duos is drawn whenever a partner card is on the table, marks on or off: the two-people glyph on
  every partner card and the word above the leftmost one, inside its width.
- The tavern tier as in the game (gaps.md B3, S7): Bob shows ours as the tier shield with its stars left of his
  portrait; every minion of Bob's row carries the flag of its tier (`TierShield` of `Card_Play_Ally`, the stars of
  `Lv1..7` by `TECH_LEVEL`); the opponent's hero shows none in combat. Its leaderboard tile has a ring in the target
  colour (design.md §П3) and stands 30 px further right, as the game's.
- A stat number wider than its gem shrinks to `GEM_FIT` 0.58, as UberText fits its box (`m_Width` 0.45, the atlas
  outline on top); set by the recording: "201" is 41 px of 1920x1080, three-digit neighbours do not run together.
- `on('missing-art' | 'webgl-lost' | 'pack-error', cb)`: a card id without art (once per card), the lost context, a
  required texture of the tables that failed. Returns the unsubscribe function.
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
| Layout | `src/layout.ts` | camera, zones, slots, buttons from client 37.2 data (research-3d.md §1.3, §2); the hand, the leaderboard tiles, a tavern spell's token, Bob's tier shield and the hero's stop from frames of the recording (gaps.md); values in neither are marked "калибровать" |
| Snapshot | `src/snapshot.ts` | `snapshot(frame, ctx)`: one `Obj` per object on the table (`src/model.ts`) |
| Choreography | `src/choreo.ts` | `choreograph(prev, step, next)`: tracks (object, field, start, duration, from, to, easing, lane) |
| Time | `src/choreo.ts` | `sceneAt(timeline, t)`: the scene at `t`; at `timeline.duration` it equals `snapshot(frame)` |
| Timings | `src/timings.ts` | the contract table with the client's own numbers where it has them |
| Marks | `src/marks.ts` | actor and target rings, arrow, damage badges |

What stands on the table (AC15): exactly the frame's cards, dying ones only during their animation; Bob's offer, Bob
and the tavern buttons only in `Shop`; the opponent's hero, power and minions only in `Combat`; our partner's cards
(Duos, side `P`) in our row with the partner flag; our hand in every phase; the choice's options while the frame has
a choice; the leaderboard by place. Derived from the steps: the hero power is "used" from a `HeroPower` step to the
next `TurnStart`; the freeze button is held while an offer is frozen; Bob shows our tier; gold is `gold/maxGold`.
Nothing the file lacks is drawn: no prices on buttons (the price gem is hidden), no names, no timer.

Stat colours: attack above the card's base is green, damaged health red (over green), the rest white; the base is
the golden card's when the card is golden (`cards.json` of the pack).

### Order inside a step (AC11)

Files of format 4/5 do not keep the order of effects inside a step, so every step plays in one fixed order: the
source's flash (0) -> the action (the attack's ready and lunge) -> the impact (damage numbers on every card whose
DAMAGE grew, popped divine shields; health changes here) -> deaths (shake, the death clip) -> summons landing in
their slots with neighbours closing up -> grown numbers pulsing. A link without data makes no track. The step lasts
until its last track ends plus the 150 ms pause, never less than its own table time.

### Timings

`src/timings.ts`, measured against the owner's recording in R4 (`fidelity/gaps.md` §3; frame numbers of the 60 fps
video, ±17 ms). Every number names its source: client data (`scene/clips.json`, `scene/layout.json` → `attack`, the
keyword spells' FSM), frames of the video, or the design's starting value where neither has it.

| What | ms | Source |
|---|---|---|
| Minion attack: rise x1.14 | 200 | video 0.18-0.23 s (841 -> 852); clip `AllyInPlay_ReadyAttack` 0.25 s |
| Wait, then the throw | at 533 | clip `AllyAttack_Freindly_BIRTH_AnimEvents`, `OnStateFinished` 0.533 s (video 0.55 s) |
| Throw to the target, linear | 120 | `m_AllyInfo.m_MoveToTargetDuration` 0.12 (video 0.083-0.117 s) |
| Impact | 653 | 533 + 120 (video 0.650 / 0.667 s) |
| Attacker back in its slot | 40 | video 0.03-0.05 s (882 -> 884) |
| Attacker settles onto the table | 300 | clip `AllyInPlay_FinishAttack` |
| Defender's recoil | 483 | clip `AllyAttack_IMPACT_Hit` |
| Damage splat | 1300, fade 90 | video 1.27-1.33 s (1061 -> 1137-1141), fade 1136 -> 1141 |
| "−0" on a divine shield that took the hit | at the impact | video 14.733 s |
| Divine shield: holds, then pops | 600 + 600 | shield FSM: Idle 0.6 s, destroy `iTweenScaleTo` 0.6 s easeInQuad (video 1.15 s) |
| Impact to the dying vanishing | 1000 | video 0.98 / 1.03 s (881 -> 940, 1061 -> 1123) |
| The dying vanish (no darkening) | 17 | video: the portrait is gone in one frame (1123 -> 1124) |
| Hero attack: rise | 230 | design (не измерено: before the measured frames) |
| Hero throw, linear | 120 | `m_HeroInfo.m_MoveToTargetDuration` 0.12 (video 0.13 s, 1146 -> 1154) |
| Hero's way back, easeOutExpo | 880 | `m_HeroInfo.m_MoveBackDuration` 0.88 (video: back to the eye after 0.35 s) |
| Hero's splat after its impact | 50 | video 1154 -> 1157 |
| Hero's stop | 1.0 short of the other hero | video frame 1153: the attacker's center at y ≈ 250 px, its arch over the other portrait |
| Hero's impact to the turn to the tavern | 800 | video 19.233 -> 20.0-20.05 s |
| Tavern <-> combat: the table turns over | 130 | video 804 -> 812, 26560 -> 26566 |
| Combat start to the first attack | 610 | video 0.13 + 0.48 s (812 -> 841) |
| Bob hands out his row (refresh, after a combat) | 270 | video 0.27-0.30 s (659.383 -> 659.667; 442.77 -> 443.03); grows past its size and back |
| The old row is gone | 33 | video: 1-2 frames |
| Spawn | 483 | clip `AllyInPlaySpawn` |
| Neighbours close up | 250 | design (не измерено) |
| Buy, sell, play, upgrade, freeze, move, power, trigger, choice | 300-700 | design §П1 (не измерено: the player's mouse leads them in the game) |

So an `Attack` lasts 1136 ms (+ the pause), a `Deaths` 634 (+ summons), `CombatStart` 460, `TurnStart` and `Refresh`
400 and 270, a hero's `Attack` 700 and the `CombatEnd` after it 150 (a `CombatEnd` that throws the hero itself: 1000).

Effects that outlive their step: a splat lives 1.3 s and a shield pops 1.2 s after the hit, while the next step of
the combat starts 0.63 s after it. Their lanes (`damage`, `shield`) do not lengthen the step: at its end they switch
to the snapshot (AC10 holds) and the rest goes to the next step of the same combat as `Timeline.carry` (lane `carry`),
which `StepScenes` builds in order. The splat of a dying card stays after the card is gone, as in the game. The
hero's way back and the recoil of the hero it hit (lane `tail`) are cut at the end of their step, the hero 99 % home.
A step that just ended is drawn a frame later (`Playback.ended`), so the next step takes over without a frame of the
snapshot, which would blink a carried splat. A combat end right after the hero's own `Attack` step does not throw the
hero again.

## Drawing

| File | What |
|---|---|
| `src/render/section.ts` | the pack's `scene` section (P2b): boards, actor templates, frames, keyword spells in their FSM idle pose |
| `src/render/kit.ts` | picks the source; until the section exists, the R3D scene export (`scene.json`, `mesh/*.bin`, `tex/*.png`) and the pack's `models` (glTF binaries mirrored back to Unity space) |
| `src/render/materials.ts` | the client's shader families in three.js (port of `research-3d/render/view.js`, formulas from the DXBC; families not disassembled are marked "допущение") |
| `src/render/actors.ts` | minion (normal/golden, gems, taunt, divine shield, reborn, poisonous, venomous, windfury, stealth, deathrattle, damage splat), hero, Bob, hero power, tavern buttons; flat card renders for the hand, the choice, tavern spells, trinkets and leaderboard tiles |
| `src/render/numbers.ts` | stat digits from the pack's atlas (`fonts.numbers`, BMFont), tinted; a canvas fallback without it |
| `src/render/view.ts` | camera (Unity quaternion, Z mirrored at the root), boards, actor reconciliation, 16:9 letterbox, marks layer |
| `src/scene.ts` | `createScene`, the clock, the texture cache and preloading |

Textures: portraits `art/<cardId>.webp` of the pack, card renders `https://cdn.hearthpulse.net/api/card-image/<id>/thumb.webp`
(hand, choice, tavern spells), both through one cache of at most 256 textures that disposes the least recently used
(AC14). While step `i` is shown the textures of steps `i+1..i+3` are requested. While a card's picture loads it
shows the dark slot (one texture shared by all loading cards); when it arrives the scene is drawn again, also under
reduced motion. A card the pack lists in `art.missing`, or whose image fails, gets the stand-in (dark slot and its
name) and one `missing-art` event; named stand-ins are kept in a second LRU of 64 and disposed when evicted
(`src/assets.ts`). Frames allocate nothing: `sceneAt` writes into the state of the previous frame of the same step.
Card and table images are decoded off the main thread as `ImageBitmap` where three.js itself uses it (not without
`createImageBitmap`, not in Safari before 17 or Firefox before 98, whose `ImageBitmap` options are not applied;
`imageBitmapsWork` in `src/assets.ts`), elsewhere and for the digit atlas by TextureLoader. Either way a texture goes
to the GPU when it arrives, not in the first frame that shows it; the shots count the shader programs linked while the x4 combat plays (none
expected after the warm-up).

Every file the manifest, the `scene` section and the models name must resolve inside the pack's folder (no `..`,
root paths, other hosts, backslashes or encoded separators; `inPack` in `src/pack.ts`). Mesh bytes are checked
before a geometry is made (`src/render/buffers.ts`, `readGlb`): ranges inside the buffer, attribute widths, indices
inside the vertices; a broken file is a `PackError`, never a shorter mesh.

### Where the tables come from

The pack's `scene` section (P2b, docs/assets.md "scene") is the source when the manifest has it (`scene.file`,
`scene.fsm.file`; `src/render/section.ts`): boards in world space; actor templates without their root's own
transform (`minion`, `minion.premium` for golden cards, `hero` and `bob` with their frames attached under `*/Mesh`,
`hero.power`, `button`); keyword spells (`taunt`, `taunt.premium`, `divine.shield`, `reborn`, `poisonous`,
`venomous`, `windfury`, `stealth`, `frozen`, `deathrattle`, `damage`) under the actor root with their prefab
root, in the idle pose their FSM's birth state tweens to (the scale of `iTweenScaleTo`, the nodes `SetVisibility`
shows; a spell whose FSM has no such state shows all its renderers). The portrait slot is `Actor.m_portraitMesh` /
`m_portraitMatIdx`. The pack's `models` are not used then.

The combat table stands in its combat pose (gaps.md B8) until the Animator clips are decoded (P2d, K1): the prefab
keeps the corners of `Default_C_Board` in their tavern pose with the combat half (`*_CombatPhase`) turned over under
the table, where the game's controllers `BL/BR/TL/TR_Corner` turn each corner over on the way into combat. The scene
turns every `*_C_Board/Corners/*_Corner` 180° about X and stands the squashed `TL_CombatPhase/Root` (scale y 0.1) at
full height (`combatPose`). The tier flag of `Card_Play_Ally` (`TierShield`, hidden in the prefab, shown by the code)
becomes the template `tierShield` around the shield's center: over Bob's minions as it is, left of Bob larger with
its purple field turned to the dark metal of the game's tier shield (Bob's own tier prefab is not exported yet).

Until the 3D actors of P2d, three objects are flat renders placed by the recording: the hand (four cards: centers x
710-1127 px, 120 px wide, the top edge at 935 px, the outer ones tilted ±9°; the pack's render is a card of ~86 % of
its width), a tavern spell in Bob's row (the top of its render, 125 x 160 px, 17 px above the slot center; the
render's own tier mark, no flag of ours) and the leaderboard tiles (centers y 205-858 px, step 93.3 px, 78 px wide,
drawn over the table and its corners).

Until the pack has that section, the boards and templates come from the R3D export at `/scene-data/` of the same
host (`tavern_full/`, `tavern_full_spec.json`, `combat/`, `combat_spec.json`; the golden minion there is
`Card_Play_Ally` with the switcher's gold frame and silver gems), the keyword spells from the pack's `models`. The dev server of this package serves `/scene-data/` from `HP_SCENE_DIR`; the
player's dev server has to do the same until the section is in the pack. Nothing of it is in git.

## Dev page and shots

```
npm run -w @hearthpulse/scene dev        # http://localhost:5174/dev.html
```

`HP_ASSETS_DIR` (default `D:\HeartLens-main\hs-assets`) and `HP_SCENE_DIR` (default the R3D export in the task
folder) point at files outside git; `HP_REPLAY_DIR`, when set, serves a folder of replay copies at `/local-replays/`
(copies in a temporary folder, never the app's replays folder). Query: `src` (replay URL, default `/fixtures/battlegrounds-steps.web.hpr`),
`step`, `t` (ms into the step), `marks=1`, `reduced=1`, `lang=en`, `w`/`h`/`dpr`, `shot=1`.

Shots and the x4 frame trace, under the shared-PC mutex and never with Hearthstone running:

```
npm run -w @hearthpulse/scene shots
```

The script goes through `scripts/run-locked.ps1` (mutex `Hearthpulse.LocalCheck`; it waits while Hearthstone.exe
runs and checks again once it holds the mutex) and refuses to start without it (exit 2). It checks the game itself as
well: every 5 s while it runs (also inside the texture waits and the x4 combat), and before it starts, before each
browser, page, snapshot and the trace. When the game appears it closes the browser and the server, removes the files
of this run and exits with 3. The dev server never serves dot folders (`.cache`) or anything outside its folders,
whatever the spelling of the separator (`dev/serve.ts`).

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
  step of the three fixtures the scene equals the snapshot (positions within 0.5 px of 1600x900); the wave-1 order on
  a synthetic combat and on every fixture step; buy, play and refresh tracks; the numbers of the recording (rise,
  throw, impact, return, splat, "−0", shield, death 1 s after the impact, board turn, Bob's row, the hero's hit once);
  splats carried into the next step of a combat and not into the tavern.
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
- `test/events.test.ts`: the kept `pack-error` (first subscriber only, after a microtask, not after `clear()`).
- `test/kit.test.ts`: a pack model read back into Unity space (X, `v`, winding, node matrices); broken GLBs refused,
  negative offsets too.
- `test/section.test.ts`: a synthetic `scene` section: files in the pack, roots, portrait slot, frame attach, spell
  pose from the FSM; the combat table's corners turned over (B8); the tier flag cut out of `Card_Play_Ally`.
- `test/textures.test.ts` (AC14): at most 256 textures, the least recently used evicted and disposed, one load per
  URL, the next three steps preloaded, portraits from the pack and renders from the CDN only.

Licences of what the package uses: `packages/scene/THIRD-PARTY-NOTICES.md`. Coliseum, Joust, Firestone and HDT were
not read; their code and sprites are not used.

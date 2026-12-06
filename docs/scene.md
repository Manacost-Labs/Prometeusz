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
- In combat the opponent's tavern tier is a badge at the top left of its hero portrait and its leaderboard tile has a
  ring in the target colour (design.md §Р1, §П3).
- Numbers of four or more characters ("2,9k") shrink to the width of their gem, as in the game (`GEM_FIT`,
  калибровать).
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
| Layout | `src/layout.ts` | camera, zones, slots, hand, buttons from client 37.2 data (research-3d.md §1.3, §2); values not in the data are marked "калибровать" |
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

`src/timings.ts`. Client data (research-3d.md §4) where it exists: `AllyInPlay_ReadyAttack` 250 ms,
`m_MoveToTargetDuration` 120 ms linear, `AllyAttack_IMPACT_Hit` 483 ms, `AllyInPlay_FinishAttack` 300 ms,
`AllyInPlay_Death` 333 ms, `AllyInPlaySpawn` 483 ms, divine shield destroy 600 ms easeInQuad, zone moves easeOutExpo
(iTween's default). So `Attack` is 853 ms (impact at 370) and `Deaths` 733 ms instead of the starting 700 and 750.
Everything else is design.md §П1 and "калибровать по записи настоящей игры" (AC25).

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

Textures: portraits `art/<cardId>.webp` of the pack, card renders (hand, choice, tavern spells) `renders/<lang>/<id>.webp`
of the pack in the interface language (`renders` section, P2c), `https://cdn.hearthpulse.net/api/card-image/<id>/thumb.webp`
for a card the pack lists as missing, for a pack without the section, or when the pack's file fails to load (the next
frame asks the CDN; a failed CDN gives the stand-in). A square picture from the CDN is its bare art, not a card: the
load counts as failed (`isCardPicture`, `refusingBareArt` in `src/assets.ts`) and the stand-in follows. A card in
`renders.cdnPlaceholder` (the CDN draws it only as a placeholder) gets the stand-in at once, without a request. Renders
are decoded at 360 px wide (`RENDER_TEXTURE_WIDTH`, `createImageBitmap` `resizeWidth`; full size where three.js decodes
without `ImageBitmap`), portraits at their own size. All through one cache of at most 256 textures that disposes the least recently used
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

- `test/choreo.test.ts` (AC10, AC11): every kind without consequences lasts its table time; at the end of every
  step of the three fixtures the scene equals the snapshot (positions within 0.5 px of 1600x900); the wave-1 order on
  a synthetic combat and on every fixture step; buy, play and refresh tracks.
- `test/scene.test.ts` (AC15): the table holds exactly the frame's cards by the rules above; dying cards; Duos;
  the layout projects where the R3D render put the zones.
- `test/contract.test.ts`: `cardAt` (`objectAt`) finds each object at its center, nothing on empty table, a card
  above another wins, a fading card is not picked; `setReducedMotion`; `cards` given or fetched; `PackError` for a bad
  manifest, a `cards.json` that does not load or parse, a scene that does not load, a scene without a minion.
- `test/assets.test.ts`: the shared loading slot, the redraw when a texture arrives (QA Q1), required textures fatal
  and optional ones silent (Q2), named stand-ins bounded and disposed (Q7).
- `test/render.test.ts`: a minion turning golden keeps exactly two numbers (M4); "2,9k" fits the gem (Q3); the
  opponent's tier badge and tile ring (Q4); the partner word and glyphs on a recording 2D context (Q5); attack marks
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
  pose from the FSM.
- `test/textures.test.ts` (AC14): at most 256 textures, the least recently used evicted and disposed, one load per
  URL, the next three steps preloaded, portraits and renders from the pack, the CDN only for renders the pack lacks.
- `test/assets.test.ts`: the render chain pack → CDN → named stand-in, without a stand-in shown between the two loads.

Licences of what the package uses: `packages/scene/THIRD-PARTY-NOTICES.md`. Coliseum, Joust, Firestone and HDT were
not read; their code and sprites are not used.

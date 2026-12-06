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
});
scene.resize(width, height, devicePixelRatio);
await scene.show(0, { animate: false, speed: 1 });
await scene.show(1, { animate: true, speed: 2 });   // resolves when the step's animation ends
```

- `createScene` rejects with `PackError` when the pack cannot be read: the manifest is not an object, `cards.json`, the
  `scene` section (or the R3D export) does not load or has no minion template or tavern board, or a texture of the
  tables and actors fails; with a plain `Error('webgl-unavailable')` without WebGL. The player shows its error state. Before resolving it waits
  (at most 2.5 s) for the first step's portraits and every fixed texture, and compiles every shader program.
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
- `SceneOptions.cards`: the pack's `cards.json` the player already loaded; when given, the scene does not fetch it
  again (it must be an object, else `PackError`).
- `PackError` (`readonly name = 'PackError'`) is exported for `instanceof`.
- `setMarks(on)`: our step marks (design.md §П3: actor and target rings, arrow, damage badges), drawn only while no
  animation runs; they fade in over 120 ms. The partner mark of Duos (§П3) is drawn whenever a partner card is on
  the table, marks on or off ("Напарник" / "Partner" by `lang`).
- `on('missing-art' | 'webgl-lost' | 'pack-error', cb)`: a card id without art (once per card), the lost context,
  a fixed texture of the pack that failed. Returns the unsubscribe function.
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

Textures: portraits `art/<cardId>.webp` of the pack, card renders `https://cdn.hearthpulse.net/api/card-image/<id>/thumb.webp`
(hand, choice, tavern spells), both through one cache of at most 256 textures that disposes the least recently used
(AC14). While step `i` is shown the textures of steps `i+1..i+3` are requested. A card the pack lists in
`art.missing`, or whose image fails, gets the stand-in (dark slot and its name) and one `missing-art` event.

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
powershell -File packages/scene/scripts/run-locked.ps1 node packages/scene/scripts/shots.ts
```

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
  above another wins, a fading card is not picked; `PackError` for a bad manifest, a scene that does not load, a scene
  without a minion.
- `test/kit.test.ts`: a pack model read back into Unity space (X, `v`, winding, node matrices).
- `test/section.test.ts`: a synthetic `scene` section: files in the pack, roots, portrait slot, frame attach, spell
  pose from the FSM.
- `test/textures.test.ts` (AC14): at most 256 textures, the least recently used evicted and disposed, one load per
  URL, the next three steps preloaded, portraits from the pack and renders from the CDN only.

Coliseum, Joust, Firestone and HDT were not read; their code and sprites are not used.

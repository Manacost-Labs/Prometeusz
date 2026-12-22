# Battlegrounds finishers

The strike a hero ends a combat with. A player picks it in the collection, so two heroes of one game have different
ones. This page: how the number in a replay leads to an effect of the client, what the pack exports, what the player
plays. Client 37.2.2.260747.

## From the replay to the effect

`header.summary.finishers` of a `.hpr` is a list of `{turn, id}` (docs/hpr.md, `finishersOf`): the finisher of the hero
that struck in that turn's combat, ours or the opponent's. `id` is the value of the hero's tag
`BATTLEGROUNDS_FAVORITE_FINISHER` (2348), which is `m_ID` of a row of the client's `BATTLEGROUNDS_FINISHER` table. The
row's `m_gameplaySettings` names a `FinisherGameplaySettings` asset with a prefab for each size and side.

How the client picks the prefab (read from the client's own code and data):

1. Damage at least the target's health and armor: the first place's prefab when one player is left, else the lethal one.
2. Damage of 15 or more: `LargePrefab`; a finisher without one uses the small.
3. Else `SmallPrefab`.
4. The `...OpponentPrefab` of the same when the opponent strikes.
5. A hero without the tag, or with an unknown number: finisher 1, `BGFinisher_Default_Spell`, the lunge the player has
   always drawn.

The prefab is a spell at the striking hero. Its FSM starts a Unity Timeline (`PlayableDirector`): control tracks switch
groups of particle systems on, animation tracks fly them across the table. The damage shows after `SpellFinishAction`'s
`m_Delay`. The hero does not lunge, and the usual impact sparks play only with `ShowImpactEffects`.

## What is in the recordings

228 combats with a finisher in 21 of the 25 recordings of December 2026 (Battlegrounds and Duos, made by the app on real
games). Every one of them ends in a `CombatEnd` step with no `Attack` step of the hero before it. The golden files and
the other fixtures have no finisher fields.

| id | Finisher | Combats | Player |
|---|---|---|---|
| 100, 99 | Cataclysm, legendary and epic | 59, 3 | own effect |
| 106, 107 | Violet Hold, epic and legendary | 49, 26 | own effect |
| 35, 36 | Silvermoon (rising phoenix), rare and epic | 4, 1 | own effect |
| 98, 105 | Cataclysm and Violet Hold, rare | 0 | own effect (the prefabs of the others) |
| 1 | the default strike | 19 | the lunge |
| 39, 75, 58, 29 | Doom Symphony, Swashbuckler, Bloodrock Burn, Corrupted Arcana | 7, 7, 6, 5 | the lunge |
| 59, 80, 76, 68, 86, 60 | Bloodrock Burn, Cybernetic Slam, Swashbuckler, Tome of Tales, Night Fae, Festive Frontier | 3 each | the lunge |
| 27, 28, 30, 33, 34, 46, 48, 77 | Crystal Justice (27, 28), Corrupted Arcana, Rending Winter (33, 34), World Tour, Flame Vortex, Beach Blast | 2 each | the lunge |
| 37, 69, 70, 84, 85, 94, 95, 110 | Corgle Strike, Tome of Tales, Endless Fables, Night Fae (84, 85), Underpollen, Edge of Time, Y'Shaarj | 1 each | the lunge |

So 142 of the 228 (62 %) play their own effect, 161 (71 %) together with the default one are as in the game.
Before this the pack had no finisher at all, only the usual strike's `hero.impact*`, `end.round.hero` and `hero.death`.

## The export

`pipeline/scene.toml` `[finishers] ids` lists the numbers; `python -m hp_assets.scene.finishers --game <client> --out
<pack>` (from `pipeline/`) adds them to an existing pack through a staging copy, verify and swap. The full scene build
writes the same. In the pack:

- `scene/finishers/index.json`: `{version: 1, largeFrom: 15, finishers: {"<id>": {settings, impact, small,
  smallOpponent, large?, largeOpponent?, notExported}}, effects: {"<prefab>": {file, sha256, damageAt, length}}}`.
  `notExported` names the lethal and first place prefabs. The manifest names the index in `scene.finishers`.
- `scene/finishers/<prefab>.json`: one effect in the form of `particles.json` (docs/assets.md) with the meshes,
  materials, textures and clips it uses, and `cues`, the clips of tracks the player does not draw. 27-50 KB gzipped. A
  player downloads only the effects of its replay.
- `scene/finishers/scene/tex`, `scene/finishers/scene/mesh`: 6.2 MB for the twelve effects together.

A Timeline becomes ops (`director.py`): a control clip is `active` on, and off after it as its `postPlayback` says, plus
`play`; an animation clip is `anim` with its speed and start; a clip's `m_IsActive` curves are `active` too, so that a
system's start and end are known in the pack. A curve of a node the prefab no longer has carries `pathHash` in place of
`path` and moves nothing, as in the game.

Damage time and length, s: Cataclysm small 1.78 / 6.36, large 2.81 / 6.26 (the opponent's 1.78); Violet Hold small 1.98 /
6.28, large 2.81 / 5.53; Silvermoon small 1.19 / 3.84, large 1.19 / 4.14.

### The blow and the damage

The data have two moments, not one. At the blow the impact clip sounds, the explosion starts and the camera shakes; the
damage, its star and number and the hero's loss come when `SpellFinishAction`'s `m_Delay` ends the spell. s from the
finisher's start:

| Finisher | Impact sound | Camera's shake: from, for, amount | Damage |
|---|---|---|---|
| Cataclysm large | 1.260 | 1.260, 1.017, 0.04 | 2.81 (the opponent's 1.78) |
| Cataclysm small | 0.877 | none | 1.78 |
| Violet Hold large | 1.727 | 1.727, 0.083, 0.4; 1.843, 0.1, 0.4; 1.977, 1.567, 0.7 | 2.81 |
| Violet Hold small | 1.243 (the opponent's 1.293) | 1.227 (1.193), 0.85, 0.4 | 1.98 |
| Silvermoon large | 1.027 | 1.127, 1.0, 0.1 | 1.19 |
| Silvermoon small | 1.177 (the opponent's 1.193) | 1.193, 0.367, 0.1 | 1.19 |

So the second between Cataclysm's explosion and its number is the client's own, by these files. No recording of the game
with one of these finishers has been compared yet.

## The player

`packages/scene/src/fx/finishers.ts` reads the index and the effects of the replay and gives a `Strike` per `CombatEnd`
step. `choreoCombat` then leaves the hero in its place, starts the effect when the survivors' stars are done and shows
the damage `damageAt` later. The number, the lost armor and health, the knock-out and the pause after the damage are the
usual strike's; only the time before the damage differs.

- The effect stands at the striking hero, turned as the prefab's root is (180° for Cataclysm and Violet Hold).
- Emitters under a node a clip moves follow it: a path on a 1/60 s grid (`prepareFinisher`), a function of the time, so
  seeking and playing give one picture.
- Quads and meshes lie as their system's `align` says: Local along the emitter's node (rings and shock waves on the
  table, the lightning between the heroes), World along the world, Velocity along the flight. Their `pivot` moves them in
  their own size, a mesh by its bounds. The player's other effects keep the simpler rule they were fitted with.
  Assumed, not read from the client: a quad aligned to its velocity turns its face to the camera, and the sign of the
  pivot, with which the lightning ends at the target. The pivot of stretched particles is not applied.
- A mesh scaled by its own node (`scaling` Local) takes that scale along each axis of the node: its shape after it has
  turned, where it is born and how it flies (`Sys.stretch`). The magic wave of Violet Hold needs all three
  (`FX_Mesh_Radial_Magicwave`: mode 4, align Local, pivot 0, no rotation over lifetime). Its cone is turned 90° about X by
  the start rotation, so its axis lies along the node's Z, whose scale is 0.00046: a flat ring, 7.4° off the table by the
  node's own turn. Its start speed of 2 to 6 is along that same Z, so it stays 0.65 over the table. With the speed scaled
  by X alone it sank through the table, which cut it along a slanted line (the material's `zTest` is 4).
  Assumed: that Unity scales the speed by axis as it does the mesh (the system stands in its node's space).
- Meshes and systems of an effect draw by sorting layer, order, queue and fudge among each other (`drawOrder`).
- The hero's armor and health fall with the number (`hurtAt`, docs/scene.md): the file writes them after the combat's
  result, and until now they changed only as the table turned.
- The camera shakes by the effect's `cues` (`Strike.shakes`, `render/shake.ts`): a new offset each `m_interval`, across
  the table by `m_Amount`. Assumed: the amount is in world units, and it dies away evenly, for the pack leaves
  `m_IntensityCurve` out.
- The fire hides the numbers of the minions and heroes it burns over, as in the client (`LAYER.cover` of
  `packages/scene/src/render/order.ts`, the one list of what lies on what over the table); the damage on the hero, its
  star and number (`heroSplat`), stays over the fire, and so does the hand, raised while a finisher plays (`raiseHand`).
- `FX/CommonFX`, the shader of most of these materials, is `packages/scene/src/render/commonfx.ts`: two scrolling
  textures with flow noise, three-point colour gradient, dissolve and masks. It scrolls by `_Time.z`, twice the seconds.
  Written from the client's compiled shader; none of its code is in git.
- Effects still loading 600 ms after the particles are left out, and the scene starts with the usual strike.

The usual strike plays when the replay has no `finishers`, none for that turn, a number the pack does not have, the
pack has no `scene.finishers` or an effect fails to load; also with low quality, which has no particles.

## Not reproduced

- The lethal and first place prefabs: a knock-out plays the large or small effect by its damage, then the player's own
  `hero.death`.
- The curve the camera's shake dies away by; the full-screen overlay; the finishers' sounds.
- A turn or a growth of an emitter while it flies (its place is followed), and a clip's curves on the material of a
  particle system.
- `FX/CommonFX`: fresnel, glow and distance fade. No mesh of the twelve effects shows them.
- A finisher after a hero's own `Attack` step: no recording has one, it keeps the lunge.
- What is left of an effect when the table turns to the tavern goes with the combat's table.

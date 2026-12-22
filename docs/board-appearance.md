# Battlegrounds replay appearance

Use the settings (gear) button next to sound, its «Оформление стола» part, to change the board, bartender or
lighting. The options apply to the current replay, including a paused frame. They leave the recording and the source
asset pack unchanged. Escape closes the menu. Each Auto option restores the recording's choice. Constructed replays
have no Battlegrounds part in the menu.

## What is available

- Classic follows the tavern and combat phases. Tavern throughout and Combat throughout pin the play surface
  while leaving the cards, actions and timeline alone.
- Stormwind uses the local standard table's surface and scenery with the Battlegrounds frame and controls.
  Compact devices reuse the regular corners and load just the surface. The optional Stormwind surroundings
  preset keeps both original Battlegrounds surfaces and changes the scenery. Neither preset has a game id.
- Extra desktop skins in `manifest.scene.boardSkins` load on demand. A combat skin without a tavern uses the
  original tavern. A manual selection takes precedence over subsequent round changes.
- The viewer also offers Mariner's compass, Star atlas and Amber orchard. Each has a brighter tavern and a
  darker combat surface. These are original viewer designs with no game id. Automatic selection never substitutes
  them for a missing recording. The same geometry, corner animations and frame stay in use when a surface changes.
- Bartenders come from the local `cards.json` and art inventory. The portrait uses the existing bartender actor.
  This changes neither audio nor the bartender's rig. When a recorded id is missing the viewer keeps Bob.
- The player uses the hardware hints available in the browser. At most four logical cores, at most 4 GiB
  device memory or a maximum texture size of 4096 or less selects the economical lighting path in Auto.
  On this hardware the renderer keeps the screen pixel ratio up to 2.1 million pixels. A small phone still
  draws at 2× and a 1× laptop avoids supersampling. With low CPU or memory hints the WebGL context also
  skips multisampling. These settings apply to both game modes independently of the light selector.
  Low uses the board ambient and directional light. Full adds soft shadows for up to 32 actors in one instanced
  draw and a portrait spotlight during a lift, hit or flash. Off restores the original scene light.
  Shadows are an analytic approximation based on the board light and each actor's size, height and opacity.
  They need no shadow map. The projector textures and cosmetic board-specific particles are not replayed.

## HPR and API

All fields in the following `header.summary` example are optional. No format revision or new step is required.

```json
{
  "boardSkinId": 4,
  "boardSkins": [{"turn": 1, "id": 4}, {"turn": 2, "id": 46}],
  "bartenderDbfId": 131115,
  "bartenderCardId": "TB_BaconShopBob_SKIN_BZ"
}
```

A positive integer `boardSkinId` comes from `BACON_CHOSEN_BOARD_SKIN_ID`, using the
`BATTLEGROUNDS_BOARD_SKIN` table. Id 1 is Classic. An optional exact desktop prefab name `boardSkin`
has priority when the catalog contains it. `boardSkins` overrides this choice only in the combat of the matching
HPR turn. The last valid entry for that turn wins. Seeking uses the same lookup as playing. A missing turn uses
the overall choice. A valid but unavailable id selects Classic for that combat. The example uses recorded ids
and does not imply that these boards are in the base pack. The viewer never assigns numbers by prefab order.

For a bartender the known `bartenderCardId` wins, followed by the numeric `bartenderDbfId` from
`BACON_BARTENDER_CARD_ID`. In the local 37.2.2.260747 pack 131115 is Vanessa VanCleef.
The recording can only select catalog entries. Pack-relative paths come from the pack alone.

```ts
const look = scene.appearance;
if (look) {
  const board = look.boards.find(b => b.id === 'stormwind');
  if (board) await look.selectBoard(board.id);
  await look.selectBartender('auto');
  look.setLighting('low');
  await look.selectBoard('auto');
}
```

Read `boards` and `bartenders` for the available localized choices and `board`, `bartender`, `lighting`
for the selected modes. A failed or superseded selection resolves to false. The last working manual choice stays
visible until a successful change. Switching frees the previous model and its images. The loader allows three
concurrent requests per batch. A stale completion is discarded, including after scene disposal.

## Building the optional overlay

The local 37.2.2.260747 base pack has the default Battlegrounds tables, the standard table and 54 bartender
portraits. The prefab index alone cannot supply extra board meshes or verify their ids. No rebuild is needed
for the built-in choices. With a fresh destination outside the source pack, run in PowerShell from the checkout.

```powershell
Set-Location pipeline
uv sync --frozen --no-install-project
$pack = 'D:\Hearthpulse\hs-assets\37.2.2.260747'
$out = 'D:\Hearthpulse\reports\beta-20261221\skins-preview\local-overlay'
.\.venv\Scripts\python.exe -m hp_assets.scene.skins --pack $pack --out $out --scenery --table-styles
```

For extra native skins, supply a local client source of the same build explicitly via `--game`. Close the game and
launcher first. The command reads the desktop prefab names and ids together from the DBF, then uses the existing
scene exporter with a single indexing job. Repeat `--skin` to limit the export to specific confirmed rows, or leave
it out to export every extra desktop board. The command rejects an unknown id or mismatched build. It may also
include `--scenery`, `--table-styles` or both. Use a new destination for every run. Its sibling ending in `-work`
is the exporter's cache.

`--table-styles` generates six 1024 × 512 WebP textures from geometry and colour functions on the build machine.
It reads only the source manifest and scene description. A viewer surface uses `surfaceOnly: true` in the board
document. On selection the player requests the document and its two textures. The variant includes descriptions
of both full boards for older players that load it as an ordinary version 1 document. The scene must supply
the same named surface parts in both cases. If a part is missing the current board stays on screen.

```powershell
.\.venv\Scripts\python.exe -m hp_assets.scene.skins --pack $pack --out "$out-native" --game $localSource --skin 4 --skin 46 --scenery
```

For a local preview resolve requests *within the build directory* from the overlay first, then the original pack
at the same relative path. The overlay supplies `manifest.json`, `scene/skins/<key>/board.json` and any new
mesh or texture files. The scene, cards, sounds and shared resources still come from the source pack.
It is a partial overlay for the viewer. It does not update `current.json`, the source pack's `files.json` or
any release. Do not commit the generated files or point the viewer at the overlay as a standalone pack.

A pack for the site is the source pack with the overlay copied over it, in a folder `<build>-<first 8 characters of
the sha256 of its manifest.json>`, which `current.json` beside it names. `python -m hp_assets.verify` takes such a
folder: it checks those 8 characters, every `board.json` of `scene.boardSkins` by its sha256, and the meshes and
textures the documents name; any other file under `scene/skins/` is an unlisted one. Run `python -m hp_assets.files`
on the folder last.

The optional catalog entries contain a unique `prefab`, a relative `file`, localized `name`, and, for native
boards, a verified `dbfId` and optional `tavern`. Viewer presets set `viewer: true`. Each version 1 document
contains `boards.combat`, optional `boards.tavern` and the usual `meshes`, `materials`, `textures` pools.
Their file paths are relative to the build root. When available, `scene.lighting` copies the layout light.

## Focused checks

Run the Python tests from `pipeline` and Vitest from `packages/scene` with the project dependencies installed.

```powershell
.\.venv\Scripts\python.exe -m pytest -q tests/scene/test_skins.py
Set-Location ..\packages\scene
node ..\..\node_modules\vitest\vitest.mjs run test/appearance.test.ts test/board-skins.test.ts test/nodes.test.ts test/actions.test.ts test/screens.test.ts --maxWorkers=1
```

For a rendering check open a local Battlegrounds recording, pick a different board on a paused shop step,
switch to combat, seek back and restore Auto. Test an unknown board id, a missing optional resource and a
bartender change. Check that the manifest is fetched once, that the original board still works on a failed
manual selection and that the option panel fits the narrow player.

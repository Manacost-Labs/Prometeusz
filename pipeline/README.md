# Asset pipeline (`hp_assets`)

Builds the replay player's asset pack from the Hearthstone client installed on the owner's PC: client meshes as glTF
with their Unity materials and textures, flat images for the 2D layers, card portraits from the client, card data, the
stat digits atlas. The pack goes to `HP_ASSETS_DIR` (default `D:\HeartLens-main\hs-assets`), outside every
repository; nothing it reads or writes goes into git. Contract and rebuild steps: [`docs/assets.md`](../docs/assets.md).

```
uv run --project pipeline python -m hp_assets.build --game D:\Hearthstone --out D:\HeartLens-main\hs-assets ^
    --wiki-dir D:\HeartLens-main\HeartLens-main\src\Hearthpulse.App\Assets\BgKeywords
uv run --project pipeline python -m hp_assets.verify D:\HeartLens-main\hs-assets\<build>
uv run --project pipeline python -m hp_assets.renders.build --out D:\HeartLens-main\hs-assets
uv run --project pipeline python -m hp_assets.census --out <folder> --report <folder>.md
python -I pipeline/check_no_assets.py
```

- The game and Battle.net must be closed: otherwise `build` and `census` exit with code 2 and touch nothing; they check
  again after the mutex wait and while they read the client.
- `build` writes `<out>/.<build>.staging`, verifies it, swaps it in and only then updates `current.json`.
- `--wiki-dir` (or `HP_WIKI_DIR`) points at Hearthpulse's `Assets/BgKeywords` for the two wiki fallbacks; `keys.toml`
  pins their sha256.
- `build`, `census` and the `*.build` steps (`text`, `renders`, `scene`) take the `Hearthpulse.LocalCheck` mutex
  themselves (the one Hearthpulse's `tools/dev/check.ps1` uses), so they wait for another heavy job on the same PC.
  **Run them without a wrapper:** from a script that holds the mutex (`run-locked.ps1`, a wrapper of your own) the
  step would wait for itself. A step whose parent process holds the mutex stops at once with exit code 3 and says
  so; a wait names the holder (process id and name) and is told again every 5 minutes; `--lock-timeout <minutes>`
  gives up after that long (exit code 3). `pytest` takes no mutex.
- Client files are opened read-only, and only in the families the pipeline names.
- `keys.toml` maps each pack key to client objects: `[keys.*]` flat images, `[models.*]` prefab nodes. `census` lists
  candidates with contact sheets and writes the object index that resolves references between bundles.

| Module | What |
|---|---|
| `client` | game folder, build and Unity version, process guard, the shared mutex, bundle access |
| `census` | object index (textures, meshes, materials, shaders, prefab roots), candidates, contact sheets, report |
| `model` | glTF from Unity meshes, material properties, prefab node tree with transforms, model export |
| `extract` | `keys.toml` specs, object search in a bundle family, atlas crop |
| `mesh`, `mask` | orthographic mesh render for flat fallbacks; portrait mask from a frame's opening |
| `art`, `cards` | portraits through CardDef (HearthstoneJSON fallback); Battlegrounds card data |
| `renders` | whole-card renders from HearthstoneJSON per language; `renders.build` adds them to a built pack |
| `fonts` | the digits BMFont atlas, rendered from the client font in memory |
| `manifest`, `build`, `verify` | the contract, the build, the check of a built pack |

Tests run on synthetic images, meshes and JSON made inside the tests:

```
uv run --project pipeline pytest
uv run --project pipeline ruff check
```

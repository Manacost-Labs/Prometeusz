# Third-party notices: asset pipeline

The pipeline runs on the owner's PC and is not shipped. Its Python dependencies, as locked in `uv.lock`:

| Package | Version | Licence | Used for |
|---|---|---|---|
| UnityPy | 1.25.4 | MIT, (c) 2019-2026 K0lb3 | reading the client's Unity bundles, textures, meshes, fonts |
| texture2ddecoder, etcpak, astc-encoder-py, tpk_ar | via UnityPy | MIT, (c) K0lb3 / Rudolf K | texture decoding inside UnityPy |
| fmod_toolkit, pyfmodex | via UnityPy | MIT for the Python code; `fmod_toolkit` also installs the native FMOD Engine library (`libfmod/.../fmod.dll`, Firelight Technologies, proprietary licence) | audio decoding inside UnityPy. The pipeline reads no audio, never loads `fmod.dll` and ships nothing of it; sound (wave 3) needs a legal look first |
| lz4, brotli, attrs, fsspec, archspec, packaging | via UnityPy | BSD / MIT / Apache-2.0 | bundle decompression and helpers |
| TypeTreeGeneratorAPI | 0.0.10 | MIT, (c) 2025 K0lb3; native libraries inside, see below | MonoBehaviour typetrees from the client's managed assemblies (scene export) |
| lz4 | 4.4.5 (also via UnityPy) | BSD-3-Clause | the block directory of UnityFS headers (`hp_assets/scene/unity.py`) |
| three, playwright-core (smoke render only, from a local `node_modules`, not installed by the pipeline) | 0.171.0, 1.52.0 | MIT; Apache-2.0 | `tests/scene/smoke/` |
| Pillow | 13.0.0 | MIT-CMU | image crop, mask, WebP/PNG encoding, glyph rasterising |
| numpy | 2.5.5 | BSD-3-Clause (and bundled MIT/Zlib/0BSD/CC0 parts) | mesh projection, glTF buffers |
| pytest, ruff (development) | locked | MIT | tests and lint |

### Inside TypeTreeGeneratorAPI 0.0.10

The wheel ships two native libraries: `capstone.dll` (Capstone, BSD-3-Clause) and `TypeTreeGeneratorAPI.dll`, a
NativeAOT build that contains these .NET libraries (names read from the DLL's strings, 2026-12-06):

| Library | Licence |
|---|---|
| AssetsTools.NET | MIT (nesrak1/AssetsTools.NET) |
| Cpp2IL / LibCpp2IL | MIT (SamboyCoding/Cpp2IL) |
| AssetRipper.Primitives, AssetRipper.CIL | MIT (AssetRipper/AssetRipper.Primitives, AssetRipper/AssetRipper.CIL) |
| AssetRipper.SerializationLogic | **not confirmed.** The AssetRipper application itself is GPL-3.0; if this part comes from it, the DLL carries GPL-3.0 code: to be checked by legal |
| Mono.Cecil, AsmResolver, Iced, Gee.External.Capstone (Capstone.NET) | MIT, from the projects' repositories (not re-checked for this build) |
| Disarm, WasmDisassembler, StableNameDotNet (SamboyCoding) | not confirmed |

The pipeline runs locally and is not distributed; the wheel is not in git. Before anything of it is shipped, legal
reviews the unconfirmed rows.

## Code adapted from the owner's repositories

- `Manacost-Labs/extract-hs` (`hsextract.py`): the game folder from the registry and the Unity version from
  `globalgamemanagers` (`hp_assets/client.py`).
- `Zulut30/buildbgframe`: the object search through a bundle family (`scripts/assets.py`, in `hp_assets/extract.py`),
  the portrait mask from the frame's aperture (`scripts/compose.mjs` `frameAperture` and `scripts/compose.py`
  `portrait_mask`, in `hp_assets/mask.py`) and the mesh rasteriser (`scripts/compose.py`, in `hp_assets/mesh.py`).
  The Joust sprites listed in its `sources.json` are not used.

- The R3D research scripts of the task (`research-3d/scripts/scene_export.py`, `fsm_dump.py`, `anim_info.py`,
  `cab_index.py`, `render/view.js`; Hearthpulse's own work): the scene export in `hp_assets/scene/` and the smoke
  viewer `tests/scene/smoke/view.js` (three.js, MIT, loaded from a local `node_modules`). The CAB-to-bundle resolver idea
  comes from `Manacost-Labs/extract-hs` (`hsserver.py`).

No code of Coliseum, Joust, Firestone or Hearthstone Deck Tracker was read.

## What the pack holds

- Images, meshes, materials, textures, portraits and the digits atlas come from the installed Hearthstone client
  (Hearthstone (c) Blizzard Entertainment, Inc.). The client font is rasterised in memory and never written to disk.
- Card data from HearthstoneJSON; card art from HearthstoneJSON only for the cards the client has no portrait for.
- Card renders (`renders/`): whole cards from HearthstoneJSON (`art.hearthstonejson.com`, `bgs` and `render`, 512x),
  Hearthstone (c) Blizzard Entertainment, Inc. Of the site's CDN only the thumbnails of cards without a render are
  read, to list those it does not draw as a card; none of them goes into the pack.
- Two fallback images, `minion.attack` and `minion.health` (`wiki:attack.png`, `wiki:health.png`): Hearthstone wiki
  images kept in Hearthpulse's `Assets/BgKeywords`, used under the owner's accepted risk of 2026-12-03; the pack
  records their sha256 (`sourceSha256`) and the build refuses any other version.

None of it is committed; the pack lives in `HP_ASSETS_DIR`.

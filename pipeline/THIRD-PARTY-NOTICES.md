# Third-party notices: asset pipeline

The pipeline runs on the owner's PC and is not shipped. Its Python dependencies, as locked in `uv.lock`:

| Package | Version | Licence | Used for |
|---|---|---|---|
| UnityPy | 1.25.4 | MIT, (c) 2019-2026 K0lb3 | reading the client's Unity bundles, textures, meshes, fonts |
| texture2ddecoder, etcpak, astc-encoder-py, tpk_ar | via UnityPy | MIT, (c) K0lb3 / Rudolf K | texture decoding inside UnityPy |
| fmod_toolkit, pyfmodex | via UnityPy | MIT for the Python code; `fmod_toolkit` also installs the native FMOD Engine library (`libfmod/.../fmod.dll`, Firelight Technologies, proprietary licence) | audio decoding inside UnityPy. The pipeline reads no audio, never loads `fmod.dll` and ships nothing of it; sound (wave 3) needs a legal look first |
| lz4, brotli, attrs, fsspec, archspec, packaging | via UnityPy | BSD / MIT / Apache-2.0 | bundle decompression and helpers |
| TypeTreeGeneratorAPI | 0.0.10 | MIT, (c) 2025 K0lb3 (bundles capstone, BSD-3-Clause) | MonoBehaviour typetrees from the client's managed assemblies (scene export) |
| Pillow | 13.0.0 | MIT-CMU | image crop, mask, WebP/PNG encoding, glyph rasterising |
| numpy | 2.5.5 | BSD-3-Clause (and bundled MIT/Zlib/0BSD/CC0 parts) | mesh projection, glTF buffers |
| pytest, ruff (development) | locked | MIT | tests and lint |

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
- Two fallback images, `minion.attack` and `minion.health` (`wiki:attack.png`, `wiki:health.png`): Hearthstone wiki
  images kept in Hearthpulse's `Assets/BgKeywords`, used under the owner's accepted risk of 2026-12-03; the pack
  records their sha256 (`sourceSha256`) and the build refuses any other version.

None of it is committed; the pack lives in `HP_ASSETS_DIR`.

# Third-party notices: asset pipeline

The pipeline runs on the owner's PC and is not shipped. Its Python dependencies, as locked in `uv.lock`:

| Package | Version | Licence | Used for |
|---|---|---|---|
| UnityPy | 1.25.4 | MIT, (c) 2019-2026 K0lb3 | reading the client's Unity bundles, textures, meshes, fonts |
| texture2ddecoder, etcpak, astc-encoder-py, tpk_ar | via UnityPy | MIT, (c) K0lb3 / Rudolf K | texture decoding inside UnityPy |
| fmod_toolkit, pyfmodex | via UnityPy | MIT | audio decoding inside UnityPy; the pipeline reads no audio |
| lz4, brotli, attrs, fsspec, archspec, packaging | via UnityPy | BSD / MIT / Apache-2.0 | bundle decompression and helpers |
| Pillow | 13.0.0 | MIT-CMU | image crop, mask, WebP/PNG encoding, glyph rasterising |
| numpy | 2.5.5 | BSD-3-Clause (and bundled MIT/Zlib/0BSD/CC0 parts) | mesh projection |
| pytest, ruff (development) | locked | MIT | tests and lint |

## Code adapted from the owner's repositories

- `Manacost-Labs/extract-hs` (`hsextract.py`): the game folder from the registry and the Unity version from
  `globalgamemanagers` (`hp_assets/client.py`).
- `Zulut30/buildbgframe`: the object search through a bundle family (`scripts/assets.py`, in `hp_assets/extract.py`),
  the portrait mask from the frame's aperture (`scripts/compose.mjs`, in `hp_assets/mask.py`) and the mesh rasteriser
  (`scripts/compose.py`, in `hp_assets/mesh.py`). The Joust sprites listed in its `sources.json` are not used.

No code of Coliseum, Joust, Firestone or Hearthstone Deck Tracker was read.

## Game data

Images, meshes and the font come from the installed Hearthstone client (Hearthstone (c) Blizzard Entertainment, Inc.);
card data and card art from HearthstoneJSON. None of them is committed; the pack lives in `HP_ASSETS_DIR`. The client
font is rasterised in memory into a digits atlas and is never written to disk.

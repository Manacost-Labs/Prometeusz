"""The tiles of the column of played cards (`scene/history.json`): each card's crop from the materials its CardDef
names, on a synthetic client. No client is read."""

import json
from types import SimpleNamespace

from scene_fakes import FakeUnity
from test_scene_portraits import carddef_bundle, tile_material

from hp_assets.census import ObjectIndex
from hp_assets.scene.build import SceneBuilder, document
from hp_assets.scene.history import history_json
from hp_assets.scene.verify import check_history
from hp_assets.verify import Check

DEFAULT = {"history": {"default": {"full": "Full", "half": "Half"}}}


def built(tmp_path):
    """A card with its own tiles, one framed by the shader's floats without a texture, one cut for another card's
    picture, one for a picture the pack lacks, one without materials, one with a signature portrait."""
    unity, rows = FakeUnity(), []
    guids = {}
    for name, guid in (("own", "a"), ("second", "b"), ("gone", "z"), ("own_S", "s")):
        guids[name] = unity.texture(name)
        unity.guids[guids[name]] = guid
    for name, texture, st, floats in (
            ("Full", None, (1.0, 1.0, 0.0, 0.0), ()), ("Half", None, (2.0, 2.0, 0.0, 0.25), ()),
            ("own_f", "own", (1.5, 1.5, -0.1, 0.2), ()), ("own_h", "own", (1.25, 1.25, 0.0, 0.0), ()),
            ("free_f", None, (2.0, 1.0, 0.5, 0.0), (("_Scale", 1.5), ("_OffsetX", -0.1), ("_OffsetY", 0.2))),
            ("gone_f", "gone", (3.0, 3.0, 0.0, 0.0), ()), ("sig_f", "own_S", (1.1, 1.1, 0.0, 0.0), ())):
        tile_material(unity, rows, name, guids.get(texture), st=st, floats=floats)
    materials = {row.name: row.path_id for row in rows if row.type == "Material"}
    full, half = "m_HistoryTileFullPortraitPath", "m_HistoryTileHalfPortraitPath"
    defs = {
        "A": {"m_PortraitTexturePath": "own.tif:a", full: "own_f.mat:1", half: "own_h.mat:2",
              "m_SignaturePortraitTexturePath": "own_S.tif:s",
              "m_HistoryTileFullSignaturePortraitPath": "sig_f.mat:3"},
        "B": {"m_PortraitTexturePath": "second.tif:b", full: "free_f.mat:4"},
        "C": {"m_PortraitTexturePath": "second.tif:b", full: "own_f.mat:1", half: "own_h.mat:2"},
        "D": {"m_PortraitTexturePath": "second.tif:b", full: "gone_f.mat:5"},
        "E": {"m_PortraitTexturePath": "second.tif:b"},
    }
    root = tmp_path / "pack"
    (root / "standard").mkdir(parents=True)
    (root / "art").mkdir()
    for card in ("A", "B"):
        (root / "art" / f"{card}.webp").write_bytes(b"")
    (root / "standard" / "cards.json").write_text(json.dumps(
        {card: {"art": "A" if card == "A" else "B"} for card in "ABCDEF"}), encoding="utf-8")
    (root / "art-sources.json").write_text(json.dumps({"A": "x.unity3d:own", "B": "x.unity3d:second"}),
                                           encoding="utf-8")
    client = SimpleNamespace(bundles=lambda pattern: ["carddef_fake.unity3d"],
                             load=lambda bundle: SimpleNamespace(objects=carddef_bundle(defs)))
    builder = SceneBuilder(unity, ObjectIndex(rows), root, DEFAULT, log=lambda line: None)

    def asset(reference: str):
        path_id = materials.get(reference.split(".", 1)[0])
        return unity.get("fake_bundle.unity3d", path_id) if path_id else None

    return root, history_json(builder, client, root, asset)


def test_each_card_has_the_crop_of_its_two_tiles(tmp_path):
    root, history = built(tmp_path)
    assert history["default"] == [1.0, 1.0, 0.0, 0.0, 2.0, 2.0, 0.0, 0.25]
    assert history["cards"]["A"] == [1.5, 1.5, -0.1, 0.2, 1.25, 1.25, 0.0, 0.0]
    # ((uv + shift) * scale) * st.xy + st.zw, multiplied out; its missing half tile is the prefab's
    assert history["cards"]["B"] == [3.0, 1.5, 0.2, 0.3, 2.0, 2.0, 0.0, 0.25]
    assert history["cards"]["C"] == history["cards"]["A"] and history["art"] == {"C": "A"}
    assert set(history["cards"]) == {"A", "B", "C"}  # D is cut for a picture the pack lacks, E names no material
    assert history["signature"] == {"A": [1.1, 1.1, 0.0, 0.0, 2.0, 2.0, 0.0, 0.25]}
    check = Check(root)
    assert check_history(check, document(root, "history", history, indent=None)) == 3
    assert check.problems == [] and check.listed == {"scene/history.json"}


def test_verify_names_a_broken_crop_an_unknown_card_and_a_missing_picture(tmp_path):
    root, history = built(tmp_path)
    history["cards"]["B"] = [1.0]
    history["cards"]["Z"] = history["default"]
    history["art"]["A"] = "gone"
    check = Check(root)
    check_history(check, document(root, "history", history))
    assert [p.split(": ", 1)[1] for p in check.problems] == [
        "1 crops are not eight finite numbers: [('cards', 'B')]",
        "1 cards are not in standard/cards.json: ['Z']",
        "1 cards without a crop or their picture: ['A']"]

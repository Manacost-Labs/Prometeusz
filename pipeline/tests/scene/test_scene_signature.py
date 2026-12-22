"""The signature cards (`scene/signature.json`, `signature/`): frame, picture and shadow of each card from its CardDef
and the client's card database, on a synthetic client. No client is read."""

import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from scene_fakes import FakeUnity, vec
from test_scene_portraits import BUNDLE, carddef_bundle

from hp_assets.census import ObjectIndex, Row
from hp_assets.scene.build import SceneBuilder, document
from hp_assets.scene.export import MissingObject
from hp_assets.scene.signature import signature_json
from hp_assets.scene.verify import check_signature
from hp_assets.verify import Check

SPEC = {"signature": {"why": "test"}, "actors": {
    "hand": {"prefab": "Hand_9"}, "play": {"prefab": "Play_9"}, "spell": {"prefab": "Hand_10"},
    "hand.old": {"prefab": "Hand_1"}, "play.old": {"prefab": "Play_1"}}}
FRAMES = [{"m_ID": 1, "m_handActorPrefab": "Hand_1.prefab:1", "m_playActorPrefab": "Play_1.prefab:2"},
          {"m_ID": 9, "m_handActorPrefab": "Hand_9.prefab:3", "m_playActorPrefab": "Play_9.prefab:4"},
          {"m_ID": 10, "m_handActorPrefab": "Hand_10.prefab:5", "m_playActorPrefab": ""},
          {"m_ID": 77, "m_handActorPrefab": "Hand_77.prefab:6", "m_playActorPrefab": ""}]
IDS = {"actor": set(SPEC["actors"])}


def client_of(tmp_path, frames: dict[str, int]):
    """Two minions of one picture, one framed and without a shadow, a spell, one of the oldest look, one without a
    frame (it is shown golden) and a card with no signature."""
    unity, rows = FakeUnity(), []
    golden = unity.add("Shader", {}, "Uber/UberGoldenCard")
    unlit = unity.add("Shader", {}, "Custom/Card/Unlit_Portrait")
    rows += [Row(BUNDLE, "Shader", unity.names[s], s, 0, 0, "") for s in (golden, unlit)]
    objects = {"atlas": unity.texture("atlas"), "atlas_old": unity.texture("atlas_old")}
    for number, name in enumerate(("one", "two", "three", "four")):
        objects[name] = unity.texture(name, size=(512, 512) if name != "three" else (256, 128),
                                      color=(40 * number, 9, 9, 255))
        unity.guids[objects[name]] = name
    for name, texture, shadow in (("one", "one", "atlas"), ("two", "two", None), ("three", None, "atlas")):
        objects["M_" + name] = unity.material("M_" + name, golden, {
            "_MainTex": objects.get(texture), "_ShadowTex": objects.get(shadow)})
    old = objects["M_four"] = unity.material("M_four", unlit, {
        "_MainTex": objects["four"], "_SecondTex": objects["atlas_old"]})
    saved = unity.trees[old]["m_SavedProperties"]
    saved["m_Colors"].append(["_SecondTint", {"r": 0.5, "g": 0.5, "b": 0.5, "a": 0.25}])
    saved["m_Floats"].append(["_BlendIntensity", 2.0])
    env = unity.trees[objects["M_two"]]["m_SavedProperties"]["m_TexEnvs"][0][1]
    env.update(m_Scale=vec(1.1, 1.1), m_Offset=vec(-0.05, 0.0))

    def carddef(name: str) -> dict:
        return {"m_SignaturePortraitTexturePath": f"{name}.tif:{name}",
                "m_SignaturePortraitMaterialPath": f"M_{name}.mat:x"}

    defs = {"A": carddef("one"), "B": carddef("one"), "C": carddef("two"), "D": carddef("three"), "E": carddef("four"),
            "F": carddef("four"), "G": {"m_PortraitTexturePath": "g.tif:g"}, "Z": carddef("one")}
    tables = {"SIGNATURE_FRAME": FRAMES,
              "CARD": [{"m_noteMiniGuid": card, "m_signatureFrameId": frame} for card, frame in frames.items()]}
    dbf = []
    for name, records in tables.items():
        path_id = unity.add("MonoBehaviour", {"Records": records}, name)
        dbf.append(unity.file.objects[path_id])
        dbf[-1].peek_name = lambda name=name: name

    def load(bundle):
        return SimpleNamespace(objects=dbf if Path(bundle).name == "dbf.unity3d" else carddef_bundle(defs))

    client = SimpleNamespace(bundles_dir=Path("bundles"), bundles=lambda pattern: ["carddef_fake.unity3d"], load=load)
    root = tmp_path / "pack"
    (root / "standard").mkdir(parents=True)
    (root / "standard" / "cards.json").write_text(json.dumps({card: {} for card in "ABCDEFG"}), encoding="utf-8")
    builder = SceneBuilder(unity, ObjectIndex(rows), root, SPEC, log=lambda line: None)

    def asset(reference: str):
        path_id = objects.get(reference.split(".", 1)[0])
        return unity.get(BUNDLE, path_id) if path_id else None

    return root, builder, client, asset


def built(tmp_path):
    root, builder, client, asset = client_of(tmp_path, {"A": 9, "B": 9, "C": 9, "D": 10, "E": 1, "F": 0})
    (root / "signature").mkdir()
    (root / "signature" / "GONE.webp").write_bytes(b"")
    data = signature_json(builder, client, root, asset)
    return root, data, {**IDS, "texture": {t["id"] for t in builder.pool.section()["textures"]}}


def test_each_card_has_its_frame_picture_and_shadow(tmp_path):
    root, data, ids = built(tmp_path)
    atlas, old = (next(t for t in ids["texture"] if t.rsplit(".", 1)[0] == name) for name in ("atlas", "atlas_old"))
    assert data["frames"] == {
        "1": {"hand": "hand.old", "play": "play.old", "shader": "Custom/Card/Unlit_Portrait", "shadow": old,
              "tint": [0.5, 0.5, 0.5, 0.25], "blend": 2.0},
        "9": {"hand": "hand", "play": "play", "shader": "Uber/UberGoldenCard", "shadow": atlas},
        "10": {"hand": "spell", "shader": "Uber/UberGoldenCard", "shadow": atlas}}
    # Z is not a standard card, F has no frame, G no signature; B draws A's picture
    assert data["cards"] == {
        "A": {"frame": 9}, "B": {"frame": 9, "art": "A"},
        "C": {"frame": 9, "st": [1.1, 1.1, -0.05, 0.0], "shadow": None}, "D": {"frame": 10}, "E": {"frame": 1}}
    assert data["count"] == 4 and data["sizes"] == {"D": [256, 128]}
    assert {f.name for f in (root / "signature").iterdir()} == {"A.webp", "C.webp", "D.webp", "E.webp"}
    check = Check(root)
    assert check_signature(check, document(root, "signature", data, indent=None), ids) == 5
    assert check.problems == []
    assert check.listed == {"scene/signature.json", *(f"signature/{c}.webp" for c in "ACDE")}


def test_a_frame_the_spec_does_not_have_stops_the_build(tmp_path):
    root, builder, client, asset = client_of(tmp_path, {"A": 77})
    with pytest.raises(MissingObject, match="A wears frame 77"):
        signature_json(builder, client, root, asset)


def test_verify_names_what_does_not_fit(tmp_path):
    root, data, ids = built(tmp_path)
    data["cards"]["A"]["frame"] = 5
    data["cards"]["Y"] = {"frame": 9, "art": "A"}
    data["frames"]["10"]["hand"] = "nobody"
    data["sizes"] = {}
    (root / "signature" / "C.webp").rename(root / "signature" / "X.webp")
    check = Check(root)
    check_signature(check, document(root, "signature", data), {**ids, "texture": set()})
    text = "\n".join(check.problems)
    for part in ("1 cards are not in standard/cards.json: ['Y']",
                 "1 cards of an unknown frame or with a wrong st: ['A']",
                 "frames.10: its actors are not in the scene", "shadow textures without a file",
                 "1 pictures are missing and 1 unlisted", "signature/D.webp is 256x128, expected [512, 512]"):
        assert part in text
    assert len(check.problems) == 6

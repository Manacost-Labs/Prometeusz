"""Leaderboard tile portraits (`scene/portraits.json`, P2g): the material a hero's CardDef names for its tile, on a
synthetic client: CardDefs in a fake carddef bundle, materials and textures in the fake Unity. No client is read."""

import json
from types import SimpleNamespace

from scene_fakes import FakeUnity

from hp_assets.census import ObjectIndex, Row
from hp_assets.scene.build import SceneBuilder, document
from hp_assets.scene.portraits import portraits_json
from hp_assets.scene.verify import check_portraits
from hp_assets.verify import Check

BUNDLE = "fake_bundle.unity3d"


def carddef_bundle(defs: dict[str, dict]) -> list:
    """Objects of one carddef bundle: a GameObject named by card id and its CardDef MonoBehaviour per card."""
    objects = []
    for number, (card, fields) in enumerate(defs.items()):
        game_object = 10 * number + 1
        objects.append(SimpleNamespace(type=SimpleNamespace(name="GameObject"), path_id=game_object,
                                       peek_name=lambda card=card: card))
        tree = {"m_GameObject": {"m_FileID": 0, "m_PathID": game_object}, **fields}
        objects.append(SimpleNamespace(type=SimpleNamespace(name="MonoBehaviour"), path_id=game_object + 1,
                                       read_typetree=lambda tree=tree: tree))
    return objects


def tile_material(unity: FakeUnity, rows: list, name: str, texture: int | None, st=(1.0, 1.0, 0.0, 0.0),
                  floats=()) -> None:
    shader = unity.add("Shader", {}, "Custom/HistoryTilePortrait")
    rows.append(Row(BUNDLE, "Shader", "Custom/HistoryTilePortrait", shader, 0, 0, ""))
    material = unity.material(name, shader, {"_MainTex": texture})
    saved = unity.trees[material]["m_SavedProperties"]
    saved["m_TexEnvs"][0][1].update(m_Scale={"x": st[0], "y": st[1]}, m_Offset={"x": st[2], "y": st[3]})
    saved["m_Floats"] = [list(f) for f in floats]
    rows.append(Row(BUNDLE, "Material", name, material, 0, 0, ""))


def built(tmp_path):
    """N'Zoth's tile material frames its own portrait by the texture's scale/offset; George's by the shader's floats
    too; a skin's material shows another texture than its portrait (into the pool); Bob has only a history tile;
    a hero without a CardDef and a minion are left out."""
    unity, rows = FakeUnity(), []
    nzoth, george, other = unity.texture("HS21-104A"), unity.texture("HS16-353"), unity.texture("HS7-053_D")
    tile_material(unity, rows, "HS21-104A_Leaderboard_Portrait", nzoth, st=(1.648, 1.648, -0.26, -0.376))
    tile_material(unity, rows, "HS16-353_LeaderboardTileFull_Portrait", george, st=(1.0, 1.0, 0.1, 0.12),
                  floats=[("_Scale", 1.48), ("_OffsetX", -0.23), ("_OffsetY", -0.1)])
    tile_material(unity, rows, "HS7-053_D_Leaderboard_Portrait", other)
    tile_material(unity, rows, "Bob_HistoryTileFull_Portrait", unity.texture("HS16-349"))
    tile_material(unity, rows, "HRO-294_H_Leaderboard_Portrait", None)
    defs = {
        "TB_BaconShop_HERO_93": {"m_PortraitTexturePath": "HS21-104A.tif:1",
                                 "m_LeaderboardTileFullPortraitPath": "HS21-104A_Leaderboard_Portrait.mat:2"},
        "TB_BaconShop_HERO_15": {"m_PortraitTexturePath": "HS16-353.psd:3",
                                 "m_LeaderboardTileFullPortraitPath": "HS16-353_LeaderboardTileFull_Portrait.mat:4",
                                 "m_HistoryTileFullPortraitPath": "Bob_HistoryTileFull_Portrait.mat:5"},
        "TB_BaconShop_HERO_35": {"m_PortraitTexturePath": "HS7-053_H.tif:6",
                                 "m_LeaderboardTileFullPortraitPath": "HS7-053_D_Leaderboard_Portrait.mat:7"},
        "TB_BaconShopBob": {"m_PortraitTexturePath": "HS16-349.tif:8",
                            "m_HistoryTileFullPortraitPath": "Bob_HistoryTileFull_Portrait.mat:5"},
        "TB_BaconShop_HERO_17_SKIN_B": {"m_PortraitTexturePath": "HRO-294_H.tif:11",
                                        "m_LeaderboardTileFullPortraitPath": "HRO-294_H_Leaderboard_Portrait.mat:12"},
        "BG20_201": {"m_PortraitTexturePath": "x.tif:9", "m_HistoryTileFullPortraitPath": "x.mat:10"},
    }
    cards = {card: {"type": "HERO"} for card in ("TB_BaconShop_HERO_93", "TB_BaconShop_HERO_15", "TB_BaconShop_HERO_35",
                                                 "TB_BaconShopBob", "BG30_HERO_999", "TB_BaconShop_HERO_17_SKIN_B")}
    cards["BG20_201"] = {"type": "MINION"}
    root = tmp_path / "pack"
    root.mkdir()
    (root / "cards.json").write_text(json.dumps(cards), encoding="utf-8")
    client = SimpleNamespace(bundles=lambda pattern: [SimpleNamespace(name="carddef_fake.unity3d")],
                             load=lambda bundle: SimpleNamespace(objects=carddef_bundle(defs)))
    builder = SceneBuilder(unity, ObjectIndex(rows), root, {}, log=lambda line: None)
    return root, builder, portraits_json(builder, client, root)


def test_each_hero_gets_its_tile_material_framing(tmp_path):
    _, builder, document_ = built(tmp_path)
    cards = document_["cards"]
    assert sorted(cards) == ["TB_BaconShopBob", "TB_BaconShop_HERO_15", "TB_BaconShop_HERO_17_SKIN_B",
                             "TB_BaconShop_HERO_35", "TB_BaconShop_HERO_93"]
    blank = cards["TB_BaconShop_HERO_17_SKIN_B"]  # its material names no texture (37.2): the card's own art
    assert (blank["texture"], blank["art"]) == (None, "TB_BaconShop_HERO_17_SKIN_B")
    nzoth = cards["TB_BaconShop_HERO_93"]
    assert (nzoth["from"], nzoth["material"], nzoth["art"], nzoth["texture"]) == (
        "leaderboard", "HS21-104A_Leaderboard_Portrait", "TB_BaconShop_HERO_93", "HS21-104A")
    assert nzoth["st"] == [1.648, 1.648, -0.26, -0.376] and (nzoth["scale"], nzoth["offset"]) == (1.0, [0.0, 0.0])
    assert nzoth["shader"] == "Custom/HistoryTilePortrait" and nzoth["color"] == [1.0, 1.0, 1.0, 1.0]
    george = cards["TB_BaconShop_HERO_15"]  # the leaderboard field wins over the history tile's
    assert (george["from"], george["scale"], george["offset"]) == ("leaderboard", 1.48, [-0.23, -0.1])
    assert cards["TB_BaconShopBob"]["from"] == "historyTile"
    skin = cards["TB_BaconShop_HERO_35"]  # its tile shows HS7-053_D, not its portrait HS7-053_H: a pool texture
    assert "art" not in skin and skin["texture"] == "HS7-053_D"
    assert any(t["id"] == skin["tex"] for t in builder.pool.section()["textures"])


def test_verify_passes_the_portraits_and_fails_broken_ones(tmp_path):
    root, builder, payload = built(tmp_path)
    textures = {t["id"] for t in builder.pool.section()["textures"] if "file" in t}
    ids = {"texture": textures}
    check = Check(root)
    assert check_portraits(check, document(root, "portraits", payload), ids) == 5 and check.problems == []
    payload["cards"]["TB_BaconShop_HERO_93"]["st"][0] = "NaN"
    payload["cards"]["TB_BaconShop_HERO_35"]["tex"] = "gone.1"
    payload["cards"]["TB_BaconShopBob"]["tex"] = "HS16-349.0"
    check = Check(root)
    check_portraits(check, document(root, "portraits", payload), ids)
    assert check.problems == [
        "scene.portraits TB_BaconShopBob: draws from neither or both of its art and a pool texture",
        "scene.portraits TB_BaconShop_HERO_35: texture 'gone.1' has no file",
        "scene.portraits TB_BaconShop_HERO_93: st, scale, offset or color is not a set of finite numbers"]
    assert check_portraits(Check(root), None, ids) == 0  # a pack built before P2g

"""Leaderboard tile portraits (`scene/portraits.json`, P2g): the material a hero's CardDef names for its tile, on a
synthetic client: CardDefs in a fake carddef bundle, materials and textures in the fake Unity. No client is read."""

import json
from types import SimpleNamespace

import pytest
from PIL import Image
from scene_fakes import FakeUnity

from hp_assets.art import art_webp, carddefs
from hp_assets.census import ObjectIndex, Row
from hp_assets.scene.build import SceneBuilder, document
from hp_assets.scene.export import MissingObject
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


CARDS = {
    "TB_BaconShop_HERO_93": {"type": "HERO", "rarity": "FREE"},
    "TB_BaconShop_HERO_93_SKIN_D": {"type": "HERO", "rarity": "EPIC", "parent": "TB_BaconShop_HERO_93"},
    "TB_BaconShop_HERO_93_SKIN_X": {"type": "HERO", "rarity": "RARE", "parent": "TB_BaconShop_HERO_93"},
    "TB_BaconShop_HERO_15": {"type": "HERO", "rarity": "LEGENDARY"},
    "TB_BaconShop_HERO_35": {"type": "HERO", "rarity": "RARE"},
    "TB_BaconShopBob": {"type": "HERO"},
    "TB_BaconShop_HERO_17_SKIN_B": {"type": "HERO", "rarity": "EPIC"},
    "TB_BaconShop_HERO_PH": {"type": "HERO"},
    "BG30_HERO_999": {"type": "HERO"},
    "BG20_201": {"type": "MINION"},
}
# what the art step took for each card: the same bundle and name as the tile's texture, or another bundle's
SOURCES = {card: f"{BUNDLE}:{texture}" for card, texture in (
    ("TB_BaconShop_HERO_93", "HS21-104A"), ("TB_BaconShop_HERO_93_SKIN_D", "SKN31-610_H"),
    ("TB_BaconShop_HERO_35", "HS7-053_H"), ("TB_BaconShopBob", "HS16-349"),
    ("TB_BaconShop_HERO_17_SKIN_B", "HRO-294_H"))}  # the placeholder shares Bob's file (an art alias)
SOURCES["TB_BaconShop_HERO_15"] = "cardtexture_other.unity3d:HS16-353"


def built(tmp_path, cards=CARDS, sources=SOURCES, george_art=None, lossy=False, nzoth_guid=None):
    """N'Zoth's tile material frames its own portrait by the texture's scale/offset; George's by the shader's floats
    too, but the art step took a texture of the same name from another bundle; HERO_35's material shows another
    texture than its portrait (into the pool); Bob has only a history tile; HERO_17_SKIN_B's material names no
    texture; N'Zoth's skin and the placeholder have a CardDef with a portrait only (the skin falls back to its hero,
    the placeholder to its own art); BG30_HERO_999 has no art and no CardDef; a minion is left out. `nzoth_guid`: the
    container key of the texture N'Zoth's tile material shows (None: its bundle names none)."""
    unity, rows = FakeUnity(), []
    nzoth, george, other = unity.texture("HS21-104A"), unity.texture("HS16-353"), unity.texture("HS7-053_D")
    if nzoth_guid is not None:
        unity.guids[nzoth] = nzoth_guid
    tile_material(unity, rows, "HS21-104A_Leaderboard_Portrait", nzoth, st=(1.648, 1.648, -0.26, -0.376))
    tile_material(unity, rows, "HS16-353_LeaderboardTileFull_Portrait", george, st=(1.0, 1.0, 0.1, 0.12),
                  floats=[("_Scale", 1.48), ("_OffsetX", -0.23), ("_OffsetY", -0.1)])
    tile_material(unity, rows, "HS7-053_D_Leaderboard_Portrait", other)
    tile_material(unity, rows, "Bob_HistoryTileFull_Portrait", unity.texture("HS16-349"))
    tile_material(unity, rows, "HRO-294_H_Leaderboard_Portrait", None)
    defs = {
        "TB_BaconShop_HERO_93": {"m_PortraitTexturePath": "HS21-104A.tif:1",
                                 "m_LeaderboardTileFullPortraitPath": "HS21-104A_Leaderboard_Portrait.mat:2"},
        "TB_BaconShop_HERO_93_SKIN_D": {"m_PortraitTexturePath": "SKN31-610_H.tif:13"},
        "TB_BaconShop_HERO_93_SKIN_X": {"m_PortraitTexturePath": "HS21-104A.tif:1"},  # its hero's very portrait
        "TB_BaconShop_HERO_15": {"m_PortraitTexturePath": "HS16-353.psd:3",
                                 "m_LeaderboardTileFullPortraitPath": "HS16-353_LeaderboardTileFull_Portrait.mat:4",
                                 "m_HistoryTileFullPortraitPath": "Bob_HistoryTileFull_Portrait.mat:5"},
        "TB_BaconShop_HERO_35": {"m_PortraitTexturePath": "HS7-053_H.tif:6",
                                 "m_LeaderboardTileFullPortraitPath": "HS7-053_D_Leaderboard_Portrait.mat:7"},
        "TB_BaconShopBob": {"m_PortraitTexturePath": "HS16-349.tif:8",
                            "m_HistoryTileFullPortraitPath": "Bob_HistoryTileFull_Portrait.mat:5"},
        "TB_BaconShop_HERO_17_SKIN_B": {"m_PortraitTexturePath": "HRO-294_H.tif:11",
                                        "m_LeaderboardTileFullPortraitPath": "HRO-294_H_Leaderboard_Portrait.mat:12"},
        "TB_BaconShop_HERO_PH": {"m_PortraitTexturePath": "HS16-349.tif:8"},
        "BG20_201": {"m_PortraitTexturePath": "x.tif:9", "m_HistoryTileFullPortraitPath": "x.mat:10"},
    }
    root = tmp_path / "pack"
    root.mkdir()
    if cards is not None:
        (root / "cards.json").write_text(json.dumps(cards), encoding="utf-8")
    if sources is not None:
        (root / "art-sources.json").write_text(json.dumps(sources), encoding="utf-8")
    if george_art is not None:  # what the art step wrote for George, from the other bundle's HS16-353
        (root / "art").mkdir()
        picture, file = Image.new("RGBA", (4, 2), george_art), root / "art" / "TB_BaconShop_HERO_15.webp"
        if lossy:  # the art step since P2h
            file.write_bytes(art_webp(picture))
        else:  # a pack built before P2h
            picture.save(file, lossless=True)
    client = SimpleNamespace(bundles=lambda pattern: [SimpleNamespace(name="carddef_fake.unity3d")],
                             load=lambda bundle: SimpleNamespace(objects=carddef_bundle(defs)))
    lines: list[str] = []
    builder = SceneBuilder(unity, ObjectIndex(rows), root, {}, log=lines.append)
    return root, builder, portraits_json(builder, client, root), lines


def test_each_hero_gets_its_tile_material_framing(tmp_path):
    _, builder, document_, lines = built(tmp_path)
    cards = document_["cards"]
    assert sorted(cards) == ["TB_BaconShopBob", "TB_BaconShop_HERO_15", "TB_BaconShop_HERO_17_SKIN_B",
                             "TB_BaconShop_HERO_35", "TB_BaconShop_HERO_93", "TB_BaconShop_HERO_93_SKIN_D",
                             "TB_BaconShop_HERO_93_SKIN_X", "TB_BaconShop_HERO_PH"]
    nzoth = cards["TB_BaconShop_HERO_93"]
    assert (nzoth["from"], nzoth["material"], nzoth["art"], nzoth["texture"], nzoth["textureSource"]) == (
        "leaderboard", "HS21-104A_Leaderboard_Portrait", "TB_BaconShop_HERO_93", "HS21-104A",
        f"{BUNDLE}:HS21-104A")
    assert nzoth["st"] == [1.648, 1.648, -0.26, -0.376] and (nzoth["scale"], nzoth["offset"]) == (1.0, [0.0, 0.0])
    assert nzoth["shader"] == "Custom/HistoryTilePortrait" and nzoth["color"] == [1.0, 1.0, 1.0, 1.0]
    george = cards["TB_BaconShop_HERO_15"]  # the leaderboard field wins over the history tile's
    assert (george["from"], george["scale"], george["offset"]) == ("leaderboard", 1.48, [-0.23, -0.1])
    # the art step took another bundle's HS16-353: the tile's own texture goes into the pool (QA P2g, 14 arts)
    assert "art" not in george and george["tex"].startswith("HS16-353.")
    assert cards["TB_BaconShopBob"]["from"] == "historyTile"
    other = cards["TB_BaconShop_HERO_35"]  # its tile shows HS7-053_D, not its portrait HS7-053_H: a pool texture
    assert "art" not in other and other["texture"] == "HS7-053_D"
    assert {t["id"] for t in builder.pool.section()["textures"]} >= {other["tex"], george["tex"]}
    blank = cards["TB_BaconShop_HERO_17_SKIN_B"]  # its material names no texture (37.2): the card's own art
    assert (blank["texture"], blank["art"]) == (None, "TB_BaconShop_HERO_17_SKIN_B")
    # no tile material of its own (QA P2g Q5): a skin with its own art draws it unframed (R1: not its hero's
    # picture); a skin that shares its hero's portrait takes its hero's tile
    skin = cards["TB_BaconShop_HERO_93_SKIN_D"]
    assert (skin["from"], skin["art"], skin["st"]) == ("default", "TB_BaconShop_HERO_93_SKIN_D", [1.0, 1.0, 0.0, 0.0])
    same = cards["TB_BaconShop_HERO_93_SKIN_X"]
    assert (same["from"], same["parent"], same["art"], same["st"]) == (
        "parent", "TB_BaconShop_HERO_93", "TB_BaconShop_HERO_93", nzoth["st"])
    placeholder = cards["TB_BaconShop_HERO_PH"]  # no hero: its art (Bob's file, by its portrait) at the mesh's UVs
    assert (placeholder["from"], placeholder["art"], placeholder["st"]) == (
        "default", "TB_BaconShopBob", [1.0, 1.0, 0.0, 0.0])
    frames = {card: entry["frame"] for card, entry in cards.items()}
    assert (frames["TB_BaconShop_HERO_93_SKIN_D"], frames["TB_BaconShop_HERO_15"], frames["TB_BaconShop_HERO_93"],
            frames["TB_BaconShop_HERO_35"], frames["TB_BaconShopBob"]) == (
        "epic", "legendary", "default", "default", "default")  # EPIC, LEGENDARY, FREE, RARE, none
    assert any("CardDefs read in" in line for line in lines)


def test_the_tile_texture_is_the_art_when_its_guid_is_the_art_files(tmp_path):
    """QA P2h Q1: a bundle of 37.2 can hold two textures of one name; the same bundle and name do not make them one.
    The tile's texture is the art file when the bundle's container gives it the GUID of the card the file is named
    after; another texture of that bundle and name goes into the pool."""
    _, _, same, _ = built(tmp_path, nzoth_guid="1")  # the GUID of TB_BaconShop_HERO_93's portrait
    nzoth = same["cards"]["TB_BaconShop_HERO_93"]
    assert nzoth["art"] == "TB_BaconShop_HERO_93" and "tex" not in nzoth
    (tmp_path / "twin").mkdir()
    _, _, twin, _ = built(tmp_path / "twin", nzoth_guid="77")
    nzoth = twin["cards"]["TB_BaconShop_HERO_93"]
    assert "art" not in nzoth and nzoth["tex"].startswith("HS21-104A.")
    assert nzoth["textureSource"] == f"{BUNDLE}:HS21-104A"


def test_a_texture_of_the_same_name_in_another_bundle_is_the_art_when_its_pixels_are(tmp_path):
    """QA P2g: 23 hero textures of 37.2 sit in two bundles; the art step took the other one. Same pixels: the art
    stands for it (no copy in the pool), the material's own reference is kept; other pixels: the pool's copy."""
    _, _, same, _ = built(tmp_path, george_art=(200, 100, 50, 255))  # the fake texture's colour
    george = same["cards"]["TB_BaconShop_HERO_15"]
    assert (george["art"], george["textureSource"], george["materialTexture"]) == (
        "TB_BaconShop_HERO_15", "cardtexture_other.unity3d:HS16-353", f"{BUNDLE}:HS16-353") and "tex" not in george
    (tmp_path / "other").mkdir()
    _, _, other, _ = built(tmp_path / "other", george_art=(0, 0, 0, 255))
    assert "tex" in other["cards"]["TB_BaconShop_HERO_15"] and "art" not in other["cards"]["TB_BaconShop_HERO_15"]


def test_lossy_art_stands_for_a_texture_whose_pixels_encode_to_its_bytes(tmp_path):
    """P2h: the art is lossy, so the art step's file is compared with the art encoding of the texture."""
    _, _, same, _ = built(tmp_path, george_art=(200, 100, 50, 255), lossy=True)
    george = same["cards"]["TB_BaconShop_HERO_15"]
    assert george["art"] == "TB_BaconShop_HERO_15" and "tex" not in george
    (tmp_path / "other").mkdir()
    _, _, other, _ = built(tmp_path / "other", george_art=(200, 100, 52, 255), lossy=True)  # two levels off
    assert "tex" in other["cards"]["TB_BaconShop_HERO_15"] and "art" not in other["cards"]["TB_BaconShop_HERO_15"]


def test_the_tile_step_takes_the_carddefs_the_art_step_read(tmp_path):
    """Review P2g m5: one read of the CardDef bundles per client build, kept in the cache."""
    unity, rows = FakeUnity(), []
    tile_material(unity, rows, "HS21-104A_Leaderboard_Portrait", unity.texture("HS21-104A"))
    defs = {"TB_BaconShop_HERO_93": {"m_PortraitTexturePath": "HS21-104A.tif:1",
                                     "m_LeaderboardTileFullPortraitPath": "HS21-104A_Leaderboard_Portrait.mat:2"}}
    loads: list[str] = []
    client = SimpleNamespace(build="37.2.0.1", bundles=lambda pattern: ["carddef_fake.unity3d"],
                             load=lambda bundle: loads.append(bundle) or SimpleNamespace(objects=carddef_bundle(defs)))
    cache, root = tmp_path / "cache", tmp_path / "pack"
    root.mkdir()
    (root / "cards.json").write_text(json.dumps({"TB_BaconShop_HERO_93": CARDS["TB_BaconShop_HERO_93"]}),
                                     encoding="utf-8")
    carddefs(client, cache)  # the art step
    builder = SceneBuilder(unity, ObjectIndex(rows), root, {}, log=lambda line: None)
    payload = portraits_json(builder, client, root, cache)
    assert loads == ["carddef_fake.unity3d"]
    assert payload["cards"]["TB_BaconShop_HERO_93"]["material"] == "HS21-104A_Leaderboard_Portrait"


def test_a_skin_that_sorts_before_its_hero_still_takes_the_hero_s_fallback(tmp_path):
    """Review P2g n6: the hero has no tile material (it draws its own art unframed); its skin shares the hero's
    portrait and its id sorts first: it takes the hero's entry, not one of its own."""
    cards = {"BG_HERO_ZED": {"type": "HERO", "rarity": "FREE"},
             "BG_HERO_ALT_SKIN": {"type": "HERO", "rarity": "EPIC", "parent": "BG_HERO_ZED"}}
    defs = {"BG_HERO_ZED": {"m_PortraitTexturePath": "HS99-001.tif:1"},
            "BG_HERO_ALT_SKIN": {"m_PortraitTexturePath": "HS99-001.tif:1"}}
    root = tmp_path / "pack"
    root.mkdir()
    (root / "cards.json").write_text(json.dumps(cards), encoding="utf-8")
    (root / "art-sources.json").write_text(json.dumps({"BG_HERO_ZED": f"{BUNDLE}:HS99-001"}), encoding="utf-8")
    client = SimpleNamespace(bundles=lambda pattern: ["carddef_fake.unity3d"],
                             load=lambda bundle: SimpleNamespace(objects=carddef_bundle(defs)))
    builder = SceneBuilder(FakeUnity(), ObjectIndex([]), root, {}, log=lambda line: None)
    payload = portraits_json(builder, client, root)["cards"]
    assert (payload["BG_HERO_ZED"]["from"], payload["BG_HERO_ZED"]["art"]) == ("default", "BG_HERO_ZED")
    skin = payload["BG_HERO_ALT_SKIN"]
    assert (skin["from"], skin["parent"], skin["art"], skin["frame"]) == ("parent", "BG_HERO_ZED", "BG_HERO_ZED",
                                                                          "epic")


def test_without_art_sources_a_tile_texture_is_the_art_by_its_name(tmp_path):
    _, _, document_, lines = built(tmp_path, sources=None)
    cards = document_["cards"]
    assert cards["TB_BaconShop_HERO_15"]["art"] == "TB_BaconShop_HERO_15"
    assert "BG30_HERO_999" in cards and cards["BG30_HERO_999"]["from"] == "default"  # art unknown: kept
    assert any("matched to a tile's texture by its name only" in line for line in lines)


def test_without_cards_json_there_are_no_portraits_and_the_log_says_so(tmp_path):
    _, _, document_, lines = built(tmp_path, cards=None)
    assert document_["cards"] == {}
    assert any("NO cards.json with heroes" in line for line in lines)


def test_cards_json_without_rarity_stops_the_scene_step_and_fails_verify(tmp_path):
    """Review P2g m7, QA R3: a cards.json built before P2g has no rarity: every frame would be default."""
    old = {card: {k: v for k, v in entry.items() if k != "rarity"} for card, entry in CARDS.items()}
    with pytest.raises(MissingObject, match="has no rarity"):
        built(tmp_path, cards=old)
    (tmp_path / "ok").mkdir()
    root, _, payload, _ = built(tmp_path / "ok")
    (root / "cards.json").write_text(json.dumps(old), encoding="utf-8")
    check = Check(root)
    check_portraits(check, document(root, "portraits", payload), {"texture": set()})
    assert "scene.portraits: cards.json has no rarity (built before P2g): every hero frame is default" in check.problems


def test_verify_wants_a_card_s_own_art_and_an_entry_for_a_hero_with_art_by_alias(tmp_path):
    """QA P2g R1 and R4: a skin with art of its own must not draw its hero's; a hero whose art is an alias of
    another card's file (the placeholder, Bob's) needs its entry too."""
    root, builder, payload, _ = built(tmp_path)
    alias = {"TB_BaconShop_HERO_PH": "TB_BaconShopBob", "TB_BaconShop_HERO_93_SKIN_X": "TB_BaconShop_HERO_93"}
    (root / "manifest.json").write_text(json.dumps({"art": {"alias": alias}}), encoding="utf-8")
    ids = {"texture": {t["id"] for t in builder.pool.section()["textures"] if "file" in t}}
    check = Check(root)
    check_portraits(check, document(root, "portraits", payload), ids)
    assert check.problems == []
    cards = payload["cards"]
    cards["TB_BaconShop_HERO_93_SKIN_D"] = {**cards["TB_BaconShop_HERO_93"], "from": "parent",
                                           "parent": "TB_BaconShop_HERO_93", "frame": "epic"}
    del cards["TB_BaconShop_HERO_PH"]
    check = Check(root)
    check_portraits(check, document(root, "portraits", payload), ids)
    assert check.problems == [
        "scene.portraits: 1 hero cards with art have no tile portrait: ['TB_BaconShop_HERO_PH']",
        "scene.portraits TB_BaconShop_HERO_93_SKIN_D: draws the art of TB_BaconShop_HERO_93, its own art is "
        "TB_BaconShop_HERO_93_SKIN_D (QA P2g R1)"]


def test_verify_passes_the_portraits_and_fails_broken_ones(tmp_path):
    root, builder, payload, _ = built(tmp_path)
    textures = {t["id"] for t in builder.pool.section()["textures"] if "file" in t}
    ids = {"texture": textures}
    check = Check(root)
    assert check_portraits(check, document(root, "portraits", payload), ids) == 8 and check.problems == []
    cards = payload["cards"]
    cards["TB_BaconShop_HERO_93"]["st"][0] = "NaN"
    cards["TB_BaconShop_HERO_35"]["tex"] = "gone.1"
    cards["TB_BaconShopBob"]["tex"] = "HS16-349.0"
    cards["TB_BaconShop_HERO_17_SKIN_B"]["frame"] = "golden"
    cards["TB_BaconShop_HERO_PH"]["art"] = "BG30_HERO_999"
    cards["TB_BaconShop_HERO_15"].update(art="TB_BaconShop_HERO_15", textureSource=f"{BUNDLE}:HS16-353")
    del cards["TB_BaconShop_HERO_15"]["tex"]
    del cards["TB_BaconShop_HERO_93_SKIN_D"]
    check = Check(root)
    check_portraits(check, document(root, "portraits", payload), ids)
    assert check.problems == [
        "scene.portraits: 1 hero cards with art have no tile portrait: ['TB_BaconShop_HERO_93_SKIN_D']",
        "scene.portraits TB_BaconShopBob: draws from neither or both of its art and a pool texture",
        "scene.portraits TB_BaconShop_HERO_15: the art is cardtexture_other.unity3d:HS16-353, the tile material "
        f"shows {BUNDLE}:HS16-353: build the scene again after the art",
        "scene.portraits TB_BaconShop_HERO_17_SKIN_B: from 'leaderboard' or frame 'golden' is not known",
        "scene.portraits TB_BaconShop_HERO_35: texture 'gone.1' has no file",
        "scene.portraits TB_BaconShop_HERO_93: st, scale, offset or color is not a set of finite numbers",
        "scene.portraits TB_BaconShop_HERO_PH: its art BG30_HERO_999 is not in the pack"]
    assert check_portraits(Check(root), None, ids) == 0  # a pack built before P2g
    empty = Check(root)
    check_portraits(empty, document(root, "portraits", {**payload, "cards": {}}), ids)
    assert empty.problems[0].startswith("scene.portraits: 6 hero cards with art have no tile portrait")

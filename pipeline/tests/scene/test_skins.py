"""Small synthetic packs only. No client, new game assets or network access required."""

import gzip
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from hp_assets.scene import skins


def make_pack(root: Path) -> Path:
    pack = root / "source"
    pack.mkdir()
    manifest = {"client": {"build": "test"}, "scene": {"file": "scene.json", "layout": {"file": "layout.json"}}}
    (pack / "manifest.json").write_text(json.dumps(manifest))
    (pack / "layout.json").write_text(json.dumps({"light": {"intensity": 0.3}}))
    board = {
        "transforms": [{"parent": -1}, {"parent": 0}, {"parent": 1}],
        "nodes": [
            {"visible": True, "path": "Board/PlaySurface1", "t": 1, "mesh": "surface", "mats": ["mat"]},
            {"visible": True, "path": "Board/Corners/Right", "t": 2, "mesh": "corner", "mats": ["unused"]},
        ],
    }
    standard = {
        "transforms": [{"parent": -1}, {"parent": 0}, {"parent": 0}, {"parent": 2}],
        "nodes": [
            {"visible": True, "path": "STW/Board_STW/STW_InnProjected/Wall", "t": 3, "mesh": "inn", "mats": ["mat"]},
            {"visible": True, "path": "BoardStandardGame/DeckStates", "t": 1, "mesh": "deck", "mats": ["unused"]},
            {"visible": False, "path": "STW/TableTop", "t": 1, "mesh": "unused", "mats": ["unused"]},
        ],
    }
    scene = {
        "boards": {"tavern": board, "combat": board, "standard": standard},
        "meshes": [{"id": name, "file": name + ".bin"} for name in ("surface", "inn", "corner", "deck")],
        "textures": [{"id": "tex", "file": "tex.webp"}, {"id": "unused"}],
        "materials": [{"id": "mat", "tex": {"_MainTex": {"tex": "tex"}}}, {"id": "unused", "tex": {}}],
    }
    (pack / "scene.json").write_text(json.dumps(scene))
    return pack


def test_separate_overlay_reuses_the_pack_and_remaps_only_scenery_ancestors(tmp_path):
    pack = make_pack(tmp_path)
    before = {p.name: p.read_bytes() for p in pack.iterdir()}
    out = tmp_path / "overlay"
    data = skins.overlay(pack, out, scenery=True)
    assert {p.name: p.read_bytes() for p in pack.iterdir()} == before
    assert data == json.loads((out / "manifest.json").read_bytes())
    assert data["scene"]["lighting"] == {"intensity": 0.3}
    entry, = data["scene"]["boardSkins"]
    assert entry["viewer"] and "dbfId" not in entry
    file = out / entry["file"]
    assert gzip.decompress(file.with_suffix(".json.gz").read_bytes()) == file.read_bytes()
    assert skins.sha256_hex(file.read_bytes()) == entry["sha256"]
    skin = json.loads(file.read_bytes())
    assert skin["version"] == 1
    assert set(skin["boards"]) == {"combat", "tavern"}
    for board in skin["boards"].values():
        assert [node["mesh"] for node in board["nodes"]] == ["surface", "inn"]
        assert [node["t"] for node in board["nodes"]] == [1, 4]
        assert [tr["parent"] for tr in board["transforms"]] == [-1, 0, -1, 2, 3]
    assert [m["file"] for m in skin["meshes"]] == ["surface.bin", "inn.bin"]
    assert [t["file"] for t in skin["textures"]] == ["tex.webp"]
    assert not list(out.rglob("*.webp"))
    assert not list(out.rglob("*.bin"))
    with pytest.raises(skins.SceneError, match="fresh"):
        skins.overlay(pack, out, scenery=True)


def test_refuse_source_overwrite_traversal_and_invalid_hierarchy(tmp_path):
    pack = make_pack(tmp_path)
    for target in [pack, pack / "new", tmp_path]:
        with pytest.raises(skins.SceneError, match="fresh"):
            skins.overlay(pack, target, scenery=True)
    with pytest.raises(skins.SceneError, match="Outside"):
        skins.read_file(pack, "../manifest.json")
    with pytest.raises(skins.SceneError, match="hierarchy"):
        skins.visible_branch({"transforms": [{"parent": 0}]}, [{"t": 0}])
    with pytest.raises(skins.SceneError, match="no Stormwind"):
        skins.local_scenery({"boards": {}}, tmp_path / "out")
    with pytest.raises(skins.SceneError, match="--game"):
        skins.overlay(pack, tmp_path / "out", wanted={9090}, scenery=True)


def test_dbf_rows_use_desktop_fields_only_never_the_census_order():
    records = [
        {"m_id": 9902, "m_fullBoardPrefab": "Boards/Other_1C.prefab:abc"},
        {"ID": 1, "m_fullBoardPrefab": "Default_C_Board.prefab:guid"},
        {"ID": 9901, "m_fullBoardPrefab": "Example_1C.prefab:abc",
         "m_fullTavernBoardPrefab": "Example_1T.prefab:def", "m_phoneBoardPrefab": "Example_Phone"},
        {"ID": 9903, "m_phoneBoardPrefab": "PhoneOnly"},
    ]
    assert skins.skin_rows(records) == [
        (9901, "Example_1C", "Example_1T"), (9902, "Other_1C", skins.TAVERN),
    ]
    for bad in [
        {"ID": True, "m_fullBoardPrefab": "Bad_1C"}, {"ID": 1, "m_fullBoardPrefab": "Other_1C"},
        {"ID": 22, "m_fullBoardPrefab": "Other_Phone"}, {"ID": 31, "m_fullBoardPrefab": "Example_1C"},
        {"ID": 9901, "m_fullBoardPrefab": "New_C"}, {"m_fullBoardPrefab": "Missing_1C"},
    ]:
        with pytest.raises(skins.SceneError):
            skins.skin_rows([*records, bad])


@pytest.mark.parametrize("tavern", [skins.TAVERN, "Example_1T"])
def test_export_scopes_resources_to_the_selected_skin_and_omits_default_tavern(tmp_path, tavern):
    def walk(entry, *, board):
        assert board is True
        return SimpleNamespace(json=lambda: {"nodes": [{"visible": True, "path": entry["prefab"]}]})

    pool = SimpleNamespace(section=lambda: {
        "meshes": [{"file": "scene/mesh/m.bin"}], "textures": [{"file": "scene/tex/t.webp"}],
    })
    builder = SimpleNamespace(walk=walk, pose_states=lambda _: None, pool=pool)
    entry = skins.native_skin(builder, tmp_path, 9910, "Example_1C", tavern)
    assert entry["dbfId"] == 9910
    data = json.loads((tmp_path / entry["file"]).read_bytes())
    assert data["boards"]["combat"]["nodes"][0]["path"] == "Example_1C"
    assert ("tavern" in data["boards"]) == ("tavern" in entry) == (tavern != skins.TAVERN)
    assert data["meshes"][0]["file"] == "scene/skins/9910/scene/mesh/m.bin"
    assert data["textures"][0]["file"] == "scene/skins/9910/scene/tex/t.webp"


def test_reject_another_build_before_loading_any_client_content(tmp_path, monkeypatch):
    pack = make_pack(tmp_path)
    out = tmp_path / "overlay"
    monkeypatch.setattr(skins.hs, "open_client", lambda _: SimpleNamespace(build="other"))
    with pytest.raises(skins.SceneError, match="same build"):
        skins.overlay(pack, out, game=tmp_path / "local")
    assert not out.exists()

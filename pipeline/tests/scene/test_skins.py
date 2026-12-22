"""Small synthetic packs only. No client, new game assets or network access required."""

import gzip
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from hp_assets.scene import skins
from hp_assets.scene.verify import check_board_skins
from hp_assets.verify import Check


def test_original_table_styles_are_optional_local_and_reproducible(tmp_path):
    pack = make_pack(tmp_path)
    original = {f.name: f.read_bytes() for f in pack.iterdir()}
    out = tmp_path / "look"
    assert skins.main(["--pack", str(pack), "--out", str(out), "--table-styles"]) == 0
    result = json.loads((out / "manifest.json").read_bytes())
    catalog = result["scene"]["boardSkins"]
    assert len(catalog) == 3
    images = {}
    for row in catalog:
        assert row["viewer"] and "dbfId" not in row and row["name"]["en"] and row["name"]["ru"]
        doc = json.loads((out / row["file"]).read_bytes())
        assert set(doc["boards"]) == {"combat", "tavern"}
        # Both phases use the original mesh positions. The new materials never replace UI elements.
        materials = {m["id"]: m for m in doc["materials"]}
        textures = {t["id"]: t for t in doc["textures"]}
        for board in doc["boards"].values():
            surface, corner = board["nodes"]
            assert surface["mesh"] == "surface" and corner["mats"] == ["unused"]
            mat = materials[surface["mats"][0]]
            entry = textures[mat["tex"]["_MainTex"]["tex"]]
            assert entry["file"].startswith("scene/skins/")
            file = out / entry["file"]
            payload = file.read_bytes()
            assert len(payload) < 120_000
            assert entry["sha256"] == hashlib.sha256(payload).hexdigest()
            with Image.open(file) as opened:
                assert opened.format == "WEBP" and opened.size == (1024, 512)
                assert all(hi - lo > 32 for lo, hi in opened.getextrema())
            images[entry["sha256"]] = entry["file"]
    assert len(images) == 6
    assert not list(out.rglob("*.bin"))
    assert {f.name: f.read_bytes() for f in pack.iterdir()} == original
    alternate = tmp_path / "combined"
    both = skins.overlay(pack, alternate, scenery=True, table_styles=True)
    assert both["scene"]["boardSkins"][1:] == catalog
    for digest, path in images.items():
        assert hashlib.sha256((alternate / path).read_bytes()).hexdigest() == digest


def test_generated_tables_reject_missing_play_surfaces(tmp_path):
    pack = make_pack(tmp_path)
    path = pack / "scene.json"
    scene = json.loads(path.read_bytes())
    scene["boards"]["combat"]["nodes"][0]["path"] = "Board/Corners/Right2"
    path.write_text(json.dumps(scene))
    with pytest.raises(skins.SceneError, match=r"combat.*surface"):
        skins.overlay(pack, tmp_path / "out", table_styles=True)
    assert not (tmp_path / "out" / "manifest.json").exists()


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


def checked(tmp_path, change=lambda doc, entry: None) -> Check:
    """The verify of one table style over a tiny pack: `change` spoils its document or its catalogue entry."""
    root = tmp_path / "pack"
    folder = root / "scene" / "skins" / "mariner"
    folder.mkdir(parents=True)
    vertices = np.zeros(9, "<f4").tobytes() + np.array([0, 1, 2], "<u4").tobytes()
    (root / "scene" / "mesh.bin").write_bytes(vertices)
    drawn = skins.table_bytes("mariner", "combat")
    (folder / "combat.webp").write_bytes(drawn)
    document = {
        "version": 1,
        "boards": {"combat": {"nodes": [{"path": "Board/PlaySurface1", "mesh": "m", "mats": ["v"]}]}},
        "meshes": [{"id": "m", "file": "scene/mesh.bin", "sha256": skins.sha256_hex(vertices), "vcount": 3,
                    "pos": [0, 3], "sub": [[36, 3]], "source": "board.unity3d:m"}],
        "textures": [{"id": "v", "file": "scene/skins/mariner/combat.webp", "sha256": skins.sha256_hex(drawn),
                      "w": 1024, "h": 512, "quality": 90, "source": "derived:mariner.combat"}],
        "materials": [{"id": "v", "tex": {"_MainTex": {"tex": "v"}}}],
    }
    entry = {"prefab": "Viewer_mariner", "viewer": True, "name": {"en": "a", "ru": "a"},
             "file": "scene/skins/mariner/board.json"}
    change(document, entry)
    data = json.dumps(document).encode()
    (folder / "board.json").write_bytes(data)
    check = Check(root)
    assert check_board_skins(check, [{"sha256": skins.sha256_hex(data), **entry}]) == 1
    return check


def test_verify_reads_the_boards_over_a_pack(tmp_path):
    check = checked(tmp_path)
    assert check.problems == []
    assert check.listed == {"scene/mesh.bin", "scene/skins/mariner/board.json", "scene/skins/mariner/combat.webp"}


@pytest.mark.parametrize(("change", "message"), [
    (lambda doc, entry: entry.update(sha256="0" * 64), "sha256 of scene/skins/mariner/board.json does not match"),
    (lambda doc, entry: entry.update(file="scene/scene.json"), "is not a scene/skins/<key>/board.json"),
    (lambda doc, entry: entry.update(name={"en": "a"}), "no name.en/name.ru"),
    (lambda doc, entry: doc.update(version=2), "version is 2"),
    (lambda doc, entry: doc["textures"][0].update(sha256="0" * 64), "sha256 of scene/skins/mariner/combat.webp"),
    (lambda doc, entry: doc["textures"][0].update(source="derived:../x"), "is not allowed"),
    (lambda doc, entry: doc["meshes"][0].update(file="scene/gone.bin"), "'scene/gone.bin' is missing"),
    (lambda doc, entry: doc.update(textures=[]), "texture 'v' has no file"),
    (lambda doc, entry: doc.update(materials=[]), "materials ['v'] are not in the document"),
    (lambda doc, entry: doc.update(boards={}), "no combat board"),
])
def test_verify_names_what_is_wrong_with_a_board(tmp_path, change, message):
    assert any(message in problem for problem in checked(tmp_path, change).problems)

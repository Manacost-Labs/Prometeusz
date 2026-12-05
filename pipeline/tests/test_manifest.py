"""AC5 on a synthetic client: the pack, its manifest, current.json, a rebuild that rewrites nothing, and verify."""

import io
import json

import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

from hp_assets import build as build_module
from hp_assets import verify
from hp_assets.client import Client
from hp_assets.manifest import REQUIRED_KEYS, PackImage, lossless_webp, source_allowed, write_if_changed
from hp_assets.model import MeshData, ModelExporter, mesh_glb

BUILD = "37.2.0.1"
BUNDLE = "initial_bgs_global-00000000-texture-0.unity3d"
ENGLISH = [
    {"id": "BG19_010", "dbfId": 1, "name": "Sewer Rat", "set": "BATTLEGROUNDS", "type": "MINION"},
    {"id": "BGS_004", "dbfId": 2, "name": "Wrath Weaver", "set": "BATTLEGROUNDS", "type": "MINION"},
]
RUSSIAN = [{"id": "BG19_010", "name": "Сточная крыса"}, {"id": "BGS_004", "name": "Ткач гнева"}]
KEYS = """
[fonts.numbers]
assets = "resources.assets"
object = "Belwe_Outline"
"""


def frame() -> Image.Image:
    image = Image.new("RGBA", (64, 80), (200, 160, 60, 255))
    ImageDraw.Draw(image).ellipse((16, 16, 47, 63), fill=(0, 0, 0, 0))
    return image


def synthetic_images(client, specs):
    images = [PackImage(key, Image.new("RGBA", (32, 24), (index * 20, 0, 0, 128)), f"{BUNDLE}:{key}_tex")
              for index, key in enumerate(REQUIRED_KEYS) if key not in ("minion.frame", "minion.mask")]
    images.append(PackImage("minion.frame", frame(), f"{BUNDLE}:MinionFrame"))
    images.append(PackImage("minion.mask", build_module.portrait_mask(frame()), "derived:minion.frame"))
    return images


QUAD = MeshData(
    name="Card_InPlay_Ally_mesh",
    positions=np.array([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], dtype=np.float32),
    triangles=[[(0, 1, 2), (0, 2, 3)]],
    uvs=[np.array([[0, 0], [1, 0], [1, 1], [0, 1]], dtype=np.float32)],
)


def synthetic_models(client, root, raw_keys, cache, jobs):
    """What ModelExporter writes for one node: a GLB, a material JSON and the texture it names."""
    exporter = ModelExporter(client, None, root, write_if_changed, lossless_webp)
    texture = exporter.entry("textures", "Frame.00000001.webp", lossless_webp(frame()), f"{BUNDLE}:Frame", w=64, h=80)
    material = {"name": "Frame InPlay", "shader": "Hero/Unlit", "textures": {"_MainTex": {**texture, "scale": [1, 1],
                                                                                          "offset": [0, 0]}}}
    material_entry = exporter.entry("materials", "Frame_InPlay.00000002.json", json.dumps(material).encode(),
                                    "essential_base_global-material-0.unity3d:Frame InPlay")
    mesh = exporter.entry("models", "Card_InPlay_Ally_mesh.00000003.glb", mesh_glb(QUAD, ["Frame InPlay"]),
                          "essential_base_global-mesh-0.unity3d:Card_InPlay_Ally_mesh", submeshes=1)
    node = {"path": "Card_Play_Ally/RootObject/Card_InPlay_Ally/Mesh", "matrix": np.eye(4).reshape(-1).tolist(),
            "active": True, "enabled": True, "mesh": mesh, "materials": [material_entry]}
    return {"minion.frame": {"prefab": "essential_base_global-prefab-0.unity3d:Card_Play_Ally", "nodes": [node]}}


def fetch(url: str) -> bytes | None:
    if url.endswith("enUS/cards.json"):
        return json.dumps(ENGLISH).encode()
    if url.endswith("ruRU/cards.json"):
        return json.dumps(RUSSIAN, ensure_ascii=False).encode()
    if url.endswith("/BG19_010.jpg"):
        buffer = io.BytesIO()
        Image.new("RGB", (512, 512), "green").save(buffer, "JPEG")
        return buffer.getvalue()
    return None


@pytest.fixture
def pack(tmp_path, monkeypatch):
    monkeypatch.setattr(build_module, "collect_images", synthetic_images)
    monkeypatch.setattr(build_module, "collect_models", synthetic_models)
    monkeypatch.setattr(build_module, "numbers_font", lambda client, spec: ImageFont.load_default(64))
    keys = tmp_path / "keys.toml"
    keys.write_text(KEYS, encoding="utf-8")
    client = Client(game=tmp_path / "game", product="hs_beta", build=BUILD, unity="6000.3.25f1")
    out = tmp_path / "hs-assets"

    def run():
        return build_module.build(client, out, keys, out / ".cache", 2, fetch, client_art=False)

    run()
    return out, run


def test_the_pack_holds_every_required_key_with_a_matching_file(pack):
    out, _ = pack
    manifest = json.loads((out / BUILD / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["schema"] == 1
    assert manifest["client"] == {"product": "hs_beta", "build": BUILD, "unity": "6000.3.25f1"}
    assert set(REQUIRED_KEYS) <= set(manifest["images"])
    for entry in manifest["images"].values():
        with Image.open(out / BUILD / entry["file"]) as image:
            assert image.size == (entry["w"], entry["h"])
            assert image.format == "WEBP"
    assert manifest["images"]["minion.mask"]["source"] == "derived:minion.frame"
    assert manifest["art"] == {"pattern": "art/{cardId}.webp", "size": 512, "count": 1, "missing": ["BGS_004"],
                               "sources": "art-sources.json", "fallback": ["BG19_010"]}
    assert manifest["models"]["minion.frame"]["nodes"][0]["mesh"]["submeshes"] == 1
    assert manifest["fonts"]["numbers"]["glyphs"] == "0123456789+-,./kMB"
    assert json.loads((out / "current.json").read_text(encoding="utf-8")) == {"build": BUILD}


def test_images_keep_their_pixels_and_alpha(pack):
    out, _ = pack
    with Image.open(out / BUILD / "ui" / "minion.frame.webp") as image:
        assert image.convert("RGBA").tobytes() == frame().tobytes()


def test_a_rebuild_rewrites_nothing(pack):
    out, run = pack
    before = {p: (p.read_bytes(), p.stat().st_mtime_ns) for p in out.rglob("*") if p.is_file()}
    run()
    after = {p: (p.read_bytes(), p.stat().st_mtime_ns) for p in out.rglob("*") if p.is_file()}
    assert after == before


def test_verify_passes_a_fresh_pack(pack, capsys):
    out, _ = pack
    assert verify.main([str(out / BUILD)]) == 0
    assert capsys.readouterr().out.strip().endswith("OK")


def edit_manifest(out, change):
    path = out / BUILD / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    change(manifest)
    path.write_text(json.dumps(manifest), encoding="utf-8")


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda m: m["images"].pop("fx.damage"), "required key fx.damage is missing"),
        (lambda m: m["images"]["hero.frame"].update(w=33), "manifest says 33x24"),
        (lambda m: m["images"]["hero.frame"].update(sha256="0" * 64), "sha256"),
        (lambda m: m["images"]["hero.frame"].update(file="../../outside.webp"), "is missing"),
        (lambda m: m["images"]["hero.frame"].update(source="wiki:frame.png"), "is not allowed"),
        (lambda m: m["images"]["hero.frame"].update(source="https://example.com/frame.png"), "is not allowed"),
        (lambda m: m["art"].update(count=5), "art.count is 5"),
        (lambda m: m["art"].update(missing=[]), "neither art nor a missing entry"),
        (lambda m: m["client"].update(build="1.0"), "is not the folder name"),
        (lambda m: m["models"]["minion.frame"]["nodes"][0]["mesh"].update(sha256="0" * 64), "models.minion.frame"),
        (lambda m: m["models"]["minion.frame"]["nodes"][0].update(matrix=[1, 0]), "matrix is not 4x4"),
    ],
)
def test_verify_reports_a_broken_manifest(pack, capsys, change, message):
    out, _ = pack
    edit_manifest(out, change)
    assert verify.main([str(out / BUILD)]) == 1
    assert message in capsys.readouterr().out


def test_verify_reports_a_changed_file_and_a_wrong_art_size(pack, capsys):
    out, _ = pack
    Image.new("RGBA", (32, 24)).save(out / BUILD / "ui" / "fx.damage.webp", "WEBP", lossless=True)
    Image.new("RGB", (128, 128)).save(out / BUILD / "art" / "BG19_010.webp", "WEBP")
    Image.new("RGBA", (64, 80)).save(out / BUILD / "textures" / "Frame.00000001.webp", "WEBP", lossless=True)
    assert verify.main([str(out / BUILD)]) == 1
    printed = capsys.readouterr().out
    assert "fx.damage: sha256" in printed
    assert "art/BG19_010.webp is 128x128, expected 512x512" in printed
    assert "Frame_InPlay.00000002.json _MainTex: sha256" in printed


def test_verify_requires_current_json_to_point_at_the_pack(pack, capsys):
    out, _ = pack
    (out / "current.json").write_text('{"build": "older"}', encoding="utf-8")
    assert verify.main([str(out / BUILD)]) == 1
    assert "does not point at" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("key", "source", "allowed"),
    [
        ("minion.frame", "initial_bgs_global-1-texture-0.unity3d:Frame", True),
        ("minion.frame", "mesh:initial_base_global-1-mesh-0.unity3d:Card_Mesh+Frame", True),
        ("minion.mask", "derived:minion.frame", True),
        ("minion.taunt", "wiki:Taunt.png", True),
        ("board.tavern", "wiki:Board.png", False),
        ("fx.damage", "resources.assets:Splat", True),
        ("fx.damage", "joust:inplay_minion", False),
    ],
)
def test_sources_follow_the_contract(key, source, allowed):
    assert source_allowed(key, source) is allowed

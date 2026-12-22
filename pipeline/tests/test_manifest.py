"""AC5 on a synthetic client: the pack, its manifest, current.json, a rebuild that rewrites nothing, and verify."""

import gzip
import hashlib
import io
import json
import sys

import brotli
import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont
from scene_fakes import scene_pack
from text_fakes import fonts, strings, text_scene

from hp_assets import art, renders, verify
from hp_assets import build as build_module
from hp_assets.client import Client
from hp_assets.manifest import (
    PRECOMPRESSED,
    REQUIRED_KEYS,
    PackImage,
    compressed,
    lossless_webp,
    precompress,
    source_allowed,
    unpacks_to,
    webp_lossy,
    write_if_changed,
)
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


def synthetic_images(client, specs, wiki_dir, guard):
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


def synthetic_models(client, root, raw_keys, cache, jobs, guard):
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
    if "/bgs/" in url and url.endswith("/512x/BG19_010.png"):  # a card render, ruRU and enUS
        buffer = io.BytesIO()
        Image.new("RGBA", (512, 776), (30, 90, 200, 255)).save(buffer, "PNG")
        return buffer.getvalue()
    return None


def scene_with_text(root) -> dict:
    """The synthetic scene with the instances that hold the text section's UberTexts."""
    behaviours = {group: {key: instance["behaviours"] for key, instance in instances.items()}
                  for group, instances in text_scene().items()}
    return scene_pack(root, behaviours)[0]


@pytest.fixture
def pack(tmp_path, monkeypatch):
    monkeypatch.setattr(build_module, "collect_images", synthetic_images)
    monkeypatch.setattr(build_module, "collect_models", synthetic_models)
    scene_saw: list[tuple[bool, bool]] = []

    def scene_step(client, root, cache, jobs, guard):
        # the tile portraits read the heroes of cards.json and the art's textures (QA P2g Q6, review m1)
        scene_saw.append(((root / "cards.json").is_file(), (root / "art-sources.json").is_file()))
        return scene_with_text(root)

    monkeypatch.setattr(build_module, "collect_scene", scene_step)
    monkeypatch.setattr(build_module, "client_sources", lambda client, cache, guard: (fonts, strings))
    monkeypatch.setattr(build_module, "client_card_tags", lambda client, cache, guard: {})
    monkeypatch.setattr(build_module, "numbers_font", lambda client, spec: ImageFont.load_default(64))
    monkeypatch.setattr(renders, "cdn_draws", lambda card: False)  # the site's CDN, never the network
    keys = tmp_path / "keys.toml"
    keys.write_text(KEYS, encoding="utf-8")
    client = Client(game=tmp_path / "game", product="hs_beta", build=BUILD, unity="6000.3.25f1")
    out = tmp_path / "hs-assets"

    def run(guard=build_module.hs.no_guard):
        return build_module.build(client, out, keys, out / ".cache", 2, fetch, client_art=False, guard=guard)

    run()
    run.scene_saw = scene_saw
    return out, run


def test_the_scene_step_runs_after_cards_json_and_the_art(pack):
    _, run = pack
    assert run.scene_saw == [(True, True)]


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
    assert manifest["art"] == {"pattern": "art/{cardId}.webp", "encoding": art.ENCODING, "alias": {}, "size": 512,
                               "count": 1, "cards": 1, "missing": ["BGS_004"], "excludedTypes": ["ENCHANTMENT"],
                               "excluded": 0, "sources": "art-sources.json", "fallback": ["BG19_010"]}
    assert manifest["precompressed"] == PRECOMPRESSED
    assert manifest["renders"] == {
        "pattern": "renders/{lang}/{cardId}.webp", "locales": {"ru": "ruRU", "en": "enUS"}, "version": "latest",
        "source": "hsjson:{kind}/latest/{locale}/512x/{cardId}", "kinds": ["bgs", "render"],
        "types": list(renders.TYPES), "encoding": renders.ENCODING, "size": [512, 776], "count": {"ru": 1, "en": 1},
        "missing": {"ru": ["BGS_004"], "en": ["BGS_004"]}, "cdnPlaceholder": ["BGS_004"],
        "composed": {"source": "composed:hand.minion.premium", "fit": None, "cards": []}}
    assert list(manifest).index("renders") == list(manifest).index("art") + 1
    assert manifest["cardsSource"] == "hsjson:1"
    assert manifest["models"]["minion.frame"]["nodes"][0]["mesh"]["submeshes"] == 1
    assert manifest["fonts"]["numbers"]["glyphs"] == "0123456789+-,./kMB?"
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


def drop_index(root):
    """A pack of before the build wrote files.json: a stale index is a problem of its own (tests/test_files.py)."""
    for path in root.glob("files.json*"):
        path.unlink()


def test_a_pack_for_the_site_is_named_by_its_manifest(pack):
    """`<build>-<8 of the manifest's sha256>`, as `site-pack/current.json` names it."""
    out, _ = pack
    sha = hashlib.sha256((out / BUILD / "manifest.json").read_bytes()).hexdigest()[:8]
    site = (out / BUILD).rename(out / f"{BUILD}-{sha}")
    assert verify.verify(site)[0] == [f"{out / 'current.json'} does not point at {site.name}"]
    (out / "current.json").write_text(json.dumps({"build": site.name}), encoding="utf-8")
    assert verify.verify(site)[0] == []
    other = site.rename(out / f"{BUILD}-00000000")
    assert f"folder {other.name} is not named by its manifest.json, whose sha256 starts with {sha}" in (
        verify.verify(other)[0])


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
        (lambda m: m["client"].update(build="1.0"), "client.build '1.0' is not"),
        (lambda m: m["models"]["minion.frame"]["nodes"][0]["mesh"].update(sha256="0" * 64), "models.minion.frame"),
        (lambda m: m["models"]["minion.frame"]["nodes"][0].update(matrix=[1, 0]), "matrix is not 4x4"),
        (lambda m: m["models"]["minion.frame"]["nodes"][0]["materials"][0].update(source="https://x/frame.json"),
         "source 'https://x/frame.json' is not allowed"),
        (lambda m: m["fonts"]["numbers"].update(source="fonts/Belwe.ttf"), "fonts.numbers: source"),
        (lambda m: m["art"].update(alias={"BGS_004": "BG19_010"}), "art listed as missing but present"),
        (lambda m: m["renders"]["count"].update(ru=5), "renders.count.ru is 5, renders/ru holds 1 files"),
        (lambda m: m["renders"]["missing"].update(en=[]), "cards with neither a render (en) nor a missing entry"),
        (lambda m: m["renders"]["missing"]["ru"].append("BG19_010"), "renders ru listed as missing but present"),
        (lambda m: m["renders"]["missing"]["ru"].append("BG_NOT_A_CARD"), "renders ru for cards not in cards.json"),
        (lambda m: m["renders"].update(source="https://cdn.hearthpulse.net/api/card-image/{cardId}/full.webp"),
         "renders source"),
        (lambda m: m["renders"].update(version="258741"), "renders source"),
        (lambda m: m["renders"].update(pattern="renders/{cardId}.png"), "renders pattern/locales"),
        (lambda m: m["renders"].update(kinds=["bgs", "cdn"]), "renders kinds"),
        (lambda m: m["renders"].update(cdnPlaceholder=["BG19_010"]), "cdnPlaceholder names a card"),
        (lambda m: m["renders"].update(cdnPlaceholder=[{}]), "cdnPlaceholder names a card"),
        (lambda m: m["renders"].update(size=[64, 97]), "renders size is [64, 97]"),
        (lambda m: m["renders"].update(size=[512, 774]),
         "renders/en/BG19_010.webp is WEBP 512x776, expected WEBP 512x774"),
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


def test_every_json_and_mesh_of_the_pack_has_its_brotli_and_gzip_copy(pack):
    out, _ = pack
    files = sorted((out / BUILD).rglob("*.json"))
    meshes = sorted((out / BUILD / "scene" / "mesh").glob("*.bin"))
    packed = sorted((out / BUILD / "scene").glob("meshes.*.bin"))
    assert {"manifest.json", "cards.json", "art-sources.json", "scene.json", "index.json"} <= {f.name for f in files}
    assert meshes  # the fake scene step writes no meshes file (scene/build.py does; test_scene_verify)
    assert PRECOMPRESSED["files"] == ["*.json", "scene/mesh/*.bin", "scene/meshes.*.bin"]
    meshes = [*meshes, *packed]
    for file in [*files, *meshes]:
        for suffix in (".br", ".gz"):
            copy = file.with_name(file.name + suffix)
            assert unpacks_to(copy.read_bytes(), suffix, file.read_bytes()), copy


def test_a_gzip_copy_holds_no_time_so_two_clean_builds_write_the_same_bytes(monkeypatch):
    """Review P2h m4: two calls within one second are equal without `mtime=0` too; the header's time field is not."""
    assert compressed(b"{}", ".gz")[4:8] == bytes(4)
    first = compressed(b'{"a": 1}', ".gz")
    monkeypatch.setattr("time.time", lambda: 1_796_744_591.0)
    assert compressed(b'{"a": 1}', ".gz") == first


def test_a_compressed_copy_without_its_file_goes_and_a_stale_one_is_written_again(tmp_path):
    (tmp_path / "scene" / "mesh").mkdir(parents=True)
    (tmp_path / "scene" / "a.json").write_text('{"a": 1}', encoding="utf-8")
    (tmp_path / "scene" / "gone.json.br").write_bytes(compressed(b"{}", ".br"))
    (tmp_path / "scene" / "a.json.gz").write_bytes(compressed(b'{"a": 0}', ".gz"))
    (tmp_path / "scene" / "mesh" / "m.bin").write_bytes(bytes(range(64)) * 4)
    (tmp_path / "scene" / "mesh" / "m.bin.br").write_bytes(compressed(b"old", ".br", text=False))
    (tmp_path / "scene" / "mesh" / "gone.bin.gz").write_bytes(compressed(b"old", ".gz"))
    assert precompress(tmp_path) == 2
    assert sorted(p.name for p in (tmp_path / "scene").iterdir()) == ["a.json", "a.json.br", "a.json.gz", "mesh"]
    assert sorted(p.name for p in (tmp_path / "scene" / "mesh").iterdir()) == ["m.bin", "m.bin.br", "m.bin.gz"]
    assert gzip.decompress((tmp_path / "scene" / "a.json.gz").read_bytes()) == b'{"a": 1}'  # QA P2h Q2: not through
    assert brotli.decompress((tmp_path / "scene" / "mesh" / "m.bin.br").read_bytes()) == bytes(range(64)) * 4


def test_a_pack_of_p2h_needs_no_mesh_copies_and_its_old_pattern_still_names_every_json(pack):
    out, _ = pack
    root = out / BUILD
    for copy in [*(root / "scene" / "mesh").glob("*.bin.br"), *(root / "scene" / "mesh").glob("*.bin.gz")]:
        copy.unlink()
    edit_manifest(out, lambda m: m.update(precompressed={"files": "*.json", "suffixes": [".br", ".gz"]}))
    for suffix in (".br", ".gz"):
        (root / f"manifest.json{suffix}").write_bytes(compressed((root / "manifest.json").read_bytes(), suffix))
    drop_index(root)
    assert verify.verify(root)[0] == []
    (root / "cards.json.gz").unlink()
    assert verify.verify(root)[0] == ["cards.json.gz is missing (manifest.precompressed)"]


@pytest.mark.parametrize(
    ("damage", "message"),
    [
        (lambda root: (root / "cards.json").write_text("{}", encoding="utf-8"),
         "cards.json.br does not unpack to cards.json"),
        (lambda root: (root / "scene" / "scene.json.gz").unlink(), "scene/scene.json.gz is missing"),
        (lambda root: (root / "art-sources.json.br").write_bytes(b"not brotli"),
         "art-sources.json.br does not unpack to art-sources.json"),
        (lambda root: (root / "scene" / "old.json.br").write_bytes(compressed(b"{}", ".br")),
         "unlisted file in the pack: scene/old.json.br"),
        (lambda root: (root / "cards.json.gz").write_bytes(compressed(b"{}", ".gz")),  # QA P2h Q2: a stale gzip copy
         "cards.json.gz does not unpack to cards.json"),
        (lambda root: next((root / "scene" / "mesh").glob("*.bin.br")).write_bytes(compressed(b"", ".br", text=False)),
         ".bin.br does not unpack to scene/mesh/"),
        (lambda root: next((root / "scene" / "mesh").glob("*.bin.gz")).unlink(), ".bin.gz is missing"),
        (lambda root: (root / "scene" / "mesh" / "old.bin.gz").write_bytes(compressed(b"", ".gz")),
         "unlisted file in the pack: scene/mesh/old.bin.gz"),
    ],
)
def test_verify_reports_a_compressed_copy_that_is_not_its_json(pack, capsys, damage, message):
    out, _ = pack
    damage(out / BUILD)
    assert verify.main([str(out / BUILD)]) == 1
    assert message in capsys.readouterr().out


@pytest.mark.parametrize(("section", "quality"), [("art", 50), ("renders", 60), ("art", 85.5)])
def test_verify_takes_a_lossy_quality_only_from_the_floor(pack, capsys, section, quality):
    """QA P2h Q3: the owner's condition (compression nobody sees) as a floor the pack's own numbers must keep."""
    out, _ = pack
    edit_manifest(out, lambda m: m[section]["encoding"].update(quality=quality))
    assert verify.main([str(out / BUILD)]) == 1
    assert f"{section}.encoding quality {quality!r} is under the pack's floor 85" in capsys.readouterr().out


def test_verify_reports_lossless_art_in_a_lossy_pack(pack, capsys):
    out, _ = pack
    (out / BUILD / "art" / "BG19_010.webp").write_bytes(lossless_webp(Image.new("RGB", (512, 512), "green")))
    assert verify.main([str(out / BUILD)]) == 1
    assert "art/BG19_010.webp is not lossy WebP as art.encoding says" in capsys.readouterr().out


def test_a_pack_with_lossless_art_gets_it_lossy_on_the_next_build(pack):
    """The live pack before P2h: no `art.encoding`, lossless art, no compressed JSON."""
    out, run = pack
    root = out / BUILD
    (root / "art" / "BG19_010.webp").write_bytes(lossless_webp(Image.new("RGB", (512, 512), "green")))
    edit_manifest(out, lambda m: (m["art"].pop("encoding"), m.pop("precompressed")))
    for copy in [*root.rglob("*.json.br"), *root.rglob("*.json.gz")]:
        copy.unlink()
    drop_index(root)
    assert verify.verify(root)[0] == []  # an old pack passes as it is
    run()
    assert webp_lossy((root / "art" / "BG19_010.webp").read_bytes()) is True
    assert (root / "manifest.json.br").is_file()
    assert verify.verify(root)[0] == []


def test_verify_wants_the_armor_of_a_playable_hero_in_cards_json(pack, capsys):
    out, _ = pack
    path = out / BUILD / "cards.json"
    cards_data = json.loads(path.read_text(encoding="utf-8"))
    hero = {**cards_data["BG19_010"], "type": "HERO", "battlegroundsHero": True, "golden": None, "normal": None}
    cards_data["BG19_010"] = hero
    path.write_text(json.dumps(cards_data), encoding="utf-8")
    precompress(out / BUILD)
    assert verify.main([str(out / BUILD)]) == 1
    assert "cards.json: 1 playable Battlegrounds heroes or skins without armor: ['BG19_010']" in capsys.readouterr().out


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
        ("fx.damage", "initial_base_global-1-mesh-0.unity3d:ribbon:pPlane2", True),  # a name with a colon (P2l)
        ("fx.damage", "joust:inplay_minion", False),
    ],
)
def test_sources_follow_the_contract(key, source, allowed):
    assert source_allowed(key, source) is allowed


def test_verify_reports_files_the_manifest_does_not_name(pack, capsys):
    out, _ = pack
    (out / BUILD / "ui" / "stale.webp").write_bytes(b"x")
    (out / BUILD / "renders" / "BG19_010.webp").write_bytes(b"x")
    (out / BUILD / "fonts" / "Belwe.ttf").write_bytes(b"x")
    assert verify.main([str(out / BUILD)]) == 1
    printed = capsys.readouterr().out
    assert "unlisted file in the pack: ui/stale.webp" in printed
    assert "unlisted file in the pack: renders/BG19_010.webp" in printed
    assert "font file in the pack: fonts/Belwe.ttf" in printed


def snapshot(out):
    return {p.relative_to(out).as_posix(): p.read_bytes() for p in out.rglob("*") if p.is_file()
            and ".cache" not in p.parts}


def test_a_failed_build_leaves_the_live_pack_and_current_json(pack, monkeypatch):
    out, run = pack
    before = snapshot(out)

    def broken(*args):
        raise RuntimeError("models failed")

    monkeypatch.setattr(build_module, "collect_models", broken)
    with pytest.raises(RuntimeError):
        run()
    assert snapshot(out) == before
    assert not (out / f".{BUILD}.staging").exists()
    assert verify.main([str(out / BUILD)]) == 0


def test_a_pack_that_fails_verify_is_not_swapped_in(pack, monkeypatch):
    out, run = pack
    before = snapshot(out)
    monkeypatch.setattr(build_module, "collect_images",
                        lambda *a: [i for i in synthetic_images(*a) if i.key != "fx.damage"])
    with pytest.raises(build_module.BuildError, match=r"required key fx\.damage"):
        run()
    assert snapshot(out) == before


def test_the_game_starting_mid_build_stops_it_and_keeps_the_live_pack(pack):
    out, run = pack
    before = snapshot(out)
    calls = []

    def guard(force=False):
        calls.append(force)
        if len(calls) == 1:
            raise build_module.hs.ClientRunning(["Hearthstone.exe"])

    with pytest.raises(build_module.hs.ClientRunning):
        run(guard)
    assert snapshot(out) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_a_wiki_image_must_be_the_pinned_version(tmp_path):
    Image.new("RGBA", (4, 4), "red").save(tmp_path / "attack.png")
    digest = build_module.sha256_hex((tmp_path / "attack.png").read_bytes())
    spec = build_module.KeySpec("minion.attack", kind="wiki", wiki="attack.png", wiki_sha256=digest)
    image = build_module.wiki_image(spec, tmp_path)
    assert (image.source, image.source_sha256) == ("wiki:attack.png", digest)
    with pytest.raises(build_module.BuildError, match="not the pinned version"):
        build_module.wiki_image(build_module.KeySpec("minion.attack", kind="wiki", wiki="attack.png",
                                                     wiki_sha256="0" * 64), tmp_path)
    with pytest.raises(build_module.BuildError, match="HP_WIKI_DIR"):
        build_module.wiki_image(spec, None)


def test_a_failed_second_rename_puts_the_live_pack_back(pack, monkeypatch):
    out, run = pack
    before = snapshot(out)
    real_rename = build_module.rename

    def staging_locked(source, target):
        if source.name.endswith(".staging"):
            raise build_module.PackBusy("a file of the new pack is open")
        real_rename(source, target)

    monkeypatch.setattr(build_module, "rename", staging_locked)
    with pytest.raises(build_module.PackBusy):
        run()
    assert snapshot(out) == before
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]


@pytest.mark.skipif(sys.platform != "win32", reason="Windows refuses to rename a folder with an open file")
def test_an_open_file_in_the_live_pack_stops_the_swap_and_keeps_the_pack(pack, monkeypatch):
    out, run = pack
    before = snapshot(out)
    monkeypatch.setattr(build_module, "SWAP_PAUSE", 0)
    with (out / BUILD / "manifest.json").open("rb"), pytest.raises(build_module.PackBusy, match="Close the dev server"):
        run()
    assert snapshot(out) == before
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]
    run()
    assert verify.main([str(out / BUILD)]) == 0


def test_a_pack_left_as_old_by_an_interrupted_swap_comes_back(pack):
    out, run = pack
    (out / BUILD).rename(out / f".{BUILD}.old")
    run()
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]
    assert verify.main([str(out / BUILD)]) == 0

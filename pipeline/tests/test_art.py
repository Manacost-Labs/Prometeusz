"""Portraits from the client (AC6, "Точь-в-точь"): CardDef -> texture name -> cardtexture bundle, on fakes; lossy
WebP q85 (P2h), the CardDefs read once per client build (review P2g m5)."""

import io
import json
from pathlib import Path

import numpy as np
import pytest
from fakes import FakeClient, FakeObject, InlinePool, texture
from PIL import Image

from hp_assets import art
from hp_assets.client import ClientRunning
from hp_assets.manifest import lossless_webp, webp_lossy

CARDDEF = "carddef_base_global-00000001-prefab-0.unity3d"
PORTRAITS_A = "cardtexture_base_global-00000001-texture-0.unity3d"
PORTRAITS_B = "cardtexture_base_global-00000002-texture-0.unity3d"


def carddef(path_id: int, card: str, portrait: str) -> list[FakeObject]:
    go = FakeObject(path_id, "GameObject", card)
    behaviour = FakeObject(path_id + 1, "MonoBehaviour", tree={"m_GameObject": {"m_PathID": path_id},
                                                                "m_PortraitTexturePath": portrait})
    return [go, behaviour]


def client(extra_textures=()) -> FakeClient:
    return FakeClient({
        CARDDEF: [
            *carddef(10, "BG19_010", "HS26-001_M.tif:aaaa"),
            *carddef(20, "BG19_010_G", "HS26-001_M.tif:aaaa"),
            *carddef(30, "BGS_004", "HS26-404_M.psd:bbbb"),
            *carddef(40, "CORE_CS2_029", "HS26-999_M.tif:cccc"),
            *carddef(50, "TB_BaconShop_HERO_50", "HS26-050_M.tif:dddd"),
        ],
        PORTRAITS_A: [texture(1, "HS26-001_M", Image.new("RGBA", (512, 512), "red")),
                      texture(2, "HS26-999_M", Image.new("RGBA", (512, 512), "black"))],
        PORTRAITS_B: [texture(3, "HS26-050_M", Image.new("RGBA", (512, 512), "blue")), *extra_textures],
    })


BG = {"BG19_010", "BG19_010_G", "BGS_004", "TB_BaconShop_HERO_50"}


def colour_at(path: Path, xy=(5, 5)) -> tuple[int, ...]:
    with Image.open(path) as image:
        return image.convert("RGB").getpixel(xy)


def near(colour: tuple[int, ...], expected: tuple[int, ...], slack: int = 3) -> bool:
    """Lossy WebP moves a flat colour by a level or two."""
    return all(abs(a - b) <= slack for a, b in zip(colour, expected, strict=True))


def test_carddef_names_each_cards_portrait_and_skips_other_cards():
    portraits = art.carddef_portraits(client(), BG)
    assert portraits == {"BG19_010": "HS26-001_M", "BG19_010_G": "HS26-001_M", "BGS_004": "HS26-404_M",
                         "TB_BaconShop_HERO_50": "HS26-050_M"}


def test_client_art_writes_one_file_per_portrait(tmp_path):
    result = art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert sorted(p.name for p in (tmp_path / "art").iterdir()) == ["BG19_010.webp", "TB_BaconShop_HERO_50.webp"]
    assert result["BG19_010_G"] == art.ArtFile("BG19_010", f"{PORTRAITS_A}:HS26-001_M", 512, 512)
    assert result["TB_BaconShop_HERO_50"].source == f"{PORTRAITS_B}:HS26-050_M"
    assert "BGS_004" not in result
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))


def test_a_portrait_found_nowhere_does_not_rescan_the_bundles(tmp_path):
    first = client()
    art.client_art(first, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    known = json.loads((tmp_path / "cache" / "portraits-37.2.0.1.json").read_text(encoding="utf-8"))
    assert known["HS26-404_M"] is None
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == []  # the CardDefs are kept per build as well


def test_a_lost_file_reopens_only_its_bundle(tmp_path):
    art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    (tmp_path / "art" / "TB_BaconShop_HERO_50.webp").unlink()
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == [PORTRAITS_B]
    assert (tmp_path / "art" / "TB_BaconShop_HERO_50.webp").is_file()


def test_a_texture_name_in_two_bundles_comes_from_the_first(tmp_path):
    twin = texture(9, "HS26-001_M", Image.new("RGBA", (512, 512), "green"))
    result = art.client_art(client([twin]), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BG19_010"].source == f"{PORTRAITS_A}:HS26-001_M"
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))


def test_the_guard_runs_before_each_carddef_and_portrait_bundle(tmp_path):
    calls = []
    fake = client()
    art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1, guard=lambda: calls.append(fake.opened[:]))
    assert calls == [[], [CARDDEF], [CARDDEF, PORTRAITS_A]]


def test_the_process_pool_path_writes_the_same_files_and_guards_each_bundle(tmp_path, monkeypatch):
    fake = client()
    monkeypatch.setattr(art, "ProcessPoolExecutor", InlinePool)
    monkeypatch.setattr(art, "export_bundle", lambda path, unity, wanted: art.scan_portraits(
        fake.load(Path(path)).objects, Path(path).name, wanted))
    calls = []
    result = art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=4, guard=lambda: calls.append(1))
    assert len(calls) == 3  # one carddef bundle, two portrait bundles
    assert sorted(p.name for p in (tmp_path / "art").iterdir()) == ["BG19_010.webp", "TB_BaconShop_HERO_50.webp"]
    assert result["BG19_010_G"].card == "BG19_010"


def test_the_game_starting_while_portraits_are_read_stops_before_the_next_bundle(tmp_path, monkeypatch):
    fake = client()
    monkeypatch.setattr(art, "ProcessPoolExecutor", InlinePool)
    monkeypatch.setattr(art, "export_bundle", lambda path, unity, wanted: art.scan_portraits(
        fake.load(Path(path)).objects, Path(path).name, wanted))
    calls = []

    def guard():  # 1: the carddef bundle, 2: after the first portrait bundle
        calls.append(1)
        if len(calls) == 2:
            raise ClientRunning(["Hearthstone.exe"])

    with pytest.raises(ClientRunning):
        art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=4, guard=guard)
    assert PORTRAITS_B not in fake.opened


def detailed(size: int = 64) -> Image.Image:
    """A picture with detail, where lossy coding shows (a flat colour comes out almost exact either way)."""
    rng = np.random.default_rng(5)
    return Image.fromarray(rng.integers(0, 256, (size, size, 3), dtype=np.uint8), "RGB")


def hidden_pattern(size: int = 64) -> tuple[Image.Image, np.ndarray]:
    """Gradients and a checker, the left half fully transparent: (RGBA picture, its RGB as int)."""
    y, x = np.indices((size, size))
    rgb = np.stack([(x * 4) % 256, (y * 4) % 256, ((x // 8 + y // 8) % 2) * 200 + 30], axis=2).astype(np.uint8)
    alpha = np.full((size, size), 255, np.uint8)
    alpha[:, : size // 2] = 0
    return Image.fromarray(np.dstack([rgb, alpha]), "RGBA"), rgb.astype(int)


def test_a_portrait_is_lossy_q85_and_an_opaque_one_carries_no_alpha():
    data = art.art_webp(detailed().convert("RGBA"))
    assert webp_lossy(data) is True
    assert b"ALPH" not in data  # libwebp leaves the plane out of an opaque picture: RGBA and RGB give one file
    assert data == art.art_webp(detailed())
    assert art.ENCODING == {"format": "webp", "quality": 85, "method": 6, "alphaQuality": 100, "exact": True}


def test_a_portrait_with_transparency_keeps_its_alpha_exact_and_the_colour_under_it():
    """A slot of an opaque material shows the colour where alpha is 0 (P2h: the stat gems lost theirs)."""
    image, colour = hidden_pattern()
    with Image.open(io.BytesIO(art.art_webp(image))) as back:
        rgba = np.asarray(back.convert("RGBA")).astype(int)
    assert np.array_equal(rgba[..., 3], np.asarray(image)[..., 3])
    assert np.abs(rgba[:, :32, :3] - colour[:, :32]).mean() < 15  # flattened without `exact`: 57


def test_again_writes_every_portrait_anew_and_otherwise_none(tmp_path):
    """A pack built before P2h holds lossless portraits: the art step writes each again when the encoding changed."""
    first = client()
    art.client_art(first, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    old = tmp_path / "art" / "BG19_010.webp"
    old.write_bytes(lossless_webp(Image.new("RGBA", (512, 512), "red")))
    kept = client()
    art.client_art(kept, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert kept.opened == [] and webp_lossy(old.read_bytes()) is False
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1, again=True)
    assert again.opened == [PORTRAITS_A, PORTRAITS_B]
    assert all(webp_lossy(path.read_bytes()) for path in (tmp_path / "art").iterdir())


def test_the_carddefs_are_read_once_per_client_build(tmp_path):
    fake = client()
    portraits = art.carddef_portraits(fake, BG, cache=tmp_path)
    assert art.carddefs(fake, tmp_path) == {
        "BG19_010": {"m_PortraitTexturePath": "HS26-001_M"}, "BG19_010_G": {"m_PortraitTexturePath": "HS26-001_M"},
        "BGS_004": {"m_PortraitTexturePath": "HS26-404_M"}, "CORE_CS2_029": {"m_PortraitTexturePath": "HS26-999_M"},
        "TB_BaconShop_HERO_50": {"m_PortraitTexturePath": "HS26-050_M"}}
    assert fake.opened == [CARDDEF]
    assert portraits == art.carddef_portraits(client(), BG)  # without a cache: read each time, the same answer
    other = client()
    other.build = "37.4.0.1"  # another client build reads its own
    art.carddefs(other, tmp_path)
    assert other.opened == [CARDDEF]


def test_a_carddef_names_its_tile_materials_and_a_later_behaviour_overrides_a_field():
    go = FakeObject(10, "GameObject", "TB_BaconShop_HERO_50")
    first = FakeObject(11, "MonoBehaviour", tree={"m_GameObject": {"m_PathID": 10},
                                                   "m_PortraitTexturePath": "HS26-050_M.tif:dddd",
                                                   "m_HistoryTileFullPortraitPath": "Old_HistoryTile.mat:1"})
    later = FakeObject(12, "MonoBehaviour", tree={"m_GameObject": {"m_PathID": 10},
                                                   "m_LeaderboardTileFullPortraitPath": "HS26-050_Leaderboard.mat:2",
                                                   "m_HistoryTileFullPortraitPath": "New_HistoryTile.mat:3"})
    other = FakeObject(13, "MonoBehaviour", tree={"m_GameObject": {"m_PathID": 99}, "m_Script": {}})
    found = art.read_carddefs(FakeClient({CARDDEF: [go, first, later, other]}))
    assert found == {"TB_BaconShop_HERO_50": {"m_PortraitTexturePath": "HS26-050_M",
                                              "m_LeaderboardTileFullPortraitPath": "HS26-050_Leaderboard",
                                              "m_HistoryTileFullPortraitPath": "New_HistoryTile"}}

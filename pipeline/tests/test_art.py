"""Portraits from the client (AC6, "Точь-в-точь"): CardDef -> texture name -> cardtexture bundle, on fakes."""

import json
from pathlib import Path

import pytest
from fakes import FakeClient, FakeObject, InlinePool, texture
from PIL import Image

from hp_assets import art
from hp_assets.client import ClientRunning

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
    with Image.open(tmp_path / "art" / "BG19_010.webp") as image:
        assert image.getpixel((5, 5))[:3] == (255, 0, 0)


def test_a_portrait_found_nowhere_does_not_rescan_the_bundles(tmp_path):
    first = client()
    art.client_art(first, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    known = json.loads((tmp_path / "cache" / "portraits-37.2.0.1.json").read_text(encoding="utf-8"))
    assert known["HS26-404_M"] is None
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == [CARDDEF]


def test_a_lost_file_reopens_only_its_bundle(tmp_path):
    art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    (tmp_path / "art" / "TB_BaconShop_HERO_50.webp").unlink()
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == [CARDDEF, PORTRAITS_B]
    assert (tmp_path / "art" / "TB_BaconShop_HERO_50.webp").is_file()


def test_a_texture_name_in_two_bundles_comes_from_the_first(tmp_path):
    twin = texture(9, "HS26-001_M", Image.new("RGBA", (512, 512), "green"))
    result = art.client_art(client([twin]), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BG19_010"].source == f"{PORTRAITS_A}:HS26-001_M"
    with Image.open(tmp_path / "art" / "BG19_010.webp") as image:
        assert image.getpixel((5, 5))[:3] == (255, 0, 0)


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

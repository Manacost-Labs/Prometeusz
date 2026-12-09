"""Portraits from the client (AC6, "Точь-в-точь"): CardDef -> texture GUID -> the cardtexture bundle's container, on
fakes (QA P2h Q1); lossy WebP q85 (P2h), the CardDefs read once per client build (review P2g m5)."""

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


def bundle(*textures: tuple[int, str, str, str]) -> list[FakeObject]:
    """A cardtexture bundle: (path id, name, GUID, colour) per texture, and the AssetBundle whose container keys each
    by its GUID."""
    container = [[guid, {"preloadIndex": 0, "asset": {"m_FileID": 0, "m_PathID": path_id}}]
                 for path_id, _, guid, _ in textures]
    return [FakeObject(1, "AssetBundle", tree={"m_Container": container}),
            *(texture(path_id, name, Image.new("RGBA", (512, 512), colour)) for path_id, name, _, colour in textures)]


def client(extra_textures=()) -> FakeClient:
    return FakeClient({
        CARDDEF: [
            *carddef(10, "BG19_010", "HS26-001_M.tif:aaaa"),
            *carddef(20, "BG19_010_G", "HS26-001_M.tif:aaaa"),
            *carddef(30, "BGS_004", "HS26-404_M.psd:bbbb"),
            *carddef(40, "CORE_CS2_029", "HS26-999_M.tif:cccc"),
            *carddef(50, "TB_BaconShop_HERO_50", "HS26-050_M.tif:dddd"),
        ],
        PORTRAITS_A: bundle((11, "HS26-001_M", "aaaa", "red"), (12, "HS26-999_M", "cccc", "black")),
        PORTRAITS_B: bundle((13, "HS26-050_M", "dddd", "blue"), *extra_textures),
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
    assert portraits == {"BG19_010": "HS26-001_M.tif:aaaa", "BG19_010_G": "HS26-001_M.tif:aaaa",
                         "BGS_004": "HS26-404_M.psd:bbbb", "TB_BaconShop_HERO_50": "HS26-050_M.tif:dddd"}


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
    assert known["version"] == 2 and known["textures"]["bbbb"] is None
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


def test_a_texture_of_the_same_name_and_another_guid_is_not_the_cards_portrait(tmp_path):
    """QA P2h Q1: BGFYM_009's LT03-059_M is in texture-9; the first bundle by name holds another LT03-059_M."""
    fake = client([(19, "HS26-001_M", "ffff", "green")])
    fake.files[PORTRAITS_A] = bundle((12, "HS26-999_M", "cccc", "black"))
    fake.files["cardtexture_base_global-00000000-texture-0.unity3d"] = bundle((9, "HS26-001_M", "eeee", "white"))
    fake.files[PORTRAITS_B] = bundle((13, "HS26-050_M", "dddd", "blue"), (14, "HS26-001_M", "aaaa", "red"))
    result = art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BG19_010"].source == f"{PORTRAITS_B}:HS26-001_M"
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))


def test_two_textures_of_one_name_in_one_bundle_are_told_apart_by_the_carddefs_guid(tmp_path):
    """QA P2h Q1: 37.2 holds two 512x512 textures under each of 14 portrait names, 11 of them in one bundle; the one
    first in the bundle used to win."""
    fake = client()
    fake.files[PORTRAITS_A] = bundle((11, "HS26-001_M", "0000", "green"), (12, "HS26-999_M", "cccc", "black"),
                                     (15, "HS26-001_M", "aaaa", "red"))
    art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))


def test_the_file_is_labelled_by_the_texture_the_guid_names_not_by_the_carddefs_name(tmp_path):
    """37.2: three hero CardDefs name `<name>_HP` while their GUID's texture is `<name>_H` (the tile material shows
    that one): art-sources.json names the texture the file holds."""
    fake = client()
    fake.files[PORTRAITS_A] = bundle((11, "HS26-001_N", "aaaa", "red"), (12, "HS26-999_M", "cccc", "black"))
    result = art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BG19_010"].source == f"{PORTRAITS_A}:HS26-001_N"


def test_two_guids_of_the_same_pixels_share_one_file_named_after_the_first_card(tmp_path):
    """37.2: 47 golden cards name a texture of their own whose pixels are their normal card's: one file, not two."""
    fake = client()
    fake.files[CARDDEF] = [*fake.files[CARDDEF][:2], *carddef(20, "BG19_010_G", "HS26-001_M.tif:ffff"),
                           *fake.files[CARDDEF][4:]]
    fake.files[PORTRAITS_B] = bundle((13, "HS26-050_M", "dddd", "blue"), (14, "HS26-001_M", "ffff", "red"))
    result = art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BG19_010_G"] == result["BG19_010"] == art.ArtFile("BG19_010", f"{PORTRAITS_A}:HS26-001_M", 512, 512)
    again = client()
    again.files.update(fake.files)
    assert art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1) == result
    assert again.opened == []  # the copy is not looked for again


def test_a_portrait_no_cardtexture_bundle_holds_is_found_among_the_premium_ones(tmp_path):
    """37.2: BG22_HERO_201_SKIN_F's GUID names a texture of a portpremium bundle; those open only for what is left."""
    premium = "portpremium_base_global-00000001-texture-0.unity3d"
    fake = client()
    fake.files[premium] = bundle((21, "HS26-404_M", "bbbb", "green"))
    result = art.client_art(fake, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BGS_004"].source == f"{premium}:HS26-404_M"
    assert fake.opened == [CARDDEF, PORTRAITS_A, PORTRAITS_B, premium]
    found = client()
    found.files[premium] = bundle((21, "HS26-404_M", "bbbb", "green"))
    found.files[PORTRAITS_B] = bundle((13, "HS26-050_M", "dddd", "blue"), (22, "HS26-404_M", "bbbb", "green"))
    art.client_art(found, BG, tmp_path / "other" / "art", tmp_path / "other" / "cache", jobs=1)
    assert premium not in found.opened


def test_a_file_that_is_not_what_the_list_says_is_written_again(tmp_path):
    """A build that failed after the art step keeps its list; its files went with the staging, and the pack may hold
    another picture under the same name (P2h's by name): that file is looked for again, the others are not."""
    art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    (tmp_path / "art" / "BG19_010.webp").write_bytes(art.art_webp(Image.new("RGBA", (512, 512), "green")))
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == [PORTRAITS_A]
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))


def test_a_kept_list_of_the_earlier_form_or_none_at_all_finds_every_portrait_again(tmp_path):
    """The list of P2h is keyed by name: the build of P2i reads every bundle once and writes the right texture over a
    file the name took (the staging's hard link breaks, the live pack keeps its file). A lost list does not hand the
    client's portraits to HearthstoneJSON."""
    art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    (tmp_path / "art" / "BG19_010.webp").write_bytes(art.art_webp(Image.new("RGBA", (512, 512), "green")))
    known = tmp_path / "cache" / "portraits-37.2.0.1.json"
    known.write_text(json.dumps({"HS26-001_M": [PORTRAITS_A, 512, 512]}), encoding="utf-8")
    again = client()
    result = art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert again.opened == [PORTRAITS_A, PORTRAITS_B]
    assert near(colour_at(tmp_path / "art" / "BG19_010.webp"), (255, 0, 0))
    known.unlink()
    assert art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1) == result


def test_a_card_that_leaves_hearthstonejson_for_the_client_s_portrait_gets_the_client_s_picture(tmp_path):
    """Review P2i m1, the other way: BGS_004 was found nowhere and took HearthstoneJSON's picture under its name; once
    the client's portrait is found (a pipeline that looks for it otherwise drops the kept list), its file is the
    texture, whatever file the name holds."""
    art.client_art(client(), BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    fallback = tmp_path / "art" / "BGS_004.webp"
    fallback.write_bytes(art.art_webp(Image.new("RGB", (512, 512), "blue")))  # what hsjson_art wrote
    known = tmp_path / "cache" / "portraits-37.2.0.1.json"
    known.write_text(json.dumps({"version": 1, "textures": {"bbbb": None}}), encoding="utf-8")
    found = client(extra_textures=((14, "HS26-404_M", "bbbb", "yellow"),))
    result = art.client_art(found, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert result["BGS_004"].source == f"{PORTRAITS_B}:HS26-404_M"
    assert near(colour_at(fallback), (255, 255, 0))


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
    kept = client()  # a file the list does not know is looked for again even without `again`
    art.client_art(kept, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert kept.opened == [PORTRAITS_A] and webp_lossy(old.read_bytes()) is True
    untouched = client()
    art.client_art(untouched, BG, tmp_path / "art", tmp_path / "cache", jobs=1)
    assert untouched.opened == []
    again = client()
    art.client_art(again, BG, tmp_path / "art", tmp_path / "cache", jobs=1, again=True)
    assert again.opened == [PORTRAITS_A, PORTRAITS_B]
    assert all(webp_lossy(path.read_bytes()) for path in (tmp_path / "art").iterdir())


def test_the_carddefs_are_read_once_per_client_build(tmp_path):
    fake = client()
    portraits = art.carddef_portraits(fake, BG, cache=tmp_path)
    assert art.carddefs(fake, tmp_path) == {
        "BG19_010": {"m_PortraitTexturePath": "HS26-001_M.tif:aaaa"},
        "BG19_010_G": {"m_PortraitTexturePath": "HS26-001_M.tif:aaaa"},
        "BGS_004": {"m_PortraitTexturePath": "HS26-404_M.psd:bbbb"},
        "CORE_CS2_029": {"m_PortraitTexturePath": "HS26-999_M.tif:cccc"},
        "TB_BaconShop_HERO_50": {"m_PortraitTexturePath": "HS26-050_M.tif:dddd"}}
    assert fake.opened == [CARDDEF]
    assert portraits == art.carddef_portraits(client(), BG)  # without a cache: read each time, the same answer
    other = client()
    other.build = "37.4.0.1"  # another client build reads its own
    art.carddefs(other, tmp_path)
    assert other.opened == [CARDDEF]
    names_only = client()  # the cache of P2h kept names without GUIDs: read again
    (tmp_path / "carddefs-37.2.0.1.json").write_text(json.dumps({"version": 1, "cards": {}}), encoding="utf-8")
    assert art.carddefs(names_only, tmp_path)["BG19_010"] == {"m_PortraitTexturePath": "HS26-001_M.tif:aaaa"}
    assert names_only.opened == [CARDDEF]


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
    assert found == {"TB_BaconShop_HERO_50": {"m_PortraitTexturePath": "HS26-050_M.tif:dddd",
                                              "m_LeaderboardTileFullPortraitPath": "HS26-050_Leaderboard.mat:2",
                                              "m_HistoryTileFullPortraitPath": "New_HistoryTile.mat:3"}}

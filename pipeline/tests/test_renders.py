"""Card renders (P2c): HearthstoneJSON renders into `renders/<lang>/`, on a fake HTTP; nothing goes to the network."""

import contextlib
import io
import json
import os
import threading
import time
import urllib.error

import pytest
from PIL import Image
from test_manifest import BUILD, pack  # noqa: F401 - `pack` is the synthetic full build, a fixture

from hp_assets import renders
from hp_assets import verify as verify_module
from hp_assets.renders import build as renders_build

CARDS = {
    "BG19_010": {"type": "MINION", "golden": "BG19_010_G", "techLevel": 1},
    "BG19_010_G": {"type": "MINION", "golden": None, "normal": "BG19_010", "techLevel": 1},
    "BGS_004": {"type": "MINION", "golden": None, "techLevel": 2},
    "BG24_Reward_109": {"type": "BATTLEGROUND_QUEST_REWARD"},
    "TB_BaconShop_HERO_50": {"type": "HERO"},
    "BG20_GEM": {"type": "BATTLEGROUND_SPELL"},
    "BG_Ench": {"type": "ENCHANTMENT"},
    "TB_BaconShop_DragBuy": {"type": "GAME_MODE_BUTTON"},
    "BG_Hover": {"type": "MOVE_MINION_HOVER_TARGET"},
}
DAY = 86400.0
NOW = 1_800_000_000.0


def png(color=(200, 30, 30), size=(64, 97)) -> bytes:
    """A card render: opaque, with transparent corners like HearthstoneJSON's."""
    image = Image.new("RGBA", size, (*color, 255))
    for corner in ((0, 0), (size[0] - 1, 0), (0, size[1] - 1), (size[0] - 1, size[1] - 1)):
        image.putpixel(corner, (0, 0, 0, 0))
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


def url(card: str, locale: str = "ruRU", version: str = "latest", kind: str = "bgs") -> str:
    return renders.render_url(kind, version, locale, card)


class FakeHttp:
    """Serves `files` by URL, None (404) for the rest; `fail` URLs raise; records requests and the peak in flight."""

    def __init__(self, files: dict[str, bytes], fail=(), delay: float = 0.0) -> None:
        self.files, self.fail, self.delay = files, set(fail), delay
        self.asked: list[str] = []
        self.lock = threading.Lock()
        self.flying = self.peak = 0

    def __call__(self, address: str) -> bytes | None:
        with self.lock:
            self.asked.append(address)
            self.flying += 1
            self.peak = max(self.peak, self.flying)
        try:
            if self.delay:
                time.sleep(self.delay)
            if address in self.fail:
                raise urllib.error.URLError("connection reset")
            return self.files.get(address)
        finally:
            with self.lock:
                self.flying -= 1


def served() -> dict[str, bytes]:
    """Russian renders of four cards (the golden one and the hero only as Constructed renders), English of two."""
    files = {url(card): png() for card in ("BG19_010", "BG20_GEM")}
    files.update({url(card, kind="render"): png() for card in ("BG19_010_G", "TB_BaconShop_HERO_50")})
    files.update({url(card, "enUS"): png((30, 30, 200)) for card in ("BG19_010", "BG20_GEM")})
    return files


def run(tmp_path, http, cards=CARDS, version="latest", now=NOW, log=None):
    return renders.build_renders(tmp_path / "pack", tmp_path / "cache", cards, version, BUILD, 2, http,
                                 log=log or (lambda line: None), clock=lambda: now)


def files(root) -> dict[str, tuple[bytes, int]]:
    return {p.relative_to(root).as_posix(): (p.read_bytes(), p.stat().st_mtime_ns)
            for p in root.rglob("*") if p.is_file()}


def test_only_cards_that_can_be_shown_whole_are_asked_for():
    assert renders.wanted_cards(CARDS) == ["BG19_010", "BG19_010_G", "BG20_GEM", "BG24_Reward_109", "BGS_004",
                                           "TB_BaconShop_HERO_50"]
    assert renders.probe_cards(CARDS) == ["BG19_010"]


def test_renders_are_written_per_language_and_the_missing_ones_listed(tmp_path):
    section = run(tmp_path, FakeHttp(served()))
    assert section == {
        "pattern": "renders/{lang}/{cardId}.webp",
        "locales": {"ru": "ruRU", "en": "enUS"},
        "version": "latest",
        "source": "hsjson:{kind}/latest/{locale}/512x/{cardId}",
        "kinds": ["bgs", "render"],
        "types": list(renders.TYPES),
        "encoding": {"format": "webp", "quality": 90, "method": 4, "alphaQuality": 100},
        "size": [64, 97],
        "count": {"ru": 4, "en": 2},
        "missing": {"ru": ["BG24_Reward_109", "BGS_004"],
                    "en": ["BG19_010_G", "BG24_Reward_109", "BGS_004", "TB_BaconShop_HERO_50"]},
        "byKind": {"ru": {"render": ["BG19_010_G", "TB_BaconShop_HERO_50"]}, "en": {"render": []}},
    }
    assert sorted(p.name for p in (tmp_path / "pack" / "renders" / "en").iterdir()) == ["BG19_010.webp",
                                                                                       "BG20_GEM.webp"]
    with Image.open(tmp_path / "pack" / "renders" / "en" / "BG19_010.webp") as image:
        assert image.format == "WEBP"
        rgba = image.convert("RGBA")
    assert rgba.getpixel((0, 0))[3] == 0  # the transparent corners stay transparent (alpha is lossless)
    assert rgba.getpixel((32, 48))[3] == 255
    assert max(abs(a - b) for a, b in zip(rgba.getpixel((32, 48))[:3], (30, 30, 200), strict=True)) <= 6


def test_a_size_other_than_the_common_one_is_listed(tmp_path):
    files_ = served()
    files_[url("BG20_GEM")] = png(size=(64, 64))
    section = run(tmp_path, FakeHttp(files_))
    assert section["size"] == [64, 97]
    assert section["sizes"] == {"ru": {"BG20_GEM": [64, 64]}}


def test_a_battlegrounds_render_wins_and_a_constructed_one_fills_in(tmp_path):
    files_ = {**served(), url("BG19_010", kind="render"): png((0, 200, 0))}
    http = FakeHttp(files_)
    section = run(tmp_path, http)
    with Image.open(tmp_path / "pack" / "renders" / "ru" / "BG19_010.webp") as image:
        assert image.convert("RGBA").getpixel((32, 48))[0] > 150  # the red bgs render, not the green one
    assert url("BG19_010", kind="render") not in http.asked  # bgs had it: render is not asked
    assert url("BG19_010_G", kind="render") in http.asked
    assert section["byKind"]["ru"] == {"render": ["BG19_010_G", "TB_BaconShop_HERO_50"]}
    assert (tmp_path / "cache" / "renders" / f"latest-{BUILD}" / "render" / "ruRU" / "BG19_010_G.png").is_file()


def test_the_build_of_the_card_data_is_used_when_hearthstonejson_serves_its_renders(tmp_path):
    pinned = {url(card, locale, "258741"): data for (card, locale), data in
              {("BG19_010", "enUS"): png(), ("BG19_010", "ruRU"): png()}.items()}
    http = FakeHttp(pinned)
    section = run(tmp_path, http, version="258741")
    assert section["version"] == "258741"
    assert section["source"] == "hsjson:{kind}/258741/{locale}/512x/{cardId}"
    assert section["count"] == {"ru": 1, "en": 1}
    assert all("/258741/" in address for address in http.asked)
    assert (tmp_path / "cache" / "renders" / "258741" / "bgs" / "ruRU" / "BG19_010.png").is_file()


def test_latest_is_used_when_the_build_has_no_renders(tmp_path):
    log: list[str] = []
    http = FakeHttp(served())
    section = run(tmp_path, http, version="258741", log=log.append)
    assert section["version"] == "latest"
    assert http.asked[0] == url("BG19_010", "enUS", "258741")  # the probe
    assert "HearthstoneJSON has no renders for 258741: using latest" in log
    assert (tmp_path / "cache" / "renders" / f"latest-{BUILD}" / "bgs" / "ruRU" / "BG19_010.png").is_file()


def test_a_second_run_asks_nothing_and_rewrites_nothing(tmp_path):
    run(tmp_path, FakeHttp(served()))
    before = files(tmp_path)
    http = FakeHttp(served())
    run(tmp_path, http, now=NOW + DAY)
    assert http.asked == []
    assert files(tmp_path) == before


def test_a_card_without_a_render_is_asked_again_after_a_week(tmp_path):
    run(tmp_path, FakeHttp(served()))
    http = FakeHttp({**served(), url("BGS_004"): png()})
    section = run(tmp_path, http, now=NOW + 8 * DAY)
    # A card the Constructed folder had stays cached there; bgs is asked again for it (it may have come since).
    again_ru = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "TB_BaconShop_HERO_50"]
    again_en = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "TB_BaconShop_HERO_50"]
    assert sorted(http.asked) == sorted([url(card) for card in again_ru] + [url("BG24_Reward_109", kind="render")]
                                        + [url(card, "enUS") for card in again_en]
                                        + [url(card, "enUS", kind="render") for card in again_en])
    assert section["missing"]["ru"] == ["BG24_Reward_109"]


def test_a_failed_request_is_listed_as_missing_and_asked_again_next_time(tmp_path):
    http = FakeHttp(served(), fail={url("BG20_GEM")})
    section = run(tmp_path, http, cards={**CARDS, **{f"BG_EXTRA_{n}": {"type": "MINION"} for n in range(60)}})
    assert "BG20_GEM" in section["missing"]["ru"]
    assert url("BG20_GEM", kind="render") not in http.asked  # not taken from the next folder in the meantime
    http = FakeHttp(served())
    section = run(tmp_path, http, now=NOW + DAY)
    assert http.asked == [url("BG20_GEM")]
    assert "BG20_GEM" not in section["missing"]["ru"]


def test_too_many_failed_requests_stop_the_build_and_write_nothing(tmp_path):
    http = FakeHttp(served(), fail=set(served()))
    with pytest.raises(renders.RenderError, match="could not be downloaded"):
        run(tmp_path, http)
    assert not (tmp_path / "pack" / "renders").exists()


def test_at_most_eight_requests_run_at_once(tmp_path):
    cards = {f"BG_MANY_{n:02}": {"type": "MINION"} for n in range(40)}
    http = FakeHttp({}, delay=0.02)
    renders.fetch_renders(cards, lambda card: url(card), tmp_path, http, NOW, jobs=32)
    assert 1 < http.peak <= renders.HTTP_JOBS == 8


def test_a_changed_encoding_encodes_every_render_again(tmp_path):
    run(tmp_path, FakeHttp(served()))
    target = tmp_path / "pack" / "renders" / "ru" / "BG19_010.webp"
    good = target.read_bytes()
    Image.new("RGBA", (64, 97), "black").save(target, "WEBP")
    os.utime(target, (time.time() + 60, time.time() + 60))
    run(tmp_path, FakeHttp(served()))
    assert target.read_bytes() != good  # same encoding, newer file: kept
    (tmp_path / "pack" / "manifest.json").write_text(json.dumps({"renders": {"encoding": {"quality": 80}}}),
                                                     encoding="utf-8")
    run(tmp_path, FakeHttp(served()))
    assert target.read_bytes() == good


def test_the_render_cache_of_another_build_is_removed(tmp_path):
    stale = tmp_path / "cache" / "renders" / "latest-37.2.0.0" / "bgs" / "ruRU"
    stale.mkdir(parents=True)
    (stale / "BG19_010.png").write_bytes(png())
    run(tmp_path, FakeHttp(served()))
    assert sorted(p.name for p in (tmp_path / "cache" / "renders").iterdir()) == [f"latest-{BUILD}"]


def drop_renders(out):
    """The live pack as built before P2c: no `renders` section and folder."""
    path = out / BUILD / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    del manifest["renders"]
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for file in sorted((out / BUILD / "renders").rglob("*"), reverse=True):
        file.rmdir() if file.is_dir() else file.unlink()
    (out / BUILD / "renders").rmdir()


def test_a_pack_without_renders_still_passes_verify(pack):  # noqa: F811
    out, _ = pack
    drop_renders(out)
    problems, summary = verify_module.verify(out / BUILD)
    assert problems == []
    assert "renders" not in summary


def test_the_command_adds_the_renders_to_the_live_pack(pack):  # noqa: F811
    out, _ = pack
    drop_renders(out)
    current = (out / "current.json").read_bytes()
    section = renders_build.renders_into_pack(out, BUILD, out / ".cache", 2, FakeHttp(served()), log=lambda line: None)
    manifest = json.loads((out / BUILD / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["renders"] == section
    assert list(manifest).index("renders") == list(manifest).index("art") + 1
    assert section["count"] == {"ru": 1, "en": 1}  # BG19_010 of the synthetic cards; BGS_004 has none
    assert verify_module.verify(out / BUILD)[0] == []
    assert (out / "current.json").read_bytes() == current
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]


def test_a_pack_failing_verify_after_the_renders_is_not_swapped_in(pack, monkeypatch):  # noqa: F811
    out, _ = pack
    before = files(out / BUILD)

    def stray(root, *args, **kwargs):
        (root / "renders").mkdir(exist_ok=True)
        (root / "renders" / "stray.webp").write_bytes(b"x")
        return renders.renders_section("latest", {}, {}, {})

    monkeypatch.setattr(renders_build, "build_renders", stray)
    with pytest.raises(Exception, match="fails verify"):
        renders_build.renders_into_pack(out, BUILD, out / ".cache", 2, FakeHttp({}))
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_the_command_without_a_pack_builds_nothing(tmp_path, capsys):
    assert renders_build.main(["--out", str(tmp_path)]) == 1
    assert "current.json is missing" in capsys.readouterr().err
    assert renders_build.main(["--out", str(tmp_path), "--build", BUILD]) == 1
    assert "build the pack first" in capsys.readouterr().err
    assert list(tmp_path.iterdir()) == []


def test_the_command_holds_the_local_check_mutex(tmp_path, monkeypatch, capsys):
    held: list[bool] = []

    @contextlib.contextmanager
    def lock(log=print):
        held.append(True)
        yield
        held.append(False)

    def into_pack(out, build, cache, jobs):
        assert held == [True]
        return renders.renders_section("latest", {"ru": {"BG19_010": (512, 776)}}, {"ru": [], "en": ["BG19_010"]}, {})

    monkeypatch.setattr(renders_build.hs, "machine_lock", lock)
    monkeypatch.setattr(renders_build, "renders_into_pack", into_pack)
    assert renders_build.main(["--out", str(tmp_path), "--build", BUILD]) == 0
    assert held == [True, False]
    assert "ru 1 files, 0 missing, en 0 files, 1 missing" in capsys.readouterr().out

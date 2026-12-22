"""Card renders (P2c): HearthstoneJSON renders into `renders/<lang>/`, on a fake HTTP and a fake CDN; no network."""

import contextlib
import io
import json
import os
import threading
import time
import urllib.error

import pytest
from PIL import Image
from test_manifest import BUILD, drop_index, pack  # noqa: F401 - `pack` is the synthetic full build, a fixture

from hp_assets import cards as card_source
from hp_assets import client as hs
from hp_assets import renders
from hp_assets import verify as verify_module
from hp_assets.manifest import precompress
from hp_assets.renders import build as renders_build

CARDS = {
    "BG19_010": {"type": "MINION", "golden": "BG19_010_G", "techLevel": 1},
    "BG19_010_G": {"type": "MINION", "golden": None, "normal": "BG19_010", "techLevel": 1},
    "BGS_004": {"type": "MINION", "golden": None, "techLevel": 2},
    "BG_BLANK": {"type": "MINION", "golden": None, "techLevel": 1},
    "BG24_Reward_109": {"type": "BATTLEGROUND_QUEST_REWARD"},
    "TB_BaconShop_HERO_50": {"type": "HERO"},
    "BG20_GEM": {"type": "BATTLEGROUND_SPELL"},
    "BG_Ench": {"type": "ENCHANTMENT"},
    "TB_BaconShop_DragBuy": {"type": "GAME_MODE_BUTTON"},
    "BG_Hover": {"type": "MOVE_MINION_HOVER_TARGET"},
}
# HearthstoneJSON's own data: BG_BLANK and the hero have no cost and no text (a blank Constructed card).
ENGLISH = [
    {"id": "BG19_010", "cost": 1, "text": "Deathrattle"},
    {"id": "BG19_010_G", "cost": 1, "text": "Deathrattle x2"},
    {"id": "BGS_004", "cost": 2, "text": ""},
    {"id": "BG_BLANK", "cost": 0, "text": ""},
    {"id": "BG24_Reward_109", "cost": 0, "text": "Reward"},
    {"id": "TB_BaconShop_HERO_50", "cost": 0},
    {"id": "BG20_GEM", "cost": 1, "text": "+1/+1"},
]
DAY = 86400.0
NOW = 1_800_000_000.0
PINNED = "258741"  # the pack's cards version; HearthstoneJSON serves no renders of it unless a test says so


def png(color=(200, 30, 30), size=renders.RENDER_SIZE) -> bytes:
    """A card render: opaque, with transparent corners like HearthstoneJSON's."""
    image = Image.new("RGBA", size, (*color, 255))
    for corner in ((0, 0), (size[0] - 1, 0), (0, size[1] - 1), (size[0] - 1, size[1] - 1)):
        image.putpixel(corner, (0, 0, 0, 0))
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return buffer.getvalue()


RED, BLUE, GREEN = png(), png((30, 30, 200)), png((0, 200, 0))


def url(card: str, locale: str = "ruRU", version: str = "latest", kind: str = "bgs") -> str:
    return renders.render_url(kind, version, locale, card)


class FakeHttp:
    """Serves `files` by URL, None (404) for the rest; `fail` URLs (or all with `offline`) raise; records requests and
    the peak in flight."""

    def __init__(self, files: dict[str, bytes], fail=(), delay: float = 0.0, offline: bool = False) -> None:
        self.files, self.fail, self.delay, self.offline = files, set(fail), delay, offline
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
            if self.offline or address in self.fail:
                raise urllib.error.URLError("connection reset")
            return self.files.get(address)
        finally:
            with self.lock:
                self.flying -= 1


class FakeCdn:
    """Whether the CDN draws a card as a card (yes unless `sources` says False); `fail` cards (or all with `offline`)
    raise."""

    def __init__(self, sources: dict[str, bool] | None = None, fail=(), offline: bool = False) -> None:
        self.sources, self.fail, self.offline = sources or {}, set(fail), offline
        self.asked: list[str] = []

    def __call__(self, card: str) -> bool:
        self.asked.append(card)
        if self.offline or card in self.fail:
            raise urllib.error.URLError("connection reset")
        return self.sources.get(card, True)


def served() -> dict[str, bytes]:
    """bgs: two cards in Russian and English; render: the golden one, and the hero and the blank card, which must not
    be taken from there."""
    files = {url(card): RED for card in ("BG19_010", "BG20_GEM")}
    files.update({url(card, kind="render"): RED for card in ("BG19_010_G", "TB_BaconShop_HERO_50", "BG_BLANK")})
    files.update({url(card, "enUS"): BLUE for card in ("BG19_010", "BG20_GEM")})
    return files


def cdn() -> FakeCdn:
    return FakeCdn({"BGS_004": False, "BG24_Reward_109": False}, fail={"BG_BLANK"})


def run(tmp_path, http, cdn_=None, cards=CARDS, version=PINNED, now=NOW, log=None, english=ENGLISH):
    return renders.build_renders(tmp_path / "pack", tmp_path / "cache", cards, version, BUILD, 2, http,
                                 log=log or (lambda line: None), clock=lambda: now, english=english,
                                 cdn_source=cdn_ if cdn_ is not None else cdn())


def files(root) -> dict[str, tuple[bytes, int]]:
    return {p.relative_to(root).as_posix(): (p.read_bytes(), p.stat().st_mtime_ns)
            for p in root.rglob("*") if p.is_file()}


def test_only_cards_that_can_be_shown_whole_are_asked_for():
    assert renders.wanted_cards(CARDS) == ["BG19_010", "BG19_010_G", "BG20_GEM", "BG24_Reward_109", "BGS_004",
                                           "BG_BLANK", "TB_BaconShop_HERO_50"]
    assert renders.wanted_cards({"BG1\n": {"type": "MINION"}, "BG1/../x": {"type": "MINION"}}) == []
    assert renders.probe_cards(CARDS) == ["BG19_010"]
    kinds = renders.kinds_of(CARDS, renders.blank_cards(ENGLISH))
    assert kinds("TB_BaconShop_HERO_50") == ()
    assert kinds("BG_BLANK") == ("bgs",)
    assert kinds("BGS_004") == kinds("BG19_010_G") == ("bgs", "render")


def test_renders_are_written_per_language_and_the_missing_ones_listed(tmp_path):
    http = FakeHttp(served())
    section = run(tmp_path, http)
    assert section == {
        "pattern": "renders/{lang}/{cardId}.webp",
        "locales": {"ru": "ruRU", "en": "enUS"},
        "version": "latest",
        "source": "hsjson:{kind}/latest/{locale}/512x/{cardId}",
        "kinds": ["bgs", "render"],
        "types": list(renders.TYPES),
        "encoding": {"format": "webp", "quality": 85, "method": 4, "alphaQuality": 100},
        "size": [512, 776],
        "count": {"ru": 3, "en": 2},
        "missing": {"ru": ["BG24_Reward_109", "BGS_004", "BG_BLANK", "TB_BaconShop_HERO_50"],
                    "en": ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK", "TB_BaconShop_HERO_50"]},
        "cdnPlaceholder": ["BG24_Reward_109", "BGS_004"],
    }
    assert sorted(p.name for p in (tmp_path / "pack" / "renders" / "en").iterdir()) == ["BG19_010.webp",
                                                                                       "BG20_GEM.webp"]
    with Image.open(tmp_path / "pack" / "renders" / "en" / "BG19_010.webp") as image:
        assert image.format == "WEBP"
        rgba = image.convert("RGBA")
    assert rgba.getpixel((0, 0))[3] == 0  # the transparent corners stay transparent (alpha is lossless)
    assert rgba.getpixel((256, 388))[3] == 255
    assert max(abs(a - b) for a, b in zip(rgba.getpixel((256, 388))[:3], (30, 30, 200), strict=True)) <= 6


def test_heroes_and_blank_cards_are_never_taken_from_the_constructed_renders(tmp_path):
    http = FakeHttp(served())
    run(tmp_path, http)
    assert not [address for address in http.asked if "HERO" in address]  # a hero is the CDN's (QA P2c Q2)
    assert url("BG_BLANK", kind="render") not in http.asked
    assert url("BG_BLANK") in http.asked
    assert not (tmp_path / "pack" / "renders" / "ru" / "TB_BaconShop_HERO_50.webp").exists()


def test_a_size_other_than_the_common_one_is_listed(tmp_path):
    files_ = served()
    files_[url("BG20_GEM")] = png(size=(512, 774))
    section = run(tmp_path, FakeHttp(files_))
    assert section["size"] == [512, 776]
    assert section["sizes"] == {"ru": {"BG20_GEM": [512, 774]}}


@pytest.mark.parametrize("data", [png(size=(4000, 6000)), png(size=(64, 97)), b"not a png"])
def test_a_picture_that_is_not_a_render_stays_out_of_the_pack(tmp_path, data):
    section = run(tmp_path, FakeHttp({**served(), url("BG20_GEM"): data}),
                  cards={**CARDS, **{f"BG_EXTRA_{n}": {"type": "MINION"} for n in range(60)}})
    assert "BG20_GEM" in section["missing"]["ru"]
    assert not (tmp_path / "pack" / "renders" / "ru" / "BG20_GEM.webp").exists()


def test_a_body_over_the_limit_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(renders, "MAX_RENDER_BYTES", 1000)
    section = run(tmp_path, FakeHttp(served()), cards={**CARDS, **{f"BG_EXTRA_{n}": {"type": "MINION"}
                                                                   for n in range(200)}})
    assert section["count"] == {"ru": 0, "en": 0}


def test_fetch_bytes_stops_reading_over_its_limit(monkeypatch):
    class Response(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    monkeypatch.setattr(card_source.urllib.request, "urlopen", lambda request, timeout: Response(b"x" * 5000))
    with pytest.raises(ValueError, match="over 1000 bytes"):
        card_source.fetch_bytes("https://example.invalid/a.png", limit=1000)
    assert card_source.fetch_bytes("https://example.invalid/a.png", limit=5000) == b"x" * 5000


@pytest.mark.parametrize(("version", "build"), [("../x", BUILD), ("latest\n", BUILD), (PINNED, "../37"), (PINNED, "")])
def test_a_version_or_build_that_is_not_one_stops_before_any_request(tmp_path, version, build):
    http = FakeHttp(served())
    with pytest.raises(renders.RenderError, match="is not one"):
        renders.build_renders(tmp_path / "pack", tmp_path / "cache", CARDS, version, build, 2, http,
                              english=ENGLISH, cdn_source=cdn())
    assert http.asked == []


def test_a_battlegrounds_render_wins_and_a_constructed_one_fills_in(tmp_path):
    http = FakeHttp({**served(), url("BG19_010", kind="render"): GREEN})
    run(tmp_path, http)
    with Image.open(tmp_path / "pack" / "renders" / "ru" / "BG19_010.webp") as image:
        assert image.convert("RGBA").getpixel((256, 388))[0] > 150  # the red bgs render, not the green one
    assert url("BG19_010", kind="render") not in http.asked  # bgs had it: render is not asked
    assert url("BG19_010_G", kind="render") in http.asked
    assert (tmp_path / "cache" / "renders" / f"latest-{BUILD}" / "render" / "ruRU" / "BG19_010_G.png").is_file()


def test_the_build_of_the_card_data_is_used_when_hearthstonejson_serves_its_renders(tmp_path):
    http = FakeHttp({url("BG19_010", locale, PINNED): RED for locale in ("enUS", "ruRU")})
    section = run(tmp_path, http)
    assert section["version"] == PINNED
    assert section["source"] == "hsjson:{kind}/258741/{locale}/512x/{cardId}"
    assert section["count"] == {"ru": 1, "en": 1}
    assert all(f"/{PINNED}/" in address for address in http.asked)
    assert (tmp_path / "cache" / "renders" / PINNED / "bgs" / "ruRU" / "BG19_010.png").is_file()


def test_latest_is_used_when_the_build_has_no_renders_and_the_answer_is_kept_a_day(tmp_path):
    log: list[str] = []
    http = FakeHttp(served())
    section = run(tmp_path, http, log=log.append)
    assert section["version"] == "latest"
    assert http.asked[0] == url("BG19_010", "enUS", PINNED)  # the probe
    assert "HearthstoneJSON has no renders for 258741: using latest" in log
    http = FakeHttp(served())
    run(tmp_path, http, now=NOW + DAY / 2)
    assert http.asked == []
    http = FakeHttp(served())
    run(tmp_path, http, now=NOW + 2 * DAY)
    assert http.asked == [url("BG19_010", "enUS", PINNED)]  # asked again after a day; the rest is cached


def test_a_second_run_asks_nothing_and_rewrites_nothing(tmp_path):
    answers = {"BGS_004": False, "BG24_Reward_109": False}
    run(tmp_path, FakeHttp(served()), FakeCdn(answers))
    before = files(tmp_path)
    http, cdn_ = FakeHttp(served()), FakeCdn(answers)
    run(tmp_path, http, cdn_, now=NOW + DAY / 2)
    assert http.asked == []
    assert cdn_.asked == []
    assert files(tmp_path) == before


def test_offline_with_a_warm_cache_the_section_is_the_same(tmp_path):
    first = run(tmp_path, FakeHttp(served()))
    second = run(tmp_path, FakeHttp(served(), offline=True), FakeCdn(offline=True), now=NOW + 2 * DAY)
    assert second == first


def test_a_card_without_a_render_is_asked_again_after_a_week(tmp_path):
    run(tmp_path, FakeHttp(served()))
    http = FakeHttp({**served(), url("BGS_004"): RED})
    section = run(tmp_path, http, now=NOW + 8 * DAY)
    # A card the Constructed folder had stays cached there; bgs is asked again for it (it may have come since).
    again_ru = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK"]
    again_en = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK"]
    assert sorted(http.asked) == sorted([url("BG19_010", "enUS", PINNED)]
                                        + [url(card) for card in again_ru] + [url("BG24_Reward_109", kind="render")]
                                        + [url(card, "enUS") for card in again_en]
                                        + [url(card, "enUS", kind="render") for card in again_en
                                           if card != "BG_BLANK"])
    assert section["missing"]["ru"] == ["BG24_Reward_109", "BG_BLANK", "TB_BaconShop_HERO_50"]


def test_on_patch_day_a_new_day_asks_only_the_404s_and_the_cards_whose_data_changed(tmp_path):
    """HearthstoneJSON has no cards of the client's build yet (review P2c m4, m9): `latest` moves, the build stays."""
    run(tmp_path, FakeHttp(served()), version="latest")
    http = FakeHttp(served())
    run(tmp_path, http, version="latest", now=NOW + 1.5 * DAY)
    missing_ru = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK"]  # a 404 is kept a day on patch day
    missing_en = ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK"]
    # BG19_010_G's Russian original from render/ stands; BG_BLANK is never asked of render/.
    assert sorted(http.asked) == sorted([url(card) for card in missing_ru]
                                        + [url(card, kind="render") for card in ("BG24_Reward_109", "BGS_004")]
                                        + [url(card, "enUS") for card in missing_en]
                                        + [url(card, "enUS", kind="render") for card in missing_en
                                           if card != "BG_BLANK"])
    changed = [{**card, "text": "Deathrattle: new"} if card["id"] == "BG19_010" else card for card in ENGLISH]
    http = FakeHttp({**served(), url("BG19_010"): GREEN})
    run(tmp_path, http, version="latest", now=NOW + 1.6 * DAY, english=changed)
    assert http.asked == [url("BG19_010"), url("BG19_010", "enUS")]
    with Image.open(tmp_path / "pack" / "renders" / "ru" / "BG19_010.webp") as image:
        assert image.convert("RGBA").getpixel((256, 388))[1] > 150  # the new picture
    assert [p.name for p in (tmp_path / "cache" / "renders").iterdir() if p.is_dir()] == [f"latest-{BUILD}"]


def test_a_changed_card_keeps_its_original_while_hearthstonejson_is_unreachable(tmp_path):
    run(tmp_path, FakeHttp(served()))
    changed = [{**card, "cost": 2} if card["id"] == "BG19_010" else card for card in ENGLISH]
    section = run(tmp_path, FakeHttp(served(), offline=True), FakeCdn(offline=True), now=NOW + DAY / 2,
                  english=changed)
    assert section["count"] == {"ru": 3, "en": 2}
    assert "BG19_010" not in section["missing"]["ru"]


def test_a_cache_from_before_the_stamps_is_taken_as_it_is(tmp_path):
    run(tmp_path, FakeHttp(served()))
    for stamps in (tmp_path / "cache" / "renders").rglob("stamps.json"):
        stamps.unlink()
    http = FakeHttp(served())
    run(tmp_path, http, now=NOW + DAY / 2)
    assert http.asked == []


@pytest.mark.parametrize(("version", "later"), [(PINNED, 8 * DAY), ("latest", 2 * DAY)])
def test_offline_after_the_404_window_the_section_is_the_same(tmp_path, version, later):
    """Review P2c m10: a 404 asked again and failing for the network is no loss; the last answer stands."""
    first = run(tmp_path, FakeHttp(served()), version=version)
    second = run(tmp_path, FakeHttp(served(), offline=True), FakeCdn(offline=True), version=version, now=NOW + later)
    assert second == first


def test_offline_the_cached_latest_cards_of_any_age_stand(tmp_path):
    """Review P2c m10: `latest` cards.json older than a day is fetched again; offline the cached one stands."""
    cards_url = card_source.CARDS_URL.format(version="latest", locale="enUS")

    def build(http, cdn_, now, log):
        return renders.build_renders(tmp_path / "pack", tmp_path / "cache", CARDS, "latest", BUILD, 2, http, log=log,
                                     clock=lambda: now, cdn_source=cdn_)

    first = build(FakeHttp({**served(), cards_url: json.dumps(ENGLISH).encode()}), cdn(), NOW, lambda line: None)
    cached = tmp_path / "cache" / "hsjson" / "cards.latest.enUS.json"
    os.utime(cached, (time.time() - 3 * DAY, time.time() - 3 * DAY))
    log: list[str] = []
    assert build(FakeHttp(served(), offline=True), FakeCdn(offline=True), NOW + 2 * DAY, log.append) == first
    assert any("using the cached latest ones" in line for line in log)
    with pytest.raises(renders.RenderError, match="could not be read"):
        renders.english_cards(tmp_path / "cache", PINNED, FakeHttp({}, offline=True), log.append)


def test_a_failed_request_takes_a_later_folders_original_or_keeps_the_packs_file(tmp_path):
    run(tmp_path, FakeHttp(served()))
    (tmp_path / "cache" / "renders" / f"latest-{BUILD}" / "bgs" / "ruRU" / "BG20_GEM.png").unlink()
    many = {**CARDS, **{f"BG_EXTRA_{n}": {"type": "MINION"} for n in range(60)}}
    http = FakeHttp(served(), fail={url("BG19_010_G"), url("BG20_GEM")})
    section = run(tmp_path, http, cards=many, now=NOW + 8 * DAY)
    assert url("BG19_010_G", kind="render") not in http.asked  # its render original is on disk (review m1)
    assert "BG19_010_G" not in section["missing"]["ru"]
    assert "BG20_GEM" not in section["missing"]["ru"]  # nothing on disk: the pack's file stays
    for card in ("BG19_010_G", "BG20_GEM"):
        assert (tmp_path / "pack" / "renders" / "ru" / f"{card}.webp").is_file()


def test_a_failed_request_with_nothing_to_keep_is_missing_and_asked_again_next_time(tmp_path):
    many = {**CARDS, **{f"BG_EXTRA_{n}": {"type": "MINION"} for n in range(60)}}
    http = FakeHttp(served(), fail={url("BG20_GEM")})
    section = run(tmp_path, http, cards=many)
    assert "BG20_GEM" in section["missing"]["ru"]
    assert url("BG20_GEM", kind="render") not in http.asked  # not taken from the next folder in the meantime
    http = FakeHttp(served())
    section = run(tmp_path, http, cards=many, now=NOW + DAY / 2)
    assert http.asked == [url("BG20_GEM")]
    assert "BG20_GEM" not in section["missing"]["ru"]


@pytest.mark.parametrize(("failed", "stops"), [(1, False), (2, True)])
def test_more_than_two_percent_of_failed_cards_stop_the_build(tmp_path, failed, stops):
    many = {**CARDS, **{f"BG_EXTRA_{n:02}": {"type": "MINION"} for n in range(60)}}  # 67 cards: 2 % is 1.34
    fail = {url(f"BG_EXTRA_{n:02}") for n in range(failed)}
    if stops:
        with pytest.raises(renders.RenderError, match=f"{failed} of 67 ruRU renders"):
            run(tmp_path, FakeHttp(served(), fail=fail), cards=many)
        assert not (tmp_path / "pack" / "renders").exists()
    else:
        assert "BG_EXTRA_00" in run(tmp_path, FakeHttp(served(), fail=fail), cards=many)["missing"]["ru"]


def test_at_most_eight_requests_run_at_once(tmp_path):
    cards = {f"BG_MANY_{n:02}": {"type": "MINION"} for n in range(40)}
    http = FakeHttp({}, delay=0.02)
    renders.fetch_renders(cards, lambda card: url(card), tmp_path, http, NOW, jobs=32)
    assert 1 < http.peak <= renders.HTTP_JOBS == 8


def test_a_changed_encoding_encodes_every_render_again(tmp_path):
    run(tmp_path, FakeHttp(served()))
    target = tmp_path / "pack" / "renders" / "ru" / "BG19_010.webp"
    good = target.read_bytes()
    Image.new("RGBA", (512, 776), "black").save(target, "WEBP")
    os.utime(target, (time.time() + 60, time.time() + 60))
    run(tmp_path, FakeHttp(served()), now=NOW + DAY / 2)
    assert target.read_bytes() != good  # same encoding, newer file: kept
    (tmp_path / "pack" / "manifest.json").write_text(json.dumps({"renders": {"encoding": {"quality": 80}}}),
                                                     encoding="utf-8")
    run(tmp_path, FakeHttp(served()), now=NOW + DAY / 2)
    assert target.read_bytes() == good


def test_the_render_cache_of_another_build_is_removed_only_after_a_good_run(tmp_path):
    stale = tmp_path / "cache" / "renders" / "latest-37.2.0.0" / "bgs" / "ruRU"
    stale.mkdir(parents=True)
    (stale / "BG19_010.png").write_bytes(RED)
    with pytest.raises(renders.RenderError):
        run(tmp_path, FakeHttp(served(), offline=True))
    assert (stale / "BG19_010.png").is_file()
    run(tmp_path, FakeHttp(served()))
    assert sorted(p.name for p in (tmp_path / "cache" / "renders").iterdir()) == [f"latest-{BUILD}", "probe.json"]


def test_the_cdn_is_asked_once_a_day_and_its_last_answer_stands_offline(tmp_path):
    cdn_ = FakeCdn({"BGS_004": False, "BG24_Reward_109": False})
    assert run(tmp_path, FakeHttp(served()), cdn_)["cdnPlaceholder"] == ["BG24_Reward_109", "BGS_004"]
    assert sorted(cdn_.asked) == ["BG19_010_G", "BG24_Reward_109", "BGS_004", "BG_BLANK", "TB_BaconShop_HERO_50"]
    later = FakeCdn({"BGS_004": True, "BG24_Reward_109": False})
    assert run(tmp_path, FakeHttp(served()), later, now=NOW + 2 * DAY)["cdnPlaceholder"] == ["BG24_Reward_109"]
    offline = FakeCdn(offline=True)
    assert run(tmp_path, FakeHttp(served()), offline, now=NOW + 4 * DAY)["cdnPlaceholder"] == ["BG24_Reward_109"]


def drop_renders(out):
    """The live pack as built before P2c: no `renders` section and folder."""
    path = out / BUILD / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    del manifest["renders"]
    path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for file in sorted((out / BUILD / "renders").rglob("*"), reverse=True):
        file.rmdir() if file.is_dir() else file.unlink()
    (out / BUILD / "renders").rmdir()
    drop_index(out / BUILD)
    precompress(out / BUILD)  # the manifest's compressed copies follow it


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
    section = renders_build.renders_into_pack(out, BUILD, out / ".cache", 2, FakeHttp(served()), log=lambda line: None,
                                              cdn_source=cdn())
    manifest = json.loads((out / BUILD / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["renders"] == section
    assert list(manifest).index("renders") == list(manifest).index("art") + 1
    assert section["count"] == {"ru": 1, "en": 1}  # BG19_010 of the synthetic cards; BGS_004 has none
    assert section["cdnPlaceholder"] == ["BGS_004"]
    assert verify_module.verify(out / BUILD)[0] == []
    assert (out / "current.json").read_bytes() == current
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]


def test_a_pack_failing_verify_after_the_renders_is_not_swapped_in(pack, monkeypatch):  # noqa: F811
    out, _ = pack
    before = files(out / BUILD)

    def stray(root, *args, **kwargs):
        (root / "renders").mkdir(exist_ok=True)
        (root / "renders" / "stray.webp").write_bytes(b"x")
        return renders.renders_section("latest", {}, {}, [])

    monkeypatch.setattr(renders_build, "build_renders", stray)
    with pytest.raises(Exception, match="fails verify"):
        renders_build.renders_into_pack(out, BUILD, out / ".cache", 2, FakeHttp({}))
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


@pytest.mark.parametrize("stop_at", [1, 2, 3])
def test_the_game_starting_inside_the_renders_step_stops_it_and_keeps_the_live_pack(pack, stop_at):  # noqa: F811
    """QA P2c R3: the real build_renders checks the guard between the languages and before asking the CDN; the game
    appearing at any of those checks (the N-th) stops the step and the live pack stays as it was."""
    out, _ = pack
    before = files(out / BUILD)
    checks: list[bool] = []

    def guard(force=False):  # the step's own checks; the forced one before the swap lets the game through
        checks.append(force)
        if checks.count(False) == stop_at and not force:
            raise hs.ClientRunning(["Hearthstone.exe"])

    with pytest.raises(hs.ClientRunning):
        renders_build.renders_into_pack(out, BUILD, out / ".cache", 2, FakeHttp(served()), log=lambda line: None,
                                        guard=guard, cdn_source=cdn())
    assert checks == [False] * stop_at
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_the_game_starting_after_the_renders_stops_the_swap_with_code_2(pack, monkeypatch, capsys):  # noqa: F811
    """QA P2c R3: renders that never look at the guard still meet it before the swap: the game seen at the third
    process check (after the two around the mutex) ends the command with code 2 and the live pack untouched."""
    out, _ = pack
    before = files(out / BUILD)
    checks: list[int] = []

    def running():
        checks.append(1)
        return [] if len(checks) <= 2 else ["Hearthstone.exe"]

    def quiet_renders(root, *args, guard, **kwargs):  # no guard call of its own
        return json.loads((root / "manifest.json").read_text(encoding="utf-8"))["renders"]

    monkeypatch.setattr(renders_build.hs, "machine_lock", contextlib.nullcontext)
    monkeypatch.setattr(renders_build.hs, "running_processes", running)
    monkeypatch.setattr(renders_build, "build_renders", quiet_renders)
    assert renders_build.main(["--out", str(out)]) == 2
    assert len(checks) == 3
    assert "Hearthstone.exe" in capsys.readouterr().err
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


@contextlib.contextmanager
def no_mutex(log=print):
    raise AssertionError("the mutex is not waited for")
    yield  # pragma: no cover


def test_the_command_without_a_pack_builds_nothing_and_never_waits_for_the_mutex(tmp_path, monkeypatch, capsys):
    """QA P2c Q1: the pack is checked before the mutex, so the test runs while another job holds it."""
    monkeypatch.setattr(renders_build.hs, "machine_lock", no_mutex)
    monkeypatch.setattr(renders_build.hs, "running_processes", lambda: [])
    assert renders_build.main(["--out", str(tmp_path)]) == 1
    assert "current.json is missing" in capsys.readouterr().err
    assert renders_build.main(["--out", str(tmp_path), "--build", BUILD]) == 1
    assert "build the pack first" in capsys.readouterr().err
    assert renders_build.main(["--out", str(tmp_path), "--build", "../x"]) == 1
    assert "is not a pack folder name" in capsys.readouterr().err
    assert list(tmp_path.iterdir()) == []


def test_the_command_holds_the_local_check_mutex(pack, monkeypatch, capsys):  # noqa: F811
    out, _ = pack
    held: list[bool] = []

    @contextlib.contextmanager
    def lock(log=print):
        held.append(True)
        yield
        held.append(False)

    def into_pack(out_, build, cache, jobs, guard, sources):
        assert held == [True]
        return renders.renders_section("latest", {"ru": {"BG19_010": (512, 776)}}, {"ru": [], "en": ["BG19_010"]}, [])

    monkeypatch.setattr(renders_build.hs, "machine_lock", lock)
    monkeypatch.setattr(renders_build.hs, "running_processes", lambda: [])
    monkeypatch.setattr(renders_build, "renders_into_pack", into_pack)
    assert renders_build.main(["--out", str(out), "--build", BUILD]) == 0
    assert held == [True, False]
    assert "ru 1 files, 0 missing, en 0 files, 1 missing" in capsys.readouterr().out


@pytest.mark.parametrize("running", ["Hearthstone.exe", "Battle.net.exe"])
def test_the_command_stops_with_code_2_while_the_game_or_battle_net_runs(pack, monkeypatch, capsys, running):  # noqa: F811
    """Review P2c M1: the pipeline never runs beside the game, also when it reads no client file."""
    out, _ = pack
    before = files(out)
    monkeypatch.setattr(renders_build.hs, "machine_lock", no_mutex)
    monkeypatch.setattr(renders_build.hs, "running_processes", lambda: [running])
    assert renders_build.main(["--out", str(out)]) == 2
    assert running in capsys.readouterr().err
    assert files(out) == before


def test_the_game_starting_during_the_renders_stops_them_and_keeps_the_pack(pack, monkeypatch, capsys):  # noqa: F811
    out, _ = pack
    before = files(out / BUILD)
    checks: list[int] = []

    def running():
        checks.append(1)
        return [] if len(checks) <= 2 else ["Hearthstone.exe"]  # closed before and after the mutex wait

    def slow_renders(root, *args, guard, **kwargs):
        time.sleep(0.01)
        guard(force=True)
        raise AssertionError("the guard let the renders go on")

    monkeypatch.setattr(renders_build.hs, "machine_lock", contextlib.nullcontext)
    monkeypatch.setattr(renders_build.hs, "running_processes", running)
    monkeypatch.setattr(renders_build, "build_renders", slow_renders)
    assert renders_build.main(["--out", str(out)]) == 2
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def picture(size, window=None) -> Image.Image:
    """A CDN picture: a dark card, its art window (the upper middle) filled with `window` when given."""
    image = Image.new("RGBA", size, (70, 50, 40, 255))
    if window:
        width, height = size
        image.paste(Image.new("RGBA", (int(width * 0.6), int(height * 0.36)), window),
                    (int(width * 0.2), int(height * 0.1)))
    return image


@pytest.mark.parametrize(("image", "is_card"), [
    (picture((360, 497)), True),  # blizzard
    (picture((330, 429)), True),  # a generated Battlegrounds hero frame (fallback)
    (picture((360, 468), (180, 120, 60, 255)), True),  # a generated card with its art
    (picture((360, 468), (255, 255, 255, 255)), False),  # a generated card without art: a white window
    (picture((360, 360)), False),  # the bare art
    (picture((512, 512)), False),
])
def test_what_counts_as_a_card_on_the_cdn(image, is_card):
    assert renders.draws_card(image) is is_card


def test_the_cdn_answer_is_read_from_its_header_and_its_picture(monkeypatch):
    class Response(io.BytesIO):
        def __init__(self, data: bytes, source: str) -> None:
            super().__init__(data)
            self.headers = {"X-Card-Image-Source": source}

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    def webp(image: Image.Image) -> bytes:
        buffer = io.BytesIO()
        image.save(buffer, "WEBP")
        return buffer.getvalue()

    answers = {"BG_A": (webp(picture((360, 497))), "blizzard"), "BG_B": (webp(picture((360, 546))), "placeholder"),
               "BG_C": (webp(picture((360, 360))), "fallback"), "BG_D": (webp(picture((330, 429))), "fallback")}
    monkeypatch.setattr(renders.urllib.request, "urlopen",
                        lambda request, timeout: Response(*answers[request.full_url.split("/")[-2]]))
    assert [renders.cdn_draws(card) for card in answers] == [True, False, False, True]

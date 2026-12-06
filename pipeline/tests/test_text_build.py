"""`python -m hp_assets.text.build` on the synthetic full build (review P2f M2): staging, verify and the swap, the
game guard before the swap and between the languages, a failed verify keeping the live pack, `.old` put back."""

import contextlib
import json

import pytest
from test_manifest import BUILD, pack  # noqa: F401 - `pack` is the synthetic full build, a fixture
from text_fakes import fonts, strings

from hp_assets import client as hs
from hp_assets import verify as verify_module
from hp_assets.build import BuildError
from hp_assets.client import Client
from hp_assets.text import build as text_build


def files(root) -> dict[str, tuple[bytes, int]]:
    return {p.relative_to(root).as_posix(): (p.read_bytes(), p.stat().st_mtime_ns)
            for p in root.rglob("*") if p.is_file()}


@pytest.fixture
def client(pack, monkeypatch):  # noqa: F811
    out, _ = pack
    monkeypatch.setattr(text_build, "client_sources", lambda client, cache, guard, log=print: (fonts, strings))
    return Client(game=out.parent / "game", product="hs_beta", build=BUILD, unity="6000.3.25f1")


def test_the_step_redraws_the_text_through_staging_and_verify(pack, client):  # noqa: F811
    out, _ = pack
    (out / BUILD / "text" / "en" / "place.1.webp").write_bytes(b"stale")  # a picture to be drawn again
    section = text_build.text_into_pack(client, out, out / ".cache", hs.no_guard, log=lambda line: None)
    manifest = json.loads((out / BUILD / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["text"] == section and list(manifest).index("text") == list(manifest).index("renders") + 1
    assert (out / BUILD / "text" / "en" / "place.1.webp").read_bytes() != b"stale"
    assert verify_module.verify(out / BUILD)[0] == []
    assert sorted(p.name for p in out.iterdir()) == [".cache", BUILD, "current.json"]


def test_a_pack_failing_verify_after_the_text_is_not_swapped_in(pack, client, monkeypatch):  # noqa: F811
    out, _ = pack
    before = files(out / BUILD)
    monkeypatch.setattr(verify_module, "verify", lambda root, build=None, current=True: (["boom"], {}))
    with pytest.raises(BuildError, match="boom"):
        text_build.text_into_pack(client, out, out / ".cache", hs.no_guard, log=lambda line: None)
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_the_game_starting_between_the_languages_stops_the_step(pack, client):  # noqa: F811
    out, _ = pack
    before = files(out / BUILD)
    checks: list[bool] = []

    def guard(force=False):
        checks.append(force)
        if len(checks) == 2:
            raise hs.ClientRunning(["Hearthstone.exe"])

    with pytest.raises(hs.ClientRunning):
        text_build.text_into_pack(client, out, out / ".cache", guard, log=lambda line: None)
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_the_command_meets_the_game_before_the_swap_with_code_2(pack, client, monkeypatch, capsys):  # noqa: F811
    """The process checks: before the mutex, after it, and forced before the swap; the game seen at the third
    leaves the live pack as it was."""
    out, _ = pack
    before = files(out / BUILD)
    checks: list[int] = []

    def running():
        checks.append(1)
        return [] if len(checks) <= 2 else ["Hearthstone.exe"]

    monkeypatch.setattr(text_build.hs, "machine_lock", contextlib.nullcontext)
    monkeypatch.setattr(text_build.hs, "running_processes", running)
    monkeypatch.setattr(text_build.hs, "open_client", lambda game: client)
    assert text_build.main(["--out", str(out)]) == 2
    assert len(checks) == 3
    assert "Hearthstone.exe" in capsys.readouterr().err
    assert files(out / BUILD) == before
    assert not (out / f".{BUILD}.staging").exists()


def test_the_command_without_the_game_running_swaps_the_text_in(pack, client, monkeypatch):  # noqa: F811
    out, _ = pack
    monkeypatch.setattr(text_build.hs, "machine_lock", contextlib.nullcontext)
    monkeypatch.setattr(text_build.hs, "running_processes", lambda: [])
    monkeypatch.setattr(text_build.hs, "open_client", lambda game: client)
    assert text_build.main(["--out", str(out)]) == 0
    assert verify_module.verify(out / BUILD)[0] == []


def test_a_swap_stopped_half_way_is_put_back_first(pack, client):  # noqa: F811
    out, _ = pack
    (out / BUILD).rename(out / f".{BUILD}.old")
    text_build.text_into_pack(client, out, out / ".cache", hs.no_guard, log=lambda line: None)
    assert (out / BUILD / "manifest.json").is_file() and not (out / f".{BUILD}.old").exists()

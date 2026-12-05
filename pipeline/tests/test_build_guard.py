"""AC5: the pipeline reads the client only while the game and Battle.net are closed; build and Unity versions."""

import contextlib

import pytest

from hp_assets import build, census
from hp_assets import client as hs
from hp_assets.client import Client


@pytest.mark.parametrize("module", [build, census])
@pytest.mark.parametrize("running", [["Hearthstone.exe"], ["Battle.net.exe"]])
def test_a_running_client_stops_the_pipeline_with_code_2(tmp_path, monkeypatch, capsys, module, running):
    monkeypatch.setattr(hs, "running_processes", lambda: running)
    opened = []
    monkeypatch.setattr(hs, "open_client", lambda game: opened.append(game))
    out = tmp_path / "hs-assets"

    code = module.main(["--game", str(tmp_path / "game"), "--out", str(out)])

    assert code == 2
    assert running[0] in capsys.readouterr().err
    assert opened == []
    assert not out.exists()


def test_tasklist_output_is_matched_without_case(monkeypatch):
    listing = '"hearthstone.exe","4242","Console","1","500 000 K"\n"explorer.exe","1","Console","1","1 K"\n'

    class Done:
        stdout = listing

    monkeypatch.setattr(hs.sys, "platform", "win32")
    monkeypatch.setattr(hs.subprocess, "run", lambda *a, **k: Done())
    assert hs.running_processes() == ["Hearthstone.exe"]


def product_db(product: bytes, build: bytes) -> bytes:
    return b"\x0a" + bytes([len(product)]) + product + b"\x12\x03hsb\x1a\x02\x0a\x00:\x0d" + build + b"R\x00"


def test_product_and_build_come_from_product_db(tmp_path):
    (tmp_path / ".product.db").write_bytes(product_db(b"hs_beta", b"37.2.0.258741"))
    assert hs.read_product(tmp_path) == ("hs_beta", "37.2.0.258741")


def test_a_product_db_without_a_build_is_an_error(tmp_path):
    (tmp_path / ".product.db").write_bytes(product_db(b"hs_beta", b"none"))
    with pytest.raises(hs.ClientError):
        hs.read_product(tmp_path)


def test_unity_version_comes_from_globalgamemanagers(tmp_path):
    data = tmp_path / "Hearthstone_Data"
    data.mkdir()
    (data / "globalgamemanagers").write_bytes(b"\0" * 48 + b"6000.3.25f1\0\x13" + b"\0" * 64)
    assert hs.detect_unity_version(tmp_path) == "6000.3.25f1"


def test_a_folder_without_the_client_is_refused(tmp_path):
    with pytest.raises(hs.ClientError):
        hs.open_client(tmp_path)



@pytest.mark.parametrize(("module", "work"), [(build, "build"), (census, "census")])
def test_the_game_starting_during_the_mutex_wait_stops_the_pipeline(tmp_path, monkeypatch, capsys, module, work):
    running: list[str] = []
    monkeypatch.setattr(hs, "running_processes", lambda: list(running))
    monkeypatch.setattr(hs, "open_client", lambda game: Client(tmp_path, "hs_beta", "37.2.0.1", "6000.3.25f1"))

    @contextlib.contextmanager
    def lock_while_the_game_starts(log=print):
        running.append("Hearthstone.exe")
        yield

    monkeypatch.setattr(hs, "machine_lock", lock_while_the_game_starts)
    called = []
    monkeypatch.setattr(module, work, lambda *a, **k: called.append(1))
    out = tmp_path / "hs-assets"

    assert module.main(["--game", str(tmp_path), "--out", str(out)]) == 2
    assert "Hearthstone.exe" in capsys.readouterr().err
    assert called == []
    assert not out.exists()


def test_the_guard_rechecks_at_most_every_few_seconds_unless_forced(monkeypatch):
    checks, now = [], [100.0]
    monkeypatch.setattr(hs, "running_processes", lambda: checks.append(now[0]) or [])
    guard = hs.ClosedGuard(every=5, clock=lambda: now[0])
    guard()
    now[0] = 102
    guard()
    guard(force=True)
    now[0] = 107.5
    guard()
    assert checks == [100.0, 102, 107.5]


def test_the_guard_raises_once_the_game_runs(monkeypatch):
    monkeypatch.setattr(hs, "running_processes", lambda: ["Battle.net.exe"])
    with pytest.raises(hs.ClientRunning, match=r"Battle\.net\.exe is running"):
        hs.ClosedGuard()(force=True)

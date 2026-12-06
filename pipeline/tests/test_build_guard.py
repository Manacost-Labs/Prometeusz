"""AC5: the pipeline reads the client only while the game and Battle.net are closed; build and Unity versions."""

import contextlib

import pytest
from fakes import FakeClient, InlinePool, texture
from PIL import Image

from hp_assets import build, census
from hp_assets import client as hs
from hp_assets.client import Client
from hp_assets.extract import load_keys


def keys_without_wiki(folder) -> str:
    keys = folder / "keys.toml"
    keys.write_text('[keys."fx.damage"]\nbundle = "b.unity3d"\nobject = "BloodSplatA"\n', encoding="utf-8")
    return str(keys)


@pytest.mark.parametrize("module", [build, census])
@pytest.mark.parametrize("running", [["Hearthstone.exe"], ["Battle.net.exe"]])
def test_a_running_client_stops_the_pipeline_with_code_2(tmp_path, monkeypatch, capsys, module, running):
    monkeypatch.setattr(hs, "running_processes", lambda: running)
    opened = []
    monkeypatch.setattr(hs, "open_client", lambda game: opened.append(game))
    out = tmp_path / "hs-assets"

    code = module.main(["--game", str(tmp_path / "game"), "--out", str(out), "--keys", keys_without_wiki(tmp_path)])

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

    assert module.main(["--game", str(tmp_path), "--out", str(out), "--keys", keys_without_wiki(tmp_path)]) == 2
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


def stop_on(call: int):
    """A guard whose `call`-th check finds the game running."""
    calls = []

    def guard(force=False):
        calls.append(force)
        if len(calls) == call:
            raise hs.ClientRunning(["Hearthstone.exe"])

    return guard


def test_images_stop_before_the_next_key_once_the_game_runs(tmp_path):
    first, second = "essential_base_global-texture-0.unity3d", "essential_base_global-texture-1.unity3d"
    fake = FakeClient({first: [texture(1, "BloodSplatA", Image.new("RGBA", (4, 4)))],
                       second: [texture(2, "NCE_GameplayArea", Image.new("RGBA", (4, 4)))]})
    keys = tmp_path / "keys.toml"
    keys.write_text(f'[keys."fx.damage"]\nbundle = "{first}"\nobject = "BloodSplatA"\n'
                    f'[keys."board.tavern"]\nbundle = "{second}"\nobject = "NCE_GameplayArea"\n', encoding="utf-8")
    with pytest.raises(hs.ClientRunning):
        build.collect_images(fake, load_keys(keys), None, stop_on(2))
    assert fake.opened == [first]


def test_models_stop_before_the_next_model_once_the_game_runs(tmp_path, monkeypatch):
    exported = []
    monkeypatch.setattr(build, "load_index", lambda *a, **k: None)
    monkeypatch.setattr(build.ModelExporter, "model", lambda self, spec: exported.append(spec.key) or {})
    raw = {"models": {"minion.frame": {"prefab": "Card_Play_Ally", "nodes": ["*"]},
                      "minion.taunt": {"prefab": "Card_Play_Ally_Taunt", "nodes": ["*"]}}}
    with pytest.raises(hs.ClientRunning):
        build.collect_models(FakeClient({}), tmp_path, raw, tmp_path / "cache", 1, stop_on(2))
    assert exported == ["minion.frame"]


def test_the_index_stops_between_files_once_the_game_runs(tmp_path, monkeypatch):
    read = []
    files = [tmp_path / "essential_base_global-texture-0.unity3d", tmp_path / "essential_base_global-texture-1.unity3d"]
    for file in files:
        file.write_bytes(b"")
    fake = FakeClient({})
    monkeypatch.setattr(census, "census_files", lambda client: files)
    monkeypatch.setattr(census, "ProcessPoolExecutor", InlinePool)
    monkeypatch.setattr(census, "index_file", lambda path, unity: read.append(path) or [])
    with pytest.raises(hs.ClientRunning):
        census.build_index(fake, 2, log=lambda _: None, guard=stop_on(1))
    assert len(read) == 1


def test_a_missing_wiki_folder_stops_the_build_before_the_mutex_and_the_client(tmp_path, monkeypatch, capsys):
    monkeypatch.delenv("HP_WIKI_DIR", raising=False)
    monkeypatch.setattr(hs, "running_processes", lambda: [])
    touched = []
    monkeypatch.setattr(hs, "open_client", lambda game: touched.append("client"))
    monkeypatch.setattr(hs, "machine_lock", lambda *a, **k: touched.append("mutex"))
    assert build.main(["--game", str(tmp_path), "--out", str(tmp_path / "out")]) == 1
    assert "--wiki-dir" in capsys.readouterr().err
    assert touched == []


def test_a_wiki_folder_without_the_pinned_files_stops_the_build_early(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(hs, "running_processes", lambda: [])
    touched = []
    monkeypatch.setattr(hs, "open_client", lambda game: touched.append("client"))
    (tmp_path / "wiki").mkdir()
    code = build.main(["--game", str(tmp_path), "--out", str(tmp_path / "out"), "--wiki-dir", str(tmp_path / "wiki")])
    assert code == 1
    assert "attack.png does not exist" in capsys.readouterr().err
    assert touched == []


def test_a_busy_pack_ends_the_build_with_a_message_not_a_traceback(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(hs, "running_processes", lambda: [])
    monkeypatch.setattr(hs, "open_client", lambda game: Client(tmp_path, "hs_beta", "37.2.0.1", "6000.3.25f1"))
    monkeypatch.setattr(hs, "machine_lock", contextlib.nullcontext)

    def busy(*args, **kwargs):
        raise build.PackBusy("cannot move the pack: a file in it is open. Close the dev server and browser tabs")

    monkeypatch.setattr(build, "build", busy)
    args = ["--game", str(tmp_path), "--out", str(tmp_path / "out"), "--keys", keys_without_wiki(tmp_path)]
    assert build.main(args) == 1
    assert "Close the dev server" in capsys.readouterr().err

"""files.json: the flat index a host downloads the pack by (docs/player.md "Preload")."""

import gzip
import hashlib
import json

import brotli

from hp_assets import files
from hp_assets.manifest import write_manifest


def pack(tmp_path):
    root = tmp_path / "37.2.2.1"
    (root / "scene").mkdir(parents=True)
    (root / "art").mkdir()
    (root / "manifest.json").write_bytes(b'{"schema":1}\n')
    (root / "manifest.json.br").write_bytes(b"br")
    (root / "scene" / "board.json").write_text("{}", encoding="utf-8")
    (root / "art" / "CARD_01.webp").write_bytes(b"\x00" * 10)
    (root / "art" / "a_lower.webp").write_bytes(b"a")
    return root


def test_the_order_is_of_the_paths_characters_on_every_system(tmp_path):
    paths = [f["path"] for f in files.index(pack(tmp_path))["files"]]
    assert paths == sorted(paths)
    assert paths.index("art/CARD_01.webp") < paths.index("art/a_lower.webp")


def test_every_file_with_its_size_and_hash_the_copies_aside(tmp_path):
    root = pack(tmp_path)
    data = files.write_index(root)
    assert data["schema"] == 1 and data["build"] == "37.2.2.1"
    paths = ["art/CARD_01.webp", "art/a_lower.webp", "manifest.json", "scene/board.json"]
    assert [f["path"] for f in data["files"]] == paths
    art = data["files"][0]
    zeros = hashlib.sha256(b"\x00" * 10).hexdigest()
    assert art == {"path": "art/CARD_01.webp", "size": 10, "sha256": zeros, "group": "cards"}
    assert [f["group"] for f in data["files"]] == ["cards", "cards", "core", "core"]
    assert [c["path"] for c in data["compressed"]] == ["manifest.json.br"]
    assert data["count"] == 4 and data["bytes"] == 10 + 1 + 13 + 2
    assert data["manifestSha256"] == hashlib.sha256(b'{"schema":1}\n').hexdigest()
    raw = (root / "files.json").read_bytes()
    assert json.loads(raw) == data
    assert brotli.decompress((root / "files.json.br").read_bytes()) == raw
    assert gzip.decompress((root / "files.json.gz").read_bytes()) == raw


def test_the_index_never_lists_itself_and_a_rebuild_rewrites_nothing(tmp_path):
    root = pack(tmp_path)
    files.write_index(root)
    before = (root / "files.json").stat().st_mtime_ns
    data = files.write_index(root)
    assert "files.json" not in [f["path"] for f in data["files"]]
    assert (root / "files.json").stat().st_mtime_ns == before


def test_a_step_that_changes_a_pack_renews_its_index(tmp_path):
    """A partial build (the finishers) left files.json without its files, so a host never fetched them."""
    root = pack(tmp_path)
    manifest = {"schema": 1, "client": {"build": "37.2.2.1"}}
    write_manifest(root, manifest)
    assert not (root / "files.json").exists()  # a pack without an index (an overlay) gets none
    files.write_index(root)
    assert files.stale(root) is None
    (root / "scene" / "finishers.json").write_text("{}", encoding="utf-8")
    assert "scene/finishers.json" in files.stale(root)
    write_manifest(root, {**manifest, "scene": {}})
    assert files.stale(root) is None
    data = json.loads((root / "files.json").read_bytes())
    assert data["build"] == "37.2.2.1" and "scene/finishers.json" in [f["path"] for f in data["files"]]


def test_a_stale_index_says_why(tmp_path):
    root = pack(tmp_path)
    assert files.stale(root) is None  # none yet
    files.write_index(root)
    (root / "art" / "a_lower.webp").write_bytes(b"bb")
    assert "another size" in files.stale(root)
    (root / "art" / "a_lower.webp").unlink()
    assert "not in the pack" in files.stale(root)
    files.write_index(root)
    (root / "manifest.json").write_bytes(b'{"schema":2}\n')
    assert files.stale(root) == "it is of another manifest.json"


def test_main_needs_a_build_folder(tmp_path, capsys):
    assert files.main([str(tmp_path)]) == 1
    assert files.main([str(pack(tmp_path))]) == 0
    assert "4 files" in capsys.readouterr().out

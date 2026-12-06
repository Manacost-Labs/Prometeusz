import hashlib
import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "check_no_assets.py"


@pytest.fixture(scope="module")
def check():
    spec = importlib.util.spec_from_file_location("check_no_assets", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def repo(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    (tmp_path / "README.md").write_text("player\n", encoding="utf-8")
    add(tmp_path, "README.md")
    return tmp_path


def add(repo: Path, *paths: str) -> None:
    for path in paths:
        file = repo / path
        if not file.exists():
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b"x")
    subprocess.run(["git", "-C", str(repo), "add", *paths], check=True)


def test_a_clean_index_passes(check, repo, capsys):
    add(repo, "packages/player/src/main.ts", "packages/player/public/ui/play.svg")
    assert check.main(["--repo", str(repo)]) == 0


@pytest.mark.parametrize(
    "path",
    ["packages/player/public/frame.png", "art/BG19_010.webp", "pipeline/tests/x.JPG", "a/b.unity3d", "a/b.resS",
     "fonts/Belwe.ttf", "sfx/hit.ogg", "mesh/wind.obj", "ui/numbers.ktx2",
     "models/Card_InPlay_Ally_mesh.c4b026c9.glb", "scene/tavern.gltf", "scene/tavern.bin", "fonts/numbers.fnt",
     "tex/GenFX.dds", "tex/a.tga", "dist/replay-assets-37.2.0.258741.tar.gz", "art.zip", "pack.tgz",
     "sounds/vo.wem", "Hearthstone_Data/resources.assets"],
)
def test_a_client_asset_type_fails_with_its_path(check, repo, capsys, path):
    add(repo, path)
    assert check.main(["--repo", str(repo)]) == 1
    assert path in capsys.readouterr().out


def test_staged_but_uncommitted_files_count(check, repo, capsys):
    add(repo, "staged.png")
    assert check.main(["--repo", str(repo)]) == 1


def test_untracked_files_do_not_count(check, repo):
    (repo / "hs-assets").mkdir()
    (repo / "hs-assets" / "frame.webp").write_bytes(b"x")
    assert check.main(["--repo", str(repo)]) == 0


FONTS = "packages/player/public/fonts/"


def list_fonts(repo: Path, **names: bytes) -> None:
    """FONTS.sha256 listing each `name` (with `_` for the dot) with the sha256 of its bytes."""
    lines = []
    for name, data in names.items():
        lines.append(f"{hashlib.sha256(data).hexdigest()}  {name.replace('_', '.')}")
    (repo / FONTS).mkdir(parents=True, exist_ok=True)
    (repo / FONTS / "FONTS.sha256").write_text("".join(f"{line}\n" for line in lines), encoding="utf-8")


def test_a_player_font_passes_only_listed_with_its_hash_next_to_its_ofl(check, repo, capsys):
    (repo / FONTS).mkdir(parents=True)
    (repo / FONTS / "Free.woff2").write_bytes(b"free font")
    add(repo, FONTS + "Free.woff2")
    assert check.main(["--repo", str(repo)]) == 1
    add(repo, FONTS + "OFL.txt")
    assert check.main(["--repo", str(repo)]) == 1
    list_fonts(repo, Free_woff2=b"free font")
    add(repo, FONTS + "FONTS.sha256")
    assert check.main(["--repo", str(repo)]) == 0


def test_a_listed_font_without_its_ofl_fails(check, repo, capsys):
    (repo / FONTS).mkdir(parents=True)
    (repo / FONTS / "Free.woff2").write_bytes(b"free font")
    list_fonts(repo, Free_woff2=b"free font")
    add(repo, FONTS + "Free.woff2", FONTS + "FONTS.sha256")
    assert check.main(["--repo", str(repo)]) == 1
    assert "fonts/Free.woff2" in capsys.readouterr().out


def test_a_listed_font_with_other_bytes_fails(check, repo, capsys):
    (repo / FONTS).mkdir(parents=True)
    (repo / FONTS / "Free.woff2").write_bytes(b"changed font")
    list_fonts(repo, Free_woff2=b"free font")
    add(repo, FONTS + "Free.woff2", FONTS + "OFL.txt", FONTS + "FONTS.sha256")
    assert check.main(["--repo", str(repo)]) == 1


def test_belwe_never_passes_even_when_listed(check, repo, capsys):
    (repo / FONTS).mkdir(parents=True)
    (repo / FONTS / "Belwe.ttf").write_bytes(b"belwe")
    list_fonts(repo, Belwe_ttf=b"belwe")
    add(repo, FONTS + "Belwe.ttf", FONTS + "OFL.txt", FONTS + "FONTS.sha256")
    assert check.main(["--repo", str(repo)]) == 1
    assert "fonts/Belwe.ttf" in capsys.readouterr().out


def test_gzipped_replays_are_not_assets(check, repo):
    add(repo, "packages/hpr/test/fixtures/battlegrounds-5th.web.hpr", "packages/hpr/test/fixtures/long.hpr.gz")
    assert check.main(["--repo", str(repo)]) == 0


def test_the_font_folder_does_not_admit_images_or_subfolders(check, repo, capsys):
    add(repo, "packages/player/public/fonts/OFL.txt", "packages/player/public/fonts/numbers.png",
        "packages/player/public/fonts/belwe/Belwe.ttf")
    assert check.main(["--repo", str(repo)]) == 1
    out = capsys.readouterr().out
    assert "fonts/numbers.png" in out
    assert "belwe/Belwe.ttf" in out


def test_run_from_a_subfolder_sees_the_whole_index(check, repo, capsys):
    add(repo, "root.png", "pipeline/hp_assets/x.py")
    assert check.main(["--repo", str(repo / "pipeline")]) == 1
    assert "root.png" in capsys.readouterr().out


def test_the_script_runs_isolated(repo):
    add(repo, "leak.wav")
    run = subprocess.run([sys.executable, "-I", str(SCRIPT), "--repo", str(repo)], capture_output=True, text=True)
    assert run.returncode == 1
    assert "leak.wav" in run.stdout

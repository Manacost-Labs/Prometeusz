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
     "fonts/Belwe.ttf", "sfx/hit.ogg", "mesh/wind.obj", "ui/numbers.ktx2"],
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


def test_player_fonts_pass_only_next_to_their_ofl(check, repo, capsys):
    add(repo, "packages/player/public/fonts/Free.woff2")
    assert check.main(["--repo", str(repo)]) == 1
    add(repo, "packages/player/public/fonts/OFL.txt")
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

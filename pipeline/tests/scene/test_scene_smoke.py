"""The scene of a synthetic pack loads in three.js without a page, request, matrix or WebGL error (smoke/shot.mjs).

Runs when HP_SMOKE_NODE_MODULES names a node_modules folder with three 0.171.0 and playwright-core, Node is on PATH
and Playwright's Chromium is installed; skipped otherwise (CI has none of them)."""

import importlib.util
import os
import shutil
import subprocess
from pathlib import Path

import pytest

SMOKE = Path(__file__).with_name("smoke")
MODULES = os.environ.get("HP_SMOKE_NODE_MODULES", "")


def synthetic_pack(out: Path) -> dict:
    spec = importlib.util.spec_from_file_location("synthetic_pack", SMOKE / "synthetic_pack.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.write_pack(out)


@pytest.mark.skipif(not MODULES or not shutil.which("node"), reason="set HP_SMOKE_NODE_MODULES and install Node")
@pytest.mark.parametrize("board", ["tavern", "combat", "herochoice", "place"])
def test_a_synthetic_scene_renders_without_errors(tmp_path, board):
    synthetic_pack(tmp_path / "pack")
    png = tmp_path / f"{board}.png"
    run = subprocess.run(["node", str(SMOKE / "shot.mjs"), str(tmp_path / "pack"), MODULES, board, str(png), "640",
                          "360"], capture_output=True, text=True, timeout=300, check=False)
    assert run.returncode == 0, run.stderr
    assert png.stat().st_size > 0


def test_the_synthetic_pack_has_what_the_viewer_loads(tmp_path):
    section = synthetic_pack(tmp_path / "pack")
    assert section["counts"]["nodes"] > 0 and (tmp_path / "pack" / "manifest.json").is_file()
    assert {p.name for p in (tmp_path / "pack" / "scene").iterdir()} >= {"scene.json", "layout.json", "clips.json",
                                                                         "fsm.json", "mesh", "tex"}

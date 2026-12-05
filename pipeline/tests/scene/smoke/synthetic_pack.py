"""Writes a synthetic pack (only `manifest.json` with a `scene` section and `scene/`) for the smoke render, built by
`build_scene` from the fake client of `tests/scene/scene_fakes.py`: no client file is read.

    uv run --project pipeline python pipeline/tests/scene/smoke/synthetic_pack.py <empty folder>
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # scene_fakes lives one folder up

from scene_fakes import FakeUnity, fake_client

from hp_assets.census import ObjectIndex
from hp_assets.scene.build import build_scene


def write_pack(out: Path) -> dict:
    unity = FakeUnity()
    rows, spec = fake_client(unity)
    spec_file = out / ".scene.toml"
    out.mkdir(parents=True, exist_ok=True)
    spec_file.write_text(spec, encoding="utf-8")
    section = build_scene(SimpleNamespace(build="37.2.0.1"), out, out / ".cache", spec_file=spec_file,
                          log=lambda line: None, index=ObjectIndex(rows), unity=unity)
    spec_file.unlink()
    (out / "manifest.json").write_text(json.dumps({"scene": section}, indent=1), encoding="utf-8")
    return section


if __name__ == "__main__":
    print(write_pack(Path(sys.argv[1]))["counts"])

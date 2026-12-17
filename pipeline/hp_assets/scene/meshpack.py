"""The scene's meshes as one file (`scene.meshPack`): a replay's first step reads about 200 of the 478
`scene/mesh/*.bin`, one request each; on a link with 40 ms of latency that was 2.3 s of the 5.6 s to the first
picture. The pack file is every mesh of `scene.json` back to back (4.4 MB, about 1.5 MB as Brotli), one request,
cached for every replay. The single files stay: a player older than the pack file and the effects that read one
mesh late still use them.

    python -I -m hp_assets.scene.meshpack <pack>/<build>

adds the pack file to a built pack without building it again (the manifest's `scene.meshPack`, the compressed copies).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from hp_assets.manifest import sha256_hex, write_if_changed, write_manifest

PREFIX = "scene/meshes."


def mesh_pack(root: Path, meshes: list[dict]) -> dict:
    """Writes `scene/meshes.<sha8>.bin` (removing an older one) and returns its manifest entry: `file`, `sha256` and
    `index`, mesh file -> [offset, length] in the pack file."""
    files = sorted({m["file"] for m in meshes if isinstance(m.get("file"), str)})
    index: dict[str, list[int]] = {}
    parts: list[bytes] = []
    at = 0
    for file in files:
        data = (root / file).read_bytes()
        index[file] = [at, len(data)]
        parts.append(data)
        at += len(data)
    data = b"".join(parts)
    digest = sha256_hex(data)
    name = f"{PREFIX}{digest[:8]}.bin"
    write_if_changed(root / name, data)
    for old in (root / "scene").glob("meshes.*.bin"):
        if old.name != Path(name).name:
            old.unlink()
    return {"file": name, "sha256": digest, "index": index}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("build", type=Path, help="the pack's <build> folder (with manifest.json)")
    args = parser.parse_args(argv)
    root: Path = args.build
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    section = manifest.get("scene")
    if not isinstance(section, dict):
        print("no scene section in the manifest", file=sys.stderr)
        return 1
    scene = json.loads((root / section["file"]).read_text(encoding="utf-8"))
    section["meshPack"] = mesh_pack(root, scene["meshes"])
    manifest.pop("precompressed", None)
    write_manifest(root, manifest)
    pack = section["meshPack"]
    print(f"{pack['file']}: {len(pack['index'])} meshes, {(root / pack['file']).stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

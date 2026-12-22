"""The flat index of a built pack for a host that downloads it ahead (the Hearthpulse app, docs/player.md "Preload").

    python -m hp_assets.files D:\\Hearthpulse\\hs-assets\\<build>

Writes `<build>/files.json`: every file of the pack with its size and SHA-256, the compressed `.br`/`.gz` copies
aside (a host that serves them may fetch them too; the player never needs them). A host fetches `current.json`, then
this index, downloads and checks each file, and only then writes its own `current.json`: the switch to a new build is
the last write. Written last of a build, after `manifest.json` and its compressed copies: the full build writes it, a
step that rebuilds a part of a pack renews it (`manifest.write_manifest`), and verify fails a pack whose index is of
other files (`stale`). This command is for files copied into a pack by hand.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

from hp_assets.manifest import PRECOMPRESSED, compressed, unpacks_to, write_if_changed

FILES_SCHEMA = 1
INDEX = "files.json"
# The folders the board needs to open a replay; the others (card art, renders, sounds, Constructed cards) are
# fetched by the player as a card or a sound comes. A host that downloads the core first can open a replay sooner.
CORE = ("", "fonts", "materials", "models", "scene", "text", "textures", "ui")


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def index(root: Path, build: str | None = None) -> dict:
    """The index of the pack at `root` (a build folder)."""
    build = build or root.name
    files: list[dict] = []
    copies: list[dict] = []
    # By the path's own characters: the same order on every system (a Windows Path sorts without case).
    for relative in sorted(p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()):
        path = root / relative
        if relative in (INDEX, *(INDEX + s for s in PRECOMPRESSED["suffixes"])):
            continue
        entry = {"path": relative, "size": path.stat().st_size, "sha256": _sha256(path)}
        copy = any(relative.endswith(s) for s in PRECOMPRESSED["suffixes"])
        if copy and (root / relative.rsplit(".", 1)[0]).is_file():
            copies.append(entry)
            continue
        folder = relative.split("/", 1)[0] if "/" in relative else ""
        files.append({**entry, "group": "core" if folder in CORE else "cards"})
    manifest = root / "manifest.json"
    return {
        "schema": FILES_SCHEMA,
        "build": build,
        "manifestSha256": _sha256(manifest) if manifest.is_file() else None,
        "count": len(files),
        "bytes": sum(f["size"] for f in files),
        "files": files,
        "compressed": copies,
    }


def write_index(root: Path, build: str | None = None) -> dict:
    """Writes the index and, as for every JSON of the pack (`PRECOMPRESSED`), its `.br`/`.gz` copies."""
    data = index(root, build)
    raw = (json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")
    write_if_changed(root / INDEX, raw)
    for suffix in PRECOMPRESSED["suffixes"]:
        copy = root / (INDEX + suffix)
        if not (copy.is_file() and unpacks_to(copy.read_bytes(), suffix, raw)):
            write_if_changed(copy, compressed(raw, suffix))
    return data


def stale(root: Path) -> str | None:
    """Why the pack's index does not fit its files (other manifest, paths or sizes); None when it does or there is
    none. The files are not hashed: their hashes are in the manifest, whose own hash the index holds."""
    path = root / INDEX
    if not path.is_file():
        return None
    data = json.loads(path.read_text(encoding="utf-8"))
    own = {INDEX, *(INDEX + s for s in PRECOMPRESSED["suffixes"])}
    there = {p.relative_to(root).as_posix(): p.stat().st_size for p in root.rglob("*") if p.is_file()}
    there = {p: size for p, size in there.items() if p not in own}
    listed = {f["path"]: f["size"] for f in [*data.get("files", []), *data.get("compressed", [])]}
    if new := sorted(there.keys() - listed.keys()):
        return f"{len(new)} files of the pack are not in it: {new[:3]}"
    if gone := sorted(listed.keys() - there.keys()):
        return f"{len(gone)} of its files are not in the pack: {gone[:3]}"
    if changed := sorted(p for p, size in there.items() if listed[p] != size):
        return f"{len(changed)} files have another size: {changed[:3]}"
    manifest = root / "manifest.json"
    if manifest.is_file() and data.get("manifestSha256") != _sha256(manifest):
        return "it is of another manifest.json"
    return None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m hp_assets.files", description=__doc__.splitlines()[0])
    parser.add_argument("root", type=Path, help="the build folder (hs-assets/<build>)")
    args = parser.parse_args(argv)
    if not (args.root / "manifest.json").is_file():
        print(f"{args.root} has no manifest.json", file=sys.stderr)
        return 1
    data = write_index(args.root)
    print(f"{INDEX}: {data['count']} files, {data['bytes'] / 1e6:.0f} MB, {len(data['compressed'])} compressed copies")
    return 0


if __name__ == "__main__":
    sys.exit(main())

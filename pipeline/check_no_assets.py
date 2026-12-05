"""Fails when the git index holds a game-client file type outside the allowed player folders.

    python -I pipeline/check_no_assets.py [--repo PATH]

Exit 0 on a clean index, 1 with each offending path. Client assets live in HP_ASSETS_DIR, never in git.
Standalone on purpose (`-I`, no imports from the repository).
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import PurePosixPath

BANNED = frozenset(
    {".png", ".webp", ".jpg", ".jpeg", ".ktx2", ".basis", ".wav", ".ogg", ".mp3", ".ttf", ".otf", ".woff", ".woff2",
     ".unity3d", ".ress", ".obj", ".fbx"}
)
FONT_TYPES = frozenset({".ttf", ".otf", ".woff", ".woff2"})
FONTS_DIR = "packages/player/public/fonts/"


def tracked(repo: str) -> list[str]:
    command = ["git", "-C", repo, "ls-files", "-z", "--full-name", "--", ":/"]
    listing = subprocess.run(command, capture_output=True, check=True).stdout
    return [p for p in listing.decode("utf-8").split("\0") if p]


def offending(paths: list[str]) -> list[str]:
    """Banned extensions, except the player's own OFL fonts next to their OFL.txt (its SVG icons are not banned)."""
    fonts_licensed = f"{FONTS_DIR}OFL.txt" in paths
    bad = []
    for path in paths:
        suffix = PurePosixPath(path).suffix.lower()
        if suffix not in BANNED:
            continue
        if fonts_licensed and suffix in FONT_TYPES and path.startswith(FONTS_DIR) and "/" not in path[len(FONTS_DIR) :]:
            continue
        bad.append(path)
    return bad


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="client assets must not be in git")
    parser.add_argument("--repo", default=".", help="repository folder (default: current)")
    args = parser.parse_args(argv)
    bad = offending(tracked(args.repo))
    for path in bad:
        print(f"client asset type in git: {path}")
    if bad:
        print(f"{len(bad)} file(s): remove them from the index (git rm --cached) and keep assets in HP_ASSETS_DIR")
        return 1
    print("OK: no client asset types in the git index")
    return 0


if __name__ == "__main__":
    sys.exit(main())

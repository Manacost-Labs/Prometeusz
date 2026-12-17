"""Fails when the git index holds a game-client file type outside what the player may ship itself.

    python -I pipeline/check_no_assets.py [--repo PATH]

Exit 0 on a clean index, 1 with each offending path. Client assets live in HP_ASSETS_DIR, never in git.
The player's own fonts pass only from packages/player/public/fonts/, next to their OFL.txt and listed with their
sha256 in FONTS.sha256 there (`<sha256>  <file name>` per line); Belwe never passes.
Standalone on purpose (`-I`, no imports from the repository).
"""

from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
from pathlib import PurePosixPath

BANNED = frozenset(
    {
        # images and GPU textures
        ".png", ".webp", ".jpg", ".jpeg", ".gif", ".bmp", ".tga", ".tif", ".tiff", ".psd", ".exr", ".avif", ".dds",
        ".ktx", ".ktx2", ".basis",
        # models and scenes (the pack's own glTF), bitmap font descriptors
        ".glb", ".gltf", ".bin", ".obj", ".fbx", ".fnt",
        # sound
        ".wav", ".ogg", ".mp3", ".bnk", ".wem", ".fsb", ".fsb5", ".opus", ".oga", ".webm", ".weba", ".m4a",
        ".aac", ".flac", ".aif", ".aiff",
        # fonts
        ".ttf", ".otf", ".ttc", ".woff", ".woff2",
        # Unity files and archives of a pack
        ".unity3d", ".ress", ".assets", ".resource", ".bundle", ".zip", ".7z", ".tgz",
    }
)
BANNED_ENDINGS = (".tar.gz", ".tar")  # `.gz` alone stays allowed: gzipped replays are `.hpr`
FONT_TYPES = frozenset({".ttf", ".otf", ".woff", ".woff2"})
FONTS_DIR = "packages/player/public/fonts/"
FONTS_LIST = FONTS_DIR + "FONTS.sha256"


def git(repo: str, *args: str) -> bytes:
    return subprocess.run(["git", "-C", repo, *args], capture_output=True, check=True).stdout


def tracked(repo: str) -> list[str]:
    listing = git(repo, "ls-files", "-z", "--full-name", "--", ":/")
    return [p for p in listing.decode("utf-8").split("\0") if p]


def staged_sha256(repo: str, path: str) -> str:
    """sha256 of the file as the index holds it (what a commit would contain)."""
    return hashlib.sha256(git(repo, "show", f":{path}")).hexdigest()


def allowed_fonts(repo: str, paths: list[str]) -> dict[str, str]:
    """File name -> sha256 from FONTS.sha256, only when OFL.txt and the list are both in the index."""
    if f"{FONTS_DIR}OFL.txt" not in paths or FONTS_LIST not in paths:
        return {}
    allowed = {}
    for line in git(repo, "show", f":{FONTS_LIST}").decode("utf-8").splitlines():
        digest, _, name = line.strip().partition("  ")
        if digest and name:
            allowed[name.strip()] = digest.lower()
    return allowed


def offending(paths: list[str], repo: str = ".") -> list[str]:
    fonts = allowed_fonts(repo, paths)
    bad = []
    for path in paths:
        lower = path.lower()
        suffix = PurePosixPath(lower).suffix
        if suffix not in BANNED and not lower.endswith(BANNED_ENDINGS):
            continue
        name = path[len(FONTS_DIR) :]
        if (
            suffix in FONT_TYPES
            and path.startswith(FONTS_DIR)
            and "/" not in name
            and "belwe" not in name.lower()
            and fonts.get(name) == staged_sha256(repo, path)
        ):
            continue
        bad.append(path)
    return bad


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="client assets must not be in git")
    parser.add_argument("--repo", default=".", help="repository folder (default: current)")
    args = parser.parse_args(argv)
    bad = offending(tracked(args.repo), args.repo)
    for path in bad:
        print(f"client asset type in git: {path}")
    if bad:
        print(f"{len(bad)} file(s): remove them from the index (git rm --cached) and keep assets in HP_ASSETS_DIR")
        return 1
    print("OK: no client asset types in the git index")
    return 0


if __name__ == "__main__":
    sys.exit(main())

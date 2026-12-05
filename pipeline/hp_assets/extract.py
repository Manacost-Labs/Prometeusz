"""Key specs (`keys.toml`) and reading their objects out of the client bundles.

The object search follows `find_bundle_object` in Zulut30/buildbgframe (`scripts/assets.py`): the recorded bundle
first, then the rest of its family, so a patch that renames bundle hashes does not lose the key.
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image

KINDS = ("texture", "mesh", "derived", "wiki")


@dataclass(frozen=True)
class KeySpec:
    key: str
    kind: str = "texture"
    look: str = ""
    bundle: str = ""
    family: str = ""
    object: str = ""
    crop: tuple[int, int, int, int] | None = None
    mesh: str = ""
    mesh_bundle: str = ""
    mesh_family: str = ""
    derive: str = ""
    wiki: str = ""
    wiki_sha256: str = ""
    why: str = ""
    options: dict = field(default_factory=dict)

    @property
    def source(self) -> str:
        """The manifest `source` this spec gives when its object is found in `bundle`."""
        if self.kind == "texture" and self.object:
            return f"{self.bundle}:{self.object}"
        if self.kind == "mesh" and self.mesh:
            return f"mesh:{self.mesh_bundle}:{self.mesh}+{self.object}"
        if self.kind == "derived":
            return f"derived:{self.derive}"
        if self.kind == "wiki":
            return f"wiki:{self.wiki}"
        return ""


def load_keys(path: Path) -> dict[str, KeySpec]:
    raw = tomllib.loads(path.read_text(encoding="utf-8"))
    specs = {}
    for key, entry in raw.get("keys", {}).items():
        entry = dict(entry)
        kind = entry.pop("kind", "texture")
        if kind not in KINDS:
            raise ValueError(f"{path}: key {key} has unknown kind {kind!r}")
        crop = entry.pop("crop", None)
        known = {name for name in KeySpec.__dataclass_fields__ if name not in ("key", "kind", "crop", "options")}
        options = {name: entry.pop(name) for name in list(entry) if name not in known}
        specs[key] = KeySpec(key=key, kind=kind, crop=tuple(crop) if crop else None, options=options, **entry)
    return specs


def object_image(obj) -> Image.Image:
    """A Texture2D or Sprite as RGBA, top row first (UnityPy flips Unity's bottom-up rows)."""
    return obj.read().image.convert("RGBA")


class ObjectNotFound(LookupError):
    pass


def find_object(client, bundle: str, family: str, kind: str, name: str, load=None):
    """(bundle file name, object) for `name` of type `kind`, searching `bundle` first, then the `family` glob."""
    load = load or client.load
    paths = client.bundles(bundle) if bundle else []
    if family:
        paths += [p for p in client.bundles(family) if p.name != bundle]
    for path in paths:
        for obj in load(path).objects:
            if obj.type.name == kind and obj.peek_name() == name:
                return path.name, obj
    raise ObjectNotFound(f"{kind} {name} not found in {bundle or '-'} / {family or '-'}")


def crop_image(image: Image.Image, crop: tuple[int, int, int, int] | None) -> Image.Image:
    """Cuts `(x, y, w, h)` (top-left origin) out of an atlas; no resampling."""
    if not crop:
        return image
    x, y, w, h = crop
    if x < 0 or y < 0 or x + w > image.width or y + h > image.height:
        raise ValueError(f"crop {crop} is outside the {image.width}x{image.height} image")
    return image.crop((x, y, x + w, y + h))

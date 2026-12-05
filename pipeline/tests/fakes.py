"""Stand-ins for the client and UnityPy objects, built in the tests: no client file is ever read."""

from __future__ import annotations

import fnmatch
from pathlib import Path
from types import SimpleNamespace


class Kind:
    def __init__(self, name: str) -> None:
        self.name = name


class FakeObject:
    def __init__(self, path_id: int, kind: str, name: str = "", tree: dict | None = None, data=None) -> None:
        self.path_id, self.type, self.name = path_id, Kind(kind), name
        self.tree = tree if tree is not None else {"m_Name": name}
        self.data = data

    def peek_name(self) -> str:
        return self.name

    def read_typetree(self) -> dict:
        return self.tree

    def read(self):
        return self.data


def texture(path_id: int, name: str, image) -> FakeObject:
    return FakeObject(path_id, "Texture2D", name, data=SimpleNamespace(image=image, m_Name=name))


class FakeClient:
    """`files` maps a bundle file name to its objects; `opened` records every load."""

    def __init__(self, files: dict[str, list[FakeObject]], build: str = "37.2.0.1") -> None:
        self.files = files
        self.build, self.unity, self.product = build, "6000.3.25f1", "hs_beta"
        self.game = Path("game")
        self.bundles_dir = self.game / "Data" / "Win"
        self.data_dir = self.game / "Hearthstone_Data"
        self.opened: list[str] = []

    def bundles(self, pattern: str) -> list[Path]:
        return [self.bundles_dir / name for name in sorted(self.files) if fnmatch.fnmatch(name, pattern)]

    def load(self, path: Path):
        self.opened.append(Path(path).name)
        return SimpleNamespace(objects=self.files[Path(path).name])


class InlinePool:
    """ProcessPoolExecutor stand-in: `map` runs lazily in this process, like the real pool yields in order."""

    def __init__(self, *args, **kwargs) -> None:
        pass

    def map(self, fn, *iterables):
        return (fn(*args) for args in zip(*iterables, strict=True))

    def shutdown(self, wait: bool = True, cancel_futures: bool = False) -> None:
        pass

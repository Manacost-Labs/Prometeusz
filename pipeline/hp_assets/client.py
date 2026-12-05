"""The installed Hearthstone client: where it is, which build, and read-only access to its bundles.

`find_game_dir` and `detect_unity_version` are adapted from Manacost-Labs/extract-hs (`hsextract.py`).
"""

from __future__ import annotations

import contextlib
import csv
import io
import re
import subprocess
import sys
import warnings
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

import UnityPy
from UnityPy.exceptions import UnityVersionFallbackWarning

DEFAULT_GAME_DIR = Path(r"D:\Hearthstone")
GAME_PROCESSES = ("Hearthstone.exe", "Battle.net.exe")
EXIT_CLIENT_RUNNING = 2

# Shared with tools/dev/check.ps1 in Hearthpulse: one heavy job at a time on the owner's PC.
LOCAL_CHECK_MUTEX = "Hearthpulse.LocalCheck"


class ClientError(Exception):
    """The game folder is missing or not a Hearthstone client."""


@dataclass(frozen=True)
class Client:
    game: Path
    product: str
    build: str
    unity: str

    @property
    def bundles_dir(self) -> Path:
        return self.game / "Data" / "Win"

    @property
    def data_dir(self) -> Path:
        return self.game / "Hearthstone_Data"

    def bundles(self, pattern: str) -> list[Path]:
        return sorted(self.bundles_dir.glob(pattern))

    def load(self, path: Path):
        """Opens one bundle or assets file; UnityPy reads it with `open(path, "rb")`, nothing is written."""
        return UnityPy.load(str(path))


def find_game_dir() -> Path:
    if sys.platform == "win32":
        import winreg

        try:
            key = winreg.OpenKey(
                winreg.HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Hearthstone",
            )
            return Path(winreg.QueryValueEx(key, "InstallLocation")[0])
        except OSError:
            pass
    return DEFAULT_GAME_DIR


def detect_unity_version(game: Path) -> str:
    """Blizzard strips the engine version from the bundles ("5.x.x"); globalgamemanagers keeps it."""
    head = (game / "Hearthstone_Data" / "globalgamemanagers").read_bytes()[:256]
    found = re.search(rb"\d{4,}\.\d+\.\d+[abfpx]\d+", head)
    if not found:
        raise ClientError("cannot read the Unity version from Hearthstone_Data/globalgamemanagers")
    return found.group().decode("ascii")


def read_product(game: Path) -> tuple[str, str]:
    """(product, build) from `.product.db`, the Battle.net install record: field 1 is the product code."""
    data = (game / ".product.db").read_bytes()
    if len(data) < 2 or data[0] != 0x0A:
        raise ClientError(".product.db does not start with the product code")
    product = data[2 : 2 + data[1]].decode("ascii")
    build = re.search(rb"\d+\.\d+\.\d+\.\d+", data)
    if not build:
        raise ClientError(".product.db has no build version")
    return product, build.group().decode("ascii")


def open_client(game: Path | None) -> Client:
    game = game or find_game_dir()
    if not (game / "Hearthstone_Data").is_dir() or not (game / "Data" / "Win").is_dir():
        raise ClientError(f"no Hearthstone client in {game} (pass --game)")
    product, build = read_product(game)
    unity = detect_unity_version(game)
    UnityPy.config.FALLBACK_UNITY_VERSION = unity
    warnings.simplefilter("ignore", UnityVersionFallbackWarning)  # expected: the bundles carry no version
    return Client(game=game, product=product, build=build, unity=unity)


def running_processes(names: tuple[str, ...] = GAME_PROCESSES) -> list[str]:
    """Which of `names` run now. The client may patch itself while the game or Battle.net is open."""
    if sys.platform != "win32":
        return []
    command = ["tasklist", "/FO", "CSV", "/NH"]
    listing = subprocess.run(command, capture_output=True, check=True, encoding="utf-8", errors="replace").stdout
    seen = {row[0].lower() for row in csv.reader(io.StringIO(listing)) if row}
    return [name for name in names if name.lower() in seen]


def client_running_message(running: list[str]) -> str:
    return f"{', '.join(running)} is running: close the game and Battle.net, then run the pipeline again."


@contextlib.contextmanager
def machine_lock(log: Callable[[str], None] = print) -> Iterator[None]:
    """Holds the shared local-check mutex while a heavy step reads the client; waits for another holder."""
    if sys.platform != "win32":
        yield
        return
    import ctypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
    kernel32.ReleaseMutex.argtypes = (ctypes.c_void_p,)
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
    handle = kernel32.CreateMutexW(None, False, LOCAL_CHECK_MUTEX)
    if not handle:
        raise OSError(ctypes.get_last_error(), "CreateMutexW failed")
    wait_object_0, wait_abandoned, infinite = 0, 0x80, 0xFFFFFFFF
    try:
        state = kernel32.WaitForSingleObject(handle, 0)
        if state not in (wait_object_0, wait_abandoned):
            log(f"Waiting for the current {LOCAL_CHECK_MUTEX} holder to finish...")
            state = kernel32.WaitForSingleObject(handle, infinite)
        if state not in (wait_object_0, wait_abandoned):
            raise OSError(ctypes.get_last_error(), "waiting for the local-check mutex failed")
        try:
            yield
        finally:
            kernel32.ReleaseMutex(handle)
    finally:
        kernel32.CloseHandle(handle)

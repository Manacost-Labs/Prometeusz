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
import threading
import time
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

        uninstall = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Hearthstone"
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, uninstall) as key:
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


class ClientRunning(Exception):
    """The game or Battle.net is open: the pipeline stops (exit code 2) and leaves the live pack as it was."""

    def __init__(self, running: list[str]) -> None:
        names = ", ".join(running)
        super().__init__(f"{names} is running: close the game and Battle.net, then run the pipeline again.")


def ensure_closed() -> None:
    if running := running_processes():
        raise ClientRunning(running)


def no_guard(force: bool = False) -> None:
    """The guard of a run that reads no client (tests)."""


class ClosedGuard:
    """Re-checks that the game and Battle.net stay closed while the client is read: forced after the mutex wait,
    otherwise at most once per `every` seconds between steps (`tasklist` costs about 0.2 s)."""

    def __init__(self, every: float = 5.0, clock: Callable[[], float] = time.monotonic) -> None:
        self.every, self.clock = every, clock
        self.checked = -every

    def __call__(self, force: bool = False) -> None:
        now = self.clock()
        if force or now - self.checked >= self.every:
            ensure_closed()
            self.checked = now


_held = threading.local()  # mutex name -> how deep this thread holds it (machine_lock nests on one thread)


@contextlib.contextmanager
def machine_lock(log: Callable[[str], None] = print, mutex: str = LOCAL_CHECK_MUTEX) -> Iterator[None]:
    """Holds the shared local-check mutex while a heavy step reads the client; waits for another holder.

    A thread of its own waits for the mutex without a timeout and holds it: a wait cut into slices leaves Windows'
    queue at every slice and lets a script that waits whole (`WaitOne()` of tools/dev/check.ps1) in first (QA P2g:
    19 and 43 minutes). The caller's thread polls that thread every second, so Ctrl+C still stops the wait. Nested on
    the thread that holds it, it holds on without a second wait, as a Windows mutex does for its owner (review P2g m6);
    another thread of the process waits like any other process. `log` is called on the caller's thread (review P2g
    n7)."""
    depth = getattr(_held, "depth", {})
    _held.depth = depth
    if sys.platform != "win32" or depth.get(mutex):
        depth[mutex] = depth.get(mutex, 0) + 1
        try:
            yield
        finally:
            depth[mutex] -= 1
        return
    import ctypes

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    kernel32.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
    kernel32.ReleaseMutex.argtypes = (ctypes.c_void_p,)
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
    handle = kernel32.CreateMutexW(None, False, mutex)
    if not handle:
        raise OSError(ctypes.get_last_error(), "CreateMutexW failed")
    wait_object_0, wait_abandoned, wait_timeout, infinite = 0, 0x80, 0x102, 0xFFFFFFFF
    acquired, release, waiting = threading.Event(), threading.Event(), threading.Event()
    state: list[tuple[int, int]] = []  # (wait result, the holder thread's last error)

    def holder() -> None:  # a mutex belongs to the thread that took it: this one takes it, holds it, gives it back
        try:
            result = kernel32.WaitForSingleObject(handle, 0)
            if result == wait_timeout:
                waiting.set()
                result = kernel32.WaitForSingleObject(handle, infinite)
            state.append((result, ctypes.get_last_error()))
            acquired.set()
            if result in (wait_object_0, wait_abandoned):
                release.wait()
                kernel32.ReleaseMutex(handle)
        finally:
            kernel32.CloseHandle(handle)

    thread = threading.Thread(target=holder, name="machine_lock", daemon=True)
    thread.start()
    try:
        told = False
        while not acquired.wait(1.0 if told else 0.05):
            if waiting.is_set() and not told:
                log(f"Waiting for the current {mutex} holder to finish...")
                told = True
        result, error = state[0]
        if result not in (wait_object_0, wait_abandoned):
            raise OSError(error, "waiting for the local-check mutex failed")
        depth[mutex] = 1
        try:
            yield
        finally:
            depth[mutex] = 0
    finally:
        release.set()  # also after Ctrl+C during the wait: the holder gives the mutex back as soon as it gets it
        if acquired.is_set():
            thread.join()

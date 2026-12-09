"""The installed Hearthstone client: where it is, which build, and read-only access to its bundles.

`find_game_dir` and `detect_unity_version` are adapted from Manacost-Labs/extract-hs (`hsextract.py`).
"""

from __future__ import annotations

import contextlib
import csv
import io
import os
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

EXIT_LOCK = 3  # the mutex was not taken: held by a parent process, or --lock-timeout ran out
LOCK_REPEAT = 300.0  # seconds between the lines of a long wait (review P2i m3)
LOCK_HINT = ("build, census and the *.build steps take it themselves: do not run them from a script that holds it "
             "(run-locked.ps1, a wrapper of your own), the process would wait for itself")
# For the --help of each step that takes the mutex (review P2i m3).
LOCK_HELP = (f"The step takes the {LOCAL_CHECK_MUTEX} mutex itself and waits for another heavy job on this PC: run "
             "it without a wrapper. From a script that holds the mutex (run-locked.ps1, a wrapper of your own) it "
             "would wait for itself; it stops at once when its parent holds the mutex, and --lock-timeout gives up "
             f"after that many minutes. Both exit with code {EXIT_LOCK}.")


class LockNotTaken(Exception):
    """The local-check mutex was not taken (exit code 3): its holder is a parent of this process, or the wait ran
    out of --lock-timeout."""


def add_lock_timeout(parser) -> None:
    """`--lock-timeout <minutes>` and the mutex in the step's --help (review P2i m3)."""
    parser.add_argument("--lock-timeout", type=float, default=None, metavar="MINUTES",
                        help=f"give up waiting for {LOCAL_CHECK_MUTEX} after that many minutes (exit {EXIT_LOCK}); "
                             "default: wait as long as it takes")
    parser.epilog = " ".join(filter(None, [parser.epilog, LOCK_HELP]))


def step_lock(minutes: float | None):
    """`machine_lock` of a step run with `--lock-timeout <minutes>` (None: wait as long as it takes)."""
    return machine_lock() if minutes is None else machine_lock(timeout=max(0.0, minutes * 60.0))


def process_table() -> dict[int, tuple[int, str]]:
    """pid -> (parent pid, executable) of every process (a Toolhelp snapshot); empty where it cannot be read."""
    if sys.platform != "win32":
        return {}
    import ctypes
    from ctypes import wintypes

    class Entry(ctypes.Structure):
        _fields_ = [("dwSize", wintypes.DWORD), ("cntUsage", wintypes.DWORD), ("th32ProcessID", wintypes.DWORD),
                    ("th32DefaultHeapID", ctypes.c_size_t), ("th32ModuleID", wintypes.DWORD),
                    ("cntThreads", wintypes.DWORD), ("th32ParentProcessID", wintypes.DWORD),
                    ("pcPriClassBase", wintypes.LONG), ("dwFlags", wintypes.DWORD),
                    ("szExeFile", wintypes.WCHAR * 260)]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    kernel32.CreateToolhelp32Snapshot.argtypes = (wintypes.DWORD, wintypes.DWORD)
    kernel32.Process32FirstW.argtypes = kernel32.Process32NextW.argtypes = (ctypes.c_void_p, ctypes.POINTER(Entry))
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
    snapshot = kernel32.CreateToolhelp32Snapshot(0x2, 0)  # TH32CS_SNAPPROCESS
    if not snapshot or snapshot == ctypes.c_void_p(-1).value:
        return {}
    table: dict[int, tuple[int, str]] = {}
    try:
        entry = Entry()
        entry.dwSize = ctypes.sizeof(Entry)
        more = kernel32.Process32FirstW(snapshot, ctypes.byref(entry))
        while more:
            table[entry.th32ProcessID] = (entry.th32ParentProcessID, entry.szExeFile)
            more = kernel32.Process32NextW(snapshot, ctypes.byref(entry))
    finally:
        kernel32.CloseHandle(snapshot)
    return table


def ancestors(pid: int, table: dict[int, tuple[int, str]]) -> list[int]:
    """The parents of `pid`, nearest first (a pid seen twice ends the chain: Windows reuses the ids of ended
    processes)."""
    chain: list[int] = []
    current = pid
    while current in table:
        parent = table[current][0]
        if parent == 0 or parent == pid or parent in chain or parent not in table:
            break
        chain.append(parent)
        current = parent
    return chain


def mutex_owner(handle) -> int | None:
    """The process that holds the mutex now (`NtQueryMutant`, MutantOwnerInformation, Windows 10 1703 and later):
    None when it is free or the system cannot tell."""
    import ctypes

    class ClientId(ctypes.Structure):
        _fields_ = [("process", ctypes.c_void_p), ("thread", ctypes.c_void_p)]

    ntdll = ctypes.WinDLL("ntdll")
    query = getattr(ntdll, "NtQueryMutant", None)
    if query is None:
        return None
    query.restype = ctypes.c_long
    query.argtypes = (ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_ulong, ctypes.c_void_p)
    owner = ClientId()
    if query(handle, 1, ctypes.byref(owner), ctypes.sizeof(owner), None) != 0:
        return None
    return owner.process or None


def holder_of(owner: int | None, table: dict[int, tuple[int, str]]) -> str:
    if owner is None:
        return "another process"
    name = table.get(owner, (0, ""))[1]
    return f"process {owner} ({name})" if name else f"process {owner}"


@contextlib.contextmanager
def machine_lock(log: Callable[[str], None] = print, mutex: str = LOCAL_CHECK_MUTEX, timeout: float | None = None,
                 repeat: float = LOCK_REPEAT, clock: Callable[[], float] = time.monotonic) -> Iterator[None]:
    """Holds the shared local-check mutex while a heavy step reads the client; waits for another holder.

    A thread of its own waits for the mutex without a timeout and holds it: a wait cut into slices leaves Windows'
    queue at every slice and lets a script that waits whole (`WaitOne()` of tools/dev/check.ps1) in first (QA P2g:
    19 and 43 minutes). Its one wait is on the mutex or a cancel event, and the caller's thread polls it every second,
    so Ctrl+C and a timeout still stop the wait. Nested on the thread that holds it, it holds on without a second
    wait, as a Windows mutex does for its owner (review P2g m6); another thread of the process waits like any other
    process. `log` is called on the caller's thread (review P2g n7).

    A wait is told with its holder and repeated every `repeat` seconds; held by a parent of this process (the step run
    from a script that holds the mutex) it raises LockNotTaken at once instead of waiting for itself, and so does a
    wait longer than `timeout` seconds (review P2i m3)."""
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
    kernel32.CreateEventW.restype = ctypes.c_void_p
    kernel32.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
    kernel32.WaitForMultipleObjects.argtypes = (ctypes.c_uint32, ctypes.c_void_p, ctypes.c_int, ctypes.c_uint32)
    kernel32.ReleaseMutex.argtypes = (ctypes.c_void_p,)
    kernel32.SetEvent.argtypes = (ctypes.c_void_p,)
    kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
    handle = kernel32.CreateMutexW(None, False, mutex)
    if not handle:
        raise OSError(ctypes.get_last_error(), "CreateMutexW failed")
    cancel = kernel32.CreateEventW(None, True, False, None)
    if not cancel:
        kernel32.CloseHandle(handle)
        raise OSError(ctypes.get_last_error(), "CreateEventW failed")
    wait_object_0, wait_abandoned, wait_timeout, infinite = 0, 0x80, 0x102, 0xFFFFFFFF
    acquired, release, waiting = threading.Event(), threading.Event(), threading.Event()
    state: list[tuple[int, int]] = []  # (wait result, the holder thread's last error)

    def holder() -> None:  # a mutex belongs to the thread that took it: this one takes it, holds it, gives it back
        try:
            result = kernel32.WaitForSingleObject(handle, 0)
            if result == wait_timeout:
                waiting.set()
                both = (ctypes.c_void_p * 2)(handle, cancel)
                result = kernel32.WaitForMultipleObjects(2, both, False, infinite)  # the mutex or the cancel event
            state.append((result, ctypes.get_last_error()))
            acquired.set()
            if result in (wait_object_0, wait_abandoned):
                release.wait()
                kernel32.ReleaseMutex(handle)
        finally:
            kernel32.CloseHandle(handle)

    def refuse(why: str) -> None:
        kernel32.SetEvent(cancel)
        raise LockNotTaken(why)

    thread = threading.Thread(target=holder, name="machine_lock", daemon=True)
    thread.start()
    try:
        started, told = clock(), None
        while not acquired.wait(1.0 if told is not None else 0.05):
            if not waiting.is_set():
                continue
            waited = clock() - started
            if told is None or waited - told >= repeat:
                table = process_table()
                owner = mutex_owner(handle)
                who = holder_of(owner, table)
                if owner is not None and owner in ancestors(os.getpid(), table):
                    refuse(f"{mutex} is held by {who}, a parent of this process: it would wait for itself. "
                           f"{LOCK_HINT[0].upper()}{LOCK_HINT[1:]}; run the step without the wrapper.")
                if told is None:
                    log(f"Waiting for {mutex}, held by {who}, to be free ({LOCK_HINT}).")
                else:
                    log(f"Still waiting for {mutex} after {waited / 60:.0f} min, held by {who} ({LOCK_HINT}).")
                told = waited
            if timeout is not None and waited >= timeout:
                who = holder_of(mutex_owner(handle), process_table())
                refuse(f"{mutex} was not free within {timeout / 60:g} min (--lock-timeout), held by {who}.")
        result, error = state[0]
        if result not in (wait_object_0, wait_abandoned):
            raise OSError(error, "waiting for the local-check mutex failed")
        depth[mutex] = 1
        try:
            yield
        finally:
            depth[mutex] = 0
    finally:
        release.set()  # the holder gives the mutex back as soon as it has it
        kernel32.SetEvent(cancel)  # and a wait still on stops (Ctrl+C, a refusal)
        thread.join()
        kernel32.CloseHandle(cancel)

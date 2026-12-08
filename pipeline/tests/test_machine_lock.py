"""The machine mutex: a waiter waits whole and takes the mutex when its holder lets go (QA P2g: waits cut into
one-second slices lost their turn to whole waiters for 19 and 43 minutes); Ctrl+C stops a wait; a nested lock on
the holding thread does not wait for itself (review P2g m6)."""

import _thread
import sys
import threading
import time
import uuid

import pytest

from hp_assets import client as hs

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="a Windows named mutex")


class RawMutex:
    """Another program's hold or whole wait on the mutex (`WaitOne()` of check.ps1): WaitForSingleObject on a thread."""

    def __init__(self, name: str) -> None:
        import ctypes

        self.kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        self.kernel32.CreateMutexW.restype = ctypes.c_void_p
        self.kernel32.WaitForSingleObject.argtypes = (ctypes.c_void_p, ctypes.c_uint32)
        self.kernel32.ReleaseMutex.argtypes = (ctypes.c_void_p,)
        self.kernel32.CloseHandle.argtypes = (ctypes.c_void_p,)
        self.name = name
        self.taken, self.let_go = threading.Event(), threading.Event()
        self.result: int | None = None

    def run(self, timeout_ms: int = 0xFFFFFFFF, on_taken=lambda: None) -> threading.Thread:
        def hold() -> None:
            handle = self.kernel32.CreateMutexW(None, False, self.name)
            try:
                self.result = self.kernel32.WaitForSingleObject(handle, timeout_ms)
                if self.result in (0, 0x80):
                    on_taken()
                    self.taken.set()
                    self.let_go.wait()
                    self.kernel32.ReleaseMutex(handle)
            finally:
                self.kernel32.CloseHandle(handle)

        thread = threading.Thread(target=hold, daemon=True)
        thread.start()
        return thread


def name() -> str:
    return f"Hearthpulse.Test.{uuid.uuid4().hex}"


def test_a_waiter_gets_the_mutex_when_the_holder_lets_go():
    mutex = name()
    holder = RawMutex(mutex)
    holder.run()
    holder.taken.wait(5)
    waiting, inside = threading.Event(), threading.Event()

    def waiter() -> None:
        with hs.machine_lock(log=lambda line: waiting.set(), mutex=mutex):
            inside.set()

    thread = threading.Thread(target=waiter)
    thread.start()
    assert waiting.wait(5) and not inside.is_set()  # it waits while the other holds it
    holder.let_go.set()
    thread.join(5)
    assert inside.is_set()


def test_the_wait_is_told_on_the_caller_s_thread():
    """Review P2g n7: `log` runs where the caller runs, not on the thread that holds the mutex."""
    mutex = name()
    holder = RawMutex(mutex)
    holder.run()
    holder.taken.wait(5)
    told: list[threading.Thread] = []

    def waiter() -> None:
        with hs.machine_lock(log=lambda line: told.append(threading.current_thread()), mutex=mutex):
            pass

    thread = threading.Thread(target=waiter)
    thread.start()
    deadline = time.monotonic() + 5
    while not told and time.monotonic() < deadline:
        time.sleep(0.01)
    holder.let_go.set()
    thread.join(5)
    assert told == [thread]


def test_the_lock_keeps_its_turn_against_a_whole_waiter_that_came_later():
    """A slice-by-slice wait leaves the queue at each slice: a whole waiter that queued later but before the last
    slice went first (QA P2g: 0 of 4 before, 4 of 4 after)."""
    mutex = name()
    holder = RawMutex(mutex)
    holder.run()
    holder.taken.wait(5)
    order: list[str] = []
    waiting = threading.Event()

    def ours() -> None:
        with hs.machine_lock(log=lambda line: waiting.set(), mutex=mutex):
            order.append("machine_lock")

    mine = threading.Thread(target=ours)
    mine.start()
    assert waiting.wait(5)
    time.sleep(0.3)
    later = RawMutex(mutex)
    later_thread = later.run(on_taken=lambda: order.append("whole waiter"))
    time.sleep(1.5)  # past a one-second slice of the old wait: it would queue again behind the whole waiter
    holder.let_go.set()
    mine.join(5)
    later.let_go.set()
    later_thread.join(5)
    assert order == ["machine_lock", "whole waiter"]


def test_ctrl_c_stops_the_wait_and_the_mutex_is_given_back():
    mutex = name()
    holder = RawMutex(mutex)
    holder.run()
    holder.taken.wait(5)
    timer = threading.Timer(0.5, _thread.interrupt_main)
    timer.start()
    started = time.monotonic()
    with pytest.raises(KeyboardInterrupt), hs.machine_lock(log=lambda line: None, mutex=mutex):
        pytest.fail("the lock was taken while another held it")
    assert time.monotonic() - started < 3  # within a poll of the second, not when the holder lets go
    holder.let_go.set()
    after = RawMutex(mutex)
    thread = after.run(timeout_ms=5000)
    assert after.taken.wait(6) and after.result == 0  # given back, not abandoned
    after.let_go.set()
    thread.join(5)


def test_a_nested_lock_on_the_holding_thread_does_not_wait_for_itself():
    mutex = name()
    done = threading.Event()

    def nested() -> None:
        with hs.machine_lock(log=lambda line: None, mutex=mutex), \
                hs.machine_lock(log=lambda line: pytest.fail("waited for itself"), mutex=mutex):
            pass
        done.set()

    thread = threading.Thread(target=nested, daemon=True)
    thread.start()
    assert done.wait(5)
    with hs.machine_lock(log=lambda line: pytest.fail("the mutex was kept"), mutex=mutex):
        pass  # free again after the outer lock


def test_the_mutex_is_free_after_an_error_inside():
    mutex = name()
    with pytest.raises(RuntimeError), hs.machine_lock(log=lambda line: None, mutex=mutex):
        raise RuntimeError("the step failed")
    with hs.machine_lock(log=lambda line: pytest.fail("the mutex was kept"), mutex=mutex):
        pass

"""The machine mutex: a waiter waits whole and takes the mutex when its holder lets go (QA P2g: waits cut into
one-second slices lost their turn to whole waiters for 19 and 43 minutes)."""

import sys
import threading
import time
import uuid

import pytest

from hp_assets import client as hs

pytestmark = pytest.mark.skipif(sys.platform != "win32", reason="a Windows named mutex")


def test_a_waiter_gets_the_mutex_when_the_holder_lets_go():
    name = f"Hearthpulse.Test.{uuid.uuid4().hex}"
    order: list[str] = []
    first_in, let_go = threading.Event(), threading.Event()

    def first() -> None:
        with hs.machine_lock(log=lambda line: None, mutex=name):
            order.append("first in")
            first_in.set()
            let_go.wait()
            order.append("first out")

    def second() -> None:
        with hs.machine_lock(log=lambda line: order.append("waiting"), mutex=name):
            order.append("second in")

    one = threading.Thread(target=first)
    one.start()
    first_in.wait()
    two = threading.Thread(target=second)
    two.start()
    time.sleep(0.3)
    assert order == ["first in", "waiting"]  # the second waits while the first holds it
    let_go.set()
    one.join(5)
    two.join(5)
    assert order == ["first in", "waiting", "first out", "second in"]


def test_the_mutex_is_free_after_an_error_inside():
    name = f"Hearthpulse.Test.{uuid.uuid4().hex}"
    with pytest.raises(RuntimeError), hs.machine_lock(log=lambda line: None, mutex=name):
        raise RuntimeError("the step failed")
    with hs.machine_lock(log=lambda line: pytest.fail("the mutex was kept"), mutex=name):
        pass

"""Every test draws the hero choice's minion types for 6 of the client's 11 types (6 pictures a language, not 462):
a text step of the real list takes about a minute. `test_text` checks the real list."""

import pytest

from hp_assets import text

ALL_MINION_TYPE_TAGS = dict(text.MINION_TYPE_TAGS)


@pytest.fixture(autouse=True, scope="session")
def fewer_minion_types():
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(text, "MINION_TYPE_TAGS", dict(list(ALL_MINION_TYPE_TAGS.items())[:6]))
        yield

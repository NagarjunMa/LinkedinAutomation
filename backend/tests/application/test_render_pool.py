import asyncio

import pytest

from app.application import render_pool
from app.application.errors import ResourceBusyError


def test_run_render_executes_on_the_shared_pool_thread():
    thread_name = asyncio.run(render_pool.run_render(lambda: __import__("threading").current_thread().name))
    assert thread_name.startswith("pdf-render")


def test_run_render_raises_busy_when_every_slot_is_taken(monkeypatch):
    async def go():
        monkeypatch.setattr(render_pool, "_slots", asyncio.Semaphore(0))
        monkeypatch.setattr(render_pool, "_ACQUIRE_TIMEOUT_S", 0.01)
        with pytest.raises(ResourceBusyError):
            await render_pool.run_render(lambda: b"x")

    asyncio.run(go())

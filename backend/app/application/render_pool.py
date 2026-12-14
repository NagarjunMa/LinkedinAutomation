"""One bounded worker pool and one capacity gate shared by every PDF render caller.

Each worker thread keeps its own Chromium (Playwright is thread-bound), so the worker
count is also the cap on live browsers.
"""

import asyncio
import functools
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, TypeVar

from app.application.errors import ResourceBusyError

RENDER_WORKERS = 2
_ACQUIRE_TIMEOUT_S = 1

T = TypeVar("T")

_executor = ThreadPoolExecutor(max_workers=RENDER_WORKERS, thread_name_prefix="pdf-render")
_slots = asyncio.Semaphore(RENDER_WORKERS)


async def run_render(fn: Callable[..., T], *args, **kwargs) -> T:
    """Run a blocking render on the shared pool, or raise ResourceBusyError if it stays full."""
    try:
        await asyncio.wait_for(_slots.acquire(), timeout=_ACQUIRE_TIMEOUT_S)
    except TimeoutError as exc:
        raise ResourceBusyError("PDF export capacity is busy; please retry shortly") from exc
    try:
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(_executor, functools.partial(fn, *args, **kwargs))
    finally:
        _slots.release()

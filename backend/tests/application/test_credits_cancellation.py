"""A cancelled paid operation (client disconnect) must refund and keep cancelling."""

import asyncio
from unittest.mock import MagicMock, patch

import pytest

from app.application.credits import paid_operation


def test_cancellation_refunds_once_and_propagates():
    session = MagicMock()
    with patch("app.application.credits.debit"), patch("app.application.credits.refund") as refund:
        with pytest.raises(asyncio.CancelledError):
            with paid_operation(session, "user-1", 2, "evaluate"):
                raise asyncio.CancelledError()
    refund.assert_called_once_with(session, user_id="user-1", amount=2, reason="evaluate")


def test_success_does_not_refund():
    session = MagicMock()
    with patch("app.application.credits.debit"), patch("app.application.credits.refund") as refund:
        with paid_operation(session, "user-1", 2, "evaluate"):
            pass
    refund.assert_not_called()


@pytest.mark.asyncio
async def test_a_cancelled_task_gets_its_credits_back():
    session = MagicMock()
    started = asyncio.Event()

    async def paid_work():
        with paid_operation(session, "user-1", 1, "evaluate"):
            started.set()
            await asyncio.sleep(60)

    with patch("app.application.credits.debit"), patch("app.application.credits.refund") as refund:
        task = asyncio.create_task(paid_work())
        await started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    refund.assert_called_once()

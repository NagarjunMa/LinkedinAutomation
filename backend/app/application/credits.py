"""Transport-neutral transaction boundary for paid application operations."""

import hashlib
import logging
from contextlib import contextmanager

from sqlalchemy.orm import Session
from sqlalchemy.exc import SQLAlchemyError

from app.application.errors import CreditReconciliationError, ExternalServiceError, InsufficientBalanceError
from app.services.credits.ledger import CreditLockUnavailable, InsufficientCredits, debit, refund


logger = logging.getLogger(__name__)


@contextmanager
def paid_operation(db: Session, user_id: str, amount: int, reason: str):
    try:
        debit(db, user_id=user_id, amount=amount, reason=reason)
        db.commit()
    except InsufficientCredits as exc:
        db.rollback()
        raise InsufficientBalanceError("Insufficient credits") from exc
    except (SQLAlchemyError, CreditLockUnavailable) as exc:
        db.rollback()
        raise ExternalServiceError("Credit service unavailable") from exc
    except Exception:
        db.rollback()
        raise

    try:
        yield
    except BaseException:
        # Cancellation (a client disconnect) is a BaseException, not an Exception:
        # without it the debit would be kept for work the user never received.
        try:
            refund(db, user_id=user_id, amount=amount, reason=reason)
            db.commit()
        except Exception as refund_error:
            db.rollback()
            logger.critical(
                "Paid operation refund requires reconciliation",
                extra={
                    "user_ref": hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:16],
                    "amount": amount,
                    "reason": reason,
                },
                exc_info=True,
            )
            raise CreditReconciliationError(
                "Credit refund requires reconciliation"
            ) from refund_error
        raise

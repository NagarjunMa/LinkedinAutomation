"""Per-user call budgets for endpoints that spend model tokens.

The limiter is in-process memory: it bounds one worker's burst, which is the
abuse this guards against, not a global quota. A multi-worker deployment would
need shared storage before relying on exact numbers.
"""

from fastapi import HTTPException

from app.core.rate_limiter import RateLimiter

_limiter = RateLimiter()

# operation -> (max calls, window seconds)
AI_LIMITS: dict[str, tuple[int, int]] = {
    "jd_options": (10, 60),
    "resume_rewrite": (10, 60),
}


def check_ai_rate_limit(user_id: str, operation: str, *, limiter: RateLimiter | None = None) -> None:
    """Spend one call from the user's budget or raise 429 with Retry-After."""
    limiter = limiter or _limiter
    max_requests, window = AI_LIMITS[operation]
    if limiter.check_endpoint_rate_limit(user_id, operation, max_requests, window):
        return
    retry_after = max(1, limiter.get_reset_time(user_id, operation, window))
    raise HTTPException(
        status_code=429,
        detail="Too many requests. Please wait before trying again.",
        headers={"Retry-After": str(retry_after)},
    )

"""Run the ATS check in the same killable, capacity-limited worker as parsing."""

from app.services.resume.ats_simulator import ATSResult
from app.services.resume.file_security import ResumeFileError, run_parser_worker


async def simulate_ats_isolated(content: bytes, filename: str) -> ATSResult:
    payload = await run_parser_worker(content, "app.services.resume.ats_worker", filename)
    try:
        return ATSResult.model_validate(payload["ats"])
    except (KeyError, TypeError, ValueError) as exc:
        raise ResumeFileError("Resume could not be analyzed") from exc

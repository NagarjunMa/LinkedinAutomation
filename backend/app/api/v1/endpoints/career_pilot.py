"""Authenticated, private Career Coach pilot preferences."""

from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.error_mapping import to_http_exception
from app.application.career_pilot import CareerPilotService
from app.application.errors import ApplicationError
from app.core.auth import get_current_user_id
from app.db.session import get_db
from app.schemas.career.pilot import PilotChange, PilotState


router = APIRouter(prefix="/career/pilot", tags=["career-pilot"])


def _service(response: Response, owner: str = Depends(get_current_user_id), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return CareerPilotService(db, owner)


Service = Annotated[CareerPilotService, Depends(_service)]


@router.get("")
def get_pilot(service: Service) -> PilotState:
    return service.get()


@router.patch("")
def change_pilot(data: PilotChange, service: Service) -> PilotState:
    try:
        return service.change(data)
    except ApplicationError as exc:
        raise to_http_exception(exc) from None

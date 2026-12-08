"""Configuración del LLM por usuario (`/ai/config`), que usa el agente en modo servidor, y los perfiles de modelo de
los sub-agentes (`/ai/profiles`).

`/ai/generate` y `/ai/generate/stream` (pipeline de `PROMPT`) se retiraron.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session

from app.core.deps import get_current_user
from app.db.session import get_session
from app.models.user import User
from app.schemas.ai import AiConfigIn, AiConfigOut, AiProfileOut, AiProfilesIn
from app.services import config_service

router = APIRouter(prefix="/ai", tags=["ai"])

CurrentUser = Annotated[User, Depends(get_current_user)]
DbSession = Annotated[Session, Depends(get_session)]


@router.get("/config", response_model=AiConfigOut)
def get_ai_config(user: CurrentUser, session: DbSession) -> AiConfigOut:
    ai = config_service.get_ai(session, user.id)
    return AiConfigOut(
        provider=ai.get("provider", "openai"),
        api_base=ai.get("api_base"),
        model=ai.get("model", ""),
        has_key=bool(ai.get("api_key")),
        profiles=[AiProfileOut(**p) for p in config_service.get_ai_profiles(session, user.id)],
    )


@router.put("/config", response_model=AiConfigOut)
def put_ai_config(body: AiConfigIn, user: CurrentUser, session: DbSession) -> AiConfigOut:
    try:
        config_service.validate_ai_base_url(body.api_base)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    config_service.set_ai(
        session,
        user.id,
        {"provider": body.provider, "api_base": body.api_base, "model": body.model, "api_key": body.api_key},
    )
    profiles = [AiProfileOut(**p) for p in config_service.get_ai_profiles(session, user.id)]
    return AiConfigOut(provider=body.provider, api_base=body.api_base, model=body.model, has_key=True, profiles=profiles)


@router.put("/profiles", response_model=list[AiProfileOut])
def put_ai_profiles(body: AiProfilesIn, user: CurrentUser, session: DbSession) -> list[AiProfileOut]:
    """Reemplaza los perfiles de modelo de los sub-agentes (hasta 3). Un perfil sin `api_key` conserva la de antes."""
    try:
        for p in body.profiles:
            config_service.validate_ai_base_url(p.api_base)
        config_service.set_ai_profiles(session, user.id, [p.model_dump() for p in body.profiles])
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc
    return [AiProfileOut(**p) for p in config_service.get_ai_profiles(session, user.id)]

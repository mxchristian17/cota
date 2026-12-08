import logging
import time
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlmodel import Session, select

from app.core.config import Settings, get_settings
from app.core.deps import get_current_user
from app.db.session import get_session
from app.models.agent_conversation import AgentConversation
from app.models.user import User
from app.schemas.agent import (
    AgentStepIn,
    AgentStepOut,
    AgentUsageOut,
    ConversationIn,
    ConversationOut,
)
from app.services import agent_limits, agent_service, config_service

router = APIRouter(prefix="/agent", tags=["agent"])
logger = logging.getLogger("cota.agent")

CurrentUser = Annotated[User, Depends(get_current_user)]
DbSession = Annotated[Session, Depends(get_session)]
AppSettings = Annotated[Settings, Depends(get_settings)]


@router.post("/step", response_model=AgentStepOut)
async def agent_step(body: AgentStepIn, user: CurrentUser, session: DbSession, settings: AppSettings) -> AgentStepOut:
    """Una vuelta del agente con la key del usuario guardada en el servidor, dentro de sus límites de uso.

    Cada paso deja una línea en `cota.agent` (`agent_service.log_step`), salga bien o no.
    """
    started = time.perf_counter()
    # Un sub-agente usa el modelo de su perfil; cada paso suyo cuenta en los mismos límites.
    ai = config_service.get_ai_profile(session, user.id, body.profile) if body.profile else config_service.get_ai(session, user.id)
    if not ai.get("api_key") or not ai.get("model"):
        agent_service.log_step(logger, user_id=user.id, cfg=ai, started=started, outcome="auth", profile=body.profile)
        detail = "That model profile is not saved on the server." if body.profile else "No AI provider configured on the server."
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail, headers={"X-Agent-Error": "auth"})
    try:
        day = agent_limits.acquire(session, user.id, settings.agent_rate_per_minute, settings.agent_daily_token_budget)
    except agent_limits.LimitExceeded as exc:
        agent_service.log_step(logger, user_id=user.id, cfg=ai, started=started, outcome="limit", limit=exc.kind, profile=body.profile)
        headers = {"X-Agent-Error": "limit", "Retry-After": str(exc.retry_after)}
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, exc.message, headers=headers) from None
    try:
        out = await agent_service.step(ai, body.system, body.messages, body.tools)
    except Exception as exc:  # noqa: BLE001 — los detalles del proveedor nunca vuelven al cliente
        failure = agent_service.classify_error(exc)
        agent_service.log_step(logger, user_id=user.id, cfg=ai, started=started, outcome=failure.code, profile=body.profile)
        headers = {"X-Agent-Error": failure.code}
        if failure.retry_after:
            headers["Retry-After"] = str(failure.retry_after)
        raise HTTPException(failure.status, failure.message, headers=headers) from None
    usage = out.get("usage") or {}
    agent_limits.add_tokens(session, user.id, day, int(usage.get("input", 0)) + int(usage.get("output", 0)))
    agent_service.log_step(logger, user_id=user.id, cfg=ai, started=started, usage=usage, profile=body.profile)
    return AgentStepOut(**out)


@router.get("/usage", response_model=AgentUsageOut)
def agent_usage(user: CurrentUser, session: DbSession, settings: AppSettings) -> AgentUsageOut:
    """Uso del agente del usuario en modo servidor: pasos y tokens de hoy y de los últimos 30 días (UTC),
    con los límites vigentes (0 = sin límite). Lo muestran los ajustes del panel."""
    return AgentUsageOut(
        **agent_limits.usage_summary(session, user.id),
        rate_per_minute=settings.agent_rate_per_minute,
        daily_token_budget=settings.agent_daily_token_budget,
    )


def _out(c: AgentConversation) -> ConversationOut:
    return ConversationOut(id=c.id, title=c.title, messages=c.messages or [], context=c.context, meta=c.meta, updated_at=c.updated_at.isoformat())


@router.get("/conversations", response_model=list[ConversationOut])
def list_conversations(user: CurrentUser, session: DbSession) -> list[ConversationOut]:
    rows = session.exec(select(AgentConversation).where(AgentConversation.user_id == user.id).order_by(AgentConversation.updated_at.desc())).all()  # type: ignore[attr-defined]
    return [_out(c) for c in rows]


@router.put("/conversations/{conv_id}", response_model=ConversationOut)
def put_conversation(conv_id: str, body: ConversationIn, user: CurrentUser, session: DbSession, settings: AppSettings) -> ConversationOut:
    if not conv_id or len(conv_id) > 64:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Invalid conversation id.")
    c = session.get(AgentConversation, (user.id, conv_id))
    if c is None:
        # Tope por usuario: sólo al crear; actualizar una existente siempre se puede.
        try:
            agent_limits.ensure_conversation_slot(session, user.id, settings.agent_max_conversations)
        except agent_limits.ConversationLimit as exc:
            raise HTTPException(status.HTTP_409_CONFLICT, exc.message) from None
        c = AgentConversation(user_id=user.id, id=conv_id)
    c.title, c.messages, c.context, c.updated_at = body.title, body.messages, body.context, datetime.now(UTC)
    # `meta` (cajas de contexto): sólo si el cliente lo manda; un cliente anterior no lo borra.
    if "meta" in body.model_fields_set:
        c.meta = body.meta
    session.add(c)
    session.commit()
    session.refresh(c)
    return _out(c)


@router.delete("/conversations/{conv_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(conv_id: str, user: CurrentUser, session: DbSession) -> None:
    """Borra una conversación del usuario. Sólo las propias: la de otro usuario da 404, como una que no existe."""
    c = session.get(AgentConversation, (user.id, conv_id))
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found.")
    session.delete(c)
    session.commit()

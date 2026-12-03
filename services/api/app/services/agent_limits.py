"""Límites de uso del agente en modo servidor: pasos por minuto, tokens por día y conversaciones guardadas.

El conteo vive en la base de datos (`agent_usage`, una fila por usuario y día UTC) y se reserva con un único UPDATE
condicional: vale igual con varias instancias de la API y con un pooler en modo transacción, porque no depende de
estado en memoria ni de bloqueos de sesión. La ventana por minuto es fija (el minuto del reloj): en el borde entre dos
minutos puede dejar pasar hasta el doble del límite en 60 s, a cambio de una sola fila y un solo UPDATE por paso.
"""

import math
from datetime import UTC, date, datetime, time, timedelta
from typing import Literal

from sqlalchemy import case, func, or_, update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from app.models.agent_conversation import AgentConversation
from app.models.agent_usage import AgentUsage

LimitKind = Literal["rate", "budget"]


class LimitExceeded(Exception):
    """El usuario llegó al límite de pasos por minuto (`rate`) o al presupuesto diario de tokens (`budget`)."""

    def __init__(self, kind: LimitKind, message: str, retry_after: int) -> None:
        super().__init__(message)
        self.kind = kind
        self.message = message
        self.retry_after = retry_after


class ConversationLimit(Exception):
    """El usuario ya tiene el máximo de conversaciones guardadas: no puede crear otra hasta borrar alguna."""

    def __init__(self, count: int, cap: int) -> None:
        self.count = count
        self.cap = cap
        self.message = (
            f"You have {count} saved agent conversations and the limit is {cap}: "
            "delete some to save new ones."
        )
        super().__init__(self.message)


def _minute(now: datetime) -> int:
    return int(now.timestamp() // 60)


def _seconds_to_midnight(now: datetime) -> int:
    midnight = datetime.combine(now.date() + timedelta(days=1), time.min, tzinfo=UTC)
    return max(1, math.ceil((midnight - now).total_seconds()))


def _reserve(session: Session, user_id: int, day: date, minute: int, rate: int, budget: int) -> bool:
    """Suma un pedido a la fila del día si no pasa ningún límite. En el SET se leen los valores de antes del UPDATE."""
    conditions = [col(AgentUsage.user_id) == user_id, col(AgentUsage.day) == day]
    if rate:
        conditions.append(or_(col(AgentUsage.minute) != minute, col(AgentUsage.minute_requests) < rate))
    if budget:
        conditions.append(col(AgentUsage.tokens) < budget)
    stmt = (
        update(AgentUsage)
        .where(*conditions)
        .values(
            requests=col(AgentUsage.requests) + 1,
            minute_requests=case((col(AgentUsage.minute) == minute, col(AgentUsage.minute_requests) + 1), else_=1),
            minute=minute,
        )
        .execution_options(synchronize_session=False)
    )
    result = session.exec(stmt)
    session.commit()
    return result.rowcount == 1


def _exceeded(row: AgentUsage, rate: int, budget: int, now: datetime) -> LimitExceeded:
    if budget and row.tokens >= budget:
        return LimitExceeded(
            "budget",
            f"The daily agent budget of {budget} tokens is used up. It resets at 00:00 UTC.",
            _seconds_to_midnight(now),
        )
    wait = max(1, 60 - now.second)
    return LimitExceeded("rate", f"Too many agent steps: the limit is {rate} per minute. Try again in {wait} s.", wait)


def acquire(session: Session, user_id: int, rate: int, budget: int, now: datetime | None = None) -> date:
    """Reserva un paso del agente para el usuario y devuelve el día UTC de la fila (para `add_tokens`).

    `rate` = pasos por minuto y `budget` = tokens por día; 0 apaga cada límite. Lanza `LimitExceeded` si no hay lugar.
    """
    now = now or datetime.now(UTC)
    day, minute = now.date(), _minute(now)
    for _ in range(2):
        if _reserve(session, user_id, day, minute, rate, budget):
            return day
        row = session.get(AgentUsage, (user_id, day), populate_existing=True)
        if row is not None:
            raise _exceeded(row, rate, budget, now)
        # Primer paso del día: crea la fila. Si otra instancia la creó a la vez, el INSERT choca y se reintenta el UPDATE.
        session.add(AgentUsage(user_id=user_id, day=day, requests=1, minute=minute, minute_requests=1))
        try:
            session.commit()
            return day
        except IntegrityError:
            session.rollback()
    raise LimitExceeded("rate", "Too many agent steps at once. Try again in a few seconds.", 1)


def add_tokens(session: Session, user_id: int, day: date, tokens: int) -> None:
    """Suma los tokens de un paso a la fila del día que reservó `acquire`."""
    if tokens <= 0:
        return
    stmt = (
        update(AgentUsage)
        .where(col(AgentUsage.user_id) == user_id, col(AgentUsage.day) == day)
        .values(tokens=col(AgentUsage.tokens) + tokens)
        .execution_options(synchronize_session=False)
    )
    session.exec(stmt)
    session.commit()


#: Días del período largo de `usage_summary` (incluido hoy).
USAGE_PERIOD_DAYS = 30


def usage_summary(session: Session, user_id: int, now: datetime | None = None) -> dict[str, dict[str, int]]:
    """Pasos y tokens del usuario hoy y en los últimos 30 días UTC (hoy incluido), de las filas de `agent_usage`."""
    today = (now or datetime.now(UTC)).date()
    since = today - timedelta(days=USAGE_PERIOD_DAYS - 1)
    rows = session.exec(
        select(AgentUsage.day, AgentUsage.requests, AgentUsage.tokens).where(
            col(AgentUsage.user_id) == user_id, col(AgentUsage.day) >= since, col(AgentUsage.day) <= today
        )
    ).all()
    out = {"today": {"requests": 0, "tokens": 0}, "last_30_days": {"requests": 0, "tokens": 0}}
    for day, requests, tokens in rows:
        periods = ("today", "last_30_days") if day == today else ("last_30_days",)
        for period in periods:
            out[period]["requests"] += int(requests)
            out[period]["tokens"] += int(tokens)
    return out


def ensure_conversation_slot(session: Session, user_id: int, cap: int) -> None:
    """Antes de crear una conversación nueva: lanza `ConversationLimit` si el usuario ya tiene `cap` guardadas."""
    count = session.exec(
        select(func.count()).select_from(AgentConversation).where(col(AgentConversation.user_id) == user_id)
    ).one()
    if count >= cap:
        raise ConversationLimit(count, cap)

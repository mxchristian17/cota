"""Límites de uso del agente en modo servidor: pasos por minuto, tokens por día y conversaciones."""

import os
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

import app.models
from app.core.config import Settings, get_settings
from app.main import app
from app.models.agent_usage import AgentUsage
from app.models.user import User
from app.services import agent_service
from app.services.agent_limits import (
    ConversationLimit,
    LimitExceeded,
    acquire,
    add_tokens,
    ensure_conversation_slot,
)
from tests.conftest import auth_headers

T0 = datetime(2026, 12, 2, 10, 15, 20, tzinfo=UTC)
NEXT_MINUTE = datetime(2026, 12, 2, 10, 16, 0, tzinfo=UTC)


@pytest.fixture
def session() -> Iterator[Session]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        yield s
    SQLModel.metadata.drop_all(engine)


def _usage(session: Session, user_id: int = 1) -> AgentUsage:
    row = session.get(AgentUsage, (user_id, T0.date()), populate_existing=True)
    assert row is not None
    return row


def test_the_31st_step_of_a_minute_is_limited_and_the_next_minute_starts_over(session: Session) -> None:
    for _ in range(30):
        assert acquire(session, 1, 30, 0, T0) == T0.date()
    with pytest.raises(LimitExceeded) as err:
        acquire(session, 1, 30, 0, T0)
    assert err.value.kind == "rate"
    assert err.value.retry_after == 40
    assert "30 per minute" in err.value.message
    assert _usage(session).requests == 30
    acquire(session, 1, 30, 0, NEXT_MINUTE)
    row = _usage(session)
    assert (row.requests, row.minute_requests) == (31, 1)


def test_limits_are_per_user(session: Session) -> None:
    acquire(session, 1, 1, 0, T0)
    acquire(session, 2, 1, 0, T0)
    with pytest.raises(LimitExceeded):
        acquire(session, 1, 1, 0, T0)


def test_zero_turns_each_limit_off(session: Session) -> None:
    for _ in range(50):
        acquire(session, 1, 0, 0, T0)
    add_tokens(session, 1, T0.date(), 10**9)
    acquire(session, 1, 0, 0, T0)
    assert _usage(session).requests == 51


def test_the_daily_budget_waits_until_midnight_utc(session: Session) -> None:
    acquire(session, 1, 30, 1000, T0)
    add_tokens(session, 1, T0.date(), 600)
    acquire(session, 1, 30, 1000, T0)
    add_tokens(session, 1, T0.date(), 400)
    with pytest.raises(LimitExceeded) as err:
        acquire(session, 1, 30, 1000, T0)
    assert err.value.kind == "budget"
    assert err.value.retry_after == (24 * 3600) - (10 * 3600 + 15 * 60 + 20)
    assert _usage(session).tokens == 1000
    # Otro día, otra fila.
    assert acquire(session, 1, 30, 1000, datetime(2026, 12, 3, 0, 0, 1, tzinfo=UTC)).isoformat() == "2026-12-03"


def test_add_tokens_ignores_empty_usage(session: Session) -> None:
    acquire(session, 1, 30, 0, T0)
    add_tokens(session, 1, T0.date(), 0)
    assert _usage(session).tokens == 0


def test_a_lost_insert_race_retries_the_update(session: Session, monkeypatch) -> None:
    """Otra instancia crea la fila del día entre el UPDATE (0 filas) y el INSERT: se reintenta el UPDATE."""
    real_commit = session.commit
    calls = {"n": 0}

    def racing_commit() -> None:
        calls["n"] += 1
        pending = [o for o in session.new if isinstance(o, AgentUsage)]
        if pending:
            session.expunge(pending[0])
            session.add(AgentUsage(user_id=1, day=T0.date(), requests=5, minute=0, minute_requests=0))
            real_commit()
            raise IntegrityError("INSERT", {}, Exception("duplicate key"))
        real_commit()

    monkeypatch.setattr(session, "commit", racing_commit)
    acquire(session, 1, 30, 0, T0)
    monkeypatch.setattr(session, "commit", real_commit)
    row = _usage(session)
    assert (row.requests, row.minute_requests) == (6, 1)


def test_the_conversation_cap_counts_only_the_users_own(session: Session) -> None:
    from app.models.agent_conversation import AgentConversation

    session.add_all([AgentConversation(user_id=1, id=f"c{i}", title="", messages=[]) for i in range(2)])
    session.add(AgentConversation(user_id=2, id="x", title="", messages=[]))
    session.commit()
    ensure_conversation_slot(session, 1, 3)
    with pytest.raises(ConversationLimit) as err:
        ensure_conversation_slot(session, 1, 2)
    assert "2 saved agent conversations" in err.value.message


# --- Integración por HTTP ---------------------------------------------------------------------------------------------


@pytest.fixture
def limited(client: TestClient, monkeypatch) -> Iterator[TestClient]:
    def fake(messages, info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart(content="Done.")])

    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(fake))
    app.dependency_overrides[get_settings] = lambda: Settings(agent_rate_per_minute=2, agent_max_conversations=2)
    yield client
    app.dependency_overrides.pop(get_settings, None)


def _configured(client: TestClient, email: str) -> dict[str, str]:
    h = auth_headers(client, email)
    r = client.put("/ai/config", json={"provider": "openai", "api_base": None, "model": "test", "api_key": "sk-test"}, headers=h)
    assert r.status_code == 200
    return h


def test_step_answers_429_with_limit_and_retry_after(limited: TestClient) -> None:
    h = _configured(limited, "limit@example.com")
    body = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}
    assert [limited.post("/agent/step", json=body, headers=h).status_code for _ in range(2)] == [200, 200]
    r = limited.post("/agent/step", json=body, headers=h)
    assert r.status_code == 429
    assert r.headers["x-agent-error"] == "limit"
    assert 1 <= int(r.headers["retry-after"]) <= 60
    assert "2 per minute" in r.json()["detail"]
    # Otro usuario tiene su propia cuenta.
    assert limited.post("/agent/step", json=body, headers=_configured(limited, "other@example.com")).status_code == 200


def test_step_without_a_key_does_not_count(limited: TestClient) -> None:
    h = auth_headers(limited, "nokey@example.com")
    body = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}
    assert {limited.post("/agent/step", json=body, headers=h).status_code for _ in range(4)} == {400}


def test_the_conversation_cap_blocks_only_new_ones(limited: TestClient) -> None:
    h = auth_headers(limited, "cap@example.com")
    for cid in ("a", "b"):
        assert limited.put(f"/agent/conversations/{cid}", json={"title": cid}, headers=h).status_code == 200
    r = limited.put("/agent/conversations/c", json={"title": "c"}, headers=h)
    assert r.status_code == 409
    assert "limit is 2" in r.json()["detail"]
    assert limited.put("/agent/conversations/a", json={"title": "renamed"}, headers=h).status_code == 200
    assert limited.delete("/agent/conversations/b", headers=h).status_code == 204
    assert limited.put("/agent/conversations/c", json={"title": "c"}, headers=h).status_code == 200


# --- Postgres (opcional): el UPDATE condicional bajo concurrencia real ---------------------------------------------------

PG_URL = os.environ.get("COTA_TEST_PG_URL")


@pytest.mark.skipif(not PG_URL, reason="COTA_TEST_PG_URL no definida (Postgres de prueba vacío)")
def test_postgres_counts_concurrent_steps_exactly() -> None:
    engine = create_engine(PG_URL or "", pool_size=12)
    SQLModel.metadata.create_all(engine)
    try:
        with Session(engine) as s:
            user = User(email="pg-limits@example.com", hashed_password="x")
            s.add(user)
            s.commit()
            uid = user.id or 0

        def step(_: int) -> bool:
            with Session(engine) as s:
                try:
                    acquire(s, uid, 30, 0, T0)
                    return True
                except LimitExceeded:
                    return False

        # 60 pasos a la vez sobre una fila que todavía no existe: carrera del INSERT y del UPDATE.
        with ThreadPoolExecutor(max_workers=12) as pool:
            results = list(pool.map(step, range(60)))
        assert results.count(True) == 30
        with Session(engine) as s:
            add_tokens(s, uid, T0.date(), 1234)
            row = s.get(AgentUsage, (uid, T0.date()))
            assert row is not None
            assert (row.requests, row.minute_requests, row.tokens) == (30, 30, 1234)
            with pytest.raises(LimitExceeded) as err:
                acquire(s, uid, 30, 1000, NEXT_MINUTE)
            assert err.value.kind == "budget"
    finally:
        SQLModel.metadata.drop_all(engine)
        engine.dispose()

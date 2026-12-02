"""Observabilidad del agente en modo servidor: una línea de registro por paso y `GET /agent/usage`."""

import logging
from collections.abc import Iterator
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine

from app.core.config import Settings, get_settings
from app.main import app
from app.models.agent_usage import AgentUsage
from app.services import agent_service
from app.services.agent_limits import usage_summary
from tests.conftest import auth_headers

KEY = "sk-test-NEVER-LOGGED-91c2"
PROMPT = "draw the secret flange PROMPT-CONTENT-4411"
ANSWER = "Here is ANSWER-CONTENT-5522"
SYSTEM = "SYSTEM-CONTENT-6633"


def _steps(caplog: pytest.LogCaptureFixture) -> list[dict]:
    return [r.agent_step for r in caplog.records if r.name == "cota.agent" and hasattr(r, "agent_step")]


def _configure(client: TestClient, email: str, model: str = "test-model") -> dict[str, str]:
    h = auth_headers(client, email)
    body = {"provider": "openai", "api_base": None, "model": model, "api_key": KEY}
    assert client.put("/ai/config", json=body, headers=h).status_code == 200
    return h


def test_each_step_logs_one_structured_line_without_content_or_keys(client: TestClient, monkeypatch, caplog) -> None:
    answers = iter([ModelResponse(parts=[TextPart(content=ANSWER)])])

    def model(messages, info: AgentInfo) -> ModelResponse:
        answer = next(answers, None)
        if answer is None:
            raise ModelHTTPError(401, "m", {"error": {"message": f"invalid key {KEY}"}})
        return answer

    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(model))
    h = _configure(client, "obs@example.com")
    body = {"system": SYSTEM, "messages": [{"role": "user", "text": PROMPT}], "tools": []}
    assert client.post("/agent/step", json=body, headers=h).status_code == 200
    assert client.post("/agent/step", json=body, headers=h).status_code == 400

    ok, failed = _steps(caplog)
    assert ok["outcome"] == "ok" and failed["outcome"] == "auth"
    for step in (ok, failed):
        assert step["provider"] == "openai" and step["model"] == "test-model"
        assert isinstance(step["user_id"], int) and step["latency_ms"] >= 0
    assert ok["input_tokens"] > 0 and ok["output_tokens"] > 0
    assert failed["input_tokens"] == failed["output_tokens"] == 0
    line = next(r.getMessage() for r in caplog.records if getattr(r, "agent_step", None) is ok)
    assert line.startswith("agent_step user_id=") and "outcome=ok" in line
    # Ni el contenido (system, pedido, respuesta) ni la key, en ningún registro.
    for secret in (KEY, KEY[3:], PROMPT, "PROMPT-CONTENT", ANSWER, "ANSWER-CONTENT", SYSTEM):
        assert secret not in caplog.text


def test_a_limited_step_and_a_missing_key_are_logged_with_their_class(client: TestClient, monkeypatch, caplog) -> None:
    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(lambda m, i: ModelResponse(parts=[TextPart(content="ok")])))
    app.dependency_overrides[get_settings] = lambda: Settings(agent_rate_per_minute=1)
    try:
        caplog.set_level(logging.INFO, logger="cota.agent")
        h = _configure(client, "limited@example.com")
        body = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}
        assert [client.post("/agent/step", json=body, headers=h).status_code for _ in range(2)] == [200, 429]
        assert client.post("/agent/step", json=body, headers=auth_headers(client, "nokey@example.com")).status_code == 400
    finally:
        app.dependency_overrides.pop(get_settings, None)
    ok, limited, nokey = _steps(caplog)
    assert (ok["outcome"], limited["outcome"], limited["limit"], nokey["outcome"]) == ("ok", "limit", "rate", "auth")
    assert nokey["provider"] == nokey["model"] == "-"


def test_a_strange_model_name_cannot_forge_fields_or_lines(client: TestClient, monkeypatch, caplog) -> None:
    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(lambda m, i: ModelResponse(parts=[TextPart(content="ok")])))
    caplog.set_level(logging.INFO, logger="cota.agent")
    h = _configure(client, "forge@example.com", model="m outcome=ok\nuser_id=1")
    assert client.post("/agent/step", json={"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}, headers=h).status_code == 200
    (step,) = _steps(caplog)
    assert step["model"] == "m_outcome_ok_user_id_1"
    assert "\n" not in caplog.records[-1].getMessage()


@pytest.fixture
def session() -> Iterator[Session]:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    SQLModel.metadata.create_all(engine)
    with Session(engine) as s:
        yield s
    SQLModel.metadata.drop_all(engine)


def test_usage_sums_today_and_the_last_30_days_of_the_user(session: Session) -> None:
    now = datetime(2026, 12, 2, 10, 0, tzinfo=UTC)
    today = now.date()

    def row(user_id: int, day: date, requests: int, tokens: int) -> AgentUsage:
        return AgentUsage(user_id=user_id, day=day, requests=requests, tokens=tokens)

    session.add_all([
        row(1, today, 3, 300),
        row(1, today - timedelta(days=29), 2, 200),  # entra: el día 30 contando hoy
        row(1, today - timedelta(days=30), 50, 5000),  # queda afuera
        row(2, today, 7, 700),  # otro usuario
    ])
    session.commit()
    assert usage_summary(session, 1, now) == {"today": {"requests": 3, "tokens": 300}, "last_30_days": {"requests": 5, "tokens": 500}}
    assert usage_summary(session, 3, now) == {"today": {"requests": 0, "tokens": 0}, "last_30_days": {"requests": 0, "tokens": 0}}


def test_get_usage_counts_the_steps_and_shows_the_limits(client: TestClient, monkeypatch) -> None:
    assert client.get("/agent/usage").status_code == 401
    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(lambda m, i: ModelResponse(parts=[TextPart(content="ok")])))
    app.dependency_overrides[get_settings] = lambda: Settings(agent_rate_per_minute=30, agent_daily_token_budget=50_000)
    try:
        h = _configure(client, "usage@example.com")
        empty = client.get("/agent/usage", headers=h).json()
        assert empty == {
            "today": {"requests": 0, "tokens": 0},
            "last_30_days": {"requests": 0, "tokens": 0},
            "rate_per_minute": 30,
            "daily_token_budget": 50_000,
        }
        body = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}
        assert client.post("/agent/step", json=body, headers=h).status_code == 200
        used = client.get("/agent/usage", headers=h).json()
    finally:
        app.dependency_overrides.pop(get_settings, None)
    assert used["today"]["requests"] == used["last_30_days"]["requests"] == 1
    assert used["today"]["tokens"] == used["last_30_days"]["tokens"] > 0
    # Otro usuario no ve el uso de este.
    assert client.get("/agent/usage", headers=auth_headers(client, "other@example.com")).json()["today"]["requests"] == 0

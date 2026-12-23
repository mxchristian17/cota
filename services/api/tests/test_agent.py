import logging

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic_ai.exceptions import ModelHTTPError
from pydantic_ai.messages import ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from app.services import agent_service
from tests.conftest import auth_headers

TOOLS = [{"name": "run_commands", "description": "Run a script", "parameters": {"type": "object", "properties": {"script": {"type": "string"}}, "required": ["script"]}}]


def _configure(client: TestClient, headers: dict[str, str]) -> None:
    resp = client.put("/ai/config", json={"provider": "openai", "api_base": None, "model": "test", "api_key": "sk-test"}, headers=headers)
    assert resp.status_code == 200


def test_step_returns_tool_calls_and_then_text(client: TestClient, monkeypatch) -> None:
    seen: list[list] = []

    def fake(messages, info: AgentInfo) -> ModelResponse:
        seen.append(messages)
        assert [t.name for t in info.function_tools] == ["run_commands"]
        if len(messages) == 1:
            return ModelResponse(parts=[TextPart(content="Drawing."), ToolCallPart(tool_name="run_commands", args={"script": "CIRCLE 0,0 10"}, tool_call_id="t1")])
        return ModelResponse(parts=[TextPart(content="Done.")])

    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(fake))
    h = auth_headers(client, "agent@example.com")
    _configure(client, h)
    r1 = client.post("/agent/step", json={"system": "You are a test.", "messages": [{"role": "user", "text": "circle"}], "tools": TOOLS}, headers=h)
    assert r1.status_code == 200
    body = r1.json()
    assert body["tool_calls"] == [{"id": "t1", "name": "run_commands", "args": {"script": "CIRCLE 0,0 10"}}]
    msgs = [
        {"role": "user", "text": "circle"},
        {"role": "assistant", "text": "Drawing.", "toolCalls": body["tool_calls"], "raw": body["raw"]},
        {"role": "tool", "results": [{"id": "t1", "name": "run_commands", "text": "OK\nCreated: CIRCLE center 0,0,0 r 10"}]},
    ]
    r2 = client.post("/agent/step", json={"system": "You are a test.", "messages": msgs, "tools": TOOLS}, headers=h)
    assert r2.json()["text"] == "Done."
    # El sistema va en el primer pedido y el resultado de la herramienta vuelve al modelo.
    assert "You are a test." in repr(seen[0][0])
    assert "CIRCLE center 0,0,0 r 10" in repr(seen[1][-1])


def test_images_keep_their_type() -> None:
    png = agent_service._image("data:image/png;base64,QUJD")
    jpeg = agent_service._image("data:image/jpeg;base64,QUJD")
    assert png and (png.media_type, png.data) == ("image/png", b"ABC")
    assert jpeg and (jpeg.media_type, jpeg.data) == ("image/jpeg", b"ABC")
    assert agent_service._image("data:image/svg+xml;base64,QUJD") is None
    assert agent_service._image("https://example.com/a.png") is None


def test_step_needs_a_server_key_and_login(client: TestClient) -> None:
    assert client.post("/agent/step", json={"system": "s", "messages": [], "tools": []}).status_code == 401
    h = auth_headers(client, "nokey@example.com")
    r = client.post("/agent/step", json={"system": "s", "messages": [], "tools": []}, headers=h)
    assert r.status_code == 400
    assert r.headers["x-agent-error"] == "auth"


SECRET_BODY = {"error": {"message": "invalid key sk-live-SECRET for org-SECRET"}}


@pytest.mark.parametrize(
    ("exc", "status", "code"),
    [
        (ModelHTTPError(401, "m", SECRET_BODY), 400, "auth"),
        (ModelHTTPError(403, "m", SECRET_BODY), 400, "auth"),
        (ModelHTTPError(429, "m", SECRET_BODY, headers={"Retry-After": "12"}), 429, "quota"),
        (ModelHTTPError(402, "m", SECRET_BODY), 429, "quota"),
        (ModelHTTPError(400, "m", {"error": {"message": "This model's maximum context length is 128000 tokens"}}), 413, "context_overflow"),
        (ModelHTTPError(413, "m", SECRET_BODY), 413, "context_overflow"),
        (httpx.ConnectError("no route to sk-live-SECRET"), 504, "network"),
        (ModelHTTPError(500, "m", SECRET_BODY), 502, "provider"),
        (RuntimeError("sk-live-SECRET exploded"), 502, "provider"),
    ],
)
def test_provider_errors_become_classes_without_details(client: TestClient, monkeypatch, caplog, exc: Exception, status: int, code: str) -> None:
    def fail(messages, info: AgentInfo) -> ModelResponse:
        raise exc

    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(fail))
    h = auth_headers(client, f"err-{code}-{status}@example.com")
    _configure(client, h)
    r = client.post("/agent/step", json={"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": TOOLS}, headers=h)
    assert r.status_code == status
    assert r.headers["x-agent-error"] == code
    # Ni el cuerpo del proveedor ni la key llegan al cliente o al log.
    assert "SECRET" not in r.text
    assert "SECRET" not in caplog.text
    if code == "quota":
        assert int(r.headers["retry-after"]) > 0
    else:
        assert "retry-after" not in r.headers


def test_the_key_never_reaches_the_logs(client: TestClient, monkeypatch, caplog) -> None:
    """Ni al guardar la config, ni en un paso que sale bien, ni en uno que falla, ni con el límite."""
    key = "sk-test-NEVER-LOGGED-7f3a"
    answers = iter([ModelResponse(parts=[TextPart(content="Done.")])])

    def model(messages, info: AgentInfo) -> ModelResponse:
        answer = next(answers, None)
        if answer is None:
            raise ModelHTTPError(401, "m", {"error": {"message": f"invalid key {key}"}})
        return answer

    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(agent_service, "build_model", lambda cfg: FunctionModel(model))
    h = auth_headers(client, "logs@example.com")
    assert client.put("/ai/config", json={"provider": "openai", "api_base": None, "model": "test", "api_key": key}, headers=h).status_code == 200
    body = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": TOOLS}
    assert client.post("/agent/step", json=body, headers=h).status_code == 200
    assert client.post("/agent/step", json=body, headers=h).status_code == 400
    assert caplog.records, "the failure must be logged (without the key)"
    assert key not in caplog.text
    assert key[3:] not in caplog.text


def test_quota_uses_the_provider_wait_or_a_default() -> None:
    assert agent_service.classify_error(ModelHTTPError(429, "m", None, headers={"Retry-After": "12.2"})).retry_after == 13
    assert agent_service.classify_error(ModelHTTPError(429, "m", None)).retry_after == agent_service.DEFAULT_RETRY_AFTER
    assert agent_service.classify_error(ModelHTTPError(429, "m", None, headers={"Retry-After": "soon"})).retry_after == agent_service.DEFAULT_RETRY_AFTER


def test_conversations_are_saved_per_user(client: TestClient) -> None:
    a = auth_headers(client, "a@example.com")
    b = auth_headers(client, "b@example.com")
    r = client.put("/agent/conversations/c1", json={"title": "Plate", "messages": [{"role": "user", "text": "plate"}], "context": 120}, headers=a)
    assert r.status_code == 200
    assert [c["title"] for c in client.get("/agent/conversations", headers=a).json()] == ["Plate"]
    assert client.get("/agent/conversations", headers=b).json() == []


def test_conversation_meta_keeps_the_context_boxes(client: TestClient) -> None:
    """Las cajas de contexto viajan en `meta`; un PUT sin `meta` no las borra; null las quita."""
    a = auth_headers(client, "a@example.com")
    boxes = {"boxes": [{"id": "B1", "min": [0, 0, 0], "max": [100, 50, 0], "name": "wheel"}]}
    r = client.put("/agent/conversations/c1", json={"title": "Frame", "messages": [], "context": 0, "meta": boxes}, headers=a)
    assert r.status_code == 200
    assert r.json()["meta"] == boxes
    client.put("/agent/conversations/c1", json={"title": "Frame 2", "messages": [], "context": 10}, headers=a)
    assert client.get("/agent/conversations", headers=a).json()[0]["meta"] == boxes
    client.put("/agent/conversations/c1", json={"title": "Frame 2", "messages": [], "context": 10, "meta": None}, headers=a)
    assert client.get("/agent/conversations", headers=a).json()[0]["meta"] is None
    big = {"boxes": [{"name": "x" * 30_000}]}
    assert client.put("/agent/conversations/c1", json={"title": "Frame", "messages": [], "context": 0, "meta": big}, headers=a).status_code == 422


def test_a_user_deletes_only_their_own_conversations(client: TestClient) -> None:
    a = auth_headers(client, "a@example.com")
    b = auth_headers(client, "b@example.com")
    client.put("/agent/conversations/c1", json={"title": "Plate", "messages": [], "context": 0}, headers=a)
    assert client.delete("/agent/conversations/c1", headers=b).status_code == 404
    assert client.delete("/agent/conversations/c1", headers=a).status_code == 204
    assert client.get("/agent/conversations", headers=a).json() == []
    assert client.delete("/agent/conversations/c1", headers=a).status_code == 404


def test_pydantic_ai_categories_are_recognized_by_name() -> None:
    # pydantic-ai ≥ 2 clasifica las fallas aunque no traigan estado HTTP (p. ej. errores dentro de un stream).
    class ModelContextWindowExceededError(RuntimeError):
        pass

    class ModelRateLimitError(RuntimeError):
        retry_after = 7.0

    class ModelConnectionError(RuntimeError):
        pass

    assert agent_service.classify_error(ModelContextWindowExceededError()).code == "context_overflow"
    assert agent_service.classify_error(ModelRateLimitError()).retry_after == 7
    assert agent_service.classify_error(ModelConnectionError()).status == 504

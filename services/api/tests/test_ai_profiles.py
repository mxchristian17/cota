"""Perfiles de modelo de los sub-agentes: `PUT /ai/profiles`, `profiles` dentro de la config `_ai` (sin
migración) y `profile` en `/agent/step`, que usa el modelo del perfil y cuenta en los mismos límites."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import FunctionModel

from app.core.config import Settings, get_settings
from app.main import app
from app.services import agent_service, config_service
from tests.conftest import auth_headers

MAIN = {"provider": "openai", "api_base": None, "model": "main-model", "api_key": "sk-main"}
FAST = {"name": "fast", "provider": "anthropic", "model": "fast-model", "api_key": "sk-fast"}
STEP = {"system": "s", "messages": [{"role": "user", "text": "hi"}], "tools": []}


@pytest.fixture
def models(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    """Configs con que se armó cada modelo (una por paso)."""
    seen: list[dict[str, Any]] = []

    def build(cfg: dict[str, Any]) -> FunctionModel:
        seen.append(cfg)
        return FunctionModel(lambda _m, _i: ModelResponse(parts=[TextPart(content=f"from {cfg['model']}")]))

    monkeypatch.setattr(agent_service, "build_model", build)
    return seen


def test_profiles_are_saved_without_returning_their_keys(client: TestClient) -> None:
    h = auth_headers(client, "profiles1@example.com")
    r = client.put("/ai/profiles", json={"profiles": [FAST, {**FAST, "name": "Vision", "model": "v-model", "api_key": "sk-v"}]}, headers=h)
    assert r.status_code == 200
    assert r.json() == [
        {"name": "fast", "provider": "anthropic", "api_base": None, "model": "fast-model", "has_key": True},
        {"name": "Vision", "provider": "anthropic", "api_base": None, "model": "v-model", "has_key": True},
    ]
    cfg = client.get("/ai/config", headers=h).json()
    assert [p["name"] for p in cfg["profiles"]] == ["fast", "Vision"]
    assert "sk-fast" not in client.get("/ai/config", headers=h).text
    # Ni la config general la devuelve (`_ai` es interna).
    assert "_ai" not in client.get("/config", headers=h).json()["data"]


def test_an_old_config_has_no_profiles_and_the_main_model_keeps_them(client: TestClient) -> None:
    """Sin migración: una config `_ai` anterior no tiene `profiles`; guardar el modelo principal no los borra."""
    h = auth_headers(client, "profiles2@example.com")
    assert client.put("/ai/config", json=MAIN, headers=h).status_code == 200
    assert client.get("/ai/config", headers=h).json()["profiles"] == []
    assert client.put("/ai/profiles", json={"profiles": [FAST]}, headers=h).status_code == 200
    r = client.put("/ai/config", json={**MAIN, "model": "other"}, headers=h)
    assert r.status_code == 200
    assert [p["name"] for p in r.json()["profiles"]] == ["fast"]
    got = client.get("/ai/config", headers=h).json()
    assert (got["model"], got["has_key"], [p["model"] for p in got["profiles"]]) == ("other", True, ["fast-model"])


def test_a_profile_without_key_keeps_the_saved_one(client: TestClient, models: list[dict[str, Any]]) -> None:
    h = auth_headers(client, "profiles3@example.com")
    assert client.put("/ai/profiles", json={"profiles": [FAST]}, headers=h).status_code == 200
    no_key = {k: v for k, v in FAST.items() if k != "api_key"}
    assert client.put("/ai/profiles", json={"profiles": [{**no_key, "model": "fast-2"}]}, headers=h).status_code == 200
    assert client.post("/agent/step", json={**STEP, "profile": "FAST"}, headers=h).json()["text"] == "from fast-2"
    assert models[-1]["api_key"] == "sk-fast"
    # Uno nuevo sin key no se guarda; los que había quedan.
    r = client.put("/ai/profiles", json={"profiles": [no_key, {**no_key, "name": "new"}]}, headers=h)
    assert r.status_code == 422
    assert [p["name"] for p in client.get("/ai/config", headers=h).json()["profiles"]] == ["fast"]
    # Con otro proveedor, la clave guardada no sigue: hay que volver a darla.
    assert client.put("/ai/profiles", json={"profiles": [{**no_key, "provider": "openai"}]}, headers=h).status_code == 422
    assert client.get("/ai/config", headers=h).json()["profiles"][0]["provider"] == "anthropic"
    # Una lista vacía los borra.
    assert client.put("/ai/profiles", json={"profiles": []}, headers=h).json() == []


def test_a_profile_moved_to_another_base_needs_its_key_again(client: TestClient, monkeypatch: pytest.MonkeyPatch, models: list[dict[str, Any]]) -> None:
    """Una clave guardada nunca va a una base distinta de la que el usuario eligió para ella."""
    base = "https://api.z.ai/api/paas/v4"
    allowed = get_settings().model_copy(update={"ai_allowed_base_urls": base})
    monkeypatch.setattr(config_service, "get_settings", lambda: allowed)
    h = auth_headers(client, "profiles8@example.com")
    assert client.put("/ai/profiles", json={"profiles": [FAST]}, headers=h).status_code == 200
    no_key = {k: v for k, v in FAST.items() if k != "api_key"}
    assert client.put("/ai/profiles", json={"profiles": [{**no_key, "api_base": base}]}, headers=h).status_code == 422
    assert client.get("/ai/config", headers=h).json()["profiles"][0]["api_base"] is None
    # Con la clave, sí.
    assert client.put("/ai/profiles", json={"profiles": [{**FAST, "api_key": "sk-zai", "api_base": base}]}, headers=h).status_code == 200
    client.post("/agent/step", json={**STEP, "profile": "fast"}, headers=h)
    assert (models[-1]["api_base"], models[-1]["api_key"]) == (base, "sk-zai")


@pytest.mark.parametrize(
    "profiles",
    [
        [FAST, {**FAST, "name": "b"}, {**FAST, "name": "c"}, {**FAST, "name": "d"}],  # más de 3
        [FAST, {**FAST, "name": "Fast"}],  # nombres repetidos (sin mayúsculas)
        [{**FAST, "name": ""}],
        [{**FAST, "name": "a\nb"}],
        [{**FAST, "name": "x" * 41}],
        [{**FAST, "model": ""}],
        [{**FAST, "provider": "other"}],
        [{**FAST, "extra": 1}],
        [{**FAST, "api_base": "http://evil.example/v1"}],  # SSRF: sólo bases https de la lista
    ],
)
def test_invalid_profiles_are_rejected(client: TestClient, profiles: list[dict[str, Any]]) -> None:
    h = auth_headers(client, "profiles4@example.com")
    assert client.put("/ai/profiles", json={"profiles": profiles}, headers=h).status_code == 422
    assert client.get("/ai/config", headers=h).json()["profiles"] == []


def test_step_uses_the_profile_model(client: TestClient, models: list[dict[str, Any]]) -> None:
    h = auth_headers(client, "profiles5@example.com")
    client.put("/ai/config", json=MAIN, headers=h)
    client.put("/ai/profiles", json={"profiles": [FAST]}, headers=h)
    assert client.post("/agent/step", json=STEP, headers=h).json()["text"] == "from main-model"
    assert client.post("/agent/step", json={**STEP, "profile": "fast"}, headers=h).json()["text"] == "from fast-model"
    assert [(m["provider"], m["api_key"]) for m in models] == [("openai", "sk-main"), ("anthropic", "sk-fast")]


def test_an_unknown_profile_is_an_auth_error_without_echo(client: TestClient, models: list[dict[str, Any]]) -> None:
    h = auth_headers(client, "profiles6@example.com")
    client.put("/ai/config", json=MAIN, headers=h)
    r = client.post("/agent/step", json={**STEP, "profile": "<script>"}, headers=h)
    assert (r.status_code, r.headers["x-agent-error"]) == (400, "auth")
    assert "<script>" not in r.text
    assert models == []
    # El nombre es corto: uno largo ni llega al servidor del modelo.
    assert client.post("/agent/step", json={**STEP, "profile": "x" * 41}, headers=h).status_code == 422
    assert client.post("/agent/step", json={**STEP, "profile": ""}, headers=h).status_code == 422


@pytest.fixture
def limited(client: TestClient) -> Iterator[TestClient]:
    app.dependency_overrides[get_settings] = lambda: Settings(agent_rate_per_minute=3)
    yield client
    app.dependency_overrides.pop(get_settings, None)


def test_each_subagent_step_counts_in_the_rate_limit(limited: TestClient, models: list[dict[str, Any]]) -> None:
    """El límite por minuto es por usuario; los pasos de los sub-agentes (con perfil) cuentan igual que los del principal."""
    h = auth_headers(limited, "profiles7@example.com")
    limited.put("/ai/config", json=MAIN, headers=h)
    limited.put("/ai/profiles", json={"profiles": [FAST]}, headers=h)
    codes = [limited.post("/agent/step", json={**STEP, **extra}, headers=h).status_code for extra in ({}, {"profile": "fast"}, {"profile": "fast"}, {})]
    assert codes == [200, 200, 200, 429]
    r = limited.post("/agent/step", json={**STEP, "profile": "fast"}, headers=h)
    assert (r.status_code, r.headers["x-agent-error"]) == (429, "limit")
    usage = limited.get("/agent/usage", headers=h).json()
    assert usage["today"]["requests"] == 3

"""Tests del router de IA: sólo queda `/ai/config` (la usa el agente en modo servidor).

`/ai/generate*` y el pipeline de `PROMPT` se retiraron.
"""

import pytest
from fastapi.testclient import TestClient

from app.services import ai_service
from tests.conftest import auth_headers


def test_ai_config_roundtrip_masks_key(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import get_settings

    # La protección SSRF exige que el api_base esté en la allowlist; se habilita sólo para el test.
    monkeypatch.setattr(get_settings(), "ai_allowed_base_urls", "https://x/v1")
    h = auth_headers(client, "ai1@example.com")
    # sin configurar
    r = client.get("/ai/config", headers=h)
    assert r.status_code == 200
    assert r.json()["has_key"] is False

    # api_base fuera de la allowlist se rechaza (anti-SSRF)
    r = client.put(
        "/ai/config",
        headers=h,
        json={"provider": "openai", "api_base": "https://evil/v1", "model": "m", "api_key": "SECRET"},
    )
    assert r.status_code == 422

    # configurar con api_base permitido
    r = client.put(
        "/ai/config",
        headers=h,
        json={"provider": "openai", "api_base": "https://x/v1", "model": "m", "api_key": "SECRET"},
    )
    assert r.status_code == 200
    body = r.json()
    assert body["has_key"] is True
    assert "api_key" not in body  # nunca se devuelve la key

    # GET enmascarado
    r = client.get("/ai/config", headers=h)
    assert r.json() == {"provider": "openai", "api_base": "https://x/v1", "model": "m", "has_key": True, "profiles": []}


def test_config_does_not_leak_ai_key(client: TestClient) -> None:
    h = auth_headers(client, "ai2@example.com")
    client.put("/ai/config", headers=h, json={"provider": "openai", "model": "m", "api_key": "TOPSECRET"})
    # guardar settings de UI no debe borrar la config del LLM ni exponerla
    client.put("/config", headers=h, json={"data": {"theme": {"background": "#000000"}}})
    r = client.get("/config", headers=h)
    dumped = r.text
    assert "TOPSECRET" not in dumped
    assert "_ai" not in r.json()["data"]
    # la key sigue viva del lado servidor
    assert client.get("/ai/config", headers=h).json()["has_key"] is True


@pytest.mark.parametrize("path", ["/ai/generate", "/ai/generate/stream"])
def test_generate_endpoints_are_retired(client: TestClient, path: str) -> None:
    h = auth_headers(client, f"retired{len(path)}@example.com")
    client.put("/ai/config", headers=h, json={"provider": "openai", "model": "m", "api_key": "K"})
    r = client.post(path, headers=h, json={"prompt": "a box", "document": {"entities": []}})
    assert r.status_code in (404, 405)


def test_build_model_uses_the_configured_base_url() -> None:
    model = ai_service.build_model({"provider": "openai", "model": "m", "api_key": "k", "api_base": "https://x/v1"})
    assert model.model_name == "m"
    assert str(model.client.base_url).rstrip("/") == "https://x/v1"

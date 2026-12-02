"""Modelo de pydantic-ai para el proveedor configurado por el usuario.

Lo usa el agente en modo servidor (`agent_service.step`). El generador de un paso y el pipeline jerárquico de
`PROMPT` se retiraron: `PROMPT` ahora abre el panel del agente.
"""

from __future__ import annotations

from typing import Any

from pydantic_ai.providers.openai import OpenAIProvider


def build_model(cfg: dict[str, Any]) -> Any:
    """Construye el modelo de pydantic-ai según el proveedor (openai-compatible, anthropic o google)."""
    provider = cfg.get("provider", "openai")
    model_name = cfg["model"]
    api_key = cfg["api_key"]

    if provider == "anthropic":
        # Requiere el extra [anthropic] de pydantic-ai.
        from pydantic_ai.models.anthropic import AnthropicModel  # type: ignore
        from pydantic_ai.providers.anthropic import AnthropicProvider  # type: ignore

        return AnthropicModel(model_name, provider=AnthropicProvider(api_key=api_key))

    if provider == "google":
        # Requiere el extra [google] de pydantic-ai (google-genai).
        from pydantic_ai.models.google import GoogleModel  # type: ignore
        from pydantic_ai.providers.google import GoogleProvider  # type: ignore

        return GoogleModel(model_name, provider=GoogleProvider(api_key=api_key))

    try:
        from pydantic_ai.models.openai import OpenAIChatModel as OpenAIModel  # type: ignore
    except ImportError:  # versiones previas
        from pydantic_ai.models.openai import OpenAIModel  # type: ignore

    base = cfg.get("api_base") or None
    prov = OpenAIProvider(base_url=base, api_key=api_key) if base else OpenAIProvider(api_key=api_key)
    return OpenAIModel(model_name, provider=prov)

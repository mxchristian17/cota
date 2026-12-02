"""Configuración del proveedor LLM del usuario (la usa el agente en modo servidor).

Los esquemas del generador de `PROMPT` (operaciones, plan de piezas) se retiraron.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class AiConfigIn(BaseModel):
    """Configuración del proveedor LLM del usuario (se guarda por usuario)."""

    model_config = ConfigDict(extra="forbid")

    provider: Literal["openai", "google", "anthropic"] = "openai"
    api_base: str | None = None  # p.ej. https://integrate.api.nvidia.com/v1 (NVIDIA, openai-compatible)
    model: str = Field(min_length=1, max_length=200)
    api_key: str = Field(min_length=1, max_length=512)


class AiConfigOut(BaseModel):
    """Config del LLM SIN la clave (nunca se devuelve la key al cliente)."""

    provider: str
    api_base: str | None = None
    model: str
    has_key: bool

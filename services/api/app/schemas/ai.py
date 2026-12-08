"""Configuración del proveedor LLM del usuario (la usa el agente en modo servidor).

Los esquemas del generador de `PROMPT` (operaciones, plan de piezas) se retiraron.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

#: Perfiles de modelo de los sub-agentes por usuario.
MAX_PROFILES = 3
#: Nombre de un perfil: lo escribe el usuario y lo nombra el agente en `delegate`.
PROFILE_NAME = r"^[A-Za-z0-9][A-Za-z0-9 _.-]{0,39}$"


class AiConfigIn(BaseModel):
    """Configuración del proveedor LLM del usuario (se guarda por usuario)."""

    model_config = ConfigDict(extra="forbid")

    provider: Literal["openai", "google", "anthropic"] = "openai"
    api_base: str | None = None  # p.ej. https://integrate.api.nvidia.com/v1 (NVIDIA, openai-compatible)
    model: str = Field(min_length=1, max_length=200)
    api_key: str = Field(min_length=1, max_length=512)


class AiProfileIn(BaseModel):
    """Un perfil de modelo para sub-agentes. Sin `api_key`, conserva la del perfil guardado con ese nombre."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(pattern=PROFILE_NAME)
    provider: Literal["openai", "google", "anthropic"] = "openai"
    api_base: str | None = None
    model: str = Field(min_length=1, max_length=200)
    api_key: str | None = Field(default=None, min_length=1, max_length=512)


class AiProfilesIn(BaseModel):
    """`PUT /ai/profiles`: la lista completa (reemplaza la guardada; vacía = sin perfiles)."""

    model_config = ConfigDict(extra="forbid")

    profiles: list[AiProfileIn] = Field(default_factory=list, max_length=MAX_PROFILES)

    @field_validator("profiles")
    @classmethod
    def _unique_names(cls, v: list[AiProfileIn]) -> list[AiProfileIn]:
        names = [p.name.strip().lower() for p in v]
        if len(set(names)) != len(names):
            raise ValueError("profile names must be unique")
        return v


class AiProfileOut(BaseModel):
    """Un perfil SIN la clave."""

    name: str
    provider: str
    api_base: str | None = None
    model: str
    has_key: bool


class AiConfigOut(BaseModel):
    """Config del LLM SIN la clave (nunca se devuelve la key al cliente)."""

    provider: str
    api_base: str | None = None
    model: str
    has_key: bool
    #: Perfiles de modelo de los sub-agentes, también sin claves.
    profiles: list[AiProfileOut] = Field(default_factory=list)

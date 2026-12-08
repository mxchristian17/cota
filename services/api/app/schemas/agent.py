import json
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator

#: Clase de una falla del proveedor (o `limit`: límite de uso propio) en `/agent/step` (cabecera `X-Agent-Error`; el navegador la usa en `errors.ts`).
AgentErrorCode = Literal["auth", "quota", "context_overflow", "network", "provider", "limit"]


class AgentStepIn(BaseModel):
    """Una llamada al modelo: el system prompt, la conversación (formato neutro) y las herramientas (JSON Schema)."""

    system: str = Field(max_length=40_000)
    messages: list[dict[str, Any]] = Field(max_length=2000)
    tools: list[dict[str, Any]] = Field(default_factory=list, max_length=64)
    #: Perfil de modelo de un sub-agente (`/ai/profiles`); sin él, el modelo principal.
    profile: str | None = Field(default=None, min_length=1, max_length=40)


class ToolCallOut(BaseModel):
    id: str
    name: str
    args: dict[str, Any]


class AgentStepOut(BaseModel):
    text: str
    tool_calls: list[ToolCallOut]
    usage: dict[str, int]
    #: Respuesta del modelo serializada por pydantic-ai: el navegador la devuelve en la próxima vuelta (firmas, ids).
    raw: list[dict[str, Any]] = Field(default_factory=list)


class AgentUsagePeriod(BaseModel):
    #: Pasos del agente (llamadas al modelo) que pasaron los límites, salgan bien o no.
    requests: int
    tokens: int


class AgentUsageOut(BaseModel):
    """`GET /agent/usage`: hoy y los últimos 30 días UTC (hoy incluido), con los límites (0 = sin límite)."""

    today: AgentUsagePeriod
    last_30_days: AgentUsagePeriod
    rate_per_minute: int
    daily_token_budget: int


#: Tope del `meta` de una conversación en JSON (las cajas de contexto ocupan unos cientos de caracteres).
META_MAX_CHARS = 20_000


class ConversationIn(BaseModel):
    title: str = Field(default="", max_length=200)
    messages: list[dict[str, Any]] = Field(default_factory=list, max_length=4000)
    context: int = 0
    #: Lo que no son mensajes (las cajas de contexto, `{"boxes": [...]}`); null = nada. Si el cliente no lo
    #: manda, el servidor conserva el que tenía.
    meta: dict[str, Any] | None = None

    @field_validator("meta")
    @classmethod
    def _meta_size(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is not None and len(json.dumps(v)) > META_MAX_CHARS:
            raise ValueError(f"meta is too large (more than {META_MAX_CHARS} characters)")
        return v


class ConversationOut(ConversationIn):
    id: str
    updated_at: str

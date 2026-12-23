"""Agente de modelado en modo servidor (Docker).

El ciclo de herramientas lo maneja el navegador (las herramientas actúan sobre el dibujo abierto); el servidor hace
cada llamada al modelo con pydantic-ai y la key guardada del usuario, que nunca viaja al navegador. Los mensajes
llegan en el formato neutro del frontend (`user` / `assistant` con tool calls / `tool` con resultados).
"""

from __future__ import annotations

import base64
import logging
import math
import re
import time
from dataclasses import dataclass
from typing import Any

from pydantic_ai import direct
from pydantic_ai.messages import (
    BinaryContent,
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    SystemPromptPart,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models import ModelRequestParameters
from pydantic_ai.tools import ToolDefinition

from app.schemas.agent import AgentErrorCode
from app.services.ai_service import build_model


# La vista llega en PNG y las imágenes del render, en JPEG.
_IMAGE_TYPES = ("image/png", "image/jpeg")


def _image(data_url: str) -> BinaryContent | None:
    for media_type in _IMAGE_TYPES:
        prefix = f"data:{media_type};base64,"
        if data_url.startswith(prefix):
            try:
                return BinaryContent(data=base64.b64decode(data_url[len(prefix) :]), media_type=media_type)
            except ValueError:
                return None
    return None


def to_model_messages(system: str, messages: list[dict[str, Any]]) -> list[ModelMessage]:
    """Formato neutro → mensajes de pydantic-ai."""
    out: list[ModelMessage] = []
    first = True
    for m in messages:
        role = m.get("role")
        if role == "user":
            parts: list[Any] = [UserPromptPart(content=str(m.get("text", "")))]
            if first:
                parts.insert(0, SystemPromptPart(content=system))
            out.append(ModelRequest(parts=parts))
            first = False
        elif role == "assistant" and m.get("raw"):
            # La respuesta tal como la devolvió el modelo (con firmas de razonamiento, ids…): vuelve intacta.
            try:
                out.extend(ModelMessagesTypeAdapter.validate_python(m["raw"]))
                continue
            except ValueError:
                pass
            out.append(_plain_response(m))
        elif role == "assistant":
            out.append(_plain_response(m))
        elif role == "tool":

            tparts: list[Any] = []
            images: list[BinaryContent] = []
            for r in m.get("results", []):
                text = str(r.get("text", ""))
                tparts.append(ToolReturnPart(tool_name=r["name"], content=f"ERROR: {text}" if r.get("isError") else text, tool_call_id=r["id"]))
                img = _image(str(r.get("image") or ""))
                if img:
                    images.append(img)
            if images:
                tparts.append(UserPromptPart(content=["Image of the active view:", *images]))
            out.append(ModelRequest(parts=tparts))
    return out


def _plain_response(m: dict[str, Any]) -> ModelResponse:
    parts: list[Any] = []
    if m.get("text"):
        parts.append(TextPart(content=str(m["text"])))
    for c in m.get("toolCalls", []):
        parts.append(ToolCallPart(tool_name=c["name"], args=c.get("args") or {}, tool_call_id=c["id"]))
    return ModelResponse(parts=parts)


def tool_definitions(tools: list[dict[str, Any]]) -> list[ToolDefinition]:
    return [
        ToolDefinition(name=t["name"], description=t.get("description"), parameters_json_schema=t.get("parameters") or {"type": "object", "properties": {}})
        for t in tools
    ]


async def step(cfg: dict[str, Any], system: str, messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> dict[str, Any]:
    """Una llamada al modelo; devuelve texto, pedidos de herramientas y tokens."""
    model = build_model(cfg)
    params = ModelRequestParameters(function_tools=tool_definitions(tools), allow_text_output=True)
    resp = await direct.model_request(model, to_model_messages(system, messages), model_request_parameters=params)
    text = "\n".join(p.content for p in resp.parts if isinstance(p, TextPart))
    calls = [{"id": p.tool_call_id, "name": p.tool_name, "args": p.args_as_dict()} for p in resp.parts if isinstance(p, ToolCallPart)]
    usage = resp.usage
    raw = ModelMessagesTypeAdapter.dump_python([resp], mode="json")
    return {"text": text, "tool_calls": calls, "usage": {"input": int(usage.input_tokens or 0), "output": int(usage.output_tokens or 0)}, "raw": raw}


@dataclass(frozen=True)
class AgentFailure:
    """Una falla del proveedor lista para el navegador: clase, estado HTTP, mensaje fijo y espera sugerida."""

    code: AgentErrorCode
    status: int
    message: str
    retry_after: int | None = None


#: Espera que se sugiere ante un 429 sin `Retry-After` del proveedor (segundos).
DEFAULT_RETRY_AFTER = 30
_MAX_RETRY_AFTER = 24 * 3600
_CONTEXT_RE = re.compile(
    r"context[ _-]?(length|window)|maximum context|too many tokens|prompt is too long|"
    r"exceeds the maximum number of tokens|input token count|request too large",
    re.IGNORECASE,
)


def _kinds(exc: BaseException) -> set[str]:
    """Nombres de las clases de la excepción (pydantic-ai ≥ 2 trae categorías; las 1.x sólo el estado HTTP)."""
    return {k.__name__ for k in type(exc).__mro__}


def _retry_after(exc: BaseException) -> int:
    after = getattr(exc, "retry_after", None)
    if after is None:
        headers = getattr(exc, "headers", None) or {}
        try:
            after = float(headers.get("retry-after", ""))
        except ValueError:
            after = None
    if after is None or not math.isfinite(after) or after <= 0:
        return DEFAULT_RETRY_AFTER
    return min(_MAX_RETRY_AFTER, math.ceil(after))


def classify_error(exc: BaseException) -> AgentFailure:
    """Excepción del proveedor → clase con estado propio (401→400, 429 con espera, contexto→413).

    El mensaje es siempre uno fijo: el cuerpo de la respuesta del proveedor nunca vuelve al cliente.
    """
    kinds = _kinds(exc)
    status = getattr(exc, "status_code", None)
    if "ModelAuthenticationError" in kinds or status in (401, 403):
        return AgentFailure("auth", 400, "The AI provider rejected the API key saved on the server.")
    if "ModelContextWindowExceededError" in kinds or status == 413 or _CONTEXT_RE.search(str(getattr(exc, "body", "") or exc)):
        return AgentFailure("context_overflow", 413, "The conversation no longer fits in the model's context.")
    if kinds & {"ModelRateLimitError", "ModelQuotaExceededError"} or status in (402, 429):
        return AgentFailure("quota", 429, "The AI provider's rate limit or quota was reached.", _retry_after(exc))
    if kinds & {"ModelConnectionError", "ConnectError", "TimeoutException", "ConnectTimeout", "ReadTimeout"}:
        return AgentFailure("network", 504, "The server could not reach the AI provider.")
    return AgentFailure("provider", 502, "The AI provider did not answer.")


#: Lo que no puede ir en un campo del registro: un nombre de modelo raro no inventa campos ni líneas (inyección en logs).
_UNSAFE_LOG = re.compile(r"[^\w.:/@+-]")


def _log_safe(value: Any, limit: int = 80) -> str:
    return _UNSAFE_LOG.sub("_", str(value or ""))[:limit] or "-"


def log_step(
    logger: logging.Logger,
    *,
    user_id: int,
    cfg: dict[str, Any],
    started: float,
    usage: dict[str, int] | None = None,
    outcome: str = "ok",
    limit: str | None = None,
    profile: str | None = None,
) -> None:
    """Una línea por paso del agente en modo servidor: usuario, proveedor, modelo, latencia, tokens y
    resultado (`ok`) o clase de error (`AgentErrorCode`). Va como `clave=valor` en el mensaje y como dict en
    `record.agent_step`, para un formateador JSON. Nunca lleva contenido (system, mensajes, herramientas, respuesta)
    ni la key ni la base URL: sólo los campos de abajo.

    `started` es `time.perf_counter()` al empezar el paso. `profile`: el perfil de modelo de un sub-agente.
    """
    fields: dict[str, Any] = {
        "user_id": user_id,
        "provider": _log_safe(cfg.get("provider")),
        "model": _log_safe(cfg.get("model")),
        "latency_ms": max(0, round((time.perf_counter() - started) * 1000)),
        "input_tokens": int((usage or {}).get("input", 0)),
        "output_tokens": int((usage or {}).get("output", 0)),
        "outcome": outcome,
    }
    if limit:
        fields["limit"] = limit
    if profile:
        fields["profile"] = _log_safe(profile, 40)
    level = logging.INFO if outcome in ("ok", "limit", "auth") else logging.WARNING
    logger.log(level, "agent_step %s", " ".join(f"{k}={v}" for k, v in fields.items()), extra={"agent_step": fields})

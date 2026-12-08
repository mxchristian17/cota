from typing import Any
from urllib.parse import urlparse

from sqlmodel import Session

from app.core.config import get_settings
from app.core.security import decrypt_secret, encrypt_secret
from app.models.user_config import UserConfig


def get(session: Session, user_id: int) -> dict[str, Any]:
    cfg = session.get(UserConfig, user_id)
    return cfg.data if cfg else {}


def upsert(session: Session, user_id: int, data: dict[str, Any]) -> dict[str, Any]:
    cfg = session.get(UserConfig, user_id)
    if cfg is None:
        cfg = UserConfig(user_id=user_id, data=data)
    else:
        cfg.data = data
    session.add(cfg)
    session.commit()
    session.refresh(cfg)
    return cfg.data


# Clave interna de la config del usuario donde vive la config del LLM (incluida la api key).
# NUNCA se devuelve al cliente por /config (se filtra en el router) — sólo se usa server-side.
AI_KEY = "_ai"


def strip_internal(data: dict[str, Any]) -> dict[str, Any]:
    """Quita las claves internas (p.ej. la config del LLM con la api key) antes de responder."""
    return {k: v for k, v in data.items() if not k.startswith("_")}


def get_ai(session: Session, user_id: int) -> dict[str, Any]:
    ai = get(session, user_id).get(AI_KEY)
    if not isinstance(ai, dict):
        return {}
    # Sólo se cifra la clave; proveedor/modelo quedan consultables para el backend.
    encrypted_key = ai.get("api_key_encrypted")
    if isinstance(encrypted_key, str):
        try:
            return {**ai, "api_key": decrypt_secret(encrypted_key, get_settings().secrets_encryption_key)}
        except ValueError:
            # Nunca devolvemos ni registramos el material cifrado/descifrado.
            return {}
    # Compatibilidad con instalaciones anteriores: se re-cifra en el próximo PUT de configuración.
    return ai


def set_ai(session: Session, user_id: int, ai: dict[str, Any]) -> None:
    # Una copia: con la columna JSON, un dict cambiado en su lugar no se detecta como cambio al guardar.
    data = dict(get(session, user_id))
    key = ai.get("api_key")
    if not isinstance(key, str) or not key:
        raise ValueError("AI API key is required")
    old = data.get(AI_KEY)
    data[AI_KEY] = {
        "provider": ai.get("provider", "openai"),
        "api_base": ai.get("api_base"),
        "model": ai.get("model", ""),
        "api_key_encrypted": encrypt_secret(key, get_settings().secrets_encryption_key),
        # Los perfiles de los sub-agentes siguen: cambiar el modelo principal no los borra.
        **({PROFILES_KEY: old[PROFILES_KEY]} if isinstance(old, dict) and isinstance(old.get(PROFILES_KEY), list) else {}),
    }
    upsert(session, user_id, data)


# Perfiles de modelo de los sub-agentes: una lista dentro de `_ai`, cada uno con su clave cifrada. Es JSON
# de `user_config`: no hace falta migración, y una config anterior simplemente no tiene perfiles.
PROFILES_KEY = "profiles"


def _stored_profiles(session: Session, user_id: int) -> list[dict[str, Any]]:
    ai = get(session, user_id).get(AI_KEY)
    profiles = ai.get(PROFILES_KEY) if isinstance(ai, dict) else None
    return [p for p in profiles if isinstance(p, dict) and isinstance(p.get("name"), str)] if isinstance(profiles, list) else []


def get_ai_profiles(session: Session, user_id: int) -> list[dict[str, Any]]:
    """Los perfiles SIN la clave (sólo si tienen una)."""
    return [
        {"name": p["name"], "provider": p.get("provider", "openai"), "api_base": p.get("api_base"), "model": p.get("model", ""), "has_key": isinstance(p.get("api_key_encrypted"), str)}
        for p in _stored_profiles(session, user_id)
    ]


def get_ai_profile(session: Session, user_id: int, name: str) -> dict[str, Any]:
    """Config de un perfil con la clave descifrada, como `get_ai`; {} si no existe o su clave no se puede leer."""
    wanted = name.strip().lower()
    for p in _stored_profiles(session, user_id):
        if p["name"].strip().lower() != wanted or not isinstance(p.get("api_key_encrypted"), str):
            continue
        try:
            key = decrypt_secret(p["api_key_encrypted"], get_settings().secrets_encryption_key)
        except ValueError:
            return {}
        return {"provider": p.get("provider", "openai"), "api_base": p.get("api_base"), "model": p.get("model", ""), "api_key": key}
    return {}


def set_ai_profiles(session: Session, user_id: int, profiles: list[dict[str, Any]]) -> None:
    """Reemplaza los perfiles. Uno sin `api_key` conserva la clave cifrada del guardado con el mismo nombre, proveedor y
    base; si no hay, ValueError (no se guarda un perfil sin clave)."""
    previous = {p["name"].strip().lower(): p for p in _stored_profiles(session, user_id)}
    secret = get_settings().secrets_encryption_key
    stored: list[dict[str, Any]] = []
    for p in profiles:
        name = str(p["name"]).strip()
        key = p.get("api_key")
        if isinstance(key, str) and key:
            encrypted = encrypt_secret(key, secret)
        else:
            # La clave guardada sólo sigue si el destino es el mismo: con otro proveedor u otra base, una clave vieja
            # iría a un servicio que el usuario no eligió para ella (como en `set_ai`, que la pide siempre).
            old = previous.get(name.lower(), {})
            same_target = old.get("provider", "openai") == p.get("provider", "openai") and old.get("api_base") == p.get("api_base")
            encrypted = old.get("api_key_encrypted") if same_target else None
            if not isinstance(encrypted, str):
                raise ValueError(f"profile {name} needs an API key")
        stored.append({"name": name, "provider": p.get("provider", "openai"), "api_base": p.get("api_base"), "model": p.get("model", ""), "api_key_encrypted": encrypted})
    data = dict(get(session, user_id))
    ai = data.get(AI_KEY)
    data[AI_KEY] = {**(ai if isinstance(ai, dict) else {}), PROFILES_KEY: stored}
    upsert(session, user_id, data)


def validate_ai_base_url(api_base: str | None) -> None:
    """Evita que una API key de usuario convierta el backend en proxy SSRF."""
    if api_base is None:
        return
    parsed = urlparse(api_base)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("AI API base must be an allowed HTTPS URL")
    normalized = api_base.rstrip("/")
    if normalized not in get_settings().ai_base_url_list:
        raise ValueError("AI API base is not allowed")

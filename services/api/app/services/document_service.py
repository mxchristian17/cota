import uuid
from datetime import UTC, datetime
from typing import Any

from sqlmodel import Session, col, func, select
from sqlmodel import delete as sql_delete

from app.core.config import Settings
from app.models.document import Document, DocumentVersion


def list_for(session: Session, owner_id: int) -> list[Document]:
    stmt = select(Document).where(Document.owner_id == owner_id).order_by(Document.updated_at.desc())
    return list(session.exec(stmt).all())


def get(session: Session, owner_id: int, doc_id: str) -> Document | None:
    doc = session.get(Document, doc_id)
    if doc is None or doc.owner_id != owner_id:
        return None
    return doc


def create(
    session: Session,
    owner_id: int,
    name: str,
    data: dict[str, Any],
    settings: Settings,
    folder: str = "",
) -> Document:
    doc = Document(id=uuid.uuid4().hex, owner_id=owner_id, name=name, folder=folder, data=data)
    session.add(doc)
    session.commit()
    session.refresh(doc)
    return doc


def update(
    session: Session,
    owner_id: int,
    doc_id: str,
    name: str,
    data: dict[str, Any],
    folder: str = "",
) -> Document | None:
    doc = get(session, owner_id, doc_id)
    if doc is None:
        return None
    doc.name = name
    doc.folder = folder
    doc.data = data
    doc.updated_at = datetime.now(UTC)
    session.add(doc)
    session.commit()
    session.refresh(doc)
    return doc


def delete(session: Session, owner_id: int, doc_id: str) -> bool:
    doc = get(session, owner_id, doc_id)
    if doc is None:
        return False
    # Las versiones se van con el documento (SQLite no aplica las claves foráneas por defecto).
    session.exec(sql_delete(DocumentVersion).where(col(DocumentVersion.document_id) == doc_id))
    session.delete(doc)
    session.commit()
    return True


# Versiones: una copia del documento por cada guardado con el autoversionado prendido.
MAX_VERSIONS = 200


def add_version(session: Session, owner_id: int, doc_id: str) -> DocumentVersion | None:
    """Guarda como versión nueva lo que el documento tiene ahora; con más de MAX_VERSIONS se borra la más vieja."""
    doc = get(session, owner_id, doc_id)
    if doc is None:
        return None
    last = session.exec(
        select(func.max(DocumentVersion.number)).where(DocumentVersion.document_id == doc_id)
    ).one()
    version = DocumentVersion(
        document_id=doc_id, number=(last or 0) + 1, name=doc.name, folder=doc.folder or "", data=doc.data
    )
    session.add(version)
    session.flush()
    numbers = session.exec(
        select(DocumentVersion.number)
        .where(DocumentVersion.document_id == doc_id)
        .order_by(col(DocumentVersion.number).desc())
        .offset(MAX_VERSIONS)
    ).all()
    if numbers:
        session.exec(
            sql_delete(DocumentVersion).where(
                col(DocumentVersion.document_id) == doc_id, col(DocumentVersion.number).in_(numbers)
            )
        )
    session.commit()
    session.refresh(version)
    return version


def list_versions(session: Session, owner_id: int, doc_id: str) -> list[DocumentVersion] | None:
    """Versiones del documento, la última primero (None si el documento no es del usuario)."""
    if get(session, owner_id, doc_id) is None:
        return None
    stmt = (
        select(DocumentVersion)
        .where(DocumentVersion.document_id == doc_id)
        .order_by(col(DocumentVersion.number).desc())
    )
    return list(session.exec(stmt).all())


def get_version(session: Session, owner_id: int, doc_id: str, number: int) -> DocumentVersion | None:
    if get(session, owner_id, doc_id) is None:
        return None
    stmt = select(DocumentVersion).where(
        DocumentVersion.document_id == doc_id, DocumentVersion.number == number
    )
    return session.exec(stmt).first()

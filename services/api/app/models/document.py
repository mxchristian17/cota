from datetime import UTC, datetime
from typing import Any

from sqlalchemy import JSON, Column, UniqueConstraint
from sqlmodel import Field, SQLModel


class Document(SQLModel, table=True):
    id: str = Field(primary_key=True)
    owner_id: int = Field(index=True, foreign_key="user.id")
    name: str
    # Carpeta de proyecto (ruta con "/" para subcarpetas); "" = raíz.
    folder: str = Field(default="", index=True)
    data: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(UTC))


class DocumentVersion(SQLModel, table=True):
    """Copia de un documento tomada al guardarlo con el autoversionado prendido."""

    __tablename__ = "document_version"
    __table_args__ = (UniqueConstraint("document_id", "number"),)

    id: int | None = Field(default=None, primary_key=True)
    document_id: str = Field(index=True, foreign_key="document.id")
    # 1, 2, 3… por documento; no se reusan aunque se borren las más viejas.
    number: int
    name: str
    folder: str = ""
    data: dict[str, Any] = Field(default_factory=dict, sa_column=Column(JSON))
    created_at: datetime = Field(default_factory=lambda: datetime.now(UTC))

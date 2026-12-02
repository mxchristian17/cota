from datetime import date

from sqlalchemy import BigInteger, Column
from sqlmodel import Field, SQLModel


class AgentUsage(SQLModel, table=True):
    """Uso del agente en modo servidor por usuario y día (UTC): pedidos, tokens y la ventana del límite por minuto.

    La ventana vive en la fila del día (`minute` = minutos desde 1970, `minute_requests` = pedidos en ese minuto) para
    que el límite se cuente en la base de datos y valga igual con varias instancias de la API.
    """

    __tablename__ = "agent_usage"

    user_id: int = Field(primary_key=True, foreign_key="user.id")
    day: date = Field(primary_key=True)
    requests: int = 0
    tokens: int = Field(default=0, sa_column=Column(BigInteger, nullable=False, server_default="0"))
    minute: int = Field(default=0, sa_column=Column(BigInteger, nullable=False, server_default="0"))
    minute_requests: int = 0

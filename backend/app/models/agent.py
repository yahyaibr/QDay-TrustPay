from sqlalchemy import BigInteger, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PurchaseTask(Base):
    __tablename__ = "agent_purchase_tasks"
    __table_args__ = (UniqueConstraint("account", "policy_id"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    owner: Mapped[str] = mapped_column(String(42), index=True)
    account: Mapped[str] = mapped_column(String(42))
    policy_id: Mapped[str] = mapped_column(String(78))
    product_id: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16), default="watching", index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    check_after: Mapped[int] = mapped_column(BigInteger, default=0)
    message: Mapped[str] = mapped_column(String(180), default="Waiting for an eligible listing")
    tx_hash: Mapped[str | None] = mapped_column(String(66))
    raw_tx: Mapped[str | None] = mapped_column(Text, deferred=True)
    replacement_raw_tx: Mapped[str | None] = mapped_column(Text, deferred=True)
    order_id: Mapped[str | None] = mapped_column(String(78))

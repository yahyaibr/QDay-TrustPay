from sqlalchemy import JSON, BigInteger, Boolean, CheckConstraint, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class Product(Base):
    __tablename__ = "catalog_products"
    __table_args__ = (CheckConstraint("price_raw > 0 AND guarantee_raw > 0 AND guarantee_raw <= price_raw"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    seller: Mapped[str] = mapped_column(String(42), index=True)
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60), index=True)
    description: Mapped[str] = mapped_column(Text)
    image_url: Mapped[str] = mapped_column(String(2048))
    price_raw: Mapped[int] = mapped_column(BigInteger)
    guarantee_raw: Mapped[int] = mapped_column(BigInteger)
    active: Mapped[bool] = mapped_column(Boolean)


class Checkout(Base):
    __tablename__ = "checkout_snapshots"
    digest: Mapped[str] = mapped_column(String(66), primary_key=True)
    terms: Mapped[dict] = mapped_column(JSON)


class OrderEvent(Base):
    __tablename__ = "escrow_events_v2"
    tx_hash: Mapped[str] = mapped_column(String(66), primary_key=True)
    log_index: Mapped[int] = mapped_column(primary_key=True)
    block: Mapped[int] = mapped_column(BigInteger)
    order_id: Mapped[str] = mapped_column(String(78), index=True)
    event: Mapped[str] = mapped_column(String(32))
    details: Mapped[dict] = mapped_column(JSON)


class IndexCursor(Base):
    __tablename__ = "escrow_cursor_v2"
    contract: Mapped[str] = mapped_column(String(42), primary_key=True)
    next_block: Mapped[int] = mapped_column(BigInteger)
    previous_hash: Mapped[str | None] = mapped_column(String(66))


class WorkspaceEvidence(Base):
    __tablename__ = "workspace_evidence_v2"
    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    order_id: Mapped[str] = mapped_column(String(78), index=True)
    wallet: Mapped[str] = mapped_column(String(42))
    kind: Mapped[str] = mapped_column(String(16))
    text: Mapped[str] = mapped_column(Text)
    digest: Mapped[str] = mapped_column(String(66))


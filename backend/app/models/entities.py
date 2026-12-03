from datetime import datetime
from decimal import Decimal
from sqlalchemy import (
    String, Text, Boolean, DateTime,
    ForeignKey, Numeric, Integer,
    UniqueConstraint, CheckConstraint, func
)
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base


class User(Base):
    __tablename__ = "users"

    wallet_address: Mapped[str] = mapped_column(
        String(42), primary_key=True
    )
    display_name: Mapped[str | None] = mapped_column(
        String(100)
    )
    active: Mapped[bool] = mapped_column(
        Boolean, default=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Order(Base):
    __tablename__ = "orders"

    __table_args__ = (
        UniqueConstraint(
            "chain_id", "contract_address", "onchain_id"
        ),
        CheckConstraint("price > 0"),
        CheckConstraint(
            "seller_guarantee > 0 AND seller_guarantee <= price"
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    chain_id: Mapped[int] = mapped_column(default=44005)
    contract_address: Mapped[str] = mapped_column(String(42))
    onchain_id: Mapped[Decimal] = mapped_column(Numeric(78, 0))

    buyer: Mapped[str] = mapped_column(
        ForeignKey("users.wallet_address"), index=True
    )
    seller: Mapped[str] = mapped_column(
        ForeignKey("users.wallet_address"), index=True
    )
    courier: Mapped[str] = mapped_column(
        ForeignKey("users.wallet_address")
    )

    product_name: Mapped[str] = mapped_column(String(200))
    product_hash: Mapped[str] = mapped_column(String(66))
    price: Mapped[Decimal] = mapped_column(Numeric(78, 0))
    seller_guarantee: Mapped[Decimal] = mapped_column(Numeric(78, 0))
    status: Mapped[str] = mapped_column(String(30))
    tx_hash: Mapped[str] = mapped_column(String(66))

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Evidence(Base):
    __tablename__ = "evidence"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("orders.id"), index=True
    )
    submitted_by: Mapped[str] = mapped_column(
        ForeignKey("users.wallet_address")
    )
    evidence_type: Mapped[str] = mapped_column(String(30))
    evidence_hash: Mapped[str] = mapped_column(String(66))
    storage_reference: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Dispute(Base):
    __tablename__ = "disputes"

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("orders.id"), unique=True
    )
    opened_by: Mapped[str] = mapped_column(
        ForeignKey("users.wallet_address")
    )
    reason: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(
        String(30), default="open"
    )
    resolution: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class RiskAssessment(Base):
    __tablename__ = "risk_assessments"

    __table_args__ = (
        CheckConstraint("score >= 0 AND score <= 100"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("orders.id"), index=True
    )
    score: Mapped[int] = mapped_column(Integer)
    risk_level: Mapped[str] = mapped_column(String(20))
    explanation: Mapped[str] = mapped_column(Text)
    model_version: Mapped[str] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class AuthNonce(Base):
    __tablename__ = "auth_nonces"

    nonce: Mapped[str] = mapped_column(
        String(64), primary_key=True
    )
    wallet_address: Mapped[str] = mapped_column(
        String(42), index=True
    )
    message: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), index=True
    )
    used: Mapped[bool] = mapped_column(
        Boolean, default=False
    )

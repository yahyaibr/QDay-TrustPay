"""Opt-in API tests against an explicitly disposable, migrated PostgreSQL database."""
import asyncio
import os
from contextlib import contextmanager
from decimal import Decimal
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from eth_account import Account
from eth_account.messages import encode_defunct
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api import commerce
from app.blockchain.contracts import ESCROW_ADDRESS
from app.core.database import engine as app_engine
from app.models.commerce import IndexCursor
from app.models.entities import AuthNonce, Order, User
from app.core.cleanup_nonces import cleanup_expired_nonces
from app.core.database import SessionLocal
from app.main import app

pytestmark = pytest.mark.skipif(os.getenv("TRUSTPAY_DISPOSABLE_DB") != "1", reason="Requires a disposable migrated PostgreSQL database")



@contextmanager
def postgres_client():
    with TestClient(app) as client:
        try:
            yield client
        finally:
            # Close pooled asyncpg connections on the loop that opened them.
            client.portal.call(app_engine.dispose)


def login(client):
    signer = Account.create()
    challenge = client.post("/auth/challenge", json={"wallet": signer.address}).json()
    proof = signer.sign_message(encode_defunct(text=challenge["message"]))
    payload = {"wallet": signer.address, "nonce": challenge["nonce"], "signature": "0x" + bytes(proof.signature).hex()}
    response = client.post("/auth/verify", json=payload)
    assert response.status_code == 200, response.text
    assert client.post("/auth/verify", json=payload).status_code == 401
    return signer.address, {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_catalog_checkout_and_ownership(monkeypatch):
    monkeypatch.setattr(commerce, "has_role", AsyncMock(return_value=True))
    with postgres_client() as client:
        seller, seller_auth = login(client)
        buyer, buyer_auth = login(client)
        courier = Account.create().address
        entry = {
            "name": f"Test {seller}", "description": "Original listing", "category": "Test",
            "image_url": "https://images.example.com/item.jpg", "price": "0.125001", "guarantee": "0.02",
        }
        assert client.post("/commerce/seller/products", json=entry).status_code == 401
        assert client.post("/commerce/seller/products", json=entry | {"seller": buyer}, headers=seller_auth).status_code == 422
        response = client.post("/commerce/seller/products", json=entry, headers=seller_auth)
        assert response.status_code == 201, response.text
        product = response.json()
        url = f"/commerce/products/{product['id']}"
        owner_url = f"/commerce/seller/products/{product['id']}"
        assert product["seller"] == seller.lower()
        assert client.put(owner_url, json=entry | {"price": "2"}, headers=buyer_auth).status_code == 404
        assert client.get("/commerce/products", params={"q": seller}).json()["items"][0]["id"] == product["id"]
        expected = {"courier": courier, "expected_price_raw": "125001", "expected_guarantee_raw": "20000"}
        assert client.post(url + "/checkout", json=expected | {"expected_price_raw": "1"}, headers=buyer_auth).status_code == 409
        response = client.post(url + "/checkout", json=expected, headers=buyer_auth)
        assert response.status_code == 200, response.text
        terms = response.json()
        assert terms["buyer"] == buyer.lower()
        assert terms["price_raw"] == "125001"
        assert terms["guarantee_raw"] == "20000"
        assert len(terms["product_hash"]) == 66
        assert client.post(url + "/checkout", json=expected, headers=buyer_auth).json() == terms
        assert client.put(owner_url, json=entry | {"price": "2"}, headers=seller_auth).status_code == 200
        assert client.post(url + "/checkout", json=expected, headers=buyer_auth).status_code == 409
        assert client.put(owner_url, json=entry | {"active": False}, headers=seller_auth).status_code == 200
        assert client.get(url).status_code == 404
        disputes = client.get("/commerce/orders?role=disputes", headers=buyer_auth)
        assert disputes.status_code == 200
        assert disputes.json()["completed_sales_raw"] is None

        sales = client.get("/commerce/orders?role=seller", headers=seller_auth)
        assert sales.status_code == 200
        result = sales.json()
        assert result["completed_sales_raw"] == (None if result["indexed_through"] is None else "0")



def test_indexed_order_prices_and_sales_from_postgres_numeric():
    async def seed(buyer, seller, ids):
        engine = create_async_engine(os.environ["DATABASE_URL"], poolclass=NullPool)
        session = async_sessionmaker(engine)
        try:
            async with session.begin() as db:
                courier = Account.create().address
                db.add(User(wallet_address=courier))
                await db.flush()
                await db.execute(insert(IndexCursor).values(
                    contract=ESCROW_ADDRESS, next_block=4807422,
                ).on_conflict_do_nothing())
                for order_id, price in zip(ids, (Decimal("5.0E+5"), Decimal("9007199254740993")), strict=True):
                    db.add(Order(
                        chain_id=44005, contract_address=ESCROW_ADDRESS, onchain_id=Decimal(order_id),
                        buyer=buyer, seller=seller, courier=courier, product_name="Amount regression order",
                        product_hash="0x" + "12" * 32, price=price, seller_guarantee=Decimal("1E+5"),
                        status="Completed", tx_hash="0x" + uuid4().hex * 2,
                    ))
            async with session() as db:
                price = await db.scalar(select(Order.price).where(Order.onchain_id == Decimal(ids[0])))
                assert isinstance(price, Decimal)
                assert price == Decimal("5.0E+5")
        finally:
            await engine.dispose()

    with postgres_client() as client:
        buyer, buyer_auth = login(client)
        seller, seller_auth = login(client)
        ids = [uuid4().int, uuid4().int]
        asyncio.run(seed(buyer, seller, ids))
        orders = client.get("/commerce/orders?role=mine", headers=buyer_auth)
        assert orders.status_code == 200, orders.text
        amounts = {row["order_id"]: row["price_raw"] for row in orders.json()["items"]}
        assert amounts == {str(ids[0]): "500000", str(ids[1]): "9007199254740993"}
        sales = client.get("/commerce/orders?role=seller", headers=seller_auth)
        assert sales.status_code == 200, sales.text
        assert sales.json()["completed_sales_raw"] == "9007199255240993"



def test_suspended_account_retains_claim_access_but_cannot_sell(monkeypatch):
    with postgres_client() as client:
        wallet, credentials = login(client)
        async def suspend():
            async with SessionLocal.begin() as db:
                await db.execute(update(User).where(User.wallet_address == wallet).values(active=False))
        client.portal.call(suspend)
        assert client.get("/auth/me", headers=credentials).json()["commercial_allowed"] is False
        monkeypatch.setattr(commerce, "has_role", AsyncMock(return_value=True))
        listing = {"name": "Product", "description": "Example", "category": "Test",
                   "image_url": "https://images.example.com/img.png", "price": "1", "guarantee": "0.5"}
        assert client.post("/commerce/seller/products", json=listing, headers=credentials).status_code == 403
        assert client.post("/commerce/seller/products", json=listing | {"seller": Account.create().address}, headers=credentials).status_code == 422
        monkeypatch.setattr(commerce, "get_order", AsyncMock(return_value={
            "buyer": wallet, "seller": Account.create().address, "courier": Account.create().address, "status": "Disputed",
        }))
        assert client.get("/commerce/orders/1/evidence", headers=credentials).status_code == 200
        assert client.post("/commerce/orders/1/evidence", json={"kind": "claim", "text": "Test evidence"}, headers=credentials).status_code == 201


def test_nonce_cleanup_preserves_live_and_used_unexpired_challenges():
    with postgres_client() as client:
        wallet, _ = login(client)
        live = uuid4().hex * 2
        expired = uuid4().hex * 2
        used = uuid4().hex * 2
        async def verify_cleanup():
            now = datetime.now(timezone.utc)
            async with SessionLocal.begin() as db:
                db.add_all([
                    AuthNonce(nonce=live, wallet_address=wallet, message="live", expires_at=now + timedelta(minutes=2), used=False),
                    AuthNonce(nonce=used, wallet_address=wallet, message="used", expires_at=now + timedelta(minutes=2), used=True),
                    AuthNonce(nonce=expired, wallet_address=wallet, message="expired", expires_at=now - timedelta(minutes=2), used=False),
                ])
            assert await cleanup_expired_nonces(10000) >= 1
            async with SessionLocal() as db:
                assert await db.get(AuthNonce, expired) is None
                assert await db.get(AuthNonce, live) is not None
                assert (await db.get(AuthNonce, used)).used
        client.portal.call(verify_cleanup)



def test_signed_in_wallet_cannot_self_elevate_to_arbitrator(monkeypatch):
    monkeypatch.setattr(commerce, "has_role", AsyncMock(return_value=False))
    with postgres_client() as client:
        _, credentials = login(client)
        assert client.get("/commerce/orders?role=arbitrator", headers=credentials).status_code == 403
        commerce.has_role.assert_awaited_once()

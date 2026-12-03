from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.api import ai, commerce
from app.core.database import get_db
from app.core.security import create_access_token
from app.main import app

BUYER = "0x" + "11" * 20
SELLER = "0x" + "22" * 20
OUTSIDER = "0x" + "33" * 20
COURIER = "0x" + "44" * 20
PRODUCT = {
    "name": "Sample listing", "description": "Test catalog description",
    "category": "Equipment", "image_url": "https://images.example.com/product.jpg",
    "price": "12.345678", "guarantee": "0.123456", "active": True,
}


def headers(wallet):
    return {"Authorization": f"Bearer {create_access_token(wallet)}"}


def test_rejects_invalid_price_collateral_and_image_urls():
    for fields in ({"price": "0"}, {"price": "1.0000001"}, {"guarantee": "80"},
                   {"image_url": "https://127.0.0.1/private"}, {"image_url": "javascript:alert(1)"}):
        with pytest.raises(ValidationError):
            commerce.ProductInput.model_validate(PRODUCT | fields)


def test_snapshot_requires_matching_onchain_terms():
    terms = {"buyer": BUYER, "seller": SELLER, "courier": COURIER, "price_raw": "1000", "guarantee_raw": "100"}
    onchain = {key: value for key, value in terms.items() if key != "guarantee_raw"}
    onchain["seller_guarantee_raw"] = "100"
    assert commerce.matches_snapshot(terms, onchain)
    for key, value in (("price_raw", "999"), ("seller_guarantee_raw", "99"), ("seller", OUTSIDER),
                       ("buyer", OUTSIDER), ("courier", OUTSIDER)):
        assert not commerce.matches_snapshot(terms, onchain | {key: value})


def test_evidence_access_and_ai_consent(monkeypatch):
    order = {"buyer": BUYER, "seller": SELLER, "courier": COURIER, "status": "Shipped", "delivery_hash": "0x0"}
    monkeypatch.setattr(commerce, "get_order", AsyncMock(return_value=order))
    monkeypatch.setattr(ai, "get_order", AsyncMock(return_value=order))
    service = AsyncMock(return_value={"analysis": "Test advisory"})
    monkeypatch.setattr(ai, "analyze_evidence", service)
    app.dependency_overrides[get_db] = lambda: SimpleNamespace(get=AsyncMock(return_value=SimpleNamespace(active=True)))
    app.dependency_overrides[ai.active_wallet] = lambda: BUYER
    ai.requests.clear()
    try:
        with TestClient(app) as client:
            assert client.get("/commerce/orders/1/evidence", headers=headers(OUTSIDER)).status_code == 403
            assert client.post("/commerce/orders/1/evidence", json={"kind": "claim", "text": "claim"}, headers=headers(COURIER)).status_code == 403
            payload = {"product": "Listing", "buyer_claim": "Missing item", "seller_claim": ""}
            assert client.post("/ai/orders/1/dispute", json=payload).status_code == 403
            service.assert_not_called()
            assert client.post("/ai/orders/1/dispute", json=payload, headers={"X-Evidence-Consent": "true"}).status_code == 200
            service.assert_awaited_once()
    finally:
        app.dependency_overrides.clear()
        ai.requests.clear()


def test_request_size_limit_before_validation():
    with TestClient(app) as client:
        response = client.post("/commerce/products/example/checkout", content=b" " * (48 * 1024 + 1))
    assert response.status_code == 413

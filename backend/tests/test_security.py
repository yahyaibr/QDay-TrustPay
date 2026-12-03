import pytest

from unittest.mock import AsyncMock
from fastapi.testclient import TestClient

from app.main import app
from app.api import ai
from app.core.database import get_db

BUYER = "0x" + "11" * 20
SELLER = "0x" + "22" * 20
OUTSIDER = "0x" + "33" * 20

RISK = {
    "account_age_days": 180,
    "previous_orders": 20,
    "dispute_rate": 0.02,
    "cancellation_rate": 0.03,
    "orders_last_24h": 1
}

ORDER = {
    "buyer": BUYER,
    "seller": SELLER,
    "price_raw": "500000",
    "seller_guarantee_raw": "100000",
    "delivery_hash": "0x" + "00" * 32,
    "status": "Disputed"
}


@pytest.fixture
def client(monkeypatch):
    ai.requests.clear()
    app.dependency_overrides[get_db] = lambda: None
    monkeypatch.setattr(ai, "historical_features", AsyncMock(return_value=({}, {})))

    monkeypatch.setattr(
        ai, "get_order",
        AsyncMock(return_value=ORDER.copy())
    )

    monkeypatch.setattr(
        ai, "assess_transaction",
        AsyncMock(return_value={
            "score": 10,
            "risk_level": "LOW"
        })
    )

    with TestClient(app) as c:
        yield c

    app.dependency_overrides.clear()
    ai.requests.clear()


def authenticate(wallet):
    app.dependency_overrides[ai.active_wallet] = (
        lambda: wallet.lower()
    )


def test_backend_health(client):
    assert client.get("/health").status_code == 200


def test_missing_authentication(client):
    assert client.get("/ai/health").status_code == 401


def test_invalid_jwt(client):
    response = client.get(
        "/ai/health",
        headers={"Authorization": "Bearer invalid.token"}
    )
    assert response.status_code == 401


def test_unauthenticated_risk(client):
    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )
    assert response.status_code == 401


@pytest.mark.parametrize("wallet", [BUYER, SELLER])
def test_authorized_participant(client, wallet):
    authenticate(wallet)

    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )

    assert response.status_code == 200
    assert response.json()["advisory_only"] is True
    assert response.json()["historical_features_verified"] is False


def test_idor_outsider(client):
    authenticate(OUTSIDER)

    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )

    assert response.status_code == 403
    ai.assess_transaction.assert_not_called()


@pytest.mark.parametrize("order_id", [0, -1, 2**256])
def test_invalid_order_id(client, order_id):
    authenticate(BUYER)

    response = client.post(
        f"/ai/orders/{order_id}/risk", json=RISK
    )

    assert response.status_code == 400


@pytest.mark.parametrize("field,value", [
    ("account_age_days", -1),
    ("previous_orders", -1),
    ("dispute_rate", 1.5),
    ("cancellation_rate", -0.5),
    ("orders_last_24h", -1)
])
def test_invalid_risk_input(client, field, value):
    authenticate(BUYER)

    response = client.post(
        "/ai/orders/1/risk",
        json={**RISK, field: value}
    )

    assert response.status_code == 422


def test_amount_derived_from_blockchain(client):
    authenticate(BUYER)

    response = client.post(
        "/ai/orders/1/risk",
        json={
            **RISK,
            "amount": 999999,
            "guarantee_ratio": 0.99
        }
    )

    assert response.status_code == 200

    features = ai.assess_transaction.call_args.args[0]

    assert features["amount"] == 0.5
    assert features["guarantee_ratio"] == 0.2


def test_rate_limiting(client):
    authenticate(BUYER)

    for _ in range(5):
        response = client.post(
            "/ai/orders/1/risk", json=RISK
        )
        assert response.status_code == 200

    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )

    assert response.status_code == 429


def test_blockchain_unavailable(client):
    authenticate(BUYER)
    ai.get_order.side_effect = RuntimeError("RPC failure")

    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )

    assert response.status_code == 503


def test_ai_unavailable(client):
    authenticate(BUYER)

    ai.assess_transaction.side_effect = RuntimeError(
        "Service unavailable"
    )

    response = client.post(
        "/ai/orders/1/risk", json=RISK
    )

    assert response.status_code == 503


def test_unsupported_image_type(client):
    authenticate(BUYER)

    response = client.post(
        "/ai/orders/1/compare-images",
        files={
            "expected": ("test.txt", b"test", "text/plain"),
            "received": ("test.txt", b"test", "text/plain")
        }
    )

    assert response.status_code == 415


def test_oversized_image(client):
    authenticate(BUYER)

    response = client.post(
        "/ai/orders/1/compare-images",
        files={
            "expected": (
                "large.png",
                b"A" * (ai.MAX_IMAGE_SIZE + 1),
                "image/png"
            ),
            "received": ("test.png", b"test", "image/png")
        }
    )

    assert response.status_code == 413


def test_empty_image(client):
    authenticate(BUYER)

    response = client.post(
        "/ai/orders/1/compare-images",
        files={
            "expected": ("empty.png", b"", "image/png"),
            "received": ("test.png", b"test", "image/png")
        }
    )

    assert response.status_code == 400



def test_chain_and_index_history_overrides_caller_input(client):
    authenticate(BUYER)
    ai.historical_features.return_value = (
        {"previous_orders": 7, "account_age_days": 400, "dispute_rate": 0.25},
        {"previous_orders": "confirmed_order_index", "account_age_days": "identity_registry",
         "dispute_rate": "confirmed_order_index"},
    )
    response = client.post("/ai/orders/1/risk", json=RISK)
    assert response.status_code == 200
    features = ai.assess_transaction.call_args.args[0]
    assert features["previous_orders"] == 7
    assert features["account_age_days"] == 400
    assert features["orders_last_24h"] == RISK["orders_last_24h"]
    assert response.json()["historical_feature_sources"]["orders_last_24h"] == "caller_supplied"

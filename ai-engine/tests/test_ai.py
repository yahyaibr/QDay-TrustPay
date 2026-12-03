import pytest

from fastapi.testclient import TestClient
from unittest.mock import Mock
from app import main

TOKEN = "test-only-internal-secret-at-least-32-characters"
client = TestClient(main.app, headers={"Authorization": f"Bearer {TOKEN}"})


@pytest.fixture(autouse=True)
def internal_credentials(monkeypatch):
    monkeypatch.setenv("TRUSTPAY_AI_SERVICE_TOKEN", TOKEN)


@pytest.mark.parametrize("authorization", [{}, {"Authorization": "Bearer wrong"}])
def test_internal_auth_rejects_requests_without_valid_credentials(authorization):
    with TestClient(main.app, headers=authorization) as outsider:
        assert outsider.get("/health").status_code == 401
        assert outsider.post("/risk/assess", json={}).status_code == 401


def test_internal_auth_fails_closed_when_token_is_unconfigured(monkeypatch):
    monkeypatch.delenv("TRUSTPAY_AI_SERVICE_TOKEN")
    assert client.get("/health").status_code == 401

FEATURES = {
    "amount": 0.5,
    "account_age_days": 180,
    "previous_orders": 20,
    "dispute_rate": 0.02,
    "cancellation_rate": 0.03,
    "orders_last_24h": 1,
    "guarantee_ratio": 0.2
}

EVIDENCE = {
    "order_id": 3,
    "product": "Wireless Headphones",
    "buyer_claim": "Shipment discrepancy",
    "seller_claim": "Correct shipment",
    "courier_delivery_confirmed": False,
    "buyer_delivery_signature_valid": False,
    "package_weight_available": False,
    "unboxing_video_available": False
}


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["advisory_only"] is True


def test_normal_transaction():
    response = client.post(
        "/risk/assess", json=FEATURES
    )
    assert response.status_code == 200
    assert response.json()["risk_level"] == "LOW"


def test_suspicious_transaction():
    response = client.post(
        "/risk/assess",
        json={
            **FEATURES,
            "account_age_days": 1,
            "previous_orders": 0,
            "dispute_rate": 0.8,
            "cancellation_rate": 0.7,
            "orders_last_24h": 40
        }
    )

    assert response.status_code == 200
    assert response.json()["risk_level"] in {
        "HIGH", "CRITICAL"
    }


@pytest.mark.parametrize("field,value", [
    ("amount", -1),
    ("account_age_days", -1),
    ("dispute_rate", 2),
    ("cancellation_rate", -1),
    ("guarantee_ratio", 2)
])
def test_invalid_features(field, value):
    response = client.post(
        "/risk/assess",
        json={**FEATURES, field: value}
    )

    assert response.status_code == 422


def test_dispute_advisory(monkeypatch):
    mock = Mock(return_value={
        "analysis": "Insufficient evidence",
        "advisory_only": True
    })

    monkeypatch.setattr(main, "analyze_dispute", mock)

    response = client.post(
        "/disputes/analyze", json=EVIDENCE
    )

    assert response.status_code == 200
    assert response.json()["advisory_only"] is True
    mock.assert_called_once()


def test_invalid_dispute_order():
    response = client.post(
        "/disputes/analyze",
        json={**EVIDENCE, "order_id": 0}
    )

    assert response.status_code == 422


def test_gemini_failure(monkeypatch):
    monkeypatch.setattr(
        main,
        "analyze_dispute",
        Mock(side_effect=RuntimeError("API failure"))
    )

    response = client.post(
        "/disputes/analyze", json=EVIDENCE
    )

    assert response.status_code == 503


def test_invalid_image():
    response = client.post(
        "/evidence/compare-images",
        files={
            "expected": ("fake.png", b"invalid", "image/png"),
            "received": ("fake.png", b"invalid", "image/png")
        }
    )

    assert response.status_code == 400


def test_oversized_image():
    response = client.post(
        "/evidence/compare-images",
        files={
            "expected": (
                "large.png",
                b"A" * (main.MAX_SIZE + 1),
                "image/png"
            ),
            "received": ("test.png", b"test", "image/png")
        }
    )

    assert response.status_code == 413

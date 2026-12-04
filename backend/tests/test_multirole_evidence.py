from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.api import commerce

BUYER = "0x" + "11" * 20
SELLER = "0x" + "22" * 20
OUTSIDER = "0x" + "33" * 20
COURIER = "0x" + "44" * 20


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "wallet,account,status,kind,expected",
    [
        (SELLER, BUYER, "Shipped", "delivery", True),
        (SELLER, BUYER, "Accepted", "shipping", True),
        (OUTSIDER, None, "Shipped", "delivery", False),
        (OUTSIDER, SELLER, "Shipped", "delivery", False),
        (SELLER, BUYER, "Created", "delivery", False),
    ],
)
async def test_multirole_evidence(
    monkeypatch, wallet, account, status, kind, expected
):
    order = {
        "buyer": BUYER,
        "seller": SELLER,
        "courier": COURIER,
        "status": status,
    }

    monkeypatch.setattr(
        commerce, "live_order",
        AsyncMock(return_value=order)
    )
    monkeypatch.setattr(
        commerce, "registered_commerce_account",
        AsyncMock(return_value=account)
    )
    monkeypatch.setattr(
        commerce, "has_role",
        AsyncMock(return_value=False)
    )

    require_role = AsyncMock()
    monkeypatch.setattr(
        commerce, "require_role", require_role
    )

    db = SimpleNamespace(
        execute=AsyncMock(),
        commit=AsyncMock(),
    )

    payload = commerce.EvidenceInput(
        kind=kind,
        text="Regression test evidence"
    )

    if expected:
        result = await commerce.submit_evidence(
            1, payload, db, wallet
        )
        assert result["digest"]
        db.commit.assert_awaited_once()

        if kind == "shipping":
            require_role.assert_awaited_once_with(
                wallet, "SELLER", db
            )
    else:
        with pytest.raises(HTTPException) as exc:
            await commerce.submit_evidence(
                1, payload, db, wallet
            )
        assert exc.value.status_code == 403
        db.execute.assert_not_called()
        db.commit.assert_not_called()

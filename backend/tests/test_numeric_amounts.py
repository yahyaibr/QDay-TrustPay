from decimal import Decimal, localcontext
from types import SimpleNamespace

import pytest

from app.api.commerce import event_data
from app.core.numbers import uint_string


@pytest.mark.parametrize("value", [Decimal("5.0E+5"), "5.0E+5", 500000])
def test_canonical_amount_for_reported_crash(value):
    assert uint_string(value) == "500000"


def test_amount_serialization_keeps_precision_and_normalizes_zero():
    digits = str(2**256 - 1)
    with localcontext() as context:
        context.prec = 6
        assert uint_string(Decimal(digits)) == digits
        assert uint_string(Decimal("1234.5E+60")) == "12345" + "0" * 59
        assert uint_string(Decimal("-0.000")) == "0"
        assert uint_string(Decimal("500000.00")) == "500000"


@pytest.mark.parametrize("value", [500000.0, True, None, "-1", "", "1_000", Decimal("0.5"), Decimal("NaN"), Decimal("Infinity")])
def test_amount_serialization_rejects_fractional_or_invalid_values(value):
    with pytest.raises(ValueError):
        uint_string(value)


@pytest.mark.parametrize(("event", "details", "expected"), [
    ("OrderCreated", {"orderId": "3", "price": "5.0E+5", "guarantee": "1E+5"},
     {"orderId": "3", "price": "500000", "guarantee": "100000"}),
    ("OrderResolved", {"orderId": "3", "buyerAmount": "5.0E+5", "sellerAmount": "0E-8"},
     {"orderId": "3", "buyerAmount": "500000", "sellerAmount": "0"}),
])
def test_indexed_event_amounts_are_canonical_without_mutating_stored_details(event, details, expected):
    row = SimpleNamespace(order_id="3", event=event, tx_hash="0x" + "11" * 32, block=1, log_index=0, details=details)
    original = details.copy()
    assert event_data(row)["details"] == expected
    assert row.details == original

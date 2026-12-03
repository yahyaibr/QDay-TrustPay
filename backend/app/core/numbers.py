"""Exact wire representation of non-negative integer quantities."""

from decimal import Decimal
import re


numeric_text = re.compile(r"[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?", re.ASCII)


def uint_string(value: int | Decimal | str) -> str:
    """Serialize a whole, finite quantity as base-10 digits without rounding."""
    if type(value) is int and value >= 0:
        return str(value)
    if isinstance(value, str) and numeric_text.fullmatch(value):
        value = Decimal(value)
    if not isinstance(value, Decimal) or not value.is_finite() or value < 0:
        raise ValueError("Expected a finite non-negative integer quantity")
    whole = value.to_integral_value()
    if whole != value:
        raise ValueError("Expected a whole integer quantity")
    return "0" if whole.is_zero() else format(whole, "f")

from app.core.numbers import uint_string


def product_data(product):
    return {
        key: getattr(product, key)
        for key in ("id", "seller", "name", "category", "description", "image_url", "active")
    } | {"price_raw": uint_string(product.price_raw), "guarantee_raw": uint_string(product.guarantee_raw)}


def matches_snapshot(snapshot, order):
    return all(snapshot[key] == order[key].lower() for key in ("buyer", "seller", "courier", "price_raw")) and snapshot["guarantee_raw"] == order["seller_guarantee_raw"]

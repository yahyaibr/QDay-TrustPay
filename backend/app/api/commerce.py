"""Catalog, immutable checkout terms and indexed commerce workspace."""
import json
from ipaddress import ip_address
from decimal import Decimal
from typing import Annotated, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, model_validator
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3

from app.blockchain.contracts import ESCROW_ADDRESS, get_order, registry
from app.blockchain.client import verify_network
from app.core.database import get_db
from app.core.numbers import uint_string
from app.models.commerce import Checkout, IndexCursor, OrderEvent, Product, WorkspaceEvidence
from app.core.security import get_current_wallet
from app.models.entities import Order, User
from app.services.agent_chain import registered_commerce_account
from app.services.catalog_terms import matches_snapshot, product_data

router = APIRouter(prefix="/commerce", tags=["Commerce V2"])
DB = Annotated[AsyncSession, Depends(get_db)]
async def authenticated_wallet(db: DB, wallet: Annotated[str, Depends(get_current_wallet)]):
    if not Web3.is_address(wallet):
        raise HTTPException(401, "Invalid wallet")
    user = await db.get(User, Web3.to_checksum_address(wallet))
    if user is None:
        raise HTTPException(403, "Account unavailable")
    return wallet


Wallet = Annotated[str, Depends(authenticated_wallet)]
Address = Annotated[str, StringConstraints(pattern=r"^0x[0-9a-fA-F]{40}$")]


Money = Annotated[Decimal, Field(gt=0, max_digits=16, decimal_places=6)]


class ProductInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    image_url: HttpUrl
    price: Money
    guarantee: Money
    active: bool = True

    @model_validator(mode="after")
    def check_terms(self):
        if self.guarantee > self.price:
            raise ValueError("Collateral must be at most the price")
        if self.image_url.scheme != "https" or self.image_url.username or self.image_url.password:
            raise ValueError("Use an HTTPS image URL without credentials")
        host = (self.image_url.host or "").strip("[]").lower().rstrip(".")
        try:
            public_host = ip_address(host).is_global
        except ValueError:
            public_host = "." in host and not host.endswith((".localhost", ".local", ".internal"))
        if not public_host:
            raise ValueError("Use a public image host")
        return self


async def has_role(wallet, role):
    if not Web3.is_address(wallet):
        raise HTTPException(401, "Invalid wallet")
    try:
        await verify_network()
        return await registry.functions.isAuthorized(
            Web3.to_checksum_address(wallet), Web3.keccak(text=f"{role}_ROLE")
        ).call()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(503, "Registry unavailable") from exc


async def require_role(wallet, role, db):
    user = await db.get(User, Web3.to_checksum_address(wallet))
    if user is not None and not user.active:
        raise HTTPException(403, "Commercial access suspended")
    if not await has_role(wallet, role):
        raise HTTPException(403, f"{role.title()} authorization required")


async def find_product(db, product_id, seller=None):
    product = await db.get(Product, product_id)
    if not product or (seller is None and not product.active) or (seller is not None and product.seller != seller.lower()):
        raise HTTPException(404, "Product unavailable")
    return product


@router.get("/products")
async def products(db: DB, q: str = Query("", max_length=100), category: str = Query("", max_length=60),
                   sort: Literal["name", "price", "price-desc"] = "name", page: int = Query(1, ge=1, le=10000)):
    conditions = [Product.active.is_(True)]
    if q:
        conditions.append(or_(Product.name.icontains(q, autoescape=True), Product.description.icontains(q, autoescape=True)))
    if category:
        conditions.append(Product.category == category)
    ordering = {"name": Product.name, "price": Product.price_raw, "price-desc": Product.price_raw.desc()}
    result = await db.scalars(select(Product).where(*conditions).order_by(ordering[sort], Product.id).offset((page - 1) * 12).limit(13))
    rows = result.all()
    categories = await db.scalars(select(Product.category).where(Product.active.is_(True)).distinct().order_by(Product.category).limit(250))
    return {"items": [product_data(row) for row in rows[:12]], "more": len(rows) > 12, "categories": categories.all()}


@router.get("/products/{product_id}")
async def product_detail(product_id: str, db: DB):
    return product_data(await find_product(db, product_id))


@router.get("/seller/products")
async def seller_products(db: DB, wallet: Wallet, page: int = Query(1, ge=1, le=10000)):
    result = await db.scalars(select(Product).where(Product.seller == wallet.lower()).order_by(Product.name, Product.id).offset((page - 1) * 12).limit(13))
    rows = result.all()
    return {"items": [product_data(row) for row in rows[:12]], "more": len(rows) > 12}


def update_product(product, terms):
    for key, value in terms.model_dump(exclude={"price", "guarantee", "image_url"}).items():
        setattr(product, key, value)
    product.image_url = str(terms.image_url)
    product.price_raw = int(terms.price * 10**6)
    product.guarantee_raw = int(terms.guarantee * 10**6)


@router.post("/seller/products", status_code=201)
async def create_product(terms: ProductInput, db: DB, wallet: Wallet):
    await require_role(wallet, "SELLER", db)
    product = Product(id=uuid4().hex, seller=wallet.lower())
    update_product(product, terms)
    db.add(product)
    await db.commit()
    return product_data(product)


@router.put("/seller/products/{product_id}")
async def edit_product(product_id: str, terms: ProductInput, db: DB, wallet: Wallet):
    await require_role(wallet, "SELLER", db)
    product = await find_product(db, product_id, wallet)
    update_product(product, terms)
    await db.commit()
    return product_data(product)


class CheckoutInput(BaseModel):
    courier: Address
    expected_price_raw: str = Field(pattern=r"^[1-9][0-9]{0,15}$")
    expected_guarantee_raw: str = Field(pattern=r"^[1-9][0-9]{0,15}$")


@router.post("/products/{product_id}/checkout")
async def checkout(product_id: str, data: CheckoutInput, db: DB, wallet: Wallet):
    product = await find_product(db, product_id)
    terms = product_data(product)
    courier = data.courier.lower()
    if len({wallet.lower(), product.seller, courier}) != 3:
        raise HTTPException(422, "Buyer, seller and courier must differ")
    if terms["price_raw"] != data.expected_price_raw or terms["guarantee_raw"] != data.expected_guarantee_raw:
        raise HTTPException(409, "Listing terms changed. Reload the product before checkout.")
    for address, role in ((wallet, "BUYER"), (product.seller, "SELLER"), (courier, "COURIER")):
        await require_role(address, role, db)
    terms.update(buyer=wallet.lower(), courier=courier, chain_id=44005, escrow=ESCROW_ADDRESS.lower(), version=1)
    digest = Web3.to_hex(Web3.keccak(text=json.dumps(terms, sort_keys=True, separators=(",", ":"))))
    await db.execute(insert(Checkout).values(digest=digest, terms=terms).on_conflict_do_nothing())
    await db.commit()
    return terms | {"product_hash": digest}


RawTokenAmount = Annotated[str, StringConstraints(pattern=r"^(0|[1-9][0-9]*)$")]


class WorkspaceOrderItem(BaseModel):
    order_id: str
    status: str
    product_name: str
    price_raw: RawTokenAmount
    tx_hash: str


class WorkspaceOrderPage(BaseModel):
    more: bool
    counts: dict[str, int]
    completed_sales_raw: RawTokenAmount | None
    indexed_through: int | None
    items: list[WorkspaceOrderItem]


@router.get("/orders", response_model=WorkspaceOrderPage)
async def workspace_orders(db: DB, wallet: Wallet, role: Literal["mine", "seller", "courier", "arbitrator", "disputes"] = "mine",
                           status: str = Query("", max_length=30), q: str = Query("", max_length=78),
                           page: int = Query(1, ge=1, le=10000)):
    address = Web3.to_checksum_address(wallet)
    conditions = [Order.chain_id == 44005, Order.contract_address == ESCROW_ADDRESS]
    if role == "arbitrator":
        await require_role(wallet, "ARBITRATOR", db)
        conditions.append(Order.status.in_(["Disputed", "Resolved"]))
    elif role in ("mine", "disputes"):
        buyer_addresses = [address]
        try:
            account = await registered_commerce_account(wallet)
        except Exception:
            account = None
        if account:
            buyer_addresses.append(account)
        conditions.append(or_(Order.buyer.in_(buyer_addresses), Order.seller == address, Order.courier == address))
        if role == "disputes":
            conditions.append(Order.status.in_(["Disputed", "Resolved"]))
    else:
        conditions.append(getattr(Order, role) == address)
    cursor = await db.get(IndexCursor, ESCROW_ADDRESS)
    completed_sales = None
    if role == "seller" and cursor is not None:
        total = await db.scalar(select(func.sum(Order.price)).where(*conditions, Order.status == "Completed"))
        # A successful aggregate on an initialized index with no sales has value zero.
        completed_sales = uint_string(total) if total is not None else "0"
    if status == "Active":
        conditions.append(Order.status.in_(["Created", "Accepted", "Shipped", "Delivered"]))
    elif status:
        conditions.append(Order.status == status)
    counts = dict((await db.execute(select(Order.status, func.count()).where(*conditions).group_by(Order.status))).all())
    if q:
        conditions.append(or_(Order.product_name.icontains(q, autoescape=True), cast(Order.onchain_id, String) == q))
    rows = (await db.scalars(select(Order).where(*conditions).order_by(Order.onchain_id.desc()).offset((page - 1) * 12).limit(13))).all()
    return {"more": len(rows) > 12, "counts": counts, "completed_sales_raw": completed_sales, "indexed_through": cursor.next_block - 1 if cursor else None, "items": [
        {"order_id": uint_string(row.onchain_id), "status": row.status, "product_name": row.product_name,
         "price_raw": uint_string(row.price), "tx_hash": row.tx_hash} for row in rows[:12]
    ]}


@router.get("/activity")
async def activity(db: DB):
    rows = (await db.scalars(select(OrderEvent).order_by(OrderEvent.block.desc(), OrderEvent.log_index.desc()).limit(8))).all()
    return [event_data(row) for row in rows]


EVENT_AMOUNT_FIELDS = {
    "OrderCreated": ("price", "guarantee"),
    "OrderResolved": ("buyerAmount", "sellerAmount"),
}


def event_data(row):
    details = dict(row.details)
    for field in EVENT_AMOUNT_FIELDS.get(row.event, ()):
        if field in details:
            details[field] = uint_string(details[field])
    return {key: getattr(row, key) for key in ("order_id", "event", "tx_hash", "block", "log_index")} | {"details": details}


async def live_order(order_id):
    from web3.exceptions import ContractLogicError
    if not 1 <= order_id < 2**256:
        raise HTTPException(404, "Order not found")
    try:
        return await get_order(order_id)
    except ContractLogicError as exc:
        raise HTTPException(404, "Order not found") from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(503, "Blockchain unavailable") from exc


@router.get("/orders/{order_id}")
async def order_detail(order_id: int, db: DB):
    order = await live_order(order_id)
    snapshot = await db.get(Checkout, order["product_hash"])
    events = (await db.scalars(select(OrderEvent).where(OrderEvent.order_id == str(order_id)).order_by(OrderEvent.block, OrderEvent.log_index).limit(32))).all()
    return order | {"order_id": str(order_id), "product": snapshot.terms if snapshot and matches_snapshot(snapshot.terms, order) else None,
                    "events": [event_data(row) for row in events]}


class EvidenceInput(BaseModel):
    kind: Literal["shipping", "delivery", "claim"]
    text: str = Field(min_length=1, max_length=4000)


async def evidence_access(order_id, wallet, db):
    order = await live_order(order_id)
    roles = {order[key].lower(): key for key in ("buyer", "seller", "courier")}
    role = roles.get(wallet.lower())
    if role is None or (
        role == "seller" and order["status"] == "Shipped"
    ):
        try:
            account = await registered_commerce_account(wallet)
        except Exception:
            account = None
        if account and account.lower() == order["buyer"].lower():
            role = "buyer"
    if role is None and order["status"] in ("Disputed", "Resolved") and await has_role(wallet, "ARBITRATOR"):
        await require_role(wallet, "ARBITRATOR", db)
        role = "arbitrator"
    if role is None:
        raise HTTPException(403, "Order access denied")
    return order, role


@router.get("/orders/{order_id}/evidence")
async def evidence_list(order_id: int, db: DB, wallet: Wallet):
    order, role = await evidence_access(order_id, wallet, db)
    rows = (await db.scalars(select(WorkspaceEvidence).where(WorkspaceEvidence.order_id == str(order_id)).order_by(WorkspaceEvidence.id).limit(100))).all()
    return [{key: getattr(row, key) for key in ("id", "wallet", "kind", "text", "digest")} for row in rows
            if row.kind != "claim" or row.wallet.lower() == wallet.lower() or (role != "courier" and order["status"] in ("Disputed", "Resolved"))]


@router.post("/orders/{order_id}/evidence", status_code=201)
async def submit_evidence(order_id: int, data: EvidenceInput, db: DB, wallet: Wallet):
    order, role = await evidence_access(order_id, wallet, db)
    allowed = (
        (data.kind == "shipping" and role == "seller" and order["status"] == "Accepted")
        or (data.kind == "delivery" and role in ("buyer", "courier") and order["status"] == "Shipped")
        or (data.kind == "claim" and role in ("buyer", "seller") and order["status"] in ("Shipped", "Delivered", "Disputed"))
    )
    if not allowed or not data.text.strip():
        raise HTTPException(403, "Evidence cannot be submitted for this role and status")
    if data.kind == "shipping":
        await require_role(wallet, "SELLER", db)
    elif data.kind == "delivery" and role == "courier":
        await require_role(wallet, "COURIER", db)
    digest = Web3.to_hex(Web3.keccak(text=json.dumps([str(order_id), wallet.lower(), data.kind, data.text], ensure_ascii=True)))
    await db.execute(insert(WorkspaceEvidence).values(
        id=digest[2:34], order_id=str(order_id), wallet=wallet.lower(), kind=data.kind, text=data.text, digest=digest
    ).on_conflict_do_nothing())
    await db.commit()
    return {"digest": digest}

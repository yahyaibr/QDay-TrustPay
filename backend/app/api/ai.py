import asyncio
import logging
import time

from collections import defaultdict, deque
from decimal import Decimal
from httpx import HTTPStatusError

from fastapi import (
    APIRouter, Depends, HTTPException,
    UploadFile, File, Header
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3
from web3.exceptions import ContractLogicError

from app.services.agent_chain import registered_commerce_account
from app.core.security import get_current_wallet
from app.core.database import get_db
from app.models.entities import Order, User
from app.models.commerce import IndexCursor
from app.blockchain.contracts import ESCROW_ADDRESS, get_order, registry
from app.blockchain.client import verify_network

from app.services.ai_client import (
    ai_health,
    assess_transaction,
    analyze_evidence,
    compare_evidence_images
)

router = APIRouter(prefix="/ai", tags=["AI Security"])
logger = logging.getLogger(__name__)

MAX_IMAGE_SIZE = 5 * 1024 * 1024

requests = defaultdict(deque)
rate_lock = asyncio.Lock()
ai_slots = asyncio.Semaphore(2)


class RiskInput(BaseModel):
    account_age_days: int = Field(ge=0, le=1000000)
    previous_orders: int = Field(ge=0, le=1000000)
    dispute_rate: float = Field(ge=0, le=1)
    cancellation_rate: float = Field(ge=0, le=1)
    orders_last_24h: int = Field(ge=0, le=1000000)


class DisputeInput(BaseModel):
    product: str = Field(min_length=1, max_length=200)
    buyer_claim: str = Field(max_length=2000)
    seller_claim: str = Field(max_length=2000)
    package_weight_available: bool = False
    unboxing_video_available: bool = False


async def active_wallet(
    wallet: str = Depends(get_current_wallet),
    db: AsyncSession = Depends(get_db)
):
    if not Web3.is_address(wallet):
        raise HTTPException(401, "Invalid wallet")

    result = await db.execute(
        select(User).where(
            func.lower(User.wallet_address) == wallet.lower(),
        )
    )

    if result.scalars().first() is None:
        raise HTTPException(403, "Account unavailable")

    return wallet.lower()


async def rate_limit(wallet: str):
    async with rate_lock:
        now = time.monotonic()

        for key in list(requests):
            while requests[key] and now - requests[key][0] >= 60:
                requests[key].popleft()

            if not requests[key]:
                del requests[key]

        if wallet not in requests and len(requests) >= 4096:
            raise HTTPException(429, "AI rate limit exceeded", headers={"Retry-After": "60"})
        history = requests[wallet]

        if len(history) >= 5:
            raise HTTPException(429, "AI rate limit exceeded", headers={"Retry-After": "60"})

        history.append(now)


async def authorized_order(order_id: int, wallet: str):
    if not 0 < order_id < 2**256:
        raise HTTPException(400, "Invalid order ID")

    try:
        order = await get_order(order_id)
    except HTTPException:
        raise
    except ContractLogicError:
        raise HTTPException(404, "Order not found")
    except Exception:
        raise HTTPException(503, "Blockchain unavailable")

    participants = {
        order["buyer"].lower(),
        order["seller"].lower()
    }

    if wallet.lower() not in participants:
        try:
            account = await registered_commerce_account(wallet)
        except Exception:
            account = None
        if not account or account.lower() != order["buyer"].lower():
            raise HTTPException(403, "Access denied")

    return order


async def run_ai(service, *args):
    try:
        if ai_slots.locked():
            raise HTTPException(429, "AI capacity exceeded", headers={"Retry-After": "2"})
        async with ai_slots:
            result = await service(*args)

        return {
            "advisory_only": True,
            "result": result
        }

    except HTTPException:
        raise
    except HTTPStatusError as exc:
        if exc.response.status_code == 429:
            raise HTTPException(429, "AI capacity exceeded", headers={"Retry-After": "2"}) from exc
        if exc.response.status_code in (400, 413, 415, 422):
            raise HTTPException(422, "AI service rejected the submitted evidence") from exc
        logger.warning("AI service returned HTTP %s", exc.response.status_code)
        raise HTTPException(503, "AI service unavailable") from exc
    except Exception:
        logger.exception("AI service failed")
        raise HTTPException(503, "AI service unavailable")


@router.get("/health")
async def health(wallet: str = Depends(active_wallet)):
    return await run_ai(ai_health)


async def historical_features(db, order_id, buyer):
    """Use the chain registration and the confirmed escrow projection when available."""
    address = Web3.to_checksum_address(buyer)
    features = {"previous_orders": None, "dispute_rate": None, "cancellation_rate": None}
    sources = {}
    try:
        cursor = await db.get(IndexCursor, ESCROW_ADDRESS)
        if cursor is not None and cursor.previous_hash:
            counts = dict((await db.execute(
                select(Order.status, func.count()).where(
                    Order.chain_id == 44005, Order.contract_address == ESCROW_ADDRESS,
                    Order.buyer == address, Order.onchain_id != Decimal(order_id),
                ).group_by(Order.status)
            )).all())
            total = sum(counts.values())
            features["previous_orders"] = total
            features["dispute_rate"] = (counts.get("Disputed", 0) + counts.get("Resolved", 0)) / total if total else 0.0
            features["cancellation_rate"] = counts.get("Cancelled", 0) / total if total else 0.0
            sources = {key: "confirmed_order_index" for key in features}
    except SQLAlchemyError:
        logger.warning("Indexed AI risk features unavailable")
    try:
        await verify_network()
        _, registered_at, _ = await registry.functions.profiles(address).call()
        if registered_at:
            features["account_age_days"] = max(0, (int(time.time()) - registered_at) // 86400)
            sources["account_age_days"] = "identity_registry"
    except HTTPException:
        raise
    except Exception:
        logger.warning("Registry AI risk feature unavailable")
    return {key: value for key, value in features.items() if value is not None}, sources


@router.post("/orders/{order_id}/risk")
async def risk(
    order_id: int,
    data: RiskInput,
    wallet: str = Depends(active_wallet),
    db: AsyncSession = Depends(get_db)
):
    await rate_limit(wallet)
    order = await authorized_order(order_id, wallet)

    price = int(order["price_raw"])
    guarantee = int(order["seller_guarantee_raw"])

    features = data.model_dump()
    verified, sources = await historical_features(db, order_id, order["buyer"])
    history_sources = {key: sources.get(key, "caller_supplied") for key in features}
    features.update(verified)
    features["amount"] = price / 10**6
    features["guarantee_ratio"] = guarantee / price

    result = await run_ai(assess_transaction, features)
    result["historical_features_verified"] = all(value != "caller_supplied" for value in history_sources.values())
    result["historical_feature_sources"] = history_sources
    result["order_id"] = str(order_id)

    return result


@router.post("/orders/{order_id}/dispute")
async def dispute(
    order_id: int,
    data: DisputeInput,
    wallet: str = Depends(active_wallet),
    consent: str | None = Header(None, alias="X-Evidence-Consent")
):
    await rate_limit(wallet)
    order = await authorized_order(order_id, wallet)

    if consent != "true":
        raise HTTPException(403, "External AI evidence consent required")

    delivery_confirmed = (
        int(order["delivery_hash"], 16) != 0
    )

    evidence = data.model_dump()
    evidence.update({
        "order_id": order_id,
        "courier_delivery_confirmed": delivery_confirmed,
        "buyer_delivery_signature_valid": delivery_confirmed
    })

    result = await run_ai(analyze_evidence, evidence)
    result["claims_verified"] = False
    result["order_status"] = order["status"]

    return result


@router.post("/orders/{order_id}/compare-images")
async def compare_images(
    order_id: int,
    expected: UploadFile = File(...),
    received: UploadFile = File(...),
    wallet: str = Depends(active_wallet),
    consent: str | None = Header(None, alias="X-Evidence-Consent")
):
    try:
        await rate_limit(wallet)
        await authorized_order(order_id, wallet)

        allowed = {
            "image/jpeg",
            "image/png",
            "image/webp"
        }

        if (
            expected.content_type not in allowed
            or received.content_type not in allowed
        ):
            raise HTTPException(415, "Unsupported image type")

        first = await expected.read(MAX_IMAGE_SIZE + 1)
        second = await received.read(MAX_IMAGE_SIZE + 1)

        if (
            len(first) > MAX_IMAGE_SIZE
            or len(second) > MAX_IMAGE_SIZE
        ):
            raise HTTPException(413, "Image too large")

        if not first or not second:
            raise HTTPException(400, "Empty image")

        if consent != "true":
            raise HTTPException(403, "External AI evidence consent required")

        return await run_ai(
            compare_evidence_images,
            first,
            second
        )

    finally:
        await expected.close()
        await received.close()

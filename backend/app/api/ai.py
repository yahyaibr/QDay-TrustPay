import asyncio
import logging
import time

from collections import defaultdict, deque

from fastapi import (
    APIRouter, Depends, HTTPException,
    UploadFile, File
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from web3 import Web3
from web3.exceptions import ContractLogicError

from app.core.security import get_current_wallet
from app.core.database import get_db
from app.models.entities import User
from app.blockchain.contracts import get_order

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
    account_age_days: int = Field(ge=0)
    previous_orders: int = Field(ge=0)
    dispute_rate: float = Field(ge=0, le=1)
    cancellation_rate: float = Field(ge=0, le=1)
    orders_last_24h: int = Field(ge=0)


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
            User.active.is_(True)
        )
    )

    if result.scalars().first() is None:
        raise HTTPException(403, "Inactive account")

    return wallet.lower()


async def rate_limit(wallet: str):
    async with rate_lock:
        now = time.monotonic()

        for key in list(requests):
            while requests[key] and now - requests[key][0] >= 60:
                requests[key].popleft()

            if not requests[key]:
                del requests[key]

        history = requests[wallet]

        if len(history) >= 5:
            raise HTTPException(429, "AI rate limit exceeded")

        history.append(now)


async def authorized_order(order_id: int, wallet: str):
    if not 0 < order_id < 2**256:
        raise HTTPException(400, "Invalid order ID")

    try:
        order = await get_order(order_id)
    except ContractLogicError:
        raise HTTPException(404, "Order not found")
    except Exception:
        raise HTTPException(503, "Blockchain unavailable")

    participants = {
        order["buyer"].lower(),
        order["seller"].lower()
    }

    if wallet not in participants:
        raise HTTPException(403, "Access denied")

    return order


async def run_ai(service, *args):
    try:
        async with ai_slots:
            result = await service(*args)

        return {
            "advisory_only": True,
            "result": result
        }

    except Exception:
        logger.exception("AI service failed")
        raise HTTPException(503, "AI service unavailable")


@router.get("/health")
async def health(wallet: str = Depends(active_wallet)):
    return await run_ai(ai_health)


@router.post("/orders/{order_id}/risk")
async def risk(
    order_id: int,
    data: RiskInput,
    wallet: str = Depends(active_wallet)
):
    await rate_limit(wallet)
    order = await authorized_order(order_id, wallet)

    price = int(order["price_raw"])
    guarantee = int(order["seller_guarantee_raw"])

    features = data.model_dump()
    features["amount"] = price / 10**6
    features["guarantee_ratio"] = guarantee / price

    result = await run_ai(assess_transaction, features)
    result["historical_features_verified"] = False
    result["order_id"] = str(order_id)

    return result


@router.post("/orders/{order_id}/dispute")
async def dispute(
    order_id: int,
    data: DisputeInput,
    wallet: str = Depends(active_wallet)
):
    await rate_limit(wallet)
    order = await authorized_order(order_id, wallet)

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
    wallet: str = Depends(active_wallet)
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

        return await run_ai(
            compare_evidence_images,
            first,
            second
        )

    finally:
        await expected.close()
        await received.close()

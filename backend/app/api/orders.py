import logging

from fastapi import APIRouter, HTTPException
from web3.exceptions import ContractLogicError

from app.blockchain.contracts import (
    get_order,
    protocol_stats
)

router = APIRouter(
    prefix="/orders",
    tags=["Commerce"]
)

logger = logging.getLogger(__name__)


@router.get("/stats")
async def stats():
    try:
        return await protocol_stats()
    except HTTPException:
        raise
    except Exception:
        logger.exception("Protocol stats failed")
        raise HTTPException(
            status_code=503,
            detail="Blockchain service unavailable"
        )


@router.get("/{order_id}")
async def order_details(order_id: int):
    if order_id < 1 or order_id >= 2**256:
        raise HTTPException(
            status_code=400,
            detail="Invalid order ID"
        )

    try:
        return await get_order(order_id)

    except ContractLogicError:
        raise HTTPException(
            status_code=404,
            detail="Order not found"
        )

    except HTTPException:
        raise
    except Exception:
        logger.exception("Order retrieval failed")
        raise HTTPException(
            status_code=503,
            detail="Blockchain service unavailable"
        )
